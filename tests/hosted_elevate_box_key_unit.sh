#!/usr/bin/env bash
# DIVE-11015: the hosted plugin's two copies of box_identity_elevate (partner,
# calls) re-run as root only when the seat cannot read the key the call would
# present: box-api.env's BOX_API_TOKEN when it holds one, else connectord.env.
# An admin seat (reads box-api.env, not connectord.env) must not go through sudo.
# Isolation: the function alone, a stub sudo on PATH, a scratch dir. No network.
# Run: bash tests/hosted_elevate_box_key_unit.sh
set -uo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'chmod -R u+rwx "$T" 2>/dev/null; rm -rf "$T"' EXIT
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); printf 'ok   - %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }
if (( EUID == 0 )); then echo "skip - needs a non-root uid (file modes do not bind root)"; exit 0; fi
mkdir -p "$T/bin"; printf '#!/bin/sh\necho "$*" >> "%s/log"\nexit 0\n' "$T" > "$T/bin/sudo"; chmod 755 "$T/bin/sudo"
run() { # <fn file> -> RETURNED or not; sudo calls in $T/log
  : > "$T/log"
  PATH="$T/bin:$PATH" FIVEDIVE_CONNECTORD_ENV="$T/connectord.env" FIVE_CONNECTORD_ENV="$T/connectord.env" \
    bash -c '. "$1"; box_identity_elevate partner hire x; echo RETURNED' _ "$1" 2>&1
}
for src in plugins/hosted/bin/partner plugins/hosted/bin/calls; do
  fn="$T/${src##*/}.sh"
  { awk '/^_box_connectord_env\(\) \{/' "$src"; awk '/^box_identity_elevate\(\) \{/,/^}/' "$src"; } > "$fn"
  n=${src##*/}
  echo 'CONNECTORD_TOKEN=x' > "$T/connectord.env"; chmod 000 "$T/connectord.env"
  echo 'BOX_API_TOKEN=h' > "$T/box-api.env"; chmod 644 "$T/box-api.env"
  out=$(run "$fn"); [[ "$out" == RETURNED && ! -s "$T/log" ]] && ok "$n: admin seat (box-api.env readable, connectord.env not) -> no sudo" || bad "$n admin" "$out $(cat "$T/log")"
  chmod 000 "$T/box-api.env"
  out=$(run "$fn"); [[ "$out" != *RETURNED* && "$(tail -1 "$T/log")" == "-n /usr/local/bin/5dive partner hire x" ]] && ok "$n: standard seat (neither readable) -> sudo" || bad "$n standard" "$out $(cat "$T/log")"
  rm -f "$T/box-api.env"
  out=$(run "$fn"); [[ "$out" != *RETURNED* ]] && ok "$n: no box-api.env, connectord.env unreadable -> sudo" || bad "$n no box-api" "$out"
  chmod 644 "$T/connectord.env"
  out=$(run "$fn"); [[ "$out" == RETURNED && ! -s "$T/log" ]] && ok "$n: no box-api.env, connectord.env readable -> no sudo" || bad "$n readable" "$out"
done
printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
(( FAIL == 0 ))
