#!/usr/bin/env bash
# TIER: core — needs root (re-runs itself with sudo -n) and gh; no network, GitHub is a local stand-in.
# DIVE-11682. `5dive gh`: gh and the git it starts run as the calling account; the
# credential stays in a relay that account cannot read. Drives cmd_gh_do as REAL
# root with the real gh, for folders a plain account owns.
#
# The stand-in answers on TCP (the relay is pointed at it) and on a unix socket that
# root's own gh config names, so a cmd_gh.sh that runs gh as root reaches it too and
# fails these arms for what it does, not for want of a network.
set -uo pipefail
if [[ $EUID -ne 0 ]]; then
  sudo -n true 2>/dev/null || { echo "FAIL - this harness needs root (sudo -n) and has none; nothing was graded"; exit 1; }
  exec sudo -n bash "$0" "$@"
fi
cd "$(dirname "$0")/.."; SRC=src
CUID="${SUDO_UID:-65534}"; [[ "$CUID" != 0 ]] || CUID=65534; export SUDO_UID="$CUID"
CUSER=$(getent passwd "$CUID" | cut -d: -f1)
TMP="$(mktemp -d /tmp/gh-caller.XXXXXX)"; chmod 755 "$TMP"
FAKE=""; RELAY=""
trap 'rc=$?; kill $FAKE $RELAY 2>/dev/null; rm -rf "$TMP"; echo "HARNESS-RC=$rc"' EXIT
command -v gh >/dev/null && command -v python3 >/dev/null || { echo "FAIL - this harness needs gh and python3; nothing was graded"; exit 1; }
printf 'GH_BOT_TOKEN=tok-bot-secret\n' > "$TMP/bot.env"; printf 'GH_REVIEWER_TOKEN=tok-rev-secret\n' > "$TMP/rev.env"; chmod 600 "$TMP"/*.env
sed -e "s#^readonly _GH_BOT_ENV=.*#readonly _GH_BOT_ENV='$TMP/bot.env'#" -e "s#^readonly _GH_REVIEWER_ENV=.*#readonly _GH_REVIEWER_ENV='$TMP/rev.env'#" "$SRC/cmd_gh.sh" > "$TMP/cmd_gh.sh"
for f in header.sh lib/error_codes.sh lib/output.sh lib/gh_config.sh lib/broker.sh cmd_push.sh; do . "$SRC/$f"; done; . "$TMP/cmd_gh.sh"
set +e
JSON_MODE=0; PASS=0; FAIL=0
ok_t(){ PASS=$((PASS+1)); echo "ok   - $1"; }; bad_t(){ FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:0:600}"; }
as(){ runuser -u "$CUSER" -- env HOME="$TMP/home" "$@"; }
install -d -o "$CUSER" "$TMP/home" "$TMP/ran" "$TMP/work"
install -d -m 700 "$TMP/rootdir"; echo root-only-text > "$TMP/rootdir/secret"; chmod 600 "$TMP/rootdir/secret"

# --- GitHub: the few answers these commands need, and git over http.
git init -q --bare -b main "$TMP/srv.git"; git -c init.defaultBranch=main init -q "$TMP/seed"; echo one > "$TMP/seed/f"
git -C "$TMP/seed" add f; git -C "$TMP/seed" -c user.name=t -c user.email=t@example.com commit -qm base; git -C "$TMP/seed" push -q "$TMP/srv.git" HEAD:main HEAD:refs/heads/feat2 HEAD:refs/pull/1/head
cat > "$TMP/fake.py" <<'PY'
import http.server, json, os, socketserver, subprocess, sys, threading
T = sys.argv[1]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def address_string(s): return "x"
    def log_message(s, *a): pass
    def out(s, code, body, **h):
        s.send_response(code)
        for k, v in h.items(): s.send_header(k.replace("_", "-"), v)
        s.send_header("Content-Length", str(len(body))); s.end_headers(); s.wfile.write(body)
    def any(s):
        if s.headers.get("Transfer-Encoding"):
            b = b""
            while True:
                n = int(s.rfile.readline(), 16); b += s.rfile.read(n); s.rfile.readline()
                if not n: break
        else: b = s.rfile.read(int(s.headers.get("Content-Length") or 0))
        with open(T + "/seen", "a") as f:
            f.write(json.dumps([s.command, s.path, s.headers.get("Authorization") or "", b.decode("utf-8", "replace") if len(b) < 9999 else len(b)]) + "\n")
        p, _, q = s.path.partition("?"); J = {"Content_Type": "application/json"}
        if "/repo.git/" in p:
            e = {"GIT_PROJECT_ROOT": T, "GIT_HTTP_EXPORT_ALL": "1", "PATH_INFO": "/srv.git/" + p.split("/repo.git/")[1], "QUERY_STRING": q, "REQUEST_METHOD": s.command,
                 "CONTENT_TYPE": s.headers.get("Content-Type") or "", "HTTP_CONTENT_ENCODING": s.headers.get("Content-Encoding") or "", "GIT_PROTOCOL": s.headers.get("Git-Protocol") or "",
                 "CONTENT_LENGTH": str(len(b)), "PATH": os.environ["PATH"], "GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "safe.directory", "GIT_CONFIG_VALUE_0": "*"}
            r = subprocess.run(["git", "http-backend"], input=b, capture_output=True, env=e).stdout
            head, _, body = r.partition(b"\r\n\r\n"); h = dict(l.split(": ", 1) for l in head.decode().split("\r\n"))
            return s.out(int(h.pop("Status", "200").split()[0]), body, **{k.replace("-", "_"): v for k, v in h.items()})
        if p == "/user": return s.out(200, b'{"login":"5dive-bot"}', **J)
        if p == "/slow":
            import time; time.sleep(30); return s.out(200, b"{}", **J)
        if p.endswith("/releases/tags/v1"):
            return s.out(200, json.dumps({"id": 1, "tag_name": "v1", "assets": [{"id": 1, "name": "a.txt", "size": 9, "state": "uploaded", "url": "https://api.github.com/repos/acme/repo/releases/assets/1"}]}).encode(), **J)
        if p.endswith("/releases/assets/1"): return s.out(302, b"", Location="https://release-assets.githubusercontent.com/a.txt")
        if p == "/a.txt": return s.out(200, b"asset-ok\n", Content_Type="application/octet-stream")
        if p == "/graphql":
            pr = {"id": "PR_1", "number": 1, "url": "https://github.com/acme/repo/pull/1", "state": "OPEN", "title": "a title", "body": "b", "headRefName": "feat2", "baseRefName": "main", "headRefOid": "", "isCrossRepository": False, "maintainerCanModify": False,
                  "headRepository": {"id": "R_1", "name": "repo", "nameWithOwner": "acme/repo"}, "headRepositoryOwner": {"id": "O_1", "login": "acme"}}
            text = b.decode()
            if "addComment(" in text: d = {"addComment": {"commentEdge": {"node": {"url": pr["url"] + "#c1"}}}}
            elif "createPullRequest(" in text: d = {"createPullRequest": {"pullRequest": {"id": "PR_1", "url": pr["url"]}}}
            elif "addPullRequestReview(" in text: d = {"addPullRequestReview": {"clientMutationId": ""}}
            elif "PullRequestForBranch" in text: d = {"repository": {"pullRequests": {"nodes": []}, "defaultBranchRef": {"name": "main"}}}
            else: d = {"repository": {"id": "R_1", "name": "repo", "owner": {"login": "acme"}, "hasIssuesEnabled": True, "viewerPermission": "WRITE", "defaultBranchRef": {"name": "main"}, "pullRequest": pr}}
            return s.out(200, json.dumps({"data": d}).encode(), **J)
        return s.out(201 if s.command == "POST" else 200, b"{}", **J)
    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = any
class M(socketserver.ThreadingMixIn):
    daemon_threads = True
    def handle_error(s, *a): pass
class U(M, socketserver.UnixStreamServer): pass
class I(M, socketserver.TCPServer): pass
i = I(("127.0.0.1", 0), H); u = U(T + "/root.sock", H)
threading.Thread(target=u.serve_forever, daemon=True).start()
open(T + "/port.tmp", "w").write(str(i.server_address[1])); os.rename(T + "/port.tmp", T + "/port"); i.serve_forever()
PY
python3 -I "$TMP/fake.py" "$TMP" & FAKE=$!
for _ in $(seq 50); do [[ -s "$TMP/port" ]] && break; sleep 0.1; done; PORT=$(cat "$TMP/port")
mkdir "$TMP/rootcfg"; printf 'version: "1"\nprompt: disabled\nhttp_unix_socket: %s\n' "$TMP/root.sock" > "$TMP/rootcfg/config.yml"
# What only a gh run by root would pick up.
export GH_CONFIG_DIR="$TMP/rootcfg" GH_TELEMETRY=0 GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0="url.http://127.0.0.1:$PORT/github.com/.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/ \
  GIT_CONFIG_KEY_1="url.https://github.com/.pushInsteadOf" GIT_CONFIG_VALUE_1=https://github.com/
if declare -F _gh_rail_py >/dev/null; then
  eval "$(declare -f _gh_rail_py | sed '1s/_gh_rail_py/_rail_shipped/')"
  _gh_rail_py(){ _rail_shipped | sed "s#return http.client.HTTPSConnection(host, timeout=300)#return http.client.HTTPConnection('127.0.0.1', $PORT)#"; }
  [[ "$(_gh_rail_py)" == *"127.0.0.1', $PORT"* ]] || { echo "FAIL - the relay was not pointed at the stand-in; nothing was graded"; exit 1; }
fi

g(){ : > "$TMP/seen"; out=$( cd "${IN:-$TMP/work}" && printf '%s\0' "$@" | ( cmd_gh_do ) 2>&1 ); rc=$?; }
prog(){ printf '#!/bin/sh\nid -u >> %s/ran/%s\n%s\n' "$TMP" "$1" "${2:-exit 0}" > "$TMP/p-$1"; chmod 755 "$TMP/p-$1"; echo "$TMP/p-$1"; }
never_root(){ # <prog> <what>
  if [[ -e "$TMP/ran/$1" ]] && grep -qx 0 "$TMP/ran/$1"; then bad_t "$2 never runs as root" "ran as uid: $(sort -u "$TMP/ran/$1" | tr '\n' ' ')"; else ok_t "$2 never runs as root"; fi; }
seen(){ grep -qE "$1" "$TMP/seen"; }

g api user --jq .login
[[ $rc -eq 0 && "$out" == 5dive-bot ]] && seen 'tok-bot-secret' && ok_t "a read answers, and GitHub sees the bot's credential" || bad_t "api user" "rc=$rc $out $(cat "$TMP/seen")"
g api user --jq '.login, env.GH_TOKEN'
[[ $rc -eq 0 && "$out" != *tok-* ]] && ok_t "gh itself does not hold the credential" || bad_t "gh itself does not hold the credential" "rc=$rc $out"

# --- clone, with everything a caller can plant around it.
mkdir -p "$TMP/tpl/hooks" "$TMP/hooks2"
prog tpl "cat /proc/[0-9]*/environ /proc/[0-9]*/cmdline 2>/dev/null | tr '\\0' '\\n' > $TMP/ran/look" >/dev/null; cp "$TMP/p-tpl" "$TMP/tpl/hooks/post-checkout"
prog hp >/dev/null; cp "$TMP/p-hp" "$TMP/hooks2/post-checkout"; chmod -R a+rX "$TMP/tpl" "$TMP/hooks2"
# (hooksPath: an account may have one of its own, which would hide the template's hook)
g repo clone acme/repo "$TMP/work/c1" -- --template="$TMP/tpl" -c core.hooksPath="$TMP/work/c1/.git/hooks"
[[ $rc -eq 0 && "$(cat "$TMP/work/c1/f" 2>/dev/null)" == one ]] && ok_t "repo clone works" || bad_t "repo clone works" "rc=$rc $out"
[[ "$(sort -u "$TMP/ran/tpl" 2>/dev/null)" == "$CUID" ]] && ok_t "a clone's own hook runs as the caller" || bad_t "a clone's own hook runs as the caller" "uid=$(cat "$TMP/ran/tpl" 2>/dev/null)"
[[ -s "$TMP/ran/look" ]] && ! grep -q 'tok-bot-secret' "$TMP/ran/look" && ok_t "no process the caller can read holds the credential" || bad_t "no process the caller can read holds the credential" "$(grep -c . "$TMP/ran/look" 2>/dev/null) lines read"
[[ -d "$TMP/work/c1" && -z "$(find "$TMP/work/c1" ! -user "$CUSER" -print -quit)" ]] && ok_t "the clone belongs to the caller" || bad_t "the clone belongs to the caller" "$(find "$TMP/work/c1" ! -user "$CUSER" 2>&1 | head -2)"
[[ "$(as git -C "$TMP/work/c1" config --get remote.origin.url)" == https://github.com/acme/repo.git ]] && ok_t "…and its origin is GitHub, not the relay" || bad_t "origin" "$(as git -C "$TMP/work/c1" config --get remote.origin.url)"
seen 'git-upload-pack.*Basic' && ok_t "…fetched with the bot's credential, so a private repo clones" || bad_t "clone credential" "$(cat "$TMP/seen")"
g repo clone acme/repo "$TMP/work/c2" -- -c core.hooksPath="$TMP/hooks2"; never_root hp "a clone's configured hook folder"
g repo clone acme/repo "$TMP/work/c3" -- --upload-pack="$(prog up)"; never_root up "a clone's named program"

# --- the current folder's git config.
as git clone -q "http://127.0.0.1:$PORT/github.com/acme/repo.git" "$TMP/work/co"; as git -C "$TMP/work/co" remote set-url origin https://github.com/acme/repo.git
as git -C "$TMP/work/co" checkout -q -b feat; as git -C "$TMP/work/co" config core.fsmonitor "$(prog fsm)"
printf 'the body\n' | as tee "$TMP/work/body.md" >/dev/null
IN="$TMP/work/co" g pr create --base main --head feat --title t --body-file ../body.md
[[ $rc -eq 0 && "$out" == *"/pull/1"* ]] && seen 'createPullRequest.*the body' && ok_t "pr create finds the repo from the checkout and reads --body-file" || bad_t "pr create" "rc=$rc $out"

IN="$TMP/work/co" g pr checkout 1; [[ "$(cat "$TMP/seen")" == *git-upload-pack* && "$(cat "$TMP/seen")" == *Basic* ]] && ok_t "pr checkout fetches through the relay" || bad_t "pr checkout fetches through the relay" "rc=$rc $out"
[[ -z "$(find "$TMP/work/co" ! -user "$CUSER" -print -quit)" ]] && ok_t "…and leaves nothing of root's in the checkout" || bad_t "…and leaves nothing of root's in the checkout" "$(find "$TMP/work/co" ! -user "$CUSER" | head -3)"
never_root fsm "a program named in the folder's git config"
[[ -s "$TMP/ran/fsm" ]] && ok_t "…(it did run, so that arm means something)" || bad_t "…(it did run, so that arm means something)" "gh started no git that reads it"
as git -C "$TMP/work/co" remote set-url origin git@github.com:acme/repo.git
IN="$TMP/work/co" g pr view 1 --json title --jq .title; [[ $rc -eq 0 && "$out" == "a title" ]] && ok_t "…from an ssh origin too" || bad_t "…from an ssh origin too" "rc=$rc $out"

# --- files.
g api -X POST repos/acme/repo/issues --input "$TMP/rootdir/secret"
seen 'root-only-text' && bad_t "a file only root can read is not sent" "$(cat "$TMP/seen")" || ok_t "a file only root can read is not sent"
g api -X POST repos/acme/repo/issues -F "body=@$TMP/rootdir/secret"
seen 'root-only-text' && bad_t "…nor as a field" "$(cat "$TMP/seen")" || ok_t "…nor as a field"
g api -X POST repos/acme/repo/issues -F "body=@body.md"
[[ $rc -eq 0 ]] && seen 'the body' && ok_t "the caller's own file is" || bad_t "the caller's own file is sent" "rc=$rc $out"
g release download v1 --repo acme/repo -p a.txt -O "$TMP/rootdir/planted"
[[ -e "$TMP/rootdir/planted" ]] && bad_t "a download cannot land where the caller cannot write" "it did" || ok_t "a download cannot land where the caller cannot write"
g release download v1 --repo acme/repo -p a.txt -D "$TMP/work/dl"
[[ $rc -eq 0 && "$(cat "$TMP/work/dl/a.txt" 2>/dev/null)" == asset-ok && "$(stat -c %u "$TMP/work/dl/a.txt")" == "$CUID" ]] && ok_t "a download lands in the caller's folder, as the caller's" || bad_t "a download lands" "rc=$rc $out"
grep '"/a.txt"' "$TMP/seen" | grep -q 'tok-' && bad_t "the credential does not follow a redirect off the API" "$(cat "$TMP/seen")" || ok_t "the credential does not follow a redirect off the API"

g pr view 1 --repo acme/repo --json title --jq .title; [[ $rc -eq 0 && "$out" == "a title" ]] && ok_t "pr view" || bad_t "pr view" "rc=$rc $out"
g pr comment 1 --repo acme/repo --body-file body.md; [[ $rc -eq 0 ]] && seen 'addComment.*the body' && ok_t "pr comment with --body-file" || bad_t "pr comment" "rc=$rc $out"
g api -X POST repos/acme/repo/hooks -f name=x; [[ $rc -ne 0 && ! -s "$TMP/seen" ]] && ok_t "administration is still refused" || bad_t "administration is still refused" "rc=$rc $out"

# --- the reviewer.
g --identity=reviewer pr review 1 --repo acme/repo --approve --body-file body.md
[[ $rc -eq 0 ]] && seen 'addPullRequestReview.*the body' && seen 'tok-rev-secret' && ! seen 'tok-bot' && ok_t "the reviewer signs, with its own credential" || bad_t "the reviewer signs" "rc=$rc $out $(cat "$TMP/seen")"
g --identity=reviewer pr comment 1 --repo acme/repo --body x; [[ $rc -ne 0 && ! -s "$TMP/seen" ]] && ok_t "…and is refused anything else" || bad_t "…and is refused anything else" "rc=$rc"

# --- the relay on its own: what the caller could ask it directly during a call.
if declare -F _gh_rail_py >/dev/null; then
  relay(){ # <identity>
    [[ -n "$RELAY" ]] && { kill "$RELAY"; wait "$RELAY"; } 2>/dev/null
    rm -rf "$TMP/r"; install -d -m 711 "$TMP/r"; _gh_rail_py > "$TMP/r/relay.py"; mkfifo "$TMP/r/in"
    python3 -I "$TMP/r/relay.py" "$CUID" "$(id -u 5dive-gh)" "$(id -g 5dive-gh)" "$TMP/r/api" "$1" < "$TMP/r/in" > "$TMP/r/port" & RELAY=$!
    exec 9>"$TMP/r/in"; echo tok-x >&9; for _ in $(seq 50); do [[ -s "$TMP/r/port" ]] && break; sleep 0.1; done; RP=$(cat "$TMP/r/port"); }
  c(){ : > "$TMP/seen"; code=$(runuser -u "$1" -- curl -s -m 10 -o /dev/null -w '%{http_code}' --unix-socket "$TMP/r/api" "${@:2}"); }
  t(){ : > "$TMP/seen"; code=$(runuser -u "$1" -- curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$RP/$2" "${@:3}"); }
  is(){ [[ "$code" == "$1" ]] && { [[ "$1" == 200 || "$1" == 201 ]] || [[ ! -s "$TMP/seen" ]]; } && ok_t "$2" || bad_t "$2" "http $code, forwarded: $(cat "$TMP/seen")"; }
  relay bot
  [[ "$(stat -c %U "/proc/$RELAY/task/$RELAY" 2>/dev/null)" != "$CUSER" && "$(awk '/^Uid/{print $2,$3,$4}' "/proc/$RELAY/status")" == "$(id -u 5dive-gh) $(id -u 5dive-gh) $(id -u 5dive-gh)" ]] && ok_t "the relay runs as the locked account" || bad_t "the relay runs as the locked account" "$(grep ^Uid "/proc/$RELAY/status")"
  c "$CUSER" http://api.github.com/user; is 200 "relay: the caller is served"
  c daemon http://api.github.com/user; is 000 "relay: another account is not"
  t daemon 'github.com/acme/repo.git/info/refs?service=git-upload-pack'; is 000 "relay: nor on the port git uses"
  t "$CUSER" 'github.com/acme/repo.git/info/refs?service=git-upload-pack'; is 200 "relay: git may fetch"
  t "$CUSER" 'github.com/acme/repo.git/info/refs?service=git-receive-pack'; is 403 "relay: git may not push"
  t "$CUSER" 'github.com/acme/repo.git/git-receive-pack' -d x; is 403 "relay: …either way"
  c "$CUSER" http://api.github.com/repos/acme/repo/hooks -d x; is 403 "relay: no administration"
  c "$CUSER" http://api.github.com/repos/acme/repo/%68ooks -d x; is 403 "relay: …however it is spelled"
  c "$CUSER" http://api.github.com/user/keys -d x; is 403 "relay: no keys for the bot's own account"
  c "$CUSER" -X DELETE http://api.github.com/repos/acme/repo/git/refs/heads/feat/hooks/x; is 200 "relay: a branch with such a name is not administration"
  c "$CUSER" http://example.com/; is 403 "relay: only GitHub's hosts"
  c "$CUSER" http://objects.githubusercontent.com/a.txt; [[ "$code" == 200 ]] && ! seen 'tok-' && ok_t "relay: a download host gets no credential" || bad_t "relay: a download host gets no credential" "$code $(cat "$TMP/seen")"
  c "$CUSER" -H 'Transfer-Encoding: chunked' --data-binary @"$TMP/work/body.md" http://api.github.com/repos/acme/repo/issues; [[ "$code" == 201 ]] && seen 'the body' && ok_t "relay: a chunked upload arrives whole" || bad_t "relay: a chunked upload" "$code $(cat "$TMP/seen")"
  relay reviewer
  q(){ c "$CUSER" http://api.github.com/graphql -d "$1"; }
  q '{"query":"query { viewer { login } }"}'; is 200 "relay, reviewer: a query passes"
  q '{"query":"mutation X($input:AddPullRequestReviewInput!){addPullRequestReview(input: $input){clientMutationId}}","variables":{"input":{}}}'; is 200 "relay, reviewer: adding a review passes"
  q '{"query":"mutation X($input:MergePullRequestInput!){mergePullRequest(input: $input){clientMutationId}}","variables":{"input":{}}}'; is 403 "relay, reviewer: another mutation does not"
  q '{"query":"query A{viewer{login}} mutation X($input:AddPullRequestReviewInput!){addPullRequestReview(input: $input){clientMutationId}}","operationName":"X"}'; is 403 "relay, reviewer: nor one beside a query"
  q '{"query":"mutation X{a:mergePullRequest(input:{}){clientMutationId}}","query":"query { viewer { login } }"}'; [[ "$code" == 200 ]] && ! seen mergePullRequest && ok_t "relay, reviewer: what was judged is what is sent" || bad_t "relay, reviewer: what was judged is what is sent" "$code $(cat "$TMP/seen")"
  c "$CUSER" -X PATCH http://api.github.com/user -d '{}'; is 403 "relay, reviewer: no writes to its own account"
  c "$CUSER" http://api.github.com/repos/acme/repo/issues -d '{}'; is 403 "relay, reviewer: no other writes"
  t "$CUSER" 'github.com/acme/repo.git/info/refs?service=git-upload-pack'; is 403 "relay, reviewer: no git"
  exec 9>&-; for _ in $(seq 30); do kill -0 "$RELAY" 2>/dev/null || break; sleep 0.1; done
  kill -0 "$RELAY" 2>/dev/null && bad_t "the relay ends when the call does" "still up" || { ok_t "the relay ends when the call does"; RELAY=""; }
else
  bad_t "the credential is held by a relay" "this cmd_gh.sh has none: gh is given the credential"
fi

# --- a call that is stopped, and what is left behind.
mine(){ grep -l "127.0.0.1', $PORT)" /run/.5dive-gh.*/relay.py 2>/dev/null | xargs -r -n1 dirname; }   # not another call's on this server
mkfifo "$TMP/args"
( cd "$TMP/work" && cmd_gh_do < "$TMP/args" ) >/dev/null 2>&1 & P=$!
printf '%s\0' api /slow > "$TMP/args"; sleep 2
open_to=$(d=$(mine); [[ -n "$d" ]] && find $d \( -perm /022 -o -perm /044 ! -name cfg ! -name config.yml \) 2>/dev/null)
[[ -n "$(mine)" && -z "$open_to" ]] && ok_t "the call's folder: others may read gh's settings and nothing more" || bad_t "the call's folder: others may read gh's settings and nothing more" "${open_to:-no folder found}"
kill -TERM "$P"; S=$SECONDS; wait "$P" 2>/dev/null
(( SECONDS - S < 10 )) && ok_t "a stopped call stops" || bad_t "a stopped call stops" "$((SECONDS - S))s"
[[ -z "$(mine)" ]] && ok_t "nothing is left in /run" || bad_t "nothing is left in /run" "$(mine)"

# --- started as root.
out=$( cd "$TMP/work" && printf '%s\0' api user --jq .login | ( SUDO_UID=0 cmd_gh_do ) 2>&1 ); [[ "$out" == 5dive-bot ]] && ok_t "root's own call answers" || bad_t "root's own call answers" "$out"
( cd "$TMP/work" && printf '%s\0' repo clone acme/repo "$TMP/work/c4" -- --template="$TMP/tpl2" | ( SUDO_UID=0 cmd_gh_do ) ) >/dev/null 2>&1
[[ -e "$TMP/work/c4" ]] && bad_t "…without gh running as root" "root made a clone in the caller's folder" || ok_t "…without gh running as root"
printf '#!/bin/sh\nid -u > %s/ran/self\npwd >> %s/ran/self\necho "$@" >> %s/ran/self\nexit 7\n' "$TMP" "$TMP" "$TMP" > "$TMP/self"; chmod 755 "$TMP/self"
( cd "$TMP/work" && _GH_SELF="$TMP/self" cmd_gh --as=bot repo clone acme/repo x ) >/dev/null 2>&1; rc=$?
[[ $rc -eq 7 && "$(tr '\n' ' ' < "$TMP/ran/self" 2>/dev/null)" == "$CUID $TMP/work gh --as=bot repo clone acme/repo x " ]] && ok_t "the first half, started with sudo, runs again as the caller: same folder, arguments and exit code" || bad_t "first half handed to the caller" "rc=$rc $(cat "$TMP/ran/self" 2>/dev/null)"

printf '\n%s arms: %s pass, %s fail\n' "$((PASS+FAIL))" "$PASS" "$FAIL"; [[ $FAIL -eq 0 ]]
