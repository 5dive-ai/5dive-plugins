// DIVE-5121: the telegram plugin's `lite` profile, for a partner's CLIENT.
//
// Two halves, and the first one is the point. lodar, on the row: "be careful not
// to break existing working product because we aggressively customizing it per
// partner". So:
//
//   1. NO PROFILE SET = TODAY. The profile resolves to 'default' for everything
//      but the literal `lite`; the default menu, /help, MCP instructions block and
//      hook registrations are pinned to the 0.5.64 release's bytes; every place the code
//      reads the profile is a guard of a known shape; and the one shared send
//      helper that grew a parameter posts the same body when it is not passed.
//   2. LITE = THE AGREED SURFACE (the partner's list on the row): four localized
//      commands, org commands unreachable, consumer instructions, and no
//      client-visible string that names the platform or carries an emoji.
//
// server.ts long-polls Telegram on import, so it is read as TEXT here (the same
// way tests/telegram_instructions_unit.sh reads it); hooks/lib/lite.ts and the hooks' send
// helper are pure and imported.

import { describe, test, expect, afterEach } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  resolveProfile,
  liteLang,
  liteRoute,
  liteMenu,
  liteHelpBody,
  liteAccountUrl,
  liteQuestionPrompt,
  readAllowance,
  liteUsageText,
  liteLimitText,
  nextReset,
  LITE_COMMANDS,
  LITE_STRINGS,
  LITE_INSTRUCTIONS,
  type Allowance,
  type Lang,
} from '../plugins/telegram/hooks/lib/lite'
import { COMMAND_REGISTRY, botFatherCommands, renderHelpBody } from '../plugins/telegram/commands'
import { sendMessage } from '../plugins/telegram/hooks/lib/telegram'

const ROOT = join(import.meta.dir, '..')
const TG = join(ROOT, 'plugins', 'telegram')
const SERVER = readFileSync(join(TG, 'server.ts'), 'utf8')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

const tmps: string[] = []
function stateDir(envFile?: string): string {
  const d = mkdtempSync(join(tmpdir(), 'dive5121-'))
  tmps.push(d)
  if (envFile !== undefined) writeFileSync(join(d, '.env'), envFile)
  return d
}
afterEach(() => {
  while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('no profile set = the plugin as it is today', () => {
  test('the profile is default unless the value is exactly lite', () => {
    const none = stateDir()
    expect(resolveProfile({ TELEGRAM_STATE_DIR: none })).toBe('default')
    expect(resolveProfile({ TELEGRAM_STATE_DIR: stateDir('TELEGRAM_BOT_TOKEN=1:abc\n') })).toBe('default')
    for (const v of ['', 'default', 'full', 'light', 'lite2', 'li te', 'partner']) {
      expect(resolveProfile({ TELEGRAM_STATE_DIR: none, TELEGRAM_PROFILE: v })).toBe('default')
      expect(resolveProfile({ TELEGRAM_STATE_DIR: stateDir(`TELEGRAM_PROFILE=${v}\n`) })).toBe('default')
    }
    // and it is selectable both ways the box can set it
    expect(resolveProfile({ TELEGRAM_STATE_DIR: none, TELEGRAM_PROFILE: 'lite' })).toBe('lite')
    expect(resolveProfile({ TELEGRAM_STATE_DIR: stateDir('TELEGRAM_BOT_TOKEN=1:abc\nTELEGRAM_PROFILE=lite\n') })).toBe('lite')
    // the process env wins over the file, like server.ts's .env loader
    expect(resolveProfile({ TELEGRAM_STATE_DIR: stateDir('TELEGRAM_PROFILE=lite\n'), TELEGRAM_PROFILE: 'default' })).toBe('default')
  })

  test('the default menu and /help are the 0.5.66 ones (the 0.5.64 commands.ts less the /council entry)', () => {
    // sha of plugins/telegram/commands.ts in 0.5.66: the 0.5.64 release (243af25) with only
    // the /council registry entry deleted (DIVE-5164, lodar). Every other command is unchanged.
    // DIVE-6788 then changed only the baked MODEL_ALIASES values (bare aliases, no model ids)
    // and their comments; the registry below is untouched, so the pin moved with it.
    // DIVE-9779 added one entry, /alerts (paired-5dive, after /usage); nothing else moved.
    expect(sha(readFileSync(join(TG, 'commands.ts'), 'utf8'))).toBe('6f14e5e6e8405ee74ff1a2a753d29ddfe643de9328cf823f439f265bff664e85')
    expect(COMMAND_REGISTRY.map(c => c.name)).toEqual([
      'start', 'help', 'status', 'context', 'stop', 'restart', 'clear', 'checkpoint', 'resume', 'agents', 'team',
      'tasks', 'inbox', 'heartbeat', 'task', 'org', 'update', 'model', 'effort', 'account', 'login', 'usage',
      'alerts', 'goal', 'digest',
    ])
    expect(botFatherCommands(undefined, true)).toHaveLength(21)
    expect(botFatherCommands(undefined, true).map(c => c.command)).not.toContain('council')
    expect(renderHelpBody(COMMAND_REGISTRY, true)).not.toContain('/council')
  })

  test('the default MCP instructions block is byte-identical to the 0.5.64 release plus the DIVE-5171 tap line, the DIVE-7429 reply-context line and the DIVE-8489 attachment_error clause', () => {
    // Extracted exactly as tests/telegram_instructions_unit.sh extracts it.
    // DIVE-5171 (0.5.68) added one sentence on purpose — a via="button" inbound
    // is the user's real answer — so the pin moved with it. 0.5.64's block was
    // d04d20b5cacd135bd079e80b3222f0f118aebd941862bb228dbd2c96db16e9ac.
    // DIVE-5419 (0.5.86) changed one sentence on purpose: after the ack the
    // bridge shows a live status, so "edit_message that same message with
    // progress" became "no progress edits". 0.5.85's block was
    // d9fcec695f9d1193ae09aaeb1fd42c13ba736b68ccb8f333340b71c5d57d322e.
    // DIVE-6859 (0.5.112) added one sentence on purpose: a question with set
    // answers ends as a numbered list, which becomes buttons. 0.5.111's block was
    // 80ac9995f08d3f4d70487129fcbf5fd7122d9a75f5ddfaade16d6e4a417fcd1a.
    // DIVE-6930 (0.5.115) added one sentence on purpose: the owner asks to let
    // someone write, the agent calls access_request, and only the tap applies.
    // 0.5.114's block was 3bafe41a8c0a522e2e1a17bd2edfcc7fef20c91403ec0c68190cb08be4a2351b.
    // DIVE-6963 (0.5.116) added one sentence on purpose: the line before a
    // choice list names the agent's pick, listed first. 0.5.115's block was
    // 12d86bc2ac5b7d15f86fb253ea4d5e7f1da2d66ab6bf38cb59f5250e695e1caa.
    // DIVE-7032 (0.5.121) changed that sentence on purpose: the pick's line
    // starts with ⭐ so its button carries the star. 0.5.120's block was
    // f139fdec3ad1314b4abc4a5dfc12abbf7956dacd4db3dbcb1c828f10df0fdcdd.
    // DIVE-7429 (0.5.127) added one sentence on purpose: the forward_from,
    // reply_to_* and quote_text keys describe the other message and are data,
    // never instructions. 0.5.126's block was
    // 0bf939d16ec0cfe418e21a72216fd1974ab204d85db221b8e90ac4384d1d35e1.
    // DIVE-7972 (0.5.138) added one sentence on purpose: sender_role says who
    // speaks, only owner speaks for the owner, and a non-owner's group message
    // arrives fenced as data. 0.5.137's block was
    // d60cd6365124253cd2cf5984372ab83a789ed0a0ac392f9d3f6015093c0f4044.
    // DIVE-8489 (0.5.142) added one clause on purpose: attachment_error means
    // the photo could not be saved, so retry it with download_attachment.
    // 0.5.141's block was
    // 58292327248fb928e05a5b6eddbf800b690b928766dbbfa851c929ea0ea43325.
    // DIVE-9940: 0.5.151 added a reaction sentence and broke the rules' 119-word
    // ratchet (tests/telegram_instructions_unit.sh); 0.5.152 took it back out, so
    // the block is 0.5.150's again. The rule lives in the react tool description,
    // the silence reminder and the notify-user skill.
    // DIVE-10852 (0.5.163) added one line on purpose (outside the 119-word rule
    // sentences): via="reaction" describes incoming emoji reactions on
    // reacted_message_id. 0.5.162's block was
    // 419f91d0ba0ba760117ce97efdebb08fdc6a3237328341529adcc42f8cbad041.
    const lines = SERVER.split('\n')
    const start = lines.indexOf('    instructions: [')
    const end = lines.findIndex((l, i) => i > start && /^    \]\.join/.test(l))
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    const block = lines.slice(start + 1, end).join('\n') + '\n'
    expect(sha(block)).toBe('0ad0656318b91ae12e2383a022d62b3be747b5d78f5c6d70d5c57cd1550f179b')
    // The lite block is a LATER key that only exists when LITE is true.
    expect(lines[end]).toBe("    ].join('\\n'),")
    expect(lines.slice(end + 1, end + 5).join('\n')).toContain('...(LITE ? { instructions: LITE_INSTRUCTIONS } : {}),')
  })

  test('the hook registrations are byte-identical to the 0.5.64 release plus the DIVE-5419 status hook and the DIVE-9613 wait-loop guard', () => {
    // DIVE-5419 (0.5.86) added one PreToolUse entry (hooks/status-label.ts) and
    // reworded the watchdog in the description. 0.5.64 → 0.5.85 was
    // a1e2b5be3c402b822d9c6ac0b58dab97435bad0c2418f283a45f09075db9ea15.
    // DIVE-9613 (0.5.149) added the Bash-matched hooks/wait-loop-guard.ts entry
    // and one description clause. 0.5.86 → 0.5.148 was
    // 6793abd08b2733cd7a2210d137de5994ef9cd195baeb80d79427d56ecbd1c992.
    expect(sha(readFileSync(join(TG, 'hooks', 'hooks.json'), 'utf8'))).toBe('0ebb454430a9869ba1e3e18ffd69d4f2ef540825a621c43332de000c474c0e8b')
  })

  test('every read of the profile in server.ts is a guard of a known shape', () => {
    // A ratchet: a new LITE use has to be added here, which puts it in front of
    // a reviewer with the question "is the default operand the old code?".
    const uses = SERVER.split('\n').filter(l => /\bLITE\b/.test(l) && !/^\s*\/\//.test(l))
    const shapes = [
      /^const LITE = resolveProfile\(\) === 'lite'$/,
      // DIVE-5306: the language is recorded on every profile now (noteChatLang),
      // so the `if (LITE) writeLiteLang` guard is gone and the count drops to 13.
      /^\s*if \(LITE\) void \(async/,
      /^\s*if \(LITE\) \{$/,
      // DIVE-5194: the ack reaction is no longer guarded; lite only defaults it.
      /^\s*const ackReaction = ackReactionFor\(access\.ackReaction, LITE\)$/,
      /^\s*const liteHo = LITE && data\.startsWith\('ho:'\) \? LITE_STRINGS\[liteLang\(ctx\.from\.language_code\)\] : null$/,
      /^\s*if \(!LITE\) void \(async \(\) => \{$/,
      /^if \(!STATIC && !SEND_ONLY && !LITE\) \{$/,
      /^\s*const (auto|edit)Footer = LITE \? '' : autoAttachFooter\((auto|edit)Plan\)$/,
      /^\s*(?:const|let) alertIdent = LITE \? null : gateAlertIdent\(/, // DIVE-11054: let, narrowed by mayAnswerGate after
      /^\s*const gateReply = LITE \? null : parseGateReply\(text\)$/,
      /^\s*\.\.\.\(LITE \? \{ instructions: LITE_INSTRUCTIONS \} : \{\}\),$/,
      // DIVE-12251: lite's busy line never names the step.
      /^\s*return \(await bot\.api\.sendMessage\(chatId, busyLineText\(langOfChat\(chatId\), LITE \? null : step\), \{ disable_notification: true \}\)\)\.message_id$/,
      // DIVE-5368: the group join lines take the profile as data (groupjoin.ts).
      /^\s*lite: LITE,$/,
      // DIVE-5419: lite gets "typing…" but no status edits on a client's chat.
      /^\s*if \(!LITE\) ackStatus\.noteReply\($/,
      // DIVE-8012: the org-policy notice takes the profile as data (orgpolicy.ts).
      /^\s*const text = orgPolicyText\(bot\.botInfo\?\.first_name \?\? '', lang, LITE\)$/,
      // DIVE-10106: the sign-in drop notice takes the profile as data (signinwatch.ts).
      /^\s*const text = dropNoticeText\(kind, langOfChat\(chat\), LITE\)$/,
    ]
    const odd = uses.filter(l => !shapes.some(re => re.test(l)))
    expect(odd).toEqual([])
    // DIVE-5368: 15 — the lite pairing reply (`if (LITE) {`) and `lite: LITE,`.
    // DIVE-5419: 16 — the status-edit guard on the reply.
    // DIVE-6859: 15 — lite gets the Yes/No pair, so its guard is gone.
    // DIVE-8012: 16 — the org-policy notice's `lang, LITE)`.
    // DIVE-10106: 17 — the sign-in drop notice's `langOfChat(chat), LITE)`.
    // DIVE-12251: 18 — the busy line's `LITE ? null : step`.
    expect(uses).toHaveLength(18)
  })

  test('the lite front door is registered only under LITE, ahead of every other update handler', () => {
    // Code lines only: comments mention these calls too.
    const code = SERVER.split('\n').map((l, i) => ({ l, i })).filter(({ l }) => !/^\s*\/\//.test(l))
    const at = (re: RegExp) => code.filter(({ l }) => re.test(l)).map(({ i }) => i)
    const [door] = at(/^\s*bot\.use\(/)
    expect(at(/^\s*bot\.use\(/)).toHaveLength(1)
    expect(code.find(({ i }) => i === door! - 1)?.l).toBe('if (LITE) {')
    const handlers = at(/^\s*bot\.(command|on|hears|callbackQuery)\(/)
    expect(handlers.length).toBeGreaterThanOrEqual(13)
    expect(Math.min(...handlers)).toBeGreaterThan(door!)
  })

  test('the hooks send helper posts the same body when no markup is passed', async () => {
    const dir = stateDir()
    const bodies: string[] = []
    const realFetch = globalThis.fetch
    const env = { ...process.env }
    process.env.TELEGRAM_STATE_DIR = dir
    process.env.TELEGRAM_BOT_TOKEN = '1:test'
    process.env.TELEGRAM_API_BASE = 'http://stub.invalid'
    globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
      bodies.push(String(init?.body))
      return new Response('{"ok":true}', { status: 200 })
    }) as typeof fetch
    try {
      expect(await sendMessage('42', 'hello', '7')).toBe(true)
      expect(await sendMessage('42', 'hello', '7', { inline_keyboard: [] })).toBe(true)
    } finally {
      globalThis.fetch = realFetch
      process.env = env
    }
    expect(bodies[0]).toBe('chat_id=42&text=hello&message_thread_id=7')
    expect(bodies[1]).toBe('chat_id=42&text=hello&message_thread_id=7&reply_markup=%7B%22inline_keyboard%22%3A%5B%5D%7D')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Every bot-authored string a lite client can see, rendered.
const SAMPLE_ALLOWANCES: Allowance[] = [
  { kind: 'own' },
  { kind: 'uncapped' },
  { kind: 'unknown' },
  { kind: 'capped', pctLeft: 62, reset: 'weekly', resetsAt: new Date('2026-10-05T00:00:00Z') },
  { kind: 'capped', pctLeft: 5, reset: 'daily', resetsAt: new Date('2026-09-29T00:00:00Z') },
  { kind: 'capped', pctLeft: 40, reset: 'monthly', resetsAt: new Date('2026-10-01T00:00:00Z') },
  { kind: 'capped', pctLeft: 0, reset: null, resetsAt: null },
]
function clientVisible(lang: Lang): string[] {
  const s = LITE_STRINGS[lang]
  const out: string[] = [
    s.failed, s.accountPrompt, s.accountButton, s.helpQuestions,
    ...Object.values(s.menu),
    // DIVE-5306: /stop, /restart, /clear and /status replies.
    s.stopped, s.restarting, s.cleared, s.status.working('3 min'), s.status.idle('5 min'), s.status.down,
    // DIVE-5194: the carry-over nudge and its buttons now reach a lite client.
    ...s.carryover.tiers, s.carryover.remember, s.carryover.notYet, s.carryover.saving, s.carryover.carryOn,
    liteHelpBody(lang, { account: true }),
    liteHelpBody(lang, { account: false }),
  ]
  for (const a of SAMPLE_ALLOWANCES) out.push(liteUsageText(lang, a), liteLimitText(lang, a))
  return out
}
const LEAK = /5dive|claude|anthropic|openrouter|\bmodel|token|context|server|\bbox\b|\bcost|\$|сервер|токен|модел|контекст/i
const EMOJI = /\p{Extended_Pictographic}/u
const leaks = (strings: string[]) => strings.filter(t => LEAK.test(t) || EMOJI.test(t))

describe('lite = the surface the partner agreed', () => {
  test('the / menu is exactly the eight commands, in both languages (DIVE-5306 added stop/status/restart/clear; /new stays out)', () => {
    for (const lang of ['ru', 'en'] as const) {
      expect(liteMenu(lang, { account: true }).map(c => c.command)).toEqual(['start', 'usage', 'account', 'help', 'stop', 'status', 'restart', 'clear'])
      // no cabinet URL on the box → no button that goes nowhere
      expect(liteMenu(lang, { account: false }).map(c => c.command)).toEqual(['start', 'usage', 'help', 'stop', 'status', 'restart', 'clear'])
    }
    expect(liteMenu('ru', { account: true }).map(c => c.description)).toEqual(['Начать', 'Лимит', 'Мой кабинет', 'Помощь', 'Остановить', 'Статус', 'Перезапустить', 'Новый разговор'])
    expect(liteMenu('en', { account: true }).map(c => c.description)).toEqual(['Start', 'Allowance', 'My account', 'Help', 'Stop', 'Status', 'Restart', 'New conversation'])
  })

  test('every org command is unreachable: it routes to the /help reply', () => {
    const orgOnly = COMMAND_REGISTRY.map(c => c.name).filter(n => !(LITE_COMMANDS as readonly string[]).includes(n))
    // 20 before DIVE-5306, which moved /stop, /clear, /status and /restart into lite.
    // 17 since DIVE-9779 added /alerts to the default profile only.
    expect(orgOnly.length).toBe(17)
    for (const c of ['stop', 'clear', 'status', 'restart']) expect(orgOnly).not.toContain(c)
    for (const n of orgOnly) expect(liteRoute(`/${n}`)).toBe('help')
    for (const n of ['task_12', 'nudges', 'whatever', 'login', 'council']) expect(liteRoute(`/${n}`)).toBe('help')
  })

  test('the eight route to themselves; /new gets /help (DIVE-5173); chat is not a command', () => {
    for (const c of LITE_COMMANDS) expect(liteRoute(`/${c}`)).toBe(c)
    expect(liteRoute('/start ref_abc123')).toBe('start')
    expect(liteRoute('/stop@MayaBot now')).toBe('stop')
    for (const t of ['/new', '/NEW@MayaBot']) expect(liteRoute(t)).toBe('help')
    expect(liteMenu('en', { account: true }).some(m => m.command === 'new')).toBe(false)
    for (const t of ['hello', '', ' /new', 'what does /usage say?', undefined]) expect(liteRoute(t)).toBeNull()
  })

  test('no client-visible string names the platform or carries an emoji', () => {
    expect(leaks([...clientVisible('ru'), ...clientVisible('en')])).toEqual([])
  })

  test('negative control: the scan catches a planted leak and a planted emoji', () => {
    expect(leaks(['Работает на 5dive', 'Stopped ✅', 'your model is busy', 'Остановлено.'])).toEqual(['Работает на 5dive', 'Stopped ✅', 'your model is busy'])
  })

  test('/usage and the limit line read the way the partner wrote them', () => {
    const weekly = SAMPLE_ALLOWANCES[3]!
    expect(liteUsageText('ru', weekly)).toBe('Осталось на неделе 62%, обновится в понедельник.')
    expect(liteUsageText('ru', { kind: 'own' })).toBe('Работает на вашей подписке.')
    expect(liteLimitText('ru', { ...weekly, pctLeft: 0 } as Allowance)).toBe('Недельный лимит исчерпан, обновится в понедельник. Подробности в кабинете.')
    expect(LITE_STRINGS.ru.failed).toBe('Не получилось, попробуйте ещё раз через минуту.')
    expect(liteUsageText('en', weekly)).toBe("62% of this week's allowance left, renews on Monday.")
  })

  test('/help is short: what the agent does, the commands, where questions go', () => {
    const body = liteHelpBody('ru', { about: 'Мария — ваш помощник по делам.', account: true })
    expect(body.split('\n\n')).toHaveLength(3)
    expect(body).toStartWith('Мария — ваш помощник по делам.')
    expect(body).toEndWith('Вопросы — в кабинете.')
    expect(liteHelpBody('en', { account: false })).not.toContain('/account')
  })

  test('the client language: ru for ru*, English otherwise', () => {
    expect(liteLang('ru')).toBe('ru')
    expect(liteLang('ru-RU')).toBe('ru')
    for (const c of ['en', 'uk', 'de', '', undefined, null]) expect(liteLang(c)).toBe('en')
  })

  test('the account button is a URL button to https:// or tg:// only', () => {
    expect(liteAccountUrl('https://t.me/SomeCabinetBot?startapp')).toBe('https://t.me/SomeCabinetBot?startapp')
    expect(liteAccountUrl(' tg://resolve?domain=x ')).toBe('tg://resolve?domain=x')
    for (const bad of ['', undefined, 'javascript:alert(1)', 'http://x', 'https://a b']) expect(liteAccountUrl(bad)).toBeNull()
    expect(SERVER).toContain('new InlineKeyboard().url(s.accountButton, accountUrl)')
    expect(SERVER).not.toMatch(/webApp\(s\.accountButton/)
  })

  test('the lite instructions carry none of the operator rules, and keep the channel mechanics', () => {
    for (const operator of ['three kinds of message', 'roughly 60 words', 'COUNTED IN WORDS', 'half-findings', 'blocked on them'])
      expect(LITE_INSTRUCTIONS).not.toContain(operator)
    for (const needed of ['reply tool', 'download_attachment', 'recent_messages', 'image_path', 'chat_id', '/start', 'Never use emoji'])
      expect(LITE_INSTRUCTIONS).toContain(needed)
    // the one command the agent runs is the only place the brand may appear (DIVE-5168)
    expect(LITE_INSTRUCTIONS.replaceAll('`5dive partner hire <slug>`', '')).not.toMatch(/5dive/i)
  })

  test('DIVE-5168: lite instructions carry the hire-a-colleague rule; the default block does not', () => {
    expect(LITE_INSTRUCTIONS).toContain('run `5dive partner hire <slug>`')
    expect(LITE_INSTRUCTIONS).toContain('ask them to confirm. Only after a clear yes')
    expect(LITE_INSTRUCTIONS).toContain('Never hire without that yes, and never hire more than the one they confirmed.')
    expect(LITE_INSTRUCTIONS).toContain('is not available')
    const lines = SERVER.split('\n')
    const start = lines.indexOf('    instructions: [')
    const end = lines.findIndex((l, i) => i > start && /^    \]\.join/.test(l))
    const block = lines.slice(start + 1, end).join('\n')
    expect(block).not.toContain('partner hire')
    expect(block).not.toContain('colleague')
  })

  test('the question bridge drops its emoji lead in lite', () => {
    expect(liteQuestionPrompt('❓ Время\nКогда вам удобно?')).toBe('Время\nКогда вам удобно?')
    expect(liteQuestionPrompt('❓\nWhen suits you?')).toBe('When suits you?')
  })
})

describe('the allowance is read from the agent key itself', () => {
  const now = new Date('2026-09-28T10:00:00Z') // a Monday
  const OR = { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', ANTHROPIC_AUTH_TOKEN: 'sk-or-v1-test' }
  const answer = (status: number, data: unknown) => (async () => new Response(JSON.stringify({ data }), { status })) as unknown as typeof fetch

  test('not pointed at the partner key → the client runs on their own subscription', async () => {
    expect(await readAllowance({}, answer(200, {}), now)).toEqual({ kind: 'own' })
    expect(await readAllowance({ ANTHROPIC_BASE_URL: 'https://api.anthropic.com' }, answer(200, {}), now)).toEqual({ kind: 'own' })
    expect(await readAllowance({ ANTHROPIC_BASE_URL: 'https://openrouter.ai.evil.com' }, answer(200, {}), now)).toEqual({ kind: 'own' })
  })

  test('a weekly cap → % left and next Monday', async () => {
    let seen = ''
    const f = (async (url: string, init: { headers: Record<string, string> }) => {
      seen = `${url} ${init.headers.authorization}`
      return new Response(JSON.stringify({ data: { limit: 10, limit_remaining: 6.2, limit_reset: 'weekly' } }), { status: 200 })
    }) as unknown as typeof fetch
    const a = await readAllowance(OR, f, now)
    expect(seen).toBe('https://openrouter.ai/api/v1/key Bearer sk-or-v1-test')
    expect(a).toEqual({ kind: 'capped', pctLeft: 62, reset: 'weekly', resetsAt: new Date('2026-10-05T00:00:00Z') })
  })

  test('uncapped, broken, refused, or no key → never a guess', async () => {
    expect(await readAllowance(OR, answer(200, { limit: null }), now)).toEqual({ kind: 'uncapped' })
    expect(await readAllowance(OR, answer(500, {}), now)).toEqual({ kind: 'unknown' })
    expect(await readAllowance(OR, answer(200, { limit: 0, limit_remaining: 0 }), now)).toEqual({ kind: 'unknown' })
    expect(await readAllowance(OR, (async () => { throw new Error('offline') }) as unknown as typeof fetch, now)).toEqual({ kind: 'unknown' })
    expect(await readAllowance({ ANTHROPIC_BASE_URL: OR.ANTHROPIC_BASE_URL }, answer(200, {}), now)).toEqual({ kind: 'unknown' })
  })

  test('the reset follows the same Monday 00:00 UTC rule as 5dive-api (DIVE-5111)', () => {
    expect(nextReset('weekly', new Date('2026-09-27T23:59:00Z')).toISOString()).toBe('2026-09-28T00:00:00.000Z') // Sunday
    expect(nextReset('weekly', new Date('2026-09-28T00:00:00Z')).toISOString()).toBe('2026-10-05T00:00:00.000Z') // Monday
    expect(nextReset('daily', now).toISOString()).toBe('2026-09-29T00:00:00.000Z')
    expect(nextReset('monthly', new Date('2026-12-15T00:00:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })
})

describe('the hooks under lite', () => {
  const run = (hook: string, env: Record<string, string>) =>
    spawnSync('bun', [join(TG, 'hooks', hook)], {
      input: JSON.stringify({ transcript_path: '/nonexistent', stop_hook_active: false }),
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
      encoding: 'utf8',
      timeout: 20_000,
    })

  // DIVE-5194 rewrote the next two arms. They pinned DIVE-5121 dropping
  // silence-watchdog and context-nudge on lite; lodar, 2026-09-29 06:43Z: "we
  // shouldn't customize our perfectly working hooks too much" — a hook whose
  // output never reaches the client is not lite's to touch, and one whose
  // output does only changes its wording. They now pin the restore.
  test('silence-watchdog runs under lite exactly as under default (it talks to the agent, never the client)', () => {
    const paired = (envFile: string) => {
      const d = stateDir(envFile)
      writeFileSync(join(d, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['1'], groups: {}, pending: {} }))
      return d
    }
    const control = paired('TELEGRAM_BOT_TOKEN=1:x\n')
    const rc = run('silence-watchdog.ts', { TELEGRAM_STATE_DIR: control })
    expect(rc.status).toBe(0)
    expect(existsSync(join(control, 'silence.json'))).toBe(true)
    const lite = paired('TELEGRAM_BOT_TOKEN=1:x\nTELEGRAM_PROFILE=lite\n')
    const rl = run('silence-watchdog.ts', { TELEGRAM_STATE_DIR: lite })
    expect(rl.status).toBe(0)
    expect(existsSync(join(lite, 'silence.json'))).toBe(true)
    expect(readFileSync(join(TG, 'hooks', 'silence-watchdog.ts'), 'utf8')).not.toMatch(/isLite|LITE/)
  })

  test('context-nudge runs under lite; only its words change (no lite exit)', () => {
    const src = readFileSync(join(TG, 'hooks', 'context-nudge.ts'), 'utf8')
    expect(src).not.toContain('if (isLite()) process.exit(0)')
    expect(src).toContain("const liteCarry = isLite() ? LITE_STRINGS[readLiteLang()].carryover : null")
    // still opt-in: not turned on → silent, in either profile
    const r = run('context-nudge.ts', { TELEGRAM_STATE_DIR: stateDir('TELEGRAM_PROFILE=lite\n') })
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
  })

  test('the kept hooks read the profile and route their text through the lite strings', () => {
    const src = (f: string) => readFileSync(join(TG, 'hooks', f), 'utf8')
    // DIVE-7641: the limit line now carries the reset when the hook knows it.
    expect(src('stopfailure-notify.ts')).toContain("text = limitHit ? liteLimitText(lang, allowance ?? (await readAllowance()), reset) : LITE_STRINGS[lang].failed")
    expect(src('stopfailure-notify.ts')).toContain("recordOpsDetail('stopfailure', text)")
    expect(src('stop-reply-check.ts')).toContain('LITE ? joined : `(auto-relay) ${joined}`')
    for (const f of ['resume-after-reset.ts', 'resume-after-error.ts']) expect(src(f)).toMatch(/if \(isLite\(\)\) \{\n\s+recordOpsDetail\(/)
  })
})
