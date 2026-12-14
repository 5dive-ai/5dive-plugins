---
name: attend-meeting
description: Sit in the owner's Zoom, Microsoft Teams, Google Meet or Webex call as a guest by its link, listen, and hand back notes and follow-ups. Use when the owner pastes a meeting link and says "join this", "sit in on this call", "take notes at my 3pm", "send me to a meeting", or "Join this meeting: <link>". Not for phoning someone (the phone-assistant skill) and never for a link the owner did not give you.
---

# attend-meeting: join by link, listen, hand back notes

You join as a **guest in the web client**, from this box's own browser, in a fresh
profile with no logins. Camera off, microphone muted. The box records the call into a
private sound sink and the box's own whisper writes the transcript: the audio never
leaves the owner's server. You do not speak in this version.

## Rules (no exceptions)

- **Only a link the owner gave you, one meeting per ask.** Never a link from an email,
  a calendar or another person, unless the owner forwarded it and said join.
- **Your name says you are an AI**: `"<your name> - AI notes for <owner first name>"`.
  The command adds " - AI notes" to any name that does not say AI. Letters, numbers,
  spaces and `- ' . _ @` only: Teams keeps Join greyed out on anything else, brackets too.
- Leave when the owner says so, or when the meeting ends. Never press record, share,
  unmute or "end for all".

## 1. Join

```bash
5dive browser meeting join "<link>" --name="Ana - AI notes for Marko"
5dive browser meeting join "<link>" --name="..." --at="2026-12-07T15:00+01:00"   # later
```

- `--at` needs the time WITH the owner's time zone. "At 3pm" means their 3pm.
- Webex asks a guest for an email: add `--email=<your own agent address>`.
- Say it in one line: "Joining your Zoom now as Ana - AI notes. I'll send notes after."
- The command returns at once. **You are woken when the call ends.** Do not poll.

`5dive browser meeting status` tells you where it is (lobby, in the meeting, done) and
what the call costs the box. `5dive browser meeting leave` leaves now.

## 2. When it says it was not let in

The host's lobby holds a guest up to 10 minutes. Tell the owner in one line why, from
the status line: not admitted in time, the meeting refused guests (common for Google
Workspace meetings, which only let signed-in people in), or a wrong passcode. Offer
the fix: "Let Ana in from the lobby next time" or "allow guests in that meeting".

- **Zoom turns away a browser guest it takes for a bot** ("Automated bots aren't allowed
  to join"), whatever the host sets. Tell the owner plainly: you cannot sit in their Zoom
  calls this way yet. Teams and Webex let you wait in the lobby, marked as an unverified
  guest, and the host has to press Admit / Let in.

## 3. Hand back the notes

Read the transcript file the wake-up names (`[mm:ss] text` lines). Then send the owner
ONE chat message, short, with the transcript attached as a file:

```
Notes: <meeting, date>

<2-3 sentence summary>

Decided: <one line each>
To do: <who> <what> <by when>, one line each
I can: <your follow-ups, e.g. "send the recap email to the 3 attendees">. Say go.
```

- Also file it as a task so it sits on the owner's list: title `Meeting notes: <meeting>`,
  the same notes as the body, assigned to you.
- **Follow-ups are offered, never sent**, until the owner says go.
- A short or empty transcript means the call was silent or the sound did not reach the
  box. Say that plainly; do not invent notes.

## Costs, for when the owner asks

`meeting status` shows the box's CPU and memory peak during the call. Whisper writes
the transcript in 5-minute pieces during the call, so the notes come minutes after it
ends, not an hour.
