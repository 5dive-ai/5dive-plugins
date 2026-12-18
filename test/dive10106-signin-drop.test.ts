// DIVE-10106: a company admin switched off Claude subscription access for Claude
// Code. Claude Code then never loads the org policy, logs "Channel notifications
// registered", and drops every Telegram message before its first log line. The
// bridge sees the message was never taken in, reads why from the seat's own
// transcripts, and tells the sender once per window. A seat whose session takes
// the message in gets nothing (negative control).
import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, appendFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cacheDirName, channelDeliveries } from '../plugins/telegram/channelroute'
import { makeDropWatch, lastSigninState, dropNoticeText, DROP_NOTIFIED_FILE, type DropKind } from '../plugins/telegram/signinwatch'
import {
  isOrgRefusalText,
  isOrgRefusalPayload,
  endedOnOrgRefusal,
  isSigninRefusalText,
  endedOnSigninRefusal,
  ORG_REFUSAL_NOTICE,
} from '../plugins/telegram/hooks/lib/signin'

const MARKER = 'telegram channel: route-marker 1623702.1796619985982'
const dbg = (debug: string) => JSON.stringify({ debug, timestamp: '2026-12-07T05:06:26.050Z', sessionId: 's', cwd: '/home/claude/projects/acme' })
const stderrLine = (text: string) => JSON.stringify({ error: `Server stderr: ${text}\n`, timestamp: '2026-12-07T05:06:26.041Z' })
const REGISTERED = dbg('Channel notifications registered')
const DELIVERED = (n: number) => dbg(`notifications/claude/channel (${n} chars)`)
const PERMISSION = dbg('notifications/claude/channel/permission: abc → allow (matched pending)')

// The shape of a refused seat's transcript line, 2026-12-05T07:57:36Z (Claude Code 2.1.337).
const ORG_TEXT = 'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access'
const apiError = (text: string, error: string) => JSON.stringify({
  type: 'assistant', isApiErrorMessage: true, error, timestamp: '2026-12-05T07:57:36.173Z',
  message: { model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text }] },
})
const answer = (text: string) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-05T08:00:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text }] } })
const prompt = (text: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } })

describe('reading the evidence', () => {
  test('deliveries are counted after our marker only, never permission lines', () => {
    const log = [DELIVERED(9), stderrLine(MARKER), REGISTERED, DELIVERED(53), PERMISSION, DELIVERED(18)].join('\n')
    expect(channelDeliveries(log, MARKER)).toBe(2)
    expect(channelDeliveries([stderrLine(MARKER), REGISTERED].join('\n'), MARKER)).toBe(0)
    expect(channelDeliveries(REGISTERED, MARKER)).toBe(-1)
  })

  // DIVE-10921 (report 3962): Claude Code 2.1.326 logs `notifications/claude/channel: <text>`.
  test('both delivery line forms count; a permission line never does', () => {
    const colon = dbg('notifications/claude/channel: hello from telegram')
    const log = [stderrLine(MARKER), DELIVERED(12), colon, PERMISSION, dbg('notifications/claude/channel/permission_request: abc')].join('\n')
    expect(channelDeliveries(log, MARKER)).toBe(2)
    expect(channelDeliveries([stderrLine(MARKER), colon, colon].join('\n'), MARKER)).toBe(2)
    expect(channelDeliveries([stderrLine(MARKER), PERMISSION].join('\n'), MARKER)).toBe(0)
  })

  test("the company's refusal is its own kind; /login's refusal stays signin; an answer after either clears it", () => {
    expect(lastSigninState([[prompt('hi'), apiError(ORG_TEXT, 'oauth_org_not_allowed')].join('\n')])).toBe('org')
    expect(lastSigninState([apiError('OAuth token revoked · Please run /login', 'authentication_failed')])).toBe('signin')
    expect(lastSigninState([apiError(ORG_TEXT, 'oauth_org_not_allowed'), answer('Done.')])).toBeNull()
    // Newest file last: a refusal yesterday, an answer today = working now.
    expect(lastSigninState([apiError(ORG_TEXT, 'oauth_org_not_allowed'), answer('Done.')].map(String))).toBeNull()
    expect(lastSigninState([answer('ok'), apiError(ORG_TEXT, '')])).toBe('org')
    expect(lastSigninState([apiError('API Error: 529 Overloaded', 'overloaded')])).toBeNull()
    // The agent's own words are never read as a refusal.
    expect(lastSigninState([answer(ORG_TEXT)])).toBeNull()
  })

  test('the StopFailure hook reads the same refusal, and /login is not offered for it', () => {
    expect(isOrgRefusalText(ORG_TEXT)).toBe(true)
    expect(isOrgRefusalText('', 'oauth_org_not_allowed')).toBe(true)
    expect(isSigninRefusalText(ORG_TEXT, 'oauth_org_not_allowed')).toBe(false)
    expect(isOrgRefusalPayload({ error: 'oauth_org_not_allowed' })).toBe(true)
    expect(isOrgRefusalPayload({ last_assistant_message: `API Error: 403 ${ORG_TEXT}` })).toBe(true)
    expect(isOrgRefusalPayload({ error: 'rate_limit', error_details: 'usage limit' })).toBe(false)
    const entries = [JSON.parse(apiError(ORG_TEXT, 'oauth_org_not_allowed'))]
    expect(endedOnOrgRefusal(entries)).toBe(true)
    expect(endedOnSigninRefusal(entries)).toBe(false)
  })
})

describe('the words', () => {
  test("a partner's client never hears 5dive, in any kind or language", () => {
    for (const kind of ['org', 'signin', 'dropped'] as DropKind[]) {
      for (const lang of ['en', 'ru'] as const) {
        expect(dropNoticeText(kind, lang, true)).not.toMatch(/5dive/i)
        expect(dropNoticeText(kind, lang, true).length).toBeGreaterThan(20)
      }
    }
  })
  test('the owner hears why and both fixes', () => {
    const t = dropNoticeText('org', 'en', false)
    expect(t).toBe(ORG_REFUSAL_NOTICE.owner.en)
    expect(t).toMatch(/admin switched off my AI sign-in/)
    expect(t).toMatch(/connect a different AI for me in the 5dive app \(My team/)
    expect(t).toMatch(/turn Claude Code access back on/)
    expect(t.split(/\s+/).length).toBeLessThanOrEqual(60)
    expect(dropNoticeText('org', 'ru', false)).toMatch(/Моя команда/)
    expect(dropNoticeText('dropped', 'en', false)).toMatch(/\/restart/)
  })
})

describe('the watch', () => {
  let root: string, logPath: string, projects: string, stateDir: string
  const cwd = '/home/claude/projects/acme'
  let decision: 'bound' | 'refused' | 'org_policy' | 'unknown'
  let clock: number
  let sends: { chat: string; kind: DropKind }[]
  let pending: (() => void)[]

  const watch = (over: Partial<Parameters<typeof makeDropWatch>[0]> = {}) => makeDropWatch({
    dir: stateDir,
    marker: MARKER,
    probe: { decision: () => decision, logFile: () => logPath, cwd: () => cwd },
    projectsRoot: projects,
    send: async (chat, kind) => { sends.push({ chat, kind }) },
    log: () => {},
    now: () => clock,
    schedule: fn => { pending.push(fn) },
    ...over,
  })
  const transcript = (...lines: string[]) => writeFileSync(join(projects, cacheDirName(cwd), 'cf650195.jsonl'), lines.join('\n') + '\n')
  // Hand the message over, let Claude Code log (or not), then run the check.
  async function deliver(w: ReturnType<typeof makeDropWatch>, chat: string, takenIn: boolean) {
    const fire = w.arm(chat)
    if (takenIn) appendFileSync(logPath, DELIVERED(40) + '\n')
    const p = fire()
    for (const fn of pending.splice(0)) fn()
    return p
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'dive10106-'))
    stateDir = join(root, 'state')
    projects = join(root, 'projects')
    mkdirSync(stateDir)
    mkdirSync(join(projects, cacheDirName(cwd)), { recursive: true })
    logPath = join(root, 'mcp.jsonl')
    writeFileSync(logPath, [stderrLine(MARKER), REGISTERED].join('\n') + '\n')
    decision = 'bound'
    clock = 1_796_626_340_000
    sends = []
    pending = []
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  test('dropped, the company refused the sign-in: the sender is told why, once', async () => {
    transcript(prompt('hi'), apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    const w = watch()
    expect(await deliver(w, '111', false)).toBe('org')
    expect(sends).toEqual([{ chat: '111', kind: 'org' }])
    // A second DM inside the window gets nothing new.
    clock += 30 * 60_000
    expect(await deliver(w, '111', false)).toBe('none')
    expect(sends.length).toBe(1)
    // Another chat is its own window.
    expect(await deliver(w, '222', false)).toBe('org')
    // Past the window, told again.
    clock += 3 * 60 * 60_000
    expect(await deliver(w, '111', false)).toBe('org')
    expect(sends.length).toBe(3)
  })

  test('the window survives a bridge restart (it is on disk)', async () => {
    transcript(apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    await deliver(watch(), '111', false)
    expect(existsSync(join(stateDir, DROP_NOTIFIED_FILE))).toBe(true)
    expect(await deliver(watch(), '111', false)).toBe('none')
    expect(sends.length).toBe(1)
  })

  test('negative control: a session that takes the message in gets no notice, even with an old refusal on record', async () => {
    transcript(apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    expect(await deliver(watch(), '111', true)).toBe('delivered')
    expect(sends).toEqual([])
  })

  test('a delivery ends the break: the next drop is told at once', async () => {
    transcript(apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    const w = watch()
    await deliver(w, '111', false)
    clock += 60_000
    expect(await deliver(w, '111', true)).toBe('delivered')
    expect(JSON.parse(readFileSync(join(stateDir, DROP_NOTIFIED_FILE), 'utf8'))).toEqual({})
    clock += 60_000
    expect(await deliver(w, '111', false)).toBe('org')
    expect(sends.length).toBe(2)
  })

  test('dropped with no refusal on record: the plain "not loaded" notice', async () => {
    transcript(prompt('hi'), answer('hello'))
    expect(await deliver(watch(), '111', false)).toBe('dropped')
  })

  test('only a bound gate is watched; no log found is no evidence', async () => {
    transcript(apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    for (const d of ['refused', 'org_policy', 'unknown'] as const) {
      decision = d
      expect(await deliver(watch(), '111', false)).toBe('none')
    }
    decision = 'bound'
    expect(await deliver(watch({ probe: { decision: () => 'bound', logFile: () => null, cwd: () => cwd } }), '111', false)).toBe('none')
    expect(sends).toEqual([])
  })

  test('a failed send is not remembered, so the next message tries again', async () => {
    transcript(apiError(ORG_TEXT, 'oauth_org_not_allowed'))
    let fail = true
    const w = watch({ send: async (chat, kind) => { if (fail) throw new Error('403 blocked'); sends.push({ chat, kind }) } })
    expect(await deliver(w, '111', false)).toBe('none')
    fail = false
    expect(await deliver(w, '111', false)).toBe('org')
  })
})
