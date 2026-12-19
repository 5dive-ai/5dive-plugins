// DIVE-11011: every inbound the channel skips leaves a trace.
//
// Box report 4040: an owner message to a teammate bot was consumed (getUpdates
// had nothing pending) and reached neither the session, the msglog nor the
// plugin log. Every return before the relay point was silent, so nobody could
// tell "dropped by the access gate" from "lost". The gate now names a reason on
// every drop and the caller hands it here: one stderr line, plus (where the
// runtime keeps a msglog) one entry marked dropped so `recent_messages` shows it.
//
// The msglog entry never carries the message TEXT: a dropped message is by
// definition one the agent must not act on (a stranger, a bot loop, another
// topic), so only the fact and the reason land there, never untrusted words.
//
// Rate-limited per chat + sender + reason, so a busy unapproved group or a bot
// loop cannot flood the log. Pure and runtime-neutral: copied byte-exact into
// every telegram-* bridge (the drift test lists every copy).

export const DROP_LOG_WINDOW_MS = 10 * 60 * 1000

// The reasons gate() can give. Plain words: the line is read by a person
// grepping a box's log, so it says what to change, not which branch returned.
export const DROP_REASONS = {
  dmPolicyDisabled: 'dmPolicy is disabled',
  noSender: 'update has no sender',
  noChat: 'update has no chat',
  botLoopGuard: 'bot-to-bot loop guard',
  botNotAllowed: 'bot sender not in allowFrom',
  botOtherChatType: 'bot message in an unsupported chat type',
  notInAllowFrom: 'sender not in allowFrom (dmPolicy=allowlist)',
  dmPolicyNotPairing: 'sender not in allowFrom (dmPolicy is not pairing)',
  pairingReplyCap: 'pairing code already sent twice',
  pairingPendingCap: 'too many pending pairing codes (3)',
  unknownGroup: 'no groups entry in access.json (if Topics were just enabled the group id changed; re-approve via /telegram:access)',
  otherTopic: 'message is outside the topic this bot is bound to',
  groupSenderNotAllowed: "sender not in the group's allowFrom",
  ownerOnly: 'group is owner-only and the sender is not the owner',
  notMentioned: 'group message does not mention the bot',
  otherChatType: 'unsupported chat type',
} as const

export type DropReason = (typeof DROP_REASONS)[keyof typeof DROP_REASONS]

export interface DroppedInbound {
  chatId: string
  senderId: string
  reason: string
  user?: string // sender username / first name, for the msglog row
  messageId?: string
  threadId?: string
}

export interface DropMsglogEntry {
  ts: string
  dir: 'in'
  user: string
  text: string
  message_id?: string
  thread_id?: string
  dropped: string
}

export function dropLine(d: Pick<DroppedInbound, 'chatId' | 'senderId' | 'reason'>): string {
  return `telegram channel: dropped ${d.chatId || '?'} from ${d.senderId || '?'}: ${d.reason}\n`
}

// What the msglog keeps for a drop: the fact and the reason, never the text.
export function dropEntry(d: DroppedInbound, ts: string): DropMsglogEntry {
  return {
    ts,
    dir: 'in',
    user: d.user || d.senderId || 'unknown',
    text: `(message not delivered: ${d.reason})`,
    ...(d.messageId ? { message_id: d.messageId } : {}),
    ...(d.threadId ? { thread_id: d.threadId } : {}),
    dropped: d.reason,
  }
}

export interface DropLogger {
  // Returns true when this drop was written, false when the window swallowed it.
  (d: DroppedInbound): boolean
}

export function createDropLogger(opts: {
  write: (line: string) => void
  record?: (chatId: string, entry: DropMsglogEntry) => void
  now?: () => number
  windowMs?: number
  maxKeys?: number
}): DropLogger {
  const now = opts.now ?? Date.now
  const windowMs = opts.windowMs ?? DROP_LOG_WINDOW_MS
  const maxKeys = Math.max(1, opts.maxKeys ?? 1000)
  const lastAt = new Map<string, number>()
  return (d: DroppedInbound): boolean => {
    const t = now()
    const key = `${d.chatId}\u0000${d.senderId}\u0000${d.reason}`
    const prev = lastAt.get(key)
    if (prev !== undefined && t - prev < windowMs) return false
    lastAt.delete(key)
    lastAt.set(key, t)
    // Bound memory: forget the oldest keys (Map keeps insertion order).
    while (lastAt.size > maxKeys) lastAt.delete(lastAt.keys().next().value as string)
    try { opts.write(dropLine(d)) } catch {}
    if (opts.record && d.chatId) {
      try { opts.record(d.chatId, dropEntry(d, new Date(t).toISOString())) } catch {}
    }
    return true
  }
}

// The permission-reply intercept, pure. "yes abcde" is a permission answer ONLY
// when Claude Code actually asked for request "abcde"; otherwise it is chat.
// Before DIVE-11011 any owner text of that shape was swallowed as an answer to
// a request that did not exist.
export const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i

export function permissionReplyFor(
  text: string,
  pending: { has(id: string): boolean },
): { request_id: string; behavior: 'allow' | 'deny' } | null {
  const m = PERMISSION_REPLY_RE.exec(text ?? '')
  if (!m) return null
  const request_id = m[2]!.toLowerCase()
  if (!pending.has(request_id)) return null
  return { request_id, behavior: m[1]!.toLowerCase().startsWith('y') ? 'allow' : 'deny' }
}
