// DIVE-9622: 5dive's Auto model on a Codex seat. The heartbeat picks a lighter
// model for a simple task and sends the dispatcher a `set-model` control; the
// dispatcher keeps it as a SESSION override that every later turn/start
// carries. config.toml is never written, so the seat's own model stays the
// owner's pick: `set-model default`, a restart, or a plan refusal of the
// override all go back to it.
import { describe, expect, test } from 'bun:test'
import {
  CONTROL_OPS,
  ChannelDispatcher,
  IMMEDIATE_CONTROLS,
  isModelId,
  type DispatchMessage,
  type DispatcherState,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'

const REFUSAL = "The 'gpt-5.6-luna' model is not supported when using Codex with a ChatGPT account."

const agent = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'agent', chat_id: '5dive-cli' } })
const setModel = (id: string, model?: string): DispatchMessage => ({
  id, text: `/model ${model ?? ''}`.trim(), control: 'set-model', ...(model !== undefined ? { model } : {}),
  route: { source: 'agent', chat_id: '5dive-cli' },
})

function harness(configured: { model?: string; effort?: string } = { model: 'gpt-6-astra', effort: 'high' }) {
  let saved: DispatcherState | null = { threadId: 'thread-1', seen: [], pending: [] }
  const requests: Array<{ method: string; params: any }> = []
  const published: Array<{ text: string; meta: any }> = []
  let n = 1
  const rpc: RpcPort = {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/resume') return { thread: { id: params.threadId }, model: params.model }
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      if (method === 'model/list') return { data: [{ id: 'gpt-6.1-terra', model: 'gpt-6.1-terra' }], nextCursor: null }
      if (method === 'config/value/write') return { status: 'ok' }
      throw new Error(`unexpected ${method}`)
    },
  }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } },
    { publish: async (_route, text, meta) => { published.push({ text, meta }) } },
    '/workspace',
    async () => configured,
  )
  const turns = () => requests.filter(r => r.method === 'turn/start')
  const writes = () => requests.filter(r => r.method === 'config/value/write')
  const done = (turnId: string) =>
    dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: turnId, status: 'completed' } })
  const fail = (turnId: string, message = REFUSAL) =>
    dispatcher.notification('turn/completed', { threadId: 'thread-1', turn: { id: turnId, status: 'failed', error: { message } } })
  return { dispatcher, requests, published, turns, writes, done, fail, persisted: () => saved }
}

describe('DIVE-9622: set-model, a session model override for Auto on Codex', () => {
  test('is advertised and runs immediately, like set-effort', () => {
    expect(CONTROL_OPS).toContain('set-model')
    expect(IMMEDIATE_CONTROLS).toContain('set-model')
  })

  test('the next turns run on the override; config.toml and the seat model are untouched', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    expect(await h.dispatcher.submit(setModel('m1', 'gpt-5.6-luna'))).toBe('ran')
    expect(h.dispatcher.modelOverrideNow()).toBe('gpt-5.6-luna')
    expect(h.published.at(-1)).toMatchObject({ text: '🧠 Model now gpt-5.6-luna for this session, from the next turn.', meta: { kind: 'control' } })

    await h.dispatcher.submit(agent('goal-1', '/goal simple task'))
    expect(h.turns().at(-1)!.params).toMatchObject({ model: 'gpt-5.6-luna', effort: 'high' })
    expect(h.persisted()?.threadModel).toMatchObject({ model: 'gpt-5.6-luna', from: 'turn/start' })
    await h.done('turn-1')
    // A nudge later in the same task stays on the override.
    await h.dispatcher.submit(agent('nudge-1', 'continue'))
    expect(h.turns().at(-1)!.params).toMatchObject({ model: 'gpt-5.6-luna' })

    expect(h.writes()).toHaveLength(0)
    expect(h.dispatcher.configuredModel()).toEqual({ model: 'gpt-6-astra', effort: 'high' })
  })

  test('default, or the seat model itself, drops the override', async () => {
    for (const back of ['default', 'gpt-6-astra']) {
      const h = harness()
      await h.dispatcher.initialize()
      await h.dispatcher.submit(setModel('m1', 'gpt-5.6-luna'))
      await h.dispatcher.submit(setModel('m2', back))
      expect(h.dispatcher.modelOverrideNow()).toBeUndefined()
      expect(h.published.at(-1)!.text).toBe('🧠 Model back to gpt-6-astra, from the next turn.')
      await h.dispatcher.submit(agent('goal-1'))
      expect(h.turns().at(-1)!.params).toMatchObject({ model: 'gpt-6-astra' })
      expect(h.writes()).toHaveLength(0)
    }
  })

  test('a seat on Codex\'s own default goes back to passing no model at all', async () => {
    const h = harness({})
    await h.dispatcher.initialize()
    await h.dispatcher.submit(setModel('m1', 'gpt-5.6-luna'))
    await h.dispatcher.submit(agent('goal-1'))
    expect(h.turns().at(-1)!.params.model).toBe('gpt-5.6-luna')
    await h.done('turn-1')
    await h.dispatcher.submit(setModel('m2', 'default'))
    expect(h.published.at(-1)!.text).toBe('🧠 Model back to its default model, from the next turn.')
    await h.dispatcher.submit(agent('goal-2'))
    expect('model' in h.turns().at(-1)!.params).toBe(false)
  })

  test('a malformed model id changes nothing', async () => {
    expect(isModelId('gpt-5.6-luna')).toBe(true)
    expect(isModelId('default')).toBe(true)
    for (const bad of [undefined, '', ' gpt', 'gpt 5', 'a/b', '--model', 'x'.repeat(81), 5]) expect(isModelId(bad)).toBe(false)
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(setModel('m1', 'gpt 5'))
    await h.dispatcher.submit(setModel('m2'))
    expect(h.dispatcher.modelOverrideNow()).toBeUndefined()
    expect(h.published.map(p => p.meta.kind)).toEqual(['error', 'error'])
    await h.dispatcher.submit(agent('goal-1'))
    expect(h.turns().at(-1)!.params).toMatchObject({ model: 'gpt-6-astra' })
  })

  test('a plan that refuses the override drops it and re-runs the same message on the seat model, config untouched', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(setModel('m1', 'gpt-5.6-luna'))
    await h.dispatcher.submit(agent('goal-1', '/goal simple task'))
    expect(h.turns()[0]!.params).toMatchObject({ model: 'gpt-5.6-luna' })
    await h.fail('turn-1')

    expect(h.dispatcher.modelOverrideNow()).toBeUndefined()
    expect(h.turns()).toHaveLength(2)
    expect(h.turns()[1]!.params).toMatchObject({ model: 'gpt-6-astra', clientUserMessageId: 'goal-1' })
    // Not the DIVE-8462 seat-model fallback: no list read, no config write.
    expect(h.requests.some(r => r.method === 'model/list')).toBe(false)
    expect(h.writes()).toHaveLength(0)
    expect(h.persisted()?.refusedModels).toEqual(['gpt-5.6-luna'])
    expect(h.published.some(p => p.text.includes("can't run gpt-5.6-luna, so this agent now uses gpt-6-astra."))).toBe(true)
  })

  test('pre-fix control: the seat-model refusal path is unchanged (rewrites config.toml from the list)', async () => {
    const h = harness({ model: 'gpt-5.6-luna' })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(agent('goal-1'))
    await h.fail('turn-1')
    expect(h.requests.some(r => r.method === 'model/list')).toBe(true)
    expect(h.writes().at(-1)!.params).toEqual({ keyPath: 'model', value: 'gpt-6.1-terra', mergeStrategy: 'replace' })
  })
})
