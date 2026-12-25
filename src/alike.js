/*!
 * Netflow Map, the Alike tab's engine. Copyright (c) 2026 LFC Foundry. MIT License.
 * How alike are the items of a map? Five looks (concepts, language, nouns, features, facts) and all of them together.
 * Column kinds are guessed from the data. Meaning comes from two fixed tables (word numbers, kinds of things); nothing learns or connects. */
(function (G) { 'use strict';
const STOP = new Set('the of a an and in on for at to by with from as is are was were be been has have had its it this that which who also into over under than then their they them but or nor not no about after before between during most more less other some such only both each many few one two three four five six seven eight nine ten first second third new old since while until through among against out up down all any where when however including include includes despite although because due per still well much several own percent year years country countries nation part parts time number level levels end result share rate rates rank january february march april may june july august september october november december'.split(' '));
const LENS = ['concepts', 'language', 'nouns', 'features', 'facts'];
function kinds(nodes) {   // what each column holds: a number, a list of short things, or running text
  const out = [], seen = new Map();
  for (const n of nodes) for (const k in n.attrs) if (!seen.has(k)) seen.set(k, []) ;
  for (const [k, l] of seen) { for (const n of nodes) if (n.attrs[k] !== undefined && n.attrs[k] !== '') l.push(n.attrs[k]);
    const nums = l.filter(v => v !== '' && isFinite(+v)).length; if (nums > .9 * l.length) { out.push([k, 'fact']); continue; }
    let s = 0; for (const v of l) { const p = String(v).split(/[;|]/); s += String(v).length / p.length; }
    out.push([k, s / l.length > 60 ? 'text' : 'feature']); }
  return out;
}
const lemma = (w, N) => { if (N.has(w)) return w; let x; if (w.endsWith('ies') && N.has(x = w.slice(0, -3) + 'y')) return x; if (w.endsWith('es') && N.has(x = w.slice(0, -2))) return x; if (w.endsWith('s') && N.has(x = w.slice(0, -1))) return x; return null; };
function tables(t, vec) {
  const W = new Map(), words = t.w.split(' '); for (let i = 0; i < words.length; i++) W.set(words[i], i);
  const N = new Map(); for (const l of t.n.split('\n')) { const i = l.indexOf('|'); N.set(l.slice(0, i), l.slice(i + 1).split(',').map(Number)); }
  const K = t.k.split('\n').map(l => { const p = l.split('|'); return { name: p[0].replace(/_/g, ' '), up: p[1] ? p[1].split(',').map(Number) : [], n: +p[2] }; }), top = Math.log(K.reduce((m, k) => Math.max(m, k.n), 1));
  for (const k of K) k.ic = 1 - Math.log(k.n) / top;
  const D = 48, memo = new Map(), ups = new Map();
  function wordVec(w) { const o = new Float32Array(D); let s = 0, any = 0; while (s < w.length) { let e = w.length, id; while (e > s) { id = W.get((s ? '##' : '') + w.slice(s, e)); if (id !== undefined) break; e--; } if (e <= s) return any ? o : null; for (let d = 0; d < D; d++) o[d] += vec[id * D + d]; any++; s = e; } return any ? o : null; }
  function phrase(p) { let v = memo.get(p); if (v !== undefined) return v; const o = new Float32Array(D); let any = 0; for (const w of p.split(/[^a-z]+/)) { if (w.length < 2 || STOP.has(w)) continue; const x = wordVec(w); if (x) { any = 1; for (let d = 0; d < D; d++) o[d] += x[d]; } } v = any ? unit(o) : null; memo.set(p, v); return v; }
  const above = i => { let s = ups.get(i); if (!s) { ups.set(i, s = new Set([i])); for (const u of K[i].up) for (const a of above(u)) s.add(a); } return s; };
  const senses = p => { p = p.trim(); let l = lemma(p.replace(/ /g, '_'), N); if (!l) { const w = p.split(' '); l = lemma(w[w.length - 1], N); } return l ? N.get(l) : []; };
  /** the nearest thing two words both are ("wheat", "barley": cereal), with how telling it is, 0 to 1 */
  function kind(a, b) { let best = 0, name = ''; const A = senses(a), B = senses(b); for (const x of A) for (const y of B) { const ay = above(y); for (const z of above(x)) if (ay.has(z) && K[z].ic > best) { best = K[z].ic; name = K[z].name; } } return { name, ic: best }; }
  const O = new Map(); for (const l of (t.o || '').split('\n')) { const p = l.split('|'); if (p[2]) O.set(p[0], [p[1].split(','), p[2].split(',')]); }
  /** opposites sit in the same sentences, so word numbers alone would call "dry" and "rainy" alike */
  const against = (A, B) => A.some(a => { const x = O.get(a); return x && B.some(b => { const y = O.get(b); return y && y[0].some(c => x[1].includes(c)); }); });
  return { phrase, kind, against, N, D };
}
function unit(o) { let s = 0; for (const v of o) s += v * v; s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; }
const sim = n => new Float32Array(n * n);
function cosine(bags, n) {   // bags: Map(term -> weight) an item; rare terms count for more; terms only one item has cannot match
  const df = new Map(); for (const b of bags) for (const t of b.keys()) df.set(t, (df.get(t) || 0) + 1);
  const post = new Map(), len = new Float64Array(n), S = sim(n), idf = t => Math.log((n + 1) / df.get(t));
  bags.forEach((b, i) => { for (const [t, w] of b) { const x = w * idf(t); len[i] += x * x; if (df.get(t) > 1) { let l = post.get(t); if (!l) post.set(t, l = []); l.push(i, x); } } });
  for (const l of post.values()) for (let a = 0; a < l.length; a += 2) for (let b = a + 2; b < l.length; b += 2) S[l[a] * n + l[b]] += l[a + 1] * l[b + 1];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) S[j * n + i] = S[i * n + j] = S[i * n + j] / (Math.sqrt(len[i] * len[j]) || 1);
  return { S, df, idf };
}
function ranks(S, n, has) {   // each pair's place among all pairs, 0 to 1; pairs tied for the very highest all get 1
  const v = [], P = sim(n); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!has || (has[i] && has[j])) v.push(S[i * n + j]); const s = Float32Array.from(v).sort();
  const top = s[s.length - 1], flat = top === s[0], at = x => { if (x === top && !flat) return 1; let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] < x) a = m + 1; else b = m; } return a / Math.max(1, s.length - 1); };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) P[i * n + j] = P[j * n + i] = !has || (has[i] && has[j]) ? Math.min(1, at(S[i * n + j])) : -1; return P;
}
const bagsOf = (l, n) => { const h = new Uint8Array(n); for (const [a, b] of l) h[a] = h[b] = 1; return h; };
function build(map, T, Sim, note) {
  let LK = null; const nodes = map.nodes, n = nodes.length, cols = map.cols || kinds(nodes), of = k => cols.filter(c => c[1] === k).map(c => c[0]), feat = of('feature'), text = of('text'), fact = of('fact'), t0 = {}, clock = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let t = clock(); const lap = k => { t0[k] = Math.round(clock() - t); t = clock(); note && note(k); };
  const part = new Map(); const own = nodes.map(x => new Set(x.label.toLowerCase().split(/[^a-z]+/)));
  // features: the same short thing in the same column; spellings that lfc-similar scores 90 or more count as one
  const seen = new Map(), show = new Map(), parts = nodes.map((x, i) => { const o = {}; for (const k of feat) o[k] = String(x.attrs[k] || '').split(/[;|]/).map(s => s.trim()).filter(Boolean).map(s => { const h = /^(.*\S)\s+(\d[\d.]*)%$/.exec(s); if (h) { s = h[1]; part.set(i + '\t' + k + '\t' + s.toLowerCase(), Math.min(1, +h[2] / 100)); } const lo = s.toLowerCase(); let m = seen.get(lo); if (!m) seen.set(lo, m = new Map()); m.set(s, (m.get(s) || 0) + 1); return lo; }); return o; });
  for (const [lo, m] of seen) show.set(lo, [...m].sort((a, b) => b[1] - a[1])[0][0]);   // written the way the map writes it most often
  const same = new Map(); for (const k of feat) { const c = new Map(); for (const p of parts) for (const v of p[k]) c.set(v, (c.get(v) || 0) + 1); const l = [...c.keys()].sort((a, b) => c.get(b) - c.get(a) || (a < b ? -1 : 1)); const to = new Map(l.map(v => [v, v])); for (const r of l.length > 1 && l.length <= 4000 ? Sim.near(l, { min: 90 }) : []) { const a = r.a, b = r.b, x = typeof a === 'number' ? l[a] : a, y = typeof b === 'number' ? l[b] : b; if (x === undefined || y === undefined) continue; const w = c.get(x) >= c.get(y) ? [y, x] : [x, y]; if (to.get(w[0]) === w[0]) to.set(w[0], to.get(w[1])); } same.set(k, to); }
  parts.forEach((p, i) => { for (const k of feat) p[k] = [...new Set(p[k].map(v => { const w = same.get(k).get(v), a = part.get(i + '\t' + k + '\t' + v); if (w !== v && a !== undefined) part.set(i + '\t' + k + '\t' + w, Math.max(a, part.get(i + '\t' + k + '\t' + w) || 0)); return w; }))]; });
  const shares = new Set(), tiny = nodes.map(() => new Set()), fb = parts.map((p, i) => { const m = new Map(); for (const k of feat) { const sh = p[k].map(v => part.get(i + '\t' + k + '\t' + v)), any = sh.some(x => x !== undefined); p[k].forEach((v, q) => m.set(k + '\t' + v, any && (sh[q] || 0) < .1 && tiny[i].add(k + '\t' + v) && 0 || any ? Math.sqrt(sh[q] === undefined ? .01 : Math.max(.001, sh[q])) : 1 / Math.sqrt(p[k].length * (1 + q * .5)))); } return m; });   // a share ("Muslim 99%") says how much each counts
    // lists name the main thing first
  { const c = {}; for (const q of part.keys()) { const k = q.split('\t'); (c[k[1]] = c[k[1]] || new Set()).add(k[0]); } for (const k in c) if (c[k].size > n / 2) shares.add(k); }   // a column that mostly comes with shares is compared by the shares
  const F = cosine(fb, n); lap('features');
  // nouns: things and names the text mentions
  const names = new Map(), nb = nodes.map((x, i) => { const m = new Map(); for (const k of text) { const s = String(x.attrs[k] || ''); for (const mt of s.matchAll(/[A-Za-z][A-Za-z'-]+/g)) { const w = mt[0], at = mt.index; const lo = w.toLowerCase().replace(/'s$/, ''); if (lo.length < 3 || STOP.has(lo) || own[i].has(lo)) continue; const big = /^[A-Z]/.test(w) && at > 0 && !/[.!?:;"]\s*$/.test(s.slice(Math.max(0, at - 3), at)), l = lemma(lo, T.N); if (!l && !big) continue; const key = l || lo; m.set(key, Math.min(2, (m.get(key) || 0) + 1)); if (big) names.set(key, w.replace(/'s$/, '')); } } return m; });
  { const low = new Set(); for (const x of nodes) for (const k of text) for (const w of String(x.attrs[k] || '').match(/\b[a-z][a-z'-]+/g) || []) low.add(w); for (const k of [...names.keys()]) if (low.has(k)) names.delete(k); }
  const Nn = cosine(nb, n); lap('nouns');
  // language: the wording itself, words and runs of two and three words. (lfc-similar on whole essays took 26 s here)
  const lb = nodes.map(x => { const m = new Map(); for (const k of text) { const w = String(x.attrs[k] || '').toLowerCase().match(/[a-z'-]+/g) || []; for (let q = 0; q < w.length; q++) { m.set(w[q], 1); if (q) m.set(w[q - 1] + ' ' + w[q], 1); if (q > 1) m.set(w[q - 2] + ' ' + w[q - 1] + ' ' + w[q], 1); } } return m; });
  const L = cosine(lb, n).S; lap('language');
  // concepts: what the short things and the nouns mean
  const cen = new Float32Array(T.D), cv = nodes.map((x, i) => { const o = new Float32Array(T.D); for (const [key, w] of fb[i]) { const v = T.phrase(key.split('\t')[1]); if (v) { const q = w * F.idf(key); for (let d = 0; d < T.D; d++) o[d] += v[d] * q; } } for (const [key, w] of nb[i]) { const v = T.phrase(key); if (v) { const q = .25 * Nn.idf(key); for (let d = 0; d < T.D; d++) o[d] += v[d] * q; } } return unit(o); });
  for (const v of cv) for (let d = 0; d < T.D; d++) cen[d] += v[d] / n; for (const v of cv) { for (let d = 0; d < T.D; d++) v[d] -= cen[d]; unit(v); }
  const C = sim(n); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { let s = 0; for (let d = 0; d < T.D; d++) s += cv[i][d] * cv[j][d]; C[i * n + j] = C[j * n + i] = s; } lap('concepts');
  // facts: how close two numbers are, measured by places in this map's own list
  // (a column of percentages that runs across most of 0 to 100 is measured by its real size: 16% and 80% are far apart even when nobody stands between them)
  const place = {}, X = sim(n), Xc = sim(n); for (const k of fact) { const l = nodes.map((x, i) => [x.attrs[k], i]).filter(p => p[0] !== undefined && p[0] !== '').map(p => [+p[0], p[1]]).sort((a, b) => a[0] - b[0]), p = place[k] = new Float32Array(n).fill(-1); if (/\(%\)/.test(k) && l.length > 1 && l[0][0] >= 0 && l[l.length - 1][0] <= 100 && l[l.length - 1][0] - l[0][0] >= 60) { for (const q of l) p[q[1]] = q[0] / 100; } else for (let i = 0; i < l.length;) { let j = i; while (j + 1 < l.length && l[j + 1][0] === l[i][0]) j++; for (let q = i; q <= j; q++) p[l[q][1]] = (i + j) / 2 / Math.max(1, l.length - 1); i = j + 1; } for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (p[i] >= 0 && p[j] >= 0) { const e = p[i] - p[j]; X[i * n + j] -= e * e; Xc[i * n + j]++; } }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) X[j * n + i] = X[i * n + j] = Xc[i * n + j] ? -Math.sqrt(-X[i * n + j] / Xc[i * n + j]) : -1; lap('facts');
  if (map.links) { const bags = nodes.map(() => new Map()); for (const [a, b] of map.links) if (a !== b) { bags[a].set(b, 1); bags[b].set(a, 1); } LK = cosine(bags, n); }   // no columns to compare: who is linked to the same others
  const P = map.links ? { links: tied({ P: { all: LK.S } }, LK.S, n, bagsOf(map.links, n), 1e-6) } : { concepts: ranks(C, n), language: ranks(L, n), nouns: ranks(Nn.S, n), features: ranks(F.S, n), facts: ranks(X, n) }, A = sim(n);
  const on = map.links ? ['links'] : LENS.filter(k => k === 'facts' ? fact.length : k === 'features' ? feat.length : k === 'concepts' ? feat.length + text.length : text.length); for (const k of on) for (let i = 0; i < A.length; i++) A[i] += P[k][i] / on.length; P.all = map.links ? P.links : ranks(A, n); if (map.links) A.set(P.links); lap('ranking');
  return { n, nodes, cols, feat, text, fact, parts, show, fb, tiny, shares, nb, names, F, Nn, place, P, raw: { all: A }, on, links: map.links || null, laps: t0, T };
}
/** groups for a single comparison: items whose whole rows of scores look alike (Ward's rule), which holds steadier there than joining the closest groups */
function rows(S, n, want) {
  const D = new Float64Array(n * n), size = new Int32Array(n).fill(1), tree = [], act = []; for (let i = 0; i < n; i++) { act.push(i); tree.push(i); for (let j = 0; j < i; j++) { let s = 0; for (let k = 0; k < n; k++) { const e = (k === i ? 1 : S[i * n + k]) - (k === j ? 1 : S[j * n + k]); s += e * e; } D[i * n + j] = D[j * n + i] = s; } }
  let cuts = null; const to = new Int32Array(n), at = new Float64Array(n), live = new Uint8Array(n).fill(1), look = i => { let b = Infinity, y = -1; for (let j = i + 1; j < n; j++) if (live[j] && D[i * n + j] < b) { b = D[i * n + j]; y = j; } to[i] = y; at[i] = b; }; for (let i = 0; i < n; i++) look(i);
  for (let left = n; left > 1;) { if (left <= want && !cuts) { cuts = []; for (let q = 0; q < n; q++) if (live[q]) cuts.push(tree[q]); } let b = Infinity, i = -1; for (let q = 0; q < n; q++) if (live[q] && to[q] >= 0 && at[q] < b) { b = at[q]; i = q; } const j = to[i];
    for (let k = 0; k < n; k++) if (live[k] && k !== i && k !== j) D[i * n + k] = D[k * n + i] = ((size[i] + size[k]) * D[i * n + k] + (size[j] + size[k]) * D[j * n + k] - size[k] * b) / (size[i] + size[j] + size[k]); size[i] += size[j]; tree[i] = [tree[i], tree[j]]; live[j] = 0; left--; look(i); act[0] = i;
    for (let q = 0; q < j; q++) if (live[q] && q !== i) { if (to[q] === i || to[q] === j) look(q); else if (q < i) { const v = D[q * n + i]; if (v < at[q] || v === at[q] && i < to[q]) { at[q] = v; to[q] = i; } } } }
  return finish(tree[act[0]], cuts || [tree[act[0]]], S, n);
}
function finish(root, cuts, S, n) {
  const flat = t => typeof t === 'number' ? [t] : flat(t[0]).concat(flat(t[1]));
  const turn = t => { if (typeof t === 'number') return [t]; const a = turn(t[0]), b = turn(t[1]), e = (x, y) => S[x * n + y], ra = a.slice().reverse(), rb = b.slice().reverse(), al = a[a.length - 1], o = [[e(al, b[0]), a, b], [e(al, rb[0]), a, rb], [e(a[0], b[0]), ra, b], [e(a[0], rb[0]), ra, rb]].sort((p, q) => q[0] - p[0])[0]; return o[1].concat(o[2]); };
  const order = turn(root), g = new Int32Array(n); cuts.forEach((c, k) => flat(c).forEach(i => { g[i] = k; }));
  const list = []; for (const i of order) { const l = list[list.length - 1]; if (l && l.k === g[i]) l.items.push(i); else list.push({ k: g[i], items: [i] }); } return { order, list };
}
/** groups and an order: join the closest groups first, then turn the branches so that neighbors are alike */
function groups(S, n, want, near, full) {
  const act = [], D = new Float64Array(n * n), size = new Int32Array(n).fill(1), tree = []; for (let i = 0; i < n; i++) { act.push(i); tree.push(i); for (let j = 0; j < n; j++) D[i * n + j] = S[i * n + j]; }
  const cuts = [], pen = .2736 / (full || n), to = new Int32Array(n), at = new Float64Array(n), live = new Uint8Array(n).fill(1), look = i => { let b = -9, y = -1; for (let j = i + 1; j < n; j++) if (live[j]) { const v = D[i * n + j] - pen * (size[i] + size[j]); if (v > b) { b = v; y = j; } } to[i] = y; at[i] = b; };   // each row keeps its best partner, so a join looks again at a few rows only
  for (let i = 0; i < n; i++) look(i);
  for (let left = n; left > 1;) { let b = -9, i = -1; for (let q = 0; q < n; q++) if (live[q] && to[q] >= 0 && at[q] > b) { b = at[q]; i = q; } const j = to[i]; if (left <= want && !cuts.length) for (let q = 0; q < n; q++) if (live[q]) cuts.push(tree[q]);
    for (let k = 0; k < n; k++) if (live[k] && k !== i && k !== j) D[i * n + k] = D[k * n + i] = (D[i * n + k] * size[i] + D[j * n + k] * size[j]) / (size[i] + size[j]); size[i] += size[j]; tree[i] = [tree[i], tree[j]]; live[j] = 0; left--; look(i); act[0] = i;
    for (let q = 0; q < j; q++) if (live[q] && q !== i) { if (to[q] === i || to[q] === j) look(q); else if (q < i) { const v = D[q * n + i] - pen * (size[q] + size[i]); if (v > at[q] || v === at[q] && i < to[q]) { at[q] = v; to[q] = i; } } } }
  return finish(tree[act[0]], cuts.length ? cuts : [tree[act[0]]], near || S, n);
}
/** places for a pick where many pairs tie: a tie takes its best place, two items that really share most of a column are never called unlike just because others share all of it, nothing in common is 0, and inside a tie the pair more alike overall goes a hair first */
function tied(M, S, n, has, none) {
  const v = [], P = sim(n), ok = (i, j) => has[i] && has[j]; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (ok(i, j)) v.push(S[i * n + j]); const s = Float32Array.from(v).sort(), at = x => { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] <= x) a = m + 1; else b = m; } return a / Math.max(1, s.length); };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const x = S[i * n + j]; P[i * n + j] = P[j * n + i] = !ok(i, j) ? -1 : x <= none ? 0 : Math.max(at(x), none > 0 && x > .75 ? .94 + .24 * (x - .75) : 0) * .9999 + 1e-4 * M.P.all[i * n + j]; } return P;
}
/** What the reader picked: how much each comparison counts, and which columns the features and the facts use. Columns are worked out once, so a change only adds them up again. */
function score(M, pick) {
  const n = M.n, c = M.byCol || (M.byCol = { feat: new Map(), fact: new Map() }), sum = [], w = pick.w || {}; let tot = 0;
  const featCol = k => { let r = c.feat.get(k); if (r) return r; const D = sim(n), len = new Float64Array(n), post = new Map(); M.fb.forEach((b, i) => { for (const [t, v] of b) if (t.startsWith(k + '\t')) { const x = v * (M.shares.has(k) ? 2.5 : M.F.idf(t)); len[i] += x * x; let l = post.get(t); if (!l) post.set(t, l = []); l.push(i, x); } }); for (const l of post.values()) for (let a = 0; a < l.length; a += 2) for (let b = a + 2; b < l.length; b += 2) { const p = l[a] < l[b] ? l[a] * n + l[b] : l[b] * n + l[a]; D[p] += l[a + 1] * l[b + 1]; } c.feat.set(k, r = { D, len }); return r; };
  const features = cols => { const S = sim(n), len = new Float64Array(n); for (const k of cols) { const r = featCol(k); for (let i = 0; i < S.length; i++) S[i] += r.D[i]; for (let i = 0; i < n; i++) len[i] += r.len[i]; } for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) S[i * n + j] = S[i * n + j] / (Math.sqrt(len[i] * len[j]) || 1); return tied(M, S, n, len, 1e-6); };   // equal scores: the pair more alike overall goes first
  const facts = cols => { const S = sim(n), has = new Uint8Array(n), pl = cols.map(k => M.place[k]); for (const p of pl) for (let i = 0; i < n; i++) if (p[i] >= 0) has[i] = 1; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { let s = 0, m = 0; for (const p of pl) if (p[i] >= 0 && p[j] >= 0) { const e = p[i] - p[j]; s += e * e; m++; } S[i * n + j] = (m ? -Math.sqrt(s / m) : -1); } return tied(M, S, n, has, -9); };
  for (const k of M.on) { const q = w[k] === undefined ? 1 : +w[k]; if (!(q > 0)) continue; const own = k === 'features' ? pick.feat : k === 'facts' ? pick.fact : null, all = k === 'features' ? M.feat : M.fact; if (own && !own.length) continue; sum.push([own && own.length < all.length ? (k === 'features' ? features(own) : facts(own)) : M.P[k], q, k === 'facts' ? own || all : null]); tot += q; }
  if (!sum.length) return null; if (sum.length === 1) return { P: sum[0][0], sum };
  const S = sim(n); for (let i = 0; i < S.length; i++) { let s = 0, t = 0; for (const [P, q] of sum) if (P[i] >= 0) { s += P[i] * q; t += q; } S[i] = t ? s / t : 0; } return { P: ranks(S, n), sum };
}
/** steady groups: group many times, each time leaving out some items and counting the comparisons differently, then group by how often two items land together */
function steady(r, n, want, times) {
  if (r.sum.length === 1) return rows(r.P, n, want);
  let z = 7; const rnd = () => { z = (z + 0x6d2b79f5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const C = sim(n), both = sim(n); times = times || (n <= 300 ? 24 : n <= 500 ? 16 : 10);
  for (let q = 0; q < times; q++) { const ids = []; for (let i = 0; i < n; i++) if (rnd() < .85) ids.push(i); const m = ids.length, B = sim(m), wt = r.sum.map(x => -Math.log(rnd() + 1e-9) * x[1]), s = wt.reduce((a, b) => a + b, 0); r.sum.forEach(([P], k) => { for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) B[a * m + b] += P[ids[a] * n + ids[b]] * wt[k] / s; });
    const g = new Int32Array(m); groups(B, m, want, null, n).list.forEach((x, k) => x.items.forEach(i => { g[i] = k; })); for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) { const p = ids[a] * n + ids[b]; both[p]++; if (g[a] === g[b]) C[p]++; } }
  for (let i = 0; i < C.length; i++) C[i] = (C[i] + .5 * r.P[i]) / (both[i] + .5); const g = groups(C, n, want, r.P), fam = new Int32Array(n); g.list.forEach((x, k) => x.items.forEach(i => { fam[i] = k; }));
  g.sure = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let j = 0; j < n; j++) if (j !== i && fam[j] === fam[i]) { s += C[i * n + j]; m++; } g.sure[i] = m ? s / m : 1; } return g;
}
/** do the groups hold? Two samples that share half their items are grouped apart: the share of pairs that land together in both. */
function firm(P, n, want, times, rnd) {
  const m = Math.min(n, 180), k = Math.floor(m * 2 / 3); let hit = 0, all = 0;
  for (let q = 0; q < times; q++) {
    const ids = shuffle(Array.from({ length: n }, (_, i) => i), rnd), [A, B] = [ids.slice(0, k), ids.slice(m - k, m)].map(l => { const S = sim(k), o = new Map(); for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) S[a * k + b] = P[l[a] * n + l[b]]; rows(S, k, want).list.forEach((x, c) => x.items.forEach(i => { o.set(l[i], c); })); return o; }), both = [...A.keys()].filter(i => B.has(i));
    for (let a = 0; a < both.length; a++) for (let b = 0; b < a; b++) { const s = A.get(both[a]) === A.get(both[b]), t = B.get(both[a]) === B.get(both[b]); if (s) all++; if (t) all++; if (s && t) hit += 2; }
  }
  return all ? hit / all : 1;
}
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
/** true when the families are no firmer than those of a table where nothing hangs together. Several comparisons: how often two of a family land together again (real tables .58 and more, with every column shuffled .51 at most). Numbers only: against this same table with each column shuffled. Links, fewer than three columns and other single comparisons are not judged. */
function weak(M, r, g, want) {
  const n = M.n; if (M.links || n < 60) return false; if (g.sure) { let s = 0; for (const v of g.sure) s += v; return s / n < .52; }
  const cols = r.sum[0][2]; if (!cols || cols.length < 3) return false; let z = 7, luck = 0; const rnd = () => { z = (z + 0x6d2b79f5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, m = Math.min(n, 180);
  /* first: do the columns move together at all? Then some pairs are close in all of them and others far in all of them, so the distances spread wider than after shuffling. */
  const far = pl => { const S = sim(m); for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) { let s = 0, c = 0; for (const p of pl) if (p[i] >= 0 && p[j] >= 0) { const e = p[i] - p[j]; s += e * e; c++; } S[i * m + j] = c ? -Math.sqrt(s / c) : -1; } return S; }, wide = S => { let a = 0, b = 0, c = 0; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) { const v = S[i * m + j] * S[i * m + j]; a += v; b += v * v; c++; } return b / c - a / c * a / c; };
  const some = shuffle(Array.from({ length: n }, (_, i) => i), rnd).slice(0, m), own = cols.map(k => some.map(i => M.place[k][i])), real = wide(far(own)), Ns = [];
  let beat = 0; for (let q = 0; q < 12; q++) { const S = far(own.map(p => shuffle(p.slice(), rnd))); if (wide(S) * 1.02 < real) beat++; if (q < 3) Ns.push(S); } if (beat > 10) return false;
  for (const S of Ns) luck += firm(ranks(S, m), m, want, 1, rnd) / 3;
  return firm(r.P, n, want, 3, rnd) < luck + .1;
}
/** the lines of the network: each item's few strongest matches that are alike enough */
function lines(P, n, per, min, keep) {
  const got = new Map(); for (let i = 0; i < n; i++) { if (keep && !keep[i]) continue; const l = []; for (let j = 0; j < n; j++) { const v = P[i * n + j]; if (j === i || v < min || keep && !keep[j]) continue; let q = l.length; while (q && l[q - 1][0] < v) q--; if (q < per) { l.splice(q, 0, [v, j]); if (l.length > per) l.pop(); } } for (const [v, j] of l) got.set(Math.min(i, j) * n + Math.max(i, j), v); }
  return [...got].map(([k, v]) => [Math.floor(k / n), k % n, v]);
}
/** the item that stands for a group: among the most typical half, the one with the most links */
function typical(M, items, deg, P) { const n = M.n, Q = P || M.raw.all, t = items.map(i => { let s = 0; for (const j of items) if (j !== i) s += Q[i * n + j]; return [s, i]; }).sort((a, b) => b[0] - a[0]).slice(0, Math.max(1, Math.ceil(items.length / 2))); return t.sort((a, b) => deg[b[1]] - deg[a[1]])[0][1]; }
/** what most of a group shares and few others have */
function traits(M, items, cols) {   // cols: only these columns, when the reader picked some
  const inn = new Set(items), n = M.n, out = [], c = new Map(), all = new Map(); M.fb.forEach((b, i) => { for (const k of b.keys()) { if (M.tiny[i].has(k) || cols && !cols.includes(k.split('\t')[0])) continue; all.set(k, (all.get(k) || 0) + 1); if (inn.has(i)) c.set(k, (c.get(k) || 0) + 1); } });
  for (const [k, v] of c) { const a = v / items.length, b = (all.get(k) - v) / Math.max(1, n - items.length); if (a >= (cols ? .15 : .55)) out.push({ kind: 'feature', col: k.split('\t')[0], value: M.show.get(k.split('\t')[1]), in: a, out: b, lift: a - b }); }
  for (const k of M.fact) { if (cols && !cols.includes(k)) continue; let s = 0, m = 0; for (const i of items) if (M.place[k][i] >= 0) { s += M.place[k][i]; m++; } if (cols && cols.length < 3) { const l = items.map(i => M.nodes[i].attrs[k]).filter(v => v !== undefined && v !== '').map(Number).sort((a, b) => a - b); if (l.length) out.push({ kind: 'range', col: k, lo: l[Math.floor((l.length - 1) * .1)], hi: l[Math.ceil((l.length - 1) * .9)], lift: 2 }); continue; } if (m) { const e = s / m - .5; out.push({ kind: 'fact', col: k, high: e > 0, lift: Math.abs(e) * 1.25 }); } }
  return out.sort((a, b) => b.lift - a.lift);
}
/** why two items are alike: shared things first, then near meanings, then close numbers */
function why(M, i, j) {
  if (M.links) { const of = q => new Set(M.links.filter(l => l[0] === q || l[1] === q).map(l => l[0] === q ? l[1] : l[0])), a = of(i), b = of(j); return { shared: [...a].filter(q => b.has(q)).map(q => ({ col: '', value: M.nodes[q].label })), near: [], nouns: [], close: [], apart: [] }; }
  const T = M.T, sh = [], a = M.fb[i], b = M.fb[j]; for (const k of a.keys()) if (b.has(k) && !M.tiny[i].has(k) && !M.tiny[j].has(k)) sh.push({ col: k.split('\t')[0], value: M.show.get(k.split('\t')[1]), w: M.F.idf(k) * a.get(k) * b.get(k), have: M.F.df.get(k) });
  sh.sort((x, y) => y.w - x.w); const near = []; for (const k of M.feat) for (const x of M.parts[i][k]) if (!M.parts[j][k].includes(x)) for (const y of M.parts[j][k]) if (!M.parts[i][k].includes(y)) { const wx = x.split(/[^a-z]+/).filter(q => q.length > 1 && !STOP.has(q)), wy = y.split(/[^a-z]+/).filter(q => q.length > 1 && !STOP.has(q)), rx = wx.filter(q => !wy.includes(q)), ry = wy.filter(q => !wx.includes(q)); if (rx.length < wx.length && (!rx.length || !ry.length)) { near.push({ col: k, a: M.show.get(x), b: M.show.get(y), kind: '', s: .8 }); continue; } if (T.against(rx, ry)) continue; const vx = T.phrase(rx.join(' ')), vy = T.phrase(ry.join(' ')); if (!vx || !vy) continue; let s = 0; for (let d = 0; d < vx.length; d++) s += vx[d] * vy[d]; const q = rx.length < wx.length ? { name: '', ic: 0 } : T.kind(x, y); if (s > .55 && q.ic > .5 || s > .66) near.push({ col: k, a: M.show.get(x), b: M.show.get(y), kind: q.ic > .45 ? q.name : '', s: s + q.ic }); }
  near.sort((x, y) => y.s - x.s); const ua = new Set(), nr = near.filter(x => !ua.has(x.a) && !ua.has(x.b) && ua.add(x.a) && ua.add(x.b));
  const nn = []; for (const [k, w] of M.nb[i]) if (M.nb[j].has(k) && M.Nn.df.get(k) <= M.n * .3) nn.push({ word: M.names.get(k) || k, name: M.names.has(k), w: M.Nn.idf(k) * (M.names.has(k) ? 1.3 : 1) }); nn.sort((x, y) => y.w - x.w);
  const f = M.fact.map(k => ({ col: k, a: M.nodes[i].attrs[k], b: M.nodes[j].attrs[k], gap: Math.abs(M.place[k][i] - M.place[k][j]), far: Math.abs((M.place[k][i] + M.place[k][j]) / 2 - .5) })).filter(x => x.a !== undefined && x.b !== undefined), close = f.filter(x => x.gap < Math.max(.12, 1.01 / Math.max(1, M.n - 1)) && Math.abs(x.a - x.b) <= .2 * Math.max(Math.abs(x.a), Math.abs(x.b))).sort((x, y) => (y.far - y.gap) - (x.far - x.gap)), apart = f.slice().sort((x, y) => y.gap - x.gap);
  return { shared: sh, near: nr, nouns: nn, close, apart };
}
const api = { LENS, tables, build, groups, score, steady, weak, lines, typical, traits, why, kinds }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else G.NFMAlike = api;
})(typeof self !== 'undefined' ? self : this);
