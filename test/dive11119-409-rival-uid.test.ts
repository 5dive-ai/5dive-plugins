// DIVE-11119: a 409 named every Telegram bridge on the box as a "local rival" for
// this bot's token. Each seat runs its own bridge on its own bot under its own uid,
// so another seat's bridge is not a rival. teal-fox: seat C read seat D's healthy
// bridge as the poller and asked for it to be killed; the real second poller was
// off the box and went unnamed.
//
// These arms drive every bridge copy of pollguard.ts with a fake /proc (cmdline,
// stat, status with a Uid line). Red on the pre-fix tree: there `localPollerCandidates`
// does not exist and the other-uid bridge is reported as a rival.
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const COPIES = ['telegram', 'telegram-codex', 'telegram-grok', 'telegram-agy', 'telegram-opencode', 'telegram-pi']
const CONFLICT = { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request; make sure that only one bot instance is running' }

const SELF_PID = 500
const SELF_UID = 1001 // seat C
const OTHER_UID = 1002 // seat D

const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'pg11119-')); cleanups.push(() => rmSync(d, { recursive: true, force: true })); return d }

function fakeProc() {
  const root = tmp()
  const mk = (pid: number, argv: string[], ppid: number, uid: number | null) => {
    const d = join(root, String(pid))
    mkdirSync(d)
    writeFileSync(join(d, 'cmdline'), argv.join('\0') + '\0')
    writeFileSync(join(d, 'stat'), `${pid} (bun) S ${ppid} 1 1 0`)
    if (uid !== null) writeFileSync(join(d, 'status'), `Name:\tbun\nState:\tS (sleeping)\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\nGid:\t${uid}\t${uid}\t${uid}\t${uid}\n`)
  }
  mk(SELF_PID, ['bun', '/usr/local/lib/5dive/telegram/server.ts'], 1, SELF_UID) // this bridge
  return { root, mk }
}

for (const copy of COPIES) {
  describe(`${copy}/pollguard.ts: a 409 names only same-uid pollers as rivals`, () => {
    const load = () => import(join(ROOT, 'plugins', copy, 'pollguard.ts'))

    test('another seat\'s bridge (other uid) is listed apart as "token not checked", never as a rival', async () => {
      const m = await load()
      const { root, mk } = fakeProc()
      mk(601, ['bun', '/usr/local/lib/5dive/telegram-agy/server.ts'], 600, OTHER_UID) // seat D's own bridge, the teal-fox case
      expect(typeof m.localPollerCandidates).toBe('function') // red pre-fix: absent
      const got = m.localPollerCandidates(SELF_PID, root, SELF_UID)
      expect(got.rivals).toEqual([])
      expect(got.others).toEqual([`pid 601 (ppid 600): bun /usr/local/lib/5dive/telegram-agy/server.ts [uid ${OTHER_UID}]`])
      // the plain list keeps its meaning: rivals only
      expect(m.localRivalPollers(SELF_PID, root, SELF_UID)).toEqual([]) // red pre-fix: it named pid 601
    })

    test('negative control: a duplicate bridge under the SAME seat uid is still a rival', async () => {
      const m = await load()
      const { root, mk } = fakeProc()
      mk(502, ['bun', '/usr/local/lib/5dive/telegram/server.ts'], 1, SELF_UID)
      mk(601, ['bun', '/usr/local/lib/5dive/telegram-agy/server.ts'], 600, OTHER_UID)
      const got = m.localPollerCandidates(SELF_PID, root, SELF_UID)
      expect(got.rivals).toEqual(['pid 502 (ppid 1): bun /usr/local/lib/5dive/telegram/server.ts'])
      expect(got.others).toHaveLength(1)
      expect(m.localRivalPollers(SELF_PID, root, SELF_UID)).toEqual(['pid 502 (ppid 1): bun /usr/local/lib/5dive/telegram/server.ts'])
    })

    test('a candidate whose uid cannot be read is not called a rival', async () => {
      const m = await load()
      const { root, mk } = fakeProc()
      mk(700, ['bun', '/x/telegram-grok/server.ts'], 1, null)
      const got = m.localPollerCandidates(SELF_PID, root, SELF_UID)
      expect(got.rivals).toEqual([])
      expect(got.others).toEqual(['pid 700 (ppid 1): bun /x/telegram-grok/server.ts [uid ?]'])
    })

    test('the 409 log and bot.conflict: no same-uid poller -> "in use somewhere else", other seats listed apart', async () => {
      const m = await load()
      const { root, mk } = fakeProc()
      mk(601, ['bun', '/usr/local/lib/5dive/telegram-agy/server.ts'], 600, OTHER_UID)
      const dir = tmp()
      const lines: string[] = []
      const guard = m.createPollGuard({
        lastPollFile: join(dir, 'bot.lastpoll'),
        log: (l: string) => lines.push(l),
        rivals: () => m.localPollerCandidates(SELF_PID, root, SELF_UID),
      })
      await guard(() => Promise.resolve(CONFLICT), 'getUpdates', { timeout: 30 })
      expect(lines[1]).toBe(
        'getUpdates 409: no other poller under this seat, so the token is in use somewhere else; '
        + `other Telegram bridges on this box (token not checked, another seat's own bot): pid 601 (ppid 600): bun /usr/local/lib/5dive/telegram-agy/server.ts [uid ${OTHER_UID}]`)
      expect(lines.join('\n')).not.toContain('other local pollers')
      const rec = JSON.parse(readFileSync(join(dir, 'bot.conflict'), 'utf8'))
      expect(rec.local_rivals).toEqual([])
      expect(rec.other_bridges_token_not_checked).toEqual([`pid 601 (ppid 600): bun /usr/local/lib/5dive/telegram-agy/server.ts [uid ${OTHER_UID}]`])
    })

    test('the 409 log names a same-uid duplicate as the rival, with other seats apart', async () => {
      const m = await load()
      const { root, mk } = fakeProc()
      mk(502, ['bun', '/usr/local/lib/5dive/telegram/server.ts'], 1, SELF_UID)
      mk(601, ['bun', '/usr/local/lib/5dive/telegram-agy/server.ts'], 600, OTHER_UID)
      const dir = tmp()
      const lines: string[] = []
      const guard = m.createPollGuard({
        lastPollFile: join(dir, 'bot.lastpoll'),
        log: (l: string) => lines.push(l),
        rivals: () => m.localPollerCandidates(SELF_PID, root, SELF_UID),
      })
      await guard(() => Promise.resolve(CONFLICT), 'getUpdates', { timeout: 30 })
      expect(lines[1]).toMatch(/^getUpdates 409: other local pollers under this seat: pid 502 \(ppid 1\): bun \/usr\/local\/lib\/5dive\/telegram\/server\.ts; other Telegram bridges on this box \(token not checked/)
      const rec = JSON.parse(readFileSync(join(dir, 'bot.conflict'), 'utf8'))
      expect(rec.local_rivals).toEqual(['pid 502 (ppid 1): bun /usr/local/lib/5dive/telegram/server.ts'])
    })

    test('nothing else on the box keeps the original line', async () => {
      const m = await load()
      const { root } = fakeProc()
      const lines: string[] = []
      const guard = m.createPollGuard({ lastPollFile: join(tmp(), 'lp'), log: (l: string) => lines.push(l), rivals: () => m.localPollerCandidates(SELF_PID, root, SELF_UID) })
      await guard(() => Promise.resolve(CONFLICT), 'getUpdates', { timeout: 30 })
      expect(lines[1]).toBe('getUpdates 409: no other poller on this box, so the token is in use somewhere else')
    })
  })
}

test('the default scan reads the real uid of this process', async () => {
  const m = await import(join(ROOT, 'plugins/telegram/pollguard.ts'))
  expect(m.procUid(process.pid)).toBe(process.getuid!())
})
