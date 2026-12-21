// DIVE-11151: the owner's ChatGPT writes to an agent through the 5dive
// connector; the agent answers in the app chat (the assistant reads it there)
// and a short "via ChatGPT" copy of the pair reaches the owner's Telegram.
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  MIRROR_WINDOW_MS,
  connectorSender,
  makeConnectorMirror,
  mirrorText,
  telegramTarget,
  type TelegramTarget,
} from '../plugins/dashboard/connectormirror.ts'

const TOKEN = '123456:test-token_x'
const OWNER = '700001'
const GUEST = '700002'

function tgDir(o: { env?: string; allow?: string[]; last?: object } = {}): string {
  const d = mkdtempSync(join(tmpdir(), 'dive11151-'))
  if (o.env !== undefined) writeFileSync(join(d, '.env'), o.env)
  if (o.allow) writeFileSync(join(d, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: o.allow, groups: {} }))
  if (o.last) writeFileSync(join(d, 'last-human-chat.json'), JSON.stringify(o.last))
  return d
}

function rig(target: TelegramTarget | null = { token: TOKEN, chat: OWNER }) {
  const sent: Array<{ t: TelegramTarget; text: string }> = []
  let clock = 1_000_000
  const m = makeConnectorMirror({
    agent: 'olivia',
    target: () => target,
    send: async (t, text) => { sent.push({ t, text }); return true },
    now: () => clock,
  })
  return { m, sent, tick: (ms: number) => { clock += ms } }
}

describe('connectorSender', () => {
  test('reads the name the API puts on a connector message (inboxSender)', () => {
    expect(connectorSender('ChatGPT (via connector)')).toBe('ChatGPT')
    expect(connectorSender('Claude (via connector)')).toBe('Claude')
  })
  test('the owner, a member, or anything else is not the connector (negative control)', () => {
    expect(connectorSender('dashboard')).toBe(null)
    expect(connectorSender('Anna')).toBe(null)
    expect(connectorSender(undefined)).toBe(null)
    expect(connectorSender('ChatGPT')).toBe(null)
  })
})

describe('the mirror', () => {
  test("ChatGPT's message and the agent's answer reach Telegram as one labelled pair", async () => {
    const { m, sent } = rig()
    m.inbound('42', 'ChatGPT (via connector)', 'Ask Mark if the decision changes scope.')
    expect(await m.replied('42', 'It does not: scope stays as filed.')).toBe('sent')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.t.chat).toBe(OWNER)
    expect(sent[0]!.text).toContain('via ChatGPT')
    expect(sent[0]!.text).toContain('ChatGPT: Ask Mark if the decision changes scope.')
    expect(sent[0]!.text).toContain('olivia: It does not: scope stays as filed.')
  })
  test("a second answer in the same exchange goes too, without repeating ChatGPT's message", async () => {
    const { m, sent } = rig()
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    await m.replied('42', 'On it.')
    await m.replied('42', 'Done: all green.')
    expect(sent).toHaveLength(2)
    expect(sent[1]!.text).not.toContain('ChatGPT: Status?')
    expect(sent[1]!.text).toContain('olivia: Done: all green.')
  })
  test("the owner's own app-chat message is never copied to Telegram (negative control)", async () => {
    const { m, sent } = rig()
    m.inbound('42', 'dashboard', 'hi')
    expect(await m.replied('42', 'hello')).toBe('none')
    expect(sent).toHaveLength(0)
  })
  test('the owner writing after ChatGPT closes the copy: his own thread stays in the app', async () => {
    const { m, sent } = rig()
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    m.inbound('42', 'dashboard', 'I will take it from here')
    expect(await m.replied('42', 'Sure.')).toBe('none')
    expect(sent).toHaveLength(0)
  })
  test('another chat is not copied', async () => {
    const { m, sent } = rig()
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    expect(await m.replied('43', 'Other thread')).toBe('none')
    expect(sent).toHaveLength(0)
  })
  test('an answer long after the message is not copied', async () => {
    const { m, sent, tick } = rig()
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    tick(MIRROR_WINDOW_MS + 1)
    expect(await m.replied('42', 'Late')).toBe('none')
    expect(sent).toHaveLength(0)
  })
  test('no Telegram on this agent: nothing is sent, the app chat is unchanged', async () => {
    const { m, sent } = rig(null)
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    expect(await m.replied('42', 'Fine')).toBe('no-telegram')
    expect(sent).toHaveLength(0)
  })
  test('a Telegram failure is reported, never thrown (the reply already went)', async () => {
    const m = makeConnectorMirror({
      agent: 'olivia',
      target: () => ({ token: TOKEN, chat: OWNER }),
      send: async () => { throw new Error('network down') },
    })
    m.inbound('42', 'ChatGPT (via connector)', 'Status?')
    expect(await m.replied('42', 'Fine')).toBe('failed')
  })
  test('a long answer is clipped to fit one Telegram message', () => {
    const t = mirrorText({ sender: 'ChatGPT', agent: 'olivia', ask: 'q'.repeat(5000), answer: 'a'.repeat(9000) })
    expect(t.length).toBeLessThan(4096)
  })
})

describe('telegramTarget', () => {
  test("the owner's DM from last-human-chat.json, when it is on the allowlist", () => {
    const d = tgDir({ env: `TELEGRAM_BOT_TOKEN=${TOKEN}\n`, allow: [GUEST, OWNER], last: { chatId: OWNER, messageThreadId: null } })
    expect(telegramTarget(d)).toEqual({ token: TOKEN, chat: OWNER })
  })
  test('a group or a chat off the allowlist is never the target: the first allowFrom entry is', () => {
    const group = tgDir({ env: `TELEGRAM_BOT_TOKEN=${TOKEN}\n`, allow: [OWNER], last: { chatId: '-100123', messageThreadId: 7 } })
    expect(telegramTarget(group)).toEqual({ token: TOKEN, chat: OWNER })
    const stranger = tgDir({ env: `TELEGRAM_BOT_TOKEN=${TOKEN}\n`, allow: [OWNER], last: { chatId: '999', messageThreadId: null } })
    expect(telegramTarget(stranger)).toEqual({ token: TOKEN, chat: OWNER })
  })
  test('no token or nobody paired: no target', () => {
    expect(telegramTarget(tgDir({ allow: [OWNER] }))).toBe(null)
    expect(telegramTarget(tgDir({ env: `TELEGRAM_BOT_TOKEN=${TOKEN}\n`, allow: [] }))).toBe(null)
    expect(telegramTarget(tgDir({ env: `TELEGRAM_BOT_TOKEN=${TOKEN}\n` }))).toBe(null)
  })
})

describe('server.ts wiring', () => {
  const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'dashboard', 'server.ts'), 'utf8')
  test('every inbound, on every runtime, passes through the mirror before it is delivered', () => {
    const body = src.slice(src.indexOf('async function deliverInbound('), src.indexOf('if (!DISPATCHER_ADAPTER)', src.indexOf('async function deliverInbound(')))
    expect(body).toContain('connectorMirror.inbound(')
  })
  test('a clear reply is mirrored after it posted, without waiting on Telegram', () => {
    const at = src.indexOf('void connectorMirror.replied(chatId, rawText)')
    expect(at).toBeGreaterThan(src.indexOf('res = await postReply(chatId, text, sent'))
    expect(at).toBeGreaterThan(src.indexOf("const sentLine = `sent encrypted"))
  })
  test('the agent is told who "(via connector)" is and not to send it on Telegram itself', () => {
    expect(src).toContain('"(via connector)"')
    expect(src).toContain('a copy of the exchange goes to the owner\\\'s Telegram by itself')
  })
})
