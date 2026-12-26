#!/usr/bin/env bash
# DIVE-9328: moved here from 5dive-ai/5dive tests/agent_first_job_unit.sh with the
# code (plugins/hosted/bin/first-job). The V, S, I, R, J and NC arms are
# unchanged; the T arms now grade the `5dive task record-done` call that replaced
# the SQL insert, and the W arms grade the plugin's wiring instead of core's.
#
# DIVE-5874 — `5dive agent first-job` / `agent _first_job_run` / `first-job status`:
# the owner's first job at hire, run on the box through `agent ask`, the reply
# left for the agent's Telegram plugin, and the API told it is done.
#
# What is pinned, against stubs on PATH (systemd-run, systemctl, curl) and a fake
# `5dive` binary for the ask (no root, no network, no systemd, no agent):
#   V1-V5   argument validation: usage, token shape, name, unknown agent, job
#           base64 / empty / control chars / size — each refused with NO unit.
#   S1-S3   the start: {"ok":true}, the 0600 record, the systemd-run argv (unit
#           name from the token, the internal verb), url-safe base64, and a
#           refused systemd-run drops the record so the API's retry can start it.
#   I1      idempotency: a second call on the same token prints already:true and
#           starts nothing while its unit is live.
#   I2-I4   a "running" (or "watching") record with no live unit is restarted;
#           done/failed are not; a refused restart keeps the record.
#   R1-R6   the run: the prompt template, the ask argv, first-reply.json (shape,
#           0600, no temp left behind), the done POST (url, body with and without
#           botUsername, bearer on STDIN not argv), the failure body, the ask
#           retry on a not-running agent, the POST retry/back-off and its stop on
#           a 4xx, FIVE_API_BASE.
#   J0-J7   the watcher after done (fake clock, stubbed sleep that plays the
#           plugin): start/second reported once each, then exit; 72h expiry;
#           a restarted unit resumes without resending or re-asking; a 4xx stops
#           that event; a transient failure is retried next tick; a wrong token
#           or garbage stamps report nothing; a failed job does not watch.
#   T1-T4   DIVE-5946: the answered job is a done task assigned to the agent,
#           its result the reply, named in the done body; a restarted run never
#           files it twice; a failed ask files none; a store that refuses the
#           row costs only the task, never the done report. DIVE-9328: filed
#           through `5dive --json task record-done` with the fields on STDIN.
#   W1-W5   wiring: plugin.json declares exactly first-job and partner; the
#           entry runs `_run` and the start; the carried body is core's module
#           @ 2edbe6f9 byte for byte outside _first_job_task; the marketplace.
#   NC1     NEGATIVE CONTROL: a copy of the module with the noclobber create
#           removed must be CAUGHT by I1's "started nothing" check.
#   NC2     NEGATIVE CONTROL: a copy without the record's task check must be
#           CAUGHT by T2 (a restarted run files a second task).
#   TM1-TM6 DIVE-10544: a team lead's job is an OPEN task on the board from the
#           first minute (no ask); the run waits for it and sends its result;
#           a restarted run never files a second; not a lead, or a refused
#           row, asks as before; cancelled and past-the-wait fail.
#   RS1-RS2 DIVE-10544: a seat restarted mid-ask gets the job again (at most 3
#           times), so an owner-AI switch no longer loses it.
#   NC3-NC5 NEGATIVE CONTROLS for RS1, TM2 and TM1.
#   A1-A7   DIVE-11666: an agent with no Telegram bot is told its answer goes to
#           its chat in the 5dive app, and the run posts it there once (sealed
#           by its own plugin in an encrypted chat); one with a bot is unchanged.
#           NC6 the negative control.
#   Q1-Q6   DIVE-11666: the job landed while the agent was in another turn: its
#           answer is waited for by question id, never asked twice, and a job
#           that fails says so in the app chat. NC7 the negative control.
# Run: bash tests/hosted_first_job_unit.sh   (no root, no network)
set -uo pipefail

trap 'rc=$?; rm -rf "${TMP:-}"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.." || exit 2
TMP="$(mktemp -d "${TMPDIR:-/tmp}/first-job-unit.XXXXXX")"

export STATE_DIR="$TMP/state" AGENT_HOME_ROOT="$TMP/home" FIVEDIVE_CONNECTOR_DIR="$TMP/connectors"
mkdir -p "$STATE_DIR" "$AGENT_HOME_ROOT/agent-ada" "$AGENT_HOME_ROOT/agent-bob" "$TMP/bin"
BIN=plugins/hosted/bin/first-job
# shellcheck source=/dev/null
source "$BIN"
set +e
# The harness is not root and must not become it: both seams say "not root" so
# the writes run as the caller even where CI runs this as root.
require_root() { :; }
_first_job_is_root() { return 1; }

pass=0; fail=0
ok_t()  { pass=$((pass+1)); printf 'ok   - %s\n' "$1"; }
bad_t() { fail=$((fail+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }

TOKEN="AbCdEfGhIjKlMnOpQr_s-1"     # 22 chars, the API's shape
SECRET="tok-SECRET-5874-abcdef"
printf '{"agents":{"ada":{"type":"claude","botUsername":"ada_helper_bot"},"bob":{"type":"claude"}}}\n' >"$STATE_DIR/agents.json"
printf 'CONNECTORD_TOKEN=%s\n' "$SECRET" >"$TMP/connectord.env"
export FIVE_CONNECTORD_ENV="$TMP/connectord.env" STUB_DIR="$TMP"
unset CONNECTORD_TOKEN FIVE_API_BASE

# systemd-run: argv one per line, appended per call; STUB_SDRUN_RC fails it.
cat >"$TMP/bin/systemd-run" <<'EOF'
#!/usr/bin/env bash
{ printf '%s\n' "$@"; echo ---; } >>"$STUB_DIR/sdrun.argv"
exit "${STUB_SDRUN_RC:-0}"
EOF
# systemctl: `is-active` answers STUB_ACTIVE_RC (0 = a live unit, the default).
# DIVE-10544: `show -p InvocationID` answers the seat's unit id: nothing unless
# STUB_SEAT is set. The id is tied to the ASK COUNTER (ask.n), not only to how
# often it is read, so a restart is only ever seen after the ask it ends has
# been counted (the seat poll's sleep is a no-op here; a read-count id raced
# the background ask and failed RS1/RS2 about 1 run in 6):
#   flip  = inv-A until ask.n >= 1 AND the read count is past STUB_RESTART_AFTER,
#           then inv-B (one restart, during the first ask);
#   churn = inv-<ask.n>: every counted ask is followed by a restart (it never stops).
cat >"$TMP/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
[[ "$1" == is-active ]] && exit "${STUB_ACTIVE_RC:-0}"
if [[ "$1" == show ]]; then
  n=$(( $(cat "$STUB_DIR/seat.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/seat.n"
  a=$(cat "$STUB_DIR/ask.n" 2>/dev/null); a=${a:-0}
  case "${STUB_SEAT:-}" in
    flip)  (( a >= 1 && n > ${STUB_RESTART_AFTER:-2} )) && echo inv-B || echo inv-A ;;
    churn) echo "inv-$a" ;;
  esac
fi
exit 0
EOF
# curl: argv, stdin, body per call; the status comes from the next line of
# $STUB_DIR/http.seq (default 200).
cat >"$TMP/bin/curl" <<'EOF'
#!/usr/bin/env bash
n=$(( $(cat "$STUB_DIR/curl.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/curl.n"
printf '%s\n' "$@" >"$STUB_DIR/curl.argv"; printf '%s\n' "$@" | grep '^https://' >>"$STUB_DIR/curl.urls"
cat >"$STUB_DIR/curl.stdin"
prev=""; for a in "$@"; do [[ "$prev" == "--data-binary" ]] && { printf '%s' "$a" >"$STUB_DIR/curl.body"; printf '%s\n' "$a" >>"$STUB_DIR/curl.bodies"; }; prev="$a"; done
code=$(sed -n "${n}p" "$STUB_DIR/http.seq" 2>/dev/null); printf '%s' "${code:-200}"
EOF
# the fake 5dive: `--json task record-done` (DIVE-9328) and `--json agent ask`.
# record-done keeps each call's stdin as rd.<n>.json and answers DIVE-<n>, or
# with STUB_RD=fail the store's refusal. The ask's mode from STUB_ASK:
#   ok       reply "$STUB_REPLY"
#   down1    exit 8 (not running) on the first call, then ok
#   auth     exit 6 with the fail() envelope
cat >"$TMP/bin/five" <<'EOF'
#!/usr/bin/env bash
if [[ "$*" == "--json task record-done" ]]; then
  n=$(( $(cat "$STUB_DIR/rd.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/rd.n"
  cat >"$STUB_DIR/rd.$n.json"
  if [[ "${STUB_RD:-ok}" == fail ]]; then
    printf '{"ok":false,"error":{"code":1,"class":"generic","message":"record-done: the task store refused the row"}}\n'; exit 1
  fi
  printf '{"ok":true,"data":{"ident":"DIVE-%s"}}\n' "$n"; exit 0
fi
# DIVE-10544: the team path's three verbs. `project ls` answers STUB_PROJECTS
# (no teams by default); `task add` keeps its argv and body, answers TASK-<n>
# (STUB_TA=fail refuses); `task show` answers the next status of STUB_TS_SEQ
# (the last one repeats) with STUB_TS_RESULT as the result.
if [[ "$*" == "--json project ls" ]]; then
  none='{"ok":true,"data":{"projects":[]}}'; printf '%s\n' "${STUB_PROJECTS:-$none}"; exit 0
fi
if [[ "$1 $2 $3" == "--json task add" ]]; then
  n=$(( $(cat "$STUB_DIR/ta.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/ta.n"
  printf '%s\n' "$@" >"$STUB_DIR/ta.argv"
  for a in "$@"; do [[ "$a" == --body-file=* ]] && cp "${a#--body-file=}" "$STUB_DIR/ta.body"; done
  [[ "${STUB_TA:-ok}" == fail ]] && { printf '{"ok":false,"error":{"code":3,"class":"validation","message":"refused"}}\n'; exit 3; }
  printf '{"ok":true,"data":{"ident":"TASK-%s"}}\n' "$n"; exit 0
fi
if [[ "$1 $2 $3" == "--json task show" ]]; then
  n=$(( $(cat "$STUB_DIR/ts.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/ts.n"
  echo "$4" >>"$STUB_DIR/ts.idents"
  read -r -a seq <<<"${STUB_TS_SEQ:-done}"
  st="${seq[$(( n - 1 < ${#seq[@]} ? n - 1 : ${#seq[@]} - 1 ))]}"
  jq -cn --arg s "$st" --arg i "$4" --arg r "${STUB_TS_RESULT:-}" '{ok:true, data:{task:{ident:$i, status:$s, result:(if $r == "" then null else $r end)}}}'
  exit 0
fi
# DIVE-11666: `agent _capture` answers what core prints for a queued question:
# the question's own echo (both markers, nothing between), and from fake-clock
# STUB_ANSWER_AT on also the answer, as core's clean transcript copy.
if [[ "$1 $2" == "agent _capture" ]]; then
  echo "$*" >>"$STUB_DIR/cap.argv"
  printf ' ... two marker lines: <5dive-r:30900c1e></5dive-r:30900c1e> — the opening marker\n  Working...\n'
  (( $(cat "$STUB_DIR/clock") >= ${STUB_ANSWER_AT:-9999999} )) && printf '<5dive-r:30900c1e>\n%s\n</5dive-r:30900c1e>\n' "$STUB_REPLY"
  exit 0
fi
# ask.n is replaced by rename, never truncated in place, so the systemctl stub
# reads either the old count or the new one (an ask killed mid-write leaves
# the old count, and its restart has not been seen yet).
n=$(( $(cat "$STUB_DIR/ask.n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/ask.n.$$" && mv -f "$STUB_DIR/ask.n.$$" "$STUB_DIR/ask.n"
printf '%s\n' "$@" >"$STUB_DIR/ask.argv"
for a in "$@"; do [[ "$a" == --message-file=* ]] && cp "${a#--message-file=}" "$STUB_DIR/ask.prompt"; done
case "${STUB_ASK:-ok}" in
  down1) if (( n == 1 )); then printf '{"ok":false,"error":{"code":8,"class":"not_running","message":"tmux session not found"}}\n'; exit 8; fi ;;
  # DIVE-11666: core's receipt for a question typed into a running turn.
  queued) printf '{"ok":true,"data":{"name":"bob","sent":false,"from":"first-job","msg_id":"30900c1e","reason":"unconfirmed"}}\n'; exit 0 ;;
  queued1) (( n == 1 )) && { printf '{"ok":true,"data":{"name":"bob","sent":false,"msg_id":"30900c1e"}}\n'; exit 0; } ;;
  refused) printf '{"ok":true,"data":{"name":"bob","sent":false,"refused":true,"msg_id":"30900c1e","reason":"your AI plan ended"}}\n'; exit 0 ;;
  unseen) (( n == 1 )) && { printf '{"ok":false,"error":{"code":11,"class":"timeout","message":"delivery failure: never appeared (msg_id=30900c1e)"}}\n'; exit 11; } ;;
  auth)  printf '{"ok":false,"error":{"code":6,"class":"auth_required","message":"agent is not signed in"}}\n'; exit 6 ;;
  # DIVE-10544: the pane never answers (its session was replaced): the ask waits
  # until it is killed, bounded at ~3 s with a timeout so a missed kill ends.
  hang|hang1) if [[ "$STUB_ASK" == hang || $n -eq 1 ]]; then
           for _ in $(seq 30); do /bin/sleep 0.1; done
           printf '{"ok":false,"error":{"code":11,"class":"timeout","message":"no reply in time"}}\n'; exit 11
         fi ;;
esac
jq -cn --arg r "${STUB_REPLY:-Here is your plan.}" '{ok:true, data:{name:"ada", reply:$r}}'
EOF
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH" FIVE_FIRST_JOB_SELF="$TMP/bin/five"
export FIRST_JOB_POST_BACKOFF="0 0" FIRST_JOB_ASK_RETRY_SLEEP=0
# The watcher: a fake clock that `sleep` advances, and a short default window
# (2 ticks) so every run arm ends. A watcher tick (sleep 60) also plays the
# plugin: at tick STUB_START_TICK it stamps startAt, at STUB_SECOND_TICK
# secondAt. Past 200 ticks it kills the run, so a loop that never ends is a red
# arm, not a hung harness.
export FIRST_JOB_WATCH_SECS=120 FIRST_JOB_WATCH_SLEEP=60 TOKEN
export SF="$AGENT_HOME_ROOT/agent-ada/.claude/channels/telegram/first-reply.state.json"
_first_job_now() { cat "$TMP/clock"; }
cat >"$TMP/bin/sleep" <<'STUB'
#!/usr/bin/env bash
c=$(cat "$STUB_DIR/clock"); echo $(( c + ${1:-0} )) >"$STUB_DIR/clock"
[[ "${1:-}" == 60 ]] || exit 0
n=$(( $(cat "$STUB_DIR/ticks" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/ticks"
(( n > 200 )) && kill "$PPID"
mkdir -p "$(dirname "$SF")"
if [[ -n "${STUB_GARBAGE:-}" ]]; then printf 'garbage{' >"$SF"; exit 0; fi
t="${STUB_STAMP_TOKEN:-$TOKEN}" s=null d=null
(( ${STUB_START_TICK:-0} > 0 && n >= STUB_START_TICK )) && s='"2026-10-08T10:00:00.000Z"'
(( ${STUB_SECOND_TICK:-0} > 0 && n >= STUB_SECOND_TICK )) && d='"2026-10-08T10:05:00.000Z"'
[[ $s == null && $d == null ]] || printf '{"token":"%s","startAt":%s,"secondAt":%s}' "$t" "$s" "$d" >"$SF"
exit 0
STUB
chmod +x "$TMP/bin/sleep"

b64() { printf '%s' "$1" | base64 -w0; }
reset() { rm -rf "$STATE_DIR/first-jobs" "$TMP"/rd.* "$TMP"/sdrun.argv "$TMP"/curl.* "$TMP"/ask.* "$TMP/http.seq" "$TMP/ticks" \
          "$TMP"/ta.* "$TMP"/ts.* "$TMP"/seat.* "$TMP"/cap.* \
          "$AGENT_HOME_ROOT"/agent-*/.claude; echo 1000000 >"$TMP/clock"; }
# run <fn> <args...> in a subshell (fail() exits). Sets OUT, ERR, RC.
run() { local fn="$1"; shift; ( JSON_MODE=0; "$fn" "$@" ) >"$TMP/out" 2>"$TMP/err"; RC=$?; OUT=$(cat "$TMP/out"); ERR=$(cat "$TMP/err"); }
sd_calls() { grep -c '^---$' "$TMP/sdrun.argv" 2>/dev/null || echo 0; }
REPLY_F="$AGENT_HOME_ROOT/agent-ada/.claude/channels/telegram/first-reply.json"
STATE_F() { printf '%s/first-jobs/%s.json' "$STATE_DIR" "${1:-$TOKEN}"; }
rd_count() { cat "$TMP/rd.n" 2>/dev/null || echo 0; }

# ── V1: usage ─────────────────────────────────────────────────────────────────
reset; run cmd_agent_first_job ada --token="$TOKEN"
[[ $RC -eq $E_USAGE && "$(sd_calls)" == 0 ]] && ok_t "V1 a missing --job-b64 is E_USAGE and starts nothing" || bad_t "V1 usage" "rc=$RC err=$ERR"
run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)" --bogus
[[ $RC -eq $E_USAGE ]] && ok_t "V1b an unknown flag is E_USAGE" || bad_t "V1b unknown flag" "rc=$RC"

# ── V2: token shape ──────────────────────────────────────────────────────────
v2=()
for t in short "${TOKEN}x" "AbCdEfGhIjKlMnOpQr.s-1" "../../../etc/passwd...." "AbCdEfGhIjKlMnOpQr s-1"; do
  run cmd_agent_first_job ada --token="$t" --job-b64="$(b64 hi)"
  [[ $RC -eq $E_VALIDATION ]] || v2+=("'$t' rc=$RC")
done
[[ ${#v2[@]} -eq 0 && "$(sd_calls)" == 0 && ! -d "$STATE_DIR/first-jobs" ]] \
  && ok_t "V2 a token that is not 22 chars of [A-Za-z0-9_-] is refused (5 shapes), no record, no unit" \
  || bad_t "V2 token shape" "${v2[*]} sd=$(sd_calls)"

# ── V3/V4: name ──────────────────────────────────────────────────────────────
run cmd_agent_first_job 'Ada;rm' --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq $E_VALIDATION ]] && ok_t "V3 an invalid agent name is E_VALIDATION" || bad_t "V3 name" "rc=$RC"
run cmd_agent_first_job carol --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq $E_NOT_FOUND && "$(sd_calls)" == 0 ]] && ok_t "V4 an agent not in the registry is E_NOT_FOUND, no unit" || bad_t "V4 unknown agent" "rc=$RC"

# ── V5: the job ──────────────────────────────────────────────────────────────
v5=()
long=$(printf 'x%.0s' {1..1201})
for j64 in 'not base64!' "$(b64 '   ')" "$(printf 'a\nb' | base64 -w0)" "$(printf 'a\033b' | base64 -w0)" "$(b64 "$long")"; do
  run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$j64"
  [[ $RC -eq $E_VALIDATION ]] || v5+=("rc=$RC for ${j64:0:12}")
done
[[ ${#v5[@]} -eq 0 && "$(sd_calls)" == 0 ]] \
  && ok_t "V5 non-base64, blank, newline, ESC and >1200-byte jobs are refused, no unit" \
  || bad_t "V5 job validation" "${v5[*]}"

# ── S1: the start ────────────────────────────────────────────────────────────
reset; run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 'Plan my week')"
[[ $RC -eq 0 && "$OUT" == '{"ok":true}' ]] && ok_t "S1 prints exactly {\"ok\":true}, rc 0" || bad_t "S1 output" "rc=$RC out=$OUT err=$ERR"
rec=$(cat "$(STATE_F)" 2>/dev/null)
[[ "$(jq -r '[.token,.name,.job,.status]|join("|")' <<<"$rec")" == "$TOKEN|ada|Plan my week|running" ]] \
  && ok_t "S1b the record holds token, name, the decoded job and status running" || bad_t "S1b record" "$rec"
[[ "$(stat -c %a "$(STATE_F)")" == 600 && "$(stat -c %a "$STATE_DIR/first-jobs")" == 700 ]] \
  && ok_t "S1c record 0600 in a 0700 dir" || bad_t "S1c modes" "$(stat -c '%a %n' "$(STATE_F)" "$STATE_DIR/first-jobs")"
mapfile -t A < <(sed '/^---$/,$d' "$TMP/sdrun.argv")
want_tail=("--" "$TMP/bin/five" agent _first_job_run ada "$TOKEN")
tail_ok=1; for i in 0 1 2 3 4 5; do [[ "${A[$(( ${#A[@]} - 6 + i ))]}" == "${want_tail[$i]}" ]] || tail_ok=0; done
argv_lines=$(printf '%s\n' "${A[@]}")
{ grep -qx -- "--unit=5dive-first-job-${TOKEN:0:12}" <<<"$argv_lines" \
  && grep -qx -- --collect <<<"$argv_lines" && grep -qx -- --quiet <<<"$argv_lines" && (( tail_ok )); } \
  && ok_t "S1d systemd-run --unit=5dive-first-job-<12> --collect --quiet -- <5dive> agent _first_job_run ada <token>" \
  || bad_t "S1d systemd-run argv" "${A[*]}"

# ── I1: idempotent ───────────────────────────────────────────────────────────
i1_arm() {  # the second call on the same token
  run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 'Something else')"
  [[ $RC -eq 0 && "$OUT" == '{"ok":true,"already":true}' && "$(sd_calls)" == 1 ]] \
    && [[ "$(jq -r .job "$(STATE_F)")" == "Plan my week" ]]
}
i1_arm && ok_t "I1 a repeat on the same token prints already:true, starts no second unit, keeps the record" \
       || bad_t "I1 idempotency" "rc=$RC out=$OUT sd=$(sd_calls) job=$(jq -r .job "$(STATE_F)" 2>/dev/null)"

# ── I2-I4: a stale "running" record (no live unit) is restarted ─────────────
STUB_ACTIVE_RC=3 run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 'Something else')"
{ [[ $RC -eq 0 && "$OUT" == '{"ok":true,"restarted":true}' && "$(sd_calls)" == 2 ]] \
  && [[ "$(jq -r '[.job,.status]|join("|")' "$(STATE_F)")" == "Plan my week|running" && "$(jq -r .restartedAt "$(STATE_F)")" =~ Z$ ]] \
  && [[ "$(sed -n '/^---$/,$p' "$TMP/sdrun.argv" | tail -2 | head -1)" == "$TOKEN" ]]; } \
  && ok_t "I2 running + no live unit: restarted:true, a second unit for the RECORDED job, restartedAt stamped" \
  || bad_t "I2 stale restart" "rc=$RC out=$OUT sd=$(sd_calls) rec=$(cat "$(STATE_F)")"
i3=()
for st in done failed; do
  jq -c --arg s "$st" '.status = $s' "$(STATE_F)" >"$TMP/r" && mv "$TMP/r" "$(STATE_F)"
  before=$(sd_calls)
  STUB_ACTIVE_RC=3 run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)"
  [[ $RC -eq 0 && "$OUT" == '{"ok":true,"already":true}' && "$(sd_calls)" == "$before" ]] || i3+=("$st: rc=$RC out=$OUT")
done
jq -c '.status = "watching"' "$(STATE_F)" >"$TMP/r" && mv "$TMP/r" "$(STATE_F)"
STUB_ACTIVE_RC=3 run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq 0 && "$OUT" == '{"ok":true,"restarted":true}' ]] && ok_t "I2b a watching record with no live unit is restarted too" || bad_t "I2b watching restart" "rc=$RC out=$OUT"
(( ${#i3[@]} == 0 )) && ok_t "I3 done / failed with no live unit still answer already:true and start nothing" || bad_t "I3 finished states" "${i3[*]}"
jq -c '.status = "running"' "$(STATE_F)" >"$TMP/r" && mv "$TMP/r" "$(STATE_F)"
before=$(sd_calls); STUB_ACTIVE_RC=3 STUB_SDRUN_RC=1 run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq $E_GENERIC && -e "$(STATE_F)" && "$(jq -r .status "$(STATE_F)")" == running ]] \
  && ok_t "I4 a refused restart fails but keeps the record, so the next retry restarts it" || bad_t "I4 refused restart" "rc=$RC out=$OUT"

# ── S2: url-safe, unpadded base64 ────────────────────────────────────────────
reset; j='??> ok'; u=$(b64 "$j" | tr '+/' '-_' | tr -d '=')
run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$u"
[[ $RC -eq 0 && "$(jq -r .job "$(STATE_F)")" == "$j" ]] && ok_t "S2 url-safe unpadded base64 decodes to the same job" || bad_t "S2 base64url" "rc=$RC err=$ERR u=$u"

# ── S3: systemd-run refused → no record, retry works ─────────────────────────
reset; STUB_SDRUN_RC=1 run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq $E_GENERIC && ! -e "$(STATE_F)" ]] && ok_t "S3 a refused systemd-run fails and drops the record" || bad_t "S3 refused unit" "rc=$RC"
run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 hi)"
[[ $RC -eq 0 && "$OUT" == '{"ok":true}' ]] && ok_t "S3b ... so the API's retry starts it" || bad_t "S3b retry" "rc=$RC out=$OUT"

# ── R1: the run, happy path ──────────────────────────────────────────────────
start_job() { reset; run cmd_agent_first_job "$1" --token="$TOKEN" --job-b64="$(b64 "$2")"; }
start_job ada 'Plan my week'
REPLY_TXT=$'**Your week**\n- Mon: "focus"'
STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 ]] && ok_t "R1 the run exits 0" || bad_t "R1 rc" "rc=$RC err=$ERR"
want_prompt="Your new owner just hired you and picked your first job: «Plan my week». Do it now and keep it small: one page, one short list or one short plan. If you need something you don't have (a link, a name), make a sensible assumption, say which, and do the job anyway. Your answer is sent to your owner in Telegram as your first message to them, so write it as that message: start with the result, no preamble. They get only this text: do not point them to a file or a report they cannot open."
[[ "$(cat "$TMP/ask.prompt")" == "$want_prompt" ]] && ok_t "R1b the prompt is the static template with the job" || bad_t "R1b prompt" "$(cat "$TMP/ask.prompt")"
mapfile -t Q <"$TMP/ask.argv"
[[ "${Q[0]} ${Q[1]} ${Q[2]} ${Q[3]}" == "--json agent ask ada" && " ${Q[*]} " == *" --timeout=1200 "* && " ${Q[*]} " == *" --message-file="* ]] \
  && ok_t "R1c asks through '5dive --json agent ask ada --message-file=… --timeout=1200'" || bad_t "R1c ask argv" "${Q[*]}"
[[ "$(jq -r '[.token,.text]|join("|")' "$REPLY_F")" == "$TOKEN|$REPLY_TXT" && "$(jq -r .at "$REPLY_F")" =~ ^[0-9]{4}-.*Z$ ]] \
  && ok_t "R1d first-reply.json is {token,text,at} with the reply verbatim" || bad_t "R1d reply file" "$(cat "$REPLY_F" 2>/dev/null)"
[[ "$(stat -c %a "$REPLY_F")" == 600 && -z "$(find "$(dirname "$REPLY_F")" -name '.first-reply.*')" ]] \
  && ok_t "R1e ... 0600, and no temp file left behind" || bad_t "R1e reply mode/tmp" "$(ls -la "$(dirname "$REPLY_F")")"
TASK1="DIVE-$(rd_count)"
[[ "$(cat "$TMP/curl.body")" == "{\"token\":\"$TOKEN\",\"ok\":true,\"botUsername\":\"ada_helper_bot\",\"task\":\"$TASK1\"}" && -n "$TASK1" ]] \
  && ok_t "R1f done body is {token, ok:true, botUsername, task} (botUsername from the registry)" || bad_t "R1f body" "$(cat "$TMP/curl.body")"
{ grep -qx 'https://api.5dive.com/server/first-jobs/done' "$TMP/curl.argv" && grep -qx -- '@-' "$TMP/curl.argv" \
  && ! grep -qF "$SECRET" "$TMP/curl.argv" && grep -qx "Authorization: Bearer $SECRET" "$TMP/curl.stdin"; } \
  && ok_t "R1g POSTs <api>/server/first-jobs/done; the box token on STDIN, absent from argv" \
  || bad_t "R1g POST" "argv=$(tr '\n' ' ' <"$TMP/curl.argv") stdin=$(cat "$TMP/curl.stdin")"
[[ "$(jq -r '[.status,(.posted|tostring),.http]|join("|")' "$(STATE_F)")" == "done|true|200" ]] \
  && ok_t "R1h the record ends done, posted, http 200" || bad_t "R1h record" "$(cat "$(STATE_F)")"

# ── T1: the answered job is a done task for the agent (DIVE-5946) ────────────
rd="$TMP/rd.1.json"
row=$(jq -r '[.title, .assignee, .from, .body] | join("|")' "$rd" 2>/dev/null)
res=$(jq -r .result "$rd" 2>/dev/null)
{ [[ "$(rd_count)" == 1 && "$row" == "Plan my week|ada|telegram|Your first job for ada, picked when you hired it." ]] \
  && [[ "$res" == "$REPLY_TXT" && "$(jq -r .startedAt "$rd")" == "$(jq -r .createdAt "$(STATE_F)")" && "$TASK1" == DIVE-1 ]]; } \
  && ok_t "T1 one 'task record-done' call, fields on stdin: title = the job, assignee = the agent, result = the reply verbatim, startedAt = when the job came in" \
  || bad_t "T1 record-done call" "calls=$(rd_count) row=$row ident=$TASK1 result=$res"
[[ "$(jq -r .task "$(STATE_F)")" == "$TASK1" ]] && ok_t "T1b the record keeps the task's ident" || bad_t "T1b record" "$(cat "$(STATE_F)")"

# ── T2: a restarted run files no second task ─────────────────────────────────
t2_arm() {
  jq -c '.status = "running"' "$(STATE_F)" >"$(STATE_F).x" && mv "$(STATE_F).x" "$(STATE_F)"
  STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run ada "$TOKEN"
  [[ $RC -eq 0 && "$(rd_count)" == 1 && "$(jq -r .task "$TMP/curl.body")" == "$TASK1" ]]
}
t2_arm && ok_t "T2 a run restarted after the task was filed reports the same task and files none" \
  || bad_t "T2 restart" "rc=$RC record-done calls=$(rd_count) body=$(cat "$TMP/curl.body")"

# ── R2: no bot username → the key is omitted ─────────────────────────────────
start_job bob 'Hi'; run cmd_agent_first_job_run bob "$TOKEN"
[[ $RC -eq 0 && "$(jq -c 'del(.task)' "$TMP/curl.body")" == "{\"token\":\"$TOKEN\",\"ok\":true}" ]] \
  && ok_t "R2 with no botUsername in the registry the body carries none" || bad_t "R2 body" "rc=$RC $(cat "$TMP/curl.body")"

# ── R3: the ask fails → ok:false, no reply file ──────────────────────────────
start_job ada 'Plan my week'; STUB_ASK=auth run cmd_agent_first_job_run ada "$TOKEN"
{ [[ $RC -ne 0 && ! -e "$REPLY_F" && "$(cat "$TMP/ask.n")" == 1 ]] \
  && [[ "$(cat "$TMP/curl.body")" == "{\"token\":\"$TOKEN\",\"ok\":false,\"error\":\"agent is not signed in\"}" ]] \
  && [[ "$(jq -r .status "$(STATE_F)")" == failed ]]; } \
  && ok_t "R3 a failed ask posts {token, ok:false, error}, writes no reply, is not retried, record failed" \
  || bad_t "R3 failure" "rc=$RC asks=$(cat "$TMP/ask.n") body=$(cat "$TMP/curl.body" 2>/dev/null)"
[[ "$(rd_count)" == 0 ]] \
  && ok_t "T3 a failed ask files no task" || bad_t "T3 failed ask filed a task" "record-done calls=$(rd_count)"

# ── T4: a board that refuses the row costs the task, never the report ───────
start_job ada 'Plan my week'
STUB_RD=fail STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/curl.body")" == "{\"token\":\"$TOKEN\",\"ok\":true,\"botUsername\":\"ada_helper_bot\"}" && "$(jq -r '.task // "none"' "$(STATE_F)")" == none ]] \
  && ok_t "T4 a refused record-done: the run still succeeds and reports done, with no task key" \
  || bad_t "T4 refused insert" "rc=$RC body=$(cat "$TMP/curl.body" 2>/dev/null) err=$ERR"

# ── R4: a not-yet-running agent is retried ───────────────────────────────────
start_job ada 'Plan my week'; STUB_ASK=down1 run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/ask.n")" == 2 && -e "$REPLY_F" ]] \
  && ok_t "R4 an agent still booting (exit 8) is asked again, and the reply lands" || bad_t "R4 retry" "rc=$RC asks=$(cat "$TMP/ask.n" 2>/dev/null)"

# ── R5: POST retries on 5xx, stops on 4xx ────────────────────────────────────
start_job ada 'Plan my week'; printf '503\n000\n200\n' >"$TMP/http.seq"; run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/curl.n")" == 3 ]] && ok_t "R5 503, then a transport failure, then 200: three attempts, success" || bad_t "R5 retry" "rc=$RC calls=$(cat "$TMP/curl.n")"
start_job ada 'Plan my week'; printf '503\n503\n503\n200\n' >"$TMP/http.seq"; run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(cat "$TMP/curl.n")" == 3 && "$(jq -r '.posted' "$(STATE_F)")" == false ]] \
  && ok_t "R5b no more than 3 attempts; the record says posted:false" || bad_t "R5b cap" "rc=$RC calls=$(cat "$TMP/curl.n")"
start_job ada 'Plan my week'; printf '404\n200\n' >"$TMP/http.seq"; run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(cat "$TMP/curl.n")" == 1 ]] && ok_t "R5c a 404 is an answer: one attempt" || bad_t "R5c 4xx" "rc=$RC calls=$(cat "$TMP/curl.n")"

# ── R6: FIVE_API_BASE ────────────────────────────────────────────────────────
start_job ada 'Plan my week'; FIVE_API_BASE="https://api.example.test/" run cmd_agent_first_job_run ada "$TOKEN"
grep -qx 'https://api.example.test/server/first-jobs/done' "$TMP/curl.argv" \
  && ok_t "R6 FIVE_API_BASE (trailing slash trimmed) picks the API" || bad_t "R6 api base" "$(tr '\n' ' ' <"$TMP/curl.argv")"
reset; run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq $E_NOT_FOUND && ! -e "$TMP/ask.n" ]] && ok_t "R6b a run with no record asks nothing" || bad_t "R6b no record" "rc=$RC"

# ── J: the watcher after done ────────────────────────────────────────────────
ticks() { cat "$TMP/ticks" 2>/dev/null || echo 0; }
ev()    { jq -r --arg e "$1" '.events[$e] | if . == null then "none" else "\(.ok)|\(.http)" end' "$(STATE_F)"; }
start_job ada 'Plan my week'
grep -qx -- '--property=RuntimeMaxSec=349200' "$TMP/sdrun.argv" \
  && ok_t "J0 the unit's hard limit is 97h (a team's 24h task wait, then 72h of watching, 1h slack; DIVE-10544)" || bad_t "J0 RuntimeMaxSec" "$(tr '\n' ' ' <"$TMP/sdrun.argv")"
STUB_START_TICK=1 STUB_SECOND_TICK=2 FIRST_JOB_WATCH_SECS=259200 run cmd_agent_first_job_run ada "$TOKEN"
want=$(printf '%s\n' "{\"token\":\"$TOKEN\",\"ok\":true,\"botUsername\":\"ada_helper_bot\",\"task\":\"DIVE-1\"}" "{\"token\":\"$TOKEN\",\"event\":\"start\"}" "{\"token\":\"$TOKEN\",\"event\":\"second\"}")
{ [[ $RC -eq 0 && "$(cat "$TMP/curl.bodies")" == "$want" && "$(ticks)" == 2 ]] \
  && grep -qx 'https://api.5dive.com/server/first-jobs/event' "$TMP/curl.argv" && ! grep -qF "$SECRET" "$TMP/curl.argv"; } \
  && ok_t "J1 done, then {token,event:start} and {token,event:second} to /server/first-jobs/event (bearer on stdin), then exit — 2 ticks, not 72h" \
  || bad_t "J1 events" "rc=$RC ticks=$(ticks) bodies=$(cat "$TMP/curl.bodies" 2>/dev/null)"
[[ "$(jq -r '[.status,.watchEnded]|join("|")' "$(STATE_F)")|$(ev start)|$(ev second)" == "done|reported|true|200|true|200" ]] \
  && ok_t "J1b the record: done, watch ended 'reported', both events recorded ok" || bad_t "J1b record" "$(cat "$(STATE_F)")"

start_job ada 'Plan my week'; FIRST_JOB_WATCH_SECS=300 run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(ticks)" == 5 && "$(cat "$TMP/curl.n")" == 1 && "$(jq -r '[.status,.watchEnded]|join("|")' "$(STATE_F)")" == "done|expired" ]] \
  && ok_t "J2 no stamps: the watch ends at the window (300s / 60s = 5 ticks), nothing reported" \
  || bad_t "J2 expiry" "rc=$RC ticks=$(ticks) curls=$(cat "$TMP/curl.n") $(cat "$(STATE_F)")"

start_job ada 'Plan my week'
jq -c '.status = "watching" | .doneEpoch = 1000000 | .events = {start:{ok:true,http:"200"}}' "$(STATE_F)" >"$TMP/r" && mv "$TMP/r" "$(STATE_F)"
mkdir -p "$(dirname "$SF")"; printf '{"token":"%s","startAt":"2026-10-08T10:00:00Z","secondAt":"2026-10-08T10:05:00Z"}' "$TOKEN" >"$SF"
run cmd_agent_first_job_run ada "$TOKEN"
{ [[ $RC -eq 0 && ! -e "$TMP/ask.n" && "$(cat "$TMP/curl.n")" == 1 ]] \
  && [[ "$(cat "$TMP/curl.bodies")" == "{\"token\":\"$TOKEN\",\"event\":\"second\"}" && "$(jq -r .watchEnded "$(STATE_F)")" == reported ]]; } \
  && ok_t "J3 a restarted watching unit asks nothing, does not resend start, sends second, ends" \
  || bad_t "J3 resume" "rc=$RC asks=$(cat "$TMP/ask.n" 2>/dev/null) bodies=$(cat "$TMP/curl.bodies" 2>/dev/null)"

start_job ada 'Plan my week'; printf '200\n404\n200\n' >"$TMP/http.seq"
STUB_START_TICK=1 STUB_SECOND_TICK=2 FIRST_JOB_WATCH_SECS=259200 run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/curl.n")" == 3 && "$(ev start)" == "false|404" && "$(ev second)" == "true|200" ]] \
  && ok_t "J4 a 404 on start is recorded and not retried; second still goes" \
  || bad_t "J4 4xx" "curls=$(cat "$TMP/curl.n") start=$(ev start) second=$(ev second)"

start_job ada 'Plan my week'; printf '200\n503\n503\n503\n200\n' >"$TMP/http.seq"
STUB_START_TICK=1 FIRST_JOB_WATCH_SECS=180 run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/curl.n")" == 5 && "$(ev start)" == "true|200" && "$(ev second)" == none ]] \
  && ok_t "J5 three 503s leave start unrecorded; the next tick sends it" \
  || bad_t "J5 transient" "curls=$(cat "$TMP/curl.n") start=$(ev start)"

start_job ada 'Plan my week'; STUB_START_TICK=1 STUB_SECOND_TICK=1 STUB_STAMP_TOKEN="ZZZZZZZZZZZZZZZZZZZZZZ" run cmd_agent_first_job_run ada "$TOKEN"
j6a="$(cat "$TMP/curl.n")|$(ev start)"
start_job ada 'Plan my week'; STUB_GARBAGE=1 run cmd_agent_first_job_run ada "$TOKEN"
[[ "$j6a" == "1|none" && "$(cat "$TMP/curl.n")|$(ev start)" == "1|none" ]] \
  && ok_t "J6 stamps for another token, or a garbage state file, report nothing" || bad_t "J6 foreign stamps" "$j6a / $(cat "$TMP/curl.n")|$(ev start)"

start_job ada 'Plan my week'; STUB_ASK=auth run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(ticks)" == 0 && "$(jq -r .status "$(STATE_F)")" == failed ]] \
  && ok_t "J7 a failed job does not watch" || bad_t "J7 failed job" "rc=$RC ticks=$(ticks)"

# ── TM: DIVE-10544 — a team lead's job is an open board task ────────────────
PROJ='{"ok":true,"data":{"projects":[{"key":"mp","lead_agent":"ada","status":"active","members":["ada","bob"]}]}}'
TM_JOB='Write the turbine blade market report'
TM_RES='Your report is ready: reports/turbine-blades.pdf'
ta_has() { grep -qxF -- "$1" "$TMP/ta.argv" 2>/dev/null; }
tm1_arm() {
  start_job ada "$TM_JOB"
  STUB_PROJECTS="$PROJ" STUB_TS_SEQ="todo in_progress done" STUB_TS_RESULT="$TM_RES" run cmd_agent_first_job_run ada "$TOKEN"
  [[ $RC -eq 0 && ! -e "$TMP/ask.n" && "$(cat "$TMP/ta.n" 2>/dev/null)" == 1 ]] \
    && ta_has --assignee=ada && ta_has --project=mp && ta_has --priority=high && ta_has --review=none \
    && ta_has --task-budget=none && ta_has --from=telegram \
    && [[ "$(tail -1 "$TMP/ta.argv")" == "$TM_JOB" && "$(tail -2 "$TMP/ta.argv" | head -1)" == -- ]] \
    && grep -qF "«${TM_JOB}»" "$TMP/ta.body" \
    && [[ "$(cat "$TMP/ts.n")" == 3 && "$(sort -u "$TMP/ts.idents")" == TASK-1 ]] \
    && [[ "$(jq -r .text "$REPLY_F")" == "$TM_RES" ]] \
    && [[ "$(head -1 "$TMP/curl.bodies" | jq -r '[.ok, .task] | join("|")')" == "true|TASK-1" ]] \
    && [[ "$(rd_count)" == 0 && "$(jq -r '[.mode, .task, .team] | join("|")' "$(STATE_F)")" == "task|TASK-1|mp" ]]
}
tm1_arm && ok_t "TM1 a team lead's job is filed at once as an OPEN high task for the lead (team project, no grader, no WIP cap, the job as title, the lead's brief as body), no ask; the run waits todo → in_progress → done and sends the task's result as the first message, naming the task" \
        || bad_t "TM1 team task" "rc=$RC err=$ERR ask=$(cat "$TMP/ask.n" 2>/dev/null) ta=$(cat "$TMP/ta.n" 2>/dev/null) ts=$(cat "$TMP/ts.n" 2>/dev/null) rd=$(rd_count) st=$(cat "$(STATE_F)" 2>/dev/null)"

tm2_arm() {  # the unit restarted while the team worked: same task, no second one
  start_job ada "$TM_JOB"
  _first_job_state_merge "$TOKEN" '{mode:"task", task:"TASK-9", team:"mp", taskEpoch:1000000}'
  STUB_PROJECTS="$PROJ" STUB_TS_RESULT="$TM_RES" run cmd_agent_first_job_run ada "$TOKEN"
  [[ $RC -eq 0 && ! -e "$TMP/ta.n" && ! -e "$TMP/ask.n" && "$(sort -u "$TMP/ts.idents")" == TASK-9 ]] \
    && [[ "$(head -1 "$TMP/curl.bodies" | jq -r .task)" == TASK-9 && "$(rd_count)" == 0 ]]
}
tm2_arm && ok_t "TM2 a restarted run waits on the task already filed: no second task, no ask, the done report names it" \
        || bad_t "TM2 restarted team run" "rc=$RC ta=$(cat "$TMP/ta.n" 2>/dev/null) ask=$(cat "$TMP/ask.n" 2>/dev/null) ts=$(cat "$TMP/ts.idents" 2>/dev/null)"

tm3=()
for pj in '{"ok":true,"data":{"projects":[{"key":"mp","lead_agent":"ada","status":"active","members":["ada"]}]}}' \
          '{"ok":true,"data":{"projects":[{"key":"mp","lead_agent":"bob","status":"active","members":["bob","ada"]}]}}' \
          '{"ok":true,"data":{"projects":[{"key":"mp","lead_agent":"ada","status":"archived","members":["ada","bob"]}]}}' \
          'not json'; do
  start_job ada 'Plan my week'; STUB_PROJECTS="$pj" run cmd_agent_first_job_run ada "$TOKEN"
  [[ $RC -eq 0 && ! -e "$TMP/ta.n" && "$(cat "$TMP/ask.n" 2>/dev/null)" == 1 && "$(rd_count)" == 1 ]] || tm3+=("${pj:0:60} rc=$RC")
done
(( ${#tm3[@]} == 0 )) && ok_t "TM3 a solo project, a member who is not the lead, an archived team or an unreadable list: the job is asked as before (no open task)" \
                      || bad_t "TM3 not a lead" "${tm3[*]}"

start_job ada "$TM_JOB"; STUB_PROJECTS="$PROJ" STUB_TA=fail run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -eq 0 && "$(cat "$TMP/ta.n")" == 1 && "$(cat "$TMP/ask.n" 2>/dev/null)" == 1 && "$(rd_count)" == 1 && "$(jq -r '.mode // "none"' "$(STATE_F)")" == none ]] \
  && ok_t "TM4 a board that refuses the open task costs only the task: the lead is asked as before" \
  || bad_t "TM4 refused task" "rc=$RC ask=$(cat "$TMP/ask.n" 2>/dev/null) rd=$(rd_count)"

start_job ada "$TM_JOB"; STUB_PROJECTS="$PROJ" STUB_TS_SEQ="todo cancelled" run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(jq -r .status "$(STATE_F)")" == failed ]] \
  && [[ "$(head -1 "$TMP/curl.bodies" | jq -r '[.ok, (.error | test("cancelled"))] | join("|")')" == "false|true" && "$(ticks)" == 0 ]] \
  && ok_t "TM5 a cancelled team task is a failed job: ok:false with the reason, no watch" \
  || bad_t "TM5 cancelled" "rc=$RC st=$(cat "$(STATE_F)") body=$(head -1 "$TMP/curl.bodies" 2>/dev/null)"

start_job ada "$TM_JOB"; STUB_PROJECTS="$PROJ" STUB_TS_SEQ="in_progress" FIRST_JOB_TASK_WAIT_SECS=100 run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(jq -r .status "$(STATE_F)")" == failed && "$(cat "$TMP/ts.n")" -le 6 ]] \
  && grep -q 'in time' <<<"$(head -1 "$TMP/curl.bodies" | jq -r .error)" \
  && ok_t "TM6 a team task still open past the wait (from when it was filed) ends as failed, bounded" \
  || bad_t "TM6 deadline" "rc=$RC ts=$(cat "$TMP/ts.n" 2>/dev/null) body=$(head -1 "$TMP/curl.bodies" 2>/dev/null)"

# ── RS: DIVE-10544 — a seat restarted mid-ask gets the job again ────────────
rs1_arm() {
  start_job ada 'Plan my week'
  STUB_SEAT=flip STUB_RESTART_AFTER=2 STUB_ASK=hang1 STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run ada "$TOKEN"
  [[ $RC -eq 0 && "$(cat "$TMP/ask.n")" == 2 && "$(jq -r .resent "$(STATE_F)")" == 1 && "$(jq -r .text "$REPLY_F")" == "$REPLY_TXT" ]] \
    && [[ "$(head -1 "$TMP/curl.bodies" | jq -r .ok)" == true && ! -e "$TMP/ta.n" ]] \
    && ! ls "$STATE_DIR/first-jobs"/.ask.* >/dev/null 2>&1
}
rs1_arm && ok_t "RS1 the seat restarts while the ask waits: that ask is ended, the job is sent again to the new session, its reply is the first message (resent:1 on the record, no temp left)" \
        || bad_t "RS1 restart re-send" "rc=$RC err=$ERR asks=$(cat "$TMP/ask.n" 2>/dev/null) st=$(cat "$(STATE_F)" 2>/dev/null)"
start_job ada 'Plan my week'; STUB_SEAT=churn STUB_ASK=hang run cmd_agent_first_job_run ada "$TOKEN"
[[ $RC -ne 0 && "$(cat "$TMP/ask.n")" == 4 && "$(jq -r '[.status, .resent] | join("|")' "$(STATE_F)")" == "failed|3" ]] \
  && grep -q 'restarted 3 times' <<<"$(jq -r .error "$(STATE_F)")" \
  && ok_t "RS2 a seat that keeps restarting is re-sent 3 times, then the job fails with that reason" \
  || bad_t "RS2 churn" "rc=$RC asks=$(cat "$TMP/ask.n" 2>/dev/null) st=$(cat "$(STATE_F)" 2>/dev/null)"

# ── W: wiring ────────────────────────────────────────────────────────────────
PJ=plugins/hosted/.claude-plugin/plugin.json
[[ "$(jq -c '[.fivedive.verbs[].name] | sort' "$PJ")" == '["calls","first-job","handover","partner","premium-team","reports"]' && "$(jq -r .version "$PJ")" == 0.7.3 ]] \
  && ok_t "W1 plugin.json 0.7.3 declares exactly the calls (DIVE-10481), first-job, handover (DIVE-9329), partner, premium-team (DIVE-9330) and reports (DIVE-11337) verbs" || bad_t "W1 manifest" "$(jq -c '.version, [.fivedive.verbs[].name]' "$PJ")"
reset; "$BIN" ada --token="$TOKEN" --job-b64="$(b64 'Plan my week')" >"$TMP/out" 2>&1; rc_start=$?
"$BIN" _run ada >"$TMP/out2" 2>&1; rc_run=$?
"$BIN" --help >"$TMP/out3" 2>&1; rc_help=$?
{ [[ -x "$BIN" && $rc_start -eq $E_PERMISSION && "$(sd_calls)" == 0 ]] && grep -q 'must run as root (5dive first-job)' "$TMP/out" \
  && [[ $rc_run -eq $E_USAGE ]] && grep -q 'usage: 5dive agent _first_job_run <name> <token>' "$TMP/out2" \
  && [[ $rc_help -eq 0 ]] && grep -q 'usage: 5dive agent first-job <name> --token=' "$TMP/out3"; } \
  && ok_t "W2 executed: '<args>' reaches the start (refused here: not root, no unit), '_run <args>' the unit's body, --help rc 0" \
  || bad_t "W2 entry" "start rc=$rc_start $(cat "$TMP/out") / run rc=$rc_run $(cat "$TMP/out2") / help rc=$rc_help"
! sed -n '/^# ==================== carried/,/^# ==================== end of carried body/p' "$BIN" | grep -v '^ *#' | grep -qw sudo \
  && [[ "$(sed -n '/^cmd_agent_first_job() {/,/^}/p;/^cmd_agent_first_job_run() {/,/^}/p' "$BIN" | grep -c '^  require_root$')" == 2 ]] \
  && ok_t "W3 both entry points require root, and the carried body never sudos" || bad_t "W3 root" ""
strip_task() { awk '/^# _first_job_task <token> <name> <job> <reply>/{skip=1} /^cmd_agent_first_job_run\(\) \{/{skip=0} !skip'; }
CARRIED=$(sed -n '/^# ==================== carried: core src\/cmd_agent_first_job.sh/,/^# ==================== end of carried body/{//!p}' "$BIN" | strip_task | sha256sum | cut -d' ' -f1)
{ [[ "$CARRIED" == 8f5cebcac6efa2af83d68e08fade96683c2ebf412977983caad1f4e260b33f11 ]] \
  && ! sed -n '/^# ==================== carried/,/^# ==================== end of carried body/p' "$BIN" | grep -qE 'INSERT INTO|sqlq|tasks_db_init|\bdb "'; } \
  && ok_t "W4 the carried body is core's src/cmd_agent_first_job.sh @ 2edbe6f9 plus DIVE-10544 (restart re-send, a lead's open task) and DIVE-11666 (the app chat, a queued question) byte for byte outside _first_job_task, and holds no SQL" \
  || bad_t "W4 carried body" "sha=$CARRIED"
[[ "$(jq -r '.plugins[] | select(.name=="hosted") | .source' .claude-plugin/marketplace.json)" == ./plugins/hosted ]] \
  && ok_t "W5 the marketplace lists hosted at ./plugins/hosted" || bad_t "W5 marketplace entry" ""

# ── NC1: the idempotency check can go red ────────────────────────────────────
sed 's/set -o noclobber; //' "$BIN" >"$TMP/mutant.sh"
if grep -q 'set -o noclobber' "$TMP/mutant.sh"; then bad_t "NC1 mutation did not apply" ""
else
  ( source "$TMP/mutant.sh"; _first_job_is_root() { return 1; }; require_root() { :; }; _first_job_now() { cat "$TMP/clock"; }  # the copy re-defines all three
    reset; run cmd_agent_first_job ada --token="$TOKEN" --job-b64="$(b64 'Plan my week')"
    i1_arm ) && bad_t "NC1 a create without noclobber passes I1 — the check cannot go red" "" \
             || ok_t "NC1 a create without noclobber is CAUGHT by I1 (a second unit started)"
fi

# ── NC2: the task's restart check can go red ─────────────────────────────────
grep -v '^  \[\[ -n "\$ident" \]\] && { printf' "$BIN" >"$TMP/mutant2.sh"
if cmp -s "$BIN" "$TMP/mutant2.sh"; then bad_t "NC2 mutation did not apply" ""
else
  ( source "$TMP/mutant2.sh"; _first_job_is_root() { return 1; }; require_root() { :; }; _first_job_now() { cat "$TMP/clock"; }
    start_job ada 'Plan my week'; STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run ada "$TOKEN"
    TASK1="DIVE-$(rd_count)"; t2_arm ) >/dev/null \
    && bad_t "NC2 a run without the record's task check passes T2 — the check cannot go red" "" \
    || ok_t "NC2 a run without the record's task check is CAUGHT by T2 (a second task filed)"
fi

# ── NC3-NC5: DIVE-10544's checks can go red ──────────────────────────────────
nc_run() {  # <label> <mutant file> <arm fn> <what catching means>
  if cmp -s "$BIN" "$2"; then bad_t "$1 mutation did not apply" ""; return; fi
  ( source "$2"; _first_job_is_root() { return 1; }; require_root() { :; }; _first_job_now() { cat "$TMP/clock"; }
    "$3" ) >/dev/null 2>&1 \
    && bad_t "$1 the mutant passes — the check cannot go red" "" || ok_t "$1 $4"
}
sed 's/restarted=1; kill "\$apid" 2>\/dev\/null || true; break/:/' "$BIN" >"$TMP/mutant3.sh"
nc_run NC3 "$TMP/mutant3.sh" rs1_arm "a copy that never watches the seat is CAUGHT by RS1 (the job is not re-sent on restart)"
grep -v '^    \[\[ -n "\$ident" \]\] && { printf' "$BIN" >"$TMP/mutant4.sh"
nc_run NC4 "$TMP/mutant4.sh" tm2_arm "a copy without the record's open-task check is CAUGHT by TM2 (a restarted run files a second task)"
sed 's/^  if open=\$(_first_job_team_task /  if false \&\& open=$(_first_job_team_task /' "$BIN" >"$TMP/mutant5.sh"
nc_run NC5 "$TMP/mutant5.sh" tm1_arm "a copy that always asks is CAUGHT by TM1 (a lead's job is no open task)"

# ── A: DIVE-11666, no Telegram bot → the agent's chat in the 5dive app ───────
EV=/server/messages/event
ev_n() { grep -c "$EV\$" "$TMP/curl.urls" 2>/dev/null; }
a1_arm() {
  start_job bob 'Check my site'; STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run bob "$TOKEN"
  [[ $RC -eq 0 && "$(tr '\n' ' ' <"$TMP/curl.urls")" == "https://api.5dive.com$EV https://api.5dive.com/server/first-jobs/done " ]] \
    && [[ "$(head -1 "$TMP/curl.bodies")" == "$(jq -cn --arg b "$REPLY_TXT" --arg k "fj-$TOKEN" '{agent:"bob", body:$b, metadata:{reply_key:$k}}')" ]]
}
a1_arm && ok_t "A1 no bot: the reply, verbatim, is bob's message in the app chat (keyed by the token), then the done report" \
       || bad_t "A1 app chat" "rc=$RC err=$ERR urls=$(cat "$TMP/curl.urls") bodies=$(cat "$TMP/curl.bodies")"
{ grep -qF 'sent to your owner in your chat with them in the 5dive app as your first message' "$TMP/ask.prompt" && ! grep -q Telegram "$TMP/ask.prompt"; } \
  && ok_t "A2 ... and the prompt says so, with no word of Telegram" || bad_t "A2 prompt" "$(cat "$TMP/ask.prompt")"
jq -c '.status = "running"' "$(STATE_F)" >"$TMP/r" && mv "$TMP/r" "$(STATE_F)"
run cmd_agent_first_job_run bob "$TOKEN"
[[ $RC -eq 0 && "$(ev_n)" == 1 ]] && ok_t "A3 a restarted run does not post it twice" || bad_t "A3 restart" "rc=$RC n=$(ev_n)"
start_job ada 'Check my site'; run cmd_agent_first_job_run ada "$TOKEN"; a4=$(ev_n)
start_job bob 'Check my site'; mkdir -p "$TMP/connectors"; echo 'TELEGRAM_BOT_TOKEN=1:x' >"$TMP/connectors/telegram-bob.env"
run cmd_agent_first_job_run bob "$TOKEN"; a4+=" $(ev_n)"; a4p=$(grep -c 'in Telegram' "$TMP/ask.prompt"); rm -rf "$TMP/connectors"
[[ "$a4 $a4p" == "0 0 1" ]] && ok_t "A4 with a bot (its name in the registry, or its token file) nothing goes to the app chat and the prompt says Telegram" || bad_t "A4 bot" "$a4 $a4p"
start_job bob 'Check my site'; printf '409\n200\n' >"$TMP/http.seq"; D="$AGENT_HOME_ROOT/agent-bob/.claude/channels/dashboard"; mkdir -p "$D"
STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run bob "$TOKEN"
[[ $RC -eq 0 && "$(ls -A "$D/notice-outbox")" == "first-job-$TOKEN.json" && "$(jq -r '[.source,.chat_id,.text]|join("|")' "$D/notice-outbox/first-job-$TOKEN.json")" == "dashboard|dashboard|$REPLY_TXT" && "$(jq -r .appChat "$(STATE_F)")" == sealed ]] \
  && ok_t "A5 an encrypted chat (409): the reply goes to bob's own plugin to seal, no temp file left" || bad_t "A5 sealed" "rc=$RC err=$ERR $(ls -lA "$D/notice-outbox" 2>&1)"
start_job bob 'Check my site'; printf '400\n200\n' >"$TMP/http.seq"; run cmd_agent_first_job_run bob "$TOKEN"
[[ $RC -eq 0 && "$(jq -r '[.status, (.appChat // "none"), .task] | join("|")' "$(STATE_F)")" == "done|none|DIVE-1" && "$ERR" == *"did not reach the app chat (last HTTP 400)"* ]] \
  && ok_t "A6 the app refusing it costs only the chat message: the task and the done report still go, and the unit's log says so" || bad_t "A6 refused" "rc=$RC err=$ERR $(cat "$(STATE_F)")"
start_job bob "$TM_JOB"
STUB_PROJECTS="${PROJ//ada/bob}" STUB_TS_SEQ=done STUB_TS_RESULT="$TM_RES" run cmd_agent_first_job_run bob "$TOKEN"
{ [[ $RC -eq 0 && "$(head -1 "$TMP/curl.bodies" | jq -r .body)" == "$TM_RES" ]] && grep -qF "in your chat with them in the 5dive app as your team's first message" "$TMP/ta.body"; } \
  && ok_t "A7 a team lead with no bot: the same, with the team's result" || bad_t "A7 team" "rc=$RC err=$ERR bodies=$(cat "$TMP/curl.bodies") body=$(cat "$TMP/ta.body" 2>&1)"
sed 's/^    _first_job_has_bot "\$name" || _first_job_app_chat/    : || _first_job_app_chat/' "$BIN" >"$TMP/mutant6.sh"
nc_run NC6 "$TMP/mutant6.sh" a1_arm "a copy that never posts to the app chat is CAUGHT by A1"

# ── Q: DIVE-11666, the job reached an agent that was already in a turn ───────
q_n() { cat "$TMP/ask.n" 2>/dev/null || echo 0; }
q1_arm() {  # the live failure: an ask with no reply, the answer 90 s later
  start_job bob 'Check my site'
  STUB_ASK=queued STUB_ANSWER_AT=1000090 STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run bob "$TOKEN"
  [[ $RC -eq 0 && "$(q_n)" == 1 && "$(ev_n)" == 1 && "$(head -1 "$TMP/curl.bodies" | jq -r .body)" == "$REPLY_TXT" ]] \
    && [[ "$(jq -r '[.status, .appChat, (.error // "none")] | join("|")' "$(STATE_F)")" == "done|app|none" && "$(rd_count)" == 1 ]] \
    && [[ "$(sort -u "$TMP/cap.argv")" == "agent _capture bob --after-id=30900c1e" ]]
}
q1_arm && ok_t "Q1 an ask that returns empty, its answer 90 s later: that answer is in the app chat once, the agent was asked once, the record is not failed" \
       || bad_t "Q1 queued" "rc=$RC err=$ERR asks=$(q_n) posts=$(ev_n) st=$(cat "$(STATE_F)") $(cat "$TMP/curl.bodies")"
q2_arm() {  # <ask mode> <reason on the record>
  start_job bob 'Check my site'; STUB_ASK="$1" run cmd_agent_first_job_run bob "$TOKEN"
  [[ $RC -ne 0 && "$(q_n)" == 1 && "$(ev_n)" == 1 && "$(jq -r '[.status, .error] | join("|")' "$(STATE_F)")" == "failed|$2" ]] \
    && [[ "$(head -1 "$TMP/curl.bodies" | jq -r .body)" == "I could not finish your first job, «Check my site». Send it to me here and I will do it now." ]] \
    && [[ "$(tail -1 "$TMP/curl.bodies" | jq -r .ok)" == false && "$(rd_count)" == 0 ]]
}
q2_arm queued 'the agent did not answer in time' && (( $(cat "$TMP/clock") - 1000000 >= 1200 && $(cat "$TMP/clock") - 1000000 < 1300 )) \
  && ok_t "Q2 no answer ever comes: after 20 minutes the job is failed, asked once, and the owner is told in the app chat" \
  || bad_t "Q2 no answer" "rc=$RC asks=$(q_n) clock=$(cat "$TMP/clock") st=$(cat "$(STATE_F)") $(cat "$TMP/curl.bodies")"
q2_arm refused 'your AI plan ended' && [[ ! -e "$TMP/cap.argv" ]] && ok_t "Q3 its AI account refused the question: no wait, the reason on the record, the owner told" \
  || bad_t "Q3 refused" "rc=$RC st=$(cat "$(STATE_F)")"
start_job bob 'Check my site'; STUB_SEAT=flip STUB_RESTART_AFTER=4 STUB_ASK=queued1 STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run bob "$TOKEN"
[[ $RC -eq 0 && "$(q_n)" == 2 && "$(ev_n)" == 1 && "$(jq -r .resent "$(STATE_F)")" == 1 ]] \
  && ok_t "Q4 the agent restarts while the question is queued: its new session never saw it, so it is asked again, one post" \
  || bad_t "Q4 restart" "rc=$RC asks=$(q_n) posts=$(ev_n) st=$(cat "$(STATE_F)")"
start_job bob 'Check my site'; S="$AGENT_HOME_ROOT/agent-bob/.claude/projects/p"; mkdir -p "$S"; echo '{"content":"[5dive-msg from=first-job id=30900c1e tier=x] job"}' >"$S/a.jsonl"
STUB_ASK=unseen STUB_ANSWER_AT=1000030 STUB_REPLY="$REPLY_TXT" run cmd_agent_first_job_run bob "$TOKEN"; q5="$RC $(q_n) $(ev_n)"
start_job bob 'Check my site'; STUB_ASK=unseen run cmd_agent_first_job_run bob "$TOKEN"
[[ "$q5 / $RC $(q_n) $(ev_n)" == "0 1 1 / 0 2 1" ]] \
  && ok_t "Q5 'never appeared on its screen': waited for when the agent's session holds the question, asked again only when it does not" || bad_t "Q5 unseen" "$q5 / $RC $(q_n) $(ev_n)"
q6=$(printf '  > x <5dive-r:a1>\n</5dive-r:a1> — the\n ● <5dive-r:a1>\n    one\n      two\n\n    </5dive-r:a1>\n' | _first_job_fenced a1)
printf '<5dive-r:a1>\nhalf an ans' | _first_job_fenced a1 >/dev/null; q6b=$?
[[ "$q6" == $'one\n  two' && $q6b == 1 ]] && ok_t "Q6 the answer is read without the question's echo or the screen's indent; a half-written one is not an answer" || bad_t "Q6 markers" "[$q6] $q6b"
sed 's/^    if \[\[ "\$mid" =~ .*$/    if false; then/' "$BIN" >"$TMP/mutant7.sh"
nc_run NC7 "$TMP/mutant7.sh" q1_arm "a copy that does not wait for a queued question's answer is CAUGHT by Q1"

echo "-----"
echo "TESTS pass=$pass fail=$fail"
(( fail == 0 ))
