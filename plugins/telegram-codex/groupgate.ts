// DIVE-9628: who said what, in a group and in a reply, as the Claude plugin
// tells its model. Before this a Codex agent in a group got only the text: it
// could not tell its owner from a stranger, saw neither the reply it answered
// nor the chatter before it was called, answered only to a literal @bot, and a
// member's text reached it as if the owner had typed it.
//
// Pure decisions only, no bot and no disk: server.ts long-polls Telegram on
// import, so test/dive9628-codex-chat-context.test.ts drives this module. The
// building blocks are byte copies of the Claude plugin's (grouplog.ts,
// groupjoin.ts, botguard.ts, untrusted.ts, replyctx.ts), pinned by that test.

import { botGuardShouldDrop, botListed, type BotToBotConfig } from './botguard.ts'
import { callNames, nameMentioned } from './grouplog.ts'
import { groupOwnerIds, nextOwners, ownerOnlyDrops, senderRole, type SenderRole } from './groupjoin.ts'
import { sanitizeMetaValue } from './replyctx.ts'
import { DROP_REASONS } from './droplog.ts'

/**
 * The access.json keys the Claude plugin and the 5dive CLI already write for
 * groups (DIVE-6675, DIVE-6684, DIVE-6729, DIVE-7250, DIVE-7972, DIVE-162).
 * Kept out of server.ts's AccessJson on purpose: that type is the fork-wide
 * schema test/parity.test.ts pins across codex/grok/agy.
 */
export type GroupAccess = {
  /** The owner record (groupjoin.ts): the first user paired, plus any added on purpose. */
  owners?: string[]
  ownersSeed?: number
  /** "In groups, answer": false = every message, else by name (DIVE-6675). */
  groupsRequireMention?: boolean
  /** true = owners only; false = opened to members on purpose; absent = never chose (DIVE-7972). */
  groupsOwnerOnly?: boolean
  /** Extra regexes that count as calling the agent. */
  mentionPatterns?: string[]
  /** "Also answers to" names (DIVE-6684) and whether that list is the whole list (DIVE-6729). */
  groupsCallNames?: string[]
  groupsCallNamesComplete?: boolean
  /** Bot-to-bot loop guard; absent = every bot sender is dropped (DIVE-162). */
  botToBot?: BotToBotConfig
  /** Groups the bot was added to, approved or waiting (my_chat_member). */
  discovered?: Record<string, DiscoveredGroup>
}

export type DiscoveredGroup = {
  title: string
  type: string
  addedBy?: string
  firstSeenAt: number
  announcedAt?: number
  removedAt?: number
}

const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')

/** The GroupAccess keys of a parsed access.json, each kept only in its right shape. */
export function groupAccessFields(raw: unknown): GroupAccess {
  const p = (raw ?? {}) as Record<string, unknown>
  const out: GroupAccess = {}
  if (isStrList(p.owners)) out.owners = p.owners
  if (typeof p.ownersSeed === 'number') out.ownersSeed = p.ownersSeed
  if (typeof p.groupsRequireMention === 'boolean') out.groupsRequireMention = p.groupsRequireMention
  if (typeof p.groupsOwnerOnly === 'boolean') out.groupsOwnerOnly = p.groupsOwnerOnly
  if (isStrList(p.mentionPatterns)) out.mentionPatterns = p.mentionPatterns
  if (Array.isArray(p.groupsCallNames)) out.groupsCallNames = callNames(p.groupsCallNames)
  if (typeof p.groupsCallNamesComplete === 'boolean') out.groupsCallNamesComplete = p.groupsCallNamesComplete
  if (p.botToBot && typeof p.botToBot === 'object') out.botToBot = p.botToBot as BotToBotConfig
  if (p.discovered && typeof p.discovered === 'object') out.discovered = p.discovered as Record<string, DiscoveredGroup>
  return out
}

/**
 * Seed the owner record once, the way the Claude plugin does (nextOwners): the
 * FIRST paired user is the owner, a later pairing is a DM user. Codex pairs
 * through the CLI only, which writes allowFrom and no record, so without this a
 * group set to "owner only" would let nobody in, and every allowFrom user would
 * count as the owner. Returns the operator note when it wrote something.
 */
export function seedOwners(access: GroupAccess & { allowFrom: string[] }): string | null {
  if (Array.isArray(access.owners) && access.owners.length > 0 && access.ownersSeed != null) return null
  const pass = nextOwners(access.owners, access.ownersSeed, access.allowFrom, [])
  if (!pass || pass.owners.length === 0) return null
  access.owners = pass.owners
  access.ownersSeed = pass.seed
  return pass.note ?? `owners record: ${pass.owners.join(', ')}`
}

export type Entity = { type: string; offset: number; length: number; user?: { is_bot?: boolean; username?: string } }

export type MentionInput = {
  text: string
  entities?: readonly Entity[]
  /** The username of whoever wrote the message this one replies to. */
  replyToUsername?: string
  botUsername: string
  botFirstName?: string
}

/** The Claude plugin's isMentioned(): an @mention, a reply to the bot, its name or an extra pattern. */
export function isMentioned(m: MentionInput, access: GroupAccess): boolean {
  const bot = m.botUsername.toLowerCase()
  if (bot) {
    for (const e of m.entities ?? []) {
      if (e.type === 'mention' && m.text.slice(e.offset, e.offset + e.length).toLowerCase() === `@${bot}`) return true
      if (e.type === 'text_mention' && e.user?.is_bot && e.user.username?.toLowerCase() === bot) return true
    }
    // A caption has no entities array on every client: the literal still counts.
    if (m.text.toLowerCase().includes(`@${bot}`)) return true
    if (m.replyToUsername && m.replyToUsername.toLowerCase() === bot) return true
  }
  const complete = access.groupsCallNamesComplete === true
  if (nameMentioned(m.text, complete ? undefined : m.botFirstName, callNames(access.groupsCallNames))) return true
  for (const pat of access.mentionPatterns ?? []) {
    try {
      if (new RegExp(pat, 'i').test(m.text)) return true
    } catch {} // an owner's bad regex is skipped, never fatal
  }
  return false
}

export type GroupPolicyLike = { requireMention?: boolean; allowFrom?: string[]; message_thread_id?: number }
export type Verdict = 'drop' | 'listen' | 'deliver'

/**
 * A group message's fate, as the Claude plugin's gate() decides it. `listen` =
 * kept in the group log for the next call, no turn. A policy with no
 * requireMention keeps Codex's old meaning (every message), so a group the CLI
 * wrote before this release does not go quiet. A group with an empty allowFrom
 * still lets in only the agent's paired users, as Codex always did; the Claude
 * plugin opens it to every member. Widening who reaches a Codex seat is a
 * separate call from this row (DIVE-9628 residual).
 */
export function groupVerdict(
  access: GroupAccess & { allowFrom: string[] },
  policy: GroupPolicyLike | undefined,
  sender: { id: string; isBot: boolean; key: string },
  chatId: string,
  threadId: number | undefined,
  text: string,
  mentioned: () => boolean,
  // DIVE-11011: told why on every 'drop', so the caller can log it.
  onDrop: (reason: string) => void = () => {},
): Verdict {
  const drop = (reason: string): Verdict => { onDrop(reason); return 'drop' }
  if (!policy) return drop(DROP_REASONS.unknownGroup)
  if (typeof policy.message_thread_id === 'number' && threadId !== policy.message_thread_id) return drop(DROP_REASONS.otherTopic)
  if (sender.isBot && botGuardShouldDrop(access.botToBot, chatId, sender.key, text)) return drop(DROP_REASONS.botLoopGuard)
  // DIVE-11974: a bot the owner listed by name is let past the group's own locks.
  if (sender.isBot && botListed(access.botToBot, sender.key)) return 'deliver'
  const groupAllow = policy.allowFrom ?? []
  const senderOk = groupAllow.length === 0
    ? (sender.isBot || access.allowFrom.includes(sender.id))
    : groupAllow.includes(sender.id)
  if (!senderOk) return drop(DROP_REASONS.groupSenderNotAllowed)
  // DIVE-7250: owner only drops everyone else BEFORE listen, so their text never
  // reaches the log the agent reads when the owner calls it.
  if (ownerOnlyDrops(access, sender.id)) return drop(DROP_REASONS.ownerOnly)
  if (sender.isBot) return 'deliver'
  if (policy.requireMention === true && !mentioned()) return 'listen'
  return 'deliver'
}

/** A bot sender in a DM: the loop guard first, then the allowlist. Bots never pair. */
export function dmBotDrops(access: GroupAccess & { allowFrom: string[] }, senderId: string, key: string, text: string): boolean {
  return botGuardShouldDrop(access.botToBot, senderId, key, text) || !access.allowFrom.includes(senderId)
}

export { senderRole, groupOwnerIds, type SenderRole }

export type SenderMeta = {
  chat_id: string
  message_id?: string
  message_thread_id?: string
  user: string
  user_id: string
  name?: string
  sender_role: SenderRole
  chat_type?: string
  chat_title?: string
  group_context?: string
} & Record<string, string | undefined>

/**
 * The line the dispatcher's model reads before the message: the Claude
 * channel's tag attributes, as `<telegram k="v" …>`. Every value is flattened
 * (sanitizeMetaValue) so a crafted display name cannot close the tag or forge
 * sender_role. Order is fixed so a test can pin it.
 */
export function senderHeader(meta: SenderMeta): string {
  const attrs: string[] = []
  for (const [k, v] of Object.entries(meta)) {
    if (v == null || v === '') continue
    const s = sanitizeMetaValue(v, 300)
    if (s) attrs.push(`${k}="${s}"`)
  }
  return `<telegram ${attrs.join(' ')}>`
}

/**
 * DIVE-9628: the message a turn's first answer quotes, if any: always in a
 * group (several people talk there), and in a DM once the owner has written
 * again since (the Claude plugin's model passes reply_to the same way).
 */
export function quoteTarget(chat: string, answers: unknown, latest: number | undefined): number | undefined {
  const id = Number(answers)
  if (!Number.isInteger(id) || id <= 0) return undefined
  if (chat.startsWith('-')) return id
  return latest != null && latest > id ? id : undefined
}
