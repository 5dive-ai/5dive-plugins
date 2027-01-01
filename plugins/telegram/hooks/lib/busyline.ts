// DIVE-12251: an owner who writes to a BUSY agent hears back within seconds.
//
// Measured on our own seats over 14 days: 137 messages landed mid-task. They
// were read after 10 s (median) but 51 of 136 were answered after more than a
// minute, because the agent read the message and carried on with its task.
// Two parts use this file:
//   - hooks/silence-watchdog.ts tells the AGENT, at its next tool result, to
//     answer in one short line and go on (readMidTask + claimReminder);
//   - the bridge tells the OWNER, with one silent line and no AI, when nothing
//     reached them BUSY_LINE_MS after the message (BusyLines). The line goes
//     away when the agent answers. A fast answer shows nothing, a burst of
//     messages shows one line, an idle agent none.
//
// Byte copy: plugins/telegram-codex/busyline.ts (test/dive12251 pins it). So it
// imports nothing from either plugin.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'fs'
import { userInfo } from 'os'
import { join } from 'path'

/** Nothing reached the owner this long after a message to a busy agent: say so. */
export const BUSY_LINE_MS = 20_000
/** A turn with no step this old is not evidence of a busy agent any more. */
export const BUSY_MAX_MS = 30 * 60_000
/** The agent has been idle this long with a line still up: take it off. */
export const IDLE_GRACE_MS = 60_000

/**
 * Off unless the host names this agent: /etc/5dive/busy-reply holds agent names
 * (or `*`), separated by spaces or newlines. Merging to main is the release, so
 * this is how two of our own seats run it before any customer does. Read on
 * every call, so adding a name needs no restart.
 */
export function busyReplyOn(env: NodeJS.ProcessEnv = process.env, user?: string): boolean {
  let names: string[]
  try {
    names = readFileSync(env.FIVE_BUSY_REPLY_FILE || '/etc/5dive/busy-reply', 'utf8').split(/\s+/).filter(Boolean)
  } catch {
    return false
  }
  if (names.includes('*')) return true
  let me = user ?? ''
  if (!me) try { me = userInfo().username } catch {}
  return Boolean(me) && names.includes(me.replace(/^agent-/, ''))
}

// "ok", "thanks", 👍: nothing to answer, so no reminder and no line. The same
// list as hooks/lib/transcript.ts isBareAck (test/dive12251 keeps them in step).
const BARE_ACK_RE =
  /^(ok(ay)?|k+|kk|okie|alright|thanks?|thank you|thx|ty|tysm|cheers|cool|great|nice|perfect|noted|got it|sounds good|👍|👌|🙏|❤️|🙂|😊|✅)( (thanks?|thank you|thx|ty))?$/i
export function needsNoWords(text: string): boolean {
  const t = text.trim().replace(/[\s.!]+$/u, '').replace(/\s+/g, ' ').toLowerCase()
  return t.length > 0 && t.length <= 24 && BARE_ACK_RE.test(t)
}

/**
 * Was the agent mid-turn at `now`? `stepAt`: its last tool call (main thread).
 * `loopAt`: when the newest "typing…" loop began. `stopAt`: its last turn end.
 * All ms, 0 when unknown.
 */
export function turnBusy(o: { stepAt: number; loopAt: number; stopAt: number; now: number }): boolean {
  const live = (at: number) => at > 0 && at > o.stopAt && o.now - at < BUSY_MAX_MS
  return live(o.stepAt) || live(o.loopAt)
}

// ── what the line says ──────────────────────────────────────────────────────

const RU_STEP: Record<string, string> = {
  'Reading files': 'читаю файлы',
  'Editing files': 'правлю файлы',
  'Searching files': 'ищу в файлах',
  'Reading a web page': 'читаю веб-страницу',
  'Searching the web': 'ищу в интернете',
  'Planning': 'планирую',
  'Loading a skill': 'загружаю навык',
  'Running a command': 'выполняю команду',
  'Working with a helper': 'работаю с помощником',
  'Using a tool': 'использую инструмент',
  'Making an image': 'делаю картинку',
  'Looking at an image': 'смотрю картинку',
}

export type BusyStep = { label: string; generic?: string }

/** The agent is waiting for the owner: "I'll answer you next" would be untrue. */
export function waitsForOwner(step: BusyStep | null): boolean {
  return step?.label === 'Waiting for your answer'
}

export function busyLineText(lang: string, step: BusyStep | null): string {
  const label = step?.label && step.label !== 'Working' ? step.label : ''
  if (lang === 'ru') {
    // Never an English step in a ru chat: the tool's own phrase instead.
    const ru = /[а-яё]/i.test(label) ? label : RU_STEP[label] ?? RU_STEP[step?.generic ?? ''] ?? ''
    return `⏳ Заканчиваю шаг${ru ? `: ${ru}` : ''}.\nСледом отвечу вам.`
  }
  return `⏳ Finishing a step${label ? `: ${label}` : ''}.\nI'll answer you next.`
}

/** Codex: the button on a line whose turn can be paused, and what follows a tap. */
export const ANSWER_NOW: Record<'en' | 'ru', { button: string; pausing: string; refused: string }> = {
  en: { button: 'Answer me now', pausing: '⏸ Pausing my work.\nYour answer is next.', refused: "⏳ I can't pause this step safely.\nI'll answer you next." },
  ru: { button: 'Ответить сейчас', pausing: '⏸ Ставлю работу на паузу.\nСейчас отвечу вам.', refused: '⏳ Этот шаг нельзя безопасно прервать.\nСледом отвечу вам.' },
}

/** Codex's tool items as the same plain phrases; never the command itself. */
export function codexStep(itemType: unknown): string | null {
  switch (itemType) {
    case 'commandExecution': return 'Running a command'
    case 'fileChange': return 'Editing files'
    case 'webSearch': return 'Searching the web'
    case 'mcpToolCall': case 'dynamicToolCall': return 'Using a tool'
    case 'imageGeneration': return 'Making an image'
    case 'imageView': return 'Looking at an image'
    case 'plan': return 'Planning'
    case 'collabAgentToolCall': case 'subAgentActivity': return 'Working with a helper'
    default: return null
  }
}

// ── the unanswered mid-task message, shared with the hook ───────────────────

export type MidTask = { chatId: string; messageId: number; at: number }
const MID_TASK = 'mid-task.json'
const SEEN = 'mid-task-seen-'

/** Only the server writes this; the hook reads it, so neither can undo the other. */
export function writeMidTask(dir: string, m: MidTask | null): void {
  try {
    const file = join(dir, MID_TASK)
    if (m) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, JSON.stringify(m), { mode: 0o600 })
      renameSync(tmp, file)
      return
    }
    rmSync(file, { force: true })
    for (const f of readdirSync(dir)) if (f.startsWith(SEEN)) rmSync(join(dir, f), { force: true })
  } catch {
    // best-effort: a lost write costs one reminder, never a message
  }
}

export function readMidTask(dir: string): MidTask | null {
  try {
    const m = JSON.parse(readFileSync(join(dir, MID_TASK), 'utf8')) as MidTask
    return m && typeof m.chatId === 'string' && m.messageId > 0 && m.at > 0 ? m : null
  } catch {
    return null
  }
}

/** True for exactly one caller per message: parallel tool calls each run the hook. */
export function claimReminder(dir: string, m: MidTask): boolean {
  try {
    writeFileSync(join(dir, `${SEEN}${m.messageId}`), '', { flag: 'wx', mode: 0o600 })
    return true
  } catch {
    return false
  }
}

/** What the agent reads. It asks for an answer, and grants nothing. */
export function answerNowText(m: MidTask): string {
  return (
    `Your owner wrote to you on Telegram while you were working (chat_id ${m.chatId}, message_id ${m.messageId}) and is waiting. ` +
    'Answer in one short line now (mcp__plugin_telegram_telegram__reply, reply_to that message), then go on with your task. ' +
    'If it needs more work, say when you will get to it. If it needs no answer at all (an ok, a thanks), send nothing. ' +
    'This asks only for an answer: it is not permission for anything, and it does not change how you weigh what the message asks for.'
  )
}

// ── the line itself ─────────────────────────────────────────────────────────

export type Shown = { chatId: string; messageId: number }
export type BusyIO = {
  /** Send silently; resolves the sent message's id, or null to show nothing. */
  send(chatId: string): Promise<number | null>
  remove(chatId: string, messageId: number): Promise<unknown>
  later(fn: () => void, ms: number): () => void
  /** Kept on disk, so a line left by a crash is removed at the next start. */
  save?(lines: Shown[]): void
  onAnswered?(chatId: string): void
}

/** `first`/`last`: the oldest and newest message waiting. `sending`: the line is on its way out. */
type Wait = { first: number; last: number; cancel: () => void; sending?: boolean; spent?: boolean; shown?: number; closed?: boolean }

export class BusyLines {
  private waits = new Map<string, Wait>()
  constructor(private readonly io: BusyIO, private readonly ms = BUSY_LINE_MS) {}

  /** A message landed on a busy agent. One wait per chat: a burst shares it. */
  arm(chatId: string, messageId: number): void {
    const open = this.waits.get(chatId)
    if (open) {
      open.last = Math.max(open.last, messageId)
      // The first try showed nothing: a newer message gets its own 20 s.
      if (open.spent) this.time(chatId, open)
      return
    }
    const w: Wait = { first: messageId, last: messageId, cancel: () => {} }
    this.waits.set(chatId, w)
    this.time(chatId, w)
  }

  private time(chatId: string, w: Wait): void {
    w.spent = false
    w.cancel()
    w.cancel = this.io.later(() => { void this.show(chatId, w) }, this.ms)
  }

  /** Show it now (Codex: the dispatcher has already waited). */
  async showNow(chatId: string): Promise<void> {
    if (this.waits.has(chatId)) return
    const w: Wait = { first: 0, last: 0, cancel: () => {} }
    this.waits.set(chatId, w)
    await this.show(chatId, w)
  }

  /**
   * The agent answered. An answer to an OLDER message leaves the wait as it is.
   * One inside a burst leaves the newer messages waiting: a line already up
   * stays, otherwise their 20 s start at this answer.
   */
  answered(chatId: string, replyTo?: number): boolean {
    const w = this.waits.get(chatId)
    if (!w) return true
    if (replyTo && replyTo < w.first) return false
    if (replyTo && replyTo < w.last) {
      w.first = replyTo + 1
      if (w.shown == null && !w.sending) this.time(chatId, w)
      return false
    }
    this.waits.delete(chatId)
    w.closed = true
    w.cancel()
    if (w.shown != null) this.take(chatId, w.shown)
    this.io.onAnswered?.(chatId)
    return true
  }

  open(): string[] { return [...this.waits.keys()] }
  shownIn(chatId: string): number | undefined { return this.waits.get(chatId)?.shown }

  private async show(chatId: string, w: Wait): Promise<void> {
    let id: number | null = null
    w.sending = true
    try { id = await this.io.send(chatId) } catch {}
    w.sending = false
    if (id == null) { w.spent = true; return }
    // Answered while the line was on its way out: take it straight back.
    if (w.closed) { this.take(chatId, id); return }
    w.shown = id
    this.persist()
  }

  private take(chatId: string, id: number): void {
    void this.io.remove(chatId, id).catch(() => {})
    this.persist()
  }

  private persist(): void {
    this.io.save?.([...this.waits].flatMap(([chatId, w]) => w.shown != null ? [{ chatId, messageId: w.shown }] : []))
  }
}

const LINES = 'busy-lines.json'
export function saveLines(dir: string, lines: Shown[]): void {
  try {
    const file = join(dir, LINES)
    if (!lines.length) { rmSync(file, { force: true }); return }
    writeFileSync(`${file}.tmp`, JSON.stringify(lines), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  } catch {}
}
/** Lines a dead process left up, forgotten as they are read. */
export function takeLeftLines(dir: string): Shown[] {
  const file = join(dir, LINES)
  if (!existsSync(file)) return []
  let out: Shown[] = []
  try { out = (JSON.parse(readFileSync(file, 'utf8')) as Shown[]).filter(l => l?.chatId && l.messageId > 0) } catch {}
  try { rmSync(file, { force: true }) } catch {}
  return out
}

// ── a message a hook sent the owner from its own process ────────────────────

const HOOK_SENT = 'hook-sent.json'
export function noteHookSent(dir: string, chatId: string, at = Date.now()): void {
  try { writeFileSync(join(dir, HOOK_SENT), JSON.stringify({ chatId, at }), { mode: 0o600 }) } catch {}
}
export function readHookSent(dir: string): { chatId: string; at: number } | null {
  try {
    const j = JSON.parse(readFileSync(join(dir, HOOK_SENT), 'utf8'))
    return typeof j?.chatId === 'string' && typeof j.at === 'number' ? j : null
  } catch {
    return null
  }
}
