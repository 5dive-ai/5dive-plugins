// plugins/teams/phone/server.ts — answer and place calls on the agent's own
// Microsoft Teams number (DIVE-9956). One process per agent, run as the agent
// by the 5dive-teams-phone@<agent> unit that `5dive agent teams phone connect`
// writes. Copied to /usr/local/lib/5dive-teams-phone so a plugin update never
// pulls the file out from under a live call.
//
//   Caller ─PSTN─▶ firm's Teams number ─▶ firm's ACS ─Event Grid─▶ /p/<t>/incoming
//   ACS ◀─answer (REST, HMAC)── here ──▶ OpenAI realtime (firm's key)
//   ACS ─wss audio 24 kHz─▶ /p/<t>/media ◀──▶ OpenAI ─▶ back into the call
//   what the caller wants ─▶ the agent's own webhook trigger ─▶ a task
//
// Interpreter (DIVE-10455): /control/interpret calls the owner, then adds the
// person they want to talk to into the same call. The voice is then only an
// interpreter between the two (realtime.ts interpretSession: no tools), and
// the end-of-call task carries what was said both ways.
//
// Nothing passes through a 5dive server. Public URLs all carry <t>, a random
// token; ACS callbacks and the media socket also carry Microsoft's signed JWT.
// The control route (/control/call) takes only the local control token, which
// lives in the agent's 0600 config.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { parseConnectionString, answerCall, createCall, addParticipant, hangUp, readEventGrid, isForAccount, readCallbacks, readMedia, audioOut, stopAudioOut, isE164, type Acs } from './acs.ts'
import { makeKeyStore } from './jwt.ts'
import { REALTIME_URL, sessionUpdate, outboundInstructions, appendAudio, startResponse, toolOutput, readRealtime, Transcript, interpretSession, sayLine, isLanguage } from './realtime.ts'

export type PhoneConfig = {
  port: number
  public_url: string
  path_token: string
  control_token: string
  acs_connection_string: string
  acs_resource_id: string
  tenant_id: string
  resource_account_oid: string
  number: string
  openai_api_key: string
  instructions: string
  task_hook_url: string
  task_hook_secret: string
  model?: string
  voice?: string
  realtime_url?: string
  verify_jwt?: boolean
}

const STATE_DIR = process.env.TEAMS_PHONE_STATE_DIR || join(homedir(), '.claude', 'channels', 'teams')
const MAX_BODY = 256 * 1024
const MAX_CALLS = 4
// The interpreter hears the call's mixed audio. While its own translation is
// playing (and a moment after), what comes in is dropped, so it never
// translates itself back: consecutive interpreting, one speaker at a time.
const PCM_BYTES_PER_MS = 48              // 24 kHz, 16-bit mono
const ECHO_TAIL_MS = 400
const log = (msg: string) => process.stderr.write(`teams-phone: ${msg}\n`)

export function loadConfig(path: string): PhoneConfig {
  const c = JSON.parse(readFileSync(path, 'utf8'))
  const need = ['public_url', 'path_token', 'control_token', 'acs_connection_string', 'acs_resource_id', 'tenant_id',
    'resource_account_oid', 'number', 'openai_api_key', 'instructions', 'task_hook_url', 'task_hook_secret']
  for (const k of need) if (typeof c[k] !== 'string' || !c[k]) throw new Error(`phone.json: missing ${k}`)
  if (!Number.isInteger(c.port) || c.port < 1024 || c.port > 65535) throw new Error('phone.json: bad port')
  if (!/^[0-9a-f]{32,}$/.test(c.path_token) || !/^[0-9a-f]{32,}$/.test(c.control_token)) throw new Error('phone.json: weak token')
  if (!isE164(c.number)) throw new Error('phone.json: number is not +E.164')
  return c
}

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

type Session = {
  id: string
  direction: 'in' | 'out'
  other: string               // the caller's or callee's number
  instructions: string
  callConnectionId?: string
  transcript: Transcript
  started: number
  ended: boolean
  filed: number
  interpret?: { party: string; ownerLanguage: string; theirLanguage: string; adding: boolean; joined: boolean; failed?: string; playUntil: number }
}

export function makePhone(cfg: PhoneConfig, deps: { fetch?: typeof fetch; WebSocketImpl?: any; now?: () => number; later?: (fn: () => void, ms: number) => void } = {}) {
  const f = deps.fetch ?? fetch
  const later = deps.later ?? ((fn: () => void, ms: number) => { setTimeout(fn, ms) })
  const WS = deps.WebSocketImpl ?? WebSocket
  const acs: Acs = parseConnectionString(cfg.acs_connection_string)
  const base = cfg.public_url.replace(/\/+$/, '')
  const wsBase = base.replace(/^https:/, 'wss:')
  const prefix = `/p/${cfg.path_token}`
  const sessions = new Map<string, Session>()
  const byConnection = new Map<string, Session>()
  const checkJwt = makeKeyStore(f)
  const jwtOn = cfg.verify_jwt !== false

  const urls = (sid: string) => ({ callback: `${base}${prefix}/events?s=${sid}`, media: `${wsBase}${prefix}/media?s=${sid}` })

  async function fileTask(s: Session, text: string, callerName?: string) {
    const who = callerName ? `${String(callerName).slice(0, 80)} ` : ''
    const footer = s.interpret ? `Owner: ${s.other}; other side: ${s.interpret.party}` : `Caller: ${who}${s.other}`
    const body = `${text.trim().slice(0, 3500)}\n${footer}`.slice(0, 3900)
    try {
      const r = await f(cfg.task_hook_url, {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.task_hook_secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ text: body }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!r.ok) { log(`task hook answered ${r.status}`); return false }
      s.filed++
      return true
    } catch (e) { log(`task hook failed: ${e}`); return false }
  }

  async function endOfCall(s: Session, why: string) {
    if (s.ended) return
    s.ended = true
    const mins = Math.max(1, Math.round(((deps.now?.() ?? Date.now()) - s.started) / 60000))
    const ip = s.interpret
    const head = ip
      ? `Interpreted phone call between the owner (${s.other}) and ${ip.party}, ${ip.ownerLanguage} ⇄ ${ip.theirLanguage}, from ${cfg.number}, ended (${why}, about ${mins} min).` +
        (ip.joined ? '' : `\n${ip.party} never joined${ip.failed ? `: ${ip.failed}` : ''}.`) +
        '\nFor your records, no reply needed.'
      : s.direction === 'in'
        ? `Teams phone call from ${s.other} to ${cfg.number} ended (${why}, about ${mins} min).`
        : `Teams phone call to ${s.other} from ${cfg.number} ended (${why}, about ${mins} min).`
    const t = s.transcript.text()
    await fileTask(s, t ? `${head}\nWhat was said:\n${t.slice(-3200)}` : `${head}\nNothing was said.`)
    sessions.delete(s.id)
    if (s.callConnectionId) byConnection.delete(s.callConnectionId)
  }

  function newSession(direction: 'in' | 'out', other: string, instructions: string, interpret?: Session['interpret']): Session | null {
    if (sessions.size >= MAX_CALLS) return null
    const transcript = interpret ? new Transcript({ caller: '🗣 ', agent: '   → ' }) : new Transcript()
    const s: Session = { id: randomBytes(12).toString('hex'), direction, other, instructions, transcript, started: deps.now?.() ?? Date.now(), ended: false, filed: 0, interpret }
    sessions.set(s.id, s)
    return s
  }

  // ---- the ringing call ----
  async function onIncoming(body: unknown): Promise<Response> {
    const ev = readEventGrid(body)
    if (ev.kind === 'bad') return new Response('bad event\n', { status: 400 })
    if (ev.kind === 'validate') return Response.json({ validationResponse: ev.code })
    for (const call of ev.calls) {
      if (!isForAccount(call.to, cfg.resource_account_oid)) continue   // another agent's number on the same ACS
      const s = newSession('in', call.from, cfg.instructions)
      if (!s) { log('busy: too many calls at once, not answering'); continue }
      const u = urls(s.id)
      try {
        const r = await answerCall(acs, call.context, u.callback, u.media, f)
        if (r?.callConnectionId) { s.callConnectionId = r.callConnectionId; byConnection.set(r.callConnectionId, s) }
        log(`answered a call from ${call.from}`)
      } catch (e) {
        log(`answer failed: ${e}`)
        sessions.delete(s.id)
      }
    }
    return new Response(null, { status: 200 })
  }

  // ---- a call out, asked for by the agent on this box ----
  async function placeCall(to: string, brief: string, language?: string) {
    if (!isE164(to)) throw new Error('number must be +E.164, e.g. +14155550123')
    if (!brief.trim()) throw new Error('say what the call is for (--brief)')
    const s = newSession('out', to, outboundInstructions(cfg.instructions, brief, language))
    if (!s) throw new Error('busy: too many calls at once')
    const u = urls(s.id)
    try {
      const r = await createCall(acs, cfg.resource_account_oid, to, u.callback, u.media, s.id, f)
      if (r?.callConnectionId) { s.callConnectionId = r.callConnectionId; byConnection.set(r.callConnectionId, s) }
      return { session: s.id, callConnectionId: r?.callConnectionId ?? null }
    } catch (e) {
      sessions.delete(s.id)
      throw e
    }
  }

  // ---- the interpreter: call the owner, then bring the other side in ----
  async function placeInterpret(owner: string, to: string, ownerLanguage: string, theirLanguage: string) {
    if (!isE164(owner) || !isE164(to)) throw new Error('both numbers must be +E.164, e.g. +14155550123')
    if (owner === to) throw new Error('the owner and the other side are the same number')
    if (owner === cfg.number || to === cfg.number) throw new Error("that is this agent's own number")
    if (!isLanguage(ownerLanguage) || !isLanguage(theirLanguage)) throw new Error('name each language in words, e.g. English, Chinese')
    const s = newSession('out', owner, '', { party: to, ownerLanguage: ownerLanguage.trim(), theirLanguage: theirLanguage.trim(), adding: false, joined: false, playUntil: 0 })
    if (!s) throw new Error('busy: too many calls at once')
    const u = urls(s.id)
    try {
      const r = await createCall(acs, cfg.resource_account_oid, owner, u.callback, u.media, s.id, f)
      if (r?.callConnectionId) { s.callConnectionId = r.callConnectionId; byConnection.set(r.callConnectionId, s) }
      return { session: s.id, callConnectionId: r?.callConnectionId ?? null }
    } catch (e) {
      sessions.delete(s.id)
      throw e
    }
  }

  async function bringInOtherSide(s: Session) {
    const ip = s.interpret!
    if (ip.adding || !s.callConnectionId) return
    ip.adding = true
    try { await addParticipant(acs, s.callConnectionId, ip.party, `${s.id}:party`, f) }
    catch (e) { otherSideFailed(s, String((e as Error).message ?? e).replace(/^ACS \S+ \S+ → \d+: /, '').slice(0, 200)) }
  }

  // The owner is on a line with nobody to talk to: say so in their language,
  // then hang up, and the end-of-call task says why.
  function otherSideFailed(s: Session, why: string) {
    const ip = s.interpret!
    if (ip.failed) return
    ip.failed = why
    log(`interpreter: ${ip.party} did not join: ${why}`)
    voices.get(s.id)?.say(`Say only this, in ${ip.ownerLanguage}, in one short sentence: the other number did not join the call, so you are hanging up.`)
    later(() => { if (s.callConnectionId && !s.ended) void hangUp(acs, s.callConnectionId, f).catch(e => log(`hang up: ${e}`)) }, 7000)
  }

  async function onCallbacks(body: unknown, sid: string | null) {
    for (const ev of readCallbacks(body)) {
      const s = (sid && sessions.get(sid)) || byConnection.get(ev.callConnectionId)
      if (!s) continue
      if (!s.callConnectionId) { s.callConnectionId = ev.callConnectionId; byConnection.set(ev.callConnectionId, s) }
      if (s.interpret && !s.ended) {
        if (ev.type === 'CallConnected') await bringInOtherSide(s)
        else if (ev.type === 'AddParticipantSucceeded') { s.interpret.joined = true; log(`interpreter: ${s.interpret.party} joined`) }
        else if (ev.type === 'AddParticipantFailed') otherSideFailed(s, ev.reason ?? 'no answer')
      }
      if (ev.type === 'CallDisconnected') await endOfCall(s, 'hung up')
      else if (ev.type === 'CreateCallFailed' || ev.type === 'AnswerFailed') await endOfCall(s, `failed: ${ev.reason ?? ev.type}`)
      else if (ev.type === 'MediaStreamingFailed') log(`media failed: ${ev.reason ?? ''}`)
    }
  }

  // ---- the audio: ACS socket <-> OpenAI realtime socket ----
  function openVoice(s: Session, toCall: (frame: string) => void) {
    const ip = s.interpret
    const rt = new WS(`${cfg.realtime_url || REALTIME_URL}?model=${encodeURIComponent(cfg.model || 'gpt-realtime')}`, {
      headers: { Authorization: `Bearer ${cfg.openai_api_key}` },
    })
    const pending: string[] = []
    let open = false
    const send = (m: string) => (open ? rt.send(m) : pending.length < 400 && pending.push(m))
    rt.onopen = () => {
      open = true
      if (ip) {
        rt.send(JSON.stringify(interpretSession({ ownerLanguage: ip.ownerLanguage, theirLanguage: ip.theirLanguage, voice: cfg.voice, model: cfg.model })))
        rt.send(sayLine(`Say only this, in ${ip.ownerLanguage}, in one short sentence: you are calling the other side now and will interpret.`))
      } else {
        rt.send(JSON.stringify(sessionUpdate({ instructions: s.instructions, voice: cfg.voice, model: cfg.model })))
        rt.send(startResponse())               // the agent speaks first: a greeting, or why it is calling
      }
      for (const m of pending.splice(0)) rt.send(m)
    }
    rt.onmessage = async (msg: MessageEvent) => {
      const ev = readRealtime(String(msg.data))
      if (ev.kind === 'audio') {
        if (ip) {
          const now = deps.now?.() ?? Date.now()
          ip.playUntil = Math.max(now, ip.playUntil) + Math.floor((ev.b64.length * 3) / 4) / PCM_BYTES_PER_MS
        }
        toCall(audioOut(ev.b64))
      }
      else if (ev.kind === 'barge_in') { if (!ip) toCall(stopAudioOut()) }   // a translation is never cut off
      else if (ev.kind === 'said') s.transcript.add(ev.who, ev.text)
      else if (ev.kind === 'error') log(`voice: ${ev.message}`)
      else if (ev.kind === 'tool' && ip) {
        // The interpreter is minted with no tools; a call to one is refused.
        log(`interpreter: refused tool ${ev.name.slice(0, 40)}`)
        send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: ev.callId, output: 'not available' } }))
      }
      else if (ev.kind === 'tool') {
        if (ev.name === 'file_task' && typeof ev.args?.text === 'string') {
          const ok = await fileTask(s, ev.args.text, ev.args.caller_name)
          for (const m of toolOutput(ev.callId, ok ? 'filed' : 'could not file; tell the caller it is noted')) send(m)
        } else if (ev.name === 'end_call') {
          for (const m of toolOutput(ev.callId, 'hanging up')) send(m)
          setTimeout(() => { if (s.callConnectionId) void hangUp(acs, s.callConnectionId, f).catch(e => log(`hang up: ${e}`)) }, 2500)
        }
      }
    }
    rt.onerror = () => log('voice socket error')
    return {
      audio: (b64: string) => {
        if (ip && (deps.now?.() ?? Date.now()) < ip.playUntil + ECHO_TAIL_MS) return   // its own voice coming back
        send(appendAudio(b64))
      },
      say: (instructions: string) => send(sayLine(instructions)),
      close: () => { try { rt.close() } catch {} },
    }
  }

  const authorised = async (req: Request) => !jwtOn || (await checkJwt(req.headers.get('authorization'), cfg.acs_resource_id)).ok

  async function fetchHandler(req: Request, server?: any): Promise<Response | undefined> {
    const url = new URL(req.url)
    if (req.method === 'GET' && url.pathname === '/healthz') return new Response('ok\n')

    if (url.pathname === '/control/call' && req.method === 'POST') {
      if (!sameSecret(req.headers.get('x-control-token') ?? '', cfg.control_token)) return new Response('not found\n', { status: 404 })
      let b: any
      try { b = await req.json() } catch { return new Response('bad json\n', { status: 400 }) }
      try { return Response.json({ ok: true, data: await placeCall(String(b?.to ?? ''), String(b?.brief ?? ''), b?.language ? String(b.language) : undefined) }) }
      catch (e) { return Response.json({ ok: false, error: { message: String((e as Error).message ?? e) } }, { status: 400 }) }
    }

    if (url.pathname === '/control/interpret' && req.method === 'POST') {
      if (!sameSecret(req.headers.get('x-control-token') ?? '', cfg.control_token)) return new Response('not found\n', { status: 404 })
      let b: any
      try { b = await req.json() } catch { return new Response('bad json\n', { status: 400 }) }
      try { return Response.json({ ok: true, data: await placeInterpret(String(b?.owner ?? ''), String(b?.to ?? ''), String(b?.owner_language ?? ''), String(b?.their_language ?? '')) }) }
      catch (e) { return Response.json({ ok: false, error: { message: String((e as Error).message ?? e) } }, { status: 400 }) }
    }

    if (!url.pathname.startsWith(prefix + '/')) return new Response('not found\n', { status: 404 })
    const route = url.pathname.slice(prefix.length)
    const len = Number(req.headers.get('content-length') ?? 0)
    if (len > MAX_BODY) return new Response('too large\n', { status: 413 })

    if (route === '/incoming') {
      // CloudEvents handshake: Event Grid asks before its first delivery.
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 200, headers: { 'WebHook-Allowed-Origin': req.headers.get('webhook-request-origin') ?? '*' } })
      }
      if (req.method !== 'POST') return new Response('method not allowed\n', { status: 405 })
      let body: unknown
      try { body = JSON.parse(await req.text()) } catch { return new Response('bad json\n', { status: 400 }) }
      return onIncoming(body)
    }
    if (route === '/events' && req.method === 'POST') {
      if (!(await authorised(req))) return new Response('unauthorized\n', { status: 401 })
      let body: unknown
      try { body = JSON.parse(await req.text()) } catch { return new Response('bad json\n', { status: 400 }) }
      queueMicrotask(() => void onCallbacks(body, url.searchParams.get('s')).catch(e => log(`callback: ${e}`)))
      return new Response(null, { status: 200 })
    }
    if (route === '/media') {
      const s = sessions.get(url.searchParams.get('s') ?? '')
      if (!s) return new Response('not found\n', { status: 404 })
      if (!(await authorised(req))) return new Response('unauthorized\n', { status: 401 })
      if (server?.upgrade(req, { data: { sid: s.id } })) return undefined
      return new Response('upgrade required\n', { status: 426 })
    }
    return new Response('not found\n', { status: 404 })
  }

  const voices = new Map<string, ReturnType<typeof openVoice>>()
  const websocket = {
    open(ws: any) {
      const s = sessions.get(ws.data.sid)
      if (!s) return ws.close()
      voices.set(s.id, openVoice(s, frame => ws.send(frame)))
    },
    message(ws: any, raw: string | Buffer) {
      const m = readMedia(String(raw))
      if (m.kind === 'audio') voices.get(ws.data.sid)?.audio(m.data)
    },
    close(ws: any) {
      voices.get(ws.data.sid)?.close()
      voices.delete(ws.data.sid)
      const s = sessions.get(ws.data.sid)
      if (s) void endOfCall(s, 'audio closed')
    },
  }

  return { fetchHandler, websocket, placeCall, placeInterpret, onIncoming, onCallbacks, sessions, endOfCall, fileTask }
}

if (import.meta.main) {
  const cfg = loadConfig(process.env.TEAMS_PHONE_CONFIG || join(STATE_DIR, 'phone.json'))
  const phone = makePhone(cfg)
  Bun.serve({
    hostname: '127.0.0.1',
    port: cfg.port,
    fetch: (req, server) => phone.fetchHandler(req, server),
    websocket: phone.websocket,
    error(e) { log(`endpoint error: ${e}`); return new Response('error\n', { status: 500 }) },
  })
  log(`listening on 127.0.0.1:${cfg.port} for ${cfg.number}`)
}
