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
//       inbox               sends the gate digest whose buttons answer the
//                           owner's pending gates (quinn's reject, it2)
//     open to a paired guest, they read and change nothing:
//       start help status context usage tasks heartbeat org
//     (/context's Remember & clear and Restart buttons are gated as taps; its
//     nudge on/off button flips only whether nudges are posted, left open.
//     /tasks and /task_<id> show rows; their buttons are gated as taps.)
//
// Taps (iteration 3: every prefix the callback router handles, decided). A
// guest can forward or forge any callback_data onto a bot message in their own
// chat, so a button is decided by what it does, never by who it was sent to.
//   owner-only (OWNER_ONLY_TAPS / OWNER_ONLY_TAP_PREFIXES):
//     ho:clear ho:now ho:restart   /clear and /restart on the session
//     model: effort:               /model and /effort
//     account: rot: lsw:           /account: switch, rotation, limit switch
//     la:                          /alerts switches
//     login:                       /login's arm and cancel
//     perm:                        answers the session's tool-permission prompt
//     tna: gans:                   answer one gate: the owner's, or the
//                                  person the gate was sent to (below)
//     gclear: gclearall            apply recommendations on the box's queue
//     gresend:                     re-sends a gate's answer buttons
//     esc: donow: tdone: tcancel: tcancelc: tkeep: twake:
//                                  act on a row of the box's queue
//   open, and why:
//     q:          answers the session's question (AskUserQuestion, plan
//                 approval) only in the chat it was asked in: the person the
//                 agent is talking to answers it, as if they typed it. A tap
//                 from any other chat is refused unless an owner made it
//                 (questionTapRefusal, asked in the q: handler).
//     yn: opt: and any agent-sent button   reach the agent as the tapper's
//                 message, exactly what typing it would do
//     acc: knock and guard taps, bap:/bdn:  their handlers check the owner
//                 themselves (accessreq.ts isOwner, or the CLI on the tap uid)
//     veto: cvote: bconn:/bdone:  carry a nonce only their addressee received;
//                 the CLI refuses any other
//     nudge: cl:  a nudge on/off flag; a dead council button that only clears
//
// Typed text that does what a tap does is the owner's too: "approve all" /
// "approve DIVE-N" (handleGateClearReply) and the /inbox digest
// (handleInboxRequest) are asked with isOwner, on the DM and the relay path.
//
// DIVE-11054 (report 4064): a gate the CLI routes to a named person
// (`task need --owner=<human>`, stamped as the row's human_owner) reaches that
// person through the filing seat's bot, where they may be a guest. Its Approve
// button (tna:, and the /task card's gans:) and the two typed answers (a reply
// to the alert, a bare "DIVE-N approved") are answered by an owner OR by that
// person: their Telegram id is the human_owner's telegram_id in `human ls`.
// The router cannot know whose gate a tap names, so ownerOnlyTapRefusal lets
// tna:/gans: through and each handler asks gateAnswerRefusal once it has read
// the live row, before it acts. Every other guest is still refused. The CLI's
// tier and --channel-proof checks stay the authority on the answer itself.
//
// Pure, so the test can import it (server.ts long-polls on import). server.ts
// asks ownerOnlyRefusal() before the lite handlers (OWNER_ONLY_COMMANDS),
// before every COMMAND_REGISTRY handler (FULL_OWNER_ONLY_COMMANDS) and before
// the taps; commands.ts is not touched (its bytes are pinned).

import { isOwner, type AccessLike } from './accessreq.ts'
// The chat's language: the same two as hooks/lib/lite.ts's Lang, declared here
// so this file needs nothing but accessreq.ts. The other Telegram bridges
// ship a byte copy of it (DIVE-10819), and they have no hooks/lib/.
export type Lang = 'ru' | 'en'

/** Lite and full: the commands that act on the agent's shared session. */
export const OWNER_ONLY_COMMANDS: readonly string[] = ['stop', 'clear', 'restart']

/** The full profile's owner-only registry commands (decision above). */
export const FULL_OWNER_ONLY_COMMANDS: readonly string[] = [
  ...OWNER_ONLY_COMMANDS,
  'update', 'resume', 'checkpoint', 'goal',
  'model', 'effort', 'login', 'account',
  'agents', 'team', 'task', 'digest', 'alerts',
  'inbox',
]

/** Owner-only buttons by exact callback_data: what each acts on. */
export const OWNER_ONLY_TAPS: Readonly<Record<string, string>> = {
  'ho:clear': 'clear',
  'ho:now': 'clear',
  'ho:restart': 'restart',
  gclearall: 'gate',
}

/** Owner-only buttons by callback_data prefix: what each acts on. */
export const OWNER_ONLY_TAP_PREFIXES: Readonly<Record<string, string>> = {
  'model:': 'model',
  'effort:': 'effort',
  'account:': 'account',
  'rot:': 'account',
  'lsw:': 'account',
  'la:': 'alerts',
  'login:': 'login',
  'perm:': 'permission',
  'tna:': 'gate',
  'gans:': 'gate',
  'gclear:': 'gate',
  'gresend:': 'gate',
  'esc:': 'queue',
  'donow:': 'queue',
  'tdone:': 'queue',
  'tcancel:': 'queue',
  'tcancelc:': 'queue',
  'tkeep:': 'queue',
  'twake:': 'queue',
}

/** What an owner-only tap acts on, or undefined for a tap open to a guest (own
 *  keys only: a callback_data of "constructor" is not a tap). */
export function ownerOnlyTap(data: string): string | undefined {
  if (Object.hasOwn(OWNER_ONLY_TAPS, data)) return OWNER_ONLY_TAPS[data]
  for (const [prefix, what] of Object.entries(OWNER_ONLY_TAP_PREFIXES)) {
    if (data.startsWith(prefix)) return what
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

/** DIVE-11054: the taps that answer ONE gate. Owner-only in the table above,
 *  but decided by their handler (gateAnswerRefusal), which reads the row. */
export const GATE_ANSWER_TAP_PREFIXES: readonly string[] = ['tna:', 'gans:']

export function isGateAnswerTap(data: string): boolean {
  return GATE_ANSWER_TAP_PREFIXES.some(p => data.startsWith(p))
}

/** The line to answer a tap with instead of acting, or null to act. Asked once
 *  at the top of the callback router, after the allowFrom check. A gate-answer
 *  tap (tna:, gans:) passes here: its handler asks gateAnswerRefusal. */
export function ownerOnlyTapRefusal(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  data: string,
  lang: Lang,
): string | null {
  if (ownerOnlyTap(data) === undefined) return null
  if (isGateAnswerTap(data)) return null
  if (senderId && isOwner(access, senderId)) return null
  return OWNER_ONLY_TEXT[lang] ?? OWNER_ONLY_TEXT.en
}

/** q: answers the question the session asked in one chat. The person in that
 *  chat answers it; a tap from another chat (a forged q:<reqid>) only from an
 *  owner. null: answer it. A request with no chat recorded is the owner's. */
export function questionTapRefusal(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  askedChatId: string | undefined,
  tappedChatId: string | undefined,
  lang: Lang,
): string | null {
  if (senderId && isOwner(access, senderId)) return null
  if (askedChatId && tappedChatId && askedChatId === tappedChatId) return null
  return OWNER_ONLY_TEXT[lang] ?? OWNER_ONLY_TEXT.en
}

/** "approve all" / "approve DIVE-N" and the /inbox digest: the owner's. */
export function ownerMayAct(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
): boolean {
  return !!senderId && isOwner(access, senderId)
}

/** DIVE-11054: the Telegram id of the person a gate was sent to: the row's
 *  human_owner, looked up in `human ls --json`'s data.humans. undefined when
 *  the row names nobody, the person is not listed or has no Telegram id. */
export function gatePersonTelegramId(task: unknown, humans: unknown): string | undefined {
  const owner = (task as { human_owner?: unknown } | null | undefined)?.human_owner
  if (typeof owner !== 'string' || !owner || !Array.isArray(humans)) return undefined
  const h = humans.find(x => (x as { id?: unknown } | null)?.id === owner) as { telegram_id?: unknown } | undefined
  const tg = h?.telegram_id
  if (tg == null) return undefined
  const id = String(tg).replace(/^telegram:/, '')
  return /^[0-9]+$/.test(id) ? id : undefined
}

/** DIVE-11054: may this sender answer this gate (its tap or a typed answer)?
 *  An owner always; anyone else only when they are the person the row's gate
 *  was sent to. `listHumans` returns `human ls --json`'s data.humans, and is
 *  called only for a non-owner whose row names a person. Fails closed. */
export async function mayAnswerGate(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  task: unknown,
  listHumans: () => Promise<unknown>,
): Promise<boolean> {
  if (!senderId) return false
  if (isOwner(access, senderId)) return true
  if (!access.allowFrom.includes(senderId)) return false
  const owner = (task as { human_owner?: unknown } | null | undefined)?.human_owner
  if (typeof owner !== 'string' || !owner) return false
  let humans: unknown
  try {
    humans = await listHumans()
  } catch {
    return false
  }
  return gatePersonTelegramId(task, humans) === senderId
}

/** DIVE-11054: the line to answer a tna:/gans: tap with instead of answering
 *  the gate, or null to answer it. Asked by the handler right after it reads
 *  the live row, before anything else is done with the tap. */
export async function gateAnswerRefusal(
  access: Pick<AccessLike, 'allowFrom' | 'owners'>,
  senderId: string | undefined,
  task: unknown,
  listHumans: () => Promise<unknown>,
  lang: Lang,
): Promise<string | null> {
  if (await mayAnswerGate(access, senderId, task, listHumans)) return null
  return OWNER_ONLY_TEXT[lang] ?? OWNER_ONLY_TEXT.en
}
