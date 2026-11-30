// DIVE-9629: the Codex half of what a Claude seat does at a usage limit, and
// the pure helpers behind the /model and /account pickers.
//
// At a usage limit a Claude seat tells the owner, resumes on its own after the
// reset, and offers «Switch to <account>» when the box holds another account of
// the same AI with room (telegram hooks/stopfailure-notify.ts,
// resume-after-reset.ts, lib/limit-switch.ts). Before this the Codex dispatcher
// sent «Codex could not complete this turn: <error>» and dropped the message.
// Now the dispatcher HOLDS the message and runs it again once the window
// resets (dispatcher-core.ts), and the bridge adds the switch button.
//
// Pure: no I/O here, so each rule has a test that runs the Codex branch.

import type { RateLimitSnapshot } from './dispatcher-core.ts'

/**
 * A failed turn that is the plan's usage limit. Reads the app-server's typed
 * `codexErrorInfo` when present (`usageLimitExceeded`, codex 0.153.3), else the
 * message text. A per-minute rate limit is NOT this: it clears by itself.
 */
export function isUsageLimit(error: unknown): boolean {
  const e = (error ?? {}) as { message?: unknown; codexErrorInfo?: unknown }
  const info = e.codexErrorInfo
  const key = typeof info === 'string' ? info
    : info && typeof info === 'object' ? Object.keys(info as object)[0] ?? '' : ''
  if (key) return key === 'usageLimitExceeded'
  return /usage limit|hit your (?:usage )?limit|out of (?:credits|quota)|quota (?:reached|exceeded)/i.test(String(e.message ?? ''))
}

/** Never hold a message longer than this: a weekly window plus a day. */
export const MAX_HOLD_MS = 8 * 24 * 3600_000
/** Run the held message this long after the reported reset, not on the second. */
export const RESUME_PAD_MS = 60_000
/** How many messages one hold keeps; the oldest goes first past it. */
export const MAX_HELD = 5

/**
 * When the limit that refused the turn resets, in ms, or null when nothing the
 * provider reported says so. A window at 100% decides it (the latest such one:
 * every full window must reset before a turn can run). With none at 100% but a
 * `rateLimitReachedType`, the latest reset of that bucket. Anything else (no
 * report, only a past reset, one beyond MAX_HOLD_MS) is null: the message is
 * not held on a guess, the owner is told to send it again.
 */
export function limitResetAt(buckets: RateLimitSnapshot[] | null | undefined, nowMs: number): number | null {
  if (!Array.isArray(buckets) || !buckets.length) return null
  const windows = (b: RateLimitSnapshot) => [b.primary, b.secondary]
    .filter((w): w is NonNullable<typeof w> => Boolean(w) && w!.resetsAt != null && Number.isFinite(Number(w!.resetsAt)))
  const full: number[] = []
  const reached: number[] = []
  for (const b of buckets) {
    for (const w of windows(b)) {
      const at = Number(w.resetsAt) * 1000
      if (Number(w.usedPercent) >= 100) full.push(at)
      if (b.rateLimitReachedType) reached.push(at)
    }
  }
  const pick = full.length ? Math.max(...full) : reached.length ? Math.max(...reached) : null
  if (pick == null || pick <= nowMs || pick - nowMs > MAX_HOLD_MS) return null
  return pick
}

// ── /model picker ────────────────────────────────────────────────────────────

/** One model the picker offers: the id `pick-model` takes, and its label. */
export type ModelChoice = { id: string; label: string }
/** Telegram callback data is 64 bytes; `mdl:` plus an id stays well under. */
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,55}$/
export const MAX_MODEL_CHOICES = 8

/** The account's own `model/list`, as picker choices: visible ones, newest first, bounded. */
export function modelChoices(listed: any): ModelChoice[] {
  const rows = Array.isArray(listed?.data) ? listed.data : []
  const out: ModelChoice[] = []
  for (const m of rows) {
    if (!m || m.hidden) continue
    const id = String(m.model ?? m.id ?? '').trim()
    if (!MODEL_ID_RE.test(id) || out.some(c => c.id === id)) continue
    const label = String(m.displayName ?? '').trim().slice(0, 40) || id
    out.push({ id, label })
    if (out.length >= MAX_MODEL_CHOICES) break
  }
  return out
}

/** A tapped `mdl:<id>`: the id when the picker offered it, else null. */
export function pickedModel(data: string, offered: ModelChoice[] | null | undefined): string | null {
  const m = /^mdl:(.+)$/.exec(data)
  if (!m || !MODEL_ID_RE.test(m[1]!)) return null
  return (offered ?? []).some(c => c.id === m[1]) ? m[1]! : null
}

// ── /account picker and the limit's «Switch to» ──────────────────────────────

export type AccountRow = { name?: unknown; types?: unknown }
type Window = { pct?: unknown } | null | undefined
export type UsageRow = {
  name?: unknown
  usage?: { fiveHour?: Window; sevenDay?: Window; asOf?: unknown; pollError?: unknown } | null
}

export const ACCOUNT_NAME_RE = /^(?:[a-z][a-z0-9_-]{0,31}|default)$/

/** The accounts that hold a sign-in for this AI (the current one always listed). */
export function scopeAccounts(accounts: AccountRow[] | null | undefined, type: string, current: string): string[] {
  if (!Array.isArray(accounts)) return []
  const out: string[] = []
  for (const a of accounts) {
    const name = typeof a?.name === 'string' ? a.name : ''
    if (!ACCOUNT_NAME_RE.test(name) || out.includes(name)) continue
    if (name === current || (Array.isArray(a.types) && a.types.includes(type))) out.push(name)
  }
  return out
}

/** Under this on both windows is «room left» (telegram lib/limit-switch.ts). */
export const SWITCH_HEADROOM_PCT = 90
/** A reading older than this says nothing about the account now. */
export const SWITCH_FRESH_S = 6 * 3600

function pct(w: Window): number | null {
  return w && typeof w.pct === 'number' && Number.isFinite(w.pct) ? w.pct : null
}

/**
 * The other account to offer at the limit, or null (then the notice has no
 * button). The rule is the Claude seat's (DIVE-9477): same AI, a fresh reading,
 * under 90% on both windows, the most room first. Every doubt is a null.
 */
export function pickSwitchAccount(o: {
  active: string | null
  type: string
  accounts: AccountRow[] | null
  usage: UsageRow[] | null
  nowSec: number
}): string | null {
  if (!o.active || !Array.isArray(o.accounts) || !Array.isArray(o.usage)) return null
  const sameAi = new Set(scopeAccounts(o.accounts, o.type, '').filter(n => n !== 'default'))
  let best: { name: string; five: number } | null = null
  for (const r of o.usage) {
    const name = typeof r?.name === 'string' ? r.name : ''
    if (!name || name === o.active || !sameAi.has(name)) continue
    const u = r.usage
    if (!u || u.pollError) continue
    const asOf = typeof u.asOf === 'number' ? u.asOf : 0
    if (!asOf || o.nowSec - asOf > SWITCH_FRESH_S) continue
    const five = pct(u.fiveHour)
    if (five === null || five >= SWITCH_HEADROOM_PCT) continue
    const seven = pct(u.sevenDay)
    if (seven !== null && seven >= SWITCH_HEADROOM_PCT) continue
    if (!best || five < best.five) best = { name, five }
  }
  return best?.name ?? null
}

/**
 * The marker a «Switch to» tap leaves for the NEXT dispatcher: the account
 * switch restarts the seat, and the new process runs the held messages at once
 * instead of waiting for the old account's reset. Only `initialize()` reads it,
 * so the outgoing process never runs them on the account that is out.
 */
export const RESUME_NOW_MARKER = 'limit-resume-now'
