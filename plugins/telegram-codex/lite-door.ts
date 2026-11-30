/**
 * DIVE-9659: the Telegram `lite` profile (the partner-client bot) on a Codex seat.
 *
 * Same contract as the Claude bridge's (telegram/hooks/lib/lite.ts, DIVE-5121):
 * `TELEGRAM_PROFILE=lite` in the channel's .env, and only that exact value,
 * turns this bridge into a client's bot: the eight lite commands and nothing
 * else (every other command answers /help), no org machinery (no typed gate
 * answers, no needs-you banner, no task cards), and plain client copy in place
 * of the operator's progress and control lines. Unset, empty or any other
 * value is the default bot, unchanged: every caller branches on `LITE`.
 *
 * `lite.ts` and `local-only.ts` beside this file are byte copies of the Claude
 * plugin's (test/dive9659-codex-lite-profile.test.ts pins them), so the
 * strings, the menu, the routing and the /usage reading cannot drift. This
 * module holds only what differs on Codex: how a turn is stopped or cleared
 * (the dispatcher), where "busy" is read (its health file), how the model is
 * told the rules (the thread's developer instructions, not MCP instructions),
 * and what happens to the dispatcher's own outbound lines.
 *
 * Pure apart from what the caller injects: no grammy import, so the test runs
 * it with no plugin dependencies.
 */

import {
  LITE_INSTRUCTIONS, LITE_STRINGS, liteAccountUrl, liteHelpBody, liteStartPayload, liteStatusText,
  liteUsageText, type Allowance, type Lang, type LiteCommand,
} from './lite.ts'

// ── what the model is told ───────────────────────────────────────────────────

// The Claude text's transport paragraph names Claude's MCP surface (the reply
// tool, <channel …> tags, download_attachment, recent_messages). Every other
// paragraph is the client contract, kept word for word.
const CLAUDE_TRANSPORT = /^Inbound arrives as <channel source="telegram"[^\n]*$/m
const CLAUDE_READS_TELEGRAM = 'They read Telegram, not this session: anything they should see must go through the reply tool, and every message they send gets a reply.'

/** The client rules for a dispatcher thread: appended to the thread's own
 *  routing instructions, which still say how an answer reaches the chat. */
export const LITE_DISPATCHER_RULES = LITE_INSTRUCTIONS
  .replace(CLAUDE_READS_TELEGRAM, 'They read Telegram, not this session: your assistant messages are what they see, and every message they send gets a reply.')
  .replace(CLAUDE_TRANSPORT, 'A photo, file or voice note they send arrives already fetched (a path, or the words of the voice note). Earlier messages of this chat come with the turn after a restart.')
  // No MCP tools on this path: access changes are the owner's own tap in the app.
  .replace(/^If the person who owns this chat asks you to let someone else write to you[^\n]*$/m,
    'If the person who owns this chat asks you to let someone else write to you, or to stop someone, tell them they can do that themselves in the app. Never say it is done.')

/** The thread's developer instructions on a lite seat. */
export function liteDeveloperInstructions(base: string): string {
  return `${base}\n\n${LITE_DISPATCHER_RULES}`
}

/** The MCP-fallback server's instructions (the pane runs the model). */
export const LITE_MCP_INSTRUCTIONS = LITE_INSTRUCTIONS
  .replace(CLAUDE_READS_TELEGRAM, 'They read Telegram, not this session: anything they should see must go through the reply tool, and every message they send gets a reply.')
  .replace(CLAUDE_TRANSPORT, 'Call wait_for_message when idle; it returns <telegram chat_id="..." message_id="..." user="...">. Pass chat_id back to reply. If it carries image_path, open that file. If attachment, call download_attachment first. Set reply_to only when threading under an earlier message. To recover earlier conversation after a restart, call recent_messages.')

// ── /usage on Codex ──────────────────────────────────────────────────────────

/**
 * lite.ts reads the allowance from the Anthropic env a Claude seat runs on. A
 * Codex seat on the box's included OpenRouter account carries the same key as
 * FIVEDIVE_CODEX_* (DIVE-9656); a Codex seat on its owner's ChatGPT login has
 * neither, and reads as "your own subscription". A stray ANTHROPIC_* in the
 * environment never speaks for a Codex seat.
 */
export function codexAllowanceEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env }
  delete out.ANTHROPIC_BASE_URL
  delete out.ANTHROPIC_AUTH_TOKEN
  delete out.ANTHROPIC_API_KEY
  if (env.FIVEDIVE_CODEX_BASE_URL) {
    out.ANTHROPIC_BASE_URL = env.FIVEDIVE_CODEX_BASE_URL
    if (env.FIVEDIVE_CODEX_API_KEY) out.ANTHROPIC_API_KEY = env.FIVEDIVE_CODEX_API_KEY
  }
  return out
}

// ── /status on Codex ─────────────────────────────────────────────────────────

/** The slice of the dispatcher's health file /status reads. */
export type LiteHealth = {
  updatedAt?: string
  heartbeatMs?: number
  startedAt?: string
  lastOutboundAt?: string
  active?: { startedAt?: string } | null
} | null | undefined

/** liteStatusText's session from the dispatcher's health: null when it is not
 *  running (no file, or a heartbeat three beats old). */
export function liteSessionFromHealth(h: LiteHealth, now: number): { status: string; updatedAt: number } | null {
  if (!h) return null
  const beat = Date.parse(h.updatedAt ?? '')
  const every = Number(h.heartbeatMs) > 0 ? Number(h.heartbeatMs) : 10_000
  if (!Number.isFinite(beat) || now - beat > every * 3) return null
  if (h.active) {
    const since = Date.parse(h.active.startedAt ?? '')
    return { status: 'busy', updatedAt: Number.isFinite(since) ? since : beat }
  }
  const last = Date.parse(h.lastOutboundAt ?? h.startedAt ?? '')
  return { status: 'idle', updatedAt: Number.isFinite(last) ? last : beat }
}

// ── the eight commands ───────────────────────────────────────────────────────

export type LiteCommandDeps = {
  /** Send one plain line to the chat; `accountUrl` adds the one URL button. */
  reply(text: string, accountUrl?: string): Promise<void>
  /** Hand the text to the model as an ordinary inbound. */
  forward(text: string): Promise<void>
  /** Claim this chat's one greeting; false = greeted inside the window. */
  claimGreeting(): boolean
  /** The bot's own short description (its /help and greeting line). */
  about(): Promise<string>
  /** The /start greeting: the pack's welcome, else the bot's name and about. */
  greeting(about: string): string
  /** Stop the running turn. The dispatcher answers the chat itself (through
   *  liteOutbound) when it can; false = it cannot, and we answer. */
  stop(): Promise<boolean>
  /** Start a fresh conversation; same contract as stop(). */
  clear(): Promise<boolean>
  /** Restart this seat (after the reply is out). Rejects on failure. */
  restart(): Promise<void>
  status(): { status: string; updatedAt: number } | null
  allowance(): Promise<Allowance>
  accountUrl: string | undefined
  /** Ops detail a client is never shown. */
  ops(source: string, detail: string): void
  now(): number
}

export async function runLiteCommand(cmd: LiteCommand, lang: Lang, text: string, d: LiteCommandDeps): Promise<void> {
  const s = LITE_STRINGS[lang]
  const accountUrl = liteAccountUrl(d.accountUrl) ?? undefined
  if (cmd === 'start') {
    // A bare /start is answered at once, never by a model turn (DIVE-5173/5298);
    // a deep-link payload still goes to the model after the greeting.
    const payload = liteStartPayload(text)
    if (d.claimGreeting()) {
      try { await d.reply(d.greeting(await d.about())) } catch (err) {
        d.ops('/start', `welcome send failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (payload) await d.forward(text)
    return
  }
  if (cmd === 'usage') { await d.reply(liteUsageText(lang, await d.allowance())); return }
  if (cmd === 'status') { await d.reply(liteStatusText(lang, d.status(), d.now())); return }
  if (cmd === 'stop' || cmd === 'clear') {
    try {
      if (!(await (cmd === 'stop' ? d.stop() : d.clear()))) await d.reply(cmd === 'stop' ? s.stopped : s.cleared)
    } catch (err) {
      d.ops(`/${cmd}`, err instanceof Error ? err.message : String(err))
      await d.reply(s.failed)
    }
    return
  }
  if (cmd === 'restart') {
    await d.reply(s.restarting)
    try { await d.restart() } catch (err) {
      d.ops('/restart', err instanceof Error ? err.message : String(err))
      await d.reply(s.failed)
    }
    return
  }
  // A URL button, never web_app (the partner's cabinet must not get initData
  // signed with this bot's token).
  if (cmd === 'account' && accountUrl) { await d.reply(s.accountPrompt, accountUrl); return }
  // help, every org command, and /account on a box with no account URL.
  await d.reply(liteHelpBody(lang, { about: await d.about(), account: !!accountUrl }), accountUrl)
}

// ── the dispatcher's own lines ───────────────────────────────────────────────

/** What a lite chat gets for one dispatcher outbox file. */
export type LiteOutbound =
  | { send: 'as-is' }
  | { send: 'typing' }
  | { send: 'drop'; detail: string }
  | { send: 'text'; text: string; detail?: string }

/**
 * The dispatcher writes operator lines (a sticky progress ack, "🆕 Fresh
 * session", "🧠 Model now …", failure detail). A client sees only the agent's
 * own answers, the typing indicator, and the plain lite line for what they
 * asked (Stopped / new conversation / it did not work / the allowance).
 */
export function liteOutbound(obj: { kind?: unknown; text?: unknown }, lang: Lang): LiteOutbound {
  const s = LITE_STRINGS[lang]
  const text = String(obj.text ?? '')
  switch (obj.kind) {
    case undefined:
    case 'message':
      return { send: 'as-is' }
    case 'progress':
    case 'progress-done':
      return { send: 'typing' }
    case 'limit':
      return { send: 'text', text: s.limitReached(null), detail: text }
    case 'error':
      return { send: 'text', text: s.failed, detail: text }
    case 'control':
      // "✋ Stopping." is followed by the turn's own "✋ Stopped.": one line, not two.
      if (/^✋ Stopped\b|^Nothing is running/.test(text)) return { send: 'text', text: s.stopped }
      if (/^🆕 Fresh session\./.test(text)) return { send: 'text', text: s.cleared }
      return { send: 'drop', detail: text }
    default:
      return { send: 'drop', detail: `${String(obj.kind)}: ${text}` }
  }
}

/** What a stranger's DM gets on a lite bot: never a pairing code or a command;
 *  the owner lets them in from the app. Word for word the Claude bridge's
 *  (telegram/groupjoin.ts ASK_OWNER). */
export const LITE_ASK_OWNER: Record<Lang, string> = {
  en: "Hi! I only talk with people my owner has let in. Ask them to let you in, then message me again.",
  ru: 'Привет! Я общаюсь только с теми, кого пустил мой владелец. Попросите его разрешить вам писать мне, а потом напишите снова.',
}

/** One greeting per chat inside the window (DIVE-5411): a queued or repeated
 *  /start is not greeted twice. */
export function makeLiteGreetClaims(now: () => number, windowMs = 10 * 60_000): (chat: string) => boolean {
  const at = new Map<string, number>()
  return chat => {
    const t = now()
    const last = at.get(chat)
    if (last !== undefined && t - last < windowMs) return false
    at.set(chat, t)
    return true
  }
}

// ── typed gate answers ("approve all", "approve 123") ────────────────────────
// The default bot lets its paired owner clear gates by typing: the text runs
// `5dive task clear-recs --channel-proof=<sender>`. On a lite bot the paired
// person is the partner's client, so the same words are an ordinary message
// for the model: `typedRecs` hands them on (`next`) before anything else runs.
// Claude lite never reaches its version, because its lite front door is a
// bot.use ahead of every hears (telegram/server.ts).

export const BULK_RECS_RE = /^\s*(?:go with (?:the |your )?recs(?:ommendations)?|approve all|clear all(?: gates)?)\s*[.!]?\s*$/i
export const APPROVE_ONE_RE = /^\s*approve\s+(DIVE-\d+|\d+)\s*[.!]?\s*$/i

type FiveDiveResult = { ok: boolean; data?: any; error?: { message?: string } }

export interface TypedRecsDeps {
  lite: boolean
  chatType: string | undefined
  senderId: string
  text: string
  allowed: (senderId: string) => boolean
  run5dive: (args: string[], timeoutMs: number) => Promise<FiveDiveResult>
  reply: (text: string) => Promise<unknown>
  /** Hand the update on to the next handler (the message bridge, then the model). */
  next: () => Promise<void>
}

export async function typedRecs(d: TypedRecsDeps): Promise<void> {
  if (d.lite) return d.next()
  if (d.chatType !== 'private') return // "your own channel" = a DM, never a group
  if (!d.allowed(d.senderId)) return
  const one = APPROVE_ONE_RE.exec(d.text)
  const args = ['task', 'clear-recs', `--channel-proof=${d.senderId}`, '--json']
  if (one) args.push(`--only=${one[1]}`)
  let j: FiveDiveResult
  try {
    j = await d.run5dive(args, 8000)
  } catch {
    return // no 5dive on this host (OSS/standalone) — stay silent
  }
  if (!j?.ok) {
    await d.reply(
      one
        ? `Couldn't clear ${one[1]} — it may be a hard gate (money/destructive/secret/brand) that still needs a button tap, or already answered. Open it: /task_${String(one[1]).replace(/^DIVE-/, '')}`
        : `Couldn't apply recommendations right now. ${String(j?.error?.message ?? '').slice(0, 160)}`.trim(),
    )
    return
  }
  const cleared = Number(j.data?.cleared ?? 0)
  const gates: string[] = Array.isArray(j.data?.gates) ? j.data.gates : []
  if (cleared === 0) {
    await d.reply(
      one
        ? `Nothing to clear on ${one[1]} — it's either already answered or a hard gate that keeps its per-gate tap.`
        : `No agent-clearable gates pending. (Hard money/destructive/secret/brand gates keep their per-gate tap — open /tasks to act on those.)`,
    )
    return
  }
  await d.reply(
    `✅ Applied your recommendations to ${cleared} gate${cleared === 1 ? '' : 's'}: ${gates.join(', ')}.` +
      `\n\nHard gates (money/destructive/secret/brand), if any, still need a per-gate tap — see /tasks.`,
  )
}
