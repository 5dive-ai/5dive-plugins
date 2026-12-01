// plugins/telegram-codex/discord/adapter.ts — the Discord adapter the Codex
// dispatcher spawns for channels=discord (DIVE-9658). The contract and the
// gate are in core.ts.
//
// A small Discord gateway client on Bun's built-in WebSocket plus the REST API
// by fetch: no discord.js, so the shared telegram-codex install needs nothing
// new and a local-only box runs it as is.
//
// Env: CODEX_DISPATCHER_STATE_DIR (the dispatcher sets it), DISCORD_STATE_DIR
// (default ~/.codex/channels/discord: .env with DISCORD_BOT_TOKEN, access.json),
// DISCORD_API_BASE and DISCORD_GATEWAY_URL (tests point them at a fake).

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import {
  type DiscordMessage, gate, pairingText, readAccess, readToken, splitMessage, startOutbox, writeAccess, writeDispatchInbox,
} from './core.ts'

const STATE_DIR = process.env.CODEX_DISPATCHER_STATE_DIR ?? join(homedir(), '.codex', 'channels', 'dispatcher')
const DISCORD_DIR = process.env.DISCORD_STATE_DIR ?? join(homedir(), '.codex', 'channels', 'discord')
const ACCESS_FILE = join(DISCORD_DIR, 'access.json')
const APPROVED_DIR = join(DISCORD_DIR, 'approved')
const API = (process.env.DISCORD_API_BASE ?? 'https://discord.com/api/v10').replace(/\/+$/, '')
const GATEWAY = process.env.DISCORD_GATEWAY_URL ?? 'wss://gateway.discord.gg/?v=10&encoding=json'
// GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT (privileged: on in the Developer Portal).
export const INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 15)
const MAX_FILE_BYTES = 10 * 1024 * 1024

const log = (line: string) => process.stderr.write(`discord: ${line}\n`)

const TOKEN = readToken(DISCORD_DIR)
if (!TOKEN) {
  log(`no bot token (DISCORD_BOT_TOKEN in ${join(DISCORD_DIR, '.env')}); set it with: sudo 5dive agent config <name> set discord.token=<token>`)
  process.exit(1)
}
mkdirSync(DISCORD_DIR, { recursive: true, mode: 0o700 })

async function api(method: string, path: string, body?: unknown | FormData): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const form = body instanceof FormData
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bot ${TOKEN}`, ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), 'User-Agent': 'DiscordBot (https://5dive.ai, 1)' },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
    })
    if (res.status === 429 && attempt < 3) {
      const j: any = await res.json().catch(() => ({}))
      await Bun.sleep(Math.min(Number(j?.retry_after ?? 1) * 1000, 30_000))
      continue
    }
    const text = await res.text()
    if (!res.ok) throw new Error(`Discord ${method} ${path} said ${res.status}: ${text.slice(0, 200)}`)
    return text ? JSON.parse(text) : null
  }
}

/** Post an answer: text split to Discord's 2000-character limit, files on the last message. */
async function send(channelId: string, text: string, files: string[]): Promise<void> {
  const parts = splitMessage(text)
  const ok: string[] = []
  const skipped: string[] = []
  for (const f of files.slice(0, 10)) {
    try { if (statSync(f).isFile() && statSync(f).size <= MAX_FILE_BYTES) { ok.push(f); continue } } catch {}
    skipped.push(basename(f))
  }
  if (skipped.length) parts.push(`(not sent: ${skipped.join(', ')}; missing or over 10 MB)`)
  if (!parts.length && ok.length) parts.push('')
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1
    if (last && ok.length) {
      const form = new FormData()
      form.append('payload_json', JSON.stringify({ content: parts[i], allowed_mentions: { parse: [] } }))
      ok.forEach((f, n) => form.append(`files[${n}]`, new Blob([readFileSync(f)]), basename(f)))
      await api('POST', `/channels/${channelId}/messages`, form)
    } else {
      await api('POST', `/channels/${channelId}/messages`, { content: parts[i], allowed_mentions: { parse: [] } })
    }
  }
}

let botId = ''
function onMessage(msg: DiscordMessage): void {
  const access = readAccess(ACCESS_FILE)
  const before = JSON.stringify(access.pending)
  const v = gate(msg, botId, access)
  if (JSON.stringify(access.pending) !== before) {
    try { writeAccess(ACCESS_FILE, access) } catch (e) { log(`could not write ${ACCESS_FILE}: ${e}`) }
  }
  if (v.kind === 'drop') return
  if (v.kind === 'pair') {
    if (v.reply) void api('POST', `/channels/${msg.channel_id}/messages`, { content: pairingText(v.code) }).catch(e => log(`pairing reply failed: ${e}`))
    return
  }
  try {
    const m = writeDispatchInbox(STATE_DIR, msg, v.group)
    log(`queued ${m.id} from ${msg.author.id}`)
    void api('POST', `/channels/${msg.channel_id}/typing`).catch(() => {})
  } catch (e) { log(`could not queue a message: ${e}`) }
}

// `5dive agent pair` drops approved/<senderId> (content: the DM channel id); say so, once.
function sweepApproved(): void {
  let names: string[] = []
  try { names = readdirSync(APPROVED_DIR) } catch { return }
  for (const n of names) {
    const f = join(APPROVED_DIR, n)
    let chat = ''
    try { chat = readFileSync(f, 'utf8').trim() } catch { continue }
    try { unlinkSync(f) } catch {}
    if (/^\d{5,25}$/.test(chat)) void api('POST', `/channels/${chat}/messages`, { content: "You're paired. Say hi." }).catch(e => log(`paired note failed: ${e}`))
  }
}

// ── the gateway ─────────────────────────────────────────────────────────────
let seq: number | null = null
let sessionId = ''
let resumeUrl = ''
let ws: WebSocket | null = null
let beat: ReturnType<typeof setInterval> | null = null
let acked = true
let backoff = 1000
// Close codes that a reconnect cannot fix: a bad token, a disallowed intent.
const FATAL: Record<number, string> = {
  4004: 'the bot token was refused; set a new one with: sudo 5dive agent config <name> set discord.token=<token>',
  4013: 'invalid intents',
  4014: 'Discord refused the Message Content intent; turn it on for this bot in the Developer Portal (Bot → Privileged Gateway Intents)',
}

function connect(resume: boolean): void {
  const url = resume && resumeUrl ? `${resumeUrl}${resumeUrl.includes('?') ? '' : '/?v=10&encoding=json'}` : GATEWAY
  const sock = new WebSocket(url)
  ws = sock
  sock.onmessage = ev => {
    let p: any
    try { p = JSON.parse(String(ev.data)) } catch { return }
    if (typeof p?.s === 'number') seq = p.s
    switch (p?.op) {
      case 10: { // HELLO
        if (beat) clearInterval(beat)
        acked = true
        const every = Number(p.d?.heartbeat_interval) || 41_250
        beat = setInterval(() => {
          if (!acked) { log('no heartbeat ack, reconnecting'); try { sock.close(4000) } catch {} ; return }
          acked = false
          sock.send(JSON.stringify({ op: 1, d: seq }))
        }, every)
        if (resume && sessionId) sock.send(JSON.stringify({ op: 6, d: { token: TOKEN, session_id: sessionId, seq } }))
        else sock.send(JSON.stringify({ op: 2, d: { token: TOKEN, intents: INTENTS, properties: { os: 'linux', browser: '5dive', device: '5dive' } } }))
        break
      }
      case 11: acked = true; break
      case 1: sock.send(JSON.stringify({ op: 1, d: seq })); break
      case 7: try { sock.close(4000) } catch {} ; break // RECONNECT: resume
      case 9: // INVALID SESSION
        if (!p.d) { sessionId = ''; seq = null }
        setTimeout(() => { try { sock.close(4000) } catch {} }, 1000 + Math.random() * 4000)
        break
      case 0:
        if (p.t === 'READY') {
          sessionId = p.d?.session_id ?? ''
          resumeUrl = p.d?.resume_gateway_url ?? ''
          botId = String(p.d?.user?.id ?? '')
          backoff = 1000
          log(`ready as ${p.d?.user?.username ?? botId}`)
        } else if (p.t === 'RESUMED') {
          backoff = 1000
        } else if (p.t === 'MESSAGE_CREATE' && p.d) {
          try { onMessage(p.d as DiscordMessage) } catch (e) { log(`message handling failed: ${e}`) }
        }
        break
    }
  }
  sock.onclose = ev => {
    if (beat) { clearInterval(beat); beat = null }
    if (ws !== sock) return
    if (FATAL[ev.code]) { log(`gateway closed ${ev.code}: ${FATAL[ev.code]}`); process.exit(2) }
    const delay = backoff
    backoff = Math.min(backoff * 2, 60_000)
    setTimeout(() => connect(Boolean(sessionId)), delay)
  }
  sock.onerror = () => { /* onclose follows and reconnects */ }
}

const outbox = startOutbox({ dir: join(STATE_DIR, 'outbox', 'discord'), send, log })
setInterval(sweepApproved, 5_000).unref?.()
if (existsSync(APPROVED_DIR)) sweepApproved()
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { outbox.stop(); try { ws?.close(1000) } catch {} ; process.exit(0) })
connect(false)
