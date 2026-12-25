/*!
 * Netflow Map, the Alike tab's background worker: compares every pair once, then answers each new choice. Copyright (c) 2026 LFC Foundry. MIT License.
 */
(function () { 'use strict';
let M, last = 0, want = 8, deg = null;
const fam = (r, only) => { const g = NFMAlike.steady(r, M.n, want); return { weak: NFMAlike.weak(M, r, g, want), order: g.order, list: g.list.map(x => ({ items: x.items, star: NFMAlike.typical(M, x.items, deg, r.P), traits: M.links ? [] : NFMAlike.traits(M, x.items, only).slice(0, 8) })) }; };
onmessage = function (e) {
  const d = e.data;
  try {
    if (d.map) {
      const t = performance.now(), T = NFMAlike.tables(d.tab, new Int8Array(d.vec)); want = d.want; deg = d.deg; M = NFMAlike.build(d.map, T, LfcSimilar);
      const P = { all: M.P.all }; for (const k of M.on) P[k] = M.P[k];
      postMessage({ n: M.n, on: M.on, feat: M.feat, fact: M.fact, parts: M.parts, P, key: d.key, first: fam({ P: M.P.all, sum: M.on.map(k => [M.P[k], 1, k === 'facts' ? M.fact : null]) }), laps: M.laps, ms: performance.now() - t });
    } else if (d.go) {
      last = d.go; const r = NFMAlike.score(M, d.pick); postMessage({ P: r.P, go: d.go, t: d.t, key: d.key });
      setTimeout(function () { if (last === d.go) postMessage(Object.assign(fam(r, d.only), { go: d.go, key: d.key })); }, 90);   /* families wait until the slider rests */
    } else postMessage({ why: NFMAlike.why(M, d.i, d.j), i: d.i, j: d.j, key: d.key });
  } catch (err) { postMessage({ bad: String(err && err.stack || err), key: d.key }); }
};
})();
