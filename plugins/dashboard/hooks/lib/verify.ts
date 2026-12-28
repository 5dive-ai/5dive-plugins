// DIVE-11957: Anthropic asks an account to verify itself. Claude Code ends the
// turn with `error: "verification_required"` and the text "Your account can't
// receive replies from Claude right now. You can find the next step in the
// Anthropic Verification Portal: https://portal.anthropic.com/verify?org=…"
// (read off a refused seat, 2026-12-23). The sign-in itself works, so signing in
// again changes nothing: the page behind that link is the fix. The owner used to
// get only the bare code.
//
// Shared with the dashboard plugin's StopFailure hook (hooks/SHARED.txt). The
// CLI's stuck-login message reads the same case in src/lib/seat_refusal.sh.

import type { HookPayload, TranscriptContentBlock, TranscriptEntry } from './types'
import type { Lang } from './lite'

const VERIFY_RE = /verification_required|anthropic verification portal/i

/** One line of Claude Code's: does Anthropic want this account verified? */
export function isVerifyText(text: string | null | undefined, error?: string | null): boolean {
  return error === 'verification_required' || VERIFY_RE.test(text ?? '')
}

/**
 * The first https link in the text whose host is Anthropic's own, or null. The
 * owner is told to open it, so any other host (a look-alike, a user@host trick,
 * a port) is dropped.
 */
export function anthropicLink(text: string | null | undefined): string | null {
  for (const raw of (text ?? '').match(/https:\/\/[^\s<>"'`()[\]{}\\]+/gi) ?? []) {
    let u: URL
    try {
      u = new URL(raw.replace(/[.,;:!?]+$/, ''))
    } catch {
      continue
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) continue
    if (/^(?:[a-z0-9-]+\.)*(?:anthropic\.com|claude\.com|claude\.ai)$/.test(u.hostname)) return u.href
  }
  return null
}

function entryText(e: TranscriptEntry): string {
  const content = e.message?.content
  if (!Array.isArray(content)) return typeof content === 'string' ? content : ''
  return (content as TranscriptContentBlock[])
    .filter(b => b.type === 'text' && typeof b.text === 'string')
    .map(b => b.text as string)
    .join(' ')
}

/**
 * The turn ended on Anthropic's request to verify the account: `{ link }` (null
 * when no Anthropic link came with it), else null. Read from the NEWEST assistant
 * entry when it is Claude Code's API-error message, and from the payload's own
 * error fields. The agent's own words never count: a chat about "verification"
 * is conversation.
 */
export function verifyRequest(entries: TranscriptEntry[], payload: HookPayload = {}): { link: string | null } | null {
  const last = entries.findLast(e => e.type === 'assistant')
  const said = last?.isApiErrorMessage ? entryText(last) : ''
  const saidError = last?.isApiErrorMessage && typeof last.error === 'string' ? last.error : null
  const code = typeof payload.error === 'string' ? payload.error : null
  const own = [payload.error_details, payload.message, payload.reason].filter((v): v is string => typeof v === 'string')
  const asked = isVerifyText(said, saidError) || isVerifyText(null, code) || own.some(v => isVerifyText(v))
  if (!asked) return null
  // The harness's own last line counts for the link only once the case is known.
  for (const t of [said, ...own, payload.last_assistant_message]) {
    const link = anthropicLink(t)
    if (link) return { link }
  }
  return { link: null }
}

/** What the chat gets. The same words for an owner and a partner's client: no "5dive", no "sign in again". */
export function verifyNotice(link: string | null, lang: Lang): string {
  if (lang === 'ru') {
    return "Я сейчас не могу ответить: Anthropic просит подтвердить аккаунт Claude, на котором я работаю.\n\n" +
      (link ? `Чтобы это исправить, откройте страницу и пройдите проверку: ${link}` : 'Чтобы это исправить, владельцу аккаунта нужно пройти проверку у Anthropic.')
  }
  return "I can't answer right now: Anthropic needs to verify the Claude account I run on.\n\n" +
    (link ? `To fix it, open this page and follow the steps: ${link}` : "To fix it, the account's owner needs to complete the check with Anthropic.")
}
