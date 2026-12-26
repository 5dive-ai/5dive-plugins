#!/usr/bin/env bash
# DIVE-11748 — `task deliver` does not start, on a host the mod guard's heavy
# rules name, a command the guard refuses when an agent types it. The delivery
# lands anyway and nothing reads PASS for a command that did not run.
#
# Graded with the REAL plugins/mod/policy/guard.json. The heavy commands are
# stubs that touch a marker, so this is safe on the host the rule protects.
# Needs a core with _heavy_local_refusal; on an older one only the "runs as
# before" arm applies, and it says so.
# Run: bash tests/devteam_core_harnesses.sh --core=<5dive checkout> deliver_heavy_host_unit
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/grading_tree.sh" \
  || printf 'grading tree: UNRESOLVED (tests/lib/grading_tree.sh not reachable; no tree named)\n' >&2
trap 'rc=$?; rm -rf "${TMP:-}"; echo "HARNESS-RC=$rc"' EXIT
HARNESS_HOME="$(cd "$(dirname "$0")" && pwd)"
cd "$(dirname "$0")/.." || exit 1
TMP="$(mktemp -d /tmp/deliver-heavy.XXXXXX)" || exit 1
REAL_RULES="${DEVTEAM_FIXTURES:-$HARNESS_HOME/fixtures}/../../../plugins/mod/policy/guard.json"

# shellcheck disable=SC1090
for f in header.sh lib/error_codes.sh lib/output.sh lib/validation.sh \
         lib/agent_setup.sh lib/state.sh lib/broker.sh lib/audit.sh \
         lib/registry.sh lib/disk.sh lib/verify_policy.sh lib/tasks_db.sh \
         lib/actor.sh cmd_task.sh cmd_push.sh cmd_org.sh cmd_project.sh; do
  source "src/$f"
done
STATE_DIR="$TMP"; TASKS_DIR="$TMP/tasks"; TASKS_DB="$TASKS_DIR/tasks.db"; BOX_CONFIG="$TMP/box.json"; JSON_MODE=1
export HOME="$TMP/home"; mkdir -p "$TASKS_DIR" "$HOME" "$TMP/bin"; set +e
printf '{"verify":"always"}\n' >"$BOX_CONFIG"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export FIVEDIVE_GRADE_SAMPLE_N=0
PASS=0; FAILN=0
ok_t()  { PASS=$((PASS+1));  printf 'ok   - %s\n' "$1"; }
bad_t() { FAILN=$((FAILN+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
tasks_db_init >/dev/null 2>&1
_task_default_verifier() { printf 'grader'; }
_task_require_lane() { return 0; }
_task_deliver_reach_probe() { return 0; }
_grader_spawn_request() { return 0; }
_merge_hold_seat() { printf 'lead'; }
_merge_disp_probe() { _merge_hold_resolve "$(_merge_disp_decide UNKNOWN UNKNOWN "" "${2:-}" low OPEN)" "acme/app"; }
col() { db "SELECT COALESCE($2,'') FROM tasks WHERE ident=$(sqlq "$1");"; }
add_row() { local t="$1"; shift
  cmd_task_add "$t $RANDOM" --assignee=dev --from=main --priority=high "$@" 2>/dev/null | jq -r '.data.ident // empty' 2>/dev/null; }

RAN="$TMP/ran"
for b in npm npx; do printf '#!/bin/sh\necho "%s $*" >>"%s"\n[ -f src/guard ]\n' "$b" "$RAN" >"$TMP/bin/$b"; chmod +x "$TMP/bin/$b"; done
export PATH="$TMP/bin:$PATH"
REPO="$TMP/repo"; mkdir -p "$REPO/src" "$REPO/tests"; git -C "$REPO" init -q -b main
printf '{"scripts":{"test":"x"}}\n' >"$REPO/package.json"
git -C "$REPO" add -A; git -C "$REPO" commit -qm base; git -C "$REPO" update-ref refs/remotes/origin/main HEAD
touch "$REPO/src/guard"
printf 'echo browser >>"%s"\n[ -f src/guard ]\n' "$RAN" >"$REPO/tests/browser_x_unit.sh"
printf 'echo named >>"%s"\n[ -f src/guard ]\n' "$RAN" >"$REPO/tests/x_unit.sh"
git -C "$REPO" add -A; git -C "$REPO" commit -qm head
SHA=$(git -C "$REPO" rev-parse HEAD); PR=https://github.com/acme/app/pull/7

HOST=poke-two; RULES="$REAL_RULES"; ROLL='[]'
_heavy_host() { printf '%s' "$HOST"; }
_heavy_rules_file() { printf '%s' "$RULES"; }
_gate_gh_token() { :; }
_gate_gh() { [[ "$*" == *statusCheckRollup* ]] || return 1; printf '{"headRefOid":"%s","statusCheckRollup":%s}' "$SHA" "$ROLL"; }
run_of() { printf '[{"__typename":"CheckRun","name":"unit","status":"%s","conclusion":"%s"}]' "$1" "$2"; }
GREEN=$(run_of COMPLETED SUCCESS); RED=$(run_of COMPLETED FAILURE); PENDING=$(run_of IN_PROGRESS "")
RES() { printf 'CHANGED: src/guard\nCHECKED: %s\nDELIVERED-SHA: %s\nCI: not finished\nCRITERIA: guard\n' "$1" "$SHA"; }
deliver() { : >"$RAN"; ( cd "$REPO" && cmd_task_deliver "$T" --pr="$PR" "$@" ) >"$TMP/out" 2>"$TMP/err"; rc=$?
}
ran() { [[ -s "$RAN" ]]; }
nopass() { [[ "$(col "$T" result)" != *PASS* && "$(col "$T" body)" != *PASS* ]]; }
show() { printf 'rc=%s ran=%s assignee=%s graded_by=%s cmd=%s sha=%s err=%s' "$rc" "$(tr '\n' ',' <"$RAN")" "$(col "$T" assignee)" "$(col "$T" graded_by)" "$(col "$T" verify_command)" "$(col "$T" delivered_sha)" "$(tail -c 600 "$TMP/err")"; }

[[ -r "$REAL_RULES" ]] && ok_t "the mod guard's own rules file is what this harness reads" || bad_t "no guard.json" "$REAL_RULES"

if ! declare -F _heavy_local_refusal >/dev/null 2>&1; then
  T=$(add_row "older core"); deliver --result="$(RES 'npm test 9/9')"
  (( rc == 0 )) && ran && ok_t "a core without the helper delivers as before" || bad_t "older core" "$(show)"
  echo "NOTE: this core has no _heavy_local_refusal (DIVE-11748); the remaining arms need one."
  printf 'PASS=%s FAIL=%s\n' "$PASS" "$FAILN"; (( FAILN == 0 )); exit
fi

# ── derived from the CHECKED line ───────────────────────────────────────────────
for c in 'npm test 9/9' 'bash tests/browser_x_unit.sh 4/4'; do
  T=$(add_row "derived"); deliver --result="$(RES "$c")"
  (( rc == 0 )) && ! ran && nopass && [[ "$(col "$T" assignee)" == grader && -z "$(col "$T" verify_command)" ]] \
    && grep -q 'this host does not' "$TMP/err" \
    && ok_t "derived '$c': not started, delivered to the grader, no command stored, nothing reads PASS" || bad_t "derived '$c'" "$(show)"
done
T=$(add_row "derived named"); deliver --result="$(RES 'bash tests/x_unit.sh 4/4')"
(( rc == 0 )) && grep -q named "$RAN" && [[ "$(col "$T" result)" == *PASS* ]] \
  && ok_t "derived from a named test file: runs and is graded as before" || bad_t "derived named" "$(show)"

# ── the row's own check ─────────────────────────────────────────────────────────
for c in 'npm test' 'npx next build' 'bash tests/browser_x_unit.sh'; do
  ROLL="$PENDING"; T=$(add_row "own" --review=check --verify="$c" --mutant="rm src/guard"); deliver --result="$(RES 'by hand')"
  (( rc == 0 )) && ! ran && nopass && [[ "$(col "$T" assignee)" == grader && "$(col "$T" body)" == *"CHECK NOT RUN HERE"*"pending:unit"* ]] \
    && ok_t "own check '$c', CI unfinished: not started, the grader gets the row and the CI state" || bad_t "own pending '$c'" "$(show)"
done
for ROLL in "$RED" '[]'; do
  T=$(add_row "own not green" --review=check --verify='npm test' --mutant="rm src/guard"); deliver --result="$(RES 'by hand')"
  (( rc == 0 )) && ! ran && nopass && [[ "$(col "$T" assignee)" == grader ]] \
    && ok_t "own check, CI $( [[ "$ROLL" == '[]' ]] && echo 'has no checks yet' || echo red ): to the grader, never green" || bad_t "own not green $ROLL" "$(show)"
done
ROLL="$GREEN"; T=$(add_row "own green" --review=check --verify='npm test' --mutant="rm src/guard"); deliver --result="$(RES 'by hand')"
if [[ -n "$(col "$T" delivered_sha)" ]]; then
  (( rc == 0 )) && ! ran && nopass && [[ "$(col "$T" graded_by)" == ci:heavy-check && "$(col "$T" result)" == *"was not run on this host"* ]] \
    && ok_t "own check, CI green at the delivered commit: graded by CI, and the row says the check was not run" || bad_t "own green" "$(show)"
else bad_t "own green" "no delivered_sha recorded: $(show)"; fi
SHA0=$SHA; SHA=1111111111111111111111111111111111111111
[[ "$(_task_ci_state_at "$PR" "$SHA0")" == head-moved:* && "$(_task_ci_state_at "$PR" "")" == unreadable ]] \
  && ok_t "CI of another commit, or of no named commit, is not green" || bad_t "ci state at"
SHA=$SHA0
T=$(add_row "own mutant heavy" --review=check --verify='bash tests/x_unit.sh' --mutant='rm src/guard; npm test'); ROLL="$PENDING"; deliver --result="$(RES 'by hand')"
(( rc == 0 )) && ! ran && ok_t "a heavy mutant command is not started either" || bad_t "heavy mutant" "$(show)"

# ── other hosts, unreadable rules ───────────────────────────────────────────────
HOST=customer-1; T=$(add_row "elsewhere"); deliver --result="$(RES 'npm test 9/9')"
(( rc == 0 )) && grep -q 'npm test' "$RAN" && [[ "$(col "$T" result)" == *PASS* ]] \
  && ok_t "any other host runs the suite as before" || bad_t "elsewhere" "$(show)"
HOST=poke-two; RULES="$TMP/absent.json"
devteam_box_default() { jq -r --arg k "$1" '.[$k] // empty' "${REAL_RULES%/mod/policy/guard.json}/devteam/core/box-defaults.json"; }
T=$(add_row "no rules"); deliver --result="$(RES 'npm test 9/9')"
(( rc == 0 )) && ! ran && grep -q 'could not be read' "$TMP/err" \
  && ok_t "rules unreadable on poke-two: the suite is not run, and it says so" || bad_t "no rules" "$(show)"
RULES="$REAL_RULES"

# ── a CI job's name is not a command ────────────────────────────────────────────
HOST=customer-1
for c in 'CI "npm test + tsc" green' 'tsc + npm test, green' 'the npm test job 12' 'the bun test check'; do
  T=$(add_row "job name"); deliver --result="$(RES "$c")"
  (( rc == 0 )) && ! ran && [[ -z "$(col "$T" verify_command)" ]] && ok_t "CHECKED '$c' stores no command" || bad_t "job name '$c'" "$(show)"
done
[[ "$(RES 'npm test + node --test src/x.test.ts; npm test 9/9' | _task_grade_harness_mentions | wc -l)" == 2 ]] \
  && ok_t "a command beside a job name is still read" || bad_t "command beside a job name" "$(RES 'npm test + node --test src/x.test.ts; npm test 9/9' | _task_grade_harness_mentions)"

# ── mutation: each part cut, its arm goes RED ───────────────────────────────────
HOST=poke-two
cut_fn() { local b c; b=$(declare -f "$1"); c=$(sed -E "$2" <<<"$b"); [[ "$c" != "$b" ]] || { bad_t "MUTANT $1 did not apply"; return 1; }; eval "$c"; }
O=$(declare -f _task_grade_derive_check)
if cut_fn _task_grade_derive_check 's/_task_heavy_here "\$_check" "\$repo"/false/'; then
  T=$(add_row "m1"); deliver --result="$(RES 'npm test 9/9')"
  [[ -n "$(col "$T" verify_command)" ]] || [[ "$(col "$T" body)" == *"CHECK NOT RUN"* ]] && ok_t "M1 without the derive check the suite is stored" || bad_t "M1 stayed green" "$(show)"
fi; eval "$O"
O=$(declare -f _task_deliver_command_grade)
if cut_fn _task_deliver_command_grade 's/_task_heavy_here "\$stored"/false/'; then
  T=$(add_row "m2" --review=check --verify='npm test' --mutant="rm src/guard"); deliver --result="$(RES 'by hand')"
  ran && ok_t "M2 without the stored check the suite runs" || bad_t "M2 stayed green" "$(show)"
fi; eval "$O"
O=$(declare -f _task_ci_state_at)
if cut_fn _task_ci_state_at "s/printf 'none'/printf 'green'/"; then
  ROLL='[]'; [[ "$(_task_ci_state_at "$PR" "$SHA")" == green ]] && ok_t "M3 without its 'none', a head with no checks reads green" || bad_t "M3 stayed green"
fi; eval "$O"
O=$(declare -f _task_grade_harness_mentions); HOST=customer-1
if cut_fn _task_grade_harness_mentions "s/local suite=.*/local suite='(NO(SUCH)NAME)';/"; then
  T=$(add_row "m4"); deliver --result="$(RES 'CI "npm test + tsc" green')"
  [[ -n "$(col "$T" verify_command)" ]] && ok_t "M4 without the name rule a job name is stored as a command" || bad_t "M4 stayed green" "$(show)"
fi; eval "$O"

echo; printf 'PASS=%s FAIL=%s\n' "$PASS" "$FAILN"
(( FAILN == 0 )) || exit 1
