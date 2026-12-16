#!/usr/bin/env bun
// DIVE-10800: PreToolUse. Claude's Telegram bridge edits its ack with the step
// a turn is on ("⏳ Running the unit tests", DIVE-5419) and Codex's keeps one
// sticky "⏳ Working on it · <step> · 40s" message (DIVE-5504); this bridge
// only showed "typing…". This hook writes the step label, from the same
// leak-filtered labelFor (a copy of telegram's), into this plugin's state dir;
// the server puts it on its working message (livestatus.ts). No network here,
// so a tool call is never slowed by it. A Claude-shaped payload (tool_name) and
// an Antigravity one (toolCall) are both read (hooks/agy-tools.ts).

import { mkdirSync, renameSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { labelFor } from './lib/status-label'
import { fromAgyPayload } from './agy-tools'

const TELEGRAM_TOOL_PREFIX = 'mcp__plugin_telegram_telegram__'

function allow(): never {
  // An empty PreToolUse answer already allows the call; say it outright.
  process.stdout.write(JSON.stringify({ decision: 'allow' }))
  process.exit(0)
}

let raw: unknown = {}
try {
  const text = await Bun.stdin.text()
  raw = text.trim() ? JSON.parse(text) : {}
} catch {}

const call = fromAgyPayload(raw, server => server === 'telegram' ? TELEGRAM_TOOL_PREFIX : `mcp__${server}__`)
const label = labelFor(call.tool_name, call.tool_input, TELEGRAM_TOOL_PREFIX)
if (label) {
  try {
    const dir = process.env.TELEGRAM_STATE_DIR
      ?? join(process.env.ANTIGRAVITY_HOME ?? process.env.GEMINI_HOME ?? join(homedir(), '.gemini'), 'channels', 'telegram')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const file = join(dir, 'status-label.json')
    const tmp = `${file}.tmp.${process.pid}`
    writeFileSync(tmp, JSON.stringify({ at: Date.now(), label }), { mode: 0o600 })
    renameSync(tmp, file)
  } catch {
    // cosmetic: a lost label just shows the previous one
  }
}
allow()
