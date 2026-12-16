// The /model tap picker's pure half (DIVE-10800).
//
// A runtime that names its models as a few tiers (Antigravity: Gemini 4
// Hydrogen · Neon · Carbon, light · strong · top) gets one button per tier, in
// that order, instead of a typed `/model <id>`. The tiers are the runtime's
// own (server.ts's MODEL_TIERS); a runtime with none keeps the typed command.
//
// What the account offers is read from the CLI's own model list. A tier the
// list does not carry is still shown, marked as needing a higher plan, so the
// owner sees why it cannot be picked instead of a switch that fails silently.
// When the list could not be read, nothing is marked: the picker cannot know.

/** One tier: the id written to the CLI's config, its name, and a short note. */
export type ModelTier = { id: string; name: string; note: string }
/** One model the CLI lists for this account: its id and display label. */
export type ModelChoice = { id: string; label: string }

/** Telegram callback data is 64 bytes; `mdl:` plus an id stays well under. */
export const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,55}$/

/** The effort suffixes a listed id may carry after its tier ("gemini-4-neon-high"). */
const EFFORT_SUFFIXES = ['low', 'medium', 'high', 'xhigh'] as const

/** The CLI's `models` output, one `<id>\t<label>` per line, as choices. Other lines are skipped. */
export function parseModelList(out: string | null | undefined): ModelChoice[] {
  const rows: ModelChoice[] = []
  for (const line of String(out ?? '').split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 1) continue
    const id = line.slice(0, tab).trim()
    if (!MODEL_ID_RE.test(id) || rows.some(r => r.id === id)) continue
    rows.push({ id, label: line.slice(tab + 1).trim().slice(0, 40) || id })
  }
  return rows
}

/** The effort suffix of an id within a tier ("high" of "gemini-4-neon-high"), or null. */
function effortOf(tier: ModelTier, model: string): string | null {
  if (!model.startsWith(tier.id + '-')) return null
  const rest = model.slice(tier.id.length + 1)
  return (EFFORT_SUFFIXES as readonly string[]).includes(rest) ? rest : null
}

/** The tier a model id belongs to: the bare tier id, or the tier id plus an effort suffix. */
export function tierOf(model: string | null | undefined, tiers: readonly ModelTier[]): ModelTier | null {
  const m = String(model ?? '').trim()
  if (!m) return null
  return tiers.find(t => t.id === m || effortOf(t, m) !== null) ?? null
}

/** Whether the account offers a tier. A list that could not be read (null) offers every tier. */
export function tierOffered(tier: ModelTier, listed: readonly ModelChoice[] | null): boolean {
  if (listed === null) return true
  return listed.some(c => c.id === tier.id || effortOf(tier, c.id) !== null)
}

/** Whether the account offers this exact id: listed as is, or a tier it offers. A null list allows any. */
export function modelOffered(model: string, tiers: readonly ModelTier[], listed: readonly ModelChoice[] | null): boolean {
  if (listed === null) return true
  if (listed.some(c => c.id === model)) return true
  const t = tiers.find(x => x.id === model)
  return !!t && tierOffered(t, listed)
}

/**
 * The id a tap on `tier` writes. The agent keeps its effort when the new tier
 * lists the same suffix ("gemini-4-neon-high" → Carbon writes
 * "gemini-4-carbon-high" when the list has it), else the bare tier id.
 */
export function idForTier(tier: ModelTier, current: string | null | undefined, tiers: readonly ModelTier[], listed: readonly ModelChoice[] | null): string {
  const cur = String(current ?? '').trim()
  const from = tierOf(cur, tiers)
  const effort = from ? effortOf(from, cur) : null
  if (effort && listed?.some(c => c.id === `${tier.id}-${effort}`)) return `${tier.id}-${effort}`
  return tier.id
}

/** One picker button: its label and its callback data. */
export type TierButton = { label: string; data: string }

/**
 * The picker's buttons, in the tiers' order. An offered tier is `mdl:<tier id>`,
 * ticked when the agent is on it; a tier the account lacks is `mdl-x:<tier id>`,
 * labelled with the plan it needs, and a tap only explains.
 */
export function tierButtons(tiers: readonly ModelTier[], listed: readonly ModelChoice[] | null, current: string | null | undefined, needsPlan: string): TierButton[] {
  const on = tierOf(current, tiers)
  return tiers.map(t => tierOffered(t, listed)
    ? { label: `${on === t ? '✓ ' : ''}${t.name} · ${t.note}`, data: `mdl:${t.id}` }
    : { label: `🔒 ${t.name} · ${needsPlan}`, data: `mdl-x:${t.id}` })
}

/** A tapped `mdl:` / `mdl-x:` button: the tier, and whether the account offers it. Null for any other data. */
export function pickedTier(data: string, tiers: readonly ModelTier[], listed: readonly ModelChoice[] | null): { tier: ModelTier; offered: boolean } | null {
  const m = /^mdl(-x)?:(.+)$/.exec(data)
  if (!m || !MODEL_ID_RE.test(m[2]!)) return null
  const tier = tiers.find(t => t.id === m[2])
  if (!tier) return null
  return { tier, offered: !m[1] && tierOffered(tier, listed) }
}
