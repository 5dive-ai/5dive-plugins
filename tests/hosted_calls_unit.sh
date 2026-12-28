#!/usr/bin/env bash
# DIVE-10481: moved here from 5dive-ai/5dive tests/calls_included_minutes_unit.sh
# (DIVE-10442, 5dive#1952, closed unmerged) with the verb (plugins/hosted/bin/calls).
# Arms 1-5 are unchanged; arm 6 grades who can call now that core gives standard
# seats no grant, arm 7 the bearer, arm 8 the plugin's wiring.
#
# `5dive calls` places the calls a plan includes through 5dive's phone account
# (the API's /server/calls, DIVE-10269) with the box identity.
#
# Graded on the wire: a mock API on 127.0.0.1 records the method, path, bearer
# and body of every request and answers with a status/body the arm sets.
# Arms:
#   1 allowance: ready / not_included / not_ready from the API's two booleans,
#     minutes passed through; bearer is the box token, GET /server/calls/allowance.
#   2 place: only the six named string fields reach the API (an extra key and a
#     non-string are dropped); each API answer maps to its status (200 placed,
#     400 bad_call+why, 402 week_used_up+resets_at, 403, 503, 502).
#   3 place refuses non-JSON stdin with NO request sent.
#   4 status: digits-only id reaches GET /server/calls/<id>; a non-digit id is
#     refused with no request; 404 -> not_found.
#   5 no box identity -> unavailable, no request.
#   6 a seat that cannot read the identity and holds no grant -> lead_only, no
#     request; with a grant it re-runs the exact path as root, the words on stdin.
#   7 the bearer never reaches curl's argv.
#   8 wiring: plugin.json declares `calls`, bin/calls is executable and answers
#     as an executable, the marketplace lists hosted.
# Run: bash tests/hosted_calls_unit.sh   (no root, no network beyond 127.0.0.1)
set -uo pipefail

TMP=""; SRV_PID=""
trap 'rc=$?; [[ -n "$SRV_PID" ]] && kill "$SRV_PID" 2>/dev/null; [[ -n "$TMP" ]] && rm -rf "$TMP"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

PASS=0; FAIL=0
ok_t()   { PASS=$((PASS+1)); printf 'ok   - %s\n' "$1"; }
fail_t() { FAIL=$((FAIL+1)); printf 'FAIL - %s\n' "$1"; }
chk()    { if [[ "$2" == "$3" ]]; then ok_t "$1"; else fail_t "$1 (expected '$2', got '$3')"; fi }

if ! command -v python3 >/dev/null || ! command -v curl >/dev/null; then
  ok_t "SKIP: no python3/curl on this host for the mock endpoint"
  printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"; exit 0
fi

TMP=$(mktemp -d)
mkdir -p "$TMP/reqs"
printf 'CONNECTORD_TOKEN=box-tok-0000\n' > "$TMP/connectord.env"
export FIVE_CONNECTORD_ENV="$TMP/connectord.env" FIVE_API_BASE_FILE="$TMP/no-api-base"
unset CONNECTORD_TOKEN

BIN=plugins/hosted/bin/calls
# shellcheck source=/dev/null
source "$BIN"
set +e

# Arms 6-7 put stubs on PATH: sudo (answers -l from STUB_SUDO_GRANT, records argv
# and stdin) and a curl wrapper that records argv and runs the real curl.
REAL_CURL=$(command -v curl)
mkdir -p "$TMP/stub"
cat >"$TMP/stub/sudo" <<STUB
#!/usr/bin/env bash
if [[ "\$2" == -l ]]; then [[ "\${STUB_SUDO_GRANT:-0}" == 1 ]]; exit; fi
printf '%s\n' "\$@" >"$TMP/sudo.argv"; cat >"$TMP/sudo.stdin"; echo elevated
STUB
cat >"$TMP/stub/curl" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$@" >>"$TMP/curl.argv"
exec "$REAL_CURL" "\$@"
STUB
chmod +x "$TMP/stub/sudo" "$TMP/stub/curl"

PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
python3 - "$TMP" "$PORT" >/dev/null 2>&1 <<'PY' &
import http.server, json, os, sys
d, port = sys.argv[1], int(sys.argv[2])
class H(http.server.BaseHTTPRequestHandler):
    def handle_any(self, method):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode() if n else ""
        i = len(os.listdir(os.path.join(d, "reqs")))
        with open(os.path.join(d, "reqs", "%03d.json" % i), "w") as f:
            json.dump({"method": method, "path": self.path,
                       "auth": self.headers.get("Authorization") or "", "body": body}, f)
        try: status = int(open(os.path.join(d, "status")).read().strip())
        except Exception: status = 200
        try: out = open(os.path.join(d, "answer")).read()
        except Exception: out = "{}"
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(out.encode())
    def do_GET(self): self.handle_any("GET")
    def do_POST(self): self.handle_any("POST")
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", port), H).serve_forever()
PY
SRV_PID=$!
export FIVE_API_BASE="http://127.0.0.1:$PORT"
for _ in $(seq 1 50); do curl -s "http://127.0.0.1:$PORT/" >/dev/null 2>&1 && break; sleep 0.1; done
rm -f "$TMP"/reqs/*

answer() { printf '%s' "$1" > "$TMP/status"; printf '%s' "$2" > "$TMP/answer"; rm -f "$TMP"/reqs/*; }
nreq()   { ls "$TMP/reqs" | wc -l | tr -d ' '; }
lastreq() { jq -r "$1" "$(ls -d "$TMP"/reqs/* | tail -1)"; }
run()    { ( JSON_MODE=0; cmd_calls "$@" ) 2>"$TMP/err"; }

# ── 1 allowance ──────────────────────────────────────────────────────────────
answer 200 '{"included":true,"ready":true,"limit_minutes":30,"used_minutes":18,"left_minutes":12,"left_seconds":720,"resets_at":"2026-12-14T00:00:00.000Z"}'
out=$(run allowance --json)
chk "1a allowance ready" ready "$(jq -r .data.status <<<"$out")"
chk "1b minutes left passed through" 12 "$(jq -r .data.left_minutes <<<"$out")"
chk "1c GET /server/calls/allowance" "GET /server/calls/allowance" "$(lastreq '.method + " " + .path')"
chk "1d box token as bearer" "Bearer box-tok-0000" "$(lastreq .auth)"
# 1k (DIVE-11001): box-api.env next to connectord.env -> its key is the bearer;
# every hosted verb carries the same read (structural, one line each).
printf 'BOX_API_TOKEN=box-api-1111\n' > "$TMP/box-api.env"
run allowance --json >/dev/null
chk "1k box-api.env there: its key is the bearer, not the dashboard key" "Bearer box-api-1111" "$(lastreq .auth)"
rm -f "$TMP/box-api.env"
for v in calls first-job handover partner premium-team reports; do
  chk "1k bin/$v reads box-api.env before connectord.env" 1 \
    "$(awk '/box-api.env/{k=NR} /s\/\^CONNECTORD_TOKEN=/{c=NR} END{print (k && c && k < c) ? 1 : 0}' "plugins/hosted/bin/$v")"
done
answer 200 '{"included":false,"ready":true,"limit_minutes":30,"used_minutes":0,"left_minutes":30,"left_seconds":1800,"resets_at":"x"}'
chk "1e not_included" not_included "$(run allowance --json | jq -r .data.status)"
answer 200 '{"included":true,"ready":false,"limit_minutes":30,"used_minutes":0,"left_minutes":30,"left_seconds":1800,"resets_at":"x"}'
chk "1f not_ready" not_ready "$(run allowance --json | jq -r .data.status)"
answer 500 '{"error":"boom"}'
chk "1g API error -> error" error "$(run allowance --json | jq -r .data.status)"

# ── 2 place ──────────────────────────────────────────────────────────────────
CALL='{"to":"+4930123456","owner_name":"Ana","goal":"ask the price of 1 t","opening_line":"Hallo, hier ist ein KI-Assistent für Ana.","facts":"","language":"de","extra":"x","bad":5}'
answer 200 '{"id":7,"max_seconds":720,"left_seconds":0,"resets_at":"r"}'
out=$(run place --json <<<"$CALL")
chk "2a placed" placed "$(jq -r .data.status <<<"$out")"
chk "2b id back" 7 "$(jq -r .data.id <<<"$out")"
chk "2c POST /server/calls" "POST /server/calls" "$(lastreq '.method + " " + .path')"
chk "2d only the six named fields reach the API" "facts,goal,language,opening_line,owner_name,to" \
  "$(lastreq .body | jq -r 'keys | join(",")')"
chk "2e words unchanged" "Hallo, hier ist ein KI-Assistent für Ana." "$(lastreq .body | jq -r .opening_line)"
answer 400 '{"error":"bad_call","why":"to: a phone number in international form"}'
out=$(run place --json <<<"$CALL")
chk "2f 400 -> bad_call" bad_call "$(jq -r .data.status <<<"$out")"
chk "2g why passed through" "to: a phone number in international form" "$(jq -r .data.why <<<"$out")"
answer 402 '{"error":"week_used_up","resets_at":"2026-12-14T00:00:00.000Z"}'
out=$(run place --json <<<"$CALL")
chk "2h 402 -> week_used_up" week_used_up "$(jq -r .data.status <<<"$out")"
chk "2i reset passed through" "2026-12-14T00:00:00.000Z" "$(jq -r .data.resets_at <<<"$out")"
answer 403 '{"error":"not_included"}';      chk "2j 403" not_included "$(run place --json <<<"$CALL" | jq -r .data.status)"
answer 503 '{"error":"calls_unavailable"}'; chk "2k 503" not_ready    "$(run place --json <<<"$CALL" | jq -r .data.status)"
answer 502 '{"error":"call_failed"}';       chk "2l 502" failed       "$(run place --json <<<"$CALL" | jq -r .data.status)"

answer 502 '{"error":"lines_busy","retry_after_seconds":60}'
out=$(run place --json <<<"$CALL")
chk "2m busy lines are not a failure" lines_busy "$(jq -r .data.status <<<"$out")"
chk "2n says when to try again" 60 "$(jq -r .data.retry_after_seconds <<<"$out")"
chk "2o says what to tell the owner" 1 "$(jq -r '.data.next' <<<"$out" | grep -c 'Tell the owner')"

# ── 9 the monthly minutes (DIVE-11960) ───────────────────────────────────────
answer 200 '{"included":true,"period":"month","countries":["US","CA"],"ready":true,"limit_minutes":30,"used_minutes":7,"left_minutes":23,"left_seconds":1380,"resets_at":"2027-01-01T00:00:00.000Z","top_up_minutes":4}'
out=$(run allowance --json)
chk "9a period, countries and the top-up reach the agent" 'ready month ["US","CA"] 4' "$(jq -r '.data | [.status, .period, (.countries|tojson), .top_up_minutes] | join(" ")' <<<"$out")"
chk "9b said as a month, with where they ring" 1 "$(run allowance | grep -c '23 of 30 call minutes left this month .*US and Canada')"
answer 200 '{"included":true,"ready":true,"limit_minutes":30,"used_minutes":18,"left_minutes":12,"left_seconds":720,"resets_at":"r"}'
chk "9c an older API reads as a week with no country rule" "week null 0" "$(run allowance --json | jq -r '.data | [.period, (.countries|tojson), .top_up_minutes] | join(" ")')"
answer 402 '{"error":"week_used_up","period":"month","why":"this month\u0027s call minutes are used up","resets_at":"2027-01-01T00:00:00.000Z","top_up_minutes":4}'
out=$(run place --json <<<"$CALL")
chk "9d a spent month: the period, the day and what the top-up could pay" "week_used_up month 2027-01-01T00:00:00.000Z 4" "$(jq -r '.data | [.status, .period, .resets_at, .top_up_minutes] | join(" ")' <<<"$out")"
chk "9e in words too" 1 "$(run place <<<"$CALL" | grep -c "this month's call minutes are used up; they reset 2027-01-01")"
answer 400 '{"error":"bad_call","reason":"country","why":"to: US and Canada only"}'
chk "9f the reason for a no" "bad_call country" "$(run place --json <<<"$CALL" | jq -r '.data | [.status, .reason] | join(" ")')"
answer 200 '{"id":8,"max_seconds":240,"left_seconds":0,"resets_at":"r","top_up_minutes":4}'
out=$(run place --json <<<"$(jq -c '. + {use_top_up:"yes"}' <<<"$CALL")")
chk "9g the owner's yes to the top-up reaches the API" yes "$(lastreq .body | jq -r .use_top_up)"
chk "9h and the minutes it took come back" 4 "$(jq -r .data.top_up_minutes <<<"$out")"

# ── 3 bad stdin ──────────────────────────────────────────────────────────────
answer 200 '{}'
( JSON_MODE=1; cmd_calls place <<<"not json" ) >/dev/null 2>&1; rc=$?
chk "3a non-JSON refused (non-zero)" 1 "$(( rc != 0 ))"
chk "3b nothing sent" 0 "$(nreq)"
( JSON_MODE=1; cmd_calls place <<<'["+49"]' ) >/dev/null 2>&1; rc=$?
chk "3c a JSON array refused" 1 "$(( rc != 0 ))"
chk "3d nothing sent" 0 "$(nreq)"

# ── 4 status ─────────────────────────────────────────────────────────────────
answer 200 '{"id":7,"status":"ended","ended_reason":"customer-ended-call","summary":"Price 400 EUR/t.","transcript":"...","recording_url":"https://rec.example/7.wav","seconds":95}'
out=$(run status 7 --json)
chk "4a GET /server/calls/7" "GET /server/calls/7" "$(lastreq '.method + " " + .path')"
chk "4b call_status" ended "$(jq -r .data.call_status <<<"$out")"
chk "4c summary" "Price 400 EUR/t." "$(jq -r .data.summary <<<"$out")"
chk "4c2 the recording's link (DIVE-11355)" "https://rec.example/7.wav" "$(jq -r .data.recording_url <<<"$out")"
answer 200 '{}'
( JSON_MODE=1; cmd_calls status '7/../../x' ) >/dev/null 2>&1; rc=$?
chk "4d non-digit id refused" 1 "$(( rc != 0 ))"
chk "4e nothing sent" 0 "$(nreq)"
answer 404 '{"error":"not_found"}'
chk "4f 404 -> not_found" not_found "$(run status 9 --json | jq -r .data.status)"

# ── 5 no box identity ────────────────────────────────────────────────────────
answer 200 '{}'
out=$(FIVE_CONNECTORD_ENV="$TMP/none.env"; run allowance --json)
chk "5a unavailable" unavailable "$(jq -r .data.status <<<"$out")"
chk "5b nothing sent" 0 "$(nreq)"

# ── 6 who can call: a seat that cannot read the identity ─────────────────────
if (( EUID == 0 )); then
  ok_t "SKIP 6: root reads any file, so no unreadable identity can be staged"
else
  cp "$TMP/connectord.env" "$TMP/locked.env"; chmod 000 "$TMP/locked.env"
  answer 200 '{}'
  out=$(FIVE_CONNECTORD_ENV="$TMP/locked.env" PATH="$TMP/stub:$PATH"; export STUB_SUDO_GRANT=0; run allowance --json)
  chk "6a no grant -> lead_only" lead_only "$(jq -r .data.status <<<"$out")"
  chk "6b nothing sent" 0 "$(nreq)"
  out=$(FIVE_CONNECTORD_ENV="$TMP/locked.env" PATH="$TMP/stub:$PATH"; export STUB_SUDO_GRANT=0; run place <<<"$CALL")
  chk "6c lead_only says hand it to the lead" 1 "$(grep -c 'hand the call request to your lead' <<<"$out")"
  rm -f "$TMP/sudo.argv" "$TMP/sudo.stdin"
  out=$(FIVE_CONNECTORD_ENV="$TMP/locked.env" PATH="$TMP/stub:$PATH"; export STUB_SUDO_GRANT=1; run place --json <<<"$CALL")
  chk "6d with a grant: re-run as root" elevated "$out"
  chk "6e the exact path a grant would name" "-n /usr/local/bin/5dive calls place --json" "$(tr '\n' ' ' <"$TMP/sudo.argv" | sed 's/ $//')"
  chk "6f the filtered words go over on stdin" "facts,goal,language,opening_line,owner_name,to" "$(jq -r 'keys | join(",")' "$TMP/sudo.stdin")"
  chk "6g nothing sent by the seat itself" 0 "$(nreq)"
fi

# ── 7 the bearer is never on argv ────────────────────────────────────────────
rm -f "$TMP/curl.argv"
answer 200 '{"included":true,"ready":true,"limit_minutes":30,"used_minutes":0,"left_minutes":30,"left_seconds":1800,"resets_at":"r"}'
out=$(PATH="$TMP/stub:$PATH"; run allowance --json)
chk "7a the wrapped curl ran" ready "$(jq -r .data.status <<<"$out")"
chk "7b token not in curl argv" 0 "$(grep -c 'box-tok-0000' "$TMP/curl.argv")"
chk "7c token still reached the API" "Bearer box-tok-0000" "$(lastreq .auth)"

# ── 8 wiring ─────────────────────────────────────────────────────────────────
PJ=plugins/hosted/.claude-plugin/plugin.json
chk "8a plugin.json declares the calls verb" 1 "$(jq '[.fivedive.verbs[] | select(.name == "calls")] | length' "$PJ")"
chk "8b verb capability declared" 1 "$(jq '[.fivedive.capabilities[] | select(. == "verb")] | length' "$PJ")"
chk "8c bin/calls is executable" 1 "$([[ -x "$BIN" ]] && echo 1 || echo 0)"
answer 200 '{"included":true,"ready":false,"limit_minutes":30,"used_minutes":0,"left_minutes":30,"left_seconds":1800,"resets_at":"r"}'
out=$(FIVEDIVE_JSON_MODE=1 "$BIN" allowance 2>/dev/null)
chk "8d executed, core's --json mode -> envelope" "true not_ready" "$(jq -r '"\(.ok) \(.data.status)"' <<<"$out")"
"$BIN" status nope >/dev/null 2>&1; rc=$?
chk "8e executed, a bad id exits 3 (validation)" 3 "$rc"
chk "8f the marketplace lists hosted" 1 "$(jq '[.plugins[] | select(.name == "hosted")] | length' .claude-plugin/marketplace.json)"

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
(( FAIL == 0 ))
