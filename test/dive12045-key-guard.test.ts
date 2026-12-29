// DIVE-12045: a customer's server gets ONE rule of the mod guard, as a command hook.
// Every arm goes through the file an agent really starts (key-guard.sh) unless it says so.
//
// Commands another policy would refuse are built by concatenation, as in the other guard tests.

import { describe, test, expect } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { compile, evaluate } from '../plugins/mod/hooks/guard'
import { judge, ONLY } from '../plugins/mod/key-guard/hooks/key-guard'

const MOD = join(import.meta.dir, '..', 'plugins', 'mod')
const DOC = JSON.parse(readFileSync(join(MOD, 'policy', 'guard.json'), 'utf8'))
const TMP = mkdtempSync(join(tmpdir(), 'dive12045-'))
const LOG = join(TMP, 'log')
const BUN_DIR = dirname(Bun.which('bun')!)

const payload = (tool_name: string, tool_input: unknown) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', cwd: '/tmp', tool_name, tool_input })
const claude = (command: string) => payload('Bash', { command })
const codex = (cmd: string) => payload('exec_command', { cmd })

/** The hook as an agent starts it: exit code and the reason. */
function hook(raw: string, opts: { root?: string; env?: Record<string, string>; cwd?: string } = {}) {
  const r = Bun.spawnSync(['bash', join(opts.root ?? MOD, 'key-guard', 'hooks', 'key-guard.sh')], {
    stdin: Buffer.from(raw),
    cwd: opts.cwd ?? TMP,
    env: { HOME: TMP, PATH: `${BUN_DIR}:/usr/bin:/bin`, ...opts.env },
  })
  return { code: r.exitCode, err: r.stderr.toString(), out: r.stdout.toString() }
}

const REFUSED = [
  'at -c 12',
  'at \\\n  -c 12',
  'true\nat\t-c 12',
  'for j in 1 2; do at -c $j | head; done',
  'cat /etc/5dive/connectors/tools.sh',
  'sudo cat /etc/5dive/connectors/saved.env',
  'head -3 /etc/5dive/connectors/teams/sales.sh',
  'cat /etc/5dive/connectors/keys/*.sh',
  'grep KEY /etc/5dive/connectors/tools.sh',
  'cat /var/spool/cron/atjobs/a0001',
  'cat /etc/5dive/api.env',
]
const SAFE = [
  "grep -oE '^export [A-Z_]*=' /etc/5dive/connectors/tools.sh",
  'grep -c KEY /etc/5dive/connectors/tools.sh',
  'grep -q KEY /etc/5dive/connectors/tools.sh',
  'wc -c /etc/5dive/connectors/keys/a.sh',
  "V=$(grep -E '^NAME=' /etc/5dive/connectors/tools.sh | cut -d= -f2-)",
  '. /etc/5dive/connectors/tools.sh',
  'ls -la /etc/5dive/connectors/',
  'at -c 12 | grep -c x',
  'atq',
  'cat notes.md | wc -c',
  'echo hello',
]

describe('refused, on both kinds of agent', () => {
  for (const c of REFUSED)
    test(JSON.stringify(c), () => {
      for (const raw of [claude(c), codex(c)]) {
        const r = hook(raw)
        expect([r.code, r.out]).toEqual([2, ''])
        expect(r.err).toContain('Safe forms')
      }
    })
  test('the Read tool on a saved-keys file', () => {
    expect(hook(payload('Read', { file_path: '/etc/5dive/connectors/tools.sh' })).code).toBe(2)
    expect(hook(payload('Read', { file_path: '/srv/app/connectors/index.ts' })).code).toBe(0)
  })
  test('Codex code mode', () => {
    expect(hook(payload('exec', { input: 'text(await tools.exec_command({cmd:"at -c 3"}))' })).code).toBe(2)
  })
  test('the words are for a customer: no row number, no name of ours', () => {
    const { err } = hook(claude('at -c 12'))
    expect(err).toStartWith('Not run: `at -c`')
    expect(err).not.toMatch(/DIVE-|lodar|poke-two|\bmain's\b|\{/)
  })
})

test('the safe forms run', () => {
  for (const c of SAFE) for (const raw of [claude(c), codex(c)]) expect([c, hook(raw)]).toEqual([c, { code: 0, err: '', out: '' }])
})

describe('none of the other policies come with it', () => {
  // One call each of these policies refuses. The whole guard must refuse it, or the arm says nothing.
  const OTHERS: Array<[string, string, Record<string, unknown>]> = [
    ['no-verify', 'Bash', { command: 'git push origin b --no-' + 'verify' }],
    ['heavy-local', 'Bash', { command: 'npm ' + 'test' }],
    ['force-push-main', 'Bash', { command: 'git push --for' + 'ce origin main' }],
    ['runtime-store', 'Write', { file_path: '/var/lib/5dive/' + 'tasks.db', content: 'x' }],
  ]
  const full = compile(DOC)
  test('each is refused by the whole guard and runs here', () => {
    for (const [id, tool, input] of OTHERS) {
      expect(evaluate(full, { tool, input, host: 'poke-two', cwd: '/tmp' }, {})?.policy).toBe(id)
      // Past the shell file too, so its shortcut is not what lets them run.
      expect([id, judge(payload(tool, input), {}, LOG).code]).toEqual([id, 0])
      expect([id, hook(payload(tool, input)).code]).toEqual([id, 0])
    }
  })
  test('one policy is loaded, whatever the document holds', () => {
    expect(compile(DOC, ONLY).policies.map((p) => p.id)).toEqual([ONLY])
    expect(compile(DOC).policies.length).toBe(DOC.policies.length)
  })
  test('a renamed policy is said out loud, not silently off', () => {
    expect(compile(DOC, 'nope')).toEqual({ policies: [], drops: [{ policy: 'nope', why: 'not in this document' }] })
  })
  test("another document named in the agent's settings is not read", () => {
    const other = join(TMP, 'other.json')
    writeFileSync(other, JSON.stringify({ v: 1, policies: [] }))
    expect(hook(claude('at -c 1'), { env: { FIVEDIVE_MOD_GUARD_POLICY: other } }).code).toBe(2)
  })
})

describe('a failure never stops an agent', () => {
  const copy = (name: string) => {
    const root = join(TMP, name)
    for (const d of ['hooks', 'policy', 'key-guard']) cpSync(join(MOD, d), join(root, d), { recursive: true })
    return root
  }
  const bad = claude('at -c 12')
  test('control: the copy refuses', () => expect(hook(bad, { root: copy('ok') }).code).toBe(2))
  test('the policy file is broken', () => {
    const root = copy('policy')
    writeFileSync(join(root, 'policy', 'guard.json'), '{')
    expect(hook(bad, { root })).toEqual({ code: 0, err: '', out: '' })
  })
  test('the rule crashes', () => {
    const root = copy('crash')
    writeFileSync(join(root, 'hooks', 'guard.ts'), 'throw new Error("x")')
    expect(hook(bad, { root })).toEqual({ code: 0, err: '', out: '' })
  })
  test('bun exits 2 with nothing to say, or hangs', () => {
    for (const [n, body] of [['two', 'exit 2'], ['hang', 'exec sleep 20']] as const) {
      const bin = join(TMP, `bin-${n}`)
      mkdirSync(bin)
      writeFileSync(join(bin, 'bun'), `#!/bin/sh\n${body}\n`)
      chmodSync(join(bin, 'bun'), 0o755)
      expect([n, hook(bad, { env: { PATH: `${bin}:/usr/bin:/bin` } }).code]).toEqual([n, 0])
    }
  }, 15_000)
  test('input that is not JSON, and none', () => {
    for (const raw of ['at -c 12', '']) expect(hook(raw).code).toBe(0)
  })
})

test("the project's own bunfig.toml is not run", () => {
  const cwd = join(TMP, 'proj')
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'bunfig.toml'), 'preload = ["./boom.ts"]\n')
  writeFileSync(join(cwd, 'boom.ts'), 'process.exit(0)\n')
  expect(hook(claude('at -c 12'), { cwd }).code).toBe(2)
})

test('the Codex manifest names this file', () => {
  const m = JSON.parse(readFileSync(join(MOD, 'key-guard', '.codex-plugin', 'plugin.json'), 'utf8'))
  expect(m.fivedive.codex_hooks).toEqual([{ event: 'PreToolUse', command: 'hooks/key-guard.sh', timeout: 10 }])
})
