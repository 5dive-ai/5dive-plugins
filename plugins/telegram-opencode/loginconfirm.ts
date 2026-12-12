// DIVE-10412: after the /login code, the owner hears that it worked.
//
// lodar, 2026-12-12, /login on a self-hosted box: "stuck on Submitting… not
// showing it was successful" — "but it worked". The CLI's `auth poll` writes
// state ok, then restarts the agent's own unit to load the new token. Since
// DIVE-10411 that poll runs as a child of this bridge, inside that unit, so
// the restart kills the bridge before the poll returns ok and the ✅ line was
// never sent. The agent came back on the new login and nobody said so.
//
// The fix: a marker written before the code is submitted (or, for a device-code
// sign-in, before the wait for approval), read once on boot.
// The in-process ✅ (a CLI that does not restart us) clears it, so the owner
// never gets two. Pure apart from the marker file: server.ts long-polls
// Telegram on import, so it cannot be unit-tested directly.

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loginReason } from './loginfail.ts'

export const LOGIN_CONFIRM_FILE = 'login-confirm.json'
// A marker older than this is dropped silently: the restart that killed the
// poll comes seconds after the code, so an older one is from something else.
export const LOGIN_CONFIRM_MAX_AGE_MS = 10 * 60 * 1000
// A device-code sign-in waits for the owner to approve it, up to the session's
// hour: its marker names its own end (`until`), never later than this.
export const LOGIN_CONFIRM_MAX_WAIT_MS = 60 * 60 * 1000

export const LOGIN_SIGNED_IN_TEXT = '✅ Signed in — your agent is back on the new login.'
export const LOGIN_TIMED_OUT_TEXT = '⏱️ Login timed out — tap /login to start over.'

export type LoginConfirm = { chatId: string; sessionId: string; ts: number; until?: number }
export type LoginConfirmState = { state?: string; error?: string } | null | undefined

export function writeLoginConfirm(dir: string, m: LoginConfirm): void {
  const file = join(dir, LOGIN_CONFIRM_FILE)
  const tmp = `${file}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(m), { mode: 0o600 })
    renameSync(tmp, file)
  } catch {}
}

// Clears the marker, but only the one for this sign-in when a session id is
// given, so a newer /login's marker is never taken by an older one's ending.
export function clearLoginConfirm(dir: string, sessionId?: string): void {
  const file = join(dir, LOGIN_CONFIRM_FILE)
  if (sessionId !== undefined) {
    const cur = readLoginConfirm(dir)
    if (cur && cur.sessionId !== sessionId) return
  }
  try { rmSync(file, { force: true }) } catch {}
}

export function readLoginConfirm(dir: string): LoginConfirm | null {
  try {
    const j = JSON.parse(readFileSync(join(dir, LOGIN_CONFIRM_FILE), 'utf8'))
    if (j && typeof j.chatId === 'string' && j.chatId && typeof j.sessionId === 'string' && j.sessionId
      && typeof j.ts === 'number' && Number.isFinite(j.ts)) {
      const m: LoginConfirm = { chatId: j.chatId, sessionId: j.sessionId, ts: j.ts }
      if (typeof j.until === 'number' && Number.isFinite(j.until)) m.until = j.until
      return m
    }
  } catch {}
  return null
}

// What to tell the owner once the sign-in has ended. null = say nothing (the
// CLI gave no answer, so there is nothing true to report).
export function loginConfirmText(s: LoginConfirmState): string | null {
  if (!s) return null
  if (s.state === 'ok') return LOGIN_SIGNED_IN_TEXT
  if (s.state === 'error' || s.state === 'expired') {
    const reason = s.error ? loginReason(s.error) : ''
    return `⚠️ Login failed: ${reason || 'unknown error'}. Tap /login to retry.`
  }
  return LOGIN_TIMED_OUT_TEXT
}

export type LoginConfirmDeps = {
  // Polls the sign-in until it ends or `deadline` (epoch ms) passes; returns
  // the last state. A sign-in that already ended answers on the first poll.
  poll: (sessionId: string, deadline: number) => Promise<LoginConfirmState>
  send: (chatId: string, text: string) => Promise<unknown>
  // Called for a sign-in still waiting at the deadline, so it does not linger.
  cancel?: (sessionId: string) => Promise<unknown>
  now?: () => number
}

export type LoginConfirmOutcome = 'none' | 'stale' | 'sent' | 'silent' | 'superseded'

// On bridge boot: if a /login was cut off by the restart, finish it and say how
// it ended. The marker stays while the poll runs (a second cut keeps it for the
// next boot, still bounded by its age) and is cleared before the send, so a
// crash after the send can never repeat it.
export async function confirmLoginAfterRestart(dir: string, deps: LoginConfirmDeps): Promise<LoginConfirmOutcome> {
  const now = deps.now ?? Date.now
  const m = readLoginConfirm(dir)
  if (!m) {
    clearLoginConfirm(dir) // unreadable or half-written: drop it
    return 'none'
  }
  const deadline = m.until !== undefined
    ? Math.min(m.until, m.ts + LOGIN_CONFIRM_MAX_WAIT_MS)
    : m.ts + LOGIN_CONFIRM_MAX_AGE_MS
  if (now() >= deadline || m.ts > now() + 60_000) {
    clearLoginConfirm(dir, m.sessionId)
    return 'stale'
  }
  const s = await deps.poll(m.sessionId, deadline)
  const cur = readLoginConfirm(dir)
  if (!cur || cur.sessionId !== m.sessionId) return 'superseded'
  clearLoginConfirm(dir, m.sessionId)
  const text = loginConfirmText(s)
  if (!text) return 'silent'
  if (text === LOGIN_TIMED_OUT_TEXT && deps.cancel) {
    try { await deps.cancel(m.sessionId) } catch {}
  }
  await deps.send(m.chatId, text)
  return 'sent'
}
