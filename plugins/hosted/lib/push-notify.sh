#!/usr/bin/env bash
# DIVE-72: best-effort native push for agent events, teed alongside the Telegram
# notify hooks. Reads the box's per-server connectord token and POSTs the event
# to the control-plane, which fans it out to the owner's mobile devices (Expo).
#
# Bulletproof by contract — this MUST NEVER block or fail its caller. Callers
# invoke it backgrounded with output discarded:
#     /usr/local/lib/5dive/push-notify.sh <event> [message] [agent] &
# A box with no connectord token (OSS / unprovisioned) is a silent no-op.
#
#   <event>   done | blocked | error | question   (anything else => error)
#   [message] short human detail (the API trims to 180 chars)
#   [agent]   agent label; if omitted the helper derives a best-effort one
set -u

event="${1:-error}"
message="${2:-}"
agent="${3:-}"

# The connectord token doubles as this box's identity to the control-plane.
# DIVE-5690: the file is 0640 root:claude-keys, which only admin seats can read.
# A standard seat re-runs this script as root through its exact-path sudoers
# grant (`sudo -l` asks first, so a seat without the grant stays a silent
# no-op). The token never reaches the seat. Root does not re-enter this branch.
# DIVE-11001: box-api.env holds the box's key for the API; connectord.env is read
# only while that file is absent (or holds no key).
key_file="${FIVE_BOX_API_ENV:-/etc/5dive/box-api.env}"
token_file="/etc/5dive/connectord.env"
[ -e "$key_file" ] && token_file="$key_file"
if [ ! -r "$token_file" ]; then
  if [ -e "$token_file" ] && [ "$(id -u)" != 0 ] \
     && sudo -n -l /usr/local/lib/5dive/push-notify.sh "$event" "$message" "$agent" >/dev/null 2>&1; then
    exec sudo -n /usr/local/lib/5dive/push-notify.sh "$event" "$message" "$agent"
  fi
  exit 0
fi
if [ "$token_file" = "$key_file" ]; then
  token=$(sed -n 's/^BOX_API_TOKEN=//p' "$token_file" 2>/dev/null | head -1)
  [ -n "$token" ] || token=$(sed -n 's/^CONNECTORD_TOKEN=//p' /etc/5dive/connectord.env 2>/dev/null | head -1)
else
  token=$(sed -n 's/^CONNECTORD_TOKEN=//p' "$token_file" 2>/dev/null | head -1)
fi
[ -n "$token" ] || exit 0

# Best-effort agent label when the caller didn't pass one.
if [ -z "$agent" ]; then
  agent=$(sed -n 's/^FIVE_SERVER_NAME=//p' /etc/5dive/provisioning.env 2>/dev/null | head -1)
  [ -n "$agent" ] || agent=$(hostname -s 2>/dev/null || echo agent)
fi

api_base="${FIVE_API_BASE:-https://api.5dive.com}"
body=$(jq -nc --arg e "$event" --arg a "$agent" --arg m "$message" \
        '{event:$e, agent:$a, message:$m}' 2>/dev/null) || exit 0

# DIVE-10951: the bearer rides curl's STDIN (`-H @-`), never argv: a command
# line is visible to other users on the box, a stdin is not.
printf 'Authorization: Bearer %s\n' "$token" \
  | curl -fsS --max-time 5 -X POST "$api_base/server/push/event" \
      -H @- \
      -H "Content-Type: application/json" \
      --data "$body" >/dev/null 2>&1 || true
token=""

exit 0
