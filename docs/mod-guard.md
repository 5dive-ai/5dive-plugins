# The tool-call guard: rules that cost nothing per turn

*DIVE-4696. Capability 2 of `mod@5dive-plugins`. Written against Claude Code 2.1.278.*

## What problem this is the shape of

Every rule in the fleet's `CLAUDE.md` files is re-sent on every turn of every seat — that file's
own header puts it at ~1100 loads a day — and none of them is enforced by being read. The rules
that matter are caught *afterwards*: by sudoers scoping, by the pre-push PII guard, by a reviewer,
or by an audit row somebody reads later. So a rule is paid for continuously and collected
occasionally.

A `tool.call` hook inverts both halves. The policy costs zero tokens per turn, it fires **before**
the tool runs, and the reason goes to the model, which is the only reader who can still act on it.

The bargain this plugin makes is therefore not "add a guard". It is: **a policy lands here and its
prose leaves `CLAUDE.md` in the same change.** A policy that ships without that has added a rail
and moved nothing.

## Where the rules live

`plugins/mod/policy/guard.json` — data, not code. Nothing in `hooks/guard.ts` names a policy, a
path, a tool or a rule; the evaluator only knows the schema. Ops adds or retires a policy by
editing the document, with no plugin release and no TypeScript:

```bash
jq -r '.policies[] | "\(.id)\t\(.rule)"' plugins/mod/policy/guard.json
```

## A policy

```json
{
  "id": "no-verify",
  "rule": "The pre-push PII guard catches these; do not --no-verify past it (5dive/CLAUDE.md)",
  "tools": ["Bash"],
  "text_keys": ["command"],
  "unless_env": "FIVEDIVE_MOD_GUARD_ALLOW_NO_VERIFY",
  "checks": [{ "id": "git-no-verify", "find": "…", "say": "a git commit or push with --no-verify" }],
  "deny": "{found} skips … [{rule}]"
}
```

| field | meaning |
| --- | --- |
| `id` | how the deny is attributed, in the sink line and in a bug report. |
| `rule` | **the written rule this policy replaces.** A policy without one is dropped at load: a deny that states no rule is a preference with a veto. |
| `tools` | the tool names it applies to. A tool not listed is never inspected. |
| `path_keys` / `text_keys` | which keys of the tool's input hold the path and the text. This is what keeps the evaluator tool-agnostic. |
| `path_any` | optional. The policy applies only when the path matches one of these — how `pii-fixture` distinguishes a fixture from product code that legitimately holds a real address. |
| `unless_env` | optional. A seat setting that switches the policy off, so an escape hatch is a recorded setting and not a flag on one command line. `0`, `false` and empty do **not** open it. |
| `checks[].find` / `flags` / `group` | the trigger, and which capture group holds the value being judged. |
| `checks[].allow_any` | values that are permitted. With `group`, this is what makes `1234567890` and `@example.com` pass and everything else fail. |
| `checks[].require_all` | context the subject must also contain. This is what keeps *quoting* `smoke-verified` in a sentence from reading as *applying* the label. |
| `checks[].require_flags` | optional regex flags for `require_all` (`i` for a case-blind name). Default none. |
| `hosts` | optional. Regexes over the host's name (read once from `/etc/hostname`). The policy applies only on a matching host — how `heavy-local` refuses on poke-two and never on 5dive-ci, where CI runs the same commands. A name that will not read matches nothing: the policy is skipped. |
| `checks[].unless_any` | optional. Context that cancels the check when the subject holds any of it (flags: `require_flags`). How `npx tsc -p .` sent over `ssh` to 5dive-ci is not read as running it here. |
| `checks[].dirs` | optional. Regexes over the directory the matched command runs in: `git -C <dir>`, else the last `cd <dir>` before it, else the call's own. The check applies only in a matching one. A directory that cannot be read (`cd "$WT"`) matches nothing, unless `dirs_unread: true`. |
| `file_args` | optional. Regexes whose group 1 is a file the call reads its text from (`--ask-file=<path>`). The hook reads it (64 KB cap) and the policy judges that text with the call's own; a file that does not read is judged absent. |
| `deny` | the reason handed to the model. `{found}`, `{path}` and `{rule}` are substituted. |

The first policy in **file order** that matches answers, and evaluation stops: the model gets one
reason, not a report.

## The policies that shipped with it

| id | refuses | escape |
| --- | --- | --- |
| `pii-fixture` | a real Telegram id, email or routable IP written into a test or fixture path | change the value, or `FIVEDIVE_MOD_GUARD_ALLOW_FIXTURE_ID` |
| `no-verify` | `git commit`/`git push --no-verify`, also inside `sh -c '…'`, on a later line, and with `git -C <dir>` | `FIVEDIVE_MOD_GUARD_ALLOW_NO_VERIFY` |
| `smoke-attestation` | applying the `smoke-verified` label | `FIVEDIVE_MOD_GUARD_SMOKE_RECEIPT=<sha>` |
| `runtime-store` | a direct write into `/var/lib/5dive`, `/var/log/5dive`, `/etc/5dive` or `tasks.db` | `FIVEDIVE_MOD_GUARD_ALLOW_RUNTIME_WRITE` |
| `destructive-outside-workdir` | `rm -r` of a host path or a seat's dotfiles; `git clean -f` in a shared checkout or in a directory it cannot read (a worktree it can read runs, DIVE-11618) | `FIVEDIVE_MOD_GUARD_ALLOW_DESTRUCTIVE` |
| `secret-file-print` | a grep/cat/head/tail/sed/awk/cut… that prints lines of `api.env`, `/etc/5dive/connectors/` or a queued `at` job, the Read tool on one, and `at -c N`. Names only (`grep -oE '^X[A-Z_]*='`), `grep -q`/`-c`/`-l`, `wc -c`, `sed -i` and a captured `$(…)` run | `FIVEDIVE_MOD_GUARD_ALLOW_SECRET_PRINT` |
| `force-push-main` | **poke-two only.** `git push` with `--force`, `-f`, `--force-with-lease` or `+ref` to main or master of any repo. A seat's own branch runs | `FIVEDIVE_MOD_GUARD_ALLOW_FORCE_PUSH_MAIN` |
| `schema-approval-label` | adding `schema-approved-destructive` with `gh pr edit`/`create` or the labels API; reading or removing it runs | `FIVEDIVE_MOD_GUARD_SCHEMA_LABEL_APPROVED` |
| `shared-checkout-discard` | `git reset --hard`, `git checkout -- .`, `git restore .` in one of the shared repos under `/home/claude/projects/5dive/`, by name; a worktree under that same folder runs | `FIVEDIVE_MOD_GUARD_ALLOW_DESTRUCTIVE` |
| `external-reply` | `gh pr/issue comment|review`, `gh issue create` (from any login, 5dive-bot included) and `gh pr create` under the seat's own login, `--repo <owner we do not own>`. `5dive gh --as=bot pr create` runs: lodar's standing yes of 2026-11-26 covers a free-list entry PR from 5dive-bot (DIVE-9350) | `FIVEDIVE_MOD_GUARD_EXTERNAL_REPLY_APPROVED` |
| `openrouter-key-mint` | creating or raising an OpenRouter key over the keys API (POST/PATCH) | `FIVEDIVE_MOD_GUARD_ALLOW_OPENROUTER_MINT` |
| `heavy-local` | **poke-two only** (`hosts`). A whole-project typecheck (`tsc` with no file, or `-p`/`--build`; `npm/bun run typecheck`), `next build`/`next dev` (bare, or `npm run build|dev` naming a Next app checkout), or a test runner with no test file after it (`npm test`, `bun test`, `node --test`, a `**` glob). `node --test <file>`, `bun test <file>`, `npm test -- <file>`, `tsc --noEmit <file>` and anything over `ssh` run | `FIVEDIVE_MOD_GUARD_ALLOW_HEAVY_LOCAL` |
| `heavy-local-chrome` | **poke-two only.** Starting Chrome/Chromium/headless_shell directly, or running a 5dive-browser harness (`tests/browser_*.sh`, one at a time or in a `for` loop), which starts Chrome through `bin/browser`. `--version`, `which`, `killall`, reading a harness, `browser_mirror.sh check`, `ci-browser` and anything over `ssh` run | `FIVEDIVE_MOD_GUARD_ALLOW_HEAVY_LOCAL` |
| `heavy-local-install` | **poke-two only.** A full dependency install (`npm ci`, bare `npm install`/`npm i`, `bun install`, `pnpm install`, `yarn install`) on a command line that names a Next app (the frontend or agent-profile checkout, an `fe-*` worktree, `cd app`, `--prefix app`). Installing one package, another repo's install, and anything over `ssh` run | `FIVEDIVE_MOD_GUARD_ALLOW_HEAVY_LOCAL` |
| `openrouter-spend-ask` | a `5dive task need`/`task add` whose text (or `--ask-file`/`--body-file`) asks to fund or raise OpenRouter; one that only names OpenRouter runs | `FIVEDIVE_MOD_GUARD_ALLOW_OPENROUTER_MINT` |

### Which of these fit a customer's box

The test is whether the act damages the box whoever asked. `secret-file-print` passes it, with
`runtime-store` and `rm-rf-absolute`. `force-push-main`, `schema-approval-label` and
`shared-checkout-discard` are how WE work: the first is scoped to poke-two by `hosts`, the other two
name a label and folders that exist only here.

**A customer's server gets `secret-file-print` and nothing else** (DIVE-12045), through
`plugins/mod/key-guard/`: a plain PreToolUse command hook, the same file for Claude and Codex. It
judges with this document and this evaluator, limited to that one policy, so a change to the policy
here reaches customers with their next nightly update. It does not install the mod, needs no
function-hooks flag, and any failure lets the call run. The CLI wires it (`agent _wire_key_guard`);
a box that seats the whole guard (`mod-seat=on`) does not get it twice. The rule matches how a
command is written: `cd` into the folder first and a bare file name is not seen.

## Turning it on

Since DIVE-4720 the guard's own flag is ON by default; what remains are the two gates that decide
whether the MODULE runs at all, and both are still required:

- `mod@5dive-plugins` in the seat's `enabledPlugins`. **This is the one that is not satisfied
  anywhere.** As of 2026-09-21 no seat on this host lists it and no code path adds it:
  `5dive-cli`'s `src/lib/agent_setup.sh` builds `enabledPlugins` from the seat's *channels*
  (`telegram`, `dashboard`, `buzz`) only. Until that changes, everything below is theory.
- `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1` in the seat's environment, or the module never loads.
  Measured 2026-09-21: without it a `tool.call` policy cannot fire and the mod writes no sink,
  so an acceptance run that forgets it reports a clean "not denied" that looks like a passing
  guard. The absent sink is the tell.

`FIVEDIVE_MOD_GUARD` itself: absent means ON; `0`, `off`, `false` or `no` opts the seat out, and
opted out means the `tool.call` hook is byte-for-byte the observe-only telemetry hook DIVE-4692
shipped. `FIVEDIVE_MOD_GUARD_POLICY` points at a different document; absent, it is the plugin's
own `policy/guard.json`.

Seat it the way `sec-default` is seated — first in the seat's plugin list, which `prependPlugins`
orders — so the deny is reached before a later plugin can rewrite the call out from under it.

## Two properties worth arguing about

**It fails OPEN.** A document that will not parse, a regex that will not compile, a tool input that
is not the shape a policy expects: the call proceeds. This surface is early access and a guard that
failed closed would take a seat out on a Claude Code upgrade. The cost of that choice is that "the
guard is off" and "the guard allowed it" are one observable — so every failure is said out loud,
once per session, in the debug log, and a partial load names the policies that were dropped and
states that those rules are not enforced.

**It never rewrites a call.** A call is refused whole or it runs untouched. There is no third
answer in v1, and adding one would mean a plugin could change what a seat did without the seat's
transcript showing it.

## Adding a policy

1. Write it in `policy/guard.json`, with the `rule` it replaces.
2. Add **two** arms to `test/mod-guard.test.ts`: the bad input is refused, **and** the nearest good
   input is not. A guard sits on the path of every tool call on the seat, so a policy that also
   refuses good work is not a stricter guard — it is an outage with a reason attached.
3. Delete or shorten the prose in `CLAUDE.md`, and put the byte count on the row.
4. Check the sink afterwards. A `decision: "deny"` line carries `policy` and `check`, so "this
   policy fires 40× a day on good work" is a measurement rather than an argument — see
   `docs/mod-telemetry-contract.md`.

## On a Codex seat (DIVE-9646)

Codex has no function hooks, so the same rules run as a Codex **command** hook:
`hooks/codex-guard.ts`, declared in the plugin's manifest as
`fivedive.codex_hooks: [{event: "PreToolUse", command: "hooks/codex-guard.ts"}]` and written into
the seat's `~/.codex/config.toml` by `5dive-agent-start`. Same `guard.ts`, same `policy/guard.json`.
What differs:

- **Tool shapes.** A Codex shell call (`exec_command`, `shell`, `local_shell`, `unified_exec`,
  `Bash`) is judged as Bash `{command}`; `apply_patch` as one Write per file, whose content is the
  lines the patch ADDS (a removed line is not judged); Codex "code mode", where every call rides
  one `exec` tool carrying a JS script, as the commands and patches that script names.
- **Settings are the hook's environment.** A Codex seat has no settings.json `env` block, so
  `FIVEDIVE_MOD_GUARD`, `FIVEDIVE_MOD_GUARD_POLICY` and each policy's `unless_env` are read from
  the Codex process's environment.
- **A deny** is exit 2 with the policy's reason on stderr, the refusal Codex 0.153.3 honours.
- **Drops and load failures** go to `~/.5dive/mod-guard-codex.log`, a line only when it differs
  from the last one (one process per call, so there is no session to say it "once" in).
- **No telemetry on Codex.** Measured 2026-11-30: nothing in the 5dive CLI reads the
  `.5dive/mod-telemetry` sink (2 Claude seats write one), and a Codex seat's busy/idle and usage
  signal already comes from the dispatcher's `health.json`, which the CLI reads. A Codex
  producer would write a file no reader opens, so it is not built. A denied call is therefore
  not recorded in a sink on Codex; the log above has load failures only.

## Known residuals

These are recorded rather than fixed, because each one is ops-fixable in `policy/guard.json`
without a plugin release, and because a policy that is quietly widened is harder to reason about
than one whose edges are written down.

- **`pii-fixture/ip` reads MOST version strings correctly now, and one shape is still undecidable.**
  TAKEN in DIVE-4720, when the guard went on by default and the false positive stopped being a
  note and became a refusal of legitimate writes. The match now requires **valid octets** and
  will not begin or end inside a longer dotted-numeric run, so `2.1.278.0`, `v2.1.27.0`,
  `1.2.3.4.5` and `2.1.27.0-rc1` are ignored while `95.216.4.19` and `8.8.8.8` still deny.
  **What is left is genuinely undecidable by regex**: a four-part version whose every part is a
  valid octet and which carries no `v` and no fifth part — `10.1.2.3` is both a private address
  and a plausible version, and no amount of pattern is going to separate them. That case is what
  `FIVEDIVE_MOD_GUARD_ALLOW_FIXTURE_ID` is for: one seat setting, recorded, for the one write.
- **`heavy-local` reads the command line, not the working directory.** `npm run build` typed
  inside the frontend checkout, with no path naming it, runs; so does 5dive-api's `npm run build`
  (which is `tsc`). A runner flag whose value holds a letter (`bun test -t name`,
  `--reporter junit`) reads as a test file. And a separator inside a quoted string
  (`-m "x; npm test"`) reads as a command. Each is a widening of the regex in `policy/guard.json`.
- **`heavy-local-install` reads the command line too, and the hook has no working directory.** A
  bare `npm ci` typed in a scratch dir that a lockfile was copied into by an EARLIER command
  names no Next app on its own line and runs. `heavy-local-chrome` cannot see a Chrome started
  through a variable (`"$REAL_CHROME"`), through playwright/puppeteer from a script, or by a
  harness that is not named `tests/browser_*.sh`; nor a `--checked=` command the 5dive CLI
  re-runs itself. The backstop for all of these is poke-two's root-cron RAM reaper (DIVE-8804).
- **The no-undo policies read the command line (DIVE-11618).** `git push --force` with no branch named
  is not refused, because the branch is not on the line. Nor is a command built from variables, run by
  a script file, or a secrets file read by a program (`python3 -c`), after a `cd` into its folder, or
  echoed from a capture (`echo "$(cat …)"`), or one naming a shared checkout by `--git-dir` or
  `--work-tree`. A command split over lines with a trailing backslash is read as one line, except when
  the split falls inside a word. A shared repo cloned after this list was written is not in it: add its
  name to the `dirs` of `shared-checkout-discard` and `git-clean-outside`.
- **`external-reply` only sees an explicit `--repo`/`-R`.** `gh pr comment 4` run from inside a
  foreign checkout carries no owner on the command line, so nothing is refused.
  It also cannot tell a list PR from any other PR: every `5dive gh --as=bot pr create` on a foreign
  repo runs, so keeping the bot to list entries is the maker's discipline. A chained command with
  a bot PR and a plain `gh pr create` is refused whole, since the check cannot pair a `--repo` with
  its `gh`.
- **`pii-fixture` judges the path by NAME** (`test/`, `spec/`, `fixture`, `*.test.*`). A fixture
  living anywhere else is not covered.
- **A seat cannot tell "guarded" from "guard broken" except from the sink.** That is the price of
  failing open, stated above; the debug line and the sink are the only two places it shows.
