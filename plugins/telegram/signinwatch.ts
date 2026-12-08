// DIVE-10106: tell the sender when Claude Code drops their message unheard
// because the seat's AI sign-in is refused.
//
// lodar, 2026-12-07: the Claude Code screen said why, and the Telegram chat
// stayed silent, with no warning and no way to fix it. A company admin switched off Claude subscription access for Claude Code. The
// seat's TUI (2.1.337) then says "Remote managed settings failed to load (access
// denied (403))" and "--channels waiting for your organization's policy …
// Messages are dropped until it loads". The org's policy never loads, so the
// channel gate never says "skip" (no org_policy notice, orgpolicy.ts) and never
// says "registered and working" either: it logs "Channel notifications
// registered", and the handler then drops every message before its first log
// line (channelroute.ts channelDeliveries). No turn runs, so the StopFailure
// hook, which tells the owner about a refused turn, never fires either.
//
// So the bridge, which holds the bot token and replies without the model,
// checks after each message it hands Claude Code: did Claude Code take it in?
// If not, it tells the sender itself, in their language, once per window per
// chat: why (read from the seat's own transcripts, the newest assistant entry,
// as the StopFailure hook and the CLI's seat_refusal read it) and how to fix it.
// A delivered message clears the window, so a second break is told again.
//
// Never typed into the session, never retried: a session that cannot reach its
// AI cannot answer it either.

import { readFileSync, readdirSync, statSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { cacheDirName, channelDeliveries, type ChannelDecision } from './channelroute.ts'
import { isOrgRefusalText, isSigninRefusalText, ORG_REFUSAL_NOTICE, SIGNIN_NOTICE } from './hooks/lib/signin.ts'
import type { Lang } from './hooks/lib/lite.ts'

export type DropKind = 'org' | 'signin' | 'dropped'

// No refusal on record: Claude Code is still waiting for its account settings
// (a network that does not serve them, or a refusal it has not written down
// yet). /restart is the bridge's own command and runs without a model turn.
export const DROP_NOTICE: Record<'owner' | 'client', Record<Lang, string>> = {
  owner: {
    en: "I can't hear your messages right now: my AI (Claude) hasn't loaded its account settings and drops messages until it does.\n\nSend /restart to try again. If it keeps happening, connect a different AI for me in the 5dive app (My team, then my card).",
    ru: 'Я сейчас не слышу ваших сообщений: мой ИИ (Claude) не загрузил настройки своего аккаунта и до тех пор теряет сообщения.\n\nОтправьте /restart, чтобы попробовать снова. Если это повторяется, подключите мне другой ИИ в приложении 5dive (Моя команда, затем моя карточка).',
  },
  client: {
    en: "I can't hear your messages right now: my AI (Claude) hasn't loaded its account settings and drops messages until it does.\n\nSend /restart to try again. If it keeps happening, connect a different AI for me in your account.",
    ru: 'Я сейчас не слышу ваших сообщений: мой ИИ (Claude) не загрузил настройки своего аккаунта и до тех пор теряет сообщения.\n\nОтправьте /restart, чтобы попробовать снова. Если это повторяется, подключите мне другой ИИ в личном кабинете.',
  },
}

/** The text a chat gets. `lite`: a partner's client, who never hears "5dive" (DIVE-8012). */
export function dropNoticeText(kind: DropKind, lang: Lang, lite: boolean): string {
  const who = lite ? 'client' : 'owner'
  if (kind === 'org') return ORG_REFUSAL_NOTICE[who][lang]
  if (kind === 'signin') return SIGNIN_NOTICE[who][lang]
  return DROP_NOTICE[who][lang]
}

type Entry = { type?: unknown; isApiErrorMessage?: unknown; error?: unknown; timestamp?: unknown; message?: { content?: unknown } }

function entryText(e: Entry): string {
  const c = e.message?.content
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return ''
  return c.map(b => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join(' ')
}

/**
 * The sign-in state the seat's transcripts end on, oldest text first: the
 * NEWEST assistant entry decides. Claude Code's own API-error message that is
 * the company's refusal → org; another sign-in refusal → signin; anything else
 * (an answer, another error) → null. An older refusal followed by a real
 * answer is a sign-in that has since worked.
 */
export function lastSigninState(texts: string[]): DropKind | null {
  let state: DropKind | null = null
  for (const text of texts) {
    for (const line of text.split('\n')) {
      if (!line.includes('"assistant"')) continue
      let e: Entry
      try {
        e = JSON.parse(line) as Entry
      } catch {
        continue
      }
      if (!e || e.type !== 'assistant') continue
      if (e.isApiErrorMessage !== true) {
        state = null
        continue
      }
      const t = entryText(e)
      const err = typeof e.error === 'string' ? e.error : null
      state = isOrgRefusalText(t, err) ? 'org' : isSigninRefusalText(t, err) ? 'signin' : null
    }
  }
  return state
}

const TAIL_BYTES = 512 * 1024

function readTail(path: string): string {
  const size = statSync(path).size
  const start = Math.max(0, size - TAIL_BYTES)
  const buf = Buffer.alloc(size - start)
  const fd = openSync(path, 'r')
  try {
    readSync(fd, buf, 0, buf.length, start)
  } finally {
    closeSync(fd)
  }
  const s = buf.toString('utf8')
  // A cut first line is not JSON: drop it.
  return start > 0 ? s.slice(s.indexOf('\n') + 1) : s
}

/** The newest few transcripts of the session's project dir, oldest first. */
export function readTranscripts(projectsRoot: string, cwd: string | null, max = 3): string[] {
  if (!cwd) return []
  const dir = join(projectsRoot, cacheDirName(cwd))
  try {
    return readdirSync(dir)
      .filter(n => n.endsWith('.jsonl'))
      .map(n => ({ p: join(dir, n), m: statSync(join(dir, n)).mtimeMs }))
      .sort((a, b) => a.m - b.m)
      .slice(-max)
      .map(f => {
        try {
          return readTail(f.p)
        } catch {
          return ''
        }
      })
  } catch {
    return []
  }
}

export const DROP_NOTIFIED_FILE = 'signin-drop-notified.json'
export const DROP_WINDOW_MS = 3 * 60 * 60 * 1000
export const DROP_CHECK_MS = 15_000

type Notified = Record<string, { at: number; kind: DropKind }>

export function makeDropWatch(opts: {
  dir: string
  marker: string
  probe: { decision(): ChannelDecision; logFile(): string | null; cwd(): string | null }
  projectsRoot: string
  send: (chat: string, kind: DropKind) => Promise<void>
  log: (line: string) => void
  now?: () => number
  windowMs?: number
  checkMs?: number
  // Test seam: run `fn` after `ms` (default setTimeout, unref'd).
  schedule?: (fn: () => void, ms: number) => void
}): { arm(chat: string): () => Promise<DropKind | 'delivered' | 'none'> } {
  const now = opts.now ?? Date.now
  const windowMs = opts.windowMs ?? DROP_WINDOW_MS
  const checkMs = opts.checkMs ?? DROP_CHECK_MS
  const schedule = opts.schedule ?? ((fn, ms) => { setTimeout(fn, ms).unref?.() })
  const file = join(opts.dir, DROP_NOTIFIED_FILE)
  const busy = new Set<string>()

  const readNotified = (): Notified => {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8'))
      return v && typeof v === 'object' ? (v as Notified) : {}
    } catch {
      return {}
    }
  }
  const writeNotified = (v: Notified) => {
    try { writeFileSync(file, JSON.stringify(v), { mode: 0o600 }) } catch {}
  }
  const deliveries = (): number => {
    const p = opts.probe.logFile()
    if (!p) return -1
    try {
      return channelDeliveries(readFileSync(p, 'utf8'), opts.marker)
    } catch {
      return -1
    }
  }

  async function check(chat: string, before: number): Promise<DropKind | 'delivered' | 'none'> {
    const after = deliveries()
    if (after < 0) return 'none'
    if (after > before) {
      // Claude Code took it in. A break told earlier is over: the next one is told again.
      const seen = readNotified()
      if (seen[chat]) {
        delete seen[chat]
        writeNotified(seen)
      }
      return 'delivered'
    }
    const kind = lastSigninState(readTranscripts(opts.projectsRoot, opts.probe.cwd())) ?? 'dropped'
    const seen = readNotified()
    const last = seen[chat]
    if (last && now() - last.at < windowMs) {
      opts.log(`telegram channel: message to ${chat} dropped by Claude Code (${kind}); told ${Math.round((now() - last.at) / 60_000)} min ago, not again`)
      return 'none'
    }
    if (busy.has(chat)) return 'none'
    busy.add(chat)
    try {
      await opts.send(chat, kind)
      seen[chat] = { at: now(), kind }
      writeNotified(seen)
      opts.log(`telegram channel: message to ${chat} dropped by Claude Code (${kind}); told the sender`)
      return kind
    } catch (err) {
      opts.log(`telegram channel: drop notice to ${chat} not sent: ${err instanceof Error ? err.message : String(err)}`)
      return 'none'
    } finally {
      busy.delete(chat)
    }
  }

  const none = () => Promise.resolve('none' as const)
  return {
    // Call BEFORE a channel notification goes to Claude Code (the count it reads
    // must not already hold this message), and call what it returns once it went.
    // Only a bound gate is watched: `refused` is typed into the session
    // (channelroute.ts), `org_policy` has its own notice (orgpolicy.ts),
    // `unknown` is no evidence.
    arm(chat) {
      if (!chat || opts.probe.decision() !== 'bound') return none
      const before = deliveries()
      if (before < 0) return none
      return () => new Promise(resolve => {
        schedule(() => { check(chat, before).then(resolve, () => resolve('none')) }, checkMs)
      })
    },
  }
}
