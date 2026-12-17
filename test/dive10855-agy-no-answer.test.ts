// DIVE-10855: Antigravity must not emit a false "did not send an answer" /
// "sent no answer" notice or flip "Working on it" to "Done" prematurely:
//   1. Web chat (agydispatch.ts): a burst of messages in one chat (e.g. 2
//      uploads + a text question) answered in fewer replies clears all waiting
//      entries for that chat instead of leaving leftover entries to time out.
//   2. Telegram & web chat Stop hooks (telegram-agy/hooks/notify-stop.ts and
//      dashboard/hooks/stop-reply-relay.ts): when Antigravity yields to wait
//      for a running background task (`fullyIdle: false`, non-fatal), hold
//      `turn-ended` and suppress the "sent no answer" notice until the turn
//      genuinely finishes (`fullyIdle: true`) or terminates fatally.

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AGY_NO_ANSWER_TEXT, AgyWatch } from '../plugins/dashboard/agydispatch.ts'
import type { OutboxReply } from '../plugins/dashboard/grokdispatch.ts'

const ROOT = join(import.meta.dir, '..')
const PLUGINS = join(ROOT, 'plugins')

const dirs: string[] = []
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(d)
  return d
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('DIVE-10855: AgyWatch.replied clears bursts in the same chat', () => {
  function rig() {
    let now = 0
    const out: OutboxReply[] = []
    const w = new AgyWatch(r => out.push(r), () => now, { idleMs: 180_000, maxMs: 900_000 })
    return { w, out, advance: (ms: number) => { now += ms; w.tick() } }
  }

  test('a burst of 3 messages in one chat answered by 1 or 2 replies emits no false no-answer notice', () => {
    const r = rig()
    const chat = { source: 'dashboard' as const, chat_id: '42' }
    r.w.sent('m1', chat)
    r.w.sent('m2', chat)
    r.w.sent('m3', chat)
    r.advance(30_000)
    r.w.replied('42')
    r.advance(900_000)
    expect(r.out).toEqual([])
    expect(r.w.busy()).toBe(false)
  })

  test('clearing a burst in chat b leaves unanswered messages in chat a tracked', () => {
    const r = rig()
    r.w.sent('a1', { source: 'dashboard', chat_id: 'a' })
    r.w.sent('b1', { source: 'dashboard', chat_id: 'b' })
    r.w.sent('b2', { source: 'dashboard', chat_id: 'b' })
    r.w.replied('b')
    expect(r.w.busy()).toBe(true)
    r.advance(180_000)
    expect(r.out).toEqual([{ source: 'dashboard', chat_id: 'a', text: AGY_NO_ANSWER_TEXT, kind: 'error' }])
  })

  test('a new message arriving after a reply is still watched and notifies if unanswered', () => {
    const r = rig()
    const chat = { source: 'dashboard' as const, chat_id: '42' }
    r.w.sent('m1', chat)
    r.w.sent('m2', chat)
    r.w.replied('42')
    r.w.sent('m3', chat)
    r.advance(180_000)
    expect(r.out).toEqual([{ ...chat, text: AGY_NO_ANSWER_TEXT, kind: 'error' }])
  })
})

describe('DIVE-10855: Stop hooks hold turn-ended and no-answer notice while fullyIdle is false', () => {
  let proxy: Server
  let proxyPort = 0
  const connects: string[] = []

  beforeAll(async () => {
    proxy = createServer(sock => {
      sock.once('data', buf => {
        connects.push(buf.toString('utf8').split('\r\n')[0])
        sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      })
    })
    await new Promise<void>(r => proxy.listen(0, '127.0.0.1', () => r()))
    proxyPort = (proxy.address() as { port: number }).port
  })
  afterAll(() => { proxy?.close() })

  function makeTgState(opts: { answered?: boolean } = {}): string {
    const dir = tempDir('dive10855-tg-')
    writeFileSync(join(dir, '.env'), 'TELEGRAM_BOT_TOKEN=123:FAKE\n')
    writeFileSync(join(dir, 'access.json'), JSON.stringify({ allowFrom: ['999'] }))
    const now = Date.now()
    writeFileSync(join(dir, 'last-inbound.stamp'), String(now))
    writeFileSync(join(dir, 'last-reply.stamp'), String(opts.answered ? now + 1000 : now - 60_000))
    return dir
  }

  async function runHook(file: string, env: Record<string, string>, stdin: string) {
    const before = connects.length
    const proc = Bun.spawn(['bun', file], {
      stdin: new TextEncoder().encode(stdin),
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        PATH: process.env.PATH ?? '',
        HTTPS_PROXY: `http://127.0.0.1:${proxyPort}`,
        https_proxy: `http://127.0.0.1:${proxyPort}`,
        FIVE_LOCAL_ONLY_FILE: join(tmpdir(), 'dive10855-no-local-only'),
        ...env,
      },
    })
    const code = await proc.exited
    await Bun.sleep(40)
    return { code, connects: connects.slice(before) }
  }

  for (const fork of ['telegram-agy', 'telegram-grok'] as const) {
    const hook = join(PLUGINS, fork, 'hooks', 'notify-stop.ts')

    test(`${fork}/notify-stop: fullyIdle=false skips turn-ended and sends no notice`, async () => {
      const dir = makeTgState({ answered: false })
      const r = await runHook(
        hook,
        { TELEGRAM_STATE_DIR: dir },
        JSON.stringify({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: false }),
      )
      expect(r.code).toBe(0)
      expect(existsSync(join(dir, 'turn-ended'))).toBe(false)
      expect(r.connects).toEqual([])
    })

    test(`${fork}/notify-stop: fullyIdle=true with unanswered inbound stamps turn-ended and notifies`, async () => {
      const dir = makeTgState({ answered: false })
      const r = await runHook(
        hook,
        { TELEGRAM_STATE_DIR: dir },
        JSON.stringify({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: true }),
      )
      expect(r.code).toBe(0)
      expect(existsSync(join(dir, 'turn-ended'))).toBe(true)
      expect(r.connects).toEqual(['CONNECT api.telegram.org:443 HTTP/1.1'])
    })

    test(`${fork}/notify-stop: fullyIdle=true after agent replied stamps turn-ended and stays silent`, async () => {
      const dir = makeTgState({ answered: true })
      const r = await runHook(
        hook,
        { TELEGRAM_STATE_DIR: dir },
        JSON.stringify({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: true }),
      )
      expect(r.code).toBe(0)
      expect(existsSync(join(dir, 'turn-ended'))).toBe(true)
      expect(r.connects).toEqual([])
    })

    test(`${fork}/notify-stop: fatal Stop (ERROR / USER_CANCELED) still closes turn-ended even if fullyIdle=false`, async () => {
      for (const reason of ['ERROR', 'USER_CANCELED'] as const) {
        const dir = makeTgState({ answered: true })
        const r = await runHook(
          hook,
          { TELEGRAM_STATE_DIR: dir },
          JSON.stringify({ hookEventName: 'Stop', terminationReason: reason, fullyIdle: false }),
        )
        expect(r.code).toBe(0)
        expect(existsSync(join(dir, 'turn-ended'))).toBe(true)
      }
    })
  }

  test('dashboard/stop-reply-relay: fullyIdle=false keeps working status alive (no turn-ended)', async () => {
    const dir = tempDir('dive10855-dash-')
    const hook = join(PLUGINS, 'dashboard', 'hooks', 'stop-reply-relay.ts')
    const r = await runHook(
      hook,
      { DASHBOARD_STATE_DIR: dir },
      JSON.stringify({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: false }),
    )
    expect(r.code).toBe(0)
    expect(existsSync(join(dir, 'turn-ended'))).toBe(false)
  })

  test('dashboard/stop-reply-relay: fullyIdle=true (no transcript) stamps turn-ended', async () => {
    const dir = tempDir('dive10855-dash-')
    const hook = join(PLUGINS, 'dashboard', 'hooks', 'stop-reply-relay.ts')
    const before = Date.now()
    const r = await runHook(
      hook,
      { DASHBOARD_STATE_DIR: dir },
      JSON.stringify({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: true }),
    )
    expect(r.code).toBe(0)
    expect(Number(readFileSync(join(dir, 'turn-ended'), 'utf8').trim())).toBeGreaterThanOrEqual(before)
  })

  test('dashboard/stop-reply-relay: fatal Stop (ERROR) still stamps turn-ended even if fullyIdle=false', async () => {
    const dir = tempDir('dive10855-dash-')
    const hook = join(PLUGINS, 'dashboard', 'hooks', 'stop-reply-relay.ts')
    const r = await runHook(
      hook,
      { DASHBOARD_STATE_DIR: dir },
      JSON.stringify({ hookEventName: 'Stop', terminationReason: 'ERROR', fullyIdle: false }),
    )
    expect(r.code).toBe(0)
    expect(existsSync(join(dir, 'turn-ended'))).toBe(true)
  })
})
