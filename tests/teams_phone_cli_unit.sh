#!/usr/bin/env bash
# DIVE-9956 — `5dive agent teams phone connect|status|call|interpret|disconnect`, against
# a stubbed 5dive, bun and systemctl. Root, as connect writes another user's
# 0600 file and refuses anyone else: sudo bash tests/teams_phone_cli_unit.sh
#
# Each arm grades what connect ASKED of core, Microsoft and systemd (recorded
# by the stubs), not only what it printed.
set -uo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root: sudo bash $0" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$ROOT/plugins/teams/bin/teams"
W=$(mktemp -d); trap 'rm -rf "$W"; [[ -n "${SRV:-}" ]] && kill "$SRV" 2>/dev/null' EXIT
PASS=0 FAIL=0
ok()  { PASS=$((PASS + 1)); echo "  ok   $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  FAIL $1"; [[ -n "${2:-}" ]] && sed 's/^/       /' <<<"$2"; }

RA=11111111-2222-3333-4444-555555555555
TEN=22222222-2222-3333-4444-555555555555
ACSID=33333333-2222-3333-4444-555555555555
ME="${SUDO_USER:-root}"
CONN_VAL="endpoint=https://fixture.communication.azure.com/;accesskey=Zml4dHVyZQ=="
KEY_VAL="fixture-voice-key-0001"

mkdir -p "$W/home/agent-max/.claude" "$W/conn" "$W/lib" "$W/units"
chmod 755 "$W" "$W/home" "$W/home/agent-max"; chown "$ME" "$W/home/agent-max" "$W/home/agent-max/.claude"
echo "FIVE_DOMAIN=box.example.com" >"$W/prov.env"

cat >"$W/5dive" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
case "$1 $2" in
  "agent info") [[ "$3" == max ]] || exit 4; echo '{"ok":true,"data":{"name":"max","type":"claude","channels":"telegram"}}' ;;
  "route ls") [[ -f "$STUB_ROUTED" ]] && { echo "teams-phone-max 40001 root"; echo "teams-max 39999 root"; } ;;
  "route add") touch "$STUB_ROUTED" ;;
  "route rm") rm -f "$STUB_ROUTED" ;;
esac
exit 0
STUB
# bun: only assign.ts is ever run by connect. Records argv and whether the key
# came in the environment; fails when $W/assign-fail exists.
cat >"$W/bun" <<'STUB'
#!/usr/bin/env bash
echo "argv: $*" >>"$BUN_LOG"
[[ -n "${ACS_CONNECTION_STRING:-}" ]] && echo "env-key: yes" >>"$BUN_LOG"
[[ -e "$BUN_FAIL" ]] && { echo "ACS PUT /access/teamsExtension → 403: not linked" >&2; exit 1; }
echo assigned
STUB
cat >"$W/systemctl" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$SYSCTL_LOG"
STUB
chmod +x "$W/5dive" "$W/bun" "$W/systemctl"

export STUB_LOG="$W/log" STUB_ROUTED="$W/routed" BUN_LOG="$W/bun.log" BUN_FAIL="$W/assign-fail" SYSCTL_LOG="$W/sysctl.log"
export TEAMS_5DIVE_BIN="$W/5dive" TEAMS_CONNECTORS_DIR="$W/conn" TEAMS_PROVISIONING="$W/prov.env" AGENT_HOME_ROOT="$W/home" \
  TEAMS_AGENT_USER="$ME" TEAMS_PHONE_LIB_DIR="$W/lib" TEAMS_SYSTEMD_DIR="$W/units" TEAMS_PHONE_BUN="$W/bun" TEAMS_SYSTEMCTL="$W/systemctl" \
  FIVE_LOCAL_ONLY_FILE="$W/local-only"
CFG="$W/home/agent-max/.claude/channels/teams/phone.json"
ARGS=(phone connect max --number=+12065550199 --resource-account=$RA --tenant-id=$TEN --acs-resource-id=$ACSID --hook-url=https://box.example.com/hooks/phone-ab12)

echo "teams phone CLI"

out=$(bash "$BIN" phone connect max --number=+12065550199 --acs-connection-string=x 2>&1); rc=$?
[[ $rc -eq 3 && "$out" == *"never arguments"* ]] && ok "a key passed as an argument is refused" || bad "key arg (rc=$rc)" "$out"

out=$(bash "$BIN" phone connect max --number=12065550199 --resource-account=$RA --tenant-id=$TEN --acs-resource-id=$ACSID 2>&1); rc=$?
[[ $rc -eq 3 && "$out" == *"+E.164"* ]] && ok "a number without + is refused" || bad "number (rc=$rc)" "$out"

: >"$W/log"
out=$(bash "$BIN" "${ARGS[@]}" --task=DIVE-1 2>&1); rc=$?
[[ $rc -eq 6 ]] && grep -q -- "task need DIVE-1 --type=secret --secret-key=ACS_CONNECTION_STRING,OPENAI_API_KEY --connector=teams-phone-max" "$W/log" \
  && ok "no keys yet: one secret link asks for both, into teams-phone-max" || bad "secret link (rc=$rc)" "$out$(cat "$W/log")"

printf 'ACS_CONNECTION_STRING="%s"\nOPENAI_API_KEY=%s\n' "$CONN_VAL" "$KEY_VAL" >"$W/conn/teams-phone-max.env"

out=$(bash "$BIN" "${ARGS[@]}" 2>&1 </dev/null); rc=$?
[[ $rc -eq 3 && "$out" == *"stdin"* ]] && ok "no webhook secret: refused, it must come on stdin" || bad "hook secret (rc=$rc)" "$out"

touch "$W/assign-fail"; : >"$W/log"
out=$(printf 'hooksecret-0123456789abcdef\n' | bash "$BIN" "${ARGS[@]}" --hook-secret-from-stdin 2>&1); rc=$?
[[ $rc -eq 3 && "$out" == *"Set-CsOnlineApplicationInstance"* && ! -e "$CFG" ]] && ! grep -q "^route add" "$W/log" \
  && ok "Microsoft refuses the link: says the PowerShell step, publishes and writes nothing" || bad "assign fail (rc=$rc)" "$out"
rm -f "$W/assign-fail"; : >"$W/bun.log"

: >"$W/log"
echo "Answer for Acme Dental. Book check-ups." >"$W/ins.txt"
out=$(printf 'hooksecret-0123456789abcdef\n' | bash "$BIN" "${ARGS[@]}" --hook-secret-from-stdin --instructions-file="$W/ins.txt" 2>&1); rc=$?
if [[ $rc -eq 0 ]]; then ok "connect succeeds"; else bad "connect (rc=$rc)" "$out"; fi
grep -q "^route add teams-phone-max --port=4" "$W/log" && ok "publishes teams-phone-max on its own port" || bad "route" "$(cat "$W/log")"
[[ "$(grep -c '^argv: ' "$W/bun.log")" == 1 ]] && grep -q "^argv: $ROOT/plugins/teams/phone/assign.ts $TEN $RA$" "$W/bun.log" && grep -q "env-key: yes" "$W/bun.log" \
  && ok "links the resource account with the key in the environment, never in argv" || bad "assign call" "$(cat "$W/bun.log")"
! grep -q "fixture" "$W/bun.log" && ok "no key value reaches argv" || bad "key in argv" "$(cat "$W/bun.log")"
st=$(stat -c '%a %U' "$CFG" 2>/dev/null)
[[ "$st" == "600 $ME" ]] && ok "phone.json is 0600 and the agent's" || bad "phone.json mode ($st)"
pt=$(jq -r .path_token "$CFG"); ct=$(jq -r .control_token "$CFG")
[[ "$pt" =~ ^[0-9a-f]{48}$ && "$ct" =~ ^[0-9a-f]{48}$ && "$pt" != "$ct" ]] && ok "two distinct 48-hex tokens" || bad "tokens ($pt / $ct)"
jq -e --arg c "$CONN_VAL" --arg k "$KEY_VAL" '.acs_connection_string == $c and .openai_api_key == $k and .task_hook_secret == "hooksecret-0123456789abcdef"
  and .number == "+12065550199" and .public_url == "https://teams-phone-max.box.example.com" and (.instructions | startswith("Answer for Acme Dental"))' "$CFG" >/dev/null \
  && ok "settings carry the keys (quotes stripped), number, public name and the agent's instructions" || bad "settings" "$(jq 'del(.acs_connection_string,.openai_api_key,.task_hook_secret)' "$CFG")"
[[ "$out" == *"https://teams-phone-max.box.example.com/p/$pt/incoming"* && "$out" == *"data.to.rawId"*"$RA"* ]] \
  && ok "prints the Event Grid address (with its token) and the per-number filter" || bad "event grid line" "$out"
[[ "$out" != *"fixture-voice"* && "$out" != *"accesskey"* && "$out" != *"hooksecret"* && "$out" != *"$ct"* ]] && ok "no key, webhook secret or control token is printed" || bad "secret printed" "$out"
u="$W/units/5dive-teams-phone@.service"
grep -q "^User=agent-%i$" "$u" && grep -q "^ExecStart=$W/bun $W/lib/server.ts$" "$u" && ok "unit runs the copied bridge as the agent" || bad "unit" "$(cat "$u")"
[[ -f "$W/lib/server.ts" && -f "$W/lib/acs.ts" && -f "$W/lib/jwt.ts" && -f "$W/lib/realtime.ts" ]] && ok "bridge copied to the stable lib dir" || bad "lib copy" "$(ls "$W/lib")"
grep -q "^restart 5dive-teams-phone@max$" "$W/sysctl.log" && grep -q "^enable 5dive-teams-phone@max$" "$W/sysctl.log" && ok "enabled at boot and started" || bad "systemctl" "$(cat "$W/sysctl.log")"

: >"$W/log"
out=$(bash "$BIN" phone connect max 2>&1); rc=$?
[[ $rc -eq 0 && "$(jq -r .path_token "$CFG")" == "$pt" && "$(jq -r .task_hook_secret "$CFG")" == "hooksecret-0123456789abcdef" ]] && ! grep -q "^route add" "$W/log" \
  && ok "re-run with no flags keeps number, tokens, webhook and route" || bad "re-run (rc=$rc)" "$out$(cat "$W/log")"

out=$(bash "$BIN" phone status max --json 2>&1)
jq -e '.data.connected == "true" and .data.number == "+12065550199"' <<<"$out" >/dev/null && ok "status --json" || bad "status" "$out"
[[ "$out" != *"$pt"* ]] && ok "status never shows the line's token" || bad "status shows token" "$out"

# call: a stand-in for the bridge's control route on the configured port.
port=$(jq -r .port "$CFG")
cat >"$W/srv.py" <<'PY'
import http.server, json, sys
TOK, PORT, LOG = sys.argv[1], int(sys.argv[2]), sys.argv[3]
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('content-length', 0)))
        open(LOG, 'a').write(self.path + ' ' + body.decode() + '\n')
        if self.headers.get('x-control-token') != TOK:
            self.send_response(404); self.end_headers(); return
        b = json.loads(body)
        ok = b.get('to', '').startswith('+')
        self.send_response(200 if ok else 400); self.send_header('content-type', 'application/json'); self.end_headers()
        self.wfile.write(json.dumps({'ok': True, 'data': {'session': 's1'}} if ok else {'ok': False, 'error': {'message': 'busy'}}).encode())
    def log_message(self, *a): pass
http.server.HTTPServer(('127.0.0.1', PORT), H).serve_forever()
PY
python3 -I "$W/srv.py" "$ct" "$port" "$W/srv.log" & SRV=$!
for _ in $(seq 50); do curl -s -m 1 -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.1; done
out=$(bash "$BIN" phone call max +66212345678 --brief="Book a table for four on Friday at 8" --language=Thai 2>&1); rc=$?
[[ $rc -eq 0 && "$out" == *"Calling +66212345678"* ]] && grep -q '^/control/call {"to":"+66212345678","brief":"Book a table for four on Friday at 8","language":"Thai"}' "$W/srv.log" \
  && ok "call hands the number, brief and language to the line with the control token" || bad "call (rc=$rc)" "$out$(cat "$W/srv.log" 2>/dev/null)"
out=$(bash "$BIN" phone call max 66212345678 --brief=x 2>&1); rc=$?
[[ $rc -eq 3 ]] && ok "call refuses a number without +" || bad "call number (rc=$rc)" "$out"
out=$(bash "$BIN" phone call max +66212345678 2>&1); rc=$?
[[ $rc -eq 2 ]] && ok "call needs a brief" || bad "call brief (rc=$rc)" "$out"
# interpret (DIVE-10455): the owner's number, the other side's and both languages.
out=$(bash "$BIN" phone interpret max +8613800138000 --owner=+66812345678 --their-language=Chinese 2>&1); rc=$?
[[ $rc -eq 0 && "$out" == *"English ⇄ Chinese"* ]] && grep -q '^/control/interpret {"owner":"+66812345678","to":"+8613800138000","owner_language":"English","their_language":"Chinese"}' "$W/srv.log" \
  && ok "interpret hands both numbers and both languages to the line (owner's defaults to English)" || bad "interpret (rc=$rc)" "$out$(cat "$W/srv.log" 2>/dev/null)"
out=$(bash "$BIN" phone interpret max +8613800138000 --their-language=Chinese 2>&1); rc=$?
[[ $rc -eq 2 ]] && ok "interpret needs the owner's number" || bad "interpret owner (rc=$rc)" "$out"
out=$(bash "$BIN" phone interpret max +8613800138000 --owner=66812345678 --their-language=Chinese 2>&1); rc=$?
[[ $rc -eq 3 ]] && ok "interpret refuses an owner number without +" || bad "interpret owner number (rc=$rc)" "$out"
kill "$SRV" 2>/dev/null; SRV=""

touch "$W/local-only"
out=$(printf 'x%.0s' {1..20} | bash "$BIN" phone connect max 2>&1); rc=$?
[[ $rc -eq 10 && "$out" == *"local-only allow teams"* ]] && ok "an offline server refuses unless Teams is opened" || bad "offline (rc=$rc)" "$out"
rm -f "$W/local-only"

: >"$W/log"; : >"$W/sysctl.log"
out=$(bash "$BIN" phone disconnect max 2>&1); rc=$?
[[ $rc -eq 0 && ! -e "$CFG" ]] && grep -q "^route rm teams-phone-max$" "$W/log" && grep -q "^disable --now 5dive-teams-phone@max$" "$W/sysctl.log" \
  && ok "disconnect stops the line, unpublishes it and removes the settings" || bad "disconnect (rc=$rc)" "$out$(cat "$W/log" "$W/sysctl.log")"

echo "teams phone CLI: $PASS pass, $FAIL fail"
[[ $FAIL -eq 0 ]]
