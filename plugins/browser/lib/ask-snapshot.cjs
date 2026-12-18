'use strict';
// DIVE-10907: the picture on the app chat's «Needs you» card. When the box asks
// its owner to clear a check, root grabs the served browser's X display (the
// page the owner will take over, as it is now) and writes it as a PNG on
// stdout. x11.cjs's own GetImage: nothing to install, no Chrome channel.
//   node ask-snapshot.cjs <display number>   > out.png
const x11 = require('./x11.cjs');

async function main(argv) {
  const d = String(argv[0] || '');
  if (!/^[0-9]{1,4}$/.test(d)) throw new Error('usage: ask-snapshot.cjs <display>');
  const c = await x11.open(Number(d));
  try {
    return await c.screenshotPNG();
  } finally {
    c.close();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (png) => process.stdout.write(png),
    (e) => { process.stderr.write(`ask-snapshot: ${e.message}\n`); process.exit(1); },
  );
}
module.exports = { main };
