#!/usr/bin/env bash
# DIVE-11337: `5dive reports` finds a ready Market Publishers report for a
# Research team, through the API's /server/reports, with the box identity.
# Graded on the wire with the rig of tests/hosted_calls_unit.sh: a mock API on
# 127.0.0.1 records every request and answers what the arm sets.
# Arms:
#   1 search: the words reach GET /server/reports/search encoded as one q; the
#     list comes back without links; nothing that fits -> none.
#   2 suggest: POST /server/reports/<id>/suggest, the link comes back; an answer
#     with no link is an error; a non-digit id sends nothing.
#   3 each API answer maps to its status.
#   4 no box identity -> unavailable, no request.
#   5 a seat that cannot read the identity -> lead_only; with a grant it re-runs
#     the exact path as root.
#   6 the bearer never reaches curl's argv.
#   7 wiring.
# Run: bash tests/hosted_reports_unit.sh   (no root, no network beyond 127.0.0.1)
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

BIN=plugins/hosted/bin/reports
# shellcheck source=/dev/null
source "$BIN"
set +e

# Arms 5-6 put stubs on PATH: sudo (answers -l from STUB_SUDO_GRANT, records argv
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
run()    { ( JSON_MODE=0; cmd_reports "$@" ) 2>"$TMP/err"; }


R='{"id":7,"title":"Global HDPE Market 2025-2031","publisher":"LP Information","date":"September 2025","as_of_year":2025,"title_years":[2025,2031],"pages":85,"price":"US$ 3,660.00","link":"https://marketpublishers.com/report/a.html?utm_source=research-team"}'
st() { jq -r .data.status; }

# ── 1 search ─────────────────────────────────────────────────────────────────
answer 200 "{\"reports\":[$R]}"
out=$(run search bimodal 'hdpe & x' --json)
chk "1a found" found "$(st <<<"$out")"
chk "1b one GET, the words as one encoded q" "GET /server/reports/search?q=bimodal%20hdpe%20%26%20x" "$(lastreq '.method + " " + .path' | sed 's/+/%20/g')"
chk "1c one request" 1 "$(nreq)"
chk "1d box token as bearer" "Bearer box-tok-0000" "$(lastreq .auth)"
chk "1e title, price and years come back" "Global HDPE Market 2025-2031|US\$ 3,660.00|2025" "$(jq -r '.data.reports[0] | "\(.title)|\(.price)|\(.as_of_year)"' <<<"$out")"
chk "1f no link in a search answer" 0 "$(grep -c 'marketpublishers.com' <<<"$out")"
out=$(run search hdpe)
chk "1g plain: no link either, and it says how to take one" "0 1" "$(grep -c 'marketpublishers.com' <<<"$out") $(grep -c '5dive reports suggest <id>' <<<"$out")"
answer 200 "{\"reports\":[$(jq -c '.date=null | .publisher=null | .pages=null | .price=null' <<<"$R")]}"
chk "1h a missing date says so, with the newest year" 1 "$(run search hdpe | grep -c 'publisher not listed · no reliable date, newest year in the title 2025 · pages not listed · price on the page')"
answer 200 '{"reports":[]}'
chk "1i nothing fits -> none" none "$(run search hdpe --json | st)"
answer 200 'not json'
chk "1j an answer that is not JSON -> none, never a made-up report" none "$(run search hdpe --json | st)"
answer 200 '{}'
( JSON_MODE=1; cmd_reports search ) >/dev/null 2>&1; rc=$?
chk "1k no words refused, nothing sent" "3 0" "$rc $(nreq)"

# ── 2 suggest ────────────────────────────────────────────────────────────────
answer 200 "{\"report\":$R}"
out=$(run suggest 7 --json)
chk "2a ready" ready "$(st <<<"$out")"
chk "2b POST /server/reports/7/suggest" "POST /server/reports/7/suggest" "$(lastreq '.method + " " + .path')"
chk "2c the link comes back" "https://marketpublishers.com/report/a.html?utm_source=research-team" "$(jq -r .data.report.link <<<"$out")"
chk "2d plain: the link on its own line" 1 "$(run suggest 7 | grep -c '^https://marketpublishers.com/report/a.html')"
answer 200 '{"report":{"id":7}}'
chk "2e no link in the answer -> error" error "$(run suggest 7 --json | st)"
answer 200 '{}'
( JSON_MODE=1; cmd_reports suggest '7/../x' ) >/dev/null 2>&1; rc=$?
chk "2f non-digit id refused, nothing sent" "3 0" "$rc $(nreq)"

# ── 3 the API's other answers ────────────────────────────────────────────────
answer 403 '{"error":"not_included"}'
chk "3a 403 -> not_included" "not_included not_included" "$(run search hdpe --json | st) $(run suggest 7 --json | st)"
answer 502 '{"error":"search_unavailable"}'
chk "3b 502 -> error" error "$(run search hdpe --json | st)"
chk "3c plain: say nothing about reports" 1 "$(run search hdpe | grep -c 'say nothing about reports')"
answer 429 '{"error":"Too many requests"}'; chk "3d 429 -> error" error "$(run search hdpe --json | st)"
answer 400 '{"error":"bad_query"}';         chk "3e 400 -> bad_query" bad_query "$(run search market --json | st)"
answer 404 '{"error":"not_found"}';         chk "3f 404 -> not_found" not_found "$(run suggest 9 --json | st)"

# ── 4 no box identity ────────────────────────────────────────────────────────
answer 200 '{}'
chk "4a unavailable" unavailable "$(FIVE_CONNECTORD_ENV="$TMP/none.env"; run search hdpe --json | st)"
chk "4b nothing sent" 0 "$(nreq)"

# ── 5 a seat that cannot read the identity ───────────────────────────────────
if (( EUID == 0 )); then
  ok_t "SKIP 5: root reads any file, so no unreadable identity can be staged"
else
  cp "$TMP/connectord.env" "$TMP/locked.env"; chmod 000 "$TMP/locked.env"
  chk "5a no grant -> lead_only" lead_only "$(FIVE_CONNECTORD_ENV="$TMP/locked.env" PATH="$TMP/stub:$PATH"; export STUB_SUDO_GRANT=0; run search hdpe --json | st)"
  out=$(FIVE_CONNECTORD_ENV="$TMP/locked.env" PATH="$TMP/stub:$PATH"; export STUB_SUDO_GRANT=1; run search hdpe china --json </dev/null)
  chk "5b with a grant: the exact path as root" "elevated -n /usr/local/bin/5dive reports search hdpe china --json" "$out $(tr '\n' ' ' <"$TMP/sudo.argv" | sed 's/ $//')"
  chk "5c nothing sent by the seat itself" 0 "$(nreq)"
fi

# ── 6 the bearer is never on argv ────────────────────────────────────────────
rm -f "$TMP/curl.argv"; answer 200 "{\"reports\":[$R]}"
chk "6a the wrapped curl ran" found "$(PATH="$TMP/stub:$PATH"; run search hdpe --json | st)"
chk "6b token not in curl argv" 0 "$(grep -c 'box-tok-0000' "$TMP/curl.argv")"

# ── 7 wiring ─────────────────────────────────────────────────────────────────
PJ=plugins/hosted/.claude-plugin/plugin.json
chk "7a plugin.json declares the reports verb" 1 "$(jq '[.fivedive.verbs[] | select(.name == "reports")] | length' "$PJ")"
chk "7b executed, core's --json mode -> envelope" "true found" "$(FIVEDIVE_JSON_MODE=1 "$BIN" search hdpe 2>/dev/null | jq -r '"\(.ok) \(.data.status)"')"
chk "7c the prelude is bin/calls's, byte for byte" "" "$(diff <(sed -n '/^# Error codes/,/^# =* end of prelude/p' plugins/hosted/bin/calls) <(sed -n '/^# Error codes/,/^# =* end of prelude/p' "$BIN"))"

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
(( FAIL == 0 ))
