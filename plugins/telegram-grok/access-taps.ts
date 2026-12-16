// DIVE-10806: the `access_request` tool and its owner taps on the generator's
// base plugin and every runtime generated from it. Claude has had it since
// DIVE-6930, Codex since DIVE-9627; before this an agent on these runtimes asked
// to "let Masha in" had no way to do it.
//
// The rules are accessreq.ts's, which is a byte copy of telegram-codex/accessreq.ts:
// the tool only PROPOSES (a message to the owner with Allow / No, or Telegram's
// pick-a-person button), and only an owner's tap applies it. Who the person is
// comes from Telegram, never from the agent.
//
// This file is the I/O half, the access slice of telegram-codex/owner-taps.ts
// with the same behaviour, kept out of server.ts so a test can drive it:
// server.ts long-polls Telegram on import. No grammy import (CI runs `bun test`
// with no plugin deps), so keyboards here are plain Bot API objects.

import {
  ACCESS_STRINGS, MAX_GUEST_BUTTONS, MAX_OPEN_REQUESTS, REQUEST_TTL_MS, agentNote, applyAdd, applyRemove,
  findOpen, guestIds, isOwner, newPickId, newRequestId, openCount, ownerIds, parseAccessTap, personLabel,
  planTap, pruneStore, readStore, resolveTarget, writeStore,
  type AccessLike, type AccessRequest, type Person,
} from './accessreq.ts'

export type Lang = 'ru' | 'en'
export type PrivResult = { code: number; stdout: string; stderr: string }
export type Who = { id: number; username?: string }

type Btn = { text: string; callback_data: string }
function inlineKb(rows: Btn[][]): { inline_keyboard: Btn[][] } {
  return { inline_keyboard: rows }
}

export function langOf(code: string | undefined): Lang {
  return String(code ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

/** One callback tap, lifted off grammy so a test can build one. */
export type TapCtx = {
  data: string
  from: Who
  /** Telegram's language_code of the tapper */
  lang?: string
  chatId: string
  answer: (text?: string) => Promise<void>
  /** false when Telegram refused the edit */
  edit: (text: string) => Promise<boolean>
  dropButtons: () => Promise<void>
}

export type AccessDeps = {
  /** access.json as the bridge reads it, fresh each call */
  loadAccess: () => AccessLike
  saveAccess: (a: AccessLike) => void
  /** where the access requests live (STATE_DIR/access-requests.json) */
  accessReqFile: string
  /** `sudo -n 5dive <args>`, for the root-only bot-lock verb. Never rejects. */
  sudo: (args: string[], opts: { timeoutMs: number }) => Promise<PrivResult>
  /** a note into the agent's next turn, as an inbound from the owner's chat */
  notifyAgent: (chatId: string, from: Who, content: string) => void
  log: (line: string) => void
  now?: () => number
}

export type AccessIO = AccessDeps & {
  /** a reason access cannot change from chat on this bridge (static or a shared team bot), or null */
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
  // The bridge does not know an owner's language until they tap; English.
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
async function openOwnBotLock(d: AccessDeps): Promise<boolean> {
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
  d: AccessDeps,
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

/** false: not an acc: tap, the bridge's router carries on.
 *  true: the tap was answered here (applied, declined, refused or expired).
 *  The caller has already checked the tapper is in allowFrom; planTap checks owner. */
export async function routeAccessTap(t: TapCtx, d: AccessDeps): Promise<boolean> {
  const tap = parseAccessTap(t.data)
  if (tap == null) return false
  const lang = langOf(t.lang)
  const s = ACCESS_STRINGS[lang]
  if (tap === 'malformed') {
    await t.answer(s.expired)
    return true
  }
  const senderId = String(t.from.id)
  const store = readStore(d.accessReqFile)
  const plan = planTap(tap, store.requests[tap.id], d.loadAccess(), store.known, senderId, (d.now ?? Date.now)())
  if (plan.kind === 'not_owner') {
    // A guest's tap changes nothing, and the owner's buttons stay.
    await t.answer(s.notOwner)
    return true
  }
  await t.answer()
  await t.dropButtons()
  if (plan.kind === 'expired' || plan.kind === 'decline') {
    delete store.requests[tap.id]
    writeStore(d.accessReqFile, store)
    await t.edit(plan.kind === 'expired' ? s.expired : s.declined)
    if (plan.kind === 'decline') d.notifyAgent(t.chatId, t.from, agentNote('declined', undefined, null))
    return true
  }
  await t.edit(await applyAccessDecision(tap.id, plan, lang, t.chatId, t.from, d))
  return true
}

/** The «Pick a person» keyboard's answer (a users_shared message). Owners in a DM only. */
export async function handleUsersShared(
  m: { chatType: string; chatId: string; from: Who; lang?: string; requestId: number; users: { user_id: number; first_name?: string; last_name?: string; username?: string }[] },
  reply: (text: string) => Promise<void>,
  d: AccessDeps,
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
