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
//
// Iteration 3 (quinn): /inbox's buttons and the gclear:/gclearall taps let a
// guest answer the owner's gates, and other taps act on the queue (tdone:...),
// the session's permission prompts (perm:) and its questions (q:). Every
// prefix the callback router handles is now decided, the guard sits at the
// router top, and typed "approve all" / the /inbox digest ask isOwner too.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ownerOnlyRefusal,
  ownerOnlyTap,
  ownerOnlyTapRefusal,
  questionTapRefusal,
  ownerMayAct,
  OWNER_ONLY_TAPS,
  OWNER_ONLY_TAP_PREFIXES,
  OWNER_ONLY_COMMANDS,
  FULL_OWNER_ONLY_COMMANDS,
  OWNER_ONLY_TEXT,
} from '../plugins/telegram/ownercmd'
import { LITE_COMMANDS } from '../plugins/telegram/hooks/lib/lite'
import { COMMAND_REGISTRY } from '../plugins/telegram/commands'
import { GANS_RE, GRESEND_RE, TWAKE_RE } from '../plugins/telegram/taskcard'
import { TNA_RE } from '../plugins/telegram/tna'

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

  test('the Clear now, Remember & clear and Restart buttons are owner-only', () => {
    expect(ownerOnlyTap('ho:clear')).toBe('clear')
    expect(ownerOnlyTap('ho:now')).toBe('clear')
    expect(ownerOnlyTap('ho:restart')).toBe('restart')
    expect(ownerOnlyTap('ho:skip')).toBeUndefined()
    expect(ownerOnlyTap('constructor')).toBeUndefined()
    expect(ownerOnlyTapRefusal(withRecord, GUEST, 'ho:restart', 'en')).toBe(OWNER_ONLY_TEXT.en)
    expect(ownerOnlyTapRefusal(withRecord, OWNER, 'ho:now', 'en')).toBeNull()
  })
})

// Full profile: what each registry command does to the session decides it.
const FULL_OPEN = ['start', 'help', 'status', 'context', 'usage', 'tasks', 'heartbeat', 'org']

describe('full profile: owner + guest on one bot', () => {
  const full = (access: typeof withRecord | typeof noRecord | typeof solo, who: string | undefined, cmd: string, lang: 'en' | 'ru' = 'en') =>
    ownerOnlyRefusal(access, who, cmd, lang, FULL_OWNER_ONLY_COMMANDS)

  for (const cmd of ['update', 'resume', 'login', 'checkpoint', 'goal', 'model', 'effort', 'account', 'agents', 'team', 'task', 'digest', 'alerts', 'inbox', 'stop', 'clear', 'restart']) {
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

  test('picker taps act as their commands', () => {
    expect(ownerOnlyTap('model:opus')).toBe('model')
    expect(ownerOnlyTap('effort:high')).toBe('effort')
    expect(ownerOnlyTap('account:work')).toBe('account')
    expect(ownerOnlyTap('rot:toggle')).toBe('account')
    expect(ownerOnlyTap('lsw:work')).toBe('account')
    expect(ownerOnlyTap('la:x')).toBe('alerts')
    expect(ownerOnlyTap('nudge:on')).toBeUndefined()
  })

  })

// Taps: what each callback_data does decides it (ownercmd.ts lists why).
const OWNER_TAP_SAMPLES = [
  'ho:clear', 'ho:now', 'ho:restart', 'model:opus', 'effort:high', 'account:work', 'account:noop',
  'rot:toggle', 'lsw:work', 'la:x', 'login:arm:ab12', 'login:cancel:ab12', 'perm:allow:abcde', 'perm:deny:abcde',
  'gclear:12', 'gclearall', 'gresend:12',
  'esc:12', 'donow:12', 'tdone:12', 'tcancel:12', 'tcancelc:12', 'tkeep:12', 'twake:12',
]
// Open: answered in their own chat (q:), reach the agent as the tapper's
// message (yn:, opt:, an agent's own button), checked by their own handler
// (acc:, knock, guard, bap:/bdn:), nonce-bound (veto:, cvote:, bconn:), or inert.
const OPEN_TAP_SAMPLES = [
  'q:1734-1:0', 'yn:yes', 'opt:1', 'nudge:on', 'cl:log', 'veto:abcdefgh:0123456789abcdef',
  'cvote:seat:a:0123456789abcdef0123456789abcdef', 'bconn:' + '0'.repeat(48), 'ho:skip', 'pick_plan_b',
]

describe('taps: owner + guest on one bot', () => {
  for (const data of OWNER_TAP_SAMPLES) {
    test(`guest tap ${data} is refused; the owner's runs`, () => {
      expect(ownerOnlyTapRefusal(withRecord, GUEST, data, 'en')).toBe(OWNER_ONLY_TEXT.en)
      expect(ownerOnlyTapRefusal(withRecord, GUEST, data, 'ru')).toBe(OWNER_ONLY_TEXT.ru)
      expect(ownerOnlyTapRefusal(noRecord, GUEST, data, 'en')).toBe(OWNER_ONLY_TEXT.en)
      expect(ownerOnlyTapRefusal(withRecord, OWNER, data, 'en')).toBeNull()
      expect(ownerOnlyTapRefusal(noRecord, OWNER, data, 'en')).toBeNull()
      expect(ownerOnlyTapRefusal(solo, OWNER, data, 'en')).toBeNull()
    })
  }

  // DIVE-11054: a gate-answer tap is decided by its handler once the row is
  // read (gateAnswerRefusal, test/dive11054-gate-person-tap.test.ts).
  test('tna: and gans: pass the router guard: their handler decides', () => {
    for (const data of ['tna:12:approved', 'gans:12:0:abc123']) {
      expect(ownerOnlyTap(data)).toBe('gate')
      expect(ownerOnlyTapRefusal(withRecord, GUEST, data, 'en')).toBeNull()
      expect(ownerOnlyTapRefusal(withRecord, OWNER, data, 'en')).toBeNull()
    }
  })

  test('the open taps stay open to a guest', () => {
    for (const data of OPEN_TAP_SAMPLES) expect(`${data}:${ownerOnlyTapRefusal(withRecord, GUEST, data, 'en')}`).toBe(`${data}:null`)
  })

  test('the imported gate and row patterns are covered by an owner-only prefix', () => {
    for (const re of [GANS_RE, GRESEND_RE, TWAKE_RE, TNA_RE]) {
      const prefix = /^\^([a-z]+:)/.exec(re.source)![1]!
      expect(Object.keys(OWNER_ONLY_TAP_PREFIXES)).toContain(prefix)
    }
  })

  test('every prefix the callback router matches is decided', () => {
    const cb = SERVER.indexOf("bot.on('callback_query:data', async ctx => {")
    const end = SERVER.indexOf('\n})\n', cb)
    const router = SERVER.slice(cb, end)
    const seen = new Set<string>()
    for (const m of router.matchAll(/\/\^([a-z]+):/g)) seen.add(m[1]! + ':')
    for (const m of router.matchAll(/data\??\.startsWith\('([a-z]+:)'\)/g)) seen.add(m[1]!)
    for (const m of router.matchAll(/data === '([a-z:]+)'/g)) seen.add(m[1]!)
    expect(seen.has('gclear:')).toBe(true) // not vacuous
    const OPEN = ['q:', 'yn:', 'ho:skip', 'nudge:on', 'nudge:off', 'ho:', 'la:']
    for (const k of seen) {
      const owner = Object.hasOwn(OWNER_ONLY_TAPS, k) || Object.keys(OWNER_ONLY_TAP_PREFIXES).some(p => k.startsWith(p))
      const open = OPEN.includes(k)
      expect(`${k}:${owner || open}`).toBe(`${k}:true`)
    }
  })

  test('q: is answered from the chat it was asked in; another chat only by an owner', () => {
    expect(questionTapRefusal(withRecord, GUEST, GUEST, GUEST, 'en')).toBeNull()
    expect(questionTapRefusal(withRecord, GUEST, OWNER, GUEST, 'en')).toBe(OWNER_ONLY_TEXT.en)
    expect(questionTapRefusal(withRecord, GUEST, undefined, GUEST, 'ru')).toBe(OWNER_ONLY_TEXT.ru)
    expect(questionTapRefusal(withRecord, OWNER, GUEST, OWNER, 'en')).toBeNull()
    expect(questionTapRefusal(noRecord, OWNER, undefined, undefined, 'en')).toBeNull()
  })

  test('typed "approve all" and the /inbox digest are the owner\'s', () => {
    expect(ownerMayAct(withRecord, GUEST)).toBe(false)
    expect(ownerMayAct(noRecord, GUEST)).toBe(false)
    expect(ownerMayAct(withRecord, undefined)).toBe(false)
    expect(ownerMayAct(withRecord, OWNER)).toBe(true)
    expect(ownerMayAct(solo, OWNER)).toBe(true)
  })
})

describe('full profile: what the handlers do', () => {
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

  test('taps: the refusal follows the allowFrom check and precedes every tap handler', () => {
    const cb = SERVER.indexOf("bot.on('callback_query:data', async ctx => {")
    const guard = 'const tapRefusal = ownerOnlyTapRefusal(access, senderId, data, liteLang(ctx.from.language_code))'
    before("if (!access.allowFrom.includes(senderId)) {", guard, cb)
    expect(SERVER.slice(SERVER.indexOf(guard, cb)).slice(0, 300)).toContain('if (tapRefusal) {\n    await ctx.answerCallbackQuery({ text: tapRefusal }).catch(() => {})\n    return\n  }')
    before(guard, 'const accessTap = parseAccessTap(data)', cb)
    before(guard, 'const qM = /^q:([0-9-]+):(\\d+)$/.exec(data)', cb)
    before(guard, 'const tnaM = TNA_RE.exec(data)', cb)
    before(guard, 'const gansM = GANS_RE.exec(data)', cb)
    before(guard, 'const gcM = /^gclear:(\\d+)$/.exec(data)', cb)
    before(guard, "if (data === 'gclearall') {", cb)
    before(guard, 'const tdM = /^tdone:(\\d+)$/.exec(data)', cb)
    before(guard, 'const escM = /^esc:(\\d+)$/.exec(data)', cb)
    before(guard, 'const loginM = /^login:(arm|cancel):([0-9a-fA-F]+)$/.exec(data)', cb)
    before(guard, 'const m = /^perm:(allow|deny|more):([a-km-z]{5})$/.exec(data)', cb)
    before(guard, "if (data === 'ho:clear' && !liteHo) {", cb)
    before(guard, "if (data === 'ho:now') {", cb)
    before(guard, "if (data === 'ho:restart') {", cb)
    before(guard, "const alertsTap = data.startsWith('la:')", cb)
    before(guard, 'const modelM = /^model:([a-z0-9-]+)$/.exec(data)', cb)
    before(guard, 'const limitSwitch = parseSwitchCallback(data)', cb)
    before(guard, "if (data?.startsWith('rot:')) {", cb)
  })

  test('q: asks questionTapRefusal before it writes the answer', () => {
    const q = SERVER.indexOf('const qM = /^q:([0-9-]+):(\\d+)$/.exec(data)')
    before('const qRefusal = questionTapRefusal(access, senderId, askedChatId, tapped ? String(tapped.chat.id) : undefined', 'writeFileSync(tmp, JSON.stringify({ idx: r.idx', q)
  })

  test('typed "approve all" and the /inbox digest ask the owner before the CLI clears or sends', () => {
    const clear = SERVER.indexOf('async function handleGateClearReply(')
    before('if (!ownerMayAct(loadAccess(), senderId)) return null', "'task', 'clear-recs'", clear)
    const inbox = SERVER.indexOf('async function handleInboxRequest(')
    before('if (!ownerMayAct(loadAccess(), senderId)) return null', "'task', 'inbox', '--send'", inbox)
  })

  test('a guest /inbox never reaches buildActionableInbox: handlers run only behind the registry guard', () => {
    expect(SERVER.split('commandHandlers[').length - 1).toBe(1)
    expect(SERVER.indexOf('commandHandlers.inbox')).toBe(-1)
    expect(FULL_OWNER_ONLY_COMMANDS).toContain('inbox')
  })
})
