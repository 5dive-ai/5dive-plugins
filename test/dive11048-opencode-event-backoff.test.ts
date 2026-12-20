// DIVE-11048 (v0.168.0 nightly smoke, opencode-telegram arm red): the bridge pane
// held nothing but back-to-back 'telegram-opencode: subscribed to /event' lines.
// A clean end of the /event stream looped straight back to fetch with no wait,
// and the backoff reset on every connect, so a server that closed the stream at
// once spun the relay and flooded the pane past the smoke's 'polling as' scrape.
//
// server.ts boots a bot on import, so the pacing is driven through the pure
// module (eventbackoff.ts) and the wiring in server.ts is pinned from source,
// with negative controls on the pre-fix shapes.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  eventReconnectWait, eventAttemptAfter, EVENT_STABLE_MS, EVENT_MAX_WAIT_MS,
} from '../plugins/telegram-opencode/eventbackoff.ts'

const SRC = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram-opencode', 'server.ts'), 'utf8')
const relay = (() => {
  const start = SRC.indexOf('async function startEventRelay()')
  const end = SRC.indexOf('async function handleEvent(', start)
  return SRC.slice(start, end)
})()

describe('eventbackoff', () => {
  test('waits grow 1s, 2s, 4s … and cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(eventReconnectWait))
      .toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000])
    expect(eventReconnectWait(-1)).toBe(1000)
    expect(eventReconnectWait(99)).toBe(EVENT_MAX_WAIT_MS)
  })

  test('a stream that closes at once keeps backing off', () => {
    // Simulate the v0.168.0 shape: every connect opens and ends within 5ms.
    let attempt = 0
    const waits: number[] = []
    for (let i = 0; i < 8; i++) {
      attempt = eventAttemptAfter(attempt, 5)
      waits.push(eventReconnectWait(attempt++))
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000])
    // 8 reconnects take ~2 minutes, not 8 lines in a millisecond.
    expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThan(100_000)
  })

  test('a stream that never opened keeps backing off', () => {
    expect(eventAttemptAfter(4, 0)).toBe(4)
  })

  test('a healthy stream starts the backoff over', () => {
    expect(eventAttemptAfter(5, EVENT_STABLE_MS)).toBe(0)
    expect(eventAttemptAfter(5, EVENT_STABLE_MS - 1)).toBe(5)
  })
})

describe('server.ts wiring', () => {
  test('the relay is found', () => {
    expect(relay.length).toBeGreaterThan(200)
    expect(relay).toContain('subscribed to /event')
  })

  test('every end of the stream reaches the wait, not only a throw', () => {
    // The wait sits after the try/catch, so a clean EOF (reader done → break) reaches it.
    const catchAt = relay.indexOf('} catch (err) {')
    const waitAt = relay.indexOf('eventReconnectWait(attempt++)')
    const sleepAt = relay.indexOf('setTimeout(r, wait)')
    expect(catchAt).toBeGreaterThan(0)
    expect(waitAt).toBeGreaterThan(catchAt)
    expect(sleepAt).toBeGreaterThan(waitAt)
    const catchBody = relay.slice(catchAt, relay.indexOf('}', catchAt + '} catch (err) {'.length) + 1)
    expect(catchBody).not.toContain('setTimeout')
  })

  test('negative control: the backoff no longer resets on connect', () => {
    const subscribedAt = relay.indexOf('subscribed to /event')
    const before = relay.slice(relay.indexOf('const res = await fetch'), subscribedAt)
    expect(before).not.toMatch(/\battempt\s*=\s*0\b/)
    expect(relay).toContain('eventAttemptAfter(attempt,')
  })

  test('negative control: no inline zero-wait backoff left in the catch', () => {
    expect(relay).not.toContain('Math.min(30_000, 1000 * 2 ** Math.min(attempt++, 5))')
  })
})
