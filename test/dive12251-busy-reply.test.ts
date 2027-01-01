// DIVE-12251: an owner who writes to a busy agent hears back within seconds.
//
// Measured 2027-01-01 over 14 days: 137 messages landed mid-task, 51 of 136
// were answered after more than a minute, and ~80% of that wait came after the
// agent had read the message. Three rules, one arm each at least:
//   (A) Claude: the next tool result says "answer now", also in a turn another
//       agent started, once per message;
//   (B) 20 s with nothing sent shows one silent line, gone once answered;
//   (C) Codex: a message behind another source's turn is never silent, and
//       «Answer me now» pauses the turn, answers, and goes on with the work.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as B from '../plugins/telegram/hooks/lib/busyline.ts'
import { isBareAck } from '../plugins/telegram/hooks/lib/transcript.ts'
import { ANSWER_NOW_LINE, ChannelDispatcher, type DispatchMessage, type DispatcherState, type RpcPort } from '../plugins/telegram-codex/dispatcher-core.ts'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const read = (p: string) => readFileSync(join(PLUGINS, p), 'utf8')
let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'd12251-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('off until the host names the seat', () => {
  const env = () => ({ FIVE_BUSY_REPLY_FILE: join(dir, 'flag') }) as NodeJS.ProcessEnv
  test('no file = off; a listed agent = on; anyone else stays off; * = all', () => {
    expect(B.busyReplyOn(env(), 'agent-main')).toBe(false)
    writeFileSync(join(dir, 'flag'), 'main\nmarketing\n')
    expect(B.busyReplyOn(env(), 'agent-main')).toBe(true)
    expect(B.busyReplyOn(env(), 'agent-other')).toBe(false)
    writeFileSync(join(dir, 'flag'), '*')
    expect(B.busyReplyOn(env(), 'agent-other')).toBe(true)
  })
  test('the Codex copy is byte-identical, and the "ok" list matches the transcript one', () => {
    expect(read('telegram-codex/busyline.ts')).toBe(read('telegram/hooks/lib/busyline.ts'))
    for (const t of ['ok', 'Thanks!', '👍', 'ok thanks', 'yes', 'do it', 'ok but why?', '', 'stop'])
      expect([t, B.needsNoWords(t)]).toEqual([t, isBareAck(t)])
  })
})

// ── (A) the real hook, run as Claude Code runs it ───────────────────────────

describe('(A) answer now, at the next tool result', () => {
  const T0 = Date.parse('2027-01-01T10:00:00Z')
  const A2A = '[5dive-msg from=quinn id=1] please check the build'
  const OWNER = '<channel source="plugin:telegram:telegram" chat_id="42" message_id="7">hi</channel>'
  function setup(o: { opener?: string; began?: number; at?: number; flag?: string } = {}) {
    writeFileSync(join(dir, 'access.json'), JSON.stringify({ allowFrom: ['42'] }))
    writeFileSync(join(dir, 'flag'), o.flag ?? '*')
    writeFileSync(join(dir, 't.jsonl'), JSON.stringify({
      type: 'user', timestamp: new Date(o.began ?? T0).toISOString(), message: { content: o.opener ?? OWNER },
    }) + '\n')
    const at = o.at ?? T0 + 30_000
    B.writeMidTask(dir, { chatId: '42', messageId: 9, at })
    // The server stamps this beside it; a message 2 s old is far under the 60 s nudge.
    writeFileSync(join(dir, 'silence.json'), JSON.stringify({ lastInboundAt: Math.floor(Date.now() / 1000) - 2, lastInboundChatId: '42', lastInboundMessageId: 9 }))
  }
  async function hook(extra: Record<string, unknown> = {}): Promise<string> {
    const p = Bun.spawn(['bun', join(PLUGINS, 'telegram/hooks/silence-watchdog.ts')], {
      stdin: new Blob([JSON.stringify({ transcript_path: join(dir, 't.jsonl'), ...extra })]), stdout: 'pipe',
      env: { ...process.env, TELEGRAM_STATE_DIR: dir, FIVE_BUSY_REPLY_FILE: join(dir, 'flag') },
    })
    const out = await new Response(p.stdout).text()
    await p.exited
    return out ? JSON.parse(out).hookSpecificOutput.additionalContext : ''
  }
  test('2 s after a mid-task message the reminder is there, and only once', async () => {
    setup()
    const said = await hook()
    expect(said).toContain('message_id 9')
    expect(said).toContain('one short line now')
    expect(said).toContain('not permission for anything')
    expect(await hook()).toBe('')
  })
  test('also in a turn another agent started', async () => {
    setup({ opener: A2A })
    expect(await hook()).toContain('message_id 9')
  })
  test('parallel tool calls share one reminder', async () => {
    setup()
    const all = await Promise.all([hook(), hook(), hook(), hook()])
    expect(all.filter(Boolean)).toHaveLength(1)
  })
  test('the next message gets its own', async () => {
    setup()
    await hook()
    B.writeMidTask(dir, { chatId: '42', messageId: 10, at: T0 + 60_000 })
    expect(await hook()).toContain('message_id 10')
  })
  test('quiet: the message that opened the turn, an answered one, a helper, a seat not named', async () => {
    setup({ began: T0 + 31_000 })
    expect(await hook()).toBe('')
    setup()
    expect(await hook({ agent_id: 'helper-1' })).toBe('')
    B.writeMidTask(dir, null)
    expect(await hook()).toBe('')
    setup({ flag: 'someone-else' })
    expect(await hook()).toBe('')
  })
})

// ── (B) the line ────────────────────────────────────────────────────────────

function lines(o: { slowSend?: boolean } = {}) {
  let now = 0
  let id = 100
  const timers: Array<{ at: number; fn: () => void; off?: boolean }> = []
  const sent: number[] = []
  const removed: number[] = []
  const held: Array<() => void> = []
  const l = new B.BusyLines({
    send: async () => {
      if (o.slowSend) await new Promise<void>(r => { held.push(r) })
      sent.push(++id)
      return id
    },
    remove: async (_c, m) => { removed.push(m) },
    later: (fn, ms) => { const t = { at: now + ms, fn, off: false }; timers.push(t); return () => { t.off = true } },
    save: s => B.saveLines(dir, s),
  })
  const pass = async (ms: number) => {
    now += ms
    for (const t of timers) if (!t.off && t.at <= now) { t.off = true; t.fn() }
    await Bun.sleep(0)
  }
  return { l, sent, removed, pass, release: () => { for (const r of held.splice(0)) r() } }
}

describe('(B) one silent line after 20 s, gone once answered', () => {
  test('a fast answer shows nothing', async () => {
    const h = lines()
    h.l.arm('42', 9)
    await h.pass(19_000)
    h.l.answered('42', 9)
    await h.pass(60_000)
    expect(h.sent).toEqual([])
  })
  test('20 s with no answer: one line for a burst, removed by the answer', async () => {
    const h = lines()
    h.l.arm('42', 9); h.l.arm('42', 10); h.l.arm('42', 11)
    await h.pass(20_000)
    h.l.arm('42', 12)
    await h.pass(60_000)
    expect(h.sent).toEqual([101])
    h.l.answered('42')
    expect(h.removed).toEqual([101])
  })
  test('an answer to an older message does not count', async () => {
    const h = lines()
    h.l.arm('42', 9)
    expect(h.l.answered('42', 5)).toBe(false)
    await h.pass(20_000)
    expect(h.sent).toHaveLength(1)
  })
  test('an answer inside a burst: the newer message still gets its line, 20 s from that answer', async () => {
    const h = lines()
    h.l.arm('42', 9)
    await h.pass(10_000)
    h.l.arm('42', 10)
    expect(h.l.answered('42', 9)).toBe(false)
    await h.pass(19_000)
    expect(h.sent).toEqual([])
    await h.pass(1_000)
    expect(h.sent).toEqual([101])
    expect(h.l.answered('42', 10)).toBe(true)
    expect(h.removed).toEqual([101])
  })
  test('an answer inside a burst, line already up: it stays, and no second one comes', async () => {
    const h = lines()
    h.l.arm('42', 9); h.l.arm('42', 10)
    await h.pass(20_000)
    h.l.answered('42', 9)
    await h.pass(60_000)
    expect([h.sent, h.removed]).toEqual([[101], []])
    h.l.answered('42', 10)
    expect(h.removed).toEqual([101])
  })
  test('an answer inside a burst while the line is on its way out: still one line', async () => {
    const h = lines({ slowSend: true })
    h.l.arm('42', 9); h.l.arm('42', 10)
    await h.pass(20_000)
    h.l.answered('42', 9)
    await h.pass(20_000) // the first send is still out: no second one may start
    h.release()
    await h.pass(60_000)
    expect([h.sent, h.removed]).toEqual([[101], []])
  })
  test('answered while the line is on its way out: it is taken back', async () => {
    const h = lines({ slowSend: true })
    h.l.arm('42', 9)
    await h.pass(20_000)
    h.l.answered('42')
    h.release()
    await Bun.sleep(0)
    expect(h.removed).toEqual(h.sent)
    expect(h.sent).toHaveLength(1)
  })
  test('a line left by a crash is found at the next start, once', async () => {
    const h = lines()
    h.l.arm('42', 9)
    await h.pass(20_000)
    expect(B.takeLeftLines(dir)).toEqual([{ chatId: '42', messageId: 101 }])
    expect(B.takeLeftLines(dir)).toEqual([])
  })
  test('busy: a step or a typing loop since the last turn end; never idle, never stale', () => {
    const now = 10_000_000
    expect(B.turnBusy({ stepAt: now - 5_000, loopAt: 0, stopAt: now - 9_000, now })).toBe(true)
    expect(B.turnBusy({ stepAt: 0, loopAt: now - 5_000, stopAt: now - 9_000, now })).toBe(true)
    expect(B.turnBusy({ stepAt: now - 9_000, loopAt: now - 9_000, stopAt: now - 5_000, now })).toBe(false)
    expect(B.turnBusy({ stepAt: now - B.BUSY_MAX_MS, loopAt: 0, stopAt: 0, now })).toBe(false)
    expect(B.turnBusy({ stepAt: 0, loopAt: 0, stopAt: 0, now })).toBe(false)
  })
  test("plain words in the owner's language; an English step never shows in a ru chat", () => {
    expect(B.busyLineText('en', { label: 'Run unit tests', generic: 'Running a command' })).toBe("⏳ Finishing a step: Run unit tests.\nI'll answer you next.")
    expect(B.busyLineText('ru', { label: 'Run unit tests', generic: 'Running a command' })).toBe('⏳ Заканчиваю шаг: выполняю команду.\nСледом отвечу вам.')
    expect(B.busyLineText('ru', { label: 'Something new' })).not.toMatch(/[A-Za-z]/)
    expect(B.busyLineText('en', null)).toBe("⏳ Finishing a step.\nI'll answer you next.")
  })
  test('the Claude server: armed for an owner in private, read before the typing loop, silent', () => {
    const src = read('telegram/server.ts')
    const landed = src.indexOf('const landedMidTask = busyReplyOn() && agentBusy()')
    expect(landed).toBeGreaterThan(0)
    expect(src.indexOf('startTypingLoop(chat_id)\n', landed)).toBeGreaterThan(landed)
    expect(src).toMatch(/landedMidTask && msgId != null && ctx\.chat\?\.type === 'private' && senderRole\(access, String\(from\.id\)\) === 'owner'/)
    expect(src).toMatch(/busyLineText\([^\n]*\{ disable_notification: true \}/)
    expect(src).toContain('busyLines.answered(chat_id, reply_to)')
  })
  test('a relay sent by a Stop hook counts as the answer: both hooks record it', () => {
    for (const f of ['stop-reply-check', 'stopfailure-notify']) expect(read(`telegram/hooks/${f}.ts`)).toMatch(/if \(ok\) noteHookSent\(stateDir\(\), chatId\)/)
    B.noteHookSent(dir, '42', 5)
    expect(B.readHookSent(dir)).toEqual({ chatId: '42', at: 5 })
    expect(read('telegram/server.ts')).toMatch(/hookAnswered\(chat\)\) busyLines\.answered\(chat\)/)
  })
  test('the step hook: a helper at work does not refresh the main thread’s clock', async () => {
    writeFileSync(join(dir, 'access.json'), JSON.stringify({ allowFrom: ['42'] }))
    const run = async (p: unknown) => {
      const c = Bun.spawn(['bun', join(PLUGINS, 'telegram/hooks/status-label.ts')], { stdin: new Blob([JSON.stringify(p)]), env: { ...process.env, TELEGRAM_STATE_DIR: dir } })
      await c.exited
      return JSON.parse(readFileSync(join(dir, 'status-label.json'), 'utf8'))
    }
    const main = await run({ tool_name: 'Bash', tool_input: { description: 'Run unit tests' } })
    expect(main.mainAt).toBe(main.at)
    expect(main.generic).toBe('Running a command')
    const helper = await run({ tool_name: 'Read', tool_input: {}, agent_id: 'h1' })
    expect(helper.mainAt).toBe(main.mainAt)
    expect(helper.at).toBeGreaterThan(main.at)
  })
})

// The block of server.ts that decides when the line shows, run as written on a
// fake clock: matching its source text let three broken versions of it pass.
function server(o: { on?: boolean } = {}) {
  const src = read('telegram/server.ts')
  const from = src.indexOf('function currentStep()')
  const to = src.indexOf('type PendingEntry = {')
  expect(from > 0 && to > from).toBe(true)
  const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(src.slice(from, to) + '\n;__out({ agentBusy, busyLines, endBusyWaits });')
  const boot = 1_800_000_000_000
  let now = boot
  let q: any
  const sent: string[] = []
  const removed: number[] = []
  const timers: Array<{ at: number; fn: () => void; off: boolean }> = []
  const ticks: Array<() => void> = []
  const typingStartedAt = new Map<string, number>()
  const stop = join(dir, 'typing-stop')
  const label = join(dir, 'status-label.json')
  const env: Record<string, unknown> = {
    ...B, readFileSync, statSync, STATUS_LABEL_FILE: label, TYPING_STOP_FILE: stop, STATE_DIR: dir, ROUTE_BOOT_MS: boot - 1,
    typingStartedAt, LITE: false, langOfChat: () => 'en', busyReplyOn: () => o.on !== false, Date: { now: () => now },
    bot: { api: {
      sendMessage: async (_c: string, text: string) => { sent.push(text); return { message_id: 100 + sent.length } },
      deleteMessage: async (_c: string, id: number) => { removed.push(id) },
    } },
    setTimeout: (fn: () => void, ms: number) => { const t = { at: now + ms, fn, off: false }; timers.push(t); return t },
    clearTimeout: (t: { off: boolean }) => { t.off = true },
    setInterval: (fn: () => void) => { ticks.push(fn); return {} },
    __out: (v: unknown) => { q = v },
  }
  new Function(...Object.keys(env), js)(...Object.values(env))
  return {
    q, sent, removed,
    step: (l = 'Run unit tests') => writeFileSync(label, JSON.stringify({ at: now, mainAt: now, label: l })),
    endTurn: () => { writeFileSync(stop, ''); utimesSync(stop, now / 1000, now / 1000); typingStartedAt.clear() },
    hookSent: () => B.noteHookSent(dir, '42', now),
    /** What handleInbound does with an owner's message. */
    inbound: (id: number) => {
      const busy = q.agentBusy()
      typingStartedAt.set('42', now)
      if (busy) { B.writeMidTask(dir, { chatId: '42', messageId: id, at: now }); q.busyLines.arm('42', id) }
      return busy
    },
    pass: async (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        now += 1000
        for (const t of timers) if (!t.off && t.at <= now) { t.off = true; t.fn() }
        if (((now - boot) / 1000) % 5 === 0) for (const f of ticks) f()
        await Bun.sleep(0)
      }
    },
  }
}

describe('(B) the Claude server, on a fake clock', () => {
  const busy = async () => { const h = server(); h.step(); await h.pass(1); expect(h.inbound(9)).toBe(true); return h }
  test('busy for 20 s: one line, gone with the answer', async () => {
    const h = await busy()
    await h.pass(19)
    expect(h.sent).toEqual([])
    await h.pass(1)
    expect(h.sent).toEqual(["⏳ Finishing a step: Run unit tests.\nI'll answer you next."])
    h.q.busyLines.answered('42', 9)
    expect(h.removed).toEqual([101])
    expect(B.readMidTask(dir)).toBeNull()
  })
  test('an idle agent arms nothing', async () => {
    const h = server()
    expect(h.inbound(9)).toBe(false)
    h.step(); await h.pass(1); h.endTurn(); await h.pass(1)
    expect(h.inbound(10)).toBe(false)
    await h.pass(30)
    expect(h.sent).toEqual([])
  })
  test('the turn ended inside the 20 s with nothing sent: no line, and the wait is over', async () => {
    const h = await busy()
    await h.pass(5); h.endTurn(); await h.pass(15)
    expect(h.q.busyLines.open()).toEqual([]) // at the 20 s, not a minute later
    await h.pass(70)
    expect(h.sent).toEqual([])
  })
  test('the turn ended with the line up: it does not outlive the work by more than a minute or so', async () => {
    const h = await busy()
    await h.pass(20); h.endTurn()
    await h.pass(70)
    expect([h.sent.length, h.removed]).toEqual([1, [101]])
  })
  test('a hook reached the owner just before the 20 s: no line', async () => {
    const h = await busy()
    await h.pass(19) // the 5 s check has just run without seeing it
    h.hookSent()
    await h.pass(1)
    expect(h.sent).toEqual([])
  })
  test('an answer to the first of two: the second keeps its reminder and its line', async () => {
    const h = await busy()
    await h.pass(10); h.inbound(10); await h.pass(1)
    h.q.busyLines.answered('42', 9)
    expect(B.readMidTask(dir)?.messageId).toBe(10)
    await h.pass(20)
    expect(h.sent).toHaveLength(1)
  })
  test('the agent waits for the owner: nothing then, but a later message gets its line', async () => {
    const h = server()
    h.step('Waiting for your answer'); await h.pass(1); h.inbound(9)
    await h.pass(25)
    expect(h.sent).toEqual([])
    h.step(); h.inbound(10)
    await h.pass(20)
    expect(h.sent).toHaveLength(1)
  })
  test('/stop and /clear take the line off at once, and the cut-off turn no longer reads as busy', async () => {
    const h = await busy()
    await h.pass(25)
    h.q.endBusyWaits()
    expect(h.removed).toEqual([101])
    expect(B.readMidTask(dir)).toBeNull()
    await h.pass(1)
    expect(h.q.agentBusy()).toBe(false)
    h.step() // new work after it does
    expect(h.q.agentBusy()).toBe(true)
  })
  test('every /stop and /clear handler does it', () => {
    const src = read('telegram/server.ts')
    expect(src).toMatch(/`\$\{target\}:0`, 'C-c'\]\)\n\s+endBusyWaits\(\)/)
    expect(src).toMatch(/`\$\{target\}:0`, '\/clear', 'Enter'\]\)\n\s+endBusyWaits\(\)/)
    expect(src).toMatch(/`\$\{user\}:0`, \.\.\.keys\]\)\n\s+endBusyWaits\(\)/)
    expect(src).toMatch(/function proxyToClaudeTUI\([^\n]*\n  if \(line === '\/clear'\) endBusyWaits\(\)/)
  })
})

// ── (C) Codex ───────────────────────────────────────────────────────────────

const tg = (id: string, text = `question ${id}`): DispatchMessage => ({ id, text, route: { source: 'telegram', chat_id: '42' } })
const work = (id: string, text = 'build the report'): DispatchMessage => ({ id, text, route: { source: 'agent', chat_id: 'main' } })

function codex(o: { on?: boolean; interrupt?: 'ok' | 'error'; bytes?: number } = {}) {
  let saved: DispatcherState | null = { threadId: 'thread-1', seen: [], pending: [] }
  const requests: Array<{ method: string; params: any }> = []
  const out: Array<{ chat: string; text: string; meta: any }> = []
  const timers: Array<{ at: number; fn: () => void; off: boolean }> = []
  let now = 1_000_000
  let n = 1
  const rpc: RpcPort = {
    async request(method, params: any) {
      requests.push({ method, params })
      if (method === 'thread/start') return { thread: { id: 'thread-2' } }
      if (method === 'thread/resume') return { thread: { id: params.threadId } }
      if (method === 'turn/start') return { turn: { id: `turn-${n++}` } }
      if (method === 'turn/steer') return { turnId: params.expectedTurnId }
      if (method === 'turn/interrupt') { if (o.interrupt === 'error') throw new Error('refused'); return {} }
      return {}
    },
  }
  const d = new ChannelDispatcher(rpc, { load: () => structuredClone(saved), save: s => { saved = structuredClone(s) } }, {
    publish: async (route, text, meta) => { out.push({ chat: `${route.source}:${route.chat_id}`, text, meta }) },
    busyReply: () => o.on !== false,
  }, '/w', undefined, () => o.bytes ?? null, {
    now: () => now,
    later: (fn, ms) => { const t = { at: now + ms, fn, off: false }; timers.push(t); return () => { t.off = true } },
  })
  return {
    d, out,
    busy: () => out.filter(p => p.meta.kind === 'busy' || p.meta.kind === 'busy-done').map(p => p.meta),
    started: () => requests.filter(r => r.method === 'turn/start').map(r => ({ id: r.params.clientUserMessageId, said: r.params.input.map((i: any) => i.text).join('\n') })),
    threads: () => requests.filter(r => r.method === 'turn/start').map(r => r.params.threadId),
    interrupts: () => requests.filter(r => r.method === 'turn/interrupt').length,
    step: (turnId: string, type: string) => d.notification('item/started', { threadId: 'thread-1', turnId, item: { id: 'i1', type, command: 'cat /secret' } }),
    answer: (turnId: string, text = 'done') => d.notification('item/completed', { threadId: 'thread-1', turnId, item: { type: 'agentMessage', id: `m-${turnId}`, text, phase: 'final_answer' } }),
    end: (turnId: string, status = 'completed') => d.notification('turn/completed', { threadId: 'thread-1', turn: { id: turnId, status } }),
    tap: (id = 'tap-1') => d.submit({ ...tg(id, '/answer-now'), control: 'answer-now' }),
    pass: async (ms: number) => {
      now += ms
      for (const t of timers) if (!t.off && t.at <= now) { t.off = true; t.fn() }
      await Bun.sleep(1)
    },
    pending: () => saved!.pending.map(m => m.id),
    state: () => saved!,
  }
}
async function waiting(o: Parameters<typeof codex>[0] = {}) {
  const h = codex(o)
  await h.d.initialize()
  await h.d.submit(work('job'))
  await h.step('turn-1', 'commandExecution')
  expect(await h.d.submit(tg('q1'))).toBe('queued')
  return h
}

describe('(C) Codex: a message behind another turn is never silent', () => {
  test('20 s: one line with the step in plain words (never the command) and the button', async () => {
    const h = await waiting()
    await h.d.submit(tg('q2'))
    await h.pass(19_000)
    expect(h.busy()).toEqual([])
    await h.pass(1_000)
    expect(h.busy()).toEqual([{ turnId: '', kind: 'busy', pausable: true }])
    const line = h.out.find(p => p.meta.kind === 'busy')!
    expect([line.chat, line.text]).toEqual(['telegram:42', 'Running a command'])
  })
  test('its turn comes: the line goes; a turn that comes within 20 s shows none', async () => {
    const h = await waiting()
    await h.pass(20_000)
    await h.end('turn-1')
    expect(h.busy().map(m => m.kind)).toEqual(['busy', 'busy-done'])
    const fast = await waiting()
    await fast.end('turn-1')
    await fast.pass(60_000)
    expect(fast.busy()).toEqual([])
  })
  test('a message into its own running turn: the line with no button, gone with the answer', async () => {
    const h = codex()
    await h.d.initialize()
    await h.d.submit(tg('q1'))
    expect(await h.d.submit(tg('q2'))).toBe('steered')
    await h.pass(20_000)
    expect(h.busy()).toEqual([{ turnId: '', kind: 'busy', pausable: false }])
    await h.answer('turn-1')
    expect(h.busy().at(-1)!.kind).toBe('busy-done')
  })
  test('quiet: a seat not named, an "ok", another channel, an idle agent', async () => {
    const off = await waiting({ on: false })
    await off.pass(20_000)
    expect(off.busy()).toEqual([])
    const h = codex()
    await h.d.initialize()
    await h.d.submit(work('job'))
    await h.d.submit(tg('a', 'ok'))
    await h.d.submit({ ...tg('b'), route: { source: 'dashboard', chat_id: 'owner' } })
    await h.pass(20_000)
    expect(h.busy()).toEqual([])
    const idle = codex()
    await idle.d.initialize()
    await idle.d.submit(tg('q1'))
    await idle.pass(20_000)
    expect(idle.busy()).toEqual([])
  })
})

describe('(C) «Answer me now»', () => {
  test('pauses, answers, then goes on with the work, in that order, and says no error', async () => {
    const h = await waiting()
    await h.d.submit({ ...work('later', 'another job'), route: { source: 'agent', chat_id: 'quinn' } })
    await h.pass(20_000)
    expect(h.interrupts()).toBe(0) // never without the tap
    await h.tap()
    await h.tap('tap-2') // a second tap is not a second interrupt, nor a refusal
    expect(h.interrupts()).toBe(1)
    await h.end('turn-1', 'interrupted')
    expect(h.started().map(s => s.id)).toEqual(['job', 'q1'])
    expect(h.started()[1]!.said).toContain(ANSWER_NOW_LINE)
    expect(h.pending()).toEqual(['paused-turn-1', 'later'])
    await h.answer('turn-2', 'here you go')
    await h.end('turn-2')
    const back = h.started()[2]!
    expect(back.id).toBe('paused-turn-1')
    expect(back.said).toContain('build the report')
    expect(h.state().active!.route).toEqual({ source: 'agent', chat_id: 'main' })
    expect(h.state().lastTurnError).toBeUndefined()
    expect(h.out.filter(p => p.meta.kind === 'error' || p.text.includes('Stopped') || p.meta.refused)).toEqual([])
    expect(h.out.filter(p => p.text === 'here you go')).toHaveLength(1)
  })
  test('paused twice: the work still knows what it is', async () => {
    const h = await waiting()
    await h.tap()
    await h.end('turn-1', 'interrupted')
    await h.end('turn-2')
    await h.d.submit(tg('q9'))
    await h.tap('tap-9')
    await h.end('turn-3', 'interrupted')
    await h.end('turn-4')
    expect(h.started().at(-1)!.said).toContain('The work was started by: "build the report"')
    expect(h.started().at(-1)!.said.match(/\[5dive\] Your owner paused/g)).toHaveLength(1)
  })
  test('the work finished (or answered) before the pause landed: nothing is run again', async () => {
    const h = await waiting()
    await h.tap()
    await h.end('turn-1')
    await h.end('turn-2')
    expect(h.started().map(s => s.id)).toEqual(['job', 'q1'])
    const a = await waiting()
    await a.tap()
    await a.answer('turn-1')
    await a.end('turn-1', 'interrupted')
    await a.end('turn-2')
    expect(a.started().map(s => s.id)).toEqual(['job', 'q1'])
  })
  test('not safe: an approval, a queued session change, a refused interrupt. It says so and stays next', async () => {
    const ask = await waiting()
    let done = () => {}
    const held = ask.d.waitingOnOwner(() => new Promise<void>(r => { done = r }))
    await ask.tap()
    expect(ask.interrupts()).toBe(0)
    expect(ask.busy().at(-1)).toEqual({ turnId: '', kind: 'busy', refused: true })
    done(); await held

    const reset = codex()
    await reset.d.initialize()
    await reset.d.submit(work('job'))
    await reset.d.submit({ ...tg('c', '/clear'), control: 'new-session' })
    await reset.d.submit(tg('q1'))
    await reset.tap()
    expect(reset.interrupts()).toBe(0)
    expect(reset.pending()).toEqual(['c', 'q1'])

    const bad = await waiting({ interrupt: 'error' })
    await bad.tap()
    expect(bad.busy().at(-1)!.refused).toBe(true)
    // The refusal was wrong and the interrupt landed after all: the work is not lost.
    await bad.end('turn-1', 'interrupted')
    expect(bad.pending()).toEqual(['paused-turn-1'])
  })
  test('/stop after the tap is a stop: the work does not come back', async () => {
    const h = await waiting()
    await h.tap()
    await h.d.submit({ ...tg('s', '/stop'), control: 'interrupt' })
    await h.end('turn-1', 'interrupted')
    expect(h.pending()).toEqual([])
    expect(h.started().map(s => s.id)).toEqual(['job', 'q1'])
  })
  test('/stop while the answer runs: the paused work is dropped too, newer asks are not', async () => {
    const h = await waiting()
    await h.tap()
    await h.end('turn-1', 'interrupted')
    await h.d.submit(work('later', 'another job'))
    await h.d.submit({ ...tg('s', '/stop'), control: 'interrupt' })
    expect(h.pending()).toEqual(['later'])
    expect(h.out.at(-1)!.text).toBe("✋ Stopping. The work you paused won't go on.")
    await h.end('turn-2', 'interrupted')
    expect(h.started().map(s => s.id)).toEqual(['job', 'q1', 'later'])
  })
  test('a thread past the size limit rotates after the paused work, not under it', async () => {
    const h = await waiting({ bytes: 200 * 1024 * 1024 })
    await h.tap()
    await h.end('turn-1', 'interrupted')
    await h.end('turn-2')
    expect(h.threads()).toEqual(['thread-1', 'thread-1', 'thread-1'])
    expect(h.state().threadId).toBe('thread-1')
    await h.end('turn-3')
    expect(h.state().threadId).toBe('thread-2')
  })
  test('the button is the owner’s alone, and only the tap sends the control', () => {
    const src = read('telegram-codex/server.ts')
    expect(src).toMatch(/CODEX_OWNER_ONLY_TAP_RE = \/\^\(\?:[^)]*\bbusy\b/)
    expect(src.match(/postDispatcherControl\('answer-now'/g)).toHaveLength(1)
  })
})
