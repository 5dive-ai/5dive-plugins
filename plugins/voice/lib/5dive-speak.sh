#!/usr/bin/env bash
# 5dive-speak — turn text into a Telegram-ready OGG/Opus voice reply.
#
# THIS WRAPPER EXISTS BECAUSE THE "LOCAL" HALF WAS NEVER LOCAL (DIVE-4439).
# Until now agents were told, in projects/CLAUDE.md, to "use edge-tts with
# ffmpeg". edge-tts is an UNOFFICIAL client for Microsoft Edge's ONLINE neural
# voices: every reply's text already left the box, and the client breaks
# whenever Microsoft rotates its token scheme. So there was no backend to
# choose between — there was one undeclared network call. Both backends now go
# through one wrapper that says which is which:
#
#   local       edge-tts (free; reply TEXT goes to Microsoft — see above)
#   openrouter  OpenRouter /audio/speech (paid, official, ~$0.0045 per 300-char
#               reply; reply TEXT goes to OpenRouter and its upstream)
#
# Neither keeps text on the box. That is the honest statement, and it is why
# the README wording changed rather than the default.
#
# Usage:
#   5dive-speak "some text"                 # prints the .ogg path on stdout
#   5dive-speak --out=reply.ogg "some text"
#   printf '%s' "$long" | 5dive-speak -     # read the text from stdin
#   5dive-speak --voice=<v> ... --backend=local|openrouter
set -uo pipefail

# shellcheck source=/dev/null
. "${VOICE_LIB:-/usr/local/lib/5dive/voice-backend.sh}"

OUT=""
VOICE_OVERRIDE=""
BACKEND_OVERRIDE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --out=*)     OUT="${1#*=}"; shift ;;
    --voice=*)   VOICE_OVERRIDE="${1#*=}"; shift ;;
    --backend=*) BACKEND_OVERRIDE="${1#*=}"; shift ;;
    -h|--help)
      sed -n '/^# Usage:/,/^set -uo/p' "$0" | sed 's/^# \{0,1\}//; $d'; exit 0 ;;
    --) shift; break ;;
    -) break ;;
    -*) echo "usage: 5dive-speak [--out=<file.ogg>] [--voice=<v>] [--backend=local|openrouter] <text>|-" >&2; exit 2 ;;
    *) break ;;
  esac
done

TEXT="${1:-}"
if [[ "$TEXT" == "-" || -z "$TEXT" ]]; then TEXT="$(cat)"; fi
[[ -n "${TEXT//[[:space:]]/}" ]] \
  || { echo "usage: 5dive-speak [--out=<file.ogg>] <text>|-" >&2; exit 2; }

# DIVE-5520: the owner's off switch. `5dive plugin disable voice` used to stop
# only the `5dive voice` verb, and this wrapper kept speaking, so "voice off" in
# a settings screen still sent voice notes. Off = the box has a voice plugin
# record and no copy of it is enabled. A box with no record at all (an engine
# the box installer put there before the plugin existed) speaks as before.
# Hearing is not gated: an agent must still understand the note it answers.
VOICE_PLUGINS_JSON="${VOICE_PLUGINS_JSON:-${STATE_DIR:-/var/lib/5dive}/plugins/installed.json}"
if [[ -r "$VOICE_PLUGINS_JSON" ]] && command -v jq >/dev/null 2>&1 \
   && jq -e '[to_entries[] | select(.key == "voice" or (.key | startswith("voice@")))]
             | length > 0 and all(.value.enabled != true)' "$VOICE_PLUGINS_JSON" >/dev/null 2>&1; then
  echo "5dive-speak: voice replies are switched off on this server by its owner. Answer in text only, and do not mention voice." >&2
  exit 3
fi

# DIVE-7559: local-only mode. Both voices are online services (edge-tts is
# Microsoft's, OpenRouter is a cloud), so with nothing allowed to leave the
# office there is no voice to speak with: text only. Hearing is not gated; it
# runs on local whisper (voice_effective_from).
if voice_local_only; then
  echo "5dive-speak: voice replies are off on this server: it runs in local-only mode, and every voice service is online. Answer in text only, and do not mention voice." >&2
  exit 3
fi

[[ -n "$OUT" ]] || OUT="$(mktemp --suffix=.ogg /tmp/5dive-speak.XXXXXX)"
BACKEND="${BACKEND_OVERRIDE:-$(voice_effective_backend)}"

voice_require_cmd ffmpeg || exit 1

# Telegram plays a voice message only as OGG/Opus; anything else arrives as a
# file attachment with a paperclip. Every backend emits MP3 or raw PCM, so the
# conversion is the shared tail, not a per-backend detail. Raw PCM carries no
# header, so its shape comes in as ffmpeg input options (DIVE-5162).
to_ogg() {  # to_ogg <src> [<ffmpeg input options>...]
  local src="$1"; shift
  ffmpeg -hide_banner -loglevel error -y "$@" -i "$src" -c:a libopus -b:a 32k -ar 48000 -ac 1 "$OUT" </dev/null || return 1
  [[ -s "$OUT" ]] || { echo "5dive voice: the audio could not be converted to a voice note" >&2; return 1; }
}

# edge_heal — run edge-tts-heal; succeeds only when edge-tts changed version.
# A seat cannot write the venv, so it goes through `sudo -n`, which the sudoers
# line setup writes allows for this one command with no arguments. No helper,
# or no sudo line: nothing to heal with, and the reply fails as before.
edge_heal() {
  local heal="${VOICE_EDGE_HEAL:-/usr/local/lib/5dive/edge-tts-heal}"
  [[ -x "$heal" ]] || return 1
  if [[ $EUID -eq 0 ]]; then "$heal" 2>/dev/null
  else "${VOICE_SUDO:-sudo}" -n "$heal" 2>/dev/null; fi
}

speak_local() {
  local voice mp3
  # DIVE-5443: --voice, then an `edge_voice=` line the owner wrote, then this
  # agent's own voice, then Aria. The `# edge_voice=` line setup seeds is a
  # comment and counts as unset, so no box is flattened back to one voice.
  voice="${VOICE_OVERRIDE:-$(voice_config_get edge_voice)}"
  [[ -n "$voice" ]] || voice=$(voice_agent_edge_voice "$TEXT") || voice="$VOICE_DEFAULT_EDGE_VOICE"
  [[ -n "$voice" ]] || voice="$VOICE_DEFAULT_EDGE_VOICE"
  voice_require_cmd edge-tts || return 1
  mp3="$(mktemp --suffix=.mp3 /tmp/5dive-speak.XXXXXX)"
  # DIVE-7247: Microsoft's service drops calls in bursts (NoAudioReceived on 1
  # of 8 back-to-back runs, then every reply for three minutes), and one try
  # lost the voice note. Try 6 times, 1, 2, 4, 8 and 8 s apart (VOICE_EDGE_BACKOFF):
  # live runs of 4 and 5 failures lasted ~18 s, and 3 tries covered only ~13 s.
  # Keep the error.
  local err tries=0 ok=0 wait last
  err="$(mktemp /tmp/5dive-speak.XXXXXX)"
  for wait in ${VOICE_EDGE_BACKOFF-1 2 4 8 8} stop; do
    tries=$((tries + 1))
    edge-tts --voice "$voice" --text "$TEXT" --write-media "$mp3" >/dev/null 2>"$err" && [[ -s "$mp3" ]] && { ok=1; break; }
    [[ "$wait" == stop ]] && break
    # A refused handshake is Microsoft rejecting this edge-tts's token, not a
    # burst: waiting does not fix it, a newer edge-tts does (below).
    grep -qE 'WSServerHandshakeError|Invalid response status' "$err" && break
    sleep "$wait"
  done
  # DIVE-7409: Microsoft rotates the token edge-tts sends, and each rotation
  # needs a newer edge-tts. The nightly upgrade left every reply failing until
  # 03:00, and a self-hosted box with auto-update off never got it. So after a
  # failure, upgrade edge-tts once (edge-tts-heal: at most once an hour per box)
  # and, only if its version changed, try this reply once more.
  if (( ! ok )) && edge_heal; then
    tries=$((tries + 1))
    edge-tts --voice "$voice" --text "$TEXT" --write-media "$mp3" >/dev/null 2>"$err" && [[ -s "$mp3" ]] && ok=1
  fi
  if (( ! ok )); then
    last=$(grep -v '^[[:space:]]*$' "$err" | tail -n1)
    rm -f "$mp3" "$err"
    local tip=" If it keeps failing, the paid OpenRouter voice is an option: sudo 5dive voice backend openrouter."
    [[ -n "${SPEAK_KEY_FALLBACK:-}" ]] && tip=""
    echo "5dive voice: edge-tts failed $tries times${last:+ ($last)}. Microsoft's free voice service is failing for now, not broken for good: send this reply as text and try voice again shortly.$tip" >&2
    return 1
  fi
  rm -f "$err"
  to_ogg "$mp3"; local rc=$?; rm -f "$mp3"; return $rc
}

# tts_call <model> <voice> [<instructions>] — one /audio/speech call, then the
# OGG tail. A model that answers PCM (Gemini) is asked for PCM; every other model
# gets the request body it has always had, byte for byte.
tts_call() {
  local model="$1" voice="$2" instr="${3:-}" fmt raw
  fmt=$(voice_tts_format "$model")
  raw="$(mktemp --suffix=".$fmt" /tmp/5dive-speak.XXXXXX)"
  if ! VOICE_OR_ERRFILE="$raw" voice_openrouter_curl /audio/speech \
        -H "Content-Type: application/json" \
        --data "$(jq -nc --arg m "$model" --arg i "$TEXT" --arg v "$voice" --arg f "$fmt" --arg s "$instr" \
                    '{model:$m, input:$i, voice:$v, response_format:$f} + (if $s == "" then {} else {instructions:$s} end)')" \
        --output "$raw" >/dev/null; then
    rm -f "$raw"; return 1
  fi
  # An empty 200 is a failure, not silence to send: headerless PCM gives ffmpeg
  # nothing to refuse, so it would "convert" zero bytes into an OGG with no audio
  # and skip the fallback below (DIVE-5162, quinn iteration 1).
  [[ -s "$raw" ]] || { echo "5dive voice: OpenRouter returned no audio" >&2; rm -f "$raw"; return 1; }
  if [[ "$fmt" == pcm ]]; then to_ogg "$raw" -f s16le -ar 24000 -ac 1
  else to_ogg "$raw"; fi
  local rc=$?; rm -f "$raw"; return $rc
}

speak_openrouter() {
  voice_require_cmd jq || return 1
  # DIVE-5162: the calling agent's own character voice (its pack's voice.audio)
  # comes first, with its style as the delivery instruction. An explicit --voice
  # wins over it, as it wins over the box default. If the persona voice fails
  # the reply is still spoken, in the box default — a voice the user did not
  # expect beats a reply that never arrives.
  local persona pbase
  if [[ -z "$VOICE_OVERRIDE" ]] && persona=$(voice_persona_audio); then
    pbase="${persona%%$'\n'*}"
    tts_call "$(voice_persona_tts_model)" "$pbase" "${persona#*$'\n'}" && return 0
    echo "5dive voice: this agent's own voice ($pbase) did not work; speaking in the box default voice instead." >&2
  fi
  tts_call "$(voice_tts_model)" "${VOICE_OVERRIDE:-$(voice_tts_voice)}"
}

# DIVE-9950: a key that fails (OpenRouter's 402 once a capped key has under
# $0.50 left, a revoked key, an outage) no longer costs the voice note. THIS
# reply is spoken in the free voice (edge-tts) with the agent's own Microsoft
# voice; `backend` is not touched, so the next reply tries the key again and is
# back on it the moment it works. Per reply, never a mode switch. The reply
# TEXT then goes to Microsoft, as on the free voice: `fallback_local=0` in the
# voice config turns this off, and an explicit --backend=openrouter (a test of
# the key) never falls back. One stderr line names the switch, without the key
# or the text.
key_fallback_allowed() {
  [[ -z "$BACKEND_OVERRIDE" ]] || return 1
  [[ "$(voice_config_get fallback_local 1)" != 0 ]]
}

case "$BACKEND" in
  openrouter)
    if ! speak_openrouter; then
      key_fallback_allowed || exit 1
      echo "5dive voice: the OpenRouter voice failed for this reply; speaking it in the free voice (edge-tts) instead. The next reply tries OpenRouter again." >&2
      VOICE_OVERRIDE="" SPEAK_KEY_FALLBACK=1
      speak_local || exit 1
    fi ;;
  local)      speak_local || exit 1 ;;
  *)          echo "5dive voice: unknown backend '$BACKEND'" >&2; exit 2 ;;
esac

printf '%s\n' "$OUT"
