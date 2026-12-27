// DIVE-9627 (lodar, 2026-11-30: «we need to support codex as much as we support
// claude»): the owner's buttons and gates on a Codex seat.
//
// Before this, every one of these taps reached the Codex bridge and fell off the
// end of its callback router — the button spun and nothing happened:
//   acc:…            Allow / No on a request to let someone write (DIVE-6930)
//   kn:…             Allow / Admin / No on a knock (DIVE-8036)
//   gu:/gk:/gon:…    Undo / Keep a guard block, Turn on a guard step (DIVE-10767)
//   bconn:/bdone:…   an agent's «Connect <site>» button (DIVE-4992)
//   bap:/bdn:…       Approve / Decline on a browser ask (DIVE-4982)
//   veto:/cvote:…    the council veto and ballot taps (DIVE-1546/1566)
//   gans:/gresend:/twake:  the /task card's gate and wake buttons (DIVE-4949)
//   gclearall        the gate digest's «clear all recommended» (DIVE-1505)
// and a typed «DIVE-N <answer>» never cleared a gate (DIVE-2818).
//
// The pure halves are byte-for-byte copies of the Claude plugin's modules
// (owner-ask.ts, knocktap.ts, guardtap.ts, browser-connect.ts, accessreq.ts, council.ts,
// taskcard.ts, gatereply.ts). This file is the Codex I/O half, kept out of
// server.ts so each tap is driven by a test: server.ts long-polls Telegram on
// import and cannot be loaded by one.
//
// Every route answers the tap itself and never hands it to the agent's session:
// these buttons carry the owner's one-time nonce, and the CLI decides.
//
// No grammy import: CI runs `bun test` with no plugin deps, so keyboards here
// are plain Bot API objects and the card's keyboard is taken structurally.

import { relayOwnerAskTap } from './owner-ask.ts'
import { relayKnockTap } from './knocktap.ts'
import { relayGuardTap } from './guardtap.ts'
import {
  parseConnectTap, connectStdin, parseConnectLink, parseConnectVerdict, renderConnectLink,
  renderConnectVerdict, connectAgentNote, connectFailureText,
} from './browser-connect.ts'
import {
  ACCESS_STRINGS, MAX_GUEST_BUTTONS, MAX_OPEN_REQUESTS, REQUEST_TTL_MS, agentNote, applyAdd, applyRemove,
  findOpen, guestIds, isOwner, newPickId, newRequestId, openCount, ownerIds, parseAccessTap, personLabel,
  planTap, pruneStore, readStore, resolveTarget, writeStore,
  type AccessLike, type AccessRequest, type Person,
} from './accessreq.ts'
import { parseVetoTap, parseCvoteTap, stopTapText, STOP_DM_ONLY, STOP_WORKING } from './council.ts'
import { GANS_RE, GRESEND_RE, TWAKE_RE, cardGateAction, resolveCardTap } from './taskcard.ts'
import { parseGateReply, resolveGateReply, gateAlertIdent } from './gatereply.ts'
import { tapEvidenceArgs } from './tna'
import { gateAnswerRefusal, mayAnswerGate } from './ownercmd.ts'

export type Lang = 'ru' | 'en'
export type PrivResult = { code: number; stdout: string; stderr: string }
export type Envelope = { ok: boolean; data?: any; error?: { message?: string } }

// DIVE-11054: the box's people (`human ls --json`), for ownercmd.ts
// mayAnswerGate. Throws when the CLI gives no list: the check fails closed.
async function listGateHumans(run5dive: (args: string[], timeoutMs: number) => Promise<Envelope>): Promise<unknown> {
  const j = await run5dive(['human', 'ls', '--json'], 5000)
  if (!j?.ok) throw new Error('human ls gave no list')
  return j.data?.humans
}
export type Who = { id: number; username?: string }

/** The two methods of grammy's InlineKeyboard this module uses. */
export type KeyboardLike = { text: (label: string, data: string) => unknown; row: () => unknown }

type Btn = { text: string; callback_data: string }
function inlineKb(rows: Btn[][]): { inline_keyboard: Btn[][] } {
  return { inline_keyboard: rows }
}

/** One callback tap, lifted off grammy so a test can build one. */
export type TapCtx = {
  data: string
  from: Who
  /** Telegram's language_code of the tapper */
  lang?: string
  chatId: string
  chatType?: string
  messageId?: number
  messageText?: string
  answer: (text?: string) => Promise<void>
  /** false when Telegram refused the edit */
  edit: (text: string, extra?: Record<string, unknown>) => Promise<boolean>
  dropButtons: () => Promise<void>
  reply: (text: string, extra?: Record<string, unknown>) => Promise<void>
}

export type OwnerTapDeps = {
  /** access.json as the bridge reads it, fresh each call */
  loadAccess: () => AccessLike
  saveAccess: (a: AccessLike) => void
  /** where the access requests live (STATE_DIR/access-requests.json) */
  accessReqFile: string
  /** `5dive <args> --json`, the seat's own uid first, sudo as the fallback */
  run5dive: (args: string[], timeoutMs: number) => Promise<Envelope>
  /** `sudo -n 5dive <args>`, for the root-only verbs. Never rejects. */
  sudo: (args: string[], opts: { timeoutMs: number; stdin?: string }) => Promise<PrivResult>
  /** `5dive <args>` as this seat's own uid, NO sudo (`5dive guard` crosses to root
   *  itself). Argv array, no shell, a timeout. Resolves with stdout; never rejects. */
  bare5dive: (args: string[], timeoutMs: number) => Promise<string>
  /** a note into the agent's next turn, as an inbound from the owner's chat */
  notifyAgent: (chatId: string, from: Who, content: string) => void
  buildTaskDetail: (id: number) => Promise<{ text: string; keyboard?: unknown }>
  log: (line: string) => void
  now?: () => number
}

/** The same denial shapes the bridge's exec5dive latches on (DIVE-4397). */
export const SUDO_DENIAL_RE =
  /(is not allowed to execute|not in the sudoers file|a password is required|no tty present|a terminal is required)/i

/** A seat whose sudo grant does not hold this verb. Said once, plainly. */
export const NOT_ON_THIS_SEAT = "This agent can't do that from Telegram yet — answer it in 5dive.app, or ask your lead agent."

export function langOf(code: string | undefined): Lang {
  return String(code ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

function denied(r: PrivResult): boolean {
  return r.code !== 0 && SUDO_DENIAL_RE.test(r.stderr)
}

function failText(prefix: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const line = raw.split('\n').map(s => s.trim()).find(Boolean) ?? ''
  const detail = line.replace(/^error:\s*/i, '')
  if (!detail) return `${prefix} — open the dashboard.`
  const room = 200 - prefix.length - 3
  return `${prefix} — ${detail.length > room ? detail.slice(0, room - 1) + '…' : detail}`
}

/** Every callback prefix this module owns. Anything else is not ours. */
const OWNED_RE = /^(acc|kn|gu|gk|gon|gfx|bconn|bdone|bap|bdn|veto|cvote|gans|gresend|twake):|^gclearall$/

export function isOwnerTap(data: string): boolean {
  return OWNED_RE.test(data)
}

/** false: not one of these buttons, the bridge's router carries on.
 *  true: the tap was answered here (applied, refused or expired). */
export async function routeOwnerTap(t: TapCtx, d: OwnerTapDeps): Promise<boolean> {
  const data = t.data
  if (!isOwnerTap(data)) return false
  const senderId = String(t.from.id)
  const access = d.loadAccess()
  // The same re-gate every other Codex tap makes: a leaked button must not let a stranger act.
  if (!access.allowFrom.includes(senderId)) {
    await t.answer('Not authorized.')
    return true
  }
  const log = (line: string) => d.log(line)

  // DIVE-6930: Allow / No on a request to let someone write.
  const accessTap = parseAccessTap(data)
  if (accessTap) {
    await handleAccessTap(t, accessTap, senderId, d)
    return true
  }

  // DIVE-8036: a knock. Owners only; the CLI checks the proof per choice.
  const knocked = await relayKnockTap(data, senderId, t.messageText, {
    isOwner: uid => isOwner(d.loadAccess(), uid),
    run: async args => {
      const r = await d.sudo(args.slice(1), { timeoutMs: 45_000 })
      if (denied(r)) return JSON.stringify({ ok: false, error: { class: 'permission', message: NOT_ON_THIS_SEAT } })
      return r.stdout
    },
    answer: text => t.answer(text),
    edit: text => t.edit(text),
    dropButtons: () => t.dropButtons(),
    log,
  })
  if (knocked) return true

  // DIVE-10767: Undo / Keep / Turn on on Root's guard steps. Owners only; no sudo
  // here, the CLI crosses to root itself and checks the proof per button.
  const guarded = await relayGuardTap(data, senderId, t.messageText, {
    isOwner: uid => isOwner(d.loadAccess(), uid),
    run: args => d.bare5dive(args, 45_000),
    answer: text => t.answer(text),
    edit: text => t.edit(text),
    dropButtons: () => t.dropButtons(),
    log,
  })
  if (guarded) return true

  // DIVE-4992: an agent's Connect <site> button.
  const connectTap = parseConnectTap(data)
  if (connectTap) {
    await t.answer(connectTap.op === 'tap' ? 'Opening the browser…' : 'Got it…')
    // Drop the button now: a second tap while root works could only be refused.
    await t.dropButtons()
    let stdin: string
    try {
      stdin = connectStdin(connectTap, senderId)
    } catch {
      return true
    }
    const r = await d.sudo(['browser', '_connect'], { timeoutMs: connectTap.op === 'tap' ? 240_000 : 150_000, stdin })
    if (denied(r)) {
      await t.edit(NOT_ON_THIS_SEAT)
      return true
    }
    if (connectTap.op === 'tap') {
      const link = r.code === 0 ? parseConnectLink(r.stdout) : null
      if (!link) {
        await t.edit(connectFailureText(r.stderr))
        return true
      }
      const m = renderConnectLink(link)
      await t.edit(m.text, { entities: m.entities, link_preview_options: m.link_preview_options, reply_markup: m.reply_markup })
      d.notifyAgent(t.chatId, t.from, connectAgentNote('opened', link.site, '', link.kind))
      return true
    }
    const v = r.code === 0 ? parseConnectVerdict(r.stdout) : null
    if (!v) {
      await t.edit(connectFailureText(r.stderr))
      return true
    }
    await t.edit(renderConnectVerdict(v))
    const said = v.kind === 'challenge' ? v.status : `\`5dive browser status ${v.site}\` said: ${v.status || 'nothing'}`
    d.notifyAgent(t.chatId, t.from, connectAgentNote('verdict', v.site, said, v.kind))
    return true
  }

  // DIVE-4982: Approve / Decline on a browser ask. `owner-ask tap` is root-only.
  const asked = await relayOwnerAskTap(data, senderId, t.messageText, {
    run: async args => {
      const r = await d.sudo(args, { timeoutMs: 45_000 })
      if (denied(r)) return JSON.stringify({ ok: false, error: { class: 'permission', message: NOT_ON_THIS_SEAT } })
      return r.stdout
    },
    answer: text => t.answer(text),
    edit: text => t.edit(text),
    dropButtons: () => t.dropButtons(),
    log,
  })
  if (asked) return true

  // DIVE-1546 / DIVE-1566: the council veto and ballot. The nonce is the
  // authentication and is never echoed; DMs only.
  const veto = parseVetoTap(data)
  const cvote = veto ? null : parseCvoteTap(data)
  if (veto || cvote) {
    if (t.chatType !== 'private') {
      await t.answer(veto ? STOP_DM_ONLY : 'Your ballot can only be cast from your DM.')
      return true
    }
    const label = cvote ? (cvote.code === 'a' ? 'Approve' : cvote.code === 'r' ? 'Reject' : 'Abstain') : ''
    await t.answer(veto ? STOP_WORKING : `Recording your vote: ${label}…`)
    const args = veto
      ? ['council', 'veto', 'exercise', `--receipt=${veto.receipt}`, `--nonce=${veto.nonce}`]
      : ['council', 'ballot-tap', `--ref=${cvote!.ref}`, `--vote=${cvote!.code}`, `--nonce=${cvote!.nonce}`]
    const r = await d.sudo(args, { timeoutMs: 10_000 })
    if (r.code === 0) {
      await t.edit(veto
        ? stopTapText({ ok: true, out: r.stdout })
        : `🗳️ Vote recorded: ${label}. Your council ballot is in.`)
      return true
    }
    if (denied(r)) {
      await t.edit(NOT_ON_THIS_SEAT)
      return true
    }
    if (veto) {
      // Telegram shows only the first answer to a tap, so the outcome goes in the message itself.
      if (!await t.edit(stopTapText({ ok: false, err: r.stderr }))) await t.dropButtons()
      return true
    }
    await t.answer('Vote not recorded — the ballot may have closed or already been cast.')
    await t.dropButtons()
    return true
  }

  // DIVE-4949: a gate answered from its /task card. resolveCardTap re-reads the
  // live row and refuses a gate that moved since the card was drawn.
  const gansM = GANS_RE.exec(data)
  if (gansM) {
    const taskId = gansM[1]!
    try {
      const show = await d.run5dive(['task', 'show', taskId, '--json'], 5000)
      // DIVE-11054: an owner, or the person this gate was sent to (ownercmd.ts).
      const refusal = await gateAnswerRefusal(access, senderId, show.ok ? show.data?.task : undefined, () => listGateHumans(d.run5dive), /^ru\b/i.test(t.lang ?? '') ? 'ru' : 'en')
      if (refusal) {
        await t.answer(refusal)
        return true
      }
      const r = resolveCardTap(show.ok ? show.data?.task : undefined, gansM[2]!, gansM[3]!)
      if (r.kind === 'stale') {
        await t.answer(r.toast)
      } else {
        const extra = tapEvidenceArgs(null, { uid: t.from.id, username: t.from.username, messageId: t.messageId, osUser: process.env.USER })
        extra.push(`--channel-proof=${senderId}`)
        const ans = await d.run5dive(['task', 'answer', taskId, ...r.answerArgs, ...extra, '--json'], 8000)
        if (!ans.ok) throw new Error(ans.error?.message || 'task answer failed')
        await t.answer(`Answered: ${r.ack.length > 150 ? r.ack.slice(0, 149) + '…' : r.ack}`)
      }
    } catch (e) {
      await t.answer(failText("Couldn't answer", e))
    }
    await rerenderCard(t, d, taskId)
    return true
  }

  // DIVE-4949: a hard gate's card button — the CLI re-sends that gate's own
  // alert with its nonce buttons. The plugin mints nothing (DIVE-950).
  const grsM = GRESEND_RE.exec(data)
  if (grsM) {
    try {
      const j = await d.run5dive(['task', 'inbox', '--send', `--only=${grsM[1]}`, `--channel-proof=${senderId}`, '--json'], 15000)
      if (!j.ok) throw new Error(j.error?.message || 'task inbox --send failed')
      await t.answer(j.data?.sent ? '🔐 Sent — the answer buttons are in the message below.' : 'This gate is no longer waiting on you.')
    } catch (e) {
      await t.answer(failText("Couldn't send the gate's buttons — run /inbox", e))
    }
    return true
  }

  // DIVE-4949: ⏰ Wake now on a parked row.
  const twM = TWAKE_RE.exec(data)
  if (twM) {
    try {
      const j = await d.run5dive(['task', 'unpark', twM[1]!, '--json'], 8000)
      if (!j.ok) throw new Error(j.error?.message || 'task unpark failed')
      await t.answer('⏰ Woken — the owner picks it up on its next turn.')
      await rerenderCard(t, d, twM[1]!)
    } catch (e) {
      await t.answer(failText("Couldn't wake it", e))
    }
    return true
  }

  // DIVE-1505: the digest's «clear all recommended» — tier<2 gates only, CLI-enforced.
  if (data === 'gclearall') {
    try {
      const j = await d.run5dive(['task', 'clear-recs', `--channel-proof=${senderId}`, '--from=telegram', '--json'], 15000)
      const cleared = Number(j?.data?.cleared ?? 0)
      if (j?.ok && cleared > 0) {
        await t.answer(`✅ Cleared ${cleared} recommended gate${cleared === 1 ? '' : 's'}`)
        await t.dropButtons()
      } else {
        await t.answer('Nothing cleared — hard gates need their per-gate tap, or all were answered.')
      }
    } catch {
      await t.answer("Couldn't clear — tap a gate or open the dashboard.")
    }
    return true
  }
  return false
}

async function rerenderCard(t: TapCtx, d: OwnerTapDeps, taskId: string): Promise<void> {
  try {
    const detail = await d.buildTaskDetail(Number(taskId))
    await t.edit(detail.text, detail.keyboard ? { reply_markup: detail.keyboard } : {})
  } catch {}
}

/** DIVE-4949: the gate and wake buttons for a /task card, from the CLI's
 *  verdicts (cardGateAction). Added to the card's keyboard by server.ts. */
export function cardGateButtons(t: any, gateLive: boolean, needsHuman: boolean, kb: KeyboardLike): boolean {
  let added = false
  const action = cardGateAction(t, gateLive, needsHuman)
  if (action.kind === 'buttons') {
    action.buttons.forEach((b, i) => {
      if (i > 0 && (action.buttons.length > 2 || b.label.length > 20)) kb.row()
      kb.text(b.label, b.data)
    })
    kb.row()
    added = true
  } else if (action.kind === 'resend') {
    kb.text('🔐 Answer this gate', action.data)
    kb.row()
    added = true
  }
  if (t?.parked_at && t?.wake_at && t?.status !== 'done' && t?.status !== 'cancelled' && !gateLive) {
    kb.text('⏰ Wake now', `twake:${t.id}`)
    kb.row()
    added = true
  }
  return added
}

// ── DIVE-6930: the owner lets someone write, from chat ──────────────────────

export type AccessIO = OwnerTapDeps & {
  /** true: access cannot change from chat on this bridge (static or a shared team bot) */
  fixed: () => string | null
  sendMessage: (chatId: string, text: string, extra?: Record<string, unknown>) => Promise<unknown>
  getChat: (id: number) => Promise<{ type: string; first_name?: string; last_name?: string; username?: string }>
}

/** The `access_request` tool: proposes, never applies. Only the owner's tap applies. */
export async function proposeAccess(args: Record<string, unknown>, io: AccessIO): Promise<string> {
  const why = io.fixed()
  if (why) throw new Error(why)
  const op: AccessRequest['op'] = args.action === 'remove' ? 'remove' : 'add'
  const who = typeof args.who === 'string' ? args.who : undefined
  const access = io.loadAccess()
  const owners = ownerIds(access)
  if (owners.length === 0) throw new Error('no owner is paired yet, so nobody can approve this')
  const now = (io.now ?? Date.now)()
  const store = readStore(io.accessReqFile)
  pruneStore(store, now)
  let target = resolveTarget(who, access, store.known, now)
  if (target.kind === 'invalid') throw new Error(target.reason)
  if (target.kind === 'id') {
    const id = target.userId
    target = await io.getChat(Number(id)).then(
      c => c.type === 'private'
        ? { kind: 'person' as const, person: { userId: id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') || undefined, username: c.username } }
        : { kind: 'unknown' as const },
      () => ({ kind: 'unknown' as const }),
    )
  }
  const person: Person | undefined = target.kind === 'person' ? target.person : undefined
  if (person && isOwner(access, person.userId)) {
    throw new Error(op === 'add' ? 'that is your owner, who can already write to you' : 'an owner cannot be removed this way')
  }
  if (person && op === 'add' && access.allowFrom.includes(person.userId)) {
    return `${personLabel(person)} can already write to you. Nothing was sent to your owner.`
  }
  if (person && op === 'remove' && !access.allowFrom.includes(person.userId)) {
    return `${personLabel(person)} cannot write to you anyway. Nothing was sent to your owner.`
  }
  let guests: string[] | undefined
  if (op === 'remove' && !person) {
    guests = guestIds(access).slice(0, MAX_GUEST_BUTTONS)
    if (guests.length === 0) return 'Nobody but your owner can write to you, so there is nobody to remove. Nothing was sent.'
  }
  if (findOpen(store, op, person?.userId, now)) {
    return 'Your owner already has this request waiting for a tap. Nothing new was sent; you get an [access] note when they decide.'
  }
  if (openCount(store, now) >= MAX_OPEN_REQUESTS) {
    throw new Error(`${MAX_OPEN_REQUESTS} access requests are already waiting for your owner; wait for them to answer`)
  }
  const req: AccessRequest = {
    id: newRequestId(), op, person, guests,
    pickId: op === 'add' && !person ? newPickId() : undefined,
    createdAt: now, expiresAt: now + REQUEST_TTL_MS,
  }
  // The Codex bridge does not know an owner's language until they tap; English.
  const s = ACCESS_STRINGS.en
  let sent = 0
  for (const ownerChat of owners) {
    try {
      if (op === 'add' && person) {
        await io.sendMessage(ownerChat, s.askAdd(personLabel(person)), {
          reply_markup: inlineKb([[{ text: s.allow, callback_data: `acc:${req.id}:y` }, { text: s.no, callback_data: `acc:${req.id}:n` }]]),
        })
      } else if (op === 'add') {
        await io.sendMessage(ownerChat, s.askPick, {
          reply_markup: {
            keyboard: [[{ text: s.pick, request_users: { request_id: req.pickId!, user_is_bot: false, max_quantity: 1, request_name: true, request_username: true } }]],
            resize_keyboard: true,
            one_time_keyboard: true,
          },
        })
      } else if (person) {
        await io.sendMessage(ownerChat, s.askRemove(personLabel(person)), {
          reply_markup: inlineKb([[{ text: s.remove, callback_data: `acc:${req.id}:y` }, { text: s.no, callback_data: `acc:${req.id}:n` }]]),
        })
      } else {
        const rows: Btn[][] = guests!.map((id, i) => [{ text: personLabel({ userId: id, ...store.known[id] }), callback_data: `acc:${req.id}:g${i}` }])
        rows.push([{ text: s.no, callback_data: `acc:${req.id}:n` }])
        await io.sendMessage(ownerChat, s.askPickRemove, { reply_markup: inlineKb(rows) })
      }
      sent++
    } catch (err) {
      io.log(`access request not sent to owner ${ownerChat}: ${err}`)
    }
  }
  if (sent === 0) throw new Error('the request could not be sent to your owner; try again later')
  store.requests[req.id] = req
  writeStore(io.accessReqFile, store)
  const what = person
    ? `${op === 'add' ? 'Allow' : 'Remove'} ${personLabel(person)}`
    : op === 'add' ? 'a button to pick the person' : 'a list of who can write, to pick from'
  return `Sent your owner a request (${what}). Nothing has changed yet: only their tap applies it, and you get an [access] note when they decide. Do not tell anyone it is done before that.`
}

/** The owner-only lock on a manager-made bot. true: lifted or none to lift. */
async function openOwnBotLock(d: OwnerTapDeps): Promise<boolean> {
  const r = await d.sudo(['agent', '_telegram_open'], { timeoutMs: 30_000 })
  if (r.code === 0) return true
  d.log(`bot lock not lifted after an access tap: ${r.stderr.trim().slice(0, 300)}`)
  return false
}

/** Apply the owner's decision. The request leaves the store first, so a double tap finds nothing. */
export async function applyAccessDecision(
  reqId: string,
  plan: { kind: 'add' | 'remove'; person: Person },
  lang: Lang,
  chatId: string,
  from: Who,
  d: OwnerTapDeps,
): Promise<string> {
  const s = ACCESS_STRINGS[lang]
  const store = readStore(d.accessReqFile)
  delete store.requests[reqId]
  const p = plan.person
  const label = personLabel(p)
  const fresh = d.loadAccess()
  if (plan.kind === 'add') {
    const r = applyAdd(fresh, p.userId)
    d.saveAccess(fresh)
    store.known[p.userId] = { name: p.name, username: p.username }
    writeStore(d.accessReqFile, store)
    d.log(`owner ${from.id} let ${p.userId} write (${r})`)
    const lockOpen = r === 'added' ? await openOwnBotLock(d) : null
    d.notifyAgent(chatId, from, agentNote(r, p, lockOpen))
    return r === 'already' ? s.already(label) : lockOpen === false ? s.addedMaybe(label) : s.added(label)
  }
  const r = applyRemove(fresh, p.userId)
  if (r === 'removed') d.saveAccess(fresh)
  writeStore(d.accessReqFile, store)
  d.log(`owner ${from.id} stopped ${p.userId} writing (${r})`)
  if (r === 'removed') d.notifyAgent(chatId, from, agentNote('removed', p, null))
  return r === 'owner' ? s.ownerStays : r === 'absent' ? s.absent(label) : s.removed(label)
}

async function handleAccessTap(t: TapCtx, tap: ReturnType<typeof parseAccessTap>, senderId: string, d: OwnerTapDeps): Promise<void> {
  const lang = langOf(t.lang)
  const s = ACCESS_STRINGS[lang]
  if (!tap || tap === 'malformed') {
    await t.answer(s.expired)
    return
  }
  const store = readStore(d.accessReqFile)
  const plan = planTap(tap, store.requests[tap.id], d.loadAccess(), store.known, senderId, (d.now ?? Date.now)())
  if (plan.kind === 'not_owner') {
    // A guest's tap changes nothing, and the owner's buttons stay.
    await t.answer(s.notOwner)
    return
  }
  await t.answer()
  await t.dropButtons()
  if (plan.kind === 'expired' || plan.kind === 'decline') {
    delete store.requests[tap.id]
    writeStore(d.accessReqFile, store)
    await t.edit(plan.kind === 'expired' ? s.expired : s.declined)
    if (plan.kind === 'decline') d.notifyAgent(t.chatId, t.from, agentNote('declined', undefined, null))
    return
  }
  await t.edit(await applyAccessDecision(tap.id, plan, lang, t.chatId, t.from, d))
}

/** The «Pick a person» keyboard's answer (a users_shared message). Owners in a DM only. */
export async function handleUsersShared(
  m: { chatType: string; chatId: string; from: Who; lang?: string; requestId: number; users: { user_id: number; first_name?: string; last_name?: string; username?: string }[] },
  reply: (text: string) => Promise<void>,
  d: OwnerTapDeps,
): Promise<boolean> {
  if (m.chatType !== 'private') return false
  const access = d.loadAccess()
  if (!isOwner(access, String(m.from.id))) return false
  const lang = langOf(m.lang)
  const s = ACCESS_STRINGS[lang]
  const store = readStore(d.accessReqFile)
  const req = Object.values(store.requests).find(r => r.op === 'add' && !r.person && r.pickId === m.requestId)
  const u = m.users[0]
  if (!req || req.expiresAt <= (d.now ?? Date.now)() || !u) {
    await reply(s.expired)
    return true
  }
  const person: Person = {
    userId: String(u.user_id),
    name: [u.first_name, u.last_name].filter(Boolean).join(' ') || undefined,
    username: u.username,
  }
  if (isOwner(access, person.userId)) {
    delete store.requests[req.id]
    writeStore(d.accessReqFile, store)
    await reply(s.already(personLabel(person)))
    return true
  }
  await reply(await applyAccessDecision(req.id, { kind: 'add', person }, lang, m.chatId, m.from, d))
  return true
}

// ── DIVE-2818: a typed «DIVE-N <answer>» clears the gate ─────────────────────

export type GateReplyMsg = {
  text: string
  chatId: string
  chatType?: string
  messageId?: number
  from: Who
  /** the message this one replies to, if any */
  repliedFromUsername?: string
  repliedText?: string
  botUsername?: string
}

/** true: the message was a gate answer (or an invalid one) and was answered
 *  here; the caller must not relay it. false: ordinary chat, relay as usual.
 *  The decision lives in gatereply.ts (resolveGateReply), shared with Claude. */
export async function tryGateReply(
  m: GateReplyMsg,
  io: { run5dive: OwnerTapDeps['run5dive']; loadAccess: () => AccessLike; reply: (text: string) => Promise<void>; react: () => void },
): Promise<boolean> {
  const parsed = parseGateReply(m.text)
  // DMs only: a group id can never attest (`_gate_channel_proof_ok` takes ^[0-9]+$).
  if (!parsed || m.chatType !== 'private') return false
  try {
    const show = await io.run5dive(['task', 'show', parsed.ident, '--json'], 5000)
    const gate = show.ok ? show.data?.task : undefined
    // DIVE-10819 / DIVE-11054: an owner, or the person this gate was sent to.
    // Anyone else's «DIVE-N yes» is ordinary chat and goes to the agent.
    if (!(await mayAnswerGate(io.loadAccess(), String(m.from.id), gate, () => listGateHumans(io.run5dive)))) return false
    const alertIdent = gateAlertIdent(m.repliedFromUsername, m.repliedText, m.botUsername, true)
    const res = resolveGateReply(parsed, gate, m.chatId, m.messageId, m.text, { isDirect: true, repliesToAlertFor: alertIdent })
    if (res.kind === 'answer') {
      try {
        const ans = await io.run5dive(['task', 'answer', ...res.answerArgs, '--json'], 15000)
        if (!ans.ok) throw new Error(ans.error?.message || 'task answer failed')
        io.react()
        await io.reply(res.ack)
      } catch {
        await io.reply(
          `Could not clear ${res.ident} from your message. A reply stays citable for 1 hour after you send it. ` +
          `The buttons on the alert still work and are never rejected.`,
        )
      }
      return true
    }
    if (res.kind === 'invalid') {
      await io.reply(res.reply)
      return true
    }
  } catch {
    // Unknown ident, deleted task, CLI failure. Not our message to claim.
  }
  return false
}
