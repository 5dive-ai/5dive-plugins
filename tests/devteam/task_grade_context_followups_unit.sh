#!/usr/bin/env bash
# DIVE-12235 — the grading packet shows what the owner added after the job was written.
#
# `task followup` on an open row writes to the body, and the packet printed the
# acceptance criteria only, so a grade covered the first version of the job. Part A
# drives the real verb and reads the real packet; part B a row opened by a
# follow-up on a finished one; part C the grader's instruction; part D the bounds.
# Part B writes the carried block by hand (the core's tests/task_followup_unit.sh
# grades the verb that writes it), so this file does not need a newer core.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/grading_tree.sh" || true
trap 'rc=$?; rm -rf "${TMP:-}"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.."
SRC=src; TMP=$(mktemp -d /tmp/task-grade-followups.XXXXXX)
for f in header.sh lib/error_codes.sh lib/output.sh lib/validation.sh \
  lib/agent_setup.sh lib/state.sh lib/broker.sh lib/audit.sh lib/registry.sh \
  lib/disk.sh lib/verify_policy.sh lib/tasks_db.sh lib/actor.sh cmd_task.sh \
  cmd_push.sh cmd_org.sh cmd_project.sh; do source "$SRC/$f"; done
source "$SRC/task/grader_process.sh"
STATE_DIR="$TMP/state"; TASKS_DIR="$STATE_DIR/tasks"; TASKS_DB="$TASKS_DIR/tasks.db"
REGISTRY="$TMP/registry.json"; printf '{"agents":{"dev":{}}}' >"$REGISTRY"
BOX_CONFIG="$TMP/box.json"; HOME="$TMP/grader-home"; XDG_STATE_HOME="$HOME/.local/state"
mkdir -p "$TASKS_DIR" "$HOME"; chmod 700 "$HOME"; JSON_MODE=0; set +e
printf '{"verify":"always"}\n' >"$BOX_CONFIG"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
PASS=0; FAILN=0
ok_t(){ PASS=$((PASS+1)); printf 'ok   - %s\n' "$1"; }
bad_t(){ FAILN=$((FAILN+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
has(){ [[ "$2" == *"$3"* ]] && ok_t "$1" || bad_t "$1" "no [$3] in: ${2:0:600}"; }
hasnt(){ [[ "$2" != *"$3"* ]] && ok_t "$1" || bad_t "$1" "should not hold [$3]"; }
tasks_db_init >/dev/null 2>&1
cmd_send(){ return 0; }; _owner_ask_route(){ return 1; }; _task_store_audit_log(){ return 0; }

REPO="$TMP/repo"; mkdir -p "$REPO"; git -C "$REPO" init -q
printf 'old\n' >"$REPO/x.txt"; git -C "$REPO" add -A; git -C "$REPO" commit -qm base
git -C "$REPO" branch origin/main
printf 'new\n' >"$REPO/x.txt"; git -C "$REPO" commit -qam change; SHA=$(git -C "$REPO" rev-parse HEAD)
RESULT=$'CHANGED: x.txt\nCHECKED: grep -q new x.txt — PASS\nDELIVERED-SHA: '"$SHA"$'\nCI: green\nCRITERIA: done'
row(){ # <ident> <title> <body>
  db "INSERT INTO tasks (ident,title,body,status,assignee,verifier,maker_agent,kind,priority,created_by,acceptance_criteria,result,review_mode,delivery_repo_path,delivered_sha,delivery_ref,delivered_at)
   VALUES ('$1',$(sqlq "$2"),$(sqlq "$3"),'in_progress','dev','quinn','dev','standard','high','telegram','FIRST-CRITERIA',$(sqlq "$RESULT"),'temp',$(sqlq "$REPO/.git"),$(sqlq "$SHA"),'https://example.invalid/pull/1',datetime('now'));"
}
packet(){ cmd_task_grade_context "$1" 2>&1; }

# --- A. an open row, through the real verb ------------------------------------
row DIVE-1 'Fix the page' 'BRIEF-NOT-IN-PACKET'
BEFORE=$(packet DIVE-1)
hasnt "A1: a row with no follow-up has no such section" "$BEFORE" "OWNER FOLLOW-UPS"
( cmd_task followup DIVE-1 --text="say guess, never version" --from=telegram ) >/dev/null 2>&1
db "UPDATE tasks SET body=replace(body, substr(body, instr(body,'Follow-up from the owner, ')+26, 17), '2026-12-02 04:38Z') WHERE ident='DIVE-1';"
( cmd_task followup DIVE-1 --text="make the title red" --from=telegram ) >/dev/null 2>&1
P=$(packet DIVE-1)
has "A2: the packet shows the follow-up's text" "$P" "say guess, never version"
has "A3: ... under its own heading, newest wins" "$P" "OWNER FOLLOW-UPS (DIVE-12235; asked after the job was written, newest first). CHECK EACH ONE. Where two conflict the newest wins"
n1=${P%%make the title red*}; n2=${P%%say guess, never version*}
(( ${#n1} < ${#n2} && ${#n2} < ${#P} )) && ok_t "A4: the newest comes first" || bad_t "A4: the newest comes first" "${#n1} ${#n2} ${#P}"
has "A5: the criteria and the diff are still there" "$P" "FIRST-CRITERIA"; has "A5b: diff" "$P" "+new"
hasnt "A6: the rest of the body stays out" "$P" "BRIEF-NOT-IN-PACKET"
# A heading quoted inside a sentence is not a follow-up (DIVE-11714 is about the words).
row DIVE-2 'Words' 'the note saved in the body says "--- Follow-up from the owner". Follows the rule.'
hasnt "A7: a quoted heading is not a follow-up" "$(packet DIVE-2)" "OWNER FOLLOW-UPS"

# --- B. a row opened by a follow-up on a finished one --------------------------
CARRIED=$'--- Still in force from DIVE-7, except where the follow-up above replaces it ---\nBrief:\nKEEP-THE-LOGO\nFollow-ups on it, newest first (the newest wins):\n--- Follow-up from the owner, 2026-12-01 10:00Z:\nOLDER-ASK\n--- End of what is still in force from DIVE-7 ---'
row DIVE-8 'Follow-up: and bigger' $'AND-BIGGER\n\nFollows DIVE-7: Make a button\n\n'"$CARRIED"$'\n\nIts result: OLD-RESULT-PROSE'
P=$(packet DIVE-8)
has "B1: the words that opened the row are shown" "$P" $'The follow-up that opened this row:\nAND-BIGGER'
has "B2: the first job's asks are shown as still in force" "$P" $'--- Still in force from DIVE-7, except where the follow-up above replaces it ---\nBrief:\nKEEP-THE-LOGO'
[[ "$(grep -c OLDER-ASK <<<"$P")" == 1 ]] && ok_t "B3: a carried follow-up is shown once, inside that block" || bad_t "B3: shown once" "$(grep -c OLDER-ASK <<<"$P")"
hasnt "B4: the old result stays out" "$P" "OLD-RESULT-PROSE"
# A follow-up on a follow-up: the CLI puts DIVE-7's block inside DIVE-8's. `cut` is the
# same row after the CLI cut a long brief, which takes DIVE-7's End line with it.
MORE='[... cut. The rest: 5dive task show DIVE-8]'
for want in whole cut; do
  inner="$CARRIED"; [[ $want == cut ]] && inner="${CARRIED%$'\n--- End of'*}"$'\n'"$MORE"
  row "DIVE-1$([[ $want == cut ]] && echo 2 || echo 1)" 'Follow-up: a border' $'NEW-ASK\n\nFollows DIVE-8: and bigger\n\n--- Still in force from DIVE-8, except where the follow-up above replaces it ---\nBrief:\nAND-BIGGER\n\nFollows DIVE-7: Make a button\n\n'"$inner"$'\nDone when:\nMID-DONEWHEN\nFollow-ups on it, newest first (the newest wins):\n--- Follow-up from the owner, 2026-12-02 10:00Z:\nMID-ASK\n--- End of what is still in force from DIVE-8 ---\n\nIts result: MID-RESULT\n\n--- Follow-up from the owner, 2026-12-03 10:00Z:\nLATEST-ASK'
  P=$(packet "DIVE-1$([[ $want == cut ]] && echo 2 || echo 1)")
  order=$(grep -oE 'LATEST-ASK|NEW-ASK|Still in force from DIVE-8|KEEP-THE-LOGO|MID-DONEWHEN|MID-ASK|End of what is still in force from DIVE-8|MID-RESULT' <<<"$P" | tr '\n' '|')
  [[ "$order" == 'LATEST-ASK|NEW-ASK|Still in force from DIVE-8|KEEP-THE-LOGO|MID-DONEWHEN|MID-ASK|End of what is still in force from DIVE-8|' ]] \
    && ok_t "B5: two deep ($want): its own asks first, the middle row's once and inside its block, no old result" || bad_t "B5: two deep ($want)" "$order"
done

# --- C. the instruction --------------------------------------------------------
for m in temp rubric; do
  db "UPDATE tasks SET review_mode='$m' WHERE ident='DIVE-1';"
  has "C1: the $m method says to check each follow-up" "$(_grader_grade_method_clause DIVE-1)" "check every requirement in it"
done
db "UPDATE tasks SET body=body||$(sqlq $'\n\n## COMPUTED GRADE (DIVE-4825) — FLAGGED\n\n```\nGRADE DIVE-1 @ abc\n```\n') WHERE ident='DIVE-1';"
C=$(_grader_grade_method_clause DIVE-1)
has "C2: so does the computed-table method" "$C" "check every requirement in it"; has "C2b: (it is that method)" "$C" "COMPUTED GRADE TABLE"
P=$(packet DIVE-1); [[ "$(grep -c 'GRADE DIVE-1 @ abc' <<<"$P")" == 1 ]] \
  && ok_t "C3: the grade table is not repeated as a follow-up" || bad_t "C3: table once" "$(grep -c 'GRADE DIVE-1 @ abc' <<<"$P")"

# --- D. bounded, and it says what it left out ----------------------------------
B=""; for i in $(seq 10 39); do B+=$'\n\n--- Follow-up from the owner, 2026-12-02 04:'"$i"$'Z:\nASK-'"$i $(printf 'ж%.0s' {1..1900})"; done
row DIVE-9 'Long' "$B"
P=$(packet DIVE-9); S=$(_task_grade_followups "$(db "SELECT id FROM tasks WHERE ident='DIVE-9';")" DIVE-9)
has "D1: the newest is kept" "$P" "ASK-39"; hasnt "D2: the oldest is dropped" "$P" "ASK-10 "
has "D3: ... and counted, never dropped in silence" "$P" "older follow-up(s) NOT shown: 5dive task show DIVE-9"
n=$(LC_ALL=C.UTF-8; printf '%s' "${#S}"); (( n > 10000 && n < 16000 )) && ok_t "D4: the section stays bounded ($n characters)" || bad_t "D4: bounded" "$n"
row DIVE-10 'One' $'--- Follow-up from the owner, 2026-12-02 04:10Z:\n'"$(printf 'ж%.0s' {1..1999})Ω"$'\n'"$(printf 'tail %.0s' {1..900})"
P=$(packet DIVE-10)
has "D5: a follow-up at the verb's own limit is never cut" "$P" "Ω"; has "D6: what runs past it is, and says so" "$P" "[... cut. The rest: 5dive task show DIVE-10]"

printf '%s\nPASS=%d FAIL=%d\n' '-----' "$PASS" "$FAILN"
(( FAILN == 0 ))
