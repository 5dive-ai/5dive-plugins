// DIVE-10800 (lodar TG 65786/65789): an Antigravity agent's model is switched
// from Telegram's /model as three taps, Hydrogen · Neon · Carbon (light ·
// strong · top), read against the account's own `agy models` list. A tier the
// list lacks is shown as needing a higher Google plan, not offered.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  parseModelList, tierOf, tierOffered, modelOffered, idForTier, tierButtons, pickedTier, type ModelTier,
} from '../plugins/telegram-agy/model-tiers.ts'

const ROOT = join(import.meta.dir, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const TIERS: ModelTier[] = [
  { id: 'gemini-4-hydrogen', name: 'Hydrogen', note: 'light' },
  { id: 'gemini-4-neon', name: 'Neon', note: 'strong' },
  { id: 'gemini-4-carbon', name: 'Carbon', note: 'top' },
]

// `agy models` on the agy-test (Google AI Pro) sign-in, agy 1.5.32, 2026-12-16 (head of the list).
const AGY_MODELS_PRO = [
  'Fetching available models...',
  'gemini-4-neon-high\tGemini 4 Neon (High)',
  'gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)',
  'gemini-4-neon-medium\tGemini 4 Neon (Medium)',
  'gemini-4-neon-low\tGemini 4 Neon (Low)',
  'gemini-4-carbon-medium\tGemini 4 Carbon (Medium)',
  'gemini-4-carbon-high\tGemini 4 Carbon (High)',
  'gemini-4-carbon-low\tGemini 4 Carbon (Low)',
  'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)',
  'gemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)',
  'gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)',
  'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
  'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
  '',
].join('\n')
// The same list on a plan without Carbon.
const NO_CARBON = AGY_MODELS_PRO.split('\n').filter(l => !l.startsWith('gemini-4-carbon')).join('\n')

describe('the agy model list', () => {
  test('parses `<id>\\t<label>` lines and skips the progress line', () => {
    const rows = parseModelList(AGY_MODELS_PRO)
    expect(rows.length).toBe(12)
    expect(rows[0]).toEqual({ id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' })
    expect(rows.some(r => r.id.startsWith('Fetching'))).toBe(false)
  })
  test('an unread list is empty', () => {
    expect(parseModelList(null)).toEqual([])
    expect(parseModelList('error: not signed in')).toEqual([])
  })
})

describe('tiers', () => {
  test('a bare id and an effort id both belong to their tier', () => {
    expect(tierOf('gemini-4-neon', TIERS)?.name).toBe('Neon')
    expect(tierOf('gemini-4-carbon-high', TIERS)?.name).toBe('Carbon')
    expect(tierOf('gemini-4-hydrogen-xhigh', TIERS)?.name).toBe('Hydrogen')
    expect(tierOf('claude-opus-5-5-high', TIERS)).toBeNull()
    expect(tierOf('gemini-4-neonx', TIERS)).toBeNull()
    expect(tierOf(null, TIERS)).toBeNull()
  })
  test('the Pro list offers all three tiers; a list without Carbon does not offer it', () => {
    const pro = parseModelList(AGY_MODELS_PRO)
    expect(TIERS.map(t => tierOffered(t, pro))).toEqual([true, true, true])
    const lower = parseModelList(NO_CARBON)
    expect(TIERS.map(t => tierOffered(t, lower))).toEqual([true, true, false])
  })
  test('an unread list (null) marks nothing', () => {
    expect(TIERS.map(t => tierOffered(t, null))).toEqual([true, true, true])
  })
})

describe('the picker buttons', () => {
  test('light, strong, top in that order, the current tier ticked', () => {
    const b = tierButtons(TIERS, parseModelList(AGY_MODELS_PRO), 'gemini-4-neon', 'needs a higher Google plan')
    expect(b.map(x => x.label)).toEqual(['Hydrogen · light', '✓ Neon · strong', 'Carbon · top'])
    expect(b.map(x => x.data)).toEqual(['mdl:gemini-4-hydrogen', 'mdl:gemini-4-neon', 'mdl:gemini-4-carbon'])
    for (const x of b) expect(Buffer.byteLength(x.data)).toBeLessThanOrEqual(64)
  })
  test('a tier the plan lacks is locked and says which plan', () => {
    const b = tierButtons(TIERS, parseModelList(NO_CARBON), 'gemini-4-neon-high', 'needs a higher Google plan')
    expect(b[2]).toEqual({ label: '🔒 Carbon · needs a higher Google plan', data: 'mdl-x:gemini-4-carbon' })
  })
})

describe('a tap', () => {
  const pro = parseModelList(AGY_MODELS_PRO)
  test('an offered tier is picked', () => {
    expect(pickedTier('mdl:gemini-4-carbon', TIERS, pro)).toEqual({ tier: TIERS[2]!, offered: true })
  })
  test('a locked tier is never offered, even if the plan changed since', () => {
    expect(pickedTier('mdl-x:gemini-4-carbon', TIERS, pro)?.offered).toBe(false)
    expect(pickedTier('mdl:gemini-4-carbon', TIERS, parseModelList(NO_CARBON))?.offered).toBe(false)
  })
  test('anything else is not the picker', () => {
    expect(pickedTier('mdl:gpt-6-luna', TIERS, pro)).toBeNull()
    expect(pickedTier('yn:yes', TIERS, pro)).toBeNull()
    expect(pickedTier('mdl:bad id', TIERS, pro)).toBeNull()
  })
  test('the agent keeps its effort when the new tier lists it', () => {
    expect(idForTier(TIERS[2]!, 'gemini-4-neon-high', TIERS, pro)).toBe('gemini-4-carbon-high')
    // Carbon lists no xhigh: the bare id.
    expect(idForTier(TIERS[2]!, 'gemini-4-neon-xhigh', TIERS, pro)).toBe('gemini-4-carbon')
    expect(idForTier(TIERS[0]!, 'gemini-4-neon', TIERS, pro)).toBe('gemini-4-hydrogen')
    expect(idForTier(TIERS[1]!, null, TIERS, null)).toBe('gemini-4-neon')
  })
  test('a typed id is checked against the list', () => {
    expect(modelOffered('gemini-4-carbon', TIERS, pro)).toBe(true)
    expect(modelOffered('gemini-4-carbon-high', TIERS, pro)).toBe(true)
    expect(modelOffered('gemini-4-bogus', TIERS, pro)).toBe(false)
    expect(modelOffered('gemini-4-carbon', TIERS, parseModelList(NO_CARBON))).toBe(false)
    expect(modelOffered('anything', TIERS, null)).toBe(true)
  })
})

describe('the bridges', () => {
  const agy = read('plugins/telegram-agy/server.ts')
  const grok = read('plugins/telegram-grok/server.ts')
  test('agy lists Hydrogen, Neon, Carbon, lightest first, and reads `agy models`', () => {
    const at = (s: string) => agy.indexOf(s)
    expect(at("{ id: 'gemini-4-hydrogen', name: 'Hydrogen', note: 'light' }")).toBeGreaterThan(0)
    expect(at("{ id: 'gemini-4-hydrogen'")).toBeLessThan(at("{ id: 'gemini-4-neon'"))
    expect(at("{ id: 'gemini-4-neon'")).toBeLessThan(at("{ id: 'gemini-4-carbon'"))
    expect(agy).toContain("const MODEL_NEEDS_PLAN = 'needs a higher Google plan'")
    expect(agy).toMatch(/execFile\(AGY_MODELS_BIN, \['models'\]/)
  })
  test('a bare /model with tiers sends the picker, and the tap handler runs before every other tap', () => {
    for (const s of [agy, grok]) {
      expect(s).toContain('if (!cmdArg && MODEL_TIERS.length) {')
      const tap = s.indexOf('const modelTap = await handleModelTap(data, ctx.update.update_id)')
      expect(tap).toBeGreaterThan(0)
      expect(tap).toBeLessThan(s.indexOf('const ynM = /^yn:(yes|no)$/.exec(data)'))
    }
  })
  test('grok has no tiers, so its /model is unchanged', () => {
    expect(grok).toContain('const MODEL_TIERS: ModelTier[] = []')
    expect(grok).toContain('async function listModels(): Promise<ModelChoice[] | null> { return null }')
  })
  test('agy /status names the model the CLI wrote, not "the agy picker"', () => {
    expect(agy).not.toContain('(selected in the agy picker)')
    expect(agy).toContain("lines.push(`model: ${readAgyModel() ?? '(agy default)'}`)")
  })
  test('the old "falls back to its default" promise is gone (agy refuses an unknown id)', () => {
    expect(agy).not.toMatch(/falls back to (?:its|the) default/)
  })
})
