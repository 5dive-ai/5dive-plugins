#!/usr/bin/env -S bun
// DIVE-12045 — one rule of the mod guard, for a customer's server: a command that prints
// a saved key is refused. Same engine and same policy text as our own guard
// (../../hooks/codex-guard.ts, ../../policy/guard.json), every other policy left out.
//
// A plain PreToolUse COMMAND hook for Claude and Codex alike: both send
// {tool_name, tool_input, cwd} and both read exit 2 + stderr as a refusal. So this needs
// neither the mod plugin on the seat nor Claude Code's function hooks.
//
// Started by key-guard.sh, never directly: that file is what keeps a failure here from
// stopping an agent.

import { homedir } from 'node:os'
import { join } from 'node:path'
import { run } from '../../hooks/codex-guard'

export const ONLY = 'secret-file-print'

export const judge = (raw: string, env: Record<string, string | undefined>, log?: string) =>
  run(raw, env, { only: ONLY, log: log ?? join(env.HOME || homedir(), '.5dive', 'key-guard.log') })

if (import.meta.main) {
  let raw = ''
  try { raw = await Bun.stdin.text() } catch {}
  const r = judge(raw, process.env)
  if (r.err) process.stderr.write(r.err + '\n')
  process.exit(r.code)
}
