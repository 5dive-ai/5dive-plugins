// DIVE-10412: after the /login code the owner hears it worked, even though the
// sign-in restarts the agent (and kills the bridge) before the poll returns ok.
//
// server.ts long-polls Telegram on import, so it is checked in two parts:
//   1. loginconfirm.ts (pure + its marker file) does the boot-time finish.
//   2. server.ts writes the marker before the code is submitted, clears it on
//      every in-process ending, and runs the boot check from onStart.
import { describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  LOGIN_CONFIRM_FILE, LOGIN_CONFIRM_MAX_AGE_MS, LOGIN_SIGNED_IN_TEXT, LOGIN_TIMED_OUT_TEXT,
  clearLoginConfirm, confirmLoginAfterRestart, loginConfirmText, readLoginConfirm, writeLoginConfirm,
  type LoginConfirmState,
} from '../plugins/telegram/loginconfirm.ts'

const NOW = 1_800_000_000_000
const dir = () => mkdtempSync(join(tmpdir(), 'dive10412-'))
const marker = (d: string) => join(d, LOGIN_CONFIRM_FILE)

function harness(states: LoginConfirmState[] = [{ state: 'ok' }]) {
  const sent: Array<[string, string]> = []
  const polled: Array<[string, number]> = []
  const cancelled: string[] = []
  return {
    sent, polled, cancelled,
    deps: {
      poll: async (sid: string, deadline: number) => { polled.push([sid, deadline]); return states.shift() ?? null },
      send: async (chatId: string, text: string) => { sent.push([chatId, text]) },
      cancel: async (sid: string) => { cancelled.push(sid) },
      now: () => NOW,
    },
  }
}

describe('boot after the sign-in restart', () => {
  test('a fresh marker yields exactly one ✅ to its chat and is removed', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW - 20_000 })
    const h = harness([{ state: 'ok' }])
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('sent')
    expect(h.sent).toEqual([['42', LOGIN_SIGNED_IN_TEXT]])
    expect(h.polled).toEqual([['sid-1', NOW - 20_000 + LOGIN_CONFIRM_MAX_AGE_MS]])
    expect(existsSync(marker(d))).toBe(false)
    // A second boot (another restart) says nothing more.
    const h2 = harness([{ state: 'ok' }])
    expect(await confirmLoginAfterRestart(d, h2.deps)).toBe('none')
    expect(h2.sent).toEqual([])
    expect(h2.polled).toEqual([])
  })

  test('a stale (>10 min) marker is dropped silently, without a poll', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW - LOGIN_CONFIRM_MAX_AGE_MS - 1 })
    const h = harness()
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('stale')
    expect(h.sent).toEqual([])
    expect(h.polled).toEqual([])
    expect(existsSync(marker(d))).toBe(false)
  })

  test('a marker from the future (clock jump) is dropped too', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW + 5 * 60_000 })
    const h = harness()
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('stale')
    expect(h.sent).toEqual([])
  })

  test('no marker: nothing polled, nothing sent', async () => {
    const h = harness()
    expect(await confirmLoginAfterRestart(dir(), h.deps)).toBe('none')
    expect(h.polled).toEqual([])
    expect(h.sent).toEqual([])
  })

  test('a corrupt marker is removed, nothing sent', async () => {
    const d = dir()
    writeFileSync(marker(d), '{"chatId":')
    const h = harness()
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('none')
    expect(existsSync(marker(d))).toBe(false)
    expect(h.sent).toEqual([])
  })

  test('a failed sign-in sends the reason, not ✅', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW - 1000 })
    const h = harness([{ state: 'error', error: 'login process exited without writing a token (bad callback code?)' }])
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('sent')
    expect(h.sent.length).toBe(1)
    expect(h.sent[0]![1]).toContain('Login failed: login process exited without writing a token')
    expect(h.sent[0]![1]).not.toContain('✅')
  })

  test('no answer from the CLI: say nothing rather than guess', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW - 1000 })
    const h = harness([null])
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('silent')
    expect(h.sent).toEqual([])
    expect(existsSync(marker(d))).toBe(false)
  })

  test('still waiting at the deadline: cancelled and told it timed out', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW - 1000 })
    const h = harness([{ state: 'awaiting_code' }])
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('sent')
    expect(h.cancelled).toEqual(['sid-1'])
    expect(h.sent).toEqual([['42', LOGIN_TIMED_OUT_TEXT]])
  })

  test('a newer /login started during the boot poll keeps its own marker', async () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-old', ts: NOW - 1000 })
    const h = harness()
    h.deps.poll = async () => {
      writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-new', ts: NOW })
      return { state: 'ok' }
    }
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('superseded')
    expect(h.sent).toEqual([])
    expect(readLoginConfirm(d)?.sessionId).toBe('sid-new')
  })
})

describe('marker file', () => {
  test('clear with another sign-in id leaves the marker alone', () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW })
    clearLoginConfirm(d, 'sid-other')
    expect(readLoginConfirm(d)?.sessionId).toBe('sid-1')
    clearLoginConfirm(d, 'sid-1')
    expect(existsSync(marker(d))).toBe(false)
  })
  test('the marker holds no code, only chat, session and time', () => {
    const d = dir()
    writeLoginConfirm(d, { chatId: '42', sessionId: 'sid-1', ts: NOW })
    expect(Object.keys(JSON.parse(readFileSync(marker(d), 'utf8'))).sort()).toEqual(['chatId', 'sessionId', 'ts'])
  })
  test('ok reads as signed in; the in-process line is a different text', () => {
    expect(loginConfirmText({ state: 'ok' })).toBe(LOGIN_SIGNED_IN_TEXT)
    expect(loginConfirmText({ state: 'expired' })).toContain('Login failed')
  })
})

describe('server.ts wiring', () => {
  const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram', 'server.ts'), 'utf8')
  const from = src.indexOf("await ctx.reply('🔐 Submitting…')")
  const capture = src.slice(from, src.indexOf("['5dive', 'agent', '_self_restart']", from))

  test('the marker is written before the code is submitted', () => {
    const w = capture.indexOf('writeLoginConfirm(STATE_DIR, { chatId: chat_id, sessionId: armed.sessionId')
    expect(w).toBeGreaterThan(0)
    expect(w).toBeLessThan(capture.indexOf('await authSubmit(armed.sessionId, code)'))
  })
  test('a submit error and the in-process ending both clear it (never two ✅)', () => {
    const errBranch = capture.slice(capture.indexOf('if (sub?.error)'), capture.indexOf('await pollAuthUntil('))
    expect(errBranch).toContain('clearLoginConfirm(STATE_DIR, armed.sessionId)')
    const afterPoll = capture.slice(capture.indexOf('await pollAuthUntil('))
    const c = afterPoll.indexOf('clearLoginConfirm(STATE_DIR, armed.sessionId)')
    expect(c).toBeGreaterThan(0)
    expect(c).toBeLessThan(afterPoll.indexOf('await reportLoginTerminal('))
  })
  test('the boot check runs from onStart, once, against the state dir', () => {
    const onStart = src.slice(src.indexOf('onStart: info => {'), src.indexOf('onStart: info => {') + 4000)
    expect(onStart).toMatch(/if \(!loginConfirmChecked\) \{\s*loginConfirmChecked = true\s*void confirmLoginAfterRestart\(STATE_DIR,/)
    expect(onStart).toContain('poll: (sid, deadline) => pollAuthUntil(sid, () => false, deadline)')
  })
})

describe('device-code sign-in (every bridge)', () => {
  const PLUGINS = join(import.meta.dir, '..', 'plugins')
  const FORKS = ['telegram-codex', 'telegram-grok', 'telegram-agy', 'telegram-opencode'] as const
  const base = readFileSync(join(PLUGINS, 'telegram', 'loginconfirm.ts'), 'utf8')

  test('a marker with its own end is kept for the device wait, not cut at 10 minutes', async () => {
    const d = dir()
    const ts = NOW - 30 * 60_000
    writeLoginConfirm(d, { chatId: '7', sessionId: 'dev-1', ts, until: ts + 60 * 60_000 })
    const h = harness([{ state: 'ok' }])
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('sent')
    expect(h.polled).toEqual([['dev-1', ts + 60 * 60_000]])
    expect(h.sent).toEqual([['7', LOGIN_SIGNED_IN_TEXT]])
  })
  test('an end past the hour is capped at the hour', async () => {
    const d = dir()
    const ts = NOW - 61 * 60_000
    writeLoginConfirm(d, { chatId: '7', sessionId: 'dev-1', ts, until: ts + 24 * 60 * 60_000 })
    const h = harness()
    expect(await confirmLoginAfterRestart(d, h.deps)).toBe('stale')
    expect(h.polled).toEqual([])
  })

  for (const b of FORKS) {
    const src = readFileSync(join(PLUGINS, b, 'server.ts'), 'utf8')
    test(`${b}: same loginconfirm.ts, marker before the wait, cleared before the report, boot check once`, () => {
      expect(readFileSync(join(PLUGINS, b, 'loginconfirm.ts'), 'utf8')).toBe(base)
      const at = src.indexOf('void pollAuthUntilFork(sid, () => false, loginUntil).then(async fin => {')
      expect(at).toBeGreaterThan(0)
      const before = src.slice(at - 400, at)
      expect(before).toContain('writeLoginConfirm(STATE_DIR, { chatId: chat_id, sessionId: sid, ts: Date.now(), until: loginUntil })')
      const after = src.slice(at, at + 400)
      const c = after.indexOf('clearLoginConfirm(STATE_DIR, sid)')
      expect(c).toBeGreaterThan(0)
      expect(c).toBeLessThan(after.indexOf('await reportLoginFork('))
      const onStart = src.slice(src.indexOf('onStart: info => {'), src.indexOf('onStart: info => {') + 1200)
      expect(onStart).toMatch(/if \(!loginConfirmChecked\) \{\s*loginConfirmChecked = true\s*void confirmLoginAfterRestart\(STATE_DIR,/)
      expect(onStart).toContain('poll: (sid, deadline) => pollAuthUntilFork(sid, () => false, deadline)')
    })
  }

  test('telegram: the self-poll watcher marks and clears too', () => {
    const src = readFileSync(join(PLUGINS, 'telegram', 'server.ts'), 'utf8')
    const w = src.slice(src.indexOf('async function watchSelfPollLogin('), src.indexOf('async function watchSelfPollLogin(') + 600)
    expect(w.indexOf('writeLoginConfirm(STATE_DIR, { chatId, sessionId: sid, ts: Date.now(), until: deadline })'))
      .toBeLessThan(w.indexOf('await pollAuthUntil('))
    expect(w.indexOf('clearLoginConfirm(STATE_DIR, sid)')).toBeGreaterThan(w.indexOf('await pollAuthUntil('))
    expect(w.indexOf('clearLoginConfirm(STATE_DIR, sid)')).toBeLessThan(w.indexOf('await reportLoginTerminal('))
  })

  test('the generator copies it, and codex ships it', () => {
    expect(readFileSync(join(import.meta.dir, '..', 'generator', 'generate.ts'), 'utf8')).toContain("'loginconfirm.ts', // DIVE-10412")
    expect(JSON.parse(readFileSync(join(PLUGINS, 'telegram-codex', 'package.json'), 'utf8')).files).toContain('loginconfirm.ts')
  })
})
