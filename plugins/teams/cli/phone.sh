# shellcheck shell=bash
# plugins/teams/cli/phone.sh — `5dive agent teams phone …` (DIVE-9956), sourced
# by bin/teams. The agent's own number on the firm's Microsoft Teams: calls to
# it are answered by the agent's voice, and the agent can call out from it.
#
#   connect <agent> --number=<+E.164> --resource-account=<object id>
#           --tenant-id=<id> --acs-resource-id=<immutable id>
#           [--hook-url=<url> --hook-secret-from-stdin] [--instructions-file=<path>]
#           [--voice=<name>] [--task=<DIVE-N>]
#   status <agent> [--json]
#   call <agent> <+E.164> --brief="<what the call is for>" [--language=<lang>]
#   interpret <agent> <+E.164> --owner=<+E.164> --their-language=<lang> [--owner-language=<lang>]
#   disconnect <agent>
#
# Two keys, the firm's own, arrive only through a one-time secret link into
# /etc/5dive/connectors/teams-phone-<agent>.env: ACS_CONNECTION_STRING (its
# Azure Communication Services resource, Keys page) and OPENAI_API_KEY (the
# voice). The webhook secret for calls-become-tasks comes on stdin.
#
# connect, in order: refuses on an offline server unless Teams is opened;
# reads the keys; gives the agent a public name teams-phone-<agent>.<domain>
# (never a 5dive relay); writes ~/.claude/channels/teams/phone.json (0600,
# the agent's); lets the firm's ACS take calls for the resource account;
# copies the bridge to $PHONE_LIB_DIR and starts 5dive-teams-phone@<agent>;
# prints the one Event Grid line the firm's IT adds in Azure.

PHONE_LIB_DIR="${TEAMS_PHONE_LIB_DIR:-/usr/local/lib/5dive-teams-phone}"
PHONE_UNIT_DIR="${TEAMS_SYSTEMD_DIR:-/etc/systemd/system}"
PHONE_PORT_BASE=40000
PHONE_PORT_SPAN=800

_phone_bun() { local b="${TEAMS_PHONE_BUN:-$(command -v bun 2>/dev/null || true)}"; [[ -n "$b" ]] || b=/usr/local/bin/bun; readlink -f "$b" 2>/dev/null || printf '%s' "$b"; }
_phone_conn() { printf '%s/teams-phone-%s.env' "$CONNECTORS_DIR" "$1"; }
_phone_cfg()  { printf '%s/phone.json' "$(_state_dir "$1")"; }
_phone_get()  { jq -r --arg k "$2" '.[$k] // empty' "$(_phone_cfg "$1")" 2>/dev/null || true; }

# KEY=value from the connector file, quotes stripped; empty when absent.
_phone_secret() {
  local f; f=$(_phone_conn "$1")
  [[ -r "$f" ]] || return 1
  local v; v=$(sed -n "s/^$2=//p" "$f" | tail -1)
  v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
  [[ -n "$v" ]] || return 1
  printf '%s' "$v"
}

_phone_has_route() { local out; out=$("$FIVEDIVE_BIN" route ls 2>/dev/null) || true
  grep -qE "(^|[[:space:]])teams-phone-$1([[:space:]]|$)" <<<"$out"; }

_phone_pick_port() {
  local uid; uid=$(id -u "$(_agent_user "$1")")
  local i p
  for ((i = 0; i < PHONE_PORT_SPAN; i++)); do
    p=$((PHONE_PORT_BASE + (uid + i) % PHONE_PORT_SPAN))
    _port_free "$p" && { echo "$p"; return 0; }
  done
  return 1
}

_phone_unit() {
  local bun="$1"
  cat <<UNIT
# Written by \`5dive agent teams phone connect\` (DIVE-9956).
[Unit]
Description=Teams phone number for agent %i: answers and places its calls
After=network-online.target
Wants=network-online.target

[Service]
User=agent-%i
Environment=HOME=${HOME_ROOT}/agent-%i
ExecStart=$bun $PHONE_LIB_DIR/server.ts
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
}

phone_connect() {
  local agent="" number="" ra="" tenant="" acsid="" hook_url="" hook_stdin=0 ifile="" voice="" task="" a
  for a in "$@"; do
    case "$a" in
      --number=*) number="${a#*=}" ;;
      --resource-account=*) ra="${a#*=}" ;;
      --tenant-id=*) tenant="${a#*=}" ;;
      --acs-resource-id=*) acsid="${a#*=}" ;;
      --hook-url=*) hook_url="${a#*=}" ;;
      --hook-secret-from-stdin) hook_stdin=1 ;;
      --instructions-file=*) ifile="${a#*=}" ;;
      --voice=*) voice="${a#*=}" ;;
      --task=*) task="${a#*=}" ;;
      --acs-connection-string=*|--openai-api-key=*|--access-key=*|--hook-secret=*)
        fail "$E_VALIDATION" "keys are never arguments (they would sit in the shell history and the audit log). They arrive through a one-time link: rerun with --task=<DIVE-N>" ;;
      -*) fail "$E_USAGE" "unknown flag: $a" ;;
      *) [[ -z "$agent" ]] && agent="$a" || fail "$E_USAGE" "one agent at a time" ;;
    esac
  done
  [[ -n "$agent" ]] || fail "$E_USAGE" "usage: 5dive agent teams phone connect <agent> --number=<+E.164> --resource-account=<id> --tenant-id=<id> --acs-resource-id=<id>"
  teams_refuse_offline
  [[ $EUID -eq 0 ]] || fail "$E_PERMISSION" "run it as root: sudo 5dive agent teams phone connect $agent …"
  _name_ok "$agent" || fail "$E_VALIDATION" "not an agent name: $agent"
  _agent_json "$agent" >/dev/null || fail "$E_NOT_FOUND" "no agent named '$agent'"

  # A re-run keeps what it already knows.
  [[ -n "$number" ]] || number=$(_phone_get "$agent" number)
  [[ -n "$ra" ]] || ra=$(_phone_get "$agent" resource_account_oid)
  [[ -n "$tenant" ]] || tenant=$(_phone_get "$agent" tenant_id)
  [[ -n "$acsid" ]] || acsid=$(_phone_get "$agent" acs_resource_id)
  [[ "$number" =~ ^\+[1-9][0-9]{6,14}$ ]] || fail "$E_VALIDATION" "--number must be the resource account's number in +E.164 form, e.g. +12065550123"
  _guid_ok "$ra" || fail "$E_VALIDATION" "--resource-account must be the Teams resource account's object id, a GUID (Get-CsOnlineApplicationInstance shows it as ObjectId)"
  _guid_ok "$tenant" || fail "$E_VALIDATION" "--tenant-id must be your Microsoft 365 Directory (tenant) ID, a GUID"
  _guid_ok "$acsid" || fail "$E_VALIDATION" "--acs-resource-id must be the Communication Services resource's immutable id, a GUID (Azure portal > the resource > Overview > JSON view)"

  local conn key
  if ! conn=$(_phone_secret "$agent" ACS_CONNECTION_STRING) || ! key=$(_phone_secret "$agent" OPENAI_API_KEY); then
    if [[ -n "$task" ]]; then
      step "Asking for the two keys through a one-time link (task $task)"
      "$FIVEDIVE_BIN" task need "$task" --type=secret --secret-key=ACS_CONNECTION_STRING,OPENAI_API_KEY --connector="teams-phone-$agent" \
        --ask="Paste two keys for $agent's phone number: the Azure Communication Services connection string (Azure portal, your Communication Services resource, Keys) and an OpenAI API key for the voice. They go only to this server." \
        || fail "$E_AUTH_REQUIRED" "could not open the secret request on $task"
      echo "Waiting for the keys. When they are in, run the same connect again." >&2
      exit "$E_AUTH_REQUIRED"
    fi
    fail "$E_AUTH_REQUIRED" "the two keys are not on this server yet. Rerun with --task=<DIVE-N> to send a one-time link"
  fi

  local hook_secret=""
  if (( hook_stdin )); then
    IFS= read -r hook_secret || true
    [[ ${#hook_secret} -ge 16 ]] || fail "$E_VALIDATION" "the webhook secret on stdin is missing or too short"
  else
    hook_secret=$(_phone_get "$agent" task_hook_secret)
  fi
  [[ -n "$hook_url" ]] || hook_url=$(_phone_get "$agent" task_hook_url)
  [[ "$hook_url" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?/hooks/[A-Za-z0-9._-]+$ ]] \
    || fail "$E_VALIDATION" "--hook-url must be the agent's own webhook trigger (https://<box>/hooks/<name>), with its secret on stdin: --hook-secret-from-stdin. The phone-assistant skill, step 1, makes one."
  [[ -n "$hook_secret" ]] || fail "$E_VALIDATION" "pass the webhook's secret on stdin with --hook-secret-from-stdin"

  local instructions=""
  if [[ -n "$ifile" ]]; then
    [[ -r "$ifile" ]] || fail "$E_NOT_FOUND" "cannot read $ifile"
    instructions=$(head -c 6000 "$ifile")
  else
    instructions=$(_phone_get "$agent" instructions)
  fi
  [[ -n "$instructions" ]] || instructions="You are ${agent^}, an AI teammate at this company, answering its phone. Take a clear message: who is calling, how to reach them, what they need."

  local user; user=$(_agent_user "$agent")
  local dir; dir=$(_state_dir "$agent")
  local port; port=$(_phone_get "$agent" port)
  [[ "$port" =~ ^[0-9]+$ ]] || port=$(_phone_pick_port "$agent") || fail "$E_VALIDATION" "no free port in ${PHONE_PORT_BASE}-$((PHONE_PORT_BASE + PHONE_PORT_SPAN - 1))"

  # Microsoft first: a refusal here leaves nothing published or written.
  step "Letting your Communication Services resource take calls for the number"
  local out
  if ! out=$(ACS_CONNECTION_STRING="$conn" "$(_phone_bun)" "$TEAMS_PLUGIN_ROOT/phone/assign.ts" "$tenant" "$ra" 2>&1); then
    fail "$E_VALIDATION" "Microsoft refused to link the number to Communication Services: $out. Check the resource account was linked first: Set-CsOnlineApplicationInstance -Identity <account> -AcsResourceId $acsid"
  fi

  local domain
  domain=$(_domain) || fail "$E_VALIDATION" "this server has no public name for Microsoft to reach. Teams phone needs one (a self-hosted server: point a tunnel at http://127.0.0.1:$port and ask us)"
  if ! _phone_has_route "$agent"; then
    step "Publishing teams-phone-$agent.$domain for this agent's calls"
    "$FIVEDIVE_BIN" route add "teams-phone-$agent" --port="$port" >&2 || fail "$E_VALIDATION" "could not publish teams-phone-$agent.$domain"
  fi
  local public="https://teams-phone-$agent.$domain"

  local ptok ctok
  ptok=$(_phone_get "$agent" path_token); [[ "$ptok" =~ ^[0-9a-f]{40,}$ ]] || ptok=$(openssl rand -hex 24)
  ctok=$(_phone_get "$agent" control_token); [[ "$ctok" =~ ^[0-9a-f]{40,}$ ]] || ctok=$(openssl rand -hex 24)

  step "Writing the agent's phone settings"
  install -d -o "$user" -g "$(id -gn "$user")" -m 700 "$dir"
  local tmp; tmp=$(mktemp)
  jq -n --argjson port "$port" --arg pub "$public" --arg pt "$ptok" --arg ct "$ctok" --arg conn "$conn" --arg acsid "$acsid" \
        --arg ten "$tenant" --arg ra "$ra" --arg num "$number" --arg key "$key" --arg ins "$instructions" \
        --arg hu "$hook_url" --arg hs "$hook_secret" --arg voice "$voice" '
    {port:$port, public_url:$pub, path_token:$pt, control_token:$ct, acs_connection_string:$conn, acs_resource_id:$acsid,
     tenant_id:$ten, resource_account_oid:$ra, number:$num, openai_api_key:$key, instructions:$ins,
     task_hook_url:$hu, task_hook_secret:$hs}
    + (if $voice != "" then {voice:$voice} else {} end)' >"$tmp"
  install -o "$user" -g "$(id -gn "$user")" -m 600 "$tmp" "$dir/phone.json"
  rm -f "$tmp"
  unset conn key hook_secret

  step "Starting the phone line for $agent"
  install -d -m 755 "$PHONE_LIB_DIR"
  install -m 644 "$TEAMS_PLUGIN_ROOT"/phone/{acs,jwt,realtime,server}.ts "$PHONE_LIB_DIR/"
  _phone_unit "$(_phone_bun)" >"$PHONE_UNIT_DIR/5dive-teams-phone@.service"
  "$SYSTEMCTL" daemon-reload >/dev/null 2>&1 || true
  "$SYSTEMCTL" enable "5dive-teams-phone@$agent" >/dev/null 2>&1 || warn "could not enable 5dive-teams-phone@$agent at boot"
  "$SYSTEMCTL" restart "5dive-teams-phone@$agent" || fail "$E_VALIDATION" "the phone line did not start: journalctl -u 5dive-teams-phone@$agent"
  teams_audit phone connect "$agent" "--number=$number" "--resource-account=$ra" "--port=$port"

  cat <<EOF

${agent^}'s phone line is set up for $number.

Last step for your IT, once, in the Azure portal (about 2 minutes):
  Your Communication Services resource > Events > + Event Subscription
    Event type:  Incoming Call
    Endpoint:    Web Hook, this address (keep it private, it is the line's key):
                 $public/p/$ptok/incoming
    Filters > Advanced filter:  data.to.rawId  String contains  $ra
Then call $number: ${agent^} answers. What callers want lands on its task board.

${agent^} calls out with:  5dive agent teams phone call $agent <+number> --brief="<what for>"
Guide: $TEAMS_PLUGIN_ROOT/docs/IT-GUIDE.md (Phone numbers)
EOF
}

phone_status() {
  local agent="" json=0 a
  for a in "$@"; do case "$a" in --json) json=1 ;; -*) fail "$E_USAGE" "unknown flag: $a" ;; *) agent="$a" ;; esac; done
  [[ -n "$agent" ]] || fail "$E_USAGE" "usage: 5dive agent teams phone status <agent> [--json]"
  _name_ok "$agent" || fail "$E_VALIDATION" "not an agent name: $agent"
  local cfg; cfg=$(_phone_cfg "$agent")
  local connected=false number="" port="" endpoint="" listening=false healthy=false
  if [[ -r "$cfg" ]] && jq -e '.number and .port and .public_url' "$cfg" >/dev/null 2>&1; then
    connected=true
    number=$(jq -r .number "$cfg"); port=$(jq -r .port "$cfg"); endpoint=$(jq -r .public_url "$cfg")
    [[ -n "$(ss -Hltn "( sport = :$port )" 2>/dev/null)" ]] && listening=true
    curl -fsS -m 3 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 && healthy=true
  elif [[ -e "$cfg" ]]; then
    connected=unknown   # there, but not readable by this user: ask with sudo
  fi
  if (( json )); then
    jq -n --arg a "$agent" --arg c "$connected" --arg n "$number" --arg p "$port" --arg e "$endpoint" --argjson l "$listening" --argjson h "$healthy" \
      '{ok:true, data:{agent:$a, connected:$c, number:$n, port:$p, endpoint:$e, listening:$l, healthy:$h}}'
    return 0
  fi
  echo "agent:      $agent"
  echo "connected:  $connected${number:+ ($number)}"
  [[ "$connected" == true ]] && { echo "endpoint:   $endpoint"; echo "listening:  $listening (127.0.0.1:$port, healthy=$healthy)"; }
  return 0
}

# The agent runs this itself (its own config is its own file), or root does.
phone_call() {
  local agent="" to="" brief="" lang="" a
  for a in "$@"; do
    case "$a" in
      --brief=*) brief="${a#*=}" ;;
      --language=*) lang="${a#*=}" ;;
      -*) fail "$E_USAGE" "unknown flag: $a" ;;
      *) if [[ -z "$agent" ]]; then agent="$a"; elif [[ -z "$to" ]]; then to="$a"; else fail "$E_USAGE" "one number at a time"; fi ;;
    esac
  done
  [[ -n "$agent" && -n "$to" && -n "$brief" ]] || fail "$E_USAGE" "usage: 5dive agent teams phone call <agent> <+E.164> --brief=\"<what the call is for>\" [--language=<lang>]"
  _name_ok "$agent" || fail "$E_VALIDATION" "not an agent name: $agent"
  [[ "$to" =~ ^\+[1-9][0-9]{6,14}$ ]] || fail "$E_VALIDATION" "the number must be in +E.164 form, e.g. +66212345678"
  local cfg; cfg=$(_phone_cfg "$agent")
  [[ -r "$cfg" ]] || fail "$E_NOT_FOUND" "$agent has no Teams phone line here (or run it as $agent): 5dive agent teams phone connect"
  local port ctok; port=$(jq -r '.port // empty' "$cfg"); ctok=$(jq -r '.control_token // empty' "$cfg")
  [[ "$port" =~ ^[0-9]+$ && -n "$ctok" ]] || fail "$E_VALIDATION" "$agent's phone settings are incomplete: rerun phone connect"
  local body res
  body=$(jq -cn --arg to "$to" --arg b "$brief" --arg l "$lang" '{to:$to, brief:$b} + (if $l != "" then {language:$l} else {} end)')
  res=$(curl -sS -m 20 -X POST "http://127.0.0.1:$port/control/call" -H "content-type: application/json" \
        -H @<(printf 'x-control-token: %s\n' "$ctok") --data-binary "$body" 2>&1) \
    || fail "$E_VALIDATION" "the phone line is not answering: systemctl status 5dive-teams-phone@$agent"
  if jq -e '.ok == true' <<<"$res" >/dev/null 2>&1; then
    echo "Calling $to now. The outcome lands on $agent's task board when the call ends."
  else
    fail "$E_VALIDATION" "the call did not start: $(jq -r '.error.message // .' <<<"$res" 2>/dev/null || echo "$res")"
  fi
}

# Interpreter (DIVE-10455): call the owner, then bring the other side into
# the same call; the voice only translates between them. The record of what
# was said both ways lands on the board when the call ends.
phone_interpret() {
  local agent="" to="" owner="" ol="" tl="" a
  for a in "$@"; do
    case "$a" in
      --owner=*) owner="${a#*=}" ;;
      --owner-language=*) ol="${a#*=}" ;;
      --their-language=*) tl="${a#*=}" ;;
      -*) fail "$E_USAGE" "unknown flag: $a" ;;
      *) if [[ -z "$agent" ]]; then agent="$a"; elif [[ -z "$to" ]]; then to="$a"; else fail "$E_USAGE" "one number at a time"; fi ;;
    esac
  done
  [[ -n "$agent" && -n "$to" && -n "$owner" && -n "$tl" ]] || fail "$E_USAGE" "usage: 5dive agent teams phone interpret <agent> <+E.164 to call> --owner=<owner's +E.164> --their-language=<language> [--owner-language=English]"
  [[ -n "$ol" ]] || ol=English
  _name_ok "$agent" || fail "$E_VALIDATION" "not an agent name: $agent"
  [[ "$to" =~ ^\+[1-9][0-9]{6,14}$ && "$owner" =~ ^\+[1-9][0-9]{6,14}$ ]] || fail "$E_VALIDATION" "both numbers must be in +E.164 form, e.g. +66212345678"
  local cfg; cfg=$(_phone_cfg "$agent")
  [[ -r "$cfg" ]] || fail "$E_NOT_FOUND" "$agent has no Teams phone line here (or run it as $agent): 5dive agent teams phone connect"
  local port ctok; port=$(jq -r '.port // empty' "$cfg"); ctok=$(jq -r '.control_token // empty' "$cfg")
  [[ "$port" =~ ^[0-9]+$ && -n "$ctok" ]] || fail "$E_VALIDATION" "$agent's phone settings are incomplete: rerun phone connect"
  local body res
  body=$(jq -cn --arg o "$owner" --arg to "$to" --arg ol "$ol" --arg tl "$tl" '{owner:$o, to:$to, owner_language:$ol, their_language:$tl}')
  res=$(curl -sS -m 20 -X POST "http://127.0.0.1:$port/control/interpret" -H "content-type: application/json" \
        -H @<(printf 'x-control-token: %s\n' "$ctok") --data-binary "$body" 2>&1) \
    || fail "$E_VALIDATION" "the phone line is not answering: systemctl status 5dive-teams-phone@$agent"
  if jq -e '.ok == true' <<<"$res" >/dev/null 2>&1; then
    echo "Calling the owner at $owner now, then $to. $agent interprets $ol ⇄ $tl; what was said lands on its task board when the call ends."
  else
    fail "$E_VALIDATION" "the call did not start: $(jq -r '.error.message // .' <<<"$res" 2>/dev/null || echo "$res")"
  fi
}

phone_disconnect() {
  local agent="${1:-}"
  [[ -n "$agent" ]] || fail "$E_USAGE" "usage: 5dive agent teams phone disconnect <agent>"
  [[ $EUID -eq 0 ]] || fail "$E_PERMISSION" "run it as root: sudo 5dive agent teams phone disconnect $agent"
  _name_ok "$agent" || fail "$E_VALIDATION" "not an agent name: $agent"
  "$SYSTEMCTL" disable --now "5dive-teams-phone@$agent" >/dev/null 2>&1 || true
  _phone_has_route "$agent" && { "$FIVEDIVE_BIN" route rm "teams-phone-$agent" >/dev/null 2>&1 || warn "could not remove teams-phone-$agent"; }
  rm -f "$(_phone_cfg "$agent")"
  teams_audit phone disconnect "$agent"
  echo "$agent's phone line is off. Its number stays yours in Teams; your IT can delete the Event Grid subscription for it."
}

teams_phone() {
  local sub="${1:-}"; [[ $# -gt 0 ]] && shift
  case "$sub" in
    connect) phone_connect "$@" ;;
    status) phone_status "$@" ;;
    call) phone_call "$@" ;;
    interpret) phone_interpret "$@" ;;
    disconnect) phone_disconnect "$@" ;;
    *) fail "$E_USAGE" "usage: 5dive agent teams phone connect|status|call|interpret|disconnect <agent> …" ;;
  esac
}
