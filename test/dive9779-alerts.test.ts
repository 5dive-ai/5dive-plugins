// DIVE-9779 — /alerts: the keyboard builder and the tap handler, with the CLI
// stubbed. A tap must call `usage alerts set` with exactly the flag the button
// names, and must EDIT the tapped message, never send a new one.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  ALERTS_STRINGS, buildAlertsView, handleAlertsTap, parseAlertsList, parseAlertsTap, type AlertsView,
} from '../plugins/telegram/alerts'
import { COMMAND_REGISTRY } from '../plugins/telegram/commands'
import { standardSeatRoute } from '../plugins/telegram/seatpriv'

const TG = join(import.meta.dir, '..', 'plugins', 'telegram')

const ENV = {
  ok: true,
  data: [
    { account: 'max1', label: 'Claude (max1)', type: 'claude', seats: 10, alerts: { waiting: true, out: true, back: false }, now: { level: 'ok' } },
    { account: 'gpt', label: 'ChatGPT (gpt)', type: 'codex', seats: 1, alerts: { waiting: false, out: true, back: true }, now: { level: 'out', window: '7d', resetAt: 2_000_000_000 } },
  ],
}

const allButtons = (v: AlertsView) => v.keyboard.inline_keyboard.flat()

describe('keyboard builder', () => {
  const rows = parseAlertsList(ENV)!

  test('one block per subscription, named «label · N agents», three switches each', () => {
    const v = buildAlertsView(rows, 'en')
    expect(v.text).toContain('Claude (max1) · 10 agents')
    expect(v.text).toContain('ChatGPT (gpt) · 1 agent')
    const sw = allButtons(v).filter(b => /^la:[wob][01]/.test(b.callback_data))
    expect(sw).toHaveLength(6)
    expect(sw.map(b => b.text)).toEqual([
      '✓ When work starts waiting', '✓ When it runs out', "off When it's back",
      'off When work starts waiting', '✓ When it runs out', "✓ When it's back",
    ])
  })

  test('a button offers the OPPOSITE of its current state (idempotent on re-tap)', () => {
    const data = allButtons(buildAlertsView(rows, 'en')).map(b => b.callback_data)
    expect(data).toContain('la:w0:max1') // waiting is on → button turns it off
    expect(data).toContain('la:b1:max1') // back is off → button turns it on
    expect(data).toContain('la:w1:gpt')
  })

  test('the one plain line sits under the switches; no percentages unless Details', () => {
    const v = buildAlertsView(rows, 'en')
    expect(v.text).toContain('An agent that answers your clients goes silent when the limit runs out.')
    expect(v.text).not.toMatch(/%|\b5h\b|\b1w\b|\b7d\b/)
    expect(v.text).not.toContain('Now:')
    expect(allButtons(v).at(-1)).toEqual({ text: 'Details', callback_data: 'la:d1' })
    const d = buildAlertsView(rows, 'en', { details: true, fmtWhen: () => '3 h' })
    expect(d.text).toContain('Now: fine.')
    expect(d.text).toContain('Now: ran out.')
    expect(d.text).toContain('Back in 3 h.')
    expect(allButtons(d).at(-1)).toEqual({ text: 'Hide details', callback_data: 'la:d0' })
    // switches tapped while details are open keep them open
    expect(allButtons(d).map(b => b.callback_data)).toContain('la:w0d:max1')
  })

  test('callback_data stays within Telegram\'s 64 bytes for a long account name', () => {
    const long = parseAlertsList({ ok: true, data: [{ ...ENV.data[0], account: 'a'.repeat(80) }] })!
    for (const b of allButtons(buildAlertsView(long, 'en', { details: true }))) {
      expect(Buffer.byteLength(b.callback_data, 'utf8')).toBeLessThanOrEqual(64)
    }
    expect(parseAlertsTap('la:o1:#0')).toMatchObject({ kind: 'set', key: 'out', on: true, account: null, index: 0 })
  })

  test('empty and broken envelopes', () => {
    expect(buildAlertsView([], 'en').text).toBe(ALERTS_STRINGS.en.none)
    expect(parseAlertsList(null)).toBeNull()
    expect(parseAlertsList({ ok: false })).toBeNull()
    expect(parseAlertsTap('nudge:on')).toBeNull()
    expect(parseAlertsTap('la:x1:max1')).toBeNull()
  })
})

describe('tap handler (stubbed CLI)', () => {
  function harness(opts: { setThrows?: boolean } = {}) {
    let state = structuredClone(ENV)
    const calls = { set: [] as string[][], edits: [] as AlertsView[], answers: [] as (string | undefined)[], sends: 0 }
    return {
      calls,
      deps: {
        list: async () => structuredClone(state),
        set: async (args: string[]) => {
          calls.set.push(args)
          if (opts.setThrows) throw new Error('refused')
          const [, , , acct, flag] = args
          const m = /^--(waiting|out|back)=(on|off)$/.exec(flag!)!
          const row = state.data.find(r => r.account === acct)!
          ;(row.alerts as Record<string, boolean>)[m[1]!] = m[2] === 'on'
          return { ok: true }
        },
        edit: async (v: AlertsView) => { calls.edits.push(v) },
        answer: async (t?: string) => { calls.answers.push(t) },
      },
    }
  }

  test('a tap runs set with the right flag and EDITS the same message', async () => {
    const h = harness()
    const r = await handleAlertsTap(parseAlertsTap('la:b1:max1')!, 'en', h.deps)
    expect(r).toBe('edited')
    expect(h.calls.set).toEqual([['usage', 'alerts', 'set', 'max1', '--back=on', '--json']])
    expect(h.calls.edits).toHaveLength(1)
    expect(h.calls.sends).toBe(0)
    expect(allButtons(h.calls.edits[0]!).map(b => b.text)).toContain("✓ When it's back")
    expect(h.calls.answers[0]).toBe("Claude (max1): «When it's back» on")
  })

  test('turning one off', async () => {
    const h = harness()
    await handleAlertsTap(parseAlertsTap('la:o0:gpt')!, 'en', h.deps)
    expect(h.calls.set).toEqual([['usage', 'alerts', 'set', 'gpt', '--out=off', '--json']])
  })

  test('a long name addressed by position resolves against a fresh list', async () => {
    const h = harness()
    await handleAlertsTap(parseAlertsTap('la:w0:#1')!, 'en', h.deps)
    expect(h.calls.set[0]).toEqual(['usage', 'alerts', 'set', 'gpt', '--waiting=off', '--json'])
    const g = harness()
    expect(await handleAlertsTap(parseAlertsTap('la:w0:#9')!, 'en', g.deps)).toBe('gone')
    expect(g.calls.set).toHaveLength(0)
  })

  test('a refused set leaves the message alone and says so', async () => {
    const h = harness({ setThrows: true })
    expect(await handleAlertsTap(parseAlertsTap('la:w1:gpt')!, 'ru', h.deps)).toBe('failed')
    expect(h.calls.edits).toHaveLength(0)
    expect(h.calls.answers).toEqual([ALERTS_STRINGS.ru.saveFailed])
  })

  test('Details edits in place without calling set', async () => {
    const h = harness()
    await handleAlertsTap(parseAlertsTap('la:d1')!, 'en', h.deps)
    expect(h.calls.set).toHaveLength(0)
    expect(h.calls.edits[0]!.text).toContain('Now: fine.')
  })
})

describe('Russian locale', () => {
  const rows = parseAlertsList(ENV)!
  test('every string has a Russian twin, and the screen reads Russian', () => {
    expect(Object.keys(ALERTS_STRINGS.ru).sort()).toEqual(Object.keys(ALERTS_STRINGS.en).sort())
    const v = buildAlertsView(rows, 'ru', { details: true, fmtWhen: () => '3 ч' })
    expect(v.text).toContain('Claude (max1) · 10 агентов')
    expect(v.text).toContain('ChatGPT (gpt) · 1 агент')
    expect(v.text).toContain('Агент, который отвечает вашим клиентам, замолкает, когда лимит заканчивается.')
    expect(v.text).toContain('Вернётся через 3 ч.')
    const texts = allButtons(v).map(b => b.text)
    expect(texts).toContain('✓ Когда работа встаёт в очередь')
    expect(texts).toContain('выкл Когда лимит вернулся')
    expect(texts).toContain('Скрыть подробности')
    expect(ALERTS_STRINGS.ru.agents(3)).toBe('3 агента')
    expect(ALERTS_STRINGS.ru.agents(11)).toBe('11 агентов')
    expect(ALERTS_STRINGS.ru.agents(21)).toBe('21 агент')
  })
})

describe('wiring', () => {
  test('/alerts is a paired-5dive command, admin-only on a standard seat', () => {
    expect(COMMAND_REGISTRY.find(c => c.name === 'alerts')?.scope).toBe('paired-5dive')
    expect(standardSeatRoute('alerts')).toBe('admin')
  })
  test('server.ts routes la: taps to the handler and edits, never replies, on a tap', () => {
    const src = readFileSync(join(TG, 'server.ts'), 'utf8')
    const route = src.slice(src.indexOf("const alertsTap = data.startsWith('la:')"), src.indexOf("if (data === 'nudge:on'"))
    expect(route).toContain('handleAlertsTap(')
    expect(route).toContain('editMessageText(')
    expect(route).not.toMatch(/ctx\.reply\(|sendMessage\(/)
  })
})
