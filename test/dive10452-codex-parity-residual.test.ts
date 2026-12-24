// DIVE-10452: the residual of DIVE-9629's Codex parity, closed. /goal on Codex's
// own thread goal, /checkpoint + /resume on the dispatcher's thread, /update via
// the host plugin refresh, the wait-loop guard as a Codex PreToolUse hook, and
// «More» on the permission prompt. Every arm runs the Codex plugin, never the
// Claude one (the Claude plugin is read only to pin the shared wait-loop copy).
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  ChannelDispatcher,
  goalStatusText,
  isThreadId,
  type DispatchMessage,
  type DispatcherState,
  type HoldClock,
  type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'
import { codexWaitRefusal, decide, shellCommand } from '../plugins/telegram-codex/hooks/wait-loop-guard.ts'
import { refreshOutcome } from '../plugins/telegram-codex/update.ts'

const CODEX = join(import.meta.dir, '..', 'plugins', 'telegram-codex')
const read = (rel: string) => readFileSync(join(CODEX, rel), 'utf8')
const NOW = Date.UTC(2026, 11, 12, 12, 0, 0)
const telegram = (id: string, text = id): DispatchMessage => ({ id, text, route: { source: 'telegram', chat_id: '42' } })
const goal = (op: any, objective?: string): DispatchMessage =>
  ({ id: `g-${op}-${Math.random()}`, text: '/goal', control: 'goal', goal: { op, ...(objective !== undefined ? { objective } : {}) }, route: { source: 'telegram', chat_id: '42' } })
const resume = (threadId: string): DispatchMessage =>
  ({ id: `r-${Math.random()}`, text: '/resume', control: 'resume-session', resumeThread: threadId, route: { source: 'telegram', chat_id: '42' } })

function harness(o: { resumeThrows?: boolean; noThread?: boolean } = {}) {
  let saved: DispatcherState | null = o.noThread ? { seen: [], pending: [] } : { threadId: 'thread-0001', seen: [], pending: [] }
  const requests: Array<{ method: string; params: any }> = []
  const published: Array<{ route: any; text: string; meta: any }> = []
  let goalRow: any = null
  let n = 1
  const rpc: RpcPort = {
    async request(method, params) {
      requests.push({ method, params })
      if (method === 'thread/resume') {
        if (o.resumeThrows && params.threadId !== 'thread-0001') throw new Error('no rollout found')
        return { thread: { id: params.threadId } }
      }
      if (method === 'thread/start') { if (o.noThread) throw new Error('offline'); return { thread: { id: 'thread-0001' } } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      if (method === 'thread/goal/set') {
        goalRow = { ...(goalRow ?? { createdAt: Math.floor(NOW / 1000) - 600, timeUsedSeconds: 0, tokensUsed: 0 }),
          threadId: params.threadId, ...(params.objective != null ? { objective: params.objective } : {}), status: params.status ?? 'active' }
        return { goal: goalRow }
      }
      if (method === 'thread/goal/get') return { goal: goalRow }
      if (method === 'thread/goal/clear') { const had = Boolean(goalRow); goalRow = null; return { cleared: had } }
      throw new Error(`unexpected ${method}`)
    },
  }
  const clock: HoldClock = { now: () => NOW, later: () => () => {} }
  const dispatcher = new ChannelDispatcher(
    rpc,
    { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } },
    { publish: async (route, text, meta) => { published.push({ route, text, meta }) } },
    '/workspace', undefined, undefined, clock, () => false,
  )
  const turns = () => requests.filter(r => r.method === 'turn/start')
  const finish = (turnId: string, status = 'completed') =>
    dispatcher.notification('turn/completed', { threadId: saved?.threadId, turn: { id: turnId, status } })
  return { dispatcher, requests, published, turns, finish, persisted: () => saved }
}

describe('DIVE-10452: /goal runs on Codex\'s own thread goal', () => {
  test('a goal set while idle is set on the thread and starts a turn on it', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    expect(await h.dispatcher.submit(goal('set', 'ship the pricing page'))).toBe('ran')
    const set = h.requests.find(r => r.method === 'thread/goal/set')
    expect(set?.params).toEqual({ threadId: 'thread-0001', objective: 'ship the pricing page', status: 'active' })
    expect(h.published.some(p => p.text.startsWith('🎯 Goal set: ship the pricing page'))).toBe(true)
    expect(h.turns()).toHaveLength(1)
    expect(JSON.stringify(h.turns()[0]!.params.input)).toContain('ship the pricing page')
    expect(h.persisted()!.goal).toMatchObject({ objective: 'ship the pricing page', threadId: 'thread-0001' })
  })

  test('a goal set mid-turn starts no second turn and says the running one finishes first', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1', 'long job'))
    await h.dispatcher.submit(goal('set', 'tidy the backlog'))
    expect(h.turns()).toHaveLength(1)
    expect(h.published.find(p => p.text.startsWith('🎯 Goal set'))!.text).toContain('running turn finishes first')
  })

  test('status, pause, resume and clear each answer from the thread goal', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(goal('status'))
    expect(h.published.at(-1)!.text).toStartWith('No goal set.')
    await h.dispatcher.submit(goal('set', 'write the docs'))
    await h.finish('turn-1')
    await h.dispatcher.submit(goal('status'))
    expect(h.published.at(-1)!.text).toBe('🎯 Goal: write the docs\nset 10 min ago')
    await h.dispatcher.submit(goal('pause'))
    expect(h.requests.at(-1)!.params).toEqual({ threadId: 'thread-0001', status: 'paused' })
    expect(h.published.at(-1)!.text).toStartWith('⏸ Goal paused.')
    await h.dispatcher.submit(goal('resume'))
    expect(h.published.some(p => p.text === '▶ Goal resumed: write the docs')).toBe(true)
    expect(h.turns()).toHaveLength(2) // resumed while idle → it gets back to work
    await h.finish('turn-2')
    await h.dispatcher.submit(goal('clear'))
    expect(h.requests.some(r => r.method === 'thread/goal/clear')).toBe(true)
    expect(h.published.at(-1)!.text).toBe('Goal cleared.')
    expect(h.persisted()!.goal).toBeUndefined()
  })

  test('a turn Codex starts on its own for the goal is adopted and answers in the goal\'s chat', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(goal('set', 'keep CI green'))
    await h.finish('turn-1')
    await h.dispatcher.notification('turn/started', { threadId: 'thread-0001', turn: { id: 'cont-9' } })
    expect(h.persisted()!.active).toMatchObject({ turnId: 'cont-9', message: { id: 'goal:cont-9' } })
    await h.dispatcher.notification('item/completed', {
      threadId: 'thread-0001', turnId: 'cont-9', item: { id: 'i1', type: 'agentMessage', text: 'CI is green again.', phase: 'final_answer' },
    })
    expect(h.published.some(p => p.text.includes('CI is green again.') && p.route.chat_id === '42')).toBe(true)
    await h.finish('cont-9')
    expect(h.persisted()!.active).toBeUndefined()
  })

  test('without a goal, a turn nobody here started is not adopted', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.notification('turn/started', { threadId: 'thread-0001', turn: { id: 'stray' } })
    expect(h.persisted()!.active).toBeUndefined()
  })

  test('Codex marking the goal complete says so once and drops it', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(goal('set', 'migrate the tests'))
    await h.finish('turn-1')
    await h.dispatcher.notification('thread/goal/updated', { threadId: 'thread-0001', goal: { objective: 'migrate the tests', status: 'complete' } })
    expect(h.published.at(-1)!.text).toBe('🎯 Goal done: migrate the tests')
    expect(h.persisted()!.goal).toBeUndefined()
  })

  test('an empty objective or a missing op is refused without asking Codex anything', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(goal('set', '   '))
    expect(h.published.at(-1)).toMatchObject({ meta: { kind: 'error' } })
    expect(h.requests.some(r => r.method.startsWith('thread/goal/'))).toBe(false)
  })

  test('goalStatusText names a paused goal and its work time', () => {
    expect(goalStatusText({ objective: 'x', status: 'paused', createdAt: NOW - 7_200_000, timeUsedSeconds: 1800 }, NOW))
      .toBe('⏸ Goal (paused): x\nset 2 h ago · 30 min of work')
  })
})

describe('DIVE-10452: /checkpoint + /resume reopen a saved Codex thread', () => {
  test('resume at the turn boundary reopens the saved thread; the current one becomes a receipt', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(telegram('tg-1', 'busy'))
    expect(await h.dispatcher.submit(resume('thread-saved-77'))).toBe('queued')
    expect(h.requests.filter(r => r.method === 'thread/resume')).toHaveLength(1) // only the boot resume so far
    await h.finish('turn-1')
    const r = h.requests.filter(r => r.method === 'thread/resume').at(-1)!
    expect(r.params.threadId).toBe('thread-saved-77')
    expect(h.persisted()!.threadId).toBe('thread-saved-77')
    expect(h.persisted()!.sessions?.at(-1)).toMatchObject({ threadId: 'thread-0001', reason: 'left for a /resume checkpoint' })
    expect(h.published.at(-1)!.text).toBe('▶ Back in session thread-s, with its full history.')
  })

  test('a failed resume keeps the current thread and says so', async () => {
    const h = harness({ resumeThrows: true })
    await h.dispatcher.initialize()
    await h.dispatcher.submit(resume('thread-gone-1'))
    expect(h.persisted()!.threadId).toBe('thread-0001')
    expect(h.published.at(-1)).toMatchObject({ meta: { kind: 'error' } })
    expect(h.published.at(-1)!.text).toContain('Still on the current one.')
  })

  test('resuming the thread already open changes nothing', async () => {
    const h = harness()
    await h.dispatcher.initialize()
    await h.dispatcher.submit(resume('thread-0001'))
    expect(h.published.at(-1)!.text).toBe('📌 Already in that session.')
    expect(h.persisted()!.sessions ?? []).toHaveLength(0)
  })

  test('thread ids are shape-checked', () => {
    expect(isThreadId('019a8c2e-1b2c-7d3e-9f00-aa11bb22cc33')).toBe(true)
    expect(isThreadId('../etc')).toBe(false)
    expect(isThreadId('')).toBe(false)
  })
})

describe('DIVE-10452: the wait-loop guard on Codex', () => {
  const paired = () => {
    const d = mkdtempSync(join(tmpdir(), 'cx-wait-'))
    writeFileSync(join(d, 'access.json'), JSON.stringify({ allowFrom: ['1'], groups: {}, pending: {}, dmPolicy: 'allowlist' }))
    return d
  }
  const call = (command: unknown, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command, ...extra }, tool_use_id: 't', turn_id: 'u' })

  test('wait-loop.ts is a byte copy of the Claude plugin\'s detector', () => {
    expect(read('hooks/wait-loop.ts')).toBe(readFileSync(join(CODEX, '..', 'telegram', 'hooks', 'lib', 'wait-loop.ts'), 'utf8'))
  })

  test('a long sleep loop on a paired seat is denied with a Codex reason', () => {
    const out: any = decide(call('for i in $(seq 1 40); do gh pr checks 1; sleep 15; done'), paired())
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(out.hookSpecificOutput.hookEventName).toBe('PreToolUse')
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain('End your turn')
    expect(out.hookSpecificOutput.permissionDecisionReason).not.toContain('run_in_background')
  })

  test('allowed: an unpaired seat, a short wait, real work, a non-shell tool, junk input', () => {
    const unpaired = mkdtempSync(join(tmpdir(), 'cx-wait-'))
    expect(decide(call('while true; do sleep 30; done'), unpaired)).toBeNull()
    expect(decide(call('for i in 1 2 3; do sleep 5; done'), paired())).toBeNull()
    expect(decide(call('npm test -- foo.test.ts'), paired())).toBeNull()
    expect(decide(JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: 'sleep 999' } }), paired())).toBeNull()
    expect(decide('not json', paired())).toBeNull()
  })

  test('an argv-array command and Codex\'s timeout_ms are read', () => {
    expect(shellCommand({ tool_name: 'Bash', tool_input: { command: ['bash', '-lc', 'sleep 600'] } }).command).toBe('bash -lc sleep 600')
    expect(decide(call('sleep 600', { timeout_ms: 30_000 }), paired())).toBeNull()
  })

  test('DIVE-11508: a timeout over 120 s is refused, wait or not, when the payload carries one', () => {
    const cmd = "ssh qa 'python3 run131.py wait 14097 540'"
    const out: any = decide(call(cmd, { timeout_ms: 580_000 }), paired())
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain('580 s timeout')
    expect(out.hookSpecificOutput.permissionDecisionReason).not.toContain('run_in_background')
    expect(decide(call(cmd, { timeout_ms: 120_000 }), paired())).toBeNull()
    expect(decide(call(cmd), paired())).toBeNull() // Codex 0.153.3's own shape: command only
    const unpaired = mkdtempSync(join(tmpdir(), 'cx-wait-'))
    expect(decide(call(cmd, { timeout_ms: 580_000 }), unpaired)).toBeNull()
  })

  test('the hook process prints the deny envelope and always exits 0', () => {
    const dir = paired()
    const r = spawnSync('bun', [join(CODEX, 'hooks', 'wait-loop-guard.ts')],
      { input: call('until gh run view 5 --json status | grep -q completed; do sleep 20; done'), env: { ...process.env, TELEGRAM_STATE_DIR: dir }, encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny')
    const ok = spawnSync('bun', [join(CODEX, 'hooks', 'wait-loop-guard.ts')], { input: call('ls'), env: { ...process.env, TELEGRAM_STATE_DIR: dir }, encoding: 'utf8' })
    expect(ok.status).toBe(0)
    expect(ok.stdout).toBe('')
  })

  test('the manifest asks 5dive-agent-start to wire it as a PreToolUse hook', () => {
    const mf = JSON.parse(read('.codex-plugin/plugin.json'))
    expect(mf.fivedive.codex_hooks).toEqual([{ event: 'PreToolUse', command: 'hooks/wait-loop-guard.ts', timeout: 5 }])
    expect(existsSync(join(CODEX, 'hooks', 'wait-loop-guard.ts'))).toBe(true)
    expect(codexWaitRefusal({ wait: true, seconds: Infinity, why: 'a long sleep' })).toContain('with no end')
  })
})

describe('DIVE-10452: /update and «More» on the bridge', () => {
  const server = read('server.ts')

  test('refreshOutcome: this seat named in the bounce list, or a new version, is a change', () => {
    expect(refreshOutcome('--- fork agents needing a bounce: leo sam ---\n', 'leo', '0.5.70', '0.5.70').changed).toBe(true)
    expect(refreshOutcome('changed nothing\n', 'leo', '0.5.70', '0.5.71')).toEqual({ changed: true, text: '⬆️ Telegram bridge updated: v0.5.70 → v0.5.71.' })
    expect(refreshOutcome('--- fork agents needing a bounce: sam ---\n', 'leo', '0.5.70', '0.5.70'))
      .toEqual({ changed: false, text: '✅ Already up to date (telegram-codex v0.5.70).' })
  })

  test('/update runs the host refresh for this agent and restarts only on a change', () => {
    expect(server).toContain(`['-n', '/usr/local/bin/5dive-refresh-plugins.sh', me]`)
    expect(server).toContain('if (!r.ok || !r.changed) { await bot.api.sendMessage(chat_id, r.text); return true }')
    expect(server).toMatch(/case 'update': \{[\s\S]*?await restartAgent\(name, updateId\)/)
  })

  test('the permission prompt carries «More», which opens the full request with Allow/Deny kept', () => {
    expect(server).toContain(".text('ℹ️ More',  `tgcodex:more:${reqId}`)")
    expect(server).toContain('const more = /^tgcodex:more:([A-Za-z0-9_-]+)$/.exec(data)')
    expect(server).toContain('await ctx.editMessageText(approvalDetails(req), { reply_markup: kb })')
  })

  test('/checkpoint saves the dispatcher thread; /resume and /goal post their controls', () => {
    expect(server).toContain("writeCheckpoint({ threadId, ...(label ? { label } : {}), savedAt: new Date().toISOString() })")
    expect(server).toContain("postDispatcherControl('resume-session', chat_id, topicThread(ctx), undefined, undefined, { resumeThread: cp.threadId })")
    expect(server).toContain("postDispatcherControl('goal', chat_id, topicThread(ctx), undefined, undefined,")
  })

  test('the dispatcher inbox refuses a goal or resume on the wrong verb', () => {
    const disp = read('dispatcher.ts')
    expect(disp).toContain("(msg?.goal !== undefined && msg?.control !== 'goal')")
    expect(disp).toContain("(msg?.control === 'resume-session' && !isThreadId(msg?.resumeThread))")
  })
})
