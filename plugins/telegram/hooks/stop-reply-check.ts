#!/usr/bin/env -S bun
// Stop hook: catch the "Telegram inbound this turn, no reply tool call"
// slip and either auto-relay the assistant's transcript text, block the
// Stop so the agent retries, or DM a diagnostic — depending on what's in
// the transcript.
//
// Decision tree (when had_inbound this turn):
//   reply/edit_message sent this turn        → exit clean (proper channel
//                                              used; loose transcript text
//                                              is narration — do NOT relay)
//   react on the NEWEST inbound this turn    → exit clean (DIVE-4889: the
//                                              👍 answered it; the text is
//                                              narration — do NOT relay)
//   no send, transcript text present         → DM "(auto-relay) <text>"
//                                              (the genuine "talked to the
//                                              transcript instead of
//                                              replying" miss)
//   no send, no text, react-only             → exit clean (intentional ack)
//   no send, no text, no tool, first time    → {decision:"block"} retry
//   no send, no text, no tool, re-entry      → DM enriched diagnostic
//
// A "send" is reply OR edit_message — react / download_attachment don't
// count, since a 👍 isn't a text answer. A react on the newest inbound is
// still an ANSWER (reactedNewest), just not a send: a react on an older
// message answers nothing and must keep relaying, so it is not folded in. Deciding at the turn level
// (did the agent reach the proper channel at all?) rather than
// per-text-block is what stops preambles and end-of-turn summaries
// leaking out after the real reply.
//
// Loop safety (three layers — any one is sufficient):
//   1. payload.stop_hook_active=true set by the harness on Stop re-invocation.
//   2. /tmp/5dive-stopblock-<sha1(transcript_path)>.lock written when we
//      block, removed when re-entry runs. Belt-and-suspenders if the
//      harness flag is ever absent.
//   3. Block decision is only emitted on the empty-text branch.

import { createHash } from 'crypto'
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { setTimeout as sleep } from 'timers/promises'
import { readPayload } from './lib/payload'
import { readEntries, readEntriesFrom, transcriptSize, analyzeTurn, hadTelegramToolCallAfter } from './lib/transcript'
import { sendMessage as deliver, getToken } from './lib/telegram'
import { noteHookSent } from './lib/busyline'
import { isLite, readLiteLang, readAllowance, liteLimitText, recordOpsDetail, LITE_STRINGS, liteAccountUrl, readChannelEnv } from './lib/lite'
import { verifyNotice, verifyRequest } from './lib/verify'
import { endedOnSigninRefusal, endedOnKeyLimit, KEY_LIMIT_NOTICE, SIGNIN_NOTICE } from './lib/signin'
import { onDemoAccount, readDemoKey, claimDemoNotice, demoNoticeText, demoNoticeButtons, demoNoticeMarkup, demoAccountUrl } from './lib/demo-key'
import { inboundLang } from './lib/terms'

// DIVE-5121: on a lite (partner-client) box every line this hook sends is the
// neutral, localized one, and the technical text goes to ops instead. Default
// profile: false, and each send below is what it was.
const LITE = isLite()
import { emitBlock } from './lib/output'
import { TG_TOOL_PREFIX, signalTurnEnded, stateDir } from './lib/paths'
import { getCallerChat, type CallerChat } from './lib/access'
import { parseResetEpoch } from './lib/time'
import type { HookPayload, TranscriptEntry, TranscriptContentBlock } from './lib/types'

// DIVE-7434: this hook's own deadline, under hooks.json's 10s. Claude Code's
// timeout did not reap a hook the kernel was throttling (one lived 2:56 h),
// so the hook ends itself; bounded transcript reads keep the loop free to fire.
setTimeout(() => process.exit(0), 9_000).unref()

// DIVE-12251: the bridge cannot see a send from this process; told here, it
// does not show (or takes off) its "I'll answer you next" line.
const sendMessage: typeof deliver = async (chatId, ...rest) => {
  const ok = await deliver(chatId, ...rest)
  if (ok) noteHookSent(stateDir(), chatId)
  return ok
}

const payload = await readPayload<HookPayload>()

// Every Stop ends a turn, so tell the long-running MCP server to stop its
// "typing…" loop (and take its status line off the ack) FIRST, before any
// early exit. DIVE-146 introduced the signal for the auto-relay path; since
// DIVE-5419 the loop no longer stops at the first reply, so this signal (and
// stopfailure-notify's) is what ends it on every turn — an a2a turn, a turn
// with no inbound, a re-entered Stop alike. Left below the early exits, a turn
// ending through one of them kept "typing…" up until the ceiling.
signalTurnEnded()

const transcriptPath = payload.transcript_path
if (!transcriptPath || !existsSync(transcriptPath)) process.exit(0)

// Wait for the transcript tail to STABILIZE before reading. claude appends
// the turn's final assistant message async, and Stop can fire before that
// block is flushed to the JSONL. A blind `sleep(50)` then single read was
// the cause of a real miss: the agent answered in transcript text (no reply
// tool), but only the earlier pre-tool narration was on disk when the hook
// read — so the auto-relay sent the narration and dropped the actual answer.
// Poll until the file size stops growing (one quiet interval) or we hit the
// ceiling, so `texts` always includes the genuine final answer. Bounded well
// under the hook's 10s timeout. The size, not the entry count (DIVE-7434):
// readEntries is a tail window, which can gain an entry at the end and drop
// one at the front in the same read.
async function readStableEntries(path: string): Promise<TranscriptEntry[]> {
  const SETTLE_MS = 120
  const MAX_WAIT_MS = 1500
  const deadline = Date.now() + MAX_WAIT_MS
  let size = transcriptSize(path)
  let prevSize = -1
  // Always pay at least one settle interval — the Stop-triggering message is
  // the one most likely to be mid-flush right now.
  do {
    prevSize = size
    await sleep(SETTLE_MS)
    size = transcriptSize(path)
  } while (size !== prevSize && Date.now() < deadline)
  return readEntries(path)
}

const lockKey = createHash('sha1').update(transcriptPath).digest('hex')
const lockFile = join(tmpdir(), `5dive-stopblock-${lockKey}.lock`)

// Stale-lock GC: a lock older than 1h is from a crashed prior run.
if (existsSync(lockFile)) {
  try {
    const ageSec = Date.now() / 1000 - statSync(lockFile).mtimeMs / 1000
    if (ageSec > 3600) unlinkSync(lockFile)
  } catch {
    // ignore
  }
}

const entries = await readStableEntries(transcriptPath)

// Session-limit notice: claude renders the 5h-window / weekly-Max limit as a
// regular assistant message with isApiErrorMessage=true (stop_reason=
// stop_sequence — a graceful turn end, NOT an API error), so StopFailure
// never fires for it and stopfailure-notify.ts is unreachable. Without this
// check, the user sees the agent go silent for hours with no Telegram ping.
//
// Scope:
//   - independent of the "missed Telegram reply" logic below (a turn can both
//     contain a successful reply AND end with the limit notice);
//   - dedupe by transcript entry uuid via sentinel /tmp/5dive-tg-sessionlimit-
//     <sha1(transcript_path)>.uuid so we DM once per limit episode, not on
//     every subsequent Stop;
//   - look at the last few assistant entries only (the limit notice is always
//     at the tail of the latest turn — older episodes shouldn't re-fire).
const SESSION_LIMIT_LOOKBACK = 6
const SESSION_LIMIT_RE = /session.*limit|hit your.*limit|reached your.*limit|usage limit/i

function findSessionLimitEntry(entries: TranscriptEntry[]): { entry: TranscriptEntry; text: string } | null {
  const from = Math.max(0, entries.length - SESSION_LIMIT_LOOKBACK)
  for (let i = entries.length - 1; i >= from; i--) {
    const e = entries[i]
    if (e.type !== 'assistant' || !e.isApiErrorMessage) continue
    const content = e.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content as TranscriptContentBlock[]) {
      if (block.type === 'text' && typeof block.text === 'string' && SESSION_LIMIT_RE.test(block.text)) {
        return { entry: e, text: block.text }
      }
    }
  }
  return null
}

const sessionLimitHit = findSessionLimitEntry(entries)
if (sessionLimitHit && getToken()) {
  const sentinelFile = join(tmpdir(), `5dive-tg-sessionlimit-${lockKey}.uuid`)
  const lastSeenUuid = (() => {
    try { return readFileSync(sentinelFile, 'utf8').trim() } catch { return '' }
  })()
  const thisUuid = (sessionLimitHit.entry as TranscriptEntry & { uuid?: string }).uuid ?? ''
  if (thisUuid && thisUuid !== lastSeenUuid) {
    // Find a chat: the inbound chat from this turn (caller scoping). DIVE-6734:
    // an autonomous turn has none, and nobody asked, so nobody is told — the
    // work resumes by itself after the reset (stopfailure-notify, same rule).
    const callerChat = getCallerChat(entries)
    const targets: CallerChat[] = callerChat ? [callerChat] : []
    if (targets.length > 0) {
      // Compose the DM. Add a parsed time-left when the message carries a
      // reset clue ("resets 9am" / "in 2h"), so the user knows when to expect
      // the agent back; silent fallback if we can't parse one.
      const resetEpoch = parseResetEpoch(sessionLimitHit.text)
      let timeLeft = ''
      if (resetEpoch !== null) {
        const delta = resetEpoch - Math.floor(Date.now() / 1000)
        if (delta <= 0) timeLeft = ' — resumes any moment now.'
        else if (delta < 60) timeLeft = ` — resumes in ${delta}s.`
        else if (delta < 3600) timeLeft = ` — resumes in ${Math.floor(delta / 60)}m.`
        else {
          const h = Math.floor(delta / 3600)
          const m = Math.floor((delta % 3600) / 60)
          timeLeft = m === 0 ? ` — resumes in ${h}h.` : ` — resumes in ${h}h ${m}m.`
        }
      }
      const dm = `⚠️ Session limit hit: ${sessionLimitHit.text.trim()}${timeLeft}`
      // Write sentinel BEFORE sending so a concurrent Stop can't race a
      // duplicate DM through. sendMessage is best-effort; a failed network
      // call still consumes the dedupe slot — that matches our pattern
      // elsewhere (one alert per episode, no auto-retry on transient
      // failure).
      try {
        writeFileSync(sentinelFile, thisUuid)
      } catch {
        // ignore — at worst we send the DM twice on next Stop
      }
      let out = dm
      if (LITE) {
        recordOpsDetail('stop-reply-check', dm)
        out = liteLimitText(readLiteLang(), await readAllowance())
      }
      await Promise.all(targets.map(t => sendMessage(t.chatId, out, t.threadId)))
    }
  }
}

// Re-entry path: harness flagged stop_hook_active. We blocked the previous
// Stop; now decide whether to send a diagnostic.
if (payload.stop_hook_active === true) {
  if (existsSync(lockFile)) {
    let cachedChat = ''
    let cachedMsg = ''
    let cachedOffset = -1
    let cachedThread = ''
    try {
      const parts = readFileSync(lockFile, 'utf8').split('|')
      cachedChat = parts[0] ?? ''
      cachedMsg = parts[1] ?? ''
      // DIVE-7434: a byte offset, written `b<n>`. A bare number is a line
      // count from a pre-0.5.128 lock — unusable as an offset, so it reads as
      // "not recovered" and the diagnostic goes out (once, at the upgrade).
      const m = /^b(\d+)$/.exec(parts[2] ?? '')
      if (m) cachedOffset = parseInt(m[1], 10)
      cachedThread = parts[3] ?? ''
      unlinkSync(lockFile)
    } catch {
      // ignore
    }
    const recovered = cachedOffset >= 0
      ? hadTelegramToolCallAfter(readEntriesFrom(transcriptPath, cachedOffset), 0, TG_TOOL_PREFIX)
      : false
    if (recovered) process.exit(0)
    if (cachedChat && getToken()) {
      let diag = '[5dive] Agent stopped without a Telegram reply and produced no transcript text'
      if (cachedMsg) diag += ` (unanswered message_id=${cachedMsg})`
      diag += '. Retry-after-block already attempted; check journalctl on the host.'
      if (LITE) recordOpsDetail('stop-reply-check', diag)
      await sendMessage(cachedChat, LITE ? LITE_STRINGS[readLiteLang()].failed : diag, cachedThread || undefined)
    }
  }
  process.exit(0)
}

// Normal path: analyze current turn.
const a = analyzeTurn(entries, TG_TOOL_PREFIX)

// DIVE-1323: an inter-agent (a2a) turn's reply belongs on the a2a channel
// (`5dive agent send`), never the paired human's DM — so never auto-relay its
// transcript text or block the Stop for a "missing" human reply. hadInbound is
// already false for such a turn (the guard below would exit too), but assert
// it explicitly so the golden tripwire can lock the invariant against a future
// analyzeTurn refactor that might change turn-boundary detection.
// DIVE-3910: the autonomous-silence notice was REMOVED here (lodar, 2026-09-02:
// "I feel this works wrongly ... I never seen its been useful ... it just confuses
// clients"). It fell back to a human's DM whenever no group topic was configured,
// which is every seat here, so the one shape its own comment called a nag was the
// only shape it ever took. The agent-side silence-watchdog is untouched.

// DIVE-1323 (continued): suppress the human-DM reflex on an inter-agent turn.
if (a.a2aTurn) process.exit(0)

// Proceed only if there was a Telegram inbound this turn and we know which
// chat to send to.
if (!a.hadInbound || !a.lastChatId || !getToken()) process.exit(0)
const chatId = a.lastChatId
const threadId = a.lastThreadId ?? undefined

// (signalTurnEnded() moved to the top of this hook — DIVE-5419.)

// Turn-level rule: if the agent delivered text through the proper channel
// — reply or edit_message — anywhere in this turn, every loose assistant
// transcript block is narration (preamble, progress notes, end-of-turn
// summary), NOT a missed answer. Suppress all auto-relay.
if (a.hadSend) process.exit(0)

// DIVE-4889: a react on the turn's NEWEST inbound answered it (an ack gets a
// 👍, never a reply — our own rule), so the loose text is narration too. The
// 09-11 fix (DIVE-4276) taught only the silence watchdog this; this Stop hook
// kept relaying `(auto-relay) …` on top of the 👍. A react on an OLDER message
// does not set reactedNewest and falls through to the relay below, unchanged.
if (a.reactedNewest) process.exit(0)

// DIVE-8800: the turn ended on an OpenRouter key's own cap ("Key limit
// exceeded", filed by Claude Code under authentication_failed, so the sign-in
// check below used to claim it and told a partner's client to sign in again).
// A partner's client hears her allowance line with its reset day; an agent on a
// my.5dive box's free key the once-per-key demo notice (the stamp StopFailure
// and the server share); an owner that their key hit its limit.
if (endedOnKeyLimit(entries)) {
  const lang = inboundLang(entries) ?? readLiteLang()
  let text: string | null
  let markup: unknown = undefined
  if (onDemoAccount()) {
    const demo = await readDemoKey({ sawKeyLimit: true })
    const claimed = demo.kind === 'used-up' && claimDemoNotice(stateDir(), demo.fingerprint)
    text = claimed ? demoNoticeText(readLiteLang()) : null
    if (claimed) markup = demoNoticeMarkup(demoNoticeButtons(readLiteLang(), demoAccountUrl()))
  } else if (LITE) {
    recordOpsDetail('stop-reply-check', `key limit: ${a.texts.join(' ').slice(0, 200)}`)
    text = liteLimitText(readLiteLang(), await readAllowance())
    const accountUrl = liteAccountUrl(readChannelEnv('TELEGRAM_ACCOUNT_URL'))
    if (accountUrl) markup = { inline_keyboard: [[{ text: LITE_STRINGS[readLiteLang()].accountButton, url: accountUrl }]] }
  } else {
    text = KEY_LIMIT_NOTICE[lang]
  }
  if (text) await sendMessage(chatId, text, threadId, markup)
  process.exit(0)
}

// DIVE-11957: the turn ended on Anthropic asking to verify the account. Not the
// agent's answer, and not a sign-in: the plain line with Anthropic's own link.
const verify = verifyRequest(entries)
if (verify) {
  if (LITE) recordOpsDetail('stop-reply-check', 'account verification required')
  await sendMessage(chatId, verifyNotice(verify.link, inboundLang(entries) ?? readLiteLang()), threadId)
  process.exit(0)
}

// DIVE-7835: the turn ended on Claude Code's own sign-in refusal ("OAuth token
// revoked · Please run /login"). That is not the agent's answer, and the raw
// line means nothing to the owner: say the sign-in stopped working and how to
// sign in again (/login, tappable), in their language. A partner's client has
// no /login: they sign in again from their account page.
if (endedOnSigninRefusal(entries)) {
  const lang = inboundLang(entries) ?? readLiteLang()
  let markup: unknown = undefined
  if (LITE) {
    recordOpsDetail('stop-reply-check', `sign-in refused: ${a.texts.join(' ').slice(0, 200)}`)
    const accountUrl = liteAccountUrl(readChannelEnv('TELEGRAM_ACCOUNT_URL'))
    if (accountUrl) markup = { inline_keyboard: [[{ text: LITE_STRINGS[lang].accountButton, url: accountUrl }]] }
  }
  await sendMessage(chatId, SIGNIN_NOTICE[LITE ? 'client' : 'owner'][lang], threadId, markup)
  process.exit(0)
}

// No reply/edit_message this turn. If the agent produced transcript text,
// it "talked to the transcript instead of replying" — relay it.
if (a.texts.length > 0) {
  const joined = a.texts.join('\n\n').trim()
  if (joined) {
    // A lite client gets the agent's words as a normal message, no tag.
    await sendMessage(chatId, LITE ? joined : `(auto-relay) ${joined}`, threadId)
    process.exit(0)
  }
}

// No text and no real send. A react-only ack is intentional — don't block.
if (a.hadTool) process.exit(0)

// DIVE-5419: the newest inbound was a bare acknowledgement ("ok", "thanks").
// Saying nothing back is the house rule, so blocking the Stop here forced a
// whole extra turn (a full re-read of the conversation) just to place a 👍.
if (a.lastInboundBareAck) process.exit(0)

// Empty-text branch: agent stopped with neither text nor a telegram tool
// call. If a lock already exists, the harness lost re-entry tracking —
// fall through to diagnostic instead of blocking again.
if (existsSync(lockFile)) {
  let cachedChat = ''
  let cachedMsg = ''
  let cachedThread = ''
  try {
    const parts = readFileSync(lockFile, 'utf8').split('|')
    cachedChat = parts[0] ?? ''
    cachedMsg = parts[1] ?? ''
    cachedThread = parts[3] ?? ''
    unlinkSync(lockFile)
  } catch {
    // ignore
  }
  const diagChat = cachedChat || chatId
  const diagThread = (cachedChat ? cachedThread : threadId) || undefined
  const diagMsg = cachedMsg || a.lastMessageId || ''
  let diag = '(auto-relay) Agent stopped without a Telegram reply and produced no transcript text'
  if (diagMsg) diag += ` (unanswered message_id=${diagMsg})`
  diag += '. Retry-after-block already attempted; check journalctl on the host.'
  if (LITE) recordOpsDetail('stop-reply-check', diag)
  await sendMessage(diagChat, LITE ? LITE_STRINGS[readLiteLang()].failed : diag, diagThread)
  process.exit(0)
}

// Write lock with a byte-offset anchor + block the Stop.
const offset = Math.max(0, transcriptSize(transcriptPath))
try {
  writeFileSync(lockFile, `${chatId}|${a.lastMessageId ?? ''}|b${offset}|${threadId ?? ''}`)
} catch {
  // ignore
}

let reason = `You received a Telegram message (chat_id=${chatId}`
if (a.lastMessageId) reason += `, message_id=${a.lastMessageId}`
reason +=
  ') and the turn ended with neither assistant text nor an ' +
  'mcp__plugin_telegram_telegram__{reply,react,edit_message} tool call. ' +
  'Send a reply now before stopping.'
emitBlock(reason)
process.exit(0)
