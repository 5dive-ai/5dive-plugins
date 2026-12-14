#!/usr/bin/env node
'use strict';
// 5dive browser — a phone at the login-link viewer (DIVE-6646).
//
// The served browser is a 1280x800 window on a 1280x800 Xvfb. A phone draws
// that whole screen into a ~390-px-wide page, about 0.3 scale, so every field
// and button is a third of its size and the login is close to impossible to
// do with a thumb. While a phone is at the viewer, the browser WINDOW is made
// the phone's size instead: the site sees a phone-wide window and uses its own
// phone layout, and the viewer page draws that corner of the screen at about
// 1:1. When the view ends, the window gets back the exact geometry it had.
//
// WHY THE WINDOW AND NOT CDP. The login view is plain Chrome (DIVE-5203) and an
// input-mode site is plain Chrome (DIVE-5287): neither has a CDP channel, by
// design, and a loopback debugging port is not added for this (see bin/browser,
// "the viewer"). The window is the one thing all three serve modes share.
//
//   viewer-fit.cjs fit <display> <W>x<H> <state>    W, H: the phone page's CSS size
//   viewer-fit.cjs restore <display> <state>
//   viewer-fit.cjs hold <display> <state> <pid>     restore when <pid> exits; until then,
//                                                   fit any sign-in window the page opens
//
// `fit` prints `fit=<w>x<h>` and `screen=<w>x<h>` when it resized the window,
// and NOTHING for a client that is not a phone (the desktop viewer is left
// exactly as it is) or a display with no browser window on it.
const fs = require('fs');
const path = require('path');
const x11 = require(path.join(__dirname, 'x11.cjs'));

// Narrower than this is a phone (or a phone-sized window) and gets a fit.
const PHONE_MAX_W = 600;
const MIN_W = 200, MIN_H = 200, MAX_H = 4000;

function phone(spec) {
  const m = /^(\d{1,4})x(\d{1,4})$/.exec(String(spec || ''));
  if (!m) return null;
  const w = +m[1], h = +m[2];
  if (w < MIN_W || w >= PHONE_MAX_W || h < MIN_H || h > MAX_H) return null;
  return { w, h };
}

// THE WINDOW FILLS THE PHONE (DIVE-8487). The page draws the window scaled to
// the smaller of its two fits, so a window cut to the screen's height on a
// phone taller than the screen (430x888 under a 1280x800 screen) left a black
// band under it. Cut to the screen, the window keeps the phone's shape instead:
// a little narrower, drawn a little larger, and it fills the page both ways.
function fitSize(p, sw, sh) {
  if (!p) return null;
  if (!(sh > 0) || p.h <= sh) return { w: p.w, h: p.h };
  return { w: Math.max(MIN_W, Math.round(p.w * sh / p.h)), h: sh };
}

async function fit(display, spec, state) {
  const p = phone(spec);
  if (!p) return;
  const x = await x11.open(display);
  try {
    const win = await x.browserWindow();
    if (!win) return;
    // The FIRST geometry is the one to give back: a second fit in one view
    // (a re-redeem cannot happen, but a re-run by hand can) keeps it.
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(state, 'utf8')); } catch (e) { saved = null; }
    if (!saved || saved.win !== win.id) {
      saved = { win: win.id, ...win.g };
      fs.writeFileSync(state, JSON.stringify(saved) + '\n', { mode: 0o600 });
    }
    const want = { x: 0, y: 0, ...fitSize(p, x.width, x.height) };
    await x.configure(win.id, want);
    // Read it back after Chrome has had its turn: the page is told what the
    // window IS, not what was asked for.
    await new Promise(r => setTimeout(r, 300));
    const got = await x.geometry(win.id);
    process.stdout.write(`fit=${got.w}x${got.h}\nscreen=${x.width}x${x.height}\n`);
  } finally { x.close(); }
}

// Claim the state file by renaming it, so `restore` from the viewer's stop and
// the holder's own restore cannot both act on it; the loser finds nothing.
async function restore(display, state) {
  const mine = `${state}.${process.pid}`;
  try { fs.renameSync(state, mine); } catch (e) { return false; }
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(mine, 'utf8')); } catch (e) { saved = null; }
  try {
    if (!saved || !saved.win) return false;
    const x = await x11.open(display);
    try {
      try { await x.geometry(saved.win); } catch (e) { return false; }   // the window is gone
      await x.configure(saved.win, { x: saved.x, y: saved.y, w: saved.w, h: saved.h });
      return true;
    } finally { x.close(); }
  } catch (e) {
    return false;                                 // no display any more: nothing to restore
  } finally {
    try { fs.unlinkSync(mine); } catch (e) { /* gone */ }
  }
}

function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// A SIGN-IN WINDOW OPENED DURING A PHONE VIEW (DIVE-10641). "Sign in with
// Google" (Bright Data, measured on exact-swallow 2026-12-14) opens Google in a
// SECOND browser window, at the size and place the site asked for. Only the main
// window was fitted, so on the phone that window was drawn from the screen's
// corner at its own desktop width: Google's card started mid-screen and ran off
// the right edge, with the email field out of reach. So while the phone is
// there, every other browser window (one already up when the view starts, and
// any opened during it) gets the main window's fitted size at the same corner,
// and gets its own geometry back when the view ends, if it is still open.
// Dialogs (a file chooser) are not browser windows by title and are left alone,
// as are menus and pickers (override-redirect).
async function browserWindows(x, mainId) {
  const out = [];
  for (const w of await x.children(x.root)) {
    if (w === mainId) continue;
    const a = await x.attrs(w);
    if (!a.viewable || a.override) continue;
    if (!(await x.isBrowserWindow(w))) continue;
    const name = (await x.prop(w, '_NET_WM_NAME', 'UTF8_STRING')) || (await x.prop(w, 'WM_NAME', 'STRING'));
    if (!/ [-\u2013\u2014] (Google Chrome|Chromium)/.test(name || '')) continue;
    out.push(w);
  }
  return out;
}

// One pass: fit every other browser window to the main window's fitted size.
// `saved` (id -> the geometry it had) keeps the FIRST geometry of each. `size`
// remembers the fitted size: Chrome opens a sign-in window at the whole screen
// (measured on the runner), so one already up when the view starts can be the
// LARGEST window and be the one `fit` sized; when it closes (signed in), the
// next one still gets the phone's size from here.
async function fitOthers(display, mainId, saved, size) {
  const x = await x11.open(display);
  try {
    try { const m = await x.geometry(mainId); size.w = m.w; size.h = m.h; } catch (e) { /* closed: keep the last size */ }
    if (!size.w) return;
    const want = { x: 0, y: 0, w: size.w, h: size.h };
    for (const w of await browserWindows(x, mainId)) {
      let g; try { g = await x.geometry(w); } catch (e) { continue; }
      if (g.x === want.x && g.y === want.y && g.w === want.w && g.h === want.h) continue;
      if (!saved.has(w)) saved.set(w, g);
      await x.configure(w, want);
    }
  } finally { x.close(); }
}

async function unfitOthers(display, saved) {
  if (!saved.size) return;
  try {
    const x = await x11.open(display);
    try {
      for (const [w, g] of saved) {
        try { await x.geometry(w); } catch (e) { continue; }            // closed (signed in): nothing to give back
        try { await x.configure(w, g); } catch (e) { /* gone between the two */ }
      }
    } finally { x.close(); }
  } catch (e) { /* no display any more */ }
  saved.clear();
}

async function hold(display, state, pid) {
  let done = false;
  const others = new Map(), size = { w: 0, h: 0 };
  let mainId = 0;
  try { mainId = JSON.parse(fs.readFileSync(state, 'utf8')).win || 0; } catch (e) { mainId = 0; }
  const end = async () => {
    if (done) return; done = true;
    await unfitOthers(display, others);
    await restore(display, state);
    process.exit(0);
  };
  process.on('SIGTERM', end); process.on('SIGINT', end); process.on('SIGHUP', end);
  for (;;) {
    if (!fs.existsSync(state)) { await unfitOthers(display, others); process.exit(0); }   // restored by the viewer's stop
    if (!alive(pid)) return end();
    if (mainId && !done) { try { await fitOthers(display, mainId, others, size); } catch (e) { /* the next tick tries again */ } }
    await new Promise(r => setTimeout(r, 400));
  }
}

async function main(argv) {
  const [cmd, display, a, b] = argv;
  if (cmd === 'fit' && display && a && b) return fit(display, a, b);
  if (cmd === 'restore' && display && a) { await restore(display, a); return; }
  if (cmd === 'hold' && display && a && /^\d+$/.test(b || '')) return hold(display, a, +b);
  process.stderr.write('usage: viewer-fit.cjs fit <display> <W>x<H> <state> | restore <display> <state> | hold <display> <state> <pid>\n');
  process.exit(2);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { process.stderr.write(`viewer-fit: ${e.message}\n`); process.exit(1); });

module.exports = { phone, fitSize, PHONE_MAX_W, browserWindows };
