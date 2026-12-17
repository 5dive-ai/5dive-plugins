// DIVE-10852: inbound Telegram message_reaction updates.
//
// Telegram's Bot API only sends `message_reaction` updates when `allowed_updates`
// explicitly includes `'message_reaction'` (the default omits it). This pure
// module diffs `old_reaction` vs `new_reaction`, enforces the same access gate
// as messages without minting pairing codes, resolves the reacted-to message
// from the rolling msglog so the agent knows WHICH message was reacted to, and
// formats the inbound text + metadata.
//
// Pure, zero-dependency, copied byte-exact across the Telegram plugins.

export type ReactionItem =
  | { type: 'emoji'; emoji: string }
  | { type: 'custom_emoji'; custom_emoji_id: string }
  | { type: 'paid' }
  | { type: string; emoji?: string; custom_emoji_id?: string }

export interface ReactionUpdate {
  messageId: number
  oldReaction: readonly ReactionItem[]
  newReaction: readonly ReactionItem[]
}

export interface ReactionTarget {
  dir: 'in' | 'out'
  text: string
  threadId?: string
}

export interface ParsedReaction {
  messageId: number
  added: string[]
  removed: string[]
  current: string[]
  targetDir?: 'in' | 'out'
  targetPreview?: string
}

export interface ReactionGroupPolicy {
  requireMention?: boolean
  allowFrom?: readonly string[]
}

export interface ReactionGateInput {
  chatType: string | undefined
  chatId: string
  senderId: string | undefined
  isBot?: boolean
  dmPolicy: string
  allowFrom: readonly string[]
  groups: Readonly<Record<string, ReactionGroupPolicy | undefined>>
  /** Claude allows any member when group.allowFrom is empty; wait_for_message bridges fall back to DM allowFrom. */
  emptyGroupAllowFromRequiresDmAllowlist?: boolean
  /** True when the box's owner-only group guard drops this sender (Claude plugin). */
  ownerOnlyBlocked?: boolean
  /** Resolved target message from msglog (used for requireMention in groups). */
  targetDir?: 'in' | 'out'
}

const PREVIEW_MAX_LEN = 160

/** Compact, space-free token for a Telegram ReactionType (safe inside tag attributes). */
export function reactionLabel(r: ReactionItem): string {
  if (r.type === 'emoji' && typeof r.emoji === 'string' && r.emoji.trim()) {
    return r.emoji.replace(/[\s<>[\]\r\n,;]/g, '') || 'emoji'
  }
  if (r.type === 'custom_emoji' && typeof r.custom_emoji_id === 'string' && r.custom_emoji_id.trim()) {
    return `custom_emoji:${r.custom_emoji_id.replace(/[^a-zA-Z0-9_-]/g, '') || 'unknown'}`
  }
  if (r.type === 'paid') return 'paid'
  return String(r.type ?? 'unknown').replace(/[^a-zA-Z0-9_-]/g, '') || 'unknown'
}

/** Collapse whitespace and strip tag delimiters from a message preview. */
export function sanitizePreview(text: string, maxLen = PREVIEW_MAX_LEN): string {
  const clean = (text ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>[\]]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (!clean) return ''
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + '…'
}

/** Look up the newest msglog entry matching `messageId` (if still in the rolling window). */
export function findReactedMessage(
  rows: ReadonlyArray<{ message_id?: string; dir: 'in' | 'out'; text: string; thread_id?: string }>,
  messageId: number,
): ReactionTarget | undefined {
  const want = String(messageId)
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    if (r && r.message_id === want) {
      return { dir: r.dir, text: r.text, ...(r.thread_id ? { threadId: r.thread_id } : {}) }
    }
  }
  return undefined
}

/**
 * Pure access gate for `message_reaction` updates.
 * - Anonymous (`senderId` absent) and bot reactions are always dropped.
 * - Unpaired strangers in DMs are silently dropped (never mint a pairing code).
 * - In groups with `requireMention`, only reactions on our own messages (`dir === 'out'`)
 *   are delivered so unrelated reactions between group members don't wake the agent.
 */
export function allowReaction(input: ReactionGateInput): boolean {
  if (input.dmPolicy === 'disabled') return false
  if (!input.senderId || input.isBot) return false

  if (input.chatType === 'private') {
    return input.allowFrom.includes(input.senderId)
  }

  if (input.chatType === 'group' || input.chatType === 'supergroup') {
    const policy = input.groups[input.chatId]
    if (!policy) return false
    const groupAllow = policy.allowFrom ?? []
    if (groupAllow.length > 0) {
      if (!groupAllow.includes(input.senderId)) return false
    } else if (input.emptyGroupAllowFromRequiresDmAllowlist) {
      if (!input.allowFrom.includes(input.senderId)) return false
    }
    if (input.ownerOnlyBlocked) return false
    const requireMention = policy.requireMention ?? true
    if (requireMention && input.targetDir !== 'out') return false
    return true
  }

  return false
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of items) {
    if (!seen.has(x)) {
      seen.add(x)
      out.push(x)
    }
  }
  return out
}

/** Diff old_reaction vs new_reaction. Returns null when nothing changed. */
export function parseReaction(u: ReactionUpdate, target?: ReactionTarget): ParsedReaction | null {
  const oldList = dedupe((u.oldReaction ?? []).map(reactionLabel))
  const newList = dedupe((u.newReaction ?? []).map(reactionLabel))
  const oldSet = new Set(oldList)
  const newSet = new Set(newList)
  const added = newList.filter(x => !oldSet.has(x))
  const removed = oldList.filter(x => !newSet.has(x))
  if (added.length === 0 && removed.length === 0) return null
  const preview = target ? sanitizePreview(target.text) : ''
  return {
    messageId: u.messageId,
    added,
    removed,
    current: newList,
    ...(target ? { targetDir: target.dir } : {}),
    ...(preview ? { targetPreview: preview } : {}),
  }
}

/** Human- and model-readable summary of a reaction change. */
export function reactionContent(r: ParsedReaction): string {
  const which = r.targetDir === 'out' ? `your message ${r.messageId}` : `message ${r.messageId}`
  const snippet = r.targetPreview ? ` ("${r.targetPreview}")` : ''
  if (r.added.length > 0 && r.removed.length > 0) {
    return `[reaction] changed reaction from ${r.removed.join(', ')} to ${r.added.join(', ')} on ${which}${snippet}`
  }
  if (r.added.length > 0) {
    return `[reaction] reacted ${r.added.join(', ')} to ${which}${snippet}`
  }
  return `[reaction] removed reaction ${r.removed.join(', ')} from ${which}${snippet}`
}

/** Space-free metadata attributes for `<channel ...>` / `<telegram ...>` tags. */
export function reactionMeta(r: ParsedReaction): Record<string, string> {
  return {
    via: 'reaction',
    reacted_message_id: String(r.messageId),
    ...(r.added.length > 0 ? { reaction_added: r.added.join(',') } : {}),
    ...(r.removed.length > 0 ? { reaction_removed: r.removed.join(',') } : {}),
    ...(r.targetDir ? { reacted_message_from: r.targetDir === 'out' ? 'bot' : 'user' } : {}),
  }
}
