// DIVE-9623: Codex parity with the Claude Code Telegram plugin for two tap paths.
//
// 1. A tap on a button this bridge does not own (an agent-sent custom keyboard)
//    reaches the agent as an inbound, as the Claude Code plugin does (DIVE-279),
//    instead of being dropped with the tapper's spinner left running. A tap
//    shaped like one of 5dive's own buttons is NOT forwarded: those can carry a
//    human nonce or a one-time code, and handing one to the agent would let it
//    answer for the human (the DIVE-950 hole). The Claude Code plugin handles
//    each of them before its generic bridge; this one answers them with a toast.
//
// 2. A permission prompt goes to every allowlisted owner DM, not just the first,
//    as the Claude Code plugin does. The first answer wins: the response file is
//    created exclusively, so a second owner's late tap cannot overwrite it.
//
// Pure, so test/dive9623-codex-parity.test.ts drives it without a bot.

import { writeFileSync } from 'node:fs'

// Every callback prefix 5dive itself puts on a button (this bridge's own, the
// Claude Code plugin's, and the CLI's digests and requests sent on the same bot).
export const SYSTEM_TAP_RE =
  /^(?:tgcodex|perm|tna|opt|yn|ctx|eff|esc|donow|tdone|tcancel|tcancelc|tkeep|gclear|gans|gresend|twake|q|login|model|effort|account|rot|ho|acc|kn|gu|gk|gon|gfx|bconn|bdone|bap|bdn|lsw|veto|cvote):/
// A run this long of hex is a nonce or a one-time code, whatever its prefix.
const SECRET_SHAPE_RE = /[0-9a-f]{24,}/i

export const UNHANDLED_TAP_TOAST = 'This button no longer works here.'

/** True when an unclaimed tap may go to the agent. */
export function forwardableTap(data: string): boolean {
  return data.length > 0 && !SYSTEM_TAP_RE.test(data) && !SECRET_SHAPE_RE.test(data)
}

export type TapSource = {
  data: string
  from: { id: number; username?: string }
  message?: {
    chat: { id: number }
    message_id: number
    is_topic_message?: boolean
    message_thread_id?: number
  }
}

export type TapInbound = {
  chat_id: string
  message_id: string
  message_thread_id?: string
  user: string
  user_id: string
  text: string
  ts: string
}

/** The inbound an unclaimed tap becomes: the Claude Code plugin's wording. */
export function unknownTapInbound(src: TapSource, now: Date = new Date()): TapInbound {
  const msg = src.message
  return {
    chat_id: String(msg?.chat.id ?? src.from.id),
    message_id: msg ? String(msg.message_id) : '0',
    ...(msg?.is_topic_message && msg.message_thread_id != null
      ? { message_thread_id: String(msg.message_thread_id) }
      : {}),
    user: src.from.username ?? String(src.from.id),
    user_id: String(src.from.id),
    text: `[callback_query data=${src.data}]`,
    ts: now.toISOString(),
  }
}

export type ApprovalTarget = { chat_id: string; message_thread_id?: number }

/**
 * Where a permission prompt goes. A request that names the chat its turn came
 * from is asked there (DIVE-5504), when this bot may write to it; otherwise
 * every allowlisted owner DM.
 */
export function approvalTargets(
  allowFrom: string[],
  req: { chat_id?: unknown; message_thread_id?: unknown },
  mayWrite: (chatId: string) => boolean,
): ApprovalTarget[] {
  if (typeof req.chat_id === 'string' && req.chat_id && mayWrite(req.chat_id)) {
    const thread = Number(req.message_thread_id)
    return [{ chat_id: req.chat_id, ...(req.message_thread_id && Number.isFinite(thread) ? { message_thread_id: thread } : {}) }]
  }
  return [...new Set(allowFrom)].map(chat_id => ({ chat_id }))
}

/** Writes the answer only if no one answered first. False when someone did. */
export function claimApprovalAnswer(resPath: string, body: string): boolean {
  try {
    writeFileSync(resPath, body, { flag: 'wx' })
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') return false
    throw err
  }
}
