// DIVE-10411: /login must say WHY the sign-in link never came.
//
// lodar, 2026-12-11, /login on a self-hosted box: "Login didn't produce an auth
// link in time". The auth session had already ended in `error` and `5dive agent
// auth poll` carried the reason (the login screen's last lines, or "login process
// exited before printing an OAuth URL"), but the handler dropped it and always
// printed the timeout line, so neither the owner nor we could see what broke.
//
// Kept byte-identical in every Telegram bridge that has /login (the base and each
// fork; test/dive10411-login-fail-reason.test.ts holds the copies together). Pure:
// server.ts long-polls Telegram on import, so it cannot be unit-tested directly.

export type LoginPollState = { state?: string; url?: string; error?: string } | null | undefined

export const LOGIN_REASON_MAX = 300

// The reason as the owner should read it: no terminal control bytes, no runs of
// blank lines, cut to LOGIN_REASON_MAX characters.
export function loginReason(raw: string): string {
  const clean = raw
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return clean.length > LOGIN_REASON_MAX ? clean.slice(0, LOGIN_REASON_MAX - 1).trimEnd() + '…' : clean
}

// What to tell the owner when the wait for a sign-in link ended with no link.
// Returns null when the wait really ran out with the session still waiting for
// its link: the caller then keeps its own timeout line.
export function loginNoLinkText(s: LoginPollState): string | null {
  if (!s || s.url) return null
  const reason = s.error ? loginReason(s.error) : ''
  if (s.state === 'error') return `⚠️ Login failed: ${reason || 'unknown error'}\n\nTap /login to retry.`
  if (s.state === 'expired') {
    return reason
      ? `⚠️ Login failed: ${reason}\n\nTap /login to retry.`
      : `⏱️ The login session expired before a sign-in link came. Tap /login to retry.`
  }
  return null
}
