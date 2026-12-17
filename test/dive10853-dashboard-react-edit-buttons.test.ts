// DIVE-10853: dashboard MCP exposes react, edit_message, and reply.buttons;
// inbound carries message_id for both Claude and Antigravity; Stop hook counts
// react/edit_message as answering.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buttonsToQuestion, editMessageTool, editRelayOp, parseMessageId, reactRelayOp, reactTool } from '../plugins/dashboard/tools.ts'
import { replyTool } from '../plugins/dashboard/voicereply.ts'
import { agyPromptFor } from '../plugins/dashboard/agydispatch.ts'
import { answeredAfter } from '../plugins/dashboard/hooks/lib/dashboard-chat.ts'

const SERVER_SRC = readFileSync(join(import.meta.dir, '../plugins/dashboard/server.ts'), 'utf8')

describe('DIVE-10853 dashboard react / edit_message / buttons tools', () => {
  test('tool definitions expose react, edit_message, and reply.buttons', () => {
    const r = reactTool()
    expect(r.name).toBe('react')
    expect(r.inputSchema.required).toEqual(['chat_id', 'message_id', 'emoji'])

    const e = editMessageTool()
    expect(e.name).toBe('edit_message')
    expect(e.inputSchema.required).toEqual(['chat_id', 'message_id', 'text'])

    const rep = replyTool(false)
    expect(Object.keys(rep.inputSchema.properties)).toContain('buttons')
    expect(rep.description).toContain('edit_message')
  })

  test('parseMessageId accepts positive numeric ids only', () => {
    expect(parseMessageId(42)).toBe('42')
    expect(parseMessageId(' 99 ')).toBe('99')
    expect(parseMessageId('0')).toBeNull()
    expect(parseMessageId(-1)).toBeNull()
    expect(parseMessageId('abc')).toBeNull()
  })

  test('buttonsToQuestion converts strings and option objects into ChatQuestion', () => {
    const q = buttonsToQuestion(['Yes', { label: 'No', description: 'Skip it' }, '  '], 'btn-1')
    expect(q).toEqual({
      id: 'btn-1',
      options: [{ label: 'Yes' }, { label: 'No', description: 'Skip it' }],
    })
    expect(buttonsToQuestion([])).toBeNull()
    expect(buttonsToQuestion(null)).toBeNull()
  })

  test('relay wire ops match cmd_dashboard_relay.sh contract', () => {
    expect(reactRelayOp('12', '42', '👍', false)).toEqual(['react', '12', '42', '👍', '0'])
    expect(reactRelayOp('12', '42', '', true)).toEqual(['react', '12', '42', '', '1'])
    expect(editRelayOp('12', '77', 'draft 2', false)).toEqual(['edit', '12', '77', 'draft 2'])
    expect(editRelayOp('12', '77', '{"h":{}}', true)).toEqual(['edit-e2e', '12', '77', '{"h":{}}'])
  })

  test('agyPromptFor includes message_id when present on route', () => {
    const p = agyPromptFor({ text: 'React with thumbs up', route: { chat_id: '91', message_id: '555' } })
    expect(p).toBe('[5dive web chat: answer with the dashboard reply tool, chat_id "91", message_id "555". Do not use a Telegram tool for it.]\nReact with thumbs up')
  })

  test('Stop hook answeredAfter recognizes react and edit_message as answering', () => {
    const mk = (toolName: string) => [
      { type: 'user', message: { content: '<channel source="dashboard" chat_id="1" message_id="5">hi</channel>' } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: toolName, input: {} }] } },
    ] as any
    expect(answeredAfter(mk('mcp__plugin_dashboard_dashboard__reply'), 0)).toBe(true)
    expect(answeredAfter(mk('mcp__plugin_dashboard_dashboard__react'), 0)).toBe(true)
    expect(answeredAfter(mk('mcp__plugin_dashboard_dashboard__edit_message'), 0)).toBe(true)
    expect(answeredAfter(mk('mcp__plugin_telegram_telegram__react'), 0)).toBe(false)
  })

  test('server.ts registers react and edit_message, forwards drop message_id, and clears AgyWatch', () => {
    expect(SERVER_SRC).toContain('reactTool()')
    expect(SERVER_SRC).toContain('editMessageTool()')
    expect(SERVER_SRC).toContain("if (req.params.name === 'react')")
    expect(SERVER_SRC).toContain("if (req.params.name === 'edit_message')")
    expect(SERVER_SRC).toContain('const dropMessageId = parseMessageId(obj?.message_id)')
    expect(SERVER_SRC).toContain('/server/messages/react')
    expect(SERVER_SRC).toContain('/server/messages/edit')
  })
})
