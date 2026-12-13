#!/usr/bin/env node
'use strict';
// THE OWNER'S SIGNATURE ON A PDF (DIVE-10570). Two modes, one placement:
//
//   node sign-pdf.cjs preview <in.pdf> <out.pdf> '<spec json>'
//       the page with a dashed box where the signature WILL go, "Your signature
//       goes here", and the lines under it. Run as the seat, before the owner is
//       asked: it holds no signature, so the picture the owner is sent leaks none.
//   node sign-pdf.cjs stamp <in.pdf> <out.pdf> '<spec json>'   (values on stdin)
//       the signature itself, run by root after the owner's yes. stdin is
//       {"image":"<png base64>","signer":"…","title":"…"}: never argv, which `ps`
//       shows every seat.
//
// spec: {page: <1-based number> | "last", at: [x, y] | null, width: <pt>, date: "<YYYY-MM-DD>" | ""}
// x, y are PDF points from the page's bottom-left corner: where the bottom-left
// of the signature picture goes. No `at`: 72 pt in from the left, 110 pt up, the
// usual place of a signature line. The name, title and date go under the picture.
//
// Prints one JSON line: {"ok":true,"page":<n>,"pages":<count>,"box":[x,y,w,h]}.
// Exit 3 on a PDF it cannot sign (locked, broken, no such page), with why on stderr.
const fs = require('fs');

function fail(msg) { process.stderr.write(`${msg}\n`); process.exit(3); }

// pdf-lib, pinned and committed beside this file (lib/build-pdf.sh): a box installs nothing.
let lib;
try { lib = require('./pdf.bundle.cjs'); }
catch (e) { process.stderr.write('this plugin copy is missing lib/pdf.bundle.cjs; update it: sudo 5dive update\n'); process.exit(4); }
const { PDFDocument, StandardFonts, rgb } = lib;

const [mode, inPath, outPath, specJson] = process.argv.slice(2);
if (!['preview', 'stamp'].includes(mode) || !inPath || !outPath || !specJson) fail('usage: sign-pdf.cjs preview|stamp <in.pdf> <out.pdf> <spec json>');
let spec;
try { spec = JSON.parse(specJson); } catch (e) { fail('the placement is not JSON'); }

const LINE = 11;
function clean(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
// Helvetica is WinAnsi: a character it cannot draw is dropped, never a crash.
function drawable(font, s) {
  let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch (e) { /* not in WinAnsi */ } }
  return out;
}

(async () => {
  let bytes;
  try { bytes = fs.readFileSync(inPath); } catch (e) { fail(`cannot read ${inPath}`); }
  let doc;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (e) {
    if (/encrypt/i.test(String(e && e.message))) fail('this PDF is locked (encrypted), so it cannot be signed here. Ask the sender for an unlocked copy, or sign it on their signing page.');
    fail('this file could not be read as a PDF');
  }
  const pages = doc.getPages();
  if (!pages.length) fail('this PDF has no pages');
  const n = spec.page === 'last' || spec.page == null ? pages.length : Number(spec.page);
  if (!Number.isInteger(n) || n < 1 || n > pages.length) fail(`there is no page ${spec.page}: this PDF has ${pages.length}`);
  const page = pages[n - 1];
  const { width: pw, height: ph } = page.getSize();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  let values = {};
  let img = null;
  if (mode === 'stamp') {
    try { values = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { fail('the signature did not arrive'); }
    try { img = await doc.embedPng(Buffer.from(String(values.image || ''), 'base64')); }
    catch (e) { fail('the saved signature is not a picture this PDF can hold; the owner saves it again in the Vault'); }
  }
  const w = Math.max(40, Math.min(Number(spec.width) || 160, pw - 20));
  const ratio = img ? img.height / img.width : 1 / 3;
  const h = Math.min(w * ratio, 90);
  const iw = img ? h / ratio : w;
  const at = Array.isArray(spec.at) ? spec.at.map(Number) : [72, 110];
  const lines = mode === 'stamp'
    ? [clean(values.signer, 100), clean(values.title, 100), spec.date ? `Date: ${clean(spec.date, 20)}` : ''].filter(Boolean)
    : ['(your name)', '(your title, if saved)', spec.date ? `Date: ${clean(spec.date, 20)}` : ''].filter(Boolean);
  // Kept on the page: the box and its lines never run off an edge.
  const x = Math.min(Math.max(at[0], 4), pw - iw - 4);
  const y = Math.min(Math.max(at[1], 4 + lines.length * LINE), ph - h - 4);
  if (mode === 'stamp') {
    page.drawImage(img, { x, y, width: iw, height: h });
  } else {
    page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.85, 0.1, 0.1), borderWidth: 1.5, borderDashArray: [4, 3], color: rgb(1, 0.95, 0.95), opacity: 0.6, borderOpacity: 1 });
    page.drawText('Your signature goes here', { x: x + 6, y: y + h / 2 - 4, size: 10, font, color: rgb(0.75, 0.1, 0.1) });
  }
  lines.forEach((t, i) => {
    const s = drawable(font, t);
    if (s) page.drawText(s, { x, y: y - (i + 1) * LINE + 1, size: 9, font, color: mode === 'stamp' ? rgb(0.1, 0.1, 0.1) : rgb(0.75, 0.1, 0.1) });
  });
  const out = await doc.save({ useObjectStreams: false });
  fs.writeFileSync(outPath, out, { mode: 0o600 });
  process.stdout.write(JSON.stringify({ ok: true, page: n, pages: pages.length, box: [Math.round(x), Math.round(y), Math.round(iw), Math.round(h)] }) + '\n');
})().catch((e) => fail(`the PDF could not be signed: ${clean(e && e.message, 200)}`));
