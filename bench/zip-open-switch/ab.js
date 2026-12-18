/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Whole file-open job, old zip reader vs zip-open 1.22.0, one browser at a time, pages taking turns.
 * usage: node ab.js <firefox|chromium|webkit> <oldPage.html> <newPage.html> <corpusDir> <outJson> [rounds=5] [reps=3]
 * Job = read the file + unpack it + turn the files into a graph (NFMImport.importAny), as the Data tab does.
 * Old page: bytes first, NFMUnpack.expand(bytes).  New page: NFMZip.ready() then expandBlob(file) (what the page now calls).
 * Per round and page: fresh page load, a short idle, then every file `reps` times. Reports the first run and the middle of the rest. */
'use strict';
const fs = require('fs'), path = require('path');
const [, , which, oldP, newP, dir, out, R = '5', K = '3'] = process.argv;
const rounds = +R, reps = +K;
const files = fs.readdirSync(dir).sort();
const b64 = {}; for (const f of files) b64[f] = fs.readFileSync(path.join(dir, f)).toString('base64');
const D = require('/home/user/netflow-map/bench/driver.js');
const job = async (names, kind, reps) => {
  const res = {};
  for (const n of names) {
    const bin = atob(window.__B64[n]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new File([u8], n); const t = [];
    let shape = '';
    for (let k = 0; k < reps; k++) {
      const t0 = performance.now();
      let r;
      if (kind === 'old') { const b = new Uint8Array(await blob.arrayBuffer()); r = await NFMUnpack.expand(b, n); }
      else { const Z = await NFMZip.ready(); r = await Z.expandBlob(blob, n); }
      const g = NFMImport.importAny(r.files);
      t.push(performance.now() - t0);
      shape = r.files.length + ' files, ' + r.files.reduce((a, f) => a + f.text.length, 0) + ' chars, ' + (g.graph ? g.graph.nodes.length : '?') + ' items';
      await new Promise((ok) => setTimeout(ok, 30));
    }
    res[n] = { t, shape };
  }
  return res;
};
(async () => {
  const H = await D.open(which, { timeout: 900000 });
  console.log('browser: ' + H.version);
  const results = { browser: H.version, rounds: [] };
  for (let r = 0; r < rounds; r++) {
    for (const kind of (r % 2 ? ['new', 'old'] : ['old', 'new'])) {
      await H.goto('file://' + path.resolve(kind === 'old' ? oldP : newP));
      await H.eval((b) => { window.__B64 = b; }, b64);
      await new Promise((ok) => setTimeout(ok, 1500));
      const load = await H.eval(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd }; });
      const res = await H.eval(`(${job.toString()})(${JSON.stringify(files)}, ${JSON.stringify(kind)}, ${reps})`);
      results.rounds.push({ round: r, kind, load, res });
      console.log('round ' + r + ' ' + kind + ' load ' + Math.round(load.load) + ' ms | ' + files.map((f) => f.slice(0, 8) + ' ' + Math.round(res[f].t[0]) + '/' + Math.round(res[f].t.slice(1).sort((a, b) => a - b)[Math.floor((reps - 1) / 2)] || 0)).join(' | '));
      fs.writeFileSync(out, JSON.stringify(results));
    }
  }
  await H.close(); console.log('FINISHED');
})().catch((e) => { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
