// DIVE-11957: Anthropic asked an account to verify itself and the owner got the
// bare code "verification_required". Both StopFailure hooks and Telegram's Stop
// hook are driven for real; a local Bot API stub records what was sent.

import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { anthropicLink, isVerifyText, verifyNotice, verifyRequest } from '../plugins/telegram/hooks/lib/verify'
import { SIGNIN_NOTICE } from '../plugins/telegram/hooks/lib/signin'
import type { TranscriptEntry } from '../plugins/telegram/hooks/lib/types'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const STOP = join(PLUGINS, 'telegram', 'hooks', 'stop-reply-check.ts')
const STOPFAILURE = join(PLUGINS, 'telegram', 'hooks', 'stopfailure-notify.ts')
const DASH = join(PLUGINS, 'dashboard', 'hooks', 'stopfailure-notify.ts')
const CHAT = '1234567890'
const LINK = 'https://portal.anthropic.com/verify?org=00000000-0000-4000-8000-000000000000'
const lineWith = (link: string) =>
  `Your account can't receive replies from Claude right now. You can find the next step in the Anthropic Verification Portal: ${link}`

const inbound = (text: string, plugin = 'telegram', chat = CHAT) =>
  ({
    type: 'user',
    message: { role: 'user', content: `<channel source="plugin:${plugin}:${plugin}" chat_id="${chat}" message_id="7" user="owner" ts="2026-12-23T17:00:00Z">${text}</channel>` },
  }) as unknown as TranscriptEntry
const apiError = (t: string, error = 'verification_required') =>
  ({ type: 'assistant', isApiErrorMessage: true, error, message: { content: [{ type: 'text', text: t }] } }) as unknown as TranscriptEntry
const said = (t: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } }) as unknown as TranscriptEntry

describe('reading it', () => {
  test("Claude Code's code or its sentence, on an API error only", () => {
    expect(isVerifyText('', 'verification_required')).toBe(true)
    expect(isVerifyText('OAuth token revoked · Please run /login', 'authentication_failed')).toBe(false)
    expect(verifyRequest([inbound('hi'), apiError(lineWith(LINK))])).toEqual({ link: LINK })
    expect(verifyRequest([inbound('hi'), apiError(lineWith(LINK), 'unknown')])).toEqual({ link: LINK })
    expect(verifyRequest([], { error: 'verification_required', last_assistant_message: lineWith(LINK) })).toEqual({ link: LINK })
    // The agent's own words, or an answer since, are not it.
    expect(verifyRequest([inbound('hi'), said(lineWith(LINK))], { last_assistant_message: lineWith(LINK) })).toBeNull()
    expect(verifyRequest([apiError(lineWith(LINK)), inbound('again'), said('Back.')])).toBeNull()
  })

  test('only a link on an Anthropic host is passed on', () => {
    expect(anthropicLink(`see ${LINK}.`)).toBe(LINK)
    expect(anthropicLink('https://claude.ai/settings')).toBe('https://claude.ai/settings')
    for (const bad of [
      'https://portal.anthropic.com.example.com/verify',
      'https://notanthropic.com/verify',
      'https://portal.anthropic.com@example.com/verify',
      'https://portal.anthropic.com:8443/verify',
      'https://portal.anthropic.com\\@example.com/verify',
      'https://example.com/?u=https://portal.anthropic.com/verify',
      'http://portal.anthropic.com/verify',
    ]) {
      const got = anthropicLink(bad)
      // The backslash form is cut at the backslash: what is left is Anthropic's own site.
      expect(got === null || new URL(got).hostname === 'portal.anthropic.com').toBe(true)
      expect(got ?? '').not.toContain('example.com')
    }
    expect(verifyRequest([apiError(lineWith('https://example.com/verify'))])).toEqual({ link: null })
  })

  test('the words: no code, no sign in again, no 5dive', () => {
    for (const lang of ['en', 'ru'] as const) {
      for (const link of [LINK, null]) {
        expect(verifyNotice(link, lang)).not.toMatch(/verification_required|sign in|log ?in|войдите|5dive/i)
        expect(verifyNotice(link, lang).includes(LINK)).toBe(link !== null)
      }
    }
  })
})

let home: string
let bin: string
let stub: ReturnType<typeof spawn> | null = null
let stubLog = ''
let apiBase = ''

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'dive11957-'))
  mkdirSync(join(home, 'state'), { recursive: true })
  writeFileSync(join(home, 'state', 'access.json'), JSON.stringify({ dmPolicy: 'pairing', allowFrom: [CHAT] }))
  bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'tmux'), '#!/bin/sh\ncase "$1" in capture-pane) exit 0 ;; *) exit 1 ;; esac\n')
  chmodSync(join(bin, 'tmux'), 0o755)
  stubLog = join(home, 'stub.jsonl')
  writeFileSync(stubLog, '')
  stub = spawn(process.execPath, [join(import.meta.dir, 'helpers', 'telegram-stub.ts')], {
    env: { ...process.env, STUB_LOG: stubLog, STUB_MODE: 'ok' },
    stdio: 'ignore',
  })
  for (let i = 0; i < 200 && !apiBase; i++) {
    const first = readFileSync(stubLog, 'utf8').split('\n')[0]
    const port = first ? (JSON.parse(first) as { port?: number }).port : undefined
    if (port) apiBase = `http://127.0.0.1:${port}`
    else await new Promise(r => setTimeout(r, 50))
  }
  if (!apiBase) throw new Error('telegram stub never bound a port')
})
afterEach(() => {
  stub?.kill()
  stub = null
  apiBase = ''
  rmSync(home, { recursive: true, force: true })
})

const sent = () =>
  readFileSync(stubLog, 'utf8').split('\n').filter(Boolean)
    .map(l => JSON.parse(l) as { chatId: string; text: string; port?: number })
    .filter(c => c.port === undefined)

function run(hook: string, entries: TranscriptEntry[], payload: Record<string, unknown> = {}, extra: Record<string, string> = {}) {
  const transcript = join(home, `t-${Math.random().toString(36).slice(2)}.jsonl`)
  writeFileSync(transcript, entries.map(e => JSON.stringify(e)).join('\n') + '\n')
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    HOME: home, USER: 'agent-assistant', TMPDIR: home, PATH: `${bin}:${process.env.PATH}`,
    TELEGRAM_STATE_DIR: join(home, 'state'), TELEGRAM_BOT_TOKEN: '000:FAKE', TELEGRAM_API_BASE: apiBase,
    TMUX: '', TELEGRAM_PROFILE: '', ...extra,
  }
  for (const k of ['CLAUDE_CONFIG_DIR', 'DASHBOARD_STATE_DIR', 'ANTHROPIC_BASE_URL']) delete env[k]
  return spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ transcript_path: transcript, stop_hook_active: false, ...payload }),
    encoding: 'utf8', env, timeout: 20000,
  }).status
}
const FAIL = { hook_event_name: 'StopFailure', error: 'verification_required' }
const T = 30000

describe('Telegram, driven', () => {
  test('the plain message with the link, once for repeat failures', () => {
    for (let i = 0; i < 3; i++) expect(run(STOPFAILURE, [inbound('ping'), apiError(lineWith(LINK))], FAIL)).toBe(0)
    expect(sent().map(m => [m.chatId, m.text])).toEqual([[CHAT, verifyNotice(LINK, 'en')]])
  }, T)

  test('in the language the owner wrote in; a partner client gets the link too', () => {
    run(STOPFAILURE, [inbound('ты тут?'), apiError(lineWith(LINK))], FAIL, { TELEGRAM_PROFILE: 'lite' })
    expect(sent().map(m => m.text)).toEqual([verifyNotice(LINK, 'ru')])
  }, T)

  test('a foreign link is never sent', () => {
    run(STOPFAILURE, [inbound('ping'), apiError(lineWith('https://example.com/verify'))], FAIL)
    expect(sent().map(m => m.text)).toEqual([verifyNotice(null, 'en')])
  }, T)

  test('control: an expired sign-in still says sign in again', () => {
    run(STOPFAILURE, [inbound('ping'), apiError('OAuth token revoked · Please run /login', 'authentication_failed')], { ...FAIL, error: 'authentication_failed' })
    expect(sent().map(m => m.text)).toEqual([SIGNIN_NOTICE.owner.en])
  }, T)

  test('the Stop hook says it too, not the raw line', () => {
    run(STOP, [inbound('ping'), apiError(lineWith(LINK))])
    expect(sent().map(m => m.text)).toEqual([verifyNotice(LINK, 'en')])
  }, T)
})

describe('the web chat, driven', () => {
  const box = () => join(home, '.claude', 'channels', 'dashboard', 'notice-outbox')
  const notices = () =>
    (existsSync(box()) ? readdirSync(box()).filter(n => n.endsWith('.json')) : [])
      .map(n => (JSON.parse(readFileSync(join(box(), n), 'utf8')) as { text: string }).text)

  test('one notice with the link for repeat failures', () => {
    for (let i = 0; i < 2; i++) run(DASH, [inbound('hello', 'dashboard', 'dashboard'), apiError(lineWith(LINK))], FAIL)
    expect(notices()).toEqual([verifyNotice(LINK, 'en')])
  }, T)

  test('control: another stop still posts nothing', () => {
    run(DASH, [inbound('hello', 'dashboard', 'dashboard'), apiError('Prompt is too long', 'invalid_request')], { ...FAIL, error: 'invalid_request' })
    expect(notices()).toEqual([])
  }, T)
})
