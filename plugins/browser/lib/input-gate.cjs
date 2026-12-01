'use strict';
// ---- INPUT MODE'S TWO CHECKS THAT DO NOT REST ON THE AGENT (DIVE-9520) --------
//
// WHY. Input mode drives a plain Chrome by pixels; there is no DOM to read the
// button under a click. So the owner's "ask before paying" stopped only a step
// the agent itself marked "kind":"pay" (chill-gorge, 10-06: 1025 input clicks on
// ads.telegram.org, 0 marked), and a saved password was typed on whatever page
// was up, with no re-check after a redirect. Both are a seat's honesty, not a
// control. What this browser CAN read, live, is the window title and, through the
// address bar, the top URL. These two checks use only those.
//
// 1. A PAYMENT PAGE STOPS EVERY PRESS. With the owner's pay set to ask, a step
//    that can press a control (a left click; Enter, Return or Space; typed text
//    that is only spaces or holds a newline) is refused when the page's title or
//    address reads as a payment page. Nothing on such a page is clicked, labeled
//    or not. Tab and typing still work, so the agent can fill the form; the owner
//    presses Pay, on the same window (handoff). The address is read before each
//    click; a press uses the last one read while the title is unchanged. Residual:
//    Enter/Space on a page no click has touched, under a neutral title, is judged
//    on the title alone.
//
// 2. A SAVED VALUE IS TYPED ONLY ON ITS OWN SITE. The step before it must be the
//    click into its field, in the same plan: the address is read just before that
//    click (the click puts the keyboard back into the page), and the value goes
//    in only if that address is on the site the login is bound to and the title
//    has not changed since. An address that cannot be read refuses the fill.
//
// THE ADDRESS IS READ AS A PERSON WOULD COPY IT: ctrl+l, ctrl+c, Escape, and the
// clipboard (read and cleared). Residual, said here so nobody re-derives it: a
// hostile page can swallow ctrl+l and answer the copy itself, so this is a check
// against a redirect and a careless agent, not against a page built to forge it.

const totp = require('./totp.cjs');

// Words a payment page's title carries. "Checkout" stops here (unlike a button
// label, DIVE-7164): this is the PAGE, where the Pay button is.
const PAY_TITLE_RE = /\b(check[ -]?out|payments?|pay|billing|purchase|place (your |my )?order|review (your |my )?order|order (review|summary)|top[ -]?up|add (funds|credit|money|balance)|subscribe|subscription|upgrade|donate|donation|wallet)\b/i;
// A path segment of the address that names one.
const PAY_PATH_RE = /\/(check[-_]?out|payments?|pay|billing|purchase|place[-_]?order|order[-_]?(review|confirm)|top[-_]?up|add[-_]?funds|subscribe|upgrade|donate)(\/|[?#.]|$)/i;
// A host that only takes money.
const PAY_HOST_RE = /^(checkout|pay|payments?|billing|buy)\.|(^|\.)paypal\.com$/i;

const PRESS_KEY_RE = /(^|\+)(Enter|Return|KP_Enter|space)$|^ $/i;

// Can this step press a control? (The input step vocabulary, bin/session-daemon INPUT_STEPS.)
function isPress(s) {
  if (!s) return false;
  if (s.op === 'click') return s.button === undefined || s.button === 'left';
  if (s.op === 'press') return PRESS_KEY_RE.test(String(s.key || ''));
  if (s.op === 'type') return /[\r\n]/.test(String(s.value || '')) || /^ +$/.test(String(s.value || ''));
  return false;
}

// Why this page reads as a payment page, or null.
function payPage({ title, url } = {}) {
  const t = String(title || '');
  const m = t.match(PAY_TITLE_RE);
  if (m) return `its title says "${m[0]}" ("${t.slice(0, 80)}")`;
  let u = null;
  try { u = url ? new URL(url) : null; } catch (e) { u = null; }
  if (u) {
    if (PAY_HOST_RE.test(u.hostname)) return `its address is a payment host (${u.hostname})`;
    const p = u.pathname.match(PAY_PATH_RE);
    if (p) return `its address is a payment page (${u.hostname}${u.pathname.slice(0, 60)})`;
  }
  return null;
}

// The top URL of the browser, or '' when it cannot be read. `be.x` is lib/x11.cjs.
async function readTopUrl(be, keysReach, sleep) {
  try {
    await be.x.readClipboard().catch(() => null);   // clear: an old copy is never read as the address
    await keysReach(be);
    await be.x.press('ctrl+l'); await sleep(150);
    await be.x.press('ctrl+c'); await sleep(150);
    const got = await be.x.readClipboard();
    await be.x.press('Escape'); await sleep(50);
    const u = String((got && got.text) || '').trim();
    return /^(https?|file):\/\/\S+$/i.test(u) && u.length <= 4000 ? u : '';
  } catch (e) {
    try { await be.x.press('Escape'); } catch (e2) { /* the next step says so */ }
    return '';
  }
}

// A checker for one plan. check(i) runs BEFORE step i and returns null to go on,
// or { msg, code } to stop there (code 73: the owner's).
function planGate(be, steps, { payGuard, site, keysReach, sleep }) {
  const at = {};   // step index -> { url, title } read before that click
  // The last address read, kept on the browser across plans, good while the title
  // it was read under is still the title: a press (which cannot read the bar
  // without taking the keyboard from the page) is judged on it.
  const known = (t) => (be.topUrl && be.topUrl.title === t ? be.topUrl.url : '');
  const title = async () => String(((await be.x.windowTitle()) || {}).page || '');
  return async function check(i) {
    const s = steps[i];
    if (s && typeof s.host === 'string' && s.host && (s.op === 'type' || s.op === 'paste')) {
      const prev = i > 0 ? at[i - 1] : null;
      if (!prev || steps[i - 1].op !== 'click') {
        return { code: 70, msg: `a saved login goes in right after the click into its field, in the same plan ([{"op":"click","x":…,"y":…},{"op":"type","saved":"…"}]), so the page it lands on is checked first. Nothing was typed.` };
      }
      if (!prev.url) return { code: 70, msg: `the page's address could not be read before the click into the field, so the saved login for ${s.host} was not typed. Nothing was typed.` };
      if (!totp.hostAllowed(prev.url, s.host)) {
        let h = 'unknown'; try { const u = new URL(prev.url); h = u.hostname || (u.protocol === 'file:' ? 'a file on this computer' : u.protocol.replace(/:$/, '') + ' page'); } catch (e) { /* stays unknown */ }
        return { code: 70, msg: `this saved login is for ${s.host}, and the page is not on it (${h}); nothing was typed` };
      }
      if ((await title()) !== prev.title) return { code: 70, msg: `the page changed after the click into the field, so the saved login for ${s.host} was not typed. Take a new shot and try again. Nothing was typed.` };
    }
    const nextSaved = steps[i + 1] && typeof steps[i + 1].host === 'string' && steps[i + 1].host;
    const press = payGuard && isPress(s);
    if (!press && !(nextSaved && s.op === 'click')) return null;
    const t = await title();
    let why = press ? payPage({ title: t }) : null;
    if (!why && s.op === 'click') {
      const url = await readTopUrl(be, keysReach, sleep);
      if (url) be.topUrl = { url, title: t };
      at[i] = { url, title: t };
      if (press) why = payPage({ title: t, url: url || known(t) });
    } else if (!why && press) why = payPage({ title: t, url: known(t) });
    if (why) {
      return { code: 73, pay: true, msg: `this ${site} page reads as a payment page (${why}), and the owner's policy asks before paying, so a step that could press a control here (a click, Enter or Space) does not run, however it is labeled. Fill fields with Tab and typing; the owner presses Pay, on this same window: 5dive browser handoff ${site} --reason="please pay: <what exactly>"` };
    }
    return null;
  };
}

module.exports = { isPress, payPage, readTopUrl, planGate, PAY_TITLE_RE, PAY_PATH_RE };
