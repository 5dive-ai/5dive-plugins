// DIVE-10516: the app chat pings the owner's phone on every outbound message,
// so the dashboard plugin carries the Telegram plugin's three-kinds rule plus
// "a task another agent filed reports on the task, not in this chat" — on the
// default (Claude Code) branch AND the Antigravity branch. Grok and the
// chat-only visitor agent keep their own short contracts.
import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { OWNER_CHAT_RULE } from '../plugins/dashboard/ownerchatrule'

const PLUGINS = join(import.meta.dir, '..', 'plugins')
const SRC = readFileSync(join(PLUGINS, 'dashboard', 'server.ts'), 'utf8')
const TG = readFileSync(join(PLUGINS, 'telegram', 'server.ts'), 'utf8')

// The instructions ternary: CHAT_ONLY ? … : GROK ? [ … ] : AGY ? [ … ] : [ … ].join('\n'),
function branches() {
  const start = SRC.indexOf('instructions: CHAT_ONLY_AGENT ?')
  expect(start).toBeGreaterThan(-1)
  const end = SRC.indexOf("].join('\\n'),\n  },\n)", start)
  expect(end).toBeGreaterThan(start)
  const block = SRC.slice(start, end)
  const grokAt = block.indexOf(': GROK ? [')
  const agyAt = block.indexOf("].join('\\n') : AGY ? [")
  const defAt = block.indexOf("].join('\\n') : [", agyAt + 1)
  expect(grokAt).toBeGreaterThan(-1)
  expect(agyAt).toBeGreaterThan(grokAt)
  expect(defAt).toBeGreaterThan(agyAt)
  return { grok: block.slice(grokAt, agyAt), agy: block.slice(agyAt, defAt), def: block.slice(defAt) }
}

describe('the owner-chat rule', () => {
  test('says the three kinds, where progress goes, and that a task turn reports on its task', () => {
    expect(OWNER_CHAT_RULE).toContain('Send three kinds of message and no others: finished, blocked on them (money, secrets, brand, anything irreversible), or your own mistake; progress and half-findings go where you track work, not this chat.')
    expect(OWNER_CHAT_RULE).toContain("pings the owner's phone")
    expect(OWNER_CHAT_RULE).toContain('A turn working a task that another agent filed reports on that task (its result, or a gate), never in this chat.')
    expect(OWNER_CHAT_RULE).toContain("Write here only to answer the owner's own message, or when you are blocked on the owner.")
  })

  test('is the Telegram plugin rule, word for word up to the surface noun', () => {
    expect(TG).toContain('Send three kinds of message and no others: finished, blocked on them (money, secrets, brand, anything irreversible), or your own mistake; progress and half-findings go where you track work, not the message.')
  })

  test('is in the default branch and the Antigravity branch, not in Grok', () => {
    const b = branches()
    expect(b.def).toContain('OWNER_CHAT_RULE,')
    expect(b.agy).toContain('OWNER_CHAT_RULE,')
    expect(b.grok).not.toContain('OWNER_CHAT_RULE')
    expect(SRC).toContain("import { OWNER_CHAT_RULE } from './ownerchatrule.ts'")
  })
})
