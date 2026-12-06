// plugins/teams/phone/jwt.ts — check the token ACS puts on its call callbacks
// and on the media websocket (DIVE-9956). RS256 against ACS's published keys,
// audience = the firm's ACS resource (its immutable id). node:crypto only.
//
// This is the second lock. The first is the unguessable path every URL we
// hand Microsoft carries; a request without it never reaches here.

import { createPublicKey, createVerify, type JsonWebKey } from 'node:crypto'

export const ACS_ISSUER = 'https://acscallautomation.communication.azure.com'
export const ACS_JWKS_URL = 'https://acscallautomation.communication.azure.com/calling/keys'
const SKEW_S = 300

const b64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

export type Jwks = { keys: Array<JsonWebKey & { kid?: string }> }

export function verifyAcsJwt(token: string, jwks: Jwks, audience: string, nowS = Math.floor(Date.now() / 1000)): { ok: true } | { ok: false; why: string } {
  const parts = token.split('.')
  if (parts.length !== 3) return { ok: false, why: 'not a JWT' }
  let header: any, claims: any
  try {
    header = JSON.parse(b64url(parts[0]).toString('utf8'))
    claims = JSON.parse(b64url(parts[1]).toString('utf8'))
  } catch { return { ok: false, why: 'unreadable JWT' } }
  if (header?.alg !== 'RS256') return { ok: false, why: `alg ${header?.alg}` }
  const jwk = jwks.keys.find(k => k.kid === header.kid)
  if (!jwk) return { ok: false, why: 'unknown key id' }
  let good = false
  try {
    const v = createVerify('RSA-SHA256')
    v.update(`${parts[0]}.${parts[1]}`)
    good = v.verify(createPublicKey({ key: jwk, format: 'jwk' }), b64url(parts[2]))
  } catch { return { ok: false, why: 'bad key' } }
  if (!good) return { ok: false, why: 'bad signature' }
  if (claims.iss !== ACS_ISSUER) return { ok: false, why: 'wrong issuer' }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!aud.some((a: unknown) => typeof a === 'string' && a.toLowerCase() === audience.toLowerCase())) return { ok: false, why: 'wrong audience' }
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < nowS) return { ok: false, why: 'expired' }
  if (typeof claims.nbf === 'number' && claims.nbf - SKEW_S > nowS) return { ok: false, why: 'not yet valid' }
  return { ok: true }
}

// Keys cached for an hour; refetched once on an unknown kid (Microsoft rolls them).
export function makeKeyStore(fetchImpl: typeof fetch = fetch, url = ACS_JWKS_URL) {
  let cache: Jwks | null = null, at = 0
  async function load(): Promise<Jwks> {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(5000) })
    if (!r.ok) throw new Error(`ACS keys: ${r.status}`)
    const j = await r.json() as Jwks
    if (!Array.isArray(j?.keys)) throw new Error('ACS keys: no keys')
    cache = j; at = Date.now()
    return j
  }
  return async function check(authHeader: string | null, audience: string) {
    const m = /^Bearer\s+(\S+)$/i.exec(authHeader ?? '')
    if (!m) return { ok: false as const, why: 'no bearer token' }
    const jwks = cache && Date.now() - at < 3_600_000 ? cache : await load()
    let r = verifyAcsJwt(m[1], jwks, audience)
    if (!r.ok && r.why === 'unknown key id') r = verifyAcsJwt(m[1], await load(), audience)
    return r
  }
}
