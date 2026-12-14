// DIVE-10638 (QA 12-14: «run sleep 90 three times» — the web chat's working line vanished 4 s in and
// the chat looked finished for 4.5 min): a long command runs in the background, so the turn STOPS
// seconds after it starts and the job wakes the agent again when it is done. The Stop hook must not
// tell the server the work ended while the web-chat message is unanswered and the turn left a job
// running; the turn that answers (or starts nothing more) still ends it. Drives the REAL hook.

import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { holdTurnEnd, lastPromptIndex, launchedBackgroundAfter } from '../plugins/dashboard/hooks/lib/dashboard-chat.ts'

const HOOK = join(import.meta.dir, '..', 'plugins', 'dashboard', 'hooks', 'stop-reply-relay.ts')

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'dash-10638-')) })
afterEach(() => { try { rmSync(home, { recursive: true, force: true }) } catch {} })

const dashIn = (text: string) => ({
  type: 'user',
  message: { role: 'user', content: `<channel source="plugin:dashboard:dashboard" chat_id="41" user="owner" ts="2026-12-14T08:36:00Z">${text}</channel>` },
})
const tgIn = (text: string) => ({
  type: 'user',
  message: { role: 'user', content: `<channel source="plugin:telegram:telegram" chat_id="111" message_id="5" user="owner" ts="2026-12-14T08:36:00Z">${text}</channel>` },
})
const said = (text: string) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
const ran = (name: string, input: Record<string, unknown> = {}) => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'tool_use', id: `t${Math.random()}`, name, input }] },
})
const result = (text: string) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: text }] } })
const bg = (n: number) => ran('Bash', { command: 'sleep 90', description: `Run sleep 90 (${n} of 3)`, run_in_background: true })
// A background job's completion wakes the agent: a new prompt, string content (or text blocks).
const woke = (id: string) => ({ type: 'user', message: { role: 'user', content: `<task-notification><task-id>${id}</task-id><status>completed</status></task-notification>` } })
const wokeBlocks = (id: string) => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: `<task-notification>${id}</task-notification>` }] } })
const dashReply = () => ran('mcp__plugin_dashboard_dashboard__reply', { chat_id: '41', text: 'late' })

const ASK = 'QA 10635 long turn: run the shell command sleep 90 three times, one after another, then reply with the single word late'

function stop(entries: unknown[]): { ended: boolean; stdout: string; stderr: string } {
  const t = join(home, 'transcript.jsonl')
  writeFileSync(t, entries.map(e => JSON.stringify(e)).join('\n') + '\n')
  const state = join(home, 'state')
  rmSync(join(state, 'turn-ended'), { force: true })
  const r = spawnSync('bun', [HOOK], {
    input: JSON.stringify({ transcript_path: t }),
    env: { ...process.env, DASHBOARD_STATE_DIR: state, HOME: home },
    encoding: 'utf8',
    timeout: 20_000,
  })
  return { ended: existsSync(join(state, 'turn-ended')), stdout: r.stdout, stderr: r.stderr }
}

describe('the Stop hook holds the end while the web chat\'s work runs on in the background', () => {
  test('QA repro, turn 1: the first sleep goes to the background and the turn stops → still working', () => {
    const r = stop([dashIn(ASK), bg(1), result('Command running in background with ID: b1')])
    expect(r.ended).toBe(false)
    expect(r.stdout).toBe('')
    expect(r.stderr).toContain('runs on in the background')
  })

  test('QA repro, the job wakes the agent and it starts the next sleep → still working (string or text-block wake)', () => {
    const base = [dashIn(ASK), bg(1), result('running b1')]
    expect(stop([...base, woke('b1'), bg(2), result('running b2')]).ended).toBe(false)
    expect(stop([...base, woke('b1'), bg(2), result('running b2'), wokeBlocks('b2'), bg(3), result('running b3')]).ended).toBe(false)
  })

  test('QA repro, the last wake answers with the reply tool → the turn ends', () => {
    const r = stop([dashIn(ASK), bg(1), result('b1'), woke('b1'), bg(2), result('b2'), woke('b2'), bg(3), result('b3'), woke('b3'), dashReply()])
    expect(r.ended).toBe(true)
  })

  test('a wake that starts nothing more and does not answer ends the turn (no endless "working")', () => {
    expect(stop([dashIn(ASK), bg(1), result('b1'), woke('b1'), said('All three done.')]).ended).toBe(true)
  })

  test('answered already (the reply tool ran) → ends even with a job left running', () => {
    expect(stop([dashIn('start the server'), dashReply(), bg(1), result('b1')]).ended).toBe(true)
  })

  test('the turn\'s own text is relayed as the answer → ends', () => {
    expect(stop([dashIn('start the server'), bg(1), result('b1'), said('The server is starting in the background.')]).ended).toBe(true)
  })

  test('a Telegram turn with a background job, the web chat already answered → ends', () => {
    expect(stop([dashIn('hi'), dashReply(), tgIn('build it'), bg(1), result('b1')]).ended).toBe(true)
  })

  test('a plain turn with no background job ends exactly as before', () => {
    expect(stop([dashIn('hi'), ran('Bash', { command: 'ls' }), result('a b'), dashReply()]).ended).toBe(true)
    expect(stop([dashIn('hi'), ran('Bash', { command: 'sleep 1' }), result('')]).ended).toBe(true)
  })

  test('no transcript → ends at once', () => {
    const state = join(home, 'state')
    spawnSync('bun', [HOOK], { input: JSON.stringify({}), env: { ...process.env, DASHBOARD_STATE_DIR: state, HOME: home }, encoding: 'utf8', timeout: 20_000 })
    expect(Number(readFileSync(join(state, 'turn-ended'), 'utf8'))).toBeGreaterThan(Date.now() - 10_000)
  })
})

describe('the pure half', () => {
  test('lastPromptIndex: a message or a wake, never a tool result', () => {
    const e = [dashIn('a'), bg(1), result('r'), woke('b1'), ran('Bash', { command: 'ls' }), result('r')] as any
    expect(lastPromptIndex(e)).toBe(3)
    expect(lastPromptIndex([dashIn('a'), bg(1), result('r')] as any)).toBe(0)
  })
  test('launchedBackgroundAfter: only run_in_background === true counts', () => {
    expect(launchedBackgroundAfter([dashIn('a'), bg(1)] as any, 0)).toBe(true)
    expect(launchedBackgroundAfter([dashIn('a'), ran('Bash', { command: 'sleep 9', run_in_background: false })] as any, 0)).toBe(false)
    expect(launchedBackgroundAfter([dashIn('a'), ran('Agent', { prompt: 'x', run_in_background: true })] as any, 0)).toBe(true)
    expect(launchedBackgroundAfter([bg(1), woke('b1'), said('x')] as any, 1)).toBe(false)
  })
  test('holdTurnEnd: no web-chat message at all → never held', () => {
    expect(holdTurnEnd([tgIn('x'), bg(1)] as any)).toBe(false)
  })
})
