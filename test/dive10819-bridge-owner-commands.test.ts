// DIVE-10819: DIVE-10812 (report 3736) on the Codex, Grok and Antigravity
// Telegram bridges. A guest admitted to the bot (allowFrom is everyone the bot
// answers: the owner and the owner's guests) could /stop, /clear or /restart
// the owner's agent, switch its model or account, and answer the owner's gates
// by tap or by typing. Now each bridge asks ownercmd.ts (a byte copy of the
// Claude plugin's) before every one of those, and a guest gets one line.
//
// Fixture: owner + guest on ONE bot (a one-person fixture cannot tell "owner"
// from "everyone"). server.ts long-polls Telegram on import, so its wiring is
// read as text: each refusal must come BEFORE the handler it guards, and every
// command and every tap prefix each bridge handles is decided.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as codexOwner from '../plugins/telegram-codex/ownercmd.ts'
import * as grokOwner from '../plugins/telegram-grok/ownercmd.ts'
import * as agyOwner from '../plugins/telegram-agy/ownercmd.ts'
import { isOwnerTap } from '../plugins/telegram-codex/owner-taps.ts'

const ROOT = join(import.meta.dir, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const OWNER = '111111111'
const GUEST = '222222222'
const withRecord = { allowFrom: [OWNER, GUEST], owners: [OWNER] }
const noRecord = { allowFrom: [OWNER, GUEST] } // first paired user is the owner
const solo = { allowFrom: [OWNER] }

type Bridge = {
  name: 'codex' | 'grok' | 'agy'
  src: string
  mod: typeof codexOwner
  /** commands a guest may run: they read and change nothing */
  open: string[]
  /** the bridge's own owner-only tap pattern, on top of ownercmd.ts's */
  ownRe: RegExp
  /** every tap prefix this bridge's router handles that is open to a guest, and why */
  openTaps: Record<string, string>
}

const NEVER = /(?!)/
function bridgeOwnRe(src: string, name: Bridge['name']): RegExp {
  if (name === 'codex') {
    const m = /const CODEX_OWNER_ONLY_TAP_RE = \/(.+)\/\n/.exec(src)
    return m ? new RegExp(m[1]!) : NEVER // absent on the pre-fix tree: the tap arms go red, not the file
  }
  return src.includes("?? (/^mdl(?:-x)?:/.test(data) && !ownerMayAct(loadAccess(), senderId)") ? /^mdl(?:-x)?:/ : NEVER
}

const SELF_CHECKED = 'the handler checks the owner itself (accessreq.ts isOwner, or the CLI on the tap uid)'
const AS_TYPED = "reaches the agent as the tapper's message, exactly what typing it would do"
const NONCE = 'carries a nonce only its addressee received; the CLI refuses any other'

const BRIDGES: Bridge[] = (['codex', 'grok', 'agy'] as const).map(name => {
  const src = read(`plugins/telegram-${name}/server.ts`)
  const mod = { codex: codexOwner, grok: grokOwner, agy: agyOwner }[name]
  return {
    name, src, mod,
    open: name === 'codex'
      ? ['help', 'status', 'ping', 'context', 'usage', 'heartbeat', 'tasks', 'org', 'start']
      : ['help', 'status', 'ping', 'tasks', 'org', 'start'],
    ownRe: bridgeOwnRe(src, name),
    openTaps: name === 'codex'
      ? {
        'yn:': AS_TYPED, 'opt:': AS_TYPED,
        'acc:': SELF_CHECKED, 'kn:': SELF_CHECKED, 'gu:': SELF_CHECKED, 'gk:': SELF_CHECKED,
        'gon:': SELF_CHECKED, 'bap:': SELF_CHECKED, 'bdn:': SELF_CHECKED,
        'veto:': NONCE, 'cvote:': NONCE, 'bconn:': NONCE, 'bdone:': NONCE,
      }
      : { 'yn:': AS_TYPED, 'opt:': AS_TYPED, 'acc:': SELF_CHECKED },
  }
})

/** The guard every bridge applies to a tap, the same expression server.ts runs. */
function tapRefused(b: Bridge, access: typeof withRecord | typeof noRecord, sender: string, data: string): boolean {
  const r = b.mod.ownerOnlyTapRefusal(access, sender, data, 'en')
    ?? (b.ownRe.test(data) && !b.mod.ownerMayAct(access, sender) ? b.mod.OWNER_ONLY_TEXT.en : null)
  return r !== null
}

function slice(src: string, from: string, to: string): string {
  const a = src.indexOf(from)
  if (a < 0) throw new Error(`anchor not found: ${from}`)
  const z = src.indexOf(to, a + from.length)
  if (z < 0) throw new Error(`end anchor not found: ${to}`)
  return src.slice(a, z)
}

function botCommands(src: string): string[] {
  const block = slice(src, 'const BOT_COMMANDS', '\n]\n')
  return [...block.matchAll(/command: '([a-z_]+)'/g)].map(m => m[1]!)
}

/** case 'x': bodies of handleSlashCommand's switch. */
function caseBodies(src: string): Map<string, string> {
  const fn = slice(src, 'async function handleSlashCommand(', '\n}\n')
  const sw = fn.slice(fn.indexOf('switch (cmd) {'))
  const out = new Map<string, string>()
  const re = /\n {6}case '([a-z_]+)':/g
  const hits = [...sw.matchAll(re)]
  hits.forEach((h, i) => out.set(h[1]!, sw.slice(h.index!, hits[i + 1]?.index ?? sw.length)))
  // `case 'context': case 'clear': {` shares one body: give the empty one its neighbour's.
  for (const [k, v] of out) if (!/\{|return/.test(v.replace(/^\n {6}case '[a-z_]+':/, ''))) {
    const next = hits[hits.findIndex(h => h[1] === k) + 1]
    if (next) out.set(k, out.get(next[1]!)!)
  }
  return out
}

describe('ownercmd.ts is the Claude plugin\'s, byte for byte, in every bridge', () => {
  const claude = read('plugins/telegram/ownercmd.ts')
  for (const name of ['codex', 'grok', 'agy']) {
    test(`telegram-${name}/ownercmd.ts`, () => {
      expect(read(`plugins/telegram-${name}/ownercmd.ts`)).toBe(claude)
    })
  }
  test('the generator copies it to grok and agy; codex ships it in its package', () => {
    expect(read('generator/generate.ts')).toMatch(/^ {2}'ownercmd\.ts',/m)
    expect(JSON.parse(read('plugins/telegram-codex/package.json')).files).toContain('ownercmd.ts')
  })
})

for (const b of BRIDGES) {
  describe(`telegram-${b.name}: owner + guest on one bot`, () => {
    const cmds = botCommands(b.src)
    const ownerOnly = cmds.filter(c => !b.open.includes(c))

    test('the menu is read (sanity: stop and restart are in it)', () => {
      expect(cmds).toContain('stop')
      expect(cmds).toContain('restart')
    })

    test('every menu command is decided: owner-only (ownercmd.ts) or open, never both, never neither', () => {
      for (const c of cmds) {
        const owner = b.mod.FULL_OWNER_ONLY_COMMANDS.includes(c)
        expect([c, owner !== b.open.includes(c)]).toEqual([c, true])
      }
    })

    for (const c of ['stop', 'clear', 'restart', 'model', 'login', 'agents', 'team', 'task', 'inbox']) {
      test(`guest /${c} is refused in both languages, with and without an owners record; the owner's runs`, () => {
        expect(b.mod.ownerOnlyRefusal(withRecord, GUEST, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)).toBe('Only the owner can do that.')
        expect(b.mod.ownerOnlyRefusal(withRecord, GUEST, c, 'ru', b.mod.FULL_OWNER_ONLY_COMMANDS)).toBe('Это может сделать только владелец.')
        expect(b.mod.ownerOnlyRefusal(noRecord, GUEST, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)).not.toBeNull()
        expect(b.mod.ownerOnlyRefusal(withRecord, OWNER, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)).toBeNull()
        expect(b.mod.ownerOnlyRefusal(noRecord, OWNER, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)).toBeNull()
        expect(b.mod.ownerOnlyRefusal(solo, OWNER, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)).toBeNull()
      })
    }

    test('the reading commands stay open to a guest', () => {
      for (const c of b.open) expect([c, b.mod.ownerOnlyRefusal(withRecord, GUEST, c, 'en', b.mod.FULL_OWNER_ONLY_COMMANDS)]).toEqual([c, null])
    })

    test('every handler that interrupts, restarts, switches, writes or posts a session control is owner-only', () => {
      const ACTS = /restartAgent\(|interrupt\w+\(|postDispatcherControl\((?!'usage')|switchAccount\(|refreshPlugins\(|writeCheckpoint\(|handleModelCommand\(|'auth', 'start'/
      const acting: string[] = []
      for (const [c, body] of caseBodies(b.src)) if (ACTS.test(body)) acting.push(c)
      expect(acting).toContain('stop')
      expect(acting).toContain('restart')
      for (const c of acting) {
        // /context compact|new is asked as clear (below); a bare /context only shows its buttons.
        if (c === 'context') continue
        expect([c, b.mod.FULL_OWNER_ONLY_COMMANDS.includes(c)]).toEqual([c, true])
      }
      expect(ownerOnly.length).toBeGreaterThan(0)
    })

    test('server.ts asks ownerOnlyRefusal with the full list after the menu check and before the switch', () => {
      const fn = slice(b.src, 'async function handleSlashCommand(', '\n}\n')
      const menu = fn.indexOf('if (!BOT_COMMANDS.some(c => c.command === cmd)) return false')
      const ask = fn.indexOf('const ownerRefusal = ownerOnlyRefusal(loadAccess(), ctx.from ? String(ctx.from.id) : undefined, ')
      const sw = fn.indexOf('switch (cmd) {')
      expect(menu).toBeGreaterThan(0)
      expect(ask).toBeGreaterThan(menu)
      expect(sw).toBeGreaterThan(ask)
      expect(fn.slice(ask, sw)).toContain('FULL_OWNER_ONLY_COMMANDS)')
      expect(fn.slice(ask, sw)).toMatch(/if \(ownerRefusal\) \{[\s\S]*?return true\n {2}\}/)
    })

    // --- taps ---------------------------------------------------------------

    const router = slice(b.src, "bot.on('callback_query:data', async ctx => {", '\n})\n')

    /** Every prefix the router (and the tap modules it delegates to) handles. */
    function routerPrefixes(): string[] {
      const seen = new Set<string>()
      for (const m of router.matchAll(/\/\^(?:\(\?:)?([a-z|-]+)\)?(?:\(\?:-x\)\?)?:/g)) for (const p of m[1]!.split('|')) seen.add(p + ':')
      for (const m of router.matchAll(/data\??\.startsWith\('([a-z-]+:)'\)/g)) seen.add(m[1]!)
      if (router.includes('TNA_RE.exec(data)')) seen.add('tna:')
      if (router.includes('OPT_RE.exec(data)')) seen.add('opt:')
      if (b.name === 'codex') {
        expect(router).toContain('routeOwnerTap(')
        // owner-taps.ts's own prefixes (its OWNED_RE)
        for (const p of ['acc', 'kn', 'gu', 'gk', 'gon', 'bconn', 'bdone', 'bap', 'bdn', 'veto', 'cvote', 'gans', 'gresend', 'twake']) {
          expect(isOwnerTap(`${p}:x`)).toBe(true)
          seen.add(p + ':')
        }
        seen.add('gclearall')
      } else {
        expect(router).toContain('routeAccessTap(')
        expect(router).toContain('handleModelTap(data')
        expect(b.src).toContain("!/^mdl(?:-x)?:/.test(data)) return null")
        seen.add('acc:'); seen.add('mdl:'); seen.add('mdl-x:')
      }
      seen.delete('agent-:') // not a tap prefix: a check on the agent name inside a handler
      return [...seen].sort()
    }

    test('every prefix the callback router handles is decided: owner-only or open with a reason, never both', () => {
      const prefixes = routerPrefixes()
      expect(prefixes.length).toBeGreaterThan(8)
      for (const p of prefixes) {
        const sample = p.endsWith(':') ? `${p}1` : p
        const owner = b.mod.ownerOnlyTap(sample) !== undefined || b.ownRe.test(sample)
        const open = Object.hasOwn(b.openTaps, p)
        expect([p, owner !== open]).toEqual([p, true])
      }
    })

    test('a guest tap on every owner-only prefix is refused; the owner\'s runs; an open tap stays open', () => {
      for (const p of routerPrefixes()) {
        const sample = p.endsWith(':') ? `${p}1` : p
        // DIVE-11054: tna:/gans: are decided by their handler (gateAnswerRefusal).
        const ownerOnlyTap = !Object.hasOwn(b.openTaps, p) && !b.mod.isGateAnswerTap(sample)
        expect([p, tapRefused(b, withRecord, GUEST, sample)]).toEqual([p, ownerOnlyTap])
        expect([p, tapRefused(b, noRecord, GUEST, sample)]).toEqual([p, ownerOnlyTap])
        expect([p, tapRefused(b, withRecord, OWNER, sample)]).toEqual([p, false])
      }
      // An agent-sent button is open: it reaches the agent as typed text would.
      expect(tapRefused(b, withRecord, GUEST, 'deploy:staging')).toBe(false)
    })

    test('server.ts asks the tap guard before every tap handler', () => {
      const guard = router.indexOf('const tapRefusal = ownerOnlyTapRefusal(')
      expect(guard).toBeGreaterThan(0)
      const firstHandler = Math.min(...[
        router.indexOf('routeOwnerTap('), router.indexOf('routeAccessTap('), router.indexOf('handleModelTap('),
        router.indexOf('.exec(data)'), router.indexOf('.test(data)', guard + 200),
      ].filter(i => i >= 0))
      expect(guard).toBeLessThan(firstHandler)
      if (b.name !== 'codex') {
        // after the allowFrom check, so a stranger still reads "Not authorized."
        expect(router.indexOf("if (!loadAccess().allowFrom.includes(senderId)) {")).toBeLessThan(guard)
      }
    })

    // --- typed gate answers -----------------------------------------------

    test('typed "approve all" / "approve DIVE-N" is the owner\'s; a guest\'s goes on to the message bridge', () => {
      const hears = slice(b.src, 'bot.hears([BULK_RECS_RE, APPROVE_ONE_RE], ', '\n})')
      const ask = hears.indexOf('ownerMayAct(loadAccess(), ')
      expect(ask).toBeGreaterThan(0)
      expect(hears).toContain('next()')
      const clear = hears.indexOf("'clear-recs'") >= 0 ? hears.indexOf("'clear-recs'") : hears.indexOf('typedRecs(')
      expect(ask).toBeLessThan(clear)
      expect(b.mod.ownerMayAct(withRecord, GUEST)).toBe(false)
      expect(b.mod.ownerMayAct(withRecord, OWNER)).toBe(true)
      expect(b.mod.ownerMayAct(withRecord, undefined)).toBe(false)
    })
  })
}

describe('telegram-codex only', () => {
  const src = BRIDGES[0]!.src
  const codex = BRIDGES[0]!

  test('/context compact and /context new are asked as /clear; a bare /context is open', () => {
    const fn = slice(src, 'async function handleSlashCommand(', '\n}\n')
    expect(fn).toContain("const ownerCmd = cmd === 'context' && (contextSub === 'compact' || contextSub === 'new') ? 'clear' : cmd")
    expect(fn).toContain(': undefined, ownerCmd, liteLang(ctx.from?.language_code), FULL_OWNER_ONLY_COMMANDS)')
    // the handler runs the control on exactly those two words
    expect(fn).toContain("if (sub === 'compact' || sub === 'new') {")
    expect(codexOwner.ownerOnlyRefusal(withRecord, GUEST, 'clear', 'en', codexOwner.FULL_OWNER_ONLY_COMMANDS)).not.toBeNull()
    expect(codexOwner.ownerOnlyRefusal(withRecord, GUEST, 'context', 'en', codexOwner.FULL_OWNER_ONLY_COMMANDS)).toBeNull()
  })

  test('the /context, /model, /account, /effort and permission buttons are owner-only', () => {
    for (const d of ['ctx:new', 'ctx:compact', 'mdl:gpt-5', 'acct:work', 'lsw:work', 'eff:high', 'tgcodex:allow:r1', 'tgcodex:deny:r1', 'tgcodex:more:r1']) {
      expect([d, tapRefused(codex, withRecord, GUEST, d)]).toEqual([d, true])
      expect([d, tapRefused(codex, withRecord, OWNER, d)]).toEqual([d, false])
    }
  })

  test('lite: /stop, /clear and /restart are asked before runLiteCommand; the reading ones stay open', () => {
    const fn = slice(src, 'async function liteIngest(', '\n}\n')
    const ask = fn.indexOf('const ownerRefusal = ownerOnlyRefusal(loadAccess(), ctx.from ? String(ctx.from.id) : undefined, cmd, lang)')
    expect(ask).toBeGreaterThan(0)
    expect(ask).toBeLessThan(fn.indexOf('await runLiteCommand('))
    for (const c of ['stop', 'clear', 'restart']) expect(codexOwner.ownerOnlyRefusal(withRecord, GUEST, c, 'en')).not.toBeNull()
    for (const c of ['start', 'usage', 'account', 'help', 'status']) expect(codexOwner.ownerOnlyRefusal(withRecord, GUEST, c, 'en')).toBeNull()
  })

  // DIVE-11054: an owner, or the person the gate was sent to — asked inside
  // tryGateReply once it has the row (test/dive11054-gate-person-tap.test.ts).
  test('a typed «DIVE-N <answer>» is asked mayAnswerGate before it is resolved', () => {
    const fn = slice(read('plugins/telegram-codex/owner-taps.ts'), 'export async function tryGateReply(', '\n}\n')
    const ask = fn.indexOf('if (!(await mayAnswerGate(io.loadAccess(), String(m.from.id), gate, ')
    expect(ask).toBeGreaterThan(0)
    expect(ask).toBeLessThan(fn.indexOf('resolveGateReply('))
  })
})
