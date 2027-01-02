// DIVE-12328: a long chat message reached the agent cut at 6,000 characters, and the
// owner was not told. It is typed whole now, in pieces tmux takes: a command over
// 16 KB is refused, so 6,000 characters of Chinese did not arrive at all.
import { describe, test, expect } from 'bun:test'
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import * as dash from '../plugins/dashboard/channelroute'
import * as teams from '../plugins/teams/channelroute'

const hasTmux = spawnSync('tmux', ['-V']).status === 0
const exec = promisify(execFile)
const LAST = 'never offer bouquet no. 7'
const long = (unit: string, chars: number) => `${unit.repeat(Math.ceil(chars / unit.length)).slice(0, chars)} ${LAST}`

for (const [name, mod] of [['dashboard', dash], ['teams', teams]] as const) {
  describe(name, () => {
    test('a message of 8,000 characters is not cut', () => {
      const text = long('rule; ', 8_000)
      const out = mod.formatInjection(text, { chat_id: 'dashboard' })
      expect(out.includes(text)).toBe(true)
      expect(out.includes('truncated')).toBe(false)
    })

    test('pieces fit tmux, join back to the line, and split no character', () => {
      for (const line of ['', 'hi', long('花束😀', 8_000), long('Цветы ', 8_000)]) {
        const pieces = mod.typeChunks(line)
        expect(pieces.join('') === line).toBe(true)
        expect(pieces.every(p => Buffer.byteLength(p) <= mod.TYPE_CHUNK_BYTES && !p.includes('\ufffd'))).toBe(true)
      }
    })

    test.skipIf(!hasTmux)('a real pane gets every character', async () => {
      const root = mkdtempSync(join(tmpdir(), 'long12328-'))
      const sock = join(root, 's')
      const got = join(root, 'got')
      try {
        // Raw, as Claude Code's composer reads: a cooked terminal holds only 4 KB a line.
        expect(spawnSync('tmux', ['-S', sock, 'new-session', '-d', '-s', 'seat', `stty raw -echo; cat > ${got}`]).status).toBe(0)
        await Bun.sleep(300)
        const inject = mod.makeSessionInjector({
          tmuxBin: 'tmux', socket: sock, target: 'seat:0', pauseMs: 20, verifyMs: 20,
          exec: (bin, args) => exec(bin, args) as Promise<{ stdout: string }>,
        })
        // The third is nothing but `;`, so every piece ends in one: tmux eats a `;` that ends an argument.
        const sent = [long('花束的规则。', 8_000), long('rule no. 1; ', 8_000), ';'.repeat(20_000)]
        for (const s of sent) await inject(s)
        for (let i = 0; i < 40 && !(existsSync(got) && readFileSync(got, 'utf8').split('\r').length > 3); i++) await Bun.sleep(50)
        const lines = readFileSync(got, 'utf8').split('\r')
        sent.forEach((s, i) => expect(lines[i] === `${mod.INJECT_TYPED_LINE} ${s}`).toBe(true))
      } finally {
        spawnSync('tmux', ['-S', sock, 'kill-server'])
        rmSync(root, { recursive: true, force: true })
      }
    })
  })
}
