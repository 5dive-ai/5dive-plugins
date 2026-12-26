#!/usr/bin/env bash
# DIVE-6935/6938 — plugins/devteam/core/ is read INTO the 5dive CLI (its
# src/lib/devteam.sh), inside the CLI's own process. So the files must parse,
# must be exactly the modules that loader knows (nine required, plus the
# optional task/filing_cap.sh since DIVE-9262 and lib/mod_seat.sh since
# DIVE-9307), must not declare a
# column-0 array without -g (it would bind as a local of the loader function),
# and must match core/SOURCE. Since DIVE-6938 the core keeps no copy: these
# files are the code, and SOURCE is their manifest.
#
#   bash tests/devteam_core_unit.sh            grade
#   bash tests/devteam_core_unit.sh --rehash   rewrite SOURCE's sha lines after an edit
#                                              (then bump version in plugin.json)
set -uo pipefail
cd "$(dirname "$0")/.."
D=plugins/devteam
# DIVE-9315: data the core reads with jq, never sources; hashed like the modules.
DATA="box-defaults.json"
FILES="cmd_deploy.sh cmd_gh.sh cmd_proof.sh cmd_push.sh lib/gh_config.sh lib/mod_seat.sh task/delivery.sh task/filing_cap.sh task/gate_evidence.sh task/grader_pool.sh task/grader_process.sh"

if [[ "${1:-}" == --rehash ]]; then
  {
    grep -E '^(#|from )' "$D/core/SOURCE"
    for f in $FILES $DATA; do echo "$(sha256sum < "$D/core/$f" | cut -d' ' -f1)  $f"; done
  } > "$D/core/SOURCE.new" && mv "$D/core/SOURCE.new" "$D/core/SOURCE"
  echo "rehashed core/SOURCE — bump version in $D/.claude-plugin/plugin.json"
  exit 0
fi

PASS=0; FAIL=0
t() { if [[ "$2" == "$3" ]]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); printf 'FAIL: %s\n   expected: %s\n   got:      %s\n' "$1" "$2" "$3"; fi; }

have=$(cd "$D/core" && find . -name '*.sh' | sed 's|^\./||' | sort | tr '\n' ' ' | sed 's/ $//')
t "T1 core/ holds exactly the modules the CLI's loader reads" "$FILES" "$have"
for f in $FILES; do
  bash -n "$D/core/$f" 2>/dev/null; t "T2 $f parses" 0 "$?"
  n=$(grep -cE '^declare -[aA]+ ' "$D/core/$f")
  t "T3 $f has no column-0 declare without -g" 0 "$n"
  want=$(awk -v f="$f" '$2 == f { print $1 }' "$D/core/SOURCE")
  t "T4 $f matches core/SOURCE" "$want" "$(sha256sum < "$D/core/$f" | cut -d' ' -f1)"
done
t "T5 SOURCE names the 5dive commit they moved from" 1 "$(grep -cE '^from 5dive-ai/5dive@[0-9a-f]{40}$' "$D/core/SOURCE")"
t "T6 the manifest declares exactly the core capability" '["core"]' "$(jq -c '.fivedive.capabilities' "$D/.claude-plugin/plugin.json")"
# The verbs (proof gh push deploy and their root halves) are RESERVED by the core
# and handed only to this exact plugin; a plugin verb is an exec'd bin/, which
# this plugin has none of. Declaring them would be refused at install as builtins.
t "T7 and declares no verbs (the core reserves them for this plugin)" "null" "$(jq -c '.fivedive.verbs' "$D/.claude-plugin/plugin.json")"
t "T8 the marketplace lists it" "./plugins/devteam" "$(jq -r '.plugins[] | select(.name=="devteam") | .source' .claude-plugin/marketplace.json)"
# DIVE-6938: the pace half of grader_pool.sh stays in the core (src/lib/pace.sh),
# so a copy that still defines it would put an older pace over the core's.
t "T9 grader_pool.sh carries no _pace_ function (the pace is the core's)" 0 \
  "$(grep -cE '^_pace_[A-Za-z0-9_]*\(\)' "$D/core/task/grader_pool.sh")"
t "T10 nor the meter the core keeps beside it" 0 \
  "$(grep -cE '^_grader_(pct|reading_expired|reading_pair|account_reading_json|account_reading|account_of)\(\)' "$D/core/task/grader_pool.sh")"
# The loader stubs every `^name() {` it finds; a python `print()` line inside a
# heredoc must not read as one (src/lib/devteam.sh requires the brace).
n=$(grep -ohE '^[A-Za-z_][A-Za-z0-9_]*\(\)[[:space:]]*\{' $(for f in $FILES; do echo "$D/core/$f"; done) | sed 's/().*//' | sort | uniq -d | wc -l)
t "T11 no function is defined by two modules" 0 "$n"

# Moved from 5dive's usage_enumeration_completeness_unit.sh T3d (DIVE-6938):
# `proof scorecard` dispatches, so the proof usage string must name it.
t "T12 the proof usage string names every proof subverb, scorecard included" 1 \
  "$(grep -c 'publish|on|off|status|scorecard|tick' "$D/core/cmd_proof.sh" | awk '{print ($1 > 0)}')"

# Negative controls: a mutated copy must fail T4's comparison, and a pace
# function pasted back must fail T9.
tmp=$(mktemp); cp "$D/core/cmd_gh.sh" "$tmp"; echo '# drift' >> "$tmp"
want=$(awk '$2 == "cmd_gh.sh" { print $1 }' "$D/core/SOURCE")
[[ "$(sha256sum < "$tmp" | cut -d' ' -f1)" != "$want" ]]; t "T0a a one-line edit is caught by the SOURCE check" 0 "$?"
cp "$D/core/task/grader_pool.sh" "$tmp"; printf '_pace_band() { :; }\n' >> "$tmp"
t "T0b a pace function pasted back is caught by T9's count" 1 "$(grep -cE '^_pace_[A-Za-z0-9_]*\(\)' "$tmp")"
rm -f "$tmp"

# DIVE-9262: the optional filing cap must not define a name the core keeps, or
# a core that reads it refuses the whole plugin.
for fn in _task_internal_subject_reason _task_internal_recent_ratio _task_filing_ratio_cap _task_agent_task_cap_default; do
  t "T13 task/filing_cap.sh defines $fn" 1 "$(grep -cE "^${fn}\(\)" "$D/core/task/filing_cap.sh")"
done
t "T14 its default for the core's agent-task-cap is 15" 15 \
  "$(bash -c ". $D/core/task/filing_cap.sh; _task_agent_task_cap_default")"

# DIVE-9307: the optional mod seating defines the names the core's callers ask
# `declare -F` for (create, switch, config, doctor).
for fn in mod_seat_enabled mod_seat_ensure doctor_check_mod_seats; do
  t "T15 lib/mod_seat.sh defines $fn" 1 "$(grep -cE "^${fn}\(\)" "$D/core/lib/mod_seat.sh")"
done

# DIVE-9315: the values 5dive's own boxes keep for the core's box settings
# (wake-protected, own-orgs, principals, projects-root), which left the core.
for f in $DATA; do
  t "T16 $f matches core/SOURCE" "$(awk -v f="$f" '$2 == f { print $1 }' "$D/core/SOURCE")" "$(sha256sum < "$D/core/$f" | cut -d' ' -f1)"
done
t "T17 box-defaults.json holds exactly the five settings, each a string" \
  'heavy_local_host own_orgs principals projects_root wake_protected' \
  "$(jq -r '[to_entries[] | select(.value | type == "string") | .key] | sort | join(" ")' "$D/core/box-defaults.json")"
t "T18 and keeps today's values" 'main marketing|5dive-ai lodar|lodar|/home/claude/projects/5dive' \
  "$(jq -r '[.wake_protected, .own_orgs, .principals, .projects_root] | join("|")' "$D/core/box-defaults.json")"

# DIVE-11682: root does not read a seat's git config.
t "T19 no \`timeout N git\` or gh that keeps SUDO_UID (write: timeout N env -u SUDO_UID git)" "" \
  "$(grep -rnE 'timeout [^#|;&]*\b(git|gh) ' "$D/core" --include=*.sh | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#|-u SUDO_UID|_own_rights_run')"
t "T20 a delivery's repo is read through _task_repo_git, never a bare --git-dir" "" \
  "$(awk '/^_task_repo_git\(\)/{i=1} !i&&/^[^#]*git --git-dir/{print FILENAME": "FNR} i&&/^}/{i=0}' "$D"/core/*.sh "$D"/core/task/*.sh)"
G=$(mktemp -d); git init -q "$G/r"
rgit() { ( eval "$(sed -n '/^_task_repo_git() {/,/^}/p' "$D/core/task/delivery.sh")"
           _BOARD_EUID=$1; stat() { echo "$OWNER"; }; _push_as_caller() { echo "as $1: ${*:3}"; }
           _own_rights_run() { echo "own: $*"; }; _task_repo_git "${@:2}" ); }
t "T21 as root it runs as the repo's owner" "as seat: timeout 60 git --git-dir=$G/r/.git fetch -q" "$(OWNER=seat rgit 0 --timeout=60 "$G/r/.git" fetch -q)"
t "T22 below root, with the seat's own rights" "own: timeout 60 git --git-dir=$G/r/.git fetch -q" "$(OWNER=seat rgit 1000 --timeout=60 "$G/r/.git" fetch -q)"
t "T23 root's own repo is read by root" "." "$(OWNER=root rgit 0 "$G/r/.git" rev-parse --git-dir)"
OWNER=seat rgit 0 "$G/none" rev-parse HEAD >/dev/null 2>&1; t "T24 no such folder is a refusal, not a guess" 128 "$?"
rm -rf "$G"

# DIVE-10006: `5dive push` to a 5dive-ai repo runs the public wording list BEFORE the
# push, over branch, title, body, new commit messages, added lines and paths. The list
# here is a stand-in (one made-up word) so the arms grade the plumbing, not the list.
W=$(mktemp -d)
cat > "$W/guard.py" <<'GUARD'
import re
_DENY_B64 = []
DENY = re.compile("zorblax", re.I)
def hits(text):
    return [m.group(0) for m in DENY.finditer(text)]
if __name__ == "__main__":
    raise SystemExit("not run as a script")
GUARD
git -C "$W" init -q -b main repo && git -C "$W/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
git -C "$W/repo" update-ref refs/remotes/origin/main HEAD
git -C "$W/repo" checkout -q -b feat
wscan() { # <slug> <branch> <title> <body-file>
  ( warn() { echo "WARN: $*"; }; fail() { echo "FAIL: $*"; exit 1; }; db() { :; }
    export XDG_CACHE_HOME="$W/cache" FIVEDIVE_WORDING_GUARD_URL="file://$W/guard.py"
    # shellcheck disable=SC1090
    source "$D/core/cmd_push.sh"; _push_wording_scan "$W/repo" "$1" "$2" "$3" "$4" )
}
printf 'clean\n' > "$W/repo/a.txt"; git -C "$W/repo" add a.txt; git -C "$W/repo" -c user.name=t -c user.email=t@t commit -q -m "feat: a clean change"
wscan 5dive-ai/x feat "feat: clean" "" >/dev/null; t "P1 a clean push to a public repo passes" 0 "$?"
t "P2 a title hit is refused and named" 'pull request title: "Zorblax"' "$(wscan 5dive-ai/x feat "feat: Zorblax pages" "")"
printf 'about zorblax\n' > "$W/body.md"
t "P3 a body-file hit is refused and named" 'pull request body: "zorblax"' "$(wscan 5dive-ai/x feat "ok" "$W/body.md")"
t "P4 a branch-name hit is refused" 'branch name: "zorblax"' "$(wscan 5dive-ai/x zorblax-pages "ok" "" 2>/dev/null | head -1)"
git -C "$W/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "fix: zorblax pages"
t "P5 a new commit message hit is refused" 'commit message: "zorblax"' "$(wscan 5dive-ai/x feat "ok" "")"
git -C "$W/repo" update-ref refs/remotes/origin/feat HEAD
wscan 5dive-ai/x feat "ok" "" >/dev/null; t "P6 a commit already on a remote ref is not re-judged" 0 "$?"
printf 'say ZORBLAX\n' > "$W/repo/b.txt"; git -C "$W/repo" add b.txt; git -C "$W/repo" -c user.name=t -c user.email=t@t commit -q -m "feat: b"
t "P7 an added line is refused" 'added line: "ZORBLAX"' "$(wscan 5dive-ai/x feat "ok" "")"
wscan lodar/private feat "Zorblax" "" >/dev/null; t "P8 a private (non-5dive-ai) repo is not judged" 0 "$?"
t "P9 an unfetchable list warns and lets the push go" "WARN" \
  "$( ( warn() { echo "WARN: $*"; }; export XDG_CACHE_HOME="$W/nocache" FIVEDIVE_WORDING_GUARD_URL="file://$W/missing.py"
        source "$D/core/cmd_push.sh"; _push_wording_scan "$W/repo" 5dive-ai/x feat ok "" ) | cut -c1-4)"
t "P10 cmd_push refuses on a hit before the dry-run and the push" 1 \
  "$(awk '/PUBLIC WORDING pre-flight/{w=NR} /if \[\[ \$dry -eq 1 \]\]; then/{d=NR} END{print (w && d && w<d) ? 1 : 0}' "$D/core/cmd_push.sh")"
# P11/P12 (quinn, DIVE-10006 it2): under the bundle's `set -euo pipefail`, a push whose new
# commits add NO line (a deletion-only scrub) must still reach the scan, not die silently
# on grep's exit 1 in the added-lines read.
git -C "$W/repo" update-ref refs/remotes/origin/feat HEAD
git -C "$W/repo" rm -q a.txt b.txt; git -C "$W/repo" -c user.name=t -c user.email=t@t commit -q -m "fix: drop two files"
wstrict() { ( set -euo pipefail; wscan "$@"; echo "SCAN-RAN" ); }
t "P11 a deletion-only push still runs the scan (set -euo pipefail)" 'SCAN-RAN' "$(wstrict 5dive-ai/x feat "fix: drop" "" 2>&1 | tail -1)"
t "P12 and a title hit on that push is still refused and named" 'pull request title: "Zorblax"' "$(wstrict 5dive-ai/x feat "fix: Zorblax" "" 2>&1 | head -1)"
rm -rf "$W"

printf '%s passed, %s failed\n' "$PASS" "$FAIL"
(( FAIL == 0 ))
