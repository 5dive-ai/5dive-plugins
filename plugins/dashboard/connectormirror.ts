// DIVE-11151: a message the owner's own AI assistant (ChatGPT, Claude) sends
// through the 5dive connector reaches this chat as user="ChatGPT (via
// connector)" (5dive-api routes/messages.ts inboxSender). The agent answers it
// here, with this server's reply tool, and that answer is what the assistant
// reads back (agents_read, or its agent.message event), so its conversation
// goes on by itself. But an owner whose home channel is Telegram never saw the
// exchange without switching to the app chat (lodar, 2026-12-21: "I have to
// switch back and forth between channels").
//
// So: when the agent answers a connector message, a short copy of the pair,
// labelled "via ChatGPT", goes to the owner's Telegram DM with this agent's own
// bot. Nothing changes when the agent has no Telegram: the app chat still shows
// it. Best effort: the reply has already gone when this runs, and a failed copy
// never fails it.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const VIA_RE = /^(.{1,64}) \(via connector\)$/

/** "ChatGPT (via connector)" -> "ChatGPT"; any other sender -> null. */
export function connectorSender(from: unknown): string | null {
  if (typeof from !== 'string') return null
  const m = VIA_RE.exec(from.trim())
  return m ? m[1]!.trim() || null : null
}

/** How long after the assistant's message the agent's answers are still copied. */
export const MIRROR_WINDOW_MS = 30 * 60_000
const ASK_MAX = 400
const ANSWER_MAX = 3000

type Pending = { sender: string; ask: string; at: number; askShown: boolean }

function clip(s: string, max: number): string {
  const t = s.trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** The Telegram text: who asked, what, and the agent's answer. Plain text, no markup. */
export function mirrorText(o: { sender: string; agent: string; ask: string | null; answer: string }): string {
  const head = `via ${o.sender}, in your app chat`
  const ask = o.ask ? `${o.sender}: ${clip(o.ask, ASK_MAX)}\n\n` : ''
  return `${head}\n\n${ask}${o.agent}: ${clip(o.answer, ANSWER_MAX)}`
}

export type TelegramTarget = { token: string; chat: string }

/**
 * This agent's bot and its owner's DM, read from the Telegram plugin's own
 * state (~/.claude/channels/telegram): the token from .env, the chat from
 * last-human-chat.json when it is a DM still on the allowlist, else the first
 * allowFrom entry. null when the agent has no Telegram.
 */
export function telegramTarget(stateDir: string): TelegramTarget | null {
  let token = process.env.TELEGRAM_BOT_TOKEN ?? ''
  if (!token) {
    try {
      for (const line of readFileSync(join(stateDir, '.env'), 'utf8').split('\n')) {
        const m = /^\s*TELEGRAM_BOT_TOKEN\s*=\s*(.+?)\s*$/.exec(line)
        if (m) token = m[1]!.replace(/^(['"])(.*)\1$/, '$2')
      }
    } catch {}
  }
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) return null
  let allow: string[] = []
  try {
    const a = JSON.parse(readFileSync(join(stateDir, 'access.json'), 'utf8')) as { allowFrom?: unknown }
    if (Array.isArray(a.allowFrom)) allow = a.allowFrom.map(String).filter(id => /^\d+$/.test(id))
  } catch {}
  if (!allow.length) return null
  let chat = allow[0]!
  try {
    const last = JSON.parse(readFileSync(join(stateDir, 'last-human-chat.json'), 'utf8')) as { chatId?: unknown; messageThreadId?: unknown }
    const id = last.chatId == null ? '' : String(last.chatId)
    // A DM's chat id is the person's user id; a group or topic is never a target.
    if (allow.includes(id) && last.messageThreadId == null) chat = id
  } catch {}
  return { token, chat }
}

export type Send = (target: TelegramTarget, text: string) => Promise<boolean>

/** One Bot API sendMessage; FIVEDIVE_NOTIFY_DRYRUN logs instead (the CLI's notify guard, DIVE-1500). */
export const sendTelegram: Send = async (t, text) => {
  if (process.env.FIVEDIVE_NOTIFY_DRYRUN && process.env.FIVEDIVE_NOTIFY_DRYRUN !== '0') {
    process.stderr.write(`dashboard channel: notify-dryrun connector mirror chat=${t.chat} chars=${text.length}\n`)
    return true
  }
  const res = await fetch(`https://api.telegram.org/bot${t.token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: t.chat, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10_000),
  })
  return res.ok
}

export type ConnectorMirror = {
  /** Each inbound on a chat: a connector message opens the window, any other closes it. */
  inbound(chatId: string, from: unknown, text: string): void
  /** The agent answered on `chatId`: copy it to Telegram when a connector message is waiting. */
  replied(chatId: string, text: string): Promise<'sent' | 'none' | 'no-telegram' | 'failed'>
}

export function makeConnectorMirror(o: {
  agent: string
  target: () => TelegramTarget | null
  send?: Send
  now?: () => number
  log?: (line: string) => void
}): ConnectorMirror {
  const pending = new Map<string, Pending>()
  const now = o.now ?? Date.now
  const send = o.send ?? sendTelegram
  return {
    inbound(chatId, from, text) {
      const sender = connectorSender(from)
      if (!sender) {
        pending.delete(chatId)
        return
      }
      pending.set(chatId, { sender, ask: text, at: now(), askShown: false })
    },
    async replied(chatId, text) {
      const p = pending.get(chatId)
      if (!p || !text.trim()) return 'none'
      if (now() - p.at > MIRROR_WINDOW_MS) {
        pending.delete(chatId)
        return 'none'
      }
      const target = o.target()
      if (!target) return 'no-telegram'
      const body = mirrorText({ sender: p.sender, agent: o.agent, ask: p.askShown ? null : p.ask, answer: text })
      try {
        if (!(await send(target, body))) {
          o.log?.('connector mirror: Telegram refused the copy')
          return 'failed'
        }
      } catch (err) {
        o.log?.(`connector mirror: ${err instanceof Error ? err.message : String(err)}`)
        return 'failed'
      }
      p.askShown = true
      return 'sent'
    },
  }
}
