#!/usr/bin/env bash
# TIER: core — needs root (re-runs itself with sudo -n); no network, GitHub is a local stand-in.
# DIVE-11640, DIVE-11682. `5dive push`: git runs as the calling account, root only holds the credential.
# Drives cmd_push_do end to end as REAL root, for a checkout a plain account owns.
set -uo pipefail
if [[ $EUID -ne 0 ]]; then
  sudo -n true 2>/dev/null || { echo "FAIL - this harness needs root (sudo -n) and has none; nothing was graded"; exit 1; }
  exec sudo -n bash "$0" "$@"
fi
cd "$(dirname "$0")/.."; SRC=src
CUID="${SUDO_UID:-65534}"; [[ "$CUID" != 0 ]] || CUID=65534; export SUDO_UID="$CUID"
CUSER=$(getent passwd "$CUID" | cut -d: -f1)
TMP="$(mktemp -d /tmp/push-caller.XXXXXX)"; chmod 755 "$TMP"
trap 'rc=$?; [[ -n "${HTTPD:-}" ]] && kill "$HTTPD" 2>/dev/null; rm -rf "$TMP"; echo "HARNESS-RC=$rc"' EXIT
for f in header.sh lib/error_codes.sh lib/output.sh lib/validation.sh lib/agent_setup.sh lib/state.sh \
         lib/broker.sh lib/audit.sh lib/registry.sh lib/tasks_db.sh lib/actor.sh cmd_task.sh cmd_push.sh; do . "$SRC/$f"; done
set +e
STATE_DIR="$TMP/state"; TASKS_DIR="$STATE_DIR/tasks"; TASKS_DB="$TASKS_DIR/tasks.db"; JSON_MODE=0
GATE_PROOF_KEY="$STATE_DIR/gate-proof.key"; GATE_PROOF_ENFORCE="$STATE_DIR/gate-proof.enforce"
mkdir -p "$TASKS_DIR"; printf '%064d\n' 11640 > "$GATE_PROOF_KEY"; tasks_db_init
PASS=0; FAIL=0
ok_t(){ PASS=$((PASS+1)); echo "ok   - $1"; }; bad_t(){ FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
AUTHOR='Ada Lovelace <ada@example.com>'
export PII_GUARD_HOME="$TMP/pii"; mkdir "$PII_GUARD_HOME"; cp scripts/pii-scan.sh "$PII_GUARD_HOME/"
printf '%s' 'planted-pii@example.com' | sha256sum | cut -d' ' -f1 > "$PII_GUARD_HOME/pii-denylist.txt"
openssl genrsa -out "$TMP/app.pem" 2048 2>/dev/null; chmod 600 "$TMP/app.pem"
printf "GITHUB_APP_ID=1\nGITHUB_APP_INSTALLATION_ID=42\nGITHUB_APP_PRIVATE_KEY_FILE=%s\nGITHUB_APP_COMMIT_AUTHOR='%s'\n" "$TMP/app.pem" "$AUTHOR" > "$TMP/app.env"
export GITHUB_APP_ENV="$TMP/app.env"
as(){ runuser -u "$CUSER" -- env HOME="$TMP/home" "$@"; }
install -d -o "$CUSER" "$TMP/home" "$TMP/ran"
G0(){ command git -c user.name=t -c user.email=t@example.com "$@"; }
seed_task(){ local id sig; db "INSERT INTO tasks(ident,project_key,title,status,assignee,kind,body,need_type,need_answered_at,need_answer,need_answered_by,need_answered_uid) VALUES($(sqlq "$1"),'dive','t','in_progress','dev','standard',$(sqlq "Branch: $2"),'approval','2026-11-24 00:00:00','approve','human:test',1000);"
  id=$(db "SELECT id FROM tasks WHERE ident=$(sqlq "$1");"); sig=$(_gate_closure_sign "$id" approval approve human:test "2026-11-24 00:00:00" 1000); db "UPDATE tasks SET need_answer_sig=$(sqlq "$sig") WHERE id=${id};"; }
# GitHub: a bare repo with uploadpack filters on, as the real one has.
G0 init -q --bare -b main "$TMP/target.git"; G0 -C "$TMP/target.git" config uploadpack.allowFilter true; G0 -C "$TMP/target.git" config uploadpack.allowAnySHA1InWant true
G0 init -q --bare -b main "$TMP/elsewhere.git"
G0 init -q -b main "$TMP/seed"; printf 'one\ntwo\n' > "$TMP/seed/f"; G0 -C "$TMP/seed" add f; G0 -C "$TMP/seed" commit -q -m base --author='Old Hand <old@example.com>'; G0 -C "$TMP/seed" push -q "$TMP/target.git" main; chown -R "$CUSER" "$TMP/seed"
new_work(){ # <dir> [text]
  install -d -o "$CUSER" "$TMP/$1"; as git clone -q "file://$TMP/seed" "$TMP/$1" || { echo "FAIL - fixture $1"; exit 1; }; as git -C "$TMP/$1" checkout -q -b feat
  printf '%s\n' "${2:-three}" | as tee -a "$TMP/$1/f" >/dev/null; as git -C "$TMP/$1" -c user.name='Ada Lovelace' -c user.email=ada@example.com commit -qam "feat: ${1}"; }
prog(){ printf '#!/bin/sh\nid -u >> %s/ran/%s\n%s\n' "$TMP" "$1" "${2:-exit 0}" > "$TMP/p-$1"; chmod 755 "$TMP/p-$1"; echo "$TMP/p-$1"; }
ARGV="$TMP/argv.log"; : > "$ARGV"
# A server-wide setting that opens every new repo to its group, as some servers have.
printf '[core]\n\tsharedRepository = group\n' > "$TMP/system.gitconfig"; export GIT_CONFIG_SYSTEM="$TMP/system.gitconfig"
git(){ local -a a=("$@"); local i; for i in "${!a[@]}"; do
    [[ "${a[$i]}" == http.*extraheader=* ]] && echo "TOKEN-IN-ARGV" >> "$ARGV"
    [[ "${a[$i]}" == push && "${a[0]}" == -C && "${a[1]}" == /var/tmp/.5dive-push.* ]] && { find "${a[1]}" -type d | wc -l; find "${a[1]}" -perm /077; } > "$TMP/open"
    [[ "${a[$i]}" == https://github.com/acme/target.git ]] && a[$i]="file://$TMP/target.git"; done; command git "${a[@]}"; }
curl(){ local x data="" prev="" url=""; for x in "$@"; do [[ "$prev" == -d ]] && data="$x"; prev="$x"; [[ "$x" == https://* ]] && url="$x"; done
  case "$url" in */installation) echo '{"id":42}';; */access_tokens) cut -d. -f2 | tr '_-' '/+' | { base64 -di 2>/dev/null; echo; } >> "$TMP/jwt.log"; echo '{"token":"tok-secret"}';; *) return 22;; esac; }
N=0
push(){ N=$((N+1)); seed_task "DIVE-$N" feat; G0 -C "$TMP/target.git" update-ref -d refs/heads/feat 2>/dev/null
  out=$( ( _push_do_stdin_write "DIVE-$N" "$TMP/$1" feat https://github.com/acme/target.git "${2:-}" | cmd_push_do ) 2>&1 ); rc=$?; }
landed(){ local h; h=$(as git -C "$TMP/$1" rev-parse -q --verify feat) && [[ -n "$h" && "$(G0 -C "$TMP/target.git" rev-parse -q --verify refs/heads/feat)" == "$h" ]]; }
never_root(){ # <prog> <what>
  if [[ -e "$TMP/ran/$1" ]] && grep -qx 0 "$TMP/ran/$1"; then bad_t "$2 never runs as root" "ran as uid: $(sort -u "$TMP/ran/$1" | tr '\n' ' ')"; else ok_t "$2 never runs as root"; fi; }

new_work plain; push plain
{ [[ $rc -eq 0 ]] && landed plain; } && ok_t "a normal push lands, at the caller's sha" || bad_t "a normal push lands" "rc=$rc $out"
[[ -s "$ARGV" ]] && bad_t "the token is on no command line" "$(sort "$ARGV" | uniq -c)" || ok_t "the token is on no command line"

[[ "$(head -1 "$TMP/open" 2>/dev/null)" -gt 3 && "$(wc -l < "$TMP/open")" == 1 ]] && ok_t "root's clean repo is open to nobody, whatever the server's git config says" || bad_t "root's clean repo is open to nobody" "$(sed 1d "$TMP/open" | head -4)"

new_work hook; as mkdir -p "$TMP/hook/.git/hooks"
p=$(prog hook "cat > $TMP/ran/hook.in; echo \"\$1\" > $TMP/ran/hook.arg; env > $TMP/ran/hook.env"); as cp "$p" "$TMP/hook/.git/hooks/pre-push"; push hook
{ [[ $rc -eq 0 ]] && [[ "$(sort -u "$TMP/ran/hook" 2>/dev/null)" == "$CUID" ]]; } && ok_t "the checkout's pre-push hook runs, as the caller" || bad_t "the checkout's pre-push hook runs, as the caller" "rc=$rc uid=$(cat "$TMP/ran/hook" 2>/dev/null)"
grep -q "^refs/heads/feat $(as git -C "$TMP/hook" rev-parse feat) refs/heads/feat 0\{40\}$" "$TMP/ran/hook.in" 2>/dev/null && ok_t "…with the lines git push would give it" || bad_t "hook stdin" "$(cat "$TMP/ran/hook.in" 2>/dev/null)"
[[ -s "$TMP/ran/hook.env" ]] || bad_t "the hook's environment was recorded" "no file"
grep -qE 'extraheader|Authorization|GITHUB_APP|x-access|PII_GUARD' "$TMP/ran/hook.env" && bad_t "…and none of root's variables" "$(grep -oE '^[A-Z_0-9]+' "$TMP/ran/hook.env" | tr '\n' ' ')" || ok_t "…and none of root's variables"

: > "$TMP/jwt.log"; new_work slow; as cp "$(prog slow 'sleep 3')" "$TMP/slow/.git/hooks/pre-push"; push slow
mapfile -t iat < <(grep -oE '"iat":[0-9]+' "$TMP/jwt.log" | cut -d: -f2)
{ [[ $rc -eq 0 && ${#iat[@]} == 2 ]] && (( iat[1] - iat[0] >= 3 )); } && ok_t "the sign-in for the push is made after the hook, however long it took" || bad_t "the sign-in for the push is made after the hook" "rc=$rc iat=${iat[*]:-none}"

new_work refuse; as cp "$(prog refuse 'exit 1')" "$TMP/refuse/.git/hooks/pre-push"; push refuse
{ [[ $rc -ne 0 ]] && ! G0 -C "$TMP/target.git" rev-parse -q --verify refs/heads/feat >/dev/null; } && ok_t "a hook that refuses stops the push" || bad_t "a hook that refuses stops the push" "rc=$rc"

new_work leaky 'mail planted-pii@example.com'; push leaky
{ [[ $rc -ne 0 ]] && grep -q 'REFUSED this push' <<<"$out" && ! G0 -C "$TMP/target.git" rev-parse -q --verify refs/heads/feat >/dev/null; } && ok_t "the private-data scan still refuses" || bad_t "the private-data scan still refuses" "rc=$rc $out"

new_work fsm; as git -C "$TMP/fsm" config core.fsmonitor "$(prog fsm)"; push fsm
never_root fsm "a config-named monitor"; { [[ $rc -eq 0 ]] && landed fsm; } && ok_t "…and that push lands" || bad_t "monitor push lands" "rc=$rc $out"

new_work ssh; as git -C "$TMP/ssh" config core.sshCommand "$(prog ssh 'exit 1')"; as git -C "$TMP/ssh" config "url.ssh://none.invalid/.insteadOf" "file://$TMP/"; push ssh
never_root ssh "a config-named transport"; { [[ $rc -eq 0 ]] && landed ssh; } && ok_t "…and that push lands" || bad_t "transport push lands" "rc=$rc $(tail -2 <<<"$out")"

python3 -I -c '
import http.server,sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(401); s.send_header("WWW-Authenticate","Basic realm=x"); s.end_headers()
    def log_message(s,*a): pass
h=http.server.HTTPServer(("127.0.0.1",0),H); open(sys.argv[1],"w").write(str(h.server_port)); h.serve_forever()' "$TMP/port" & HTTPD=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -s "$TMP/port" ]] && break; sleep 0.2; done
new_work cred; as git -C "$TMP/cred" config credential.helper "!$(prog cred)"; as git -C "$TMP/cred" config "url.http://127.0.0.1:$(cat "$TMP/port")/.insteadOf" "file://$TMP/"; push cred
never_root cred "a config-named credential helper"; { [[ $rc -eq 0 ]] && landed cred; } && ok_t "…and that push lands" || bad_t "helper push lands" "rc=$rc $(tail -2 <<<"$out")"

new_work redir; as git -C "$TMP/redir" config "url.file://$TMP/elsewhere.git.insteadOf" "file://$TMP/target.git"; push redir
[[ -z "$(G0 -C "$TMP/elsewhere.git" for-each-ref)" ]] && ok_t "a config rewrite cannot send the push elsewhere" || bad_t "a config rewrite cannot send the push elsewhere" "$(G0 -C "$TMP/elsewhere.git" for-each-ref)"
landed redir && ok_t "…it lands where the row said" || bad_t "it lands where the row said" "rc=$rc"

# The first half, started with sudo: it must hand itself to the caller before any git.
new_work first; as git -C "$TMP/first" config core.sshCommand "$(prog first 'exit 1')"; as git -C "$TMP/first" config "url.ssh://none.invalid/.insteadOf" "file://$TMP/"
printf '#!/bin/sh\nid -u > %s/ran/self\npwd >> %s/ran/self\necho "$@" >> %s/ran/self\nexit 7\n' "$TMP" "$TMP" "$TMP" > "$TMP/self"; chmod 755 "$TMP/self"
seed_task DIVE-900 feat; ( cd "$TMP/first" && _PUSH_SELF="$TMP/self" cmd_push DIVE-900 --repo=https://github.com/acme/target.git --dry-run ) >/dev/null 2>&1; rc=$?
never_root first "the first half, started with sudo,"
[[ $rc -eq 7 && "$(tr '\n' ' ' < "$TMP/ran/self" 2>/dev/null)" == "$CUID $TMP/first push DIVE-900 --repo=https://github.com/acme/target.git --dry-run " ]] && ok_t "…it runs again as the caller, same folder, arguments and exit code" || bad_t "first half handed to the caller" "rc=$rc $(cat "$TMP/ran/self" 2>/dev/null)"

[[ -z "$(find "$TMP"/{plain,hook,fsm,ssh,cred,redir} -user root -print -quit)" ]] && ok_t "root wrote nothing in any checkout" || bad_t "root wrote nothing in any checkout" "$(find "$TMP"/{plain,hook,fsm,ssh,cred,redir} -user root | head -3)"
[[ -z "$(find /var/tmp -maxdepth 1 -name '.5dive-push.*' -newer "$TMP/app.env")" ]] && ok_t "no clean repo is left behind" || bad_t "no clean repo is left behind" "$(ls -d /var/tmp/.5dive-push.*)"
printf '\n%s arms: %s pass, %s fail\n' "$((PASS+FAIL))" "$PASS" "$FAIL"; [[ $FAIL -eq 0 ]]
