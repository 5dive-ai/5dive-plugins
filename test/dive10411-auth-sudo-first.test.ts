// DIVE-10411: /login timed out on every box. The bridge ran `5dive agent auth poll`
// as the seat first and escalated only on {ok:false}; the seat cannot write the
// root-owned session and the CLI still printed {ok:true, state:pending_url}, so
// sudo never ran and no link was ever scraped. The sign-in verbs now go sudo FIRST.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFiveRunner, type ExecFn } from '../plugins/telegram/cliexec.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const read = (p: string) => readFileSync(join(PLUGINS, p, 'server.ts'), 'utf8')

const STALE = JSON.stringify({ ok: true, data: { state: 'pending_url', url: null } })
const LIVE = JSON.stringify({ ok: true, data: { state: 'awaiting_code', url: 'https://claude.ai/oauth/x' } })
const denial = () => Object.assign(new Error('sudo failed'), { stderr: 'sudo: a password is required\n', stdout: '' })

// Fake box: the seat's uid sees the stale answer, root sees the live one.
function box(sudoWorks: boolean) {
  const calls: string[] = []
  const exec: ExecFn = async (file, args) => {
    calls.push(file === 'sudo' ? 'sudo' : 'plain')
    if (file === 'sudo') {
      if (!sudoWorks) throw denial()
      return { stdout: LIVE, stderr: '' }
    }
    return { stdout: STALE, stderr: 'meta.json.tmp: Permission denied' }
  }
  return { calls, runner: createFiveRunner({ execFile: exec, sudoBin: 'sudo', fiveBin: '/usr/local/bin/5dive' }) }
}
const POLL = ['agent', 'auth', 'poll', 'sid', '--json']
const accept = (out: string) => JSON.parse(out).ok !== false

describe('runSudoFirst', () => {
  test('the bug: unprivileged-first run keeps the stale pending_url and never spawns sudo', async () => {
    const { calls, runner } = box(true)
    const r = await runner.run(POLL, {}, accept)
    expect(JSON.parse(r.stdout).data.state).toBe('pending_url')
    expect(calls).toEqual(['plain'])
  })
  test('the fix: sudo answers first and the link comes back', async () => {
    const { calls, runner } = box(true)
    const r = await runner.runSudoFirst(POLL, {})
    expect(r).toMatchObject({ ok: true, via: 'sudo', sudoSpawned: true })
    expect(JSON.parse(r.stdout).data.url).toContain('https://')
    expect(calls).toEqual(['sudo'])
  })
  test('a seat sudo refuses falls back to the bare binary, and sudo is never spawned again', async () => {
    const { calls, runner } = box(false)
    const r1 = await runner.runSudoFirst(POLL, {})
    expect(r1).toMatchObject({ ok: true, via: 'plain', sudoSpawned: true })
    expect(runner.sudoDenied()).toBe(true)
    await runner.runSudoFirst(POLL, {})
    expect(calls).toEqual(['sudo', 'plain', 'plain'])
  })
  test("root's own no stands: a non-zero exit with an envelope is returned, not retried unprivileged", async () => {
    const calls: string[] = []
    const env = JSON.stringify({ ok: false, error: { message: 'no such session' } })
    const exec: ExecFn = async (file) => {
      calls.push(file)
      throw Object.assign(new Error('exit 1'), { stdout: env, stderr: '' })
    }
    const r = await createFiveRunner({ execFile: exec, sudoBin: 'sudo', fiveBin: '5dive' }).runSudoFirst(POLL, {})
    expect(r.ok).toBe(false)
    expect(r.stdout).toBe(env)
    expect(calls).toEqual(['sudo'])
  })
})

describe('every bridge sends the sign-in verbs sudo-first', () => {
  test('telegram: authStart/Poll/Submit/Cancel all read through readAuthJson → runSudoFirst', () => {
    const s = read('telegram')
    const blk = s.slice(s.indexOf('async function readAuthJson('), s.indexOf('// Poll `auth poll` on a backoff'))
    expect(blk).toContain('fiveRunner().runSudoFirst(')
    for (const fn of ['authStart', 'authPoll', 'authSubmit', 'authCancel']) {
      const body = blk.slice(blk.indexOf(`async function ${fn}(`)).split('\n}\n')[0]
      expect(body).toContain('readAuthJson(')
      expect(body).not.toContain('read5diveJson(')
    }
  })
  for (const p of ['telegram-codex', 'telegram-grok', 'telegram-agy', 'telegram-opencode']) {
    test(`${p}: no 'agent auth' call goes through the unprivileged-first run5dive`, () => {
      const s = read(p)
      expect(s).not.toMatch(/run5dive\(\['agent', 'auth'/)
      expect((s.match(/run5diveSudoFirst\(\['agent', 'auth'/g) ?? []).length).toBe(5) // DIVE-10412 adds the boot-time cancel of a timed-out sign-in
      const fn = s.slice(s.indexOf('function run5diveSudoFirst('))
      // sudo is tried before the bare binary, and the bare binary only after a denial
      expect(fn.indexOf("cp.execFile('sudo'")).toBeLessThan(fn.indexOf('SUDO_DENIED_5DIVE = true'))
      expect(fn).toContain('if (SUDO_DENIED_5DIVE) return plain()')
    })
  }
})
