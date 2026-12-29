// 5dive `mod` — capability 2: a `tool.call` DENY list driven by a data file
// (DIVE-4696).
//
// WHY THIS IS NOT MORE PROSE. Every rule in the fleet's CLAUDE.md files is re-sent on
// every turn of every seat (~1100 loads/day per that file's own header) and is enforced
// AFTER the fact — by sudoers scoping, by the pre-push PII guard, or by an audit row
// somebody reads later. A rule expressed here costs zero tokens per turn, fires BEFORE
// the tool runs, and hands the model the reason it was refused. The PR that adds a
// policy here DELETES its prose; a policy that ships without that has moved nothing.
//
// WHAT THIS FILE IS. Pure functions over a JSON document. No `$`, no I/O, no clock —
// which is what makes every policy gradeable by `bun test` with no engine, in both
// directions: the deny must fire on the bad input AND must not fire on the good one.
// `register.ts` owns the one `$.fs.read` that loads the document, the reads of the files
// `filesWanted` names (DIVE-7673), and the single call site inside the existing
// `tool.call` hook.
//
// THE DOCUMENT IS DATA, NOT CODE (a row constraint). A new policy is a new object in
// plugins/mod/policy/guard.json — ops extends the list without a plugin release, and
// `jq '.policies[].id'` is the whole reader. Nothing in this file names a policy.
//
// FAIL OPEN, LOUDLY. A document that will not parse, a regex that will not compile, a
// tool whose input is not the shape a policy expects: the policy is DROPPED and the
// call proceeds. A guard that fails closed bricks a seat on a plugin release, and this
// surface is early access. The cost of that choice is that "the guard is off" and "the
// guard allowed it" are one observable unless the failure is said out loud, so every
// drop returns a reason and `register.ts` logs it once per session.

/** The schema version of policy/guard.json. Bump only on a breaking change. */
export const POLICY_SCHEMA = 1

/** One test inside a policy. `find` is the trigger; everything else narrows it. */
export type Check = {
  id: string
  /** Which subject to run against: the write's path, or its text. Default "text". */
  on?: 'path' | 'text'
  find: string
  flags?: string
  /**
   * Capture group holding the VALUE being judged. With it, `allow_any` is consulted
   * and a permitted value is not a hit; without it, any match is a hit.
   */
  group?: number
  /** Regexes; a captured value matching any one of them is permitted. */
  allow_any?: string[]
  /**
   * DIVE-10538: a seat setting whose value lists more permitted values for this check,
   * comma- or space-separated, matched whole and case-insensitively against the captured
   * value. It widens ONE check on ONE seat: a partner's seat can name its own org without
   * that org opening for every seat on the box, and without the policy-wide `unless_env`,
   * which opens every org. Unset, empty, "0" or "false" adds nothing.
   */
  allow_env?: string
  /**
   * Context the subject must ALSO contain for this check to apply at all. This is what
   * keeps `smoke-verified` in a sentence from reading as applying the label.
   */
  require_all?: string[]
  /**
   * Flags for `require_all`'s regexes (DIVE-7673: `i`, so "OpenRouter", "openrouter" and
   * "OPENROUTER" are one name). Default none, which is what every older check compiled with.
   */
  require_flags?: string
  /**
   * DIVE-8299: context that, when the subject contains ANY of it, cancels this check. This is
   * what keeps `ssh 5dive-ci 'npx tsc -p .'` (the heavy work runs on the CI box, which is the
   * point) from reading as running it here. Flags: `require_flags`.
   */
  unless_any?: string[]
  /**
   * DIVE-11618: regexes over the DIRECTORY the matched command runs in (`git -C <dir>`, else
   * the last `cd <dir>` before it, else the call's own). When present, the check applies only
   * in a matching one: how `git reset --hard` is refused in a shared checkout and runs in a
   * seat's own worktree. A directory that cannot be read (`cd "$WT"`) matches nothing.
   */
  dirs?: string[]
  /** With `dirs`: a directory that cannot be read counts as a match instead. */
  dirs_unread?: boolean
  /** The human half of the deny, with `{match}` replaced by what was found. */
  say: string
}

/** One rule, as the file states it. */
export type Policy = {
  id: string
  rule: string
  tools: string[]
  path_keys?: string[]
  text_keys?: string[]
  /** If present, the policy applies only when the write's path matches one of these. */
  path_any?: string[]
  /** A seat setting that, when set to a non-empty value other than "0", skips it. */
  unless_env?: string
  /**
   * DIVE-8299: regexes over the HOST's name. When present, the policy applies only on a host
   * whose name matches one of them — a rule about one box's capacity (poke-two runs every seat
   * and the prod-adjacent API on 4 cores) must not refuse the same command on the CI box built
   * to run it. A host whose name could not be read matches nothing: the policy is skipped
   * (fail open, like every other unreadable input here).
   */
  hosts?: string[]
  /**
   * DIVE-7673: regexes over the text whose group 1 is a FILE the call reads its text from
   * (`5dive task need --ask-file=<path>`). That file's text is judged with the call's own,
   * so moving the words into a file does not move them past the policy. This file reads
   * nothing: `filesWanted` names the paths, the hook reads them and passes `call.files`.
   */
  file_args?: string[]
  checks: Check[]
  /** Template: `{found}` the check's `say`, `{path}` the write's path, `{rule}`. */
  deny: string
}

export type PolicyFile = { v: number; id?: string; policies: Policy[] }

/** A policy that could not be honoured, and why. Never silent — see the header. */
export type Drop = { policy: string; why: string }

export type Compiled = { policies: CompiledPolicy[]; drops: Drop[] }

type CompiledCheck = {
  id: string
  on: 'path' | 'text'
  re: RegExp
  group?: number
  allow: RegExp[]
  allowEnv?: string
  require: RegExp[]
  unless: RegExp[]
  dirs: RegExp[]
  dirsUnread: boolean
  say: string
}

type CompiledPolicy = {
  id: string
  rule: string
  tools: Set<string>
  pathKeys: string[]
  textKeys: string[]
  pathAny: RegExp[]
  unlessEnv?: string
  hostAny: RegExp[]
  fileArgs: RegExp[]
  checks: CompiledCheck[]
  deny: string
}

/** A regex source that will not compile drops its policy rather than throwing. */
function re(source: string, flags: string): RegExp {
  return new RegExp(source, flags)
}

/**
 * Turns the document into matchers, once. A policy whose regexes will not compile, or
 * that is missing a field the evaluator needs, is DROPPED with a reason; the rest of
 * the file still applies. One bad edit by ops must not switch the whole guard off
 * silently — that is the failure mode this shape exists to avoid.
 *
 * `only` (DIVE-12045) keeps ONE policy, by id, and leaves the rest of the document out:
 * a customer's server gets the rule about saved keys and none of our house rules. An id
 * the document does not hold is a drop, so a renamed policy is said out loud.
 */
export function compile(doc: unknown, only?: string): Compiled {
  const drops: Drop[] = []
  const out: CompiledPolicy[] = []
  const file = doc as PolicyFile | null
  if (file === null || typeof file !== 'object' || !Array.isArray(file.policies)) {
    return { policies: [], drops: [{ policy: '(file)', why: 'no `policies` array' }] }
  }
  if (file.v !== POLICY_SCHEMA) {
    return {
      policies: [],
      drops: [
        {
          policy: '(file)',
          why: `schema v${String(file.v)}, this build reads v${POLICY_SCHEMA}`,
        },
      ],
    }
  }
  const wanted = only === undefined ? file.policies : file.policies.filter((p) => p?.id === only)
  if (only !== undefined && wanted.length === 0) drops.push({ policy: only, why: 'not in this document' })
  for (const p of wanted) {
    const id = typeof p?.id === 'string' && p.id !== '' ? p.id : '(unnamed)'
    try {
      if (typeof p.rule !== 'string' || p.rule === '') {
        throw new Error('no `rule`: a policy names the written rule it replaces')
      }
      if (typeof p.deny !== 'string' || p.deny === '') throw new Error('no `deny` text')
      if (!Array.isArray(p.tools) || p.tools.length === 0) throw new Error('no `tools`')
      if (!Array.isArray(p.checks) || p.checks.length === 0) throw new Error('no `checks`')
      const checks: CompiledCheck[] = p.checks.map((c) => {
        if (typeof c?.id !== 'string' || c.id === '') throw new Error('a check with no `id`')
        if (typeof c.find !== 'string') throw new Error(`check ${c.id}: no \`find\``)
        if (typeof c.say !== 'string' || c.say === '') {
          throw new Error(`check ${c.id}: no \`say\` — a deny with no reason is not one`)
        }
        const on = c.on === 'path' ? 'path' : 'text'
        return {
          id: c.id,
          on,
          re: re(c.find, c.flags ?? ''),
          ...(typeof c.group === 'number' ? { group: c.group } : {}),
          allow: (c.allow_any ?? []).map((s) => re(s, '')),
          ...(typeof c.allow_env === 'string' && c.allow_env !== '' ? { allowEnv: c.allow_env } : {}),
          require: (c.require_all ?? []).map((s) => re(s, c.require_flags ?? '')),
          unless: (c.unless_any ?? []).map((s) => re(s, c.require_flags ?? '')),
          dirs: (c.dirs ?? []).map((s) => re(s, '')),
          dirsUnread: c.dirs_unread === true,
          say: c.say,
        }
      })
      out.push({
        id,
        rule: p.rule,
        tools: new Set(p.tools),
        pathKeys: p.path_keys ?? [],
        textKeys: p.text_keys ?? [],
        pathAny: (p.path_any ?? []).map((s) => re(s, '')),
        ...(typeof p.unless_env === 'string' ? { unlessEnv: p.unless_env } : {}),
        hostAny: (p.hosts ?? []).map((s) => re(s, '')),
        fileArgs: (p.file_args ?? []).map((s) => re(s, 'g')),
        checks,
        deny: p.deny,
      })
    } catch (err) {
      drops.push({ policy: id, why: String(err instanceof Error ? err.message : err) })
    }
  }
  return { policies: out, drops }
}

/** Reads a string off a tool's input object; anything else answers ''. */
function str(input: unknown, key: string): string {
  const v = (input as Record<string, unknown> | null)?.[key]
  return typeof v === 'string' ? v : ''
}

/**
 * A seat setting counts as SET only when it is a non-empty string that is not "0" and
 * not "false". An escape hatch spelled `=0` must not open the hatch — that is the
 * shape people write when they mean "off".
 */
export function envSet(env: Record<string, unknown>, key: string): boolean {
  const v = String(env[key] ?? '')
  return v !== '' && v !== '0' && v !== 'false'
}

/**
 * DIVE-10538: the values a check's `allow_env` seat setting permits, lower-cased. Same
 * "set" test as `envSet`, so `=0` permits nothing.
 */
export function envAllowList(env: Record<string, unknown>, key: string | undefined): string[] {
  if (key === undefined || !envSet(env, key)) return []
  return String(env[key])
    .split(/[\s,]+/)
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v !== '')
}

/**
 * DIVE-8299: whether a policy is in scope on this host. No `hosts` means every host; with
 * them, the host's name must match one. An unread name ('') is in no policy's scope.
 */
function onHost(p: CompiledPolicy, host: string): boolean {
  return p.hostAny.length === 0 || (host !== '' && p.hostAny.some((r) => r.test(host)))
}

type Hit = { whole: string; value: string; at: number }

/** Every match of `re` in `s`, as the whole match and the chosen group. */
function hits(c: CompiledCheck, s: string): Hit[] {
  const found: Hit[] = []
  if (c.re.global) {
    c.re.lastIndex = 0
    for (const m of s.matchAll(c.re)) {
      found.push({ whole: m[0], value: c.group === undefined ? m[0] : (m[c.group] ?? ''), at: m.index ?? 0 })
    }
    return found
  }
  const m = c.re.exec(s)
  if (m !== null) {
    found.push({ whole: m[0], value: c.group === undefined ? m[0] : (m[c.group] ?? ''), at: m.index ?? 0 })
  }
  return found
}

const DIR_ARG = `("[^"]*"|'[^']*'|[^\\s;&|)'"\`]+)`
const CD = new RegExp(`(?:^|[;&|({\\n'"\`]|\\b(?:then|do|else)\\s)\\s*(?:cd|pushd)\\s+(?:--\\s+)?${DIR_ARG}`, 'g')
const GIT_C = new RegExp(`\\bgit\\s+(?:-\\S+\\s+)*?-C\\s+${DIR_ARG}`)

/** `to` as seen from `from`, or '' when it cannot be known (a variable, `~`, `-`, no base). */
function resolveDir(from: string, to: string): string {
  const p = to.replace(/^(["'])(.*)\1$/, '$2')
  if (p === '' || /^[~-]|[$`*?]/.test(p)) return ''
  if (!p.startsWith('/') && from === '') return ''
  const out: string[] = []
  for (const part of (p.startsWith('/') ? p : `${from}/${p}`).split('/')) {
    if (part === '..') out.pop()
    else if (part !== '' && part !== '.') out.push(part)
  }
  return `/${out.join('/')}`
}

/** DIVE-11618: the directory a matched command runs in, or '' when it cannot be read. */
function dirOf(text: string, hit: Hit, cwd: string): string {
  let dir = cwd
  for (const m of text.slice(0, hit.at + 1).matchAll(CD)) dir = resolveDir(dir, m[1] ?? '')
  const c = GIT_C.exec(hit.whole)
  return c === null ? dir : resolveDir(dir, c[1] ?? '')
}

/**
 * DIVE-11618: a shell command as one line per command. A backslash before a newline continues
 * the line, so it reads as a space; without this a wrapped command walks past every pattern
 * that stops at a newline. An even run of backslashes is a literal one, and a comment does not
 * continue: joining it would hide the command under it.
 */
export function joinContinued(command: string): string {
  if (!command.includes('\\\n')) return command
  const lines = command.split('\n')
  return lines
    .map((line, i) => {
      if (i === lines.length - 1) return line
      const continues = /(?<!\\)(?:\\\\)*\\$/.test(line) && !/(?:^|\s)#/.test(line.replace(/'[^']*'|"[^"]*"/g, 'q'))
      return continues ? `${line.slice(0, -1)} ` : `${line}\n`
    })
    .join('')
}

/** A policy's text keys off one call. Only a Bash command is joined; written text is judged as is. */
function callText(p: CompiledPolicy, call: { tool: string; input: unknown }): string {
  return p.textKeys
    .map((k) => (call.tool === 'Bash' && k === 'command' ? joinContinued(str(call.input, k)) : str(call.input, k)))
    .join('\n')
}

/** The text a policy judges: its text keys, then each named file's text the hook read. */
function textOf(p: CompiledPolicy, call: { tool: string; input: unknown }, files: Readonly<Record<string, string>>): string {
  const text = callText(p, call)
  const read = filePaths(p, text)
    .map((f) => files[f])
    .filter((v): v is string => typeof v === 'string')
  return read.length === 0 ? text : [text, ...read].join('\n')
}

/** The files a policy's `file_args` name in `text`. `-` (stdin) is no file. */
function filePaths(p: CompiledPolicy, text: string): string[] {
  const out: string[] = []
  for (const r of p.fileArgs) {
    r.lastIndex = 0
    for (const m of text.matchAll(r)) {
      const f = m[1] ?? ''
      if (f !== '' && f !== '-' && !out.includes(f)) out.push(f)
    }
  }
  return out
}

/**
 * DIVE-7673: the files the hook must read before `evaluate`, for the policies that apply
 * to this call (its tool, and not opened by their seat setting). Pure: paths only.
 */
export function filesWanted(compiled: Compiled, call: { tool: string; input: unknown; host?: string }, env: Record<string, unknown>): string[] {
  const out: string[] = []
  for (const p of compiled.policies) {
    if (p.fileArgs.length === 0 || !p.tools.has(call.tool)) continue
    if (!onHost(p, call.host ?? '')) continue
    if (p.unlessEnv !== undefined && envSet(env, p.unlessEnv)) continue
    const text = callText(p, call)
    for (const f of filePaths(p, text)) if (!out.includes(f)) out.push(f)
  }
  return out
}

/** What a policy decided about one call. */
export type Verdict = { policy: string; check: string; reason: string } | null

/**
 * Runs the compiled policies against one tool call.
 *
 * Returns the FIRST deny in file order and stops — the model gets one reason, not a
 * report, and the order in the file is the order ops sees in `jq`.
 *
 * `call.host` is the host's name (DIVE-8299), read once by the hook; only a policy with
 * `hosts` consults it. `call.cwd` is the directory the call starts in (DIVE-11618); only a
 * check with `dirs` consults it.
 *
 * `env` is the seat's settings `env` block: the same place the mod's own gates live,
 * so an escape hatch is a recorded seat setting rather than a flag on a command line
 * that nothing keeps.
 */
export function evaluate(
  compiled: Compiled,
  call: { tool: string; input: unknown; files?: Readonly<Record<string, string>>; host?: string; cwd?: string },
  env: Record<string, unknown>,
): Verdict {
  for (const p of compiled.policies) {
    if (!p.tools.has(call.tool)) continue
    if (!onHost(p, call.host ?? '')) continue
    if (p.unlessEnv !== undefined && envSet(env, p.unlessEnv)) continue

    const path = p.pathKeys.map((k) => str(call.input, k)).find((v) => v !== '') ?? ''
    if (p.pathAny.length > 0 && !p.pathAny.some((r) => r.test(path))) continue
    const text = textOf(p, call, call.files ?? {})

    for (const c of p.checks) {
      const subject = c.on === 'path' ? path : text
      if (subject === '') continue
      if (!c.require.every((r) => r.test(subject))) continue
      if (c.unless.some((r) => r.test(subject))) continue
      const seatAllow = envAllowList(env, c.allowEnv)
      for (const h of hits(c, subject)) {
        if (c.allow.length > 0 && c.allow.some((r) => r.test(h.value))) continue
        if (seatAllow.includes(h.value.toLowerCase())) continue
        if (c.dirs.length > 0) {
          const dir = dirOf(subject, h, call.cwd ?? '')
          if (dir === '' ? !c.dirsUnread : !c.dirs.some((r) => r.test(dir))) continue
        }
        const found = c.say.replace('{match}', h.value)
        return {
          policy: p.id,
          check: c.id,
          reason: p.deny
            .replace('{found}', found)
            .replace('{path}', path === '' ? '(no path)' : path)
            .replace('{rule}', p.rule),
        }
      }
    }
  }
  return null
}
