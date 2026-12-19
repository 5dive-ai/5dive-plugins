// DIVE-11011 (box report 4040): an owner message to a teammate bot was consumed
// by the Telegram channel and reached neither the session, the msglog nor the
// plugin log. Every return before the relay point was silent, and "yes abcde"
// was swallowed as a permission answer even with no permission request pending.
//
// server.ts boots a bot on import, so the decisions are driven through the pure
// module (droplog.ts, and telegram-codex's groupgate.ts), and the wiring in each
// server.ts is pinned from source, with negative controls on the pre-fix shapes.
import { describe, expect, test, beforeEach } from 'bun:test'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  createDropLogger, dropLine, dropEntry, permissionReplyFor, DROP_REASONS, DROP_LOG_WINDOW_MS,
} from '../plugins/telegram/droplog.ts'
import { appendMessage, readMessages, formatRecent } from '../plugins/telegram/msglog.ts'
import { groupVerdict } from '../plugins/telegram-codex/groupgate.ts'
import { _resetBotGuard } from '../plugins/telegram-codex/botguard.ts'

const ROOT = join(import.meta.dir, '..')
const P = join(ROOT, 'plugins')
const read = (f: string) => readFileSync(join(P, f), 'utf8')

function harness() {
  let t = 1_700_000_000_000
  const lines: string[] = []
  const rows: { chat: string; entry: any }[] = []
  const log = createDropLogger({
    write: l => lines.push(l),
    record: (chat, entry) => rows.push({ chat, entry }),
    now: () => t,
  })
  return { log, lines, rows, advance: (ms: number) => { t += ms } }
}

describe('every drop reason logs exactly one line, within the rate limit', () => {
  for (const [key, reason] of Object.entries(DROP_REASONS)) {
    test(key, () => {
      const h = harness()
      const d = { chatId: '111', senderId: '111', reason, user: 'owner', messageId: '42' }
      expect(h.log(d)).toBe(true)
      expect(h.lines).toEqual([`telegram channel: dropped 111 from 111: ${reason}\n`])
      expect(h.rows.length).toBe(1)
      // Same chat, sender and reason inside the window: nothing more.
      for (let i = 0; i < 5; i++) { h.advance(1000); expect(h.log(d)).toBe(false) }
      expect(h.lines.length).toBe(1)
      expect(h.rows.length).toBe(1)
      // After the window: one more.
      h.advance(DROP_LOG_WINDOW_MS)
      expect(h.log(d)).toBe(true)
      expect(h.lines.length).toBe(2)
    })
  }
  test('a different sender, chat or reason is its own line', () => {
    const h = harness()
    h.log({ chatId: '-100', senderId: '1', reason: DROP_REASONS.otherTopic })
    h.log({ chatId: '-100', senderId: '2', reason: DROP_REASONS.otherTopic })
    h.log({ chatId: '-200', senderId: '1', reason: DROP_REASONS.otherTopic })
    h.log({ chatId: '-100', senderId: '1', reason: DROP_REASONS.ownerOnly })
    expect(h.lines.length).toBe(4)
  })
  test('memory is bounded: the oldest key is forgotten', () => {
    const lines: string[] = []
    const log = createDropLogger({ write: l => lines.push(l), now: () => 0, maxKeys: 2 })
    log({ chatId: '1', senderId: '1', reason: 'a' })
    log({ chatId: '2', senderId: '2', reason: 'a' })
    log({ chatId: '3', senderId: '3', reason: 'a' })
    expect(log({ chatId: '1', senderId: '1', reason: 'a' })).toBe(true) // forgotten, logs again
    expect(log({ chatId: '3', senderId: '3', reason: 'a' })).toBe(false)
  })
  test('a failing writer or recorder never throws into message handling', () => {
    const log = createDropLogger({ write: () => { throw new Error('EPIPE') }, record: () => { throw new Error('ENOSPC') } })
    expect(() => log({ chatId: '1', senderId: '1', reason: 'x' })).not.toThrow()
  })
  test('the line names chat, sender and reason in the format the row asked for', () => {
    expect(dropLine({ chatId: '5', senderId: '7', reason: 'r' })).toBe('telegram channel: dropped 5 from 7: r\n')
    expect(dropLine({ chatId: '', senderId: '', reason: 'r' })).toBe('telegram channel: dropped ? from ?: r\n')
  })
})

describe('the msglog row: marked dropped, shows in recent_messages, never carries the text', () => {
  let dir = ''
  beforeEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = mkdtempSync(join(tmpdir(), 'droplog-')) })
  test('real msglog round trip', () => {
    const log = createDropLogger({ write: () => {}, record: (chat, e) => appendMessage(dir, chat, e), now: () => Date.parse('2026-12-18T15:28:00Z') })
    log({ chatId: '111', senderId: '111', reason: DROP_REASONS.notInAllowFrom, user: 'owner', messageId: '9' })
    const rows = readMessages(dir, '111') as any[]
    expect(rows.length).toBe(1)
    expect(rows[0].dropped).toBe(DROP_REASONS.notInAllowFrom)
    expect(rows[0].dir).toBe('in')
    expect(rows[0].message_id).toBe('9')
    expect(formatRecent(rows, 10)).toContain(`owner: (message not delivered: ${DROP_REASONS.notInAllowFrom})`)
  })
  test('the entry has no field for the message text at all', () => {
    const e = dropEntry({ chatId: '1', senderId: '2', reason: 'r' }, 'ts')
    expect(Object.keys(e).sort()).toEqual(['dir', 'dropped', 'text', 'ts', 'user'])
    expect(e.text).toBe('(message not delivered: r)')
    expect(e.user).toBe('2')
  })
})

describe('the permission intercept takes a reply only for a request that is pending', () => {
  test('"yes abcde" with no permission pending relays as chat', () => {
    expect(permissionReplyFor('yes abcde', new Map())).toBeNull()
    expect(permissionReplyFor('no abcde', new Set(['zzzzz']))).toBeNull()
  })
  test('the same text answers a pending request (case-insensitive, allow and deny)', () => {
    expect(permissionReplyFor('Yes ABCDE', new Set(['abcde']))).toEqual({ request_id: 'abcde', behavior: 'allow' })
    expect(permissionReplyFor(' n abcde ', new Set(['abcde']))).toEqual({ request_id: 'abcde', behavior: 'deny' })
  })
  test('non-matching shapes are chat whatever is pending', () => {
    const pending = new Set(['abcde', 'abcdl'])
    for (const t of ['yes', 'yes abcde please', 'yes abcdl', 'ok abcde', 'yes abcdef', '']) {
      expect(permissionReplyFor(t, pending)).toBeNull()
    }
  })
})

describe('telegram-codex group gate says why it dropped', () => {
  const access = { allowFrom: ['1'], botToBot: undefined as any } as any
  const why = (policy: any, sender = { id: '1', isBot: false, key: 'u' }, thread?: number, acc = access) => {
    let r: string | undefined
    const v = groupVerdict(acc, policy, sender, '-100', thread, 'hi', () => true, x => { r = x })
    return { v, r }
  }
  beforeEach(() => _resetBotGuard())
  test('unknown group', () => expect(why(undefined)).toEqual({ v: 'drop', r: DROP_REASONS.unknownGroup }))
  test('other topic', () => expect(why({ allowFrom: [], message_thread_id: 7 }, undefined, 8)).toEqual({ v: 'drop', r: DROP_REASONS.otherTopic }))
  test('group allowFrom', () => expect(why({ allowFrom: ['2'] })).toEqual({ v: 'drop', r: DROP_REASONS.groupSenderNotAllowed }))
  test('bot loop guard (bots off by default)', () => expect(why({ allowFrom: [] }, { id: '9', isBot: true, key: 'b' })).toEqual({ v: 'drop', r: DROP_REASONS.botLoopGuard }))
  test('owner only', () => {
    const acc = { allowFrom: ['1', '2'], groupsOwnerOnly: true, owners: ['1'] } as any
    const r = why({ allowFrom: [] }, { id: '2', isBot: false, key: 'u2' }, undefined, acc)
    expect(r).toEqual({ v: 'drop', r: DROP_REASONS.ownerOnly })
  })
  test('a delivery calls no onDrop, and the old 7-argument call still works', () => {
    expect(why({ allowFrom: [] })).toEqual({ v: 'deliver', r: undefined })
    expect(groupVerdict(access, undefined, { id: '1', isBot: false, key: 'u' }, '-1', undefined, '', () => true)).toBe('drop')
  })
})

// ---- wiring, pinned from source ----

const gateOf = (src: string) => src.slice(src.indexOf('function gate(ctx: Context): GateResult {'), src.indexOf('function dmCommandGate('))
const inboundOf = (src: string) => src.slice(src.indexOf('async function handleInbound('), src.indexOf('bot.catch(err =>'))

/** Every drop in the Claude plugin's gate() names a reason that exists. */
function claudeGateNamesEveryDrop(src: string): boolean {
  const g = gateOf(src)
  if (/action: 'drop' \}/.test(g)) return false // a bare drop, no reason
  const used = [...g.matchAll(/drop\(DROP_REASONS\.(\w+)\)/g)].map(m => m[1]!)
  return used.length >= 12 && used.every(k => k in DROP_REASONS)
    && /type GateResult =[\s\S]*?\{ action: 'drop'; reason: DropReason \}/.test(src)
}
/** handleInbound logs the drop before it returns. */
function claudeInboundLogsDrop(src: string): boolean {
  return /if \(result\.action === 'drop'\) \{\s*noteDropped\(ctx, result\.reason\)\s*return\s*\}/.test(inboundOf(src))
}
/** The permission intercept checks the pending map; the bare regex is gone. */
function claudePermissionNeedsPending(src: string): boolean {
  const h = inboundOf(src)
  return h.includes('const permReply = permissionReplyFor(text, pendingPermissions)')
    && h.includes('pendingPermissions.delete(permReply.request_id)')
    && !/PERMISSION_REPLY_RE\.exec\(/.test(src)
}

describe('telegram (Claude) wiring', () => {
  const SRC = read('telegram/server.ts')
  test('every gate() drop names a reason', () => expect(claudeGateNamesEveryDrop(SRC)).toBe(true))
  test('handleInbound logs it', () => expect(claudeInboundLogsDrop(SRC)).toBe(true))
  test('permission answers only for a pending request', () => expect(claudePermissionNeedsPending(SRC)).toBe(true))
  test('a consumed /login code is noted without its value', () => {
    const h = inboundOf(SRC)
    expect(h).toContain("noteDropped(ctx, 'taken as a /login code')")
    expect(/noteDropped\([^)]*code\)/.test(h)).toBe(false)
  })
  test('negative controls: the pre-fix shapes go red', () => {
    expect(claudeGateNamesEveryDrop(SRC.replace('return drop(DROP_REASONS.notInAllowFrom)', "return { action: 'drop' }"))).toBe(false)
    expect(claudeInboundLogsDrop(SRC.replace(/if \(result\.action === 'drop'\) \{\s*noteDropped\(ctx, result\.reason\)\s*return\s*\}/, "if (result.action === 'drop') return"))).toBe(false)
    expect(claudePermissionNeedsPending(SRC.replace('permissionReplyFor(text, pendingPermissions)', 'PERMISSION_REPLY_RE.exec(text)'))).toBe(false)
  })
})

/** A sibling bridge: every gate() refusal but the not-mentioned one has a reason, and ingest logs it. */
function siblingWired(src: string): boolean {
  const g = src.slice(src.indexOf('function gate(ctx: Context): GateResult {'), src.indexOf('\n}\n', src.indexOf('function gate(ctx: Context): GateResult {')))
  const bare = [...g.matchAll(/^.*\{ allowed: false \}.*$/gm)].map(m => m[0])
  const onlyMention = bare.every(l => /mention/i.test(l))
  const reasons = [...g.matchAll(/DROP_REASONS\.(\w+)/g)].map(m => m[1]!)
  return onlyMention && reasons.length >= 5 && reasons.every(k => k in DROP_REASONS)
    && /const verdict = gate\(ctx\)\n  if \(!verdict\.allowed\) \{\n(?:\s*\/\/.*\n)*\s*if \('reason' in verdict && verdict\.reason\) noteDropped\(ctx, verdict\.reason\)/.test(src)
    && src.includes("from './droplog.ts'")
}

describe('the same change in every telegram-* bridge', () => {
  for (const p of ['telegram-grok', 'telegram-agy', 'telegram-codex', 'telegram-pi', 'telegram-opencode']) {
    test(`${p}: gate names its drops and ingest logs them`, () => expect(siblingWired(read(`${p}/server.ts`))).toBe(true))
    test(`${p}: droplog.ts is a byte copy`, () => expect(read(`${p}/droplog.ts`)).toBe(read('telegram/droplog.ts')))
  }
  test('bridges with a msglog record the drop there too', () => {
    for (const p of ['telegram-grok', 'telegram-agy', 'telegram-codex']) {
      expect(read(`${p}/server.ts`)).toContain('record: (chat, entry) => { try { msglogAppend(MSGLOG_DIR, chat, entry) } catch {} },')
    }
  })
  test('codex passes the group reason through and ships droplog.ts', () => {
    const src = read('telegram-codex/server.ts')
    expect(src).toContain('why => { dropWhy = why },')
    expect(src).toContain("{ allowed: false, reason: dropWhy }")
    expect(JSON.parse(read('telegram-codex/package.json')).files).toContain('droplog.ts')
  })
  test('the generator owns droplog.ts', () => {
    expect(readFileSync(join(ROOT, 'generator/generate.ts'), 'utf8')).toContain("'droplog.ts', // DIVE-11011")
  })
  test('negative control: a reasonless drop goes red', () => {
    const src = read('telegram-grok/server.ts')
    expect(siblingWired(src.replace('if (!senderOk) return { allowed: false, reason: DROP_REASONS.groupSenderNotAllowed }', 'if (!senderOk) return { allowed: false }'))).toBe(false)
    expect(siblingWired(src.replace("if ('reason' in verdict && verdict.reason) noteDropped(ctx, verdict.reason)", ''))).toBe(false)
  })
})
