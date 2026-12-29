#!/usr/bin/env bash
# TIER: core — needs root (re-runs itself with sudo -n); no network.
# DIVE-11682. A delivery's repo, named by its folder, is read by root as the account
# that owns it. tests/devteam_core_unit.sh T21-T24 grade the choice with stubs; this
# one uses the real git as REAL root on a repo a plain account owns.
set -uo pipefail
if [[ $EUID -ne 0 ]]; then
  sudo -n true 2>/dev/null || { echo "FAIL - this harness needs root (sudo -n) and has none; nothing was graded"; exit 1; }
  exec sudo -n bash "$0" "$@"
fi
cd "$(dirname "$0")/.."; SRC=$PWD/src
CUID="${SUDO_UID:-65534}"; [[ "$CUID" != 0 ]] || CUID=65534; export SUDO_UID="$CUID"
CUSER=$(getent passwd "$CUID" | cut -d: -f1)
TMP="$(mktemp -d /tmp/repo-owner.XXXXXX)"; chmod 755 "$TMP"
trap 'rc=$?; rm -rf "$TMP"; echo "HARNESS-RC=$rc"' EXIT
for f in header.sh lib/error_codes.sh lib/output.sh lib/broker.sh cmd_push.sh; do . "$SRC/$f"; done; set +e
eval "$(sed -n '/^_task_repo_git() {/,/^}/p' "$SRC/task/delivery.sh")"
declare -F _task_repo_git _push_as_caller >/dev/null || { echo "FAIL - the function moved; nothing was graded"; exit 1; }
PASS=0; FAIL=0
ok_t(){ PASS=$((PASS+1)); echo "ok   - $1"; }; bad_t(){ FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
as(){ runuser -u "$CUSER" -- env HOME="$TMP/home" "$@"; }
install -d -o "$CUSER" "$TMP/r" "$TMP/ran" "$TMP/home"
printf '#!/bin/sh\nid -u >> %s/ran/ssh\nexit 1\n' "$TMP" > "$TMP/p"; chmod 755 "$TMP/p"
as git init -q -b main "$TMP/r"; as git -C "$TMP/r" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m base
as git -C "$TMP/r" config core.sshCommand "$TMP/p"; as git -C "$TMP/r" config remote.origin.url ssh://none.invalid/acme/repo.git
as cp -r "$TMP/r" "$TMP/home/control"   # root's own fetch leaves files of root's behind
ran(){ sort -u "$TMP/ran/ssh" 2>/dev/null | tr '\n' ' '; rm -f "$TMP/ran/ssh"; }
cd /

timeout 20 git --git-dir="$TMP/home/control/.git" fetch -q origin main 2>/dev/null; got=$(ran)
[[ "$got" == "0 " ]] && ok_t "control: root naming that folder itself acts on its config" || bad_t "control: the setup proves nothing" "ran as: ${got:-nobody}"
_task_repo_git --timeout=20 "$TMP/r/.git" fetch -q origin main 2>/dev/null; got=$(ran)
[[ "$got" == "$CUID " ]] && ok_t "a fetch there runs as the repo's owner" || bad_t "a fetch there runs as the repo's owner" "ran as: ${got:-nobody}"
got=$(_task_repo_git "$TMP/r/.git" rev-parse HEAD); [[ -n "$got" && "$got" == "$(as git -C "$TMP/r" rev-parse HEAD)" ]] && ok_t "root still gets the answer" || bad_t "root still gets the answer" "$got"

printf '\n%s arms: %s pass, %s fail\n' "$((PASS+FAIL))" "$PASS" "$FAIL"; [[ $FAIL -eq 0 ]]
