// DIVE-10452: /update's answer, from the host plugin refresh's output.
// `5dive-refresh-plugins.sh <agent>` stages every fork plugin (telegram-codex
// included) and prints `--- fork agents needing a bounce: <names> ---` when one
// moved. Pure, so the test owns it; server.ts runs the script and restarts.
export function refreshOutcome(stdout: string, me: string, before: string, after: string | null):
  { changed: boolean; text: string } {
  const bounce = /fork agents needing a bounce:\s*([^\n]*?)\s*-*\s*$/m.exec(stdout)?.[1] ?? ''
  const changed = bounce.split(/\s+/).includes(me) || Boolean(after && after !== before)
  if (!changed) return { changed: false, text: `✅ Already up to date (telegram-codex v${before}).` }
  return { changed: true, text: after && after !== before ? `⬆️ Telegram bridge updated: v${before} → v${after}.` : `⬆️ Telegram bridge updated.` }
}
