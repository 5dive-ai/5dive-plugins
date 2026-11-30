#!/usr/bin/env -S bun
// PreToolUse hook, matcher Bash (DIVE-9613): refuse a FOREGROUND wait loop on
// a seat paired to a human.
//
// Inbound Telegram messages reach the model only between tool calls, and no
// hook runs during one, so a 10-minute `for …; sleep 15; done` makes the seat
// deaf for 10 minutes (marketing, 2026-11-30: three of lodar's messages sat
// undelivered for 6+ min until main halted the seat). Claude Code refuses a
// bare `sleep N` but not a loop, so the commonest polling shape slipped by.
//
// What counts as a wait is decided in lib/wait-loop.ts. A background call
// (run_in_background: true) always passes, an unpaired seat is never touched,
// and a long command that is not a wait (a test run, a build) is never
// refused. Any failure here allows the call: this hook may only ever refuse a
// recognised wait, never break a seat's Bash.

import { readPayload } from './lib/payload'
import { loadAccess } from './lib/access'
import { emitDenyTool } from './lib/output'
import { classifyWait, waitRefusal } from './lib/wait-loop'

try {
  const payload = await readPayload<{ tool_name?: string; tool_input?: Record<string, unknown> }>()
  if (payload.tool_name !== 'Bash') process.exit(0)
  const input = payload.tool_input ?? {}
  if (input.run_in_background === true) process.exit(0)
  const access = loadAccess()
  if (!access.allowFrom || access.allowFrom.length === 0) process.exit(0)
  const command = typeof input.command === 'string' ? input.command : ''
  const timeout = typeof input.timeout === 'number' ? input.timeout : undefined
  const v = classifyWait(command, timeout)
  if (v.wait) emitDenyTool('Bash', waitRefusal(v))
} catch {
  // allow
}
process.exit(0)
