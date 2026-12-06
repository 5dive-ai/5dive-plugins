// DIVE-9958: lodar 2026-12-04 05:50Z: «you started showing me Context's at ~45%
// - but its only 178.7k / 1m tokens». Claude Code 2.1.334+ measures the
// statusline's context_window.used_percentage against the seat's auto-compact
// window (CLAUDE_CODE_AUTO_COMPACT_WINDOW=400000 on a 5dive claude seat,
// DIVE-7892): 184506 / 400k = 46%. The carry-over nudge and /context read that
// field, so the 45% tier fired at ~180k on a 1m window. Both now count
// used / context_window_size and never read used_percentage.
//
// The nudge hook runs as a real process with fetch swapped for a recorder;
// /context's reader is cut out of server.ts (which long-polls on import) and
// run in a child with HOME pointed at a fixture.

import { describe, test, expect, afterEach } from 'bun:test'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { contextUsage } from '../plugins/telegram/hooks/lib/context-usage'

const TG = join(import.meta.dir, '..', 'plugins', 'telegram')
const SERVER = readFileSync(join(TG, 'server.ts'), 'utf8')
const NUDGE = readFileSync(join(TG, 'hooks', 'context-nudge.ts'), 'utf8')

const tmps: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'dive9958-'))
  tmps.push(d)
  return d
}
afterEach(() => {
  while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true })
})

// The cache main measured on 12-04 05:52Z, under Claude Code 2.1.336.
const LODAR = { total_input_tokens: 184_506, context_window_size: 1_000_000, used_percentage: 46 }

describe('contextUsage', () => {
  test("lodar's cache: 18% of 1m, not the 46% Claude Code reports against the 400k compact point", () => {
    expect(contextUsage(LODAR)).toEqual({ usedTokens: 184_506, windowTokens: 1_000_000, usedPercentage: 18 })
  })

  test('a seat with no compact window (the % already agreed with used/size) reads the same as before', () => {
    expect(contextUsage({ total_input_tokens: 460_000, context_window_size: 1_000_000, used_percentage: 46 })?.usedPercentage).toBe(46)
    expect(contextUsage({ total_input_tokens: 90_000, context_window_size: 200_000, used_percentage: 45 })?.usedPercentage).toBe(45)
  })

  test("current_usage (the last turn's input side) wins over total_input_tokens when present", () => {
    const cw = {
      total_input_tokens: 999_999,
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 2, output_tokens: 6, cache_creation_input_tokens: 2_694, cache_read_input_tokens: 67_496 },
      used_percentage: 18,
    }
    expect(contextUsage(cw)).toEqual({ usedTokens: 70_192, windowTokens: 1_000_000, usedPercentage: 7 })
    expect(contextUsage({ ...cw, current_usage: null })?.usedTokens).toBe(999_999)
  })

  test('used_percentage alone is never enough: no tokens or no size → null', () => {
    expect(contextUsage({ used_percentage: 50 })).toBeNull()
    expect(contextUsage({ used_percentage: 50, context_window_size: 1_000_000 })).toBeNull()
    expect(contextUsage({ used_percentage: 50, total_input_tokens: 500_000 })).toBeNull()
    expect(contextUsage({ total_input_tokens: 500_000, context_window_size: 0 })).toBeNull()
    expect(contextUsage(undefined)).toBeNull()
  })

  test('caps at 100%', () => {
    expect(contextUsage({ total_input_tokens: 1_200_000, context_window_size: 1_000_000 })?.usedPercentage).toBe(100)
  })
})

describe('context-nudge', () => {
  const run = (cw: object) => {
    const home = tmp()
    const state = tmp()
    const out = join(tmp(), 'sent.json')
    const preload = join(tmp(), 'rec.ts')
    writeFileSync(preload, `globalThis.fetch = (async (_u: string, init: any) => { require('fs').writeFileSync(${JSON.stringify(out)}, String(init.body)); return new Response('{}', { status: 200 }) }) as any\n`)
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(join(home, '.claude', 'statusline-last.json'), JSON.stringify({ session_id: `dive9958-${Math.random()}`, context_window: cw }))
    writeFileSync(join(state, 'context-nudge.json'), JSON.stringify({ enabled: true }))
    writeFileSync(join(state, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['42'], groups: {}, pending: {} }))
    const r = spawnSync('bun', ['--preload', preload, join(TG, 'hooks', 'context-nudge.ts')], {
      input: JSON.stringify({ transcript_path: '/nonexistent', stop_hook_active: false }),
      env: { PATH: process.env.PATH ?? '', HOME: home, TELEGRAM_STATE_DIR: state, TELEGRAM_BOT_TOKEN: '1:x', FIVE_LOCAL_ONLY_FILE: join(home, 'no-local-only') },
      encoding: 'utf8',
      timeout: 20_000,
    })
    expect(r.status).toBe(0)
    return existsSync(out) ? new URLSearchParams(readFileSync(out, 'utf8')).get('text') : null
  }

  test("lodar's cache (184.5k of 1m, used_percentage 46): silent", () => {
    expect(run(LODAR)).toBeNull()
  })

  test('control: 460k of 1m still fires the 45% tier', () => {
    expect(run({ total_input_tokens: 460_000, context_window_size: 1_000_000, used_percentage: 100 })).toStartWith("Context's at ~45%")
  })

  test('the thresholds did not move', () => {
    expect(NUDGE).toContain('{ at: 45,')
    expect(NUDGE).toContain('{ at: 60,')
    expect(NUDGE).toContain('{ at: 75,')
    expect(NUDGE).not.toMatch(/context_window\?\.used_percentage/)
  })
})

describe('/context', () => {
  // readContextSnapshot + formatContextTokens, cut from server.ts as text.
  const slice = () => {
    const from = SERVER.indexOf('const CONTEXT_WINDOW_FALLBACK_TOKENS')
    const fmt = SERVER.indexOf('function formatContextTokens(', from)
    const to = SERVER.indexOf('\n}\n', fmt) + 3
    expect(from).toBeGreaterThan(0)
    expect(fmt).toBeGreaterThan(from)
    return SERVER.slice(from, to)
  }
  const snapshot = (cw: object) => {
    const home = tmp()
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(join(home, '.claude', 'statusline-last.json'), JSON.stringify({ context_window: cw }))
    const mod = join(tmp(), 'snap.ts')
    writeFileSync(mod, [
      "import { readFileSync, statSync, readdirSync } from 'fs'",
      "import { homedir } from 'os'",
      "import { join } from 'path'",
      `import { contextUsage } from ${JSON.stringify(join(TG, 'hooks', 'lib', 'context-usage.ts'))}`,
      slice(),
      "const s = readContextSnapshot({ sessionId: 'x', cwd: '/nowhere' })",
      'console.log(JSON.stringify(s && { pct: s.usedPercentage, line: `${formatContextTokens(s.usedTokens)} / ${formatContextTokens(s.windowTokens)} tokens` }))',
    ].join('\n'))
    const r = spawnSync('bun', [mod], { env: { PATH: process.env.PATH ?? '', HOME: home }, encoding: 'utf8', timeout: 20_000 })
    expect(r.stderr).toBe('')
    return JSON.parse(r.stdout)
  }

  test("lodar's cache: 18%, 184.5k / 1m", () => {
    expect(snapshot(LODAR)).toEqual({ pct: 18, line: '184.5k / 1m tokens' })
  })

  test('a seat with no compact window still shows / 1m at the same %', () => {
    expect(snapshot({ total_input_tokens: 460_000, context_window_size: 1_000_000, used_percentage: 46 })).toEqual({ pct: 46, line: '460k / 1m tokens' })
  })
})
