// DIVE-11618: the no-undo commands the mod guard refuses, each with its near miss.
// A policy that also refuses good work is an outage with a reason attached, so every
// refused form below sits next to the nearest legitimate one.

import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compile, evaluate, joinContinued } from '../plugins/mod/hooks/guard'
import { run } from '../plugins/mod/hooks/codex-guard'

const POLICY = join(import.meta.dir, '..', 'plugins', 'mod', 'policy', 'guard.json')
const SHIPPED = compile(JSON.parse(readFileSync(POLICY, 'utf8')))
const BASE = '/home/claude/projects/5dive'
const WT = '/home/agent-dev/wt/1-x'

const verdict = (command: string, cwd = '/tmp', host = 'poke-two', env: Record<string, unknown> = {}) =>
  evaluate(SHIPPED, { tool: 'Bash', input: { command }, host, cwd }, env)?.policy ?? null

/** `cmd` as itself and through every wrapper a shell command arrives in. */
const wrapped = (cmd: string) => [
  cmd,
  `cd /tmp/x && ${cmd}`,
  `cd /tmp/x\n${cmd}`,
  `FOO=1 ${cmd}`,
  `sh -c '${cmd.replaceAll("'", '"')}'`,
  `bash -c "${cmd.replaceAll('"', "'")}"`,
  `/bin/bash -euo pipefail -c '${cmd.replaceAll("'", '"')}'`,
  `sudo -u claude bash -lc '${cmd.replaceAll("'", '"')}'`,
]
/** `cmd` split over two lines with a backslash, once at each of its spaces. */
const continued = (cmd: string) =>
  [...cmd.matchAll(/ /g)].map((m) => `${cmd.slice(0, m.index)} \\\n  ${cmd.slice((m.index ?? 0) + 1)}`)
const refused = (policy: string, cmds: string[], cwd?: string) => {
  for (const c of cmds)
    for (const w of wrapped(c)) for (const x of [w, ...continued(w)]) expect([x, verdict(x, cwd)]).toEqual([x, policy])
}
const runs = (cmds: string[], cwd?: string) => {
  for (const c of cmds) expect([c, verdict(c, cwd)]).toEqual([c, null])
}

describe('no-verify, wrapped (DIVE-11618)', () => {
  test('refused through sh -c, a newline, an env prefix and git -C', () => {
    refused('no-verify', ['git commit --no-verify -m x', 'git push --no-verify', 'git -C /tmp/r push origin b --no-verify'])
  })
  test('MUTANT: the same wrapped command without the flag, and talking about it, run', () => {
    runs(["sh -c 'git commit -m x'", 'grep -rn -- "--no-verify" docs/', 'echo "never git push --no-verify"'])
  })
})

describe('secret-file-print', () => {
  test('a line-printing read is refused', () => {
    refused('secret-file-print', [
      'grep -E "^RESEND" /etc/5dive/api.env',
      'grep -E "A|B" /etc/5dive/api.env',
      'cat /etc/5dive/connectors/x.env',
      'sudo cat "/etc/5dive/api.env"',
      'head -3 2>/dev/null /etc/5dive/api.env',
      'sed -n 3p /etc/5dive/connectors/tools',
      'grep -oE "^KEY=.*" /etc/5dive/api.env',
      'cut -d= -f2 /etc/5dive/api.env',
      'cat /var/spool/cron/atjobs/a0001',
    ])
    expect(verdict("ssh -o ConnectTimeout=5 box 'grep KEY /etc/5dive/api.env'")).toBe('secret-file-print')
    expect(verdict('ssh -o ConnectTimeout=5 box sudo cat /etc/5dive/api.env')).toBe('secret-file-print')
    expect(verdict('if grep KEY /etc/5dive/api.env; then :; fi')).toBe('secret-file-print')
  })
  test('MUTANT: the forms that cannot print a value run', () => {
    runs([
      "grep -oE '^PREFIX[A-Z_]*=' /etc/5dive/api.env",
      "grep -oE '^[^=]+=' /etc/5dive/api.env",
      "bash -c 'grep -q KEY /etc/5dive/api.env'",
      'grep -c KEY /etc/5dive/api.env',
      'sudo grep -rl KEY /etc/5dive/connectors/',
      'wc -c /etc/5dive/connectors/x',
      "V=$(grep -E '^NAME=' /etc/5dive/api.env | cut -d= -f2-)",
      'V=$(sudo cat /etc/5dive/connectors/x)',
      'set -a; source <(grep KEY /etc/5dive/api.env)',
      "sed -i 's/a/b/' /etc/5dive/api.env",
      'cat api.env.example',
      'ls -la /etc/5dive/connectors/',
      'cat README.md; ls /etc/5dive/api.env',
      '5dive task add "never cat /etc/5dive/api.env"',
    ])
  })
  test('at -c is refused unless only the payload line, a count or a test follows', () => {
    refused('secret-file-print', ['at -c 12', 'at -c 12 | tail -5', 'sudo at -c 12 | grep KEY'])
    expect(verdict('for j in 1 2; do at -c $j | head; done')).toBe('secret-file-print')
    runs([
      "at -c 12 | grep -E '^(cat <<|5dive agent send)'",
      'at -c 12 2>/dev/null | grep -q DIVE-1',
      'at -c 12 | grep -c DIVE-1',
      'atq',
      'at now + 5 minutes -f job.sh',
      'echo "look at -c flags"',
    ])
  })
  test('the Read tool on the same files is refused, a template is not', () => {
    const read = (file_path: string) => evaluate(SHIPPED, { tool: 'Read', input: { file_path } }, {})?.policy ?? null
    expect(read('/etc/5dive/api.env')).toBe('secret-file-print')
    expect(read('/etc/5dive/connectors/tools.env')).toBe('secret-file-print')
    expect(read('/srv/x/api.env.example')).toBeNull()
    expect(read('/srv/x/api.ts')).toBeNull()
  })
})

describe('force-push-main', () => {
  test('every spelling of a force push to main is refused', () => {
    refused('force-push-main', [
      'git push --force origin main',
      'git push -f origin HEAD:main',
      'git push origin main --force',
      'git push -uf origin main',
      'git push origin +main',
      'git push origin +HEAD:refs/heads/main',
      'git push --force-with-lease origin main',
      'git -C /tmp/r push -f origin master',
    ])
  })
  test("MUTANT: a seat's own branch, and a plain push to main, run", () => {
    runs([
      'git push --force-with-lease origin dive-1-x',
      "sh -c 'git push --force-with-lease origin dive-1-x'",
      'git push -f origin fix/main-menu',
      'git push -f origin main-menu',
      'git push -f origin main:dive-1-x',
      'git push origin +dive-1-x',
      'git push origin main',
      'git push --follow-tags origin main',
      'git push -f origin dive-1-x && git checkout main',
      'echo "never git push --force origin main"',
    ])
  })
  test('it is our process, so it is scoped to our box', () => {
    expect(verdict('git push -f origin main', '/tmp', 'a-customer-box')).toBeNull()
  })
})

describe('schema-approval-label', () => {
  const L = 'schema-approved-destructive'
  test('adding the label is refused, by flag and by API', () => {
    refused('schema-approval-label', [
      `gh pr edit 5 --add-label ${L}`,
      `gh pr edit 5 --add-label "a,${L}"`,
      `gh pr create --title t --label ${L}`,
      `5dive gh api -X POST repos/lodar/5dive-api/issues/5/labels -f labels[]=${L}`,
    ])
    expect(verdict(`echo '{"labels":["${L}"]}' | gh api repos/o/r/issues/5/labels --input -`)).toBe('schema-approval-label')
  })
  test('MUTANT: reading, removing or naming it runs', () => {
    runs([
      `gh pr edit 5 --remove-label ${L}`,
      `gh pr list --label ${L}`,
      `gh api repos/o/r/issues/5/labels --jq '.[]|select(.name=="${L}")'`,
      `gh api -X DELETE repos/o/r/issues/5/labels/${L}`,
      `grep -rn ${L} .github/`,
      `echo 'gh api -X POST repos/o/r/issues/5/labels -f x' >> n.md\necho '${L} is for a person' >> n.md`,
      'gh pr edit 5 --add-label smoke-override',
    ])
  })
})

describe('shared-checkout-discard', () => {
  const shared = `${BASE}/5dive-cli`
  const discards = ['git reset --hard', 'git reset -q --hard HEAD~1', 'git checkout -- .', 'git checkout HEAD -- .', 'git checkout .', 'git restore .', 'git restore -SW .']
  test('refused in a shared checkout, wherever its name comes from', () => {
    for (const c of discards) {
      expect([c, verdict(c, shared)]).toEqual([c, 'shared-checkout-discard'])
      expect(verdict(c, `${shared}/src`)).toBe('shared-checkout-discard')
      expect(verdict(`cd ${shared} && ${c}`, WT)).toBe('shared-checkout-discard')
      expect(verdict(`cd ${BASE}; cd app; ${c}`, WT)).toBe('shared-checkout-discard')
      expect(verdict(`git status\n${c}`, shared)).toBe('shared-checkout-discard')
      for (const x of continued(c)) expect([x, verdict(x, shared)]).toEqual([x, 'shared-checkout-discard'])
      for (const x of [`cd ${shared} && ${c}`, `git -C ${shared}${c.slice(3)}`].flatMap(continued)) {
        expect([x, verdict(x, WT)]).toEqual([x, 'shared-checkout-discard'])
      }
      expect(verdict(`sh -c '${c}'`, shared)).toBe('shared-checkout-discard')
      expect(verdict(`bash -c "cd ${shared} && ${c}"`, WT)).toBe('shared-checkout-discard')
      expect(verdict(c.replace('git', `git -C ${shared}`), WT)).toBe('shared-checkout-discard')
      expect(verdict(c.replace('git', 'git -C 5dive-api'), BASE)).toBe('shared-checkout-discard')
    }
  })
  test("MUTANT: the same command in a seat's own worktree runs", () => {
    for (const c of discards) {
      for (const d of [WT, `${BASE}/10003-work/plugins`, `${BASE}/5dive-cli-123`, `${BASE}/5dive-plugins/.claude/worktrees/a`]) {
        expect([c, d, verdict(c, d)]).toEqual([c, d, null])
        expect(verdict(`cd ${d} && ${c}`, shared)).toBeNull()
        expect(verdict(c.replace('git', `git -C ${d}`), shared)).toBeNull()
      }
      expect(verdict(`cd "$WT" && ${c}`, shared)).toBeNull()
    }
  })
  test('MUTANT: what keeps the files runs in a shared checkout', () => {
    runs(['git reset HEAD~1', 'git reset --soft HEAD~1', 'git restore --staged .', 'git checkout main', 'git checkout -- a.ts', 'git restore ./a.ts', 'git clean -n', 'git log --oneline .', 'echo "never git reset --hard"'], shared)
  })
  test('git clean -f: refused in a shared checkout, runs in a worktree', () => {
    for (const c of ['git clean -fd', 'git clean --force', `git -C ${shared} clean -xdf`, `sh -c 'git clean -fd'`]) {
      expect(verdict(c, shared)).toBe('destructive-outside-workdir')
    }
    expect(verdict('git clean -fd', WT)).toBeNull()
    expect(verdict(`git -C ${WT} clean -fd`, shared)).toBeNull()
    // An unreadable directory stays refused, as before this row.
    expect(verdict('cd "$X" && git clean -fd', WT)).toBe('destructive-outside-workdir')
  })
})

describe('a command split over two lines', () => {
  test('an older policy reads it too', () => {
    refused('destructive-outside-workdir', ['rm -rf /etc/5dive'])
  })
  test('MUTANT: split near misses run', () => {
    runs([
      ...continued('git push --force-with-lease origin dive-1-x'),
      ...continued('git push origin main'),
      ...continued('grep -q KEY /etc/5dive/api.env'),
      ...continued('git commit -m x'),
      'git push -f origin dive-1-x \\\n  && git checkout main',
    ])
    for (const x of continued(`git -C ${WT} reset --hard`)) expect([x, verdict(x, `${BASE}/app`)]).toEqual([x, null])
  })
  test('a comment or a literal backslash does not swallow the next command', () => {
    expect(verdict('ls # note \\\ngit push -f origin main')).toBe('force-push-main')
    expect(verdict('git commit -m "fix #12" \\\n  --no-verify')).toBe('no-verify')
    expect(verdict('# tidy up \\\ngit push -f origin main')).toBe('force-push-main')
    expect(verdict('echo x\\\\\ngit push -f origin main')).toBe('force-push-main')
    expect(joinContinued('a \\\n  b\nc')).toBe('a    b\nc')
  })
  test('the text of a Write is not joined', () => {
    const check = { id: 'c', find: 'a +b', say: 's' }
    const doc = compile({
      v: 1,
      policies: [{ id: 't', rule: 'r', deny: 'd', tools: ['Write', 'Bash'], text_keys: ['content', 'command'], checks: [check] }],
    })
    expect(doc.drops).toEqual([])
    expect(evaluate(doc, { tool: 'Write', input: { content: 'a \\\nb' } }, {})).toBeNull()
    expect(evaluate(doc, { tool: 'Bash', input: { command: 'a \\\nb' } }, {})?.policy).toBe('t')
  })
})

describe('wiring and cost', () => {
  test('a Codex call carries its directory', () => {
    const go = (tool_input: unknown, cwd: string) =>
      run(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'exec_command', tool_input, cwd }), { HOME: '/nonexistent' }, { host: 'poke-two', policy: POLICY }).code
    expect(go({ cmd: 'git reset --hard' }, `${BASE}/app`)).toBe(2)
    expect(go({ cmd: 'git reset --hard' }, WT)).toBe(0)
    expect(go({ cmd: 'git reset --hard', workdir: `${BASE}/app` }, WT)).toBe(2)
  })
  test('the Claude hook passes the session directory', () => {
    const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'mod', 'hooks', 'register.ts'), 'utf8')
    expect(src).toContain('await $.session.cwd()')
    expect(src).toContain('files, host: g.host, cwd }')
  })
  test('a long command is judged quickly', () => {
    for (const unit of ['git push -a ', 'grep "a" \'b\' ', 'sudo -u x ', '$(a (b) ', 'cat x ', 'A=1 ', 'ssh a b ', "sh -c '", 'cd a; ', '-x ', 'a \\\n', '\\']) {
      const t = process.cpuUsage() // not the clock: a busy box is not a slow check
      verdict(unit.repeat(20000 / unit.length))
      expect([unit, process.cpuUsage(t).user < 1_500_000]).toEqual([unit, true])
    }
  }, 60_000)
})
