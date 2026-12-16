// DIVE-10806: Antigravity (and its generator base, Grok) get Telegram's
// `recent_messages` and `access_request` tools, as Claude and Codex have them.
// server.ts long-polls Telegram on import, so the wiring is read as source and
// the behaviour is driven through the modules it calls (the generated agy copies).

import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendMessage, formatRecent, mostRecentChatId, readMessages } from '../plugins/telegram-agy/msglog.ts'
import {
  proposeAccess, routeAccessTap, handleUsersShared, type AccessDeps, type TapCtx, type PrivResult,
} from '../plugins/telegram-agy/access-taps.ts'
import type { AccessLike } from '../plugins/telegram-agy/accessreq.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const read = (p: string) => readFileSync(join(PLUGINS, p), 'utf8')
const OWNER = 111
const GUEST = 222

function rig(opts: { access?: AccessLike; sudo?: () => PrivResult } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dive10806-'))
  let access: AccessLike = opts.access ?? { allowFrom: [String(OWNER)], pending: {} }
  const sudoCalls: string[][] = []
  const notes: string[] = []
  const deps: AccessDeps = {
    loadAccess: () => JSON.parse(JSON.stringify(access)),
    saveAccess: a => { access = JSON.parse(JSON.stringify(a)) },
    accessReqFile: join(dir, 'access-requests.json'),
    sudo: async args => { sudoCalls.push(args); return opts.sudo ? opts.sudo() : { code: 0, stdout: '', stderr: '' } },
    notifyAgent: (_c, _f, content) => { notes.push(content) },
    log: () => {},
  }
  const sent: { chat: string; text: string; extra: any }[] = []
  const io = {
    ...deps,
    fixed: () => null,
    sendMessage: async (chat: string, text: string, extra?: any) => { sent.push({ chat, text, extra }) },
    getChat: async () => ({ type: 'private', first_name: 'Masha', username: 'masha' }),
  }
  return { deps, io, sent, sudoCalls, notes, access: () => access }
}

function tap(data: string, fromId = OWNER) {
  const seen = { answers: [] as (string | undefined)[], edits: [] as string[], dropped: 0 }
  const t: TapCtx = {
    data,
    from: { id: fromId, username: 'u' },
    chatId: String(fromId),
    answer: async text => { seen.answers.push(text) },
    edit: async text => { seen.edits.push(text); return true },
    dropButtons: async () => { seen.dropped++ },
  }
  return { t, seen }
}

/** The tool names inside the ListTools handler of a server.ts. */
function listedTools(src: string): string[] {
  const start = src.indexOf('mcp.setRequestHandler(ListToolsRequestSchema')
  const end = src.indexOf('mcp.setRequestHandler(CallToolRequestSchema', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  return [...src.slice(start, end).matchAll(/^ {6}name: '([a-z_]+)'/gm)].map(m => m[1]!)
}

describe('DIVE-10806: the tools are listed and handled', () => {
  for (const plugin of ['telegram-agy', 'telegram-grok']) {
    test(`${plugin}'s ListTools names recent_messages and access_request, and both have a case`, () => {
      const src = read(`${plugin}/server.ts`)
      const tools = listedTools(src)
      expect(tools).toContain('reply')
      expect(tools).toContain('recent_messages')
      expect(tools).toContain('access_request')
      expect(src).toContain("case 'recent_messages': {")
      expect(src).toContain("case 'access_request': {")
    })
  }

  test('inbound is logged before it is queued, and a reply is logged after it is sent', () => {
    const src = read('telegram-agy/server.ts')
    const ingest = src.indexOf('async function ingest(')
    const logIn = src.indexOf("logMessage(String(chat.id), 'in'", ingest)
    const enq = src.indexOf('enqueueInbound({', ingest)
    expect(logIn).toBeGreaterThan(ingest)
    expect(logIn).toBeLessThan(enq)
    const reply = src.indexOf("case 'reply': {")
    const stamp = src.indexOf('writeFileSync(LAST_REPLY_FILE', reply)
    const logOut = src.indexOf("logMessage(chat_id, 'out'", reply)
    expect(logOut).toBeGreaterThan(stamp)
    expect(logOut).toBeLessThan(src.indexOf("case 'edit_message':", reply))
  })

  test('an acc: tap is answered by access-taps before any tap that reaches the agent', () => {
    const src = read('telegram-agy/server.ts')
    const router = src.indexOf("bot.on('callback_query:data'")
    const gate = src.indexOf("'Not authorized.'", router)
    const acc = src.indexOf('await routeAccessTap(', router)
    const yn = src.indexOf('const ynM = ', router)
    expect(gate).toBeGreaterThan(router)
    expect(acc).toBeGreaterThan(gate)
    expect(acc).toBeLessThan(yn)
    expect(src).toContain("bot.on('message:users_shared'")
  })
})

describe('DIVE-10806: byte copies', () => {
  test('msglog.ts and accessreq.ts are telegram-codex\'s, and agy carries the base\'s three files unchanged', () => {
    for (const f of ['msglog.ts', 'accessreq.ts']) {
      expect(read(`telegram-grok/${f}`)).toBe(read(`telegram-codex/${f}`))
    }
    for (const f of ['msglog.ts', 'accessreq.ts', 'access-taps.ts']) {
      expect(read(`telegram-agy/${f}`)).toBe(read(`telegram-grok/${f}`))
    }
  })
})

describe('DIVE-10806: recent_messages', () => {
  test('a restarted bridge reads back what came in and what it said, newest chat by default', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dive10806-log-'))
    appendMessage(dir, '111', { ts: '2026-12-16T10:00:00.000Z', dir: 'in', user: 'owner', text: 'book the 3pm' })
    appendMessage(dir, '111', { ts: '2026-12-16T10:00:05.000Z', dir: 'out', user: 'neon', text: 'on it' })
    appendMessage(dir, '-1009', { ts: '2026-12-16T09:00:00.000Z', dir: 'in', user: 'x', text: 'older group' })
    expect(mostRecentChatId(dir)).toBe('111')
    const out = formatRecent(readMessages(dir, '111'), 20)
    expect(out).toContain('owner: book the 3pm')
    expect(out).toContain('→ neon: on it')
  })
})

describe('DIVE-10806: access_request', () => {
  test('it only proposes; the owner\'s Allow adds the person, lifts the bot lock and tells the agent', async () => {
    const r = rig()
    const said = await proposeAccess({ who: '333' }, r.io)
    expect(said).toContain('Sent your owner a request')
    expect(r.access().allowFrom).toEqual([String(OWNER)])
    expect(r.sent[0]!.chat).toBe(String(OWNER))
    expect(r.sent[0]!.text).toContain('Masha')
    const allow = r.sent[0]!.extra.reply_markup.inline_keyboard[0][0].callback_data as string
    expect(allow).toMatch(/^acc:[0-9a-f]{12}:y$/)
    const { t, seen } = tap(allow)
    expect(await routeAccessTap(t, r.deps)).toBe(true)
    expect(r.access().allowFrom).toEqual([String(OWNER), '333'])
    expect(r.sudoCalls[0]).toEqual(['agent', '_telegram_open'])
    expect(seen.edits[0]).toContain('Masha')
    expect(r.notes[0]).toContain('[access]')
    // A second tap finds nothing to apply.
    await routeAccessTap(tap(allow).t, r.deps)
    expect(r.access().allowFrom).toEqual([String(OWNER), '333'])
    expect(r.notes.length).toBe(1)
  })

  test('No changes nothing, and a guest\'s tap on the owner\'s button changes nothing', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER), String(GUEST)], owners: [String(OWNER)], pending: {} } })
    await proposeAccess({ who: '333' }, r.io)
    const [allow, no] = r.sent[0]!.extra.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data as string)
    const guest = tap(allow, GUEST)
    expect(await routeAccessTap(guest.t, r.deps)).toBe(true)
    expect(guest.seen.answers[0]).toBe('Only the owner can decide this.')
    expect(r.access().allowFrom).not.toContain('333')
    const owner = tap(no)
    await routeAccessTap(owner.t, r.deps)
    expect(owner.seen.edits[0]).toBe('OK, nothing changed.')
    expect(r.access().allowFrom).not.toContain('333')
    expect(r.notes[0]).toContain('tapped No')
  })

  test('the owners record decides, not the first paired user', async () => {
    const r = rig({ access: { allowFrom: [String(GUEST), String(OWNER)], owners: [String(OWNER)], pending: {} } })
    await proposeAccess({ who: '333' }, r.io)
    expect(r.sent.map(s => s.chat)).toEqual([String(OWNER)])
  })

  test('a remove with no name lists the guests; the owner picks one', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER), String(GUEST)], pending: {} } })
    await proposeAccess({ action: 'remove' }, r.io)
    const rows = r.sent[0]!.extra.reply_markup.inline_keyboard
    expect(rows.length).toBe(2)
    const { t } = tap(rows[0][0].callback_data)
    await routeAccessTap(t, r.deps)
    expect(r.access().allowFrom).toEqual([String(OWNER)])
    expect(r.notes[0]).toContain('Remove')
  })

  test('on a static or shared-bot bridge it refuses before sending anything', async () => {
    const r = rig()
    await expect(proposeAccess({ who: '333' }, {
      ...r.io, fixed: () => 'access is static on this box, so it cannot change from chat',
    })).rejects.toThrow('static')
    expect(r.sent.length).toBe(0)
  })

  test('the pick-a-person keyboard: the owner\'s shared user is added; a guest\'s share is ignored', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER), String(GUEST)], owners: [String(OWNER)], pending: {} } })
    await proposeAccess({}, r.io)
    const requestId = r.sent[0]!.extra.reply_markup.keyboard[0][0].request_users.request_id as number
    const replies: string[] = []
    const users = [{ user_id: 444, first_name: 'Ivan' }]
    expect(await handleUsersShared({ chatType: 'private', chatId: String(GUEST), from: { id: GUEST }, requestId, users },
      async text => { replies.push(text) }, r.deps)).toBe(false)
    expect(r.access().allowFrom).not.toContain('444')
    expect(await handleUsersShared({ chatType: 'private', chatId: String(OWNER), from: { id: OWNER }, requestId, users },
      async text => { replies.push(text) }, r.deps)).toBe(true)
    expect(r.access().allowFrom).toContain('444')
    expect(replies[0]).toContain('Ivan')
  })

  test('a tap that is not acc: is left to the router; a malformed acc: is answered, never passed on', async () => {
    const r = rig()
    for (const data of ['yn:yes', 'opt:1', 'tna:5:approved']) {
      expect(await routeAccessTap(tap(data).t, r.deps)).toBe(false)
    }
    const bad = tap('acc:zz:y')
    expect(await routeAccessTap(bad.t, r.deps)).toBe(true)
    expect(bad.seen.answers[0]).toContain('expired')
  })
})

describe('DIVE-10806: an access save keeps the owners record', () => {
  test('normalizeAccess keeps owners and other keys it does not model', () => {
    const src = read('telegram-agy/server.ts')
    const start = src.indexOf('function normalizeAccess(raw: unknown)')
    const end = src.indexOf('\n}\n', start) + 3
    const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(src.slice(start, end) + '\nexport { normalizeAccess }')
    const body = js.replace(/export \{[^}]*\};?/, '')
    const normalizeAccess = new Function(`${body}; return normalizeAccess`)() as (raw: unknown) => any
    const a = normalizeAccess({ allowFrom: ['2', '1'], owners: ['1'], ownersSeed: 3, groupReply: 'all', dmPolicy: 'bogus' })
    expect(a.owners).toEqual(['1'])
    expect(a.ownersSeed).toBe(3)
    expect(a.groupReply).toBe('all')
    expect(a.dmPolicy).toBe('allowlist')
    expect(a.pending).toEqual({})
  })
})
