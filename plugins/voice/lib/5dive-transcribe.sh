#!/usr/bin/env bash
# 5dive-transcribe — turn a voice file into text.
#
# TWO BACKENDS, ONE OUTPUT CONTRACT (DIVE-4439):
#   local       (default) POST to the warm whisper-service on :8765. Audio never
#               leaves the box.
#   openrouter  POST to OpenRouter's /audio/transcriptions. More accurate, costs
#               about $0.00006 for a 20s note — AND THE AUDIO LEAVES THE BOX.
# Switch with:  sudo 5dive voice backend local|openrouter
# Hearing alone: sudo 5dive voice config set stt_backend local|openrouter
#
# WHEN LOCAL HEARING FAILS (DIVE-5398). A box that already SPEAKS on OpenRouter
# (backend=openrouter, hearing split off with stt_backend=local — the 5dive box
# default) hears that one note on OpenRouter instead, and says so on stderr.
# Its reply text already goes there, so the audio following it moves no new
# kind of data off the box, and a note the user already sent is not dropped.
# A box whose `backend` is local keeps the one-way rule in voice-backend.sh:
# it never reaches the network, whatever key sits on disk. If nothing can hear
# the note, stderr tells the calling agent to ask the user to type: the owner of
# a Mini App box has no shell, so a sudo hint relayed to them is a dead end.
#
# stdout is identical either way: the transcript, one line, nothing else. That
# is load-bearing — every agent on the box already parses it, and a backend
# switch that changed the output shape would be a rewrite disguised as a flag.
#
# faster-whisper runs as user `claude` (whisper-service.service) and can't read
# /home/agent-<name>/.claude/channels/telegram/inbox/*.oga (mode 0700 home), so
# the file is staged under /tmp first. Wrapping cp + curl behind a single binary
# lets agents pre-allow Bash(5dive-transcribe:*) — without it every voice
# message would prompt the user.
#
# Usage:
#   5dive-transcribe <path>            # plain text on stdout
#   5dive-transcribe --json <path>     # full backend JSON response
#   5dive-transcribe --backend=<b> ... # override for one call (testing)
#   5dive-transcribe --lang=<code> ... # the note's language (ru, en…), or auto
#
# WHICH LANGUAGE THE NOTE IS HEARD IN (DIVE-6872, DIVE-7532). whisper guesses
# the language from the note itself, and guesses wrong: local `base` heard a
# noisy 2-3 s Cyrillic «да, давай» as "That, that way.", and OpenRouter's
# whisper-large-v3-turbo heard a 43 s ENGLISH note as Korean. Told the
# language, each heard its note word for word. Both backends are told the same
# language, in this order:
#   1. --lang, when the caller passes it (auto = detect);
#   2. the owner's stt_language, whenever it is set at all — a code pins it, and
#      an explicit auto is the owner choosing detection for mixed-language notes;
#   3. unset: the language of the chat the note came from. A Telegram note sits
#      in <channel>/inbox/, and the telegram plugin keeps its sender's language
#      in <channel>/lite-lang (DIVE-5306). That file only says ru or en, and en
#      means "not ru" (a German or Ukrainian app writes en too), so only
#      a language other than en is passed;
#   4. otherwise whisper detects it, as it always has.
#
# THE BOX'S OWN WORDS (DIVE-10107). Nothing in a note's sound tells whisper how
# to spell "5dive" or an agent's name: local `base` heard "5dive" as "Five
# Guys". Both backends are handed a short list of them as a prompt, "5dive"
# then each agent's name, oldest first, under 200 characters: a longer prompt
# slows base and can surface in the transcript. OpenRouter gets it as `prompt`,
# and a model that refuses it is asked once more without it.
set -uo pipefail

# shellcheck source=/dev/null
. /usr/local/lib/5dive/voice-backend.sh

JSON_OUT=0
BACKEND_OVERRIDE=""
LANG_OVERRIDE=""
USAGE="usage: 5dive-transcribe [--json] [--backend=local|openrouter] [--lang=<code>|auto] <audio-path>"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --json) JSON_OUT=1; shift ;;
    --backend=*) BACKEND_OVERRIDE="${1#*=}"; shift ;;
    --lang=*)
      LANG_OVERRIDE="${1#*=}"; shift
      [[ "$LANG_OVERRIDE" =~ ^(auto|[a-z]{2,3})$ ]] \
        || { echo "5dive voice: '$LANG_OVERRIDE' is not a language code — use one such as ru or en, or auto" >&2; exit 2; }
      ;;
    --) shift; break ;;
    -*) echo "$USAGE" >&2; exit 2 ;;
    *) break ;;
  esac
done

SRC="${1:-}"
[[ -n "$SRC" && -f "$SRC" ]] \
  || { echo "$USAGE" >&2; exit 2; }

BACKEND="${BACKEND_OVERRIDE:-$(voice_effective_stt_backend)}"
# The warm whisper-service. Overridable so the offline harness can run its own
# fake beside a real service that already holds :8765.
WHISPER_URL="${VOICE_WHISPER_URL:-http://127.0.0.1:8765}"
# Why local hearing failed, in one line; set by transcribe_local.
LOCAL_FAIL=""
# Set by transcribe_local when whisper-service was still working at the wait's
# end: the note was too long for this box, not unheard (DIVE-5750).
LOCAL_TIMED_OUT=0
# The wait for whisper-service, before the audio's own length is added
# (DIVE-5750). Overridable so the offline harness can time out in a second.
WHISPER_BASE_WAIT="${VOICE_WHISPER_BASE_WAIT:-120}"
[[ "$WHISPER_BASE_WAIT" =~ ^[0-9]+$ ]] || WHISPER_BASE_WAIT=120

# audio_seconds — the note's length in whole seconds, or 0 when ffprobe is
# missing or cannot read it (the wait then falls back to the base alone).
audio_seconds() {
  local d
  command -v ffprobe >/dev/null 2>&1 || { echo 0; return; }
  d=$(timeout 15 ffprobe -v error -show_entries format=duration -of csv=p=0 -- "$SRC" 2>/dev/null | head -n1)
  d="${d%%.*}"
  [[ "$d" =~ ^[0-9]+$ ]] && echo "$d" || echo 0
}

# note_language — the language the backend is told, or nothing to let it
# detect one. The order is in the header (DIVE-6872).
note_language() {
  if [[ -n "$LANG_OVERRIDE" ]]; then
    [[ "$LANG_OVERRIDE" != auto ]] && printf '%s\n' "$LANG_OVERRIDE"
    return 0
  fi
  if [[ -n "$(voice_config_get stt_language)" ]]; then
    voice_stt_language
    return 0
  fi
  local inbox hint
  inbox=$(dirname -- "$SRC")
  [[ "$(basename -- "$inbox")" == inbox ]] || return 0
  hint=$(head -c 16 -- "$(dirname -- "$inbox")/lite-lang" 2>/dev/null | tr -d '[:space:]')
  [[ "$hint" =~ ^[a-z]{2,3}$ && "$hint" != en ]] && printf '%s\n' "$hint"
  return 0
}

# stt_vocabulary — "5dive, Felix, Maya": the words a note is likeliest to hold
# that whisper cannot spell from sound. The names are the box's agent seats
# (agent-<name> in passwd, readable by every seat that hears a note); the lead
# seat `claude` is skipped. Stops before a name would pass the cap.
STT_VOCABULARY_MAX=200
stt_vocabulary() {
  local words="5dive" seat word
  while read -r seat _; do
    [[ "$seat" =~ ^agent-([a-z][a-z0-9_-]{0,31})$ ]] || continue
    word="${BASH_REMATCH[1]^}"
    [[ ", ${words}," == *", ${word},"* ]] && continue
    (( ${#words} + ${#word} + 2 <= STT_VOCABULARY_MAX )) || break
    words+=", ${word}"
  done < <(voice_box_seats 2>/dev/null)
  printf '%s\n' "$words"
}

transcribe_openrouter() {
  voice_require_cmd ffmpeg || return 1
  voice_require_cmd jq || return 1
  local model wav resp lang prompt errf rc=1
  model=$(voice_stt_model)
  lang=$(note_language)
  prompt=$(stt_vocabulary)
  wav="$(mktemp --suffix=.wav /tmp/5dive-transcribe.XXXXXX)"
  # Mono 16-bit 16 kHz PCM: what every model on the endpoint accepts, and the
  # ONLY thing meta/muse-voice-transcribe-1.0 accepts. Converting unconditionally
  # is cheaper than branching per model and keeps Telegram's OGG/Opus working.
  if ! ffmpeg -hide_banner -loglevel error -y -i "$SRC" -ac 1 -ar 16000 -sample_fmt s16 "$wav" </dev/null; then
    rm -f "$wav"; echo "5dive voice: ffmpeg could not decode $SRC" >&2; return 1
  fi
  local fields=(-F "model=${model}" -F "response_format=json" -F "file=@${wav};type=audio/wav")
  # The language rides as the standard `language` field whenever one is known
  # (DIVE-7532; same order as local, see note_language), and the box's words as
  # `prompt` (DIVE-10107). A model that refuses a field (HTTP 400/422) is asked
  # again without the prompt, then without the language, so neither ever costs
  # the owner a note; any other failure is reported as it is.
  local -a extra
  while :; do
    extra=()
    [[ -n "$lang" ]] && extra+=(-F "language=${lang}")
    [[ -n "$prompt" ]] && extra+=(--form-string "prompt=${prompt}")
    errf="$(mktemp /tmp/5dive-transcribe.XXXXXX)"
    resp=$(voice_openrouter_curl /audio/transcriptions "${fields[@]}" "${extra[@]}" 2>"$errf"); rc=$?
    if (( rc != 0 && ${#extra[@]} > 0 )) && grep -qE 'returned HTTP (400|422):' "$errf"; then
      rm -f "$errf"
      if [[ -n "$prompt" ]]; then
        echo "5dive voice: OpenRouter refused the prompt for ${model}; hearing the note again without it." >&2
        prompt=""
      else
        echo "5dive voice: OpenRouter refused language=${lang} for ${model}; hearing the note again without it." >&2
        lang=""
      fi
      continue
    fi
    cat "$errf" >&2; rm -f "$errf"
    break
  done
  rm -f "$wav"
  (( rc == 0 )) || return 1
  if (( JSON_OUT )); then printf '%s\n' "$resp"
  else printf '%s' "$resp" | jq -r '.text // empty'; fi
}

transcribe_local() {
  voice_require_cmd jq || { LOCAL_FAIL="jq is missing"; return 1; }
  local ext staged payload resp code rc secs limit
  ext="${SRC##*.}"; [[ "$ext" == "$SRC" ]] && ext="bin"
  staged="$(mktemp --suffix=".${ext}" /tmp/5dive-transcribe.XXXXXX)"
  chmod 644 "$staged"
  cp -- "$SRC" "$staged" || { rm -f "$staged"; LOCAL_FAIL="could not stage the file for whisper-service"; return 1; }
  # A language rides the request only when one is known (DIVE-6872, see
  # note_language), and greedy decoding only when the owner turned it on
  # (DIVE-5869). The box's words always ride (DIVE-10107); a service started
  # on older code ignores the field and hears the note as before.
  payload=$(jq -nc --arg p "$staged" --arg l "$(note_language)" --arg f "$(voice_stt_fast)" \
    --arg v "$(stt_vocabulary)" \
    '{path:$p} + (if $l != "" then {language:$l} else {} end) + (if $f == "1" then {beam_size:1} else {} end)
     + (if $v != "" then {initial_prompt:$v} else {} end)')
  # The wait scales with the note (DIVE-5750). CPU whisper runs at about 0.4x
  # real time, so a fixed 120s cut off every note over ~5 minutes while the
  # service was still working on it, and threw the finished transcript away.
  # Base plus the audio's own length leaves ~2.5x headroom; a dead service
  # still fails at once on the connect, whatever the length.
  secs=$(audio_seconds)
  limit=$(( WHISPER_BASE_WAIT + secs ))
  # No -f: a 500 carries the service's own reason in its JSON body, and curl -f
  # throws that away, which is how a dependency break read as "500" and nothing
  # more (DIVE-5398).
  resp=$(curl -sS --connect-timeout 5 --max-time "$limit" -w '\n%{http_code}' \
    -H "Content-Type: application/json" \
    -X POST "${WHISPER_URL}/transcribe" \
    --data "$payload" 2>/dev/null); rc=$?
  rm -f "$staged"
  if (( rc == 28 )); then
    LOCAL_TIMED_OUT=1
    LOCAL_FAIL="timed out after ${limit}s while whisper-service was still working on a $((secs / 60))m$((secs % 60))s note"
    return 1
  fi
  (( rc == 0 )) || { LOCAL_FAIL="whisper-service did not answer"; return 1; }
  code="${resp##*$'\n'}"; resp="${resp%$'\n'*}"
  if [[ "$code" != 2* ]]; then
    LOCAL_FAIL="whisper-service answered HTTP ${code}: $(printf '%s' "$resp" | jq -r '.error // empty' 2>/dev/null | head -c 300)"
    return 1
  fi
  if (( JSON_OUT )); then printf '%s\n' "$resp"
  else printf '%s' "$resp" | jq -r .text; fi
}

# hearing_failed [<reason>] — nothing could hear the note. The second line is
# addressed to the agent that called us, because it is the one that relays it.
hearing_failed() {
  echo "5dive voice: could not hear this voice note${1:+ (${1})}." >&2
  echo "5dive voice: ask the user to type their message instead. Do not ask them to run a command or restart anything." >&2
  exit 1
}

# hearing_timed_out — whisper-service was healthy and still transcribing when
# the wait ran out. That is not "could not hear": the note is longer than this
# box can transcribe in time, so the fix the agent can relay is shorter notes.
hearing_timed_out() {
  echo "5dive voice: ${LOCAL_FAIL}." >&2
  echo "5dive voice: this voice note is too long for this box to transcribe in time. Ask the user to send it again as a few shorter voice notes, or to type it. Do not ask them to run a command or restart anything." >&2
  exit 1
}

# DIVE-5597: the box's one-time voice setup (5dive-voice-setup.service, queued
# at build and by the nightly) is still running — the first install, or a retry
# waiting out its restart delay — so the local engine is not there YET. Saying
# so is what stops an agent from spending minutes building a transcriber of its
# own (prime-plover, 2026-10-05). A box without the unit is never "installing".
VOICE_SETUP_UNIT="${VOICE_SETUP_UNIT:-5dive-voice-setup.service}"
setup_installing() {
  [[ "$(systemctl show -p ActiveState --value "$VOICE_SETUP_UNIT" 2>/dev/null)" == activating ]]
}
transcriber_installing() {
  echo "5dive voice: the transcriber is still installing on this box (first setup, a few minutes)." >&2
  echo "5dive voice: tell the user \"transcriber is installing, one minute\", then run 5dive-transcribe on this same file again in a minute. Do not install a transcriber yourself." >&2
  exit 75
}

# may_fall_back — local hearing failed: may this note go to OpenRouter? Only on
# a box that already speaks there, with a key, and never on a call that forced
# --backend=local (that is someone testing the local engine on purpose).
may_fall_back() {
  [[ -z "$BACKEND_OVERRIDE" ]] || return 1
  [[ "$(voice_backend_configured)" == openrouter ]] || return 1
  voice_openrouter_key >/dev/null 2>&1
}

case "$BACKEND" in
  openrouter) transcribe_openrouter || hearing_failed ;;
  local)
    transcribe_local && exit 0
    if ! may_fall_back; then
      (( LOCAL_TIMED_OUT )) && hearing_timed_out
      setup_installing && transcriber_installing
      hearing_failed "$LOCAL_FAIL"
    fi
    echo "5dive voice: local hearing failed (${LOCAL_FAIL}); heard this note on OpenRouter instead." >&2
    transcribe_openrouter && exit 0
    (( LOCAL_TIMED_OUT )) && hearing_timed_out
    setup_installing && transcriber_installing
    hearing_failed "$LOCAL_FAIL; OpenRouter failed too"
    ;;
  *)          echo "5dive voice: unknown backend '$BACKEND'" >&2; exit 2 ;;
esac
