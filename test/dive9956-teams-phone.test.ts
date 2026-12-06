// DIVE-9956: the agent's own Teams phone number. Every arm runs offline: ACS
// and OpenAI are fakes that record what the bridge sent them.
import { describe, test, expect } from 'bun:test'
import { generateKeyPairSync, createSign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  parseConnectionString, signRequest, readEventGrid, isForAccount, createCallBody, readMedia, audioOut, stopAudioOut, readCallbacks,
} from '../plugins/teams/phone/acs.ts'
import { verifyAcsJwt, ACS_ISSUER } from '../plugins/teams/phone/jwt.ts'
import { readRealtime, sessionUpdate, outboundInstructions, Transcript } from '../plugins/teams/phone/realtime.ts'
import { makePhone, type PhoneConfig } from '../plugins/teams/phone/server.ts'

const KEY = Buffer.from('fixture-access-key-not-a-real-one').toString('base64')
const CONN = `endpoint=https://fixture-acs.communication.azure.com/;accesskey=${KEY}`
const RA = '11111111-2222-3333-4444-555555555555'
const OTHER_RA = '99999999-2222-3333-4444-555555555555'
const RES = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const T = 'a'.repeat(40)

describe('connection string', () => {
  test('reads endpoint and key', () => {
    expect(parseConnectionString(CONN)).toEqual({ endpoint: 'https://fixture-acs.communication.azure.com', accessKey: KEY })
  })
  test('refuses a host that is not ACS, and plain http', () => {
    expect(() => parseConnectionString(`endpoint=https://evil.example.com/;accesskey=${KEY}`)).toThrow(/refusing/)
    expect(() => parseConnectionString(`endpoint=https://x.communication.azure.com.evil.io/;accesskey=${KEY}`)).toThrow(/refusing/)
    expect(() => parseConnectionString(`endpoint=http://x.communication.azure.com/;accesskey=${KEY}`)).toThrow(/https/)
    expect(() => parseConnectionString('endpoint=https://x.communication.azure.com/')).toThrow()
  })
})

describe('HMAC signing', () => {
  test('matches an independent openssl computation', () => {
    const acs = parseConnectionString(CONN)
    const date = 'Sat, 06 Dec 2026 10:00:00 GMT'
    const body = '{"a":1}'
    const h = signRequest(acs, 'post', '/calling/callConnections?api-version=2026-03-12', body, date)
    const hash = spawnSync('openssl', ['dgst', '-sha256', '-binary'], { input: body }).stdout.toString('base64')
    expect(h['x-ms-content-sha256']).toBe(hash)
    const toSign = `POST\n/calling/callConnections?api-version=2026-03-12\n${date};fixture-acs.communication.azure.com;${hash}`
    const hexKey = Buffer.from(KEY, 'base64').toString('hex')
    const sig = spawnSync('openssl', ['dgst', '-sha256', '-mac', 'HMAC', '-macopt', `hexkey:${hexKey}`, '-binary'], { input: toSign }).stdout.toString('base64')
    expect(h.Authorization).toBe(`HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${sig}`)
  })
})

describe('Event Grid', () => {
  test('validation handshake', () => {
    expect(readEventGrid([{ eventType: 'Microsoft.EventGrid.SubscriptionValidationEvent', data: { validationCode: 'abc' } }])).toEqual({ kind: 'validate', code: 'abc' })
  })
  test('an incoming call, Event Grid and CloudEvents schema', () => {
    const data = { to: { rawId: `28:orgid:${RA}` }, from: { phoneNumber: { value: '+14155550100' } }, incomingCallContext: 'ctx' }
    for (const ev of [{ eventType: 'Microsoft.Communication.IncomingCall', data }, { type: 'Microsoft.Communication.IncomingCall', data }]) {
      const r = readEventGrid([ev])
      expect(r).toEqual({ kind: 'calls', calls: [{ to: `28:orgid:${RA}`, from: '+14155550100', context: 'ctx', correlationId: undefined }] })
    }
  })
  test('not an array is bad', () => {
    expect(readEventGrid({}).kind).toBe('bad')
    expect(readEventGrid([]).kind).toBe('bad')
  })
  test('answers only its own resource account', () => {
    expect(isForAccount(`28:orgid:${RA}`, RA)).toBe(true)
    expect(isForAccount(`28:orgid:${RA.toUpperCase()}`, RA)).toBe(true)
    expect(isForAccount(`28:gcch:${RA}`, RA)).toBe(true)
    expect(isForAccount(`28:orgid:${OTHER_RA}`, RA)).toBe(false)
    expect(isForAccount(`8:acs:${RA}`, RA)).toBe(false)
    expect(isForAccount(`28:orgid:${RA}x`, RA)).toBe(false)
  })
})

describe('call out', () => {
  test('carries the resource account as caller and two-way 24 kHz audio', () => {
    const b = createCallBody(RA, '+14155550100', 'https://h/cb', 'wss://h/media', 'ctx')
    expect(b.teamsAppSource).toEqual({ appId: RA, cloud: 'public' })
    expect(b.targets[0]).toEqual({ kind: 'phoneNumber', rawId: '4:+14155550100', phoneNumber: { value: '+14155550100' } })
    expect(b.mediaStreamingOptions).toMatchObject({ transportUrl: 'wss://h/media', enableBidirectional: true, audioFormat: 'pcm24KMono', startMediaStreaming: true })
  })
})

describe('media frames', () => {
  test('read ACS audio and write audio and stop frames', () => {
    expect(readMedia(JSON.stringify({ kind: 'AudioData', audioData: { data: 'QUJD', silent: false } }))).toEqual({ kind: 'audio', data: 'QUJD', silent: false })
    expect(readMedia(JSON.stringify({ kind: 'AudioMetadata', audioMetadata: { sampleRate: 24000 } }))).toEqual({ kind: 'meta', sampleRate: 24000 })
    expect(readMedia('nope')).toEqual({ kind: 'other' })
    expect(JSON.parse(audioOut('QUJD'))).toEqual({ kind: 'AudioData', audioData: { data: 'QUJD' }, stopAudio: null })
    expect(JSON.parse(stopAudioOut()).kind).toBe('StopAudio')
  })
  test('callbacks', () => {
    expect(readCallbacks([{ type: 'Microsoft.Communication.CallDisconnected', data: { callConnectionId: 'c1' } }])).toEqual([{ type: 'CallDisconnected', callConnectionId: 'c1', operationContext: undefined, reason: undefined }])
  })
})

describe('realtime', () => {
  test('GA and beta event names', () => {
    expect(readRealtime(JSON.stringify({ type: 'response.output_audio.delta', delta: 'QQ==' }))).toEqual({ kind: 'audio', b64: 'QQ==' })
    expect(readRealtime(JSON.stringify({ type: 'response.audio.delta', delta: 'QQ==' }))).toEqual({ kind: 'audio', b64: 'QQ==' })
    expect(readRealtime(JSON.stringify({ type: 'input_audio_buffer.speech_started' }))).toEqual({ kind: 'barge_in' })
    expect(readRealtime(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'hi' }))).toEqual({ kind: 'said', who: 'caller', text: 'hi' })
    expect(readRealtime(JSON.stringify({ type: 'response.function_call_arguments.done', call_id: 'k', name: 'file_task', arguments: '{"text":"x"}' })))
      .toEqual({ kind: 'tool', callId: 'k', name: 'file_task', args: { text: 'x' } })
  })
  test('session carries the rules and both tools', () => {
    const s = sessionUpdate({ instructions: 'You answer for Acme.' }) as any
    expect(s.session.instructions).toContain('You answer for Acme.')
    expect(s.session.instructions).toContain('file_task')
    expect(s.session.audio.input.format).toEqual({ type: 'audio/pcm', rate: 24000 })
    expect(s.session.tools.map((t: any) => t.name)).toEqual(['file_task', 'end_call'])
    expect(outboundInstructions('base', 'book a table for four', 'Thai')).toContain('Speak Thai')
  })
  test('transcript keeps the newest words under the cap', () => {
    const t = new Transcript()
    for (let i = 0; i < 2000; i++) t.add('caller', `line ${i} ${'x'.repeat(20)}`)
    expect(t.text().length).toBeLessThanOrEqual(12_000)
    expect(t.text()).toContain('line 1999')
  })
})

describe('ACS JWT', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' } as any
  const b64u = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const mint = (claims: any, kid = 'k1') => {
    const head = `${b64u({ alg: 'RS256', kid })}.${b64u(claims)}`
    const s = createSign('RSA-SHA256'); s.update(head)
    return `${head}.${s.sign(privateKey).toString('base64url')}`
  }
  const now = 1_800_000_000
  const good = { iss: ACS_ISSUER, aud: RES, exp: now + 600, nbf: now - 10 }
  test('accepts a token for our resource', () => {
    expect(verifyAcsJwt(mint(good), { keys: [jwk] }, RES, now)).toEqual({ ok: true })
  })
  test('refuses wrong audience, issuer, expiry, key and tampering', () => {
    expect(verifyAcsJwt(mint({ ...good, aud: 'other' }), { keys: [jwk] }, RES, now).ok).toBe(false)
    expect(verifyAcsJwt(mint({ ...good, iss: 'https://evil' }), { keys: [jwk] }, RES, now).ok).toBe(false)
    expect(verifyAcsJwt(mint({ ...good, exp: now - 1000 }), { keys: [jwk] }, RES, now).ok).toBe(false)
    expect(verifyAcsJwt(mint(good, 'k2'), { keys: [jwk] }, RES, now).ok).toBe(false)
    const [h, , s] = mint(good).split('.')
    expect(verifyAcsJwt(`${h}.${b64u({ ...good, aud: RES, exp: now + 99999 })}.${s}`, { keys: [jwk] }, RES, now).ok).toBe(false)
  })
})

// ---- the bridge, end to end against fakes ----

function cfg(over: Partial<PhoneConfig> = {}): PhoneConfig {
  return {
    port: 39999, public_url: 'https://teams-phone-ann.box.5dive.com', path_token: T, control_token: 'b'.repeat(40),
    acs_connection_string: CONN, acs_resource_id: RES, tenant_id: '22222222-2222-2222-2222-222222222222', resource_account_oid: RA,
    number: '+12065550199', openai_api_key: 'fixture-openai', instructions: 'You answer the phone for Acme.',
    task_hook_url: 'https://box.5dive.com/hooks/phone-x', task_hook_secret: 'fixture-hook', verify_jwt: false, ...over,
  }
}

function fakes() {
  const calls: Array<{ url: string; init: any }> = []
  const fetchImpl = (async (url: string, init: any) => {
    calls.push({ url, init })
    if (url.includes('/calling/callConnections')) return new Response(JSON.stringify({ callConnectionId: 'conn-1' }), { status: 201 })
    return new Response('', { status: 200 })
  }) as any
  const sockets: any[] = []
  class FakeWS {
    sent: string[] = []; onopen?: () => void; onmessage?: (m: any) => void; onerror?: () => void
    constructor(public url: string, public opts: any) { sockets.push(this) }
    send(m: string) { this.sent.push(m) }
    close() {}
  }
  return { calls, fetchImpl, sockets, FakeWS }
}

const ring = (to: string) => [{ eventType: 'Microsoft.Communication.IncomingCall', data: { to: { rawId: `28:orgid:${to}` }, from: { phoneNumber: { value: '+14155550100' } }, incomingCallContext: 'ctx-1' } }]

describe('bridge', () => {
  test('answers a call to its own number with signed request and token-carrying URLs', async () => {
    const fk = fakes()
    const p = makePhone(cfg(), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    const r = await p.onIncoming(ring(RA))
    expect(r.status).toBe(200)
    expect(fk.calls).toHaveLength(1)
    const c = fk.calls[0]
    expect(c.url).toBe('https://fixture-acs.communication.azure.com/calling/callConnections:answer?api-version=2026-03-12')
    expect(c.init.headers.Authorization).toMatch(/^HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=/)
    const body = JSON.parse(c.init.body)
    expect(body.incomingCallContext).toBe('ctx-1')
    expect(body.callbackUri).toStartWith(`https://teams-phone-ann.box.5dive.com/p/${T}/events?s=`)
    expect(body.mediaStreamingOptions.transportUrl).toStartWith(`wss://teams-phone-ann.box.5dive.com/p/${T}/media?s=`)
    expect(p.sessions.size).toBe(1)
  })

  test('leaves a call to another agent\'s number alone', async () => {
    const fk = fakes()
    const p = makePhone(cfg(), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    await p.onIncoming(ring(OTHER_RA))
    expect(fk.calls).toHaveLength(0)
    expect(p.sessions.size).toBe(0)
  })

  test('public routes need the path token; control needs the control token', async () => {
    const fk = fakes()
    const p = makePhone(cfg(), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    const post = (path: string, body: any, headers: any = {}) => p.fetchHandler(new Request(`http://127.0.0.1${path}`, { method: 'POST', body: JSON.stringify(body), headers }))
    expect((await post('/p/wrong/incoming', ring(RA)))!.status).toBe(404)
    expect((await post('/control/call', { to: '+14155550100', brief: 'x' }))!.status).toBe(404)
    expect((await post('/control/call', { to: '+14155550100', brief: 'x' }, { 'x-control-token': 'c'.repeat(40) }))!.status).toBe(404)
    expect(fk.calls).toHaveLength(0)
    const ok = await post('/control/call', { to: '+14155550100', brief: 'Book a table for four on Friday at 8', language: 'Thai' }, { 'x-control-token': 'b'.repeat(40) })
    expect(ok!.status).toBe(200)
    const sent = JSON.parse(fk.calls[0].init.body)
    expect(fk.calls[0].url).toBe('https://fixture-acs.communication.azure.com/calling/callConnections?api-version=2026-03-12')
    expect(sent.teamsAppSource).toEqual({ appId: RA, cloud: 'public' })
    const bad = await post('/control/call', { to: '4155550100', brief: 'x' }, { 'x-control-token': 'b'.repeat(40) })
    expect(bad!.status).toBe(400)
  })

  test('validation handshake is answered on the token path', async () => {
    const fk = fakes()
    const p = makePhone(cfg(), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    const r = await p.fetchHandler(new Request(`http://127.0.0.1/p/${T}/incoming`, { method: 'POST', body: JSON.stringify([{ eventType: 'Microsoft.EventGrid.SubscriptionValidationEvent', data: { validationCode: 'v1' } }]) }))
    expect(await r!.json()).toEqual({ validationResponse: 'v1' })
  })

  test('callbacks refuse a missing token when the JWT check is on', async () => {
    const fk = fakes()
    const p = makePhone(cfg({ verify_jwt: true }), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    const r = await p.fetchHandler(new Request(`http://127.0.0.1/p/${T}/events`, { method: 'POST', body: '[]' }))
    expect(r!.status).toBe(401)
  })

  test('audio both ways, a task from the call, and the end-of-call task', async () => {
    const fk = fakes()
    const p = makePhone(cfg(), { fetch: fk.fetchImpl, WebSocketImpl: fk.FakeWS })
    await p.onIncoming(ring(RA))
    const sid = [...p.sessions.keys()][0]
    const toCall: string[] = []
    const acsWs = { data: { sid }, send: (m: string) => toCall.push(m), close() {} }
    p.websocket.open(acsWs)
    const rt = fk.sockets[0]
    expect(rt.url).toBe('wss://api.openai.com/v1/realtime?model=gpt-realtime')
    expect(rt.opts.headers.Authorization).toBe('Bearer fixture-openai')
    p.websocket.message(acsWs, JSON.stringify({ kind: 'AudioData', audioData: { data: 'Q0FMTEVS' } }))
    rt.onopen()
    expect(JSON.parse(rt.sent[0]).type).toBe('session.update')
    expect(JSON.parse(rt.sent[1]).type).toBe('response.create')
    expect(JSON.parse(rt.sent[2])).toEqual({ type: 'input_audio_buffer.append', audio: 'Q0FMTEVS' })
    await rt.onmessage({ data: JSON.stringify({ type: 'response.output_audio.delta', delta: 'QUdFTlQ=' }) })
    expect(JSON.parse(toCall[0])).toEqual({ kind: 'AudioData', audioData: { data: 'QUdFTlQ=' }, stopAudio: null })
    await rt.onmessage({ data: JSON.stringify({ type: 'input_audio_buffer.speech_started' }) })
    expect(JSON.parse(toCall[1]).kind).toBe('StopAudio')
    await rt.onmessage({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Please call me back tomorrow' }) })
    await rt.onmessage({ data: JSON.stringify({ type: 'response.function_call_arguments.done', call_id: 'fc1', name: 'file_task', arguments: '{"text":"Call Bob back tomorrow","caller_name":"Bob"}' }) })
    const hook1 = fk.calls.find(c => c.url === 'https://box.5dive.com/hooks/phone-x')!
    expect(hook1.init.headers.authorization).toBe('Bearer fixture-hook')
    expect(JSON.parse(hook1.init.body).text).toBe('Call Bob back tomorrow\nCaller: Bob +14155550100')
    expect(rt.sent.some((m: string) => JSON.parse(m).item?.call_id === 'fc1')).toBe(true)
    // Microsoft's hang-up event and the audio socket closing race each other.
    const hungUp = p.onCallbacks([{ type: 'Microsoft.Communication.CallDisconnected', data: { callConnectionId: 'conn-1' } }], sid)
    p.websocket.close(acsWs)
    await hungUp
    await new Promise(r => setTimeout(r, 5))
    const hooks = fk.calls.filter(c => c.url === 'https://box.5dive.com/hooks/phone-x')
    expect(hooks).toHaveLength(2)
    const last = JSON.parse(hooks[1].init.body).text
    expect(last).toContain('Teams phone call from +14155550100 to +12065550199 ended (hung up')
    expect(last).toContain('Caller: Please call me back tomorrow')
    expect(p.sessions.size).toBe(0)
  })
})
