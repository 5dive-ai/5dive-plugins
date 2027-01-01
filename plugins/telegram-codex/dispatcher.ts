#!/usr/bin/env bun
import { busyReplyOn } from './busyline.ts'
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  appendFileSync, chmodSync, existsSync, statSync, mkdirSync, readFileSync, readdirSync, renameSync,
  unlinkSync, watch, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  CONTROL_OPS, ChannelDispatcher, DEVELOPER_INSTRUCTIONS, GOAL_OPS, isEffortLevel, isModelId, isThreadId, ownerChatIds, parseOutboundMessage, wellFormedJson,
  type DispatchMessage, type DispatchRoute, type UsageSample,
  inboxIngester, timedRpc,
} from './dispatcher-core.ts'
import { installLifecycle, recordLifecycle } from './lifecycle.ts'
import { readMessages } from './msglog.ts'
import { rolloutSizer } from './rollout.ts'
import { takeAttachReceipts } from './outbox-send.ts'
import { allowedSources, resolvePluginAdapters } from './plugin-adapters.ts'
import { parseTrustList, trustWiredHooks } from './hook-trust.ts'
import { modelChoices, RESUME_NOW_MARKER } from './limit-hold.ts'
import { resolveProfile } from './lite.ts'
import { liteDeveloperInstructions } from './lite-door.ts'
import { approvalAsk, approvalResult, askOnTelegram, isApprovalMethod, verdictLine } from './approvals.ts'
import {
  HEALTH_HEARTBEAT_MS, HEALTH_SCHEMA, writeHealth,
  type ChannelHealth, type HealthFailure,
} from './health.ts'
import {
  ALLOW_UNSUPPORTED_ENV, DISPATCHER_STATE_SCHEMA, checkCodex, migrateState, parseCodexVersion,
} from './compat.ts'

const STATE_DIR = process.env.CODEX_DISPATCHER_STATE_DIR
  ?? join(homedir(), '.codex', 'channels', 'dispatcher')
const INBOX_DIR = join(STATE_DIR, 'inbox')
const OUTBOX_DIR = join(STATE_DIR, 'outbox')
const STATE_FILE = join(STATE_DIR, 'state.json')
const WORKDIR = process.env.CODEX_DISPATCHER_WORKDIR ?? process.cwd()
const CODEX_BIN = process.env.CODEX_BIN ?? 'codex'
const BUN_BIN = process.execPath
const CHANNELS = new Set((process.env.CODEX_DISPATCHER_CHANNELS ?? 'telegram').split(',').filter(Boolean))
// DIVE-8464: channel plugins (teams, email) run as adapters beside telegram/dashboard.
const PLUGIN_ADAPTERS = (() => {
  const r = resolvePluginAdapters({ raw: process.env.CODEX_DISPATCHER_PLUGIN_ADAPTERS, channels: CHANNELS, pluginDir: import.meta.dir })
  for (const w of r.warnings) process.stderr.write(`codex-dispatcher: ${w}\n`)
  return r.adapters
})()
const INBOX_SOURCES = allowedSources(PLUGIN_ADAPTERS)

const BRIDGE_VERSION: string = (() => {
  try {
    return String(JSON.parse(readFileSync(join(import.meta.dir, 'package.json'), 'utf8')).version ?? 'unknown')
  } catch { return 'unknown' }
})()

// ── the compatibility handshake (DIVE-3969) ─────────────────────────────────
//
// Settled before anything is started: a Codex this bridge cannot drive is
// refused by name, instead of surfacing as an app-server exit code that the
// run-loop restarts forever. The table and the measurements are in compat.ts.

function probeCodexVersion(): string | null {
  const r = spawnSync(CODEX_BIN, ['--version'], { encoding: 'utf8', timeout: 15_000 })
  if (r.error || r.status !== 0) return null
  return String(r.stdout ?? '')
}

/** The saved state as found: null when there is none, the raw text when it
 *  does not parse (migrateState sets that aside rather than overwrite it). */
function readStateRaw(): unknown {
  let text: string
  try { text = readFileSync(STATE_FILE, 'utf8') } catch { return null }
  try { return JSON.parse(text) } catch { return text }
}

const codexCompat = checkCodex(probeCodexVersion(), process.env[ALLOW_UNSUPPORTED_ENV] === '1')

// `--check`: the canary/upgrade preflight. Reports whether THIS tree can run
// against THIS Codex and THIS saved state, then exits without starting,
// creating or rewriting anything. release.sh runs it before every promote.
if (process.argv.includes('--check')) {
  const loaded = migrateState(readStateRaw())
  const report = {
    ok: codexCompat.ok,
    bridgeVersion: BRIDGE_VERSION,
    codex: codexCompat,
    state: {
      file: STATE_FILE,
      schema: DISPATCHER_STATE_SCHEMA,
      migrated: loaded.migrated,
      ...(loaded.quarantine ? { quarantine: loaded.quarantine } : {}),
    },
  }
  process.stdout.write(`${JSON.stringify(report)}\n`)
  process.stderr.write(`codex-dispatcher --check: ${codexCompat.ok ? 'ok' : 'REFUSED'} — bridge ${BRIDGE_VERSION}; ${codexCompat.detail}`
    + `${loaded.quarantine ? `; ${loaded.quarantine} (would be set aside)` : ''}\n`)
  process.exit(codexCompat.ok ? 0 : 1)
}

for (const dir of [STATE_DIR, INBOX_DIR, OUTBOX_DIR, join(OUTBOX_DIR, 'telegram'), join(OUTBOX_DIR, 'dashboard')]) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
}

// ── the handshake (DIVE-3964) ───────────────────────────────────────────────
//
// Everything a reader needs to tell a bound bridge from a deaf one, asserted by
// the bridge itself on an interval. `updatedAt` is the liveness signal: a
// record that stopped moving is positive evidence of a dead bridge, which is
// the reading the pane-banner probe could never produce. See health.ts.

const health: ChannelHealth = {
  schema: HEALTH_SCHEMA,
  bridge: 'codex-dispatcher',
  bridgeVersion: BRIDGE_VERSION,
  pid: process.pid,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  heartbeatMs: HEALTH_HEARTBEAT_MS,
  declared: [...CHANNELS],
  listening: [],
  bound: false,
  queueDepth: 0,
  codex: {
    version: codexCompat.version,
    minimum: codexCompat.minimum,
    testedMax: codexCompat.testedMax,
    tested: codexCompat.tested,
  },
}

// An unsupported pair is a NAMED failure: written to the handshake (which the
// classifier reports rather than restarts) and to the lifecycle log, then exit.
if (!codexCompat.ok) {
  process.stderr.write(`codex-dispatcher: refusing to start: ${codexCompat.detail}\n`)
  recordLifecycle(STATE_DIR, 'crash', 'codex-dispatcher', `unsupported pair: ${codexCompat.detail}`)
  health.failure = { at: new Date().toISOString(), channel: 'bridge', cause: codexCompat.detail }
  writeHealth(STATE_DIR, health)
  process.exit(78) // EX_CONFIG
}
if (!codexCompat.tested) process.stderr.write(`codex-dispatcher: warning: ${codexCompat.detail}\n`)

function publishHealth(): void {
  health.updatedAt = new Date().toISOString()
  // Read the queue and the active turn off the dispatcher rather than
  // maintaining a second copy: a counter that drifts from the state it claims
  // to describe is worse than no counter.
  try {
    const snap = dispatcher.snapshot()
    health.threadId = snap.threadId
    health.threadModel = snap.threadModel?.model
    health.threadEffort = snap.threadModel?.effort
    health.configuredModel = dispatcher.configuredModel().model
    health.modelOverride = dispatcher.modelOverrideNow()
    health.queueDepth = snap.pending.length
    health.controls = [...dispatcher.controls()]
    const ctx = snap.context?.threadId === snap.threadId ? snap.context : undefined
    health.context = ctx
      ? { inContext: ctx.inContext, ...(ctx.window ? { window: ctx.window } : {}), lastInput: ctx.lastInput,
          lastCached: ctx.lastCached, lastOutput: ctx.lastOutput, calls: ctx.calls, at: ctx.at }
      : undefined
    health.lastSession = snap.sessions?.at(-1)
    // DIVE-9316: the newest failed turn, until a later one completes.
    health.lastTurnError = snap.lastTurnError
    health.rateLimits = dispatcher.rateLimits()
    const hold = dispatcher.limitHoldUntil()
    health.limitHold = hold ? { until: new Date(hold.until).toISOString(), count: hold.count } : undefined
    health.active = snap.active
      ? { turnId: snap.active.turnId, source: snap.active.route.source, startedAt: health.active?.turnId === snap.active.turnId ? health.active.startedAt : new Date().toISOString() }
      : undefined
  } catch {}
  writeHealth(STATE_DIR, health)
}

function markFailure(channel: string, cause: string): void {
  const failure: HealthFailure = { at: new Date().toISOString(), channel, cause }
  health.failure = failure
  publishHealth()
}

class JsonRpcProcess {
  private child: ChildProcessWithoutNullStreams
  private nextId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  onNotification: (method: string, params: any) => void = () => {}
  /** Answers a server request; resolves the JSON-RPC result, or null for
   *  "not handled" (sent as method-not-found). Never leaves one hanging. */
  onServerRequest: (method: string, params: any) => Promise<Record<string, unknown> | null> = async () => null

  constructor() {
    this.child = spawn(CODEX_BIN, [
      'app-server',
      // Channel adapters own both directions. An empty table prevents a
      // configured legacy MCP bridge from starting a second channel consumer;
      // replacing the table also avoids parsing stale MCP transport settings.
      '-c', 'mcp_servers={}',
      '--stdio',
    ], {
      cwd: WORKDIR,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let buf = ''
    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', chunk => {
      buf += chunk
      for (;;) {
        const nl = buf.indexOf('\n')
        if (nl < 0) break
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        let msg: any
        try { msg = JSON.parse(line) } catch {
          process.stderr.write(`codex-dispatcher: invalid app-server JSON: ${line.slice(0, 200)}\n`)
          continue
        }
        if (msg.id != null && (msg.result !== undefined || msg.error !== undefined)) {
          const waiter = this.pending.get(Number(msg.id))
          if (!waiter) continue
          this.pending.delete(Number(msg.id))
          if (msg.error) waiter.reject(new Error(String(msg.error.message ?? 'app-server request failed')))
          else waiter.resolve(msg.result)
        } else if (msg.id != null && typeof msg.method === 'string') {
          // Answered off the read loop: an approval waits on a person, and the
          // turn's other events must keep flowing meanwhile (DIVE-5504).
          const id = msg.id
          const answer = (result: Record<string, unknown> | null) => {
            const response = result
              ? { id, result }
              : { id, error: { code: -32601, message: 'dispatcher does not handle this server request' } }
            try { this.child.stdin.write(`${JSON.stringify(response)}\n`) } catch {}
          }
          void this.onServerRequest(msg.method, msg.params).then(answer, () => answer(null))
        } else if (typeof msg.method === 'string') {
          this.onNotification(msg.method, msg.params)
        }
      }
    })
    this.child.stderr.pipe(process.stderr)
    this.child.once('exit', (code, signal) => {
      const err = new Error(`app-server exited code=${code ?? 'null'} signal=${signal ?? 'none'}`)
      for (const waiter of this.pending.values()) waiter.reject(err)
      this.pending.clear()
      if (!shuttingDown) {
        process.stderr.write(`codex-dispatcher: ${err.message}; supervisor will restart\n`)
        process.exit(code || 1)
      }
    })
  }

  request(method: string, params: Record<string, unknown>): Promise<any> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.child.stdin.write(`${JSON.stringify({ method, id, params })}\n`, err => {
        if (err) { this.pending.delete(id); reject(err) }
      })
    })
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.child.stdin.write(`${JSON.stringify({ method, params })}\n`)
  }

  stop(): void { this.child.kill('SIGTERM') }
}

function atomicJson(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, wellFormedJson(value) + '\n', { mode: 0o600 })
  renameSync(tmp, path)
}

function stateStore() {
  return {
    load: readStateRaw,
    quarantine(reason: string) {
      const aside = `${STATE_FILE}.quarantined-${Date.now()}`
      try { renameSync(STATE_FILE, aside) } catch {}
      process.stderr.write(`codex-dispatcher: ${reason}; moved to ${aside}\n`)
    },
    save(state: unknown) {
      atomicJson(STATE_FILE, state)
      try { chmodSync(STATE_FILE, 0o600) } catch {}
    },
  }
}

// One JSONL line per model call (DIVE-5502): the before/after instrument for
// context controls. Rotated at a fixed size, never unbounded, never fatal.
const USAGE_LOG = join(STATE_DIR, 'usage.jsonl')
const USAGE_LOG_MAX_BYTES = 512_000
function recordUsageSample(sample: UsageSample): void {
  try {
    try { if (statSync(USAGE_LOG).size > USAGE_LOG_MAX_BYTES) renameSync(USAGE_LOG, `${USAGE_LOG}.1`) } catch {}
    appendFileSync(USAGE_LOG, JSON.stringify(sample) + '\n', { mode: 0o600 })
  } catch {}
}

let outSeq = 0
async function publish(route: DispatchRoute, text: string, meta: Record<string, unknown>): Promise<void> {
  const progress = meta.kind === 'progress' || meta.kind === 'progress-done'
  const outbound = progress ? { text, files: [] } : parseOutboundMessage(text)
  if (!progress) {
    health.lastOutboundAt = new Date().toISOString()
    process.stdout.write(`${outbound.text}\n`)
  }
  if (route.source === 'agent') {
    // DIVE-8414: the dispatcher copied a [[5dive-to-owner]] message to the
    // owner's chat; this one is the teammate's copy. Unreachable is said here,
    // where an operator reading the seat's log will look for it.
    if (meta.ownerUnreachable) process.stderr.write('codex-dispatcher: a message for the owner was dropped: no paired Telegram owner and no chat served yet\n')
    // DIVE-9316: nobody reads a teammate turn's error notice; the log and
    // health.json (lastTurnError) are where its failure is seen.
    if (meta.kind === 'error') process.stderr.write(`codex-dispatcher: a teammate turn failed: ${text}\n`)
    return
  }
  // DIVE-9628: a reaction alone is an answer (the Claude model's react tool).
  if (!outbound.text && !(route.source === 'telegram' && outbound.react)) throw new Error('dispatcher reply has no text after attachment directives')
  const dir = join(OUTBOX_DIR, route.source)
  // DIVE-8464: a plugin adapter's outbox may not exist yet (its child makes it at boot).
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, `${Date.now()}-${process.pid}-${outSeq++}.json`)
  atomicJson(file, {
    ...route, text: outbound.text, ...(outbound.files.length ? { files: outbound.files } : {}),
    // DIVE-9628: Telegram only; another channel's adapter would show nothing for them.
    ...(route.source === 'telegram' && outbound.react ? { react: outbound.react } : {}),
    ...(route.source === 'telegram' && outbound.edit ? { edit: true } : {}),
    ...meta,
  })
}

const rpc = new JsonRpcProcess()
// The seat's configured model, resolved by the app-server itself — profiles,
// project layers and `-c` overrides included — so the dispatcher never parses
// config.toml a second, subtly different way (DIVE-4924).
async function configuredModel() {
  const read = await rpc.request('config/read', { cwd: WORKDIR })
  // DIVE-10585: no model_provider means Codex's built-in `openai`.
  return {
    model: read?.config?.model ?? undefined,
    effort: read?.config?.model_reasoning_effort ?? undefined,
    provider: read?.config?.model_provider || 'openai',
  }
}

// The Telegram adapter's rolling message log (msglog.ts), read for a lost
// thread's recovery transcript. Telegram routes only: no other channel keeps one.
const TELEGRAM_STATE_DIR = process.env.TELEGRAM_STATE_DIR ?? join(homedir(), '.codex', 'channels', 'telegram')
function chatTranscript(route: DispatchRoute) {
  if (route.source !== 'telegram') return []
  return readMessages(join(TELEGRAM_STATE_DIR, 'msglog'), route.chat_id)
}

// Rollout sizes for the boot and turn-boundary caps (DIVE-5918).
const rolloutSize = rolloutSizer(join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'sessions'))

// DIVE-8328: what the Telegram adapter could and could not send of an earlier
// answer's files (outbox-send.ts), for the model's next turn on that chat.
const RECEIPTS_DIR = join(STATE_DIR, 'attach-receipts')
function attachReceipts(route: DispatchRoute): string {
  return route.source === 'telegram' ? takeAttachReceipts(RECEIPTS_DIR, route.chat_id) : ''
}

// DIVE-8414: the owner of this seat, for a teammate turn's [[5dive-to-owner]]
// message. The Telegram access file names them (`owners`, else the paired
// `allowFrom`, private chats only: the same reading as the Claude plugin's
// hooks/lib/owners.ts). Read per message, so a pairing made after boot counts.
const TELEGRAM_ACCESS_FILE = join(TELEGRAM_STATE_DIR, 'access.json')
/** {} when the file is missing or unreadable: an owner lookup never throws. */
function readAccessForOwner(file: string): { owners?: unknown; allowFrom?: unknown } {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}
function pairedOwnerRoute(): DispatchRoute | undefined {
  if (!CHANNELS.has('telegram')) return undefined
  const chat = ownerChatIds(readAccessForOwner(TELEGRAM_ACCESS_FILE))[0]
  return chat ? { source: 'telegram', chat_id: chat } : undefined
}

// DIVE-9629: a «Switch to <account>» tap at the usage limit leaves this marker
// before the account switch restarts the seat; the NEXT start takes it and runs
// the held messages at once, on the new account.
function takeResumeNowMarker(): boolean {
  const marker = join(STATE_DIR, RESUME_NOW_MARKER)
  try {
    const at = statSync(marker).mtimeMs
    unlinkSync(marker)
    return Date.now() - at < 30 * 60_000
  } catch { return false }
}
// DIVE-9659: a Telegram lite seat (the partner-client bot) tells the thread the
// client rules. Read once per start: `agent config set telegram.profile=`
// restarts the seat, which is when it can change.
const LITE_TELEGRAM = CHANNELS.has('telegram') && resolveProfile({ ...process.env, TELEGRAM_STATE_DIR }) === 'lite'
// DIVE-10630: a call that never answers fails, so it cannot hold the queue's lock;
// the app-server is then restarted the way a stalled turn's is (DIVE-9977).
const dispatcher = new ChannelDispatcher(timedRpc(rpc, { onTimeout: why => restartWedged(`app-server is wedged: ${why}`) }), stateStore(), { publish, log: line => process.stderr.write(`codex-dispatcher: ${line}\n`), ownerRoute: pairedOwnerRoute, busyReply: () => busyReplyOn(), usage: recordUsageSample, transcript: chatTranscript, ...(LITE_TELEGRAM ? { instructions: liteDeveloperInstructions(DEVELOPER_INSTRUCTIONS) } : {}), restart: restartWedged, receipts: attachReceipts }, WORKDIR, configuredModel, rolloutSize, undefined, takeResumeNowMarker)

// ── approvals (DIVE-5504) ───────────────────────────────────────────────────
//
// The seat's approval policy decides WHETHER Codex asks; this decides only who
// answers. With the Telegram adapter up, the owner gets ✅/❌ buttons (the same
// handshake as hooks/request-permission.ts); without it, or with no answer in
// time, the request is declined and the reason reaches the model.
const TELEGRAM_PERMS_DIR = join(TELEGRAM_STATE_DIR, 'permissions')
async function answerServerRequest(method: string, params: any): Promise<Record<string, unknown> | null> {
  if (!isApprovalMethod(method)) return null
  const ask = approvalAsk(method, params)
  const active = dispatcher.snapshot().active
  let verdict
  if (!CHANNELS.has('telegram') || !health.listening.includes('telegram')) {
    verdict = { behavior: 'unavailable' as const, why: 'no Telegram channel is up to ask the owner' }
  } else {
    try { mkdirSync(TELEGRAM_PERMS_DIR, { recursive: true, mode: 0o700 }) } catch {}
    // DIVE-9977: the turn is silent while the owner decides; not a stall.
    verdict = await dispatcher.waitingOnOwner(() => askOnTelegram({
      permsDir: TELEGRAM_PERMS_DIR,
      ask,
      ...(active?.route.source === 'telegram'
        ? { route: { chat_id: active.route.chat_id, ...(active.route.message_thread_id ? { message_thread_id: active.route.message_thread_id } : {}) } }
        : {}),
      model: dispatcher.snapshot().threadModel?.model,
    }))
  }
  process.stderr.write(`codex-dispatcher: ${method} ${verdictLine(verdict)}\n`)
  return approvalResult(method, verdict)
}
rpc.onServerRequest = answerServerRequest
rpc.onNotification = (method, params) => {
  void dispatcher.notification(method, params).catch(err => fatal(`event ${method} failed: ${err}`))
}

// DIVE-9977: a stalled turn that turn/interrupt did not end means the
// app-server is wedged. The dispatcher has already released the turn and saved
// the queue; exiting lets the run-loop restart both (the same path an
// app-server exit takes), and the queue runs on the fresh one.
function restartWedged(why: string): void {
  process.stderr.write(`codex-dispatcher: ${why}; restarting app-server\n`)
  markFailure('bridge', why)
  shutdown(1)
}

async function initialize(): Promise<void> {
  const init = await rpc.request('initialize', {
    clientInfo: { name: '5dive_channel_dispatcher', title: '5dive Channel Dispatcher', version: BRIDGE_VERSION },
    capabilities: null,
  })
  // The app-server's own word on its version beats `codex --version`: it is
  // the process actually serving this bridge.
  const served = parseCodexVersion(init?.userAgent)
  if (served && health.codex) {
    health.codex.version = served
    health.codex.tested = checkCodex(served).tested
  }
  rpc.notify('initialized', {})
  // DIVE-8464: app-server has no --dangerously-bypass-hook-trust, so the
  // hooks 5dive wired (a channel's guard) run only once trusted (hook-trust.ts).
  try {
    const n = await trustWiredHooks(rpc, {
      wired: parseTrustList(process.env.CODEX_DISPATCHER_TRUST_HOOKS),
      configPath: join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'config.toml'),
      cwd: WORKDIR,
    })
    if (n) process.stderr.write(`codex-dispatcher: trusted ${n} hook(s) 5dive wired\n`)
  } catch (err) {
    process.stderr.write(`codex-dispatcher: could not trust the hooks 5dive wired: ${err}\n`)
  }
  await dispatcher.initialize()
  // DIVE-9629: the account's own model list, for Telegram's /model picker.
  // Read once per start (a plan change restarts the seat); never fatal.
  try {
    health.models = modelChoices(await rpc.request('model/list', {}))
  } catch (err) {
    process.stderr.write(`codex-dispatcher: model/list failed, /model shows no picker: ${err}\n`)
  }
  // BOUND means a live Codex thread, not "the process started". Everything
  // above can succeed and still leave the bridge unable to run a turn.
  health.bound = Boolean(dispatcher.snapshot().threadId)
  health.failure = undefined
  publishHealth()
  process.stderr.write(`codex-dispatcher: ready thread=${dispatcher.snapshot().threadId} cwd=${WORKDIR}\n`)
}

// DIVE-10630: called through `ingest` only, which skips a file still in hand and
// retries a failed one on a single backoff chain. A rejection here is a retry.
async function handleInbox(name: string): Promise<void> {
  if (!name.endsWith('.json')) return
  const full = join(INBOX_DIR, name)
  let raw = ''
  try { raw = readFileSync(full, 'utf8') } catch { return }
  let msg: DispatchMessage
  try { msg = JSON.parse(raw) } catch {
    process.stderr.write(`codex-dispatcher: invalid inbox JSON ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  if (msg?.control !== undefined && !CONTROL_OPS.includes(msg.control)) {
    process.stderr.write(`codex-dispatcher: unknown control verb in ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  // `effort` rides `set-effort` only, and only as a level Codex knows: a stray
  // or misspelled one is refused here rather than written into config.toml.
  if ((msg?.effort !== undefined && msg?.control !== 'set-effort')
    || (msg?.control === 'set-effort' && !isEffortLevel(msg?.effort))) {
    process.stderr.write(`codex-dispatcher: invalid effort in ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  // DIVE-9622: `model` rides `set-model` only, and only as a plain model id.
  // DIVE-9629: and `pick-model`, the owner's /model pick.
  const modelVerb = msg?.control === 'set-model' || msg?.control === 'pick-model'
  if ((msg?.model !== undefined && !modelVerb) || (modelVerb && !isModelId(msg?.model))) {
    process.stderr.write(`codex-dispatcher: invalid model in ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  // DIVE-10452: `goal` rides `goal` only (a known op, and `set` with its
  // objective); `resumeThread` rides `resume-session` only, as a thread id.
  if ((msg?.goal !== undefined && msg?.control !== 'goal')
    || (msg?.control === 'goal' && (!GOAL_OPS.includes(msg?.goal?.op as any)
      || (msg.goal!.objective !== undefined && typeof msg.goal!.objective !== 'string')))
    || (msg?.resumeThread !== undefined && msg?.control !== 'resume-session')
    || (msg?.control === 'resume-session' && !isThreadId(msg?.resumeThread))) {
    process.stderr.write(`codex-dispatcher: invalid goal or resume in ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  if (!msg?.id || (!msg?.text?.trim() && !msg?.control) || !msg?.route?.source || !msg?.route?.chat_id) {
    process.stderr.write(`codex-dispatcher: incomplete inbox message ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  if (!INBOX_SOURCES.has(msg.route.source)) {
    process.stderr.write(`codex-dispatcher: invalid inbox source ${name}\n`)
    try { unlinkSync(full) } catch {}
    return
  }
  health.lastInboundAt = new Date().toISOString()
  let outcome: string
  try {
    outcome = await dispatcher.submit(msg)
  } catch (err) {
    // Keep the file: it is retried (backing off) and survives a restart.
    process.stderr.write(`codex-dispatcher: dispatch failed for ${msg.id}: ${err}\n`)
    markFailure(msg.route.source, `dispatch failed for ${msg.id}: ${err}`)
    throw err
  }
  publishHealth()
  try { unlinkSync(full) } catch {}
  process.stderr.write(`codex-dispatcher: ${outcome} ${msg.id} source=${msg.route.source}\n`)
}
const ingest = inboxIngester(handleInbox)

function startInbox(): void {
  const drain = () => { try { for (const f of readdirSync(INBOX_DIR)) ingest(f) } catch {} }
  drain()
  watch(INBOX_DIR, (_event, name) => { if (name) ingest(String(name)) })
  setInterval(drain, 15_000).unref?.()
  // A queued message must not wait for the next inbound to notice that a
  // compaction it sits behind was lost. A failed start stays queued for the next tick.
  setInterval(() => {
    void dispatcher.tick().then(publishHealth, err => process.stderr.write(`codex-dispatcher: queue tick failed: ${err}\n`))
  }, 15_000).unref?.()
}

// DIVE-5894: an adapter that exits is respawned with a backoff; it no longer
// takes the dispatcher down. A fatal exit here meant one dead channel stopped
// every other channel AND the inbox: when DIVE-5690 closed the box token to
// standard seats the dashboard adapter exited 1 at boot, the run-loop restarted
// the whole dispatcher every 5 minutes, and nothing a seat was sent ever ran.
// The base delay doubles per quick exit up to 10 minutes; a run that lasted
// 10 minutes starts the count over. The health record keeps saying which
// channel is down (listening drops it, failure names it).
const ADAPTER_RESPAWN_BASE_MS = (() => {
  const raw = Number(process.env.CODEX_DISPATCHER_ADAPTER_RESPAWN_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 5_000
})()
const ADAPTER_RESPAWN_MAX_MS = 10 * 60_000
const ADAPTER_STABLE_MS = 10 * 60_000

const children: ChildProcessWithoutNullStreams[] = []
function startAdapter(file: string, channel: string, extraEnv: Record<string, string>, quickExits = 0): void {
  const startedAt = Date.now()
  const child = spawn(BUN_BIN, [file], {
    cwd: WORKDIR,
    env: { ...process.env, CODEX_DISPATCHER_STATE_DIR: STATE_DIR, ...extraEnv },
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  children.push(child)
  // Listening is claimed at spawn and RETRACTED on exit. The retraction is the
  // load-bearing half: a dead telegram adapter beside a live dispatcher is
  // precisely the `mismatched` state, and without it the record would keep
  // asserting a channel nobody is serving.
  if (!health.listening.includes(channel)) health.listening.push(channel)
  publishHealth()
  child.once('exit', (code, signal) => {
    const at = children.indexOf(child)
    if (at >= 0) children.splice(at, 1)
    health.listening = health.listening.filter(c => c !== channel)
    const why = `adapter exited code=${code ?? 'null'} signal=${signal ?? 'none'}`
    markFailure(channel, why)
    if (shuttingDown) return
    const n = Date.now() - startedAt >= ADAPTER_STABLE_MS ? 0 : quickExits + 1
    const delay = Math.min(ADAPTER_RESPAWN_BASE_MS * 2 ** Math.max(0, n - 1), ADAPTER_RESPAWN_MAX_MS)
    const message = `channel adapter ${file} exited code=${code ?? 'null'} signal=${signal ?? 'none'}; ` +
      `respawning in ${Math.round(delay / 1000)}s, the dispatcher keeps serving the inbox`
    process.stderr.write(`codex-dispatcher: ${message}\n`)
    recordLifecycle(STATE_DIR, 'crash', channel, message)
    setTimeout(() => { if (!shuttingDown) startAdapter(file, channel, extraEnv, n) }, delay)
  })
}

let shuttingDown = false
function fatal(message: string): never {
  process.stderr.write(`codex-dispatcher: ${message}\n`)
  recordLifecycle(STATE_DIR, 'crash', 'codex-dispatcher', message)
  health.bound = false
  markFailure('bridge', message)
  shutdown(1)
  throw new Error(message)
}
function shutdown(code = 0): void {
  if (!shuttingDown) {
    shuttingDown = true
    // DIVE-3965: a deliberate stop must be distinguishable from a kill on the
    // next boot. Synchronous and best-effort — an exit path cannot await, and a
    // dispatcher must not fail to exit because its own state file is unwritable.
    try { dispatcher.markCleanShutdown() } catch {}
    for (const child of children) child.kill('SIGTERM')
    rpc.stop()
  }
  setTimeout(() => process.exit(code), 100)
}

// The dispatcher owns the channel lifetime in the primary mode. Keep the
// lifecycle record, stdin-EOF handlers, and real-ppid orphan watchdog on that
// owner rather than on the adapter children it supervises.
installLifecycle({
  channel: 'codex-dispatcher',
  stateDir: STATE_DIR,
  cleanup: () => shutdown(0),
})

publishHealth()
const beat = setInterval(publishHealth, HEALTH_HEARTBEAT_MS)
beat.unref?.()

await initialize()
startInbox()
if (CHANNELS.has('telegram')) {
  startAdapter(join(import.meta.dir, 'server.ts'), 'telegram', { CODEX_DISPATCHER_ADAPTER: 'telegram' })
}
if (CHANNELS.has('dashboard')) {
  startAdapter(join(import.meta.dir, '..', 'dashboard', 'server.ts'), 'dashboard', {
    CODEX_DISPATCHER_ADAPTER: 'dashboard',
    DASHBOARD_STATE_DIR: process.env.DASHBOARD_STATE_DIR
      // The control plane and shelld use this compatibility path for every
      // runtime. Reusing it lets a Codex adapter recover drops made offline.
      ?? join(homedir(), '.claude', 'channels', 'dashboard'),
  })
}
for (const [name, entry] of Object.entries(PLUGIN_ADAPTERS)) {
  startAdapter(entry, name, { CODEX_DISPATCHER_ADAPTER: name })
}
