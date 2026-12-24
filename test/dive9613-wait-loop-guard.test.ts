// DIVE-9613: a seat paired to its owner must not go deaf inside one long
// foreground wait loop. The telegram plugin's PreToolUse hook
// hooks/wait-loop-guard.ts refuses a foreground Bash wait (a sleep loop, a
// long bare sleep, a CI watch) longer than 60 s when access.json pairs the
// seat to someone. Background calls, short waits, unpaired seats and non-wait
// commands with a timeout of 120 s or less pass. DIVE-11508: a longer timeout is
// refused whatever the command says.

import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyWait, longForeground } from '../plugins/telegram/hooks/lib/wait-loop'

const ROOT = join(import.meta.dir, '..', 'plugins', 'telegram')
const HOOK = join(ROOT, 'hooks', 'wait-loop-guard.ts')

// The exact command marketing ran on 2026-11-30 (6m56s, lodar unanswered).
const MARKETING =
  'for i in $(seq 1 38); do if bash scripts/copy_grade.sh check DIVE-9592 2>/dev/null | grep -q graded || 5dive task show DIVE-9592 | grep -q "status = delivered"; then echo landed; break; fi; sleep 15; done'

let paired: string, unpaired: string
beforeAll(() => {
  paired = mkdtempSync(join(tmpdir(), 'dive9613-p-'))
  writeFileSync(join(paired, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['12345'], groups: {} }))
  unpaired = mkdtempSync(join(tmpdir(), 'dive9613-u-'))
  writeFileSync(join(unpaired, 'access.json'), JSON.stringify({ dmPolicy: 'pairing', allowFrom: [], groups: {} }))
})
afterAll(() => {
  rmSync(paired, { recursive: true, force: true })
  rmSync(unpaired, { recursive: true, force: true })
})

function run(state: string, input: Record<string, unknown>, tool = 'Bash'): { denied: boolean; reason: string; status: number | null } {
  const r = spawnSync('bun', [HOOK], {
    input: JSON.stringify({ tool_name: tool, tool_input: input }),
    env: { ...process.env, TELEGRAM_STATE_DIR: state },
    encoding: 'utf8',
    timeout: 10_000,
  })
  const out = r.stdout.trim()
  if (!out) return { denied: false, reason: '', status: r.status }
  const j = JSON.parse(out)
  return {
    denied: j.hookSpecificOutput?.permissionDecision === 'deny',
    reason: j.hookSpecificOutput?.permissionDecisionReason ?? '',
    status: r.status,
  }
}

describe('the hook, end to end (accept criteria)', () => {
  test('the exact marketing command is refused in the foreground on a paired seat', () => {
    const r = run(paired, { command: MARKETING, description: 'Waiting up to ~10 min for the r4 grade' })
    expect(r.status).toBe(0)
    expect(r.denied).toBe(true)
    expect(r.reason).toContain('deaf to your owner')
    expect(r.reason).toContain('run_in_background')
  })

  test('the same command with run_in_background passes', () => {
    expect(run(paired, { command: MARKETING, run_in_background: true }).denied).toBe(false)
  })

  test('a short sleep loop (60 s total or less) passes', () => {
    expect(run(paired, { command: 'for i in $(seq 1 4); do curl -sf localhost:3000 && break; sleep 15; done' }).denied).toBe(false)
    expect(run(paired, { command: 'for i in 1 2 3; do sleep 5; done' }).denied).toBe(false)
  })

  test('an unpaired seat is not affected', () => {
    expect(run(unpaired, { command: MARKETING }).denied).toBe(false)
  })

  test('negative control: a long command that is not a wait (a ~90 s single-file test run) is not refused', () => {
    expect(run(paired, { command: 'bun test test/dive5419-typing-status.test.ts', timeout: 120_000 }).denied).toBe(false)
    expect(run(paired, { command: 'timeout 120 bun test test/dive5419-typing-status.test.ts' }).denied).toBe(false)
  })

  test('other tools pass, and a malformed payload allows the call', () => {
    expect(run(paired, { command: MARKETING }, 'Read').denied).toBe(false)
    const r = spawnSync('bun', [HOOK], { input: 'not json', env: { ...process.env, TELEGRAM_STATE_DIR: paired }, encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  test('hooks.json wires the guard on Bash, before the status label', () => {
    const hooks = JSON.parse(readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8'))
    const pre = hooks.hooks.PreToolUse as Array<{ matcher?: string; hooks: Array<{ command: string }> }>
    const entry = pre.find((e) => e.hooks.some((h) => h.command.endsWith('/hooks/wait-loop-guard.ts')))
    expect(entry?.matcher).toBe('Bash')
  })
})

// DIVE-11508: 2026-12-24 07:21Z. The wait is inside a script on another
// host, so no word in the command gives it away; only the timeout does.
describe('DIVE-11508: a foreground call asking for over 120 s is refused, whatever it runs', () => {
  const REMOTE_WAIT = "ssh qa 'python3 run131.py wait 14097 540'"

  test('the command itself is not recognised as a wait (why the timeout rule exists)', () => {
    expect(classifyWait(REMOTE_WAIT, 580_000)).toEqual({ wait: false })
  })
  test('refused at 580000 and 520000, and the text names both ways out', () => {
    for (const timeout of [580_000, 520_000]) {
      const r = run(paired, { command: REMOTE_WAIT, timeout })
      expect(r.status).toBe(0)
      expect(r.denied).toBe(true)
      expect(r.reason).toContain(`${timeout / 1000} s timeout`)
      expect(r.reason).toContain('run_in_background: true')
      expect(r.reason).toContain('120000 ms or less')
    }
  })
  test('passes in the background, at 120000, with no timeout, and on an unpaired seat', () => {
    expect(run(paired, { command: REMOTE_WAIT, timeout: 580_000, run_in_background: true }).denied).toBe(false)
    expect(run(paired, { command: REMOTE_WAIT, timeout: 120_000 }).denied).toBe(false)
    expect(run(paired, { command: REMOTE_WAIT }).denied).toBe(false)
    expect(run(unpaired, { command: REMOTE_WAIT, timeout: 580_000 }).denied).toBe(false)
  })
  test('a long build is refused too; the limit is exact', () => {
    expect(run(paired, { command: 'npm run build', timeout: 300_000 }).denied).toBe(true)
    expect(longForeground(120_000)).toBe(false)
    expect(longForeground(120_001)).toBe(true)
    expect(longForeground(undefined)).toBe(false)
  })
  test('a recognised wait keeps its own text and its 60 s limit', () => {
    expect(run(paired, { command: MARKETING, timeout: 580_000 }).reason).toContain('is a wait')
    expect(run(paired, { command: MARKETING, timeout: 120_000 }).denied).toBe(true)
  })
})

describe('classifyWait', () => {
  const wait = (c: string, t?: number) => classifyWait(c, t).wait
  test('sleep loops: bounded by iterations × sleep', () => {
    expect(classifyWait(MARKETING)).toMatchObject({ wait: true, seconds: 570 })
    expect(wait('for i in {1..10}; do sleep 10; done')).toBe(true)
    expect(wait('for i in {1..6}; do sleep 10; done')).toBe(false)
    expect(wait('for ((i=0; i<20; i++)); do sleep 5; done')).toBe(true)
    expect(wait('for i in $(seq 1 2 40); do sleep 5; done')).toBe(true) // 20 × 5
    expect(wait('for i in $(seq 1 30); do sleep 1m; done')).toBe(true)
  })
  test('unbounded loops: while/until/globbed for with a sleep are waits', () => {
    expect(wait('while ! curl -sf localhost:3000; do sleep 2; done')).toBe(true)
    expect(wait('until gh pr view 12 --json state | grep -q MERGED; do sleep 30; done')).toBe(true)
    expect(wait("bash -c 'while true; do check && break; sleep 5; done'")).toBe(true)
  })
  test('a bound shorter than 60 s lets it run: leading timeout, or the Bash tool timeout', () => {
    expect(wait('timeout 30 bash -c "until curl -sf x; do sleep 1; done"')).toBe(false)
    expect(wait('timeout 300 bash -c "until curl -sf x; do sleep 1; done"')).toBe(true)
    expect(wait('while ! curl -sf x; do sleep 1; done', 45_000)).toBe(false)
    expect(wait('while ! curl -sf x; do sleep 1; done', 600_000)).toBe(true)
  })
  test('bare sleeps and CI watches', () => {
    expect(wait('sleep 300')).toBe(true)
    expect(wait('sleep 5 && ls')).toBe(false)
    expect(wait('gh run watch 123')).toBe(true)
    expect(wait('gh pr checks 42 --watch')).toBe(true)
    expect(wait('gh pr checks 42')).toBe(false)
  })
  test('not waits: loops without sleep, long work, the word sleep in a path', () => {
    expect(wait('for f in *.ts; do bun test $f; done')).toBe(false)
    expect(wait('npm run build')).toBe(false)
    expect(wait('cat docs/sleep-notes.md; grep -rn sleeping src')).toBe(false)
    expect(wait('')).toBe(false)
  })
})

// DIVE-10114: the word "sleep" in an argument, or a python/JS `for` in a
// heredoc body, read as an endless wait and refused calls that never wait.
describe('DIVE-10114: the word sleep and a non-shell for are not waits', () => {
  const wait = (c: string, t?: number) => classifyWait(c, t).wait
  // (a) teal-fox 2026-12-06: a python heredoc scanning transcripts.
  const PY_SCAN = String.raw`sudo python3 - <<'EOF'
import glob, re
for f in glob.glob('/home/*/.claude/projects/*/*.jsonl'):
    s = open(f).read()
    if re.search(r'sleep \\d{2,}',s): print(f)
EOF`
  // (b) teal-fox 2026-12-07: the word in a --title argument.
  const LEDGER = '~/bin/5dive-bug-ledger check --cmd "x" --err "y" --title "the word sleep inside a regex string"'
  // main 2026-12-07 (DIVE-10101): a heredoc that only WRITES a .mts file.
  const MTS = String.raw`cat > /tmp/scan.mts <<'EOF'
for (const f of files) {
  if (/sleep \d/.test(f)) n++
}
const pat = 'sleep \\d'
EOF`

  test('accept 1: (a), (b) and the .mts heredoc are not waits', () => {
    expect(classifyWait(PY_SCAN)).toEqual({ wait: false })
    expect(classifyWait(LEDGER)).toEqual({ wait: false })
    expect(classifyWait(MTS)).toEqual({ wait: false })
  })
  test('the hook lets (a), (b) and the .mts heredoc run on a paired seat', () => {
    for (const command of [PY_SCAN, LEDGER, MTS]) expect(run(paired, { command }).denied).toBe(false)
  })
  test('a python/JS for does not make a later short sleep "inside a loop"', () => {
    expect(wait(`${PY_SCAN}\nsleep 30`)).toBe(false)
    expect(wait(`${MTS}\nsleep 30`)).toBe(false)
  })
  test('accept 2: real waits still refuse — durations, expansions, sleep infinity', () => {
    expect(classifyWait('for i in $(seq 1 38); do gh pr view 1; sleep 15; done')).toMatchObject({ wait: true, seconds: 570 })
    expect(classifyWait('while true; do x; sleep $D; done')).toMatchObject({ wait: true, seconds: Infinity })
    expect(wait('while true; do x; sleep "$D"; done')).toBe(true)
    expect(wait('while true; do x; sleep ${D}; done')).toBe(true)
    expect(wait('sleep $(( 2 * 60 ))')).toBe(true)
    expect(wait('sleep `cat delay`')).toBe(true)
    expect(wait('sleep 120')).toBe(true)
    expect(wait('sleep "120"')).toBe(true)
    expect(wait('sleep infinity')).toBe(true)
    expect(wait('while true; do x; sleep .5; done')).toBe(true)
    expect(wait("bash -c 'for i in $(seq 1 30); do x; sleep 15)'")).toBe(true)
    expect(wait('gh run watch 123')).toBe(true)
  })
  test('a real shell loop after a heredoc still counts', () => {
    expect(wait(`${MTS}\nfor i in $(seq 1 10); do x; sleep 10; done`)).toBe(true)
    expect(wait(`${PY_SCAN}\nwhile ! curl -sf x; do sleep 2; done`)).toBe(true)
  })
})
