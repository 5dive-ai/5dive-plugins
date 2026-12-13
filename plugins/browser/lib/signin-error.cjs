#!/usr/bin/env node
'use strict';
// THE SITE'S OWN WORDS ON A REFUSED SIGN-IN (DIVE-10553).
//
// Box report 3327: an `act` typed a saved login on a shop, the shop answered with
// its sign-in form again and a red line, «This account has been suspended. Please
// contact us.», and the agent was told only "the page that came back is a sign-in
// form". It could not tell a wrong password from a suspended account, so a job
// re-tried the same sign-in every 30 minutes for 5 days.
//
// This reads that line from the page the guard refuses: an alert or an
// assertive live region first, then an element whose class or id says error, then
// a polite status region whose words are about the sign-in. One line, whitespace
// collapsed, at most 200 characters. Every saved value handed in on stdin is
// masked in it again (raw and HTML-escaped) BEFORE it is cut, so no part of a
// value survives a cut through its middle.
//
// It also says which KIND of refusal it reads as, so the caller can name the next
// step: credentials (wrong login or password), blocked (suspended, locked,
// "contact us", too many tries), robot (a captcha), or other.
//
// Pure function of the html. Usage: signin-error.cjs <html-file> [< saved-values-json]
// -> prints {"message":"…","kind":"…"} or {} when the page carries no such line.
const fs = require('fs');
const { visibleMarkup, attrsOf } = require('./google-signin.cjs');

const CAP = 200;
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const ERROR_NAME = /(^|[-_\s])(error|errors|alert|invalid|danger|failure|failed|notice--error|message--error)([-_\s]|$)/i;
const HIDDEN_CLASS = /(^|\s)(d-none|hidden|is-hidden|invisible)(\s|$)/i;
const HOLDS_CONTROL = /<(input|select|textarea|button|form)\b/i;

const BLOCKED = /suspend|locked|lock(ed)? out|deactivat|disabled|banned|blocked|terminated|closed|contact (us|support|customer|the (site|store|shop))|too many|temporarily|try again later|not (allowed|permitted)/i;
const ROBOT = /captcha|robot|are you (a )?human|verify (that )?you are/i;
const CREDENTIALS = new RegExp([
  '(wrong|incorrect|invalid|unknown|unrecogni[sz]ed|bad)\\b.{0,40}\\b(password|e-?mail|user ?name|login|credentials?|account|address|id|phone)',
  '(password|e-?mail|user ?name|login|credentials?)s?\\b.{0,40}\\b(wrong|incorrect|invalid|not (valid|correct|recogni[sz]ed|found)|do(es)? ?n[o\']t match)',
  '(no|not an?) (account|user)\\b.{0,30}\\b(found|exists?|with)',
  '(could ?n[o\']t|can ?not|unable to) find .{0,30}(account|user|e-?mail)',
].join('|'), 'i');

function decode(t) {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return ' '; }
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»' }[e.toLowerCase()] ?? m;
  });
}

// The text inside the element whose opening tag ends at `from`, to its own close.
function innerOf(markup, name, from) {
  const re = /<\/?([a-z][a-z0-9-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  re.lastIndex = from;
  let depth = 1, m;
  while ((m = re.exec(markup))) {
    if (m[1].toLowerCase() !== name || /\/>$/.test(m[0])) continue;
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return markup.slice(from, m.index);
  }
  return null;
}

function textOf(inner) {
  return decode(inner.replace(/<[^>]+>/g, ' ')).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
}

function rankOf(a) {
  const role = (a.role || '').toLowerCase(), live = (a['aria-live'] || '').toLowerCase();
  if (HIDDEN_CLASS.test(a.class || '')) return -1;
  if (role === 'alert' || live === 'assertive') return 0;
  if (ERROR_NAME.test(a.class || '') || ERROR_NAME.test(a.id || '')) return 1;
  if (role === 'status' || live === 'polite') return 2;
  return -1;
}

function kindOf(msg) {
  if (BLOCKED.test(msg)) return 'blocked';
  if (ROBOT.test(msg)) return 'robot';
  if (CREDENTIALS.test(msg)) return 'credentials';
  return 'other';
}

function mask(msg, values) {
  const html = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const forms = new Set();
  for (const v of values) { forms.add(v); forms.add(html(v)); forms.add(JSON.stringify(v).slice(1, -1)); forms.add(encodeURIComponent(v)); }
  let o = msg;
  for (const f of [...forms].filter(Boolean).sort((x, y) => y.length - x.length)) o = o.split(f).join('[saved]');
  return o;
}

function cap(msg) {
  if (msg.length <= CAP) return msg;
  return msg.slice(0, CAP - 1).replace(/\s+\S*$/, '') + '…';
}

// -> { message, kind } or null
function siteSaid(html, values = []) {
  const markup = visibleMarkup(html);
  const re = /<([a-z][a-z0-9-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  const best = [null, null, null];
  let m;
  while ((m = re.exec(markup))) {
    const name = m[1].toLowerCase();
    if (VOID_TAGS.has(name) || /\/>$/.test(m[0])) continue;
    const r = rankOf(attrsOf(m[0]));
    if (r < 0 || best[r]) continue;
    const inner = innerOf(markup, name, re.lastIndex);
    if (inner == null || HOLDS_CONTROL.test(inner)) continue;
    const text = textOf(inner);
    if (!text || text.length > 600 || !/[\p{L}\p{N}]/u.test(text)) continue;
    // A polite status region is a cart count or a "loading" as often as an error:
    // only one whose words are about the sign-in counts.
    if (r === 2 && kindOf(text) === 'other') continue;
    best[r] = text;
  }
  const text = best.find(Boolean);
  if (!text) return null;
  const message = cap(mask(text, values));
  return { message, kind: kindOf(message) };
}

module.exports = { siteSaid, kindOf };

if (require.main === module) {
  let html = '', values = [];
  try { html = fs.readFileSync(process.argv[2], 'utf8'); } catch { process.stdout.write('{}\n'); process.exit(0); }
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (raw) values = Object.values(JSON.parse(raw)).map((o) => (o && typeof o.value === 'string' ? o.value : '')).filter((v) => v.length > 0);
  } catch { values = null; }
  // Saved values that did not parse: nothing can be masked, so nothing is quoted.
  if (values === null) { process.stdout.write('{}\n'); process.exit(0); }
  const r = siteSaid(html, values);
  process.stdout.write(JSON.stringify(r || {}) + '\n');
}
