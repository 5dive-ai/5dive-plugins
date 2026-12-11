// DIVE-10354 (box report 2800) — set_group: the agent changes a group's photo,
// title and description, only on an owner's ask, only in a group, only when
// its bot may change group info. The pure rules are tested directly; the
// server wiring is pinned by source so a refactor cannot reorder a check after
// the first Telegram call.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  AskLedger, ASK_MAX_AGE_MS, NEED_ADMIN, canChangeInfo, checkOwnerAsked, isGroupType, parseGroupSetArgs,
} from '../plugins/telegram/groupset'

const TG = join(import.meta.dir, '..', 'plugins', 'telegram')
const SERVER = readFileSync(join(TG, 'server.ts'), 'utf8')
const GROUP = '-1001234567890'

describe('arguments', () => {
  test('a DM chat_id is refused', () => {
    const r = parseGroupSetArgs({ chat_id: '987654321', title: 'x', request_message_id: '5' })
    expect('error' in r && r.error).toContain('groups only')
  })
  test('nothing to change is refused', () => {
    const r = parseGroupSetArgs({ chat_id: GROUP, request_message_id: '5' })
    expect('error' in r && r.error).toContain('nothing to change')
  })
  test('the asking message is required', () => {
    const r = parseGroupSetArgs({ chat_id: GROUP, title: 'Team' })
    expect('error' in r && r.error).toContain('request_message_id')
  })
  test('title limits: empty and over 128 refused, 128 accepted', () => {
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, title: '  ', request_message_id: '5' })).toBe(true)
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, title: 'a'.repeat(129), request_message_id: '5' })).toBe(true)
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, title: 'a'.repeat(128), request_message_id: '5' })).toBe(false)
  })
  test('description: over 255 refused, empty accepted (clears it)', () => {
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, description: 'a'.repeat(256), request_message_id: '5' })).toBe(true)
    const r = parseGroupSetArgs({ chat_id: GROUP, description: '', request_message_id: '5' })
    expect('error' in r).toBe(false)
    if (!('error' in r)) expect(r.description).toBe('')
  })
  test('photo must be an absolute .jpg/.png path', () => {
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, photo_path: 'logo.png', request_message_id: '5' })).toBe(true)
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, photo_path: '/x/logo.gif', request_message_id: '5' })).toBe(true)
    expect('error' in parseGroupSetArgs({ chat_id: GROUP, photo_path: '/x/Logo.PNG', request_message_id: '5' })).toBe(false)
  })
  test('request_chat_id defaults to the group', () => {
    const r = parseGroupSetArgs({ chat_id: GROUP, title: 'Team', request_message_id: 7 })
    expect(r).toMatchObject({ chat_id: GROUP, request_chat_id: GROUP, request_message_id: '7', title: 'Team' })
  })
})

describe('owner-only', () => {
  const now = 1_000_000_000
  test('an owner message that reached the bridge passes, in the group or in a DM', () => {
    const l = new AskLedger()
    l.record(GROUP, '10', 'owner', now)
    l.record('111', '3', 'owner', now)
    expect(checkOwnerAsked(l, GROUP, '10', now + 1000)).toBeNull()
    expect(checkOwnerAsked(l, '111', '3', now + 1000)).toBeNull()
  })
  test('a guest or a group member is refused', () => {
    const l = new AskLedger()
    l.record(GROUP, '11', 'member', now)
    l.record('222', '4', 'guest', now)
    expect(checkOwnerAsked(l, GROUP, '11', now)).toContain('only your owner')
    expect(checkOwnerAsked(l, '222', '4', now)).toContain('only your owner')
  })
  test('a message id the bridge never delivered is refused (no guessing an owner id)', () => {
    const l = new AskLedger()
    l.record(GROUP, '10', 'owner', now)
    expect(checkOwnerAsked(l, GROUP, '99', now)).toContain('no record')
    expect(checkOwnerAsked(l, '-100999', '10', now)).toContain('no record')
  })
  test('an ask older than an hour is refused', () => {
    const l = new AskLedger()
    l.record(GROUP, '10', 'owner', now)
    expect(checkOwnerAsked(l, GROUP, '10', now + ASK_MAX_AGE_MS + 1)).toContain('over an hour')
  })
  test('a later record of the same message id replaces the role (no stale owner)', () => {
    const l = new AskLedger()
    l.record(GROUP, '10', 'owner', now)
    l.record(GROUP, '10', 'member', now + 1)
    expect(checkOwnerAsked(l, GROUP, '10', now + 2)).toContain('only your owner')
  })
  test('entries without a role or id are not recorded; the ledger stays bounded', () => {
    const l = new AskLedger(3)
    l.record(GROUP, undefined, 'owner', now)
    l.record(GROUP, '1', undefined, now)
    expect(l.size).toBe(0)
    for (let i = 0; i < 5; i++) l.record(GROUP, String(i), 'owner', now)
    expect(l.size).toBe(3)
    expect(l.get(GROUP, '0')).toBeUndefined()
    expect(l.get(GROUP, '4')).toBeDefined()
  })
})

describe('admin check', () => {
  test('creator, or admin with can_change_info, may change; anything else may not', () => {
    expect(canChangeInfo({ status: 'creator' })).toBe(true)
    expect(canChangeInfo({ status: 'administrator', can_change_info: true })).toBe(true)
    expect(canChangeInfo({ status: 'administrator', can_change_info: false })).toBe(false)
    expect(canChangeInfo({ status: 'member' })).toBe(false)
    expect(canChangeInfo(undefined)).toBe(false)
  })
  test('the refusal tells the owner what to switch on', () => {
    expect(NEED_ADMIN).toContain('Change group info')
  })
  test('only group and supergroup are groups', () => {
    expect(isGroupType('group')).toBe(true)
    expect(isGroupType('supergroup')).toBe(true)
    expect(isGroupType('private')).toBe(false)
    expect(isGroupType('channel')).toBe(false)
  })
})

describe('server wiring', () => {
  const fn = SERVER.slice(SERVER.indexOf('async function setGroup('), SERVER.indexOf('mcp.setRequestHandler(CallToolRequestSchema'))
  test('the tool is listed, owner-only in its description, request_message_id required', () => {
    const tool = SERVER.slice(SERVER.indexOf("name: 'set_group',"), SERVER.indexOf("name: 'set_group',") + 2000)
    expect(tool).toContain('OWNER ONLY')
    expect(tool).toContain("required: ['chat_id', 'request_message_id']")
    expect(SERVER).toContain("case 'set_group':")
  })
  test('every delivered inbound is recorded with its sender_role', () => {
    const di = SERVER.slice(SERVER.indexOf('async function deliverInbound('), SERVER.indexOf('async function deliverInbound(') + 300)
    expect(di).toContain('askLedger.record(params.meta.chat_id, params.meta.message_id, params.meta.sender_role')
  })
  test('argument, owner, group and admin checks all run before the first change call', () => {
    expect(fn.length).toBeGreaterThan(100)
    const firstChange = Math.min(fn.indexOf('setChatPhoto('), fn.indexOf('setChatTitle('), fn.indexOf('setChatDescription('))
    for (const check of ['parseGroupSetArgs(', 'checkOwnerAsked(', 'assertAllowedChat(', 'isGroupType(', 'canChangeInfo(', 'assertSendable(', 'PHOTO_MAX_BYTES']) {
      const at = fn.indexOf(check)
      expect(at).toBeGreaterThan(-1)
      expect(at).toBeLessThan(firstChange)
    }
  })
})
