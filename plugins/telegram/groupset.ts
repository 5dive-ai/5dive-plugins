// DIVE-10354 (box report 2800): set_group — the agent changes a group's photo,
// title and description when its bot is an admin there, and only when its
// owner asked. Pure pieces here (argument rules, the ask ledger, the admin
// check); server.ts wires them to grammy.
//
// Owner-only is enforced in code, not only in the tool description: the call
// names the inbound message that asked for it, and that message must be one
// this bridge delivered from an owner, within ASK_MAX_AGE_MS. A guest or a
// group member who asks gets a refusal, however the agent words the call.

export const TITLE_MAX = 128 // Telegram setChatTitle: 1-128 characters
export const DESCRIPTION_MAX = 255 // Telegram setChatDescription: 0-255 characters
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024
export const PHOTO_EXTS = ['.jpg', '.jpeg', '.png']
export const ASK_MAX_AGE_MS = 60 * 60 * 1000
export const ASK_LEDGER_MAX = 500

export interface GroupSetArgs {
  chat_id: string
  photo_path?: string
  title?: string
  description?: string
  request_chat_id: string
  request_message_id: string
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined

// Argument rules, checked before any Telegram call so a bad call changes nothing.
export function parseGroupSetArgs(raw: Record<string, unknown>): GroupSetArgs | { error: string } {
  const chat_id = (str(raw.chat_id) ?? '').trim()
  if (!chat_id) return { error: 'chat_id is required: the group to change' }
  if (!/^-\d+$/.test(chat_id)) {
    return { error: 'set_group works on groups only, and this chat_id is not a group (a group id starts with "-")' }
  }
  const photo_path = str(raw.photo_path)?.trim() || undefined
  const title = str(raw.title)
  const description = str(raw.description)
  if (photo_path === undefined && title === undefined && description === undefined) {
    return { error: 'nothing to change: pass photo_path, title or description' }
  }
  if (title !== undefined) {
    const t = title.trim()
    if (!t) return { error: 'title cannot be empty' }
    if ([...t].length > TITLE_MAX) return { error: `title is too long (max ${TITLE_MAX} characters)` }
  }
  if (description !== undefined && [...description].length > DESCRIPTION_MAX) {
    return { error: `description is too long (max ${DESCRIPTION_MAX} characters)` }
  }
  if (photo_path !== undefined) {
    if (!photo_path.startsWith('/')) return { error: 'photo_path must be an absolute path' }
    const lower = photo_path.toLowerCase()
    if (!PHOTO_EXTS.some(e => lower.endsWith(e))) {
      return { error: 'photo_path must be a .jpg or .png image' }
    }
  }
  const request_message_id = (str(raw.request_message_id) ?? '').trim()
  if (!request_message_id) {
    return { error: 'request_message_id is required: the message_id of your owner\'s message that asked for this change' }
  }
  const request_chat_id = (str(raw.request_chat_id) ?? '').trim() || chat_id
  return {
    chat_id,
    photo_path,
    title: title?.trim(),
    description,
    request_chat_id,
    request_message_id,
  }
}

// ---------------------------------------------------------------- ask ledger

export interface AskEntry { role: string; at: number }

// The inbound messages this bridge delivered, with the sender's role. Bounded:
// the oldest entry goes first once ASK_LEDGER_MAX is reached.
export class AskLedger {
  private m = new Map<string, AskEntry>()
  constructor(private max = ASK_LEDGER_MAX) {}
  private key(chatId: string, messageId: string): string {
    return `${chatId}:${messageId}`
  }
  record(chatId: string | undefined, messageId: string | undefined, role: string | undefined, now: number): void {
    if (!chatId || !messageId || !role) return
    const k = this.key(chatId, messageId)
    this.m.delete(k)
    this.m.set(k, { role, at: now })
    while (this.m.size > this.max) {
      const oldest = this.m.keys().next().value
      if (oldest === undefined) break
      this.m.delete(oldest)
    }
  }
  get(chatId: string, messageId: string): AskEntry | undefined {
    return this.m.get(this.key(chatId, messageId))
  }
  get size(): number {
    return this.m.size
  }
}

// null = the asking message came from an owner, recently. Otherwise the refusal.
export function checkOwnerAsked(ledger: AskLedger, chatId: string, messageId: string, now: number): string | null {
  const e = ledger.get(chatId, messageId)
  if (!e) {
    return 'refused: I have no record of that message reaching me. Pass request_chat_id and request_message_id from your owner\'s message that asked for this (the chat_id and message_id of its <channel> block).'
  }
  if (e.role !== 'owner') {
    return 'refused: only your owner can ask to change a group\'s photo, name or description. That message came from someone else, so nothing was changed.'
  }
  if (now - e.at > ASK_MAX_AGE_MS) {
    return 'refused: that request is over an hour old. Ask your owner to confirm, then use their new message.'
  }
  return null
}

// ---------------------------------------------------------------- admin check

export interface MemberLike {
  status?: string
  can_change_info?: boolean
}

export const NEED_ADMIN =
  'I can\'t change this group yet. Make me an admin with "Change group info" (group settings › Administrators), then ask again.'

export function canChangeInfo(m: MemberLike | undefined): boolean {
  if (!m) return false
  if (m.status === 'creator') return true
  return m.status === 'administrator' && m.can_change_info === true
}

export function isGroupType(type: string | undefined): boolean {
  return type === 'group' || type === 'supergroup'
}
