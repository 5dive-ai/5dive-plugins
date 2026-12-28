// DIVE-11974: a bot the owner listed by name is heard in a group that answers
// only its owner, or only a few people. Codex's gate is pure and driven here;
// the Claude plugin's server.ts long-polls on import, so its order is read as text.
import { beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { _resetBotGuard } from '../plugins/telegram-codex/botguard.ts'
import { groupVerdict } from '../plugins/telegram-codex/groupgate.ts'

const LIST = { enabled: true, allowFrom: ['helper_bot'] }
const verdict = (botToBot: any, policy: any, extra: object = {}, key = 'Helper_Bot') =>
  groupVerdict({ allowFrom: ['111'], owners: ['111'], botToBot, ...extra } as any, policy, { id: '999', isBot: true, key }, '-1001', undefined, 'hi', () => false)

beforeEach(() => _resetBotGuard())

describe('codex group gate', () => {
  const owners = { requireMention: true, allowFrom: ['111'] }
  test('a listed bot gets through a group for its owner, by list and by the owner-only setting', () => {
    expect(verdict(LIST, owners)).toBe('deliver')
    _resetBotGuard()
    expect(verdict(LIST, { requireMention: true }, { groupsOwnerOnly: true })).toBe('deliver')
  })
  test('negative controls: not listed, switched off, an empty list, a group never approved', () => {
    expect(verdict(LIST, owners, {}, 'stranger_bot')).toBe('drop')
    expect(verdict({ ...LIST, enabled: false }, owners)).toBe('drop')
    expect(verdict({ enabled: true, allowFrom: [] }, owners)).toBe('drop')
    expect(verdict(LIST, undefined)).toBe('drop')
  })
  test('the repeat guard still holds for a listed bot', () => {
    expect(verdict(LIST, owners)).toBe('deliver')
    expect(verdict(LIST, owners)).toBe('drop')
  })
})

test('claude gate: loop guard, then approved group, then the listed bot, then the locks', () => {
  const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram', 'server.ts'), 'utf8')
  const bots = src.slice(src.indexOf('  if (from.is_bot) {'), src.indexOf('drop(DROP_REASONS.botOtherChatType)'))
  const at = ['botGuardShouldDrop(access.botToBot', 'drop(DROP_REASONS.unknownGroup)', 'botListed(access.botToBot, senderKey)', 'drop(DROP_REASONS.groupSenderNotAllowed)', 'drop(DROP_REASONS.ownerOnly)'].map(s => bots.indexOf(s))
  expect(at.every(i => i >= 0)).toBe(true)
  expect([...at].sort((a, b) => a - b)).toEqual(at)
})
