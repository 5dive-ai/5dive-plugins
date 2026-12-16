// DIVE-9623: four things a Claude Code agent's Telegram bridge did that the
// Codex one did not.
//
//   tap      a tap on a button the bridge does not own (an agent-sent custom
//            keyboard) was dropped with the spinner left running. It now reaches
//            the agent as `[callback_query data=…]`, as on Claude Code (DIVE-279);
//            5dive's own buttons, which can carry a human nonce, never do.
//   video    a round video note had no handler and was ignored.
//   photo    a photo whose download failed reached the agent as a bare "(photo)".
//            It now carries the reason and the file id (DIVE-8489's photofetch.ts),
//            and on the dispatcher path the bridge retries once.
//   approve  a permission prompt went to the first allowlisted DM only. It goes
//            to every one, and the first answer wins.
//
// server.ts long-polls Telegram on import, so its wiring is read as source; the
// behaviour lives in taps.ts / inbound-media.ts / photofetch.ts, driven here.
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SYSTEM_TAP_RE,
  approvalTargets,
  claimApprovalAnswer,
  forwardableTap,
  unknownTapInbound,
} from '../plugins/telegram-codex/taps.ts'
import { dispatcherTurnText, photoRetryTurn } from '../plugins/telegram-codex/inbound-media.ts'
import { fetchPhoto } from '../plugins/telegram-codex/photofetch.ts'

const ROOT = join(import.meta.dir, '..')
const CODEX = join(ROOT, 'plugins', 'telegram-codex')
const src = readFileSync(join(CODEX, 'server.ts'), 'utf8')
const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })

// The callback handler's tail, after every prefix the bridge owns.
const callbackTail = (() => {
  const start = src.indexOf("const m = data.match(/^tgcodex:(allow|deny):(.+)$/)")
  return src.slice(start, src.indexOf('const behavior = m[1]', start))
})()

describe('tap: a button the bridge does not own reaches the agent', () => {
  test('the inbound says it is a tap, in the Claude Code wording, routed to the tapped chat and topic', () => {
    const now = new Date('2026-11-30T10:00:00Z')
    expect(unknownTapInbound({
      data: 'deploy:staging',
      from: { id: 77, username: 'owner' },
      message: { chat: { id: -100123 }, message_id: 55, is_topic_message: true, message_thread_id: 9 },
    }, now)).toEqual({
      chat_id: '-100123', message_id: '55', message_thread_id: '9',
      user: 'owner', user_id: '77', text: '[callback_query data=deploy:staging]', ts: now.toISOString(),
    })
    // No message on hand (an old keyboard): the tapper's own DM.
    const dm = unknownTapInbound({ data: 'pick_2', from: { id: 77 } }, now)
    expect(dm.chat_id).toBe('77')
    expect(dm.user).toBe('77')
    expect(dm.message_thread_id).toBeUndefined()
  })

  test('agent-made button data is forwarded', () => {
    for (const d of ['deploy:staging', 'pick_2', 'yes please', 'order:42', 'sha:abc123']) expect(forwardableTap(d)).toBe(true)
    expect(forwardableTap('')).toBe(false)
  })

  test("5dive's own buttons and anything nonce-shaped are never handed to the agent", () => {
    const nonce32 = 'a'.repeat(32)
    for (const d of [
      'gans:12:approved:abc123', `tna:5:yes:${nonce32}`, `kn:1:allow:${nonce32}`, `gu:5:${nonce32}`, `gk:5:${nonce32}`, `gon:5:${nonce32}`, `bconn:${'f'.repeat(48)}`,
      'bap:x', 'lsw:main', 'acc:0123456789ab:y', 'perm:allow:abcde', 'tgcodex:allow:r1', 'gresend:3', 'twake:3',
      `veto:abcdefgh:${nonce32}`, `custom:${'0'.repeat(24)}`,
    ]) expect([d, forwardableTap(d)]).toEqual([d, false])
    expect(SYSTEM_TAP_RE.test('deploy:x')).toBe(false)
  })

  test('server.ts: the silent `if (!m) return` is gone; the tail re-gates, forwards and answers the tap', () => {
    expect(callbackTail).not.toMatch(/if \(!m\) return\s*\n/)
    expect(callbackTail).toContain("loadAccess().allowFrom.includes(String(ctx.from.id))")
    expect(callbackTail).toContain('if (!forwardableTap(data))')
    expect(callbackTail).toContain('enqueueInbound(unknownTapInbound(')
    expect(callbackTail).toContain('await ctx.answerCallbackQuery().catch(')
    // The gate comes before the forward.
    expect(callbackTail.indexOf('forwardableTap(data)')).toBeLessThan(callbackTail.indexOf('enqueueInbound('))
  })
})

describe('video: a round video note is handled like a video', () => {
  test('server.ts registers message:video_note and ingests it as an attachment', () => {
    const at = src.indexOf("bot.on('message:video_note'")
    expect(at).toBeGreaterThan(0)
    const body = src.slice(at, src.indexOf('\n})', at))
    expect(body).toContain("await ingest(ctx, '(video note)', undefined, {")
    expect(body).toContain("kind: 'video_note', file_id: vn.file_id, size: vn.file_size")
  })

  test('on the dispatcher path the bridge fetches it and the turn names the file', async () => {
    const got = await dispatcherTurnText('(video note)', { kind: 'video_note', file_id: 'VN1', size: 900 }, {
      download: async id => `/inbox/1-${id}.mp4`,
      transcribe: async () => { throw new Error('a video note is not transcribed') },
    })
    expect(got.text).toBe('(video note)\n[attachment_kind=video_note attachment_file_id=VN1 attachment_size=900 attachment_path=/inbox/1-VN1.mp4]')
  })
})

describe('photo: a failed download tells the agent why, with a retryable reference', () => {
  const TOKEN = '123456:SECRET-token_value'
  const best = { file_id: 'PH1', file_unique_id: 'U1', file_size: 4242 }

  test('photofetch.ts is a byte-exact copy of the Claude Code plugin module, shipped in the package', () => {
    expect(readFileSync(join(CODEX, 'photofetch.ts'), 'utf8'))
      .toBe(readFileSync(join(ROOT, 'plugins', 'telegram', 'photofetch.ts'), 'utf8'))
    const files = JSON.parse(readFileSync(join(CODEX, 'package.json'), 'utf8')).files
    expect(files).toContain('photofetch.ts')
    expect(files).toContain('taps.ts')
  })

  test('an error page is a failure, not a .jpg', async () => {
    const got = await fetchPhoto(best, {
      getFile: async () => ({ file_path: 'photos/f.jpg' }),
      fetch: async () => ({ ok: false, status: 502, arrayBuffer: async () => new ArrayBuffer(1) }),
      token: TOKEN, inboxDir: '/inbox', mkdir: () => {}, write: () => { throw new Error('must not write') },
    })
    expect(got).toEqual({ error: 'photo download failed: HTTP 502', attachment: { kind: 'photo', file_id: 'PH1', size: 4242 } })
  })

  const failed = { error: 'photo download failed: HTTP 502', attachment: { kind: 'photo', file_id: 'PH1', size: 4242 } }

  test('dispatcher path: a retry that works hands the photo over as an image', async () => {
    const r = await photoRetryTurn('(photo)', failed, async id => `/inbox/2-${id}.jpg`, TOKEN)
    expect(r).toEqual({ text: '(photo)', image_path: '/inbox/2-PH1.jpg' })
  })

  test('dispatcher path: a retry that fails says both reasons and the file id, never the token', async () => {
    const r = await photoRetryTurn('(photo)', failed, async () => {
      throw new Error(`fetch https://api.telegram.org/file/bot${TOKEN}/photos/f.jpg failed`)
    }, TOKEN)
    expect(r.image_path).toBeUndefined()
    expect(r.text.startsWith('(photo)\n[attachment_kind=photo attachment_file_id=PH1 attachment_size=4242]')).toBe(true)
    expect(r.text).toContain('(photo download failed: HTTP 502; a retry failed too: fetch https://api.telegram.org/file/bot token /photos/f.jpg failed)')
    expect(r.text).not.toContain('SECRET')
  })

  test('server.ts: the photo handler uses fetchPhoto, ingest retries or passes the error', () => {
    const at = src.indexOf("bot.on('message:photo'")
    const photo = src.slice(at, src.indexOf("bot.on('message:document'", at))
    expect(photo).toContain('await fetchPhoto(best, {')
    expect(photo).not.toContain('return undefined')
    expect(src).toContain('await photoRetryTurn(text, photoFailed, downloadToInbox, TOKEN)')
    expect(src).toContain('...(PANE_IS_THE_MODEL && photoFailed ? { attachment_error: photoFailed.error } : {})')
    expect(src).toContain('msg.attachment_error ? `attachment_error="${msg.attachment_error}"` : null')
  })
})

describe('approve: every owner DM is asked, and the first answer wins', () => {
  const ok = () => true

  test('a request with no chat goes to every allowlisted DM, not just the first', () => {
    expect(approvalTargets(['111', '222', '111'], {}, ok)).toEqual([{ chat_id: '111' }, { chat_id: '222' }])
  })

  test('a request that names a chat this bot may write to is asked there, in its topic (DIVE-5504)', () => {
    expect(approvalTargets(['111', '222'], { chat_id: '-100', message_thread_id: '7' }, ok))
      .toEqual([{ chat_id: '-100', message_thread_id: 7 }])
  })

  test('a request naming a chat the bot may not write to falls back to every DM', () => {
    expect(approvalTargets(['111', '222'], { chat_id: '-999' }, c => c !== '-999'))
      .toEqual([{ chat_id: '111' }, { chat_id: '222' }])
  })

  test('the response file is written once: a second owner cannot overwrite the first answer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dive9623-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const res = join(dir, 'res-r1.json')
    expect(claimApprovalAnswer(res, '{"behavior":"deny","user":"a"}')).toBe(true)
    expect(claimApprovalAnswer(res, '{"behavior":"allow","user":"b"}')).toBe(false)
    expect(readFileSync(res, 'utf8')).toBe('{"behavior":"deny","user":"a"}')
    expect(existsSync(res)).toBe(true)
  })

  test('server.ts: prompts every target, claims the answer, edits every copy', () => {
    const at = src.indexOf('async function broadcastApproval')
    const send = src.slice(at, src.indexOf('\n}\n', at))
    expect(send).not.toContain('allowFrom[0]')
    expect(send).toContain('approvalTargets(access.allowFrom, req,')
    expect(send).toMatch(/for \(const t of targets\)/)
    const answer = src.slice(src.indexOf('const behavior = m[1]'))
    expect(answer).toContain('if (!claimApprovalAnswer(resPath,')
    expect(answer).toMatch(/for \(const p of copies\)/)
  })
})
