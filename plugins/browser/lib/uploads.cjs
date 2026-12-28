'use strict';
// A BIG FILE ON ITS WAY TO A PAGE (DIVE-11998, box report 5057).
//
// An upload step's file is read by the seat that asked, never by the browser's seat:
// that rule is what keeps one agent from attaching another's file. Up to 16 MB it rides
// in the request as base64; a 200 MB video that way is held several times over in memory.
// So a bigger one comes first, as plain bytes on a connection of its own (`put`), and is
// written straight to disk here. The caller gets a random id and the plan names the id.
// No path ever crosses the socket, in either direction.
//
// THE COPY OUTLIVES THE ACT. Chrome reads a file input's file when the page sends it, which
// may be a later act or minutes of uploading, so it is not deleted when the plan ends. It
// goes when the browser stops, when the next browser on this profile starts, and when a
// later big file arrives and it is old (KEEP_MS, or SPARE_MS once there are KEEP_N).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX = Number(process.env.FIVEDIVE_BROWSER_UPLOAD_MAX_BYTES) || 1073741824;
// Disk left free after the copy: a full disk stops every agent on the box.
const FLOOR = process.env.FIVEDIVE_BROWSER_UPLOAD_FREE_BYTES !== undefined
  ? Number(process.env.FIVEDIVE_BROWSER_UPLOAD_FREE_BYTES) : 1073741824;
const KEEP_MS = 6 * 3600 * 1000, SPARE_MS = 10 * 60 * 1000, KEEP_N = 5;
const mb = (n) => Math.ceil(n / 1048576);

let root = null;
const held = new Map();   // id -> { dir, file, uid, at }
let coming = 0;           // bytes promised by files still arriving

const wipe = (d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* next start */ } };

function open(profile) {
  root = path.join(profile, '.5dive-uploads');
  wipe(root);   // a killed browser's leftovers
  process.on('exit', () => wipe(root));
}

function prune(now = Date.now()) {
  for (const [id, h] of held) {   // oldest first
    const age = now - h.at;
    if (age > KEEP_MS || (held.size >= KEEP_N && age > SPARE_MS)) { wipe(h.dir); held.delete(id); }
  }
}

function free() {
  if (typeof fs.statfsSync !== 'function') return Infinity;
  const s = fs.statfsSync(root);
  return s.bavail * s.bsize;
}

// The name the page will see: one path component, nothing hidden in it.
function nameOf(n) {
  const s = path.basename(String(n || '')).replace(/[\x00-\x1f\x7f]/g, '');
  return s && s !== '.' && s !== '..' && Buffer.byteLength(s) <= 255 ? s : 'upload';
}

// Returns the sink for the connection's bytes. Throws, with nothing kept, on a refusal.
function receive(conn, req, uid, send, end) {
  const size = req.size;
  if (!root) throw new Error('this browser takes no files');
  if (!Number.isInteger(size) || size <= 0) throw new Error('the file was not taken: it has no size');
  if (size > MAX) throw new Error(`the file is ${mb(size)} MB, over the ${mb(MAX)} MB an upload step carries`);
  prune();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (free() - coming - size < FLOOR) {
    throw new Error(`the file is ${mb(size)} MB and this server's disk has ${mb(free())} MB free, too little to copy it for the browser and leave ${mb(FLOOR)} MB spare`);
  }
  const id = crypto.randomBytes(16).toString('hex');
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { mode: 0o700 });
  const file = path.join(dir, nameOf(req.name));
  const ws = fs.createWriteStream(file, { flags: 'wx', mode: 0o600 });
  let got = 0, over = false;
  coming += size;
  const stop = (msg) => {
    if (over) return;
    over = true; coming -= size;
    ws.destroy(); wipe(dir);
    if (msg) { send({ t: 'err', msg }); end(70); }
  };
  ws.on('error', (e) => { conn.resume(); stop(`the file could not be copied for the browser: ${e.message}`); });
  conn.on('close', () => stop(null));   // the caller left before the last byte
  return (d) => {
    if (over) return;
    got += d.length;
    if (got > size) { stop('more bytes arrived than the file was said to have'); return; }
    if (!ws.write(d)) { conn.pause(); ws.once('drain', () => conn.resume()); }
    if (got === size) {
      ws.end(() => {
        if (over) return;
        over = true; coming -= size;
        held.set(id, { dir, file, uid, at: Date.now() });
        send({ t: 'out', data: id + '\n' }); end(0);
      });
    }
  };
}

// The copy behind an id, for the seat that sent it and no other.
function get(id, uid) {
  const h = held.get(id);
  if (!h || h.uid !== uid) throw new Error('the file sent for it is not here any more; run the act again');
  return h.file;
}

module.exports = { open, receive, get, prune, nameOf, _held: held };
