'use strict';
// A PAGE WITH NOTHING ON IT, AS A PERSON WOULD SEE IT (DIVE-10704).
//
// A capture with nothing to act on AND nothing to read is not the page
// (DIVE-9310): the CLI says NOT READY, and the served browser looks at it again
// while it is still drawing (DIVE-10483). Both judged the raw HTML, and the raw
// HTML counts what CSS hides. Box report 3593 (an Angular archive, the read that
// started the browser): the body held a HIDDEN cookie banner
// (`<div role="dialog" class="cc-window … cc-invisible" style="display: none;">`,
// two links and a sentence) and an empty <app-root>. The banner's <a> made the
// page "not empty", so the daemon never looked again and the CLI exited 0 with
// word_count 0. The same page without the banner (report 3016) was NOT READY.
//
// Two tests, one meaning:
//   seenInPage   run INSIDE the live page (page.evaluate): no letter or digit in
//                document.body.innerText (which leaves out what CSS hides) and no
//                visible a/button/input/select/textarea. true = empty,
//                false = drawn, null = no body to judge.
//   emptyHtml    the same question of an HTML string, for a capture that has no
//                live page behind it (the cold --dump-dom, a stub): comments,
//                <head>, scripts, styles, SVG, <noscript>, <template> and <title>
//                out, and every element marked hidden (the `hidden` attribute,
//                aria-hidden="true", an inline display:none or visibility:hidden)
//                dropped with its whole subtree. A hidden element that never
//                closes is KEPT (google-signin.cjs's stripHidden): any doubt
//                reads as "has something", never a new false NOT READY.
//
// Both keep DIVE-9310's two halves: a visible bare form with no words is the
// page, and a plain article with no links is the page.

const { visibleMarkup, attrsOf } = require('./google-signin.cjs');

const CONTROL = /<(a|button|input|select|textarea)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const WORD = /[\p{L}\p{N}]/u;

// opts.text: other text that counts (what the executor read: a field's value).
// opts.controls: false when the caller already counted what can be acted on
// (snapshot's walk), so only the text half is asked here.
function emptyHtml(html, opts = {}) {
  let s = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<head[\s>][\s\S]*?<\/head\s*>/gi, ' ');
  s = visibleMarkup(s);
  for (const tag of ['svg', 'title']) {
    s = s.replace(new RegExp('<' + tag + '\\b[\\s\\S]*?</' + tag + '\\s*>', 'gi'), ' ');
  }
  if (opts.controls !== false) {
    CONTROL.lastIndex = 0;
    let m;
    while ((m = CONTROL.exec(s))) {
      if (m[1].toLowerCase() === 'input' && String(attrsOf(m[0]).type || '').toLowerCase() === 'hidden') continue;
      return false;
    }
  }
  s = s.replace(/<[^>]*>/g, ' ').replace(/&(nbsp|amp|lt|gt|quot|apos|#160|#xa0);/gi, ' ');
  return !WORD.test(String(opts.text || '') + ' ' + s);
}

// Serialised into the page by page.evaluate: it must not reach outside itself.
function seenInPage() {
  const b = document.body;
  if (!b) return null;
  if (/[\p{L}\p{N}]/u.test(b.innerText || '')) return false;
  for (const el of b.querySelectorAll('a,button,input,select,textarea')) {
    if (el.localName === 'input' && String(el.type || '').toLowerCase() === 'hidden') continue;
    const seen = typeof el.checkVisibility === 'function'
      ? el.checkVisibility({ visibilityProperty: true })
      : el.getClientRects().length > 0;
    if (seen) return false;
  }
  return true;
}

module.exports = { emptyHtml, seenInPage };
