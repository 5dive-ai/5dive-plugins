import { BUSY_LINE_MS, codexStep, needsNoWords } from './busyline.ts'
import { migrateState } from './compat.ts'
import { isUsageLimit, limitResetAt, MAX_HELD, RESUME_PAD_MS } from './limit-hold.ts'
import { cutItPrompt, replyTooLong, REPLY_CUT_TRIES } from './replycap.ts'

// DIVE-8464: or a channel plugin's adapter name (plugin-adapters.ts), e.g. 'teams'.
export type DispatchSource = 'telegram' | 'dashboard' | 'agent' | (string & {})

export type DispatchRoute = {
  source: DispatchSource
  chat_id: string
  message_thread_id?: string
  /**
   * DIVE-6579: the inbound was a voice note. The route rides back on every
   * outbox file, so the adapter voices the answer to it (text in, text out).
   * Not part of routeKey: a voice note and a typed message share one chat.
   */
  voice?: boolean
  /**
   * DIVE-9628: the inbound message this route answers. Rides back on every
   * outbox file, so the adapter quotes it, reacts to it ([[react:…]]) and knows
   * which chat moved on. Not part of routeKey.
   */
  message_id?: string
}

export type DispatchMessage = {
  id: string
  text: string
  route: DispatchRoute
  /**
   * DIVE-9628: who sent it and what it answers, as the bridge saw it (a
   * `<telegram user=… sender_role=… reply_to_…>` line). Sent to the model as
   * its own input item before the text, so it is never mistaken for words the
   * sender typed, and steered turns carry it too.
   */
  context?: string
  image_path?: string
  received_at?: string
  /**
   * A control verb instead of a user turn (DIVE-5502). The text is kept so an
   * older dispatcher that does not know the field has something to log, but
   * this one never submits it to the model: "/clear" arriving as a user message
   * burns a turn and resets nothing (the residual 5dive's CLI names on DIVE-4036).
   */
  control?: ControlOp
  /** The level a `set-effort` control asks for; refused on any other verb. */
  effort?: string
  /**
   * DIVE-9622: the model a `set-model` control asks for; refused on any other
   * verb. `default` (or the seat's own configured model) clears the override.
   * DIVE-9629: also the model a `pick-model` control asks for.
   */
  model?: string
  /**
   * DIVE-7811: this turn is the model rewriting a reply that was over the word
   * cap; the number is which rewrite it is (1, 2). Set by the dispatcher only.
   */
  cut?: number
  /**
   * DIVE-8328: the files the held reply attached. The rewrite's first answer
   * gets any it dropped, so a shorter version never loses the file.
   */
  carry?: string[]
  /**
   * DIVE-9977: on a rewrite turn, the over-cap reply it rewrites. Sent as
   * written when the rewrite ends without one (it failed or stalled), so the
   * chat never gets silence. Set by the dispatcher only.
   */
  held?: string
  /**
   * DIVE-8462: how many times this message was re-run on another model after
   * the seat's ChatGPT plan refused the one it asked for. Set by the dispatcher.
   */
  planRetry?: number
  /**
   * DIVE-9316: how many times this message was re-run after its turn was cut
   * off by a transient stream error (a dropped connection, a 5xx). Set by the
   * dispatcher only; bounded by MAX_DROP_RETRIES.
   */
  dropRetry?: number
  /**
   * DIVE-10452: what a `goal` control asks (Telegram's /goal). `set` needs an
   * objective; the rest act on the thread's current goal.
   */
  goal?: { op: GoalOp; objective?: string }
  /** DIVE-10452: the thread a `resume-session` control reopens (/resume). */
  resumeThread?: string
  /**
   * DIVE-12251: this turn is work the owner paused with «Answer me now», and
   * this is what first asked for it. Set by the dispatcher only.
   */
  pausedWork?: string
}

export type GoalOp = 'set' | 'status' | 'pause' | 'resume' | 'clear'
export const GOAL_OPS: readonly GoalOp[] = ['set', 'status', 'pause', 'resume', 'clear']

/**
 * `compact` summarises the live thread in place (the app-server runs it as a
 * turn). `new-session` saves a receipt for the current thread and starts a
 * bounded new one, carrying a one-paragraph handoff into its first turn.
 *
 * `set-effort`, `set-model`, `usage` and `account` never touch the thread, so
 * they run the moment they arrive, even mid-turn: never queued behind the
 * active turn, never steered into it (IMMEDIATE_CONTROLS).
 *
 * `set-model` (DIVE-9622, 5dive's Auto model on a Codex seat) is a SESSION
 * override: every later `turn/start` passes it, config.toml is never written,
 * so the seat's own model stays the owner's pick and comes back on a restart
 * or on `set-model default`.
 *
 * DIVE-9629: `interrupt` is Telegram's /stop: `turn/interrupt` on the running
 * turn, never a Ctrl-C into the pane (that killed the whole bridge on a
 * dispatcher seat). It also drops a message held for a usage-limit reset.
 * `pick-model` is the owner's /model pick: written to config.toml (a restart
 * keeps it) and carried by the next `turn/start`, with no restart.
 *
 * DIVE-10452: `goal` is Telegram's /goal on Codex's own thread goal
 * (`thread/goal/set|get|clear`, codex 0.153.3): set, status, pause, resume,
 * clear, at once, even mid-turn. A goal set while idle also starts a turn on
 * it. `resume-session` is /resume: at the turn boundary, reopen the thread
 * /checkpoint saved (`thread/resume`), the current one kept as a receipt.
 *
 * DIVE-12251: `answer-now` is the owner's tap on the busy line. It pauses the
 * turn another chat or a teammate started, answers the owner's waiting
 * message, then goes on with the paused work (answerNow).
 */
export type ControlOp = 'compact' | 'new-session' | 'set-effort' | 'set-model' | 'usage' | 'account' | 'interrupt' | 'pick-model'
  | 'goal' | 'resume-session' | 'answer-now'
export const CONTROL_OPS: readonly ControlOp[] = ['compact', 'new-session', 'set-effort', 'set-model', 'usage', 'account', 'interrupt', 'pick-model', 'goal', 'resume-session', 'answer-now']
export const IMMEDIATE_CONTROLS: readonly ControlOp[] = ['set-effort', 'set-model', 'usage', 'account', 'interrupt', 'pick-model', 'goal', 'answer-now']

/** DIVE-10452: a Codex thread id /resume may name (a UUID-like slug). */
export function isThreadId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/.test(id)
}

/**
 * DIVE-9622: a model id `set-model` accepts — a Codex slug (`gpt-5.6-luna`), or
 * `default` to drop the override. Shape only: whether the plan runs it is the
 * app-server's answer, and a refusal drops the override (planFallback).
 */
export function isModelId(model: unknown): model is string {
  return typeof model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(model)
}

/** Codex reasoning-effort levels `set-effort` accepts (codex 0.153.3). */
export const EFFORT_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const
export function isEffortLevel(level: unknown): level is (typeof EFFORT_LEVELS)[number] {
  return typeof level === 'string' && (EFFORT_LEVELS as readonly string[]).includes(level)
}

/**
 * The provider's own rate-limit report (app-server `account/rateLimits/read`
 * and `account/rateLimits/updated`). Percentages here are OpenAI's numbers; this
 * bridge never derives one from token counts (the codex audit's item 5).
 */
export type RateLimitWindow = { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }
export type RateLimitSnapshot = {
  limitId?: string | null
  limitName?: string | null
  primary?: RateLimitWindow | null
  secondary?: RateLimitWindow | null
  credits?: { hasCredits: boolean; unlimited: boolean; balance: string | null } | null
  planType?: string | null
  rateLimitReachedType?: string | null
}
/** The last provider report this dispatcher saw, and when. */
export type RateLimitRecord = { buckets: RateLimitSnapshot[]; at: string; from: 'read' | 'updated' }

/**
 * The thread's token accounting, as `thread/tokenUsage/updated` last reported
 * it. `last*` is ONE model call, the number the audit measured (134-146k input
 * per call at 96% cache). `inContext` is what the next call starts from.
 */
export type ContextUsage = {
  threadId: string
  inContext: number
  window?: number
  lastInput: number
  lastCached: number
  lastOutput: number
  /** Model calls seen on this thread since this dispatcher bound it. */
  calls: number
  /** The thread's running token total: an unchanged total is a replayed
   *  snapshot, not another call. */
  total: number
  at: string
}

/** One sample per model call, for the before/after measurement. */
export type UsageSample = {
  at: string
  threadId: string
  turnId: string
  input: number
  cached: number
  output: number
  reasoning: number
  inContext: number
  window?: number
}

/** What a `new-session` left behind, so the old thread can be found again. */
export type SessionReceipt = {
  threadId: string
  endedAt: string
  reason: string
  calls?: number
  inContext?: number
}

export type DispatcherState = {
  /** DISPATCHER_STATE_SCHEMA (compat.ts). Absent on files written before P10. */
  schema?: number
  threadId?: string
  seen: string[]
  pending: DispatchMessage[]
  /**
   * DIVE-10630: the thread was started by a `new-session` and has run no turn
   * yet. A teammate's reset of it changes nothing, so it is skipped: ten
   * queued resets used to close ten sessions in a row.
   */
  freshThread?: true
  active?: { turnId: string; routeKey: string; route: DispatchRoute; message: DispatchMessage }
  /**
   * Set by `markCleanShutdown()` on the way out and cleared by the next
   * `initialize()`. Its ABSENCE is the load-bearing half: a dispatcher that was
   * SIGKILLed, OOM-killed or died with its box never gets to write it, so
   * "restarted" and "crashed" stop being the same sentence to the person in the
   * chat (DIVE-3965).
   */
  cleanExit?: boolean
  /**
   * DIVE-9659: the thread was started or resumed with `sink.instructions`. A
   * seat switched back to the default bot resumes with the default text once,
   * so the client rules do not outlive the profile.
   */
  customInstructions?: boolean
  /**
   * Carried across the restart and injected into the NEXT real turn, never
   * submitted as a turn of its own — replaying the interrupted message would
   * duplicate work Codex may already have done before it died.
   */
  recovery?: RecoveryContext
  /**
   * What the THREAD is running, as the app-server last reported it — never what
   * config.toml says. The two diverge exactly when a resumed thread keeps the
   * model it was saved with (DIVE-4924), so a reader that wants "which model
   * will answer" must read this, not the seat config.
   */
  threadModel?: ThreadModel
  context?: ContextUsage
  /** Newest last, bounded by MAX_RECEIPTS. */
  sessions?: SessionReceipt[]
  /**
   * DIVE-9316: the newest turn that ended failed, kept until a later turn
   * completes. Published in health.json so the host's heartbeat can tell a
   * seat whose work was cut off (idle, nothing queued) from one that is busy.
   */
  lastTurnError?: TurnErrorRecord
  /** Short snippets of the last few user requests: the continuity a new
   *  session carries, without a model call to summarise. */
  recent?: string[]
  /** Rides the next real turn, exactly like `recovery`. */
  handoff?: string
  /** A compaction was requested and its turn has not started yet. */
  compacting?: { message: DispatchMessage; at: string; before?: number }
  /**
   * Why the dispatcher (not the person) rotated the thread, owed to the person
   * as one message on the next chat route that has one (DIVE-5918).
   */
  notice?: string
  /**
   * DIVE-8414: the last Telegram private chat and the last dashboard chat a
   * turn came from, kept across restarts. Where a teammate turn's
   * [[5dive-to-owner]] message goes when the host names no paired owner.
   */
  lastChats?: { telegram?: DispatchRoute; dashboard?: DispatchRoute }
  /**
   * DIVE-8462: models this seat's ChatGPT plan refused, so a fallback never
   * picks one of them again (kept across restarts).
   */
  refusedModels?: string[]
  /**
   * DIVE-9629: messages a usage limit refused, run again at `until` (ms, the
   * provider's reset plus a minute). Kept across restarts; /stop drops it.
   */
  limitHold?: { until: number; messages: DispatchMessage[] }
  /**
   * DIVE-10452: the chat that set the thread's goal. A turn Codex starts on its
   * own to keep working on the goal is adopted and answers here.
   */
  goal?: { route: DispatchRoute; objective: string; threadId: string }
}

/** DIVE-9629: when the dispatcher runs a held message. Injected so tests own time. */
export type HoldClock = { now(): number; later(fn: () => void, ms: number): () => void }
const REAL_CLOCK: HoldClock = {
  now: () => Date.now(),
  later: (fn, ms) => {
    // setTimeout's ceiling is ~24.8 days; MAX_HOLD_MS is 8, so one timer does it.
    const t = setTimeout(fn, Math.max(0, ms))
    ;(t as { unref?: () => void }).unref?.()
    return () => clearTimeout(t)
  },
}

/**
 * DIVE-8462: the model a ChatGPT plan refused, from a failed turn's error, or
 * null when the error is anything else. The refusal Codex reports (a partner's box report,
 * 2026-11-14): "The 'gpt-6.1-sol' model is not supported when using
 * Codex with a ChatGPT account."
 */
export function planRefusedModel(detail: string): string | null {
  const m = /The '([^']+)' model is not supported when using Codex with a ChatGPT account/.exec(detail)
  return m ? m[1]! : null
}

/** How many models one message may be re-run on before the error goes out. */
export const MAX_PLAN_RETRIES = 3

/**
 * DIVE-9316: a failed turn whose error is a transient transport failure, not a
 * refusal. Codex already retries a dropped stream itself (stream_max_retries)
 * before it fails the turn, so by the time this matches, the turn is over and,
 * before this, the message was simply dropped: the row stayed in progress and
 * the seat sat idle until the reaper took it 20+ minutes later (box report
 * 1450). Reads the app-server's typed `codexErrorInfo` when present, else the
 * message text. A usage limit, a context overflow, a bad request or a plan
 * refusal is never transient: re-running it would fail the same way.
 */
const TRANSIENT_ERROR_INFO = /^(responseStreamDisconnected|responseStreamConnectionFailed|httpConnectionFailed|internalServerError|responseTooManyFailedAttempts)$/i
const TRANSIENT_ERROR_TEXT = /stream disconnected|disconnected before completion|stream (?:error|closed)|connection (?:reset|refused|closed|error)|error sending request|timed? ?out|\b(?:500|502|503|504|520|522|524|529)\b|internal server error|bad gateway|service unavailable|gateway time-?out|overloaded|econnreset|etimedout|network error/i
const NOT_TRANSIENT_TEXT = /usage limit|rate limit|quota|context window|context length|unauthori[sz]ed|forbidden|not supported|invalid|bad request/i

export function transientTurnError(error: unknown): boolean {
  const e = (error ?? {}) as { message?: unknown; codexErrorInfo?: unknown }
  const info = e.codexErrorInfo
  const infoKey = typeof info === 'string' ? info
    : info && typeof info === 'object' ? Object.keys(info as object)[0] ?? '' : ''
  if (infoKey) return TRANSIENT_ERROR_INFO.test(infoKey)
  const text = String(e.message ?? '')
  return TRANSIENT_ERROR_TEXT.test(text) && !NOT_TRANSIENT_TEXT.test(text)
}

/** How many times one message is re-run after a transient drop before the error goes out. */
export const MAX_DROP_RETRIES = 2

export type TurnErrorRecord = {
  at: string
  /** The app-server's error text, one line, bounded. */
  detail: string
  /** The route source of the message whose turn failed (`agent` = heartbeat/teammate work). */
  source: string
  messageId: string
  /** Matched transientTurnError(). */
  transient: boolean
  /** True when the same message was queued again; false when the error went out and the message was dropped. */
  retrying: boolean
  /** Which run of the message failed: 0 for the first, then each re-run. */
  attempt: number
}

/** A model choice. `effort` is a Codex reasoning effort (`low`, `high`, …). */
/**
 * `provider` is the seat's `model_provider` (DIVE-10585): a resumed thread keeps
 * the provider it was started on, so the boot compares the two.
 */
export type ModelSelection = { model?: string; effort?: string; provider?: string }

export type ThreadModel = ModelSelection & {
  at: string
  /** Which app-server answer this came from — the proof of the reading. */
  from: 'thread/start' | 'thread/resume' | 'turn/start' | 'thread/settings/updated' | 'model/rerouted'
}

/**
 * Reads the seat's CONFIGURED model at startup. Resolves null when the config
 * cannot be read, and the dispatcher then leaves the thread's own choice alone —
 * the pre-DIVE-4924 behaviour, never a guess.
 */
export type ConfiguredModel = () => Promise<ModelSelection | null>

/**
 * The on-disk size, in bytes, of a thread's rollout; null when it cannot be
 * found. Injected so the core never guesses Codex's file layout (DIVE-5918).
 */
export type RolloutSize = (threadId: string) => number | null

export type RecoveryContext = {
  /** `thread-lost` is the stronger fact: no earlier conversation is in context. */
  kind: 'interrupted' | 'thread-lost'
  at: string
  detail: string
}

export interface RpcPort {
  request(method: string, params: Record<string, unknown>): Promise<any>
}

export interface StateStore {
  /** The parsed file as found; `migrateState` decides what it is. */
  load(): unknown
  save(state: DispatcherState): void
  /** Move an unreadable state file aside (kept, never deleted). */
  quarantine?(reason: string): void
}

export type PublishMeta = {
  turnId: string
  itemId?: string
  /** `progress`/`progress-done` drive the adapter's one silent ack (DIVE-5504). */
  kind: 'message' | 'error' | 'control' | 'progress' | 'progress-done' | 'limit' | 'busy' | 'busy-done'
  /** DIVE-12251: on `busy`, the «Answer me now» button may be offered. */
  pausable?: boolean
  /** DIVE-12251: on `busy`, the tap could not pause the turn; say so on the line. */
  refused?: boolean
  /** false: deliver silently. Only a turn's last answer notifies (DIVE-5504). */
  notify?: boolean
  /** Tool steps so far, on progress events. */
  steps?: number
  /** DIVE-8414: a teammate turn's message the model addressed to its owner. */
  toOwner?: boolean
  /** DIVE-8414: it asked for the owner and no owner chat is known; the host logs it. */
  ownerUnreachable?: boolean
}

export interface DispatchSink {
  publish(route: DispatchRoute, text: string, meta: PublishMeta): Promise<void>
  /**
   * DIVE-9659: the thread's developer instructions when they are not the
   * default (a Telegram lite seat). Absent = DEVELOPER_INSTRUCTIONS, unchanged.
   */
  instructions?: string
  /** Best-effort; a sink that cannot record a sample must not fail the turn. */
  usage?(sample: UsageSample): void
  /**
   * The chat's recorded messages, oldest first (DIVE-5504). Read only when the
   * thread was LOST: the model on this path has no MCP tools, so it cannot call
   * recent_messages itself. Best-effort; [] when there is no log.
   */
  transcript?(route: DispatchRoute): TranscriptRow[]
  /**
   * DIVE-8328: what became of the files of this chat's earlier answers, taken
   * (and cleared) as the next turn starts: one `[5dive attachments] …` line per
   * answer, '' when none. The model has no tool result on this path, so this is
   * the only way it learns a file it named never arrived.
   */
  receipts?(route: DispatchRoute): string
  /**
   * DIVE-8414: the seat owner's chat as the host knows it (the paired owner in
   * the Telegram access file). Undefined when there is none; the dispatcher
   * then falls back to the last owner-facing chat it served.
   */
  ownerRoute?(): DispatchRoute | undefined
  /**
   * DIVE-9977: a stalled turn was not stopped by `turn/interrupt`, so the
   * app-server is wedged. The host restarts it; the queue (already persisted,
   * with the stalled turn released) runs on the new one. Without it the
   * dispatcher just starts the next message.
   */
  restart?(why: string): void
  /**
   * DIVE-12251: tell an owner whose message waits behind a running turn, after
   * BUSY_LINE_MS. Read per message; absent or false = nothing is said.
   */
  busyReply?(): boolean
  /** DIVE-10630: a line for the seat's log (a stale message dropped, a reset skipped). */
  log?(line: string): void
}

export type TranscriptRow = { ts: string; dir: 'in' | 'out'; user: string; text: string }

const TRANSCRIPT_ROWS = 12
const TRANSCRIPT_CHARS = 4000

/**
 * The first `n` UTF-16 units of `text`, never ending inside a character
 * (DIVE-10587). A bare `.slice(0, n)` that lands inside an emoji leaves a lone
 * high surrogate; JSON.stringify writes that as a `\udXXX` escape and jq
 * refuses the whole state file. The cut backs off one unit instead.
 */
export function clipUnits(text: string, n: number): string {
  if (text.length <= n) return text
  const cut = text.slice(0, Math.max(0, n))
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}

/** `text` clipped to `n` units with an ellipsis, on a character boundary. */
export function clipEllipsis(text: string, n: number): string {
  return text.length > n ? `${clipUnits(text, n - 1)}…` : text
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** `text` with any lone surrogate replaced by U+FFFD (String#toWellFormed, any runtime). */
export function wellFormed(text: string): string {
  return text.replace(LONE_SURROGATE, '\uFFFD')
}

/**
 * JSON for a file on disk that every strict parser reads (DIVE-10587): every
 * string and key is made well-formed first, so no clip, old or future, can
 * write a `\udXXX` escape that jq refuses. A state file already holding one
 * still loads (JSON.parse accepts it) and is written clean on the next save.
 */
export function wellFormedJson(value: unknown): string {
  return JSON.stringify(value, function (_key, v) {
    if (typeof v === 'string') return wellFormed(v)
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).some(k => wellFormed(k) !== k)) {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [wellFormed(k), x]))
    }
    return v
  })
}

/**
 * The recovery transcript: the last few messages of the chat, newest kept when
 * the budget runs out, the message being answered left out (it is the turn's
 * own input). Background, so the model does not redo what it finds there.
 */
export function recoveryTranscript(rows: TranscriptRow[], current: string): string {
  const prior = [...rows]
  const last = prior.at(-1)
  if (last && last.dir === 'in' && last.text.trim() === current.trim()) prior.pop()
  const lines: string[] = []
  let used = 0
  for (const r of prior.slice(-TRANSCRIPT_ROWS).reverse()) {
    const flat = r.text.replace(/\s+/g, ' ').trim()
    const line = `${r.dir === 'out' ? 'you' : r.user}: ${clipEllipsis(flat, 600)}`
    if (used + line.length > TRANSCRIPT_CHARS) break
    lines.unshift(line)
    used += line.length + 1
  }
  if (!lines.length) return ''
  return '[5dive recovery] The earlier conversation is not in this thread. The last messages in this chat, oldest first, '
    + `as background only (do not redo them):\n${lines.join('\n')}`
}

/**
 * One short status for a tool step, or null for items that are not one
 * (DIVE-5504): this is what the sticky ack shows, not a transcript.
 */
export function progressStatus(item: any): string | null {
  const clip = (t: unknown, n = 60) => {
    const flat = String(t ?? '').replace(/\s+/g, ' ').trim()
    return clipEllipsis(flat, n)
  }
  switch (item?.type) {
    case 'commandExecution': return item.command ? `running \`${clip(item.command)}\`` : 'running a command'
    case 'fileChange': {
      const n = Array.isArray(item.changes) ? item.changes.length : 0
      return n ? `editing ${n} file${n === 1 ? '' : 's'}` : 'editing files'
    }
    case 'webSearch': return item.query ? `searching the web for "${clip(item.query, 40)}"` : 'searching the web'
    case 'mcpToolCall': return `using ${clip([item.server, item.tool].filter(Boolean).join('.'), 40) || 'a tool'}`
    case 'dynamicToolCall': return 'using a tool'
    case 'imageGeneration': return 'making an image'
    case 'imageView': return 'looking at an image'
    case 'plan': return 'planning'
    case 'collabAgentToolCall': case 'subAgentActivity': return 'working with a helper agent'
    default: return null
  }
}

/** Progress events go out at most this often per turn; the rest are dropped. */
export const PROGRESS_MIN_MS = 3_000
/** The longest commentary the ack shows; the full text is never lost (DIVE-5508). */
export const NOTE_MAX_CHARS = 280

/** A commentary line as the ack's status: one line, clamped. */
export function noteStatus(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > NOTE_MAX_CHARS ? `${clipUnits(flat, NOTE_MAX_CHARS - 1).trimEnd()}…` : flat
}


function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

const MAX_SEEN = 512
const MAX_RECEIPTS = 10
const MAX_RECENT = 3
/** A compaction whose turn never started stops holding the queue after this. */
const COMPACT_START_TIMEOUT_MS = 120_000
/**
 * DIVE-9977 (box report 2302): a turn that started and then sent nothing held
 * `state.active` forever, and every later message queued behind it. Silence
 * this long, with no item open and no approval waiting, is a stall: the turn
 * is interrupted. Not 3 min: a high-effort model can think a few minutes
 * before its first item, and a false stall cancels a real answer.
 */
export const STALL_MS = 5 * 60_000
/** With an item open (a tool call, a reasoning item), silence must be this long. */
export const STALL_OPEN_ITEM_MS = 30 * 60_000
/** A stalled turn that has not ended this long after `turn/interrupt` is abandoned. */
export const STALL_INTERRUPT_GRACE_MS = 60_000
/** `turn/interrupt` to a wedged app-server may never answer; it must not hold the queue. */
const INTERRUPT_REQUEST_TIMEOUT_MS = 20_000
export const STALL_LINE = '⚠️ Codex stopped responding to this message, so I cancelled it. Please send it again.'

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new Error(`${what} got no answer in ${Math.round(ms / 1000)}s`)), ms)
  })
  return Promise.race([p, timeout]).finally(() => clearTimeout(t))
}

/**
 * DIVE-10630 (box report 3504): the app-server calls a queued message makes
 * while it holds the serial lock. One that never answers held the lock for
 * days: every later message, tick and inbox drain waited behind it while the
 * process grew to 2.4 GB. `thread/resume` is left out on purpose: it loads the
 * whole rollout and is bounded by ROLLOUT_RESUME_CAP_BYTES instead.
 */
export const TIMED_RPC_METHODS: readonly string[] = ['turn/start', 'turn/steer', 'thread/start', 'thread/compact/start', 'config/value/write']
export const RPC_STEP_TIMEOUT_MS = 120_000

/**
 * The app-server port the dispatcher holds: the listed methods fail after `ms`
 * with no answer, so the lock frees, and `onTimeout` tells the host the
 * app-server is wedged (the DIVE-9977 path: restart it, the queue is kept).
 */
export function timedRpc(port: RpcPort, o: { onTimeout(why: string): void; ms?: number; methods?: readonly string[] }): RpcPort {
  const methods = new Set(o.methods ?? TIMED_RPC_METHODS)
  const ms = o.ms ?? RPC_STEP_TIMEOUT_MS
  return {
    request(method, params) {
      const p = port.request(method, params)
      if (!methods.has(method)) return p
      let t: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_, reject) => {
        t = setTimeout(() => {
          const why = `${method} got no answer in ${Math.round(ms / 1000)}s`
          reject(new Error(why))
          o.onTimeout(why)
        }, ms)
      })
      return Promise.race([p, timeout]).finally(() => clearTimeout(t))
    },
  }
}

export const INBOX_RETRY_BASE_MS = 1_000
export const INBOX_RETRY_MAX_MS = 60_000

/**
 * DIVE-10630 (box report 3504): an inbox file is handled at most once at a
 * time. The host calls the returned function for every file on each 15 s
 * drain and on each watch event; a file still being handled (its submit has
 * not settled, or it waits for a retry) is skipped. A failed file gets ONE
 * retry chain, 1 s doubling to 60 s. Before this, every drain added another
 * submit behind a hung one, and another 1 s retry loop per failed file.
 */
export function inboxIngester(
  handle: (name: string) => Promise<void> | void,
  later: (fn: () => void, ms: number) => void = (fn, ms) => { setTimeout(fn, ms).unref?.() },
): (name: string) => void {
  const busy = new Set<string>()
  const run = (name: string, attempt: number): void => {
    let p: Promise<void>
    try { p = Promise.resolve(handle(name)) } catch (err) { p = Promise.reject(err) }
    p.then(() => { busy.delete(name) }, () => {
      later(() => run(name, attempt + 1), Math.min(INBOX_RETRY_BASE_MS * 2 ** attempt, INBOX_RETRY_MAX_MS))
    })
  }
  return name => {
    if (busy.has(name)) return
    busy.add(name)
    run(name, 0)
  }
}

/**
 * DIVE-10630: a teammate message (a 5dive task wake) queued longer than this
 * is dropped rather than run. The task engine sends a fresh one while the work
 * is still open; one from days ago only replays work that has moved on. An
 * owner's own message is never dropped.
 */
export const STALE_AGENT_MS = 6 * 60 * 60_000

/**
 * `thread/resume` loads the whole rollout: on 2026-10-09 a 1.06 GB one grew the
 * dispatcher to 3.1 GB and the seat's memcg OOM-killed it on every boot, before
 * it could read the inbox `new-session` that would have fixed it (DIVE-5918).
 * Over this, boot does not resume: it rotates to a fresh thread instead.
 */
export const ROLLOUT_RESUME_CAP_BYTES = 200 * 1024 * 1024
/** At a turn boundary a rollout over this rotates first, so it never grows to the boot cap. */
export const ROLLOUT_ROTATE_BYTES = 100 * 1024 * 1024
const ATTACHMENT_LINE = /^\[\[5dive-attachment:(\/[^\]\r\n]+)\]\]$/
/**
 * DIVE-8414: a teammate turn's answer goes back to that agent only. This line,
 * on its own, sends the message (files included) to the seat's owner instead
 * of dropping it. Removed from the text on every route.
 */
export const OWNER_DIRECTIVE = '[[5dive-to-owner]]'
const OWNER_LINE = /^\[\[5dive-to-owner\]\]$/i
/**
 * DIVE-9628: the Claude plugin's model has react and edit_message tools; the
 * dispatcher's model has no tools, so it says the same with a line of its own.
 * `[[react:👍]]` reacts to the message being answered; `[[edit]]` makes this
 * message replace the agent's last message in that chat. Both lines are
 * removed from the text; a message that is only a reaction sends no text.
 */
export const REACT_DIRECTIVE = '[[react:<emoji>]]'
export const EDIT_DIRECTIVE = '[[edit]]'
const REACT_LINE = /^\[\[react:\s*([^\]\s]{1,16})\s*\]\]$/i
const EDIT_LINE = /^\[\[edit\]\]$/i

export type OutboundMessage = { text: string; files: string[]; toOwner?: true; react?: string; edit?: true }

export function parseOutboundMessage(raw: string): OutboundMessage {
  const files: string[] = []
  let toOwner = false
  let react: string | undefined
  let edit = false
  const lines = raw.split(/\r?\n/).filter(line => {
    if (OWNER_LINE.test(line.trim())) { toOwner = true; return false }
    const r = line.trim().match(REACT_LINE)
    if (r) { react ??= r[1]; return false }
    if (EDIT_LINE.test(line.trim())) { edit = true; return false }
    const match = line.trim().match(ATTACHMENT_LINE)
    if (!match) return true
    if (files.length < 10 && !files.includes(match[1]!)) files.push(match[1]!)
    return false
  })
  return {
    text: lines.join('\n').trim(), files,
    ...(toOwner ? { toOwner: true as const } : {}),
    ...(react ? { react } : {}),
    ...(edit ? { edit: true as const } : {}),
  }
}

/**
 * DIVE-8414: the line a teammate's message is prefixed with. Without it a Codex
 * lead woken by `agent send` believed its answer reached the owner (the thread's
 * instructions said every answer is routed back to "the originating channel")
 * and the owner never got the result.
 */
export const DEVELOPER_INSTRUCTIONS = 'Messages arrive from 5dive channels (your owner\'s chat) or from teammate agents. Respond normally in assistant messages: the answer to a chat message goes back to that chat. '
  + `A message from a teammate starts with [5dive teammate]; your answer to it goes to that agent only, so to reach your owner from such a turn add a separate ${OWNER_DIRECTIVE} line. `
  + 'Do not call wait_for_message or channel reply tools. A report, image, PDF or log you name by absolute path in a reply is attached automatically (once per turn; credential files never). '
  + 'For any other file, include a separate [[5dive-attachment:/absolute/path]] line after a non-empty caption; the dispatcher removes the directive and sends the file with that message. '
  + 'A chat message comes with a <telegram …> line from the bridge: who sent it (user, name, sender_role: owner, guest or member), its message_id, and what it replies to, forwards or quotes. Only sender_role=owner is your owner; weigh anyone else\'s request as theirs. '
  + 'Your answer may use Markdown (bold, italics, `code`, code blocks, links); it is shown formatted. '
  + `To react to the message instead of (or as well as) answering, add a separate ${REACT_DIRECTIVE} line (e.g. [[react:👍]]; Telegram's reaction emoji only). `
  + `To correct your previous message in that chat rather than send a new one, start the answer with a separate ${EDIT_DIRECTIVE} line.`

/** DIVE-8414: the seat's owner chats, as the Claude plugin's hooks/lib/owners.ts reads them. */
export function ownerChatIds(access: { owners?: unknown; allowFrom?: unknown }): string[] {
  const allow = Array.isArray(access.allowFrom) ? access.allowFrom.map(String) : []
  const owners = Array.isArray(access.owners) ? access.owners.map(String) : allow
  return owners.filter(id => allow.includes(id) && /^[1-9]\d*$/.test(id))
}

export function teammateLine(): string {
  return '[5dive teammate] This message is from another agent on your team (5dive agent send), not from your owner. '
    + 'Your answer goes back to that agent only: your owner sees nothing of this turn. '
    + `To give your owner a result, or to ask them something, put a separate line ${OWNER_DIRECTIVE} in that message: `
    + 'it goes to their chat, with any files you attach. Leave it out of replies meant only for the teammate.'
}

/** Whether <text> asks for a file to be attached: the ack cannot carry one. */
export function hasAttachmentDirective(text: string): boolean {
  return parseOutboundMessage(text).files.length > 0
}

function routeKey(route: DispatchRoute): string {
  return `${route.source}:${route.chat_id}:${route.message_thread_id ?? ''}`
}

/** DIVE-8328: the attachment lines a rewrite must still carry, appended to its text. */
function withCarried(text: string, carry: string[] | undefined): string {
  if (!carry?.length) return text
  const have = new Set(parseOutboundMessage(text).files)
  const missing = carry.filter(f => !have.has(f))
  return missing.length ? `${text}\n${missing.map(f => `[[5dive-attachment:${f}]]`).join('\n')}` : text
}

/** Told with the cut-it prompt, so "attach a file" is not read as "attach it again". */
function carryNote(carry: string[]): string {
  if (!carry.length) return ''
  const names = carry.map(f => f.split('/').pop()).join(', ')
  return `\n[Your ${carry.length === 1 ? 'file' : 'files'} ${names} will be sent with the new version; you do not need to attach ${carry.length === 1 ? 'it' : 'them'} again.]`
}

/**
 * One short line, not a transcript. It rides the next turn's input so the model
 * learns what it lost without the dispatcher re-sending the lost message.
 */
/** DIVE-12251: said to the model with the message the owner paused it for. */
export const ANSWER_NOW_LINE = '[5dive] Your owner paused your work to get an answer to the message below now. Answer it, briefly. '
  + 'Do not go on with the paused work in this turn: it comes back to you by itself right after.'

/** DIVE-12251: the paused work, back in its own turn and its own chat. */
export function pausedWorkText(asked: string): string {
  return '[5dive] Your owner paused this work for a quick answer, which they now have. Go on from where you were. '
    + 'A step that was running when you were paused may be half done: check it first, and do not redo finished steps. '
    + `If the owner's message changed what you should do, follow that. The work was started by: "${asked}"`
}

/** DIVE-9316: the preface of a message re-run after its turn was cut off. */
export function dropRetryLine(attempt: number): string {
  return `[5dive retry ${attempt}/${MAX_DROP_RETRIES}] Your last turn on the message below was cut off by a dropped connection `
    + 'before it finished. Continue from where you were: check what you already did, do not redo finished steps, '
    + 'and finish the task.'
}

export function recoveryLine(recovery: RecoveryContext): string {
  return `[5dive recovery] Since your last turn: ${recovery.detail}. Continue from the message below; `
    + 'do not replay the interrupted work unless the user asks for it.'
}

/**
 * The continuity a new session starts with: what the person had been asking,
 * marked as background so the model does not redo it. Snippets, not a
 * transcript: a handoff that re-sends the old context defeats the reset.
 */
export function handoffLine(previousThreadId: string, recent: string[], cause = 'The owner started a fresh session'): string {
  const asks = recent.length ? ` Their most recent requests, oldest first: ${recent.map(r => `"${r}"`).join('; ')}.` : ''
  return `[5dive new session] ${cause}; the previous thread (${previousThreadId}) is saved.${asks} `
    + 'Treat that as background, not as work to redo; ask if you need more of it.'
}

/** `1.1 GB`, `240 MB`: a rollout's size for the chat. */
export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`
  return `${Math.round(n / 1024 ** 2)} MB`
}

/** `146k`, `1.2k`, `850` — one width for the chat. */
export function fmtTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '?'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

/** `5h`, `weekly`, `3d`: a window named by its length, never by its slot. */
export function windowName(mins: number | null | undefined, slot: string): string {
  if (mins == null || !Number.isFinite(mins) || mins <= 0) return slot
  if (mins === 300) return '5h'
  if (mins === 10080) return 'weekly'
  if (mins % 1440 === 0) return `${mins / 1440}d`
  if (mins % 60 === 0) return `${mins / 60}h`
  return `${mins}m`
}

function fmtSpan(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  if (d) return `${d}d ${h}h`
  if (h) return `${h}h ${m % 60}m`
  return `${m}m`
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** DIVE-9629: `14:05 UTC (in 2h 10m)`, for a reset in ms. */
export function resetWhen(atMs: number, now: number): string {
  return fmtReset(Math.round(atMs / 1000), now).replace(/^resets? (?:at )?/, '')
}

/** `resets 14:05 UTC (in 2h 10m)` today, `resets Tue 6 Oct 09:00 UTC (in 2d 3h)` later. */
export function fmtReset(resetsAtSec: number, now: number): string {
  const at = new Date(resetsAtSec * 1000)
  if (Number.isNaN(at.getTime())) return ''
  const hhmm = at.toISOString().slice(11, 16)
  const today = at.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10)
  const when = today ? `${hhmm} UTC` : `${DAY[at.getUTCDay()]} ${at.getUTCDate()} ${MON[at.getUTCMonth()]} ${hhmm} UTC`
  const left = at.getTime() - now
  return left > 0 ? `resets ${when} (in ${fmtSpan(left)})` : `reset at ${when}`
}

function planName(plan: unknown): string {
  return typeof plan === 'string' && plan ? plan.replace(/_/g, ' ') : ''
}

function bucketLines(b: RateLimitSnapshot, now: number): string[] {
  const lines: string[] = []
  for (const [slot, w] of [['primary', b.primary], ['secondary', b.secondary]] as const) {
    if (!w || !Number.isFinite(Number(w.usedPercent))) continue
    const reset = w.resetsAt != null ? fmtReset(Number(w.resetsAt), now) : ''
    lines.push(`${windowName(w.windowDurationMins, slot)}: ${Math.round(Number(w.usedPercent))}% used${reset ? ` · ${reset}` : ''}`)
  }
  if (!lines.length) lines.push('no usage windows reported for this account')
  const c = b.credits
  if (c?.unlimited) lines.push('credits: unlimited')
  else if (c?.hasCredits && c.balance) lines.push(`credits: ${c.balance}`)
  if (b.rateLimitReachedType) lines.push(`⚠️ limit reached (${b.rateLimitReachedType.replace(/_/g, ' ')})`)
  return lines
}

function providerLines(buckets: RateLimitSnapshot[], now: number): string[] {
  const lines: string[] = []
  const plan = planName(buckets.find(b => b.planType)?.planType)
  if (plan) lines.push(`plan: ${plan}`)
  for (const b of buckets) {
    if (buckets.length > 1) lines.push(`${b.limitName || b.limitId || 'limit'}:`)
    lines.push(...bucketLines(b, now))
  }
  return lines
}

/** The read's buckets, the backward-compatible single view first. */
export function rateLimitBuckets(read: any): RateLimitSnapshot[] | null {
  const main = read?.rateLimits && typeof read.rateLimits === 'object' ? read.rateLimits as RateLimitSnapshot : undefined
  const out: RateLimitSnapshot[] = main ? [main] : []
  const by = read?.rateLimitsByLimitId
  if (by && typeof by === 'object') {
    for (const b of Object.values(by) as RateLimitSnapshot[]) {
      if (!b || typeof b !== 'object') continue
      if (out.some(o => (o.limitId ?? null) === (b.limitId ?? null))) continue
      out.push(b)
    }
  }
  return out.length ? out : null
}

const AUTH_REQUIRED = /authentication required|not (?:signed|logged) in|unauthori[sz]ed|\b401\b/i

/**
 * The /usage reply. Two blocks that are never mixed: what OpenAI reports about
 * the plan's windows, and this session's token counts. A percentage only ever
 * comes from the provider; token counts stay counts (codex audit, item 5).
 */
export function usageReport(o: {
  buckets?: RateLimitSnapshot[] | null
  error?: string
  cached?: RateLimitRecord
  context?: ContextUsage
  now: number
}): string {
  const lines = ['📊 Usage', '', 'Provider-reported (OpenAI):']
  if (o.buckets?.length) {
    lines.push(...providerLines(o.buckets, o.now))
  } else {
    if (o.error && AUTH_REQUIRED.test(o.error)) {
      lines.push('not available: Codex is not signed in with a ChatGPT plan, so OpenAI reports no plan limits.')
    } else {
      lines.push(`could not read it (${o.error || 'Codex returned no usage windows'}).`)
    }
    if (o.cached?.buckets.length) {
      lines.push(`last report, ${o.cached.at.slice(11, 16)} UTC:`, ...providerLines(o.cached.buckets, o.now))
    }
  }
  lines.push('', 'This session (token counts, not quota):')
  const c = o.context
  if (!c) {
    lines.push('no model call on this session yet')
  } else {
    lines.push(`last call: ${fmtTokens(c.lastInput)} in, ${fmtTokens(c.lastCached)} cached, ${fmtTokens(c.lastOutput)} out`)
    lines.push(`model calls: ${c.calls} · in context ~${fmtTokens(c.inContext)}`)
  }
  return lines.join('\n')
}

/** The /account identity line, from app-server `account/read`. */
export function accountReport(read: any, error?: string): string {
  if (error) return `Codex sign-in: could not read it (${error}).`
  const a = read?.account
  if (a?.type === 'chatgpt') {
    const plan = planName(a.planType)
    return `👤 Codex sign-in: ChatGPT${a.email ? `, ${a.email}` : ''}${plan ? ` (plan: ${plan})` : ''}.`
  }
  if (a?.type === 'apiKey') return '🔑 Codex sign-in: an OpenAI API key (billed per token, no plan limits).'
  if (a?.type === 'amazonBedrock') return '☁️ Codex sign-in: Amazon Bedrock.'
  if (a && typeof a.type === 'string') return `Codex sign-in: ${a.type}.`
  return read?.requiresOpenaiAuth === false
    ? 'Codex sign-in: none needed for this provider.'
    : '⚠️ Codex sign-in: not signed in.'
}

/** Sparse update: a null field is "not in this update", never "cleared". */
function mergeSnapshot(prev: RateLimitSnapshot | undefined, next: RateLimitSnapshot): RateLimitSnapshot {
  const out: RateLimitSnapshot = { ...(prev ?? {}) }
  for (const [k, v] of Object.entries(next ?? {})) {
    if (v !== null && v !== undefined) (out as Record<string, unknown>)[k] = v
  }
  return out
}

function inputFor(message: DispatchMessage, recovery?: RecoveryContext, handoff?: string, transcript?: string, receipts?: string): Array<Record<string, unknown>> {
  const input: Array<Record<string, unknown>> = []
  if (recovery) input.push({ type: 'text', text: recoveryLine(recovery), text_elements: [] })
  if (transcript) input.push({ type: 'text', text: transcript, text_elements: [] })
  if (handoff) input.push({ type: 'text', text: handoff, text_elements: [] })
  if (receipts) input.push({ type: 'text', text: receipts, text_elements: [] })
  if (message.route.source === 'agent') input.push({ type: 'text', text: teammateLine(), text_elements: [] })
  if (message.dropRetry) input.push({ type: 'text', text: dropRetryLine(message.dropRetry), text_elements: [] })
  if (typeof message.context === 'string' && message.context.trim()) input.push({ type: 'text', text: message.context, text_elements: [] })
  input.push({ type: 'text', text: message.text, text_elements: [] })
  const attached = attachmentInput(message.image_path)
  if (attached) input.push(attached)
  return input
}

// DIVE-7730: image_path is the chat's ONE attachment field, whatever the file
// is: the web chat, the office chat and Telegram all put the first upload
// there. Only a picture can go to the model as an image. A .txt, .pdf or .csv
// sent as localImage reached the model as "image content omitted because it
// could not be processed", so the agent never read it (measured: codex on
// qwen3:8b in the office chat). Any other file goes as its path, which the
// agent opens with its own tools.
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i
export function attachmentInput(path: unknown): Record<string, unknown> | null {
  if (typeof path !== 'string' || !path.startsWith('/')) return null
  if (IMAGE_FILE.test(path)) return { type: 'localImage', path }
  return { type: 'text', text: `[attached file: ${path} — open it from that path to read it]`, text_elements: [] }
}

/** Keep a quoted snippet short enough to stay one line of context. */
/** DIVE-10452: /goal status, from `thread/goal/get`'s goal (or null). */
export function goalStatusText(goal: any, now: number): string {
  if (!goal || typeof goal.objective !== 'string') return `No goal set.\n\nUse /goal <text>: Codex keeps working toward it.`
  const label: Record<string, string> = {
    active: '🎯 Goal', paused: '⏸ Goal (paused)', blocked: '⛔ Goal (blocked)', usageLimited: '⏳ Goal (usage limit)',
    budgetLimited: '⏳ Goal (token budget used up)', complete: '✅ Goal (done)',
  }
  const head = label[String(goal.status)] ?? '🎯 Goal'
  const mins = Math.round(Number(goal.timeUsedSeconds ?? 0) / 60)
  const created = Number(goal.createdAt) > 1e12 ? Number(goal.createdAt) : Number(goal.createdAt) * 1000 // s or ms
  const since = created > 0 ? Math.max(0, Math.round((now - created) / 60_000)) : null
  const facts = [
    since !== null ? `set ${since < 60 ? `${since} min` : `${Math.round(since / 60)} h`} ago` : '',
    mins > 0 ? `${mins} min of work` : '',
  ].filter(Boolean).join(' · ')
  return `${head}: ${goal.objective}${facts ? `\n${facts}` : ''}`
}

function snippet(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return clipEllipsis(flat, 80)
}

function errText(err: unknown): string {
  return clipUnits(String((err as { message?: string })?.message ?? err).replace(/\s+/g, ' ').trim(), 160) || 'unknown error'
}

function count(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/**
 * The transport-independent part of the Codex channel dispatcher.
 *
 * One source conversation owns a turn. More input from that same source steers
 * the active turn; input from a different source waits for the next turn. This
 * is deliberately stricter than broadcasting one turn to every channel: a
 * Telegram response must never leak into dashboard chat (or vice versa).
 */
export class ChannelDispatcher {
  private state: DispatcherState
  private serial: Promise<unknown> = Promise.resolve()
  private itemText = new Map<string, string>()
  /** The seat config's choice, read once per start: a model switch is a config
   *  write plus a restart, so a restart is exactly when it can change. */
  private configured: ModelSelection = {}
  /** DIVE-9622: the `set-model` session override; never in config.toml. */
  private modelOverride?: string
  /** The last provider rate-limit report (in memory; a restart re-reads). */
  private limits?: RateLimitRecord
  /**
   * The running Telegram turn's progress (DIVE-5504): steps for the sticky ack,
   * and an agent message of unknown phase held back until the next one shows it
   * was not the last, so only the turn's last answer notifies.
   */
  private progress?: {
    turnId: string; steps: number; startedAt: number; lastAt: number
    held?: { text: string; itemId: string }
    /** A message the chat will read as the answer has gone out (DIVE-5508). */
    answered?: boolean
    /** The newest commentary folded into the ack, kept in case no answer follows. */
    note?: { text: string; itemId: string }
  }
  /** DIVE-7811: the over-cap reply of the active turn, held back while the model rewrites it. */
  private cut?: { turnId: string; refusal: string; text: string; itemId: string }
  /** DIVE-9316: the turn that has sent a final answer with no ack to record it on. */
  private finalAnswered?: string
  /** DIVE-9629: the turn /stop asked the app-server to interrupt. */
  private stopping?: string
  /** DIVE-9629: cancels the timer that runs `state.limitHold` at its reset. */
  private holdTimer?: () => void
  /** DIVE-9977: the stall watchdog's view of the active turn (in memory). */
  private lastActivity = 0
  private openItems = new Set<string>()
  private ownerWaits = 0
  private stalled?: { turnId: string; at: number }
  /** DIVE-12251: the turn «Answer me now» paused, and the chat to answer first. */
  private pausing?: { turnId: string; routeKey: string }
  /** DIVE-12251: owner messages waiting on a busy agent, one entry per chat. */
  private waits = new Map<string, { route: DispatchRoute; queued: boolean; shown: boolean; cancel(): void }>()
  /** DIVE-12251: the running turn's step in plain words, whoever started it. */
  private step = ''
  /** DIVE-9977: the host is restarting a wedged app-server; start nothing on it. */
  private restarting = false

  constructor(
    private readonly rpc: RpcPort,
    private readonly store: StateStore,
    private readonly sink: DispatchSink,
    private readonly cwd: string,
    private readonly readConfigured?: ConfiguredModel,
    private readonly rolloutSize?: RolloutSize,
    private readonly clock: HoldClock = REAL_CLOCK,
    /** DIVE-9629: true once, when a «Switch to» tap asked this start to run the held messages now. */
    private readonly resumeNow?: () => boolean,
  ) {
    const loaded = migrateState<DispatcherState>(store.load())
    this.state = loaded.state
    if (loaded.quarantine) {
      // DIVE-3969: typically a rollback below the bridge that wrote the file.
      // Start clean rather than resume a thread or replay a queue on a misread,
      // and say so on the next turn — the same sentence as any lost thread.
      store.quarantine?.(loaded.quarantine)
      this.state.recovery = {
        kind: 'thread-lost',
        at: new Date().toISOString(),
        detail: `${loaded.quarantine}, so it was set aside and none of the earlier conversation is in context`,
      }
    }
  }

  /** What the seat config asked for at the last start (empty when unreadable). */
  configuredModel(): ModelSelection {
    return { ...this.configured }
  }

  /** DIVE-9622: the `set-model` override every turn runs on, if any. */
  modelOverrideNow(): string | undefined {
    return this.modelOverride
  }

  /** The model the next turn asks for: the override, else the seat's own. */
  private turnModel(): string | undefined {
    return this.modelOverride ?? this.configured.model
  }

  snapshot(): DispatcherState {
    return structuredClone(this.state)
  }

  /**
   * Record that this process is going down on purpose. Called from the shutdown
   * path, synchronously, because an exit is not a place to await anything.
   */
  markCleanShutdown(): void {
    if (this.state.cleanExit) return
    this.state.cleanExit = true
    this.persist()
  }

  async initialize(): Promise<void> {
    await this.enqueueSerial(async () => {
      const interrupted = this.state.active
      const wasClean = this.state.cleanExit === true
      this.state.active = undefined
      this.state.cleanExit = undefined
      // A compaction that never started died with the old app-server; one that
      // did start is the `interrupted` turn above. Either way it is not pending.
      this.state.compacting = undefined
      let threadLost = ''
      this.configured = await this.loadConfigured()
      // Too large to resume is not tried: the attempt is what kills the process.
      const oversized = this.state.threadId ? this.rolloutBytes(this.state.threadId) : null
      if (this.state.threadId && oversized !== null && oversized > ROLLOUT_RESUME_CAP_BYTES) {
        this.retireThread(oversized)
      } else if (this.state.threadId) {
        try {
          // A resumed thread keeps the model its rollout was saved with, NOT the
          // one config.toml names now (DIVE-4924: the seat said Astra, the
          // thread answered on Sol). So the configured choice is passed as an
          // override — history is kept, the model is the seat's.
          const resumed = await this.rpc.request('thread/resume', {
            threadId: this.state.threadId,
            ...(this.configured.model ? { model: this.configured.model } : {}),
            ...(this.configured.effort ? { config: { model_reasoning_effort: this.configured.effort } } : {}),
            ...this.resumeInstructions(),
          })
          this.recordModel('thread/resume', resumed?.model, resumed?.reasoningEffort)
          const was = typeof resumed?.modelProvider === 'string' ? resumed.modelProvider : ''
          if (this.configured.provider && was && was !== this.configured.provider) this.retireProviderThread(was)
        } catch (err) {
          // A thread the app-server no longer has is not a fatal condition, but
          // it is not a silent one either: the conversation the person on the
          // other end is still holding in their head no longer exists here.
          threadLost = clipUnits(String((err as { message?: string })?.message ?? err).replace(/\s+/g, ' ').trim(), 120)
            || 'the app-server rejected the resume'
          this.state.threadId = undefined
        }
      }
      if (!this.state.threadId) await this.startThread()

      const facts: string[] = []
      if (interrupted) {
        facts.push(`the turn you were running was cut off before it finished (it was started by: "${snippet(interrupted.message.text)}")`)
      }
      if (threadLost) {
        facts.push(`the previous Codex thread could not be resumed (${threadLost}), so none of the earlier conversation is in context`)
      }
      if (facts.length > 0) {
        this.state.recovery = {
          kind: threadLost ? 'thread-lost' : 'interrupted',
          at: new Date().toISOString(),
          detail: facts.join('; '),
        }
      }
      this.persist()

      // The cut-off turn's chat is the one person known to be waiting: it hears
      // why now. Otherwise the next chat message's route carries it.
      if (interrupted && this.state.notice && interrupted.route.source !== 'agent') {
        await this.publishNotice(interrupted.route)
      }
      // DIVE-9629: a usage-limit hold outlives the restart. A «Switch to» tap
      // (another account now) or a reset already past runs it now; otherwise
      // its timer is armed again.
      const hold = this.state.limitHold
      if (hold) {
        let now = false
        try { now = Boolean(this.resumeNow?.()) } catch {}
        if (now || hold.until <= this.clock.now()) this.releaseHold()
        else this.armHold()
      }
      if (interrupted) {
        // Exactly once per interrupted turn: `active` is cleared and persisted
        // above, so a second restart before any new work says nothing at all.
        const cause = wasClean
          ? 'The local Codex dispatcher restarted'
          : 'The local Codex dispatcher stopped unexpectedly (crash, kill, or host reboot)'
        await this.sink.publish(
          interrupted.route,
          `${cause} before the previous turn completed. Please resend that message if you still need a response.`,
          { turnId: interrupted.turnId, kind: 'error' },
        )
      }
      await this.startNext()
    })
  }

  /** What OpenAI last reported about the plan's windows, if anything. */
  rateLimits(): RateLimitRecord | undefined {
    return this.limits ? structuredClone(this.limits) : undefined
  }

  async submit(message: DispatchMessage): Promise<'started' | 'steered' | 'queued' | 'duplicate' | 'ran' | 'held' | 'dropped'> {
    if (message.control && IMMEDIATE_CONTROLS.includes(message.control)) return this.runImmediate(message)
    return this.enqueueSerial(async () => {
      if (this.state.seen.includes(message.id) || this.state.pending.some(m => m.id === message.id)
        || this.state.active?.message.id === message.id
        || this.state.limitHold?.messages.some(m => m.id === message.id)) return 'duplicate'
      if (this.dropStale(message)) {
        this.persist()
        return 'dropped'
      }

      // DIVE-9629: the plan is out until the reset. A chat message joins the
      // hold instead of starting a turn that is refused the same way.
      const hold = this.state.limitHold
      if (hold && !message.control && message.route.source !== 'agent' && hold.until > this.clock.now()) {
        this.holdMessage(message, hold.until)
        await this.sink.publish(message.route,
          `⏳ Still at the Codex usage limit. I'll answer this after the reset, ${resetWhen(hold.until - RESUME_PAD_MS, this.clock.now())}.`,
          { turnId: '', kind: 'control' })
        return 'held'
      }

      this.expireCompaction()
      // Nothing holds the thread but work is still queued (a lost compaction just
      // timed out, or a start failed): that work goes first, this joins the back.
      if (!this.state.active && !this.state.compacting && this.state.pending.length > 0) {
        this.state.pending.push(message)
        this.persist()
        await this.startNext()
        return this.state.pending.some(m => m.id === message.id) ? 'queued' : 'started'
      }
      // A control verb, or anything arriving while a compaction runs, waits for
      // the turn boundary: a reset cannot steer a turn, and a message steered
      // into a compaction would be summarised away rather than answered.
      if (this.state.active || this.state.compacting) {
        // Order is the contract: "/clear" then "do X" means X belongs to the new
        // session, so nothing steers past a control still waiting in the queue.
        if (message.control || this.state.compacting || this.state.active?.message.control
          || this.state.active?.message.cut
          || this.state.pending.some(m => m.control)
          || this.state.active!.routeKey !== routeKey(message.route)) {
          this.state.pending.push(message)
          this.persist()
          this.armWait(message, true)
          return 'queued'
        }
        const active = this.state.active!
        const result = await this.rpc.request('turn/steer', {
          threadId: this.requireThread(),
          expectedTurnId: active.turnId,
          clientUserMessageId: message.id,
          input: inputFor(message),
        })
        if (result?.turnId !== active.turnId) {
          throw new Error('turn/steer did not confirm the active turn')
        }
        this.remember(message)
        this.markSeen(message.id)
        this.touch()
        this.persist()
        this.armWait(message, false)
        return 'steered'
      }

      await this.startMessage(message)
      if (!this.state.active && !this.state.compacting) await this.startNext()
      return 'started'
    })
  }

  /**
   * A control that does not touch the thread runs now, outside the turn queue:
   * an effort change or a usage read must not wait behind a long turn, and is
   * never steered into it. Only the dedup bookkeeping takes the serial lock, so
   * a slow provider read never holds up the running turn's events.
   */
  private async runImmediate(message: DispatchMessage): Promise<'ran' | 'duplicate'> {
    const dup = await this.enqueueSerial(async () => {
      if (this.state.seen.includes(message.id)) return true
      this.markSeen(message.id)
      this.persist()
      return false
    })
    if (dup) return 'duplicate'
    const route = message.route
    if (message.control === 'interrupt') {
      await this.interrupt(route)
    } else if (message.control === 'answer-now') {
      await this.answerNow(route)
    } else if (message.control === 'goal') {
      await this.goalControl(message)
    } else if (message.control === 'pick-model') {
      await this.pickModel(message)
    } else if (message.control === 'set-effort') {
      await this.setEffort(message)
    } else if (message.control === 'set-model') {
      await this.setModel(message)
    } else if (message.control === 'usage') {
      let read: any
      let error: string | undefined
      try { read = await this.rpc.request('account/rateLimits/read', {}) } catch (err) { error = errText(err) }
      const buckets = error ? null : rateLimitBuckets(read)
      if (buckets) this.limits = { buckets, at: new Date().toISOString(), from: 'read' }
      const ctx = this.state.context?.threadId === this.state.threadId ? this.state.context : undefined
      await this.sink.publish(route, usageReport({ buckets, error, cached: this.limits, context: ctx, now: Date.now() }),
        { turnId: '', kind: error ? 'error' : 'control' })
    } else {
      let read: any
      let error: string | undefined
      try { read = await this.rpc.request('account/read', {}) } catch (err) { error = errText(err) }
      await this.sink.publish(route, accountReport(read, error), { turnId: '', kind: error ? 'error' : 'control' })
    }
    return 'ran'
  }

  /**
   * DIVE-10452: Telegram's /goal on Codex's own thread goal. Runs at once, even
   * mid-turn. A goal set (or resumed) while nothing runs also starts a turn on
   * it, so the owner sees work begin; later turns Codex starts on its own for
   * the goal are adopted in `notification`.
   */
  private async goalControl(message: DispatchMessage): Promise<void> {
    const route = message.route
    const op = message.goal?.op
    const threadId = this.state.threadId
    if (!op || !GOAL_OPS.includes(op)) {
      await this.sink.publish(route, `Unknown /goal command. Try /goal <text>, /goal status, pause, resume or clear.`,
        { turnId: '', kind: 'error' })
      return
    }
    if (!threadId) {
      await this.sink.publish(route, `No session is open yet. Send a message first, then set the goal.`, { turnId: '', kind: 'error' })
      return
    }
    const fail = (what: string, err: unknown) => this.sink.publish(route, `Could not ${what}: ${errText(err)}`, { turnId: '', kind: 'error' })
    if (op === 'status') {
      let goal: any
      try { goal = (await this.rpc.request('thread/goal/get', { threadId }))?.goal } catch (err) { await fail('read the goal', err); return }
      await this.sink.publish(route, goalStatusText(goal, this.clock.now()), { turnId: '', kind: 'control' })
      return
    }
    if (op === 'clear') {
      let cleared = false
      try { cleared = Boolean((await this.rpc.request('thread/goal/clear', { threadId }))?.cleared) } catch (err) { await fail('clear the goal', err); return }
      await this.enqueueSerial(async () => { this.state.goal = undefined; this.persist() })
      await this.sink.publish(route, cleared ? `Goal cleared.` : `No goal to clear.`, { turnId: '', kind: 'control' })
      return
    }
    let objective = ''
    if (op === 'set') {
      objective = (message.goal?.objective ?? '').replace(/\s+/g, ' ').trim()
      if (!objective) {
        await this.sink.publish(route, `Say what the goal is: /goal <text>.`, { turnId: '', kind: 'error' })
        return
      }
    }
    let goal: any
    try {
      goal = (await this.rpc.request('thread/goal/set', {
        threadId,
        ...(op === 'set' ? { objective } : {}),
        status: op === 'pause' ? 'paused' : 'active',
      }))?.goal
    } catch (err) {
      await fail(op === 'set' ? 'set the goal' : `${op} the goal`, err)
      return
    }
    objective = String(goal?.objective ?? objective)
    if (op === 'pause') {
      await this.sink.publish(route, `⏸ Goal paused. /goal resume to continue.`, { turnId: '', kind: 'control' })
      return
    }
    const idle = await this.enqueueSerial(async () => {
      this.state.goal = { route, objective, threadId }
      this.persist()
      return !this.state.active && !this.state.compacting && !this.state.limitHold
    })
    await this.sink.publish(route, op === 'set'
      ? `🎯 Goal set: ${snippet(objective)}${idle ? '' : `\nThe running turn finishes first.`}`
      : `▶ Goal resumed: ${snippet(objective)}`, { turnId: '', kind: 'control' })
    if (idle) {
      await this.submit({
        id: `goal-start:${message.id}`,
        text: op === 'set' ? `Your owner set you a goal: ${objective}\nWork toward it now.` : `Your owner resumed your goal: ${objective}\nKeep working toward it.`,
        route,
      })
    }
  }

  /**
   * DIVE-10452: /resume — reopen the thread /checkpoint saved, at the turn
   * boundary. The current thread is kept as a receipt; a failed or oversized
   * resume keeps it as the live one.
   */
  private async resumeSession(message: DispatchMessage): Promise<void> {
    const route = message.route
    const target = message.resumeThread
    const say = async (text: string, kind: 'control' | 'error') => {
      this.persist()
      await this.sink.publish(route, text, { turnId: '', kind })
    }
    if (!isThreadId(target)) { await say(`That checkpoint names no session I can open.`, 'error'); return }
    const previous = this.state.threadId
    if (target === previous) { await say(`📌 Already in that session.`, 'control'); return }
    const bytes = this.rolloutBytes(target)
    if (bytes !== null && bytes > ROLLOUT_RESUME_CAP_BYTES) {
      await say(`Session ${target.slice(0, 8)} has grown too large to reopen (${fmtBytes(bytes)} on disk). Still on the current one.`, 'error')
      return
    }
    let resumed: any
    try {
      resumed = await this.rpc.request('thread/resume', {
        threadId: target,
        ...(this.configured.model ? { model: this.configured.model } : {}),
        ...(this.configured.effort ? { config: { model_reasoning_effort: this.configured.effort } } : {}),
        ...this.resumeInstructions(),
      })
    } catch (err) {
      await say(`Could not reopen session ${target.slice(0, 8)}: ${errText(err)}. Still on the current one.`, 'error')
      return
    }
    // DIVE-10585: a checkpoint from before the seat's provider moved would run
    // on the old provider (and its sign-in), not the seat's.
    const was = typeof resumed?.modelProvider === 'string' ? resumed.modelProvider : ''
    if (this.configured.provider && was && was !== this.configured.provider) {
      await say(`Session ${target.slice(0, 8)} was started on another AI provider, so it cannot reopen on the one this agent uses now. Still on the current one.`, 'error')
      return
    }
    if (previous) this.addReceipt(previous, 'left for a /resume checkpoint')
    this.state.threadId = target
    this.state.context = undefined
    this.state.handoff = undefined
    this.state.recent = []
    this.recordModel('thread/resume', resumed?.model, resumed?.reasoningEffort)
    await say(`▶ Back in session ${target.slice(0, 8)}, with its full history.`, 'control')
  }

  /**
   * Writes `model_reasoning_effort` through the app-server (config.toml, so a
   * restart keeps it) and moves the configured effort the next `turn/start`
   * passes. The running turn keeps the effort it started with.
   */
  private async setEffort(message: DispatchMessage): Promise<void> {
    const route = message.route
    const level = message.effort
    if (!isEffortLevel(level)) {
      await this.sink.publish(route, `Unknown effort "${String(level ?? '')}". Pick one of: ${EFFORT_LEVELS.join(', ')}.`,
        { turnId: '', kind: 'error' })
      return
    }
    const before = this.configured.effort ?? this.state.threadModel?.effort
    let res: any
    try {
      res = await this.rpc.request('config/value/write', { keyPath: 'model_reasoning_effort', value: level, mergeStrategy: 'replace' })
      if (res?.status !== 'ok' && res?.status !== 'okOverridden') throw new Error('Codex did not confirm the config write')
    } catch (err) {
      await this.sink.publish(route, `Could not change effort: ${errText(err)}. Still ${before ?? 'the default'}.`,
        { turnId: '', kind: 'error' })
      return
    }
    this.configured = { ...this.configured, effort: level }
    const running = Boolean(this.state.active && !this.state.active.message.control)
    const effective = res.status === 'okOverridden' ? res.overriddenMetadata?.effectiveValue : undefined
    const override = typeof effective === 'string' && effective !== level
      ? ` Another config layer sets ${effective}, so a restart goes back to it.` : ''
    await this.sink.publish(route, running
      ? `🧠 Effort now ${level}. It applies from the next turn; the running turn keeps ${before ?? 'its effort'}.${override}`
      : `🧠 Effort now ${level}, from the next turn.${override}`, { turnId: '', kind: 'control' })
  }

  /**
   * DIVE-9622: a session override for the model, for 5dive's Auto model (the
   * heartbeat picks a lighter model for a simple task). Never written to
   * config.toml: the seat's set model stays the owner's choice and is what
   * `default`, a restart, or a plan refusal of the override goes back to. The
   * running turn keeps its model; the next `turn/start` carries the new one.
   */
  private async setModel(message: DispatchMessage): Promise<void> {
    const route = message.route
    const want = message.model
    if (!isModelId(want)) {
      await this.sink.publish(route, `Unknown model "${String(want ?? '')}".`, { turnId: '', kind: 'error' })
      return
    }
    const seat = this.configured.model
    this.modelOverride = want === 'default' || want === seat ? undefined : want
    const now = this.modelOverride ?? seat ?? 'its default model'
    await this.sink.publish(route, this.modelOverride
      ? `🧠 Model now ${now} for this session, from the next turn.`
      : `🧠 Model back to ${now}, from the next turn.`, { turnId: '', kind: 'control' })
  }

  /**
   * DIVE-9629: /stop. Interrupts the running turn through the app-server; the
   * turn's own `turn/completed` (status `interrupted`) then says it stopped.
   * Drops a usage-limit hold too, so /stop is also how the owner cancels the
   * auto-resume. Queued messages stay queued: they are newer asks. Work paused
   * by «Answer me now» is not one of them (DIVE-12251): it is the work the owner
   * is stopping, so it is dropped even when its answer turn is what runs now.
   */
  private async interrupt(route: DispatchRoute): Promise<void> {
    const r = await this.enqueueSerial(async () => {
      const dropped = this.state.limitHold?.messages.length ?? 0
      if (dropped) {
        this.holdTimer?.()
        this.holdTimer = undefined
        this.state.limitHold = undefined
        this.persist()
      }
      const kept = this.state.pending.filter(m => !m.pausedWork)
      const paused = kept.length < this.state.pending.length
      if (paused) {
        this.state.pending = kept
        this.persist()
      }
      const active = this.state.active
      if (!active) return { dropped, paused, turn: false as const }
      try {
        await this.rpc.request('turn/interrupt', { threadId: this.requireThread(), turnId: active.turnId })
      } catch (err) {
        return { dropped, paused, turn: false as const, error: errText(err) }
      }
      this.stopping = active.turnId
      return { dropped, paused, turn: true as const }
    })
    const held = (r.dropped ? ` The message${r.dropped === 1 ? '' : 's'} waiting for the usage limit to reset won't run.` : '')
      + (r.paused ? " The work you paused won't go on." : '')
    if (r.error) {
      await this.sink.publish(route, `Could not stop the current turn: ${r.error}.${held}`, { turnId: '', kind: 'error' })
    } else if (!r.turn) {
      await this.sink.publish(route, held ? `✋ Stopped.${held}` : 'Nothing is running.', { turnId: '', kind: 'control' })
    } else if (held) {
      await this.sink.publish(route, `✋ Stopping.${held}`, { turnId: '', kind: 'control' })
    }
    // A running turn's stop is said by its turn/completed, once it has stopped.
  }

  /** DIVE-12251: one wait per chat, so a burst of messages shares one line. */
  private armWait(message: DispatchMessage, queued: boolean): void {
    if (message.route.source !== 'telegram' || message.control || needsNoWords(message.text)) return
    let on = false
    try { on = Boolean(this.sink.busyReply?.()) } catch {}
    if (!on) return
    const key = routeKey(message.route)
    const open = this.waits.get(key)
    if (open) { open.queued ||= queued; return }
    const wait = { route: message.route, queued, shown: false, cancel: () => {} }
    this.waits.set(key, wait)
    wait.cancel = this.clock.later(() => {
      void this.enqueueSerial(async () => {
        if (this.waits.get(key) !== wait || !this.state.active) return
        wait.shown = true
        await this.publishProgress(wait.route, this.step || 'Working',
          { turnId: '', kind: 'busy', pausable: wait.queued && !this.pauseRefusal(key) })
      })
    }, BUSY_LINE_MS)
  }

  /** The chat was answered, or its message's own turn began: the line goes. */
  private async endWait(route: DispatchRoute): Promise<void> {
    const wait = this.waits.get(routeKey(route))
    if (!wait) return
    this.waits.delete(routeKey(route))
    wait.cancel()
    if (wait.shown) await this.publishProgress(route, 'answered', { turnId: '', kind: 'busy-done' })
  }

  /**
   * DIVE-12251: why the running turn cannot be paused for <key>'s waiting
   * message right now, or '' when it can. Each is a state the queue depends on:
   * a compaction or a rewrite would be lost, a reset still queued must run
   * before what was sent after it, a goal turn is restarted by Codex itself,
   * and a turn waiting for an approval is already waiting for the owner.
   */
  private pauseRefusal(key: string): string {
    const active = this.state.active
    if (!active) return 'nothing is running'
    if (this.state.compacting || active.message.control) return 'the session is being compacted'
    if (active.message.cut) return 'a reply is being shortened'
    if (active.message.id.startsWith('goal:') || this.state.goal) return 'a goal is running'
    if (this.ownerWaits > 0) return 'a step is waiting for an approval'
    if (this.stalled || this.stopping || this.pausing) return 'the turn is already stopping'
    const at = this.state.pending.findIndex(m => !m.control && routeKey(m.route) === key)
    if (at < 0) return 'nothing is waiting'
    if (this.state.pending.slice(0, at).some(m => m.control)) return 'a session change is queued first'
    return ''
  }

  /**
   * DIVE-12251: «Answer me now». Interrupts the turn through the app-server;
   * its `turn/completed` (interrupted) then queues the owner's message first
   * and the paused work right behind it, on the same thread, so the work goes
   * on with everything it had. Only ever from the owner's tap.
   */
  private async answerNow(route: DispatchRoute): Promise<void> {
    const key = routeKey(route)
    const why = await this.enqueueSerial(async () => {
      // Its own turn already runs (or it was answered): the tap has its wish.
      if (!this.state.pending.some(m => !m.control && routeKey(m.route) === key)) return null
      if (this.pausing?.routeKey === key) return null // a second tap
      const refusal = this.pauseRefusal(key)
      if (refusal) return refusal
      const turnId = this.state.active!.turnId
      // Before the request, and kept if it fails: an interrupt that timed out
      // may still land, and the work it cuts off must then be picked up again.
      this.pausing = { turnId, routeKey: key }
      try {
        await withTimeout(this.rpc.request('turn/interrupt', { threadId: this.requireThread(), turnId }),
          INTERRUPT_REQUEST_TIMEOUT_MS, 'turn/interrupt')
      } catch (err) {
        return errText(err)
      }
      return null
    })
    if (!why) return
    this.sink.log?.(`answer-now not possible: ${why}`)
    await this.publishProgress(route, this.step || 'Working', { turnId: '', kind: 'busy', refused: true })
  }

  /** The owner's waiting messages first, the paused work next, then the rest. */
  private queuePaused(key: string, paused: DispatchMessage | null): void {
    const mine = (m: DispatchMessage) => !m.control && routeKey(m.route) === key
    // Only what was sent before any queued control: order around it is a contract.
    const cut = this.state.pending.findIndex(m => m.control)
    const head = cut < 0 ? this.state.pending : this.state.pending.slice(0, cut)
    const tail = cut < 0 ? [] : this.state.pending.slice(cut)
    const first = head.filter(mine).map((m, i) => i || !paused ? m
      : { ...m, context: [m.context, ANSWER_NOW_LINE].filter(Boolean).join('\n') })
    this.state.pending = [...first, ...(paused ? [paused] : []), ...head.filter(m => !mine(m)), ...tail]
  }

  /**
   * DIVE-9629: the owner's /model pick. Unlike `set-model` (Auto model's session
   * override) this is the seat's own model: written to config.toml so a restart
   * keeps it, and it replaces any override. The running turn keeps its model.
   */
  private async pickModel(message: DispatchMessage): Promise<void> {
    const route = message.route
    const want = message.model
    if (!isModelId(want) || want === 'default') {
      await this.sink.publish(route, `Unknown model "${String(want ?? '')}".`, { turnId: '', kind: 'error' })
      return
    }
    const before = this.turnModel() ?? this.state.threadModel?.model
    let res: any
    try {
      res = await this.rpc.request('config/value/write', { keyPath: 'model', value: want, mergeStrategy: 'replace' })
      if (res?.status !== 'ok' && res?.status !== 'okOverridden') throw new Error('Codex did not confirm the config write')
    } catch (err) {
      await this.sink.publish(route, `Could not change the model: ${errText(err)}. Still ${before ?? 'the default'}.`,
        { turnId: '', kind: 'error' })
      return
    }
    this.configured = { ...this.configured, model: want }
    this.modelOverride = undefined
    // A model the plan once refused is the owner's to retry.
    if (this.state.refusedModels?.includes(want)) {
      this.state.refusedModels = this.state.refusedModels.filter(m => m !== want)
      this.persist()
    }
    const effective = res.status === 'okOverridden' ? res.overriddenMetadata?.effectiveValue : undefined
    const override = typeof effective === 'string' && effective !== want
      ? ` Another config layer sets ${effective}, so a restart goes back to it.` : ''
    const running = Boolean(this.state.active && !this.state.active.message.control)
    await this.sink.publish(route, running
      ? `🧠 Model now ${want}. It applies from the next turn; the running turn finishes on ${before ?? 'its model'}.${override}`
      : `🧠 Model now ${want}, from the next turn. No restart.${override}`, { turnId: '', kind: 'control' })
  }

  /** DIVE-9629: when the held messages run, if any are held. */
  limitHoldUntil(): { until: number; count: number } | undefined {
    const h = this.state.limitHold
    return h ? { until: h.until, count: h.messages.length } : undefined
  }

  private holdMessage(message: DispatchMessage, until: number): void {
    const { planRetry, dropRetry, ...clean } = message
    void planRetry; void dropRetry
    const prior = this.state.limitHold?.messages ?? []
    this.state.limitHold = {
      until: Math.max(until, this.state.limitHold?.until ?? 0),
      messages: [...prior.filter(m => m.id !== message.id), clean].slice(-MAX_HELD),
    }
    this.markSeen(message.id)
    this.persist()
    this.armHold()
  }

  private armHold(): void {
    this.holdTimer?.()
    const hold = this.state.limitHold
    if (!hold) { this.holdTimer = undefined; return }
    this.holdTimer = this.clock.later(() => {
      void this.enqueueSerial(async () => {
        if (!this.state.limitHold) return
        this.releaseHold()
        await this.startNext()
      }).catch(() => {})
    }, hold.until - this.clock.now())
  }

  /** The held messages go to the front of the queue, in the order they came. */
  private releaseHold(): void {
    this.holdTimer?.()
    this.holdTimer = undefined
    const hold = this.state.limitHold
    if (!hold) return
    this.state.limitHold = undefined
    const queued = new Set(this.state.pending.map(m => m.id))
    this.state.pending.unshift(...hold.messages.filter(m => !queued.has(m.id)))
    this.persist()
  }

  /** Control verbs this dispatcher executes; advertised in health. */
  controls(): readonly ControlOp[] {
    return CONTROL_OPS
  }

  private async runControl(message: DispatchMessage): Promise<void> {
    const op = message.control!
    const route = message.route
    this.markSeen(message.id)
    if (op === 'compact') {
      const before = this.state.context?.threadId === this.state.threadId ? this.state.context?.inContext : undefined
      try {
        await this.rpc.request('thread/compact/start', { threadId: this.requireThread() })
      } catch (err) {
        this.persist()
        await this.sink.publish(route, `Could not compact this session: ${errText(err)}`, { turnId: '', kind: 'error' })
        return
      }
      // The app-server runs the compaction as a turn of its own (measured on
      // codex 0.153.3: turn/started → contextCompaction item → turn/completed).
      // `turn/started` adopts it as the active turn so the queue waits for it.
      this.state.compacting = { message, at: new Date().toISOString(), ...(before ? { before } : {}) }
      this.persist()
      return
    }
    if (op === 'resume-session') {
      this.state.freshThread = undefined
      await this.resumeSession(message)
      return
    }
    if (op !== 'new-session') {
      // Immediate verbs never reach the turn queue (submit runs them at once);
      // one found here is a stray, and is dropped rather than read as a reset.
      this.persist()
      return
    }
    if (route.source === 'agent' && this.state.freshThread && this.state.threadId) {
      this.persist()
      this.sink.log?.(`skipped a teammate's reset ${message.id}: the session is already fresh`)
      return
    }
    const previous = this.state.threadId
    const usage = this.state.context?.threadId === previous ? this.state.context : undefined
    if (previous) {
      this.addReceipt(previous, route.source === 'agent' ? 'a new task (5dive)' : `requested from ${route.source}`)
    }
    try {
      await this.startThread()
    } catch (err) {
      // Keep the old thread rather than strand the seat with none.
      if (previous) {
        this.state.threadId = previous
        this.state.sessions = this.state.sessions?.slice(0, -1)
      }
      this.persist()
      await this.sink.publish(route, `Could not start a new session: ${errText(err)}. Still on the current one.`, { turnId: '', kind: 'error' })
      return
    }
    this.state.context = undefined
    this.state.handoff = previous ? handoffLine(previous, this.state.recent ?? []) : undefined
    this.state.recent = []
    this.state.freshThread = true
    this.persist()
    const was = usage ? ` The previous one carried ~${fmtTokens(usage.inContext)} tokens over ${usage.calls} model call${usage.calls === 1 ? '' : 's'}.` : ''
    const saved = previous ? ` It is saved as ${previous.slice(0, 8)}; your next message starts the new one with a short note of what you last asked.` : ''
    // An agent-sourced reset (a new 5dive task) goes to the dispatcher log only;
    // `publish` drops the agent route before it reaches any chat.
    await this.sink.publish(route, `🆕 Fresh session.${was}${saved}`, { turnId: '', kind: 'control' })
  }

  private addReceipt(threadId: string, reason: string): void {
    const usage = this.state.context?.threadId === threadId ? this.state.context : undefined
    const receipt: SessionReceipt = {
      threadId,
      endedAt: new Date().toISOString(),
      reason,
      ...(usage ? { calls: usage.calls, inContext: usage.inContext } : {}),
    }
    this.state.sessions = [...(this.state.sessions ?? []), receipt].slice(-MAX_RECEIPTS)
  }

  /** Best-effort: a rollout that cannot be measured is resumed as before. */
  private rolloutBytes(threadId: string): number | null {
    try {
      const n = this.rolloutSize?.(threadId)
      return typeof n === 'number' && Number.isFinite(n) ? n : null
    } catch { return null }
  }

  /**
   * The dispatcher's own `new-session` (DIVE-5918): receipt the current thread
   * as too large, carry the handoff, and owe the person one sentence on why.
   * Leaves no thread; the caller starts the next one.
   */
  private retireThread(bytes: number): void {
    const size = fmtBytes(bytes)
    this.retire(`rollout too large to resume (${size})`,
      `The session had grown too large to reopen (${size} on disk)`,
      `the previous one had grown too large to reopen (${size} on disk)`)
  }

  /**
   * DIVE-10585 (box report 3431): Codex pins a thread to the provider it was
   * started on; `thread/resume` cannot move it (codex 0.173 refuses a
   * `modelProvider` that differs from the saved one). A seat moved from its
   * ChatGPT login to its own AI provider kept resuming its old OpenAI thread,
   * so compaction ran OpenAI's remote compact on the expired login and the seat
   * stopped. The thread is receipted and a fresh one starts on the seat's
   * provider; memory and the task board are files, untouched.
   */
  private retireProviderThread(was: string): void {
    const now = this.configured.provider!
    this.retire(`started on another AI provider (${was}, the seat now uses ${now})`,
      `The session was started on another AI provider (${was}) and this seat now uses ${now}`,
      `the previous one was started on another AI provider and could not move to the one this agent uses now`)
  }

  private retire(receipt: string, handoff: string, notice: string): void {
    const previous = this.state.threadId!
    this.addReceipt(previous, receipt)
    this.state.threadId = undefined
    this.state.context = undefined
    this.state.handoff = handoffLine(previous, this.state.recent ?? [], `${handoff}, so the dispatcher started a fresh one`)
    this.state.recent = []
    this.state.notice = `🆕 Fresh session: ${notice}. `
      + `It is saved as ${previous.slice(0, 8)}; the new one starts with a short note of what you last asked.`
  }

  /** Sends the owed rotation notice; kept for the next route if the send fails. */
  private async publishNotice(route: DispatchRoute): Promise<void> {
    const notice = this.state.notice
    if (!notice) return
    try {
      await this.sink.publish(route, notice, { turnId: '', kind: 'control' })
    } catch { return }
    this.state.notice = undefined
    this.persist()
  }

  /**
   * At a turn boundary, a rollout past ROLLOUT_ROTATE_BYTES rotates before a
   * restart could meet it at the boot cap. A failed start keeps the old thread.
   * Not while work paused by «Answer me now» waits (DIVE-12251): it goes on with
   * what this thread holds, and the boundary after it rotates instead.
   */
  private async rotateIfLarge(route: DispatchRoute): Promise<void> {
    const threadId = this.state.threadId
    if (!threadId) return
    if ([...this.state.pending, ...(this.state.limitHold?.messages ?? [])].some(m => m.pausedWork)) return
    const bytes = this.rolloutBytes(threadId)
    if (bytes === null || bytes <= ROLLOUT_ROTATE_BYTES) return
    const before = { context: this.state.context, recent: this.state.recent, handoff: this.state.handoff, notice: this.state.notice }
    this.retireThread(bytes)
    try {
      await this.startThread()
    } catch {
      this.state.threadId = threadId
      this.state.sessions = this.state.sessions?.slice(0, -1)
      Object.assign(this.state, before)
      return
    }
    this.persist()
    if (route.source !== 'agent') await this.publishNotice(route)
  }

  /** A compaction whose turn never arrived must not hold the queue forever;
   *  the caller drains what queued behind it, in order. */
  private expireCompaction(): void {
    const c = this.state.compacting
    if (!c || this.state.active) return
    if (Date.now() - Date.parse(c.at) <= COMPACT_START_TIMEOUT_MS) return
    this.state.compacting = undefined
    this.persist()
  }

  /**
   * The clock half of `expireCompaction`: called on an interval by the host so
   * a message queued behind a lost compaction (or a failed start) is answered
   * without waiting for another inbound to arrive. A no-op while a turn runs.
   */
  async tick(): Promise<void> {
    await this.enqueueSerial(async () => {
      await this.checkStall()
      this.expireCompaction()
      await this.startNext()
    })
  }

  /**
   * DIVE-9977: the host is waiting on the owner for the active turn (an
   * approval). The turn is silent meanwhile and that is not a stall.
   */
  async waitingOnOwner<T>(fn: () => Promise<T>): Promise<T> {
    this.ownerWaits++
    try { return await fn() } finally {
      this.ownerWaits--
      this.touch()
    }
  }

  private touch(): void {
    this.lastActivity = this.clock.now()
  }

  /** A new active turn: its clock starts now, with nothing open. */
  private watchTurn(): void {
    this.step = ''
    this.pausing = undefined
    this.openItems.clear()
    this.stalled = undefined
    this.touch()
  }

  /**
   * DIVE-9977: called on the host's tick. A silent active turn is interrupted;
   * one the interrupt does not end in time is released here, and the host
   * restarts the app-server. Either way the waiting chat hears one line and
   * the queue moves.
   */
  private async checkStall(): Promise<void> {
    const active = this.state.active
    if (!active) {
      this.stalled = undefined
      return
    }
    const now = this.clock.now()
    if (this.stalled?.turnId === active.turnId) {
      if (now - this.stalled.at >= STALL_INTERRUPT_GRACE_MS) await this.abandonStalled('the turn did not stop after turn/interrupt')
      return
    }
    if (this.ownerWaits > 0) return
    if (!this.lastActivity) {
      this.touch()
      return
    }
    if (now - this.lastActivity < (this.openItems.size ? STALL_OPEN_ITEM_MS : STALL_MS)) return
    this.stalled = { turnId: active.turnId, at: now }
    try {
      await withTimeout(this.rpc.request('turn/interrupt', { threadId: this.requireThread(), turnId: active.turnId }),
        INTERRUPT_REQUEST_TIMEOUT_MS, 'turn/interrupt')
    } catch (err) {
      await this.abandonStalled(`turn/interrupt failed: ${errText(err)}`)
    }
    // Otherwise its turn/completed (status interrupted) releases it.
  }

  /** The app-server never ended the stalled turn: release it without waiting. */
  private async abandonStalled(why: string): Promise<void> {
    const active = this.state.active!
    const turnId = active.turnId
    this.stalled = undefined
    const progress = this.progress?.turnId === turnId ? this.progress : undefined
    this.progress = undefined
    const answered = Boolean(progress?.answered) || this.finalAnswered === turnId
    this.finalAnswered = undefined
    const cut = this.cut?.turnId === turnId ? this.cut : undefined
    this.cut = undefined
    if (progress) {
      await this.publishProgress(active.route, `⚠️ Stalled after ${fmtElapsed(Date.now() - progress.startedAt)}`,
        { turnId, kind: 'progress-done', steps: progress.steps })
    }
    this.state.active = undefined
    if (!this.waits.get(active.routeKey)?.queued) await this.endWait(active.route)
    if (active.message.control === 'compact') this.state.compacting = undefined
    this.state.lastTurnError = {
      at: new Date().toISOString(),
      detail: clipUnits(`stalled with no progress; ${why}`, 240),
      source: active.route.source,
      messageId: active.message.id,
      transient: false,
      retrying: false,
      attempt: active.message.dropRetry ?? 0,
    }
    for (const key of this.itemText.keys()) {
      if (key.startsWith(`${turnId}:`)) this.itemText.delete(key)
    }
    this.openItems.clear()
    this.persist()
    // A failed send must not keep the queue held: the release below still runs.
    try {
      if (cut) await this.sink.publish(active.route, cut.text, { turnId, itemId: cut.itemId, kind: 'message', notify: true })
      else if (!(await this.sendHeld(active.message, active.route, turnId, answered)) && !answered) {
        await this.sink.publish(active.route, STALL_LINE, { turnId, kind: 'error' })
      }
    } catch {}
    if (this.sink.restart) {
      this.restarting = true
      this.sink.restart(`a stalled turn ${turnId} was not stopped (${why})`)
      return
    }
    await this.startNext()
  }

  /** DIVE-9977: a rewrite that ended without its rewrite sends the reply as written. */
  private async sendHeld(message: DispatchMessage, route: DispatchRoute, turnId: string, answered: boolean): Promise<boolean> {
    if (!message.held || answered) return false
    await this.sink.publish(route, message.held, { turnId, kind: 'message', notify: true })
    return true
  }

  /** DIVE-9659: a resume names the instructions only when they differ from the
   *  default or did on the last start, so a default seat's resume is unchanged. */
  private resumeInstructions(): { developerInstructions?: string } {
    if (this.sink.instructions) {
      this.state.customInstructions = true
      return { developerInstructions: this.sink.instructions }
    }
    if (!this.state.customInstructions) return {}
    delete this.state.customInstructions
    return { developerInstructions: DEVELOPER_INSTRUCTIONS }
  }

  private async startThread(): Promise<void> {
    const started = await this.rpc.request('thread/start', {
      cwd: this.cwd,
      serviceName: '5dive-channel-dispatcher',
      developerInstructions:
        this.sink.instructions ?? DEVELOPER_INSTRUCTIONS,
    })
    if (this.sink.instructions) this.state.customInstructions = true
    else delete this.state.customInstructions
    const id = started?.thread?.id
    if (typeof id !== 'string' || !id) throw new Error('thread/start returned no thread id')
    this.state.threadId = id
    this.recordModel('thread/start', started?.model, started?.reasoningEffort)
  }

  private remember(message: DispatchMessage): void {
    const s = snippet(message.text).replace(/"/g, "'")
    if (!s) return
    this.state.recent = [...(this.state.recent ?? []), s].slice(-MAX_RECENT)
  }

  async notification(method: string, params: any): Promise<void> {
    await this.enqueueSerial(async () => {
      // DIVE-9977: anything the active turn sends is progress for the watchdog.
      const active = this.state.active
      if (active && (params?.turnId === active.turnId || params?.turn?.id === active.turnId)) {
        this.touch()
        const itemId = params?.item?.id
        if (typeof itemId === 'string' && itemId) {
          if (method === 'item/started') {
            this.openItems.add(itemId)
            this.step = codexStep(params.item.type) ?? this.step
          }
          else if (method === 'item/completed') this.openItems.delete(itemId)
        }
      }
      if (method === 'thread/settings/updated' && params?.threadId === this.state.threadId) {
        this.recordModel('thread/settings/updated', params?.threadSettings?.model, params?.threadSettings?.effort)
        this.persist()
        return
      }
      if (method === 'model/rerouted' && params?.threadId === this.state.threadId) {
        // The app-server swapped the model mid-turn; effort is unchanged by it.
        this.recordModel('model/rerouted', params?.toModel, this.state.threadModel?.effort)
        this.persist()
        return
      }
      if (method === 'account/rateLimits/updated' && params?.rateLimits && typeof params.rateLimits === 'object') {
        // Sparse, per bucket: merge into the bucket it names (or the only one).
        const next = params.rateLimits as RateLimitSnapshot
        const buckets = [...(this.limits?.buckets ?? [])]
        const i = buckets.findIndex(b => !next.limitId || !b.limitId || b.limitId === next.limitId)
        if (i >= 0) buckets[i] = mergeSnapshot(buckets[i], next)
        else buckets.push(mergeSnapshot(undefined, next))
        this.limits = { buckets, at: new Date().toISOString(), from: 'updated' }
        return
      }
      if (method === 'thread/tokenUsage/updated' && params?.threadId === this.state.threadId) {
        this.recordUsage(String(params?.turnId ?? ''), params?.tokenUsage)
        return
      }
      // DIVE-10452: a turn nobody here started, on a thread with a goal, is
      // Codex continuing the goal on its own. It is adopted as the active turn
      // (answers go to the chat that set the goal, the queue waits for it).
      if (method === 'turn/started' && params?.threadId === this.state.threadId
        && !this.state.compacting && !this.state.active
        && this.state.goal && this.state.goal.threadId === this.state.threadId) {
        const turnId = String(params?.turn?.id ?? '')
        if (!turnId) return
        const g = this.state.goal
        const message: DispatchMessage = { id: `goal:${turnId}`, text: g.objective, route: g.route }
        this.state.active = { turnId, routeKey: routeKey(g.route), route: g.route, message }
        this.watchTurn()
        this.persist()
        return
      }
      if ((method === 'thread/goal/cleared' && params?.threadId === this.state.threadId)
        || (method === 'thread/goal/updated' && params?.threadId === this.state.threadId
          && params?.goal?.status === 'complete')) {
        const g = this.state.goal
        if (!g) return
        this.state.goal = undefined
        this.persist()
        if (method === 'thread/goal/updated') {
          await this.sink.publish(g.route, `🎯 Goal done: ${snippet(g.objective)}`, { turnId: '', kind: 'control' })
        }
        return
      }
      if (method === 'turn/started' && params?.threadId === this.state.threadId
        && this.state.compacting && !this.state.active) {
        const turnId = String(params?.turn?.id ?? '')
        if (!turnId) return
        const { message } = this.state.compacting
        this.state.active = { turnId, routeKey: routeKey(message.route), route: message.route, message }
        this.watchTurn()
        this.persist()
        return
      }
      if (method === 'item/started' && this.progress && params?.turnId === this.progress.turnId
        && this.state.active?.turnId === this.progress.turnId) {
        const status = progressStatus(params?.item)
        if (!status) return
        const p = this.progress
        p.steps++
        const now = Date.now()
        if (now - p.lastAt < PROGRESS_MIN_MS) return
        p.lastAt = now
        await this.publishProgress(this.state.active.route, status, { turnId: p.turnId, kind: 'progress', steps: p.steps })
        return
      }
      if (method === 'item/agentMessage/delta') {
        const key = `${params?.turnId ?? ''}:${params?.itemId ?? ''}`
        this.itemText.set(key, (this.itemText.get(key) ?? '') + String(params?.delta ?? ''))
        return
      }
      if (method === 'item/completed' && params?.item?.type === 'agentMessage') {
        const turnId = String(params?.turnId ?? '')
        if (!this.state.active || this.state.active.turnId !== turnId) return
        const itemId = String(params?.item?.id ?? '')
        const key = `${turnId}:${itemId}`
        const text = String(params.item.text ?? this.itemText.get(key) ?? '').trim()
        this.itemText.delete(key)
        if (!text) return
        const p = this.progress?.turnId === turnId ? this.progress : undefined
        if (!p) {
          // DIVE-6579: no ack to fold commentary into, so every message goes;
          // `notify` still marks which is the answer (unknown phase: unset).
          const phase = params?.item?.phase
          if (phase === 'final_answer') this.finalAnswered = turnId
          const notify = phase === 'final_answer' ? { notify: true } : phase === 'commentary' ? { notify: false } : {}
          await this.publishAnswer(this.state.active.route, text, { turnId, itemId, kind: 'message', ...notify })
          return
        }
        // DIVE-5508: commentary is progress, not a message. It edits the
        // sticky ack, so the chat gets the ack plus ONE answer — before, a
        // model that drafted its answer as commentary and then repeated it as
        // the final answer sent it twice. A final answer notifies. An unknown
        // phase (older models) waits for the next message or the turn's end to
        // learn whether it was the last one.
        await this.flushHeld(false)
        const phase = params?.item?.phase
        if (phase === 'commentary' && !hasAttachmentDirective(text)) {
          p.note = { text, itemId }
          await this.publishProgress(this.state.active.route, noteStatus(text), { turnId, kind: 'progress', steps: p.steps })
        } else if (phase === 'commentary' || phase === 'final_answer') {
          // A commentary that carries a file still goes as a (silent) message:
          // the ack cannot hold an attachment.
          if (phase === 'final_answer') p.answered = true
          await this.publishAnswer(this.state.active.route, text, { turnId, itemId, kind: 'message', notify: phase === 'final_answer' })
        } else {
          p.held = { text, itemId }
        }
        return
      }
      if (method === 'turn/completed') {
        const turnId = String(params?.turn?.id ?? '')
        if (!this.state.active || this.state.active.turnId !== turnId) return
        const completed = this.state.active
        const progress = this.progress?.turnId === turnId ? this.progress : undefined
        // DIVE-8462: the plan refused the seat's model. Switch to one it allows
        // and run the same message again, instead of failing every turn.
        const failedDetail = params?.turn?.status !== 'completed'
          ? String(params?.turn?.error?.message ?? params?.turn?.status ?? 'unknown app-server error') : ''
        const refused = failedDetail && !completed.message.control
          && (completed.message.planRetry ?? 0) < MAX_PLAN_RETRIES ? planRefusedModel(failedDetail) : null
        const fallback = refused ? await this.planFallback(refused) : null
        // DIVE-9316: a turn cut off by a dropped stream, before it gave an
        // answer, runs the same message again (bounded) instead of dropping it.
        // An answer that already went out is never re-run: that would send it twice.
        const answered = Boolean(progress?.answered) || this.finalAnswered === turnId
        this.finalAnswered = undefined
        const dropRetry = completed.message.dropRetry ?? 0
        const transient = Boolean(failedDetail) && transientTurnError(params?.turn?.error)
        const requeue = !fallback && transient && !answered && !completed.message.control
          && dropRetry < MAX_DROP_RETRIES
        // DIVE-9629: /stop asked for this. Not an error, and never re-run.
        const stopped = params?.turn?.status === 'interrupted' && this.stopping === turnId
        if (this.stopping === turnId) this.stopping = undefined
        // DIVE-12251: «Answer me now» paused it. Not an error, and it goes on
        // after the answer. A turn that finished first has nothing to go on with.
        const pausing = this.pausing?.turnId === turnId ? this.pausing : undefined
        this.pausing = undefined
        const paused = Boolean(pausing) && !stopped && params?.turn?.status === 'interrupted'
        // DIVE-9977: the stall watchdog interrupted it. Never re-run, never held.
        const stalled = !stopped && !paused && this.stalled?.turnId === turnId && params?.turn?.status !== 'completed'
        this.stalled = undefined
        this.openItems.clear()
        // DIVE-9629: the plan's usage limit. Hold the message and run it again
        // when the window resets, rather than drop it. A teammate turn is not
        // held: its heartbeat brings the work back.
        let holdUntil: number | null = null
        if (failedDetail && !fallback && !requeue && !stopped && !paused && !stalled && !answered && !completed.message.control
          && completed.route.source !== 'agent' && isUsageLimit(params?.turn?.error ?? { message: failedDetail })) {
          holdUntil = await this.freshLimitReset()
        }
        if (failedDetail && !fallback && !stopped && !paused) {
          this.state.lastTurnError = {
            at: new Date().toISOString(),
            detail: clipUnits((stalled ? `stalled with no progress; ${failedDetail}` : failedDetail).replace(/\s+/g, ' ').trim(), 240),
            source: completed.route.source,
            messageId: completed.message.id,
            transient,
            retrying: requeue,
            attempt: dropRetry,
          }
        } else if (!failedDetail) {
          this.state.lastTurnError = undefined
        }
        // The held message was the turn's last: it notifies, unless an error follows.
        if (progress) await this.flushHeld(params?.turn?.status === 'completed', completed.route)
        // A turn that only ever wrote commentary still owes the chat an answer:
        // its last commentary becomes it, rather than vanishing with the ack.
        if (progress && !progress.answered && progress.note && !paused) {
          const { text, itemId } = progress.note
          await this.publishAnswer(completed.route, text, { turnId, itemId, kind: 'message', notify: params?.turn?.status === 'completed' })
        }
        this.progress = undefined
        const cut = this.cut?.turnId === turnId ? this.cut : undefined
        this.cut = undefined
        if (progress) {
          const took = fmtElapsed(Date.now() - progress.startedAt)
          const steps = progress.steps ? ` · ${progress.steps} step${progress.steps === 1 ? '' : 's'}` : ''
          await this.publishProgress(completed.route, params?.turn?.status === 'completed'
            ? `✅ Done in ${took}${steps}`
            : stopped ? `✋ Stopped after ${took}${steps}`
            : paused ? `⏸ Paused after ${took}${steps}`
            : stalled ? `⚠️ Stalled after ${took}${steps}`
            : holdUntil ? `⏳ Usage limit after ${took}${steps}`
            : fallback ? `🔁 Switching to ${fallback.model}`
              : requeue ? `🔁 Connection dropped after ${took}${steps}, retrying` : `⚠️ Stopped after ${took}${steps}`,
          { turnId, kind: 'progress-done', steps: progress.steps })
        }
        this.state.active = undefined
        const wait = this.waits.get(completed.routeKey)
        if (wait && !wait.queued) await this.endWait(completed.route)
        if (pausing) {
          const asked = completed.message.pausedWork ?? snippet(completed.message.text)
          this.queuePaused(pausing.routeKey, paused && !answered
            ? { id: `paused-${turnId}`, text: pausedWorkText(asked), route: completed.route, pausedWork: asked }
            : null)
        }
        // DIVE-7811: the reply was over the cap. A finished turn gets the model
        // to rewrite it, next and ahead of the queue; a failed one sends it as
        // written, never silence.
        if (cut && params?.turn?.status === 'completed') {
          const carry = parseOutboundMessage(cut.text).files
          this.state.pending.unshift({
            id: `cut-${turnId}`,
            text: cutItPrompt(cut.refusal) + carryNote(carry),
            route: completed.route,
            cut: (completed.message.cut ?? 0) + 1,
            held: cut.text,
            ...(carry.length ? { carry } : {}),
          })
        } else if (cut) {
          await this.sink.publish(completed.route, cut.text, { turnId, itemId: cut.itemId, kind: 'message', notify: false })
        }
        // DIVE-9977: a rewrite turn that ended with no rewrite (failed, stalled)
        // sends the reply it was rewriting, as written. Not when it re-runs.
        const heldSent = !cut && params?.turn?.status !== 'completed' && !fallback && !requeue && !stopped
          && !holdUntil && await this.sendHeld(completed.message, completed.route, turnId, answered)
        const compaction = completed.message.control === 'compact' ? this.state.compacting : undefined
        if (compaction) this.state.compacting = undefined
        if (fallback) {
          // Said once, when the seat switches: the config now names the new
          // model, so a restart does not refuse (or announce) it again.
          const kept = fallback.persisted ? '' : ' (until this agent restarts)'
          await this.sink.publish(completed.route,
            `ℹ️ This ChatGPT plan can't run ${refused}, so this agent now uses ${fallback.model}${kept}. Answering your message on it.`,
            { turnId, kind: 'control' })
          const { planRetry, ...message } = completed.message
          this.state.pending.unshift({ ...message, planRetry: (planRetry ?? 0) + 1 })
        } else if (requeue) {
          // Ahead of the queue, like the plan retry: it is the same message.
          // No error notice: the retry is the answer; the ack above says it.
          this.state.pending.unshift({ ...completed.message, dropRetry: dropRetry + 1 })
        } else if (paused) {
          // The owner asked for it, and the work goes on: nothing to say here.
        } else if (stopped) {
          await this.sink.publish(completed.route, '✋ Stopped.', { turnId, kind: 'control' })
        } else if (heldSent) {
          // The reply as written is the answer; no error on top of it.
        } else if (stalled) {
          if (!answered && !cut) await this.sink.publish(completed.route, STALL_LINE, { turnId, kind: 'error' })
        } else if (holdUntil) {
          this.holdMessage(completed.message, holdUntil)
          await this.sink.publish(completed.route,
            `⏳ Codex usage limit reached. I'll answer your message after the reset, ${resetWhen(holdUntil - RESUME_PAD_MS, this.clock.now())}. /stop cancels that.`,
            { turnId, kind: 'limit' })
        } else if (failedDetail && completed.route.source !== 'agent' && !completed.message.control
          && isUsageLimit(params?.turn?.error ?? { message: failedDetail })) {
          // The limit, with no reset time to hold for: say so plainly.
          await this.sink.publish(completed.route,
            `⏳ Codex usage limit reached, and Codex did not say when it resets. Send your message again later; /usage shows the plan's limits.`,
            { turnId, kind: 'limit' })
        } else if (params?.turn?.status !== 'completed') {
          const detail = failedDetail
          await this.sink.publish(completed.route, compaction
            ? `Could not compact this session: ${detail}`
            : `Codex could not complete this turn: ${detail}`, {
            turnId, kind: 'error',
          })
        } else if (compaction) {
          const was = compaction.before ? ` It carried ~${fmtTokens(compaction.before)} tokens;` : ''
          await this.sink.publish(completed.route,
            `🗜 Session compacted.${was} the next reply shows the new size in /context.`, { turnId, kind: 'control' })
        }
        for (const key of this.itemText.keys()) {
          if (key.startsWith(`${turnId}:`)) this.itemText.delete(key)
        }
        // A rewrite needs the thread that holds the long reply: rotate after it.
        if (!cut) await this.rotateIfLarge(completed.route)
        this.persist()
        await this.startNext()
      }
    })
  }

  /**
   * DIVE-9629: when the limit that just refused a turn resets, in ms (plus a
   * minute), or null. Asks the provider once, since the pushed report can be a
   * window behind; falls back to the last report if the read fails.
   */
  private async freshLimitReset(): Promise<number | null> {
    try {
      const read = await this.rpc.request('account/rateLimits/read', {})
      const buckets = rateLimitBuckets(read)
      if (buckets) this.limits = { buckets, at: new Date().toISOString(), from: 'read' }
    } catch {}
    const at = limitResetAt(this.limits?.buckets, this.clock.now())
    return at == null ? null : at + RESUME_PAD_MS
  }

  private async startMessage(message: DispatchMessage): Promise<void> {
    if (message.control) {
      await this.runControl(message)
      return
    }
    if (this.state.notice && message.route.source !== 'agent') await this.publishNotice(message.route)
    const recovery = this.state.recovery
    const handoff = this.state.handoff
    // Only a LOST thread gets the transcript: an interrupted turn still has its
    // history, and a fresh session is bounded on purpose (its handoff line is
    // the continuity it asked for).
    let transcript = ''
    if (recovery?.kind === 'thread-lost' && this.sink.transcript) {
      try { transcript = recoveryTranscript(this.sink.transcript(message.route), message.text) } catch {}
    }
    let receipts = ''
    if (message.route.source !== 'agent' && this.sink.receipts) {
      try { receipts = this.sink.receipts(message.route) } catch {}
    }
    const result = await this.rpc.request('turn/start', {
      threadId: this.requireThread(),
      clientUserMessageId: message.id,
      turnTrigger: `5dive:${message.route.source}`,
      input: inputFor(message, recovery, handoff, transcript, receipts),
      // Every turn re-asserts the seat's choice. The resume override already
      // sets it; this makes the TURN the guarantee rather than one handshake.
      ...(this.turnModel() ? { model: this.turnModel() } : {}),
      ...(this.configured.effort ? { effort: this.configured.effort } : {}),
    })
    const turnId = result?.turn?.id
    if (typeof turnId !== 'string' || !turnId) throw new Error('turn/start returned no turn id')
    this.state.active = { turnId, routeKey: routeKey(message.route), route: message.route, message }
    this.state.freshThread = undefined
    this.watchTurn()
    // A Telegram turn gets the sticky ack: the first progress event opens it
    // (the adapter waits a few seconds before showing it, so a quick answer
    // arrives alone). Other channels keep their plain replies.
    // A rewrite turn (DIVE-7811) answers under the ack its first turn already closed.
    if (message.route.source === 'telegram' && !message.cut) {
      this.progress = { turnId, steps: 0, startedAt: Date.now(), lastAt: Date.now() }
      await this.publishProgress(message.route, 'starting', { turnId, kind: 'progress', steps: 0 })
    } else {
      this.progress = undefined
    }
    // An accepted turn override IS the thread's model from here on (measured on
    // codex 0.153.3: the rollout's turn_context follows it even when the resume
    // reported the old one), and the app-server sends no settings event for it.
    if (this.turnModel()) {
      this.recordModel('turn/start', this.turnModel(), this.configured.effort ?? this.state.threadModel?.effort)
    } else if (this.configured.effort && this.state.threadModel?.model) {
      // An effort-only override (a /effort with no model pinned) is the
      // thread's effort from this turn on, the same way.
      this.recordModel('turn/start', this.state.threadModel.model, this.configured.effort)
    }
    // Consumed only once the turn it rode on actually exists: a `turn/start`
    // that threw leaves the context in state for the retry.
    if (recovery) this.state.recovery = undefined
    if (handoff) this.state.handoff = undefined
    this.noteChat(message.route)
    if (!message.pausedWork) this.remember(message)
    await this.endWait(message.route)
    this.markSeen(message.id)
    this.persist()
  }

  /**
   * DIVE-7811: a model message the chat will read. Over the word cap, with a
   * rewrite left, it is held, and the turn's end asks the model to cut it
   * (cutItPrompt); the rewrite is what the chat gets. Agent-to-agent turns are
   * not chat and are never capped; system notices never come through here.
   */
  private async publishAnswer(route: DispatchRoute, raw: string, meta: PublishMeta): Promise<void> {
    const active = this.state.active
    // DIVE-8328: a rewrite's first answer carries the held reply's files.
    const text = withCarried(raw, active?.message.carry)
    if (active?.message.carry) active.message.carry = undefined
    const refusal = route.source === 'agent' || !active || (active.message.cut ?? 0) >= REPLY_CUT_TRIES
      ? null : replyTooLong(text)
    if (refusal && active) {
      // The newest long message of the turn is the one rewritten.
      this.cut = { turnId: active.turnId, refusal, text, itemId: String(meta.itemId ?? '') }
      return
    }
    await this.sink.publish(route, text, await this.publishToOwner(route, text, meta))
    if (!this.waits.get(routeKey(route))?.queued) await this.endWait(route)
  }

  /**
   * DIVE-8414: remember where the owner talks, for a teammate turn's
   * [[5dive-to-owner]] message when the host names no paired owner. A Telegram
   * route counts only for a private chat (a group's id is negative), and
   * without its topic or voice flag: the owner gets a plain message.
   */
  private noteChat(route: DispatchRoute): void {
    const chats = { ...(this.state.lastChats ?? {}) }
    if (route.source === 'telegram' && /^[1-9]\d*$/.test(route.chat_id)) chats.telegram = { source: 'telegram', chat_id: route.chat_id }
    else if (route.source === 'dashboard') chats.dashboard = { source: 'dashboard', chat_id: route.chat_id }
    else return
    this.state.lastChats = chats
  }

  /** The owner's chat: the paired owner, else the last owner-facing chat served. */
  ownerRoute(): DispatchRoute | undefined {
    let paired: DispatchRoute | undefined
    try { paired = this.sink.ownerRoute?.() } catch {}
    return paired ?? this.state.lastChats?.telegram ?? this.state.lastChats?.dashboard
  }

  /**
   * DIVE-8414: a teammate turn's message that carries [[5dive-to-owner]] goes
   * to the owner's chat too, notifying: it is the one thing in that turn the
   * owner is meant to read. The teammate route still gets it (the host prints
   * agent answers; nothing else reads them). Without the line nothing is
   * forwarded: worker-lead chatter must not reach the owner.
   */
  private async publishToOwner(route: DispatchRoute, text: string, meta: PublishMeta): Promise<PublishMeta> {
    if (route.source !== 'agent' || !parseOutboundMessage(text).toOwner) return meta
    const owner = this.ownerRoute()
    if (!owner) return { ...meta, ownerUnreachable: true }
    await this.sink.publish(owner, text, { ...meta, notify: true, toOwner: true })
    return meta
  }

  /** Progress is decoration: a failed write must never fail the turn. */
  private async publishProgress(route: DispatchRoute, text: string, meta: PublishMeta): Promise<void> {
    try { await this.sink.publish(route, text, meta) } catch {}
  }

  /** Send the held message, if any: notify only when it proved to be the last. */
  private async flushHeld(notify: boolean, route = this.state.active?.route): Promise<void> {
    const p = this.progress
    if (!p?.held || !route) return
    const { text, itemId } = p.held
    p.held = undefined
    p.answered = true
    await this.publishAnswer(route, text, { turnId: p.turnId, itemId, kind: 'message', notify })
  }

  private async startNext(): Promise<void> {
    if (this.restarting) return
    // A control verb runs without leaving a turn behind (a new session), so
    // keep draining until something actually holds the thread.
    while (!this.state.active && !this.state.compacting && this.state.pending.length > 0) {
      const next = this.state.pending.shift()!
      if (this.dropStale(next)) {
        this.persist()
        continue
      }
      this.persist()
      try {
        await this.startMessage(next)
      } catch (err) {
        this.state.pending.unshift(next)
        this.persist()
        throw err
      }
    }
  }

  private recordUsage(turnId: string, usage: any): void {
    const last = usage?.last
    if (!last || typeof last !== 'object') return
    const threadId = this.state.threadId!
    const prior = this.state.context?.threadId === threadId ? this.state.context : undefined
    const total = count(usage?.total?.totalTokens)
    // One update per model call; a repeat of the same totals (a resume replays
    // the last snapshot) is not another call.
    const isNewCall = !prior || total !== prior.total
    const window = count(usage?.modelContextWindow) || undefined
    const inContext = count(last.totalTokens) || count(last.inputTokens) + count(last.outputTokens)
    this.state.context = {
      threadId,
      inContext,
      ...(window ? { window } : {}),
      lastInput: count(last.inputTokens),
      lastCached: count(last.cachedInputTokens),
      lastOutput: count(last.outputTokens),
      calls: (prior?.calls ?? 0) + (isNewCall ? 1 : 0),
      total,
      at: new Date().toISOString(),
    }
    this.persist()
    if (!isNewCall) return
    try {
      this.sink.usage?.({
        at: this.state.context.at,
        threadId,
        turnId,
        input: count(last.inputTokens),
        cached: count(last.cachedInputTokens),
        output: count(last.outputTokens),
        reasoning: count(last.reasoningOutputTokens),
        inContext,
        ...(window ? { window } : {}),
      })
    } catch {}
  }

  /**
   * DIVE-8462: the seat's ChatGPT plan refused `refused`. Pick the first model
   * the account's own list offers (Codex lists newest first) that no refusal
   * has ruled out, make it the seat's model in config.toml (so a restart keeps
   * it) and in every turn from now. Null when the list has nothing left.
   */
  private async planFallback(refused: string): Promise<{ model: string; persisted: boolean } | null> {
    // DIVE-9622: the plan refused a `set-model` override, not the seat's own
    // model. Drop the override and re-run on the seat's model: config.toml
    // still names the owner's pick, and is never rewritten for an override.
    if (this.modelOverride && refused === this.modelOverride) {
      this.modelOverride = undefined
      this.state.refusedModels = [...new Set([...(this.state.refusedModels ?? []), refused])].slice(-20)
      this.persist()
      return { model: this.configured.model ?? 'its default model', persisted: true }
    }
    const ruled = [...new Set([...(this.state.refusedModels ?? []), refused])].slice(-20)
    this.state.refusedModels = ruled
    this.persist()
    let models: any[] = []
    try {
      const listed = await this.rpc.request('model/list', {})
      models = Array.isArray(listed?.data) ? listed.data : []
    } catch {
      return null
    }
    const pick = models
      .filter(m => m && !m.hidden)
      .map(m => String(m.model ?? m.id ?? '').trim())
      .find(id => id && !ruled.includes(id))
    if (!pick) return null
    let persisted = false
    try {
      const res = await this.rpc.request('config/value/write', { keyPath: 'model', value: pick, mergeStrategy: 'replace' })
      persisted = res?.status === 'ok' || res?.status === 'okOverridden'
    } catch {}
    this.configured = { ...this.configured, model: pick }
    return { model: pick, persisted }
  }

  private async loadConfigured(): Promise<ModelSelection> {
    if (!this.readConfigured) return {}
    try {
      const got = await this.readConfigured()
      const out: ModelSelection = {}
      if (typeof got?.model === 'string' && got.model.trim()) out.model = got.model.trim()
      if (typeof got?.effort === 'string' && got.effort.trim()) out.effort = got.effort.trim()
      if (typeof got?.provider === 'string' && got.provider.trim()) out.provider = got.provider.trim()
      return out
    } catch {
      return {}
    }
  }

  private recordModel(from: ThreadModel['from'], model: unknown, effort: unknown): void {
    if (typeof model !== 'string' || !model) return
    this.state.threadModel = {
      model,
      ...(typeof effort === 'string' && effort ? { effort } : {}),
      at: new Date().toISOString(),
      from,
    }
  }

  private markSeen(id: string): void {
    this.state.seen.push(id)
    if (this.state.seen.length > MAX_SEEN) this.state.seen.splice(0, this.state.seen.length - MAX_SEEN)
  }

  private requireThread(): string {
    if (!this.state.threadId) throw new Error('dispatcher thread is not initialized')
    return this.state.threadId
  }

  /**
   * DIVE-10630: a teammate's turn (not a control, not a rewrite) received more
   * than STALE_AGENT_MS ago is marked seen and not run. True when dropped; the
   * caller persists.
   */
  private dropStale(message: DispatchMessage): boolean {
    if (message.route.source !== 'agent' || message.control || message.cut) return false
    const at = Date.parse(message.received_at ?? '')
    const age = this.clock.now() - at
    if (!Number.isFinite(at) || age < STALE_AGENT_MS) return false
    this.markSeen(message.id)
    this.sink.log?.(`dropped a teammate message ${message.id} received ${Math.floor(age / 3_600_000)} h ago: too old to run`)
    return true
  }

  private persist(): void {
    this.store.save(this.state)
  }

  private enqueueSerial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.serial.then(fn, fn)
    this.serial = next.then(() => undefined, () => undefined)
    return next
  }
}
