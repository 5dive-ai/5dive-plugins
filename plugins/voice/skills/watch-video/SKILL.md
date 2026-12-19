---
name: watch-video
description: Watch a video file (mp4, mov, webm, mkv, a Telegram video or video note, a screen recording) the way a person would, seeing what is on screen and hearing what is said, on one timeline, with one command. Use whenever a message carries a video attachment, or the owner asks what is in a video, what someone says in it, or to summarise, check, review or transcribe it, and whenever you review a cut a teammate made. Do not pull frames or the sound out by hand.
---

# watch-video: a video's pictures and speech on one timeline

You cannot open a video file directly. One command turns it into what you can
read: pictures taken from it, each marked with its time, and the speech heard
from its sound track, timed to the same clock.

```bash
5dive-video-digest <video>
```

It prints `timeline.md`:

```
- Video track: yes (h264 1280x720)
- Audio track: yes (aac, 2 ch)          <- or "no audio track"
- Frames: 10, every 2s, in /…/clip-digest
- Original audio: /…/clip-digest/audio.m4a
- Speech: 2 lines, heard on this box's speech-to-text
- Coverage: sound heard in full; pictures sampled every 2s (10 frames): anything on screen for less than 2s can be missed. A digest, not a continuous watch with sound.

[00:00.0] frame /…/clip-digest/frame_0000.0s.jpg
[00:01.0–00:04.9] speech: "Hello, this is…"
[00:02.0] frame /…/clip-digest/frame_0002.0s.jpg
```

## How to watch

1. Run it on the file. Read the track lines first: they say whether the video
   has pictures, sound, or both. If the owner expected sound and it says
   "no audio track", tell them the video arrived without sound.
2. Read the speech lines: that is what is said, and when.
3. Open only the frames you need with your Read tool: the ones next to the
   speech that matters, or a few spread across the video. Each frame has its
   time drawn in the top-left corner and in its file name.
4. Answer the owner's question from both: what was shown when what was said.

## Reviewing a cut (a teammate's video, or the owner asks "is this ready?")

A review is a promise that nothing on screen or in the sound is wrong. A
summary's 2-second sampling cannot keep it: a cut once passed review with a
table on screen at 0:18 that no frame landed on.

1. **Never review your own cut.** If you made it, hand the review to another
   agent on the team (`5dive agent send <name> "review <file>"`, or file the
   step with `5dive task add ... --verifier=<name>`). No one else on the team:
   tell the owner the cut is not reviewed.
2. **Check you can see and hear it before you say yes to the review.** Run the
   digest once. If the Coverage line says "NOT heard", "NOT seen", "no sound"
   or "no pictures", say so to whoever asked, straight away, before any verdict.
3. **Run it in review mode, with the owner's checklist:**
   `5dive-video-digest <cut> --review --checklist=<project>/review-checklist.md`
   `--review` takes a frame every second and at every scene change, across the
   whole video. Open every frame, not a few.
4. **Send the verdict form it prints**, filled in: the Coverage line as it is,
   how many frames you looked at, each checklist line pass or fail with its
   time, each problem with its time (mm:ss). Never write "watched it" for a
   digest: the Coverage line says what you really did.

## The owner's notes become the checklist

When the owner gives a note on a cut that should hold for every next cut too
(a rule such as "no tables on screen", not a one-off fix), add it as one line
to `review-checklist.md` in that project's folder (create it if missing), and
tell the owner it is now checked on every cut. The reviewer checks each new
cut against every line, with times. Remove a line only when the owner says so.

## Options

- `--scenes`: a frame at each scene change instead of every 2 s. Use it for
  slides, screen recordings and edited videos.
- `--every=<seconds>`: a frame this often (such as `--every=0.5` for a fast
  moment). Long videos get a wider gap on their own, up to 60 frames.
- `--max-frames=<n>`: allow more than 60 frames.
- `--review`: for checking a cut (above). Never thinned for a long video.
- `--checklist=<file>`: print the owner's notes under the timeline, each to
  be checked with a time, and the verdict form.
- `--lang=<code>`: the language spoken (`ru`, `en`, …) when hearing guesses wrong.
- `--out=<dir>`: where to put the frames. The default is beside the video.

## When something is missing

- "not transcribed: … still installing": speech-to-text is being set up on this
  box. Say so in one line, wait a minute, and run it again.
- "no speech heard": the sound track is music, noise or silence. Say that.
- "ffmpeg is missing": the box has no video tools yet. With the owner's yes,
  run `sudo 5dive voice setup`.

Never ask the owner to run a command. Never send the video anywhere to be
watched unless they ask for that.

The "Original audio" file is the sound track as it came. Hand it to a model or
tool that takes sound directly only when the owner asks for that.
