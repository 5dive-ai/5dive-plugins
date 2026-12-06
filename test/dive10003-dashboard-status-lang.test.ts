// DIVE-10003 (DIVE-9861 gap 3): the live step under a reply in the app chat
// follows the chat's language; an English chat is unchanged.
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { statusInLang } from '../plugins/dashboard/statuslang.ts'
import { labelFor } from '../plugins/dashboard/hooks/lib/status-label.ts'

const P = 'mcp__plugin_dashboard_dashboard__'

describe('statusInLang', () => {
  test('an English chat keeps the step as the hook wrote it (negative control)', () => {
    expect(statusInLang('Note the pending archive login in the queue', 'Running a command', 'en')).toBe('Note the pending archive login in the queue')
    expect(statusInLang('Reading files', undefined, 'en')).toBe('Reading files')
  })
  test("a Russian chat never shows the model's English description: the tool's phrase, in Russian", () => {
    // lodar's chill-gorge shot (DIVE-9861): this exact line under a Russian reply.
    expect(statusInLang('Note the pending archive login in the queue', 'Running a command', 'ru')).toBe('Выполняю команду')
    expect(statusInLang('Check the archive', 'Working with a helper', 'ru')).toBe('Работаю с помощником')
  })
  test('every fixed phrase the hook can write has a Russian one', () => {
    const tools = ['Read', 'Edit', 'Grep', 'WebFetch', 'WebSearch', 'TodoWrite', 'AskUserQuestion', 'Skill', 'Bash', 'Agent', 'mcp__x__y', 'Whatever']
    for (const t of tools) {
      const phrase = labelFor(t, {}, P)!
      const ru = statusInLang(phrase, phrase, 'ru')!
      expect(ru).not.toBe(phrase)
      expect(/[А-я]/.test(ru)).toBe(true)
    }
  })
  test('a step the agent already wrote in Russian is shown as written', () => {
    expect(statusInLang('Ищу запись 1910 года', 'Running a command', 'ru')).toBe('Ищу запись 1910 года')
  })
  test('an English step with no generic phrase still never shows in English', () => {
    expect(statusInLang('Something new', null, 'ru')).toBe('Работаю')
    expect(statusInLang('', null, 'ru')).toBe(null)
  })
})

describe('status-label hook', () => {
  test('writes the tool phrase beside the description, and nothing extra when they are the same', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'd10003-'))
    const run = async (payload: unknown) => {
      const p = Bun.spawn(['bun', join(import.meta.dir, '../plugins/dashboard/hooks/status-label.ts')], {
        stdin: new Blob([JSON.stringify(payload)]),
        env: { ...process.env, DASHBOARD_STATE_DIR: dir },
      })
      await p.exited
      return JSON.parse(readFileSync(join(dir, 'status-label.json'), 'utf8'))
    }
    const a = await run({ tool_name: 'Bash', tool_input: { description: 'Note the pending archive login' } })
    expect(a.label).toBe('Note the pending archive login')
    expect(a.generic).toBe('Running a command')
    const b = await run({ tool_name: 'Read', tool_input: { file_path: '/x' } })
    expect(b.label).toBe('Reading files')
    expect(b.generic).toBeUndefined()
  })
})
