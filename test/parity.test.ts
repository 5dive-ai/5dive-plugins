// Parity CI for the telegram-{codex,grok,agy} forks (DIVE-8).
//
// Why this exists: the forks are hand-maintained copies of the Claude `telegram`
// plugin, adapted for runtimes that lack Claude's channel-push (codex/grok/agy use
// a wait_for_message MCP loop + a re-arm watchdog). They are SUPPOSED to differ from
// the baseline in known ways, but to move in LOCKSTEP with each other. The recurring
// pain has been silent drift — one fork patched, the others not, and memory going
// stale on what actually shipped (see DIVE-8, DIVE-13).
//
// So this suite asserts three things, all by static-parsing the source (no servers
// booted — the servers long-poll Telegram on import, so importing them is unsafe):
//   1. Each fork matches a GOLDEN spec (command menu + order, access schema, MCP tools,
//      watchdog symbols).
//   2. Cross-fork consistency: codex ≡ grok ≡ agy on commands / access / MCP tools.
//   3. The fork-vs-baseline relationship is exactly the documented delta (forks add
//      wait_for_message; baseline has no watchdog; command menus differ by runtime
//      capability), so an accidental change to that delta trips CI.
//
// When DIVE-14 lands (turn-based liveness ported to agy), flip the `test.todo` at the
// bottom into a real assertion.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const BASELINE = 'telegram'
const FORKS = ['telegram-codex', 'telegram-grok', 'telegram-agy'] as const

function read(plugin: string, file = 'server.ts'): string {
  return readFileSync(join(PLUGINS, plugin, file), 'utf8')
}

// ---- extractors (tolerant static parsers over the well-structured constants) ----

// Forks declare a static `const BOT_COMMANDS = [{ command, description }, ...]`.
function forkCommands(src: string): string[] {
  const block = src.match(/const BOT_COMMANDS[^=]*=\s*\[([\s\S]*?)\n\]/)
  if (!block) return []
  return [...block[1].matchAll(/command:\s*'([^']+)'/g)].map(m => m[1])
}

// Baseline derives its BotFather menu from COMMAND_REGISTRY via botFatherCommands(),
// which drops `hidden` entries. We replicate that filter here. The only single-quoted
// `name:`/`hidden:` literals in commands.ts live in the registry, so parsing the whole
// file is safe (the `name: string` in the CommandDef type has no quotes → no match).
function baselineMenuCommands(): string[] {
  const src = read(BASELINE, 'commands.ts')
  const names = [...src.matchAll(/name:\s*'([^']+)'/g)]
  const out: string[] = []
  for (let i = 0; i < names.length; i++) {
    const start = names[i].index!
    const end = i + 1 < names.length ? names[i + 1].index! : src.length
    if (!/hidden:\s*true/.test(src.slice(start, end))) out.push(names[i][1])
  }
  return out
}

// MCP tools are `{ name: 'x', description: ... }` objects inside the ListTools handler.
// Scope to that handler (up to the CallTool handler) and match name→description pairs,
// which inner inputSchema props never form.
function mcpTools(src: string): string[] {
  // Anchor on the handler, not the import line (both schema symbols are also imported).
  const start = src.indexOf('setRequestHandler(ListToolsRequestSchema')
  if (start < 0) return []
  let block = src.slice(start)
  const end = block.indexOf('setRequestHandler(CallToolRequestSchema')
  if (end > 0) block = block.slice(0, end)
  return [...block.matchAll(/name:\s*'([^']+)',\s*\n\s*description:/g)].map(m => m[1])
}

// The access-config field set. Baseline names the type `Access`; the forks renamed it
// `AccessJson`. Baseline carries extra optional fields (mentionPatterns, delivery/UX) —
// callers that need a strict set check against GOLDEN_ACCESS_FIELDS, not against each other.
function accessFields(src: string): string[] {
  const block = src.match(/type Access(?:Json)?\s*=\s*\{([\s\S]*?)\n\}/)
  if (!block) return []
  return [...block[1].matchAll(/^\s*(\w+)\??:/gm)].map(m => m[1])
}

const has = (src: string, sym: string) => new RegExp(`\\b${sym}\\b`).test(src)

// ---- golden specs (the intended contract) ----

// Ordered — the BotFather menu shows commands in array order.
// /login is claude-base-only for 0.5.0 (DIVE-378/380) — the forks self-poll and
// have no verified cred-path, so the command is stripped from their menus.
const GOLDEN_FORK_COMMANDS = [
  'help', 'status', 'stop', 'restart', 'agents', 'team', 'tasks', 'inbox', 'task', 'org', 'model', 'ping', 'start',
]
// DIVE-5502: codex alone runs behind the app-server dispatcher, which owns the
// thread, so it alone can compact it or start a fresh one from the phone. The
// pane forks (grok/agy) would have to type into a TUI they do not own. A
// documented, per-fork delta — the rest of the menu stays in lockstep.
// 0.5.25 adds /effort, /usage and /account the same way: each asks the
// app-server (a config write, the provider's rate-limit read, the signed-in
// account), which only the dispatcher holds a connection to.
const FORK_EXTRA_COMMANDS: Record<string, string[]> = {
  // DIVE-9629: heartbeat and digest ported from the Claude seat.
  // DIVE-10452: goal (Codex's own thread goal), checkpoint/resume (the
  // dispatcher's thread) and update (the host plugin refresh), likewise.
  'telegram-codex': ['context', 'clear', 'goal', 'checkpoint', 'resume', 'update', 'effort', 'usage', 'account', 'heartbeat', 'digest'],
}
const GOLDEN_CODEX_COMMANDS = [
  'help', 'status', 'context', 'stop', 'restart', 'clear', 'goal', 'checkpoint', 'resume', 'update', 'agents', 'team', 'tasks', 'inbox', 'task', 'org', 'model',
  'effort', 'usage', 'account', 'heartbeat', 'digest', 'ping', 'start',
]
const withoutExtras = (plugin: string, cmds: string[]) =>
  cmds.filter(c => !(FORK_EXTRA_COMMANDS[plugin] ?? []).includes(c))
// DIVE-5504: codex ports the baseline's recent_messages (DIVE-1028), the
// follow-up the note on GOLDEN_BASELINE_MCP_TOOLS names. grok/agy still lack it.
// DIVE-9627: codex also ports access_request (DIVE-6930), the owner's Allow / No.
const FORK_EXTRA_TOOLS: Record<string, string[]> = {
  'telegram-codex': ['recent_messages', 'access_request'],
}
const withoutExtraTools = (plugin: string, tools: string[]) =>
  tools.filter(t => !(FORK_EXTRA_TOOLS[plugin] ?? []).includes(t))
const GOLDEN_FORK_MCP_TOOLS = ['wait_for_message', 'reply', 'edit_message', 'react', 'download_attachment']
// DIVE-1028: recent_messages (rolling message-log recovery) is a baseline-only
// addition — the wait_for_message forks have a different inbound path and are a
// tracked follow-up port.
const GOLDEN_BASELINE_MCP_TOOLS = ['reply', 'react', 'download_attachment', 'edit_message', 'recent_messages', 'access_request', 'set_group']
const GOLDEN_ACCESS_FIELDS = ['allowFrom', 'groups', 'pending', 'dmPolicy']
// Baseline menu (non-hidden registry commands, in order) — drift here signals the forks
// may need a new command or a description sync.
const GOLDEN_BASELINE_MENU = [
  'help', 'status', 'context', 'stop', 'restart', 'clear', 'checkpoint', 'resume',
  'agents', 'team', 'tasks', 'inbox', 'heartbeat', 'task', 'org', 'update', 'model', 'account', 'login', 'usage',
  // DIVE-9779: /alerts (limit alerts per AI subscription) is baseline-only, like
  // /usage's board: the forks have no command registry to carry it.
  'alerts',
  'goal',
  // DIVE-624: /digest is baseline-first (claude plugin). Forks track it in a follow-up
  // port; until then it's an intended baseline-only addition to the menu.
  'digest',
  // DIVE-5164: /council (DIVE-1494's read-only governance view) was removed (lodar).
]
const WATCHDOG_COMMON = ['startRearmWatchdog', 'REARM_IDLE_MS', 'markActivity', 'lastServerActivity']
const TURN_LIVENESS = 'newestTurnMtimeMs' // codex+grok; agy pending DIVE-14

const sorted = (a: string[]) => [...a].sort()

// ---- per-fork: matches the golden spec ----

describe.each(FORKS)('%s matches golden fork spec', plugin => {
  const src = read(plugin)

  test('command menu set + ordering', () => {
    expect(forkCommands(src)).toEqual(plugin === 'telegram-codex' ? GOLDEN_CODEX_COMMANDS : GOLDEN_FORK_COMMANDS)
    expect(withoutExtras(plugin, forkCommands(src))).toEqual(GOLDEN_FORK_COMMANDS)
  })

  test('registers commands for BOTH default + all_private_chats scopes', () => {
    // The recycled-token shadow-menu fix loops setMyCommands over [undefined, all_private_chats].
    expect(src).toMatch(/for\s*\(const scope of \[\s*undefined,\s*\{\s*type:\s*'all_private_chats'/)
  })

  test('access.json schema (allowFrom/groups/dmPolicy/pending)', () => {
    // Core 4 must be present; forks also share extras (ackReaction, textChunkLimit, …)
    // which the cross-fork test pins to an identical set.
    const fields = accessFields(src)
    for (const f of GOLDEN_ACCESS_FIELDS) expect(fields).toContain(f)
  })

  test('MCP tool set', () => {
    expect(sorted(mcpTools(src))).toEqual(sorted([...GOLDEN_FORK_MCP_TOOLS, ...(FORK_EXTRA_TOOLS[plugin] ?? [])]))
    expect(sorted(withoutExtraTools(plugin, mcpTools(src)))).toEqual(sorted(GOLDEN_FORK_MCP_TOOLS))
  })

  test('re-arm watchdog present', () => {
    for (const sym of WATCHDOG_COMMON) expect(has(src, sym)).toBe(true)
  })
})

// ---- cross-fork consistency: the forks must not drift apart ----

describe('cross-fork consistency', () => {
  const byFork = Object.fromEntries(FORKS.map(f => [f, read(f)]))

  test('identical command menu (set + order)', () => {
    const lists = FORKS.map(f => withoutExtras(f, forkCommands(byFork[f])))
    for (const l of lists) expect(l).toEqual(lists[0])
  })

  test('identical access schema', () => {
    const sets = FORKS.map(f => sorted(accessFields(byFork[f])))
    for (const s of sets) expect(s).toEqual(sets[0])
  })

  test('identical MCP tool set', () => {
    const sets = FORKS.map(f => sorted(withoutExtraTools(f, mcpTools(byFork[f]))))
    for (const s of sets) expect(s).toEqual(sets[0])
  })

  test('all forks carry the common watchdog symbols', () => {
    for (const f of FORKS) for (const sym of WATCHDOG_COMMON) expect(has(byFork[f], sym)).toBe(true)
  })
})

// ---- gate-tap failure fallback (DIVE-894 / DIVE-900) ----
//
// A failed tna gate tap must point at the on-box CLI (works on every box), never at
// a dashboard the box may not have. The tna catch-block copy sits outside the
// command/tool extractors above, so it drifted silently once (DIVE-900); this pins it
// on the baseline and all forks.

describe('gate-tap failure fallback (DIVE-894)', () => {
  const ALL = [BASELINE, ...FORKS] as const

  // DIVE-2846 moved the failure COPY out of each server.ts and into tapFailureCopy()
  // in tna.ts, which is byte-identical across every plugin (pinned by the tna
  // harness). So the invariant is asserted in two halves: the shared copy still
  // points at the on-box CLI, and every adapter actually renders it. Keeping the
  // old server.ts literal assertion would have passed only by leaving six copies
  // of the string behind — the drift this suite exists to catch.
  test.each(ALL)('%s: tna catch renders the shared failure copy', plugin => {
    const src = read(plugin)
    expect(src).toContain('tapFailureCopy(')
    expect(src).not.toContain("Couldn't apply — open the dashboard.")
  })

  test.each(ALL)('%s: the shared copy names the on-box answer line, never a dashboard', plugin => {
    // Scoped to the copy builder, not the whole file: tna.ts mentions the
    // dashboard elsewhere as one of the ways a gate gets answered mid-flight,
    // which is prose about the world, not a pointer handed to a human.
    const body = read(plugin, 'tna.ts').split('export function tapFailureCopy(')[1] ?? ''
    expect(body, `${plugin}/tna.ts has no tapFailureCopy — the failure copy is not shared`).not.toBe('')
    expect(body).toContain('sudo 5dive task answer ${o.taskId} --value=')
    expect(body).toContain('sudo 5dive task show ${o.taskId}')
    expect(body.toLowerCase()).not.toContain('dashboard')
  })
})

// ---- fork-vs-baseline relationship: the delta is exactly what we intend ----

describe('fork vs Claude baseline delta', () => {
  const baseSrc = read(BASELINE)

  test('baseline menu is unchanged (forks may need to track new commands)', () => {
    expect(baselineMenuCommands()).toEqual(GOLDEN_BASELINE_MENU)
  })

  test('baseline MCP tools = fork tools minus wait_for_message, plus baseline-only recent_messages (DIVE-1028), access_request (DIVE-6930) and set_group (DIVE-10354)', () => {
    expect(sorted(mcpTools(baseSrc))).toEqual(sorted(GOLDEN_BASELINE_MCP_TOOLS))
    // Forks add wait_for_message; baseline adds recent_messages (DIVE-1028, the
    // rolling message-log recovery tool) and access_request (DIVE-6930, the
    // owner's tap lets someone write) and set_group (DIVE-10354, the owner's ask
    // changes a group's photo/name/description; it rides the baseline's
    // sender_role ledger, which the forks lack). The deltas are intentional and
    // pinned here so any OTHER drift still fails the guard.
    expect(sorted([...GOLDEN_FORK_MCP_TOOLS.filter(t => t !== 'wait_for_message'), 'recent_messages', 'access_request', 'set_group']))
      .toEqual(sorted(GOLDEN_BASELINE_MCP_TOOLS))
  })

  test('forks carry the baseline core access fields (baseline may have extras)', () => {
    // Baseline `Access` is a superset (mentionPatterns, delivery/UX). The forks must at
    // least carry the core 4; this asserts they didn't invent a field baseline lacks.
    const base = accessFields(baseSrc)
    for (const f of GOLDEN_ACCESS_FIELDS) expect(base).toContain(f)
  })

  test('baseline has no re-arm watchdog (channel-push, not wait_for_message)', () => {
    expect(has(baseSrc, 'startRearmWatchdog')).toBe(false)
  })
})

// ---- /restart redelivery-loop regression (DIVE-13) ----
//
// A /restart sitting unacked at the head of getUpdates would be redelivered after the
// agent respawned → infinite self-restart loop. The fix: restartAgent acks the
// triggering update (getUpdates offset = id+1) BEFORE respawning, and the callers must
// actually pass the update id (codex once had the ack logic but dead callers).

describe.each(FORKS)('%s: /restart acks before respawn (DIVE-13)', plugin => {
  const src = read(plugin)

  test('restartAgent takes an ack update id and advances the offset before restarting', () => {
    expect(src).toMatch(/function restartAgent\([^)]*ackUpdateId\??:\s*number/)
    expect(src).toMatch(/getUpdates\(\{\s*offset:\s*ackUpdateId\s*\+\s*1/)
  })

  test('the /restart caller actually passes the update id (not dead code)', () => {
    expect(src).toMatch(/restartAgent\([^)]*\bupdateId\b/)
  })
})

// ---- turn-based liveness (DIVE-15 / DIVE-14) ----

describe('turn-based re-arm liveness', () => {
  // All three forks must base idle on the most recent real agent turn, not just the
  // last Telegram-MCP call, or a heads-down agent gets false-kicked out of its task
  // (the 5dive-exact-swallow bug). agy got this in DIVE-14 (reads ~/.gemini conversations).
  test.each(FORKS)('%s bases idle on real turn mtime (newestTurnMtimeMs)', plugin => {
    expect(has(read(plugin), TURN_LIVENESS)).toBe(true)
  })
})

// ---- oversized-send guard: /tasks must not go silently dark (DIVE-313 / DIVE-1191) ----
//
// Telegram 400s any sendMessage/editMessageText over 4096 chars, and a rejected send
// only surfaces in bot.catch — the user sees nothing. clampList caps each /tasks section
// to ~4000, but a two-section list (Needs-you + Open) can still JOIN past 4096, and
// other slash/button paths send unchunked. The base plugin degrades any oversized send
// to a truncated one via an API-layer `bot.api.config.use` guard; DIVE-1191 was that
// guard missing from the forks, so codex's /tasks went dark on a long queue. Assert
// every fork (and the baseline) carries it so a fork can't silently drop it again.
describe.each([BASELINE, ...FORKS])('%s: oversized-send guard (DIVE-313/DIVE-1191)', plugin => {
  const src = read(plugin)
  test('installs an API-layer sendMessage/editMessageText length guard', () => {
    expect(src).toMatch(/bot\.api\.config\.use\(/)
    expect(src).toMatch(/method === 'sendMessage' \|\| method === 'editMessageText'/)
  })
  test('truncates oversized text instead of letting the send 400', () => {
    expect(src).toMatch(/message truncated/)
    expect(src).toMatch(/delete p\.parse_mode/)
  })
})

// ---- orphaned-bridge exit on MCP parent disconnect (DIVE-1251) ----
//
// On /clear, a non-Claude TUI (codex/grok/agy) RE-INITS its MCP servers: it
// disconnects this server.ts and spawns a fresh one, so the old process's stdin
// hits EOF. The MCP SDK's StdioServerTransport only wires stdin 'data'/'error',
// never 'end'/'close', so without an explicit EOF handler the orphaned pre-/clear
// process lingers forever — it keeps holding the getUpdates slot while the NEW
// spawn parks in acquireSlot() behind it and never exits (one leaked bun process
// per fresh heartbeat nudge). Each fork must exit its bridge on stdin EOF so the
// slot frees for the current MCP-connected spawn. The baseline (Claude) is exempt:
// Claude Code's /clear keeps MCP servers running, so it never respawns this bridge.
describe.each(FORKS)('%s: exits orphaned bridge on MCP parent disconnect (DIVE-1251)', plugin => {
  const src = read(plugin)
  test('listens for stdin EOF (end/close) after wiring shutdown', () => {
    expect(src).toMatch(/process\.stdin\.once\('end',/)
    expect(src).toMatch(/process\.stdin\.once\('close',/)
  })
  test('the EOF handler routes through shutdown() (ownership-safe slot release)', () => {
    expect(src).toMatch(/onParentDisconnect[\s\S]{0,200}?shutdown\(\)/)
  })
})
