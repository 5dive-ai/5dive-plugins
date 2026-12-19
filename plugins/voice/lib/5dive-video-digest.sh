#!/usr/bin/env bash
# 5dive-video-digest — let an agent "watch" a video: frames and speech on one
# timeline, in one step (DIVE-10919, box report 3957).
#
# WHY. A model that reads images and text cannot take an MP4. An agent handed
# one improvised: pull some frames here, hear the sound there, and line the two
# up by hand, or not at all. This does the whole thing the same way every time:
#
#   1. ffprobe the file and SAY which tracks it has: video yes/no, audio yes/no.
#      That line is the "did both tracks arrive" check the owner asked for.
#   2. ffmpeg frames, the time in each file name AND burned into the corner, so
#      a frame read on its own still says when it was.
#   3. the audio track kept beside them as it came (copied when the codec
#      allows), for a model that takes sound, and heard by 5dive-transcribe, so
#      the speech follows this box's own hearing settings (local by default).
#   4. ONE timeline.md interleaving both:
#        [00:12.0] frame /…/frame_0012.0s.jpg
#        [00:11.4–00:14.9] speech: "…"
#
# The sound is cut at its pauses and each piece is heard on its own, so a line
# keeps its own time whichever hearing backend the box uses: local whisper
# adds per-line times inside a piece, OpenRouter's json gives the piece's span.
# Silence is never sent, so a silent track costs nothing and invents nothing.
#
# Usage:
#   5dive-video-digest <video> [--every=<seconds>] [--scenes] [--max-frames=<n>]
#                      [--out=<dir>] [--lang=<code>|auto] [--no-speech]
#
#   --every=2       a frame every 2 s (the default; raised when the video is
#                   long, so it never passes --max-frames)
#   --scenes        a frame at each scene change instead (plus the first)
#   --max-frames=60 at most this many frames
#   --out=<dir>     where the digest goes; default <video dir>/<name>-digest,
#                   or a new folder under /tmp when that is not writable
#   --lang          the speech's language, passed to 5dive-transcribe
#   --no-speech     keep the audio file, do not transcribe it
#   --review        for checking a cut, not summing it up: a frame at least
#                   every second (or --every) AND at each scene change, across
#                   the whole video, plus a verdict form to fill in (DIVE-11016)
#   --checklist=<f> the owner's standing notes for this project, one per line:
#                   printed under the timeline, each to be checked with a time
#
# The header always carries a Coverage line: what was heard in full, how the
# pictures were sampled and what that can miss. A review quotes it (DIVE-11016:
# a cut passed review with a table on screen at 0:18 of 0:25 that no frame hit).
#
# stdout: timeline.md (the folder and every frame path are absolute).
# Exit: 0 digest made · 2 bad call · 1 not a video ffmpeg can read.
set -uo pipefail

USAGE="usage: 5dive-video-digest <video> [--every=<seconds>|--scenes|--review] [--max-frames=<n>] [--out=<dir>] [--lang=<code>] [--no-speech] [--checklist=<file>]"
TRANSCRIBE="${VOICE_TRANSCRIBE_BIN:-5dive-transcribe}"
CHUNK="${VIDEO_DIGEST_CHUNK:-30}"
SCENE_THRESHOLD="${VIDEO_DIGEST_SCENE:-0.3}"
GAP="${VIDEO_DIGEST_GAP:-1.5}"          # a pause this long starts a new piece
SILENCE_DB="${VIDEO_DIGEST_SILENCE_DB:--35}"

EVERY="" SCENES=0 MAX_FRAMES=60 OUT="" LANG_ARG="" SPEECH=1 SRC="" REVIEW=0 CHECKLIST="" MAX_GIVEN=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --every=*)      EVERY="${1#*=}" ;;
    --scenes)       SCENES=1 ;;
    --max-frames=*) MAX_FRAMES="${1#*=}"; MAX_GIVEN=1 ;;
    --review)       REVIEW=1 ;;
    --checklist=*)  CHECKLIST="${1#*=}" ;;
    --out=*)        OUT="${1#*=}" ;;
    --lang=*)       LANG_ARG="${1#*=}" ;;
    --no-speech)    SPEECH=0 ;;
    -h|--help)      echo "$USAGE"; exit 0 ;;
    --)             shift; SRC="${1:-}"; break ;;
    -*)             echo "$USAGE" >&2; exit 2 ;;
    *)              [[ -z "$SRC" ]] && SRC="$1" || { echo "$USAGE" >&2; exit 2; } ;;
  esac
  shift
done

die()  { echo "5dive video: $1" >&2; exit "${2:-1}"; }
[[ -n "$SRC" && -f "$SRC" ]] || { echo "$USAGE" >&2; exit 2; }
EVERY_GIVEN=0
if [[ -n "$EVERY" ]]; then
  EVERY_GIVEN=1
  [[ "$EVERY" =~ ^[0-9]+(\.[0-9]+)?$ ]] && awk -v e="$EVERY" 'BEGIN{ exit !(e > 0) }' \
    || die "--every takes seconds above 0, such as 2 or 0.5" 2
fi
[[ "$MAX_FRAMES" =~ ^[1-9][0-9]*$ ]] || die "--max-frames takes a whole number above 0" 2
[[ -z "$LANG_ARG" || "$LANG_ARG" =~ ^(auto|[a-z]{2,3})$ ]] || die "--lang takes a code such as ru or en, or auto" 2
(( SCENES )) && [[ -n "$EVERY" ]] && die "use --every or --scenes, not both" 2
(( SCENES && REVIEW )) && die "--review already takes a frame at each scene change; drop --scenes" 2
if [[ -n "$CHECKLIST" ]]; then
  [[ -f "$CHECKLIST" && -r "$CHECKLIST" ]] || die "cannot read the checklist $CHECKLIST" 2
  CHECKLIST="$(realpath -- "$CHECKLIST")"
fi
for c in ffmpeg ffprobe jq awk; do
  command -v "$c" >/dev/null 2>&1 \
    || die "$c is missing on this box. ffmpeg comes with voice setup: sudo 5dive voice setup" 1
done

SRC="$(realpath -- "$SRC")"
NAME="$(basename -- "$SRC")"; STEM="${NAME%.*}"

# ---- 1. which tracks are there --------------------------------------------
PROBE=$(ffprobe -v error -show_entries format=duration:stream=index,codec_type,codec_name,width,height,channels \
  -of json -- "$SRC" 2>/dev/null) || die "ffmpeg cannot read $NAME as a video or audio file"
DURATION=$(jq -r '.format.duration // "0"' <<<"$PROBE")
[[ "$DURATION" =~ ^[0-9]+(\.[0-9]+)?$ ]] || DURATION=0
# A cover picture (mjpeg/png attached to an m4a) is a "video" stream with no
# motion: it is not what the owner means by a video track.
VSTREAM=$(jq -c '[.streams[]? | select(.codec_type=="video" and (.codec_name|test("^(mjpeg|png|bmp|gif)$")|not))][0] // empty' <<<"$PROBE")
ASTREAM=$(jq -c '[.streams[]? | select(.codec_type=="audio")][0] // empty' <<<"$PROBE")
[[ -n "$VSTREAM$ASTREAM" ]] || die "$NAME has neither a video nor an audio track"

# ---- where the digest goes -------------------------------------------------
if [[ -z "$OUT" ]]; then
  if [[ -w "$(dirname -- "$SRC")" ]]; then OUT="$(dirname -- "$SRC")/${STEM}-digest"
  else OUT="$(mktemp -d "${TMPDIR:-/tmp}/5dive-video-digest.XXXXXX")"; fi
fi
mkdir -p -- "$OUT" || die "cannot create $OUT"
OUT="$(realpath -- "$OUT")"
# A re-run replaces the frames and timeline of an earlier one, never other files.
rm -f -- "$OUT"/frame_*.jpg "$OUT"/timeline.md "$OUT"/audio.* 2>/dev/null

# fmt_t <seconds> -> MM:SS.s (H:MM:SS.s past an hour)
fmt_t() { awk -v t="$1" 'BEGIN{ if (t<0) t=0; h=int(t/3600); m=int((t-h*3600)/60); s=t-h*3600-m*60;
  if (h>0) printf "%d:%02d:%04.1f", h, m, s; else printf "%02d:%04.1f", m, s }'; }
# fname_t <seconds> -> 0012.0s
fname_t() { awk -v t="$1" 'BEGIN{ printf "%06.1fs", t }'; }

EVENTS="$OUT/.events"; : > "$EVENTS"   # "<start>\t<order>\t<line>"; order 0=frame 1=speech
NOTES=()

# ---- 2. frames -------------------------------------------------------------
FRAME_COUNT=0 FRAME_MODE=""
if [[ -n "$VSTREAM" ]]; then
  FDIR="$OUT/.frames"; rm -rf -- "$FDIR"; mkdir -p -- "$FDIR"
  scale="scale='min(1280,iw)':-2"
  stamp="drawtext=text='%{pts\\:hms}':x=8:y=8:fontsize=h/20:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6"
  if (( REVIEW )); then
    # A frame at least every EVERY s AND at each scene change, so a shot that
    # comes and goes between two ticks (a table cut in for a second) still gets
    # one. Never thinned for length: a review covers the whole video, so the
    # cap grows to fit it unless --max-frames was given.
    [[ -n "$EVERY" ]] || EVERY=1
    FRAME_MODE="every ${EVERY}s and at each scene change"
    (( MAX_GIVEN )) || MAX_FRAMES=$(awk -v d="$DURATION" -v e="$EVERY" 'BEGIN{ n = int(d/e) + 1; n = n*2 + 10; if (n > 1200) n = 1200; print n }')
    vf_core="select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${EVERY})+gt(scene\\,${SCENE_THRESHOLD})',showinfo"
  elif (( SCENES )); then
    FRAME_MODE="at each scene change"
    vf_core="select='eq(n\\,0)+gt(scene\\,${SCENE_THRESHOLD})',showinfo"
  else
    if [[ -z "$EVERY" ]]; then
      EVERY=2
      # Long video: widen the gap so the frames still cover all of it.
      EVERY=$(awk -v d="$DURATION" -v e="$EVERY" -v m="$MAX_FRAMES" 'BEGIN{ if (d/e > m) e = d/m; e = int(e*10+0.999)/10; print e }')
    fi
    FRAME_MODE="every ${EVERY}s"
    vf_core="fps=1/${EVERY}:round=down,showinfo"
  fi
  # One frame per selected time, not a padded constant rate. ffmpeg 5.1 renamed
  # -vsync to -fps_mode; Ubuntu 22.04 still ships 4.4.
  if ffmpeg -hide_banner -h full 2>/dev/null | grep -q -- '-fps_mode'; then VFR=(-fps_mode vfr); else VFR=(-vsync vfr); fi
  run_frames() {  # run_frames <filter chain> -> frames in $FDIR, showinfo on $FDIR/.log
    rm -f -- "$FDIR"/f_*.jpg
    ffmpeg -hide_banner -nostdin -loglevel info -y -i "$SRC" -map "0:$(jq -r .index <<<"$VSTREAM")" \
      -vf "$1" "${VFR[@]}" -frames:v "$MAX_FRAMES" -q:v 3 "$FDIR/f_%05d.jpg" 2>"$FDIR/.log"
  }
  if ! run_frames "${vf_core},${scale},${stamp}"; then
    # drawtext needs a font; a box without one still gets frames, the time in
    # the name only.
    run_frames "${vf_core},${scale}" && NOTES+=("The time is in each frame's file name; it could not be drawn on the picture (no font on this box).")
  fi
  mapfile -t times < <(grep -oE 'pts_time:[0-9.]+' "$FDIR/.log" | cut -d: -f2)
  i=0
  for f in "$FDIR"/f_*.jpg; do
    [[ -f "$f" ]] || continue
    t="${times[$i]:-}"
    [[ -n "$t" ]] || t=$(awk -v n="$i" -v e="${EVERY:-0}" 'BEGIN{ print n*e }')
    dest="$OUT/frame_$(fname_t "$t").jpg"
    mv -f -- "$f" "$dest"
    printf '%s\t0\t[%s] frame %s\n' "$t" "$(fmt_t "$t")" "$dest" >> "$EVENTS"
    i=$((i+1))
  done
  FRAME_COUNT=$i
  rm -rf -- "$FDIR"
  (( FRAME_COUNT )) || NOTES+=("ffmpeg found a video track but could not take any frame from it.")
  FRAMES_CUT=0
  (( FRAME_COUNT == MAX_FRAMES )) && (( SCENES || EVERY_GIVEN || REVIEW )) && FRAMES_CUT=1
  (( FRAMES_CUT )) \
    && NOTES+=("Stopped at ${MAX_FRAMES} frames, so the end of the video may have none. Run again with --max-frames=<more> if you need them.")
fi

# ---- 3. audio: keep it, then hear it ---------------------------------------
AUDIO_FILE="" SPEECH_LINE=""
if [[ -n "$ASTREAM" ]]; then
  aidx=$(jq -r .index <<<"$ASTREAM"); acodec=$(jq -r '.codec_name // ""' <<<"$ASTREAM")
  case "$acodec" in
    aac)  AUDIO_FILE="$OUT/audio.m4a" ;;
    mp3)  AUDIO_FILE="$OUT/audio.mp3" ;;
    opus|vorbis) AUDIO_FILE="$OUT/audio.ogg" ;;
    flac) AUDIO_FILE="$OUT/audio.flac" ;;
    *)    AUDIO_FILE="" ;;
  esac
  # The original track, untouched, when the codec fits a plain audio file;
  # otherwise re-encoded once to AAC.
  if [[ -z "$AUDIO_FILE" ]] || ! ffmpeg -hide_banner -nostdin -loglevel error -y -i "$SRC" -map "0:$aidx" -vn -c:a copy "$AUDIO_FILE" 2>/dev/null; then
    rm -f -- "$AUDIO_FILE"; AUDIO_FILE="$OUT/audio.m4a"
    ffmpeg -hide_banner -nostdin -loglevel error -y -i "$SRC" -map "0:$aidx" -vn -c:a aac -b:a 128k "$AUDIO_FILE" 2>/dev/null \
      || { rm -f -- "$AUDIO_FILE"; AUDIO_FILE=""; NOTES+=("The audio track could not be copied out of the video."); }
  fi
fi

speech_event() {  # speech_event <start> <end> <text>
  local text="${3//$'\n'/ }"
  text="$(sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//' <<<"$text")"
  [[ -n "$text" ]] || return 0
  printf '%s\t1\t[%s–%s] speech: "%s"\n' "$1" "$(fmt_t "$1")" "$(fmt_t "$2")" "$text" >> "$EVENTS"
  SPEECH_COUNT=$((SPEECH_COUNT+1))
}

# speech_pieces <silencedetect log> -> "<start> <end>" per piece to hear: the
# sound between silences, joined across pauses shorter than GAP while the piece
# stays within CHUNK seconds, and a longer stretch cut every CHUNK seconds.
# Each piece is padded 0.2 s so a word's first sound is not clipped.
speech_pieces() {
  awk -v D="$DURATION" -v G="$GAP" -v C="$CHUNK" '
    /silence_start:/ { for (i=1;i<=NF;i++) if ($i=="silence_start:") ss[ns++]=$(i+1) }
    /silence_end:/   { for (i=1;i<=NF;i++) if ($i=="silence_end:")   se[ne++]=$(i+1) }
    function emit(a,b,   x) {
      while (b - a > C) { x = a + C; out(a, x); a = x }
      out(a, b)
    }
    function out(a,b) { a -= 0.2; b += 0.2; if (a<0) a=0; if (b>D) b=D; if (b-a >= 0.3) printf "%.2f %.2f\n", a, b }
    END {
      # speech spans = the gaps between silences
      t = 0; n = 0
      for (i=0;i<ns;i++) { if (ss[i] > t + 0.05) { sa[n]=t; sb[n]=ss[i]; n++ } t = (i<ne) ? se[i] : D }
      if (D > t + 0.05) { sa[n]=t; sb[n]=D; n++ }
      if (n == 0) exit
      ca = sa[0]; cb = sb[0]
      for (i=1;i<n;i++) {
        if (sa[i] - cb < G && sb[i] - ca <= C) cb = sb[i]
        else { emit(ca, cb); ca = sa[i]; cb = sb[i] }
      }
      emit(ca, cb)
    }' "$1"
}

SPEECH_COUNT=0
if [[ -n "$ASTREAM" ]]; then
  if (( ! SPEECH )); then
    SPEECH_LINE="not transcribed (--no-speech)"
  elif ! command -v "$TRANSCRIBE" >/dev/null 2>&1; then
    SPEECH_LINE="not transcribed: there is no speech-to-text on this box (5dive-transcribe comes with: sudo 5dive voice setup)"
  else
    WAV="$OUT/.speech.wav"
    if ! ffmpeg -hide_banner -nostdin -loglevel error -y -i "$SRC" -map "0:$aidx" -vn -ac 1 -ar 16000 -sample_fmt s16 "$WAV" 2>/dev/null; then
      SPEECH_LINE="not transcribed: ffmpeg could not decode the audio track"
    else
      # Cut at the pauses, then hear each piece (DIVE-10919). Heard whole,
      # whisper ran a sentence at 0:01 and one at 0:12 into ONE line timed
      # 0:00.8-0:15.5, so the second sentence sat beside the wrong frames. A
      # piece is speech between pauses of at least ${GAP} s, at most ${CHUNK} s
      # long; silence is never sent, so a silent track costs no hearing call
      # and whisper cannot invent words for it.
      PDIR="$OUT/.pieces"; rm -rf -- "$PDIR"; mkdir -p -- "$PDIR"
      ffmpeg -hide_banner -nostdin -loglevel info -i "$WAV" -af "silencedetect=noise=${SILENCE_DB}dB:d=0.5" -f null - 2>"$PDIR/.sil" </dev/null
      mapfile -t PIECES < <(speech_pieces "$PDIR/.sil")
      targs=(--json); [[ -n "$LANG_ARG" ]] && targs+=(--lang="$LANG_ARG")
      errf="$OUT/.speech.err"; n=0; heard=0; failed=""
      for piece in "${PIECES[@]}"; do
        read -r ps pe <<<"$piece"
        pf="$PDIR/p_$(printf '%04d' "$n").wav"; n=$((n+1))
        ffmpeg -hide_banner -nostdin -loglevel error -y -ss "$ps" -to "$pe" -i "$WAV" -c copy "$pf" 2>/dev/null || continue
        resp=$("$TRANSCRIBE" "${targs[@]}" "$pf" 2>"$errf"); rc=$?
        if (( rc != 0 )); then
          failed="$(grep -v '^$' "$errf" | head -n1)"
          # Nothing could hear it (not installed yet, no engine): the next
          # piece would say the same, so stop here.
          (( heard )) || break
          continue
        fi
        heard=$((heard+1))
        if jq -e '(.segments // []) | length > 0' >/dev/null 2>&1 <<<"$resp"; then
          while IFS=$'\t' read -r s e txt; do
            speech_event "$(awk -v a="$ps" -v b="$s" 'BEGIN{ print a+b }')" "$(awk -v a="$ps" -v b="$e" -v m="$pe" 'BEGIN{ x=a+b; if (x>m) x=m; print x }')" "$txt"
          done < <(jq -r '.segments[] | [(.start|tostring), (.end|tostring), (.text // "")] | @tsv' <<<"$resp")
        else
          # A backend with no per-line times (OpenRouter's json): the piece's own span.
          speech_event "$ps" "$pe" "$(jq -r '.text // empty' <<<"$resp" 2>/dev/null)"
        fi
      done
      rm -rf -- "$PDIR"
      if (( ! heard )) && [[ -n "$failed" ]]; then
        SPEECH_LINE="not transcribed: $failed"
      elif [[ -n "$failed" ]]; then
        NOTES+=("Some speech could not be heard: $failed")
      fi
      rm -f -- "$WAV" "$errf"
    fi
  fi
  if [[ -z "$SPEECH_LINE" ]]; then
    (( SPEECH_COUNT )) && SPEECH_LINE="${SPEECH_COUNT} lines, heard on this box's speech-to-text" \
      || SPEECH_LINE="no speech heard (the audio track is there: music, noise or silence)"
  fi
fi

# ---- 4. the timeline -------------------------------------------------------
vdesc="no video track"
[[ -n "$VSTREAM" ]] && vdesc="yes ($(jq -r '"\(.codec_name) \(.width)x\(.height)"' <<<"$VSTREAM"))"
adesc="no audio track"
[[ -n "$ASTREAM" ]] && adesc="yes ($(jq -r '"\(.codec_name), \(.channels // "?") ch"' <<<"$ASTREAM"))"

# The Coverage line: what this digest can and cannot vouch for. A review that
# leaves it out reads as a full watch, and it is not one.
if [[ -z "$ASTREAM" ]]; then cov_sound="no sound: the file has no audio track"
elif (( SPEECH_COUNT )) || [[ "$SPEECH_LINE" == "no speech heard"* ]]; then cov_sound="sound heard in full"
else
  why="${SPEECH_LINE#not transcribed}"; why="${why#: }"; why="${why# }"
  cov_sound="sound NOT heard: ${why}"
fi
if [[ -z "$VSTREAM" ]]; then cov_pics="no pictures: the file has no video track"
elif (( FRAME_COUNT == 0 )); then cov_pics="pictures NOT seen (no frame could be taken)"
elif (( SCENES )); then cov_pics="pictures only at scene changes (${FRAME_COUNT} frames): a change inside one shot can be missed"
elif (( REVIEW )); then cov_pics="pictures every ${EVERY}s and at each scene change (${FRAME_COUNT} frames)"
else cov_pics="pictures sampled every ${EVERY}s (${FRAME_COUNT} frames): anything on screen for less than ${EVERY}s can be missed"; fi
(( ${FRAMES_CUT:-0} )) && cov_pics="${cov_pics}; stopped at ${MAX_FRAMES} frames, so the end has none"
COVERAGE="${cov_sound}; ${cov_pics}. A digest, not a continuous watch with sound."

{
  printf '# Video digest: %s\n\n' "$NAME"
  printf -- '- File: %s\n' "$SRC"
  printf -- '- Length: %s\n' "$(fmt_t "$DURATION")"
  printf -- '- Video track: %s\n' "$vdesc"
  printf -- '- Audio track: %s\n' "$adesc"
  [[ -n "$VSTREAM" ]] && printf -- '- Frames: %d, %s, in %s\n' "$FRAME_COUNT" "$FRAME_MODE" "$OUT"
  [[ -n "$AUDIO_FILE" ]] && printf -- '- Original audio: %s (for a model that takes sound)\n' "$AUDIO_FILE"
  [[ -n "$ASTREAM" ]] && printf -- '- Speech: %s\n' "$SPEECH_LINE"
  printf -- '- Coverage: %s\n' "$COVERAGE"
  for n in "${NOTES[@]}"; do printf -- '- Note: %s\n' "$n"; done
  printf '\n## Timeline\n\n'
  if [[ -s "$EVENTS" ]]; then
    sort -t$'\t' -k1,1g -k2,2n "$EVENTS" | cut -f3-
  else
    printf '(nothing to show: no frames and no speech)\n'
  fi
  if [[ -n "$CHECKLIST" ]]; then
    printf '\n## The owner'"'"'s checklist (%s)\n\n' "$CHECKLIST"
    printf 'Check this cut against every line. Write pass or fail and the time you checked it at.\n\n'
    n=0
    while IFS= read -r item || [[ -n "$item" ]]; do
      item="${item#"${item%%[![:space:]]*}"}"; item="${item%"${item##*[![:space:]]}"}"
      [[ -z "$item" || "$item" == \#* ]] && continue
      item="${item#- \[ \] }"; item="${item#- \[x\] }"; item="${item#- }"; item="${item#\* }"
      n=$((n+1)); printf -- '- [ ] %s: pass/fail, at mm:ss\n' "$item"
    done < "$CHECKLIST"
    (( n )) || printf '(the file has no notes yet)\n'
  fi
  if (( REVIEW )) || [[ -n "$CHECKLIST" ]]; then
    printf '\n## Your verdict (fill in and send)\n\n'
    printf -- '- Coverage: %s\n' "$COVERAGE"
    printf -- '- Frames I looked at: <how many> of %d\n' "$FRAME_COUNT"
    [[ -n "$CHECKLIST" ]] && printf -- '- Checklist: each line above, pass or fail, at mm:ss\n'
    printf -- '- Problems: each one at mm:ss, and what is wrong\n'
    printf -- '- Verdict: ready, or needs a fix\n'
  fi
} > "$OUT/timeline.md"
rm -f -- "$EVENTS"

cat "$OUT/timeline.md"
