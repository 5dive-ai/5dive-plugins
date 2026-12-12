// DIVE-10411: when /login gets no sign-in link, the owner reads WHY — the reason
// `5dive agent auth poll` carried — not "didn't produce an auth link in time".
//
// server.ts long-polls Telegram on import, so the handler is checked in two parts:
//   1. loginfail.ts (pure) turns the last poll state into the reply, per state.
//   2. every bridge's no-link branch is exactly `loginNoLinkText(s) ?? '<timeout>'`;
//      the reply each bridge sends is then rebuilt from its own source and checked.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loginNoLinkText, loginReason, LOGIN_REASON_MAX } from '../plugins/telegram/loginfail.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const BRIDGES = ['telegram', 'telegram-codex', 'telegram-grok', 'telegram-agy', 'telegram-opencode'] as const
const read = (p: string, f: string) => readFileSync(join(PLUGINS, p, f), 'utf8')

const WIZARD = 'login process exited before printing an OAuth URL'

describe('loginNoLinkText', () => {
  test('error state: the reply carries the reason and the retry hint', () => {
    const t = loginNoLinkText({ state: 'error', error: WIZARD })!
    expect(t).toContain(WIZARD)
    expect(t).toContain('Login failed')
    expect(t).toContain('/login')
  })
  test('error with no reason still says it failed, not timed out', () => {
    const t = loginNoLinkText({ state: 'error' })!
    expect(t).toContain('Login failed: unknown error')
    expect(t).not.toMatch(/in time/)
  })
  test('expired with a reason shows the reason', () => {
    expect(loginNoLinkText({ state: 'expired', error: 'session reaped' })).toContain('session reaped')
  })
  test('expired without a reason says it expired', () => {
    expect(loginNoLinkText({ state: 'expired' })).toMatch(/expired before a sign-in link came/)
  })
  test('a real timeout (still pending_url, or no poll answer) is left to the caller', () => {
    expect(loginNoLinkText({ state: 'pending_url' })).toBeNull()
    expect(loginNoLinkText(null)).toBeNull()
    expect(loginNoLinkText(undefined)).toBeNull()
  })
  test('a state that has a link is never a failure', () => {
    expect(loginNoLinkText({ state: 'error', url: 'https://example.com/x', error: 'x' })).toBeNull()
  })
})

describe('loginReason', () => {
  test('strips terminal colour codes and control bytes, keeps line breaks', () => {
    expect(loginReason('\x1b[31mBad\x1b[0m\r\nthing\x07')).toBe('Bad\nthing')
  })
  test('a long pane tail is cut to the cap with an ellipsis', () => {
    const r = loginReason('x'.repeat(2000))
    expect(r.length).toBe(LOGIN_REASON_MAX)
    expect(r.endsWith('…')).toBe(true)
  })
  test('collapses runs of blank lines', () => {
    expect(loginReason('a\n\n\n\n\nb')).toBe('a\n\nb')
  })
})

describe('every bridge with /login uses it', () => {
  // The no-link branch's reply expression, per bridge: `loginNoLinkText(s) ?? <timeout literal>`.
  const branch = /reply|sendMessage\(chat_id,/
  for (const p of BRIDGES) {
    test(`${p}: carries a byte-identical loginfail.ts and imports it`, () => {
      expect(read(p, 'loginfail.ts')).toBe(read('telegram', 'loginfail.ts'))
      expect(read(p, 'server.ts')).toContain("import { loginNoLinkText } from './loginfail.ts'")
    })
    test(`${p}: the no-link reply is the reason on error, the timeout line on a real timeout`, () => {
      const src = read(p, 'server.ts')
      const m = [...src.matchAll(/loginNoLinkText\(s\) \?\? (['`])(.+?)\1\)/g)]
      expect(m.length).toBe(1)
      const timeout = m[0]![2]!
      expect(timeout).toMatch(/in time — tap \/login to retry\./)
      // the old unconditional line is gone
      expect(src).not.toMatch(new RegExp(`\\((?:chat_id, )?${m[0]![1]}${timeout.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')}${m[0]![1]}\\)`))
      expect(branch.test(src.slice(m[0]!.index! - 60, m[0]!.index!))).toBe(true)
      // what the bridge sends, rebuilt from its own expression
      const send = (s: Parameters<typeof loginNoLinkText>[0]) => loginNoLinkText(s) ?? timeout
      expect(send({ state: 'error', error: 'X-REASON' })).toContain('X-REASON')
      expect(send({ state: 'pending_url' })).toBe(timeout)
      expect(send(null)).toBe(timeout)
    })
  }
})
