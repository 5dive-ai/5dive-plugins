// DIVE-10587 (box report 3434): the Codex bridge clipped text by UTF-16 units,
// so a cut inside an emoji left a lone high surrogate. JSON.stringify writes it
// as a `\udXXX` escape and jq refuses the whole state.json. Every clip now
// backs off a split character, and the state write makes every string
// well-formed, so the file always parses under jq.
import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  NOTE_MAX_CHARS, clipEllipsis, clipUnits, noteStatus, progressStatus, recoveryTranscript, wellFormed, wellFormedJson,
} from '../plugins/telegram-codex/dispatcher-core.ts'

const EMOJI = '\u{1F600}' // two UTF-16 units
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const dir = mkdtempSync(join(tmpdir(), 'dive10587-'))

/** An emoji whose first unit sits at index `at`, so a cut at `at + 1` splits it. */
const straddle = (at: number) => `${'a'.repeat(at)}${EMOJI}${'b'.repeat(40)}`

function jq(path: string): { status: number | null; out: string; err: string } {
  const r = spawnSync('jq', ['-c', '.', path], { encoding: 'utf8' })
  if (r.error) throw r.error // jq is required: a missing jq must fail, never skip
  return { status: r.status, out: r.stdout, err: r.stderr }
}

function writeState(name: string, value: unknown): string {
  const path = join(dir, name)
  writeFileSync(path, `${wellFormedJson(value)}\n`)
  return path
}

describe('DIVE-10587 clips never split a character', () => {
  test('clipUnits backs off a trailing high surrogate, keeps a whole emoji', () => {
    expect(clipUnits(straddle(9), 10)).toBe('a'.repeat(9))
    expect(clipUnits(straddle(9), 11)).toBe(`${'a'.repeat(9)}${EMOJI}`)
    expect(clipUnits('short', 10)).toBe('short')
    expect(clipEllipsis(straddle(9), 11)).toBe(`${'a'.repeat(9)}…`)
  })

  // Each site at its own limit, with the emoji straddling the cut.
  const sites: Array<[string, () => string]> = [
    ['progressStatus command (60)', () => progressStatus({ type: 'commandExecution', command: straddle(58) })!],
    ['progressStatus webSearch (40)', () => progressStatus({ type: 'webSearch', query: straddle(38) })!],
    ['progressStatus mcpToolCall (40)', () => progressStatus({ type: 'mcpToolCall', server: straddle(38), tool: 'x' })!],
    ['noteStatus (280)', () => noteStatus(straddle(NOTE_MAX_CHARS - 2))],
    ['recoveryTranscript line (600)', () => recoveryTranscript([{ ts: 't', dir: 'in', user: 'u', text: straddle(598) }], 'now')],
  ]
  for (const [name, make] of sites) {
    test(`${name}: no lone surrogate, state parses under jq`, () => {
      const text = make()
      expect(LONE.test(text)).toBe(false)
      const path = writeState(`${name.replace(/\W+/g, '-')}.json`, { lastTurnError: { detail: text } })
      const r = jq(path)
      expect(r.err).toBe('')
      expect(r.status).toBe(0)
      expect(JSON.parse(readFileSync(path, 'utf8')).lastTurnError.detail).toBe(text)
    })
  }
})

describe('DIVE-10587 the state write is always well-formed', () => {
  test('a raw cut at the split point still writes a file jq reads', () => {
    const broken = straddle(9).slice(0, 10) // ends in a lone high surrogate
    expect(LONE.test(broken)).toBe(true)
    const path = writeState('raw-cut.json', { recent: [{ preview: broken }], [`k${broken}`]: 1 })
    const r = jq(path)
    expect(r.err).toBe('')
    expect(r.status).toBe(0)
    const back = JSON.parse(readFileSync(path, 'utf8'))
    expect(back.recent[0].preview).toBe(`${'a'.repeat(9)}�`)
    expect(Object.keys(back)).toContain(`k${'a'.repeat(9)}�`)
  })

  test('whole emoji and ordinary text round-trip unchanged', () => {
    const value = { a: `hi ${EMOJI} ✓ ok`, n: 3, list: ['x', null, true], nested: { b: `${EMOJI}${EMOJI}` } }
    const path = writeState('roundtrip.json', value)
    expect(jq(path).status).toBe(0)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(value)
    expect(wellFormed(value.a)).toBe(value.a)
  })

  test('a state.json already holding a lone-surrogate escape loads and is saved clean', () => {
    const path = join(dir, 'already-broken.json')
    writeFileSync(path, '{"threadId":"t1","lastTurnError":{"detail":"aaa\\ud83d"}}\n')
    expect(jq(path).status).not.toBe(0) // the box-report state: jq refuses it
    const loaded = JSON.parse(readFileSync(path, 'utf8')) // the bridge's own read keeps working
    expect(loaded.threadId).toBe('t1')
    writeFileSync(path, `${wellFormedJson(loaded)}\n`) // the next save
    expect(jq(path).status).toBe(0)
    expect(JSON.parse(readFileSync(path, 'utf8')).lastTurnError.detail).toBe('aaa�')
  })

  test('the dispatcher writes its state through wellFormedJson', () => {
    const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram-codex', 'dispatcher.ts'), 'utf8')
    const atomic = src.slice(src.indexOf('function atomicJson'), src.indexOf('function stateStore'))
    expect(atomic).toContain('wellFormedJson(value)')
    expect(atomic).not.toContain('JSON.stringify(value)')
  })
})
