/* Copyright (c) 2026 LFC Foundry. MIT License. Items named like JavaScript's own words ("constructor", "toString", "__proto__") must give the same map and the same scores as ordinary names. */
'use strict';
const E = require('../src/engine.js');
let ok = 0, bad = 0;
const say = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL ' + m); } };
/* each odd name has a plain twin of the same length that sorts the same way */
const ODD = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'], TWIN = ['construbtor', 'toStrimg', 'valueOg', 'hasOwnProberty', '__prote__'];
const graph = (N) => { const l = ['start', ...N, 'end'], g = { name: 't', start: 'start', nodes: l.map((x) => ({ id: x, label: x, group: 'g' + (x.length % 2) })), edges: [] }, link = (a, b, w) => g.edges.push({ from: a, to: b, weight: w }); for (let i = 0; i < l.length - 1; i++) link(l[i], l[i + 1], i + 1); link(l[1], l[4], 3); link(l[5], l[2], 2); return g; };
const read = (N, view) => { try { const L = E.build(graph(N), { view, laneBy: 'group' }), m = E.metrics(L); if (m.raw) delete m.raw.ms; if (m.scores) delete m.scores.speed; return JSON.stringify([L.nodes.map((n) => [n.x, n.y, n.w, n.h]), L.edges.map((e) => e.pts), m]); } catch (e) { return 'threw: ' + e.message; } };
E.VIEWS.forEach((v) => { const a = read(TWIN, v[0]), b = read(ODD, v[0]); say(a === b, v[0] + ': ' + (/^threw/.test(b) ? b : 'a different map')); });
/* a column with such a name keeps its values, and the notes say what it is called now */
const I = require('../src/importers.js');
const csv = I.importAny([{ name: 't.csv', text: 'from,to,weight,constructor,__proto__,toString\na,b,1,7,8,9\n' }]), js = I.importAny([{ name: 't.json', text: '{"nodes":[{"id":"a","constructor":7,"__proto__":8},{"id":"b"}],"links":[{"source":"a","target":"b","prototype":5}]}' }]);
const e = csv.graph.edges[0].attrs, n = js.graph.nodes[0].attrs;
say(String(e['constructor (column)']) === '7' && String(e['__proto__ (column)']) === '8' && String(e.toString) === '9' && Object.getPrototypeOf(e) === Object.prototype, 'a table keeps odd columns ' + JSON.stringify(e));
say(String(n['constructor (column)']) === '7' && String(n['__proto__ (column)']) === '8' && String(js.graph.edges[0].attrs['prototype (column)']) === '5', 'JSON keeps odd fields ' + JSON.stringify([n, js.graph.edges[0].attrs]));
say(csv.report.notes.join(' ').split('came in as').length === 3 && js.report.notes.join(' ').split('came in as').length === 4, 'the notes say so ' + JSON.stringify([csv.report.notes, js.report.notes]));
console.log(bad ? bad + ' failed' : 'all ' + ok + ' odd name checks passed'); process.exit(bad ? 1 : 0);
