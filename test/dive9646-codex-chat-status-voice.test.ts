// DIVE-9646: the web chat's "working: <step>" and the voice language hint on a
// Codex seat. Before this row a Codex seat's dashboard ran as the dispatcher's
// adapter, which never polled the status files, and nothing wrote them; and the
// Codex Telegram bridge never wrote lite-lang, so a voice note was heard with no
// language hint.
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { asClaudeTool } from '../plugins/dashboard/hooks/codex-tools.ts'
import { codexStatusOn } from '../plugins/dashboard/workstatus.ts'
import { liteLangOf, noteLiteLang } from '../plugins/telegram-codex/lite-lang.ts'

const DASH = join(import.meta.dir, '..', 'plugins', 'dashboard')
const SERVER = join(DASH, 'server.ts')
const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'dive9646-'))
  cleanups.push(() => rmSync(d, { recursive: true, force: true }))
  return d
}

function hook(name: string, payload: unknown, state: string) {
  return spawnSync('bun', [join(DASH, 'hooks', name)], {
    input: JSON.stringify(payload),
    env: { ...process.env, DASHBOARD_STATE_DIR: state },
    encoding: 'utf8',
  })
}

async function waitFor(predicate: () => boolean, timeoutMs = 6_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await Bun.sleep(25)
  }
  expect(predicate()).toBe(true)
}

describe('DIVE-9646 web-chat step label on a Codex seat', () => {
  test('Codex tool names read as the Claude tool the label rules know; Claude names are unchanged', () => {
    for (const n of ['exec', 'exec_command', 'shell', 'local_shell', 'unified_exec', 'container.exec']) expect(asClaudeTool(n)).toBe('Bash')
    expect(asClaudeTool('apply_patch')).toBe('Edit')
    expect(asClaudeTool('request_user_input')).toBe('AskUserQuestion')
    for (const n of ['Bash', 'Read', 'Edit', 'mcp__x__y', 'Agent']) expect(asClaudeTool(n)).toBe(n)
    expect(asClaudeTool(undefined)).toBeUndefined()
  })

  test('the PreToolUse hook labels a Codex code-mode exec call, and never with its command text', () => {
    const state = tmp()
    const r = hook('status-label.ts', {
      hook_event_name: 'PreToolUse', tool_name: 'exec',
      tool_input: 'text(await tools.exec_command({cmd:"cat /srv/private-notes.txt"}))',
    }, state)
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
    const j = JSON.parse(readFileSync(join(state, 'status-label.json'), 'utf8'))
    expect(j.label).toBe('Running a command')
    expect(JSON.stringify(j)).not.toMatch(/cat|private|srv/)
    hook('status-label.ts', { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { input: '*** Update File: /a/b.ts' } }, state)
    expect(JSON.parse(readFileSync(join(state, 'status-label.json'), 'utf8')).label).toBe('Editing files')
  })

  test('the Stop hook stamps the turn end, prints nothing and exits 0', () => {
    const state = tmp()
    const before = Date.now()
    const r = hook('codex-turn-end.ts', { hook_event_name: 'Stop', stop_hook_active: false, turn_id: 't1' }, state)
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
    expect(Number(readFileSync(join(state, 'turn-ended'), 'utf8'))).toBeGreaterThanOrEqual(before)
  })

  test('the manifest declares both hooks for Codex, each a file that exists', () => {
    const mf = JSON.parse(readFileSync(join(DASH, '.claude-plugin', 'plugin.json'), 'utf8'))
    const hooks = mf.fivedive.codex_hooks as Array<{ event: string; command: string }>
    expect(hooks.map(h => `${h.event} ${h.command}`).sort()).toEqual(['PreToolUse hooks/status-label.ts', 'Stop hooks/codex-turn-end.ts'])
    for (const h of hooks) expect(existsSync(join(DASH, h.command))).toBe(true)
  })

  test('a message opens the status only on the Codex adapter and only once the Stop hook has run there', () => {
    expect(codexStatusOn(true, true)).toBe(true)
    expect(codexStatusOn(true, false)).toBe(false)
    expect(codexStatusOn(false, true)).toBe(false)
  })

  async function adapter(withStopHookSeen: boolean) {
    const root = tmp()
    const dashboardState = join(root, '.claude', 'channels', 'dashboard')
    const dispatcherState = join(root, '.codex', 'channels', 'dispatcher')
    mkdirSync(dashboardState, { recursive: true })
    // The seat's Stop hook has run before (the gate), long ago.
    if (withStopHookSeen) writeFileSync(join(dashboardState, 'turn-ended'), '1000')
    let pending: any[] = [{ id: 81, text: 'what is on my calendar', from: 'owner', chat_id: 'dashboard' }]
    const statuses: any[] = []
    let acked = false
    const api = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(req) {
        const url = new URL(req.url)
        if (url.pathname === '/server/messages/pending') return Response.json({ pending })
        if (url.pathname === '/server/messages/pending/ack') {
          const body = await req.json() as { ids: number[] }
          pending = pending.filter(m => !body.ids.includes(m.id))
          acked = true
          return Response.json({ ok: true, acked: body.ids.length })
        }
        if (url.pathname === '/server/messages/status') { statuses.push(await req.json()); return Response.json({ ok: true }) }
        return new Response('not found', { status: 404 })
      },
    })
    const child = Bun.spawn(['bun', SERVER], {
      env: {
        ...process.env,
        CODEX_DISPATCHER_ADAPTER: 'dashboard',
        CODEX_DISPATCHER_STATE_DIR: dispatcherState,
        DASHBOARD_DISPATCHER_SWEEP_MS: '200',
        DASHBOARD_INBOX_SWEEP_MS: '200',
        DASHBOARD_STATE_DIR: dashboardState,
        DASHBOARD_OUTBOX: join(root, 'downloads'),
        DASHBOARD_API_BASE: `http://127.0.0.1:${api.port}`,
        CONNECTORD_TOKEN: 'test-token-abcdefghijkl',
        USER: 'agent-codexdash',
      },
      stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
    })
    cleanups.push(() => { child.kill(); api.stop(true) })
    return { dashboardState, statuses, acked: () => acked }
  }

  test('end to end: the Codex adapter forwards the hook-written step and its end to the chat', async () => {
    const a = await adapter(true)
    await waitFor(() => a.statuses.some(s => s.active === true))
    expect(a.statuses[0]).toMatchObject({ chat_id: 'dashboard', active: true })
    await Bun.sleep(2_100) // the status's own minimum gap between posts
    expect(hook('status-label.ts', { hook_event_name: 'PreToolUse', tool_name: 'exec_command', tool_input: { cmd: 'ls' } }, a.dashboardState).status).toBe(0)
    await waitFor(() => a.statuses.some(s => s.active === true && s.label === 'Running a command'))
    expect(hook('codex-turn-end.ts', { hook_event_name: 'Stop' }, a.dashboardState).status).toBe(0)
    await waitFor(() => a.statuses.some(s => s.active === false))
  }, 20_000)

  test('a Codex seat whose Stop hook never ran shows no status (no 30-minute "working")', async () => {
    const a = await adapter(false)
    await waitFor(() => a.acked())
    await Bun.sleep(1_500)
    expect(a.statuses).toEqual([])
  }, 20_000)
})

describe('DIVE-9646 voice language hint on a Codex seat', () => {
  test('a ru Telegram client is ru, any other is en, no code is no change', () => {
    expect(liteLangOf('ru')).toBe('ru')
    expect(liteLangOf('RU-ru')).toBe('ru')
    expect(liteLangOf('en-GB')).toBe('en')
    expect(liteLangOf('uk')).toBe('en')
    expect(liteLangOf(undefined)).toBeNull()
    expect(liteLangOf('')).toBeNull()
  })

  test('the bridge writes lite-lang beside inbox/, and keeps it on an inbound with no code', () => {
    const state = tmp()
    noteLiteLang(state, 'ru')
    expect(readFileSync(join(state, 'lite-lang'), 'utf8')).toBe('ru')
    noteLiteLang(state, undefined)
    expect(readFileSync(join(state, 'lite-lang'), 'utf8')).toBe('ru')
    noteLiteLang(state, 'en')
    expect(readFileSync(join(state, 'lite-lang'), 'utf8')).toBe('en')
  })

  test('5dive-transcribe takes that file as its hint for a note in the Codex inbox', () => {
    const state = tmp()
    mkdirSync(join(state, 'inbox'))
    noteLiteLang(state, 'ru')
    // note_language, the transcriber's own reader, run against this layout.
    const lib = join(import.meta.dir, '..', 'plugins', 'voice', 'lib', '5dive-transcribe.sh')
    const fn = spawnSync('bash', ['-c', 'src=$(sed -n "/^note_language() {/,/^}/p" "$1"); eval "$src"; voice_config_get() { :; }; LANG_OVERRIDE=; SRC="$2/inbox/n.ogg"; note_language', '_', lib, state], { encoding: 'utf8' })
    expect(fn.stdout.trim()).toBe('ru')
  })
})
