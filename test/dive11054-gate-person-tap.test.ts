// DIVE-11054 (report 4064): a gate the CLI routed to a named person (`task need
// --owner=B`) reached B through the filing seat's bot, where B is a guest
// (allowFrom, not owners). B's Approve tap got "Only the owner can do that.":
// DIVE-10812's router guard refused every non-owner on tna:/gans: before the
// handler read the row. Now the router lets tna:/gans: through and the handler
// asks gateAnswerRefusal on the live row: an owner, or the person whose
// Telegram id is the row's human_owner in `human ls`. Every other guest is
// still refused. The typed answers (reply to the alert, a bare "DIVE-N
// approved") ask the same mayAnswerGate, so the tap and the typed paths agree.
//
// ownercmd.ts is pure and imported; each server.ts long-polls on import, so
// its wiring is read as text.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as claude from '../plugins/telegram/ownercmd'
import * as codex from '../plugins/telegram-codex/ownercmd'
import * as grok from '../plugins/telegram-grok/ownercmd'
import * as agy from '../plugins/telegram-agy/ownercmd'

const ROOT = join(import.meta.dir, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const OWNER = '111111111'
const B = '222222222' // the person the gate was sent to, a guest of this bot
const OTHER = '333333333' // another guest
const STRANGER = '444444444' // not paired at all
const access = { allowFrom: [OWNER, B, OTHER], owners: [OWNER] }
const humans = [
  { id: 'alice', display_name: 'Alice', telegram_id: OWNER },
  { id: 'bob', display_name: 'Bob', telegram_id: B },
  { id: 'carol', display_name: 'Carol', telegram_id: OTHER },
  { id: 'dan', display_name: 'Dan', telegram_id: STRANGER },
]
const gateForBob = { id: 12, ident: 'DIVE-12', need_type: 'approval', human_owner: 'bob' }
const list = async () => humans
const TNA = 'tna:12:approved'
const GANS = 'gans:12:0:abc123'

/** The whole tap decision, as the router plus the handler make it. */
async function tapRefused(mod: typeof claude, sender: string, task: unknown, data: string, ls = list): Promise<boolean> {
  const atRouter = mod.ownerOnlyTapRefusal(access, sender, data, 'en')
  if (atRouter) return true
  if (!mod.isGateAnswerTap(data)) return false
  return (await mod.gateAnswerRefusal(access, sender, task, ls, 'en')) !== null
}

for (const [name, mod] of [['telegram', claude], ['telegram-codex', codex], ['telegram-grok', grok], ['telegram-agy', agy]] as const) {
  describe(`${name}: a gate's tap, owner + its person + another guest on one bot`, () => {
    for (const data of [TNA, GANS]) {
      test(`${data}: the guest the gate was sent to may answer it`, async () => {
        expect(await tapRefused(mod, B, gateForBob, data)).toBe(false)
      })
      test(`${data}: another guest is refused`, async () => {
        expect(await tapRefused(mod, OTHER, gateForBob, data)).toBe(true)
        expect(await mod.gateAnswerRefusal(access, OTHER, gateForBob, list, 'ru')).toBe(mod.OWNER_ONLY_TEXT.ru)
      })
      test(`${data}: the owner may answer it`, async () => {
        expect(await tapRefused(mod, OWNER, gateForBob, data)).toBe(false)
      })
    }

    test('a row that names nobody is the owner\'s alone', async () => {
      const unrouted = { ...gateForBob, human_owner: null }
      expect(await tapRefused(mod, B, unrouted, TNA)).toBe(true)
      expect(await tapRefused(mod, OWNER, unrouted, TNA)).toBe(false)
      expect(await tapRefused(mod, B, undefined, TNA)).toBe(true)
    })

    test('fails closed: no list, a failed list, a person with no Telegram id, an unnamed sender', async () => {
      expect(await tapRefused(mod, B, gateForBob, TNA, async () => { throw new Error('cli down') })).toBe(true)
      expect(await tapRefused(mod, B, gateForBob, TNA, async () => undefined)).toBe(true)
      expect(await tapRefused(mod, B, gateForBob, TNA, async () => [{ id: 'bob' }])).toBe(true)
      expect(await mod.mayAnswerGate(access, undefined, gateForBob, list)).toBe(false)
    })

    test('the person must still be paired with this bot (allowFrom)', async () => {
      expect(await mod.mayAnswerGate(access, STRANGER, { ...gateForBob, human_owner: 'dan' }, list)).toBe(false)
    })

    test('an owner never costs a `human ls` read', async () => {
      let calls = 0
      expect(await mod.mayAnswerGate(access, OWNER, gateForBob, async () => { calls++; return humans })).toBe(true)
      expect(calls).toBe(0)
    })

    test('gatePersonTelegramId reads the row\'s human_owner, tolerating a telegram: prefix', () => {
      expect(mod.gatePersonTelegramId(gateForBob, humans)).toBe(B)
      expect(mod.gatePersonTelegramId(gateForBob, [{ id: 'bob', telegram_id: `telegram:${B}` }])).toBe(B)
      expect(mod.gatePersonTelegramId(gateForBob, [{ id: 'bob', telegram_id: 'junk' }])).toBeUndefined()
      expect(mod.gatePersonTelegramId({ human_owner: 'zed' }, humans)).toBeUndefined()
      expect(mod.gatePersonTelegramId(gateForBob, null)).toBeUndefined()
    })

    test('every other owner-only tap is still refused to a guest, the gate\'s person included', () => {
      for (const data of ['gclear:12', 'gclearall', 'gresend:12', 'tdone:12', 'perm:allow:abcde', 'ho:restart']) {
        expect([data, mod.ownerOnlyTapRefusal(access, B, data, 'en')]).toEqual([data, mod.OWNER_ONLY_TEXT.en])
      }
    })
  })
}

// --- wiring: each handler asks gateAnswerRefusal on the row it read, before it acts.
function after(src: string, anchor: string, len = 1800): string {
  const a = src.indexOf(anchor)
  if (a < 0) throw new Error(`anchor not found: ${anchor}`)
  return src.slice(a, a + len)
}
function asksBefore(block: string, show: string, act: string) {
  const s = block.indexOf(show)
  const g = block.indexOf('gateAnswerRefusal(')
  const a = block.indexOf(act)
  expect(s).toBeGreaterThan(-1)
  expect(g).toBeGreaterThan(s)
  expect(a).toBeGreaterThan(g)
  // a refusal returns: nothing after it runs
  expect(block.slice(g, a)).toMatch(/if \((gateRefusal|refusal)\) \{[\s\S]*?return( true)?\n/)
}

describe('wiring: every tna:/gans: handler asks the row before it answers', () => {
  test('telegram: tna: and gans:', () => {
    const src = read('plugins/telegram/server.ts')
    asksBefore(after(src, 'const tnaM = TNA_RE.exec(data)'), "'task', 'show', taskId]", 'resolveTnaAnswer(')
    asksBefore(after(src, 'const gansM = GANS_RE.exec(data)'), "'task', 'show', taskId]", 'resolveCardTap(')
  })
  test('telegram-codex: tna: (server.ts) and gans: (owner-taps.ts)', () => {
    asksBefore(after(read('plugins/telegram-codex/server.ts'), 'const tnaM = TNA_RE.exec(data)'), "'task', 'show', taskId, '--json']", 'resolveTnaAnswer(')
    asksBefore(after(read('plugins/telegram-codex/owner-taps.ts'), 'const gansM = GANS_RE.exec(data)'), "'task', 'show', taskId, '--json']", 'resolveCardTap(')
  })
  for (const b of ['grok', 'agy']) {
    test(`telegram-${b}: tna:`, () => {
      const src = read(`plugins/telegram-${b}/server.ts`)
      asksBefore(after(src, 'const tnaM = TNA_RE.exec(data)'), "'task', 'show', taskId, '--json']", 'resolveTnaAnswer(')
      // grok/agy route no gans: (no /task card buttons); if one is added it must ask too.
      if (src.includes('GANS_RE.exec(data)')) asksBefore(after(src, 'GANS_RE.exec(data)'), "'task', 'show'", 'resolveCardTap(')
    })
  }
})

describe('wiring: the typed answers ask the same rule as the tap (telegram)', () => {
  const src = read('plugins/telegram/server.ts')
  test('a bare "DIVE-N approved": mayAnswerGate on the row before resolveGateReply', () => {
    const block = after(src, 'const gateReply = LITE ? null : parseGateReply(text)', 1500)
    const ask = block.indexOf('await mayAnswerGate(access, String(from.id), gate, listGateHumans)')
    expect(ask).toBeGreaterThan(block.indexOf("'task', 'show', gateReply.ident]"))
    expect(ask).toBeLessThan(block.indexOf('resolveGateReply('))
  })
  test('a reply to the alert: an owner, or mayAnswerGate on that row', () => {
    const block = after(src, 'let alertIdent = LITE ? null : gateAlertIdent(', 800)
    expect(block).toContain("if (alertIdent && !isOwner(access, String(from.id))) {")
    expect(block).toContain('if (!(await mayAnswerGate(access, String(from.id), alertTask, listGateHumans))) alertIdent = null')
  })
  test('"approve all" / "approve DIVE-N" (recommendations) stay the owner\'s', () => {
    const fn = after(src, 'async function handleGateClearReply(', 800)
    expect(fn).toContain('if (!ownerMayAct(loadAccess(), senderId)) return null')
  })
})
