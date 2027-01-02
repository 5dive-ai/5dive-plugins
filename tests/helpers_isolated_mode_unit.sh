#!/usr/bin/env bash
# DIVE-12297 — the python helpers of the devteam, buzz and crew commands run in isolated mode (-I).
# Run: bash tests/helpers_isolated_mode_unit.sh
set -uo pipefail
trap 'rc=$?; rm -f "${S:-}"; echo "HARNESS-RC=$rc"' EXIT
cd "$(dirname "$0")/.." || exit 1
S="$(mktemp)"; fail=0
lint() { grep -nE '\bpython3 +(-|<<)' "$@" /dev/null | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#|python3 -I '; }
mapfile -t F < <(find plugins/devteam/core plugins/buzz/cli -name '*.sh'; printf '%s\n' plugins/buzz/publish-profile.sh plugins/crew/bin/crew)
hits="$(lint "${F[@]}")"
if (( ${#F[@]} )) && [[ -z "$hits" ]]; then echo "ok   - ${#F[@]} files, every python3 call has -I"; else echo "FAIL - $hits"; fail=1; fi
printf '%s\n' "python3 -c 'x'" "A=1 python3 <<'PY'" "python3 -I -c 'x'" "# python3 -c" >"$S"
if [[ "$(lint "$S" | wc -l)" == 2 ]]; then echo "ok   - the check sees both forms and nothing else"; else echo "FAIL - the check is blind"; fail=1; fi
exit "$fail"
