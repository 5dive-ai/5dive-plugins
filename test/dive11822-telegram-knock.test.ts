// DIVE-11822: someone new writes to an agent's own Telegram bot. The first
// message files ONE knock (the Team tab and the owner's card), a second message
// files none, and a request that could not be filed falls back to the code.
//
// server.ts long-polls Telegram on import, so each plugin's own stranger block
// is cut out of its source, transpiled and RUN here with its I/O stubbed: the
// argv, the persisted flag and the texts are the shipped wiring's, not a copy's.

import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ask from '../plugins/telegram/knockask.ts'
import { JOIN_LANGS } from '../plugins/telegram/groupjoin.ts'
import { createSudoGate, KNOCK_FILE_PROBE_ARGV } from '../plugins/telegram/seatpriv.ts'

const read = (p: string) => readFileSync(join(import.meta.dir, '..', 'plugins', p), 'utf8')
function cut(src: string, from: string, to: string): string {
  const a = src.indexOf(from), b = src.indexOf(to, a)
  if (a < 0 || b < 0) throw new Error(`marker gone: ${a < 0 ? from : to}`)
  return src.slice(a, b)
}
const AsyncFunction = (async () => {}).constructor as any
const js = (ts: string) => new Bun.Transpiler({ loader: 'ts' }).transformSync(ts)

const OWNER = '1234567890', STRANGER = 1234567891, CODE = 'a1b2c3'
const filed = (status: string, id: number | null = 7) => JSON.stringify({ ok: true, data: { id, status, carded: true, human: null } })
const refused = JSON.stringify({ ok: false, error: { class: 'conflict', message: 'cap 5' } })

type Opts = { allowFrom?: string[]; answer?: string; cli?: boolean; lite?: boolean; lang?: string }
function rig(plugin: 'telegram' | 'telegram-codex', o: Opts = {}) {
  let access: any = { dmPolicy: 'pairing', allowFrom: o.allowFrom ?? [OWNER], groups: {}, pending: { [CODE]: { senderId: String(STRANGER), replies: 1 } } }
  const said: string[] = [], runs: string[][] = []
  const from = { id: STRANGER, first_name: 'Anna', last_name: 'P', language_code: o.lang ?? 'en' }
  const ctx = { from, chat: { id: STRANGER, type: 'private' }, reply: async (t: string) => { said.push(t) } }
  const run = async (args: string[]) => { runs.push(args); return o.answer ?? filed('pending') }
  const env: Record<string, unknown> = {
    LITE: o.lite ?? false, liteLang: () => 'en', ASK_OWNER: { en: 'LITE' }, LITE_ASK_OWNER: { en: 'LITE' },
    answerStranger: ask.answerStranger, existsSync: () => o.cli ?? true, FIVEDIVE: '/usr/local/bin/5dive',
    loadAccess: () => structuredClone(access), saveAccess: (a: any) => { access = structuredClone(a) },
    process, ctx,
    // each plugin's own runner, at its own seam
    runKnockFile: run,
    sudo5diveTap: async (args: string[]) => ({ code: 0, stderr: '', stdout: await run(['5dive', ...args]) }),
    bot: { api: { sendMessage: async (_c: string, t: string) => { said.push(t) } } },
  }
  const src = read(`${plugin}/server.ts`)
  const body = plugin === 'telegram'
    ? js(cut(src, 'async function replyPair(', 'async function handleInbound(')) + '\nawait replyPair(ctx, verdict.pair)'
    : js(`async function block() {\n${cut(src, "if ('pair' in verdict && verdict.pair) {", '    return\n  }\n\n  if (LITE) {')}\n}`) + '\nawait block()'
  const fn = new AsyncFunction('verdict', ...Object.keys(env), body)
  const message = async (isResend = false) => {
    await fn({ allowed: false, pair: { code: CODE, chatId: String(STRANGER), isResend } }, ...Object.values(env))
    await new Promise(r => setTimeout(r, 5))
  }
  return { message, said, runs, pending: () => access.pending[CODE] }
}

for (const plugin of ['telegram', 'telegram-codex'] as const) {
  describe(`${plugin}: a new person's DM`, () => {
    test('the first message files exactly one knock and the person sees no code', async () => {
      const r = rig(plugin)
      await r.message()
      expect(r.runs).toEqual([['5dive', 'people', 'knock', 'file', '--channel=telegram', `--sender=${STRANGER}`, '--name=Anna P', '--json']])
      expect(r.said).toEqual([ask.OWNER_ASKED.en])
      expect(r.pending().asked).toBe(true)
    })

    // The rig injects these, so a missing import would pass every arm here.
    test('server.ts itself binds what the block uses', () => {
      const src = read(`${plugin}/server.ts`)
      expect(src).toMatch(/^import \{ answerStranger \} from '\.\/knockask\.ts'$/m)
      expect(src).toMatch(/^import \{[^}]*\bexistsSync\b[^}]*\} from '(node:)?fs'/m)
      expect(src).toContain(plugin === 'telegram' ? 'async function runKnockFile(' : 'function sudo5diveTap(')
    })

    test('a second message files nothing and says nothing', async () => {
      const r = rig(plugin)
      await r.message()
      await r.message(true)
      expect(r.runs).toHaveLength(1)
      expect(r.said).toHaveLength(1)
    })

    test('they are answered in their language', async () => {
      const r = rig(plugin, { lang: 'pt-br' })
      await r.message()
      expect(r.said).toEqual([ask.OWNER_ASKED.pt])
    })

    test.each([['refused by the cap', refused], ['no sudoers line', ''], ['not JSON', 'boom'], ['allowed but not in this bot', filed('allowed', null)]])(
      'not filed (%s): the code, and the reminder still carries it', async (_n, answer) => {
        const r = rig(plugin, { answer })
        await r.message()
        await r.message(true)
        expect(r.runs).toHaveLength(1)
        expect(r.said).toHaveLength(2)
        expect(r.said[0]).toContain('Pairing required')
        expect(r.said[1]).toContain('Still pending')
        for (const t of r.said) expect(t).toContain(CODE)
        expect(r.pending().asked).toBeUndefined()
      })

    test("the bot's first person still gets the code: they become the owner, not a guest", async () => {
      const r = rig(plugin, { allowFrom: [] })
      await r.message()
      expect(r.runs).toEqual([])
      expect(r.said[0]).toContain(CODE)
    })

    test('no 5dive CLI on the host: the code, nothing spawned', async () => {
      const r = rig(plugin, { cli: false })
      await r.message()
      expect(r.runs).toEqual([])
      expect(r.said[0]).toContain(CODE)
    })

    test('the owner said No before: no code, no new request', async () => {
      const r = rig(plugin, { answer: filed('denied') })
      await r.message()
      expect(r.said).toEqual([ask.OWNER_SAID_NO.en])
    })

    test('a lite bot is unchanged', async () => {
      const r = rig(plugin, { lite: true })
      await r.message()
      expect(r.runs).toEqual([])
      expect(r.said).toEqual(['LITE'])
    })
  })
}

describe('the shared half', () => {
  test('knockask.ts is the same file in both plugins and ships with codex', () => {
    expect(read('telegram-codex/knockask.ts')).toBe(read('telegram/knockask.ts'))
    expect(JSON.parse(read('telegram-codex/package.json')).files).toContain('knockask.ts')
  })

  test('every app language has both lines, with no code or command in them', () => {
    for (const l of JOIN_LANGS) for (const t of [ask.OWNER_ASKED[l], ask.OWNER_SAID_NO[l]]) {
      expect(t.length).toBeGreaterThan(5)
      expect(t).not.toMatch(/5dive|\/|code/i)
    }
  })

  test('argv: control characters go, the name is cut at 80, a non-user id is refused', () => {
    expect(ask.tgKnockArgs('1234567891', 'A\nB\u0000')).toContain('--name=AB')
    expect(ask.tgKnockArgs('1234567891', '😀'.repeat(90))).toContain(`--name=${'😀'.repeat(80)}`)
    expect(ask.tgKnockArgs('1234567891', ' ')!.some(a => a.startsWith('--name'))).toBe(false)
    expect(ask.tgKnockArgs('-1001234567890', 'x')).toBeNull()
  })

  test('a standard Claude seat asks for its line once, then files through sudo', async () => {
    const calls: string[][] = []
    const gate = createSudoGate({
      execFile: async (_f, a) => { calls.push(a); return { stdout: '', stderr: '' } },
      sudoBin: 'sudo', fiveBin: '5dive', seat: async () => 'no', mayProbe: async () => true,
    })
    const argv = ask.tgKnockArgs('1234567891', 'Anna')!
    await gate.run(argv)
    expect(calls).toEqual([KNOCK_FILE_PROBE_ARGV, ['-n', ...argv]])
  })
})
