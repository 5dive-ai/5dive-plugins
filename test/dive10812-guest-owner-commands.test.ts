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
//
// Iteration 2 (quinn): the full profile's /update and /resume also reach
// _self_restart, and /login, /model, /effort, /goal, /checkpoint act on the
// same session. FULL_OWNER_ONLY_COMMANDS is the full profile's list; every
// registry command is classified (owner-only or open), and every handler
// that restarts, types into the pane or switches model/account is owner-only.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ownerOnlyRefusal,
  ownerOnlyTapCommand,
  OWNER_ONLY_COMMANDS,
  FULL_OWNER_ONLY_COMMANDS,
  OWNER_ONLY_TEXT,
} from '../plugins/telegram/ownercmd'
import { LITE_COMMANDS } from '../plugins/telegram/hooks/lib/lite'
import { COMMAND_REGISTRY } from '../plugins/telegram/commands'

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

  test('lite: the reading commands stay open to a guest', () => {
    for (const cmd of ['start', 'help', 'usage', 'status', 'account']) {
      expect(ownerOnlyRefusal(withRecord, GUEST, cmd, 'en')).toBeNull()
    }
  })

  test('lite: exactly stop, clear and restart are owner-only, and each is a lite command', () => {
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

// Full profile: what each registry command does to the session decides it.
const FULL_OPEN = ['start', 'help', 'status', 'context', 'usage', 'tasks', 'inbox', 'heartbeat', 'org']

describe('full profile: owner + guest on one bot', () => {
  const full = (access: typeof withRecord | typeof noRecord | typeof solo, who: string | undefined, cmd: string, lang: 'en' | 'ru' = 'en') =>
    ownerOnlyRefusal(access, who, cmd, lang, FULL_OWNER_ONLY_COMMANDS)

  for (const cmd of ['update', 'resume', 'login', 'checkpoint', 'goal', 'model', 'effort', 'account', 'agents', 'team', 'task', 'digest', 'alerts', 'stop', 'clear', 'restart']) {
    test(`guest /${cmd} is refused; the owner's runs`, () => {
      expect(full(withRecord, GUEST, cmd)).toBe(OWNER_ONLY_TEXT.en)
      expect(full(withRecord, GUEST, cmd, 'ru')).toBe(OWNER_ONLY_TEXT.ru)
      expect(full(noRecord, GUEST, cmd)).toBe(OWNER_ONLY_TEXT.en)
      expect(full(withRecord, OWNER, cmd)).toBeNull()
      expect(full(noRecord, OWNER, cmd)).toBeNull()
      expect(full(solo, OWNER, cmd)).toBeNull()
    })
  }

  test('the reading commands stay open to a guest', () => {
    for (const cmd of FULL_OPEN) expect(full(withRecord, GUEST, cmd)).toBeNull()
  })

  test('every registry command is decided: owner-only or open, never both, never neither', () => {
    for (const def of COMMAND_REGISTRY) {
      const owner = FULL_OWNER_ONLY_COMMANDS.includes(def.name)
      const open = FULL_OPEN.includes(def.name)
      expect(`${def.name}:${owner !== open}`).toBe(`${def.name}:true`)
    }
    for (const c of FULL_OWNER_ONLY_COMMANDS) expect(COMMAND_REGISTRY.map(d => d.name)).toContain(c)
  })

  test('picker taps are asked as their commands', () => {
    expect(ownerOnlyTapCommand('model:opus')).toBe('model')
    expect(ownerOnlyTapCommand('effort:high')).toBe('effort')
    expect(ownerOnlyTapCommand('account:work')).toBe('account')
    expect(ownerOnlyTapCommand('rot:toggle')).toBe('account')
    expect(ownerOnlyTapCommand('lsw:work')).toBe('account')
    expect(ownerOnlyTapCommand('la:x')).toBe('alerts')
    expect(ownerOnlyTapCommand('nudge:on')).toBeUndefined()
    expect(full(withRecord, GUEST, ownerOnlyTapCommand('model:opus')!)).toBe(OWNER_ONLY_TEXT.en)
    expect(full(withRecord, OWNER, ownerOnlyTapCommand('lsw:work')!)).toBeNull()
  })

  // quinn's VERIFY grep, as an arm: cut server.ts's commandHandlers into its
  // entries; any entry that restarts the agent, types into its pane or switches
  // its model/account (or is an alias of one that does) must be owner-only.
  test('every commandHandlers entry that restarts, types into the pane or switches model/account is owner-only', () => {
    const start = SERVER.indexOf('const commandHandlers: Record<string, CommandHandler> = {')
    expect(start).toBeGreaterThan(-1)
    const end = SERVER.indexOf('\n}\n', start)
    const block = SERVER.slice(start, end)
    const heads = [...block.matchAll(/^  ([a-z_]+): /gm)]
    const bodies = new Map<string, string>()
    heads.forEach((m, i) => bodies.set(m[1]!, block.slice(m.index!, i + 1 < heads.length ? heads[i + 1]!.index! : block.length)))
    expect(bodies.size).toBeGreaterThanOrEqual(COMMAND_REGISTRY.length)
    const ACTS = /_self_restart|'send-keys'|proxyToClaudeTUI\(|applyModel\(|applyEffort\(|applyAccount\(|'agent', action|'task', 'add'|writeCheckpoint\(|5dive-refresh-plugins/
    const acting: string[] = []
    for (const [name, body] of bodies) {
      const alias = /commandHandlers\.([a-z_]+)\(/.exec(body)?.[1]
      if (ACTS.test(body) || (alias && ACTS.test(bodies.get(alias) ?? ''))) acting.push(name)
    }
    // The ones quinn named are among them, so the grep is not vacuous.
    for (const c of ['stop', 'clear', 'restart', 'update', 'resume', 'goal', 'agents', 'team']) expect(acting).toContain(c)
    for (const c of acting) expect(`${c}:${FULL_OWNER_ONLY_COMMANDS.includes(c)}`).toBe(`${c}:true`)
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
    const guard = 'const ownerRefusal = ownerOnlyRefusal(gate.access, gate.senderId, def.name, liteLang(ctx.from?.language_code), FULL_OWNER_ONLY_COMMANDS)'
    before(guard, 'await handler(ctx, gate)', loop)
  })

  test('taps: the refusal precedes the ho:, picker, limit-switch and alerts handlers', () => {
    const cb = SERVER.indexOf("bot.on('callback_query:data'")
    const guard = 'const hoRefusal = hoCmd ? ownerOnlyRefusal(access, senderId, hoCmd, liteLang(ctx.from.language_code), FULL_OWNER_ONLY_COMMANDS) : null'
    before(guard, "if (data === 'ho:clear' && !liteHo) {", cb)
    before(guard, "if (data === 'ho:now') {", cb)
    before(guard, "if (data === 'ho:restart') {", cb)
    before(guard, "const alertsTap = data.startsWith('la:')", cb)
    before(guard, 'const modelM = /^model:([a-z0-9-]+)$/.exec(data)', cb)
    before(guard, 'const limitSwitch = parseSwitchCallback(data)', cb)
    before(guard, "if (data?.startsWith('rot:')) {", cb)
  })
})
