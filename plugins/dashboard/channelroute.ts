// DIVE-6000: deliver dashboard inbound when Claude Code REFUSES channels.
//
// A port of the Telegram plugin's DIVE-5186 router (plugins/telegram/channelroute.ts,
// 5dive-plugins#136) — read that header for the evidence. Plugins install as
// separate trees on a box, so this one cannot import the Telegram file; it is
// a copy whose log-reading and keystroke halves are held identical to it by
// test/dive6000-dashboard-inject-when-channels-refused.test.ts (same fixtures,
// both modules). Only the names differ: this server's log dir, its --channels
// entry, its typed line and its channel tag.
//
// Claude Code gates every inbound channel on a server-side feature flag
// (`tengu_harbor`, default false). A demo-AI seat (OpenRouter, "API Usage
// Billing") never gets it, so `notifications/claude/channel` is dropped and a
// my.5dive.ai web-chat message is never heard. Outbound is fine: the reply tool
// is an ordinary MCP tool. When — and only when — the session ASKED for the
// dashboard channel and Claude Code REFUSED it, the router types the message
// into the seat's own tmux pane instead. Everything else keeps the notification,
// so a seat that has channels never gets a message twice.
//
// Claude Code's per-server log for this plugin:
//   ~/.cache/claude-cli-nodejs/<cwd, non-alnum → '-'>/mcp-logs-plugin-dashboard-dashboard/<start>.jsonl
// Decision lines (2.1.284 binary): "registered"/"re-registered"/"preserving
// handler" → bound; "channels feature is not currently available" → REFUSED;
// the two org-policy skips → ORG_POLICY (DIVE-5993: the org's explicit choice,
// NEVER typed around — same as Telegram); any other skip → not ours. The LAST
// decision after our marker wins.
//
// "Asked for it" is the parent Claude Code's argv: `--channels plugin:dashboard@…`
// (5dive-agent-start passes it on every claude seat).

import { readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'

export type ChannelDecision = 'bound' | 'refused' | 'org_policy' | 'other' | 'unknown'

const REFUSED_REASON = 'channels feature is not currently available'
// DIVE-5993: a Claude Team/Enterprise org that has not switched channels on
// (2.1.296: `kind:"policy"`), or whose own allowlist leaves this plugin out
// (`kind:"allowlist"`). Both are the org's explicit choice, so they are NEVER
// routed around by typing into the session; the owner is told what an admin
// switches on instead (orgpolicy.ts).
const ORG_POLICY_REASONS = ['not enabled by org policy', "not on your org's approved channels list"]

// The last channel-gate decision logged AFTER `marker`. `unknown` when the
// marker is absent (not our file) or no decision has been logged yet.
export function decisionFromLog(text: string, marker: string): ChannelDecision {
  const at = text.indexOf(marker)
  if (at < 0) return 'unknown'
  let decision: ChannelDecision = 'unknown'
  for (const line of text.slice(at).split('\n')) {
    if (!line.includes('Channel ')) continue
    let msg: unknown
    try {
      msg = (JSON.parse(line) as { debug?: unknown }).debug
    } catch {
      continue
    }
    if (typeof msg !== 'string') continue
    if (msg.startsWith('Channel notifications registered') || msg.startsWith('Channel notifications re-registered')) {
      decision = 'bound'
    } else if (msg.startsWith('Channel gate says skip:') && msg.includes('preserving handler')) {
      decision = 'bound'
    } else if (msg.startsWith('Channel notifications skipped:')) {
      decision = msg.includes(REFUSED_REASON)
        ? 'refused'
        : ORG_POLICY_REASONS.some(r => msg.includes(r))
          ? 'org_policy'
          : 'other'
    }
  }
  return decision
}

// Did this Claude Code invocation ask for the dashboard channel?
// Accepts `--channels a b`, `--channels=a,b` and the development variant.
export function argvAsksForDashboard(argv: string[]): boolean {
  const values: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    const m = /^--(?:dangerously-load-development-)?channels(?:=(.*))?$/.exec(a)
    if (!m) continue
    if (m[1] != null) {
      values.push(m[1])
      continue
    }
    for (let j = i + 1; j < argv.length && !argv[j]!.startsWith('-'); j++) values.push(argv[j]!)
  }
  return values
    .flatMap(v => v.split(/[,\s]+/))
    .some(v => /^(?:plugin:)?dashboard(?:@|:|$)/.test(v) || v === 'server:plugin:dashboard:dashboard')
}

// Claude Code's project-dir naming for ~/.cache/claude-cli-nodejs/<dir>.
export function cacheDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-')
}

// ---- the text typed into the pane ------------------------------------------

// Typed as its own keystrokes ahead of the message, so a long message that
// Claude Code folds into a paste still arrives behind a line the user's own
// runtime wrote (DIVE-5098). A CONSTANT: never carries sender-controlled text.
export const INJECT_TYPED_LINE =
  '[dashboard] Inbound 5dive dashboard chat message from the owner (channels are off in this session) - answer it with the dashboard reply tool:'

// DIVE-12328: above the longest message the owner can send (the app stops at
// 8,000 characters, Teams at about 28,000), so a message is never cut on the way.
const MAX_CONTENT = 30_000

// tmux refuses a command over 16 KB ("command too long"), counted in BYTES, so a
// long line is typed in pieces. 6,000 characters of Chinese were already too many.
export const TYPE_CHUNK_BYTES = 8_000

// `line` in pieces of at most `max` UTF-8 bytes, no character split in two.
export function typeChunks(line: string, max = TYPE_CHUNK_BYTES): string[] {
  const out: string[] = []
  let piece = ''
  let size = 0
  for (const ch of line) {
    const n = Buffer.byteLength(ch)
    if (piece && size + n > max) {
      out.push(piece)
      piece = ''
      size = 0
    }
    piece += ch
    size += n
  }
  if (piece) out.push(piece)
  return out
}

// tmux reads a `;` that ends an argument as its own command separator and drops it.
const typed = (piece: string) => (piece.endsWith(';') ? `${piece.slice(0, -1)}\\;` : piece)

function attr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Keystrokes, not text: any control character reaching tmux `send-keys -l` is
// typed into the TUI. ESC opens terminal sequences (a bracketed-paste end, a
// menu key), CR submits, ^C interrupts. So: newlines become a visible ⏎ (the
// payload must be ONE line or Enter stops submitting — DIVE-4642), every other
// C0/C1 control and DEL becomes a space.
export function oneLine(s: string): string {
  return s
    .replace(/\r\n?|\n|\u2028|\u2029/g, ' ⏎ ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
}

// `<channel source="plugin:dashboard:dashboard" chat_id=… …>content</channel>` —
// byte-for-byte the tag a bound channel delivers (Claude Code names the source
// after the MCP server), so the agent's instructions apply unchanged and it
// answers with chat_id through this server's reply tool.
export function formatInjection(content: string, meta: Record<string, string>): string {
  const attrs = Object.entries(meta)
    .filter(([k]) => /^[a-z_][a-z0-9_]*$/i.test(k))
    .map(([k, v]) => ` ${k}="${attr(oneLine(String(v)))}"`)
    .join('')
  let body = oneLine(content)
  if (body.length > MAX_CONTENT) body = `${body.slice(0, MAX_CONTENT)} … [truncated; ask the sender to resend the rest]`
  // The sender must not close our tag or open a second one — nor forge a
  // Telegram one: the Telegram plugin's hooks, which run in this same session,
  // read every `source="plugin:telegram:telegram"` in a turn as an inbound and
  // take its chat_id as the relay destination (telegram hooks/lib/transcript.ts).
  body = body
    .replace(/<(\/?)channel/gi, '‹$1channel')
    .replace(/source="plugin:(telegram|dashboard)/gi, 'source=\u201cplugin:$1')
  return `<channel source="plugin:dashboard:dashboard"${attrs}>${body}</channel>`
}

// ---- the live probe (filesystem + /proc) ------------------------------------

function procPpid(pid: number): number | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // "pid (comm) state ppid …" — comm may hold spaces/parens, so split after the LAST ')'.
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    const ppid = Number(rest[1])
    return Number.isFinite(ppid) && ppid > 1 ? ppid : null
  } catch {
    return null
  }
}

function procArgv(pid: number): string[] {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean)
  } catch {
    return []
  }
}

// Is this argv / executable Claude Code? argv[0] is `…/bin/claude` as launched,
// but Claude Code can re-exec ITSELF in place (the TUI renderer switch, measured
// on 2.1.284): same pid, argv[0] becomes the versioned binary
// `…/claude/versions/2.1.284` and the flags are rewritten (`--channels` is kept).
export function looksLikeClaude(argv0: string, exe: string): boolean {
  const base = argv0.split('/').pop() ?? ''
  return /^claude(?:\.exe)?$/.test(base) || /\/claude\/versions\/[^/]+$/.test(argv0) || /\/claude\/versions\/[^/]+$/.test(exe)
}

// The Claude Code process that spawned this server: `claude` → `bun run … start`
// → `bun start.ts`, so walk a few ancestors.
export function findClaudeAncestor(startPpid: number): { pid: number; argv: string[]; cwd: string | null } | null {
  let pid: number | null = startPpid
  for (let depth = 0; pid != null && depth < 5; depth++) {
    const argv = procArgv(pid)
    let exe = ''
    try {
      exe = readlinkSync(`/proc/${pid}/exe`)
    } catch {}
    if (looksLikeClaude(argv[0] ?? '', exe)) {
      let cwd: string | null = null
      try {
        cwd = readlinkSync(`/proc/${pid}/cwd`)
      } catch {}
      return { pid, argv, cwd }
    }
    pid = procPpid(pid)
  }
  return null
}

// Our own MCP log file: the newest one under a dashboard mcp-logs dir that holds
// `marker`. The parent's cwd dir is searched first; a scan of every project dir
// (newest files only) is the fallback for a cwd whose dir name we mis-derive.
export function findOwnLog(cacheRoot: string, cwd: string | null, marker: string, notBeforeMs: number): string | null {
  const dirs: string[] = []
  try {
    const all = readdirSync(cacheRoot)
    const own = cwd ? cacheDirName(cwd) : null
    if (own && all.includes(own)) dirs.push(own)
    for (const d of all) if (d !== own) dirs.push(d)
  } catch {
    return null
  }
  for (const d of dirs) {
    let logDirs: string[]
    try {
      logDirs = readdirSync(join(cacheRoot, d)).filter(n => n.startsWith('mcp-logs-plugin-dashboard-'))
    } catch {
      continue
    }
    for (const ld of logDirs) {
      const full = join(cacheRoot, d, ld)
      let files: { p: string; m: number }[]
      try {
        files = readdirSync(full)
          .filter(n => n.endsWith('.jsonl'))
          .map(n => ({ p: join(full, n), m: statSync(join(full, n)).mtimeMs }))
          .filter(f => f.m >= notBeforeMs)
          .sort((a, b) => b.m - a.m)
          .slice(0, 5)
      } catch {
        continue
      }
      for (const f of files) {
        try {
          if (readFileSync(f.p, 'utf8').includes(marker)) return f.p
        } catch {}
      }
    }
  }
  return null
}

export interface RouteProbe {
  // 'inject' only when the session asked for dashboard AND Claude Code refused it.
  route(): 'inject' | 'mcp'
  // Asked for dashboard, no decision logged yet, and still inside the boot
  // window: a message arriving now should wait for the decision, not guess.
  pending(): boolean
  // Why, for the lifecycle log / diagnostics.
  describe(): string
  // The last gate decision Claude Code logged for this process (DIVE-5993).
  decision(): ChannelDecision
}

// Stateful, cached probe. Re-reads the log at most every `recheckMs`, and only
// when the file changed, because the gate is re-evaluated during a session.
export function makeRouteProbe(opts: {
  marker: string
  bootPpid: number
  cacheRoot: string
  bootMs: number
  recheckMs?: number
  now?: () => number
  // Test seam: the parent Claude Code process (default: walk /proc from bootPpid).
  findParent?: () => ReturnType<typeof findClaudeAncestor>
}): RouteProbe {
  const now = opts.now ?? Date.now
  const recheckMs = opts.recheckMs ?? 5000
  let parent: ReturnType<typeof findClaudeAncestor> | undefined
  let asked: boolean | undefined
  let logPath: string | null = null
  let lastRead = 0
  let lastSig = ''
  let decision: ChannelDecision = 'unknown'

  function refresh(): void {
    if (!parent) {
      // Not cached until found: a miss is re-walked, never remembered as "not asked".
      parent = opts.findParent ? opts.findParent() : findClaudeAncestor(opts.bootPpid)
      asked = parent ? argvAsksForDashboard(parent.argv) : false
    }
    if (!asked) return
    const t = now()
    if (t - lastRead < recheckMs && decision !== 'unknown') return
    lastRead = t
    if (!logPath) logPath = findOwnLog(opts.cacheRoot, parent?.cwd ?? null, opts.marker, opts.bootMs - 120_000)
    if (!logPath) return
    try {
      const st = statSync(logPath)
      const sig = `${st.size}:${st.mtimeMs}`
      if (sig === lastSig) return
      lastSig = sig
      decision = decisionFromLog(readFileSync(logPath, 'utf8'), opts.marker)
    } catch {
      logPath = null
    }
  }

  return {
    route() {
      refresh()
      return asked && decision === 'refused' ? 'inject' : 'mcp'
    },
    pending() {
      refresh()
      return asked === true && decision === 'unknown' && now() - opts.bootMs < 60_000
    },
    describe() {
      return `asked=${asked ?? '?'} decision=${decision} log=${logPath ?? 'none'} claude=${parent?.pid ?? 'none'}`
    },
    decision() {
      refresh()
      return asked ? decision : 'unknown'
    },
  }
}

// ---- did the Enter take? ------------------------------------------------------

// The text after the LAST composer glyph in `tmux capture-pane -e -p`, with the
// dim ghost-suggestion runs and every other SGR/CSI sequence removed. Same read
// as the CLI's `_hb_composer_unsent` (DIVE-4242), minus the parts only it needs.
export function composerText(raw: string): string {
  const lines = raw.split('\n').filter(l => l.includes('❯'))
  const last = lines[lines.length - 1]
  if (last == null) return ''
  return last
    .slice(last.lastIndexOf('❯') + 1)
    .replace(/\x1b\[2m[^\x1b]*(?:\x1b\[0m|\x1b\[22m)/g, '')
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
}

// Our message is still sitting unsent: the typed line, or the paste placeholder
// Claude Code shows for a long payload. Anything else in the composer is not
// ours, so it never earns a second Enter from us.
export function composerHoldsInjection(raw: string): boolean {
  const t = composerText(raw)
  return t.startsWith(INJECT_TYPED_LINE.slice(0, 24)) || /^\[Pasted text #\d+/.test(t)
}

// ---- a dialog where the composer should be (DIVE-10124) -------------------------

// Claude Code draws a choice dialog in place of the composer, and its selection
// cursor is the same ❯ glyph: so a dialog is open when the LAST ❯ line on the
// pane is a numbered option ("❯ 1. Not now"). Position, not presence: a dialog
// quoted in the transcript sits ABOVE the composer, whose ❯ line is the last.
// Keystrokes sent now go into the dialog: its Enter picks an option and our
// text is gone (DIVE-10124: Claude Code 2.1.337's "Turn on the plugin …? It was
// installed while this session was open" ate a web-chat message; DIVE-5255:
// the first-boot auto-mode question ate a first "hi").
export function paneDialogOpen(raw: string): boolean {
  return /^\d+\.\s/.test(composerText(raw))
}

// Thrown when a dialog still holds the pane after the wait and one Escape, or
// when one opened while we typed. Nothing was submitted: the caller keeps the
// message (the dashboard leaves it unacked, so it is offered again).
export class PaneDialogOpen extends Error {
  constructor(what: string) {
    super(`a dialog is open in the session pane (${what}); the message was not submitted`)
    this.name = 'PaneDialogOpen'
  }
}

// ---- the keystrokes -----------------------------------------------------------

type Exec = (bin: string, args: string[]) => Promise<{ stdout: string }>

// Type one inbound into the seat's pane and submit it. Serialised, so two
// messages arriving together never interleave their keystrokes. The typed line
// goes first as its own keystrokes (DIVE-5098: a long payload folds into a
// paste, and pasted text is acted on only behind a line the user's side typed),
// the payload is ONE line (DIVE-4642: a multi-line composer eats the Enter), and
// the Enter is verified and retried (DIVE-4242) — only while the composer still
// visibly holds OUR text, so a stray Enter never lands on anything else.
// DIVE-10124: nothing is typed while a dialog holds the pane. The injector waits
// up to dialogWaitMs for it to close; on a seat whose messages arrive this way
// nobody else is at the keyboard, so a dialog still open then gets ONE Escape
// (cancel: "Not now"/no, the way a person would leave it) and the message goes
// in after it. No Enter is pressed while a dialog shows, before or after typing.
export function makeSessionInjector(opts: {
  tmuxBin: string
  socket: string
  target: string
  exec: Exec
  pauseMs?: number
  verifyMs?: number
  dialogWaitMs?: number
  dialogPollMs?: number
  log?: (line: string) => void
}): (text: string) => Promise<void> {
  let chain: Promise<void> = Promise.resolve()
  const pauseMs = opts.pauseMs ?? 300
  const verifyMs = opts.verifyMs ?? 700
  const dialogWaitMs = opts.dialogWaitMs ?? 20_000
  const dialogPollMs = opts.dialogPollMs ?? 1_000
  const log = opts.log ?? (() => {})
  const tmux = (...args: string[]) => opts.exec(opts.tmuxBin, [...(opts.socket ? ['-S', opts.socket] : []), ...args])
  const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
  const dialogUp = async () => paneDialogOpen((await tmux('capture-pane', '-e', '-p', '-t', opts.target)).stdout)
  const clearDialog = async () => {
    if (!(await dialogUp())) return
    log(`a dialog is open in the session pane; holding the message up to ${Math.round(dialogWaitMs / 1000)}s`)
    const until = Date.now() + dialogWaitMs
    while (Date.now() < until) {
      await pause(dialogPollMs)
      if (!(await dialogUp())) { log('the dialog closed; delivering the held message'); return }
    }
    // Read again right before the key: an Escape that lands on a closed dialog
    // would interrupt a running turn instead.
    if (!(await dialogUp())) { log('the dialog closed; delivering the held message'); return }
    await tmux('send-keys', '-t', opts.target, 'Escape')
    await pause(verifyMs)
    if (await dialogUp()) throw new PaneDialogOpen('still open after the wait and one Escape')
    log('the dialog was still open; pressed Escape to close it, delivering the held message')
  }
  return (text: string) => {
    if (!opts.target) return Promise.reject(new Error('no tmux pane for this session'))
    const line = oneLine(text)
    const run = chain.then(async () => {
      await clearDialog()
      await tmux('send-keys', '-t', opts.target, '-l', '--', `${INJECT_TYPED_LINE} `)
      await pause(pauseMs)
      for (const piece of typeChunks(line)) await tmux('send-keys', '-t', opts.target, '-l', '--', typed(piece))
      await pause(pauseMs)
      if (await dialogUp()) throw new PaneDialogOpen('it opened while the message was typed')
      await tmux('send-keys', '-t', opts.target, 'Enter')
      for (let retry = 0; retry < 2; retry++) {
        await pause(verifyMs)
        const { stdout } = await tmux('capture-pane', '-e', '-p', '-t', opts.target)
        if (!composerHoldsInjection(stdout)) return
        await tmux('send-keys', '-t', opts.target, 'Enter')
      }
    })
    chain = run.catch(() => {})
    return run
  }
}
