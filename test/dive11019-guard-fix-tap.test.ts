// DIVE-11019: the owner's "Apply the fix" tap (gfx:<rid>:<nonce32>) for a fix
// Root offered with `5dive guard fix`. Same bridge as gu:/gk:/gon:
// (test/dive10767-guard-tap.test.ts): owners only, argv with no sudo, the CLI
// checks the proof. Both bridges carry the shape (codex routers included).
import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseGuardTap, guardArgs, guardOutcome, relayGuardTap, GFX_RE, GON_RE, GUARD_EXPIRED } from '../plugins/telegram/guardtap.ts'
import { isOwnerTap } from '../plugins/telegram-codex/owner-taps.ts'
import { SYSTEM_TAP_RE } from '../plugins/telegram-codex/taps.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const NONCE = '0123456789abcdef0123456789abcdef'
const OWNER = '111'

function io(stdout: string, owners = [OWNER]) {
  const ran: string[][] = [], answers: string[] = [], edits: string[] = []
  return {
    ran, answers, edits,
    io: {
      isOwner: (uid: string) => owners.includes(uid),
      run: async (a: string[]) => { ran.push(a); return stdout },
      answer: async (t: string) => { answers.push(t) },
      edit: async (t: string) => { edits.push(t); return true },
      dropButtons: async () => {},
      log: () => {},
    },
  }
}

describe('DIVE-11019: the Apply the fix button', () => {
  test('gfx: parses to its own op; a malformed gfx: is ours and never a tap; other shapes are not fix', () => {
    expect(parseGuardTap(`gfx:42:${NONCE}`)).toEqual({ op: 'fix', id: '42', nonce: NONCE })
    for (const d of [`gfx:42:${NONCE.toUpperCase()}`, `gfx:42:${NONCE}x`, 'gfx:', `gfx:x:${NONCE}`]) expect(parseGuardTap(d)).toBe('malformed')
    expect(GFX_RE.test(`gon:42:${NONCE}`)).toBe(false)
    expect(GON_RE.test(`gfx:42:${NONCE}`)).toBe(false)
    expect(`gfx:${'9'.repeat(12)}:${NONCE}`.length).toBeLessThanOrEqual(64)
  })

  test('the argv is guard fix --request=<rid> with the proof, the tapper and --json; no sudo', () => {
    expect(guardArgs({ op: 'fix', id: '42', nonce: NONCE }, OWNER))
      .toEqual(['guard', 'fix', '--request=42', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json'])
  })

  test('the outcome names what is now blocked; a refusal shows the CLI line', () => {
    expect(guardOutcome('fix', JSON.stringify({ ok: true, data: { target: '8081/tcp' } })).text).toBe('✅ Fixed: 8081/tcp is blocked until you tap Undo.')
    expect(guardOutcome('fix', JSON.stringify({ ok: true, data: {} })).text).toBe('✅ Fixed.')
    expect(guardOutcome('fix', JSON.stringify({ ok: false, error: { message: 'Request #42 was already answered.' } })))
      .toEqual({ applied: false, text: 'Request #42 was already answered.' })
    expect(guardOutcome('fix', '').text).toBe(GUARD_EXPIRED)
  })

  test('an owner tap runs the CLI once and edits the card; a guest tap runs nothing', async () => {
    const r = io(JSON.stringify({ ok: true, data: { target: '8081/tcp' } }))
    expect(await relayGuardTap(`gfx:42:${NONCE}`, OWNER, 'Root found: an open admin page', r.io)).toBe(true)
    expect(r.ran).toEqual([['guard', 'fix', '--request=42', `--proof=${NONCE}`, `--by=telegram:${OWNER}`, '--json']])
    expect(r.edits).toEqual(['Root found: an open admin page\n\n✅ Fixed: 8081/tcp is blocked until you tap Undo.'])
    const g = io('{}')
    expect(await relayGuardTap(`gfx:42:${NONCE}`, '222', 'card', g.io)).toBe(true)
    expect(g.ran).toEqual([])
  })

  test('the codex bridge owns gfx: as an owner tap and a system button, and its guardtap copy is byte-identical', () => {
    expect(isOwnerTap(`gfx:42:${NONCE}`)).toBe(true)
    expect(SYSTEM_TAP_RE.test(`gfx:42:${NONCE}`)).toBe(true)
    expect(readFileSync(join(PLUGINS, 'telegram-codex', 'guardtap.ts'), 'utf8')).toBe(readFileSync(join(PLUGINS, 'telegram', 'guardtap.ts'), 'utf8'))
  })
})
