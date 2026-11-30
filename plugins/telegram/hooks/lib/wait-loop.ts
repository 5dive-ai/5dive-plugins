// DIVE-9613: is this foreground Bash call a WAIT, and how long can it wait?
//
// A paired seat hears its owner only BETWEEN tool calls: the inbound queue is
// drained when a call returns, and no hook runs during one. So one long
// foreground call is a deaf window. Claude Code already refuses a bare
// `sleep N`, but not `for i in $(seq 1 38); do …; sleep 15; done` — the shape
// that kept marketing deaf for 6+ minutes on 2026-11-30 while lodar typed.
//
// The detector is deliberately about WAITING, not about LONG: a 90-second
// test run is work the owner asked for and is never refused here. Only calls
// that spend their time sleeping (a sleep inside a loop, a bare long sleep) or
// watching someone else's job (`gh run watch`, `gh pr checks --watch`) count.
//
// It is a text heuristic, not a shell parser. It errs toward "wait" on a sleep
// loop it cannot bound (while/until, `for f in *`), because the escape is
// cheap and always open: run_in_background, or a tool timeout of ≤ 60 s.

export const WAIT_LIMIT_S = 60

export type WaitVerdict = { wait: false } | { wait: true; seconds: number; why: string }

// `sleep 15`, `sleep 0.5`, `sleep 2m`, `sleep 1h`, `sleep 3s` → seconds.
// An unparseable operand (`sleep $D`) is unbounded.
function sleepSeconds(arg: string): number {
  const m = /^(\d+(?:\.\d+)?)([smhd]?)$/.exec(arg)
  if (!m) return Infinity
  const n = Number(m[1])
  const unit = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2] as '' | 's' | 'm' | 'h' | 'd']
  return n * unit
}

// How many times a `for` header iterates. Unknown → Infinity.
function forIterations(header: string): number {
  // C-style: for ((i=0; i<N; i++))
  const c = /\(\(\s*\w+\s*=\s*(\d+)\s*;\s*\w+\s*(<=?)\s*(\d+)\s*;/.exec(header)
  if (c) return Math.max(0, Number(c[3]) - Number(c[1]) + (c[2] === '<=' ? 1 : 0))
  const inPart = /\bin\b([\s\S]*)$/.exec(header)?.[1]
  if (inPart === undefined) return Infinity // `for x; do` iterates "$@"
  const seq = /(?:\$\(|`)\s*seq\s+(?:-\S+\s+)*(\d+)(?:\s+(\d+))?(?:\s+(\d+))?\s*(?:\)|`)/.exec(inPart)
  if (seq) {
    const nums = [seq[1], seq[2], seq[3]].filter((x) => x !== undefined).map(Number)
    if (nums.length === 1) return nums[0]
    if (nums.length === 2) return Math.max(0, nums[1] - nums[0] + 1)
    return nums[1] > 0 ? Math.max(0, Math.floor((nums[2] - nums[0]) / nums[1]) + 1) : Infinity
  }
  const brace = /\{(\d+)\.\.(\d+)\}/.exec(inPart)
  if (brace) return Math.abs(Number(brace[2]) - Number(brace[1])) + 1
  // A literal word list: count words. Anything expanded at run time ($x, globs) is unknown.
  if (/[$`*?[]/.test(inPart)) return Infinity
  return inPart.trim().split(/\s+/).filter(Boolean).length
}

type Loop = { iterations: number }

// Leading `timeout N cmd` bounds the whole call (only when it wraps the whole
// command line, which is the shape a bounded poll takes).
function leadingTimeout(cmd: string): number {
  const m = /^\s*timeout\s+(?:-{1,2}[\w-]+(?:[= ]\S+)?\s+)*(\d+(?:\.\d+)?[smhd]?)\s/.exec(cmd)
  return m ? sleepSeconds(m[1]) : Infinity
}

export function classifyWait(command: string, toolTimeoutMs?: number): WaitVerdict {
  if (!command) return { wait: false }

  // Tokens that change loop depth or sleep. `$(` … `)` and quotes are left in
  // the text: a loop inside `bash -c '…'` is as deaf as one outside it.
  const re = /(?:^|[\s;&|(){}'"`])(for|while|until|done|sleep)(?=[\s;&|()'"`]|$)/g
  const stack: Loop[] = []
  let total = 0
  let why = ''
  let m: RegExpExecArray | null
  while ((m = re.exec(command)) !== null) {
    const kw = m[1]
    const after = command.slice(m.index + m[0].length)
    if (kw === 'for') {
      // header runs to the next `do` keyword
      const d = /(?:^|[\s;])do(?=[\s;]|$)/.exec(after)
      const header = d ? after.slice(0, d.index) : after
      stack.push({ iterations: forIterations(header) })
    } else if (kw === 'while' || kw === 'until') {
      stack.push({ iterations: Infinity })
    } else if (kw === 'done') {
      stack.pop()
    } else {
      const arg = /^\s+(\S+)/.exec(after)?.[1]?.replace(/[;&|)'"`]+$/, '')
      if (!arg) continue
      const s = sleepSeconds(arg)
      const mult = stack.some((l) => l.iterations === 0) ? 0 : stack.reduce((a, l) => a * l.iterations, 1)
      const add = s === 0 ? 0 : s * mult
      total += add
      if (!why) why = stack.length ? 'a sleep inside a loop' : 'a long sleep'
    }
  }

  const watch = /\bgh\s+run\s+watch\b/.test(command) || /\bgh\s+pr\s+checks\b[^\n;&|]*--watch\b/.test(command)
  if (watch) {
    total = Infinity
    why = 'watching a CI run'
  }
  if (total === 0 || !why) return { wait: false }

  const bound = Math.min(total, leadingTimeout(command), toolTimeoutMs && toolTimeoutMs > 0 ? toolTimeoutMs / 1000 : Infinity)
  if (bound <= WAIT_LIMIT_S) return { wait: false }
  return { wait: true, seconds: bound, why }
}

export function waitRefusal(v: Extract<WaitVerdict, { wait: true }>): string {
  const len = Number.isFinite(v.seconds) ? `up to ${Math.round(v.seconds / 60) || 1} min` : 'with no end'
  return [
    `Refused: this foreground Bash call is a wait (${v.why}, ${len}). A foreground wait makes you deaf to your owner: their Telegram messages reach you only when the call returns.`,
    `Run it with run_in_background: true (you are woken when it exits), or end your turn — the row, grade or CI result wakes you. A wait bounded to ${WAIT_LIMIT_S} s or less (Bash timeout ≤ ${WAIT_LIMIT_S * 1000} ms) runs in the foreground.`,
  ].join('\n\n')
}
