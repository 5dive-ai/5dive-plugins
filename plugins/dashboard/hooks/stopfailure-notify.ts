#!/usr/bin/env -S bun
// DIVE-6714: StopFailure on a dashboard-paired seat. Before this hook the web
// chat went silent when the agent hit its usage limit (or an Overloaded/5xx
// blip): no notice, and on a seat without Telegram nothing typed 'continue'
// either, so the message waited until a human nudged the pane.
//
// Everything that decides WHAT happened and WHEN it lifts is Telegram's own
// code, run from byte-identical copies (SHARED.txt): classifyFailure,
// resolveResetEpoch, claimNotify (DIVE-122's cooldown that survives respawns),
// the resume lock and the two resume helpers. This file only adds the web chat.
//
//   1. A usage limit or a transient blip, and the person wrote in the web chat
//      this session → ONE notice in that chat per episode (own stamp, so Telegram
//      and the dashboard each get exactly one), sent by the dashboard server
//      from the notice outbox.
//      DIVE-6979: an empty AI balance gets its own notice the same way, and no
//      recovery: retrying cannot clear it, only a top-up does.
//      DIVE-11957: so does Anthropic asking to verify the account, with its link.
//      DIVE-8610: so does an AI server that does not have the agent's model.
//   2. Recovery: when the seat ALSO runs the telegram plugin, its hook owns the
//      resume (one helper per pane, one lock). Otherwise this hook takes the same
//      lock and runs the same helper, telling it to answer the waiting message.
//
// Terms walls and other stops are left alone here: Telegram's hook covers them
// on a seat that has it, and they are outside this row.

import { spawn } from 'child_process'
import { existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { readPayload } from './lib/payload'
import { readEntries, inboundWindow } from './lib/transcript'
import { capturePane, getTmuxContext } from './lib/tmux'
import { classifyFailure, failureMessage, resolveResetEpoch } from './lib/failure'
import { claimNotify, notifyStampPath, pruneStaleNotifyStamps, pruneOldResumeLogs } from './lib/notify-dedup'
import { resumeLogDir, tryAcquireResumeLock } from './lib/resume-lock'
import { answeredAfter, dashboardStateDir, lastDashboardInbound, limitOfferExpiry, noticeLang, noticeText, signalTurnEnded, writeLimitOffer, writeNotice, writeOutbox } from './lib/dashboard-chat'
import { cliRead, readSwitchAccount, switchLabel, waitLabel } from './lib/limit-switch'
import { textLang } from './lib/terms'
import { isLite, liteLimitText, readAllowance, readLiteLang, recordOpsDetail } from './lib/lite'
import { verifyNotice, verifyRequest } from './lib/verify'
import type { HookPayload } from './lib/types'

// DIVE-7434: this hook's own deadline, under hooks.json's 10s. Claude Code's
// timeout did not reap a hook the kernel was throttling (one lived 2:56 h),
// so the hook ends itself; bounded transcript reads keep the loop free to fire.
setTimeout(() => process.exit(0), 9_000).unref()

const log = (s: string) => console.error(`[dashboard-stopfailure] ${s}`)

const payload = await readPayload<HookPayload>()
// DIVE-6715: a failed turn is still a finished one; the chat stops showing "working".
signalTurnEnded()
const raw = JSON.stringify(payload)
const msg = failureMessage(payload)
const pane = capturePane()
const kind = classifyFailure(payload, raw, pane)
const classified = kind.isRateLimit || kind.isTransientApiError || kind.isOutOfCredit || kind.isModelRefused
const transcriptPath = payload.transcript_path
// inboundWindow: the notice goes to the newest web-chat message, which may
// predate the current turn (DIVE-7434).
const first = transcriptPath ? readEntries(transcriptPath, inboundWindow) : []
const verify = classified || kind.isTermsNotAccepted ? null : verifyRequest(first, payload)
if (!classified && !verify) {
  log('not a usage limit, a transient error, an empty balance, a refused model or an account to verify — nothing to do here')
  process.exit(0)
}
const noticeKind = verify ? 'verify' : kind.isOutOfCredit ? 'credit' : kind.isModelRefused ? 'model' : kind.isRateLimit ? 'ratelimit' : 'transient'
// DIVE-6979: on a partner box a 402 can be the client's own used-up allowance
// (the box key's cap, DIVE-5111); that one keeps the limit line, as Telegram's does.
const lite = isLite()
const allowance = lite && kind.isOutOfCredit ? await readAllowance() : null
const ownCapUsedUp = allowance?.kind === 'capped' && allowance.pctLeft === 0
if (lite && kind.isOutOfCredit) recordOpsDetail('stopfailure', `out of AI credit: ${msg}`)
if (lite && kind.isModelRefused) recordOpsDetail('stopfailure', `AI server refused the model: ${msg}`)

const { resetEpoch, entries, monthly } = await resolveResetEpoch(payload, msg, pane, kind.isRateLimit, first, inboundWindow)

const inbound = lastDashboardInbound(entries)
const pending = inbound !== null && !answeredAfter(entries, inbound.index)
const tmuxCtx = getTmuxContext()

// Which seat this is, for the stamp: the tmux session is "agent-<name>".
const agent = (tmuxCtx?.target.split(':')[0] ?? '').replace(/^agent-/, '') || (process.env.USER ?? '').replace(/^agent-/, '') || 'unknown'

// --- 1. the notice, once per episode ----------------------------------------
// Own dir, so this stamp never swallows (or is swallowed by) Telegram's: a seat
// on both channels gets one notice in each. Keyed like Telegram's: kind, and
// for a usage limit the reset, so a NEW wall notifies again.
const stampDir = join(dashboardStateDir(), 'notify')
// claimNotify needs the dir: without it every claim reads as a lost race and
// the notice is never sent.
try { mkdirSync(stampDir, { recursive: true, mode: 0o700 }) } catch {}
const stamp = notifyStampPath(stampDir, `${agent}:${noticeKind}`, kind.isRateLimit ? resetEpoch : null)
const claim = claimNotify(stamp, Date.now())
log(`${noticeKind} dedup: ${claim.send ? 'SEND' : 'suppress'} (${claim.reason}) reset=${resetEpoch ?? 'null'} chat=${inbound?.chatId ?? '(none)'}`)
if (claim.send) {
  pruneStaleNotifyStamps(stampDir, Date.now())
  if (inbound) {
    // The language they wrote in; else, on a partner box, the client's.
    const lang = lite ? (textLang(inbound.text) ?? readLiteLang()) : noticeLang(inbound)
    const text = noticeKind === 'verify'
      ? verifyNotice(verify?.link ?? null, lang)
      : ownCapUsedUp && allowance
      ? liteLimitText(lang, allowance)
      : noticeText(noticeKind, resetEpoch, Math.floor(Date.now() / 1000), lang, lite)
    // DIVE-9477: a usage limit on an owner's box, when another account of this AI has room: the same words,
    // plus «Switch to <account>» and «Wait for reset» (the app's buttons need two). The server answers the tap
    // (takeLimitOffer). No such account, or no answer inside the budget: the notice is exactly as before.
    let other: string | null = null
    if (kind.isRateLimit && !lite) {
      const budgetMs = Math.min(4000, 7500 - Math.round(performance.now()))
      other = budgetMs >= 800 ? await readSwitchAccount({ agent, type: 'claude', read: cliRead, budgetMs }) : null
      log(`switch offer: ${other ?? 'none'} (budget ${budgetMs}ms)`)
    }
    if (other) {
      const id = `lsw-${Date.now()}-${process.pid}`
      const labels: [string, string] = [switchLabel(other, lang), waitLabel(lang)]
      writeLimitOffer({ id, chatId: inbound.chatId, account: other, lang, labels, expiresAt: limitOfferExpiry(resetEpoch, Date.now()) })
      const file = writeOutbox('stopfailure', { chat_id: inbound.chatId, text, question: { id, options: labels.map(label => ({ label })) } })
      log(`notice queued with a switch to ${other} ${file}`)
    } else {
      const file = writeNotice(inbound.chatId, text)
      log(`notice queued ${file}`)
    }
  } else {
    log('no web-chat message this session — no notice')
  }
}

// --- 2. recovery --------------------------------------------------------------
if (kind.isOutOfCredit) {
  log('out of AI credit — nothing to resume until it is topped up')
  process.exit(0)
}
if (kind.isModelRefused) {
  log('the AI server refused the model — nothing to resume until the model is fixed')
  process.exit(0)
}
if (verify) {
  log('Anthropic wants the account verified — nothing to resume until it is')
  process.exit(0)
}
if (!tmuxCtx) {
  log('no tmux pane — nothing to resume')
  process.exit(0)
}
if (telegramEnabled()) {
  log('telegram plugin is on this seat — its hook owns the resume')
  process.exit(0)
}
// DIVE-1107's rule, as in Telegram's hook: the helper spawn rides the same
// per-episode claim as the notice, so a release/re-trigger loop cannot chain
// helpers. Then the shared lock: one helper per pane, whoever runs it.
if (!claim.send) process.exit(0)
const dir = resumeLogDir()
const lockPath = join(dir, 'resume.lock')
if (!tryAcquireResumeLock(lockPath)) {
  log('a resume helper already holds the lock')
  process.exit(0)
}
const helper = join(import.meta.dir, kind.isRateLimit ? 'resume-after-reset.ts' : 'resume-after-error.ts')
if (!existsSync(helper)) {
  try { unlinkSync(lockPath) } catch {}
  process.exit(0)
}
// No Telegram chats to ping: the helper only drives the pane. It types "continue
// and reply to the latest message" when the web chat is waiting (resume-prompt.ts).
const args = kind.isRateLimit
  ? [helper, String(resetEpoch ?? 0), tmuxCtx.socket, tmuxCtx.target, '', lockPath, transcriptPath ?? '', monthly ? 'monthly' : '']
  : [helper, tmuxCtx.socket, tmuxCtx.target, '', lockPath, transcriptPath ?? '']
pruneOldResumeLogs(dir, Date.now())
const out = openSync(join(dir, `resume-dashboard-${Math.floor(Date.now() / 1000)}-${process.pid}.log`), 'a')
const child = spawn(process.env.DASHBOARD_RESUME_BUN ?? 'bun', args, {
  detached: true,
  stdio: ['ignore', out, out],
  env: { ...process.env, ...(pending ? { RESUME_PENDING_REPLY: '1' } : {}) },
})
child.unref()
log(`resume helper started (${kind.isRateLimit ? 'reset' : 'error'}) pending_reply=${pending}`)
process.exit(0)

// Is the telegram plugin enabled for this seat? Its own StopFailure hook then
// runs the resume, and a second helper would type into the same pane.
function telegramEnabled(): boolean {
  try {
    const s = JSON.parse(readFileSync(join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json'), 'utf8'))
    return s?.enabledPlugins?.['telegram@5dive-plugins'] === true
  } catch {
    return false
  }
}
