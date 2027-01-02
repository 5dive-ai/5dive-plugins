#!/usr/bin/env bun
/**
 * Dashboard channel for Claude Code (DIVE-841).
 *
 * Native-push MCP channel that connects an agent session to the 5dive web
 * dashboard's in-app chat (and, later, the mobile app — same protocol).
 *
 * Inbound (dashboard -> agent): the control plane POSTs to the box's shelld
 * /shell/inbox, which lands an atomic JSON drop (temp + rename, DIVE-343
 * contract) in ~/.claude/channels/dashboard/agent-inbox/. This server drains
 * that dir on boot, watches it live, and pushes each message into the session
 * via notifications/claude/channel — so a parked session wakes natively and a
 * message dropped while the plugin is down is delivered on next boot.
 *
 * Outbound (agent -> dashboard): the reply tool POSTs to the control-plane
 * messages API (POST /server/messages/event), authenticated by the box's
 * connectord token. No Telegram, no grammy — plain fetch.
 *
 * Origin-routing: this server is named "dashboard", so inbound arrives as
 * <channel source="dashboard" ...> and replies here can never leak onto the
 * telegram channel (and vice-versa) — one MCP server per channel name.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { readFileSync, mkdirSync, readdirSync, unlinkSync, watch, chmodSync, copyFileSync, openSync, closeSync, writeSync, statSync, existsSync, renameSync, writeFileSync } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { homedir, userInfo } from 'os'
import { dirname, join } from 'path'
import { randomUUID } from 'crypto'
import { installLifecycle, recordLifecycle } from './lifecycle.ts'
import { makeSeatGuard } from './seatguard.ts'
import { writeDispatcherInbox } from './dispatcher-inbox.ts'
import { API_BASE_FILE_DEFAULT, readApiBaseFile, resolveApiBase } from './apibase.ts'
import { DEFAULT_TIMINGS, startGrokDispatcher, tmuxPane } from './grokdispatch.ts'
import { AGY_DEFAULT_TIMINGS, startAgyDispatcher } from './agydispatch.ts'
import { OWNER_CHAT_RULE } from './ownerchatrule.ts'
import { makeConnectorMirror, telegramTarget } from './connectormirror.ts'
import { openclawTurn, openclawTurnTimeoutS, startOpenclawDispatcher } from './openclawdispatch.ts'
import { cliTurn, cliTurnTimeoutS, readerActive, startCliDispatcher } from './clidispatch.ts'
import { makeRouteProbe, makeSessionInjector, formatInjection, PaneDialogOpen } from './channelroute.ts'
import { makeOrgPolicyNotifier, orgPolicyText } from './orgpolicy.ts'
import { replyTool, voicePlan, voiceSkippedNote, voiceFailedOnce } from './voicereply.ts'
import { buttonsToQuestion, editMessageTool, editRelayOp, parseMessageId, reactRelayOp, reactTool } from './tools.ts'
import { VOICE_LABS_FILE_DEFAULT, appendVoiceTiming, makeVoiceClock, readVoiceLabs, splitFirstSentence, voiceTimingLine, type VoiceLab, type VoicePart } from './voicefast.ts'
import { audioSeconds, inboundAttachment, isAudioPath, isVoiceInbound, replyBody, voicesReply, webPlayable, withLengthName, type Probe, type Run } from './voicenote.ts'
import {
  loadPendingRetryState,
  nextPendingAttempt,
  observePendingOffer,
  savePendingRetryState,
 pendingDeliveryMeta } from './pending-redelivery.ts'
import { deliveredLive, liveKey, loadLiveDeliveries, recordLiveDelivery, saveLiveDeliveries } from './livedelivery.ts'
import { codexStatusOn, makeWorkStatus } from './workstatus.ts'
import { statusInLang } from './statuslang.ts'
import { textLang } from './hooks/lib/terms.ts'
import { askRelayOp, numberedText, parseLink, parseQuestion, type ChatLink } from './question.ts'
import { replyTooLong } from './replycap.ts'
import { CHAT_ONLY_AGENT_INSTRUCTIONS, chatOnlyAgentArgs, chatOnlyAgentMode, chatOnlyAgentReplyTool } from './chatonlyagent.ts'
import { REPLY_RETRY_BUDGET_MS, sendReplyWithRetry } from './replyretry.ts'
import { CHAT_FILE_MAX_BYTES, LONG_POLL_WAIT_S, hearJobs, hearText, isChatOnly, isOfficeChatBase, isOwnUpload, runLongPoll, writeFileAtomic, type Hear, type HearJob, type PollOutcome } from './chatonly.ts'
import { questionsDir, resolveAnswer, statusLabelPath, turnEndedPath, type ChatQuestion, type PendingQuestion } from './hooks/lib/dashboard-chat.ts'
import { limitSwitchText, runLimitSwitch, takeLimitOffer, type SwitchExec } from './hooks/lib/dashboard-chat.ts'
import { armSwitchResume, disarmSwitchResume } from './hooks/lib/limit-switch.ts'
import { E2E_ARGV_DEFAULT, E2E_DIR_DEFAULT, E2E_REFUSED_TEXT, E2E_UNKNOWN_TEXT, dropPlainCopies, makeChatE2E, makeE2EGate, parseEnvelope, rootBoxCall } from './chate2e.ts'

let PLUGIN_VERSION = '?'
try {
  PLUGIN_VERSION =
    JSON.parse(readFileSync(join(import.meta.dir, '.claude-plugin', 'plugin.json'), 'utf8')).version ?? '?'
} catch {}

const STATE_DIR = process.env.DASHBOARD_STATE_DIR ?? join(homedir(), '.claude', 'channels', 'dashboard')
// DIVE-7347: a Grok seat. Grok spawns this server from ~/.grok/config.toml, and
// it runs the Codex adapter shape with grokdispatch.ts as the dispatcher: the
// message is typed into Grok's pane, the answer read from its session file.
const RUNTIME = process.env.DASHBOARD_RUNTIME
  || process.argv.find(a => a.startsWith('--runtime='))?.slice('--runtime='.length) || ''
const GROK = RUNTIME === 'grok'
// DIVE-7349: a Hermes or OpenClaw seat. The seat's start script runs this
// server on its own (no MCP parent), in the same adapter shape, with a local
// spool as the dispatcher: on Hermes the 5dive channel plugin inside its
// gateway reads it (hermes/adapter.py), on OpenClaw openclawdispatch.ts does.
const HERMES = RUNTIME === 'hermes'
const OPENCLAW = RUNTIME === 'openclaw'
// DIVE-7351: an Antigravity seat. agy spawns this server from
// ~/.gemini/config/mcp_config.json and answers through the reply tool;
// agydispatch.ts types each message into agy's pane.
const AGY = RUNTIME === 'antigravity'
// DIVE-7348: a Pi or OpenCode seat. Like OpenClaw, the start script runs this
// server beside the seat, and clidispatch.ts answers each message with one
// headless `pi -p` / `opencode run` turn in the web chat's own session.
const PI = RUNTIME === 'pi'
const OPENCODE = RUNTIME === 'opencode'
const CLI_RUNTIME = PI || OPENCODE
// Grok may hand an MCP server a trimmed environment; the seat name comes from USER.
if ((GROK || HERMES || OPENCLAW || AGY || CLI_RUNTIME) && !process.env.USER) process.env.USER = userInfo().username
const DISPATCHER_ADAPTER = process.env.CODEX_DISPATCHER_ADAPTER === 'dashboard' || GROK || HERMES || OPENCLAW || AGY || CLI_RUNTIME
const DISPATCHER_STATE_DIR = process.env.CODEX_DISPATCHER_STATE_DIR
  ?? (GROK ? join(homedir(), '.grok', 'channels', 'dashboard-dispatcher')
    : AGY ? join(homedir(), '.gemini', 'channels', 'dashboard-dispatcher')
    : HERMES ? join(homedir(), '.hermes', 'channels', '5dive')
    : OPENCLAW ? join(homedir(), '.openclaw', 'channels', '5dive')
    : PI ? join(homedir(), '.pi', 'channels', '5dive')
    : OPENCODE ? join(homedir(), '.opencode', 'channels', '5dive')
    : join(homedir(), '.codex', 'channels', 'dispatcher'))
const DISPATCHER_INBOX_DIR = join(DISPATCHER_STATE_DIR, 'inbox')
const DISPATCHER_OUTBOX_DIR = join(DISPATCHER_STATE_DIR, 'outbox', 'dashboard')
const ENV_FILE = join(STATE_DIR, '.env')
const AGENT_INBOX_DIR = join(STATE_DIR, 'agent-inbox')
// DIVE-6714: notices this seat's own StopFailure hook (hooks/stopfailure-notify.ts)
// posts into the chat — "I've hit my usage limit…". A hook is a separate process
// with no credential, so it drops a file here and this server sends it as a
// reply, through the same authed path as the reply tool.
const NOTICE_OUTBOX_DIR = join(STATE_DIR, 'notice-outbox')
// DIVE-3574: the control plane drops a zero-byte marker here (via the box's
// shelld POST /shell/collect-now) to say "run your pending-collect now" instead
// of waiting out the 5-minute timer below. A SEPARATE dir from agent-inbox on
// purpose: a nudge carries no payload and must never be mistaken for a message
// drop-file, so the two ingesters can never read each other's files.
const COLLECT_NOW_DIR = join(STATE_DIR, 'collect-now')
// DIVE-3809: the drain's `draining`/`rerun` guard below is PER-PROCESS. Two
// plugin processes for the same agent (an overlapping restart, a stray
// supervisor respawn) each fetch the SAME pending rows and push every message
// into the session twice, because the ack lands only after the notifications
// are sent. This file is the cross-process arm of that guard: O_EXCL create
// wins the drain, everyone else skips this pass and picks it up on the next
// sweep. Refuted as the CAUSE of the loss DIVE-3806 observed (lifecycle.log
// showed exactly one live process across that window) — it is still a real
// race, and it is scope 3 of this row.
const DRAIN_LOCK = join(STATE_DIR, 'pending-drain.lock')
const PENDING_RETRY_FILE = join(STATE_DIR, 'pending-redelivery.json')
const LIVE_DELIVERY_FILE = join(STATE_DIR, 'delivered-live.json')
// DIVE-6549: how often the inbox is swept besides the watch. It was 15 s, and on
// exact-swallow (2026-10-19) all ten web-chat notes came in on the sweep and
// none on the watch: a median 4.2 s and up to 14 s before the session saw the
// message, in a chat where every second counts. A sweep is one readdir of a dir
// that is nearly always empty, so 1 s costs nothing.
const INBOX_SWEEP_MS = (() => {
  const raw = Number(process.env.DASHBOARD_INBOX_SWEEP_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 1_000
})()
// DIVE-6579: how often the dispatcher outbox is swept besides the watch. A
// coalesced or dropped fs.watch event leaves a Codex reply waiting for this
// sweep; the knob lets a test shorten it instead of racing the watch.
const DISPATCHER_SWEEP_MS = (() => {
  const raw = Number(process.env.DASHBOARD_DISPATCHER_SWEEP_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 15_000
})()
const PENDING_RETRY_BASE_MS = (() => {
  const raw = Number(process.env.DASHBOARD_REDELIVERY_BACKOFF_MS)
  return Number.isFinite(raw) && raw >= 0 ? raw : 5 * 60_000
})()
mkdirSync(AGENT_INBOX_DIR, { recursive: true, mode: 0o700 })
mkdirSync(COLLECT_NOW_DIR, { recursive: true, mode: 0o700 })
mkdirSync(NOTICE_OUTBOX_DIR, { recursive: true, mode: 0o700 })
if (DISPATCHER_ADAPTER) {
  mkdirSync(DISPATCHER_INBOX_DIR, { recursive: true, mode: 0o700 })
  mkdirSync(DISPATCHER_OUTBOX_DIR, { recursive: true, mode: 0o700 })
}

// Load ~/.claude/channels/dashboard/.env into process.env. Real env wins.
// Plugin-spawned servers don't get an env block — overrides live here
// (DASHBOARD_API_BASE for previews/tests, CONNECTORD_TOKEN off-box).
try {
  chmodSync(ENV_FILE, 0o600)
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^(\w+)=(.*)$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]
  }
} catch {}

// DIVE-7559: DASHBOARD_API_BASE > /etc/5dive/api-base > https://api.5dive.com (apibase.ts).
const API_BASE = resolveApiBase()
// Shared, claude-group-writable dir the box's file server can read back from
// (install/update.sh create it 2775 claude:claude). Reply attachments are
// copied here so the dashboard download always resolves.
const OUTBOX_DIR = process.env.DASHBOARD_OUTBOX ?? '/home/claude/chat-downloads'
// DIVE-12328: the app's Files opens on that folder. Agents said "saved in your Files" about a
// folder of their own, which the owner cannot find.
const OWNER_FILES_RULE = `The owner's Files (in the app: Your server › Files) opens on ${OUTBOX_DIR}. A file you attach to a reply is there by itself; save anything else they ask to keep there too. Never say a file is in their Files when it is anywhere else.`
// DIVE-6816: a chat-only self-hosted box (chatonly.ts). The marker is read on
// every use, so a box linked or unlinked while this runs follows it.
const CHAT_ONLY_MARKER = process.env.DASHBOARD_CHAT_ONLY_MARKER ?? '/etc/5dive/chat-only'
const UPLOADS_DIR = process.env.DASHBOARD_CHAT_UPLOADS ?? '/home/claude/chat-uploads'
const chatOnly = () => isChatOnly(CHAT_ONLY_MARKER)
// DIVE-7566: a local-only box's office chat (chatonly.ts isOfficeChatBase) holds
// the poll and the uploads the same way, so it gets the same long poll and file
// moves. Without this, each office message waited for the 5-minute timer and an
// office upload never reached the agent. Read on every use, like the marker.
const officeChat = () => isOfficeChatBase(readApiBaseFile(process.env.DASHBOARD_API_BASE_FILE || API_BASE_FILE_DEFAULT))
const selfHeld = () => chatOnly() || officeChat()
// DIVE-7098: the voice add-on's engine (5dive-transcribe); its presence is what
// this poll tells the API (`hear=1`), read on every poll so an add-on installed
// later is picked up. A relayed seat cannot say it: the root relay builds that
// URL, so its app keeps saying hands-free is not here yet.
const TRANSCRIBE = process.env.DASHBOARD_TRANSCRIBE ?? '/usr/local/bin/5dive-transcribe'
// DIVE-6876: an encrypted chat (chate2e.ts). DIVE-7443: voice mode works
// there too: the clip comes sealed, is opened and heard here, and the words go
// back sealed to the approved devices (hearSealedClip), never in the clear.
const E2E_DIR = process.env.DASHBOARD_CHAT_E2E_DIR ?? E2E_DIR_DEFAULT
// DIVE-7440: true/false, or throws when neither this seat nor root can tell
// (every caller fails closed then). The gate itself is built with the root verb below.
const e2eOn = (): Promise<boolean> => e2eGate()
const hearsHere = () => !RELAY && chatOnly() && existsSync(TRANSCRIBE)
const LONG_POLL_BACKOFF_MS = (() => {
  const raw = Number(process.env.DASHBOARD_LONGPOLL_BACKOFF_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 1_000
})()

// The box's connectord token authenticates outbound replies to the control
// plane. Standard location is /etc/5dive/connectord.env. Since DIVE-5690 it is
// root:claude-keys 640, readable by `claude` and admin seats only; a standard
// seat reaches the control plane through the root relay below (DIVE-5894).
// Env/.env override for tests.
//
// DIVE-3810: this file is REWRITTEN UNDER US while the agent runs — pairing a
// phone rotates the box token (shelld's /shell/rotate-token does the line
// surgery). A token read once at module scope therefore outlives the rotation
// that invalidates it, and from that instant the channel is deaf AND mute: all
// three calls below carry a dead credential. So `TOKEN` is mutable and gets
// re-read on rejection. shelld itself already treats it this way
// (`let TOKEN` + rotate-in-place); this plugin was the reader that did not.
const TOKEN_FILE = process.env.CONNECTORD_ENV_FILE ?? '/etc/5dive/connectord.env'
const BOX_API_FILE = process.env.BOX_API_ENV_FILE ?? join(dirname(TOKEN_FILE), 'box-api.env')
function loadConnectordToken(): string {
  // An explicit env override stays authoritative and is never reloaded: it is
  // set by a test or an off-box run, and nothing rotates it.
  //
  // RESIDUAL, stated rather than fixed: the ENV_FILE loader above copies
  // CONNECTORD_TOKEN out of ~/.claude/channels/dashboard/.env into process.env
  // BEFORE this runs, so a token that arrives that way is read here as an
  // override and is never reloaded — that seat is back in the DIVE-3810 bug
  // with no signal. No live box is affected today: pairing rotates the FILE,
  // and nothing in the provision or agent-create path writes CONNECTORD_TOKEN
  // into that .env at all (agent-create passes the dashboard channel an EMPTY
  // token on purpose, DIVE-841) — the box token is written once to
  // /etc/5dive/connectord.env by the installer and rotated there by shelld, so
  // this branch is only ever taken by a test or a deliberate off-box run.
  // Fixing it means deciding that the .env copy is rotatable too, which is a
  // different question from this one.
  if (process.env.BOX_API_TOKEN) return process.env.BOX_API_TOKEN
  if (process.env.CONNECTORD_TOKEN) return process.env.CONNECTORD_TOKEN
  // DIVE-11001: box-api.env, next to connectord.env, holds the box's key for the
  // API. connectord.env's key is read only while that file is absent or holds
  // none; one this seat cannot read leaves the token empty (the root relay below).
  let keyFileThere = false
  try { statSync(BOX_API_FILE); keyFileThere = true } catch {}
  if (keyFileThere) {
    try {
      for (const line of readFileSync(BOX_API_FILE, 'utf8').split('\n')) {
        const m = line.match(/^BOX_API_TOKEN=(.+)$/)
        if (m && m[1].trim()) return m[1].trim()
      }
    } catch { return '' }
  }
  try {
    for (const line of readFileSync(TOKEN_FILE, 'utf8').split('\n')) {
      const m = line.match(/^CONNECTORD_TOKEN=(.+)$/)
      if (m) return m[1].trim()
    }
  } catch {}
  return ''
}
let TOKEN = loadConnectordToken()

// --- DIVE-5894: a standard seat cannot read the token, so root makes the call --
//
// DIVE-5690 closed the token file to standard seats, and this server runs AS
// the seat. It exited 1 here on every standard seat from that nightly on:
// claude seats lost dashboard chat with no visible sign, and a Codex dispatcher
// died with its adapter. Handing this process the token would hand the seat
// the token, so the three control-plane calls cross the CLI's exact-path sudo
// rail instead (`5dive _dashboard_relay`, ops on stdin, seat from SUDO_UID).
// Root builds each body, names this seat as the agent, and prints the
// control plane's status and body, which become a Response here, so the
// retry, ack and lifecycle logic below is the same on both paths.
// DASHBOARD_RELAY_ARGV (a JSON argv) is the test seam.
const RELAY_ARGV: string[] = (() => {
  try {
    const v = JSON.parse(process.env.DASHBOARD_RELAY_ARGV ?? 'null')
    if (Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string')) return v
  } catch {}
  return ['sudo', '-n', '/usr/local/bin/5dive', '_dashboard_relay']
})()
const RELAY_TIMEOUT_MS = 45_000
// DIVE-6816: moving a file (up to 20 MB) gets longer than a control call; the
// root side gives curl 90 s.
const RELAY_FILE_TIMEOUT_MS = 120_000

function relayParse(code: number | null, out: string, err: string): Response {
  const nl = out.indexOf('\n')
  const status = Number(nl >= 0 ? out.slice(0, nl) : out)
  if (code !== 0 || !Number.isInteger(status) || status < 100 || status > 599) {
    throw new Error(`relay failed (exit ${code ?? 'null'}): ${(err || out).trim().slice(0, 300)}`)
  }
  return new Response(nl >= 0 ? out.slice(nl + 1) : '', { status })
}

function relayWire(op: string[]): Uint8Array {
  return new TextEncoder().encode(op.map(a => `${a}\0`).join(''))
}

async function relayCall(op: string[]): Promise<Response> {
  const proc = Bun.spawn(RELAY_ARGV, { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  const timer = setTimeout(() => proc.kill(), op[0] === 'fetch' || op[0] === 'put' ? RELAY_FILE_TIMEOUT_MS : RELAY_TIMEOUT_MS)
  try {
    proc.stdin.write(relayWire(op))
    await proc.stdin.end()
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return relayParse(code, out, err)
  } finally {
    clearTimeout(timer)
  }
}

let RELAY = false
if (!TOKEN) {
  // Only when the file is THERE and unreadable: a box with no token file is not
  // a 5dive box, and the relay would answer the same thing slower.
  let unreadable = false
  try { statSync(TOKEN_FILE); unreadable = true } catch {}
  // DIVE-7566: a box never linked to 5dive.app has no token file at all, and
  // its office chat checks a token only root holds (`5dive local serve` mints
  // it). The relay picks that token for the office chat, so ask it here too.
  const office = !unreadable && officeChat()
  let why = ''
  if (unreadable || office) {
    try {
      // `sudo -l` asks first, so a seat without the grant (a CLI from before
      // the relay, a sandboxed seat) never turns into a logged sudo refusal on
      // every Codex respawn of this adapter.
      if (RELAY_ARGV[0] === 'sudo' && RELAY_ARGV[1] === '-n') {
        const l = Bun.spawnSync(['sudo', '-n', '-l', ...RELAY_ARGV.slice(2)], { timeout: RELAY_TIMEOUT_MS })
        if (l.exitCode !== 0) throw new Error('sudo does not grant it to this seat')
      }
      const r = Bun.spawnSync(RELAY_ARGV, { stdin: relayWire(['ping']), timeout: RELAY_TIMEOUT_MS })
      const res = relayParse(r.exitCode, r.stdout.toString(), r.stderr.toString())
      RELAY = res.status === 200
      if (!RELAY) why = `relay ping answered ${res.status}`
    } catch (err) {
      why = String(err instanceof Error ? err.message : err)
    }
  }
  if (!RELAY) {
    process.stderr.write(
      `dashboard channel: connectord token not found\n` +
      `  expected /etc/5dive/connectord.env (CONNECTORD_TOKEN=...) or CONNECTORD_TOKEN in ${ENV_FILE}\n` +
      (unreadable || office
        ? `  ${TOKEN_FILE} is not readable by this seat and the root relay (${RELAY_ARGV.join(' ')}) is not available: ${why}\n` +
          `  a CLI from before DIVE-5894 does not grant it; \`5dive self-update\` brings it\n`
        : ''),
    )
    process.exit(1)
  }
  process.stderr.write(office
    ? `dashboard channel: the office chat on this box; using the root relay (DIVE-7566)\n`
    : `dashboard channel: ${TOKEN_FILE} is not readable by this seat; using the root relay (DIVE-5894)\n`)
}

// The agent's short name — the unix user is agent-<name>. The main `claude`
// user maps to "claude". Matches the control plane's agent-name guard.
const AGENT = (process.env.USER ?? '').replace(/^agent-/, '')
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(AGENT)) {
  process.stderr.write(`dashboard channel: cannot derive agent name from USER="${process.env.USER ?? ''}"\n`)
  process.exit(1)
}

// DIVE-8138: stop when this agent is no longer on the box (see seatguard.ts).
// An orphan of a removed agent kept polling and acking its dead name for days.
{
  const passwd = process.env.DASHBOARD_PASSWD_FILE ?? '/etc/passwd'
  const guard = makeSeatGuard({
    user: process.env.USER ?? '',
    uid: process.getuid?.() ?? -1,
    read: () => { try { return readFileSync(passwd, 'utf8') } catch { return null } },
  })
  if (guard.armed) {
    const everyMs = Number(process.env.DASHBOARD_SEAT_CHECK_MS) > 0 ? Number(process.env.DASHBOARD_SEAT_CHECK_MS) : 60_000
    setInterval(() => {
      if (guard.check() !== 'gone') return
      const now = guard.seen()
      recordLifecycle(STATE_DIR, 'exit', 'dashboard',
        `agent ${AGENT} is no longer on this box (uid ${process.getuid?.()} is ${now ? `now ${now}` : 'gone from passwd'}); stopping`)
      process.exit(0)
    }, everyMs).unref?.()
  }
}

// --- DIVE-3810: the credential is mutable, and its failure has to be visible --
//
// Pairing a phone rewrites /etc/5dive/connectord.env while this process runs.
// Every surface a triager would check then says "healthy" — the process is
// alive, the MCP socket is ESTAB with empty queues, the control plane's
// /pending holds the messages with their text intact and delivered_at NULL,
// and the OTHER channel on the same agent keeps working because buzz does not
// use this token. The only signal was one stderr line that goes down the stdio
// socket into the harness and is written to no file on the box.
//
// So: reload on rejection (the cheapest correct fix — no watch, no timer, and
// it costs exactly one extra request on the request that was going to fail
// anyway), and write the state CHANGE to lifecycle.log, which is a file on the
// box that a human or an agent can read after the fact.
let authFailing = false

/** Re-read the token from disk. True only if it actually CHANGED. */
function reloadToken(): boolean {
  const next = loadConnectordToken()
  if (!next || next === TOKEN) return false
  TOKEN = next
  return true
}

function recordAuth(reason: string): void {
  recordLifecycle(STATE_DIR, 'auth', 'dashboard', reason)
}

/**
 * Every control-plane call goes through here so no call site can hold a stale
 * credential — a fix applied at one of the three would leave the channel half
 * deaf. `what` names the call in the record.
 *
 * On 401/403 the token is re-read; if (and only if) it changed, the request is
 * retried ONCE with the new one. A rejection that survives a reload is a real
 * rejection and is returned to the caller unchanged — this must not turn an
 * auth failure into a retry loop.
 */
async function authedFetch(url: string, what: string, init: RequestInit = {}, relayOp: string[] = []): Promise<Response> {
  // DIVE-5894: on the relay, root reads the token per call, so a rotation needs
  // no reload here (reloadToken() finds the file unreadable and changes nothing).
  const send = () =>
    RELAY
      ? relayCall(relayOp)
      : fetch(url, {
          ...init,
          headers: { ...((init.headers as Record<string, string>) ?? {}), authorization: `Bearer ${TOKEN}` },
        })
  let res = await send()
  if (res.status !== 401 && res.status !== 403) {
    if (authFailing) {
      authFailing = false
      recordAuth(`credential accepted again on ${what} (${res.status})`)
    }
    return res
  }
  if (reloadToken()) {
    // Drain the rejected body so the retry is not racing a live stream.
    void res.text().catch(() => '')
    res = await send()
    if (res.status !== 401 && res.status !== 403) {
      authFailing = false
      recordAuth(`token rotated on disk (${TOKEN_FILE}); reloaded and retried ${what} ok`)
      return res
    }
  }
  if (!authFailing) {
    authFailing = true
    recordAuth(
      `${what} rejected ${res.status} and reloading ${TOKEN_FILE} did not fix it — ` +
        `dashboard chat is deaf and mute until this clears`,
    )
  }
  return res
}

// DIVE-9253: a chat-only agent (chatonlyagent.ts) offers and sends text only.
const CHAT_ONLY_AGENT = chatOnlyAgentMode(process.env, AGENT, existsSync)
if (CHAT_ONLY_AGENT) process.stderr.write('dashboard channel: chat-only agent: reply sends text only (no files, no voice)\n')

const mcp = new Server(
  { name: 'dashboard', version: '1.0.0' },
  {
    capabilities: {
      tools: {},
      experimental: {
        'claude/channel': {},
      },
    },
    // DIVE-7347: Grok answers in plain text (grokdispatch.ts reads it), so the
    // reply-tool contract below would only mislead it.
    // DIVE-9253: a chat-only agent reads no paths and sends no files or voice.
    instructions: CHAT_ONLY_AGENT ? CHAT_ONLY_AGENT_INSTRUCTIONS : GROK ? [
      'A message that starts with "[5dive web chat" was typed by a person in the 5dive web chat. Your plain-text answer in this session is sent back to that chat as it is; do not use a Telegram tool for it.',
      '',
      'Voice notes: a message whose text starts with "[voice note]" was SPOKEN by the person; the rest is its transcript. If it carries a "[Voice note: <path>]" line instead, run `5dive-transcribe <path>` first and answer what it says. Answer a voice note FIRST, before any other tool, in one to three short spoken sentences with no lists, links or code: your answer is spoken back to them, so do not run 5dive-speak yourself.',
    ].join('\n') : AGY ? [
      'A message that starts with "[5dive web chat" was typed by a person in the 5dive web chat (web/mobile app), not in this session. They read only what you send with THIS server\'s tools, with the chat_id the message names; your plain text here never reaches them. Never answer it with a Telegram tool.',
      '',
      'Tools available here: reply (supports optional buttons array of 1–10 tap labels and returns "sent (id: <N>)"), react (add/remove an emoji reaction using chat_id and message_id), and edit_message (edit one of your own sent messages in place using its message_id).',
      '',
      // DIVE-10516: no progress lines in the owner's chat.
      OWNER_CHAT_RULE,
      '',
      OWNER_FILES_RULE,
      '',
      'If the message carries an "[Attached file: <path>]" line, read that path. To share a file back, pass its absolute path in the reply files array.',
      '',
      'Voice notes: a message whose text starts with "[voice note]" was SPOKEN by the person; the rest is its transcript. If it carries a "[Voice note: <path>]" line instead, run `5dive-transcribe <path>` first and answer what it says. Answer a voice note FIRST, before any other tool, with ONE reply call that sets voice: true, in one to three short spoken sentences with no lists, links or code. Do not send a reply before that one to say what you are about to do: every reply to a voice note is spoken. Do not run 5dive-speak yourself. A typed message gets text only.',
    ].join('\n') : [
      'The sender reads the 5dive dashboard chat (web/mobile app), not this session. Anything you want them to see must go through the reply tool — your transcript output never reaches their chat.',
      '',
      // DIVE-10516: no progress lines in the owner's chat.
      OWNER_CHAT_RULE,
      '',
      OWNER_FILES_RULE,
      '',
      'Inbound arrives as <channel source="dashboard" chat_id="dashboard" message_id="..." user="..." ts="...">. Pass chat_id back to reply (which also accepts an optional buttons array of 1–10 tap labels and returns "sent (id: <N>)"), react (with chat_id, message_id, emoji), or edit_message (with chat_id, message_id, text to edit one of your own messages in place). If the tag has image_path, Read that path (an uploaded file). To share a file back, pass its absolute path in the reply files array — the dashboard serves it as a download.',
      '',
      'Replies to source="dashboard" messages must use THIS reply tool, never the telegram one — each channel routes to its own surface.',
      '',
      // DIVE-11151: the owner's own assistant writes here too (connectormirror.ts).
      'A message whose user ends in "(via connector)", such as user="ChatGPT (via connector)", was sent by the owner\'s own AI assistant through the 5dive connector, not typed by the owner. Answer it with this reply tool like any other: the assistant reads your answer here and carries on, and a copy of the exchange goes to the owner\'s Telegram by itself. Do not send it on Telegram yourself.',
      '',
      'If channels are off in this session, a dashboard message is typed into the session instead, behind a "[dashboard] Inbound 5dive dashboard chat message" line, as the same <channel> tag. Answer it the same way: this reply tool, with its chat_id.',
      '',
      'Voice notes: a message whose text starts with "[voice note]" was SPOKEN by the user in the web chat; the rest of the text is its transcript, made on this box. If the tag has attachment_kind="voice" and audio_path instead, the note was not heard yet: run `5dive-transcribe <audio_path>` and answer what it says. Either way it is a voice note and the user is waiting in a live conversation: reply FIRST, before any other tool (no memory, journal or Telegram lookups unless the note asks for them), with ONE reply call that sets voice: true. That sends your text and then speaks it as a voice note made on this box, so do not run 5dive-speak yourself. Keep that reply short and spoken: one to three sentences, no lists, links or code. A typed message gets text only.',
    ].join('\n'),
  },
)

// DIVE-6000: where a dashboard inbound goes. When this session asked Claude Code
// for the dashboard channel and Claude Code REFUSED it (the `tengu_harbor` flag a
// demo-AI / OpenRouter seat never gets), a `notifications/claude/channel` is
// dropped unheard — so type the message into the seat's own pane instead, the
// Telegram plugin's DIVE-5186 fallback. Every other case (bound, org policy,
// any other skip, no decision) keeps the notification: one delivery, never two.
// The refusal is read from Claude Code's own MCP log for THIS process; the
// marker is how we find that file (Claude Code logs server stderr into it).
// See channelroute.ts.
const ROUTE_BOOT_MS = Date.now()
const ROUTE_MARKER = `dashboard channel: route-marker ${process.pid}.${ROUTE_BOOT_MS}`
if (!DISPATCHER_ADAPTER) process.stderr.write(`${ROUTE_MARKER}\n`)
const inboundRoute = makeRouteProbe({
  marker: ROUTE_MARKER,
  bootPpid: process.ppid,
  cacheRoot: join(homedir(), '.cache', 'claude-cli-nodejs'),
  bootMs: ROUTE_BOOT_MS,
})
let lastRouteNoted = ''

// DIVE-6006: a Claude Team/Enterprise org with channels off (or an org allowlist
// without this plugin) drops every web-chat message unheard. Never typed around
// (the org's own choice); the owner is told ONCE, in the chat they just wrote in,
// through the reply path, which is not gated, in the language they wrote in
// (DIVE-6599). See orgpolicy.ts.
const orgPolicyNotice = makeOrgPolicyNotifier({
  dir: STATE_DIR,
  send: async (chat, lang) => { await sendDashboardReply({ chat_id: chat, text: orgPolicyText(lang) }) },
  log: line => {
    process.stderr.write(line + '\n')
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', line.replace(/^dashboard channel: /, ''))
  },
})

async function deliverToSession(text: string, meta: Record<string, unknown>): Promise<void> {
  let route = inboundRoute.route()
  // A message that beats Claude Code's gate decision at boot waits for it
  // (bounded) rather than guessing — a wrong guess is a lost or a doubled message.
  for (let i = 0; i < 20 && route === 'mcp' && inboundRoute.pending(); i++) {
    await new Promise(r => setTimeout(r, 500))
    route = inboundRoute.route()
  }
  const why = `${route} (${inboundRoute.describe()})`
  if (why !== lastRouteNoted) {
    lastRouteNoted = why
    process.stderr.write(`dashboard channel: inbound route ${why}\n`)
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `inbound route ${why}`)
  }
  void orgPolicyNotice(inboundRoute.decision(), String(meta.chat_id ?? 'dashboard'), text).catch(() => {})
  if (route === 'inject') {
    try {
      const attrs: Record<string, string> = {}
      for (const [k, v] of Object.entries(meta)) if (v != null) attrs[k] = String(v)
      await injectIntoSession(formatInjection(text, attrs))
      return
    } catch (err) {
      // DIVE-10124: a dialog held the pane and nothing was submitted. The
      // notification would be dropped unheard (this seat refused channels) and
      // the row acked as delivered; thrown, it stays unacked and is offered again.
      if (err instanceof PaneDialogOpen) {
        recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `inbound held, not delivered: ${err.message}`)
        throw err
      }
      process.stderr.write(`dashboard channel: session inject failed, falling back to the channel notification: ${err}\n`)
    }
  }
  await mcp.notification({ method: 'notifications/claude/channel', params: { content: text, meta } })
}

// Type one inbound into the seat's pane and submit it (channelroute.ts: the
// keystroke contract). Built on first use.
let sessionInjector: ((text: string) => Promise<void>) | null = null
function injectIntoSession(text: string): Promise<void> {
  if (!sessionInjector) {
    const user = process.env.USER ?? process.env.LOGNAME ?? ''
    const execFileP = promisify(execFile)
    sessionInjector = makeSessionInjector({
      tmuxBin: ['/usr/bin/tmux', '/usr/local/bin/tmux', '/bin/tmux'].find(p => existsSync(p)) ?? 'tmux',
      socket: (process.env.TMUX ?? '').split(',')[0] ?? '',
      target: process.env.TMUX_PANE || (user.startsWith('agent-') ? `${user}:0` : ''),
      exec: (bin, args) => execFileP(bin, args),
      log: line => recordLifecycle(STATE_DIR, 'delivery', 'dashboard', line),
    })
  }
  return sessionInjector(text)
}

// --- DIVE-6715: a question waiting in the web chat ---------------------------
// hooks/pretool-question.ts posts the buttons and waits for <id>.ans.json. The
// person's next message in that chat — a tap sends the label — IS the answer:
// it is written there and NOT typed into the session, which is blocked inside
// that hook and would otherwise read the same answer twice.
const QUESTIONS_DIR = questionsDir()
const QUESTION_TTL_MS = 15 * 60_000

function answerPendingQuestion(chatId: string, text: string): boolean {
  let names: string[]
  try { names = readdirSync(QUESTIONS_DIR).filter(n => n.endsWith('.req.json')) } catch { return false }
  let best: PendingQuestion | null = null
  for (const n of names) {
    try {
      const q = JSON.parse(readFileSync(join(QUESTIONS_DIR, n), 'utf8')) as PendingQuestion
      if (q.chatId !== chatId || Date.now() - q.createdAt > QUESTION_TTL_MS) continue
      if (existsSync(join(QUESTIONS_DIR, `${q.id}.ans.json`))) continue
      if (!best || q.createdAt > best.createdAt) best = q
    } catch {}
  }
  if (!best) return false
  const { idx, answer } = resolveAnswer(best, text)
  const dest = join(QUESTIONS_DIR, `${best.id}.ans.json`)
  try {
    writeFileSync(`${dest}.tmp`, JSON.stringify({ idx, answer }), { mode: 0o600 })
    renameSync(`${dest}.tmp`, dest)
  } catch (err) {
    process.stderr.write(`dashboard channel: could not answer question ${best.id}: ${err}\n`)
    return false
  }
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `question ${best.id} answered (${idx >= 0 ? `option ${idx + 1}` : 'own words'})`)
  return true
}

// --- DIVE-9477: «Switch to <account>» / «Wait for reset» on the usage-limit notice ---
// hooks/stopfailure-notify.ts offers them (dashboard-chat.ts takeLimitOffer). A tap is answered here and never
// typed into the session, which is at its limit. «Switch»: the existing set-account, once, after arming the
// one-shot resume the rotation path arms, so the agent comes back in this conversation on the new account and
// answers the message that hit the limit; a switch that did not land removes that marker. «Wait»: one line.
const switchExec: SwitchExec = (cmd, args, timeoutMs) => new Promise(res => {
  execFile(cmd, args, { encoding: 'utf8', timeout: timeoutMs }, (err, stdout, stderr) => res({ ok: !err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }))
})
function answerLimitOffer(chatId: string, text: string): boolean {
  const tap = takeLimitOffer(chatId, text, Date.now())
  if (!tap) return false
  const { account, lang } = tap.offer
  const say = (t: string) => sendDashboardReply({ chat_id: chatId, text: t }).catch(err => {
    process.stderr.write(`dashboard channel: limit-switch reply failed: ${err}\n`)
  })
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `limit offer ${tap.offer.id}: ${tap.action}${tap.action === 'switch' ? ` to ${account}` : ''}`)
  if (tap.action === 'wait') { void say(limitSwitchText('wait', account, lang)); return true }
  void (async () => {
    await say(limitSwitchText('pending', account, lang))
    const marker = armSwitchResume()
    const r = await runLimitSwitch(AGENT, account, switchExec)
    if (!r.ok) disarmSwitchResume(marker)
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `limit switch to ${account}: ${r.ok ? 'done' : `failed ${r.detail}`}`)
    await say(limitSwitchText(r.ok ? 'done' : 'failed', account, lang, r.detail))
  })()
  return true
}

// --- DIVE-6715: "working: <step>" in the web chat ------------------------------
// The status-label hook writes the step, the Stop/StopFailure hooks stamp the
// end of the turn; workstatus.ts decides what the chat shows. A relay or an api
// from before this row refuses the call: the chat then keeps its old guessed
// "typing…", and this process stops asking.
let statusOff = false
const workStatus = makeWorkStatus({
  post: async (chatId, active, label) => {
    if (statusOff) return
    try {
      // DIVE-6876: in an encrypted chat the step is sealed; one that cannot be
      // sealed is left off, and the chat shows plain "working".
      const e2e = await e2eOn().catch(() => true)
      const shown = e2e && label ? await chatE2E.sealStatus(chatId, label).catch(() => '') : label
      const res = await authedFetch(`${API_BASE}/server/messages/status`, 'status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agent: AGENT, chat_id: chatId, active, label: shown, ...(e2e ? { e2e: { v: 1 } } : {}) }),
      }, [e2e ? 'status-e2e' : 'status', chatId, active ? '1' : '0', ...(shown ? [shown] : [])])
      if (res.status === 404) throw new Error('allows only (api has no status route)')
      void res.text().catch(() => '')
    } catch (err) {
      if (/allows only/.test(String(err))) {
        statusOff = true
        recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `live status off: ${String(err).slice(0, 160)}`)
      }
    }
  },
})
const STATUS_LABEL_FILE = statusLabelPath()
const TURN_ENDED_FILE = turnEndedPath()
// DIVE-9646: a Codex seat. The dispatcher runs the turn and this server is its
// web-chat adapter, so the poll below never ran and the chat showed no step at
// all. The same two files are now written there by Codex hooks the manifest
// declares (fivedive.codex_hooks: status-label.ts on PreToolUse, codex-turn-end.ts
// on Stop), so the adapter polls them too. It shows "working" for a message only
// once the Stop hook has stamped a turn on this seat at least once: a seat whose
// 5dive does not wire the hooks yet would otherwise show "working" after every
// message until the 30-minute ceiling.
// DIVE-10800: an Antigravity seat shows the step the same way. agy runs the
// same status-label.ts on PreToolUse and codex-turn-end.ts on Stop (wired into
// its hooks.json by 5dive-agent-start), and the same guard holds: "working"
// only once a Stop hook has stamped a turn here.
const CODEX_CHAT_STATUS = process.env.CODEX_DISPATCHER_ADAPTER === 'dashboard' || AGY
const statusSeen = { label: 0, ended: 0 }
function pollWorkStatus(): void {
  try {
    const m = statSync(STATUS_LABEL_FILE).mtimeMs
    if (m !== statusSeen.label) {
      statusSeen.label = m
      const j = JSON.parse(readFileSync(STATUS_LABEL_FILE, 'utf8')) as { at?: unknown; label?: unknown; generic?: unknown }
      if (typeof j.label === 'string' && j.label) {
        // DIVE-10003: the step in the language the person writes in this chat.
        const chat = workStatus.active()
        const shown = statusInLang(j.label, typeof j.generic === 'string' ? j.generic : null, (chat && chatLangs.get(chat)) || 'en')
        if (shown) workStatus.label(shown, Number(j.at) || m)
      }
    }
  } catch {}
  try {
    const m = statSync(TURN_ENDED_FILE).mtimeMs
    if (m !== statusSeen.ended) {
      statusSeen.ended = m
      workStatus.ended(Number(readFileSync(TURN_ENDED_FILE, 'utf8').trim()) || m)
    }
  } catch {}
  workStatus.tick()
}

// DIVE-10003: the language each web chat's person last wrote in (the live step
// follows it), and when they last wrote at all: the browser plugin reads
// last-inbound to send a Connect ask to the chat the owner is talking in now,
// not to Telegram while they are here.
const chatLangs = new Map<string, 'ru' | 'en'>()
const LAST_INBOUND_FILE = join(STATE_DIR, 'last-inbound')
function noteInbound(chatId: string, text: string): void {
  const lang = textLang(text)
  if (lang) chatLangs.set(chatId, lang)
  try {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
    const tmp = `${LAST_INBOUND_FILE}.tmp.${process.pid}`
    writeFileSync(tmp, `${Math.floor(Date.now() / 1000)}\n`, { mode: 0o600 })
    renameSync(tmp, LAST_INBOUND_FILE)
  } catch {}
}

// DIVE-11151: the agent's answer to a message the owner's ChatGPT (or Claude)
// sent through the connector is copied to the owner's Telegram (connectormirror.ts).
const TELEGRAM_STATE_DIR = process.env.TELEGRAM_STATE_DIR ?? join(homedir(), '.claude', 'channels', 'telegram')
const connectorMirror = makeConnectorMirror({
  agent: AGENT || 'agent',
  target: () => telegramTarget(TELEGRAM_STATE_DIR),
  log: line => process.stderr.write(`dashboard channel: ${line}\n`),
})

let dispatcherInboxSeq = 0
async function deliverInbound(id: string, text: string, meta: Record<string, unknown>): Promise<void> {
  noteInbound(String(meta.chat_id ?? 'dashboard'), text)
  connectorMirror.inbound(String(meta.chat_id ?? 'dashboard'), meta.user, text)
  if (!DISPATCHER_ADAPTER) {
    const chatId = String(meta.chat_id ?? 'dashboard')
    if (answerLimitOffer(chatId, text)) return
    if (answerPendingQuestion(chatId, text)) return
    await deliverToSession(text, meta)
    workStatus.inbound(chatId)
    // DIVE-8649: the start of a voice reply's clock (voicefast.ts).
    if (isVoiceInbound(text, meta)) voiceClock.heard(chatId, Date.now())
    return
  }
  const seq = `${Date.now()}-${process.pid}-${dispatcherInboxSeq++}`
  const tmp = join(DISPATCHER_INBOX_DIR, `.${seq}.tmp`)
  const dest = join(DISPATCHER_INBOX_DIR, `${seq}.json`)
  const mid = parseMessageId(meta.message_id)
  await writeDispatcherInbox(tmp, dest, {
    id,
    text,
    route: {
      source: 'dashboard',
      chat_id: String(meta.chat_id ?? 'dashboard'),
      ...(mid ? { message_id: mid } : {}),
      ...(isVoiceInbound(text, meta) ? { voice: true } : {}),
    },
    ...(typeof meta.image_path === 'string' ? { image_path: meta.image_path }
      : typeof meta.audio_path === 'string' ? { image_path: meta.audio_path } : {}),
    received_at: meta.ts,
  })
  if (codexStatusOn(CODEX_CHAT_STATUS, existsSync(TURN_ENDED_FILE))) workStatus.inbound(String(meta.chat_id ?? 'dashboard'))
}

// --- Inbound: agent-inbox drop-dir -> notifications/claude/channel ---------
//
// Drop-file contract (one JSON object per file, name ending in `.json`):
//   { "text": "...",                // REQUIRED, non-empty
//     "from": "dashboard",          // optional sender label -> user/user_id
//     "chat_id": "dashboard",       // optional reply-routing target
//     "ts": "2026-07-02T10:00:00Z", // optional ISO timestamp (default: now)
//     "image_path": "/abs/path" }   // optional uploaded-file path on this box
// Writers MUST write atomically — temp name, then rename to `*.json` — so the
// watcher never reads a half-written file (shelld's /shell/inbox does this).
function ingestInboxFile(name: string, via: 'boot' | 'watch' | 'sweep'): void {
  if (!name.endsWith('.json')) return
  const full = join(AGENT_INBOX_DIR, name)
  let raw: string
  try { raw = readFileSync(full, 'utf8') } catch { return }   // already consumed / mid-rename
  // Unlink first so a malformed file (or a duplicate fs.watch event) can't be
  // reprocessed in a loop.
  try { unlinkSync(full) } catch {}
  let obj: any
  try { obj = JSON.parse(raw) } catch {
    process.stderr.write(`dashboard channel: bad agent-inbox file ${name}: not JSON\n`); return
  }
  const text = typeof obj?.text === 'string' ? obj.text : ''
  if (!text.trim()) {
    process.stderr.write(`dashboard channel: agent-inbox file ${name} has no text\n`); return
  }
  const from = typeof obj?.from === 'string' && obj.from ? obj.from : 'dashboard'
  const chatId = typeof obj?.chat_id === 'string' && obj.chat_id ? obj.chat_id : 'dashboard'
  const ts = typeof obj?.ts === 'string' && obj.ts ? obj.ts : new Date().toISOString()
  let e2eKey = ''
  void (async () => {
    let body = text
    let attachment = inboundAttachment(obj?.image_path)
    let on: boolean
    try { on = await e2eOn() } catch (err) { refuseUnknownE2E(chatId, `drop ${name}`, err); return false }
    if (on) {
      const opened = await admitE2E(text, chatId, `drop ${name}`)
      if (!opened || opened === 'retry') return false
      ;({ text: body, attachment, key: e2eKey } = opened)
    }
    const dropMessageId = parseMessageId(obj?.message_id) ?? '0'
    await deliverInbound(`dashboard:drop:${name}`, body, {
        chat_id: chatId,
        message_id: dropMessageId,
        user: from,
        user_id: from,
        ts,
        ...attachment,
    })
    return true
  })().then(pushed => {
    if (!pushed) return
    if (e2eKey) chatE2E.delivered(e2eKey)
    // DIVE-6549: which path picked it up, so a slow inbox is diagnosable, and
    // the record that keeps /pending's later re-offer of it out of the session.
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `drop ${name} delivered via=${via}`)
    const key = liveKey(chatId, ts)
    if (key) {
      const live = loadLiveDeliveries(LIVE_DELIVERY_FILE)
      recordLiveDelivery(live, key, Date.now())
      saveLiveDeliveries(LIVE_DELIVERY_FILE, live)
    }
  }).catch(err => {
    process.stderr.write(`dashboard channel: failed to deliver inbound to Claude: ${err}\n`)
  })
}

// Drain any files dropped while the server was down, then watch for new ones.
// fs.watch can coalesce or double-fire events; ingestInboxFile unlinks first so
// a duplicate event is a harmless no-op and a missed event is caught by the
// periodic sweep below (belt and braces — inotify can drop under pressure).
function startAgentInbox(): void {
  const drain = (via: 'boot' | 'sweep') => {
    try { for (const f of readdirSync(AGENT_INBOX_DIR)) ingestInboxFile(f, via) } catch {}
  }
  drain('boot')
  // DIVE-6549: a watch that errors is re-armed instead of left dead.
  const arm = () => {
    try {
      const w = watch(AGENT_INBOX_DIR, (_evt, fname) => { if (fname) ingestInboxFile(String(fname), 'watch') })
      w.on('error', err => {
        process.stderr.write(`dashboard channel: agent-inbox watch error, re-arming: ${err}\n`)
        try { w.close() } catch {}
        setTimeout(arm, 5_000).unref()
      })
      process.stderr.write(`dashboard channel v${PLUGIN_VERSION}: watching agent-inbox at ${AGENT_INBOX_DIR}\n`)
    } catch (err) {
      process.stderr.write(`dashboard channel: agent-inbox watch failed: ${err}\n`)
    }
  }
  arm()
  setInterval(() => drain('sweep'), INBOX_SWEEP_MS).unref()
}

// DIVE-3574: watch the collect-now dir and drain on a nudge. The marker is
// deliberately NOT consumed — shelld rewrites one fixed path in place, so every
// nudge fires an inotify event whether or not the file already exists, and
// nothing has to survive a delete race. Events are coalesced over a short
// window because fs.watch can double-fire on a single write and a burst of
// messages is one collect, not several.
//
// Best-effort by design: if this watch never installs, or inotify drops the
// event under pressure, the unchanged 5-minute timer still collects. Nothing
// here may become load-bearing.
function startCollectNowWatch(): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const fire = () => {
    if (timer) return
    timer = setTimeout(() => { timer = null; void drainPending() }, 250)
    timer.unref?.()
  }
  try {
    watch(COLLECT_NOW_DIR, () => fire())
    process.stderr.write(`dashboard channel v${PLUGIN_VERSION}: watching collect-now at ${COLLECT_NOW_DIR}\n`)
  } catch (err) {
    process.stderr.write(`dashboard channel: collect-now watch failed (falling back to the 5-min poll): ${err}\n`)
  }
}

// DIVE-848 offline heal: a message sent while this box was unreachable never
// produced a drop file — it sits in the control plane with delivered_at NULL.
// Pull those on boot (and on a slow sweep), push them into the session, then
// ack so they stamp COLLECTED. Ack only AFTER the notifications are sent; a
// crash in between redelivers rather than losing the message. A row whose
// drop landed but whose collected-stamp write failed may arrive twice — rare
// and preferable to silence.
// DIVE-3809: the ack no longer stamps delivered_at. It could never attest
// delivery, and stamping the column `/pending` reads meant one wrong ack
// deleted the only copy. A collected row is now merely hidden for a TTL and
// comes back, bounded by an attempt count. Note the consequence for the
// empty-text branch below: it acks a row it never pushed, so such a row is
// re-offered until the attempt bound retires it — bounded and visible, where
// before it was silently destroyed.
// DIVE-3574: drainPending is now reachable from three places (boot, the 5-min
// timer, and a collect nudge that can fire several times a second while someone
// types in the dashboard) where it used to be reachable from two that could
// never overlap. Two concurrent drains fetch the SAME pending rows and push
// each message into the session twice, because the ack only lands after the
// notifications are sent — so serialise. `rerun` remembers that a nudge arrived
// mid-drain and gives it one more pass, which is what keeps a message that
// landed after the fetch from waiting out the full timer.
let draining = false
let rerun = false
// DIVE-7271: settles when the running drain ends, its rerun included.
let drainEnded: Promise<unknown> = Promise.resolve()

// A drain that dies mid-flight (SIGKILL, box reboot) leaves the lock file
// behind, and a stale lock that nothing clears would wedge the collect path
// permanently — the exact failure shape this row exists to remove. So the lock
// is TIME-BOUNDED: older than this and it is treated as abandoned and broken.
// One drain is a fetch + N notifications + an ack, all with short timeouts;
// two minutes is far past any healthy pass.
const DRAIN_LOCK_STALE_MS = 2 * 60_000

// DIVE-7573 (D5): the time bound alone made every agent restart deaf. The
// chat-only long poll holds the lock for the whole held request, so killing
// the adapter mid-poll (any restart; `agent create` does one) left a FRESH
// lock, and the new adapter skipped every pass until it aged out — 80-120 s
// of a chat that hears nothing. The lock now names its owner (pid + boot id),
// and an owner that is provably gone — its pid no longer exists, or it was
// written in an earlier boot — is broken at once. The time bound stays as the
// backstop for a lock whose owner cannot be read (pre-7573 format, pid reuse).
function bootId(): string {
  try { return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() } catch { return '' }
}
const BOOT_ID = bootId()

// True when the lock's recorded owner is provably gone.
function drainLockOwnerGone(body: string): boolean {
  const [pidStr, boot] = body.trim().split(/\s+/)
  const pid = Number(pidStr)
  if (!Number.isInteger(pid) || pid <= 0) return false        // unreadable: let the age decide
  if (pid === process.pid) return false                       // ours (never re-entered; be safe)
  // `boot` is a boot id only in the 7573 format (36-char uuid); the old
  // format's second field is an ISO timestamp and proves nothing.
  if (BOOT_ID && boot && /^[0-9a-f-]{36}$/.test(boot) && boot !== BOOT_ID) return true
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    // EPERM: alive, just not ours to signal. Only ESRCH proves it is gone.
    return (err as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

let holdingDrainLock = false

// Returns true if THIS process now holds the lock. Never throws: a filesystem
// that cannot support the lock must degrade to today's per-process-only
// behaviour, not stop the customer's message from being collected.
function acquireDrainLock(): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(DRAIN_LOCK, 'wx')
      try { writeSync(fd, `${process.pid} ${BOOT_ID || '-'} ${new Date().toISOString()}\n`) } catch {}
      closeSync(fd)
      holdingDrainLock = true
      return true
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
        process.stderr.write(`dashboard channel: drain lock unavailable (${err}); per-process guard only\n`)
        return true
      }
      // Held. Break it only if its owner is provably gone or it is provably
      // stale, then retry the create once — if another process wins that
      // race, we simply skip this pass.
      try {
        let body = ''
        try { body = readFileSync(DRAIN_LOCK, 'utf8') } catch {}
        if (drainLockOwnerGone(body)) {
          process.stderr.write(`dashboard channel: breaking drain lock of a dead adapter (${body.trim().split(/\s+/)[0]})\n`)
        } else {
          const age = Date.now() - statSync(DRAIN_LOCK).mtimeMs
          if (age <= DRAIN_LOCK_STALE_MS) return false
          process.stderr.write(`dashboard channel: breaking stale drain lock (age ${Math.round(age / 1000)}s)\n`)
        }
        unlinkSync(DRAIN_LOCK)
      } catch { return false }
    }
  }
  return false
}

function releaseDrainLock(): void {
  holdingDrainLock = false
  try { unlinkSync(DRAIN_LOCK) } catch {}
}

// DIVE-7573 (D5): a graceful exit mid-long-poll releases the lock too, so the
// next adapter does not even need the owner check. Synchronous on purpose —
// 'exit' handlers cannot await.
process.on('exit', () => { if (holdingDrainLock) releaseDrainLock() })

// DIVE-6816: `wait` > 0 is the chat-only long poll (the API holds the request
// until a message lands); every other caller passes nothing and gets the plain
// poll it always had. The outcome only steers that loop.
// DIVE-7271: a long poll that finds a drain running waits for it and then
// polls with its own wait. It must not set `rerun` (that is for a nudge): on a
// relay seat each call outlasts the 250 ms busy retry, so every retry landed
// inside the plain rerun it had asked for and asked again, and the long poll
// never ran while plain polls went out back to back.
async function drainPending(wait = 0): Promise<PollOutcome> {
  while (wait > 0 && draining) await drainEnded
  if (draining) { rerun = true; return 'busy' }
  const run = drainSerial(wait)
  drainEnded = run.catch(() => {})
  return run
}

async function drainSerial(wait: number): Promise<PollOutcome> {
  draining = true
  let outcome: PollOutcome
  try {
    // Cross-process (DIVE-3809). Skipping is safe and NOT a lost message: the
    // holder is draining the same rows right now, and anything it misses is
    // re-offered by the control plane once the collect TTL expires.
    if (!acquireDrainLock()) {
      process.stderr.write('dashboard channel: another process holds the drain lock; skipping this pass\n')
      return 'skipped'
    }
    try {
      outcome = await drainPendingOnce(wait)
    } finally {
      releaseDrainLock()
    }
  } finally {
    draining = false
  }
  if (rerun) { rerun = false; await drainPending() }
  return outcome
}

// A relay from before DIVE-6816 refuses `pending <wait>`; then the relay is
// asked the plain poll, and the loop's fast-empty backoff paces it.
let relayNoWait = false
async function drainPendingOnce(wait = 0): Promise<PollOutcome> {
  let items: Array<{ id: number; text: string; from?: string; chat_id?: string; ts?: string; image_path?: string; audio_path?: string; files?: unknown }>
  let hear: HearJob[] = []
  const started = Date.now()
  try {
    const res = await authedFetch(
      `${API_BASE}/server/messages/pending?agent=${encodeURIComponent(AGENT)}${wait > 0 ? `&wait=${wait}` : ''}${hearsHere() ? '&hear=1' : ''}`,
      'pending fetch',
      wait > 0 ? { signal: AbortSignal.timeout((wait + 20) * 1000) } : {},
      wait > 0 && !relayNoWait ? ['pending', String(wait)] : ['pending'],
    )
    if (res.status === 401 || res.status === 403) {
      void res.text().catch(() => '')
      process.stderr.write(`dashboard channel: pending fetch failed: Error: ${res.status}\n`)
      return 'auth'
    }
    if (!res.ok) throw new Error(`${res.status}`)
    const body = (await res.json()) as { pending?: typeof items; hear?: unknown }
    items = body.pending ?? []
    // DIVE-7503: only a seat that asked for clips hears them. A 5dive server's
    // seats never ask (hearsHere), so hands-free stays off in their chats,
    // encrypted or not, whatever a poll answer carries.
    hear = hearsHere() ? hearJobs(body.hear, AGENT, UPLOADS_DIR) : []
    // DIVE-6816: a plain poll that got through (boot, the 5-minute timer)
    // (re)starts the chat-only loop; a no-op on any other box.
    if (wait === 0) ensureLongPoll()
  } catch (err) {
    process.stderr.write(`dashboard channel: pending fetch failed: ${err}\n`)
    if (RELAY && wait > 0 && !relayNoWait && /pending takes no arguments/.test(String(err))) {
      relayNoWait = true
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', 'chat-only box: this relay has no long poll (5dive self-update brings it); polling instead')
    }
    return 'error'
  }
  // DIVE-5924: a record ends only when the control plane stops offering its
  // id (see observePendingOffer), so even an empty fetch is read here.
  const retryState = loadPendingRetryState(PENDING_RETRY_FILE)
  if (observePendingOffer(retryState, items.map(m => m?.id), Date.now())) {
    savePendingRetryState(PENDING_RETRY_FILE, retryState)
  }
  // DIVE-7098: heard beside the poll, which goes straight back to waiting.
  for (const job of hear) void hearClip(job)
  if (items.length === 0) return hear.length === 0 && wait > 0 && Date.now() - started < 1_000 ? 'empty-fast' : 'ok'
  const acked: number[] = []
  // DIVE-8138: a batch that put nothing in front of the session (every row in
  // backoff, parked, already live or unreadable) paces like an empty poll. It
  // returned 'ok', so the long poll asked again at once, and the API answered
  // at once because the rows were still owed: a spin that also 429'd the box's
  // healthy agents. Pacing does not depend on the API honouring an ack.
  let pushed = 0
  const idle = (): PollOutcome => (pushed === 0 && wait > 0 ? 'empty-fast' : 'ok')
  const live = loadLiveDeliveries(LIVE_DELIVERY_FILE)
  for (const m of items) {
    if (typeof m?.text !== 'string' || !m.text.trim()) { acked.push(m.id); continue }
    // DIVE-6549: the drop already put this one in front of the session.
    if (deliveredLive(live, liveKey(m.chat_id, m.ts))) {
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `pending message id=${m.id} was delivered live; acked, not pushed again`)
      acked.push(m.id)
      continue
    }
    const key = String(m.id)
    const decision = nextPendingAttempt(retryState[key], Date.now(), PENDING_RETRY_BASE_MS)
    if (decision.kind === 'backoff') continue
    if (decision.kind === 'park') {
      retryState[key] = decision.next
      if (decision.log) {
        recordLifecycle(
          STATE_DIR,
          'delivery',
          'dashboard',
          `pending message id=${m.id} parked after ${decision.next.attempts} unacknowledged attempts; acked, not pushed again`,
        )
        savePendingRetryState(PENDING_RETRY_FILE, retryState)
      }
      // DIVE-8138: a parked row is ACKED. Left unacked it stays owed, so the
      // API answers every long poll with it at once and the poll spins (server
      // 589: 560k polls a day) — and whether it ever stops depended on the
      // API's attempt cap being at or below ours. Each ack hides it for the
      // API's re-drain TTL and counts toward that cap, so the API retires it
      // whatever the cap is. It is never pushed again from here.
      acked.push(m.id)
      continue
    }
    // Persist BEFORE handing bytes to the harness. A process death between the
    // notification and the ack must not erase the attempt and reopen an
    // unbounded duplicate loop after restart.
    retryState[key] = decision.next
    savePendingRetryState(PENDING_RETRY_FILE, retryState)
    const chatId = typeof m.chat_id === 'string' && m.chat_id ? m.chat_id : 'dashboard'
    // DIVE-6876: an encrypted chat opens it first; its files ride inside.
    let body = m.text
    let attachment = inboundAttachment(m.image_path)
    let e2eKey = ''
    // DIVE-7440: unknown is not acked, so it is offered again once the box can tell.
    let on: boolean
    try { on = await e2eOn() } catch (err) { refuseUnknownE2E(chatId, `pending message id=${m.id}`, err); continue }
    if (on) {
      const opened = await admitE2E(m.text, chatId, `pending message id=${m.id}`)
      if (opened === 'retry') continue
      if (!opened) { acked.push(m.id); continue }
      ;({ text: body, attachment, key: e2eKey } = opened)
    } else {
      // DIVE-6816: on a chat-only box nothing put the upload on disk yet.
      await ensureInboundFile(m.image_path)
      await ensureInboundFile(m.audio_path)
      // DIVE-12146: a message's other files. Its text names each one ("[file: <path>]"), so they must be here too.
      if (Array.isArray(m.files)) for (const f of m.files.slice(0, 10)) await ensureInboundFile(f)
    }
    try {
      await deliverInbound(`dashboard:pending:${m.id}`, body, {
            chat_id: chatId,
            message_id: key,
            user: m.from ?? 'dashboard',
            user_id: m.from ?? 'dashboard',
            ts: m.ts ?? new Date().toISOString(),
            ...pendingDeliveryMeta(decision),
            ...attachment,
      })
      if (e2eKey) chatE2E.delivered(e2eKey)
      recordLifecycle(
        STATE_DIR,
        'delivery',
        'dashboard',
        `pending message id=${m.id} pushed attempt=${decision.attempt} redelivery=${decision.redelivery}`,
      )
      acked.push(m.id)
      pushed++
    } catch (err) {
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `pending push failed id=${m.id} attempt=${decision.attempt}: ${err}`)
    }
  }
  if (acked.length === 0) return idle()
  try {
    const ack = await authedFetch(`${API_BASE}/server/messages/pending/ack`, 'pending ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: AGENT, ids: acked }),
    }, ['ack', ...acked.map(String)])
    // DIVE-3810: a non-2xx ack must reach the catch below. Without this the
    // rows are logged as collected while the control plane still holds them
    // uncollected — the exact split this row exists to close.
    if (!ack.ok) throw new Error(`${ack.status}`)
    const ackBody = (await ack.json().catch(() => null)) as { acked?: unknown } | null
    if (!ackBody || ackBody.acked !== acked.length) {
      throw new Error(`ack count ${String(ackBody?.acked ?? 'missing')} for ${acked.length} pushed row(s)`)
    }
    // DIVE-3809: "collected", not "delivered" or "healed". This ack attests
    // that the notification's bytes entered the stdout pipe — the SDK's send()
    // has no reject path, and a client with nothing subscribed drops the
    // notification silently — so it can never say the session displayed it.
    // The control plane now re-offers a collected row whose TTL expires.
    // DIVE-5924: the retry record SURVIVES this ack. The control plane offers
    // a collected row again after its TTL; deleting the record here restarted
    // every re-offer at attempt 1, so `redelivery` was always false and the
    // PENDING_MAX_LOCAL_ATTEMPTS park never fired (a reply-answered message
    // came back ~5 times, each labelled a first delivery).
    process.stderr.write(`dashboard channel: collected ${acked.length} pending message(s) (collection is not display)\n`)
  } catch (err) {
    recordLifecycle(
      STATE_DIR,
      'delivery',
      'dashboard',
      `pending ack failed ids=${acked.join(',')} (retry state retained): ${err}`,
    )
    // DIVE-8138: the rows stay owed, so the next poll would get them at once:
    // back off like any failed call (a 429 here is the API asking for exactly that).
    return 'error'
  }
  return idle()
}

// --- DIVE-6816: a chat-only box moves the chat's files itself ---------------
//
// No files API runs on this box, so an upload the owner sent is held by the API
// until this fetches it, and a reply file is posted to the API for the web chat
// to download. A seat that can read the token calls the API itself; a standard
// seat (or one that cannot write the uploads dir) asks the root relay, which
// writes and reads only this seat's own files.
function chatFileUrl(path: string): string {
  return `${API_BASE}/server/selfhost/files?path=${encodeURIComponent(path)}`
}

function noteChatFile(line: string): void {
  process.stderr.write(`dashboard channel: ${line}\n`)
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', line)
}

async function ensureInboundFile(path: unknown): Promise<void> {
  if (typeof path !== 'string' || !path || !selfHeld() || existsSync(path)) return
  if (!isOwnUpload(AGENT, UPLOADS_DIR, path)) {
    noteChatFile(`chat-only: ${path} is missing and is not this agent's upload; not fetched`)
    return
  }
  const viaRelay = async (): Promise<Response> =>
    RELAY ? authedFetch(chatFileUrl(path), 'file fetch', {}, ['fetch', path]) : relayCall(['fetch', path])
  try {
    let res: Response
    if (RELAY) {
      res = await viaRelay()
    } else {
      res = await authedFetch(chatFileUrl(path), 'file fetch', { signal: AbortSignal.timeout(RELAY_FILE_TIMEOUT_MS) }, ['fetch', path])
      if (res.ok) {
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (bytes.byteLength > CHAT_FILE_MAX_BYTES) throw new Error(`over ${CHAT_FILE_MAX_BYTES} bytes`)
        try {
          writeFileAtomic(path, bytes)
          noteChatFile(`chat-only: fetched ${path} (${bytes.byteLength} bytes)`)
          return
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code
          if (code !== 'EACCES' && code !== 'EPERM') throw err
          // An admin seat reads the token but cannot write claude's uploads dir.
          res = await viaRelay()
        }
      }
    }
    const detail = await res.text().catch(() => '')
    if (!res.ok) throw new Error(`${res.status} ${detail.slice(0, 160)}`)
    noteChatFile(`chat-only: fetched ${path} via the root relay`)
  } catch (err) {
    noteChatFile(`chat-only: could not fetch ${path}: ${String(err).slice(0, 200)}`)
  }
}

// --- DIVE-6876: an encrypted chat (chate2e.ts) --------------------------------
// The root verb opens and seals; DASHBOARD_E2E_ARGV (a JSON argv) is the test seam.
const E2E_ARGV: string[] = (() => {
  try {
    const v = JSON.parse(process.env.DASHBOARD_E2E_ARGV ?? 'null')
    if (Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string')) return v
  } catch {}
  return E2E_ARGV_DEFAULT
})()
const e2eCall = rootBoxCall(E2E_ARGV, RELAY_FILE_TIMEOUT_MS)
// DIVE-7520: pinned on once seen on; only the owner's `chat e2e disable` at the server turns it off.
const e2eGate = makeE2EGate(E2E_DIR, e2eCall, undefined, undefined, { file: join(STATE_DIR, 'e2e-pinned'), offMark: `${E2E_DIR.replace(/\/+$/, '')}.off` })
const chatE2E = makeChatE2E({
  call: e2eCall,
  stateDir: STATE_DIR,
  agent: AGENT,
  uploadsDir: UPLOADS_DIR,
  fetchFile: ensureInboundFile,
})

/**
 * One inbound body in an encrypted chat: what the session gets, or null when
 * it gets nothing (refused, a replay, or a device-list change, which is posted
 * to every device here). Null is still acked: the API must stop offering it.
 * DIVE-7520: 'retry' is a device-list change whose post failed. It is NOT
 * acked, so the API offers it again; root answers a retry of the command that
 * made the current list with that list again, and the post is tried again.
 */
async function admitE2E(text: string, chatId: string, what: string): Promise<{ text: string; attachment: Record<string, string>; key: string } | null | 'retry'> {
  const a = await chatE2E.admit(text, chatId)
  if (a.kind === 'deliver') {
    const [first, ...rest] = a.files
    return {
      text: rest.length ? `${a.text}\n${rest.map(f => `[file: ${f}]`).join('\n')}` : a.text,
      attachment: inboundAttachment(first),
      key: a.key,
    }
  }
  if (a.kind === 'roster') {
    try {
      await postReply(chatId, a.body, [], null, true)
      chatE2E.delivered(a.key)
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `encrypted chat: ${what} changed the device list; the new list went to every device`)
    } catch (err) {
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `encrypted chat: ${what} changed the device list, but posting it failed (offered again): ${String(err).slice(0, 160)}`)
      return 'retry'
    }
    return null
  }
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `encrypted chat: ${what} dropped, ${a.kind === 'replay' ? 'a replay' : 'refused'}: ${a.why}`)
  if (a.kind === 'refuse' && chatE2E.noticeDue(chatId)) {
    void sendDashboardReply({ chat_id: chatId, text: E2E_REFUSED_TEXT }).catch(() => {})
  }
  return null
}

// DIVE-7440: nobody could tell whether the chat is encrypted. The message is
// not passed on (it may be ciphertext, or plaintext the API should never have
// carried). The notice is a fixed sentence, so sending it in the clear leaks
// nothing; in an encrypted chat the API refuses it, and the log keeps the why.
function refuseUnknownE2E(chatId: string, what: string, err: unknown): void {
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `encrypted chat: ${what} held, not delivered: ${String(err).slice(0, 200)}`)
  if (chatE2E.noticeDue(chatId)) void postReply(chatId, E2E_UNKNOWN_TEXT, [], null, false).catch(() => {})
}

// DIVE-7098: a hands-free clip the app asked this box to hear (chatonly.ts).
// The words go back to the API and nowhere else; null when it could not hear.
const hearFile: Hear = async (bin, args, timeoutMs) => {
  try {
    return { code: 0, out: (await promisify(execFile)(bin, args, { timeout: timeoutMs })).stdout }
  } catch (err) {
    return { code: typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1, out: '' }
  }
}

/**
 * DIVE-7443: a clip in an encrypted chat. The app uploads it as a sealed voice
 * note (its envelope at job.path, the audio a sealed blob that envelope names),
 * so only an approved device can have sent it. It is opened and heard here; the
 * words go back sealed to every approved device. The API gets ciphertext, ""
 * for a clip with no words, or null. Nothing reaches the session: the app sends
 * the note itself once it has read the words.
 */
async function hearSealedClip(job: HearJob): Promise<string | null> {
  await ensureInboundFile(job.path)
  let raw: string
  try { raw = readFileSync(job.path, 'utf8') } catch { return null }
  try { unlinkSync(job.path) } catch {}
  const env = parseEnvelope(raw)
  if (!env) return null
  const a = await chatE2E.admit(raw, env.h.c)
  if (a.kind !== 'deliver') return null
  try {
    const audio = a.files.find(f => isAudioPath(f))
    const text = audio ? await hearText(audio, hearFile, TRANSCRIBE) : null
    if (!text) return text
    return (await chatE2E.sealReply(env.h.c, text, [], null, OUTBOX_DIR)).body
  } catch {
    return null
  } finally {
    for (const f of a.files) { try { unlinkSync(f) } catch {} }
  }
}

async function hearClip(job: HearJob): Promise<void> {
  const t0 = Date.now()
  // DIVE-7440: when nobody can tell whether the chat is encrypted, the clip is
  // not heard: words in the clear could land in an encrypted chat.
  let sealed: boolean | null
  try { sealed = await e2eOn() } catch { sealed = null }
  let text: string | null
  if (sealed === null) {
    try { unlinkSync(job.path) } catch {}
    text = null
  } else if (sealed) {
    text = await hearSealedClip(job)
  } else {
    await ensureInboundFile(job.path)
    text = existsSync(job.path) ? await hearText(job.path, hearFile, TRANSCRIBE) : null
  }
  try {
    const res = await authedFetch(`${API_BASE}/server/selfhost/heard`, 'heard', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: AGENT, id: job.id, text }),
    })
    void res.text().catch(() => '')
    const what = text === null ? 'could not hear' : !text ? 'no words' : sealed ? 'words, sealed' : `${text.split(' ').length} words`
    noteChatFile(`hands-free: heard ${job.path} in ${Date.now() - t0} ms (${what}; answer ${res.status})`)
  } catch (err) {
    noteChatFile(`hands-free: could not answer for ${job.path}: ${String(err).slice(0, 200)}`)
  }
}

async function putReplyFiles(paths: string[]): Promise<void> {
  for (const path of paths) {
    try {
      let res: Response
      if (RELAY) {
        res = await authedFetch(chatFileUrl(path), 'file put', {}, ['put', path])
      } else {
        const bytes = readFileSync(path)
        if (bytes.byteLength > CHAT_FILE_MAX_BYTES) throw new Error(`over ${CHAT_FILE_MAX_BYTES} bytes`)
        res = await authedFetch(chatFileUrl(path), 'file put', {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: bytes,
          signal: AbortSignal.timeout(RELAY_FILE_TIMEOUT_MS),
        }, ['put', path])
      }
      const detail = await res.text().catch(() => '')
      if (!res.ok) throw new Error(`${res.status} ${detail.slice(0, 160)}`)
    } catch (err) {
      noteChatFile(`chat-only: could not send ${path}: ${String(err).slice(0, 200)}`)
    }
  }
}

// One long-poll loop per process, started at boot on a chat-only box and again
// by any plain poll that gets through (a box linked, or re-linked after an
// unlink stopped the loop with a 401, while this process ran).
let longPollRunning = false
function ensureLongPoll(): void {
  if (longPollRunning || !selfHeld()) return
  longPollRunning = true
  recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `chat-only box: long poll on (wait=${LONG_POLL_WAIT_S})`)
  void runLongPoll({
    poll: () => drainPending(LONG_POLL_WAIT_S),
    active: selfHeld,
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    baseBackoffMs: LONG_POLL_BACKOFF_MS,
    maxBackoffMs: 60 * LONG_POLL_BACKOFF_MS,
  }).then(why => {
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `chat-only box: long poll off (${why === 'auth' ? 'the API refused the box token' : 'not chat-only any more'})`)
  }).catch(err => {
    recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `chat-only box: long poll died: ${String(err).slice(0, 160)}`)
  }).finally(() => { longPollRunning = false })
}

// --- Outbound: reply tool -> control-plane messages API --------------------

// DIVE-7347: Grok gets no tools here. Its plain-text answer IS the reply, so a
// reply tool would only let it answer twice.
// DIVE-7603: voice is offered only where 5dive-speak exists (voicereply.ts).
// DIVE-8649 `loaded` (labs file): the reply tool is never deferred behind tool
// search, so a new session's first answer does not search for it first.
mcp.setRequestHandler(ListToolsRequestSchema, async () => {
  if (GROK) return { tools: [] }
  if (CHAT_ONLY_AGENT) return { tools: [chatOnlyAgentReplyTool()] }
  const alwaysLoad = readVoiceLabs(VOICE_LABS_FILE).has('loaded')
  return {
    tools: [
      withAlwaysLoad(replyTool(existsSync(SPEAK)), alwaysLoad),
      withAlwaysLoad(reactTool(), alwaysLoad),
      withAlwaysLoad(editMessageTool(), alwaysLoad),
    ],
  }
})

/** Claude Code reads a tool's `_meta` "anthropic/alwaysLoad": true keeps it out of tool search. Off: the tool as it was. */
function withAlwaysLoad<T extends object>(tool: T, on: boolean): T {
  return on ? { ...tool, _meta: { 'anthropic/alwaysLoad': true } } : tool
}

const FFMPEG = process.env.DASHBOARD_FFMPEG ?? (['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(p => existsSync(p)) ?? 'ffmpeg')
const runFile: Run = async (bin, args, timeoutMs) => { await promisify(execFile)(bin, args, { timeout: timeoutMs }) }
// DIVE-6550: ffprobe ships beside ffmpeg (DASHBOARD_FFPROBE is the test seam).
const FFPROBE = process.env.DASHBOARD_FFPROBE ?? FFMPEG.replace(/ffmpeg$/, 'ffprobe')
const probeFile: Probe = async (bin, args, timeoutMs) => (await promisify(execFile)(bin, args, { timeout: timeoutMs })).stdout
const SPEAK = process.env.DASHBOARD_SPEAK ?? '/usr/local/bin/5dive-speak'

type ReplyArgs = { chat_id?: unknown; text?: unknown; files?: unknown; buttons?: unknown; voice?: unknown; question?: ChatQuestion | null; link?: ChatLink | null; part?: VoicePart }
type ReactArgs = { chat_id?: unknown; message_id?: unknown; emoji?: unknown; remove?: unknown }
type EditArgs = { chat_id?: unknown; message_id?: unknown; text?: unknown }

// DIVE-6549: `voice: true` speaks the reply here, so answering a voice note is
// one tool call where it was three model rounds (reply, run 5dive-speak, reply
// again with the file), each 2-3 s on a big model. The text has already gone
// when this runs, so a voice note that fails costs the voice and never the
// answer; the agent is told so it can say one line about it (DIVE-6440).
// DIVE-7603: never invites a retry. No 5dive-speak: not tried, and the agent
// is told to drop voice. A failure: one text line, then a cooldown in which a
// voice request is skipped (voicereply.ts), so a small model cannot loop on it.
let voiceFailedAt = 0

// DIVE-8649: lodar's test version (voicefast.ts). Off unless this box's labs
// file says so; then the speech can start before the text is posted, and each
// voice reply's stage timings go to voice-timing.log beside lifecycle.log.
const VOICE_LABS_FILE = process.env.DASHBOARD_VOICE_LABS ?? VOICE_LABS_FILE_DEFAULT
const VOICE_TIMING_FILE = join(STATE_DIR, 'voice-timing.log')
const voiceClock = makeVoiceClock()

/** A spoken reply's file, or the tool-result line for one that was not made. */
type Speech = { ogg: string } | { skip: string }

/** One voice reply in flight: its text, when each stage began, and its speech once started. */
type VoiceReply = {
  text: string
  chat: string
  labs: Set<VoiceLab>
  heardAt: number | null
  replyAt: number
  speakAt: number
  speech: Promise<Speech> | null
  /** `split`: the reply spoken in parts, first sentence first; each part's speech starts once the one before is made. */
  parts: Promise<Speech>[] | null
}

function makeSpeech(text: string): Promise<Speech> {
  const plan = voicePlan(existsSync(SPEAK), voiceFailedAt, Date.now())
  if (plan !== 'speak') return Promise.resolve({ skip: voiceSkippedNote(plan) })
  return (async (): Promise<Speech> => {
    try {
      const { stdout } = await promisify(execFile)(SPEAK, ['--', text], { timeout: 90_000 })
      const ogg = stdout.trim().split('\n').pop() ?? ''
      if (!ogg.startsWith('/') || !existsSync(ogg)) throw new Error('5dive-speak made no file')
      return { ogg }
    } catch (err) {
      const e = err as { code?: unknown; stderr?: unknown; message?: unknown }
      // Exit 3: the owner switched voice replies off. Text only, and no apology.
      if (e.code === 3) return { skip: 'voice replies are switched off on this server: the text went, say nothing about voice.' }
      voiceFailedAt = Date.now()
      const why = String(e.stderr || e.message || err).trim().split('\n').pop() ?? 'unknown'
      return { skip: voiceFailedOnce(why) }
    }
  })()
}

/** A voice reply's start, or null for any other reply. With `fast` on, its speech starts here. */
function startVoiceReply(args: ReplyArgs): VoiceReply | null {
  const text = typeof args.text === 'string' ? args.text : ''
  if (args.voice !== true || !text.trim()) return null
  const chat = typeof args.chat_id === 'string' && args.chat_id ? args.chat_id : 'dashboard'
  const now = Date.now()
  const labs = readVoiceLabs(VOICE_LABS_FILE)
  const v: VoiceReply = { text, chat, labs, heardAt: voiceClock.take(chat, now), replyAt: now, speakAt: 0, speech: null, parts: null }
  const pieces = labs.has('split') ? splitFirstSentence(text) : null
  if (pieces) {
    v.speakAt = now
    const first = makeSpeech(pieces[0])
    // One at a time, so the first part has the box to itself; no second try after a part that was not made.
    v.parts = [first, first.then(s => ('ogg' in s ? makeSpeech(pieces[1]) : s))]
  } else if (labs.has('fast') || labs.has('split')) {
    v.speakAt = now
    v.speech = makeSpeech(text)
  }
  return v
}

/** A voice reply whose text was not sent: its early speech is thrown away, never posted. */
function dropVoiceReply(v: VoiceReply | null): void {
  for (const p of [v?.speech, ...(v?.parts ?? [])]) void p?.then(dropSpeech)
}

function dropSpeech(s: Speech): void {
  if ('ogg' in s) { try { unlinkSync(s.ogg) } catch {} }
}

/** An encrypted chat keeps no part tags (the API keeps its envelope only): its parts are dropped and the reply is spoken whole. */
function unsplitVoiceReply(v: VoiceReply | null): void {
  if (!v?.parts) return
  for (const p of v.parts) void p.then(dropSpeech)
  v.parts = null
}

// DIVE-6549: `voice: true` speaks the reply here, so answering a voice note is
// one tool call where it was three model rounds (reply, run 5dive-speak, reply
// again with the file), each 2-3 s on a big model. The text has already gone
// when this runs, so a voice note that fails costs the voice and never the
// answer; the agent is told so it can say one line about it (DIVE-6440).
// DIVE-7603: never invites a retry. No 5dive-speak: not tried, and the agent
// is told to drop voice. A failure: one text line, then a cooldown in which a
// voice request is skipped (voicereply.ts), so a small model cannot loop on it.
async function speakReply(v: VoiceReply): Promise<string> {
  const textAt = Date.now()
  if (v.parts) return speakParts(v, v.parts, textAt)
  if (!v.speech) {
    v.speakAt = textAt
    v.speech = makeSpeech(v.text)
  }
  const s = await v.speech
  const spokeAt = Date.now()
  let sentAt: number | null = null
  const timed = () => {
    if (!v.labs.size) return
    appendVoiceTiming(VOICE_TIMING_FILE, voiceTimingLine({
      chat: v.chat, fast: v.labs.has('fast') || v.labs.has('split'), heardAt: v.heardAt, replyAt: v.replyAt, textAt, speakAt: v.speakAt, spokeAt, sentAt,
    }))
  }
  if ('skip' in s) { timed(); return s.skip }
  try {
    const sent = `voice note ${await sendDashboardReply({ chat_id: v.chat, files: [s.ogg] })}`
    sentAt = Date.now()
    voiceFailedAt = 0
    return sent
  } catch (err) {
    voiceFailedAt = Date.now()
    return voiceFailedOnce(String(err))
  } finally {
    try { unlinkSync(s.ogg) } catch {}
    timed()
  }
}

/**
 * DIVE-8649 `split`: each part is posted as soon as it is made, in order, tagged
 * with its turn so the app plays them one after the other and drops a late part
 * of an older turn. A part that is not made or not posted ends the reply there;
 * the parts after it are thrown away, never posted out of order.
 */
async function speakParts(v: VoiceReply, parts: Promise<Speech>[], textAt: number): Promise<string> {
  const turn = randomUUID().replace(/-/g, '').slice(0, 12)
  let spokeAt = 0
  let firstSentAt: number | null = null
  let sentAt: number | null = null
  let out = ''
  let i = 0
  for (; i < parts.length; i++) {
    const s = await parts[i]
    if (i === 0) spokeAt = Date.now()
    if ('skip' in s) { out = s.skip; break }
    try {
      await sendDashboardReply({ chat_id: v.chat, files: [s.ogg], part: { turn, n: i + 1, of: parts.length } })
      sentAt = Date.now()
      if (i === 0) firstSentAt = sentAt
      voiceFailedAt = 0
    } catch (err) {
      voiceFailedAt = Date.now()
      out = voiceFailedOnce(String(err))
      break
    } finally {
      dropSpeech(s)
    }
  }
  for (const p of parts.slice(i + 1)) void p.then(dropSpeech)
  if (v.labs.size) {
    appendVoiceTiming(VOICE_TIMING_FILE, voiceTimingLine({
      chat: v.chat, fast: true, heardAt: v.heardAt, replyAt: v.replyAt, textAt, speakAt: v.speakAt, spokeAt, sentAt, firstSentAt, parts: parts.length,
    }))
  }
  if (out) return out
  return `voice note sent in ${parts.length} parts`
}

/**
 * POST one outbound message. `e2e`: the body is an envelope (DIVE-6876), the
 * metadata says so, and the relay gets its own op, so a relay without it
 * refuses rather than posting the envelope as a plain message.
 */
// DIVE-7713: how long a 429/5xx'd reply keeps trying; 0 = one try (tests of the paths behind a failed post).
const REPLY_RETRY_MS = (() => {
  const n = Number(process.env.DASHBOARD_REPLY_RETRY_MS)
  return process.env.DASHBOARD_REPLY_RETRY_MS !== undefined && Number.isFinite(n) && n >= 0 ? n : REPLY_RETRY_BUDGET_MS
})()

async function postReply(chatId: string, body: string, files: string[], q: ChatQuestion | null, e2e: boolean, part: VoicePart | null = null, link: ChatLink | null = null): Promise<Response> {
  // DIVE-7713: one key for every try of this reply, so a retry after a 5xx the
  // server had in fact stored answers that row instead of posting it twice.
  const replyKey = RELAY ? '' : `r-${randomUUID().replace(/-/g, '')}`
  const init: RequestInit = {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      agent: AGENT,
      body,
      metadata: {
        chat_id: chatId,
        ...(files.length ? { files } : {}),
        ...(q ? { question: q } : {}),
        // DIVE-9861: a clear chat's link rides in metadata, never in the text a push shows.
        ...(link && !e2e ? { link } : {}),
        ...(e2e ? { e2e: { v: 1 } } : {}),
        ...(replyKey ? { reply_key: replyKey } : {}),
        ...(part ? { voice_part: part } : {}),
      },
    }),
  }
  const relayOp = e2e ? ['event-e2e', chatId, body, ...files] : q ? askRelayOp(chatId, body, q) : ['event', chatId, body, ...files]
  const res = await sendReplyWithRetry(() => authedFetch(`${API_BASE}/server/messages/event`, 'outbound reply', init, relayOp), {
    keyed: !!replyKey,
    budgetMs: REPLY_RETRY_MS,
    onRetry: (why, waitMs, attempt) =>
      recordLifecycle(STATE_DIR, 'delivery', 'dashboard', `outbound reply got ${why}; retry ${attempt} in ${Math.round(waitMs / 1000)}s`),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`dashboard reply failed: control plane returned ${res.status} ${detail.slice(0, 200)}`)
  }
  return res
}

async function sendDashboardReply(args: ReplyArgs): Promise<string> {
  // DIVE-9253: every reply path, the model's and the outbox's, drops files and voice.
  if (CHAT_ONLY_AGENT) args = chatOnlyAgentArgs(args)
  const voice = startVoiceReply(args)
  try {
    return await sendReplyAndVoice(args, voice)
  } catch (err) {
    dropVoiceReply(voice)
    throw err
  }
}

async function sendReplyAndVoice(args: ReplyArgs, voice: VoiceReply | null): Promise<string> {
  const rawText = typeof args.text === 'string' ? args.text : ''
  const chatId = typeof args.chat_id === 'string' && args.chat_id ? args.chat_id : 'dashboard'
  // Attached files must be readable by the dashboard's file server, which
  // runs as the `claude` user — a path inside this agent's 0700 home dir
  // downloads as "failed" in the chat (lodar hit exactly that). Copy each
  // file into the shared group-writable outbox and attach the copy; if the
  // copy fails (outbox missing on an old box), fall back to the original
  // path so behavior degrades to today's, not worse.
  const rawFiles = Array.isArray(args.files)
    ? args.files.filter((f): f is string => typeof f === 'string' && f.startsWith('/')).slice(0, 10)
    : []
  const copied = rawFiles.map(f => {
    try {
      const dest = join(OUTBOX_DIR, `${AGENT}-${Date.now()}-${f.split('/').pop() ?? 'file'}`)
      copyFileSync(f, dest)
      chmodSync(dest, 0o664)
      return dest
    } catch (err) {
      process.stderr.write(`dashboard channel: outbox copy failed for ${f}: ${err}\n`)
      return f
    }
  })
  // DIVE-6544: a voice note goes to the web as an MP3 a browser plays (voicenote.ts).
  const files = await Promise.all(copied.map(async f => {
    if (!f.startsWith(`${OUTBOX_DIR}/`)) return f
    const web = await webPlayable(f, runFile, FFMPEG)
    if (web !== f) { try { chmodSync(web, 0o664) } catch {} }
    // DIVE-6550: the length rides in the name, so the web chat shows it without downloading the note.
    if (!isAudioPath(web)) return web
    const seconds = await audioSeconds(web, probeFile, FFPROBE)
    const named = seconds ? withLengthName(web, seconds) : web
    if (named === web) return web
    try { renameSync(web, named); return named } catch { return web }
  }))
  const text = replyBody(rawText, files)
  const question = args.question ?? buttonsToQuestion(args.buttons) ?? null
  const link = args.link ?? null
  // DIVE-6876: an encrypted chat seals the reply, its files and its buttons;
  // a reply that cannot be sealed fails here and nothing is sent.
  // DIVE-7440: and so does one where nobody can tell whether the chat is encrypted.
  let on: boolean
  try { on = await e2eOn() } catch (err) {
    dropPlainCopies([...copied, ...files], OUTBOX_DIR)
    throw new Error(`reply not sent: ${String(err).slice(0, 200)}. It was not sent unencrypted either.`)
  }
  if (on) {
    let sealed: { body: string; files: string[] }
    try {
      sealed = await chatE2E.sealReply(chatId, text, files, question, OUTBOX_DIR, link)
    } finally {
      dropPlainCopies([...copied, ...files], OUTBOX_DIR)
    }
    // DIVE-7503: a chat-only box posts the sealed blobs to the API; on a 5dive
    // server the box's file server hands them out from the outbox, as it does
    // any reply file, so a standard seat there sends them through `event-e2e`.
    if (selfHeld()) await putReplyFiles(sealed.files)
    let res: Response
    try {
      res = await postReply(chatId, sealed.body, sealed.files, null, true)
    } catch (err) {
      for (const b of sealed.files) { try { unlinkSync(b) } catch {} }
      // A relay from before DIVE-7502 has no `event-e2e`: refused, never resent in the clear.
      if (RELAY && /allows only/.test(String(err))) {
        throw new Error('reply not sent: this server cannot send encrypted replies yet (sudo 5dive self-update brings it). It was not sent unencrypted either.')
      }
      throw err
    }
    const j = (await res.json().catch(() => null)) as { id?: number } | null
    const sentLine = `sent encrypted (id: ${j?.id ?? '?'})`
    if (!voice) return sentLine
    unsplitVoiceReply(voice)
    return `${sentLine}\n${await speakReply(voice)}`
  }
  // DIVE-6816: on a chat-only box the API cannot read this box's outbox, so
  // every copy there (a voice note's OGG and its MP3 too) is posted first; the
  // reply's metadata.files stays these same paths.
  if (selfHeld()) {
    const held = [...new Set([...copied, ...files])].filter(f => f.startsWith(`${OUTBOX_DIR}/`) && existsSync(f))
    await putReplyFiles(held)
  }

  // DIVE-5894: the relay attaches only a copy in the outbox (root refuses any
  // other path), so a file whose copy failed is left off rather than failing
  // the whole reply.
  const sent = RELAY ? files.filter(f => f.startsWith(`${OUTBOX_DIR}/`)) : files
  if (sent.length !== files.length) {
    process.stderr.write(`dashboard channel: ${files.length - sent.length} file(s) not in ${OUTBOX_DIR} left off the reply\n`)
  }
  // DIVE-6715: a question (hooks/pretool-question.ts) rides in metadata, which
  // the app draws as buttons. A relay from before the `ask` op refuses it; the
  // question then goes as numbered lines, which the person answers by typing.
  let res: Response
  try {
    // DIVE-9861: the relay's fixed ops carry no link; only a direct post does.
    if (link && RELAY) process.stderr.write('dashboard channel: a link cannot cross the relay in a clear chat; sent without it\n')
    res = await postReply(chatId, text, sent, question, false, args.part ?? null, link)
  } catch (err) {
    // DIVE-10004: a relay from before one-button asks refuses a lone option the same way.
    if (!question || !RELAY || !/allows only|label\/description pairs/.test(String(err))) throw err
    process.stderr.write(`dashboard channel: this relay cannot carry this question (5dive self-update brings it); question sent as text\n`)
    res = await postReply(chatId, numberedText(text, question), sent, null, false)
  }
  // DIVE-11151: a clear chat only (an encrypted one returned above); never waits on Telegram.
  if (rawText.trim()) void connectorMirror.replied(chatId, rawText).catch(() => {})
  const j = (await res.json().catch(() => null)) as { id?: number } | null
  const sentLine = `sent (id: ${j?.id ?? '?'})`
  if (!voice) return sentLine
  return `${sentLine}\n${await speakReply(voice)}`
}

async function sendDashboardReaction(args: ReactArgs): Promise<string> {
  const chatId = typeof args.chat_id === 'string' && args.chat_id ? args.chat_id : 'dashboard'
  const messageId = parseMessageId(args.message_id)
  if (!messageId) throw new Error('react requires a positive numeric message_id.')
  const remove = args.remove === true
  const emoji = typeof args.emoji === 'string' ? args.emoji.trim() : ''
  if (!remove && !emoji) throw new Error('react requires a non-empty emoji.')
  const init: RequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      agent: AGENT,
      chat_id: chatId,
      message_id: Number(messageId),
      emoji,
      ...(remove ? { remove: true } : {}),
    }),
  }
  let res: Response
  try {
    res = await authedFetch(`${API_BASE}/server/messages/react`, 'reaction', init, reactRelayOp(chatId, messageId, emoji, remove))
  } catch (err) {
    if (RELAY && /allows only/.test(String(err))) {
      throw new Error('reaction not sent: this server cannot send reactions yet (sudo 5dive self-update brings it).')
    }
    throw err
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`dashboard react failed: control plane returned ${res.status} ${detail.slice(0, 200)}`)
  }
  return remove ? `removed reaction on message ${messageId}` : `reacted ${emoji} on message ${messageId}`
}

async function sendDashboardEdit(args: EditArgs): Promise<string> {
  const chatId = typeof args.chat_id === 'string' && args.chat_id ? args.chat_id : 'dashboard'
  const messageId = parseMessageId(args.message_id)
  if (!messageId) throw new Error('edit_message requires a positive numeric message_id.')
  const text = typeof args.text === 'string' ? args.text : ''
  if (!text.trim()) throw new Error('edit_message requires non-empty text.')
  let on: boolean
  try { on = await e2eOn() } catch (err) {
    throw new Error(`edit not sent: ${String(err).slice(0, 200)}. It was not sent unencrypted either.`)
  }
  let body = text
  if (on) {
    const sealed = await chatE2E.sealReply(chatId, text, [], null, OUTBOX_DIR, null)
    body = sealed.body
  }
  const init: RequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      agent: AGENT,
      chat_id: chatId,
      message_id: Number(messageId),
      body,
      ...(on ? { metadata: { e2e: { v: 1 } } } : {}),
    }),
  }
  let res: Response
  try {
    res = await authedFetch(`${API_BASE}/server/messages/edit`, 'edit message', init, editRelayOp(chatId, messageId, body, on))
  } catch (err) {
    if (RELAY && /allows only/.test(String(err))) {
      throw new Error('edit not sent: this server cannot edit messages yet (sudo 5dive self-update brings it).')
    }
    throw err
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`dashboard edit failed: control plane returned ${res.status} ${detail.slice(0, 200)}`)
  }
  return on ? `edited encrypted (id: ${messageId})` : `edited (id: ${messageId})`
}

mcp.setRequestHandler(CallToolRequestSchema, async req => {
  if (req.params.name === 'reply') {
    const args = (req.params.arguments ?? {}) as ReplyArgs
    // DIVE-6862: the model's own reply only. The outbox (Codex dispatcher
    // replies, StopFailure notices, the stop hook's relay) calls
    // sendDashboardReply directly and is never capped.
    const tooLong = replyTooLong(args.text)
    if (tooLong) return { content: [{ type: 'text', text: tooLong }], isError: true }
    const result = await sendDashboardReply(args)
    // DIVE-7351: an answered web-chat message needs no "did not answer" notice.
    agyBridge?.watch.replied(String(args.chat_id ?? 'dashboard'))
    return { content: [{ type: 'text', text: result }] }
  }
  if (req.params.name === 'react') {
    const args = (req.params.arguments ?? {}) as ReactArgs
    const result = await sendDashboardReaction(args)
    agyBridge?.watch.replied(String(args.chat_id ?? 'dashboard'))
    return { content: [{ type: 'text', text: result }] }
  }
  if (req.params.name === 'edit_message') {
    const args = (req.params.arguments ?? {}) as EditArgs
    const tooLong = replyTooLong(args.text)
    if (tooLong) return { content: [{ type: 'text', text: tooLong }], isError: true }
    const result = await sendDashboardEdit(args)
    agyBridge?.watch.replied(String(args.chat_id ?? 'dashboard'))
    return { content: [{ type: 'text', text: result }] }
  }
  throw new Error(`unknown tool: ${req.params.name}`)
})

// One outbox reader for two writers: the Codex dispatcher's replies, and
// (DIVE-6714) this seat's StopFailure notices. Same file contract for both:
// { source: "dashboard", chat_id, text }, written atomically (tmp + rename).
const outboxBusy = new Set<string>()
function ingestOutboxFile(dir: string, name: string, what: string): void {
  const full = join(dir, name)
  if (!name.endsWith('.json') || outboxBusy.has(full)) return
  let obj: any
  try { obj = JSON.parse(readFileSync(full, 'utf8')) } catch { return }
  if (obj?.source !== 'dashboard' || !String(obj?.text ?? '').trim()) {
    process.stderr.write(`dashboard channel: invalid ${what} outbox file ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  outboxBusy.add(full)
  void sendDashboardReply({ chat_id: obj.chat_id, text: obj.text, files: obj.files, voice: voicesReply(obj), question: parseQuestion(obj.question), link: parseLink(obj.link) }).then(result => {
    if (result.includes('VOICE NOTE NOT SENT')) process.stderr.write(`dashboard channel: ${what} reply ${name}: ${result.split('\n').pop()}\n`)
    try { unlinkSync(full) } catch {}
  }).catch(err => {
    process.stderr.write(`dashboard channel: ${what} reply failed for ${name}: ${err}\n`)
    setTimeout(() => ingestOutboxFile(dir, name, what), 1_000).unref?.()
  }).finally(() => outboxBusy.delete(full))
}

function watchOutbox(dir: string, what: string): void {
  const drain = () => {
    try { for (const name of readdirSync(dir)) ingestOutboxFile(dir, name, what) } catch {}
  }
  drain()
  try {
    watch(dir, (_event, name) => { if (name) ingestOutboxFile(dir, String(name), what) })
    process.stderr.write(`dashboard channel: ${what} outbox watching ${dir}\n`)
  } catch (err) {
    process.stderr.write(`dashboard channel: ${what} outbox watch failed: ${err}\n`)
  }
  setInterval(drain, DISPATCHER_SWEEP_MS).unref?.()
}

function startDispatcherOutbox(): void {
  watchOutbox(DISPATCHER_OUTBOX_DIR, 'dispatcher')
}

let agyBridge: ReturnType<typeof startAgyDispatcher> | null = null

// DIVE-3752: same gap as buzz — this server ends in long-lived timers with no
// signal handler, no stdin handler and no exit path, so a severed parent chain
// leaves it running. The interval below is `.unref()`d, which does NOT save it:
// the MCP stdio transport holds stdin open and keeps the loop alive.
if (!DISPATCHER_ADAPTER) {
  installLifecycle({ channel: 'dashboard', stateDir: STATE_DIR })
  await mcp.connect(new StdioServerTransport())
} else if (GROK) {
  // Grok supervises this server like its Telegram one: it lives as long as the
  // Grok session that spawned it, over the MCP stdio it holds open.
  installLifecycle({ channel: 'dashboard', stateDir: STATE_DIR })
  process.stderr.write('dashboard channel: Grok web chat bridge active (DIVE-7347)\n')
  startDispatcherOutbox()
  startGrokDispatcher({
    inboxDir: DISPATCHER_INBOX_DIR,
    outboxDir: DISPATCHER_OUTBOX_DIR,
    sessionsRoot: process.env.DASHBOARD_GROK_SESSIONS ?? join(homedir(), '.grok', 'sessions'),
    pane: tmuxPane(process.env.DASHBOARD_GROK_SESSION ?? `agent-${AGENT}`),
    hears: () => existsSync(TRANSCRIBE),
    // Test seam: a JSON object of TurnTimings fields to shorten.
    timings: (() => {
      try { return { ...DEFAULT_TIMINGS, ...JSON.parse(process.env.DASHBOARD_GROK_TIMINGS ?? '{}') } } catch { return DEFAULT_TIMINGS }
    })(),
  })
  await mcp.connect(new StdioServerTransport())
} else if (AGY) {
  // agy supervises this server like its Telegram one, over the MCP stdio.
  installLifecycle({ channel: 'dashboard', stateDir: STATE_DIR })
  process.stderr.write('dashboard channel: Antigravity web chat bridge active (DIVE-7351)\n')
  startDispatcherOutbox()
  agyBridge = startAgyDispatcher({
    inboxDir: DISPATCHER_INBOX_DIR,
    outboxDir: DISPATCHER_OUTBOX_DIR,
    pane: tmuxPane(process.env.DASHBOARD_AGY_SESSION ?? `agent-${AGENT}`),
    hears: () => existsSync(TRANSCRIBE),
    // Test seams: a JSON object of AgyTimings fields to shorten, and the poll.
    timings: (() => {
      try { return { ...AGY_DEFAULT_TIMINGS, ...JSON.parse(process.env.DASHBOARD_AGY_TIMINGS ?? '{}') } } catch { return AGY_DEFAULT_TIMINGS }
    })(),
    ...(process.env.DASHBOARD_AGY_POLL_MS ? { pollMs: Number(process.env.DASHBOARD_AGY_POLL_MS) } : {}),
  })
  await mcp.connect(new StdioServerTransport())
} else if (HERMES || OPENCLAW) {
  // No MCP parent to outlive: the seat's start script supervises this process
  // and the unit's stop takes it down with the seat.
  process.stderr.write(`dashboard channel: ${RUNTIME} web chat bridge active (DIVE-7349), spool ${DISPATCHER_STATE_DIR}\n`)
  startDispatcherOutbox()
  if (OPENCLAW) {
    startOpenclawDispatcher({
      inboxDir: DISPATCHER_INBOX_DIR,
      outboxDir: DISPATCHER_OUTBOX_DIR,
      // DIVE-7730: a seat on an office AI sets a longer turn (the box's start
      // exports 1800): on a CPU the first answer took ~30 min, past the 600 s default.
      run: openclawTurn(process.env.DASHBOARD_OPENCLAW_BIN ?? '/home/claude/.local/bin/openclaw', join(DISPATCHER_STATE_DIR, 'turns'),
        openclawTurnTimeoutS(process.env.DASHBOARD_OPENCLAW_TURN_TIMEOUT_S)),
      // Test seam: shorten the boot-time retry.
      ...(process.env.DASHBOARD_OPENCLAW_RETRY_MS ? { retryMs: Number(process.env.DASHBOARD_OPENCLAW_RETRY_MS) } : {}),
      // DIVE-8177: the OpenClaw 5dive channel answers inside the gateway and marks the spool; one reader only.
      standDown: () => readerActive(DISPATCHER_STATE_DIR, 'openclaw'),
    })
  }
} else if (CLI_RUNTIME) {
  // No MCP parent here either: the seat's start script supervises this process.
  const runtime = PI ? 'pi' : 'opencode'
  process.stderr.write(`dashboard channel: ${runtime} web chat bridge active (DIVE-7348), spool ${DISPATCHER_STATE_DIR}\n`)
  startDispatcherOutbox()
  startCliDispatcher({
    runtime,
    inboxDir: DISPATCHER_INBOX_DIR,
    outboxDir: DISPATCHER_OUTBOX_DIR,
    run: cliTurn({
      runtime,
      bin: process.env.DASHBOARD_CLI_BIN ?? `/home/claude/.local/bin/${runtime}`,
      stateDir: DISPATCHER_STATE_DIR,
      // The seat's work folder (5dive-agent-start exports it), so a turn works where the seat does.
      cwd: process.env.DASHBOARD_AGENT_WORKDIR || process.cwd(),
      timeoutS: cliTurnTimeoutS(process.env.DASHBOARD_CLI_TURN_TIMEOUT_S),
      log: line => process.stderr.write(line + '\n'),
    }),
    standDown: () => readerActive(DISPATCHER_STATE_DIR, runtime),
  })
} else {
  process.stderr.write('dashboard channel: app-server dispatcher adapter active; native MCP delivery is not running\n')
  startDispatcherOutbox()
}
// Claude Code registers channel-notification handling shortly AFTER the MCP
// connection comes up ("Channel notifications registered", ~20-50ms later) —
// a notification pushed inside that window is silently dropped (observed
// live: a pending-drain at connect+0ms acked a message the session never
// displayed). No ready signal is exposed, so give the harness a generous
// head start before the first drains. Mid-session paths (fs.watch, sweeps)
// are unaffected.
setTimeout(() => {
  if (!DISPATCHER_ADAPTER) {
    watchOutbox(NOTICE_OUTBOX_DIR, 'notice')
    setInterval(pollWorkStatus, 1_000).unref?.()
  } else if (CODEX_CHAT_STATUS) {
    setInterval(pollWorkStatus, 1_000).unref?.()
  }
  startAgentInbox()
  startCollectNowWatch()
  void drainPending()
  ensureLongPoll()
}, DISPATCHER_ADAPTER ? 0 : 5_000)
setInterval(() => void drainPending(), 5 * 60_000).unref()
