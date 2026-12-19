#!/usr/bin/env bash
# DIVE-10982 — the merge tick STAMPS the moment a graded row left to a seat goes
# green, so the core heartbeat can wake that seat on the next tick.
#
# THE ROW THIS REPRODUCES, measured 2026-12-19: DIVE-10940 (lodar/5dive-frontend
# #1773) was CI-graded (graded_by=ci:small) at 07:06:54Z with merge_owner=ops and
# the hold 'merge once required checks are green at the graded sha'. It changes
# a page, so the tick could never merge it itself (skip:user-facing-surface-
# unseen). Its last check went green at 07:38:55Z; nothing recorded that, ops
# was not woken, and it merged at 08:23:47Z after a forced wake.
#
# WHAT THIS GRADES. The real `_merge_tick_sweep` and `_merge_tick_seat_ready`
# out of plugins/devteam/core/task/delivery.sh, on a throwaway tasks.db, over a
# stubbed `_gate_gh` (merge_tick_unit.sh's stub). The arms walk the row through
# the states it really passed through: checks pending (no stamp), checks green
# (one stamp, one log line), green again (same stamp, no second line), head moved
# (stamp gone), green at the graded head again (a NEW stamp). When the core this
# runs against carries DIVE-10982's half, arm E1 also reads the stamp the way
# the heartbeat does and finds the merge owner owed an early wake.
#
# RED ON THE PRE-FIX TREE: S1, T2, T3, T5 and L1 fail on plugins main before
# DIVE-10982 (no stamp is ever written and no [merge-tick] line reaches the log).
#
# Run: bash tests/devteam_core_harnesses.sh --core=<5dive checkout> merge_tick_ready_stamp_unit
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/grading_tree.sh" \
  || printf 'grading tree: UNRESOLVED (tests/lib/grading_tree.sh not reachable; no tree named)\n' >&2
trap 'rc=$?; rm -rf "${TMP:-}"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.." || exit 1
SRC=src
TMP="$(mktemp -d /tmp/merge-tick-ready.XXXXXX)"

# shellcheck disable=SC1090
for f in header.sh lib/gh_config.sh lib/error_codes.sh lib/output.sh lib/validation.sh \
         lib/agent_setup.sh lib/state.sh lib/audit.sh lib/registry.sh \
         lib/tasks_db.sh lib/actor.sh cmd_task.sh cmd_org.sh cmd_agent.sh \
         cmd_heartbeat.sh; do
  # shellcheck source=/dev/null
  source "$SRC/$f"
done
mkdir -p "$TMP/bin" "$TMP/home"; export PATH="$TMP/bin:$PATH" HOME="$TMP/home"
# shellcheck source=/dev/null
. tests/lib/isolate_read_tokens.sh
isolate_read_tokens "$TMP/bin" || exit 1

STATE_DIR="$TMP"; TASKS_DIR="$STATE_DIR/tasks"; TASKS_DB="$TASKS_DIR/tasks.db"
AUDIT_LOG="$TMP/audit.log"; JSON_MODE=1
mkdir -p "$TASKS_DIR"
export FIVEDIVE_PROD_TASKS_DB="$TASKS_DB"
set +e
tasks_db_init

PASS=0; FAIL=0
ok_t()  { PASS=$((PASS+1)); printf 'ok   - %s\n' "$1"; }
bad_t() { FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }

SHA=19438f177abd1e50df601f7525066389a2b48ce4
MOVED=1111111111111111111111111111111111111111
US=$'\x1f'
GREEN='[{"name":"npm test + tsc","bucket":"pass"},{"name":"preview","bucket":"pass"}]'
PENDING='[{"name":"npm test + tsc","bucket":"pending"},{"name":"preview","bucket":"pass"}]'

# --- S: the pure predicate -------------------------------------------------------
sr() { _merge_tick_seat_ready "$@" && printf 1 || printf 0; }
[[ "$(sr skip:user-facing-surface-unseen MERGEABLE CLEAN "$SHA" "$SHA" OPEN 0 "" 0)" == 1 ]] \
  && ok_t "S1 a page left for a seat's look, green and CLEAN at the graded sha, is ready for the seat" || bad_t S1 ""
[[ "$(sr skip:user-facing-surface-unseen MERGEABLE BLOCKED "$SHA" "$SHA" OPEN 0 "" 1)" == 0 ]] \
  && ok_t "S2 ...not while a required check is still running" || bad_t S2 ""
[[ "$(sr skip:user-facing-surface-unseen MERGEABLE CLEAN "$MOVED" "$SHA" OPEN 0 "" 0)" == 0 ]] \
  && ok_t "S3 ...not when the head moved past the graded sha" || bad_t S3 ""
[[ "$(sr skip:user-facing-surface-unseen MERGEABLE CLEAN "$SHA" "$SHA" OPEN 1 "" 0)" == 0 ]] \
  && ok_t "S4 ...not with a person's gate open" || bad_t S4 ""
[[ "$(sr skip:user-facing-surface-unseen UNKNOWN UNKNOWN "$SHA" "$SHA" OPEN 0 "" 0)" == 0 ]] \
  && ok_t "S5 ...not while GitHub is still computing mergeability (an unknown is not green)" || bad_t S5 ""
[[ "$(sr skip:required-checks-pending MERGEABLE CLEAN "$SHA" "$SHA" OPEN 0 "" 0)" == 0 ]] \
  && ok_t "S6 a skip a seat cannot settle (waiting on checks) is never ready for the seat" || bad_t S6 ""
[[ "$(sr merge MERGEABLE CLEAN "$SHA" "$SHA" OPEN 0 "" 0)" == 0 ]] \
  && ok_t "S7 a row the tick merges itself needs no seat" || bad_t S7 ""
[[ "$(sr merge-refused MERGEABLE CLEAN "$SHA" "$SHA" OPEN 0 "" 0)" == 1 ]] \
  && ok_t "S8 a merge the machine account was refused is the seat's, and is ready" || bad_t S8 ""

# --- T: the sweep, over DIVE-10940's real sequence -------------------------------
VIEWS="$TMP/views"; mkdir -p "$VIEWS"
HB_LOG="$TMP/hb.log"; : >"$HB_LOG"
# The real _hb_log writes to STDERR (the cron sends that to the log file), so the
# stub does too and every pass below sends its stderr to the log, as the cron does.
_hb_log() { printf '%s\n' "$*" >&2; }
audit_log() { return 0; }
cmd_send() { return 0; }
_task_agent_channel() { return 1; }
_merge_tick_is_root() { return 0; }
_merge_bot_token() { printf 'bot-token'; }
_merge_do_at_github() { printf 'UNEXPECTED MERGE\n' >>"$TMP/merges"; return 0; }
_gate_gh() {   # <tok> <secs> pr view|checks <url> ...
  local n="${5##*/}"
  case "$4" in
    view)   cat "$VIEWS/$n.view" 2>/dev/null ;;
    checks) cat "$VIEWS/$n.checks" 2>/dev/null ;;
  esac
}
fixture() {   # <n> <head> <checks-json>
  printf '%s%s%s%s%s%shttps://github.com/lodar/5dive-frontend/pull/%s%sOPEN%s%s%s%s' \
    MERGEABLE "$US" "$([[ "$3" == "$GREEN" ]] && printf CLEAN || printf BLOCKED)" "$US" "$2" "$US" "$1" "$US" "$US" \
    "fix(home): the line under the headline" "$US" $'src/app/layout.tsx\nsrc/app/_sections/home-content.ts' >"$VIEWS/$1.view"
  printf '%s' "$3" >"$VIEWS/$1.checks"
}
# The row exactly as task deliver's CI-graded write leaves it.
db "INSERT INTO tasks (ident, title, priority, assignee, created_by, kind, status, maker_agent,
                       graded_by, graded_verdict, graded_at, graded_verdict_at, handoff_delivered_at,
                       delivery_ref, delivered_sha, merge_owner, merge_hold_reason, result)
    VALUES ('DIVE-10940', 'homepage line', 'high', 'ops', 'marketing', 'standard', 'todo', 'ops',
            'ci:small', 'pass', datetime('now','-40 minutes'), datetime('now','-40 minutes'), datetime('now','-41 minutes'),
            'https://github.com/lodar/5dive-frontend/pull/1773', '$SHA', 'ops',
            'ci-graded: merge once required checks are green at the graded sha',
            'CI-GRADED (DIVE-6223, no grader session): small delivery.
graded-sha: $SHA (the delivered head; CI grades it, no seat did)');"
ID=$(db "SELECT id FROM tasks WHERE ident='DIVE-10940';")
stamp() { db "SELECT COALESCE((SELECT value FROM task_prefs WHERE key='merge_ready_${ID}'),'');"; }
[[ "$(db "SELECT CASE WHEN (${_TASKS_TFV_SQL}) THEN 1 ELSE 0 END FROM tasks WHERE id=$ID;")" == 1 ]] \
  && ok_t "T0 the fixture is in graded->merge by the board's own predicate" || bad_t T0 ""

fixture 1773 "$SHA" "$PENDING"
_merge_tick_sweep 2>>"$HB_LOG"
[[ -z "$(stamp)" ]] \
  && ok_t "T1 07:06Z, checks still running: no stamp (waking the seat now would be a wasted session)" || bad_t T1 "stamp=$(stamp)"

fixture 1773 "$SHA" "$GREEN"
_merge_tick_sweep --dry-run >/dev/null
[[ -z "$(stamp)" ]] && ok_t "T1a a --dry-run pass over the green row writes no stamp" || bad_t T1a "stamp=$(stamp)"
_merge_tick_sweep 2>>"$HB_LOG"
S1=$(stamp)
[[ "$S1" =~ ^[0-9]+$ ]] && (( S1 >= $(date +%s) - 60 )) \
  && ok_t "T2 07:38Z, last check green: the row is stamped with the epoch it went ready" || bad_t T2 "THE DEFECT: stamp=[$S1]"
[[ ! -s "$TMP/merges" ]] && ok_t "T2a ...and the tick still does not merge a page no seat looked at" || bad_t T2a "$(cat "$TMP/merges")"
grep -q "DIVE-10940 — required checks GREEN.*merge seat ops" "$HB_LOG" \
  && ok_t "T3 ...and the heartbeat log says so, naming the merge seat" || bad_t T3 "$(cat "$HB_LOG")"

sleep 1
_merge_tick_sweep 2>>"$HB_LOG"
[[ "$(stamp)" == "$S1" && "$(grep -c 'required checks GREEN' "$HB_LOG")" == 1 ]] \
  && ok_t "T4 the next tick, still green: same stamp, no second line (one wake per green transition)" \
  || bad_t T4 "stamp=$(stamp) was $S1, lines=$(grep -c 'required checks GREEN' "$HB_LOG")"

fixture 1773 "$MOVED" "$GREEN"
_merge_tick_sweep 2>>"$HB_LOG"
[[ -z "$(stamp)" ]] && ok_t "T5 the head moved past the graded sha: the stamp is gone" || bad_t T5 "stamp=$(stamp)"
fixture 1773 "$SHA" "$GREEN"
_merge_tick_sweep 2>>"$HB_LOG"
[[ -n "$(stamp)" && "$(stamp)" -ge "$S1" ]] \
  && ok_t "T6 ...and green at the graded head again is a NEW transition, stamped again" || bad_t T6 "stamp=$(stamp)"

: >"$VIEWS/1773.view"
S2=$(stamp)
_merge_tick_sweep 2>>"$HB_LOG"
[[ "$(stamp)" == "$S2" ]] \
  && ok_t "T7 GitHub unreadable: the stamp is left as it was (an unread check is neither green nor red)" || bad_t T7 "stamp=$(stamp)"

# --- E: the heartbeat's half, when the core carries it ----------------------------
if declare -F _hb_merge_ready_count >/dev/null 2>&1; then
  [[ "$(_hb_merge_ready_count ops $(( $(stamp) - 60 )))" == 1 ]] \
    && ok_t "E1 the core heartbeat reads the stamp: ops owes one merge that went green since its last wake" \
    || bad_t E1 "count=$(_hb_merge_ready_count ops $(( $(stamp) - 60 )))"
  [[ "$(_hb_merge_ready_count ops $(( $(stamp) + 1 )))" == 0 ]] \
    && ok_t "E1a ...and not once ops has woken since" || bad_t E1a ""
else
  printf 'skip - E1 the core under test predates DIVE-10982 (no _hb_merge_ready_count); the stamp is read by nothing there\n'
fi

# --- C: a row that left the stage loses its stamp --------------------------------
db "UPDATE tasks SET handoff_delivered_at=datetime('now') WHERE id=$ID;"   # re-delivered: no longer graded-and-waiting
fixture 1773 "$SHA" "$GREEN"
_merge_tick_sweep 2>>"$HB_LOG"
[[ -z "$(stamp)" ]] && ok_t "C1 a row that left graded->merge has its stamp cleared on the next pass" || bad_t C1 "stamp=$(stamp)"

# --- L: the tick's log lines reach the log ---------------------------------------
grep -q "^\[merge-tick\] DIVE-10940 — left to the merge seat: user-facing-surface-unseen" "$HB_LOG" \
  && ok_t "L1 the skip line reaches the heartbeat log (it was written to stderr and thrown away)" || bad_t L1 "$(cat "$HB_LOG")"

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
(( FAIL == 0 ))
