// DIVE-10767: the owner's Undo / Keep / Turn on taps (gu: / gk: / gon:) for
// Root's guard steps, on the Claude plugin and the Codex plugin. Pure half
// (guardtap.ts, the same bytes in both), the relay with a fake 5dive, the Codex
// router, and the server wiring read from the source (server.ts long-polls
// Telegram on import and cannot be loaded by a test).

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseGuardTap, guardArgs, guardOutcome, relayGuardTap, GUARD_NOT_OWNER, GUARD_EXPIRED, GU_RE, GK_RE, GON_RE,
} from '../plugins/telegram/guardtap.ts'
import { routeOwnerTap, isOwnerTap, type OwnerTapDeps, type TapCtx } from '../plugins/telegram-codex/owner-taps.ts'
import { forwardableTap } from '../plugins/telegram-codex/taps.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const NONCE = '0123456789abcdef0123456789abcdef'
const OWNER = '111'
const GUEST = '222'

function io(stdout: string, owners = [OWNER], editOk = true) {
  const ran: string[][] = [], answers: string[] = [], edits: string[] = [], logs: string[] = []
  let dropped = 0
  return {
    ran, answers, edits, logs, dropped: () => dropped,
    io: {
      isOwner: (uid: string) => owners.includes(uid),
      run: async (a: string[]) => { ran.push(a); return stdout },
      answer: async (t: string) => { answers.push(t) },
      edit: async (t: string) => { edits.push(t); return editOk },
      dropButtons: async () => { dropped++ },
      log: (l: string) => { logs.push(l) },
    },
  }
}
const ok = (data: object = {}) => JSON.stringify({ ok: true, data })

describe('DIVE-10767: the button shapes', () => {
  test('each accepts its own exact shape and nothing else', () => {
    expect(parseGuardTap(`gu:7:${NONCE}`)).toEqual({ op: 'undo', id: '7', nonce: NONCE })
    expect(parseGuardTap(`gk:123456789012:${NONCE}`)).toEqual({ op: 'keep', id: '123456789012', nonce: NONCE })
    expect(parseGuardTap(`gon:0:${NONCE}`)).toEqual({ op: 'on', id: '0', nonce: NONCE })
    expect(GU_RE.test(`gk:7:${NONCE}`)).toBe(false)
    expect(GK_RE.test(`gon:7:${NONCE}`)).toBe(false)
    expect(GON_RE.test(`gu:7:${NONCE}`)).toBe(false)
  })

  test('a wrong length, case, hex, id or tail is malformed, never a tap', () => {
    const bad = [
      `gu:7:${NONCE.slice(1)}`, `gu:7:${NONCE}0`, `gu:7:${NONCE.toUpperCase()}`, `gu:7:${'g'.repeat(32)}`,
      `gu:${'1'.repeat(13)}:${NONCE}`, `gu::${NONCE}`, `gu:-1:${NONCE}`, `gu:1.5:${NONCE}`, `gu:7a:${NONCE}`,
      `gk:7:${NONCE};rm`, `gon:7:${NONCE}\n`, `gon:7`, `gu:`, 'gk:', 'gon:', `gu:7:${NONCE}:extra`,
    ]
    for (const d of bad) expect([d, parseGuardTap(d)]).toEqual([d, 'malformed'])
  })

  test('anything that is not gu:/gk:/gon: is not ours (g-prefixed task buttons included)', () => {
    for (const d of ['', 'gans:12:approved:abc', 'gresend:3', 'gclearall', 'gclear:1', 'kn:1:allow:' + NONCE, 'guard:1', 'gone:1', 'gun:1:' + NONCE, 'GU:1:' + NONCE]) {
      expect([d, parseGuardTap(d)]).toEqual([d, null])
    }
  })

  test('callback_data stays within Telegram\'s 64 bytes at the longest id', () => {
    expect(`gon:${'9'.repeat(12)}:${NONCE}`.length).toBeLessThanOrEqual(64)
  })
})

describe('DIVE-10767: the argv', () => {
  test('undo and keep: verb, id, proof, by, json. No sudo, no binary name', () => {
    expect(guardArgs({ op: 'undo', id: '7', nonce: NONCE }, OWNER)).toEqual(['guard', 'undo', '7', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json'])
    expect(guardArgs({ op: 'keep', id: '7', nonce: NONCE }, OWNER)).toEqual(['guard', 'keep', '7', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json'])
  })

  test('turn on carries the request id as --request=, not a positional step', () => {
    expect(guardArgs({ op: 'on', id: '12', nonce: NONCE }, OWNER)).toEqual(['guard', 'on', '--request=12', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json'])
  })

  test('a tapper id that is not digits builds nothing', () => {
    for (const uid of ['', 'abc', '1 --x', '1;2', '-5', '1'.repeat(21)]) expect(guardArgs({ op: 'undo', id: '7', nonce: NONCE }, uid)).toBeNull()
    const argv = guardArgs({ op: 'undo', id: '7', nonce: NONCE }, OWNER)!
    expect(argv.includes('sudo')).toBe(false)
    expect(argv.every(a => !/\s/.test(a))).toBe(true)
  })
})

describe('DIVE-10767: the outcome text', () => {
  test('success reads as the outcome; undo names the target when the CLI gives one', () => {
    expect(guardOutcome('undo', ok({ target: '203.0.113.9' }))).toEqual({ applied: true, text: '✅ Undone: 203.0.113.9 can reach the server again.' })
    expect(guardOutcome('undo', ok()).text).toBe('✅ Undone.')
    expect(guardOutcome('keep', ok()).text).toBe('✅ Kept.')
    expect(guardOutcome('on', ok()).text).toBe('✅ Turned on.')
  })

  test('a refusal shows the CLI\'s one line, clipped; garbage or nothing is the expired text', () => {
    expect(guardOutcome('undo', JSON.stringify({ ok: false, error: { message: 'proof does not match' } }))).toEqual({ applied: false, text: 'proof does not match' })
    expect(guardOutcome('keep', JSON.stringify({ ok: false, error: { message: 'x'.repeat(500) } })).text.length).toBe(190)
    expect(guardOutcome('keep', JSON.stringify({ ok: false, error: { message: 'line one\nline two' } })).text).toBe('line one line two')
    for (const out of ['', 'not json', '{}', JSON.stringify({ ok: false })]) expect(guardOutcome('on', out)).toEqual({ applied: false, text: GUARD_EXPIRED })
  })
})

describe('DIVE-10767: the relay', () => {
  test('an owner\'s undo runs the CLI once with the built argv and edits the card', async () => {
    const r = io(ok({ target: '203.0.113.9' }))
    expect(await relayGuardTap(`gu:7:${NONCE}`, OWNER, 'Root blocked 203.0.113.9', r.io)).toBe(true)
    expect(r.ran).toEqual([['guard', 'undo', '7', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json']])
    expect(r.edits).toEqual(['Root blocked 203.0.113.9\n\n✅ Undone: 203.0.113.9 can reach the server again.'])
    expect(r.answers).toEqual(['✅ Undone: 203.0.113.9 can reach the server again.'])
    expect(r.dropped()).toBe(0)
  })

  test('keep and turn on each run their own verb', async () => {
    const k = io(ok()), n = io(ok())
    await relayGuardTap(`gk:8:${NONCE}`, OWNER, 'card', k.io)
    await relayGuardTap(`gon:9:${NONCE}`, OWNER, 'card', n.io)
    expect(k.ran[0]!.slice(0, 3)).toEqual(['guard', 'keep', '8'])
    expect(n.ran[0]!.slice(0, 3)).toEqual(['guard', 'on', '--request=9'])
    expect(k.edits[0]).toBe('card\n\n✅ Kept.')
    expect(n.edits[0]).toBe('card\n\n✅ Turned on.')
  })

  test('a guest\'s tap runs nothing and is answered', async () => {
    for (const d of [`gu:7:${NONCE}`, `gk:7:${NONCE}`, `gon:7:${NONCE}`, 'gu:bad']) {
      const r = io(ok())
      expect(await relayGuardTap(d, GUEST, 'card', r.io)).toBe(true)
      expect(r.ran).toEqual([])
      expect(r.edits).toEqual([])
      expect(r.answers).toEqual([GUARD_NOT_OWNER])
    }
  })

  test('a malformed tap from the owner is answered and swallowed, nothing runs', async () => {
    const r = io(ok())
    expect(await relayGuardTap(`gu:7:${NONCE.slice(2)}`, OWNER, 'card', r.io)).toBe(true)
    expect(r.ran).toEqual([])
    expect(r.answers).toEqual([GUARD_EXPIRED])
  })

  test('a tapper id that is not digits runs nothing', async () => {
    const r = io(ok(), ['x y'])
    expect(await relayGuardTap(`gu:7:${NONCE}`, 'x y', 'card', r.io)).toBe(true)
    expect(r.ran).toEqual([])
    expect(r.answers).toEqual([GUARD_EXPIRED])
  })

  test('a refusal leaves the card alone and shows the CLI\'s line', async () => {
    const r = io(JSON.stringify({ ok: false, error: { message: 'That block was already undone.' } }))
    expect(await relayGuardTap(`gu:7:${NONCE}`, OWNER, 'card', r.io)).toBe(true)
    expect(r.edits).toEqual([])
    expect(r.answers).toEqual(['That block was already undone.'])
    expect(r.logs.length).toBe(1)
  })

  test('when Telegram refuses the edit the buttons are dropped; a card with no text too', async () => {
    const a = io(ok(), [OWNER], false), b = io(ok())
    await relayGuardTap(`gk:7:${NONCE}`, OWNER, 'card', a.io)
    await relayGuardTap(`gk:7:${NONCE}`, OWNER, undefined, b.io)
    expect(a.dropped()).toBe(1)
    expect(b.dropped()).toBe(1)
    expect(b.edits).toEqual([])
  })

  test('a button of another family is left to the router', async () => {
    const r = io(ok())
    expect(await relayGuardTap(`kn:1:allow:${NONCE}`, OWNER, 'card', r.io)).toBe(false)
    expect(r.ran.length + r.answers.length).toBe(0)
  })
})

describe('DIVE-10767: the Codex router', () => {
  function rig(stdout: string) {
    const bare: { args: string[]; ms: number }[] = [], sudo: string[][] = [], answers: (string | undefined)[] = [], edits: string[] = []
    const deps = {
      loadAccess: () => ({ allowFrom: [OWNER, GUEST], pending: {} }),
      saveAccess: () => {}, accessReqFile: '/nonexistent',
      run5dive: async () => ({ ok: true, data: {} }),
      sudo: async (args: string[]) => { sudo.push(args); return { code: 0, stdout: '', stderr: '' } },
      bare5dive: async (args: string[], ms: number) => { bare.push({ args, ms }); return stdout },
      notifyAgent: () => {}, buildTaskDetail: async () => ({ text: '' }), log: () => {},
    } as unknown as OwnerTapDeps
    const t = (data: string, uid: number): TapCtx => ({
      data, from: { id: uid }, chatId: String(uid), messageId: 1, messageText: 'card',
      answer: async x => { answers.push(x) }, edit: async x => { edits.push(x); return true }, dropButtons: async () => {}, reply: async () => {},
    })
    return { deps, t, bare, sudo, answers, edits }
  }

  test('the three prefixes are owned; an owner tap runs the bare CLI (no sudo) with a timeout', async () => {
    for (const d of [`gu:7:${NONCE}`, `gk:7:${NONCE}`, `gon:7:${NONCE}`, 'gu:junk']) expect(isOwnerTap(d)).toBe(true)
    const r = rig(ok({ target: '203.0.113.9' }))
    expect(await routeOwnerTap(r.t(`gu:7:${NONCE}`, 111), r.deps)).toBe(true)
    expect(r.bare).toEqual([{ args: ['guard', 'undo', '7', `--proof=${NONCE}`, '--by=telegram:111', '--json'], ms: 45_000 }])
    expect(r.sudo).toEqual([])
    expect(r.edits).toEqual(['card\n\n✅ Undone: 203.0.113.9 can reach the server again.'])
  })

  test('a guest on the allow list is refused as not the owner; a stranger as not authorized; nothing runs', async () => {
    const r = rig(ok())
    // 222 is allowed to write but is not an owner (no dm-owner marker in this fake access)
    const guest = rig(ok())
    guest.deps.loadAccess = () => ({ allowFrom: [OWNER, GUEST], pending: {}, owners: [OWNER] } as any)
    await routeOwnerTap(guest.t(`gk:7:${NONCE}`, 222), guest.deps)
    expect(guest.bare).toEqual([])
    await routeOwnerTap(r.t(`gk:7:${NONCE}`, 999), r.deps)
    expect(r.bare).toEqual([])
    expect(r.answers).toEqual(['Not authorized.'])
  })

  test('the nonce is never forwarded to the agent as an unknown tap', () => {
    for (const d of [`gu:7:${NONCE}`, `gk:7:${NONCE}`, `gon:7:${NONCE}`, 'gu:junk']) expect(forwardableTap(d)).toBe(false)
  })
})

describe('DIVE-10767: the wiring', () => {
  const claude = readFileSync(join(PLUGINS, 'telegram', 'server.ts'), 'utf8')
  const codexSrv = readFileSync(join(PLUGINS, 'telegram-codex', 'server.ts'), 'utf8')

  test('claude: the guard relay sits before the generic agent-keyboard bridge and spawns no sudo', () => {
    const at = claude.indexOf('relayGuardTap(data, senderId')
    expect(at).toBeGreaterThan(0)
    expect(at).toBeGreaterThan(claude.indexOf('relayKnockTap(data, senderId'))
    expect(at).toBeLessThan(claude.indexOf('parseConnectTap(data)'))
    const j = claude.indexOf('async function runGuardTap')
    const run = claude.slice(j, claude.indexOf('\n}\n', j))
    expect(run).toContain('execFileP(FIVEDIVE, args')
    expect(run).toContain('timeout:')
    expect(run).not.toContain('sudo')
  })

  test('codex: the bare runner is an execFile with no shell, a timeout and no sudo; the file ships', () => {
    const i = codexSrv.indexOf('function bare5diveTap')
    const fn = codexSrv.slice(i, codexSrv.indexOf('\n}\n', i))
    expect(fn).toContain("cp.execFile('5dive', args")
    expect(fn).toContain('timeout: timeoutMs')
    expect(fn).not.toMatch(/sudo|shell|exec\(/)
    expect(codexSrv).toContain('bare5dive: bare5diveTap')
    expect(readFileSync(join(PLUGINS, 'telegram-codex', 'package.json'), 'utf8')).toContain('"guardtap.ts"')
  })

  test('both copies are the same bytes', () => {
    expect(readFileSync(join(PLUGINS, 'telegram-codex', 'guardtap.ts'), 'utf8')).toBe(readFileSync(join(PLUGINS, 'telegram', 'guardtap.ts'), 'utf8'))
  })
})
