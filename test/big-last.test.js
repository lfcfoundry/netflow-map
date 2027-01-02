/* Copyright (c) 2026 LFC Foundry. MIT License. Widest links drawn last (src/scene-alias.js): only on flat Network maps with several link colors, and nothing but the order changes. */
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm'), rd = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; }, g = {}; vm.createContext(g);
vm.runInContext(['src/steer.js', 'vendor/netflow-scene.js', 'src/scene-alias.js'].map(rd).join('\n') + '\nthis.S = NFMScene; this.N = NetflowScene;', g);
const W = [9, 1, 5, 1, 7, 3], lay = (m, colors, widths) => ({ view: 'network', ch: { width: widths ? { n: m, max: 9, min: 1, ch: 'w' } : null, ecolor: colors ? { kind: 'cat', ch: 'c' } : null }, nodes: [0, 1, 2, 3, 4, 5, 6].map((i) => { const x = 200 * Math.cos(i), y = 200 * Math.sin(i); return { id: 'n' + i, nodeId: 'n' + i, label: 'n' + i, group: 'g' + i, cx: x, cy: y, w: 24, h: 24, x: x - 12, y: y - 12 }; }),
  edges: Array.from({ length: m }, (_, i) => ({ from: 'n' + i % 7, to: 'n' + (i + 1 + Math.floor(i / 7) % 5) % 7, count: 1, weight: 1, orig: [i], label: '', widthV: widths ? W[i % 6] : NaN, colorV: NaN, colorC: colors ? 'c' + i % 3 : '' })) });
const o = {}, js = (x) => JSON.stringify(x), rest = (s) => js([s.dots, s.labels, s.x0, s.y0, s.w, s.h]), sorted = (c) => c.every((x, i) => !i || c[i - 1].w <= x.w), colors = (s) => new Set(s.curves.map((c) => js(c.color.slice(0, 3)))).size;
/* many colors: widest last, same links, ties in the data's order, everything else the module's own */
let a = g.S.make(lay(12, true, true), o), b = g.N.make(lay(12, true, true), o);
ok(colors(b) > 1 && !sorted(b.curves), 'the sample has several colors and widths out of order'); ok(sorted(a.curves), 'widest links are last');
ok(js(a.curves.slice().sort((x, y) => x.edge - y.edge)) === js(b.curves), 'the same links, only in another order'); ok(rest(a) === rest(b), 'items, names and box untouched');
ok(a.curves.every((c, i) => !i || a.curves[i - 1].w !== c.w || a.curves[i - 1].edge < c.edge), 'equal widths keep their order');
/* one color, equal widths, 2,000 links and more, other views: the module's own picture */
for (const [what, L] of [['one color', () => lay(12, false, true)], ['equal widths', () => lay(12, true, false)], ['2,000 links', () => lay(2000, true, true)]]) { a = g.S.make(L(), o); b = g.N.make(L(), o); ok(a.curvesPacked() === b.curvesPacked(), what + ': packed as before'); ok(js(a.curves) === js(b.curves) && rest(a) === rest(b), what + ': nothing changed'); }
/* steered links keep their own bends whatever the order they are drawn in */
const S = require('../src/steer.js'), L = lay(12, true, true), ks = S.keys(L.edges), bends = {}; ks.forEach((k, i) => { bends[k] = 0.02 * (i + 1); });
const plain = (() => { const s = g.N.make(lay(12, true, true), o); return vm.runInContext('NFMSteer', g).shape(s, lay(12, true, true), { b: bends }); })(); a = g.S.make(L, Object.assign({ steer: { b: bends } }, o));
ok(sorted(a.curves) && js(a.curves.slice().sort((x, y) => x.edge - y.edge)) === js(plain.curves), 'steered: same bends, widest last');
ok(g.S.make(lay(12, true, true), o).bigLast === true && g.S.make(lay(12, false, true), o).bigLast === undefined, 'the scene says when its links were reordered');
console.log('big-last: ' + n + ' checks passed');
