/*!
 * Netflow Map app, part 5b: Line up. Every item is a dot placed by a number, stacked where many share a place, so the shape of the whole group shows at once.
 * When the numbers come year by year, the dots slide from year to year, and all the years can be shown together as rows that turn in 3D, with a line through each group's average. Copyright (c) 2026 LFC Foundry. MIT License.
 */
function LineUp(o) {
  /* o: { n, name(i), tint(i), hue(k), on(i) (meets the conditions), groups() [[name, tint]], word } */
  var D = null, t = 0, goT = null, all = 0, wantAll = false, yaw = 0, tilt = .8, home = false, play = false, waitT = 0, last = 0, fitKey = '', G = null, marks = [], names = NamePlates(), FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', middleNow = 0;
  var ease = function (u) { return u * u * (3 - 2 * u); }, clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); }, mix = function (a, b, u) { return a + (b - a) * u; };
  /** d: { layers: [{ name, v: Float64Array (NaN for none) }], lo, hi, percent, say(v), title } */
  function data(d) { var was = D && D.layers.length; D = d; fitKey = ''; if (was !== d.layers.length) { t = 0; goT = null; all = 0; wantAll = false; } t = Math.min(t, d.layers.length - 1); names.clear(); }
  function redo() { fitKey = ''; }
  function meanOf(k, l) { var s = 0, c = 0, v = D.layers[l].v; for (var i = 0; i < o.n; i++) if (o.tint(i) === k && v[i] === v[i] && o.on(i)) { s += v[i]; c++; } return c ? [s / c, c] : null; }
  /* where every dot stands in every year: a column by value, a place in the stack by group and value */
  function fit(w, h, phone) {
    var k = w + '|' + h + '|' + phone; if (k === fitKey) return; fitKey = k; var side = phone ? 20 : 44, W = w - 2 * side, top = phone ? 66 : 74, floor = h - (phone ? 66 : 72), high = floor - top, d = phone ? 11 : clamp(W / 62, 11, 15), L = D.layers, bins = Math.max(8, Math.floor(W / d));
    G = { side: side, W: W, floor: floor, high: high, d: d, bins: bins, tall: 1, long: clamp(1.15 * W / high * .9, 1.2, 2.1), x: [], y: [], rise: [], mean: [], mid: [] };
    L.forEach(function (y, l) {
      var x = new Float32Array(o.n).fill(-1), s = new Float32Array(o.n), at = [], cnt = new Int32Array(bins), m = 0, m0 = 1; for (var i = 0; i < o.n; i++) if (y.v[i] === y.v[i]) at.push(i);
      at.sort(function (a, b) { return (o.on(b) - o.on(a)) || o.tint(a) - o.tint(b) || y.v[a] - y.v[b]; }).forEach(function (i) { var b = slot(y.v[i], bins); if (cnt[b] >= m0) m0 = cnt[b] + 1; x[i] = (b + .5) / bins; s[i] = cnt[b]++; var u = (y.v[i] - D.lo) / (D.hi - D.lo); if (u > .25 && u < .75 && o.on(i)) m++; });
      G.x.push(x); G.y.push(s); G.rise.push(Math.min(G.d, high / m0)); G.tall = Math.max(G.tall, m0); G.mid.push([m, at.filter(o.on).length]); G.mean.push(o.groups().map(function (g) { var q = meanOf(g[1], l); return q && (q[0] - D.lo) / (D.hi - D.lo); }));
    });
  }
  function slot(v, bins) { return clamp(Math.floor((v - D.lo) / (D.hi - D.lo) * bins), 0, bins - 1); }
  /* all years: a spot on the floor (x from 0 to 1, layer l, height up) seen from the turned and tilted camera */
  function view3(x, l, up, w, h) {
    var n = D.layers.length, deep = n > 1 ? (l / (n - 1) - .5) : 0, half = G.W / 2 * .93, X = (x - .5) * 2 * half, Z = -deep * G.high * G.long, cy = Math.cos(yaw), sy = Math.sin(yaw), x1 = X * cy + Z * sy, z1 = Z * cy - X * sy, ct = Math.cos(tilt), st = Math.sin(tilt), y1 = up * ct + z1 * st, z2 = z1 * ct - up * st, p = 1 / Math.max(.4, 1 + z2 / (G.W * 3.4));
    return [w / 2 + (x1 * p - Q[0]) * Q[2], h / 2 + 8 + (-y1 * p - Q[1]) * Q[2], p * Q[2], z2];
  }
  var Q = [0, 0, 1];
  /* keeps the whole floor in the picture however it is turned */
  function frame(w, h, top) {
    Q = [0, 0, 1]; var L = D.layers.length - 1, x1 = 1e9, x2 = -1e9, y1 = 1e9, y2 = -1e9; [[0, 0], [1, 0], [0, L], [1, L]].forEach(function (k) { [0, top].forEach(function (up) { var q = view3(k[0], k[1], up, w, h), x = q[0] - w / 2, y = q[1] - h / 2 - 8; x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }); });
    Q = [(x1 + x2) / 2, (y1 + y2) / 2, Math.min(2.4, (w - 56) / (x2 - x1), (h - 74) / (y2 - y1))];
  }
  /** One frame. c: the drawing surface; s: { w, h, dpr, now, phone, cam, co, hot (picked item or -1), tween } Returns true while anything moves. */
  function paint(c, s) {
    var w = s.w, h = s.h, phone = s.phone, co = s.co, dt = Math.min(50, s.now - last || 16), L = D.layers.length, moving = false, i, l; last = s.now; fit(w, h, phone);
    var tg = wantAll ? 1 : 0; if (all !== tg) { all = tg > all ? Math.min(1, all + dt / 1500) : Math.max(0, all - dt / 1100); moving = true; }
    if (home) { yaw += (0 - yaw) * .1; tilt += (.8 - tilt) * .1; moving = true; if (Math.abs(yaw) < .003 && Math.abs(tilt - .8) < .003) { yaw = 0; tilt = .8; home = false; } }
    if (play && !wantAll) { moving = true; if (goT === null) { waitT -= dt; if (waitT <= 0) { if (Math.round(t) >= L - 1) { play = false; if (o.ended) o.ended(); } else goT = Math.round(t) + 1; } } }
    if (goT !== null) { var from = goT > t ? goT - 1 : goT + 1; if (Math.abs(goT - t) > 1) { t += (goT - t) * Math.min(1, dt / 160); if (Math.abs(goT - t) < .004) { t = goT; goT = null; } } else { t = goT > t ? Math.min(goT, t + dt / 1300) : Math.max(goT, t - dt / 1300); if (t === goT) { goT = null; waitT = 1150; } } moving = true; if (from !== from) goT = null; if (o.year) o.year(); }
    var a = Math.floor(t), b = Math.min(L - 1, a + 1), f = ease(t - a), cur = Math.round(t), g = ease(all), cam = s.cam, k = cam.k, sx = function (x) { return (x - w / 2) * k + w / 2 + cam.x; }, sy = function (y) { return (y - h / 2) * k + h / 2 + cam.y; };
    var px = function (u) { return G.side + u * G.W; }, r1 = G.d * .46, step3 = Math.min(G.d * .7, G.high * G.long / Math.max(1, L - 1) * 1.7 / Math.max(6, G.tall)), r3 = phone ? 2.3 : 3.2, hot = s.hot, rise = mix(G.rise[a], G.rise[b], f); if (g > 0) frame(w, h, step3 * G.tall * .6);
    /* the floor: the middle half, the scale, and in the view of all years the space between the two groups' averages */
    var groups = o.groups(), tick = D.ticks, one = 1 - g; c.lineWidth = 1;
    if (one > .02) {
      if (D.percent) { c.globalAlpha = .055 * one; c.fillStyle = co.fg; c.fillRect(sx(px(.25)), sy(G.floor - G.high - 4), (px(.75) - px(.25)) * k, (G.high + 4) * k); }
      c.globalAlpha = .5 * one; c.strokeStyle = co.muted; c.beginPath(); c.moveTo(sx(px(0)), sy(G.floor + 1)); c.lineTo(sx(px(1)), sy(G.floor + 1)); c.stroke();
    }
    if (g > .02) {
      c.strokeStyle = co.muted; for (l = 0; l < L; l++) { c.globalAlpha = .22 * g; var q0 = view3(0, l, 0, w, h), q1 = view3(1, l, 0, w, h); c.beginPath(); c.moveTo(sx(q0[0]), sy(q0[1])); c.lineTo(sx(q1[0]), sy(q1[1])); c.stroke(); }
      if (groups.length >= 2) { c.globalAlpha = .1 * g; c.fillStyle = co.fg; c.beginPath(); var pt = function (l, z) { var m = G.mean[l][z]; if (m === null) return; var q = view3(m, l, 0, w, h); c.lineTo(sx(q[0]), sy(q[1])); }; for (l = 0; l < L; l++) pt(l, 0); for (l = L - 1; l >= 0; l--) pt(l, 1); c.fill(); }
    }
    /* the dots */
    marks.length = 0; var add = function (x, y, r, al, i, l, z) { if (al > .015) marks.push([sx(x), sy(y), r * k, al, i, l, z]); };
    for (l = 0; l < L; l++) { var mine = l === cur, X = G.x[l], Y = G.y[l], show = mine ? 1 : ease(clamp(all * 1.6 - Math.abs(l - cur) / L * .6, 0, 1)); if (g < .001 && !mine || g > 0 && show < .01) continue; if (g < .001) break;
      for (i = 0; i < o.n; i++) if (X[i] >= 0) { var q = view3(X[i], l, (Y[i] + .5) * step3, w, h), e = mine ? g : 1; add(mix(px(X[i]), q[0], e), mix(G.floor - G.d / 2 - Y[i] * rise, q[1], e), mix(r1, r3 * q[2], e), show * (o.on(i) ? .92 : .1), i, l, q[3]); } }
    if (g < .001) for (i = 0; i < o.n; i++) { var ha = G.x[a][i] >= 0, hb = G.x[b][i] >= 0; if (!ha && !hb) continue; var u = ha && hb ? f : ha ? 0 : 1, al = ha && hb ? 1 : ha ? clamp(1 - f * 1.7, 0, 1) : clamp(f * 1.7 - .7, 0, 1), lift = ha && hb ? 0 : (ha ? f : 1 - f) * 16; add(px(mix(G.x[a][i], G.x[b][i], u)), G.floor - G.d / 2 - mix(G.y[a][i], G.y[b][i], u) * rise - lift, r1, al * (o.on(i) ? 1 : .1), i, cur, 0); }
    if (g > .5 && Math.abs(yaw) > .02) marks.sort(function (p, q) { return q[6] - p[6]; });
    if (g > .02) {   /* one thin line for each item through its years, so the years read as streams */
      var prev = new Map(), seg = []; marks.slice().sort(function (p, q) { return p[5] - q[5]; }).forEach(function (m) { var p = prev.get(m[4]); if (p && m[5] === p[5] + 1) seg.push([p, m]); prev.set(m[4], m); });
      seg.forEach(function (z) { var me = z[0][4] === hot; c.globalAlpha = (me ? 1 : hot >= 0 ? .03 : .1) * Math.min(z[0][3], z[1][3]); c.lineWidth = me ? 3 : 1; c.strokeStyle = me ? co.fg : o.hue(o.tint(z[0][4])); c.beginPath(); c.moveTo(z[0][0], z[0][1]); c.lineTo(z[1][0], z[1][1]); c.stroke(); });
    }
    marks.forEach(function (m) { var me = m[4] === hot; c.globalAlpha = m[3] * (hot >= 0 && !me ? .3 : 1); c.fillStyle = o.hue(o.tint(m[4])); c.beginPath(); c.arc(m[0], m[1], me ? m[2] * 1.5 + 1 : m[2], 0, 7); c.fill(); if (!me && g < .5 && m[2] > 3) { c.lineWidth = 1; c.strokeStyle = co.bg; c.stroke(); } if (me) { c.globalAlpha = 1; c.lineWidth = 2; c.strokeStyle = co.fg; c.stroke(); } });
    /* the averages: a flag under the dots for one year, a thick line through all of them */
    var small = phone ? 12 : 13.5; c.textBaseline = 'middle'; c.lineJoin = 'round';
    var text = function (str, x, y, al, ink, font, align) { if (al < .02) return; c.globalAlpha = al; c.font = font; c.textAlign = align || 'center'; c.lineWidth = 4; c.strokeStyle = co.bg; c.strokeText(str, x, y); c.fillStyle = ink; c.fillText(str, x, y); };
    groups.forEach(function (gr, z) {
      var ink = o.hue(gr[1]), m0 = G.mean[a][z], m1 = G.mean[b][z];
      if (g > .02) { c.strokeStyle = ink; c.lineWidth = 3.5; c.lineCap = 'round'; c.globalAlpha = .95 * g; c.beginPath(); for (l = 0; l < L; l++) if (G.mean[l][z] !== null) { var q = view3(G.mean[l][z], l, 0, w, h); c.lineTo(sx(q[0]), sy(q[1])); } c.stroke(); c.lineCap = 'butt'; }
      if (m0 === null && m1 === null || one < .02 || z > 1) return; var m = m0 === null ? m1 : m1 === null ? m0 : mix(m0, m1, f), x = sx(px(m)), y = sy(G.floor), str = gr[2] + ' ' + D.say(D.lo + m * (D.hi - D.lo)); c.globalAlpha = one; c.fillStyle = ink; c.beginPath(); c.moveTo(x, y + 3); c.lineTo(x - 6, y + 12); c.lineTo(x + 6, y + 12); c.fill(); c.font = '700 ' + small + FACE; var tw = c.measureText(str).width / 2; text(str, clamp(x, tw + 4, w - tw - 4), y + 21, one, ink, '700 ' + small + FACE);
    });
    tick.forEach(function (v) { var u = (v - D.lo) / (D.hi - D.lo); text(D.say(v), clamp(sx(px(u)), 14, w - 14), h - (phone ? 27 : 28), one, co.muted, (small - 1) + FACE); });
    text(D.title, w / 2, h - 10, 1, co.muted, (small - 1) + FACE);
    /* the year, and how many are in the middle */
    var yr = D.layers[cur].name, head = phone ? 30 : 38; if (yr) text(yr, 10, 24, one, co.fg, '800 ' + head + FACE, 'left');
    var mid = Math.round(mix(G.mid[a][0], G.mid[b][0], f)), of = Math.round(mix(G.mid[a][1], G.mid[b][1], f)); middleNow = mid; if (D.percent) text(mid + ' of ' + of + ' between 25% and 75%', 11, head + 18, one, co.fg, '600 ' + small + FACE, 'left');
    if (g > .3) { var jump = Math.max(1, Math.round(L / (phone ? 6 : 11))); for (l = 0; l < L; l++) if (l === L - 1 || l % jump === 0 && l < L - jump * .6) { var ql = view3(-.03, l, 0, w, h), qr = view3(1.03, l, 0, w, h), left = ql[0] < qr[0] ? ql : qr; text(D.layers[l].name, clamp(sx(left[0]), 18, w - 18), sy(left[1]) - 8, (g - .3) / .7, co.fg, '700 ' + (small - 1) + FACE); } }
    /* names: whoever stands farthest from their own group, toward the other one; in the view of all years, only the picked one */
    var list = [], v = D.layers[cur].v, dots = [], M = G.mean[cur]; marks.forEach(function (m) { if (m[3] > .3) dots.push([m[0], m[1], m[2], m[4]]); });
    marks.forEach(function (m) {
      var i = m[4], p = 0; if (i === hot) { if (g > .5 && m[5] !== lastYear(i)) return; p = 2000; } else { if (g > .02 || !o.on(i) || v[i] !== v[i]) return; var own = groups.findIndex(function (z) { return z[1] === o.tint(i); }); if (groups.length >= 2 && own >= 0 && own < 2) { var u = (v[i] - D.lo) / (D.hi - D.lo), far = Math.abs(u - M[own]) / Math.max(.08, Math.abs(M[own] - M[1 - own])); if ((u - M[own]) * (M[1 - own] - M[own]) > 0 && far > .2) p = 100 * far; } else if (groups.length < 2) { var u2 = G.x[cur][i]; p = 60 * Math.abs(u2 - .5) * 2; if (G.y[cur][i] > 0) p = 0; } }
      if (p) list.push({ id: i, x: m[0], y: m[1], r: m[2], p: p, text: o.name(i), ink: o.hue(o.tint(i)), big: p >= 1000, sides: m[0] < w * .3 ? [0, 2, 1] : m[0] > w * .7 ? [1, 2, 0] : [2, 0, 1], hold: goT === null || p >= 1000 || Math.abs(t - Math.round(t)) < .1, speed: 0, busy: 3 });
    });
    list.sort(function (p, q) { return q.p - p.p; }); if (names.draw(c, list.slice(0, 40), { w: w, h: G.floor + 4, dpr: s.dpr, now: s.now, phone: phone, fg: co.fg, bg: co.bg, cap: phone ? 6 : 12, dots: dots, keepOff: [[0, 0, phone ? 200 : 250, head + 28], [w - 110, 0, w, 46]] })) moving = true;
    c.globalAlpha = 1; return moving;
  }
  function lastYear(i) { for (var l = D.layers.length - 1; l >= 0; l--) if (D.layers[l].v[i] === D.layers[l].v[i]) return l; return -1; }
  function gap(l) { var g = o.groups(); if (!G || g.length < 2) return null; var m = G.mean[l]; return m[0] === null || m[1] === null ? null : Math.round(Math.abs(m[0] - m[1]) * 100); }
  function sentence() {
    if (!G || !D) return ''; var g = o.groups(), n = D.layers.length, l = Math.round(goT === null ? t : goT), both = g.length > 1 ? g[0][2] + ' and ' + g[1][2] : '';
    if (g.length > 1 && D.percent && gap(l) !== null) { if (wantAll && gap(0) !== null) return both + ' moved from ' + gap(0) + ' to ' + gap(n - 1) + ' points apart.'; return (D.layers[l].name ? 'In ' + D.layers[l].name + ', ' : '') + both + ' were ' + gap(l) + ' points apart on average.'; }
    return 'Every ' + o.word + ' lined up by ' + D.title + '.';
  }
  return { data: data, redo: redo, paint: paint, sentence: sentence, names: names,
    hit: function (x, y) { var best = 324, k = -1; marks.forEach(function (m) { var d = (m[0] - x) * (m[0] - x) + (m[1] - y) * (m[1] - y); if (m[3] > .3 && d < best) { best = d; k = m[4]; } }); return k; },
    turn: function (dx, dy) { home = false; yaw = clamp(yaw + dx, -1.25, 1.25); tilt = clamp(tilt + dy, .12, 1.45); }, spun: function () { return yaw; }, home: function () { home = true; },
    every: function (on) { wantAll = on; play = false; if (!on) home = true; }, isAll: function () { return wantAll; },
    go: function (l, now) { play = false; if (now) { t = l; goT = null; } else goT = Math.round(l); }, play: function (on) { play = on; if (on) { wantAll = false; if (t > D.layers.length - 1.01) t = 0; goT = null; waitT = 700; } }, playing: function () { return play; },
    at: function () { return t; }, count: function () { return D ? D.layers.length : 0; }, layer: function (l) { return D.layers[l].name; }, facts: function () { return G && { middle: G.mid, gaps: D.layers.map(function (_, l) { return gap(l); }) }; } };
}
