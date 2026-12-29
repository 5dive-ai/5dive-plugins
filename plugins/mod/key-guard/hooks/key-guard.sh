#!/usr/bin/env bash
# DIVE-12045 — PreToolUse hook on a customer's server: refuses a command that prints a
# saved key. The rule itself is key-guard.ts; this file is what runs on every call.
#
# ONLY A REFUSAL STOPS A CALL. Claude Code blocks a call whose hook breaks, so no bun, a
# crash, a slow start or a missing file must all leave here as 0. Exit 2 with a reason is
# the one other way out.
#
# MOST CALLS NEVER START BUN. The rule is about four things: a queued job (`at -c`,
# atjobs), api.env and the saved-keys folder. A call whose text names none of them is let
# through by the test below. It may let too much through to the rule, never too little:
# test/dive12045-key-guard.test.ts runs every refused form through this file.
set -u

in=$(cat 2>/dev/null) || exit 0
case "$in" in
  *atjobs*|*api.env*|*connectors*) ;;
  *at[[:space:]\\]*) [[ "$in" == *-c* ]] || exit 0 ;;
  *) exit 0 ;;
esac

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd) || exit 0
bun=$(command -v bun 2>/dev/null) || bun=/usr/local/bin/bun
[[ -x "$bun" && -r "$here/key-guard.ts" ]] || exit 0
# Not in the agent's own folder: bun would read that project's bunfig.toml and .env.
cd "$here" || exit 0
why=$(printf '%s' "$in" | timeout 5 "$bun" "$here/key-guard.ts" 2>&1 >/dev/null)
if [[ $? -eq 2 && -n "$why" ]]; then
  printf '%s\n' "$why" >&2
  exit 2
fi
exit 0
