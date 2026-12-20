// DIVE-9659: the Telegram lite profile (the partner-client bot) on a Codex seat.
// lodar 2026-11-30: «support codex as much as we support claude». The CLI and
// the API refused `telegram.profile=lite` for Codex because telegram-codex had
// no lite mode. Now the same flag in ~/.codex/channels/telegram/.env gives the
// client's bot: the lite commands only (every org command answers /help), no
// typed gate answers, no needs-you banner, no task view, client copy instead of
// the dispatcher's operator lines, and the client rules in the thread.
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  LITE_COMMANDS, LITE_INSTRUCTIONS, LITE_STRINGS, liteMenu, liteRoute, resolveProfile, type Allowance,
} from '../plugins/telegram-codex/lite.ts'
import {
  LITE_ASK_OWNER, LITE_DISPATCHER_RULES, LITE_MCP_INSTRUCTIONS, codexAllowanceEnv, liteDeveloperInstructions,
  liteOutbound, liteSessionFromHealth, makeLiteGreetClaims, runLiteCommand, typedRecs, type LiteCommandDeps,
  type TypedRecsDeps,
} from '../plugins/telegram-codex/lite-door.ts'
import {
  ChannelDispatcher, DEVELOPER_INSTRUCTIONS, type DispatcherState, type RpcPort,
} from '../plugins/telegram-codex/dispatcher-core.ts'

const ROOT = join(import.meta.dir, '..', 'plugins')
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8')

// The org commands a Codex default bot answers (BOT_COMMANDS in server.ts).
const ORG = ['context', 'agents', 'team', 'tasks', 'inbox', 'task', 'org', 'model', 'effort', 'heartbeat', 'digest', 'ping', 'task_12']

function codexSeat(envLine: string): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), 'dive9659-'))
  writeFileSync(join(dir, '.env'), `TELEGRAM_BOT_TOKEN=1:x\n${envLine}\n`)
  return { TELEGRAM_STATE_DIR: dir }
}

function deps(over: Partial<LiteCommandDeps> = {}) {
  const sent: Array<{ text: string; url?: string }> = []
  const calls: string[] = []
  const d: LiteCommandDeps = {
    reply: async (text, url) => { sent.push({ text, ...(url ? { url } : {}) }) },
    forward: async t => { calls.push(`forward:${t}`) },
    claimGreeting: () => true,
    about: async () => 'answers your questions',
    greeting: about => `Hi, I'm Maya.\n${about}`,
    stop: async () => { calls.push('stop'); return true },
    clear: async () => { calls.push('clear'); return true },
    restart: async () => { calls.push('restart') },
    status: () => ({ status: 'busy', updatedAt: 0 }),
    allowance: async (): Promise<Allowance> => ({ kind: 'own' }),
    accountUrl: undefined,
    ops: (s, x) => { calls.push(`ops:${s}:${x}`) },
    now: () => 125_000,
    ...over,
  }
  return { d, sent, calls }
}

describe('DIVE-9659: the lite profile is selected on a Codex seat', () => {
  test('lite.ts and local-only.ts are byte copies of the Claude plugin\'s', () => {
    expect(src('telegram-codex/lite.ts')).toBe(src('telegram/hooks/lib/lite.ts'))
    expect(src('telegram-codex/local-only.ts')).toBe(src('telegram/hooks/lib/local-only.ts'))
  })

  test('TELEGRAM_PROFILE=lite in the Codex channel .env selects lite; anything else is the default bot', () => {
    expect(resolveProfile(codexSeat('TELEGRAM_PROFILE=lite'))).toBe('lite')
    for (const v of ['', 'TELEGRAM_PROFILE=', 'TELEGRAM_PROFILE=default', 'TELEGRAM_PROFILE=lyte', 'TELEGRAM_PROFILE=partner']) {
      expect(resolveProfile(codexSeat(v))).toBe('default')
    }
  })

  test('the menu is the lite commands only, in English and ru', () => {
    for (const lang of ['en', 'ru'] as const) {
      const menu = liteMenu(lang, { account: true }).map(c => c.command)
      expect(menu).toEqual([...LITE_COMMANDS])
      for (const c of ORG) expect(menu).not.toContain(c)
      expect(liteMenu(lang, { account: false }).map(c => c.command)).not.toContain('account')
    }
  })
})

describe('DIVE-9659: the lite commands on Codex', () => {
  test('every org command answers /help and reaches no handler', async () => {
    for (const c of ORG) {
      const cmd = liteRoute(`/${c} add something`)
      expect(cmd).toBe('help')
      const h = deps()
      await runLiteCommand(cmd!, 'en', `/${c}`, h.d)
      expect(h.sent).toHaveLength(1)
      expect(h.sent[0]!.text).toContain('/start — Start')
      expect(h.sent[0]!.text).not.toContain(`/${c} `)
      expect(h.calls).toEqual([])
    }
  })

  test('/stop and /clear go to the dispatcher, which answers the chat itself', async () => {
    const h = deps()
    await runLiteCommand('stop', 'en', '/stop', h.d)
    await runLiteCommand('clear', 'en', '/clear', h.d)
    expect(h.calls).toEqual(['stop', 'clear'])
    expect(h.sent).toEqual([])
  })

  test('/stop on a pane seat answers «Stopped.»; a failure is one plain line and an ops record', async () => {
    const pane = deps({ stop: async () => false })
    await runLiteCommand('stop', 'ru', '/stop', pane.d)
    expect(pane.sent).toEqual([{ text: LITE_STRINGS.ru.stopped }])
    const broken = deps({ clear: async () => { throw new Error('dispatcher too old') } })
    await runLiteCommand('clear', 'en', '/clear', broken.d)
    expect(broken.sent).toEqual([{ text: LITE_STRINGS.en.failed }])
    expect(broken.calls).toEqual(['ops:/clear:dispatcher too old'])
  })

  test('/start greets once at once; a deep-link payload still reaches the model', async () => {
    const claim = makeLiteGreetClaims(() => 0)
    const h = deps({ claimGreeting: () => claim('42') })
    await runLiteCommand('start', 'en', '/start', h.d)
    await runLiteCommand('start', 'en', '/start', h.d)
    expect(h.sent).toEqual([{ text: "Hi, I'm Maya.\nanswers your questions" }])
    await runLiteCommand('start', 'en', '/start ref-7', h.d)
    expect(h.calls).toEqual(['forward:/start ref-7'])
  })

  test('/status reads the dispatcher; /usage on a ChatGPT login is the own subscription', async () => {
    const h = deps()
    await runLiteCommand('status', 'en', '/status', h.d)
    await runLiteCommand('usage', 'en', '/usage', h.d)
    expect(h.sent.map(s => s.text)).toEqual(['Working on your request (2 min).', LITE_STRINGS.en.usageOwn])
    const now = Date.parse('2026-11-30T12:00:00Z')
    const beat = { updatedAt: '2026-11-30T11:59:55Z', heartbeatMs: 10_000, startedAt: '2026-11-30T10:00:00Z' }
    expect(liteSessionFromHealth(null, now)).toBeNull()
    expect(liteSessionFromHealth({ ...beat, updatedAt: '2026-11-30T11:00:00Z' }, now)).toBeNull()
    expect(liteSessionFromHealth({ ...beat, active: { startedAt: '2026-11-30T11:58:00Z' } }, now))
      .toEqual({ status: 'busy', updatedAt: Date.parse('2026-11-30T11:58:00Z') })
    expect(liteSessionFromHealth({ ...beat, lastOutboundAt: '2026-11-30T11:30:00Z' }, now))
      .toEqual({ status: 'idle', updatedAt: Date.parse('2026-11-30T11:30:00Z') })
  })

  test('/usage on the box\'s included OpenRouter account reads that key; a stray Anthropic env does not speak for Codex', () => {
    expect(codexAllowanceEnv({ ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', ANTHROPIC_API_KEY: 'k' }).ANTHROPIC_BASE_URL).toBeUndefined()
    const e = codexAllowanceEnv({ FIVEDIVE_CODEX_BASE_URL: 'https://openrouter.ai/api/v1', FIVEDIVE_CODEX_API_KEY: 'sk-or' })
    expect(e.ANTHROPIC_BASE_URL).toBe('https://openrouter.ai/api/v1')
    expect(e.ANTHROPIC_API_KEY).toBe('sk-or')
  })

  test('/account opens the cabinet by a URL button, only when one is set', async () => {
    const h = deps({ accountUrl: 'https://cabinet.example/me' })
    await runLiteCommand('account', 'en', '/account', h.d)
    expect(h.sent).toEqual([{ text: LITE_STRINGS.en.accountPrompt, url: 'https://cabinet.example/me' }])
    const none = deps({ accountUrl: 'javascript:alert(1)' })
    await runLiteCommand('account', 'en', '/account', none.d)
    expect(none.sent[0]!.url).toBeUndefined()
  })

  test('a stranger is told to ask the owner, never given a code', () => {
    expect(LITE_ASK_OWNER.en).not.toMatch(/code|pair|5dive/i)
    expect(LITE_ASK_OWNER.ru).not.toMatch(/код|5dive/i)
  })
})

describe('DIVE-9659: the dispatcher\'s lines on a lite chat', () => {
  test('progress is the typing indicator only; control lines become the plain lite line or the ops log', () => {
    const s = LITE_STRINGS.en
    expect(liteOutbound({ kind: 'message', text: 'here it is' }, 'en')).toEqual({ send: 'as-is' })
    expect(liteOutbound({ kind: 'progress', text: '⏳ 3 steps' }, 'en')).toEqual({ send: 'typing' })
    expect(liteOutbound({ kind: 'progress-done', text: '✋ Stopped after 4s' }, 'en')).toEqual({ send: 'typing' })
    expect(liteOutbound({ kind: 'control', text: '✋ Stopping.' }, 'en').send).toBe('drop')
    expect(liteOutbound({ kind: 'control', text: '✋ Stopped.' }, 'en')).toEqual({ send: 'text', text: s.stopped })
    expect(liteOutbound({ kind: 'control', text: 'Nothing is running.' }, 'en')).toEqual({ send: 'text', text: s.stopped })
    expect(liteOutbound({ kind: 'control', text: '🆕 Fresh session. Was 40k tokens.' }, 'ru')).toEqual({ send: 'text', text: LITE_STRINGS.ru.cleared })
    expect(liteOutbound({ kind: 'control', text: '🧠 Model now gpt-6, from the next turn.' }, 'en').send).toBe('drop')
    expect(liteOutbound({ kind: 'error', text: 'Could not start a new session: rpc' }, 'en'))
      .toEqual({ send: 'text', text: s.failed, detail: 'Could not start a new session: rpc' })
    expect(liteOutbound({ kind: 'limit', text: '⏸ usage limit, resets 14:00' }, 'en'))
      .toMatchObject({ send: 'text', text: s.limitReached(null) })
  })
})

describe('DIVE-9659: the thread is told the client rules', () => {
  test('the dispatcher rules keep the client contract and drop Claude\'s MCP transport', () => {
    expect(LITE_DISPATCHER_RULES).not.toBe(LITE_INSTRUCTIONS)
    for (const gone of ['reply tool', 'download_attachment', '<channel source', 'recent_messages', 'access_request']) {
      expect(LITE_DISPATCHER_RULES).not.toContain(gone)
    }
    for (const kept of ['Never use emoji', 'Never mention the platform', '5dive partner hire', 'numbered list']) {
      expect(LITE_DISPATCHER_RULES).toContain(kept)
    }
    expect(liteDeveloperInstructions(DEVELOPER_INSTRUCTIONS).startsWith(DEVELOPER_INSTRUCTIONS)).toBe(true)
    expect(LITE_MCP_INSTRUCTIONS).toContain('wait_for_message')
    expect(LITE_MCP_INSTRUCTIONS).not.toContain('<channel source')
  })

  function harness(instructions: string | undefined, initial: DispatcherState | null) {
    let saved: DispatcherState | null = initial ? structuredClone(initial) : null
    const requests: Array<{ method: string; params: Record<string, any> }> = []
    const rpc: RpcPort = {
      async request(method, params: Record<string, any>) {
        requests.push({ method, params })
        if (method === 'thread/start') return { thread: { id: 'thread-new' } }
        if (method === 'thread/resume') return { thread: { id: params.threadId } }
        throw new Error(`unexpected ${method}`)
      },
    }
    const d = new ChannelDispatcher(rpc,
      { load: () => saved ? structuredClone(saved) : null, save: s => { saved = structuredClone(s) } },
      { publish: async () => {}, ...(instructions ? { instructions } : {}) },
      '/workspace')
    return { d, requests, persisted: () => saved }
  }
  const LITE_TEXT = liteDeveloperInstructions(DEVELOPER_INSTRUCTIONS)
  const old: DispatcherState = { schema: 1, threadId: 'thread-old', seen: [], pending: [], cleanExit: true }

  test('a new thread on a lite seat starts with the lite rules; a default seat is unchanged', async () => {
    const lite = harness(LITE_TEXT, null)
    await lite.d.initialize()
    expect(lite.requests.find(r => r.method === 'thread/start')!.params.developerInstructions).toBe(LITE_TEXT)
    const plain = harness(undefined, null)
    await plain.d.initialize()
    expect(plain.requests.find(r => r.method === 'thread/start')!.params.developerInstructions).toBe(DEVELOPER_INSTRUCTIONS)
  })

  test('a resumed thread takes the lite rules, and drops them once when the seat goes back to the default bot', async () => {
    const lite = harness(LITE_TEXT, old)
    await lite.d.initialize()
    expect(lite.requests.find(r => r.method === 'thread/resume')!.params.developerInstructions).toBe(LITE_TEXT)
    const back = harness(undefined, lite.persisted())
    await back.d.initialize()
    expect(back.requests.find(r => r.method === 'thread/resume')!.params.developerInstructions).toBe(DEVELOPER_INSTRUCTIONS)
    const after = harness(undefined, back.persisted())
    await after.d.initialize()
    expect('developerInstructions' in after.requests.find(r => r.method === 'thread/resume')!.params).toBe(false)
  })

  test('a default seat that was never lite resumes exactly as before', async () => {
    const plain = harness(undefined, old)
    await plain.d.initialize()
    expect('developerInstructions' in plain.requests.find(r => r.method === 'thread/resume')!.params).toBe(false)
  })
})

describe('DIVE-9659: server.ts and dispatcher.ts wiring', () => {
  const server = src('telegram-codex/server.ts')
  const dispatcher = src('telegram-codex/dispatcher.ts')

  test('the profile is read from the Codex channel state, after the .env is loaded', () => {
    expect(server).toContain("const LITE_ENV: NodeJS.ProcessEnv = { ...process.env, TELEGRAM_STATE_DIR: STATE_DIR }")
    expect(server.indexOf('const LITE = resolveProfile(LITE_ENV)')).toBeGreaterThan(server.indexOf('chmodSync(ENV_FILE, 0o600)'))
    expect(dispatcher).toContain("CHANNELS.has('telegram') && resolveProfile({ ...process.env, TELEGRAM_STATE_DIR }) === 'lite'")
    expect(dispatcher).toContain('instructions: liteDeveloperInstructions(DEVELOPER_INSTRUCTIONS)')
  })

  test('the lite door runs before every org path, and gates, banner and task view are off', () => {
    const ingest = server.slice(server.indexOf('async function ingest('))
    expect(ingest.indexOf('if (await liteIngest(ctx, text,')).toBeLessThan(ingest.indexOf('handleSlashCommand(ctx, text)'))
    expect(ingest).toContain('} else if (await handleSlashCommand(ctx, text)) return')
    // DIVE-10819: the owner check sits between the lite flag and the gate reply.
    // DIVE-11054: who may answer is asked inside tryGateReply (mayAnswerGate on the row).
    expect(ingest).toContain('if (!LITE && !attachment && ctx.chat?.type === \'private\' && await tryGateReply({')
    expect(ingest).toContain('LITE_ASK_OWNER[liteLang(ctx.from?.language_code)]')
    expect(server).toContain("if (LITE) armNeedsBanner({ ...process.env, TELEGRAM_NEEDS_BANNER: '0' },")
    expect(server).toMatch(/bot\.hears\(\/\^\\\/task_\(\\d\+\)\\b\/, async \(ctx, next\) => \{\n[^\n]*\n  if \(LITE\) return next\(\)/)
    expect(server).toContain('bot.api.setMyCommands(liteMenu(lang, { account }),')
    expect(server).toContain('} else for (const scope of [undefined, { type: \'all_private_chats\' as const }]) {')
    expect(server).toContain('const lite = liteOutbound(obj, readLiteLang(LITE_ENV))')
    expect(server).toContain('...(LITE ? { instructions: LITE_MCP_INSTRUCTIONS } : {})')
  })
})

// quinn, iteration 1: the typed gate answers ("approve all", "approve 5") are a
// bot.hears registered ahead of the message bridge, so on a lite bot a paired
// client who typed them ran `task clear-recs` and got the operator's reply.
describe('DIVE-9659: typed gate answers are off on a lite bot', () => {
  function recs(lite: boolean, text: string, over: Partial<TypedRecsDeps> = {}) {
    const ran: string[][] = []
    const replies: string[] = []
    let handedOn = 0
    const d: TypedRecsDeps = {
      lite,
      chatType: 'private',
      senderId: '42',
      text,
      allowed: id => id === '42', // the client is paired: allowFrom holds them
      run5dive: async args => { ran.push(args); return { ok: true, data: { cleared: 2, gates: ['DIVE-1', 'DIVE-2'] } } },
      reply: async t => { replies.push(t) },
      next: async () => { handedOn++ },
      ...over,
    }
    return { d, ran, replies, handedOn: () => handedOn }
  }

  for (const text of ['approve all', 'approve 5', 'Approve DIVE-5', 'clear all gates', 'go with recs']) {
    test(`lite: "${text}" runs no clear-recs, answers nothing, and goes on to the model`, async () => {
      const r = recs(true, text)
      await typedRecs(r.d)
      expect(r.ran).toEqual([])
      expect(r.replies).toEqual([])
      expect(r.handedOn()).toBe(1)
      // Handed on, the text reaches ingest; it is not a lite command, so the
      // lite door lets it through to the model as an ordinary message.
      expect(liteRoute(text)).toBeNull()
    })
  }

  test('default bot: the paired owner still clears gates by typing', async () => {
    const all = recs(false, 'approve all')
    await typedRecs(all.d)
    expect(all.ran).toEqual([['task', 'clear-recs', '--channel-proof=42', '--json']])
    expect(all.replies[0]).toContain('Applied your recommendations to 2 gates: DIVE-1, DIVE-2')
    expect(all.handedOn()).toBe(0)
    const one = recs(false, 'approve 5')
    await typedRecs(one.d)
    expect(one.ran).toEqual([['task', 'clear-recs', '--channel-proof=42', '--json', '--only=5']])
    const group = recs(false, 'approve all', { chatType: 'group' })
    await typedRecs(group.d)
    expect(group.ran).toEqual([])
    const stranger = recs(false, 'approve all', { senderId: '7' })
    await typedRecs(stranger.d)
    expect(stranger.ran).toEqual([])
  })

  test('server.ts routes the typed answers through typedRecs with the LITE flag and next', () => {
    const server = src('telegram-codex/server.ts')
    // DIVE-10819: a non-owner's text goes on (next) before typedRecs; a lite bot still reaches typedRecs, which hands it on.
    expect(server).toContain('bot.hears([BULK_RECS_RE, APPROVE_ONE_RE], (ctx, next) => !LITE && !ownerMayAct(loadAccess(), ctx.from ? String(ctx.from.id) : undefined) ? next() : typedRecs({\n  lite: LITE,')
    const hears = server.slice(server.indexOf('bot.hears([BULK_RECS_RE, APPROVE_ONE_RE]'))
    expect(hears.slice(0, hears.indexOf('}))'))).toContain('  next,\n')
    expect(server.indexOf('bot.hears([BULK_RECS_RE, APPROVE_ONE_RE]')).toBeLessThan(server.indexOf("bot.on('message:text'"))
    expect(server).not.toContain('const BULK_RECS_RE')
  })
})
