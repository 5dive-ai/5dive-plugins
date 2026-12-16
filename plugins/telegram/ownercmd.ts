// DIVE-10812: /stop, /clear and /restart are the owner's.
//
// allowFrom is everyone the bot answers, not the owner: the 5dive app and a
// partner's cabinet both add guests there (wiki
// a-message-only-the-owner-may-read-goes-to-the-owners-record-not-allowfrom).
// Each of these three acts on the agent's ONE session, which every person in
// the chat shares: a guest's /stop interrupted the owner's work, /clear wiped
// it, /restart took the agent down. So only an owner runs them; a guest gets
// one plain line and nothing happens. /start, /help, /usage and /status stay
// open to guests: they read, they do not act on the session.
//
// Who the owner is comes from accessreq.ts isOwner(): the owners record, or,
// on a bot that has none yet, the first paired user. A bot with one person
// paired behaves exactly as before.
//
// Pure, so the test can import it (server.ts long-polls on import). server.ts
// asks ownerOnlyRefusal() before the lite handlers, before every
// COMMAND_REGISTRY handler and before the ho: taps; commands.ts is not touched
// (its bytes are pinned).

import { isOwner, type AccessLike } from './accessreq.ts'
import type { Lang } from './hooks/lib/lite.ts'

/** Commands that act on the agent's shared session: owners only. */
export const OWNER_ONLY_COMMANDS: readonly string[] = ['stop', 'clear', 'restart']

/** The buttons that do the same to the session: the context nudge's Clear now
 *  and Remember & clear (each ends in /clear) and /context's Restart. */
export const OWNER_ONLY_TAPS: Readonly<Record<string, string>> = {
  'ho:clear': 'clear',
  'ho:now': 'clear',
  'ho:restart': 'restart',
}

/** The command a tap stands for, or undefined (own keys only: a callback_data
 *  of "constructor" is not a command). */
export function ownerOnlyTapCommand(data: string): string | undefined {
  return Object.hasOwn(OWNER_ONLY_TAPS, data) ? OWNER_ONLY_TAPS[data] : undefined
}

export const OWNER_ONLY_TEXT: Record<Lang, string> = {
  en: 'Only the owner can do that.',
  ru: 'Это может сделать только владелец.',
}

/**
 * The line to send instead of running `cmd`, or null to run it. null for any
 * command outside OWNER_ONLY_COMMANDS and for an owner. A sender we cannot name
 * (no id) is refused: an owner-only command never runs for an unknown sender.
 */
export function ownerOnlyRefusal(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  cmd: string,
  lang: Lang,
): string | null {
  if (!OWNER_ONLY_COMMANDS.includes(cmd)) return null
  if (senderId && isOwner(access, senderId)) return null
  return OWNER_ONLY_TEXT[lang] ?? OWNER_ONLY_TEXT.en
}
