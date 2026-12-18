---
name: watch-video
description: Watch a video file (mp4, mov, webm, mkv, a Telegram video or video note, a screen recording) the way a person would, seeing what is on screen and hearing what is said, on one timeline, with one command. Use whenever a message carries a video attachment, or the owner asks what is in a video, what someone says in it, or to summarise, check or transcribe it. Do not pull frames or the sound out by hand.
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

## Options

- `--scenes`: a frame at each scene change instead of every 2 s. Use it for
  slides, screen recordings and edited videos.
- `--every=<seconds>`: a frame this often (such as `--every=0.5` for a fast
  moment). Long videos get a wider gap on their own, up to 60 frames.
- `--max-frames=<n>`: allow more than 60 frames.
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
