#!/usr/bin/env bash
# tests/buzz_codex_seat_unit.sh — DIVE-9647: the buzz verb wires a CODEX agent.
#
# A Codex seat runs the plugin as a dispatcher adapter (plugins/buzz/codex-adapter.ts,
# test/dive9647-buzz-codex-adapter.test.ts). This harness covers the verb's half:
#   1. `enable` accepts type codex and still refuses a type with no Buzz path;
#   2. `status` finds the plugin for a Codex seat in the box's plugin copy, not
#      in a Claude plugin cache it does not have;
#   3. the avatar publisher (join's last step) is found the same way.
# Plain bash, no root, no network: the real functions, with sudo/registry/state shadowed.
set -uo pipefail

trap 'rc=$?; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.."
SRC=plugins/buzz/cli

source "$SRC/prelude.sh"
source "$SRC/binaries.sh"
source "$SRC/cmd_agent_buzz.sh"
source "$SRC/cmd_agent_buzz_join.sh"
set +e

PASS=0; FAIL=0
ok_t()  { PASS=$((PASS+1)); printf 'ok   - %s\n' "$1"; }
bad_t() { FAIL=$((FAIL+1)); printf 'FAIL - %s\n   %s\n' "$1" "${2:-}"; }

ROOT_TMP=$(mktemp -d)
trap 'rc=$?; rm -rf "$ROOT_TMP"; echo "HARNESS-RC=$rc"' EXIT
PLUGIN_COPY="$ROOT_TMP/plugin"
mkdir -p "$PLUGIN_COPY"
: >"$PLUGIN_COPY/codex-adapter.ts"
: >"$PLUGIN_COPY/publish-profile.sh"
export FIVEDIVE_PLUGIN_DIR="$PLUGIN_COPY"

AGENT_STATE="$ROOT_TMP/state"; mkdir -p "$AGENT_STATE"
REG='{"agents":{"cx":{"type":"codex","channels":"telegram,buzz"},"gk":{"type":"grok","channels":"telegram"}}}'
ensure_state() { :; }
registry_read() { printf '%s' "$REG"; }
_buzz_state_dir() { printf '%s\n' "$AGENT_STATE"; }
_buzz_resolve_binary() { return 1; }
sudo() { while (($#)); do case "$1" in -u) shift 2 ;; -H|-n) shift ;; *) break ;; esac; done; "$@"; }

# --- 1. enable: the type rule ------------------------------------------------
out=$( ( _buzz_enable gk --relay=https://relay.example.com ) 2>&1 ); rc=$?
[[ $rc -ne 0 && "$out" == *"runs on claude and codex agents only"* ]] \
  && ok_t "1a enable still refuses a grok agent, naming the types it runs on" \
  || bad_t "1a enable still refuses a grok agent" "rc=$rc out=$out"
# A codex agent passes the type rule; it then stops at the next step (no such
# OS user in this harness), which is the proof the type check let it through.
out=$( ( _buzz_enable cx --relay=https://relay.example.com ) 2>&1 ); rc=$?
[[ "$out" != *"claude-only"* && "$out" != *"agents only"* && "$out" == *"agent user missing: agent-cx"* ]] \
  && ok_t "1b enable accepts a codex agent (reaches the user check, not the type refusal)" \
  || bad_t "1b enable accepts a codex agent" "rc=$rc out=$out"

# --- 2. status: where a Codex seat's plugin is --------------------------------
printf '{"relay_url":"https://relay.example.com","private_key":"%s","channels":["c1"]}' "$(printf '3%.0s' {1..63})7" >"$AGENT_STATE/config.json"
out=$( ( _buzz_status cx ) 2>&1 )
grep -q '^plugin installed: yes' <<<"$out" \
  && ok_t "2a status: a codex seat's plugin is the box copy with codex-adapter.ts" \
  || bad_t "2a status: a codex seat's plugin is the box copy" "$out"
rm -f "$PLUGIN_COPY/codex-adapter.ts"
out=$( ( _buzz_status cx ) 2>&1 )
grep -q '^plugin installed: no' <<<"$out" \
  && ok_t "2b control: a plugin copy with no Codex entry reads as not installed for a codex seat" \
  || bad_t "2b control: no Codex entry → not installed" "$out"
: >"$PLUGIN_COPY/codex-adapter.ts"

# --- 3. the avatar publisher -------------------------------------------------
got=$(_buzz_publish_profile_script agent-cx-nonexistent-user)
[[ "$got" == "$PLUGIN_COPY/publish-profile.sh" ]] \
  && ok_t "3a with no Claude plugin cache, the publisher is the box copy's" \
  || bad_t "3a publisher falls back to the box copy" "got '$got'"
rm -f "$PLUGIN_COPY/publish-profile.sh"
got=$(_buzz_publish_profile_script agent-cx-nonexistent-user)
[[ -z "$got" ]] \
  && ok_t "3b control: no script anywhere → empty (reported as absent, never invented)" \
  || bad_t "3b no script anywhere → empty" "got '$got'"

printf '%d passed, %d failed\n' "$PASS" "$FAIL"
((FAIL == 0))
