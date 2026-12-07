// DIVE-10124: a message typed into a seat's pane while a Claude Code dialog
// holds it was eaten — the injector's Enter answered the dialog ("Not now") and
// the text was gone. Claude Code 2.1.337 opens one when a plugin is installed
// while the session is open ("Turn on the plugin browser@5dive-browser? …");
// DIVE-5255's first-boot auto-mode question was the same class.
//
// The injector now types nothing and presses no Enter while a dialog shows:
// it waits for the dialog to close, Escapes it once if it does not, and throws
// PaneDialogOpen (nothing submitted) if it still holds — and the dashboard,
// whose rows are acked only on a push, leaves that one unacked.
import { describe, test, expect } from 'bun:test'
import { spawnSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as tg from '../plugins/telegram/channelroute'
import * as dash from '../plugins/dashboard/channelroute'
import * as teams from '../plugins/teams/channelroute'

// The plugin dialog as the incident pane showed it, cursor on the default.
const DIALOG = [
  '  Turn on the plugin browser@5dive-browser?',
  '  It was installed while this session was open.',
  '',
  '❯ 1. Not now',
  '  2. Turn it on',
  '  3. Chat about this',
].join('\n')
const EMPTY = 'history\n────────\n❯ \n────────\n  ⏵⏵ bypass permissions on'

const MODULES = [['telegram', tg], ['dashboard', dash], ['teams', teams]] as const

describe('paneDialogOpen reads the position, not the presence', () => {
  for (const [name, m] of MODULES) {
    test(`${name}: an open dialog, a plain composer, a quoted dialog above the composer`, () => {
      expect(m.paneDialogOpen(DIALOG)).toBe(true)
      expect(m.paneDialogOpen('x\n❯ \x1b[1m1. Not now\x1b[0m\n  2. Turn it on')).toBe(true)
      expect(m.paneDialogOpen(EMPTY)).toBe(false)
      expect(m.paneDialogOpen(`${DIALOG}\n● Quoted that dialog above.\n❯ `)).toBe(false)
      expect(m.paneDialogOpen(`❯ ${m.INJECT_TYPED_LINE} <channel`)).toBe(false)
      expect(m.paneDialogOpen('❯ 10 things to fix')).toBe(false)
      expect(m.paneDialogOpen('no composer on this pane')).toBe(false)
    })
  }
})

// A fake pane: `screens` is what each capture returns in turn (the last one
// repeats); every send-keys is recorded.
function fakePane(screens: string[]) {
  const keys: string[][] = []
  const logs: string[] = []
  let i = 0
  const exec = async (_bin: string, args: string[]) => {
    if (args.includes('capture-pane')) return { stdout: screens[Math.min(i++, screens.length - 1)]! }
    keys.push(args.slice(args.indexOf('-t') + 2))
    return { stdout: '' }
  }
  return { keys, logs, exec, log: (l: string) => logs.push(l) }
}

describe('the injector and an open dialog', () => {
  for (const [name, m] of MODULES) {
    const make = (p: ReturnType<typeof fakePane>) => m.makeSessionInjector({
      tmuxBin: 'tmux', socket: '', target: 'agent-x:0', exec: p.exec, log: p.log,
      pauseMs: 0, verifyMs: 0, dialogWaitMs: 40, dialogPollMs: 5,
    })

    test(`${name}: a dialog that closes on its own — no Escape, then typed and submitted`, async () => {
      const p = fakePane([DIALOG, DIALOG, EMPTY])
      await make(p)('hello')
      expect(p.keys).toEqual([['-l', '--', `${m.INJECT_TYPED_LINE} `], ['-l', '--', 'hello'], ['Enter']])
      expect(p.logs.join('\n')).toContain('the dialog closed')
    })

    test(`${name}: a dialog nobody closes — one Escape, then the message goes in`, async () => {
      const screens = Array(200).fill(DIALOG)
      const p = fakePane(screens)
      const run = make(p)('hello')
      // Close it once the Escape is pressed.
      const watch = setInterval(() => { if (p.keys.some(k => k[0] === 'Escape')) screens.fill(EMPTY) }, 1)
      try { await run } finally { clearInterval(watch) }
      expect(p.keys[0]).toEqual(['Escape'])
      expect(p.keys.slice(1)).toEqual([['-l', '--', `${m.INJECT_TYPED_LINE} `], ['-l', '--', 'hello'], ['Enter']])
      expect(p.logs.join('\n')).toContain('pressed Escape')
    })

    test(`${name}: a dialog that survives the Escape — nothing typed, no Enter, PaneDialogOpen`, async () => {
      const p = fakePane([DIALOG])
      const err = await make(p)('hello').catch(e => e)
      expect(err).toBeInstanceOf(m.PaneDialogOpen)
      expect(p.keys).toEqual([['Escape']])
    })

    test(`${name}: a dialog that opens while we type — no Enter, PaneDialogOpen`, async () => {
      const p = fakePane([EMPTY, DIALOG])
      const err = await make(p)('hello').catch(e => e)
      expect(err).toBeInstanceOf(m.PaneDialogOpen)
      expect(p.keys.some(k => k[0] === 'Enter')).toBe(false)
    })

    test(`${name}: no dialog — exactly the old keystrokes, no Escape`, async () => {
      const p = fakePane([EMPTY])
      await make(p)('hello')
      expect(p.keys).toEqual([['-l', '--', `${m.INJECT_TYPED_LINE} `], ['-l', '--', 'hello'], ['Enter']])
      expect(p.logs).toEqual([])
    })
  }

  test('a held message does not let the next one jump the queue', async () => {
    const screens = [DIALOG, DIALOG, EMPTY]
    const p = fakePane(screens)
    const inject = tg.makeSessionInjector({
      tmuxBin: 'tmux', socket: '', target: 't', exec: p.exec, pauseMs: 0, verifyMs: 0, dialogWaitMs: 40, dialogPollMs: 5,
    })
    await Promise.all([inject('A'), inject('B')])
    expect(p.keys.filter(k => k[0] === '-l' && !k[2]!.startsWith('[')).map(k => k[2])).toEqual(['A', 'B'])
  })
})

describe('against a real tmux: a pane that opens with a dialog', () => {
  const hasTmux = spawnSync('tmux', ['-V']).status === 0
  test.skipIf(!hasTmux)('the dialog gets an Escape, never our text or our Enter; the message arrives whole after it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlg-'))
    const sock = join(dir, 'sock')
    const out = join(dir, 'out')
    const key = join(dir, 'key')
    const script = join(dir, 'pane.sh')
    // Draws the dialog, takes ONE key (what answered it), then a composer that
    // writes the next submitted line to `out`.
    writeFileSync(script, [
      '#!/bin/bash',
      "printf '  Turn on the plugin browser@5dive-browser?\\n\\n\\xe2\\x9d\\xaf 1. Not now\\n  2. Turn it on\\n'",
      `IFS= read -rsn1 k; printf '%q' "$k" > ${key}`,
      "clear; printf '\\xe2\\x9d\\xaf '",
      `stty -echo; IFS= read -r line; printf '%s\\n' "$line" > ${out}`,
      'sleep 5',
    ].join('\n'))
    chmodSync(script, 0o755)
    try {
      expect(spawnSync('tmux', ['-S', sock, 'new-session', '-d', '-s', 't', script]).status).toBe(0)
      await new Promise(r => setTimeout(r, 300))
      const logs: string[] = []
      const inject = dash.makeSessionInjector({
        tmuxBin: 'tmux', socket: sock, target: 't:0', pauseMs: 50, verifyMs: 150,
        dialogWaitMs: 300, dialogPollMs: 50, log: l => logs.push(l),
        exec: (bin, args) => promisify(execFile)(bin, args),
      })
      await inject('hi from the owner')
      const deadline = Date.now() + 3000
      while (Date.now() < deadline && !existsSync(out)) await new Promise(r => setTimeout(r, 50))
      expect(readFileSync(key, 'utf8')).toBe("$'\\E'")
      expect(readFileSync(out, 'utf8')).toBe(`${dash.INJECT_TYPED_LINE} hi from the owner\n`)
      expect(logs.join('\n')).toContain('pressed Escape')
    } finally {
      spawnSync('tmux', ['-S', sock, 'kill-server'])
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('dashboard server.ts wiring', () => {
  const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'dashboard', 'server.ts'), 'utf8')
  test('a held message is thrown, not handed to the notification a refused seat drops', () => {
    const router = src.slice(src.indexOf('async function deliverToSession('), src.indexOf('function injectIntoSession('))
    const held = router.indexOf('if (err instanceof PaneDialogOpen)')
    expect(held).toBeGreaterThan(0)
    expect(router.slice(held, router.indexOf('falling back to the channel notification'))).toContain('throw err')
  })
  test('the pending push acks only after deliverInbound returns, so a throw leaves the row unacked', () => {
    const push = src.slice(src.indexOf('await deliverInbound(`dashboard:pending:'))
    expect(push.indexOf('acked.push(m.id)')).toBeLessThan(push.indexOf('} catch (err) {'))
    expect(push.slice(push.indexOf('} catch (err) {'), push.indexOf('if (acked.length === 0)'))).not.toContain('acked.push')
  })
})
