#!/usr/bin/env -S bun
// DIVE-9646 — the mod tool-call GUARD on a Codex seat.
//
// On a Claude seat the guard is an in-process function hook (`tool.call` in
// register.ts). Codex has no function hooks; it has COMMAND hooks, and its
// PreToolUse can refuse a call (measured on codex-cli 0.153.3: input
// {hook_event_name, tool_name, tool_input, tool_use_id, ...}; a refusal is exit 2
// with the reason on stderr, or `permissionDecision: "deny"` with a non-empty
// reason — `ask` and `allow` are rejected as unsupported). So this file is the
// same rules (guard.ts + policy/guard.json, untouched) behind a command hook.
//
// Wired by 5dive-agent-start from this plugin's manifest, `fivedive.codex_hooks`:
//   [[hooks.PreToolUse]]
//   [[hooks.PreToolUse.hooks]]
//   type = "command"
//   command = "bun <plugin dir>/hooks/codex-guard.ts"
// No matcher is written, so every call arrives here and is filtered below.
//
// WHAT DIFFERS FROM THE CLAUDE PATH, and only this:
//   - Codex's tool names and shapes are read as the policies' own: a shell call as
//     Bash {command}; apply_patch as one Write {file_path, content} per file, the
//     content being the lines the patch ADDS; Codex "code mode", where every call
//     rides one custom tool `exec` whose input is a JS script, as the commands and
//     patches that script would run. (Reading taken from the teams plugin's
//     hooks/codex-role-guard.ts, DIVE-8464 — copied, not imported: plugins install
//     one by one, and this one must not need teams on the box.)
//   - The seat's settings are the hook's ENVIRONMENT (a Codex seat has no
//     settings.json `env` block): FIVEDIVE_MOD_GUARD=0 opts out, FIVEDIVE_MOD_GUARD_POLICY
//     names another document, and each policy's `unless_env` is read from it too.
//   - One process per call, so "say it once per session" is "say it once per
//     distinct line": a dropped policy or a failed load is appended to
//     ~/.5dive/mod-guard-codex.log only when it differs from that file's last line.
//
// FAIL OPEN, as guard.ts's header says: any error here lets the call run.

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { compile, evaluate, filesWanted, type Compiled, type Verdict } from './guard'

export const SHELL_TOOLS = new Set(['Bash', 'shell', 'local_shell', 'exec_command', 'container.exec', 'unified_exec'])

type Call = { tool: string; input: Record<string, unknown> }

const PATCH_HEAD = /^\*\*\* (Add|Update|Delete) File: (.+)$/
const MOVE_TO = /^\*\*\* Move to: (.+)$/

/** A Codex patch as one Write per file it touches; content = the lines it adds. */
export function patchCalls(patch: string): Call[] {
  const out: Call[] = []
  let cur: { path: string; lines: string[] } | null = null
  const flush = () => { if (cur) out.push({ tool: 'Write', input: { file_path: cur.path, content: cur.lines.join('\n') } }) }
  for (const line of patch.split('\n')) {
    const h = PATCH_HEAD.exec(line)
    if (h) { flush(); cur = { path: h[2]!.trim(), lines: [] }; continue }
    if (!cur) continue
    const mv = MOVE_TO.exec(line)
    if (mv) { flush(); cur = { path: mv[1]!.trim(), lines: [] }; continue }
    if (line.startsWith('+')) cur.lines.push(line.slice(1))
  }
  flush()
  return out
}

const LIT = '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|`(?:[^`\\\\]|\\\\.)*`'

function unquote(q: string): string {
  const body = q.slice(1, -1)
  if (q[0] === '"') { try { return JSON.parse(q) } catch { return body } }
  return body.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\(.)/g, '$1')
}

// The commands a code-mode script would run (from teams' codex-role-guard.ts,
// DIVE-8464): every `cmd:`/`command:` string literal, each its own command; a
// script that calls a shell but whose command cannot be read is returned whole,
// because unread is not safe.
export function scriptCommands(script: string): string[] {
  const out: string[] = []
  const re = new RegExp(`\\b(?:cmd|command)\\s*:\\s*(${LIT}|\\[(?:\\s*(?:${LIT})\\s*,?)*\\])`, 'g')
  for (const m of script.matchAll(re)) {
    const v = m[1]!
    out.push(v.startsWith('[') ? [...v.matchAll(new RegExp(LIT, 'g'))].map((x) => unquote(x[0])).join(' ') : unquote(v))
  }
  if (!out.length && /exec_command|\bshell\b|spawn|execSync|child_process/.test(script)) out.push(script)
  return out
}

/** Patches inside a code-mode script: any string literal that holds one. */
export function scriptPatches(script: string): string[] {
  const out: string[] = []
  for (const m of script.matchAll(new RegExp(LIT, 'g'))) {
    if (m[0].includes('*** Begin Patch') || /\*\*\* (?:Add|Update|Delete) File: /.test(m[0])) out.push(unquote(m[0]))
  }
  return out
}

/** Codex's tool call as the calls the policies are written against. */
export function asGuardCalls(tool: string, input: unknown): Call[] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (SHELL_TOOLS.has(tool)) {
    const c = Array.isArray(i.command) ? i.command.map(String).join(' ') : String(i.command ?? i.cmd ?? '')
    return [{ tool: 'Bash', input: { command: c } }]
  }
  if (tool === 'apply_patch') {
    const patch = typeof input === 'string' ? input : String(i.input ?? i.patch ?? i.command ?? '')
    return patchCalls(patch)
  }
  const script = typeof input === 'string' ? input : [i.input, i.code, i.script].find((v) => typeof v === 'string')
  if (typeof script === 'string' && (tool === 'exec' || typeof input === 'string')) {
    const out: Call[] = scriptCommands(script).map((command) => ({ tool: 'Bash', input: { command } }))
    for (const p of scriptPatches(script)) out.push(...patchCalls(p))
    return out
  }
  // Anything else (an MCP tool, a Claude-named tool) is judged as itself.
  return [{ tool, input: i }]
}

/** Appends `line` to the seat's guard log unless it is already the last line there. */
export function logOnce(file: string, line: string): void {
  try {
    let last = ''
    try { last = readFileSync(file, 'utf8').trimEnd().split('\n').pop() ?? '' } catch {}
    if (last.endsWith(line)) return
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
  } catch {}
}

const FILE_CAP = 64 * 1024

/**
 * The first deny over every call this Codex call stands for, or null.
 * Pure but for the file reads a policy's `file_args` ask for (DIVE-7673).
 */
export function verdictFor(
  compiled: Compiled,
  tool: string,
  input: unknown,
  env: Record<string, unknown>,
  host: string,
  read: (f: string) => string = (f) => readFileSync(f, 'utf8'),
  cwd = '',
): Verdict {
  for (const c of asGuardCalls(tool, input)) {
    const files: Record<string, string> = {}
    for (const f of filesWanted(compiled, { tool: c.tool, input: c.input, host }, env)) {
      try { files[f] = String(read(f)).slice(0, FILE_CAP) } catch {}
    }
    const v = evaluate(compiled, { tool: c.tool, input: c.input, files, host, cwd }, env)
    if (v !== null) return v
  }
  return null
}

/**
 * Runs one hook call. Returns the exit code and what to write to stderr.
 * `only` (DIVE-12045, ../key-guard) judges by that one policy of the document this plugin
 * ships; FIVEDIVE_MOD_GUARD_POLICY names a document for the whole guard and is not read then.
 */
export function run(raw: string, env: Record<string, string | undefined>, opts: { policy?: string; host?: string; log?: string; only?: string } = {}): { code: 0 | 2; err: string } {
  const log = opts.log ?? join(env.HOME || homedir(), '.5dive', 'mod-guard-codex.log')
  try {
    const flag = String(env.FIVEDIVE_MOD_GUARD ?? '').trim().toLowerCase()
    if (flag === '0' || flag === 'off' || flag === 'false' || flag === 'no') return { code: 0, err: '' }
    const path = (opts.only === undefined ? env.FIVEDIVE_MOD_GUARD_POLICY : '') || opts.policy || join(import.meta.dir, '..', 'policy', 'guard.json')
    let compiled: Compiled
    try {
      compiled = compile(JSON.parse(readFileSync(path, 'utf8')), opts.only)
    } catch (err) {
      logOnce(log, `5dive mod guard off: could not load ${path}: ${String(err)}. Tool calls run unguarded on this seat.`)
      return { code: 0, err: '' }
    }
    if (compiled.drops.length > 0) {
      logOnce(log, `5dive mod guard: DROPPED ${compiled.drops.map((d) => `${d.policy} (${d.why})`).join('; ')} from ${path}. Those rules are NOT enforced on this seat.`)
    }
    if (compiled.policies.length === 0) return { code: 0, err: '' }
    let host = opts.host
    if (host === undefined) { try { host = readFileSync('/etc/hostname', 'utf8').trim() } catch { host = '' } }
    const p = raw.trim() ? JSON.parse(raw) : {}
    if (p.hook_event_name && p.hook_event_name !== 'PreToolUse') return { code: 0, err: '' }
    const v = verdictFor(compiled, String(p.tool_name ?? ''), p.tool_input, env as Record<string, unknown>, host ?? "", undefined, String(p.tool_input?.workdir ?? p.cwd ?? ''))
    return v === null ? { code: 0, err: '' } : { code: 2, err: v.reason }
  } catch (err) {
    logOnce(log, `5dive mod guard: evaluation failed, call allowed: ${String(err)}`)
    return { code: 0, err: '' }
  }
}

if (import.meta.main) {
  let raw = ''
  try { raw = await Bun.stdin.text() } catch {}
  const r = run(raw, process.env)
  if (r.err) process.stderr.write(r.err + '\n')
  process.exit(r.code)
}
