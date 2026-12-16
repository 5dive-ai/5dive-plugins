// DIVE-10812: the commands that act on the agent's shared session are the owner's.
//
// allowFrom is everyone the bot answers, not the owner: the 5dive app and a
// partner's cabinet both add guests there (wiki
// a-message-only-the-owner-may-read-goes-to-the-owners-record-not-allowfrom).
// The agent has ONE session, which every person in the chat shares: a guest's
// /stop interrupted the owner's work, /clear wiped it, /restart took the agent
// down. So only an owner runs those; a guest gets one plain line and nothing
// happens.
//
// Who the owner is comes from accessreq.ts isOwner(): the owners record, or,
// on a bot that has none yet, the first paired user. A bot with one person
// paired behaves exactly as before.
//
// Two lists, because the two profiles have different commands:
//   OWNER_ONLY_COMMANDS       lite and full: stop, clear, restart (report 3736).
//                              Lite's other commands (start, help, usage,
//                              status, account = a link to the client's own
//                              account page) stay open.
//   FULL_OWNER_ONLY_COMMANDS  the full profile's registry. The decision, per
//                              command (quinn's reject, iteration 1):
//     owner-only, acts on the session or the box:
//       stop clear restart  C-c / /clear into the pane, _self_restart
//       update              refreshes plugins, then _self_restart
//       resume              _self_restart into the checkpointed session
//       checkpoint          repoints what the owner's next /resume restarts into
//       goal                types /loop (or pause/clear) into the session
//       model effort        switch the session's model / effort
//       login account       swap the agent's AI sign-in / account (restarts)
//       agents team         start, stop, restart other agents on the box
//                           (team is the same handler)
//       task                files a row on the box's shared queue
//       digest alerts       change the box's digest and limit-alert settings
//     open to a paired guest, they read and change nothing:
//       start help status context usage tasks inbox heartbeat org
//     (/context's Remember & clear and Restart buttons are gated as taps; its
//     nudge on/off button flips only whether nudges are posted, left open.)
//
// Taps: a picker button does what its command does, so it is asked as that
// command: the ho: buttons, /model's model:/effort:, /account's account: and
// rot:, the limit notice's lsw: switch, /alerts' la: switches. A guest is
// never sent those pickers once the command is refused, and a forged or
// forwarded tap is refused the same way.
//
// Pure, so the test can import it (server.ts long-polls on import). server.ts
// asks ownerOnlyRefusal() before the lite handlers (OWNER_ONLY_COMMANDS),
// before every COMMAND_REGISTRY handler (FULL_OWNER_ONLY_COMMANDS) and before
// the taps; commands.ts is not touched (its bytes are pinned).

import { isOwner, type AccessLike } from './accessreq.ts'
import type { Lang } from './hooks/lib/lite.ts'

/** Lite and full: the commands that act on the agent's shared session. */
export const OWNER_ONLY_COMMANDS: readonly string[] = ['stop', 'clear', 'restart']

/** The full profile's owner-only registry commands (decision above). */
export const FULL_OWNER_ONLY_COMMANDS: readonly string[] = [
  ...OWNER_ONLY_COMMANDS,
  'update', 'resume', 'checkpoint', 'goal',
  'model', 'effort', 'login', 'account',
  'agents', 'team', 'task', 'digest', 'alerts',
]

/** The buttons that do the same to the session: the context nudge's Clear now
 *  and Remember & clear (each ends in /clear) and /context's Restart. */
export const OWNER_ONLY_TAPS: Readonly<Record<string, string>> = {
  'ho:clear': 'clear',
  'ho:now': 'clear',
  'ho:restart': 'restart',
}

/** Picker buttons, by callback_data prefix: the command each acts as. */
export const OWNER_ONLY_TAP_PREFIXES: Readonly<Record<string, string>> = {
  'model:': 'model',
  'effort:': 'effort',
  'account:': 'account',
  'rot:': 'account',
  'lsw:': 'account',
  'la:': 'alerts',
}

/** The command a tap stands for, or undefined (own keys only: a callback_data
 *  of "constructor" is not a command). */
export function ownerOnlyTapCommand(data: string): string | undefined {
  if (Object.hasOwn(OWNER_ONLY_TAPS, data)) return OWNER_ONLY_TAPS[data]
  for (const [prefix, cmd] of Object.entries(OWNER_ONLY_TAP_PREFIXES)) {
    if (data.startsWith(prefix)) return cmd
  }
  return undefined
}

export const OWNER_ONLY_TEXT: Record<Lang, string> = {
  en: 'Only the owner can do that.',
  ru: 'Это может сделать только владелец.',
}

/**
 * The line to send instead of running `cmd`, or null to run it. null for any
 * command outside `ownerOnly` (default: the lite list) and for an owner. A sender we cannot name
 * (no id) is refused: an owner-only command never runs for an unknown sender.
 */
export function ownerOnlyRefusal(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  cmd: string,
  lang: Lang,
  ownerOnly: readonly string[] = OWNER_ONLY_COMMANDS,
): string | null {
  if (!ownerOnly.includes(cmd)) return null
  if (senderId && isOwner(access, senderId)) return null
  return OWNER_ONLY_TEXT[lang] ?? OWNER_ONLY_TEXT.en
}
