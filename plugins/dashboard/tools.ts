// DIVE-10853: dashboard MCP tools for emoji reactions, in-place message edits,
// and explicit reply buttons (pure definitions + wire builders).
import type { ChatQuestion } from './question.ts'

export function reactTool() {
  return {
    name: 'react',
    description:
      'Add or remove an emoji reaction on a message in the 5dive dashboard chat. ' +
      'Pass chat_id and message_id from the inbound message (or from a prior reply result) and an emoji such as "👍". ' +
      'Set remove: true to remove your reaction.',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: { type: 'string' },
        message_id: { type: 'string', description: 'Numeric message ID from the inbound message or from a prior reply result.' },
        emoji: { type: 'string', description: 'Emoji reaction (e.g. "👍", "❤️", "🔥"). May be empty only when remove is true.' },
        remove: { type: 'boolean', description: 'Set true to remove your reaction instead of adding it.' },
      },
      required: ['chat_id', 'message_id', 'emoji'],
    },
  }
}

export function editMessageTool() {
  return {
    name: 'edit_message',
    description:
      'Edit one of your own previously sent messages in the 5dive dashboard chat in place. ' +
      'Pass chat_id, the message_id returned by reply (the number in "sent (id: <N>)"), and the replacement text.',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: { type: 'string' },
        message_id: { type: 'string', description: 'Numeric message ID returned by a prior reply call.' },
        text: { type: 'string', description: 'Replacement message text.' },
      },
      required: ['chat_id', 'message_id', 'text'],
    },
  }
}

export function parseMessageId(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return String(raw)
  if (typeof raw === 'string') {
    const s = raw.trim()
    if (/^[1-9]\d{0,15}$/.test(s)) return s
  }
  return null
}

/**
 * Convert `reply({ buttons: [...] })` into a ChatQuestion rendered as tap buttons
 * under the bubble. Accepts string labels or `{ label, description? }` objects (1..10).
 */
export function buttonsToQuestion(raw: unknown, id = `btn-${Date.now()}`): ChatQuestion | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const options: Array<{ label: string; description?: string }> = []
  for (const item of raw.slice(0, 10)) {
    if (typeof item === 'string') {
      const label = item.trim().slice(0, 120)
      if (label) options.push({ label })
    } else if (item && typeof item === 'object') {
      const o = item as { label?: unknown; description?: unknown }
      const label = typeof o.label === 'string' ? o.label.trim().slice(0, 120) : ''
      const desc = typeof o.description === 'string' ? o.description.trim().slice(0, 200) : ''
      if (label) options.push(desc ? { label, description: desc } : { label })
    }
  }
  if (options.length === 0) return null
  return { id: id.slice(0, 64), options }
}

export function reactRelayOp(chatId: string, messageId: string, emoji: string, remove = false): string[] {
  return ['react', chatId, messageId, emoji, remove ? '1' : '0']
}

export function editRelayOp(chatId: string, messageId: string, body: string, e2e = false): string[] {
  return [e2e ? 'edit-e2e' : 'edit', chatId, messageId, body]
}
