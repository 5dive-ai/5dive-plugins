// DIVE-9977 (box report 2302): a Codex seat's 73-word reply was refused by the
// chat cap, the cut-it rewrite turn started (turn/started, its user message)
// and then the app-server sent nothing at all. The turn held `state.active`
// forever, so three later owner messages sat "queued" with no answer and no
// error. A started turn that goes silent is now interrupted by a watchdog on
// the host tick; one the interrupt does not end is released and the host
// restarts the app-server. The chat hears one line (or, for a rewrite turn,
// the reply as written) and the queue moves.
import { describe, expect, test } from 'bun:test'
import {
  ChannelDispatcher,
  STALL_INTERRUPT_GRACE_MS,
  STALL_LINE,
  STALL_MS,
  STALL_OPEN_ITEM_MS,
  type DispatchMessage,
  type DispatcherState,
  type HoldClock,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'

const LONG = Array.from({ length: 73 }, (_, i) => `word${i}`).join(' ')
const dash = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'dashboard', chat_id: 'owner' } })
const tg = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'telegram', chat_id: '42' } })

/** A fake app-server: answers requests, emits nothing unless the test says so. */
function harness(o: { interrupt?: 'ok' | 'error'; restart?: boolean } = {}) {
  let saved: DispatcherState | null = { threadId: 'thread-1', seen: [], pending: [] }
  const requests: Array<{ method: string; params: any }> = []
  const published: Array<{ text: string; meta: any }> = []
  const restarts: string[] = []
  let now = 1_000_000
  let n = 1
  const clock: HoldClock = { now: () => now, later: () => () => {} }
  const rpc: RpcPort = {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/resume') return { thread: { id: params.threadId } }
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      if (method === 'turn/interrupt') {
        if (o.interrupt === 'error') throw new Error('app-server unavailable')
        return {}
      }
      throw new Error(`unexpected ${method}`)
    },
  }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } },
    {
      publish: async (_route, text, meta) => { published.push({ text, meta }) },
      ...(o.restart ? { restart: (why: string) => { restarts.push(why) } } : {}),
    },
    '/workspace',
    undefined,
    undefined,
    clock,
  )
  const turns = () => requests.filter(r => r.method === 'turn/start')
  const interrupts = () => requests.filter(r => r.method === 'turn/interrupt')
  const say = (turnId: string, text: string, phase = 'final_answer') =>
    dispatcher.notification('item/completed', { threadId: 'thread-1', turnId, item: { type: 'agentMessage', id: `i-${turnId}`, text, phase } })
  const end = (turnId: string, status = 'completed') =>
    dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: turnId, status } })
  const advance = (ms: number) => { now += ms }
  return { dispatcher, requests, published, restarts, turns, interrupts, say, end, advance, persisted: () => saved! }
}

/** Report 2302's shape: a reply over the cap, then a rewrite turn that never moves. */
async function stuckRewrite(h: ReturnType<typeof harness>) {
  await h.dispatcher.initialize()
  await h.dispatcher.submit(dash('m1', 'tell me about the plan'))
  await h.say('turn-1', LONG)
  await h.end('turn-1')
  expect(h.turns()).toHaveLength(2)
  expect(h.turns()[1]!.params.clientUserMessageId).toBe('cut-turn-1')
  // The rewrite turn starts, logs its user message, then silence.
  await h.dispatcher.notification('turn/started', { threadId: 'thread-1', turn: { id: 'turn-2' } })
  await h.dispatcher.notification('item/started', { threadId: 'thread-1', turnId: 'turn-2', item: { type: 'userMessage', id: 'u-2' } })
  await h.dispatcher.notification('item/completed', { threadId: 'thread-1', turnId: 'turn-2', item: { type: 'userMessage', id: 'u-2' } })
  // Three owner messages queue behind it, as in the report.
  expect(await h.dispatcher.submit(dash('m2'))).toBe('queued')
  expect(await h.dispatcher.submit(dash('m3'))).toBe('queued')
  expect(await h.dispatcher.submit(dash('m4'))).toBe('queued')
}

describe('DIVE-9977: a started turn that goes silent no longer holds the queue', () => {
  test('before the stall window nothing is interrupted', async () => {
    const h = harness()
    await stuckRewrite(h)
    h.advance(STALL_MS - 1_000)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(0)
    expect(h.persisted().active?.turnId).toBe('turn-2')
  })

  test('a stalled rewrite is interrupted, the reply goes as written, and the queue moves', async () => {
    const h = harness()
    await stuckRewrite(h)
    h.advance(STALL_MS + 1_000)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(1)
    expect(h.interrupts()[0]!.params.turnId).toBe('turn-2')
    // The app-server honours the interrupt.
    await h.end('turn-2', 'interrupted')
    // The owner gets the original reply (never silence), not a "resend" line.
    const answers = h.published.filter(p => p.meta.kind === 'message')
    expect(answers.map(a => a.text)).toEqual([LONG])
    expect(h.published.some(p => p.text === STALL_LINE)).toBe(false)
    expect(h.published.some(p => p.meta.kind === 'error')).toBe(false)
    // The next owner message runs now.
    expect(h.turns()).toHaveLength(3)
    expect(h.turns()[2]!.params.clientUserMessageId).toBe('m2')
    expect(h.persisted().lastTurnError?.detail).toContain('stalled')
    await h.say('turn-3', 'short answer')
    await h.end('turn-3')
    expect(h.turns()[3]!.params.clientUserMessageId).toBe('m3')
  })

  test('an ordinary stalled turn tells the chat one line, then the queue moves', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(dash('m1'))
    // Another chat's message waits (the same chat's would steer the turn).
    expect(await h.dispatcher.submit(tg('m2'))).toBe('queued')
    h.advance(STALL_MS + 1_000)
    await h.dispatcher.tick()
    await h.end('turn-1', 'interrupted')
    expect(h.published.filter(p => p.meta.kind === 'error').map(p => p.text)).toEqual([STALL_LINE])
    expect(h.turns().map(t => t.params.clientUserMessageId)).toEqual(['m1', 'm2'])
  })

  test('an interrupt that fails: released at once, the reply goes, the host restarts, nothing starts on the wedged server', async () => {
    const h = harness({ interrupt: 'error', restart: true })
    await stuckRewrite(h)
    h.advance(STALL_MS + 1_000)
    await h.dispatcher.tick()
    expect(h.restarts).toHaveLength(1)
    expect(h.published.filter(p => p.meta.kind === 'message').map(p => p.text)).toEqual([LONG])
    const state = h.persisted()
    expect(state.active).toBeUndefined()
    expect(state.pending.map(m => m.id)).toEqual(['m2', 'm3', 'm4'])
    expect(h.turns()).toHaveLength(2)
  })

  test('an interrupt acknowledged but the turn never ends: released after the grace', async () => {
    const h = harness({ restart: true })
    await stuckRewrite(h)
    h.advance(STALL_MS + 1_000)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(1)
    h.advance(STALL_INTERRUPT_GRACE_MS - 1_000)
    await h.dispatcher.tick()
    expect(h.restarts).toHaveLength(0)
    h.advance(2_000)
    await h.dispatcher.tick()
    expect(h.restarts).toHaveLength(1)
    expect(h.persisted().active).toBeUndefined()
    expect(h.persisted().pending.map(m => m.id)).toEqual(['m2', 'm3', 'm4'])
  })

  test('with no host restart, an abandoned turn lets the next message start', async () => {
    const h = harness({ interrupt: 'error' })
    await stuckRewrite(h)
    h.advance(STALL_MS + 1_000)
    await h.dispatcher.tick()
    expect(h.turns()[2]!.params.clientUserMessageId).toBe('m2')
  })

  test('progress keeps a turn alive; an open item stretches the window', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(tg('m1'))
    for (let i = 0; i < 4; i++) {
      h.advance(STALL_MS - 1_000)
      await h.dispatcher.notification('item/agentMessage/delta', { threadId: 'thread-1', turnId: 'turn-1', itemId: 'a', delta: 'x' })
      await h.dispatcher.tick()
    }
    expect(h.interrupts()).toHaveLength(0)
    // A silent tool call: open item, no output.
    await h.dispatcher.notification('item/started', { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'commandExecution', id: 'c1', command: 'sleep 900' } })
    h.advance(STALL_MS + 60_000)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(0)
    h.advance(STALL_OPEN_ITEM_MS)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(1)
  })

  test('a turn waiting on the owner for an approval is not a stall', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(dash('m1'))
    let answer!: () => void
    const waiting = h.dispatcher.waitingOnOwner(() => new Promise<void>(r => { answer = r }))
    h.advance(STALL_MS * 2)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(0)
    answer()
    await waiting
    h.advance(STALL_MS - 1_000)
    await h.dispatcher.tick()
    expect(h.interrupts()).toHaveLength(0)
  })

  test('an owner /stop is still "Stopped", not a stall line', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(dash('m1'))
    await h.dispatcher.submit({ ...dash('s1', '/stop'), control: 'interrupt' })
    await h.end('turn-1', 'interrupted')
    expect(h.published.some(p => p.text === '✋ Stopped.')).toBe(true)
    expect(h.published.some(p => p.text === STALL_LINE)).toBe(false)
  })

  test('a rewrite turn that FAILS sends the reply as written instead of an error', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(dash('m1'))
    await h.say('turn-1', LONG)
    await h.end('turn-1')
    await h.dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: 'turn-2', status: 'failed', error: { message: 'context window exceeded' } } })
    expect(h.published.filter(p => p.meta.kind === 'message').map(p => p.text)).toEqual([LONG])
    expect(h.published.some(p => p.meta.kind === 'error')).toBe(false)
  })
})
