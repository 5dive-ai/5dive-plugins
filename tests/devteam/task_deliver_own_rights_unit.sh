#!/usr/bin/env bash
# DIVE-11187 — whose rights a delivery's grading commands run with, and whose
# commands it will run at all.
#
#   PART 1  every command of the computed table (suite, control, mutant, the
#           check on the mutated tree) goes through the CLI's own-rights helper.
#   PART 2  a check or a mutant another standard seat stored is refused before
#           anything is written, and runs once the maker passes it back.
#
# On a CLI without the helper the plugin keeps its old behaviour, so this
# harness reports SKIP there. No root, no network.
# Run: bash tests/task_deliver_own_rights_unit.sh
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/grading_tree.sh" \
  || printf 'grading tree: UNRESOLVED (tests/lib/grading_tree.sh not reachable; no tree named)\n' >&2
TMP="$(mktemp -d /tmp/deliver-own-rights.XXXXXX)"
trap 'rc=$?; rm -rf "${TMP:?}"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.."
SRC=src

# shellcheck disable=SC1090
for f in header.sh lib/error_codes.sh lib/output.sh lib/validation.sh \
         lib/agent_setup.sh lib/state.sh lib/broker.sh lib/audit.sh \
         lib/registry.sh lib/disk.sh lib/verify_policy.sh lib/tasks_db.sh \
         lib/actor.sh cmd_task.sh cmd_push.sh cmd_org.sh cmd_project.sh; do
  source "$SRC/$f"
done
if ! declare -F _own_rights_run >/dev/null || ! declare -F _task_stored_check_runner >/dev/null; then
  echo "SKIP: this CLI has no own-rights helper"; exit 0
fi

STATE_DIR="$TMP"; TASKS_DIR="$STATE_DIR/tasks"; TASKS_DB="$TASKS_DIR/tasks.db"
BOX_CONFIG="$TMP/box.json"; JSON_MODE=1
mkdir -p "$TASKS_DIR"; set +e
printf '{"verify":"always"}\n' > "$BOX_CONFIG"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com
export GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export FIVEDIVE_GRADE_SAMPLE_N=0

PASS=0; FAILN=0
ok_t()  { PASS=$((PASS+1));  printf 'ok   - %s\n' "$1"; }
bad_t() { FAILN=$((FAILN+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
eq_t()  { [[ "$2" == "$3" ]] && ok_t "$1" || bad_t "$1" "want [$3] got [$2]"; }

tasks_db_init >/dev/null 2>&1
_task_default_verifier() { printf 'grader'; }
_task_require_lane()      { return 0; }
_task_deliver_reach_probe() { return 0; }
_grader_spawn_request() { return 0; }
# The seats: dev (this shell) and peer are standard, lead is an admin.
task_actor() { printf 'dev'; }
_gate_is_root() { return 1; }
agent_tier() { [[ "$1" == lead ]] && printf admin || printf standard; }
# The helper, recording each command it was handed.
RAN="$TMP/ran"; : > "$RAN"
_own_rights_run() { printf '%s\n' "${*: -1}" >> "$RAN"; "$@"; }

col() { db "SELECT COALESCE($2,'') FROM tasks WHERE ident=$(sqlq "$1");"; }
mkrepo() {
  local d="$TMP/$1"; mkdir -p "$d/src" "$d/tests"; git -C "$d" init -q 2>/dev/null
  printf 'echo hello\n' > "$d/src/foo.sh"
  git -C "$d" add -A >/dev/null; git -C "$d" commit -qm base
  git -C "$d" update-ref refs/remotes/origin/main "$(git -C "$d" rev-parse HEAD)"
  printf 'echo hello\nGUARDTOKEN\n' > "$d/src/foo.sh"
  printf 'if grep -q GUARDTOKEN src/foo.sh; then echo "ok   - A1 guard"; else echo "FAIL - A1 guard"; exit 1; fi\n' > "$d/tests/h.sh"
  git -C "$d" add -A >/dev/null; git -C "$d" commit -qm guard; printf '%s' "$d"
}
CHK='bash tests/h.sh'; MUT='sed -i s/GUARDTOKEN/xxx/ src/foo.sh'
R=$(mkrepo repo); SHA=$(git -C "$R" rev-parse HEAD)
PR=https://github.com/acme/widget/pull/9
RES="$(printf 'CHANGED: src/foo.sh\nCHECKED: %s — 1 arm\nDELIVERED-SHA: %s\nCI: green\nCRITERIA: the guard is present\n' "$CHK" "$SHA")"

row() {  # <author> [mutant] -> ident of a command-graded row that author filed
  local id n=$((RANDOM + 1000))
  local m="--no-mutant=fixture: no control on this row"; [[ -z "${2:-}" ]] || m="--mutant=$2"
  cmd_task_add "row $n" --assignee=dev --from=main --priority=high --review=check \
    --verify="$CHK" "$m" >"$TMP/add" 2>"$TMP/add.err"
  id=$(jq -r '.data.ident // empty' "$TMP/add" 2>/dev/null)
  [[ -n "$id" ]] || { echo "HARNESS BROKEN: no row was filed: $(cat "$TMP/add" "$TMP/add.err")" >&2; kill "$$"; }
  db "UPDATE tasks SET verify_command_by=$(sqlq "$1"), derived_actor=$(sqlq "$1") WHERE ident=$(sqlq "$id");"
  printf '%s' "$id"
}
deliver() { local i="$1"; shift; : > "$RAN"
  ( cd "$R" && cmd_task_deliver "$i" --pr="$PR" --result="$RES" "$@" ) >"$TMP/out" 2>&1; }
ran() { wc -l < "$RAN" | tr -d ' '; }

echo "== PART 1: the computed table's commands use the helper =="
: > "$RAN"
( cd "$R" && _task_grade_table X-1 "$CHK" "$MUT" "" ) >/dev/null 2>&1
eq_t "suite, control, mutant, check on the mutated tree: four commands, all through it" \
  "$(paste -sd'|' "$RAN")" "$CHK|$CHK|$MUT|$CHK"

echo "== PART 2: whose stored commands a delivery runs =="
I=$(row dev "$MUT")
deliver "$I"; rc=$?
eq_t "my own stored check: delivered" "$rc" "0"
[[ "$(ran)" -ge 4 ]] && ok_t "...and it ran" || bad_t "...and it ran" "$(ran) runs: $(tail -3 "$TMP/out")"

I=$(row lead "$MUT"); deliver "$I"; rc=$?
eq_t "an admin seat's stored check: delivered" "$rc" "0"

I=$(row peer); deliver "$I"; rc=$?
[[ "$rc" != 0 ]] && ok_t "another standard seat's stored check: refused" || bad_t "another standard seat's stored check: refused" "rc 0"
eq_t "...nothing ran" "$(ran)" "0"
grep -q -- '--verify=' "$TMP/out" && ok_t "...and the refusal says how to go on" || bad_t "...and the refusal says how to go on" "$(cat "$TMP/out")"
deliver "$I" --verify="$CHK"; rc=$?
eq_t "...passed back by the maker, it is delivered" "$rc" "0"
eq_t "...and is the maker's check from then on" "$(col "$I" verify_command_by)" "dev"

I=$(row peer "$MUT"); deliver "$I" --verify="$CHK"; rc=$?
[[ "$rc" != 0 ]] && ok_t "the check passed back but not the stored mutant: refused" || bad_t "the check passed back but not the stored mutant: refused" "rc 0"
eq_t "...nothing ran" "$(ran)" "0"
eq_t "...and the row still names its author" "$(col "$I" verify_command_by)" "peer"
deliver "$I" --verify="$CHK" --mutant="$MUT"; rc=$?
eq_t "...both passed back: delivered" "$rc" "0"

I=$(row lead); deliver "$I" --mutant="$MUT"
eq_t "a mutant added at delivery makes the maker the author" "$(col "$I" verify_command_by)" "dev"

echo
echo "PASS=$PASS FAIL=$FAILN"
(( FAILN == 0 ))
