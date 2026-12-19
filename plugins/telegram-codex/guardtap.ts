// DIVE-10767: the owner's Undo / Keep / Turn on taps for Root's guard steps.
//
// `5dive guard block` sent the owner a card through this agent's bot with two
// buttons, `gu:<id>:<nonce32>` (Undo) and `gk:<id>:<nonce32>` (Keep); `5dive
// guard ask` sent a `gon:<rid>:<nonce32>` (Turn on); `5dive guard fix` (DIVE-11019)
// sent a `gfx:<rid>:<nonce32>` (Apply the fix). Each carries ITS OWN nonce
// minted by root. A tap lands here and is relayed to
//   5dive guard undo <id> --proof=<nonce> --by=telegram:<uid> --json
//   5dive guard keep <id> --proof=<nonce> --by=telegram:<uid> --json
//   5dive guard on --request=<rid> --proof=<nonce> --by=telegram:<uid> --json
//   5dive guard fix --request=<rid> --proof=<nonce> --by=telegram:<uid> --json
// only when the tapper is in this bot's owners record (the knocktap.ts stance:
// who MAY DM is not who decides). The CLI checks the proof against the hash for
// THAT button, so a nonce never answers another one. Unlike knocktap.ts there is
// NO sudo here: the CLI crosses to root itself through its own sudoers line. This
// bridge never mints, never stores the nonce and never applies anything itself.
//
// Pure half plus the relay, its I/O injected so the suite drives it without a
// bot; server.ts holds the ctx calls and the spawn (argv array, no shell, timeout).

export const GU_RE = /^gu:(\d{1,12}):([0-9a-f]{32})$/
export const GK_RE = /^gk:(\d{1,12}):([0-9a-f]{32})$/
export const GON_RE = /^gon:(\d{1,12}):([0-9a-f]{32})$/
export const GFX_RE = /^gfx:(\d{1,12}):([0-9a-f]{32})$/
// Ours even when malformed: a gu:/gk:/gon:/gfx: that reached the generic
// agent-keyboard bridge would hand its nonce into the agent's session.
const GUARD_PREFIX_RE = /^(?:gu|gk|gon|gfx):/
const TAP_UID_RE = /^\d{1,20}$/
const MAX_TOAST = 190

export type GuardOp = 'undo' | 'keep' | 'on' | 'fix'
export type GuardTap = { op: GuardOp; id: string; nonce: string }

export type GuardIO = {
  /** owners record check for this bot (accessreq.ts isOwner) */
  isOwner: (uid: string) => boolean
  /** `5dive <args>` as this seat's own uid, no sudo; resolves with stdout, a refusal's envelope included */
  run: (args: string[]) => Promise<string>
  answer: (text: string) => Promise<void>
  /** false when Telegram refused the edit */
  edit: (text: string) => Promise<boolean>
  dropButtons: () => Promise<void>
  log: (line: string) => void
}

export const GUARD_NOT_OWNER = 'Only the owner can answer this.'
export const GUARD_EXPIRED = 'This button no longer works — open 5dive.app to see what Root did.'

/** null: not a guard button. 'malformed': a gu:/gk:/gon: that is not the shape. */
export function parseGuardTap(data: string): GuardTap | 'malformed' | null {
  if (!GUARD_PREFIX_RE.test(data)) return null
  const u = GU_RE.exec(data)
  if (u) return { op: 'undo', id: u[1]!, nonce: u[2]! }
  const k = GK_RE.exec(data)
  if (k) return { op: 'keep', id: k[1]!, nonce: k[2]! }
  const o = GON_RE.exec(data)
  if (o) return { op: 'on', id: o[1]!, nonce: o[2]! }
  const f = GFX_RE.exec(data)
  if (f) return { op: 'fix', id: f[1]!, nonce: f[2]! }
  return 'malformed'
}

/** The argv after the `5dive` binary (no sudo: the CLI re-execs itself through
 *  its own sudoers line). The tapper id is Telegram's from.id, never anything
 *  the message carried. */
export function guardArgs(tap: GuardTap, tapUid: string): string[] | null {
  if (!TAP_UID_RE.test(tapUid)) return null
  const tail = [`--proof=${tap.nonce}`, `--by=telegram:${tapUid}`, '--json']
  if (tap.op === 'on') return ['guard', 'on', `--request=${tap.id}`, ...tail]
  if (tap.op === 'fix') return ['guard', 'fix', `--request=${tap.id}`, ...tail]
  return ['guard', tap.op, tap.id, ...tail]
}

export type GuardOutcome = { applied: boolean; text: string }

function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** The CLI's answer: {ok, data:{…, target?}}; a refusal {ok:false, error:{message}}. */
export function guardOutcome(op: GuardOp, stdout: string): GuardOutcome {
  let r: any = null
  try {
    r = JSON.parse(stdout.trim().split('\n').filter(Boolean).pop() ?? '')
  } catch {
    r = null
  }
  if (r?.ok === true) {
    const target = typeof r.data?.target === 'string' ? oneLine(r.data.target).slice(0, 80) : ''
    if (op === 'undo') return { applied: true, text: target ? `✅ Undone: ${target} can reach the server again.` : '✅ Undone.' }
    if (op === 'keep') return { applied: true, text: '✅ Kept.' }
    if (op === 'fix') return { applied: true, text: target ? `✅ Fixed: ${target} is blocked until you tap Undo.` : '✅ Fixed.' }
    return { applied: true, text: '✅ Turned on.' }
  }
  const msg = r?.ok === false && r.error?.message ? oneLine(String(r.error.message)) : ''
  return { applied: false, text: (msg || GUARD_EXPIRED).slice(0, MAX_TOAST) }
}

/** false: not a guard button, the router carries on. Every gu:/gk:/gon: is
 *  answered here and never reaches the agent's session. */
export async function relayGuardTap(data: string, tapUid: string, messageText: string | undefined, io: GuardIO): Promise<boolean> {
  const tap = parseGuardTap(data)
  if (tap === null) return false
  if (!io.isOwner(tapUid)) {
    io.log(`guard tap from non-owner ${tapUid} refused`)
    await io.answer(GUARD_NOT_OWNER)
    return true
  }
  const args = tap === 'malformed' ? null : guardArgs(tap, tapUid)
  if (!tap || tap === 'malformed' || !args) {
    await io.answer(GUARD_EXPIRED)
    return true
  }
  const out = guardOutcome(tap.op, await io.run(args))
  if (!out.applied) {
    io.log(`guard tap from ${tapUid} refused: ${out.text}`)
    await io.answer(out.text)
    return true
  }
  if (!messageText || !(await io.edit(`${messageText}\n\n${out.text}`))) await io.dropButtons()
  await io.answer(out.text)
  return true
}
