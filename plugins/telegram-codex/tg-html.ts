// DIVE-9628: Codex's Markdown as Telegram formatting, not stripped.
//
// Before this every dispatcher answer went out as plain text through
// plain-text.ts, so bold, code blocks and links were lost; the Claude plugin's
// model sends formatted text. Telegram's HTML mode is the forgiving one (only
// & < > need escaping, no MarkdownV2 escape rules for the model to get wrong),
// so the answer is converted here. The caller falls back to stripMarkdown() if
// Telegram still refuses the result, so a converter miss costs formatting,
// never the message.
//
// Conservative on purpose, with plain-text.ts's rules: snake_case, globs,
// `a * b` and 2*3 are not emphasis. Pure, so test/dive9628 drives it directly.

const FENCE = /^\s*(```|~~~)\s*([\w+.#-]*)\s*$/

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const escAttr = (s: string) => escapeHtml(s).replace(/"/g, '&quot;')

/** Inline Markdown on one line (no fences), escaped. Code spans and links are cut out first. */
function inline(line: string): string {
  const slots: string[] = []
  const hold = (html: string) => `\u0000${slots.push(html) - 1}\u0000`
  let s = line
    .replace(/`([^`\n]+)`/g, (_, code: string) => hold(`<code>${escapeHtml(code)}</code>`))
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text: string, url: string) => hold(`<a href="${escAttr(url)}">${escapeHtml(text)}</a>`))
    // A bare URL is never emphasis: /_foo_/ in a path stays as written.
    .replace(/https?:\/\/[^\s<>]+/g, url => hold(escapeHtml(url)))
  s = escapeHtml(s)
    .replace(/(^|[^\w*])\*\*(?=\S)([^\n]*?\S)\*\*(?![\w*])/g, '$1<b>$2</b>')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1<i>$2</i>')
    .replace(/(^|[^\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/g, '$1<i>$2</i>')
    .replace(/(^|[^\w~])~~(?=\S)([^\n]*?\S)~~(?![\w~])/g, '$1<s>$2</s>')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => slots[Number(i)]!)
}

/** Markdown → Telegram HTML (parse_mode: 'HTML'). */
export function markdownToTelegramHtml(text: string): string {
  const out: string[] = []
  let fence: { lang: string; lines: string[] } | null = null
  let quote: string[] = []
  const flushQuote = () => {
    if (quote.length) out.push(`<blockquote>${quote.join('\n')}</blockquote>`)
    quote = []
  }
  for (const line of text.split('\n')) {
    const f = line.match(FENCE)
    if (fence) {
      if (f && !f[2]) {
        const cls = fence.lang ? ` class="language-${escAttr(fence.lang)}"` : ''
        out.push(`<pre><code${cls}>${escapeHtml(fence.lines.join('\n'))}</code></pre>`)
        fence = null
      } else fence.lines.push(line)
      continue
    }
    if (f) { flushQuote(); fence = { lang: f[2] ?? '', lines: [] }; continue }
    const q = line.match(/^\s{0,3}>\s?(.*)$/)
    if (q) { quote.push(inline(q[1]!)); continue }
    flushQuote()
    const h = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/)
    if (h) { out.push(`<b>${inline(h[1]!)}</b>`); continue }
    const item = line.match(/^(\s*)[-*+]\s+(.*)$/)
    if (item) { out.push(`${item[1]}• ${inline(item[2]!)}`); continue }
    out.push(inline(line))
  }
  flushQuote()
  // An unclosed fence: its lines are still code, shown as written.
  if (fence) out.push(`<pre>${escapeHtml(fence.lines.join('\n'))}</pre>`)
  return out.join('\n')
}

/** Telegram's refusal of malformed markup, as opposed to any other send failure. */
export function isParseError(err: unknown): boolean {
  const m = String((err as { description?: string; message?: string })?.description ?? (err as Error)?.message ?? err)
  return /can't parse entities|unsupported start tag|can't find end tag|unclosed|entity/i.test(m)
}
