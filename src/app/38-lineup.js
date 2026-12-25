/*!
 * Netflow Map app, part 5b: Line up. Every item is a dot placed by a number, stacked where many share a place, so the shape of the whole group shows at once.
 * When the numbers come year by year, the dots slide from year to year, and all the years can be shown together as rows that turn in 3D, with a line through each group's average. Copyright (c) 2026 LFC Foundry. MIT License.
 */
function LineUp(o) {
  /* o: { n, name(i), tint(i), hue(k), on(i) (meets the conditions), groups() [[name, tint]], word } */
  var D = null, t = 0, goT = null, goA = 0, goU = 0, run = 0, V = null, Qv = null, all = 0, wantAll = false, yaw = 0, tilt = .8, home = false, play = false, waitT = 0, last = 0, fitKey = '', G = null, marks = [], spots = [], words = new Map(), names = NamePlates(), FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', middleNow = 0;
  var ease = function (u) { return u * u * (3 - 2 * u); }, clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); }, mix = function (a, b, u) { return a + (b - a) * u; };
  /* 0 at the left edge, 1 at the right; flip puts the high numbers on the left */
  function pos(v) { var u = (v - D.lo) / (D.hi - D.lo); return D.flip ? 1 - u : u; }
  /** d: { layers: [{ name, v: Float64Array (NaN for none) }], lo, hi, percent, say(v), title, sides: [[name, tint], [name, tint]] when the two ends stand for two groups, flip } */
  function data(d) { var was = D && D.layers.length; D = d; fitKey = ''; if (was !== d.layers.length) { t = 0; goT = null; all = 0; wantAll = false; } t = Math.min(t, d.layers.length - 1); names.clear(); }
  function redo() { fitKey = ''; }
  function meanOf(k, l) { var s = 0, c = 0, v = D.layers[l].v; for (var i = 0; i < o.n; i++) if (o.tint(i) === k && v[i] === v[i] && o.on(i)) { s += v[i]; c++; } return c ? [s / c, c] : null; }
  /* on a wide window: the largest dots whose tallest stack still fits under the year */
  function roomy(W, high, L) { for (var d = 24; d > 11; d--) { var bins = Math.max(8, Math.floor(W / d)), top = L.reduce(function (m, y) { var c = new Int32Array(bins); for (var i = 0; i < o.n; i++) if (y.v[i] === y.v[i]) m = Math.max(m, ++c[slot(y.v[i], bins)]); return m; }, 0); if (top * d <= high) return d; } return 11; }
  /* where every dot stands in every year: a column by value, a place in the stack by group and value; one that a tour follows stands on top, so the line to its name crosses no dot */
  function fit(w, h, phone, also, tour) {
    var k = w + '|' + h + '|' + phone + '|' + tour + '|' + Array.from(also).join(); if (k === fitKey) return; fitKey = k; var side = phone ? 20 : 44, W = w - 2 * side, head = (phone ? 66 : 74) - (D.percent ? 0 : 12), top = tour ? head + 64 : phone ? 66 : 74, low = D.sides && w < 700 ? 17 : 0, floor = h - (phone ? 66 : 72) - low, high = floor - top, L = D.layers, d = phone ? 11 : roomy(W, high, L), bins = Math.max(8, Math.floor(W / d));
    G = { lane: head, roof: tour ? top - 26 : -1e9, low: low, side: side, W: W, floor: floor, high: high, d: d, bins: bins, tall: 1, long: clamp(1.15 * W / high * .9, 1.2, 2.1), x: [], y: [], rise: [], mean: [], mid: [] };
    L.forEach(function (y, l) {
      var x = new Float32Array(o.n).fill(-1), s = new Float32Array(o.n), at = [], cnt = new Int32Array(bins), m = 0, m0 = 1; for (var i = 0; i < o.n; i++) if (y.v[i] === y.v[i]) at.push(i);
      at.sort(function (a, b) { return (o.on(b) - o.on(a)) || also.has(a) - also.has(b) || o.tint(a) - o.tint(b) || y.v[a] - y.v[b]; }).forEach(function (i) { var b = slot(y.v[i], bins); if (cnt[b] >= m0) m0 = cnt[b] + 1; x[i] = (b + .5) / bins; s[i] = cnt[b]++; var u = pos(y.v[i]); if (u > .25 && u < .75 && o.on(i)) m++; });
      G.x.push(x); G.y.push(s); G.rise.push(Math.min(G.d, high / m0)); G.tall = Math.max(G.tall, m0); G.mid.push([m, at.filter(o.on).length]); G.mean.push(o.groups().map(function (g) { var q = meanOf(g[1], l); return q && pos(q[0]); }));
    });
  }
  /* What is drawn glides after what was worked out: when a condition changes the stacks, every dot, average and count slides to its new place instead of jumping there. */
  function settle(dt, hot) {
    var groups = o.groups(), L = D.layers.length, l, i, k = [G.W, G.high, G.bins, L].join('|'), e = 1 - Math.exp(-dt / 150), mv = false, z;
    if (!V || V.k !== k || V.D !== D) { V = { k: k, D: D, y: G.y.map(function (a) { return a.slice(); }), rise: G.rise.slice(), tall: G.tall, on: new Float32Array(o.n), avg: new Map(), hot: -1, dim: 0 }; groups.forEach(function (gr, z) { V.avg.set(gr[1], { g: gr, mean: G.mean.map(function (m) { return m[z]; }), ma: G.mean.map(function (m) { return m[z] === null ? 0 : 1; }) }); }); for (i = 0; i < o.n; i++) V.on[i] = o.on(i) ? 1 : 0; return false; }
    var to = function (v, x, near) { if (Math.abs(x - v) < near) return x; mv = true; return v + (x - v) * e; };
    for (l = 0; l < L; l++) { var A = V.y[l], B = G.y[l]; for (i = 0; i < o.n; i++) if (A[i] !== B[i]) A[i] = to(A[i], B[i], .02); V.rise[l] = to(V.rise[l], G.rise[l], .01); }
    /* an average belongs to its group, not to its place in the list: a condition can take the first group out */
    groups.forEach(function (gr, k) { if (!V.avg.has(gr[1])) V.avg.set(gr[1], { g: gr, mean: G.mean.map(function (m) { return m[k]; }), ma: G.mean.map(function () { return 0; }) }); });
    V.avg.forEach(function (A, tint) { z = groups.findIndex(function (gr) { return gr[1] === tint; }); if (z >= 0) A.g = groups[z]; for (l = 0; l < L; l++) { var m = z < 0 ? null : G.mean[l][z]; if (m !== null) A.mean[l] = A.mean[l] === null || A.ma[l] < .02 ? m : to(A.mean[l], m, .0005); A.ma[l] = to(A.ma[l], m === null ? 0 : 1, .01); } });
    if (hot >= 0) V.hot = hot; V.dim = to(V.dim, hot >= 0 ? 1 : 0, .01); if (!V.dim) V.hot = -1;
    V.tall = to(V.tall, G.tall, .02); for (i = 0; i < o.n; i++) V.on[i] = to(V.on[i], o.on(i) ? 1 : 0, .01); return mv;
  }
  function slot(v, bins) { return clamp(Math.floor(pos(v) * bins), 0, bins - 1); }
  /* all years: a spot on the floor (x from 0 to 1, layer l, height up) seen from the turned and tilted camera */
  function view3(x, l, up, w, h) {
    var n = D.layers.length, deep = n > 1 ? (l / (n - 1) - .5) : 0, half = G.W / 2 * .93, X = (x - .5) * 2 * half, Z = -deep * G.high * G.long, cy = Math.cos(yaw), sy = Math.sin(yaw), x1 = X * cy + Z * sy, z1 = Z * cy - X * sy, ct = Math.cos(tilt), st = Math.sin(tilt), y1 = up * ct + z1 * st, z2 = z1 * ct - up * st, p = 1 / Math.max(.4, 1 + z2 / (G.W * 3.4));
    return [w / 2 + (x1 * p - Q[0]) * Q[2], h / 2 + 8 + (-y1 * p - Q[1]) * Q[2], p * Q[2], z2];
  }
  var Q = [0, 0, 1], ends = null;
  /* keeps the whole floor in the picture however it is turned, with room for the years on its left, and in a tour for two names below it */
  function frame(w, h, top) {
    Q = [0, 0, 1]; var L = D.layers.length - 1, x1 = 1e9, x2 = -1e9, y1 = 1e9, y2 = -1e9; [[0, 0], [1, 0], [0, L], [1, L]].forEach(function (k) { [0, top].forEach(function (up) { var q = view3(k[0], k[1], up, w, h), x = q[0] - w / 2, y = q[1] - h / 2 - 8; x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }); });
    var z = Math.min(2.4, (w - 80) / (x2 - x1), (h - 74 - (G.roof > 0 ? 34 : 0)) / (y2 - y1)); Q = [(x1 + x2) / 2 - 13 / z, (y1 + y2) / 2, z]; ends = [x1, x2, y1, y2];
  }
  /* the same, on a soft spring, so a turn never makes the picture pump */
  function steady(w, h, top, dt) {
    var was = Q; frame(w, h, top); if (!Qv) { Qv = [0, 0, 0]; return false; } var to = Q, W0 = 7, s = dt / 1000, e = Math.exp(-W0 * s), mv = false; Q = to.map(function (q, k) { var x = was[k] - q, c = Qv[k] + W0 * x, n = q + (x + c * s) * e; Qv[k] = (Qv[k] - W0 * c * s) * e; if (Math.abs(n - q) > (k < 2 ? .2 : .001)) mv = true; return n; });
    Q[2] = Math.min(Q[2], (w / 2 - 12) / Math.max(1, Q[0] - ends[0], ends[1] - Q[0]), (h / 2 - 21) / Math.max(1, Q[1] - ends[2], ends[3] - Q[1])); return mv;   /* a fast turn may run ahead of the spring, but never past the edge */
  }
  /** One frame. c: the drawing surface; s: { w, h, dpr, now, phone, cam, co, hot (picked item or -1), tween } Returns true while anything moves. */
  function paint(c, s) {
    var also = s.follow || new Set();   /* items a tour follows: ringed, named and with a dark line, while everyone else stays as they are */
    var w = s.w, h = s.h, phone = s.phone, co = s.co, dt = Math.min(50, s.now - last || 16), L = D.layers.length, moving = false, i, l; last = s.now; fit(w, h, phone, also, !!s.only);
    var tg = wantAll ? 1 : 0; if (all !== tg) { all = tg > all ? Math.min(1, all + dt / 1500) : Math.max(0, all - dt / 1100); moving = true; }
    if (home) { yaw += (0 - yaw) * .1; tilt += (.8 - tilt) * .1; moving = true; if (Math.abs(yaw) < .003 && Math.abs(tilt - .8) < .003) { yaw = 0; tilt = .8; home = false; } }
    if (play && !wantAll) { moving = true; if (waitT > 0) waitT -= dt; else { run += dt / 2200; if (run >= L - 1) { run = L - 1; play = false; if (o.ended) o.ended(); } t = run - .8 * Math.sin(2 * Math.PI * run) / (2 * Math.PI); if (o.year) o.year(); } }   /* one flowing motion: slow near each year, never a full stop */
    if (goT !== null) { goU = Math.min(1, goU + dt / (Math.abs(goT - goA) > 1 ? 1100 : 1300)); t = mix(goA, goT, ease(goU)); if (goU === 1) { t = goT; goT = null; } moving = true; if (o.year) o.year(); }
    if (settle(dt, s.hot)) moving = true;
    var a = Math.floor(t), b = Math.min(L - 1, a + 1), f = t - a, cur = Math.round(t), g = ease(all), cam = s.cam, k = cam.k, sx = function (x) { return (x - w / 2) * k + w / 2 + cam.x; }, sy = function (y) { return (y - h / 2) * k + h / 2 + cam.y; };
    var px = function (u) { return G.side + u * G.W; }, r1 = G.d * .46, step3 = Math.min(G.d * .7, G.high * G.long / Math.max(1, L - 1) * 1.7 / Math.max(6, V.tall)), r3 = phone ? 2.3 : 3.2, hot = V.hot, dim = V.dim, av = Array.from(V.avg.values()), rise = mix(V.rise[a], V.rise[b], f); if (g > 0) { if (steady(w, h, step3 * V.tall * .6, dt)) moving = true; } else Qv = null;
    if (s.soft) c = s.soft.begin(c, co.bg);   /* until the averages, a slow browser gets one finished picture */
    /* the floor: the middle half, the scale, and in the view of all years the space between the two groups' averages */
    var groups = o.groups(), tick = D.ticks, one = 1 - g; c.lineWidth = 1;
    if (one > .02) {
      if (D.percent) { c.globalAlpha = .055 * one; c.fillStyle = co.fg; c.fillRect(sx(px(.25)), sy(G.floor - G.high - 4), (px(.75) - px(.25)) * k, (G.high + 4) * k); }
      c.globalAlpha = .5 * one; c.strokeStyle = co.muted; c.beginPath(); c.moveTo(sx(px(0)), sy(G.floor + 1)); c.lineTo(sx(px(1)), sy(G.floor + 1)); c.stroke();
    }
    if (g > .02) {
      c.strokeStyle = co.muted; for (l = 0; l < L; l++) { c.globalAlpha = .22 * g; var q0 = view3(0, l, 0, w, h), q1 = view3(1, l, 0, w, h); c.beginPath(); c.moveTo(sx(q0[0]), sy(q0[1])); c.lineTo(sx(q1[0]), sy(q1[1])); c.stroke(); }
      if (av.length >= 2) { c.globalAlpha = .1 * g * av[0].ma.reduce(function (q, m, k) { return Math.max(q, Math.min(m, av[1].ma[k])); }, 0); c.fillStyle = co.fg; c.beginPath(); var pt = function (l, A) { if (A.mean[l] === null || A.ma[l] < .05) return; var q = view3(A.mean[l], l, 0, w, h); c.lineTo(sx(q[0]), sy(q[1])); }; for (l = 0; l < L; l++) pt(l, av[0]); for (l = L - 1; l >= 0; l--) pt(l, av[1]); c.fill(); }
    }
    /* the dots */
    marks.length = 0; if (spots.length !== o.n * L) spots = new Array(o.n * L); spots.fill(null); var add = function (x, y, r, al, i, l, z) { if (al > .015) marks.push(spots[l * o.n + i] = [sx(x), sy(y), r * k, al, i, l, z]); };
    for (l = 0; l < L; l++) { var mine = l === cur, X = G.x[l], Y = V.y[l], show = mine ? 1 : ease(clamp(all * 1.6 - Math.abs(l - cur) / L * .6, 0, 1)); if (g < .001 && !mine || g > 0 && show < .01) continue; if (g < .001) break;
      for (i = 0; i < o.n; i++) if (X[i] >= 0) { var q = view3(X[i], l, (Y[i] + .5) * step3, w, h), e = mine ? g : 1; add(mix(px(X[i]), q[0], e), mix(G.floor - G.d / 2 - Y[i] * rise, q[1], e), mix(r1, r3 * q[2], e), show * (.1 + .82 * V.on[i]), i, l, q[3]); } }
    if (g < .001) for (i = 0; i < o.n; i++) { var ha = G.x[a][i] >= 0, hb = G.x[b][i] >= 0; if (!ha && !hb) continue; var u = ha && hb ? f : ha ? 0 : 1, al = ha && hb ? 1 : ha ? clamp(1 - f * 1.7, 0, 1) : clamp(f * 1.7 - .7, 0, 1), lift = ha && hb ? 0 : (ha ? f : 1 - f) * 16; add(px(mix(G.x[a][i], G.x[b][i], u)), G.floor - G.d / 2 - mix(V.y[a][i], V.y[b][i], u) * rise - lift, r1, al * (.1 + .9 * V.on[i]), i, cur, 0); }
    if (g > .5 && Math.abs(yaw) > .02) marks.sort(function (p, q) { return q[6] - p[6]; });
    if (g > .02) {   /* one thin line for each item through its years, so the years read as streams */
      for (l = 1; l < L; l++) for (i = 0; i < o.n; i++) { var p = spots[(l - 1) * o.n + i], m = spots[l * o.n + i], me = i === hot; if (!p || !m || also.has(i) && !me) continue; c.globalAlpha = (me ? mix(.1, 1, dim) : mix(.1, .03, dim)) * Math.min(p[3], m[3]); c.lineWidth = me ? 1 + 2 * dim : 1; c.strokeStyle = me && dim > .5 ? co.fg : o.hue(o.tint(i)); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(m[0], m[1]); c.stroke(); }
    }
    if (g > .02) also.forEach(function (i) { if (i === hot) return; c.lineWidth = 2.6; c.strokeStyle = co.fg; for (l = 1; l < L; l++) { var p = spots[(l - 1) * o.n + i], m = spots[l * o.n + i]; if (!p || !m) continue; c.globalAlpha = .95 * Math.min(p[3], m[3]); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(m[0], m[1]); c.stroke(); } });
    marks.forEach(function (m) { var me = m[4] === hot; c.globalAlpha = m[3] * (me ? 1 : 1 - .7 * dim); c.fillStyle = o.hue(o.tint(m[4])); c.beginPath(); c.arc(m[0], m[1], me ? m[2] + (m[2] * .5 + 1) * dim : m[2], 0, 7); c.fill(); if (!me && g < .5 && m[2] > 3) { c.lineWidth = 1; c.strokeStyle = co.bg; c.stroke(); } if (me) { c.globalAlpha = dim; c.lineWidth = 2; c.strokeStyle = co.fg; c.stroke(); } });
    /* one year on screen: a ghost where each followed or picked item stood in its first year, and the way it came since. The way is true from side to side, which is what the scale measures; up and down only leads it to the dot. */
    var ghosts = []; if (one > .3) { var who = new Set(also); if (hot >= 0 && dim > .05) who.add(hot); who.forEach(function (i) {
      var m = spots[cur * o.n + i], l0 = 0; if (!m) return; while (l0 < L && !(G.x[l0][i] >= 0)) l0++; var gone = t - l0; if (l0 >= L || gone < .02) return;
      var al = (also.has(i) ? 1 : dim) * (one - .3) / .7 * clamp(gone * 1.5, 0, 1) * m[3], x0 = sx(px(G.x[l0][i])), y0 = sy(G.floor - G.d / 2 - V.y[l0][i] * V.rise[l0]), r = r1 * k * 1.4 + 2.5, ink = o.hue(o.tint(i)), l, bow = Math.min(G.high * .3, Math.abs(m[0] - x0) * .16), way = [[x0, 0]], sum = 0, step = function (x) { sum += Math.abs(x - way[way.length - 1][0]) + .01; way.push([x, sum]); };   /* a long way arches over the dots, but stays below the names a tour follows */
      for (var roof = sy(G.roof), cut = 0, rise = y0 - m[1]; bow > 1 && cut < 40 && 4 * bow > Math.abs(rise) && y0 - (4 * bow + rise) * (4 * bow + rise) / (16 * bow) < roof; cut++) bow *= .92;
      for (l = l0 + 1; l < t; l++) if (G.x[l][i] >= 0) step(sx(px(G.x[l][i]))); step(m[0]);   /* spread by how far it went, not by time, so standing still adds nothing */
      c.lineCap = c.lineJoin = 'round'; [[5.5, co.bg, .75], [2.5, ink, .8]].forEach(function (pen) { c.lineWidth = pen[0]; c.strokeStyle = pen[1]; c.globalAlpha = al * pen[2]; c.beginPath(); c.moveTo(x0, y0); for (l = 1; l < way.length; l++) { for (var bits = Math.max(6, Math.ceil(30 / way.length)), far = 1; far <= bits; far++) { var u = (way[l - 1][1] + (way[l][1] - way[l - 1][1]) * far / bits) / way[way.length - 1][1]; c.lineTo(mix(way[l - 1][0], way[l][0], far / bits), mix(y0, m[1], u) - bow * 4 * u * (1 - u)); } } c.stroke(); }); c.lineCap = 'butt';
      c.beginPath(); c.arc(x0, y0, r, 0, 7); c.globalAlpha = al * .8; c.fillStyle = co.bg; c.fill(); c.globalAlpha = al * .3; c.fillStyle = ink; c.fill(); c.globalAlpha = al * .9; c.lineWidth = 1.5; c.strokeStyle = ink; c.stroke();
      ghosts.push([x0, y0, r, al, D.layers[l0].name]); if (i === hot) { c.globalAlpha = m[3]; c.fillStyle = ink; c.beginPath(); c.arc(m[0], m[1], m[2] + (m[2] * .5 + 1) * dim, 0, 7); c.fill(); c.lineWidth = 2; c.strokeStyle = co.fg; c.stroke(); }
    }); }
    if (also.size) marks.forEach(function (m) { if (!also.has(m[4]) || m[4] === hot) return; c.globalAlpha = m[3]; c.fillStyle = o.hue(o.tint(m[4])); c.beginPath(); c.arc(m[0], m[1], m[2] * 1.4 + .6, 0, 7); c.fill(); c.lineWidth = 2; c.strokeStyle = co.fg; c.stroke(); });
    /* a thick line through all the averages */
    av.forEach(function (A) { var ink = o.hue(A.g[1]);
      if (g > .02) { c.strokeStyle = ink; c.lineWidth = 3.5; c.lineCap = 'round'; var q0 = null; for (l = 0; l < L; l++) { if (A.mean[l] === null) { q0 = null; continue; } var q = view3(A.mean[l], l, 0, w, h); if (q0) { c.globalAlpha = .95 * g * Math.min(A.ma[l], A.ma[l - 1]); if (c.globalAlpha > .01) { c.beginPath(); c.moveTo(sx(q0[0]), sy(q0[1])); c.lineTo(sx(q[0]), sy(q[1])); c.stroke(); } } q0 = q; } c.lineCap = 'butt'; }
    });
    if (s.soft) c = s.soft.end();
    /* the averages: a flag under the dots for one year, a thick line through all of them */
    var small = phone ? 12 : 13.5, low = G.low; c.textBaseline = 'middle'; c.lineJoin = 'round';
    var text = function (str, x, y, al, ink, font, align) { if (al < .02) return; c.globalAlpha = al; c.font = font; c.textAlign = align || 'center'; c.lineWidth = 4; c.strokeStyle = co.bg; c.strokeText(str, x, y); c.fillStyle = ink; c.fillText(str, x, y); };
    /* a year or a title is drawn once, with its outline, into a small picture that later frames copy */
    var word = function (str, x, y, al, ink, font) {
      if (al < .02) return; if (!s.soft || !moving) return text(str, x, y, al, ink, font); var key = str + '|' + ink + co.bg + font + s.dpr, p = words.get(key);
      if (!p) { if (words.size > 200) words.clear(); c.font = font; p = document.createElement('canvas'); var W = c.measureText(str).width + 10, H = 24; p.width = Math.ceil(W * s.dpr); p.height = H * s.dpr; var d = pen2(p); d.scale(s.dpr, s.dpr); d.font = font; d.textAlign = 'center'; d.textBaseline = 'middle'; d.lineJoin = 'round'; d.lineWidth = 4; d.strokeStyle = co.bg; d.strokeText(str, W / 2, H / 2); d.fillStyle = ink; d.fillText(str, W / 2, H / 2); words.set(key, p); }
      var pw = p.width / s.dpr, ph = p.height / s.dpr; c.globalAlpha = al; c.drawImage(p, x - pw / 2, y - ph / 2, pw, ph);
    };
    ghosts.sort(function (p, q) { return p[1] - q[1]; }).forEach(function (p, z) { var near = ghosts.some(function (q, j) { return j < z && q[4] === p[4] && Math.abs(q[0] - p[0]) < 44 && Math.abs(q[1] - p[1]) < 60; }); var gx = clamp(p[0], 20, w - 20); if (s.only) also.forEach(function (i) { var m = spots[cur * o.n + i], d = m ? gx - m[0] : 99, room = small * 1.3 + 5; if (Math.abs(d) < room && one > .3 && Math.abs(m[0] - p[0]) > 3) gx = m[0] + (d < 0 ? -room : room); }); if (!near && p[4]) text(p[4], gx, p[1] - p[2] - 9, p[3], co.fg, '600 ' + (small - 1) + FACE); });
    var flags = [];
    av.forEach(function (A, z) {
      var gr = A.g, ink = o.hue(gr[1]), m0 = A.mean[a], m1 = A.mean[b], here = mix(A.ma[a], A.ma[b], f);
      if (m0 === null && m1 === null || one < .02 || z > 1) return; var seen, m = m0 === null ? m1 : m1 === null ? m0 : mix(m0, m1, f), x = sx(px(m)), y = sy(G.floor), str = gr[2] + ' ' + (D.sides ? D.say(100 * (gr[2] === D.sides[0][0] ? 1 - m : gr[2] === D.sides[1][0] ? m : Math.max(m, 1 - m))) + (gr[2] === D.sides[0][0] || gr[2] === D.sides[1][0] ? '' : ' with ' + D.sides[m > .5 ? 1 : 0][0]) : D.about(D.lo + (D.flip ? 1 - m : m) * (D.hi - D.lo))); seen = one * here; c.globalAlpha = seen; c.fillStyle = ink; c.beginPath(); c.moveTo(x, y + 3); c.lineTo(x - 6, y + 12); c.lineTo(x + 6, y + 12); c.fill(); c.font = '700 ' + small + FACE; flags.push({ x: x, w: c.measureText(str).width / 2, str: str, seen: seen, ink: ink });
    });
    /* two averages close together: their words move apart instead of covering each other */
    flags.sort(function (p, q) { return p.x - q.x; }).forEach(function (p) { p.at = clamp(p.x, p.w + 4, w - p.w - 4); }); if (flags.length > 1) { var p0 = flags[0], p1 = flags[1], lap = p0.at + p0.w + 12 - (p1.at - p1.w); if (lap > 0) { p0.at -= lap / 2; p1.at += lap / 2; var off = Math.max(0, p0.w + 4 - p0.at) - Math.max(0, p1.at - (w - p1.w - 4)); p0.at += off; p1.at += off; } }
    flags.forEach(function (p) { text(p.str, p.at, sy(G.floor) + 21, p.seen, p.ink, '700 ' + small + FACE); });
    tick.forEach(function (v) { word(D.say(D.sides ? Math.max(v, 100 - v) : v), clamp(sx(px(pos(v))), 14, w - 14), h - (phone ? 27 : 28) - low, one, co.muted, (small - 1) + FACE); });
    word(D.title, w / 2, h - 10, 1, co.muted, (small - 1) + FACE);
    if (D.sides) { text('\u2190 With ' + D.sides[0][0], 10, h - 10 - low, 1, o.hue(D.sides[0][1]), '700 ' + small + FACE, 'left'); text('With ' + D.sides[1][0] + ' \u2192', w - 10, h - 10 - low, 1, o.hue(D.sides[1][1]), '700 ' + small + FACE, 'right'); }   /* the two ends say whose side they are */
    /* the year, and how many are in the middle */
    var yr = D.layers[cur].name, head = phone ? 30 : 38; if (yr) text(yr, 10, 24, one, co.fg, '800 ' + head + FACE, 'left');
    var mid = Math.round(mix(G.mid[a][0], G.mid[b][0], f)), of = Math.round(mix(G.mid[a][1], G.mid[b][1], f)); middleNow = mid; if (D.percent) text(mid + ' of ' + of + (D.sides ? ' in the gray middle' : ' between 25% and 75%'), 11, head + 18, one, co.fg, '600 ' + small + FACE, 'left');
    var years = [];   /* where the year words of the view of all years stand: names keep off them */
    if (g <= .3) stand = []; else { trace(); beat++; var jump = Math.max(1, Math.round(L / (phone ? 6 : 11))); for (l = 0; l < L; l++) if (l === L - 1 || l % jump === 0 && l < L - jump * .6) {
      var ql = view3(0, l, 0, w, h), qr = view3(1, l, 0, w, h), left = ql[0] < qr[0] ? ql : qr, name = D.layers[l].name, yy = sy(left[1]) - 3, edge = sx(left[0]), half;
      c.font = '700 ' + (small - 1) + FACE; half = c.measureText(name).width / 2 + 2; if (!stand[l] || dt > 40 || (l + beat) % 3 === 0) { var to = edge - free(0, edge, yy - 9, yy + 9, half * 2 + 10, av, sx, sy, w, h); if (stand[l]) stand[l][1] = to; else stand[l] = [to, to]; } var G2 = stand[l], d2 = G2[1] - G2[0]; if (Math.abs(d2) < .4) G2[0] = G2[1]; else { G2[0] += d2 * (1 - Math.exp(-dt / 90)); moving = true; } edge -= G2[0];
      var yx = edge - 7 - half, room = clamp((yx - half + 4) / 8, 0, 1) * clamp((h - G.low - 14 - yy) / 8, 0, 1); if (room > 0) word(name, yx, yy, (g - .3) / .7 * room, co.fg, '700 ' + (small - 1) + FACE); years.push([yx - half, yy - 8, yx + half, yy + 8]); } }
    /* names: whoever stands farthest from their own group, toward the other one; in the view of all years, only the picked one */
    var list = [], v = D.layers[cur].v, dots = [], M = G.mean[cur]; marks.forEach(function (m) { if (m[3] > .3) dots.push([m[0], m[1], m[2], m[4]]); });
    marks.forEach(function (m) {
      var i = m[4], p = 0; if (also.has(i) && s.only) return; if (i === s.hot || also.has(i)) { if (g > .5 && m[5] !== lastYear(i)) return; p = i === s.hot ? 2000 : 1500; } else { if (s.only || g > .02 || !o.on(i) || v[i] !== v[i]) return; var own = groups.findIndex(function (z) { return z[1] === o.tint(i); }); if (groups.length >= 2 && own >= 0 && own < 2) { var u = pos(v[i]), far = Math.abs(u - M[own]) / Math.max(.08, Math.abs(M[own] - M[1 - own])); if ((u - M[own]) * (M[1 - own] - M[own]) > 0 && far > .2) p = 100 * far; } else if (groups.length < 2) { var u2 = G.x[cur][i]; p = 60 * Math.abs(u2 - .5) * 2; if (G.y[cur][i] > 0) p = 0; } }
      if (p) list.push({ id: i, x: m[0], y: m[1], r: m[2], p: p, text: o.name(i), ink: o.hue(o.tint(i)), big: p >= 1000, sides: m[0] < w * .55 ? [0, 2] : [1, 2], hold: goT === null || p >= 1000 || Math.abs(t - Math.round(t)) < .1, speed: 0, busy: 3, stay: p >= 1000 });
    });
    ghosts.forEach(function (p, z) { for (var n = 0; n < 6; n++) dots.push([p[0], p[1] - (n % 2 ? p[2] + 9 : 0), p[2], -2 - z]); });   /* other names count a ghost and its year as six dots, too many to cover; the picked ones may still pass */
    list.sort(function (p, q) { return q.p - p.p; }); if (names.draw(c, list.slice(0, 40), { w: w, h: g > .5 ? h - 24 - G.low : G.floor + 4, dpr: s.dpr, now: s.now, phone: phone, fg: co.fg, bg: co.bg, cap: phone ? 6 : 12, dots: dots, keepOff: [[0, 0, phone ? 200 : 250, head + 28], [w - 110, 0, w, 46]].concat(years) })) moving = true;
    held = [[], years, g]; if (s.only && also.size && flagged(c, text, also, w, h, dt, g, one, co, phone, sx, sy, av, years)) moving = true;
    c.globalAlpha = 1; return moving;
  }
  /* The farthest that anything reaches to the left (k = 0) between two heights, or up (k = 1) between two places from side to side, starting at `best` and looking no farther than `reach`: dots, the lines from year to year and the averages. */
  var plain = new Float32Array(0);   /* the dots of the frame as plain numbers (x, y, size; not a number where there is none): read many times a frame, so kept side by side */
  function trace() { var N = D.layers.length * o.n * 3, i, p; if (plain.length !== N) plain = new Float32Array(N); for (i = 0; i < N; i += 3) { p = spots[i / 3]; plain[i] = p ? p[0] : NaN; plain[i + 1] = p ? p[1] : NaN; plain[i + 2] = p ? p[2] : 0; } }
  function free(k, best, b1, b2, reach, av, sx, sy, w, h) {
    var j = 1 - k, L = D.layers.length, n = o.n, from = best - reach, l, line = function (p, q) { if (!p || !q || p[k] > best && q[k] > best || p[k] < from && q[k] < from) return; var a = p[j], b = q[j], u1 = 0, u2 = 1, d = b - a; if (Math.abs(d) < .01) { if (a < b1 || a > b2) return; } else { u1 = Math.max(0, Math.min((b1 - a) / d, (b2 - a) / d)); u2 = Math.min(1, Math.max((b1 - a) / d, (b2 - a) / d)); if (u1 > u2) return; } var m = Math.min(p[k] + (q[k] - p[k]) * u1, p[k] + (q[k] - p[k]) * u2); if (m < best && m > from) best = m; };
    for (var X = plain, i = 0, back = 3 * n, end = 3 * L * n; i < end; i += 3) { var x = X[i + k], y = X[i + j], z = X[i + 2]; if (x !== x) continue;   /* nearly every dot and line is turned away here, before any reckoning */
      if (x - z < best && x - z > from && y + z > b1 && y - z < b2) best = x - z; if (i < back) continue;
      var u = X[i - back + k], v = X[i - back + j]; if ((x < best || u < best) && !(y < b1 && v < b1 || y > b2 && v > b2)) line([X[i - back], X[i - back + 1]], [X[i], X[i + 1]]); }
    av.forEach(function (A) { var was = null; for (l = 0; l < L; l++) { if (A.mean[l] === null) { was = null; continue; } var q = view3(A.mean[l], l, 0, w, h), now = [sx(q[0]) - 2, sy(q[1])]; if (was) line(was, now); was = now; } });
    return best;
  }
  /* The names a tour follows never lie on dots or lines. In one year they hang on two lanes of their own above every stack, each with a line down to its dot; the lanes and sides are chosen so that no line runs through a name.
     In the view of all years they stand below the last row; one that ended in an earlier year hangs above everything instead, on a line up from where it ended. A change of lane, side or height is a glide. */
  var stand = [], beat = 0;   /* how far each year stands from its row: looked up for a third of the years each frame, and followed smoothly */
  var hung = new Map(), held = [[], [], 0];   /* where the followed names and the years stand on screen, and how far into the view of all years */
  /* how many dots lie under them: 0 is what the tours promise (read by the tests) */
  function under() { var c = 0, cur = Math.round(t); held[0].concat(held[1]).forEach(function (b) { spots.forEach(function (p, q) { if (p && (held[2] > .5 || Math.floor(q / o.n) === cur) && p[0] + p[2] > b[0] && p[0] - p[2] < b[2] && p[1] + p[2] > b[1] && p[1] - p[2] < b[3]) c++; }); }); return { names: held[0].length, years: held[1].length, dots: c }; }
  function flagged(c, text, also, w, h, dt, g, one, co, phone, sx, sy, av, years) {
    var list = [], size = phone ? 14 : 16, font = '700 ' + size + FACE, tiny = '500 ' + (size - 2) + FACE, L = D.layers.length, cur = Math.round(t), moving = false, e = 1 - Math.exp(-dt / 140), flat = clamp(1 - g * 2.5, 0, 1), deep = clamp((g - .6) * 2.5, 0, 1); c.font = font;
    var stem = function (x, y1, y2, al) { c.lineCap = 'round'; [[4, co.bg, .8], [1.5, co.fg, .75]].forEach(function (pen) { c.lineWidth = pen[0]; c.strokeStyle = pen[1]; c.globalAlpha = pen[2] * al; c.beginPath(); c.moveTo(x, y1); c.lineTo(x, y2); c.stroke(); }); c.lineCap = 'butt'; };
    var put = function (s, x, y, al) { if (al > .5) held[0].push([x, y - 7, x + s.w, y + 7]); text(s.nm, x, y, al, co.fg, font, 'left'); if (s.tail) text(s.tail, x + s.at, y, al, o.hue(o.tint(s.i)), tiny, 'left'); };
    also.forEach(function (i) { var m = spots[(g > .5 ? lastYear(i) : cur) * o.n + i]; if (m && list.length < 3) { var two = names.split(o.name(i)), nm = two[0].length > 34 ? two[0].slice(0, 33) + '\u2026' : two[0], at = c.measureText(nm).width; if (two[1]) { c.font = tiny; at += 6; } list.push({ i: i, m: m, x: m[0], nm: nm, tail: two[1], at: at, w: at + (two[1] ? c.measureText(two[1]).width : 0) }); c.font = font; } }); hung.forEach(function (_, i) { if (!also.has(i)) hung.delete(i); }); if (!list.length) return false;
    list.sort(function (a, b) { return a.x - b.x; }); var n = list.length, best = null, low = 1e9, code;
    list.forEach(function (s) { s.h = hung.get(s.i); });
    var orders = n === 1 ? [[0]] : n === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2], [2, 1, 0], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1]];
    for (code = 0; code < 1 << n; code++) orders.forEach(function (lane) {   /* side 0: the name to the right of its line; 1: to the left. A line runs from its own lane down, so it can only cross the names on lower lanes. */
      var cost = 0; list.forEach(function (s, k) { var side = code >> k & 1, a = side ? s.x - 6 - s.w : s.x + 6; if (a < 4 || a + s.w > w - 4) cost += 1000; cost += side * 2; if (s.h) cost += (s.h.to !== side ? 5 : 0) + (s.h.up !== lane[k] ? 5 : 0); list.forEach(function (z, j) { if (lane[j] < lane[k] && z.x > a - 5 && z.x < a + s.w + 5) cost += 300; }); });
      if (cost < low) { low = cost; best = [code, lane]; } });
    list.forEach(function (s, k) {
      var side = best[0] >> k & 1, lane = best[1][k], H = s.h; if (!H) hung.set(s.i, H = { side: side, lane: lane, a: 0 }); H.to = side; H.up = lane; [['side', side], ['lane', lane], ['a', 1]].forEach(function (z) { var d = z[1] - H[z[0]]; if (Math.abs(d) < .004) H[z[0]] = z[1]; else { H[z[0]] += d * e; moving = true; } });
      var a = mix(s.x + 6, s.x - 6 - s.w, H.side), y = G.lane + 9 + H.lane * (n > 2 ? 14 : 20), end = s.m[1] - s.m[2] * 1.4 - 2;
      if (flat > .02 && end > y) stem(s.x, y - 7, end, flat * H.a);
      put(s, a, y, flat * H.a);
      var ended = lastYear(s.i) < L - 1, seen = deep * H.a * clamp((s.x + 4) / 10, 0, 1) * clamp((w + 4 - s.x) / 10, 0, 1);   /* zoomed in, a name whose place is out of the picture fades */
      if (deep > .02 && ended) {
        var left = clamp(s.x + 6, 4, w - 4 - s.w), over = free(1, s.m[1], Math.min(left, s.x) - 4, left + s.w + 4, 1e9, av, sx, sy, w, h); years.forEach(function (b) { if (b[0] < left + s.w + 4 && b[2] > left - 4 && b[3] > 0 && b[1] < over) over = b[1]; }); over = Math.min(over, s.m[1] - 20) - 14; seen *= clamp((over + 4) / 14, 0, 1); over = Math.max(12, over);
        if (H.up3 === undefined || Math.abs(H.up3 - over) < .3) H.up3 = over; else { H.up3 += (over - H.up3) * e; moving = true; }
        stem(s.x, H.up3 - 7, s.m[1] - s.m[2] - 2, seen); put(s, left, H.up3, seen);
      } else if (deep > .02) {   /* below the last row, toward the side where the row climbs away */
        var p = view3(0, L - 1, 0, w, h), z = view3(1, L - 1, 0, w, h); p = [sx(p[0]), sy(p[1])]; z = [sx(z[0]), sy(z[1])]; var climb = (z[1] - p[1]) / (z[0] - p[0] || 1), to = clamp(climb * 12, -1, 1), X = clamp(s.x - s.w / 2 - to * s.w / 2, 4, w - 4 - s.w), under = function (x) { return clamp(p[1] + climb * (x - p[0]), Math.min(p[1], z[1]), Math.max(p[1], z[1])); }, Y = Math.max(s.m[1], under(X), under(X + s.w)) + 17; list.slice(0, k).forEach(function (o) { if (o.X !== undefined && o.X + o.w + 8 > X && X + s.w + 8 > o.X && Math.abs(o.Y - Y) < 17) Y = o.Y + 17; }); s.X = X; s.Y = Y; put(s, X, Y, seen * clamp((h - G.low - 14 - Y) / 8, 0, 1)); }
    });
    return moving;
  }
  function lastYear(i) { for (var l = D.layers.length - 1; l >= 0; l--) if (D.layers[l].v[i] === D.layers[l].v[i]) return l; return -1; }
  function gap(l) { var g = o.groups(); if (!G || g.length < 2) return null; var m = G.mean[l]; return m[0] === null || m[1] === null ? null : Math.round(Math.abs(m[0] - m[1]) * 100); }
  function sentence() {
    if (!G || !D) return ''; var g = o.groups(), n = D.layers.length, l = Math.round(goT === null ? t : goT), both = g.length > 1 ? g[0][2] + ' and ' + g[1][2] : '';
    if (g.length > 1 && D.percent && gap(l) !== null) { if (wantAll && gap(0) !== null) return both + ' moved from ' + gap(0) + ' to ' + gap(n - 1) + ' points apart.'; return (D.layers[l].name ? 'In ' + D.layers[l].name + ', ' : '') + both + ' were ' + gap(l) + ' points apart on average.'; }
    return 'Every ' + o.word + ' lined up by ' + o.low(D.title) + '.';
  }
  return { data: data, under: under, redo: redo, paint: paint, sentence: sentence, names: names,
    hit: function (x, y) { var best = 324, k = -1; marks.forEach(function (m) { var d = (m[0] - x) * (m[0] - x) + (m[1] - y) * (m[1] - y); if (m[3] > .3 && d < best) { best = d; k = m[4]; } }); return k; },
    turn: function (dx, dy) { home = false; yaw = clamp(yaw + dx, -1.25, 1.25); tilt = clamp(tilt + dy, .12, 1.45); }, spun: function () { return yaw; }, home: function () { home = true; },
    every: function (on) { wantAll = on; play = false; if (!on) home = true; }, isAll: function () { return wantAll; },
    go: function (l, now) { play = false; if (now) { t = l; goT = null; } else { goT = Math.round(l); goA = t; goU = 0; } }, play: function (on) { play = on; if (on) { wantAll = false; if (t > D.layers.length - 1.01) t = 0; run = Math.round(t); if (t !== run) { goT = run; goA = t; goU = 0; waitT = 1300; } else { goT = null; waitT = 500; } } }, playing: function () { return play; },
    at: function () { return t; }, count: function () { return D ? D.layers.length : 0; }, layer: function (l) { return D.layers[l].name; }, facts: function () { return G && { middle: G.mid, gaps: D.layers.map(function (_, l) { return gap(l); }) }; } };
}
