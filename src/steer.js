/*!
 * Netflow Map steered links: each link of a flat Network map gets its own gentle bend, chosen so links cross less, stay off items they don't join,
 * don't lie on top of each other and leave room for arrowheads. Follows published advice for hand-made flow maps (see docs/CREDITS.md); the search is our own.
 * plan() works out the bends (in the engine's worker, same answer every time for the same picture); shape() bends the links of a finished scene.
 * Copyright (c) 2026 LFC Foundry. MIT License.
 */
var NFMSteer = (function () {
  'use strict';
  var LIMIT = 300, SEG = 12, NP = SEG + 1, HEAD = 9;
  var DEFAULTS = { on: false, max: 0.44, gap: 3, pair: 20, cross: 50, head: 2 }, RANGE = { max: [0.05, 0.6], gap: [0, 30], pair: [0, 60], cross: [0, 100], head: [0, 20] };
  /** Settings read from a file or storage, kept inside their ranges. */
  function clean(v) {
    var o = {}; v = v && typeof v === 'object' ? v : {};
    o.on = v.on === true;
    Object.keys(RANGE).forEach(function (k) { var x = v[k]; o[k] = typeof x === 'number' && isFinite(x) ? Math.min(RANGE[k][1], Math.max(RANGE[k][0], x)) : DEFAULTS[k]; });
    return o;
  }
  /** One name per link, the same for the same data whatever order the picture was built in: from, to, and a number when a pair has several links. */
  function keys(edges) {
    var seen = new Map();
    return edges.map(function (e) { var k = e.from + '\u0001' + e.to, n = seen.get(k) || 0; seen.set(k, n + 1); return n ? k + '\u0001' + n : k; });
  }
  /** The stretch of a bent link between its two items: [t0, t1] on the curve from center to center, or null when the items are too close to draw one. */
  function span(ax, ay, bx, by, cx, cy, ra, rb) {
    var at = function (t, X, Y) { var u = 1 - t, x = u * u * ax + 2 * u * t * cx + t * t * bx - X, y = u * u * ay + 2 * u * t * cy + t * t * by - Y; return Math.sqrt(x * x + y * y); };
    if (at(0.5, ax, ay) <= ra || at(0.5, bx, by) <= rb) return null;
    var lo = 0, hi = 0.5, m, i, t0, t1;
    for (i = 0; i < 16; i++) { m = (lo + hi) / 2; if (at(m, ax, ay) < ra) lo = m; else hi = m; } t0 = hi;
    lo = 0.5; hi = 1; for (i = 0; i < 16; i++) { m = (lo + hi) / 2; if (at(m, bx, by) < rb) hi = m; else lo = m; } t1 = lo;
    return t1 - t0 > 0.02 ? [t0, t1] : null;
  }

  /** In: {X, Y, R (items), A, B (the two items of each link, by place), W (widths), head: room an arrowhead takes, o: settings}. Out: {h, before, after}, h = bend of each link as a share of its length, before and after = {cross: crossings, covered: pairs of links where one lies on the other for more than half its length, through: links running over an item they don't join}. */
  function plan(d) {
    var X = d.X, Y = d.Y, R = d.R, A = d.A, B = d.B, W = d.W, N = X.length, M = A.length, o = clean(d.o), headLen = d.head === undefined ? HEAD : d.head;
    var step = M <= 150 ? 0.045 : M <= 250 ? 0.06 : 0.08, half = Math.max(1, Math.floor(o.max / step + 1e-9)), K = 2 * half + 1, LAST = K, KT = K + 1, big = 300, i, j, k;   /* the last place holds a trial bend of the fine pass */
    var P = new Float64Array(M * KT * NP * 2), BX = new Float64Array(M * KT * 4), SOLO = new Float64Array(M * KT), HV = new Float64Array(M * KT), LEN = new Float64Array(M), OK = new Uint8Array(M);
    var crossW = o.cross / 30, maxW = 0; for (i = 0; i < M; i++) if (W[i] > maxW) maxW = W[i];
    /* a bent link as 12 short straight pieces, its box, and what it costs by itself: passing too near items it doesn't join, and bending */
    function lay(i, k, h) {
      var a = A[i], b = B[i], ax = X[a], ay = Y[a], bx = X[b], by = Y[b], dx = bx - ax, dy = by - ay, cx = (ax + bx) / 2 - dy * h, cy = (ay + by) / 2 + dx * h, s = span(ax, ay, bx, by, cx, cy, R[a], R[b] + headLen);
      var q = (i * KT + k) * NP * 2, z = (i * KT + k) * 4, t0 = s ? s[0] : 0.3, t1 = s ? s[1] : 0.7, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, p, t, u, x, y;
      for (p = 0; p < NP; p++) { t = t0 + (t1 - t0) * p / SEG; u = 1 - t; x = u * u * ax + 2 * u * t * cx + t * t * bx; y = u * u * ay + 2 * u * t * cy + t * t * by; P[q + 2 * p] = x; P[q + 2 * p + 1] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      BX[z] = x0; BX[z + 1] = y0; BX[z + 2] = x1; BX[z + 3] = y1; HV[i * KT + k] = h;
      SOLO[i * KT + k] = 500 * h * h * Math.max(0.5, LEN[i] / 400) + near(i, k, o.gap, false);
    }
    function near(i, k, gap, count) {
      var q = (i * KT + k) * NP * 2, z = (i * KT + k) * 4, a = A[i], b = B[i], c = 0, n, r, p, x, y, px, py, vx, vy, t, e, best;
      for (n = 0; n < N; n++) {
        if (n === a || n === b) continue; r = R[n] + W[i] / 2 + gap; x = X[n]; y = Y[n];
        if (x < BX[z] - r || x > BX[z + 2] + r || y < BX[z + 1] - r || y > BX[z + 3] + r) continue;
        best = Infinity;
        for (p = 0; p < SEG; p++) { px = P[q + 2 * p]; py = P[q + 2 * p + 1]; vx = P[q + 2 * p + 2] - px; vy = P[q + 2 * p + 3] - py; t = ((x - px) * vx + (y - py) * vy) / (vx * vx + vy * vy || 1); t = t < 0 ? 0 : t > 1 ? 1 : t; e = (px + vx * t - x) * (px + vx * t - x) + (py + vy * t - y) * (py + vy * t - y); if (e < best) best = e; }
        best = r - Math.sqrt(best); if (best > 0) c += count ? 1 : best > gap ? big + 15 * (best - gap) + 120 : 120 * best / gap;   /* running over an item costs far more than coming closer than the gap */
      }
      return c;
    }
    var hitI = new Uint8Array(SEG), hitJ = new Uint8Array(SEG), CR = 0, LIE = 0;
    /* what two links cost together: crossings (more when they meet at a narrow angle), the share of one that lies on the other, and crowding where they share an item */
    function pair(i, a, j, b) {
      var q = (i * KT + a) * NP * 2, r = (j * KT + b) * NP * 2, z = (i * KT + a) * 4, y = (j * KT + b) * 4, g = (W[i] + W[j]) / 2 + 2.5, c = 0, n = 0, s, t;
      CR = 0; LIE = 0;
      var share = A[i] === A[j] || A[i] === B[j] || B[i] === A[j] || B[i] === B[j], flat = share && Math.abs(HV[i * KT + a]) < 1e-9 && Math.abs(HV[j * KT + b]) < 1e-9;   /* two straight links that share an item can only lie on each other, never cross */
      if (BX[z] - g <= BX[y + 2] && BX[y] - g <= BX[z + 2] && BX[z + 1] - g <= BX[y + 3] && BX[y + 1] - g <= BX[z + 3]) {
        var bx0 = BX[y] - g, by0 = BX[y + 1] - g, bx1 = BX[y + 2] + g, by1 = BX[y + 3] + g, near2 = false, g2 = g * g;
        for (s = 0; s < SEG; s++) {
          var ax = P[q + 2 * s], ay = P[q + 2 * s + 1], ex = P[q + 2 * s + 2], ey = P[q + 2 * s + 3], x0 = ax < ex ? ax : ex, x1 = ax < ex ? ex : ax, y0 = ay < ey ? ay : ey, y1 = ay < ey ? ey : ay;
          if (x1 < bx0 || x0 > bx1 || y1 < by0 || y0 > by1) continue;
          for (t = 0; t < SEG; t++) {
            var cx = P[r + 2 * t], cy = P[r + 2 * t + 1], fx = P[r + 2 * t + 2], fy = P[r + 2 * t + 3];
            if ((cx < fx ? cx : fx) - g > x1 || (cx < fx ? fx : cx) + g < x0 || (cy < fy ? cy : fy) - g > y1 || (cy < fy ? fy : cy) + g < y0) continue;
            var ux = ex - ax, uy = ey - ay, vx = fx - cx, vy = fy - cy, d1 = ux * (cy - ay) - uy * (cx - ax), d2 = ux * (fy - ay) - uy * (fx - ax), d3 = vx * (ay - cy) - vy * (ax - cx), d4 = vx * (ey - cy) - vy * (ex - cx);
            if (!flat && (d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0)) { CR++; var cs = Math.abs(ux * vx + uy * vy) / Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy) || 1), an = Math.acos(cs > 1 ? 1 : cs) * 57.29578; c += crossW * (60 + (an < 50 ? 50 - an : 0)); }
            if (!hitI[s] && dist2((ax + ex) / 2, (ay + ey) / 2, cx, cy, vx, vy) < g2) { hitI[s] = 1; near2 = true; }
            if (!hitJ[t] && dist2((cx + fx) / 2, (cy + fy) / 2, ax, ay, ux, uy) < g2) { hitJ[t] = 1; near2 = true; }
          }
        }
        if (near2) { var ni = 0, nj = 0; for (s = 0; s < SEG; s++) { ni += hitI[s]; nj += hitJ[s]; hitI[s] = 0; hitJ[s] = 0; } LIE = Math.max(ni, nj) / SEG; c += 150 * LIE; }
      }
      var same = A[i] === B[j] && B[i] === A[j];
      if (share) {
        if (o.head > 0) {
          if (A[i] === B[j]) c += room(q, r + 2 * SEG, W[i] / 2 + wide(j));
          if (B[i] === A[j]) c += room(q + 2 * SEG, r, wide(i) + W[j] / 2);
          if (B[i] === B[j]) c += room(q + 2 * SEG, r + 2 * SEG, wide(i) + wide(j));
        }
        if (same && o.pair > 0) { n = W[i] / 2 + W[j] / 2 + o.pair; s = q + SEG; t = r + SEG; var gx = P[s] - P[t], gy = P[s + 1] - P[t + 1], e = Math.sqrt(gx * gx + gy * gy); if (e < n) c += 200 * (1 - e / n); }
      }
      return c;
    }
    function dist2(x, y, px, py, vx, vy) { var t = ((x - px) * vx + (y - py) * vy) / (vx * vx + vy * vy || 1); t = t < 0 ? 0 : t > 1 ? 1 : t; px += vx * t - x; py += vy * t - y; return px * px + py * py; }
    function wide(i) { return Math.max(4.2, W[i] * 1.3); }   /* half an arrowhead, as the scene draws it */
    function room(p, r, need) { need += o.head; var x = P[p] - P[r], y = P[p + 1] - P[r + 1], e = Math.sqrt(x * x + y * y); return e < need ? 180 * (1 - e / need) : 0; }

    for (i = 0; i < M; i++) {
      var dx = X[B[i]] - X[A[i]], dy = Y[B[i]] - Y[A[i]]; LEN[i] = Math.sqrt(dx * dx + dy * dy);
      OK[i] = LEN[i] > R[A[i]] + R[B[i]] + headLen + 6 ? 1 : 0;   /* items that almost touch keep their short straight link */
      if (OK[i]) for (k = 0; k < K; k++) lay(i, k, (k - half) * Math.min(step, o.max)); else lay(i, half, 0);
    }
    function total(s) { var c = 0, x = 0, y = 0, a, b; for (a = 0; a < M; a++) { c += SOLO[a * KT + s[a]]; for (b = 0; b < a; b++) { c += pair(a, s[a], b, s[b]); x += CR; if (LIE > 0.5) y++; } } return { cost: c, cross: x, covered: y }; }
    function through(s) { var n = 0; for (var a = 0; a < M; a++) if (near(a, s[a], 0, true)) n++; return n; }
    /* cost of one choice for link i against where every other link is now; stops early once it can no longer win */
    function costOf(i, k, s, stop) { var c = SOLO[i * KT + k]; for (var j = 0; j < M && c < stop; j++) if (j !== i) c += pair(i, k, j, s[j]); return c; }
    var seed = 7, rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    var byLen = Array.from({ length: M }, function (_, q) { return q; }).filter(function (q) { return OK[q]; }).sort(function (p, q) { return LEN[q] - LEN[p] || p - q; }), ord = [];
    for (i = 0; i < M; i++) { var l = Array.from({ length: K }, function (_, q) { return q; }); l.sort(function (p, q) { return SOLO[i * KT + p] - SOLO[i * KT + q] || Math.abs(p - half) - Math.abs(q - half) || p - q; }); ord.push(l); }
    function settle(s, rounds) {
      for (var r = 0; r < rounds; r++) {
        var moved = 0;
        for (var x = 0; x < byLen.length; x++) {
          var i = byLen[x], best = s[i], bc = costOf(i, best, s, Infinity), l = ord[i];
          for (var y = 0; y < K && bc > 0; y++) { var k = l[y]; if (SOLO[i * KT + k] >= bc) break; if (k === s[i]) continue; var c = costOf(i, k, s, bc - 1e-9); if (c < bc - 1e-9) { bc = c; best = k; } }
          if (best !== s[i]) { s[i] = best; moved++; }
        }
        if (!moved) break;
      }
      return s;
    }
    var straight = new Int32Array(M).fill(half), b0 = total(straight), before = { cross: b0.cross, covered: b0.covered, through: through(straight) }, bestS = null, bestT = Infinity, starts = M <= 60 ? 8 : M <= 120 ? 4 : 1;
    for (var st = 0; st < starts; st++) {
      var s = new Int32Array(M).fill(half); if (st) for (i = 0; i < M; i++) if (OK[i]) s[i] = Math.max(0, Math.min(K - 1, half + Math.round((rnd() * 1.2 - 0.6) / step)));
      settle(s, M > 250 ? 3 : 12); var tt = total(s).cost; if (tt < bestT) { bestT = tt; bestS = s; }
    }
    /* fine pass: bends between the steps */
    for (var f = 0; f < 2 && M; f++) for (k = 0; k < byLen.length; k++) {
      i = byLen[k]; var h0 = HV[i * KT + bestS[i]], c0 = costOf(i, bestS[i], bestS, Infinity), bh = h0; if (!(c0 > 0)) continue;
      for (j = -2; j <= 2; j++) { if (!j) continue; var h1 = h0 + j * step / (f ? 9 : 3); if (Math.abs(h1) > o.max + 1e-9) continue; lay(i, LAST, h1); var c1 = costOf(i, LAST, bestS, c0 - 1e-9); if (c1 < c0 - 1e-9) { c0 = c1; bh = h1; } }
      if (bh !== h0) { lay(i, bestS[i], bh); }
    }
    var fin = bestS || straight, af = total(fin), h = new Float32Array(M); for (i = 0; i < M; i++) h[i] = OK[i] ? HV[i * KT + fin[i]] : 0;
    return { h: h, before: before, after: { cross: af.cross, covered: af.covered, through: through(fin) } };
  }

  /** Bends the links of a finished flat Network scene: st = {b: {link name: bend}, skip: {item id: 1}} (links of skipped items stay as they are). Ends, arrowheads, link names and the picture's edges follow. */
  function shape(S, L, st) {
    if (!st || !st.b || !L || L.view !== 'network' || L.is3d || !L.edges || L.edges.length > LIMIT) return S;
    var ks = keys(L.edges), at = new Map(), x0 = S.x0, y0 = S.y0, x1 = S.x0 + S.w, y1 = S.y0 + S.h, grew = false, moved = new Map(), pad = 12;
    S.nodes.forEach(function (n) { at.set(n.key, n); });
    S.curves.forEach(function (c) {
      var h = st.b[ks[c.edge]], a = at.get(c.from), b = at.get(c.to); if (!h || !a || !b || (st.skip && (st.skip[c.from] || st.skip[c.to]))) return;
      var ra = a.w / 2, rb = b.w / 2, ax = a.x + ra, ay = a.y + ra, bx = b.x + rb, by = b.y + rb, cx = (ax + bx) / 2 - (by - ay) * h, cy = (ay + by) / 2 + (bx - ax) * h, s = span(ax, ay, bx, by, cx, cy, ra, rb + HEAD); if (!s) return;
      var at2 = function (t) { var u = 1 - t; return [u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by]; }, p = at2(s[0]), q = at2(s[1]), t0 = s[0], t1 = s[1];
      /* the middle handle of the cut piece, then the same curve written with two handles */
      var mx = (1 - t0) * (1 - t1) * ax + ((1 - t0) * t1 + t0 * (1 - t1)) * cx + t0 * t1 * bx, my = (1 - t0) * (1 - t1) * ay + ((1 - t0) * t1 + t0 * (1 - t1)) * cy + t0 * t1 * by;
      var O = c.P, ox = (O[0] + O[6]) / 2, oy = (O[1] + O[7]) / 2;
      c.P = [p[0], p[1], p[0] + (mx - p[0]) * 2 / 3, p[1] + (my - p[1]) * 2 / 3, q[0] + (mx - q[0]) * 2 / 3, q[1] + (my - q[1]) * 2 / 3, q[0], q[1]]; c.line = false; c.bb = undefined;
      if (c.arrow) { var vx = q[0] - bx, vy = q[1] - by, d = Math.sqrt(vx * vx + vy * vy) || 1; c.tip = [bx + vx / d * rb, by + vy / d * rb]; }
      var m = [(p[0] + 2 * mx + q[0]) / 4, (p[1] + 2 * my + q[1]) / 4]; moved.set(c.edge, [m[0] - ox, m[1] - oy]);
      if (m[0] - pad < x0) { x0 = m[0] - pad; grew = true; } if (m[0] + pad > x1) { x1 = m[0] + pad; grew = true; } if (m[1] - pad < y0) { y0 = m[1] - pad; grew = true; } if (m[1] + pad > y1) { y1 = m[1] + pad; grew = true; }
    });
    if (moved.size) S.labels.forEach(function (l) { var d = l.edge !== undefined ? moved.get(l.edge) : undefined; if (d) { l.x += d[0]; l.y += d[1]; } });
    if (grew) { S.x0 = x0; S.y0 = y0; S.w = x1 - x0; S.h = y1 - y0; S.gridStale = true; }
    S.steered = moved.size;
    return S;
  }
  return { plan: plan, shape: shape, keys: keys, clean: clean, LIMIT: LIMIT, DEFAULTS: DEFAULTS };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NFMSteer;
