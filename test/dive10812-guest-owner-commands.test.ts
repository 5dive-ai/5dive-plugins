// DIVE-10812 (report 3736): a guest paired on a customer's assistant bot could
// /stop, /clear and /restart the agent, because the lite handlers and the full
// profile's 'paired' scope checked allowFrom only, and allowFrom is everyone the
// bot answers (owner + guests). Now an owner-only command or tap from a guest
// gets one line and runs nothing.
//
// Fixture: owner + guest on ONE bot (a one-person fixture cannot tell "owner"
// from "everyone"). ownercmd.ts is pure and imported; server.ts long-polls on
// import, so its wiring is read as text: each refusal must come BEFORE the
// tmux send-keys / _self_restart it guards.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ownerOnlyRefusal,
  ownerOnlyTapCommand,
  OWNER_ONLY_COMMANDS,
  OWNER_ONLY_TEXT,
} from '../plugins/telegram/ownercmd'
import { LITE_COMMANDS } from '../plugins/telegram/hooks/lib/lite'

const SERVER = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram', 'server.ts'), 'utf8')

const OWNER = '111111111'
const GUEST = '222222222'
const withRecord = { allowFrom: [OWNER, GUEST], owners: [OWNER] }
// No owners record yet: the first paired user is the owner (accessreq.ts ownerIds).
const noRecord = { allowFrom: [OWNER, GUEST] }
const solo = { allowFrom: [OWNER] }

describe('owner-only commands: owner + guest on one bot', () => {
  for (const cmd of ['stop', 'clear', 'restart']) {
    test(`guest /${cmd} is refused in both languages, with and without an owners record`, () => {
      expect(ownerOnlyRefusal(withRecord, GUEST, cmd, 'en')).toBe('Only the owner can do that.')
      expect(ownerOnlyRefusal(withRecord, GUEST, cmd, 'ru')).toBe('Это может сделать только владелец.')
      expect(ownerOnlyRefusal(noRecord, GUEST, cmd, 'en')).toBe(OWNER_ONLY_TEXT.en)
    })
    test(`owner /${cmd} still runs`, () => {
      expect(ownerOnlyRefusal(withRecord, OWNER, cmd, 'en')).toBeNull()
      expect(ownerOnlyRefusal(noRecord, OWNER, cmd, 'en')).toBeNull()
      expect(ownerOnlyRefusal(solo, OWNER, cmd, 'ru')).toBeNull()
    })
  }

  test('a second owner in the record runs them too', () => {
    expect(ownerOnlyRefusal({ allowFrom: [OWNER, GUEST], owners: [OWNER, GUEST] }, GUEST, 'restart', 'en')).toBeNull()
  })

  test('an unnamed sender is refused', () => {
    expect(ownerOnlyRefusal(withRecord, undefined, 'stop', 'en')).not.toBeNull()
    expect(ownerOnlyRefusal(withRecord, '', 'stop', 'en')).not.toBeNull()
  })

  test('the reading commands stay open to a guest', () => {
    for (const cmd of ['start', 'help', 'usage', 'status', 'account', 'context', 'model']) {
      expect(ownerOnlyRefusal(withRecord, GUEST, cmd, 'en')).toBeNull()
    }
  })

  test('exactly stop, clear and restart are owner-only, and each is a lite command', () => {
    expect([...OWNER_ONLY_COMMANDS].sort()).toEqual(['clear', 'restart', 'stop'])
    for (const c of OWNER_ONLY_COMMANDS) expect(LITE_COMMANDS as readonly string[]).toContain(c)
  })

  test('the Clear now, Remember & clear and Restart buttons map to owner-only commands', () => {
    expect(ownerOnlyTapCommand('ho:clear')).toBe('clear')
    expect(ownerOnlyTapCommand('ho:now')).toBe('clear')
    expect(ownerOnlyTapCommand('ho:restart')).toBe('restart')
    expect(ownerOnlyTapCommand('ho:skip')).toBeUndefined()
    expect(ownerOnlyTapCommand('constructor')).toBeUndefined()
    expect(ownerOnlyRefusal(withRecord, GUEST, ownerOnlyTapCommand('ho:restart')!, 'en')).toBe(OWNER_ONLY_TEXT.en)
    expect(ownerOnlyRefusal(withRecord, OWNER, ownerOnlyTapCommand('ho:now')!, 'en')).toBeNull()
  })
})

describe('server.ts asks before it acts', () => {
  const before = (guard: string, action: string, from: number) => {
    const g = SERVER.indexOf(guard, from)
    const a = SERVER.indexOf(action, from)
    expect(g).toBeGreaterThan(-1)
    expect(a).toBeGreaterThan(-1)
    expect(g).toBeLessThan(a)
  }

  test('lite: the refusal precedes the C-c/clear send-keys and the _self_restart', () => {
    const fn = SERVER.indexOf('async function liteCommand(')
    expect(fn).toBeGreaterThan(-1)
    const guard = "const refusal = ownerOnlyRefusal(loadAccess(), ctx.from ? String(ctx.from.id) : undefined, cmd, lang)"
    before(guard, "if (cmd === 'stop' || cmd === 'clear') {", fn)
    before(guard, "if (cmd === 'restart') {", fn)
    expect(SERVER.slice(SERVER.indexOf(guard, fn)).slice(0, 200)).toContain('if (refusal) {\n    await ctx.reply(refusal)\n    return\n  }')
  })

  test('full profile: every registry command is asked before its handler runs', () => {
    const loop = SERVER.indexOf('for (const def of COMMAND_REGISTRY) {')
    expect(loop).toBeGreaterThan(-1)
    const guard = 'const ownerRefusal = ownerOnlyRefusal(gate.access, gate.senderId, def.name, liteLang(ctx.from?.language_code))'
    before(guard, 'await handler(ctx, gate)', loop)
  })

  test('taps: the ho: refusal precedes the Clear now, Remember & clear and Restart handlers', () => {
    const cb = SERVER.indexOf("bot.on('callback_query:data'")
    const guard = 'const hoRefusal = hoCmd ? ownerOnlyRefusal(access, senderId, hoCmd, liteLang(ctx.from.language_code)) : null'
    before(guard, "if (data === 'ho:clear' && !liteHo) {", cb)
    before(guard, "if (data === 'ho:now') {", cb)
    before(guard, "if (data === 'ho:restart') {", cb)
  })
})
