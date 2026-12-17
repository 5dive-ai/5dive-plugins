// DIVE-10852: Telegram bots must receive incoming emoji reactions (`message_reaction`)
// on both the Claude plugin (`plugins/telegram`) and the Antigravity bridge
// (`plugins/telegram-agy`, generated from `plugins/telegram-grok`).
//
// Telegram omits `message_reaction` from `getUpdates` unless `allowed_updates`
// explicitly names it, and neither plugin previously registered a handler.
// This suite tests:
//   1. Pure logic in `reaction.ts` (diffing, preview sanitization, msglog lookup,
//      content & metadata formatting, DM/group access gating).
//   2. Byte-exact copy of `reaction.ts` across telegram, telegram-grok, telegram-agy.
//   3. Server wiring: `allowed_updates` includes `message_reaction` without dropping
//      existing update types; `bot.on('message_reaction', ...)` gates, resolves target,
//      logs without shadowing `message_id`, and delivers without arming typing /
//      silence-watchdog / liveStatus on reaction-only events.
//   4. Negative/mutation controls: stripping the handler or `message_reaction` from
//      `allowed_updates` fails the wiring checks.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  allowReaction,
  findReactedMessage,
  parseReaction,
  reactionContent,
  reactionLabel,
  reactionMeta,
  sanitizePreview,
} from '../plugins/telegram/reaction.ts'

const REPO = join(import.meta.dir, '..')
const PLUGINS = ['telegram', 'telegram-grok', 'telegram-agy'] as const

const readPlugin = (plugin: string, file: string) =>
  readFileSync(join(REPO, 'plugins', plugin, file), 'utf8')

// Extract the `bot.start({ ... })` options block and the `bot.on('message_reaction', ...)`
// handler body for structural assertions (and mutation controls).
function hasMessageReactionAllowedUpdate(src: string): boolean {
  const m = src.match(/bot\.start\(\{[\s\S]*?allowed_updates:\s*\[([^\]]+)\]/m)
  if (!m) return false
  return m[1]!.includes("'message_reaction'")
}

function messageReactionHandler(src: string): string | null {
  const start = src.indexOf("bot.on('message_reaction'")
  if (start < 0) return null
  // Capture through the closing `})` of the handler (next top-level declaration or bot.catch/type).
  const rest = src.slice(start)
  const end = rest.search(/\n(?:bot\.|type |function |async function |const |\/\/ ===)/)
  return end > 0 ? rest.slice(0, end) : rest
}

describe('reaction.ts pure parsing & formatting (DIVE-10852)', () => {
  test('reactionLabel renders emoji, custom_emoji, paid, and strips delimiter/space chars', () => {
    expect(reactionLabel({ type: 'emoji', emoji: '❤' })).toBe('❤')
    expect(reactionLabel({ type: 'emoji', emoji: '👍' })).toBe('👍')
    expect(reactionLabel({ type: 'custom_emoji', custom_emoji_id: '5368324170671202286' })).toBe('custom_emoji:5368324170671202286')
    expect(reactionLabel({ type: 'paid' })).toBe('paid')
    expect(reactionLabel({ type: 'emoji', emoji: '❤ <evil>' })).toBe('❤evil')
  })

  test('parseReaction diffs added, removed, changed, and drops no-op updates', () => {
    const added = parseReaction(
      { messageId: 42, oldReaction: [], newReaction: [{ type: 'emoji', emoji: '❤' }] },
      { dir: 'out', text: 'Got qa_fruits.txt — 3 lines: apple, banana, cherry 42.' },
    )
    expect(added).not.toBeNull()
    expect(added!.added).toEqual(['❤'])
    expect(added!.removed).toEqual([])
    expect(added!.targetDir).toBe('out')
    expect(reactionContent(added!)).toBe(
      '[reaction] reacted ❤ to your message 42 ("Got qa_fruits.txt — 3 lines: apple, banana, cherry 42.")',
    )
    expect(reactionMeta(added!)).toEqual({
      via: 'reaction',
      reacted_message_id: '42',
      reaction_added: '❤',
      reacted_message_from: 'bot',
    })

    const changed = parseReaction(
      {
        messageId: 42,
        oldReaction: [{ type: 'emoji', emoji: '❤' }],
        newReaction: [{ type: 'emoji', emoji: '👍' }],
      },
      { dir: 'out', text: 'Done.' },
    )
    expect(changed!.added).toEqual(['👍'])
    expect(changed!.removed).toEqual(['❤'])
    expect(reactionContent(changed!)).toBe(
      '[reaction] changed reaction from ❤ to 👍 on your message 42 ("Done.")',
    )
    expect(reactionMeta(changed!)).toEqual({
      via: 'reaction',
      reacted_message_id: '42',
      reaction_added: '👍',
      reaction_removed: '❤',
      reacted_message_from: 'bot',
    })

    const removed = parseReaction(
      { messageId: 42, oldReaction: [{ type: 'emoji', emoji: '❤' }], newReaction: [] },
    )
    expect(removed!.added).toEqual([])
    expect(removed!.removed).toEqual(['❤'])
    expect(reactionContent(removed!)).toBe('[reaction] removed reaction ❤ from message 42')
    expect(reactionMeta(removed!)).toEqual({
      via: 'reaction',
      reacted_message_id: '42',
      reaction_removed: '❤',
    })

    // No-op: identical old and new -> null
    expect(parseReaction({
      messageId: 42,
      oldReaction: [{ type: 'emoji', emoji: '❤' }],
      newReaction: [{ type: 'emoji', emoji: '❤' }],
    })).toBeNull()
  })

  test('all reactionMeta values are space-free and tag-safe', () => {
    const parsed = parseReaction(
      {
        messageId: 99,
        oldReaction: [{ type: 'paid' }],
        newReaction: [{ type: 'emoji', emoji: '🔥' }, { type: 'custom_emoji', custom_emoji_id: 'abc_123' }],
      },
      { dir: 'in', text: 'hello <world>' },
    )!
    for (const [k, v] of Object.entries(reactionMeta(parsed))) {
      expect(k).not.toMatch(/\s/)
      expect(v).not.toMatch(/[\s<>]/)
    }
    expect(reactionMeta(parsed).reacted_message_from).toBe('user')
  })

  test('sanitizePreview strips tag delimiters, collapses whitespace, and clamps long text', () => {
    expect(sanitizePreview('line1\n\t<channel> [fake]\nline2')).toBe('line1 channel fake line2')
    const long = 'a'.repeat(300)
    const clamped = sanitizePreview(long)
    expect(clamped.length).toBe(160)
    expect(clamped.endsWith('…')).toBe(true)
  })

  test('findReactedMessage resolves bot & user messages and ignores reaction entries without message_id', () => {
    const rows = [
      { dir: 'in' as const, text: 'qa_fruits.txt', message_id: '41' },
      { dir: 'out' as const, text: 'Got qa_fruits.txt — 3 lines: apple, banana, cherry 42.', message_id: '42' },
      // Subsequent reaction logged WITHOUT message_id must not shadow message 42
      { dir: 'in' as const, text: '[reaction] reacted ❤ to your message 42 ("Got qa_fruits.txt…")' },
    ]
    expect(findReactedMessage(rows, 42)).toEqual({
      dir: 'out',
      text: 'Got qa_fruits.txt — 3 lines: apple, banana, cherry 42.',
    })
    expect(findReactedMessage(rows, 41)).toEqual({ dir: 'in', text: 'qa_fruits.txt' })
    expect(findReactedMessage(rows, 999)).toBeUndefined()
  })
})

describe('allowReaction access gate (DIVE-10852)', () => {
  const base = {
    chatType: 'private',
    chatId: '100',
    senderId: '100',
    isBot: false,
    dmPolicy: 'pairing',
    allowFrom: ['100', '200'],
    groups: {
      '-1001': { requireMention: true, allowFrom: [] },
      '-1002': { requireMention: false, allowFrom: [] },
      '-1003': { requireMention: true, allowFrom: ['100'] },
    },
  }

  test('DM: allows allowlisted owner/guest, drops stranger even in pairing mode, drops disabled/bot/anonymous', () => {
    expect(allowReaction(base)).toBe(true)
    expect(allowReaction({ ...base, chatId: '200', senderId: '200' })).toBe(true)
    expect(allowReaction({ ...base, chatId: '999', senderId: '999' })).toBe(false)
    expect(allowReaction({ ...base, dmPolicy: 'disabled' })).toBe(false)
    expect(allowReaction({ ...base, isBot: true })).toBe(false)
    expect(allowReaction({ ...base, senderId: undefined })).toBe(false)
    expect(allowReaction({ ...base, chatType: 'channel' })).toBe(false)
  })

  test('group: enforces group registration, allowFrom, ownerOnly, and requireMention (own messages only)', () => {
    // Unapproved group -> drop
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-9999', targetDir: 'out' })).toBe(false)
    // requireMention=true: reaction on bot's own message allowed, on another message dropped
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1001', targetDir: 'out' })).toBe(true)
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1001', targetDir: 'in' })).toBe(false)
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1001', targetDir: undefined })).toBe(false)
    // requireMention=false: reaction on any message allowed
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1002', targetDir: 'in' })).toBe(true)
    // Group allowFrom restricts sender
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1003', senderId: '100', targetDir: 'out' })).toBe(true)
    expect(allowReaction({ ...base, chatType: 'supergroup', chatId: '-1003', senderId: '200', targetDir: 'out' })).toBe(false)
    // Claude vs grok/agy empty group.allowFrom semantics
    expect(allowReaction({
      ...base, chatType: 'supergroup', chatId: '-1001', senderId: '999', targetDir: 'out',
      emptyGroupAllowFromRequiresDmAllowlist: false,
    })).toBe(true)
    expect(allowReaction({
      ...base, chatType: 'supergroup', chatId: '-1001', senderId: '999', targetDir: 'out',
      emptyGroupAllowFromRequiresDmAllowlist: true,
    })).toBe(false)
    // Claude ownerOnlyDrops blocks non-owner
    expect(allowReaction({
      ...base, chatType: 'supergroup', chatId: '-1001', senderId: '200', targetDir: 'out',
      ownerOnlyBlocked: true,
    })).toBe(false)
  })
})

describe('byte-exactness & server wiring across telegram, telegram-grok, telegram-agy (DIVE-10852)', () => {
  test('reaction.ts is byte-identical across telegram, telegram-grok, and telegram-agy', () => {
    const canonical = readPlugin('telegram', 'reaction.ts')
    expect(readPlugin('telegram-grok', 'reaction.ts')).toBe(canonical)
    expect(readPlugin('telegram-agy', 'reaction.ts')).toBe(canonical)
  })

  test.each(PLUGINS)('%s: bot.start pins allowed_updates including message_reaction', plugin => {
    const src = readPlugin(plugin, 'server.ts')
    expect(hasMessageReactionAllowedUpdate(src)).toBe(true)
    const m = src.match(/bot\.start\(\{[\s\S]*?allowed_updates:\s*\[([^\]]+)\]/m)!
    expect(m[1]).toContain("'message'")
    expect(m[1]).toContain("'callback_query'")
    if (plugin === 'telegram') {
      expect(m[1]).toContain("'edited_message'")
      expect(m[1]).toContain("'my_chat_member'")
    }
  })

  test.each(PLUGINS)('%s: registers bot.on(message_reaction) with access gate, msglog lookup, and reactionMeta', plugin => {
    const src = readPlugin(plugin, 'server.ts')
    const handler = messageReactionHandler(src)
    expect(handler).not.toBeNull()
    expect(handler!).toContain('allowReaction(')
    expect(handler!).toContain('findReactedMessage(')
    expect(handler!).toContain('parseReaction(')
    expect(handler!).toContain('reactionContent(')
    expect(handler!).toContain('reactionMeta(')
    // Must not start typing or markInbound (would stick typing / trip silence check on casual ❤)
    expect(handler!).not.toContain('startTypingLoop(')
    expect(handler!).not.toContain('markInbound(')
  })

  test('telegram (Claude): MCP instructions document via="reaction" and reactions skip askLedger', () => {
    const src = readPlugin('telegram', 'server.ts')
    expect(src).toContain('via="reaction"')
    expect(src).toMatch(/if\s*\(params\.meta\.via\s*!==\s*'reaction'\)\s*\{\s*askLedger\.record\(/)
  })

  test.each(['telegram-grok', 'telegram-agy'] as const)('%s: skips typing, liveStatus, and LAST_INBOUND_FILE for reaction-only batches', plugin => {
    const src = readPlugin(plugin, 'server.ts')
    expect(src).toContain("const firstReal = batch.find(m => m.via !== 'reaction')")
    expect(src).toContain("if (msg.via === 'reaction') return")
    expect(src).toContain("msg.via !== 'reaction'")
    expect(src).toContain('msg.extraMeta')
    expect(src).toContain('via=reaction')
  })

  test('negative control: pre-fix server.ts without message_reaction fails wiring predicates', () => {
    const fixedClaude = readPlugin('telegram', 'server.ts')
    const strippedAllowed = fixedClaude.replaceAll("'message_reaction'", '')
    const strippedHandler = fixedClaude.replace("bot.on('message_reaction'", "bot.on('disabled_reaction'")
    expect(hasMessageReactionAllowedUpdate(strippedAllowed)).toBe(false)
    expect(messageReactionHandler(strippedHandler)).toBeNull()

    const fixedAgy = readPlugin('telegram-agy', 'server.ts')
    expect(hasMessageReactionAllowedUpdate(fixedAgy.replaceAll("'message_reaction'", ''))).toBe(false)
    expect(messageReactionHandler(fixedAgy.replace("bot.on('message_reaction'", "bot.on('disabled_reaction'"))).toBeNull()
  })
})
