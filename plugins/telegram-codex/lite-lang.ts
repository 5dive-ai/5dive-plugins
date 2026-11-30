// DIVE-9646: the owner's language for the box's transcriber, on a Codex seat.
//
// 5dive-transcribe (the voice plugin) hears a Telegram voice note that sits in
// <channel state>/inbox/ with the language named in <channel state>/lite-lang,
// so a Russian note is not heard as English (DIVE-5306/6872). On a Claude seat
// the telegram plugin's server writes that file from each inbound's Telegram
// language_code (telegram/server.ts noteChatLang). This bridge never wrote it,
// so on a Codex seat ~/.codex/channels/telegram/lite-lang did not exist and
// every note was heard with no language hint. Same rule as the Claude side
// (telegram/hooks/lib/lite.ts liteLang): Russian, else English; an inbound with
// no language_code changes nothing. Best-effort: never throws.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type LiteLang = 'ru' | 'en'

/** The client's Telegram language_code as the transcriber's hint; null when there is none. */
export function liteLangOf(code: unknown): LiteLang | null {
  if (typeof code !== 'string' || !code) return null
  return code.toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

/** Record the language of the latest allowed inbound in <stateDir>/lite-lang. */
export function noteLiteLang(stateDir: string, code: unknown): void {
  const lang = liteLangOf(code)
  if (!lang) return
  try {
    const f = join(stateDir, 'lite-lang')
    let cur = ''
    try { cur = readFileSync(f, 'utf8').trim() } catch {}
    if (cur !== lang) writeFileSync(f, lang, { mode: 0o600 })
  } catch {}
}
