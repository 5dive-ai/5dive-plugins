// DIVE-9613: is this foreground Bash call a WAIT, and how long can it wait?
//
// A paired seat hears its owner only BETWEEN tool calls: the inbound queue is
// drained when a call returns, and no hook runs during one. So one long
// foreground call is a deaf window. Claude Code already refuses a bare
// `sleep N`, but not `for i in $(seq 1 38); do …; sleep 15; done` — the shape
// that kept marketing deaf for 6+ minutes on 2026-11-30 while lodar typed.
//
// Two rules:
//
// 1. classifyWait: a call that spends its time sleeping (a sleep inside a loop,
//    a bare long sleep) or watching someone else's job (`gh run watch`,
//    `gh pr checks --watch`) may take 60 s. A 90-second test run is not a wait.
// 2. longForeground (DIVE-11508): ANY call that asks for a timeout over 120 s is
//    refused, whatever the command says. `ssh box 'python3 x.py wait 540'` hides
//    its wait in a script on another host, and a 5-minute build leaves the owner
//    unheard just the same. Asking for no timeout gets the tool's own 120 s
//    default and passes.
//
// classifyWait is a text heuristic, not a shell parser. It errs toward "wait" on a sleep
// loop it cannot bound (while/until, `for f in *`), because the escape is
// cheap and always open: run_in_background, or a tool timeout of ≤ 60 s.

export const WAIT_LIMIT_S = 60

/** The longest timeout a foreground call may ask for: the Bash tool's own default. */
export const FOREGROUND_LIMIT_MS = 120_000

export function longForeground(toolTimeoutMs?: number): boolean {
  return toolTimeoutMs !== undefined && toolTimeoutMs > FOREGROUND_LIMIT_MS
}

export type WaitVerdict = { wait: false } | { wait: true; seconds: number; why: string }

// `sleep 15`, `sleep 0.5`, `sleep .5`, `sleep 2m`, `sleep 1h`, `sleep 3s` → seconds.
// An unparseable operand is unbounded (callers that may see prose use sleepOperand).
function sleepSeconds(arg: string): number {
  const m = /^(\d+(?:\.\d*)?|\.\d+)([smhd]?)$/.exec(arg)
  if (!m) return Infinity
  const n = Number(m[1])
  const unit = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2] as '' | 's' | 'm' | 'h' | 'd']
  return n * unit
}

// DIVE-10114: the operand after the word `sleep`, in seconds, or null when the
// word is not a sleep command at all. Only a duration (`15`, `"15"`, `2m`,
// `infinity`) or a shell expansion (`$D`, `"$D"`, `${D}`, `$(…)`, `` `…` ``)
// is a sleep; any other operand is a WORD — prose in an argument
// (`--title "the word sleep inside…"`) or a regex in a heredoc
// (`r'sleep \d{2,}'`) — and must not read as an endless wait.
function sleepOperand(raw: string): number | null {
  if (/^["']?[$`]/.test(raw)) return Infinity // expanded at run time: unbounded
  const arg = raw.replace(/^["']+/, '') // trailing quotes are already stripped
  if (/^inf(inity)?$/i.test(arg)) return Infinity // GNU `sleep infinity`
  const s = sleepSeconds(arg)
  return Number.isFinite(s) ? s : null
}

// DIVE-10114: is this `for` a shell loop? A python `for x in y:` or a JS
// `for (…)` in a heredoc body is not, and pushing it made every later sleep
// "a sleep inside a loop" with no `done` to pop it.
function isShellFor(after: string, header: string, hasDo: boolean): boolean {
  if (!hasDo) return false // a shell `for` with no `do` is a syntax error
  if (/^\s*\((?!\()/.test(after)) return false // JS `for (` — shell's C-style is `for ((`
  const firstLine = header.split('\n')[0]
  if (/:\s*$/.test(firstLine)) return false // python `for x in y:`
  return true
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
      if (!isShellFor(after, header, d !== null)) continue
      stack.push({ iterations: forIterations(header) })
    } else if (kw === 'while' || kw === 'until') {
      stack.push({ iterations: Infinity })
    } else if (kw === 'done') {
      stack.pop()
    } else {
      const arg = /^\s+(\S+)/.exec(after)?.[1]?.replace(/[;&|)'"`]+$/, '')
      if (!arg) continue
      const s = sleepOperand(arg)
      if (s === null) continue // the word "sleep", not a sleep (DIVE-10114)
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

export function longForegroundRefusal(toolTimeoutMs: number): string {
  return [
    `Refused: this foreground Bash call asks for a ${Math.round(toolTimeoutMs / 1000)} s timeout. Until it returns you are deaf to your owner: their Telegram messages reach you only when the call returns.`,
    `Run it with run_in_background: true (you are woken when it exits), or ask for a timeout of ${FOREGROUND_LIMIT_MS} ms or less.`,
  ].join('\n\n')
}
