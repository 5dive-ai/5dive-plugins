'use strict';
// 5dive browser meeting — the parts of a meeting join that are pure (DIVE-10136).
//
// An agent joins the owner's Zoom, Teams, Meet or Webex call AS A GUEST, in the
// web client, from its own box's browser, in a profile that holds no login.
// It listens (camera off, microphone muted, a silent fake mic under that), the
// box records the call's sound into a private sound sink and the box's own
// whisper writes the transcript, so the audio never leaves the owner's server.
//
// What lives here is everything that can be decided without a browser: which
// links are meeting links at all, the web-client form of a link, what the page
// text says about where we are (lobby, in the call, ended, refused), the name
// we show, and the two media files Chrome is fed (a silent WAV for the mic, a
// black Y4M for the camera). bin/meeting-runner drives the page with these;
// tests/browser_meeting_unit.sh grades them without Chrome.

const PLATFORMS = ['zoom', 'teams', 'meet', 'webex'];

function hostIs(host, base) {
  return host === base || host.endsWith('.' + base);
}

// classify(<link>) -> {platform, url, joinUrl} or {error}
// Only https links on the four apps' own hosts are meeting links. Anything else
// is refused here, so `meeting join` cannot be pointed at an arbitrary page.
function classify(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (e) { return { error: 'that is not a link' }; }
  if (u.protocol !== 'https:') return { error: 'a meeting link starts with https://' };
  const host = u.hostname.toLowerCase();
  const p = u.pathname;
  let platform = null;
  if (['zoom.us', 'zoom.com', 'zoomgov.com'].some((b) => hostIs(host, b))) {
    if (/^\/(j|wc|my|w|s)\//.test(p) || /^\/wc\//.test(p)) platform = 'zoom';
  } else if (['teams.microsoft.com', 'teams.live.com', 'teams.microsoft.us', 'teams.cloud.microsoft'].some((b) => hostIs(host, b))) {
    if (/^\/(l\/meetup-join|meet|dl\/launcher|v2|_#\/l\/meetup-join)\b/.test(p) || /meetup-join/.test(u.href)) platform = 'teams';
  } else if (host === 'meet.google.com') {
    if (/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\b/.test(p) || /^\/lookup\//.test(p)) platform = 'meet';
  } else if (hostIs(host, 'webex.com')) {
    if (/^\/(meet|join|wbxmjs)\//.test(p) || /\/j\.php$/.test(p) || /^\/[^/]+\/(j\.php|join)/.test(p)) platform = 'webex';
  }
  if (!platform) {
    return { error: `${host} is not a Zoom, Microsoft Teams, Google Meet or Webex meeting link` };
  }
  if (platform === 'zoom' && /^\/s\//.test(p)) {
    return { error: 'that is the host\'s START link; ask for the join link (zoom.us/j/...)' };
  }
  return { platform, url: u.href, joinUrl: joinUrl(platform, u) };
}

// The web-client form of a link, so the page does not first try to open the
// desktop app. Zoom: /j/<id>?pwd=x -> /wc/join/<id>?pwd=x on the same host
// (vanity subdomains keep working). The others already open their web client
// from the link and offer "Continue on this browser" / "Join from browser".
function joinUrl(platform, u) {
  if (platform === 'zoom') {
    const m = u.pathname.match(/^\/j\/(\d{9,12})\b/);
    if (m) {
      const out = new URL(`https://${u.hostname}/wc/join/${m[1]}`);
      const pwd = u.searchParams.get('pwd');
      if (pwd) out.searchParams.set('pwd', pwd);
      return out.href;
    }
  }
  return u.href;
}

// A link with its secrets cut, for status lines, logs and the owner's chat.
function redact(raw) {
  try {
    const u = new URL(raw);
    for (const k of ['pwd', 'p', 'passcode', 'password', 'tk', 'token']) {
      if (u.searchParams.has(k)) u.searchParams.set(k, '…');
    }
    return u.href;
  } catch (e) { return '(not a link)'; }
}

// The name the meeting sees. It must say it is an AI: a note-taker that looks
// like a person is the thing we promise never to be.
// Only letters, numbers, spaces and - ' . _ @: Teams refuses anything else in a
// guest name and keeps Join disabled without a word, so "Ana (AI notes for
// Marko)" never got in (DIVE-10138 D3). Brackets become " - ", the rest a space.
// The AI mark is never the part the 64-character cap cuts.
const NAME_MAX = 64;
function displayName(raw) {
  let n = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s*[([{]\s*([^)\]}]*?)\s*[)\]}]/g, ' - $1 ')
    .replace(/[^\p{L}\p{N}\s\-'._@]/gu, ' ')
    .replace(/\s+/g, ' ').replace(/(\s*-\s*)+$/, '').replace(/^(\s*-\s*)+/, '').trim();
  if (!n) n = 'AI note-taker';
  if (!/\bAI\b/i.test(n)) n = `${n.slice(0, NAME_MAX - 11).trim()} - AI notes`;
  return n.slice(0, NAME_MAX).trim();
}

// ---- what the page says --------------------------------------------------
// Read from the visible text of every frame, lowercased. Order matters: a page
// that says "you left the meeting" also offers "Rejoin", so `ended` is checked
// before anything that would read as being in the call.
const SAYS = {
  denied: [
    /you can'?t join this (video )?call/,
    /(denied|declined) your request/,
    /your request to join (was|has been) (denied|declined)/,
    /no one (responded|let you in)/,
    /(wasn'?t|weren'?t|were not|was not) (let|admitted) in/,
    /this meeting (link )?is (invalid|not valid)|invalid meeting id|meeting id is (invalid|not valid)/,
    /(passcode|password) is (wrong|incorrect)|incorrect (passcode|password)/,
    /only (people|users) (signed in|in this organi[sz]ation|from) .* can join/,
    /sign in to join (this|the) meeting|you need to sign in to join/,
    // Zoom's own gate for a browser guest it takes for a bot; no host setting
    // lifts it (DIVE-10138 D6). Read as refused at once, not "joining" for 15 min.
    /automated bots (aren'?t|are not) allowed to join/,
  ],
  ended: [
    /(this )?meeting (has been |has |was )?ended( by (the )?host)?/,
    /the host (has )?ended (the|this) meeting/,
    /(the )?call (has )?ended/,
    /you left the (meeting|call)/,
    /you('ve| have) been removed/,
    /removed (you )?from (the|this) meeting/,
    /thanks for (joining|attending)/,
    /the meeting is over/,
  ],
  lobby: [
    /waiting for the host/,
    /host (has been notified|will let you in)/,
    /(will|should) let you in soon/,
    /waiting for (someone|people|the organi[sz]er) to (let you in|admit you)/,
    /asking to (be let in|join)/,
    /you('re| are) in the (meeting )?(lobby|waiting room)/,
    // Teams: "Someone will let you in shortly." (DIVE-10138 D4)
    /let you in (shortly|soon)/,
    /waiting room/,
    /please wait.{0,40}(let you in|admit you|start)/,
  ],
  alone: [
    /you('re| are) the only one (here|in the (call|meeting))/,
    /no one else is here/,
    /waiting for others to join/,
  ],
};

function says(text) {
  // Curly apostrophes are straight here: pages write "aren’t" as often as "aren't".
  const t = String(text || '').toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ');
  const hit = (k) => SAYS[k].some((re) => re.test(t));
  if (hit('denied')) return 'denied';
  if (hit('ended')) return 'ended';
  if (hit('lobby')) return 'lobby';
  if (hit('alone')) return 'alone';
  return null;
}

// Buttons, by their visible or accessible name. The runner tries these against
// every frame; each list is in the order a person would press them.
const BUTTONS = {
  // Leaves the desktop-app path for the web client.
  web: [/^join from (your |this )?browser$/i, /^continue on this browser$/i, /^join on the web instead$/i,
    /^use the web app instead$/i, /^join from browser$/i, /^continue in browser$/i, /^launch in browser$/i],
  // Cookie and terms walls that stand between a guest and the join form.
  consent: [/^(i )?agree$/i, /^accept( all)?( cookies)?$/i, /^allow all( cookies)?$/i, /^got it$/i, /^dismiss$/i],
  // Turning OUR microphone and camera off, before and after joining.
  // Teams' in-call buttons are "Mute mic" and "Turn camera off" (DIVE-10138 D5).
  mute: [/^mute( microphone| my microphone| audio)?$/i, /^mute mic\b/i, /^turn off (my )?(mic|microphone)\b/i,
    /^stop video$/i, /^turn (my )?camera off\b/i, /^turn off (my )?(camera|video)\b/i, /^(camera|video) off$/i,
    /^stop (my )?video$/i,
    // Webex names each button by its STATE, then the action (DIVE-10626 D10).
    /^microphone is currently unmuted\s*-\s*click to mute$/i,
    /^sending video is currently enabled\s*-\s*click to disable$/i],
  join: [/^join( now| meeting| as (a )?guest| anyway)?$/i, /^ask to join$/i, /^join call$/i],
  // Zoom's web client plays the call only after "join audio by computer".
  audio: [/^join audio by computer$/i, /^join with computer audio$/i, /^computer audio$/i, /^join audio$/i],
  // Only ever pressed to LEAVE: never "end meeting for all".
  leave: [/^leave( call| meeting)?$/i, /^hang up$/i],
  leaveConfirm: [/^leave meeting$/i, /^leave$/i],
};

// A button name we must never press, whatever list it matched.
// Webex's "Microphone is currently unmuted - click to mute" is judged by the action
// after "click to" alone: its state half says "unmuted", and pressing it MUTES.
function forbidden(name) {
  const s = String(name || '');
  const action = /\bclick to\b(.*)$/i.exec(s);
  const judged = action ? `click to${action[1]}` : s;
  return /end (meeting )?for all|end meeting|start (my )?video|unmute|turn on (my )?(camera|mic|microphone|video)|turn (my )?(camera|mic|microphone|video) on|click to (enable|start|turn on)|sign in|record|share/i
    .test(judged);
}

// ---- the two files Chrome is fed in place of a mic and a camera ----------
function silentWav(seconds = 1, rate = 16000) {
  const data = Buffer.alloc(seconds * rate * 2);
  return Buffer.concat([wavHeader(data.length, rate, 1), data]);
}

// A WAV header for raw signed 16-bit little-endian PCM. The recorder writes RAW
// samples (a killed recorder leaves a valid file that way); the header is added
// once, when the call is over.
function wavHeader(dataBytes, rate = 16000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataBytes, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

// A black camera: Y4M, 4:2:0, a few frames that Chrome loops.
function blackY4m(w = 320, h = 240, frames = 2) {
  const head = Buffer.from(`YUV4MPEG2 W${w} H${h} F5:1 Ip A1:1 C420jpeg\n`);
  const y = Buffer.alloc(w * h, 16);
  const uv = Buffer.alloc((w / 2) * (h / 2) * 2, 128);
  const parts = [head];
  for (let i = 0; i < frames; i++) parts.push(Buffer.from('FRAME\n'), y, uv);
  return Buffer.concat(parts);
}

// Seconds of audio in a raw 16 kHz mono 16-bit recording of <bytes> bytes.
function rawSeconds(bytes, rate = 16000) { return Math.floor(bytes / (rate * 2)); }

module.exports = {
  PLATFORMS, classify, joinUrl, redact, displayName, says, SAYS, BUTTONS, forbidden,
  silentWav, wavHeader, blackY4m, rawSeconds,
};
