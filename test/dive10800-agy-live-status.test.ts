// DIVE-10800: an Antigravity seat shows the step it is on, like Claude and
// Codex seats do — in the web chat ("working: Running a command") and on
// Telegram (one silent "⏳ Working on it · <step> · 40s" message per turn,
// closed when the turn ends).
//
// Arms: agy's PreToolUse payload read as the Claude call (both hooks, spawned
// the way agy runs them: stdin JSON → stdout JSON); the Stop hook's turn-ended
// stamp; the Telegram working message's timing on a fake clock; the dashboard
// server turning live status on for agy; and the byte copies staying copies.

import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fromAgyPayload } from '../plugins/dashboard/hooks/agy-tools.ts'
import { labelFor } from '../plugins/dashboard/hooks/lib/status-label.ts'
import { LiveStatus } from '../plugins/telegram-agy/livestatus.ts'

const ROOT = join(import.meta.dir, '..')
const PLUGINS = join(ROOT, 'plugins')
const TG = 'mcp__plugin_telegram_telegram__'
const prefix = (server: string) => server === 'telegram' ? TG : `mcp__${server}__`
const agy = (name: string, args: Record<string, unknown> = {}) =>
  ({ toolCall: { id: 't1', name, args }, stepIdx: 3, hookEventName: 'PreToolUse', conversationId: 'c' })

describe('agy PreToolUse payload → Claude call', () => {
  test('agy tool names map to the label they mean', () => {
    const l = (name: string, args?: Record<string, unknown>) => {
      const c = fromAgyPayload(agy(name, args), prefix)
      return labelFor(c.tool_name, c.tool_input, TG)
    }
    expect(l('run_command', { CommandLine: 'cat /etc/secret TOKEN=abc' })).toBe('Running a command')
    expect(l('view_file')).toBe('Reading files')
    expect(l('replace_file_content')).toBe('Editing files')
    expect(l('write_to_file')).toBe('Editing files')
    expect(l('grep_search')).toBe('Searching files')
    expect(l('search_web')).toBe('Searching the web')
    expect(l('read_url_content')).toBe('Reading a web page')
    expect(l('invoke_subagent', { description: 'leak me /etc/x' })).toBe('Working with a helper')
    expect(l('some_new_tool')).toBe('Working')
  })
  test('a chat send writes no label; another MCP tool is "Using a tool"', () => {
    const c = fromAgyPayload(agy('mcp_telegram_reply', { text: 'hi' }), prefix)
    expect(labelFor(c.tool_name, c.tool_input, TG)).toBeNull()
    const d = fromAgyPayload(agy('mcp_dashboard_reply'), s => s === 'dashboard' ? 'mcp__plugin_dashboard_dashboard__' : `mcp__${s}__`)
    expect(labelFor(d.tool_name, d.tool_input, 'mcp__plugin_dashboard_dashboard__')).toBeNull()
    const o = fromAgyPayload(agy('mcp_github_search'), prefix)
    expect(labelFor(o.tool_name, o.tool_input, TG)).toBe('Using a tool')
  })
  test('a Claude or Codex payload passes through untouched', () => {
    expect(fromAgyPayload({ tool_name: 'Bash', tool_input: { description: 'Run tests' } }, prefix))
      .toEqual({ tool_name: 'Bash', tool_input: { description: 'Run tests' } })
    expect(fromAgyPayload({}, prefix)).toEqual({})
    expect(fromAgyPayload(null, prefix)).toEqual({})
  })
})

describe('the hooks, run the way agy runs them', () => {
  let dir = ''
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'dive10800-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const run = (file: string, payload: unknown, env: Record<string, string>) =>
    spawnSync('bun', [file], { input: JSON.stringify(payload), env: { ...process.env, ...env }, encoding: 'utf8' })

  test('telegram-agy status-label.ts writes the step and allows the call', () => {
    const r = run(join(PLUGINS, 'telegram-agy/hooks/status-label.ts'), agy('run_command', { CommandLine: 'npm test' }), { TELEGRAM_STATE_DIR: dir })
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({ decision: 'allow' })
    const j = JSON.parse(readFileSync(join(dir, 'status-label.json'), 'utf8'))
    expect(j.label).toBe('Running a command')
    expect(JSON.stringify(j)).not.toContain('npm')
  })
  test('telegram-agy status-label.ts writes nothing for its own reply', () => {
    const r = run(join(PLUGINS, 'telegram-agy/hooks/status-label.ts'), agy('mcp_telegram_reply'), { TELEGRAM_STATE_DIR: dir })
    expect(r.status).toBe(0)
    expect(existsSync(join(dir, 'status-label.json'))).toBe(false)
  })
  test('dashboard status-label.ts reads an agy payload', () => {
    const r = run(join(PLUGINS, 'dashboard/hooks/status-label.ts'), agy('view_file'), { DASHBOARD_STATE_DIR: dir })
    expect(r.status).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'status-label.json'), 'utf8')).label).toBe('Reading files')
  })
  test('dashboard status-label.ts still reads a Claude payload', () => {
    const r = run(join(PLUGINS, 'dashboard/hooks/status-label.ts'), { tool_name: 'Bash', tool_input: { description: 'Run the unit tests' } }, { DASHBOARD_STATE_DIR: dir })
    expect(r.status).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'status-label.json'), 'utf8')).label).toBe('Run the unit tests')
  })
  test('notify-stop.ts stamps turn-ended even with the ping off', () => {
    const before = Date.now()
    const r = run(join(PLUGINS, 'telegram-agy/hooks/notify-stop.ts'), { hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL' }, { TELEGRAM_STATE_DIR: dir, AGY_NOTIFY_DISABLED: '1' })
    expect(r.status).toBe(0)
    expect(Number(readFileSync(join(dir, 'turn-ended'), 'utf8').trim())).toBeGreaterThanOrEqual(before)
  })
})

describe('the Telegram working message', () => {
  type Ev = { op: string; text: string; id?: number }
  function rig() {
    let now = 1_000_000
    let label: { at: number; label: string } | null = null
    let ended = 0
    const timers: Array<{ at: number; fn: () => void }> = []
    const ev: Ev[] = []
    let ids = 100
    const s = new LiveStatus({
      send: async (_c, _t, text) => { const id = ids++; ev.push({ op: 'send', text, id }); return id },
      edit: async (_c, id, text) => { ev.push({ op: 'edit', text, id }) },
      now: () => now,
      later: (fn, ms) => { timers.push({ at: now + ms, fn }) },
      readLabel: () => label,
      readEnded: () => ended,
    }, 60_000)
    const advance = async (ms: number) => {
      now += ms
      for (const t of timers.splice(0).filter(t => { if (t.at <= now) return true; timers.push(t); return false })) t.fn()
      await Promise.resolve(); await Promise.resolve()
    }
    return { s, ev, advance, setLabel: (l: string) => { label = { at: now, label: l } }, end: () => { ended = now }, now: () => now }
  }

  test('a quick turn shows nothing', async () => {
    const r = rig()
    r.s.start('42')
    await r.advance(3_000)
    r.s.end()
    await r.advance(10_000)
    expect(r.ev).toEqual([])
  })
  test('a long turn: one silent message with the step and time, closed at Stop', async () => {
    const r = rig()
    r.s.start('42')
    await r.advance(8_000)
    expect(r.ev).toEqual([{ op: 'send', text: '⏳ Working on it · 8s', id: 100 }])
    r.setLabel('Running a command')
    await r.advance(10_000)
    r.s.tick()
    await r.advance(0)
    expect(r.ev.at(-1)).toEqual({ op: 'edit', text: '⏳ Working on it · Running a command · 18s', id: 100 })
    await r.advance(12_000)
    r.end()
    r.s.tick()
    await r.advance(0)
    expect(r.ev.at(-1)).toEqual({ op: 'edit', text: '✅ Done in 30s', id: 100 })
    expect(r.s.active()).toBe(false)
    expect(r.ev.filter(e => e.op === 'send').length).toBe(1)
  })
  test('a label from an older turn is not shown', async () => {
    const r = rig()
    r.setLabel('Editing files')
    await r.advance(1)
    r.s.start('42')
    await r.advance(9_000)
    r.s.tick()
    await r.advance(0)
    expect(r.ev.every(e => !e.text.includes('Editing'))).toBe(true)
  })
  test('a new message closes the old turn and opens its own', async () => {
    const r = rig()
    r.s.start('42')
    await r.advance(9_000)
    r.s.start('42')
    await r.advance(0)
    expect(r.ev.map(e => e.text)).toEqual(['⏳ Working on it · 9s', '✅ Done in 9s'])
    expect(r.s.active()).toBe(true)
  })
  test('past the ceiling it leaves a true line and stops editing', async () => {
    const r = rig()
    r.s.start('42')
    await r.advance(9_000)
    await r.advance(60_000)
    r.s.tick()
    await r.advance(0)
    expect(r.ev.at(-1)!.text).toBe('⏳ Still working after 1m 09s')
    const n = r.ev.length
    r.s.tick()
    await r.advance(20_000)
    expect(r.ev.length).toBe(n)
  })
})

describe('wiring', () => {
  const src = (p: string) => readFileSync(join(PLUGINS, p), 'utf8')
  test('the dashboard server turns live status on for an agy seat', () => {
    expect(src('dashboard/server.ts')).toMatch(/const CODEX_CHAT_STATUS = process\.env\.CODEX_DISPATCHER_ADAPTER === 'dashboard' \|\| AGY\n/)
  })
  test('the agy server opens a turn on a delivered message and ends it on the next wait', () => {
    const s = src('telegram-agy/server.ts')
    const wait = s.indexOf("case 'wait_for_message':")
    expect(s.indexOf('liveStatus.end()', wait)).toBeGreaterThan(wait)
    expect(s.indexOf('liveStatus.end()', wait)).toBeLessThan(s.indexOf('dequeueOrWait(', wait))
    expect(s.indexOf('liveStatus.start(firstReal.chat_id', wait)).toBeGreaterThan(wait)
  })
  test('byte copies stay copies', () => {
    expect(src('telegram-agy/hooks/agy-tools.ts')).toBe(src('dashboard/hooks/agy-tools.ts'))
    expect(src('telegram-agy/progress.ts')).toBe(src('telegram-codex/progress.ts'))
    expect(src('telegram-agy/hooks/lib/status-label.ts')).toBe(src('telegram/hooks/lib/status-label.ts'))
  })
})
