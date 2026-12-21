#!/usr/bin/env bash
# DIVE-11087: memory-cap on/off/setup/status against a scratch drop-in dir and a
# stub systemctl that logs its calls. No root, no real systemd.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BIN="$HERE/../bin/memory-cap"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
AT='@'   # seat units are 5dive-agent<AT><name>.service
export AT
export MEMORY_CAP_DROPIN_DIR="$T/etc/5dive-agent${AT}.service.d" MEMORY_CAP_STATE_DIR="$T/state"
export MEMORY_CAP_SYSTEMCTL="$T/systemctl" LOG="$T/calls"
cat >"$T/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "$*" >>"$LOG"
case "$1" in
  daemon-reload) exit "${RELOAD_RC:-0}" ;;
  list-units) printf '5dive-agent%sa.service loaded active running x\n5dive-agent%sb.service loaded active running y\n' "$AT" "$AT" ;;
  show) [[ "$*" == *"${AT}a.service"* ]] && echo 7600000000 || echo infinity ;;
esac
EOF
chmod +x "$T/systemctl"
F="$MEMORY_CAP_DROPIN_DIR/50-memory-cap.conf"
pass=0 failn=0
ok()  { echo "ok   $1"; pass=$((pass+1)); }
bad() { echo "FAIL $1"; failn=$((failn+1)); }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
reloads() { local n; n=$(grep -c '^daemon-reload' "$LOG" 2>/dev/null); echo "${n:-0}"; }
has() { local out; out=$("${@:2}" 2>&1); [[ "$out" == *"$1"* ]]; }  # <needle> <cmd…>; no pipe, so no SIGPIPE under pipefail

: >"$LOG"
has 'Memory cap: off' "$BIN" status && ok "fresh box: status reads off" || bad "fresh box: status reads off"
check "fresh box: no drop-in" '[[ ! -e "$F" ]]'

"$BIN" on >/dev/null
check "on: drop-in written" '[[ -f "$F" ]]'
check "on: MemoryMax=90%" 'grep -qx "MemoryMax=90%" "$F"'
check "on: MemorySwapMax=512M" 'grep -qx "MemorySwapMax=512M" "$F"'
check "on: in [Service]" 'grep -qx "\[Service\]" "$F"'
check "on: no MemoryHigh, no fixed size" '! grep -qE "^MemoryHigh=|^MemoryMax=[0-9.]+[KMGT]?$" "$F"'
check "on: file is 0644" '[[ $(stat -c %a "$F") == 644 ]]'
check "on: daemon-reload ran once" '[[ $(reloads) == 1 ]]'
check "on: no temp file left" '[[ $(ls -A "$MEMORY_CAP_DROPIN_DIR" | wc -l) == 1 ]]'
has 'already on' "$BIN" on && ok "on twice: says already on" || bad "on twice: says already on"
has 'Memory cap: on' "$BIN" status && ok "status reads on" || bad "status reads on"
has "5dive-agent${AT}a.service 7600000000" "$BIN" status && ok "status lists each seat's MemoryMax" || bad "status lists each seat's MemoryMax"
"$BIN" status --json | jq -e '.cap=="on" and (.seats|length)==2 and .seats[1].memory_max=="infinity"' >/dev/null \
  && ok "status --json" || bad "status --json"

: >"$LOG"
"$BIN" off >/dev/null
check "off: drop-in removed" '[[ ! -e "$F" ]]'
check "off: daemon-reload ran" '[[ $(reloads) == 1 ]]'
check "off: owner's no is remembered" '[[ -f "$MEMORY_CAP_STATE_DIR/memory-cap.off" ]]'
has 'already off' "$BIN" off && ok "off twice: says already off" || bad "off twice: says already off"

: >"$LOG"
has 'stays off' "$BIN" setup && ok "setup after off: stays off" || bad "setup after off: stays off"
check "setup after off: no drop-in written" '[[ ! -e "$F" ]]'
check "setup after off: no reload" '[[ $(reloads) == 0 ]]'

"$BIN" on >/dev/null
check "on after off: drop-in back" '[[ -f "$F" ]]'
check "on after off: the no is cleared" '[[ ! -e "$MEMORY_CAP_STATE_DIR/memory-cap.off" ]]'

rm -f "$F"; rm -rf "$MEMORY_CAP_STATE_DIR"
"$BIN" setup >/dev/null
check "setup on a fresh box: turns the cap on" '[[ -f "$F" ]]'

# A hand drop-in at the same path (exact-swallow's) is replaced by the managed one.
printf '[Service]\nMemoryMax=75%%\n' >"$F"
has 'Memory cap on' "$BIN" on && ok "on over a hand drop-in: reports a change" || bad "on over a hand drop-in: reports a change"
check "on over a hand drop-in: content is the managed one" 'grep -qx "MemoryMax=90%" "$F" && grep -q "Managed by memory-cap" "$F"'

RELOAD_RC=1 "$BIN" off >/dev/null 2>&1; rc=$?
check "off with a failing daemon-reload exits non-zero" '[[ $rc != 0 ]]'

"$BIN" bogus >/dev/null 2>&1; rc=$?
check "unknown subcommand: usage error (2)" '[[ $rc == 2 ]]'

# Without the test override and not root, it refuses instead of half-writing /etc.
if [[ $(id -u) != 0 ]]; then
  out=$(env -u MEMORY_CAP_DROPIN_DIR "$BIN" on 2>&1); rc=$?
  check "non-root on a real box: refused with exit 10 and a sudo line" '[[ $rc == 10 && "$out" == *"sudo 5dive memory-cap on"* ]]'
fi

echo "$pass pass, $failn fail"
(( failn == 0 ))
