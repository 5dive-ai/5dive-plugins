// DIVE-9629: what a Codex-using owner can control from Telegram, brought up to
// the Claude seat. /stop interrupts the TURN (app-server `turn/interrupt`), not
// the pane; /model picks live from the account's own list; /account switches;
// a usage limit holds the message and runs it after the reset, with «Switch
// to <account>» when another Codex account has room. Every arm runs the Codex
// dispatcher (or its pure helpers), never the Claude plugin.
import { describe, expect, test } from 'bun:test'
import {
  ChannelDispatcher,
  type DispatchMessage,
  type DispatcherState,
  type HoldClock,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'
import {
  MAX_HELD, RESUME_PAD_MS, isUsageLimit, limitResetAt, modelChoices, pickSwitchAccount, pickedModel, scopeAccounts,
} from '../plugins/telegram-codex/limit-hold.ts'

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0)
const telegram = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'telegram', chat_id: '42' } })
const agent = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'agent' } })
const control = (op: any, extra: Record<string, unknown> = {}): DispatchMessage =>
  ({ id: `c-${op}-${Math.random()}`, text: `/${op}`, control: op, route: { source: 'telegram', chat_id: '42' }, ...extra })
const LIMIT = { message: "You've hit your usage limit.", codexErrorInfo: 'usageLimitExceeded' }

type Opts = { limits?: any; saved?: DispatcherState; resumeNow?: boolean; interruptThrows?: boolean }
function harness(o: Opts = {}) {
  let saved: DispatcherState | null = o.saved ?? { threadId: 'thread-1', seen: [], pending: [] }
  const requests: Array<{ method: string; params: any }> = []
  const published: Array<{ text: string; meta: any }> = []
  const timers: Array<{ fn: () => void; ms: number; cancelled: boolean }> = []
  let now = NOW
  let n = 1
  const rpc: RpcPort = {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/resume') return { thread: { id: params.threadId } }
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      if (method === 'turn/interrupt') { if (o.interruptThrows) throw new Error('no such turn'); return {} }
      if (method === 'config/value/write') return { status: 'ok' }
      if (method === 'account/rateLimits/read') { if (o.limits === undefined) throw new Error('unsupported'); return o.limits }
      throw new Error(`unexpected ${method}`)
    },
  }
  const clock: HoldClock = {
    now: () => now,
    later: (fn, ms) => { const t = { fn, ms, cancelled: false }; timers.push(t); return () => { t.cancelled = true } },
  }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } },
    { publish: async (_route, text, meta) => { published.push({ text, meta }) } },
    '/workspace', undefined, undefined, clock, () => Boolean(o.resumeNow),
  )
  const turns = () => requests.filter(r => r.method === 'turn/start')
  const finish = (turnId: string, status: string, error?: unknown) =>
    dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: turnId, status, ...(error ? { error } : {}) } })
  const live = () => timers.filter(t => !t.cancelled)
  const fire = async () => { const t = live().at(-1)!; now += t.ms; t.fn(); await new Promise(r => setTimeout(r, 5)) }
  return { dispatcher, requests, published, turns, finish, timers, live, fire, persisted: () => saved, setNow: (t: number) => { now = t } }
}

const fullWindow = (resetSec: number) => ({
  rateLimits: { limitId: 'codex', primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: resetSec }, secondary: null },
})

describe('DIVE-9629: /stop interrupts the Codex turn, not the pane', () => {
  test('interrupt calls turn/interrupt on the running turn; its completion says Stopped, not an error', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1', 'do a long thing'))
    expect(await h.dispatcher.submit(control('interrupt'))).toBe('ran')
    const intr = h.requests.find(r => r.method === 'turn/interrupt')
    expect(intr?.params).toEqual({ threadId: 'thread-1', turnId: 'turn-1' })
    await h.finish('turn-1', 'interrupted')
    expect(h.published.at(-1)).toMatchObject({ text: '✋ Stopped.', meta: { kind: 'control' } })
    expect(h.published.some(p => p.meta.kind === 'error')).toBe(false)
    expect(h.turns()).toHaveLength(1) // never re-run
    expect(h.persisted()!.lastTurnError).toBeUndefined()
    expect(h.persisted()!.active).toBeUndefined()
  })

  test('with nothing running it says so and asks the app-server nothing', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(control('interrupt'))
    expect(h.requests.some(r => r.method === 'turn/interrupt')).toBe(false)
    expect(h.published.at(-1)!.text).toBe('Nothing is running.')
  })

  test('a refused interrupt is reported, and the turn is not marked as stopped', async () => {
    const h = harness({ interruptThrows: true })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1'))
    await h.dispatcher.submit(control('interrupt'))
    expect(h.published.at(-1)).toMatchObject({ meta: { kind: 'error' } })
    expect(h.published.at(-1)!.text).toContain('Could not stop')
  })

  test('queued messages stay queued after a stop and run next', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1'))
    await h.dispatcher.submit({ ...telegram('tg-2'), route: { source: 'telegram', chat_id: '43' } })
    await h.dispatcher.submit(control('interrupt'))
    await h.finish('turn-1', 'interrupted')
    expect(h.turns()).toHaveLength(2)
    expect(h.turns()[1]!.params.clientUserMessageId).toBe('tg-2')
  })
})

describe('DIVE-9629: /model picks live, no restart', () => {
  test('pick-model writes config.toml and the next turn runs on it', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(control('pick-model', { model: 'gpt-6.1-terra' }))
    const write = h.requests.find(r => r.method === 'config/value/write')
    expect(write?.params).toEqual({ keyPath: 'model', value: 'gpt-6.1-terra', mergeStrategy: 'replace' })
    expect(h.published.at(-1)!.text).toBe('🧠 Model now gpt-6.1-terra, from the next turn. No restart.')
    await h.dispatcher.submit(telegram('tg-1'))
    expect(h.turns().at(-1)!.params.model).toBe('gpt-6.1-terra')
    expect(h.dispatcher.configuredModel().model).toBe('gpt-6.1-terra')
  })

  test('the owner pick replaces an Auto model override', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(control('set-model', { model: 'gpt-6.1-luna' }))
    expect(h.dispatcher.modelOverrideNow()).toBe('gpt-6.1-luna')
    await h.dispatcher.submit(control('pick-model', { model: 'gpt-6.1-terra' }))
    expect(h.dispatcher.modelOverrideNow()).toBeUndefined()
  })

  test('a bad id is refused without a config write', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(control('pick-model', { model: 'default' }))
    await h.dispatcher.submit(control('pick-model', { model: 'rm -rf' }))
    expect(h.requests.some(r => r.method === 'config/value/write')).toBe(false)
    expect(h.published.filter(p => p.meta.kind === 'error')).toHaveLength(2)
  })

  test('picker choices: visible, deduped, bounded; a tap is honoured only for an offered id', () => {
    const listed = { data: [
      { id: 'a', model: 'gpt-6.1-sol', displayName: 'GPT-6.1 Sol' },
      { id: 'b', model: 'gpt-6.1-sol' },
      { id: 'c', model: 'secret-model', hidden: true },
      { id: 'd', model: 'gpt-6.1-luna' },
      ...Array.from({ length: 20 }, (_, i) => ({ model: `m-${i}` })),
    ] }
    const c = modelChoices(listed)
    expect(c[0]).toEqual({ id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' })
    expect(c[1]).toEqual({ id: 'gpt-6.1-luna', label: 'gpt-6.1-luna' })
    expect(c.some(x => x.id === 'secret-model')).toBe(false)
    expect(c.length).toBe(8)
    expect(modelChoices(null)).toEqual([])
    expect(pickedModel('mdl:gpt-6.1-luna', c)).toBe('gpt-6.1-luna')
    expect(pickedModel('mdl:gpt-9-unlisted', c)).toBeNull()
    expect(pickedModel('mdl:../x', c)).toBeNull()
  })
})

describe('DIVE-9629: a usage limit holds the message and runs it after the reset', () => {
  const resetSec = Math.floor(NOW / 1000) + 2 * 3600

  test('the limit is told apart from other failures', () => {
    expect(isUsageLimit(LIMIT)).toBe(true)
    expect(isUsageLimit({ message: "You've hit your usage limit. Upgrade to Pro" })).toBe(true)
    // Typed info wins: a per-minute rate limit clears by itself.
    expect(isUsageLimit({ message: 'usage limit', codexErrorInfo: 'rateLimitExceeded' })).toBe(false)
    expect(isUsageLimit({ message: 'context window exceeded' })).toBe(false)
    expect(isUsageLimit(undefined)).toBe(false)
  })

  test('the reset is the latest full window; nothing past, nothing beyond 8 days, nothing guessed', () => {
    const now = NOW
    const s = Math.floor(now / 1000)
    expect(limitResetAt([{ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: s + 60 }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: s + 86400 } }], now)).toBe((s + 86400) * 1000)
    expect(limitResetAt([{ primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: s + 60 }, rateLimitReachedType: 'primary' }], now)).toBe((s + 60) * 1000)
    expect(limitResetAt([{ primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: s + 60 } }], now)).toBeNull()
    expect(limitResetAt([{ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: s - 60 } }], now)).toBeNull()
    expect(limitResetAt([{ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: s + 9 * 86400 } }], now)).toBeNull()
    expect(limitResetAt(null, now)).toBeNull()
  })

  test('held, told when, a new message joins the hold, and both run after the reset in order', async () => {
    const h = harness({ limits: fullWindow(resetSec) })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1', 'first ask'))
    await h.finish('turn-1', 'failed', LIMIT)
    const notice = h.published.at(-1)!
    expect(notice.meta.kind).toBe('limit')
    expect(notice.text).toContain('Codex usage limit reached')
    expect(notice.text).toContain('14:00 UTC (in 2h 0m)')
    expect(h.published.some(p => p.meta.kind === 'error')).toBe(false)
    expect(h.persisted()!.limitHold?.messages.map(m => m.id)).toEqual(['tg-1'])
    expect(h.persisted()!.limitHold?.until).toBe(resetSec * 1000 + RESUME_PAD_MS)

    // Sent while held: no refused turn, joins the hold, told when.
    expect(await h.dispatcher.submit(telegram('tg-2', 'second ask'))).toBe('held')
    expect(h.turns()).toHaveLength(1)
    expect(h.published.at(-1)!.text).toContain('Still at the Codex usage limit')
    expect(h.dispatcher.limitHoldUntil()?.count).toBe(2)

    await h.fire()
    expect(h.turns()).toHaveLength(2)
    expect(h.turns()[1]!.params.clientUserMessageId).toBe('tg-1')
    expect(h.persisted()!.limitHold).toBeUndefined()
    await h.finish('turn-2', 'completed')
    expect(h.turns()[2]!.params.clientUserMessageId).toBe('tg-2')
  })

  test('the hold is bounded', async () => {
    const h = harness({ limits: fullWindow(resetSec) })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-0'))
    await h.finish('turn-1', 'failed', LIMIT)
    for (let i = 1; i <= MAX_HELD + 2; i++) await h.dispatcher.submit(telegram(`tg-${i}`))
    const ids = h.persisted()!.limitHold!.messages.map(m => m.id)
    expect(ids).toHaveLength(MAX_HELD)
    expect(ids.at(-1)).toBe(`tg-${MAX_HELD + 2}`)
  })

  test('/stop drops the hold, and its timer runs nothing', async () => {
    const h = harness({ limits: fullWindow(resetSec) })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1'))
    await h.finish('turn-1', 'failed', LIMIT)
    await h.dispatcher.submit(control('interrupt'))
    expect(h.published.at(-1)!.text).toContain("waiting for the usage limit to reset won't run")
    expect(h.persisted()!.limitHold).toBeUndefined()
    expect(h.live()).toHaveLength(0)
    expect(h.turns()).toHaveLength(1)
  })

  test('no reset reported: one plain notice, nothing held', async () => {
    const h = harness() // account/rateLimits/read unsupported, no pushed report
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1'))
    await h.finish('turn-1', 'failed', LIMIT)
    expect(h.published.at(-1)).toMatchObject({ meta: { kind: 'limit' } })
    expect(h.published.at(-1)!.text).toContain('did not say when it resets')
    expect(h.persisted()!.limitHold).toBeUndefined()
  })

  test('a teammate turn at the limit is not held (its heartbeat brings the work back)', async () => {
    const h = harness({ limits: fullWindow(resetSec) })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(agent('hb-1'))
    await h.finish('turn-1', 'failed', LIMIT)
    expect(h.persisted()!.limitHold).toBeUndefined()
  })

  test('a restart keeps the hold: re-armed before the reset, run at once after a «Switch to» tap', async () => {
    const saved: DispatcherState = {
      threadId: 'thread-1', seen: [], pending: [],
      limitHold: { until: NOW + 3600_000, messages: [telegram('tg-1')] },
    }
    const waiting = harness({ saved: structuredClone(saved) })
    await waiting.dispatcher.initialize()
    expect(waiting.turns()).toHaveLength(0)
    expect(waiting.live()).toHaveLength(1)
    expect(waiting.live()[0]!.ms).toBe(3600_000)

    const switched = harness({ saved: structuredClone(saved), resumeNow: true })
    await switched.dispatcher.initialize()
    expect(switched.turns()).toHaveLength(1)
    expect(switched.turns()[0]!.params.clientUserMessageId).toBe('tg-1')
    expect(switched.persisted()!.limitHold).toBeUndefined()
  })
})

describe('DIVE-9629: /account and the limit notice «Switch to»', () => {
  const nowSec = Math.floor(NOW / 1000)
  const accounts = [
    { name: 'main', types: ['codex'] },
    { name: 'spare', types: ['codex'] },
    { name: 'roomy', types: ['codex'] },
    { name: 'claudeonly', types: ['claude'] },
    { name: 'stale', types: ['codex'] },
  ]
  const usage = [
    { name: 'main', usage: { fiveHour: { pct: 100 }, asOf: nowSec } },
    { name: 'spare', usage: { fiveHour: { pct: 50 }, sevenDay: { pct: 10 }, asOf: nowSec } },
    { name: 'roomy', usage: { fiveHour: { pct: 5 }, sevenDay: { pct: 95 }, asOf: nowSec } },
    { name: 'claudeonly', usage: { fiveHour: { pct: 0 }, asOf: nowSec } },
    { name: 'stale', usage: { fiveHour: { pct: 0 }, asOf: nowSec - 7 * 3600 } },
  ]

  test('offers the same-AI account with room, never the current, another AI, a stale or a near-full one', () => {
    expect(pickSwitchAccount({ active: 'main', type: 'codex', accounts, usage, nowSec })).toBe('spare')
    expect(pickSwitchAccount({ active: 'spare', type: 'codex', accounts, usage, nowSec })).toBeNull()
    expect(pickSwitchAccount({ active: 'main', type: 'codex', accounts, usage: null, nowSec })).toBeNull()
  })

  test('the /account picker lists this AI\'s accounts and keeps the current one', () => {
    expect(scopeAccounts(accounts, 'codex', 'main')).toEqual(['main', 'spare', 'roomy', 'stale'])
    expect(scopeAccounts(accounts, 'codex', 'default')).toEqual(['main', 'spare', 'roomy', 'stale'])
    expect(scopeAccounts([{ name: 'Bad Name', types: ['codex'] }, { name: 'ok', types: ['codex'] }], 'codex', 'x')).toEqual(['ok'])
    expect(scopeAccounts(null, 'codex', 'main')).toEqual([])
  })
})
