// DIVE-10585 (box report 3431): Codex pins a thread to the AI provider it was
// started on, and `thread/resume` keeps it there (codex 0.173 app-server
// config_manager.rs load_for_resume: "Cannot change this thread's model
// provider ... on resume"). A seat moved from its ChatGPT login to its own
// provider kept resuming its old OpenAI thread, so compaction ran OpenAI's
// remote compact on the expired login and the seat stopped. Boot now starts a
// fresh thread when the resumed one is on another provider.
import { describe, expect, test } from 'bun:test'
import {
  ChannelDispatcher,
  type DispatchMessage,
  type DispatcherState,
  type ModelSelection,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'

const OLD = '01a07f70-0000-7000-8000-000000000001'
const CHECKPOINT = '01a07f70-0000-7000-8000-000000000002'
const tg = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'telegram', chat_id: '42' } })

function harness(configured: ModelSelection | null, savedProvider: Record<string, string | undefined>) {
  let saved: DispatcherState | null = {
    seen: [], pending: [], threadId: OLD, recent: ['check the invoices'],
    context: { threadId: OLD, calls: 12, inContext: 90_000 } as any,
  }
  const requests: Array<{ method: string; params: Record<string, unknown> }> = []
  const published: Array<{ route: any; text: string; meta: any }> = []
  let nextThread = 1
  let nextTurn = 1
  const rpc: RpcPort = {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/start') return { thread: { id: `thread-${nextThread++}` }, model: 'deepseek-v4.1-flash', modelProvider: 'fivedive-custom' }
      if (method === 'thread/resume') {
        const id = params.threadId as string
        const p = savedProvider[id]
        return { thread: { id }, model: params.model ?? 'gpt-6', ...(p === undefined ? {} : { modelProvider: p }) }
      }
      if (method === 'turn/start') return { turn: { id: `turn-${nextTurn++}` } }
      throw new Error(`unexpected ${method}`)
    },
  }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => saved ? structuredClone(saved) : null, save: s => { saved = structuredClone(s) } },
    { publish: async (route, text, meta) => { published.push({ route, text, meta }) } },
    '/workspace',
    configured === null ? undefined : async () => configured,
  )
  return { dispatcher, requests, published, persisted: () => saved! }
}
const methods = (h: { requests: Array<{ method: string }> }) => h.requests.map(r => r.method)
const CUSTOM: ModelSelection = { model: 'deepseek-v4.1-flash', provider: 'fivedive-custom' }

describe('a resumed thread on another AI provider (DIVE-10585)', () => {
  test('the report 3431 seat: an openai thread on a fivedive-custom seat starts fresh, old one receipted', async () => {
    const h = harness(CUSTOM, { [OLD]: 'openai' })
    await h.dispatcher.initialize()
    expect(methods(h)).toEqual(['thread/resume', 'thread/start'])
    const s = h.persisted()
    expect(s.threadId).toBe('thread-1')
    expect(s.context).toBeUndefined()
    expect(s.sessions).toEqual([expect.objectContaining({
      threadId: OLD, reason: 'started on another AI provider (openai, the seat now uses fivedive-custom)', calls: 12, inContext: 90_000,
    })])
    expect(s.handoff).toContain(`the previous thread (${OLD}) is saved`)
    expect(s.handoff).toContain('"check the invoices"')
    // Not a lost thread: no "none of the earlier conversation" recovery fact.
    expect(s.recovery).toBeUndefined()
    // The fresh thread answers the next message, and the person hears why once.
    await h.dispatcher.submit(tg('m1', 'READY?'))
    const turn = h.requests.find(r => r.method === 'turn/start')!
    expect(turn.params.threadId).toBe('thread-1')
    const notices = h.published.filter(p => /another AI provider/.test(p.text))
    expect(notices).toHaveLength(1)
    expect(notices[0].text).toContain(OLD.slice(0, 8))
  })

  test('control: a native ChatGPT seat resuming its openai thread keeps it', async () => {
    const h = harness({ model: 'gpt-6', provider: 'openai' }, { [OLD]: 'openai' })
    await h.dispatcher.initialize()
    expect(methods(h)).toEqual(['thread/resume'])
    expect(h.persisted().threadId).toBe(OLD)
    expect(h.persisted().sessions).toBeUndefined()
    expect(h.persisted().notice).toBeUndefined()
  })

  test('control: a custom seat resuming its own fivedive-custom thread keeps it', async () => {
    const h = harness(CUSTOM, { [OLD]: 'fivedive-custom' })
    await h.dispatcher.initialize()
    expect(methods(h)).toEqual(['thread/resume'])
    expect(h.persisted().threadId).toBe(OLD)
  })

  test('the reverse move (custom thread, seat back on openai) also starts fresh', async () => {
    const h = harness({ provider: 'openai' }, { [OLD]: 'fivedive-custom' })
    await h.dispatcher.initialize()
    expect(methods(h)).toEqual(['thread/resume', 'thread/start'])
    expect(h.persisted().threadId).toBe('thread-1')
  })

  test('no reading, no change: an app-server that reports no modelProvider, or no configured provider', async () => {
    const a = harness(CUSTOM, { [OLD]: undefined })
    await a.dispatcher.initialize()
    expect(methods(a)).toEqual(['thread/resume'])
    expect(a.persisted().threadId).toBe(OLD)
    const b = harness({ model: 'deepseek-v4.1-flash' }, { [OLD]: 'openai' })
    await b.dispatcher.initialize()
    expect(methods(b)).toEqual(['thread/resume'])
    const c = harness(null, { [OLD]: 'openai' })
    await c.dispatcher.initialize()
    expect(methods(c)).toEqual(['thread/resume'])
  })

  test('/resume to a checkpoint on another provider is refused and the current thread stays', async () => {
    const h = harness(CUSTOM, { [OLD]: 'fivedive-custom', [CHECKPOINT]: 'openai' })
    await h.dispatcher.initialize()
    await h.dispatcher.submit({ ...tg('r1', '/resume'), control: 'resume-session', resumeThread: CHECKPOINT } as DispatchMessage)
    expect(h.persisted().threadId).toBe(OLD)
    expect(h.published.some(p => /started on another AI provider/.test(p.text) && p.meta.kind === 'error')).toBe(true)
  })

  test('/resume to a checkpoint on the seat provider still works', async () => {
    const h = harness(CUSTOM, { [OLD]: 'fivedive-custom', [CHECKPOINT]: 'fivedive-custom' })
    await h.dispatcher.initialize()
    await h.dispatcher.submit({ ...tg('r1', '/resume'), control: 'resume-session', resumeThread: CHECKPOINT } as DispatchMessage)
    expect(h.persisted().threadId).toBe(CHECKPOINT)
  })
})
