// DIVE-9958: how full the context window is, counted against the WHOLE window.
//
// Claude Code 2.1.334+ measures the statusline's context_window.used_percentage
// against the seat's auto-compact window (CLAUDE_CODE_AUTO_COMPACT_WINDOW,
// 400k on a 5dive claude seat since DIVE-7892), not against
// context_window_size. 184.5k on a 1m window read "46%", so the 45% carry-over
// nudge fired at ~180k and /context printed "46%" next to "184.5k / 1m".
// Both readers count used / context_window_size here instead and never read
// used_percentage. On a seat with no compact window the two agree, so nothing
// changes there.

export type ContextWindowBlock = {
  total_input_tokens?: unknown
  context_window_size?: unknown
  current_usage?: unknown
  used_percentage?: unknown
}

export type ContextUsage = { usedTokens: number; windowTokens: number; usedPercentage: number }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

// Tokens in the window now: the last turn's input side (what Claude Code sums
// for its own %), else total_input_tokens. current_usage is null on a fresh
// session before the first reply.
export function contextUsedTokens(cw: ContextWindowBlock): number | null {
  const cu = cw.current_usage
  if (cu && typeof cu === 'object') {
    const u = cu as Record<string, unknown>
    const parts = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(num)
    if (parts.some(p => p !== null)) return parts.reduce<number>((a, p) => a + (p ?? 0), 0)
  }
  return num(cw.total_input_tokens)
}

export function contextUsage(cw: ContextWindowBlock | null | undefined): ContextUsage | null {
  if (!cw || typeof cw !== 'object') return null
  const size = num(cw.context_window_size)
  const used = contextUsedTokens(cw)
  if (!size || used === null) return null
  return { usedTokens: used, windowTokens: size, usedPercentage: Math.min(100, Math.round((used / size) * 100)) }
}
