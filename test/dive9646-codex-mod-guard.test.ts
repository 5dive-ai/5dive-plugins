// DIVE-9646 — the mod guard on a Codex seat (plugins/mod/hooks/codex-guard.ts).
//
// The rules are the SHIPPED policy/guard.json, unchanged; what this file grades is the
// Codex half: that a Codex call (shell, apply_patch, code-mode `exec`) reaches the
// policies in the shape they are written against, that a deny leaves the process the
// way Codex honours (exit 2, reason on stderr), and that everything else fails open.
//
// Fixture values that a policy would refuse are built by concatenation, so this file
// is not itself a test fixture holding a real identifier.

import { describe, test, expect } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compile, evaluate } from '../plugins/mod/hooks/guard'
import { asGuardCalls, patchCalls, run, scriptCommands, verdictFor } from '../plugins/mod/hooks/codex-guard'

const ROOT = join(import.meta.dir, '..', 'plugins', 'mod')
const POLICY = join(ROOT, 'policy', 'guard.json')
const DOC = JSON.parse(readFileSync(POLICY, 'utf8'))
const SHIPPED = compile(DOC)
const TMP = mkdtempSync(join(tmpdir(), 'dive9646-mod-'))
const LOG = join(TMP, 'guard.log')

const NO_VERIFY = 'git push origin hp --' + 'no-verify'
const REAL_MAIL = 'someone' + '@' + 'gmail.com'

/** A Codex PreToolUse payload, the fields 0.153.3 sends. */
function payload(tool_name: string, tool_input: unknown): string {
  return JSON.stringify({
    hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 'call_1',
    transcript_path: null, turn_id: 't1', cwd: '/tmp', session_id: 's1', model: 'gpt-5', permission_mode: 'bypassPermissions',
  })
}
const go = (raw: string, env: Record<string, string> = {}) => run(raw, { HOME: TMP, ...env }, { host: 'ci-box', log: LOG })

describe('a Codex shell call', () => {
  test('a call a shipped policy refuses is blocked: exit 2 and the policy\'s reason', () => {
    const r = go(payload('exec_command', { cmd: NO_VERIFY }))
    expect(r.code).toBe(2)
    expect(r.err).toContain('pre-push PII guard')
  })
  test('the same call without the flag runs', () => {
    expect(go(payload('exec_command', { cmd: 'git push origin hp' }))).toEqual({ code: 0, err: '' })
  })
  test('every Codex shell name and the argv form are read as Bash', () => {
    for (const t of ['Bash', 'shell', 'local_shell', 'unified_exec']) expect(go(payload(t, { command: NO_VERIFY })).code).toBe(2)
    expect(go(payload('shell', { command: ['git', 'push', '--' + 'no-verify'] })).code).toBe(2)
  })
  test('the seat\'s escape hatch is read from the environment', () => {
    expect(go(payload('exec_command', { cmd: NO_VERIFY }), { FIVEDIVE_MOD_GUARD_ALLOW_NO_VERIFY: '1' }).code).toBe(0)
    expect(go(payload('exec_command', { cmd: NO_VERIFY }), { FIVEDIVE_MOD_GUARD: '0' }).code).toBe(0)
    // `=0` is how people write "off" for a hatch: it must not open it (guard.ts envSet).
    expect(go(payload('exec_command', { cmd: NO_VERIFY }), { FIVEDIVE_MOD_GUARD_ALLOW_NO_VERIFY: '0' }).code).toBe(2)
  })
})

describe('Codex code mode: one `exec` tool carrying a JS script', () => {
  test('a command inside the script is judged', () => {
    const script = `text(await tools.exec_command({cmd:${JSON.stringify(NO_VERIFY)}}))`
    expect(scriptCommands(script)).toEqual([NO_VERIFY])
    expect(go(payload('exec', script)).code).toBe(2)
    expect(go(payload('exec', { input: script })).code).toBe(2)
  })
  test('a harmless script runs', () => {
    expect(go(payload('exec', 'text(await tools.exec_command({cmd:"ls -la"}))')).code).toBe(0)
  })
  test('a patch inside the script is judged as the file it writes', () => {
    const patch = `*** Begin Patch\n*** Add File: test/fixture.ts\n+const from = "${REAL_MAIL}"\n*** End Patch`
    const script = `text(await tools.apply_patch(${JSON.stringify(patch)}))`
    const r = go(payload('exec', script))
    expect(r.code).toBe(2)
    expect(r.err).toContain('test fixture')
  })
})

describe('apply_patch', () => {
  const patch = (body: string) => `*** Begin Patch\n*** Update File: test/fixture.ts\n@@\n-const from = "a@example.com"\n${body}\n*** End Patch`
  test('the lines a patch ADDS are the content judged', () => {
    expect(patchCalls(patch(`+const from = "${REAL_MAIL}"`))).toEqual([
      { tool: 'Write', input: { file_path: 'test/fixture.ts', content: `const from = "${REAL_MAIL}"` } },
    ])
    expect(go(payload('apply_patch', { input: patch(`+const from = "${REAL_MAIL}"`) })).code).toBe(2)
    expect(go(payload('apply_patch', patch(`+const from = "${REAL_MAIL}"`))).code).toBe(2)
  })
  test('a removed line is not judged: deleting a real address from a fixture runs', () => {
    const p = `*** Begin Patch\n*** Update File: test/fixture.ts\n@@\n-const from = "${REAL_MAIL}"\n+const from = "a@example.com"\n*** End Patch`
    expect(go(payload('apply_patch', { input: p })).code).toBe(0)
  })
  test('a patch into the runtime store is judged by its path', () => {
    const p = '*** Begin Patch\n*** Delete File: /var/lib/5dive/tasks.db\n*** End Patch'
    expect(go(payload('apply_patch', { input: p })).code).toBe(2)
  })
})

describe('fail open', () => {
  test('malformed input runs, and says so in the seat log', () => {
    expect(go('{not json')).toEqual({ code: 0, err: '' })
    expect(readFileSync(LOG, 'utf8')).toContain('evaluation failed, call allowed')
  })
  test('empty input, another event, an unknown tool: all run', () => {
    expect(go('').code).toBe(0)
    expect(go(JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: NO_VERIFY } })).code).toBe(0)
    expect(go(payload('mcp__telegram__reply', { text: NO_VERIFY })).code).toBe(0)
  })
  test('an unreadable policy document runs the call and logs it once', () => {
    const env = { FIVEDIVE_MOD_GUARD_POLICY: join(TMP, 'missing.json') }
    expect(go(payload('exec_command', { cmd: NO_VERIFY }), env).code).toBe(0)
    go(payload('exec_command', { cmd: NO_VERIFY }), env)
    expect(readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('missing.json')).length).toBe(1)
  })
})

describe('controls: the deny arm can fail', () => {
  test('with the no-verify policy taken out of the document, the same call runs', () => {
    const doc = { ...DOC, policies: DOC.policies.filter((p: { id: string }) => p.id !== 'no-verify') }
    const f = join(TMP, 'no-no-verify.json')
    writeFileSync(f, JSON.stringify(doc))
    expect(go(payload('exec_command', { cmd: NO_VERIFY }), { FIVEDIVE_MOD_GUARD_POLICY: f }).code).toBe(0)
  })
  test('without the Codex reading, the raw call reaches no policy (the mapping is load-bearing)', () => {
    expect(evaluate(SHIPPED, { tool: 'exec_command', input: { cmd: NO_VERIFY } }, {})).toBeNull()
    expect(verdictFor(SHIPPED, 'exec_command', { cmd: NO_VERIFY }, {}, 'ci-box')?.policy).toBe('no-verify')
    expect(asGuardCalls('exec_command', { cmd: NO_VERIFY })).toEqual([{ tool: 'Bash', input: { command: NO_VERIFY } }])
  })
})

describe('the hook as Codex runs it', () => {
  test('a refused call exits 2 with the reason on stderr; an allowed one exits 0 silent', () => {
    const script = join(ROOT, 'hooks', 'codex-guard.ts')
    const env = { ...process.env, HOME: TMP }
    const bad = Bun.spawnSync(['bun', script], { stdin: Buffer.from(payload('exec_command', { cmd: NO_VERIFY })), env })
    expect(bad.exitCode).toBe(2)
    expect(bad.stderr.toString()).toContain('pre-push PII guard')
    const ok = Bun.spawnSync(['bun', script], { stdin: Buffer.from(payload('exec_command', { cmd: 'ls' })), env })
    expect(ok.exitCode).toBe(0)
    expect(ok.stderr.toString()).toBe('')
  })
  test('the manifest wires it as a Codex PreToolUse hook', () => {
    const m = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'))
    expect(m.fivedive.codex_hooks).toEqual([{ event: 'PreToolUse', command: 'hooks/codex-guard.ts', timeout: 10 }])
  })
})
