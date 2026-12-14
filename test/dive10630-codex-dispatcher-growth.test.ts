// DIVE-10630 (box report 3504): a Codex seat's dispatcher grew to 2.4 GB and
// 64% CPU over ~80 h while 5dive's servers were unreachable, then replayed
// two-day-old task wakes and closed ten sessions in a row after a restart.
// (a) a hung submit is not re-submitted on every 15 s inbox drain;
// (b) a failed file gets one retry chain, backing off, not one more per drain;
// (c) queued teammate resets onto a fresh session are skipped and stale task
//     wakes are dropped, while the owner's message still runs;
// (d) an app-server call that never answers fails, frees the queue's lock and
//     tells the host to restart the app-server.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChannelDispatcher,
  inboxIngester,
  INBOX_RETRY_MAX_MS,
  STALE_AGENT_MS,
  timedRpc,
  type DispatchMessage,
  type DispatcherState,
  type HoldClock,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'

/** Fails the arm instead of hanging it when nothing ever settles (the pre-fix shape). */
const within = <T>(p: Promise<T>, ms = 1_000) => Promise.race([
  p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`still pending after ${ms} ms`)), ms)),
])
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

describe('inbox ingest (DIVE-10630)', () => {
  test('(a) a file whose submit never settles is submitted once across 10 drains', async () => {
    let calls = 0
    const ingest = inboxIngester(() => { calls++; return new Promise<void>(() => {}) }, () => {})
    for (let i = 0; i < 10; i++) { ingest('m1.json'); await flush() }
    expect(calls).toBe(1)
  })

  test('a file that was handled is handled again on a later drain (it is not stuck busy)', async () => {
    let calls = 0
    const ingest = inboxIngester(() => { calls++ }, () => {})
    ingest('m1.json'); await flush()
    ingest('m1.json'); await flush()
    expect(calls).toBe(2)
  })

  test('(b) a failing file gets ONE retry chain across 10 drains, backing off to the cap', async () => {
    let calls = 0
    const timers: Array<{ fn: () => void; ms: number }> = []
    const ingest = inboxIngester(() => { calls++; throw new Error('app-server unavailable') }, (fn, ms) => { timers.push({ fn, ms }) })
    for (let i = 0; i < 10; i++) { ingest('m1.json'); await flush() }
    expect(calls).toBe(1)
    expect(timers).toHaveLength(1)
    // The chain itself: each retry schedules exactly the next one, doubling.
    for (let i = 0; i < 8; i++) {
      timers.shift()!.fn(); await flush()
      for (let d = 0; d < 3; d++) { ingest('m1.json'); await flush() }
      expect(timers).toHaveLength(1)
    }
    expect(calls).toBe(9)
    expect(timers[0]!.ms).toBe(INBOX_RETRY_MAX_MS)
  })

  test('dispatcher.ts routes every inbox file through the ingester', () => {
    const src = readFileSync(join(import.meta.dir, '../plugins/telegram-codex/dispatcher.ts'), 'utf8')
    expect(src).toContain('const ingest = inboxIngester(handleInbox)')
    expect(src).not.toContain('setTimeout(() => ingest(')
    expect(src).toContain('new ChannelDispatcher(timedRpc(rpc,')
  })
})

function harness(o: { pending?: DispatchMessage[]; rpc?: RpcPort } = {}) {
  let saved: DispatcherState | null = { threadId: 'thread-0', seen: [], pending: o.pending ?? [] }
  const requests: Array<{ method: string; params: any }> = []
  const logs: string[] = []
  let n = 1
  let t = 1
  const now = Date.parse('2026-12-14T06:00:00Z')
  const clock: HoldClock = { now: () => now, later: () => () => {} }
  const rpc: RpcPort = o.rpc ?? {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/resume') return { thread: { id: params.threadId } }
      if (method === 'thread/start') return { thread: { id: `thread-${t++}` } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      throw new Error(`unexpected ${method}`)
    },
  }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } },
    { publish: async () => {}, log: line => { logs.push(line) } },
    '/workspace', undefined, undefined, clock,
  )
  return { dispatcher, requests, logs, now, persisted: () => saved! }
}

const at = (ms: number) => new Date(ms).toISOString()
const agentReset = (id: string, when: number): DispatchMessage =>
  ({ id, text: '/clear', control: 'new-session', route: { source: 'agent', chat_id: '5dive-cli' }, received_at: at(when) })
const agentWake = (id: string, when: number): DispatchMessage =>
  ({ id, text: `TASK-105 wake ${id}`, route: { source: 'agent', chat_id: '5dive-cli' }, received_at: at(when) })
const owner = (id: string, when: number): DispatchMessage =>
  ({ id, text: 'hello?', route: { source: 'telegram', chat_id: '42' }, received_at: at(when) })

describe('queue after a long outage (DIVE-10630)', () => {
  test('(c) 5 teammate resets + 2 stale wakes + 1 owner message → one reset, owner runs, wakes dropped', async () => {
    const now = Date.parse('2026-12-14T06:00:00Z')
    const old = now - 2 * 24 * 3_600_000
    const h = harness({
      pending: [
        agentReset('r1', old), agentReset('r2', old), agentWake('w1', old),
        agentReset('r3', old), agentReset('r4', old), agentWake('w2', old),
        agentReset('r5', old), owner('o1', old),
      ],
    })
    await h.dispatcher.initialize()
    await h.dispatcher.tick()
    expect(h.requests.filter(r => r.method === 'thread/start')).toHaveLength(1)
    const turns = h.requests.filter(r => r.method === 'turn/start')
    expect(turns.map(r => r.params.clientUserMessageId)).toEqual(['o1'])
    const s = h.persisted()
    expect(s.sessions ?? []).toHaveLength(1)
    expect(s.pending).toHaveLength(0)
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'w1', 'w2', 'o1']) expect(s.seen).toContain(id)
    expect(h.logs.filter(l => l.startsWith('dropped a teammate message'))).toHaveLength(2)
    expect(h.logs.filter(l => l.startsWith("skipped a teammate's reset"))).toHaveLength(4)
  })

  test('a stale task wake arriving straight from the inbox is dropped, a recent one runs', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    expect(await h.dispatcher.submit(agentWake('w-old', h.now - STALE_AGENT_MS - 1000))).toBe('dropped')
    expect(await h.dispatcher.submit(agentWake('w-new', h.now - 60_000))).toBe('started')
    expect(h.requests.filter(r => r.method === 'turn/start').map(r => r.params.clientUserMessageId)).toEqual(['w-new'])
  })

  test("an owner's old message is never dropped, and an owner's reset of a fresh session still runs", async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(agentReset('r1', h.now))
    const ownerReset: DispatchMessage = { id: 'c1', text: '/clear', control: 'new-session', route: { source: 'telegram', chat_id: '42' } }
    await h.dispatcher.submit(ownerReset)
    expect(h.requests.filter(r => r.method === 'thread/start')).toHaveLength(2)
    expect(await h.dispatcher.submit(owner('o-old', h.now - 3 * STALE_AGENT_MS))).toBe('started')
  })

  test('a teammate reset after a turn ran on the fresh session does reset it', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(agentReset('r1', h.now))
    await h.dispatcher.submit(agentWake('w1', h.now))
    await h.dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' } })
    await h.dispatcher.submit(agentReset('r2', h.now))
    expect(h.requests.filter(r => r.method === 'thread/start')).toHaveLength(2)
  })
})

describe('a hung app-server call (DIVE-10630)', () => {
  test('(d) a turn/start that never answers times out, the lock frees, and the host is told to restart', async () => {
    const requests: string[] = []
    const wedged: string[] = []
    const hung: RpcPort = {
      async request(method, params) {
        requests.push(method)
        if (method === 'thread/resume') return { thread: { id: params.threadId } }
        if (method === 'turn/start') return new Promise(() => {})
        throw new Error(`unexpected ${method}`)
      },
    }
    const h = harness({ rpc: timedRpc(hung, { ms: 50, onTimeout: why => { wedged.push(why) } }) })
    await h.dispatcher.initialize()
    const first = h.dispatcher.submit(owner('o1', h.now))
    await expect(within(first)).rejects.toThrow('turn/start got no answer')
    expect(wedged).toHaveLength(1)
    // The serial lock is free: the next step runs (and times out on its own).
    const second = h.dispatcher.submit(owner('o2', h.now))
    await expect(within(second)).rejects.toThrow('turn/start got no answer')
    expect(requests.filter(m => m === 'turn/start')).toHaveLength(2)
  })

  test('a call outside the timed set is not cut off', async () => {
    const wedged: string[] = []
    let resolve!: (v: unknown) => void
    const port = timedRpc({ request: () => new Promise(r => { resolve = r }) }, { ms: 20, onTimeout: w => { wedged.push(w) } })
    const p = port.request('thread/resume', {})
    await new Promise(r => setTimeout(r, 60))
    resolve({ ok: true })
    expect(await p).toEqual({ ok: true })
    expect(wedged).toHaveLength(0)
  })
})
