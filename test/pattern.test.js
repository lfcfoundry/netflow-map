/* Copyright (c) 2026 LFC Foundry. MIT License. Line up the pattern (src/app/38-pattern.js): times are read as written, repeating patterns are found at their true length, and none is claimed where there is none. */
'use strict';
const fs = require('fs'), path = require('path'), rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = rd('src/app/38-pattern.js'), cut = (name) => { const a = src.indexOf('function ' + name + '('), b = src.indexOf('\n}\n', a), line = src.slice(a, src.indexOf('\n', a)); return line.endsWith('}') && line.split('{').length === line.split('}').length ? line : src.slice(a, b + 2); };
const F = new Function(['clockOf', 'dayFirstIn', 'plainNum', 'findRuns'].map(cut).join('\n') + '\nreturn { clockOf, dayFirstIn, plainNum, findRuns };')();
let fails = 0, checks = 0; const ok = (c, m) => { checks++; if (!c) { fails++; console.log('FAIL', m); } };
/* times */
const at = (s, d) => { const t = F.clockOf(s, d); return t === t ? new Date(t).toISOString().slice(0, 16) : 'no'; };
[['2013-04-01', '2013-04-01T00:00'], ['2013-04-01 05:30', '2013-04-01T05:30'], ['2013-04-01T05:30:00Z', '2013-04-01T05:30'], ['2013/4/1', '2013-04-01T00:00'], ['1949-02', '1949-02-01T00:00'], ['1901', '1901-01-01T00:00'], ['4/1/2013 05:00:00 PM', '2013-04-01T17:00'], ['4/1/2013 12:00:00 AM', '2013-04-01T00:00'], ['Jan 2013', '2013-01-01T00:00'], ['Apr 3, 2013', '2013-04-03T00:00'], ['3 Apr 2013', '2013-04-03T00:00'], ['17', 'no'], ['2013-13-01', 'no'], ['North 12', 'no'], ['', 'no'], ['12.5', 'no']].forEach(([s, w]) => ok(at(s) === w, 'time "' + s + '" read as ' + at(s) + ', not ' + w));
ok(at('13/4/2013', true) === '2013-04-13T00:00' && F.dayFirstIn(['1/4/2013', '13/4/2013']) && !F.dayFirstIn(['1/4/2013', '1/13/2013']), 'day before month');
ok(F.plainNum('1,234.5') === 1234.5 && Number.isNaN(F.plainNum('12 apples')) && Number.isNaN(F.plainNum('')) && F.plainNum('-3') === -3, 'numbers as written');
/* patterns */
let seed = 7; const r = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(6.283185 * r());
const fit = (a) => { const s = a.filter((x) => x === x).sort((p, q) => p - q), lo = s[Math.floor(s.length * .02)], hi = s[Math.floor(s.length * .98)]; return Float64Array.from(a, (x) => x === x ? Math.max(0, Math.min(1, (x - lo) / (hi - lo))) : NaN); };
const find = (a) => new Promise((done) => F.findRuns(fit(a), Math.max(4, Math.min(420, Math.floor(a.length / 4))), (l) => done(l)));
globalThis.performance = globalThis.performance || require('perf_hooks').performance;
(async () => {
  const bikes = JSON.parse(rd('src/examples/seattle-bikes-2013.json')).bikes.map((x) => x === null ? NaN : x), b = await find(bikes); ok(b[0] === 24 && b.indexOf(168) > 0, 'the bikes repeat every day and every week: ' + b);
  let hit = 0, all = 0; for (const p of [4, 7, 12, 24, 30, 52, 96, 132]) for (const noise of [.2, .6]) for (const climb of [0, 4]) { const shape = Array.from({ length: p }, () => g()), n = Math.max(200, p * 14), a = Array.from({ length: n }, (_, i) => shape[i % p] + noise * g() + climb * i / n); if (r() < .5) for (let i = 0; i < n; i += 17) a[i] = NaN; const l = await find(a); all++; if (l.indexOf(p) >= 0) hit++; else console.log('  missed', p, noise, climb, l); }
  ok(hit >= all - 1, 'planted patterns found: ' + hit + ' of ' + all);
  let wrong = { noise: 0, walk: 0, drift: 0 }, N = 60; for (let k = 0; k < N; k++) { const n = [60, 200, 900, 3000][k % 4]; let s = 0, d = 0; const A = Array.from({ length: n }, g), B = Array.from({ length: n }, () => (s += g())), C = Array.from({ length: n }, () => (d = d * .9 + g())); if ((await find(A)).length) wrong.noise++; if ((await find(B)).length) wrong.walk++; if ((await find(C)).length) wrong.drift++; }
  ok(wrong.noise + wrong.walk + wrong.drift <= 6, 'patterns claimed where there are none, of ' + N + ' each: ' + JSON.stringify(wrong)); console.log('  claimed where there are none:', JSON.stringify(wrong), 'of', N, 'each; planted found', hit, 'of', all);
  /* numbers that bounce or sway on their own repeat nothing, though they line up for a while; before the made-up tables, 13 to 36 of 100 were claimed. A true every-other pattern still counts. */
  { let claimed = 0, tables = 0, two = 0; for (let k = 0; k < 60; k++) { const n = [60, 120, 365][k % 3], c = [[-.8, 0], [-.95, 0], [1.2, -.7]][(k / 3 | 0) % 3]; let a = 0, b = 0; const A = Array.from({ length: n }, () => { const x = c[0] * a + c[1] * b + g(); b = a; a = x; return x; }); tables++; if ((await find(A)).length) claimed++; }
    for (let k = 0; k < 10; k++) if ((await find(Array.from({ length: 100 }, (_, i) => (i % 2 ? 1 : -1) + .7 * g()))).length) two++;
    ok(claimed <= 6, 'patterns claimed on numbers that bounce or sway: ' + claimed + ' of ' + tables); ok(two >= 9, 'every-other patterns found: ' + two + ' of 10'); console.log('  bouncing and swaying numbers claimed:', claimed, 'of', tables); }
  /* long tables: a pattern that starts after the first 80,000 numbers, or fills only the first or last fifth, is still found */
  { const p = 24, shape = Array.from({ length: p }, () => g()), n = 200000, got = []; for (const [a, b] of [[.45, 1], [.8, 1], [0, .2], [0, 1]]) got.push((await find(Array.from({ length: n }, (_, i) => g() * .6 + (i >= a * n && i < b * n ? shape[i % p] : 0)))).includes(p)); ok(got.every(Boolean), 'a pattern in part of a long table: ' + got); ok(!(await find(Array.from({ length: n }, g))).length, 'no pattern claimed in 200,000 random numbers'); }
  const f = await find(new Array(300).fill(5)); ok(!f.length, 'one number over and over has no pattern');
  console.log(fails ? fails + ' FAILED' : 'all ' + checks + ' pattern checks passed'); process.exit(fails ? 1 : 0);
})();
