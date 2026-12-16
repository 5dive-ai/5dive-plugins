// DIVE-10800: the working message for a turn on Telegram.
//
// Claude's bridge edits its ack with the step a turn is on (ackstatus.ts,
// DIVE-5419); Codex's keeps one silent "⏳ Working on it · <step> · 40s"
// message per turn and closes it when the turn ends (progress.ts, DIVE-5504).
// This bridge only showed "typing…", which Telegram drops when the app is in
// the background, so a long job looked dead. This puts the Codex message on
// every turn here, with progress.ts (a byte-identical copy of telegram-codex's)
// doing the sending and editing.
//
// A turn opens when wait_for_message hands the agent a message and ends at the
// first of: the Stop hook stamping `turn-ended` (hooks/notify-stop.ts), the
// agent calling wait_for_message again (it is idle, so the turn is over), a
// newer turn opening, or the ceiling. The step comes from hooks/status-label.ts,
// which writes the PreToolUse label; one written before the turn opened belongs
// to an older turn and is not shown. A turn that ends inside ACK_DELAY_MS shows
// nothing at all. Pure apart from the injected I/O, so the timing is tested
// without a bot (test/dive10800-agy-live-status.test.ts).

import { ProgressAcks, type ProgressIO } from './progress.ts'

export const LIVE_TICK_MS = 10_000
export const LIVE_CEILING_MS = 30 * 60_000

export type LiveStatusIO = ProgressIO & {
  /** The newest step label and when it was written, or null. */
  readLabel(): { at: number; label: string } | null
  /** When the Stop hook last stamped a turn end (epoch ms), or 0. */
  readEnded(): number
}

function took(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

type Live = { key: string; chatId: string; threadId?: string; startedAt: number }

export class LiveStatus {
  private acks: ProgressAcks
  private live: Live | null = null
  private seq = 0
  constructor(private readonly io: LiveStatusIO, private readonly ceilingMs = LIVE_CEILING_MS) {
    this.acks = new ProgressAcks(io)
  }

  /** wait_for_message handed the agent a message from <chatId>: a turn opens. */
  start(chatId: string, threadId?: string): void {
    this.end()
    const startedAt = this.io.now()
    this.live = { key: `${chatId}:${++this.seq}`, chatId, threadId, startedAt }
    this.acks.progress(this.live.key, chatId, threadId, 'starting')
  }

  /** The turn is over: its working message, if one is up, says so. */
  end(): void {
    const t = this.live
    if (!t) return
    this.live = null
    this.acks.done(t.key, `✅ Done in ${took(this.io.now() - t.startedAt)}`)
  }

  /** Called every LIVE_TICK_MS: the step and the elapsed time, or the end. */
  tick(): void {
    const t = this.live
    if (!t) return
    const now = this.io.now()
    if (this.io.readEnded() >= t.startedAt) return this.end()
    if (now - t.startedAt >= this.ceilingMs) {
      // Still running past the ceiling: leave a true line, stop editing.
      this.live = null
      this.acks.done(t.key, `⏳ Still working after ${took(now - t.startedAt)}`)
      return
    }
    const l = this.io.readLabel()
    this.acks.progress(t.key, t.chatId, t.threadId, l && l.at >= t.startedAt ? l.label : 'starting')
  }

  active(): boolean { return this.live !== null }
}
