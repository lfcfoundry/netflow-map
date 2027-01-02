/* Copyright (c) 2026 LFC Foundry. MIT License. Steered links (src/steer.js): what the plan promises, and that a picture without it is untouched. */
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const Steer = require('../src/steer.js'), rd = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };
const P = (X, Y, L, o, r) => ({ X, Y, R: X.map(() => r || 12), A: L.map((l) => l[0]), B: L.map((l) => l[1]), W: L.map(() => 4), o: o || {} });
/* a link that runs over an item in the middle goes around it */
let r = Steer.plan(P([0, 200, 400], [0, 0, 0], [[0, 2]]));
ok(r.before.through === 1 && r.after.through === 0 && Math.abs(r.h[0]) > 0.05, 'goes around the item between');
/* the two directions of a pair come apart */
r = Steer.plan(P([0, 300], [0, 0], [[0, 1], [1, 0]]));
ok(r.before.covered === 1 && r.after.covered === 0 && r.before.cross === 0, 'two directions apart: ' + JSON.stringify(r)); ok(r.h[0] !== 0 || r.h[1] !== 0, 'at least one bends');
const mid = (h) => 300 * h / 2, apart = (o) => { const q = Steer.plan(P([0, 300], [0, 0], [[0, 1], [1, 0]], o)); return Math.abs(mid(q.h[0]) + mid(q.h[1])); };
ok(apart({ pair: 30 }) >= 32 && apart({ pair: 30 }) > apart({ pair: 2, head: 0 }), 'the space setting is kept');
/* never bends more than allowed, whatever is asked */
const rnd = (() => { let s = 5; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })(), X = [], Y = [], L = [];
for (let i = 0; i < 24; i++) { X.push(rnd() * 700); Y.push(rnd() * 500); } for (let i = 0; i < 60; i++) { const a = Math.floor(rnd() * 24), b = (a + 1 + Math.floor(rnd() * 23)) % 24; L.push([a, b]); }
for (const max of [0.05, 0.3, 0.6]) { const q = Steer.plan(P(X, Y, L, { max })); ok(q.h.every((h) => Math.abs(h) <= max + 1e-6 && isFinite(h)), 'bend limit ' + max); }
const a = Steer.plan(P(X, Y, L)), b = Steer.plan(P(X, Y, L)); ok(Buffer.from(a.h.buffer).equals(Buffer.from(b.h.buffer)), 'the same picture gets the same bends');
ok(a.after.through < a.before.through && a.after.covered <= a.before.covered, 'better than straight: ' + JSON.stringify([a.before, a.after]));
ok(Steer.plan(P(X, Y, L, { cross: 100 })).after.cross < Steer.plan(P(X, Y, L, { cross: 0 })).after.cross, 'avoiding crossings harder gives fewer');
/* odd input: nothing, items on top of each other, settings that make no sense */
ok(Steer.plan(P([], [], [])).h.length === 0, 'empty'); ok(Steer.plan(P([5, 5], [5, 5], [[0, 1]])).h[0] === 0, 'items in one place stay straight');
const c = Steer.clean({ on: 1, max: 99, gap: -5, pair: 'x', cross: NaN, __proto__: { head: 7 } }); ok(c.on === false && c.max === 0.6 && c.gap === 0 && c.pair === 20 && c.cross === 50, 'settings are kept in range'); ok(Steer.clean(null).max === 0.44, 'no settings = the usual ones');
ok(Steer.keys([{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }, { from: 'b', to: 'a' }]).filter((k, i, l) => l.indexOf(k) === i).length === 3, 'every link has its own name');
/* the scene: untouched without the setting; bent links leave and reach the right dots, and the arrow touches the dot */
const g = {}; vm.createContext(g); vm.runInContext(['src/steer.js', 'vendor/netflow-scene.js', 'src/scene-alias.js'].map(rd).join('\n') + '\nthis.S = NFMScene; this.N = NetflowScene;', g);
const lay = () => ({ view: 'network', ch: {}, nodes: [[0, 0], [200, 8], [400, 0]].map((p, i) => ({ id: 'n' + i, nodeId: 'n' + i, label: 'n' + i, cx: p[0], cy: p[1], w: 24, h: 24, x: p[0] - 12, y: p[1] - 12 })), edges: [{ from: 'n0', to: 'n2', count: 1, weight: 1, orig: [0], label: 'over' }, { from: 'n1', to: 'n2', count: 1, weight: 1, orig: [1] }] });
const flat = (s) => JSON.stringify([s.curves, s.dots, s.labels, s.x0, s.y0, s.w, s.h]);
ok(flat(g.S.make(lay(), {})) === flat(g.N.make(lay(), {})), 'without steering the picture is the module\'s own');
const s0 = g.S.make(lay(), {}), ks = Steer.keys(lay().edges), s1 = g.S.make(lay(), { steer: { b: { [ks[0]]: 0.4 } } }), q = s1.curves[0], e = 0.02;
ok(s1.steered === 1 && JSON.stringify(s1.curves[1]) === JSON.stringify(s0.curves[1]), 'only the links with a bend change');
ok(Math.abs(Math.hypot(q.P[0], q.P[1]) - 12) < e, 'leaves at the dot edge'); ok(Math.abs(Math.hypot(q.tip[0] - 400, q.tip[1]) - 12) < e && Math.abs(Math.hypot(q.P[6] - 400, q.P[7]) - 21) < e, 'the arrow touches the dot');
ok(Math.abs((q.P[1] + 3 * q.P[3] + 3 * q.P[5] + q.P[7]) / 8) > 70, 'really bent'); ok(s1.y0 + s1.h > s0.y0 + s0.h || s1.y0 < s0.y0, 'the picture grows with it');
const l0 = s0.labels.find((l) => l.edge === 0), l1 = s1.labels.find((l) => l.edge === 0); ok(l0 && l1 && Math.abs(l1.y - l0.y) > 60, 'the link name moves along');
ok(JSON.stringify(g.S.make(lay(), { steer: { b: { [ks[0]]: 0.4 }, skip: { n2: 1 } } }).curves) === JSON.stringify(s0.curves), 'links of a dragged item stay plain');
console.log('steer: ' + n + ' checks ok');
