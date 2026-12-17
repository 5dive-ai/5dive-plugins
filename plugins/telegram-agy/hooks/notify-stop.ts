#!/usr/bin/env bun
/**
 * Antigravity `Stop` hook — pings every allowFrom user via the Telegram bot
 * when Antigravity finishes a turn (returns control to the user).
 *
 * Wired by the plugin's hooks/hooks.json (Stop event). For a manual /
 * standalone install, drop into ~/.gemini/hooks/telegram-agy.json:
 *
 *   { "hooks": { "Stop": [ { "hooks": [
 *     { "type": "command", "command": "/abs/path/to/telegram-agy/hooks/notify-stop.ts" }
 *   ] } ] } }
 *
 * Reads token + recipients from the same state dir as server.ts:
 *   ~/.gemini/channels/telegram/{.env, access.json}  (honors ANTIGRAVITY_HOME)
 *
 * Override the ping text per session by setting AGY_NOTIFY_TEXT in env.
 * Skip the ping entirely with AGY_NOTIFY_DISABLED=1 (useful when the user
 * is already talking to the bot — the wait_for_message/reply loop already
 * tells them it's done, so the Stop ping would be duplicate).
 */

import { readFileSync, existsSync, writeFileSync, renameSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

const STATE_DIR = process.env.TELEGRAM_STATE_DIR
  ?? join(process.env.ANTIGRAVITY_HOME ?? process.env.GEMINI_HOME ?? join(homedir(), '.gemini'), 'channels', 'telegram')

// DIVE-10855: Antigravity's Stop hook fires when the agent yields to wait for
// a running background task (e.g. a shell command past WaitMsBeforeAsync),
// carrying `fullyIdle: false` on stdin. The turn is not finished yet — the
// background task will wake the agent to send its reply — so hold both the
// `turn-ended` stamp (keep "⏳ Working on it") and the "sent no answer" notice.
// A fatal stop (error / ERROR / USER_CANCELED) still closes the turn.
let payload: { fullyIdle?: unknown; terminationReason?: unknown; error?: unknown } = {}
try { payload = JSON.parse(readFileSync(0, 'utf8')) } catch {}
const stopFatal = (typeof payload.error === 'string' && payload.error.trim().length > 0)
  || payload.terminationReason === 'ERROR'
  || payload.terminationReason === 'USER_CANCELED'
if (payload.fullyIdle === false && !stopFatal) process.exit(0)

// DIVE-10800: the turn is over. The server closes its "⏳ Working on it"
// message on this stamp (livestatus.ts), whatever the ping below decides.
try {
  const f = join(STATE_DIR, 'turn-ended')
  writeFileSync(`${f}.tmp.${process.pid}`, `${Date.now()}\n`, { mode: 0o600 })
  renameSync(`${f}.tmp.${process.pid}`, f)
} catch {}

if (process.env.AGY_NOTIFY_DISABLED === '1') process.exit(0)
const LAST_REPLY_FILE = join(STATE_DIR, 'last-reply.stamp')
const LAST_INBOUND_FILE = join(STATE_DIR, 'last-inbound.stamp')

// Only ping when the just-finished turn left a real inbound unanswered.
// server.ts stamps last-inbound.stamp whenever wait_for_message hands the agent
// a real message, and last-reply.stamp whenever it replies. If the agent already
// replied to the latest inbound (lastReply >= lastInbound) the user saw the
// answer; if no inbound arrived at all, the turn was just an idle
// wait_for_message loop iteration (agy finishes one of those every few minutes).
// Either way a "turn complete" ping is noise — only the genuine "did work but
// didn't reply" case (lastInbound > lastReply) is worth a nudge.
let lastReply = 0
let lastInbound = 0
try { lastReply = Number(readFileSync(LAST_REPLY_FILE, 'utf8')) || 0 } catch {}
try { lastInbound = Number(readFileSync(LAST_INBOUND_FILE, 'utf8')) || 0 } catch {}
if (lastReply >= lastInbound) process.exit(0)

try {
  for (const line of readFileSync(join(STATE_DIR, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^(\w+)=(.*)$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]
  }
} catch {}

// DIVE-7559: local-only mode (/etc/5dive/local-only exists) means nothing may
// leave the office, so no Telegram notice. Absent = unchanged.
if (existsSync(process.env.FIVE_LOCAL_ONLY_FILE ?? '/etc/5dive/local-only')) process.exit(0)

const TOKEN = process.env.TELEGRAM_BOT_TOKEN
if (!TOKEN) process.exit(0)

let access: { allowFrom?: string[] } = {}
try {
  access = JSON.parse(readFileSync(join(STATE_DIR, 'access.json'), 'utf8'))
} catch { process.exit(0) }

const recipients = access.allowFrom ?? []
if (recipients.length === 0) process.exit(0)

// DIVE-10800: plain words. "turn complete" told the owner nothing they could
// act on; what happened is that the agent worked and sent no answer.
const text = process.env.AGY_NOTIFY_TEXT ?? 'Antigravity finished working on your message but sent no answer. Ask again if you still need one.'

await Promise.all(recipients.map(chat_id =>
  fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id, text }),
  }).catch(() => {})
))
