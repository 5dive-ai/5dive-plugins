// plugins/teams/phone/acs.ts — the agent's Teams phone number, Microsoft side
// (DIVE-9956). Pure helpers plus a tiny REST client for Azure Communication
// Services (ACS) Call Automation. No dependencies, so `bun test` runs it on a
// runner with nothing installed and the copy under /usr/local/lib runs as is.
//
// The firm owns every Microsoft piece: its Teams resource account (one per
// agent) holds the number, its own ACS resource is linked to that account, and
// a call to the number reaches THIS box (Event Grid webhook) and nothing of
// 5dive's. Docs: learn.microsoft.com/azure/communication-services/concepts/
// interop/tpe/teams-phone-extensibility-overview.

import { createHash, createHmac } from 'node:crypto'

export const API_VERSION = '2026-03-12'
// The Teams-extension access assignment API (lets this ACS resource take calls
// for one resource account). Its own, older version.
export const ASSIGN_API_VERSION = '2025-06-30'

export type Acs = { endpoint: string; accessKey: string }

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isGuid = (s: unknown): s is string => typeof s === 'string' && GUID.test(s)
export const isE164 = (s: unknown): s is string => typeof s === 'string' && /^\+[1-9][0-9]{6,14}$/.test(s)

// "endpoint=https://x.communication.azure.com/;accesskey=BASE64" — as the
// Azure portal's Keys page shows it. Only *.communication.azure.com (and the
// sovereign clouds' equivalents) may receive our signed requests.
const ACS_HOSTS = ['communication.azure.com', 'communication.azure.us', 'communication.azure.cn']
export function parseConnectionString(raw: string): Acs {
  const parts: Record<string, string> = {}
  for (const seg of raw.trim().split(';')) {
    const i = seg.indexOf('=')
    if (i > 0) parts[seg.slice(0, i).trim().toLowerCase()] = seg.slice(i + 1).trim()
  }
  const ep = parts['endpoint'], key = parts['accesskey']
  if (!ep || !key) throw new Error('not an ACS connection string (want endpoint=…;accesskey=…)')
  let u: URL
  try { u = new URL(ep) } catch { throw new Error('ACS endpoint is not a URL') }
  if (u.protocol !== 'https:') throw new Error('ACS endpoint must be https')
  const h = u.hostname.toLowerCase()
  if (!ACS_HOSTS.some(d => h.endsWith('.' + d))) throw new Error(`refusing ACS endpoint host: ${h}`)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(key)) throw new Error('ACS access key is not base64')
  return { endpoint: `https://${u.host}`, accessKey: key }
}

// HMAC-SHA256 request signing, as ACS documents it ("Sign an HTTP request"):
//   string-to-sign = VERB \n path?query \n x-ms-date;host;x-ms-content-sha256
export function signRequest(acs: Acs, method: string, pathAndQuery: string, body: string, date: string) {
  const host = new URL(acs.endpoint).host
  const contentHash = createHash('sha256').update(body, 'utf8').digest('base64')
  const toSign = `${method.toUpperCase()}\n${pathAndQuery}\n${date};${host};${contentHash}`
  const sig = createHmac('sha256', Buffer.from(acs.accessKey, 'base64')).update(toSign, 'utf8').digest('base64')
  return {
    'x-ms-date': date,
    'x-ms-content-sha256': contentHash,
    Authorization: `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${sig}`,
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export async function acsRequest(acs: Acs, method: string, path: string, body: unknown, fetchImpl: Fetch = fetch): Promise<any> {
  const text = body === undefined ? '' : JSON.stringify(body)
  const headers: Record<string, string> = {
    ...signRequest(acs, method, path, text, new Date().toUTCString()),
    'content-type': 'application/json',
  }
  const res = await fetchImpl(acs.endpoint + path, { method, headers, body: text || undefined })
  const out = await res.text()
  if (!res.ok) {
    let msg = out.slice(0, 300)
    try { msg = JSON.parse(out)?.error?.message ?? msg } catch {}
    throw new Error(`ACS ${method} ${path.split('?')[0]} → ${res.status}: ${msg}`)
  }
  return out ? JSON.parse(out) : {}
}

// Two-way audio at 24 kHz mono PCM: the same format OpenAI's realtime voice
// speaks, so the bridge passes the bytes through without resampling.
export function mediaStreaming(transportUrl: string) {
  return {
    transportUrl,
    transportType: 'websocket',
    contentType: 'audio',
    audioChannelType: 'mixed',
    startMediaStreaming: true,
    enableBidirectional: true,
    enableDtmfTones: false,
    audioFormat: 'pcm24KMono',
  }
}

export function answerCall(acs: Acs, incomingCallContext: string, callbackUri: string, mediaUrl: string, f?: Fetch) {
  return acsRequest(acs, 'POST', `/calling/callConnections:answer?api-version=${API_VERSION}`, {
    incomingCallContext,
    callbackUri,
    mediaStreamingOptions: mediaStreaming(mediaUrl),
  }, f)
}

// Server-placed call out, shown with the resource account's number as caller
// ID ("teamsAppSource" = the account's Entra object id). The firm's line must
// allow it: a Pay-As-You-Go Calling Plan on the account, or its Operator
// Connect carrier enabling outbound for voice applications.
export function createCallBody(resourceAccountOid: string, to: string, callbackUri: string, mediaUrl: string, operationContext: string) {
  return {
    targets: [{ kind: 'phoneNumber', rawId: `4:${to}`, phoneNumber: { value: to } }],
    teamsAppSource: { appId: resourceAccountOid, cloud: 'public' },
    callbackUri,
    operationContext,
    mediaStreamingOptions: mediaStreaming(mediaUrl),
  }
}

export function createCall(acs: Acs, resourceAccountOid: string, to: string, callbackUri: string, mediaUrl: string, ctx: string, f?: Fetch) {
  return acsRequest(acs, 'POST', `/calling/callConnections?api-version=${API_VERSION}`,
    createCallBody(resourceAccountOid, to, callbackUri, mediaUrl, ctx), f)
}

// Bring one more phone into a live call (DIVE-10455, the interpreter: the
// owner's leg is up, now ring the person they want to talk to). Same caller
// ID as the call itself: the resource account's number.
export function addParticipantBody(to: string, operationContext: string) {
  return {
    participantToAdd: { kind: 'phoneNumber', rawId: `4:${to}`, phoneNumber: { value: to } },
    operationContext,
    invitationTimeoutInSeconds: 60,
  }
}

export function addParticipant(acs: Acs, callConnectionId: string, to: string, ctx: string, f?: Fetch) {
  return acsRequest(acs, 'POST', `/calling/callConnections/${encodeURIComponent(callConnectionId)}/participants:add?api-version=${API_VERSION}`,
    addParticipantBody(to, ctx), f)
}

export function hangUp(acs: Acs, callConnectionId: string, f?: Fetch) {
  return acsRequest(acs, 'POST', `/calling/callConnections/${encodeURIComponent(callConnectionId)}:terminate?api-version=${API_VERSION}`, {}, f)
}

// Let this ACS resource take calls for the resource account (the step the
// quickstart does by hand). Idempotent on Microsoft's side.
export function assignResourceAccount(acs: Acs, tenantId: string, resourceAccountOid: string, f?: Fetch) {
  return acsRequest(acs, 'PUT',
    `/access/teamsExtension/tenants/${tenantId}/assignments/${resourceAccountOid}?api-version=${ASSIGN_API_VERSION}`,
    { principalType: 'teamsResourceAccount' }, f)
}

// ---- Event Grid (the "a call is ringing" webhook) ----

export type IncomingCall = { to: string; from: string; context: string; correlationId?: string }

// Event Grid posts either its own schema (eventType/data) or CloudEvents
// (type/data). Both are arrays. Returns what the endpoint must do.
export function readEventGrid(body: unknown):
  | { kind: 'validate'; code: string }
  | { kind: 'calls'; calls: IncomingCall[] }
  | { kind: 'bad' } {
  if (!Array.isArray(body) || body.length === 0 || body.length > 50) return { kind: 'bad' }
  const calls: IncomingCall[] = []
  for (const ev of body) {
    const type = ev?.eventType ?? ev?.type
    const data = ev?.data
    if (type === 'Microsoft.EventGrid.SubscriptionValidationEvent' && typeof data?.validationCode === 'string') {
      return { kind: 'validate', code: data.validationCode }
    }
    if (type === 'Microsoft.Communication.IncomingCall' && typeof data?.incomingCallContext === 'string') {
      calls.push({
        to: String(data?.to?.rawId ?? ''),
        from: String(data?.from?.phoneNumber?.value ?? data?.from?.rawId ?? 'unknown'),
        context: data.incomingCallContext,
        correlationId: typeof data?.correlationId === 'string' ? data.correlationId : undefined,
      })
    }
  }
  return { kind: 'calls', calls }
}

// One ACS resource may serve several agents' numbers; each agent answers only
// the calls to its own resource account ("28:orgid:<oid>", also seen with a
// cloud prefix such as "28:gcch:" in sovereign clouds).
export function isForAccount(toRawId: string, resourceAccountOid: string): boolean {
  const m = /^28:[a-z0-9-]+:([0-9a-f-]{36})$/i.exec(toRawId.trim())
  return !!m && m[1].toLowerCase() === resourceAccountOid.toLowerCase()
}

// ---- Call Automation callbacks ----

export type CallEvent = { type: string; callConnectionId: string; operationContext?: string; reason?: string }

export function readCallbacks(body: unknown): CallEvent[] {
  const list = Array.isArray(body) ? body : [body]
  const out: CallEvent[] = []
  for (const ev of list.slice(0, 50)) {
    const type = String(ev?.type ?? ev?.eventType ?? '').replace(/^Microsoft\.Communication\./, '')
    const d = ev?.data ?? {}
    if (!type || typeof d.callConnectionId !== 'string') continue
    out.push({
      type,
      callConnectionId: d.callConnectionId,
      operationContext: typeof d.operationContext === 'string' ? d.operationContext : undefined,
      reason: d.resultInformation?.message ? String(d.resultInformation.message).slice(0, 200) : undefined,
    })
  }
  return out
}

// ---- media websocket frames ----

export type MediaIn = { kind: 'meta'; sampleRate: number } | { kind: 'audio'; data: string; silent: boolean } | { kind: 'other' }

export function readMedia(raw: string): MediaIn {
  let m: any
  try { m = JSON.parse(raw) } catch { return { kind: 'other' } }
  const kind = m?.kind ?? m?.Kind
  if (kind === 'AudioMetadata') return { kind: 'meta', sampleRate: Number(m?.audioMetadata?.sampleRate ?? 0) }
  if (kind === 'AudioData') {
    const a = m?.audioData ?? m?.AudioData
    if (typeof a?.data === 'string') return { kind: 'audio', data: a.data, silent: !!a.silent }
  }
  return { kind: 'other' }
}

export const audioOut = (b64: string) => JSON.stringify({ kind: 'AudioData', audioData: { data: b64 }, stopAudio: null })
export const stopAudioOut = () => JSON.stringify({ kind: 'StopAudio', audioData: null, stopAudio: {} })
