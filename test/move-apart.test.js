/* Copyright (c) 2026 LFC Foundry. MIT License. "Move apart" (src/app/32-interact.js) looks only at the items near each picked one; the places must be exactly the ones that comparing with every item gives. */
'use strict';
const fs = require('fs'), path = require('path'); let bad = 0;
const t = (name, fn) => { const t0 = Date.now(); try { const r = fn(); console.log('ok   ' + name + ' (' + (Date.now() - t0) + ' ms)' + (r ? ' ' + r : '')); } catch (e) { bad++; console.log('FAIL ' + name + ': ' + e.message); } };
const src = fs.readFileSync(path.join(__dirname, '..', 'src/app/32-interact.js'), 'utf8'), from = src.indexOf('function pushApart('), pushApart = Function(src.slice(from, src.indexOf('\n}\n', from) + 3) + ';return pushApart;')();
/* the plain way: every picked item against every item (what the app did up to 2026.12.31.1446) */
const plain = (X, Y, R, pick) => {
  const sel = new Set(pick);
  for (let it = 0; it < 40; it++) {
    let moved = false;
    for (const a of pick) for (let b = 0; b < X.length; b++) {
      if (a === b) continue; const dx = X[a] - X[b], dy = Y[a] - Y[b], d = Math.hypot(dx, dy) || 0.01, need = (R[a] + R[b]) * 1.15 + 10;
      if (d < need) { const push = (need - d) * (sel.has(b) ? 0.5 : 1); X[a] += dx / d * push; Y[a] += dy / d * push; moved = true; }
    }
    if (!moved) return it + 1;
  }
  return 40;
};
const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
t('the same places as comparing with every item, to the last digit', () => {
  let cases = 0, movedItems = 0, early = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const r = rng(seed * 7919), n = 1 + Math.floor(r() * 260), wide = [60, 400, 2500, 20000][seed % 4], X = [], Y = [], R = [];
    for (let i = 0; i < n; i++) {
      const copy = i && r() < 0.1;   /* some items sit exactly on another one */
      X.push(copy ? X[i - 1] : (r() - 0.3) * wide); Y.push(copy ? Y[i - 1] : (r() - 0.6) * wide);
      R.push(seed % 3 === 0 ? 6 : seed % 3 === 1 ? 2 + r() * 20 : r() < 0.03 ? 300 * r() : 1 + 4 * r());   /* all alike, mixed, or a few huge ones */
    }
    const pick = []; for (let i = 0; i < n; i++) if (r() < [0.1, 0.5, 1][seed % 3]) pick.push(i);
    for (let i = pick.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
    const X1 = X.slice(), Y1 = Y.slice(), X2 = X.slice(), Y2 = Y.slice(); if (plain(X1, Y1, R, pick) < 40) early++; pushApart(X2, Y2, R, pick);
    for (let i = 0; i < n; i++) { if (X1[i] !== X2[i] || Y1[i] !== Y2[i]) throw new Error('case ' + seed + ', item ' + i + ': ' + [X1[i], Y1[i]] + ' vs ' + [X2[i], Y2[i]]); if (X1[i] !== X[i]) movedItems++; }
    cases++;
  }
  return cases + ' maps, ' + movedItems + ' items moved, ' + early + ' maps finished early';
});
t('a pile of items on one spot is not slower than comparing with every item', () => {
  const X = [], Y = [], R = [], pick = []; for (let i = 0; i < 2000; i++) { const pile = i < 400; X.push(pile ? 5 : i * 40); Y.push(pile ? 5 : (i % 40) * 60); R.push(6); if (pile) pick.push(i); }
  const X1 = X.slice(), Y1 = Y.slice(), t0 = process.hrtime.bigint(); plain(X1, Y1, R, pick); const t1 = process.hrtime.bigint(); pushApart(X, Y, R, pick); const t2 = process.hrtime.bigint();
  for (let i = 0; i < 2000; i++) if (X[i] !== X1[i] || Y[i] !== Y1[i]) throw new Error('item ' + i); if (t2 - t1 > (t1 - t0) * 2n) throw new Error('slower');
});
t('places very far out, or not a number, neither differ nor hang', () => {
  const r = rng(11), X = [], Y = []; for (let i = 0; i < 300; i++) { X.push(1e12 + r() * 300); Y.push(-1e12 + r() * 300); } const R = X.map(() => 6), pick = X.map((x, i) => i), X1 = X.slice(), Y1 = Y.slice(); plain(X1, Y1, R, pick); pushApart(X, Y, R, pick);
  for (let i = 0; i < 300; i++) if (X[i] !== X1[i] || Y[i] !== Y1[i]) throw new Error('item ' + i);
  pushApart([0, Infinity, NaN, 5], [0, 3, 4, 5], [6, 6, 6, 6], [0, 1, 2, 3]);
});
t('nothing picked, or an empty map, changes nothing', () => { const X = [1, 2], Y = [1, 2]; pushApart(X, Y, [5, 5], []); pushApart([], [], [], []); if (X[0] !== 1 || Y[1] !== 2) throw new Error('moved'); });
process.exit(bad ? 1 : 0);
