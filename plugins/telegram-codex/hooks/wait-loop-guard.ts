#!/usr/bin/env bun
// DIVE-10452 (port of the Claude plugin's DIVE-9613 guard): Codex PreToolUse
// hook that refuses a FOREGROUND wait loop on a seat paired to a human.
//
// A message that reaches a Codex seat mid-turn is steered into the turn, but the
// model reads it only when the running command returns. A 10-minute
// `for …; sleep 15; done` keeps the owner unheard for 10 minutes. What counts as
// a wait is decided in wait-loop.ts, a byte copy of the Claude plugin's
// hooks/lib/wait-loop.ts (plugins install one by one, so it is copied, not
// imported; a test pins the two equal). Only the refusal text is Codex's own:
// Codex has no run_in_background.
//
// Wired by 5dive-agent-start from `.codex-plugin/plugin.json`
// (`fivedive.codex_hooks`) on dispatcher seats. No matcher is written, so every
// call arrives here: only shell calls are read. An unpaired seat is never
// touched, and any failure allows the call: this hook must never break a seat's
// shell.
//
// DIVE-11508: a call asking for a timeout over 120 s is refused too, wait or not.
// Codex 0.153.3 hands its hook only `{ command }`, no timeout, so on that version
// the rule has nothing to read and stays silent; it applies once a payload
// carries `timeout_ms` or `timeout`.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { classifyWait, FOREGROUND_LIMIT_MS, longForeground, WAIT_LIMIT_S, type WaitVerdict } from './wait-loop'

export const SHELL_TOOLS = new Set(['Bash', 'shell', 'local_shell', 'exec_command', 'container.exec', 'unified_exec'])

export function codexWaitRefusal(v: Extract<WaitVerdict, { wait: true }>): string {
  const len = Number.isFinite(v.seconds) ? `up to ${Math.round(v.seconds / 60) || 1} min` : 'with no end'
  return [
    `Refused: this command is a wait (${v.why}, ${len}). While it runs you cannot read your owner's Telegram messages: they reach you only when the command returns.`,
    `End your turn instead: the task, grade or CI result wakes you. Or bound the wait to ${WAIT_LIMIT_S} s or less (\`timeout ${WAIT_LIMIT_S} …\`).`,
  ].join('\n\n')
}

export function codexLongRefusal(timeoutMs: number): string {
  return [
    `Refused: this command asks for a ${Math.round(timeoutMs / 1000)} s timeout. While it runs you cannot read your owner's Telegram messages: they reach you only when the command returns.`,
    `Ask for ${FOREGROUND_LIMIT_MS} ms or less, or start it detached with its output in a file and read the file later.`,
  ].join('\n\n')
}

/** The shell command a Codex PreToolUse payload carries, or '' when it is not a shell call. */
export function shellCommand(payload: any): { command: string; timeoutMs?: number } {
  if (!payload || !SHELL_TOOLS.has(String(payload.tool_name ?? ''))) return { command: '' }
  const input = payload.tool_input ?? {}
  const raw = input.command ?? input.cmd
  const command = Array.isArray(raw) ? raw.map(String).join(' ') : typeof raw === 'string' ? raw : ''
  const t = input.timeout_ms ?? input.timeout
  return { command, ...(typeof t === 'number' && t > 0 ? { timeoutMs: t } : {}) }
}

export function paired(stateDir: string): boolean {
  try {
    const a = JSON.parse(readFileSync(join(stateDir, 'access.json'), 'utf8'))
    return Array.isArray(a?.allowFrom) && a.allowFrom.length > 0
  } catch { return false }
}

/** The hook's whole decision: the deny envelope to print, or null to allow. */
export function decide(raw: string, stateDir: string): object | null {
  let payload: any
  try { payload = JSON.parse(raw) } catch { return null }
  const { command, timeoutMs } = shellCommand(payload)
  if (!command || !paired(stateDir)) return null
  const v = classifyWait(command, timeoutMs)
  const reason = v.wait ? codexWaitRefusal(v)
    : timeoutMs !== undefined && longForeground(timeoutMs) ? codexLongRefusal(timeoutMs) : null
  if (!reason) return null
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }
}

if (import.meta.main) {
  try {
    const out = decide(readFileSync(0, 'utf8'),
      process.env.TELEGRAM_STATE_DIR ?? join(homedir(), '.codex', 'channels', 'telegram'))
    if (out) process.stdout.write(JSON.stringify(out))
  } catch {
    // allow
  }
  process.exit(0)
}
