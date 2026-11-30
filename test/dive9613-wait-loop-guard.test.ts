// DIVE-9613: a seat paired to its owner must not go deaf inside one long
// foreground wait loop. The telegram plugin's PreToolUse hook
// hooks/wait-loop-guard.ts refuses a foreground Bash wait (a sleep loop, a
// long bare sleep, a CI watch) longer than 60 s when access.json pairs the
// seat to someone. Background calls, short waits, unpaired seats and long
// non-wait commands pass.

import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyWait } from '../plugins/telegram/hooks/lib/wait-loop'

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
