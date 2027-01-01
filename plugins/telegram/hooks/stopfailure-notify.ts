#!/usr/bin/env -S bun
// StopFailure hook: relay failure info to Telegram. For rate-limit failures,
// fork the resume-after-reset helper which owns the full recovery flow
// (auto-press "1" on the menu, wait for reset, type "continue", ping). The
// hook itself stays short — well under its 10s timeout — because all the
// slow parts (menu polling, long wait) live in the detached helper.
//
// Auto-registered via the plugin manifest (hooks/hooks.json). Reads
// TELEGRAM_BOT_TOKEN from the inherited env (set by whatever launched
// claude: a 5dive-agent systemd unit, a claude-always-on user unit /
// launchd plist, an interactive shell that sourced
// ~/.claude/channels/telegram/.env, etc).

import { spawn, spawnSync } from 'child_process'
import { existsSync, mkdirSync, openSync, writeSync, closeSync, statSync, unlinkSync, writeFileSync, renameSync, readdirSync } from 'fs'
import { homedir } from 'os'
import { join, basename } from 'path'
import { stateDir, signalTurnEnded } from './lib/paths'
import { readPayload } from './lib/payload'
import { readEntries, inboundWindow } from './lib/transcript'
import { getOwnerChatIds, getCallerChat, type CallerChat } from './lib/access'
import { sendMessage as deliver } from './lib/telegram'
import { noteHookSent } from './lib/busyline'
import { capturePane, getTmuxContext } from './lib/tmux'
import { resumePrompt } from './lib/resume-prompt'
import { claimNotify, notifyStampPath, pruneStaleNotifyStamps, pruneOldResumeLogs, type DedupResult } from './lib/notify-dedup'
import type { HookPayload } from './lib/types'
import { wallRotate, readActiveAccount, type Run } from './lib/wall-rotate'
import { cliRead, readSwitchAccount, switchCallbackData, switchLabel } from './lib/limit-switch'
import { isLite, readLiteLang, readAllowance, liteLimitText, liteAccountUrl, readChannelEnv, recordOpsDetail, LITE_STRINGS } from './lib/lite'
import { inboundLang, TERMS_NOTICE } from './lib/terms'
import { classifyFailure, failureMessage, resolveResetEpoch, CREDIT_NOTICE } from './lib/failure'
import { endedOnSigninRefusal, endedOnKeyLimit, endedOnOrgRefusal, isOrgRefusalPayload, isSigninPayload, KEY_LIMIT_NOTICE, ORG_REFUSAL_NOTICE, SIGNIN_NOTICE } from './lib/signin'
import { verifyNotice, verifyRequest } from './lib/verify'
import { RESUME_LOCK_TTL_MS, resumeLogDir as makeResumeLogDir, tryAcquireResumeLock } from './lib/resume-lock'
import { onDemoAccount, readDemoKey, isKeyLimitText, claimDemoNotice, releaseDemoNotice, demoNoticeText, demoNoticeButtons, demoNoticeMarkup, demoAccountUrl } from './lib/demo-key'

// DIVE-12251: the bridge cannot see a send from this process (stop-reply-check, same rule).
const sendMessage: typeof deliver = async (chatId, ...rest) => {
  const ok = await deliver(chatId, ...rest)
  if (ok) noteHookSent(stateDir(), chatId)
  return ok
}

// DIVE-7434: this hook's own deadline, under hooks.json's 10s. Claude Code's
// timeout did not reap a hook the kernel was throttling (one lived 2:56 h),
// so the hook ends itself; bounded transcript reads keep the loop free to fire.
setTimeout(() => process.exit(0), 9_000).unref()

const payload = await readPayload<HookPayload>()
const msg = failureMessage(payload)

const raw = JSON.stringify(payload)

// Headroom thresholds for the burst-vs-quota reclassification below. A real
// quota exhaustion reports ~100% on the account's 5h/7d window; a transient
// burst (many agents sharing one account momentarily exceed the per-minute
// cap) leaves it well below. Require a recent sample — a stale cache can't
// disprove a fresh spike — so we only suppress rotation on positively-fresh,
// positively-low usage and otherwise fail safe to the existing behavior.
const HEADROOM_PCT = 90
const FRESH_USAGE_MAX_AGE_S = 15 * 60

const transcriptPath = payload.transcript_path
// inboundWindow: getCallerChat below routes on the newest inbound, which may
// predate the current turn (DIVE-7434).
let entries = transcriptPath ? readEntries(transcriptPath, inboundWindow) : []

// Capture the pane up front. Two uses:
//   1. Scrape "API Error: 529 ..." for non-rate-limit failures (payload only
//      carries the high-level reason; the API status line appears only in
//      claude's pane output).
//   2. Last-resort fallback for the rate-limit reset time.
//
// Not the primary source for rate-limit timing: when claude shows the
// "Stop and wait" menu, the pane switches to the alternate screen and
// the preceding "resets Xpm (TZ)" line disappears from `tmux capture-pane`.
// The transcript captures that line as a structured synthetic message
// (error="rate_limit", isApiErrorMessage=true) and is immune.
const pane = capturePane()

// Which failure this is (lib/failure.ts, shared with the dashboard plugin's
// hook): a usage limit, a transient Overloaded/5xx/429 blip, or DIVE-6678's
// terms wall, which leaves both recovery flows and gets its own notice.
// `let`: the headroom check below may reclassify a burst 429 out of the
// rate-limit branch into the transient one.
const kind = classifyFailure(payload, raw, pane)
const isTermsNotAccepted = kind.isTermsNotAccepted
const isOutOfCredit = kind.isOutOfCredit
let isRateLimit = kind.isRateLimit
let isTransientApiError = kind.isTransientApiError
// DIVE-7835: the account turned the turn away for its sign-in (revoked or
// expired). Not a limit, not a blip: nothing clears it but signing in again.
// DIVE-8800: an OpenRouter key's own cap ("Key limit exceeded", which Claude
// Code files under authentication_failed) is a limit, never a sign-in.
const isKeyLimit =
  !isTermsNotAccepted && !isOutOfCredit && !isRateLimit &&
  (isKeyLimitText(raw) || endedOnKeyLimit(entries))
// DIVE-11957: Anthropic wants the account verified (verification_required). The
// sign-in works, so neither /login nor the bare code helps: the owner gets the link.
const verify =
  !isTermsNotAccepted && !isOutOfCredit && !isRateLimit && !isTransientApiError && !isKeyLimit
    ? verifyRequest(entries, payload)
    : null
// DIVE-10106: the company switched the sign-in off (oauth_org_not_allowed). Same
// path as a sign-in refusal (one stamp, one DM), its own words: /login cannot fix it.
const isOrgRefused =
  !verify && !isTermsNotAccepted && !isOutOfCredit && !isRateLimit && !isTransientApiError && !isKeyLimit &&
  (isOrgRefusalPayload(payload) || endedOnOrgRefusal(entries))
const isSigninRefused = isOrgRefused || (
  !verify && !isTermsNotAccepted && !isOutOfCredit && !isRateLimit && !isTransientApiError && !isKeyLimit &&
  (isSigninPayload(payload) || endedOnSigninRefusal(entries)))
const SIGNIN_LINES = isOrgRefused ? ORG_REFUSAL_NOTICE : SIGNIN_NOTICE

// Memoized active-account cache for resolveActiveAccount(). Declared here at
// module top — NOT next to its function below — because resolveActiveAccount is
// called from top-level code (the headroom check + the DIVE-122 dedup gate) that
// runs before that function's textual position; a `let` beside the function
// would be in the temporal dead zone at call time (ReferenceError). undefined =
// not yet fetched; null = fetched-but-unknown; string = the account name.
let _activeAccount: string | null | undefined
// The CLI runner resolveActiveAccount and tryRotate pass to lib/wall-rotate.ts.
// Same rule as the memo above: a `const` beside those functions is still in the
// TDZ when the top-level headroom check calls them, which threw on every usage
// limit with a tmux pane from 0.5.95 on (DIVE-6121's move never ran, no DM sent).
const runCli: Run = (cmd, args, timeoutMs) => spawnSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs })
// The resume-lock TTL now lives in lib/resume-lock.ts with the lock itself
// (DIVE-6714). Beside that function it was once in the TDZ: the throw landed in
// the function's own catch, so a fresh lock never held.
void RESUME_LOCK_TTL_MS

// Resolve an unlock/reset epoch (lib/failure.ts): payload → transcript (re-read
// for ~2s on a usage limit, the flush race) → message text → pane.
const resolved = await resolveResetEpoch(payload, msg, pane, isRateLimit, entries, inboundWindow)
const resetEpoch: number | null = resolved.resetEpoch
const resetMonthly: boolean = resolved.monthly
entries = resolved.entries

// Time-left string for the DM.
let timeLeft = ''
if (resetEpoch !== null) {
  const delta = resetEpoch - Math.floor(Date.now() / 1000)
  if (delta <= 0) timeLeft = 'any moment now'
  else if (delta < 60) timeLeft = `${delta}s`
  else if (delta < 3600) timeLeft = `${Math.floor(delta / 60)}m`
  else {
    const h = Math.floor(delta / 3600)
    const m = Math.floor((delta % 3600) / 60)
    timeLeft = m === 0 ? `${h}h` : `${h}h ${m}m`
  }
}

const tmuxCtx = getTmuxContext()

// --- Burst-vs-quota reclassification -------------------------------------
// A short-term burst 429 (`rate_limit_error` — several agents sharing one
// account momentarily exceed the per-minute request cap) and a real 5h/7d
// quota exhaustion BOTH stringify to a payload matching the usage-limit regex
// above. Only the latter actually parks the account; the burst clears in
// seconds. Rotating on a burst falsely cools a healthy account, mis-attributes
// a stray reset time (e.g. a subprocess's "session limit · resets 4am" line
// scraped from the pane), and cascades across accounts as each freshly-swapped
// one keeps bursting. So when we can POSITIVELY confirm the active account
// still has real headroom, treat it as a transient error: retry 'continue'
// with backoff instead of rotating / waiting out a reset we'll never hit.
// Uncertain (CLI error, stale/missing sample, at-limit) → leave as a rate
// limit and fall through to the existing rotate/wait behavior.
if (isRateLimit && tmuxCtx && activeAccountHasHeadroom()) {
  isRateLimit = false
  isTransientApiError = true
}

// Build the DM text. Advertise auto-resume only when BOTH reset epoch AND
// tmux context are present — that's when the resume fork below will run.
let text: string
if (isTermsNotAccepted) {
  // The language the owner last wrote in, else the box's client language.
  text = TERMS_NOTICE[inboundLang(entries) ?? readLiteLang()]
} else if (isOutOfCredit) {
  // DIVE-6979: the owner pays for the account (a lite client's text is set below).
  text = CREDIT_NOTICE.owner[inboundLang(entries) ?? readLiteLang()]
} else if (isRateLimit) {
  if (timeLeft && tmuxCtx) {
    text = `Usage limit hit — resumes in ${timeLeft}. Will auto-press the menu and type 'continue' when the limit lifts.`
  } else if (tmuxCtx) {
    // Couldn't read a reset time, but we still have a pane to drive — the
    // helper below polls and resumes on its own, so this is NOT a dead end.
    text = `Usage limit hit — couldn't read the reset time. I'll keep retrying and resume automatically once it lifts.`
  } else if (timeLeft) {
    text = `Usage limit hit — resumes in ${timeLeft}.`
  } else {
    text = 'Usage limit hit — waiting for reset.'
  }
} else if (isKeyLimit) {
  // DIVE-8800: the owner's key hit its own cap. A lite client's line is set below.
  text = KEY_LIMIT_NOTICE[inboundLang(entries) ?? readLiteLang()]
} else if (verify) {
  text = verifyNotice(verify.link, inboundLang(entries) ?? readLiteLang())
} else if (isSigninRefused) {
  // DIVE-7835: never the raw "Please run /login"; /login here signs in this agent's own account.
  text = SIGNIN_LINES.owner[inboundLang(entries) ?? readLiteLang()]
} else if (isTransientApiError) {
  // Transient server-side blip — an Overloaded/5xx, or a 429 "temporarily
  // limiting requests" that's explicitly NOT a usage limit. It self-clears on
  // retry, so lead with the reassuring framing (not "stopped with an error")
  // and surface the underlying API line. The resume-after-error helper drives
  // 'continue' with backoff when we have a pane to type into.
  const apiLine = pane?.split('\n').map(l => l.trim()).find(l => /^API Error:/i.test(l))
  const detail = apiLine ?? msg
  const recovery = tmuxCtx ? "Auto-retrying 'continue' with backoff." : 'Will resume on the next turn.'
  text = `Transient API throttle/overload — NOT a usage limit. ${recovery}\n${detail}`
} else {
  text = `The agent stopped with an error: ${msg}`
  if (pane) {
    const apiErr = pane.match(/API Error:\s+(?:\d+|Overloaded)[^.-]*/gi)?.pop()
    if (apiErr) text += `\n${apiErr}`
  }
}

// DIVE-5121: the split on a lite (partner-client) box. The client gets one
// neutral line in their language: the allowance line for a limit, else "try
// again in a minute", with the account button when the box has an account URL.
// The technical text built above goes to ops (stderr + the channel's
// ops-failures.jsonl) and never to the client. Default profile: markup stays
// undefined and text is untouched, so the sends below are what they were.
const LITE = isLite()
let markup: unknown = undefined
// DIVE-6979: a 402 on a partner box can also be the box key's own cap, the
// client's allowance (DIVE-5111), which is theirs, with its reset day, and keeps
// the limit line. Only a positive read of a used-up cap says so; anything else
// is the funder's empty account. Read once: each read may take its 4s timeout.
const allowance = LITE && isOutOfCredit ? await readAllowance() : null
const ownCapUsedUp = allowance?.kind === 'capped' && allowance.pctLeft === 0
if (LITE && isTermsNotAccepted) {
  // The client is the one who connected the login, so the notice is theirs.
  recordOpsDetail('stopfailure', `terms not accepted: ${msg}`)
} else if (LITE && isOutOfCredit && !ownCapUsedUp) {
  // DIVE-6979: the partner's account is empty, not the client's allowance. The
  // client hears that the funder was told (the API's balance watch tells them);
  // the raw 402 stays in the ops log.
  recordOpsDetail('stopfailure', `out of AI credit: ${msg}`)
  text = CREDIT_NOTICE.client[readLiteLang()]
} else if (LITE && verify) {
  // DIVE-11957: the client connected the login, so the link is theirs (text set above).
  recordOpsDetail('stopfailure', `account verification required: ${msg}`)
} else if (LITE && isSigninRefused) {
  // DIVE-7835: the client signs in again from their account page (no /login there).
  recordOpsDetail('stopfailure', `sign-in refused: ${msg}`)
  const lang = readLiteLang()
  text = SIGNIN_LINES.client[inboundLang(entries) ?? lang]
  const accountUrl = liteAccountUrl(readChannelEnv('TELEGRAM_ACCOUNT_URL'))
  if (accountUrl) markup = { inline_keyboard: [[{ text: LITE_STRINGS[lang].accountButton, url: accountUrl }]] }
} else if (LITE) {
  recordOpsDetail('stopfailure', text)
  const lang = readLiteLang()
  // DIVE-6979: an out-of-credit that reached here is the client's own used-up cap.
  const limitHit = isRateLimit || isOutOfCredit || /key limit exceeded|insufficient credits|more credits/i.test(raw)
  // DIVE-7641: a usage limit with a known reset says when; "I'll continue" only
  // when the resume helper below will run (the same test as the owner's DM).
  const reset = isRateLimit && resetEpoch !== null ? { epoch: resetEpoch, resumes: !!tmuxCtx } : undefined
  text = limitHit ? liteLimitText(lang, allowance ?? (await readAllowance()), reset) : LITE_STRINGS[lang].failed
  const accountUrl = liteAccountUrl(readChannelEnv('TELEGRAM_ACCOUNT_URL'))
  if (limitHit && accountUrl) markup = { inline_keyboard: [[{ text: LITE_STRINGS[lang].accountButton, url: accountUrl }]] }
}

// DIVE-5256: an agent on the box's demo account whose key is used up says so
// ONCE per key, in plain words, with Connect — on any profile. The claim is the
// same O_EXCL stamp the server's check takes, so whichever fires first sends
// and every later failed turn on that key sends nothing at all (not even the
// generic line above). Any other agent or failure: untouched.
let demoFingerprint: string | null = null
if (onDemoAccount()) {
  const demo = await readDemoKey({ sawKeyLimit: isKeyLimit })
  if (demo.kind === 'used-up') {
    if (!claimDemoNotice(stateDir(), demo.fingerprint)) {
      console.error('[stopfailure-notify] demo key used up — notice already sent for this key, staying quiet')
      signalTurnEnded()
      process.exit(0)
    }
    demoFingerprint = demo.fingerprint
    const lang = readLiteLang()
    text = demoNoticeText(lang)
    markup = demoNoticeMarkup(demoNoticeButtons(lang, demoAccountUrl()))
  }
}

// Caller-only narrowing: the notice goes to the chat (and forum topic) the
// user actually wrote from. DIVE-6734: on an autonomous turn (no telegram
// inbound in the transcript — heartbeat, task, cron) nobody asked, so nobody is
// told: no usage-limit, throttle or rotation notice at all, and the work resumes
// on its own after the reset. It used to post in the agent's bound group topic
// (lodar 2026-10-22: "noone asked an agent directly yet it spams usage limit hit
// in group"). Two notices still go out, to the seat's owner(s) by DM and never
// to a group, because nothing resumes until the owner acts: the demo key's
// "out of free usage" with its account buttons (DIVE-5256), and the terms wall
// (DIVE-6678). Owners, not every allowed chat (DIVE-6518).
let targets: CallerChat[]
// DIVE-4401: which rung we landed on, for the route trace below — the first
// thing you need to know when an operator says the notice never arrived.
let routeKind: 'caller' | 'owners' | 'autonomous-silent'
const callerChat = getCallerChat(entries)
if (callerChat) {
  targets = [callerChat]
  routeKind = 'caller'
} else if (demoFingerprint !== null || isTermsNotAccepted || (isOutOfCredit && !LITE)) {
  // DIVE-6979: an owner's empty balance is theirs to top up, and nothing
  // resumes until they do, so an autonomous turn tells them too.
  targets = getOwnerChatIds().map(chatId => ({ chatId }))
  routeKind = 'owners'
} else {
  targets = []
  routeKind = 'autonomous-silent'
}
const fmtTarget = (t: CallerChat) => (t.threadId ? `${t.chatId}:${t.threadId}` : t.chatId)

// For a recoverable rate limit (we have a pane to drive), claim the per-agent
// resume lock BEFORE notifying. If it's already held, a helper is mid-recovery
// and this StopFailure is just the poll loop's "continue" bouncing off the
// still-active limit — stay silent (no duplicate DM, no second helper) and let
// the running helper see it through. The lock dir doubles as the helper's log
// dir. The lock auto-expires (mtime TTL) so a crashed helper can't wedge
// recovery forever.
//
// The same lock serializes BOTH recovery flows (usage-limit and transient
// API error) — only one helper should drive the pane at a time.
//
// DIVE-6734: a held lock no longer silences a CALLER who has not been told. An
// autonomous episode now notifies nobody, so when someone writes to the agent
// while its helper is still waiting out the limit, that person is the first to
// hear of it. The "already told" record is per target and lives as long as the
// episode's lock (claimTold below), so the helper's own 'continue' bouncing in a
// caller's session still stays silent, however long the wait was.
const needsRecovery = (isRateLimit || isTransientApiError) && !!tmuxCtx
let lockPath: string | null = null
let resumeLogDir = ''
let lateCaller = false
if (needsRecovery) {
  resumeLogDir = makeResumeLogDir()
  lockPath = join(resumeLogDir, 'resume.lock')
  if (tryAcquireResumeLock(lockPath)) {
    clearTold(resumeLogDir)
  } else {
    if (routeKind !== 'caller' || !claimTold(resumeLogDir, fmtTarget(targets[0]))) process.exit(0)
    // Told the caller below; the running helper keeps the lock and the pane.
    lateCaller = true
    lockPath = null
  }
}

// --- Multi-account auto-rotation (opt-in) --------------------------------
// For a real usage limit with a pane to drive, if this agent has rotation
// enabled and an eligible backup account, swap to it and resume THIS session
// on the new credentials instead of waiting out the reset. Reuses
// 5dive-agent-start's one-shot resume marker (the same mechanism /resume
// uses). Falls through to the normal wait-for-reset helper below when rotation
// is off or nothing is eligible (all cooling / none configured). We hold the
// resume lock here, so a concurrent StopFailure can't double-rotate.
if (needsRecovery && isRateLimit && tmuxCtx && lockPath) {
  const rot = tryRotate(resetEpoch)
  if (rot) {
    const rotText =
      `Usage limit hit on '${rot.from}' — rotating to '${rot.to}' and resuming this session on the new account.`
    // DIVE-5121: a lite client does not hear about accounts; the rotation is
    // invisible continuity, recorded for ops.
    if (LITE) recordOpsDetail('stopfailure', rotText)
    else await Promise.all(targets.map(t => sendMessage(t.chatId, rotText, t.threadId)))
    // The notice is out and nothing more will be typed from this turn — clear the
    // indicator before the exit below tears the process down.
    signalTurnEnded()
    // The rotate scheduled a deferred unit restart that relaunches with
    // `claude --resume <id>` on the new creds — no wait-helper needed. The
    // restart tears this process down; the next episode reclaims the
    // dead-PID resume lock.
    process.exit(0)
  }
}

// DIVE-122 / DIVE-901: dedup the StopFailure DM across respawns. claude runs
// under a systemd unit (KillMode=control-group + Restart=on-failure/RestartSec=3):
// on a stop it exits, systemd tears down the cgroup — killing the detached resume
// helper — and respawns claude, which re-hits the SAME failure and re-fires this
// hook. The resume.lock above only dedups while a helper is ALIVE heartbeating it,
// so once it's killed every respawn re-DMs. This stamp is helper-independent — the
// respawns themselves are the heartbeat — so it collapses the storm to ONE DM per
// episode (sliding window; keyed account+resetEpoch for usage limits).
//
// DIVE-901: this originally gated ONLY the usage-limit path. A persistent
// transient API error (or a hard crash) respawn-loops identically — the transient
// path acquires a fresh resume.lock each respawn (the prior helper was cgroup-
// killed, so the lock is stale/gone), re-DMs, and spawns another helper. That
// fired ~550 identical "Transient API throttle" DMs in a 4-min window. So gate
// EVERY DM path here, keyed by episode KIND ('ratelimit' | 'transient' | 'stop')
// so a genuinely different failure kind still notifies, while any single kind's
// respawn storm collapses to one DM per cooldown window. Kept message-independent
// (like the usage-limit key already was): distinct errors of the same kind within
// the window collapse — an acceptable tradeoff against a 550-message storm.
const notifyKind = isTermsNotAccepted ? 'terms' : isOutOfCredit ? 'credit' : isRateLimit ? 'ratelimit' : isKeyLimit ? 'keylimit' : isTransientApiError ? 'transient' : verify ? 'verify' : isSigninRefused ? 'signin' : 'stop'
let shouldSend = true
{
  const dir = resumeLogDir || makeResumeLogDir()
  const account = resolveActiveAccount() ?? (tmuxCtx ? deriveAgentName(tmuxCtx.target) : null) ?? 'unknown'
  // resetEpoch only meaningfully partitions usage-limit episodes; other kinds
  // ride the stable 'noepoch' sliding window. Fold the kind into the account
  // token so the three kinds get independent stamps.
  // DIVE-6734: the route is in the key too, so a silent autonomous episode
  // cannot use up the stamp of the caller who writes in the next half hour.
  const routeTag = routeKind === 'caller' ? fmtTarget(targets[0]) : routeKind
  const stamp = notifyStampPath(dir, `${account}:${notifyKind}:${routeTag}`, isRateLimit ? resetEpoch : null)
  // A late caller was already claimed, once, by claimTold above.
  const res: DedupResult = lateCaller ? { send: true, reason: 'first' } : claimNotify(stamp, Date.now())
  // DIVE-5256: the demo notice has its own once-per-key claim, taken above;
  // a recent unrelated notice of the same kind must not swallow it.
  shouldSend = res.send || demoFingerprint !== null
  // This episode's lock now covers whoever we are about to tell.
  if (shouldSend && lockPath) targets.forEach(t => claimTold(dir, fmtTarget(t)))
  // One-line stderr trace (lands in the resume log) so we can see hits vs sends.
  console.error(`[stopfailure-notify] ${notifyKind} dedup: ${res.send ? 'SEND' : 'suppress'} (${res.reason}) account=${account} reset=${resetEpoch ?? 'null'}`)
  if (res.send) pruneStaleNotifyStamps(dir, Date.now())
}

let demoFallbackOk = false
if (shouldSend) {
  // DIVE-4401: trace the route and the OUTCOME of every send. Before this the
  // hook logged its dedup decision and nothing else, so "the bot never sent it"
  // could not be separated from "the bot sent it to a topic you were not
  // reading" or "Telegram rejected it" — three symptoms with three different
  // fixes and, until now, one indistinguishable silence.
  console.error(`[stopfailure-notify] route=${routeKind} targets=${targets.map(fmtTarget).join(',') || '(none)'}`)
  // DIVE-4401 (iteration 3): zero targets is the row's own symptom in its purest
  // form — the hook decided to SEND, transmitted nothing, and exited 0 looking
  // successful. There is no fallback to reach for (the owners rung IS the
  // fallback, and it came back empty), so the only thing left to do is say the
  // notice was lost, the way the 'nowhere to fall back to' branch does.
  if (targets.length === 0 && routeKind !== 'autonomous-silent') {
    console.error('[stopfailure-notify] no paired chat configured — usage-limit notice NOT sent (lost)')
  }
  // DIVE-9477: a usage limit told to the person who wrote, on an owner's box, gets ONE button when another
  // account of this AI has room left: «Switch to <account>». The tap is the server's (lsw:<account>: the
  // /account switch, then this conversation resumed). No such account, or no answer inside the budget: markup
  // stays what it was and the notice goes out as before. Never on a partner box (accounts are not the client's).
  if (isRateLimit && !LITE && demoFingerprint === null && routeKind === 'caller' && markup === undefined) {
    const budgetMs = Math.min(4000, 7500 - Math.round(performance.now()))
    const other = budgetMs >= 800
      ? await readSwitchAccount({ active: resolveActiveAccount(), type: 'claude', read: cliRead, budgetMs })
      : null
    console.error(`[stopfailure-notify] switch offer: ${other ?? 'none'} (budget ${budgetMs}ms)`)
    if (other) markup = { inline_keyboard: [[{ text: switchLabel(other), callback_data: switchCallbackData(other) }]] }
  }
  const results = await Promise.all(targets.map(t => sendMessage(t.chatId, text, t.threadId, markup)))
  targets.forEach((t, i) => {
    console.error(`[stopfailure-notify] send ${fmtTarget(t)}: ${results[i] ? 'ok' : 'FAILED'}`)
  })
  // The turn is over: this hook fires when the session STOPPED, and the notice
  // it just sent says the agent will not type again until the wall lifts. The
  // server's typing loop cannot see that from here — different process — so say
  // so, unconditionally rather than on send success: whether Telegram accepted
  // the notice has no bearing on whether this turn ended.
  signalTurnEnded()
  // Last-resort fallback: if EVERY routed send failed, the notice is lost and
  // the agent is about to go quiet for hours. Retry on the owner DMs we did
  // not already try, so a dead topic (or a group the bot was removed from)
  // degrades to a DM instead of to silence. Deliberately gated on TOTAL
  // failure: a successful routed send must not also fan out to every paired
  // chat — that fan-out is what the caller-narrowing above exists to prevent.
  if (results.length > 0 && results.every(ok => !ok)) {
    const tried = new Set(targets.map(t => t.chatId))
    const fallback = getOwnerChatIds().filter(id => !tried.has(id))
    if (fallback.length > 0) {
      console.error(`[stopfailure-notify] all ${results.length} routed send(s) failed — falling back to ${fallback.join(',')}`)
      const fbResults = await Promise.all(fallback.map(id => sendMessage(id, text, undefined, markup)))
      demoFallbackOk = fbResults.some(Boolean)
      fallback.forEach((id, i) => {
        console.error(`[stopfailure-notify] fallback send ${id}: ${fbResults[i] ? 'ok' : 'FAILED'}`)
      })
      // Again after the fallback, not only above: these sends happen AFTER that
      // bump, and the signal is read as an mtime compared against the moment the
      // loop started. A stamp older than the last send is the one shape that
      // could still leave the indicator running.
      signalTurnEnded()
    } else {
      console.error('[stopfailure-notify] all routed send(s) failed and no other paired chat to fall back to')
    }
  }
  // DIVE-5256: a demo notice that reached nobody gives its claim back, so the
  // next trigger (the server's check, or the next failed turn) tries again.
  if (demoFingerprint && (results.length === 0 || results.every(ok => !ok)) && !demoFallbackOk) releaseDemoNotice(stateDir(), demoFingerprint)
}

// Detach the recovery helper (we already hold the lock). Two flows share the
// same lock + ping encoding but own distinct helpers:
//   • usage limit      → resume-after-reset.ts (park menu, wait for reset,
//                         then continue + retry). Resumes even with NO reset
//                         epoch — the case that used to park the agent until a
//                         manual unlock.
//   • transient API err → resume-after-error.ts (no menu, no wait — just
//                         continue with backoff up to a cap).
// Encode the topic alongside each chat as "chatId:threadId" (bare "chatId"
// when General/DM) so the detached helper threads its resume ping back into
// the same forum topic. chat ids never contain ':' so a plain split is safe
// even for negative supergroup ids.
// DIVE-1107: gate the SPAWN on the same per-episode dedup as the DM (shouldSend
// / claimNotify, 30min sliding window). The resume.lock only serializes
// CONCURRENT helpers; it does NOT stop a rapid SEQUENTIAL re-trigger. A helper
// that exits early — e.g. a BYO/OpenRouter provider whose limit isn't tagged
// error==='rate_limit', so resumedSince() false-positives and Phase 4 fires a
// "resumed" banner — releases the lock, claude immediately re-stops (still
// limited), and the re-fired hook re-acquired the FREED lock and spawned another
// helper → another banner. One claude process (no systemd respawn) looped this
// ~100+ times, spamming the banner (agent-marketing, 2026-07-10). Gating on
// shouldSend collapses it to one recovery chain + one banner per episode,
// immune to the release/re-trigger loop (and to concurrency — the O_EXCL stamp
// is the arbiter). Tradeoff: a second genuine limit within the window is not
// auto-resumed and stays parked until the window clears — acceptable vs a storm.
if (needsRecovery && tmuxCtx && lockPath && shouldSend) {
  const chatsCsv = targets.map(t => (t.threadId ? `${t.chatId}:${t.threadId}` : t.chatId)).join(',')
  const resumeHelper = isRateLimit
    ? join(import.meta.dir, 'resume-after-reset.ts')
    : join(import.meta.dir, 'resume-after-error.ts')
  const helperArgs = isRateLimit
    ? [resumeHelper, String(resetEpoch ?? 0), tmuxCtx.socket, tmuxCtx.target, chatsCsv, lockPath, transcriptPath ?? '', resetMonthly ? 'monthly' : '']
    : [resumeHelper, tmuxCtx.socket, tmuxCtx.target, chatsCsv, lockPath, transcriptPath ?? '']
  if (existsSync(resumeHelper)) {
    // DIVE-1107: the log dir was never pruned (725 accrued). Sweep old logs on
    // spawn so an idle agent stops accruing without a dedicated cron.
    pruneOldResumeLogs(resumeLogDir, Date.now())
    const logFile = join(resumeLogDir, `resume-${Math.floor(Date.now() / 1000)}-${process.pid}.log`)
    const out = openSync(logFile, 'a')
    const child = spawn('bun', helperArgs, {
      detached: true,
      stdio: ['ignore', out, out],
      env: process.env,
    })
    child.unref()
  } else {
    // Helper missing (deploy gap): we already DM'd, so just release the lock
    // so the next episode isn't blocked by a stale one.
    try {
      unlinkSync(lockPath)
    } catch {
      /* noop */
    }
  }
} else if (needsRecovery && lockPath && !shouldSend) {
  // Suppressed duplicate episode (DIVE-1107): we acquired the resume.lock above
  // but won't spawn a helper to heartbeat it. Release it now — a stale-mtime
  // lock left behind would block the NEXT genuine episode for up to
  // RESUME_LOCK_TTL_MS (10min).
  try {
    unlinkSync(lockPath)
  } catch {
    /* already gone */
  }
}

process.exit(0)

// deriveAgentName — the tmux session is named "agent-<name>" (5dive-agent-start).
function deriveAgentName(target: string): string | null {
  const sess = target.split(':')[0] ?? ''
  const m = sess.match(/^agent-(.+)$/)
  return m && m[1] ? m[1] : null
}

// activeAccountHasHeadroom — returns true ONLY when we can positively confirm
// this agent's current account is fresh-sampled AND below HEADROOM_PCT on both
// its 5h and 7d windows (i.e. a rate-limit signal can't be real quota
// exhaustion — it's a transient burst). Any uncertainty (no tmux, CLI failure,
// non-ok JSON, unknown active account, missing/stale sample, at-or-near limit)
// returns false so the caller falls back to the existing rotate-on-limit path.
// Two cheap CLI reads, well within the hook's 10s budget; same `sudo -n 5dive`
// privilege the rotation rotate call already relies on.
// resolveActiveAccount — which named account is this agent on right now? Memoized
// (one `sudo -n 5dive agent rotation get` per hook run) because both the
// headroom check and the DIVE-122 notify-dedup key need it. Returns null on any
// uncertainty (no tmux, CLI failure, non-ok JSON, unknown active). The
// _activeAccount memo and the runCli runner it uses are declared at module top
// (see the note there) to avoid a temporal-dead-zone error from the top-level callers.
function resolveActiveAccount(): string | null {
  if (_activeAccount !== undefined) return _activeAccount
  _activeAccount = null
  if (!tmuxCtx) return _activeAccount
  const agentName = deriveAgentName(tmuxCtx.target)
  if (!agentName) return _activeAccount
  // Short timeout: this runs sequentially BEFORE the DM/rotate, and a killed
  // hook (10s budget) recovers nothing. It fires under the same high-load
  // condition that can slow the CLI, so keep the worst case well under budget;
  // a timeout just leaves the account null (fail-safe). DIVE-6121: the bare
  // read first — a standard seat's sudo was refused here, every time.
  _activeAccount = readActiveAccount(agentName, runCli, 3500)
  return _activeAccount
}

function activeAccountHasHeadroom(): boolean {
  if (!tmuxCtx) return false

  // Which account is this agent on right now?
  const active = resolveActiveAccount()
  if (!active) return false

  // Freshest measured usage per account (reads each account's newest agent
  // statusline cache; shape: data[].usage.{fiveHour,sevenDay}.pct + asOf).
  let rows: any[] = []
  try {
    const au = spawnSync('sudo', ['-n', '5dive', '--json', 'account', 'usage'], {
      encoding: 'utf8',
      timeout: 3500, // see note above; sub-second normally, fail-safe on timeout
    })
    const j = JSON.parse((au.stdout || '').trim())
    if (!j?.ok || !Array.isArray(j.data)) return false
    rows = j.data
  } catch {
    return false
  }

  const u = rows.find(r => r?.name === active)?.usage
  if (!u) return false
  // Require a recent sample — a stale cache can't disprove a fresh spike.
  const asOf = typeof u.asOf === 'number' ? u.asOf : 0
  if (!asOf || Math.floor(Date.now() / 1000) - asOf > FRESH_USAGE_MAX_AGE_S) return false
  // Missing window → assume worst (no headroom) so we don't suppress wrongly.
  const five = typeof u.fiveHour?.pct === 'number' ? u.fiveHour.pct : 100
  const seven = typeof u.sevenDay?.pct === 'number' ? u.sevenDay.pct : 100
  return five < HEADROOM_PCT && seven < HEADROOM_PCT
}

// tryRotate — arm the one-shot resume marker, then ask the CLI to swap to the
// next eligible account. Returns {from,to} on a real rotation, else null
// (rotation disabled, nothing eligible, or any failure → caller waits for
// reset). The CLI is the single source of truth for eligibility/selection; we
// only translate its verdict. The marker is armed BEFORE the swap so the
// post-rotate restart resumes this conversation, and removed when no rotation
// happens so a later unrelated restart can't wrongly resume a stale session.
function tryRotate(resetEpoch: number | null): { from: string; to: string } | null {
  if (!tmuxCtx) return null
  const agentName = deriveAgentName(tmuxCtx.target)
  if (!agentName) return null
  // claude writes the transcript as <session-id>.jsonl; that basename is the
  // id `claude --resume` wants.
  const sessionId = transcriptPath ? basename(transcriptPath).replace(/\.jsonl$/, '') : ''
  if (!/^[0-9a-fA-F-]{36}$/.test(sessionId)) return null

  // Line 1 = session id; line 2 = the auto-resume prompt. A bare
  // `claude --resume <id>` reloads the conversation but sits idle at the prompt,
  // so without line 2 the swapped-in account would carry full context yet never
  // answer the in-flight turn. 5dive-agent-start reads line 2 and appends it as
  // the first interactive prompt, so the new account picks up automatically.
  // Line 2 is resumePrompt(): "continue and reply to the latest message" only
  // when there is a genuine unanswered inbound (lastInbound > lastReply), else a
  // bare "continue". When the interrupted turn was an unanswered user DM, the
  // reply clause makes the swapped-in account answer it; when it was autonomous
  // work with an empty inbox, the bare "continue" avoids the phantom-prompt
  // escalation (DIVE-1332/1316). Manual /resume omits line 2 and stays idle.
  const marker = join(stateDir(), 'resume-next')
  try {
    mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
    const tmp = `${marker}.tmp.${process.pid}`
    writeFileSync(tmp, sessionId + '\n' + resumePrompt() + '\n', { mode: 0o600 })
    renameSync(tmp, marker)
  } catch {
    return null
  }

  // Cool the account we're leaving until its reset (or a 5h fallback when the
  // reset time was unreadable) so we don't bounce straight back to it.
  const cooldownUntil =
    resetEpoch && resetEpoch > 0 ? resetEpoch : Math.floor(Date.now() / 1000) + 5 * 3600
  // DIVE-6121: the wall move, on the seat's own uid first (lib/wall-rotate.ts):
  // headroom-only, parks the walled account, never chains. A declined move
  // falls through to the wait-for-reset helper below, exactly as before.
  const v = wallRotate(agentName, cooldownUntil, runCli, 8000)
  if (v.kind === 'rotated') {
    return { from: v.from, to: v.to }
  }
  // No rotation — drop the marker we armed.
  try {
    unlinkSync(marker)
  } catch {
    /* noop */
  }
  return null
}

// claimTold / clearTold — DIVE-6734's per-target "already told" record for the
// episode the resume lock spans: one O_EXCL marker per chat, beside the lock.
// claimTold is true only for the call that created the marker. A fresh lock
// (a new episode) clears the previous episode's markers.
function toldPath(dir: string, target: string): string {
  return join(dir, `told-${target.replace(/[^0-9:-]/g, '_')}`)
}
function claimTold(dir: string, target: string): boolean {
  try {
    closeSync(openSync(toldPath(dir, target), 'wx'))
    return true
  } catch {
    return false
  }
}
function clearTold(dir: string): void {
  try {
    for (const f of readdirSync(dir)) if (f.startsWith('told-')) unlinkSync(join(dir, f))
  } catch {
    /* best-effort: a leftover marker only keeps one caller quiet */
  }
}

// tryAcquireResumeLock lives in lib/resume-lock.ts (DIVE-6714), shared with the
// dashboard plugin's hook so both take one lock at one path.
