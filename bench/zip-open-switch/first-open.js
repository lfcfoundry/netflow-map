/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Worst case for the zip reader starting late: open a small zip the moment the page has loaded (no idle wait), old page vs new page, taking turns.
 * usage: node first-open.js <firefox|chromium|webkit> <oldPage.html> <newPage.html> <zipFile> [loads=9] */
'use strict';
const fs = require('fs'), path = require('path');
const [, , which, oldP, newP, zip, N = '9'] = process.argv;
const D = require('./../driver.js'), med = (a) => { a = a.slice().sort((x, y) => x - y); return a[Math.floor((a.length - 1) / 2)]; };
(async () => {
  const H = await D.open(which, { timeout: 600000 }); console.log('browser: ' + H.version);
  const b64 = fs.readFileSync(zip).toString('base64'), r = { old: [], new: [] };
  for (let i = 0; i < +N; i++) for (const k of (i % 2 ? ['new', 'old'] : ['old', 'new'])) {
    await H.goto('file://' + path.resolve(k === 'old' ? oldP : newP) + '?x=' + i);
    r[k].push(await H.eval(async ([b, kind]) => {
      const bin = atob(b), u8 = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) u8[j] = bin.charCodeAt(j);
      const f = new File([u8], 'a.zip'), t0 = performance.now(); let x;
      if (kind === 'old') x = await NFMUnpack.expand(new Uint8Array(await f.arrayBuffer()), 'a.zip'); else x = await (await NFMZip.ready()).expandBlob(f, 'a.zip');
      NFMImport.importAny(x.files); return performance.now() - t0;
    }, [b64, k]));
  }
  console.log('first open right after load (ms) old median ' + med(r.old).toFixed(0) + ' new median ' + med(r.new).toFixed(0) + ' ratio ' + (med(r.new) / med(r.old)).toFixed(2));
  console.log('old ' + r.old.map((x) => x.toFixed(0)).join(' ')); console.log('new ' + r.new.map((x) => x.toFixed(0)).join(' ')); await H.close();
})();
