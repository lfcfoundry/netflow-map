/* Copyright (c) 2026 LFC Foundry. MIT License. The Alike tab's engine (src/alike.js): scores, lines, families, reasons. */
'use strict';
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const A = require('../src/alike.js'), Sim = require('../vendor/lfc-similar.js');
const T = A.tables(JSON.parse(fs.readFileSync(path.join(root, 'vendor/word-lists/tables.json'), 'utf8')), new Int8Array(fs.readFileSync(path.join(root, 'vendor/word-lists/vec.bin')).buffer.slice(0)));
let fails = 0, checks = 0; const ok = (c, m) => { checks++; if (!c) { fails++; console.log('FAIL', m); } };
const row = (label, crop, faith, size) => ({ label, group: '', attrs: { Crop: crop, Faith: faith, Size: size } });
const nodes = [row('A', 'wheat; milk', 'Muslim 99%', 10), row('B', 'barley; dairy products', 'Muslim 97%', 11), row('C', 'wheat; milk', 'Christian 98%', 500), row('D', 'bananas; coffee', 'Christian 90%; Muslim 5%', 520), row('E', 'bananas; coffee', 'Christian 91%', 9000), row('F', 'coffee', 'Muslim 95%', 9100), row('G', 'rice', 'Buddhist 80%', 40), row('H', 'rice', 'Buddhist 85%', 45)];
const M = A.build({ nodes, cols: [['Crop', 'feature'], ['Faith', 'feature'], ['Size', 'fact']] }, T, Sim), n = nodes.length, at = (P, a, b) => P[a * n + b];
ok(M.on.join() === 'concepts,features,facts', 'only the comparisons the columns can answer are on: ' + M.on);
for (const P of [M.P.all, M.P.features, M.P.facts]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) ok(P[i * n + j] === P[j * n + i] && P[i * n + j] <= 1, 'the same score both ways');
ok(at(M.P.concepts, 0, 1) > at(M.P.concepts, 0, 3), 'wheat is nearer to barley than to bananas');
ok(at(M.P.facts, 0, 1) > at(M.P.facts, 0, 5), 'close numbers score higher');
const faith = A.score(M, { w: { features: 1 }, feat: ['Faith'], fact: null }).P; ok(at(faith, 0, 1) > at(faith, 2, 3) - 1e-9 && at(faith, 0, 1) > at(faith, 0, 3), 'shares count: 99% is near 97%, not near 5%');
const L = A.lines(M.P.all, n, 2, .5); ok(L.length > 0 && L.every((l) => l[0] < l[1] && l[2] >= .5), 'lines name each pair once and respect the cutoff');
const s = A.steady(A.score(M, { w: { concepts: 1, features: 1, facts: 1 } }), n, 3); ok(s.order.slice().sort((a, b) => a - b).join() === '0,1,2,3,4,5,6,7' && s.list.reduce((a, g) => a + g.items.length, 0) === n, 'families hold every item once');
const w = A.why(M, 0, 1); ok(w.near.length > 0 && w.close.length === 1, 'the reasons name the near words and the close number');
const K = A.build({ nodes: nodes.map((x) => ({ label: x.label, group: '', attrs: {} })), cols: [], links: [[0, 7], [1, 7], [2, 6], [3, 6], [4, 5]] }, T, Sim); ok(K.on.join() === 'links' && K.P.all[1] > K.P.all[2], 'no columns: compared by shared links');
const tie = A.build({ nodes: Array.from({ length: 9 }, (_, i) => ({ label: 'x' + i, group: '', attrs: { K: ['p', 'q', 'r'][i % 3] } })), cols: [['K', 'feature']] }, T, Sim); ok(tie.P.features[3] === 1, 'many equal best pairs all count as best');
const pc = A.build({ nodes: [2, 4, 6, 80, 82, 84].map((v, i) => ({ label: 'p' + i, group: '', attrs: { 'Yes (%)': v, Size: v } })), cols: [['Yes (%)', 'fact'], ['Size', 'fact']] }, T, Sim); ok(Math.abs(pc.place['Yes (%)'][3] - .8) < 1e-6 && Math.abs(pc.place.Size[3] - .6) < 1e-6, 'percentages across most of 0 to 100 keep their real size, other numbers their place in the list');
/* families of a table where nothing hangs together are called weak, real ones are not: numbers only, and numbers with kinds */
{ let z = 3; const u = () => (z = z * 16807 % 2147483647) / 2147483647, made = (hang, kinds) => Array.from({ length: 150 }, (_, i) => { const g = i % 5, o = {}; for (let k = 0; k < 8; k++) o['n' + k] = (hang ? Math.sin(g * 9.1 + k * 4.7) * 3 : 0) + u() * 3; if (kinds) for (let k = 0; k < 6; k++) o['Kind' + k] = 'k' + k + 'abcdefg'[hang && u() < .8 ? (g + k) % 7 : Math.floor(u() * 7)]; return { label: 'x' + i, group: '', attrs: o }; });
  for (const kinds of [false, true]) for (const hang of [true, false]) { const mm = A.build({ nodes: made(hang, kinds) }, T, Sim), sc = A.score(mm, {}), got = A.weak(mm, sc, A.steady(sc, 150, 8), 8); ok(got === !hang, (hang ? 'real' : 'chance') + ' families' + (kinds ? ' with kinds' : '') + ' called ' + (got ? 'weak' : 'firm')); } }
/* the page's own copy of the line rule gives the same lines */
const src = fs.readFileSync(path.join(root, 'src/app/39-alike.js'), 'utf8'), f = src.slice(src.indexOf('function AlikeLines'), src.indexOf('TAB_HOOKS.alike')), Lines = Function(f + ';return AlikeLines')();
let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, m = 60, Q = new Float32Array(m * m); for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) Q[i * m + j] = Q[j * m + i] = rnd(); for (const [p, c] of [[1, .8], [3, .95], [6, .9]]) ok(JSON.stringify(Lines(Q, m, p, c, null)) === JSON.stringify(A.lines(Q, m, p, c)), 'page lines and engine lines agree at ' + p + ', ' + c);
console.log(fails ? fails + ' failed' : 'all ' + checks + ' alike checks passed'); process.exit(fails ? 1 : 0);
