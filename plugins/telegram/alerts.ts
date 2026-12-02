// DIVE-9779 — /alerts: which limit alerts the owner gets, per AI subscription.
//
// The box side is the CLI (DIVE-9778): `5dive usage alerts --json` lists
// {account,label,seats,alerts:{waiting,out,back},now:{level,window?,resetAt?}}
// and `5dive usage alerts set <account> --waiting|--out|--back=on|off` writes
// one switch. Both are root-only reads/writes, so the handler in server.ts runs
// them through the same unprivileged-first runner as /usage, and a standard
// seat gets the one admin-tier line before anything runs (seatpriv.ts).
//
// Kept out of server.ts because server.ts long-polls Telegram on import and so
// cannot be unit-tested. Everything here is pure, or takes its CLI call and its
// Telegram edit as parameters.
//
// Shape of the screen (one message, edited in place on every tap):
//   «Claude (max1) · 10 agents»
//   [✓ When work starts waiting]
//   [✓ When it runs out] [off When it's back]
//   ...one block per subscription...
//   «An agent that answers your clients goes silent when the limit runs out.»
//   [Details]
// No percentages, ever, unless the owner taps Details — and even then this
// screen says the state in words; the numbers live on /usage.

import type { Lang } from './hooks/lib/lite.ts'

export type AlertKey = 'waiting' | 'out' | 'back'
export const ALERT_KEYS: readonly AlertKey[] = ['waiting', 'out', 'back']

export type AlertRow = {
  account: string
  label: string
  seats: number
  alerts: Record<AlertKey, boolean>
  now: { level: string; window?: string; resetAt?: number | null }
}

type Btn = { text: string; callback_data: string }
export type AlertsView = { text: string; keyboard: { inline_keyboard: Btn[][] } }

// ── strings (en + ru; OINOA runs the same plugin, no separate build) ─────────
// Plain words only. No percentages, no "5h/1w", no CLI vocabulary.

const plural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export const ALERTS_STRINGS = {
  en: {
    title: 'Limit alerts — tap to turn one on or off.',
    agents: (n: number) => `${n} ${n === 1 ? 'agent' : 'agents'}`,
    button: { waiting: 'When work starts waiting', out: 'When it runs out', back: "When it's back" } as Record<AlertKey, string>,
    on: '✓',
    off: 'off',
    footer: 'An agent that answers your clients goes silent when the limit runs out.',
    details: 'Details',
    hideDetails: 'Hide details',
    now: {
      ok: 'Now: fine.',
      waiting: 'Now: close to the limit, work may start waiting.',
      out: 'Now: ran out.',
      unknown: 'Now: no reading yet.',
    } as Record<string, string>,
    backAt: (span: string) => `Back in ${span}.`,
    numbersOn: 'Exact numbers: /usage',
    none: 'No AI subscriptions are in use on this server yet.',
    failed: "Couldn't read the alert settings. Try again in a minute.",
    saveFailed: "Couldn't save that. Try again in a minute.",
    saved: (label: string, button: string, on: boolean) => `${label}: «${button}» ${on ? 'on' : 'off'}`,
    gone: 'That subscription is no longer on this server.',
  },
  ru: {
    title: 'Уведомления о лимите — нажмите, чтобы включить или выключить.',
    agents: (n: number) => `${n} ${plural(n, 'агент', 'агента', 'агентов')}`,
    button: { waiting: 'Когда работа встаёт в очередь', out: 'Когда лимит закончился', back: 'Когда лимит вернулся' } as Record<AlertKey, string>,
    on: '✓',
    off: 'выкл',
    footer: 'Агент, который отвечает вашим клиентам, замолкает, когда лимит заканчивается.',
    details: 'Подробнее',
    hideDetails: 'Скрыть подробности',
    now: {
      ok: 'Сейчас: всё в порядке.',
      waiting: 'Сейчас: лимит почти исчерпан, работа может встать в очередь.',
      out: 'Сейчас: лимит закончился.',
      unknown: 'Сейчас: данных пока нет.',
    } as Record<string, string>,
    backAt: (span: string) => `Вернётся через ${span}.`,
    numbersOn: 'Точные цифры: /usage',
    none: 'На этом сервере пока нет подписок на ИИ.',
    failed: 'Не удалось прочитать настройки уведомлений. Попробуйте через минуту.',
    saveFailed: 'Не удалось сохранить. Попробуйте через минуту.',
    saved: (label: string, button: string, on: boolean) => `${label}: «${button}» ${on ? 'вкл' : 'выкл'}`,
    gone: 'Этой подписки на сервере больше нет.',
  },
} satisfies Record<Lang, unknown>

// ── parsing the CLI envelope ─────────────────────────────────────────────────

/** `5dive usage alerts --json` → rows, or null when the envelope is not one. */
export function parseAlertsList(env: unknown): AlertRow[] | null {
  const e = env as { ok?: unknown; data?: unknown } | null
  if (!e || e.ok !== true || !Array.isArray(e.data)) return null
  const rows: AlertRow[] = []
  for (const r of e.data as Array<Record<string, any>>) {
    if (!r || typeof r.account !== 'string' || !r.account) continue
    const a = (r.alerts ?? {}) as Record<string, unknown>
    rows.push({
      account: r.account,
      label: typeof r.label === 'string' && r.label ? r.label : r.account,
      seats: typeof r.seats === 'number' ? r.seats : 0,
      alerts: { waiting: a.waiting === true, out: a.out === true, back: a.back === true },
      now: r.now && typeof r.now === 'object' && typeof r.now.level === 'string'
        ? { level: r.now.level, window: r.now.window, resetAt: typeof r.now.resetAt === 'number' ? r.now.resetAt : null }
        : { level: 'unknown' },
    })
  }
  return rows
}

// ── callback data ────────────────────────────────────────────────────────────
// `la:<w|o|b><1|0>:<account>` sets that switch to the value the button offers
// (idempotent: a stale message re-tapped sets the same value again, it never
// flips it back). `la:d1` / `la:d0` show / hide the details. Telegram caps
// callback_data at 64 bytes; an account whose name would overflow is addressed
// by its position `#<i>` instead and resolved against a fresh list on tap.

const KEY_CODE: Record<AlertKey, string> = { waiting: 'w', out: 'o', back: 'b' }
const CODE_KEY: Record<string, AlertKey> = { w: 'waiting', o: 'out', b: 'back' }
const CB_MAX = 64

export type AlertsTap =
  | { kind: 'noop' }
  | { kind: 'set'; key: AlertKey; on: boolean; account: string | null; index: number | null; details: boolean }
  | { kind: 'details'; show: boolean }

function toggleData(row: AlertRow, i: number, key: AlertKey, details: boolean): string {
  const head = `la:${KEY_CODE[key]}${row.alerts[key] ? '0' : '1'}${details ? 'd' : ''}:`
  const byName = head + row.account
  return Buffer.byteLength(byName, 'utf8') <= CB_MAX ? byName : `${head}#${i}`
}

export function parseAlertsTap(data: string): AlertsTap | null {
  if (data === 'la:noop') return { kind: 'noop' }
  if (data === 'la:d1') return { kind: 'details', show: true }
  if (data === 'la:d0') return { kind: 'details', show: false }
  const m = /^la:([wob])([01])(d?):(.+)$/.exec(data)
  if (!m) return null
  const idx = /^#(\d+)$/.exec(m[4]!)
  return {
    kind: 'set',
    key: CODE_KEY[m[1]!]!,
    on: m[2] === '1',
    account: idx ? null : m[4]!,
    index: idx ? Number(idx[1]) : null,
    details: m[3] === 'd',
  }
}

// ── the screen ───────────────────────────────────────────────────────────────

/** The one /alerts message. `fmtWhen` renders a reset epoch (seconds) in plain words. */
export function buildAlertsView(
  rows: AlertRow[],
  lang: Lang,
  opts: { details?: boolean; fmtWhen?: (epochSec: number) => string } = {},
): AlertsView {
  const s = ALERTS_STRINGS[lang]
  if (rows.length === 0) return { text: s.none, keyboard: { inline_keyboard: [] } }
  const details = opts.details === true
  const kb: Btn[][] = []
  const blocks: string[] = [s.title]
  rows.forEach((row, i) => {
    const head = `${row.label} · ${s.agents(row.seats)}`
    const lines = [head]
    if (details) {
      lines.push(s.now[row.now.level] ?? s.now.unknown!)
      if (row.now.level === 'out' && typeof row.now.resetAt === 'number' && opts.fmtWhen) lines.push(s.backAt(opts.fmtWhen(row.now.resetAt)))
    }
    blocks.push(lines.join('\n'))
    // The block's name as an inert header row, so buttons read under the right
    // subscription when there are several.
    kb.push([{ text: head, callback_data: 'la:noop' }])
    for (const key of ALERT_KEYS) {
      kb.push([{ text: `${row.alerts[key] ? s.on : s.off} ${s.button[key]}`, callback_data: toggleData(row, i, key, details) }])
    }
  })
  blocks.push(s.footer)
  if (details) blocks.push(s.numbersOn)
  kb.push([{ text: details ? s.hideDetails : s.details, callback_data: details ? 'la:d0' : 'la:d1' }])
  return { text: blocks.join('\n\n'), keyboard: { inline_keyboard: kb } }
}

// ── the tap ──────────────────────────────────────────────────────────────────

export type AlertsDeps = {
  /** `5dive usage alerts --json` (parsed envelope, or null on failure). */
  list: () => Promise<unknown>
  /** `5dive usage alerts set <account> --<key>=on|off`; resolves the envelope or throws. */
  set: (args: string[]) => Promise<unknown>
  /** Edit the tapped message in place. Never sends a new one. */
  edit: (view: AlertsView) => Promise<void>
  /** The tap's toast (clears the spinner). */
  answer: (text?: string) => Promise<void>
  fmtWhen?: (epochSec: number) => string
}

/** Apply one /alerts tap: run `set` with the one flag the button names, then
 *  re-read and EDIT the same message. Returns what it did, for the tests. */
export async function handleAlertsTap(tap: AlertsTap, lang: Lang, deps: AlertsDeps): Promise<'edited' | 'failed' | 'gone' | 'noop'> {
  const s = ALERTS_STRINGS[lang]
  const fmt = deps.fmtWhen ? { fmtWhen: deps.fmtWhen } : {}
  if (tap.kind === 'noop') { await deps.answer(); return 'noop' }
  if (tap.kind === 'details') {
    const rows = parseAlertsList(await deps.list())
    if (!rows) { await deps.answer(s.failed); return 'failed' }
    await deps.answer()
    await deps.edit(buildAlertsView(rows, lang, { details: tap.show, ...fmt }))
    return 'edited'
  }
  let account = tap.account
  let before: AlertRow[] | null = null
  if (account === null) {
    before = parseAlertsList(await deps.list())
    account = before?.[tap.index ?? -1]?.account ?? null
    if (!account) { await deps.answer(s.gone); return 'gone' }
  }
  try {
    await deps.set(['usage', 'alerts', 'set', account, `--${tap.key}=${tap.on ? 'on' : 'off'}`, '--json'])
  } catch {
    await deps.answer(s.saveFailed)
    return 'failed'
  }
  const rows = parseAlertsList(await deps.list())
  if (!rows) { await deps.answer(s.failed); return 'failed' }
  const row = rows.find(r => r.account === account)
  await deps.answer(row ? s.saved(row.label, s.button[tap.key], tap.on) : undefined)
  await deps.edit(buildAlertsView(rows, lang, { details: tap.details, ...fmt }))
  return 'edited'
}
