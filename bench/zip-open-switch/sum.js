/* Copyright (c) 2026 LFC Foundry. MIT License. Sums ab.js results: middle (median) across rounds of each round's middle run, plus the first run. usage: node sum.js res/*.json */
'use strict';
const fs = require('fs'); const med = (a) => { a = a.slice().sort((x, y) => x - y); const n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
const all = {};
for (const f of process.argv.slice(2)) {
  const J = JSON.parse(fs.readFileSync(f)), rows = {};
  const names = Object.keys(J.rounds[0].res);
  const out = { browser: J.browser, cases: {}, load: {} };
  for (const k of ['old', 'new']) {
    const R = J.rounds.filter((r) => r.kind === k);
    out.load[k] = med(R.map((r) => r.load.load));
    for (const n of names) {
      const o = out.cases[n] = out.cases[n] || { shape: R[0].res[n].shape };
      o[k] = med(R.map((r) => med(r.res[n].t.slice(1)))); o[k + 'First'] = med(R.map((r) => r.res[n].t[0])); o[k + 'Min'] = Math.min(...R.map((r) => med(r.res[n].t.slice(1)))); o[k + 'Max'] = Math.max(...R.map((r) => med(r.res[n].t.slice(1))));
    }
  }
  all[f] = out;
  console.log('\n' + J.browser + '  (' + J.rounds.length / 2 + ' rounds each; ms; middle of repeats, then first run)');
  console.log('page load: old ' + out.load.old.toFixed(0) + '  new ' + out.load.new.toFixed(0));
  for (const n of names) { const c = out.cases[n]; console.log(n.padEnd(20) + 'old ' + c.old.toFixed(0).padStart(5) + '  new ' + c.new.toFixed(0).padStart(5) + '  new/old ' + (c.new / c.old).toFixed(2) + '   first: old ' + c.oldFirst.toFixed(0) + ' new ' + c.newFirst.toFixed(0) + ' (' + (c.newFirst / c.oldFirst).toFixed(2) + ')   ' + c.shape); }
}
fs.writeFileSync(process.env.SUM_OUT || '/tmp/work/res/summary.json', JSON.stringify(all, null, 1));
