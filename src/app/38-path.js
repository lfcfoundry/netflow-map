/*!
 * Netflow Map app, part 5b: Drag through time, a chart you steer with a finger. Each item is a dot placed by two numbers; the picked one shows its whole path, and dragging it along that path moves every dot through the years.
 * The idea is DimpVis (Kondo and Collins, 2014). Copyright (c) 2026 LFC Foundry. MIT License.
 */
/** What the table has for this chart. Wide: columns named by year ("Income 1990", "Income 1991"). Long: one row for each item and year. Null when it has neither. */
var PATHS = { key: '', shape: null };
function pathShape(which) {
  var key = S.gver + '|' + which; if (PATHS.key === key) return PATHS.shape;
  var cols = chartCols(which), rows = chartRows(which), by = {}, order = [], used = {}, shape = null;
  cols.forEach(function (c) { if (c.kind !== 'num') return; var m = /^(.*?)[\s_.-]*\b((?:1[5-9]|20)\d\d)\b[\s_.-]*(.*)$/.exec(c.name); if (!m) return; var k = (m[1] + (m[1] && m[3] ? ' ' : '') + m[3]).trim() || 'Value'; if (!by[k]) { by[k] = {}; order.push(k); } by[k][m[2]] = c.key; used[c.key] = 1; });
  order = order.filter(function (k) { return Object.keys(by[k]).length >= 3; });
  if (order.length) shape = { wide: true, what: order, col: by, plain: cols.filter(function (c) { return c.kind === 'num' && !used[c.key]; }) };
  else {
    var when = cols.filter(function (c) {
      if (rows.length < 6) return false; var seen = {}, n = 0, i, v, y; for (i = 0; i < rows.length; i++) { v = chartGet(rows[i], c.key); if (v === undefined || v === null || v === '') continue; y = whenOf(v); if (y === null) return false; if (!seen[v]) { seen[v] = 1; n++; } }
      return n >= 3 && n < rows.length * .8;
    });
    var who = cols.filter(function (c) { if (c.kind === 'num' || c.kind === 'date' || when.indexOf(c) >= 0) return false; var seen = new Set(); rows.forEach(function (r) { var v = chartGet(r, c.key); if (v !== undefined && v !== null && v !== '') seen.add(String(v)); }); return seen.size >= 2 && seen.size <= rows.length / 2; });
    var nums = cols.filter(function (c) { return c.kind === 'num' && when.indexOf(c) < 0; });
    if (when.length && who.length && nums.length) shape = { wide: false, when: when, who: who, plain: nums, what: nums.map(function (c) { return c.key; }) };
  }
  PATHS = { key: key, shape: shape }; return shape;
}
/** A year (1500 to 2099) or a date, as a number that sorts; null for anything else. */
function whenOf(v) { var s = String(v).trim(); if (/^(1[5-9]|20)\d\d$/.test(s)) return Number(s); if (!/^(1[5-9]|20)\d\d[-\/]\d\d?([-\/]\d\d?)?([T ].*)?$/.test(s)) return null; var t = Date.parse(s.length < 8 ? s.replace('/', '-') + '-01' : s); return t === t ? 1970 + t / 31556952000 : null; }
function pathFill(c) {
  var h0 = pathShape(c.rows); if (!h0 && !c.rowsPicked && pathShape(c.rows === 'nodes' ? 'edges' : 'nodes')) { c.rows = c.rows === 'nodes' ? 'edges' : 'nodes'; h0 = pathShape(c.rows); } if (!h0) return null;
  var has = function (k) { return h0.what.indexOf(k) >= 0; };
  if (c.px !== '*' && !has(c.px)) c.px = h0.what.length > 1 ? h0.what[0] : '*';
  if (!has(c.py) || c.py === c.px) c.py = h0.what.filter(function (k) { return k !== c.px; })[0] || h0.what[0];
  var sizes = h0.what.concat(h0.wide ? h0.plain.map(function (x) { return x.key; }) : []);
  if (c.ps !== '-' && sizes.indexOf(c.ps) < 0) c.ps = sizes.filter(function (k) { return k !== c.px && k !== c.py && /popul|people|size|total|members|sales|revenue/i.test(k); })[0] || '-';
  if (!h0.wide) { if (!h0.when.some(function (x) { return x.key === c.pt; })) c.pt = h0.when[0].key; if (!h0.who.some(function (x) { return x.key === c.pi; })) c.pi = h0.who[0].key; }
  return h0;
}
function sizeName(c, h0) { var x = h0.plain.filter(function (q) { return q.key === c.ps; })[0], t = (x ? x.name : c.ps).replace(/\s*\(.*\)$/, ''); return /^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
function pathData(c) {
  var h0 = pathFill(c); if (!h0) return null; var rows = chartRows(c.rows), num = function (v) { if (v === undefined || v === null || v === '') return NaN; v = Number(v); return isFinite(v) ? v : NaN; }, items = [], names, marks, i;
  if (h0.wide) {
    var X = c.px === '*' ? null : h0.col[c.px], Y = h0.col[c.py], Z = c.ps === '-' ? null : h0.col[c.ps] || c.ps; names = Object.keys(Y).filter(function (y) { return !X || X[y]; }).sort(); marks = names.map(Number);
    rows.forEach(function (r) {
      var a = { name: String(chartGet(r, 'label') === undefined ? chartGet(r, 'from') + ' to ' + chartGet(r, 'to') : chartGet(r, 'label')), tint: r.group || '', x: [], y: [], s: null };
      names.forEach(function (y, k) { a.x.push(X ? num(chartGet(r, X[y])) : marks[k]); a.y.push(num(chartGet(r, Y[y]))); }); if (Z) a.s = names.map(function (y) { return num(chartGet(r, typeof Z === 'string' ? Z : Z[y])); }); items.push(a);
    });
  } else {
    var at = {}, by = new Map(); rows.forEach(function (r) { var v = chartGet(r, c.pt); if (v !== undefined && v !== null && v !== '') at[String(v)] = whenOf(v); }); names = Object.keys(at).sort(function (p, q) { return at[p] - at[q]; }); marks = names.map(function (k) { return at[k]; }); var ix = {}; names.forEach(function (k, j) { ix[k] = j; });
    rows.forEach(function (r) {
      var w = chartGet(r, c.pi), k = ix[String(chartGet(r, c.pt))]; if (w === undefined || w === null || w === '' || k === undefined) return; w = String(w); var a = by.get(w); if (!a) { a = { name: w, tint: '', x: new Array(names.length).fill(NaN), y: new Array(names.length).fill(NaN), s: c.ps === '-' ? null : new Array(names.length).fill(NaN) }; by.set(w, a); items.push(a); }
      a.x[k] = c.px === '*' ? marks[k] : num(chartGet(r, c.px)); a.y[k] = num(chartGet(r, c.py)); if (a.s) a.s[k] = num(chartGet(r, c.ps));
    });
  }
  items = items.filter(function (a) { a.at = []; for (i = 0; i < names.length; i++) if (a.x[i] === a.x[i] && a.y[i] === a.y[i]) a.at.push(i); if (a.s) { var m = 0; a.s.forEach(function (v) { if (v > m) m = v; }); a.top = m; } return a.at.length; });
  return items.length && names.length > 1 ? { items: items, years: names, xName: c.px === '*' ? '' : c.px, yName: c.py, wide: h0.wide, title: S.graph.name || '', size: c.ps === '-' ? '' : 'Bigger dot: more ' + sizeName(c, h0) } : null;
}
/** The chart itself: its own canvas, a slider for the years, Play, and a list to pick from. */
function DragPath(host) {
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', D = null, yr = 0, sel = 0, G = null, names = NamePlates(), raf = 0, play = false, last = 0, goal = 0, gap = 1, still = matchMedia('(prefers-reduced-motion: reduce)'), drag = false, way = 1, fresh = true, guide = [], from = null, gkey = '', cost = [], key = '';
  var el = { k: h('div', { class: 'pth-of' }), h: h('h3'), p: h('p'), cv: h('canvas', { tabindex: '0', role: 'img' }), year: h('input', { type: 'range', min: '0', step: '0.05', 'aria-label': 'Year' }), play: h('button', { class: 'primary' }, 'Play'), who: h('select', { 'aria-label': 'Item to follow' }) };
  var root = h('div', { class: 'pth' }, [el.k, el.h, el.p, el.cv, h('div', { class: 'alk-years' }, [el.play, el.year]), h('div', { class: 'alk-years' }, [el.who])]); host.appendChild(root);
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function scale(lo, hi) { var log = lo > 0 && hi / lo > 40, a = log ? Math.log(lo) : lo, b = log ? Math.log(hi) : hi, pad = (b - a || Math.abs(a) || 1) * .05; a -= pad; b += pad; return { log: log, a: a, b: b, u: function (v) { return ((log ? Math.log(v) : v) - a) / (b - a); } }; }
  function ticks(s, most) {
    var out = [], lo = s.log ? Math.exp(s.a) : s.a, hi = s.log ? Math.exp(s.b) : s.b, e, v; if (s.log) { for (e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) { v = Math.pow(10, e); if (v >= lo && v <= hi) out.push(v); } if (out.length < 2) for (e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) [2, 5].forEach(function (m) { v = m * Math.pow(10, e); if (v >= lo && v <= hi) out.push(v); }); return out.sort(function (a, b) { return a - b; }); }
    var step = Math.pow(10, Math.floor(Math.log10((hi - lo) / most))), k = [1, 2, 5, 10].filter(function (m) { return (hi - lo) / (step * m) <= most; })[0] || 10; step *= k; for (v = Math.ceil(lo / step); v * step <= hi; v++) out.push(+(v * step).toPrecision(12)); return out;
  }
  function brief(v) { var a = Math.abs(v); return a >= 1e9 ? +(v / 1e9).toPrecision(3) + 'B' : a >= 1e6 ? +(v / 1e6).toPrecision(3) + 'M' : a >= 1000 ? Math.round(v).toLocaleString('en-US') : String(+v.toPrecision(3)); }
  function say(v) { var a = Math.abs(v); return a >= 100 ? Math.round(v).toLocaleString('en-US') : a >= 10 ? String(+v.toFixed(1)) : String(+v.toPrecision(2)); }
  /* a number between two years; an item with a gap on either side is not there */
  function at(a, t) { var i = Math.floor(t), f = t - i; if (f < .001 || i >= a.length - 1) return a[i]; return a[i] + (a[i + 1] - a[i]) * f; }
  function px(v) { return G.l + G.sx.u(v) * (G.w - G.l - G.r); }
  function py(v) { return G.h - G.b - G.sy.u(v) * (G.h - G.t - G.b); }
  function rad(a) { var v = a.s ? at(a.s, yr) : NaN; if (a.s && v !== v) v = a.top; return a.s ? Math.max(3, Math.sqrt(Math.max(0, v) / D.big) * G.most) : G.w < 600 ? 4.5 : 5.5; }
  function range(k) { var lo = Infinity, hi = -Infinity; D.items.forEach(function (a) { a.at.forEach(function (i) { var v = a[k][i]; if (v < lo) lo = v; if (v > hi) hi = v; }); }); return scale(lo, hi); }
  function data(d, k) {
    if (k === key) { size(); return; } var was = D && D.items[sel] && D.items[sel].name; key = k; D = d; D.big = 0; D.items.forEach(function (a) { if (a.s && a.top > D.big) D.big = a.top; }); D.sx = range('x'); D.sy = range('y'); if (!D.xName) { D.sx.log = false; }
    /* start with the item that was picked, or the one that travels farthest among those with the most years */
    sel = D.items.findIndex(function (a) { return a.name === was; }); if (sel < 0) { var best = -1, full = 0; D.items.forEach(function (a) { if (a.at.length > full) full = a.at.length; }); D.items.forEach(function (a, i) { if (a.at.length < full) return; var p = a.at[0], q = a.at[a.at.length - 1], m = Math.abs(D.sy.u(a.y[q]) - D.sy.u(a.y[p])) + (D.xName ? Math.abs(D.sx.u(a.x[q]) - D.sx.u(a.x[p])) : 0); if (m > best) { best = m; sel = i; } }); fresh = true; }
    put(el.k, d.title); yr = clamp(yr, 0, D.years.length - 1); if (fresh) yr = D.items[sel].at[0]; goal = yr; gap = Math.max(1, (D.years.length - 1) / 34); clear(el.who); D.items.map(function (a, i) { return [a.name, i]; }).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }).forEach(function (q) { el.who.appendChild(opt(q[1], q[0])); }); el.who.value = sel; el.year.max = D.years.length - 1; names.clear(); gkey = ''; size();
  }
  function size() {
    var w = root.clientWidth, dpr = Math.max(1, window.devicePixelRatio || 1), H = el.cv.clientHeight; if (!D || w < 60 || H < 60) return; w = el.cv.clientWidth;
    G = { w: w, h: H, dpr: dpr, l: 14, r: 14, t: 26, b: 42, sx: D.sx, sy: D.sy, most: clamp(Math.min(w, H) * .085, 16, 46) }; if (el.cv.width !== Math.round(w * dpr) || el.cv.height !== Math.round(H * dpr)) { el.cv.width = Math.round(w * dpr); el.cv.height = Math.round(H * dpr); }
    var c = el.cv.getContext('2d'); c.font = '13' + FACE; G.ty = ticks(D.sy, 5); G.l = 14 + Math.ceil(Math.max.apply(null, G.ty.map(function (v) { return c.measureText(brief(v)).width; }))); gkey = ''; wake();
  }
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0; if (!D || !G || !root.isConnected || root.hidden || S.tab !== 'charts') { play = false; word(); return; } var dt = Math.min(50, now - last || 16), moving = false; last = now;
    if (play) { yr += dt / Math.max(160, 9000 / D.years.length); if (yr >= D.years.length - 1) { yr = D.years.length - 1; play = false; word(); } moving = play; goal = yr; }
    else if (goal !== yr) { var d = goal - yr, most = (Math.abs(d) * .2 + .25 * gap) * Math.min(2, dt / 16); if (Math.abs(d) <= most) yr = goal; else { yr += d > 0 ? most : -most; moving = true; } }   /* small moves land at once; a long one (the finger crossed to another part of the path) slides there in about a tenth of a second, so no dot ever jumps */
    var t0 = performance.now(); if (draw(now)) moving = true; cost.push(performance.now() - t0); if (cost.length > 400) cost.shift(); say2(); if (moving) wake();
  }
  function draw(now) {
    var c = el.cv.getContext('2d'), s = getComputedStyle(document.documentElement), g = function (k) { return s.getPropertyValue(k).trim(); }, fg = g('--fg'), bg = g('--bg'), muted = g('--muted'), hue = g('--accent'), w = G.w, hh = G.h, phone = w < 600, me = D.items[sel], i, list = [], dots = [];
    c.setTransform(G.dpr, 0, 0, G.dpr, 0, 0); c.clearRect(0, 0, w, hh); c.textBaseline = 'alphabetic'; c.lineJoin = c.lineCap = 'round';
    var yt = D.years[Math.round(yr)], z = Math.min(w * (yt.length > 5 ? .13 : .26), hh * .36); c.globalAlpha = .09; c.fillStyle = fg; c.font = '800 ' + Math.round(z) + FACE; c.textAlign = 'right'; c.fillText(yt, w - G.r, hh - G.b - 12); c.globalAlpha = 1;
    c.font = '13' + FACE; c.lineWidth = 1; G.ty.forEach(function (v) { var y = Math.round(py(v)) + .5; c.globalAlpha = .25; c.strokeStyle = muted; c.beginPath(); c.moveTo(G.l, y); c.lineTo(w - G.r, y); c.stroke(); c.globalAlpha = 1; c.fillStyle = muted; c.textAlign = 'left'; c.fillText(brief(v), 4, y + 4); });
    var tx = D.xName ? ticks(D.sx, phone ? 4 : 8).map(function (v) { return [px(v), brief(v)]; }) : D.years.map(function (y, k) { return [px(D.items[0].x[k] === D.items[0].x[k] ? D.items[0].x[k] : Number(y)), y]; }), end = -99;
    tx.forEach(function (q) { var tw = c.measureText(q[1]).width, x = clamp(q[0] - tw / 2, G.l, w - tw - 4); if (!(x > end + 14)) return; end = x + tw; c.fillText(q[1], x, hh - G.b + 18); });
    c.fillStyle = fg; c.font = '600 13' + FACE; c.fillText(cut(c, '\u2191 ' + cap(D.yName), w - 20), 4, 14); c.textAlign = 'right'; var xn = D.xName ? cut(c, cap(D.xName) + ' \u2192', w - 20) : '', xw = c.measureText(xn).width; c.fillText(xn, w - 6, hh - 5); if (D.size) { c.textAlign = 'left'; c.fillStyle = muted; c.font = '13' + FACE; if (c.measureText(D.size).width + xw < w - 24) c.fillText(D.size, 4, hh - 5); }
    c.lineWidth = 1; D.items.forEach(function (a, k) { if (k === sel) return; var x = px(at(a.x, yr)), y = py(at(a.y, yr)); if (x !== x || y !== y) return; var r = rad(a); c.globalAlpha = D.items.length > 250 ? .32 : .45; c.fillStyle = muted; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.globalAlpha = .9; c.strokeStyle = bg; c.stroke(); dots.push([x, y, Math.min(r, 6), k]); list.push({ id: k, x: x, y: y, r: Math.min(r, 14) * (r > 14 ? .4 : 1), p: 1 + 10 * (a.s ? Math.sqrt(a.top / D.big) : Math.abs(D.sy.u(a.y[a.at[0]]) - .5)), text: a.name, big: false, speed: 0, busy: 3, hold: !play && !drag || names.shown().indexOf(k) >= 0 }); });
    /* the path: all of it faint, the part already traveled strong */
    var sx = px(at(me.x, yr)), sy = py(at(me.y, yr)), run = function (to) { c.beginPath(); var on = false; for (var k = 0; k < D.years.length && k <= to; k++) { if (me.x[k] !== me.x[k] || me.y[k] !== me.y[k]) { on = false; continue; } c[on ? 'lineTo' : 'moveTo'](px(me.x[k]), py(me.y[k])); on = true; } if (to < 1e6 && sx === sx && sy === sy && on) c.lineTo(sx, sy); c.stroke(); };
    c.strokeStyle = hue; c.lineWidth = 5; c.globalAlpha = .3; run(1e9); c.globalAlpha = 1; run(yr); var off = [], m = me.at, tag = function (k) { var x = px(me.x[k]), y = py(me.y[k]), str = D.years[k]; if (Math.hypot(x - sx, y - sy) < 34) return; c.font = '700 13' + FACE; var tw = c.measureText(str).width, X = x + 10 + tw > w ? x - 10 - tw : x + 10; c.textAlign = 'left'; c.lineWidth = 4; c.strokeStyle = bg; c.strokeText(str, X, y + 5); c.fillStyle = hue; c.fillText(str, X, y + 5); off.push([X - 2, y - 9, X + tw + 2, y + 9]); };
    tag(m[0]); if (m.length > 1) tag(m[m.length - 1]);
    if (sx === sx && sy === sy) { var r = Math.max(9, rad(me)); c.fillStyle = hue; c.beginPath(); c.arc(sx, sy, r, 0, 7); c.fill(); c.lineWidth = 2.5; c.strokeStyle = bg; c.stroke(); list.push({ id: sel, x: sx, y: sy, r: r, p: 2000, text: me.name, ink: hue, big: true, speed: 0, sides: [2, 0, 1, 3] }); dots.push([sx, sy, r, sel]); }
    list.sort(function (p, q) { return q.p - p.p; }); return names.draw(c, list.slice(0, phone ? 24 : 50), { w: w, h: hh - G.b, dpr: G.dpr, now: now, phone: phone, fg: fg, bg: bg, cap: phone ? 7 : 15, dots: dots, keepOff: off });
  }
  function cut(c, t, w) { if (c.measureText(t).width <= w) return t; while (t.length > 4 && c.measureText(t + '\u2026').width > w) t = t.slice(0, -1); return t + '\u2026'; }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function flat(t) { return /^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
  function put(e, t) { if (e.textContent !== t) e.textContent = t; }
  function say2() {
    var a = D.items[sel], k = Math.round(yr), k0 = a.at[0], y0 = D.years[k0], on = a.y[k] === a.y[k] && a.x[k] === a.x[k]; el.year.value = yr; el.year.setAttribute('aria-valuetext', D.years[k]);
    if (fresh) { put(el.h, 'Drag ' + a.name + ' along its path'); put(el.p, 'Slide it along the line and every dot moves through the years. ' + T('Click', 'Tap') + ' another to follow it.'); return; }
    if (!on) { put(el.h, a.name + ': no numbers for ' + D.years[k]); put(el.p, 'It has numbers from ' + y0 + ' to ' + D.years[a.at[a.at.length - 1]] + '.'); return; }
    var v = a.y[k], d = v - a.y[k0]; put(el.h, a.name + ', ' + D.years[k] + ': ' + flat(D.yName) + ' ' + say(v) + (k === k0 ? '' : say(Math.abs(d)) === '0' ? ', the same as in ' + y0 : (d > 0 ? ', up ' : ', down ') + say(Math.abs(d)) + ' since ' + y0)); put(el.p, D.xName ? cap(D.xName) + ' ' + say(a.x[k]) + (k === k0 ? '.' : ', ' + (say(a.x[k]) === say(a.x[k0]) ? 'the same as' : a.x[k] > a.x[k0] ? 'up from ' + say(a.x[k0]) : 'down from ' + say(a.x[k0])) + ' in ' + y0 + '.') : 'From ' + say(a.y[k0]) + ' in ' + y0 + '.');
  }
  function word() { put(el.play, play ? 'Stop' : 'Play'); }
  function halt() { play = false; word(); }
  function set(v) { fresh = false; goal = clamp(v, 0, D.years.length - 1); if (still.matches) yr = goal; wake(); }
  /* The finger follows a tidied path: wiggles under 5 pixels are dropped and big turns stay, so the year does not jump about. */
  function tidy() {
    var k = sel + '|' + G.w + '|' + G.h; if (k === gkey) return; gkey = k; var a = D.items[sel], P = a.at.map(function (i) { return [px(a.x[i]), py(a.y[i]), i]; }), keep = [0, P.length - 1];
    (function go(p, q) { var m = 0, mi = 0, dx = P[q][0] - P[p][0], dy = P[q][1] - P[p][1], l = dx * dx + dy * dy; for (var i = p + 1; i < q; i++) { var f = l ? clamp(((P[i][0] - P[p][0]) * dx + (P[i][1] - P[p][1]) * dy) / l, 0, 1) : 0, e = Math.hypot(P[i][0] - P[p][0] - f * dx, P[i][1] - P[p][1] - f * dy); if (e > m) { m = e; mi = i; } } if (m > 5) { keep.push(mi); go(p, mi); go(mi, q); } })(0, P.length - 1);
    keep.sort(function (p, q) { return p - q; }); guide = keep.map(function (i) { return P[i]; });
    /* along each straight piece, the years fall where the real path has them, not evenly */
    guide.forEach(function (A, k) { if (k === guide.length - 1) return; var B = guide[k + 1], dx = B[0] - A[0], dy = B[1] - A[1], l = dx * dx + dy * dy, f = 0, L = [[0, A[2]]]; for (var i = keep[k] + 1; i < keep[k + 1]; i++) { f = Math.max(f, l ? clamp(((P[i][0] - A[0]) * dx + (P[i][1] - A[1]) * dy) / l, 0, 1) : 0); L.push([f, P[i][2]]); } L.push([1, B[2]]); A[3] = L; });
  }
  function timeOn(L, f) { var i = 1; while (i < L.length - 1 && L[i][0] < f) i++; var p = L[i - 1], q = L[i], d = q[0] - p[0]; return d > 1e-6 ? p[1] + (q[1] - p[1]) * clamp((f - p[0]) / d, 0, 1) : f >= q[0] ? q[1] : p[1]; }
  /* The place on the path that fits the finger: close to it, and no farther along the path than the finger itself has moved, going on in the same direction where the path doubles back. */
  function near(x, y, any) {
    tidy(); var b = 1e9, bt = goal, s = 0, S0 = 0, k, L = [0]; for (k = 0; k < guide.length - 1; k++) { s += Math.hypot(guide[k + 1][0] - guide[k][0], guide[k + 1][1] - guide[k][1]); L.push(s); }
    if (!any) for (k = 0; k < guide.length - 1; k++) if (goal >= guide[k][2] && (goal <= guide[k + 1][2] || k === guide.length - 2)) { S0 = L[k] + part(guide[k][3], goal) * (L[k + 1] - L[k]); break; }
    var gone = from ? Math.hypot(x - from[0], y - from[1]) : 0;
    for (k = 0; k < guide.length - 1; k++) {
      var A = guide[k], B = guide[k + 1], bx = B[0] - A[0], by = B[1] - A[1], q = bx * bx + by * by, f = q ? clamp(((x - A[0]) * bx + (y - A[1]) * by) / q, 0, 1) : 0, ex = x - A[0] - f * bx, ey = y - A[1] - f * by, t = timeOn(A[3], f), e = ex * ex + ey * ey;
      if (!any) { var d = L[k] + f * (L[k + 1] - L[k]) - S0, o = Math.max(0, Math.abs(d) - gone * 2 - 8); e += Math.min(400, o * o * .3) + (d * way < -.5 ? 20 : 0) + Math.min(60, Math.pow((t - goal) / gap, 2) * .5); }
      if (e < b) { b = e; bt = t; }
    }
    from = [x, y]; return bt;
  }
  function part(L, t) { for (var i = 1; i < L.length; i++) if (t <= L[i][1]) return L[i - 1][0] + (L[i][0] - L[i - 1][0]) * (t - L[i - 1][1]) / (L[i][1] - L[i - 1][1] || 1); return 1; }
  function pos(e) { var r = el.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function hit(x, y) { var b = -1, bd = 14; D.items.forEach(function (a, i) { var e = Math.hypot(px(at(a.x, yr)) - x, py(at(a.y, yr)) - y); if (!(e === e)) return; e -= Math.min(rad(a), 14); if (i === sel) e -= 10; if (e < bd) { bd = e; b = i; } }); return b; }
  el.cv.addEventListener('pointerdown', function (e) {
    if (!D || !G) return; halt(); var p = pos(e), i = hit(p[0], p[1]), a = D.items[sel], t = near(p[0], p[1], true), on = Math.hypot(px(at(a.x, t)) - p[0], py(at(a.y, t)) - p[1]) < 18; try { el.cv.setPointerCapture(e.pointerId); } catch (err) {}
    if (i >= 0 && i !== sel && !on) { sel = i; el.who.value = i; fresh = false; } else if (on && i !== sel) { set(t); } drag = on || i >= 0; wake();
  });
  el.cv.addEventListener('pointermove', function (e) { if (!drag) return; var p = pos(e), t = near(p[0], p[1]); if (Math.abs(t - goal) > .05) way = t > goal ? 1 : -1; set(t); });
  var up = function () { if (drag) { drag = false; wake(); } }; el.cv.addEventListener('pointerup', up); el.cv.addEventListener('pointercancel', up);
  el.cv.addEventListener('keydown', function (e) { var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d && D) { e.preventDefault(); halt(); set(Math.round(goal) + d); } });
  el.year.addEventListener('input', function () { halt(); set(Number(el.year.value)); });
  el.play.addEventListener('click', function () { if (!D) return; if (play) { halt(); return; } fresh = false; yr = goal; if (yr > D.years.length - 1.5) yr = D.items[sel].at[0]; play = true; last = 0; word(); wake(); });
  el.who.addEventListener('change', function () { sel = Number(el.who.value); fresh = false; wake(); });
  return { root: root, data: data, size: size, pick: function (n) { var i = D.items.findIndex(function (a) { return a.name === n; }); if (i >= 0) { sel = i; el.who.value = i; if (fresh) goal = yr = D.items[sel].at[0]; wake(); } }, state: function () { return { at: yr, year: D && D.years[Math.round(yr)], name: D && D.items[sel].name, items: D && D.items.length, years: D && D.years.length, head: el.h.textContent, playing: play, names: names.tally, cost: cost.slice(), have: D && D.items[sel].at, spot: function (k) { var a = D.items[sel]; return [px(a.x[k]), py(a.y[k])]; } }; } };
}
/* 183 countries, 1990 to 2024, packed in the page with the votes; opens here. */
var COUNTRIES = [{ id: 'countries', title: 'Income and long lives, 1990 to 2024 (183 countries)', blurb: 'Income is output per person in constant international dollars; life expectancy is in years. Source: The World Bank, World Development Indicators, CC BY 4.0. In the Charts tab, drag a country along its path to move through the years.',
  load: function () { return ALIKE.unpack('nfm-votes-src').then(function (b) {
    var d = JSON.parse(new TextDecoder().decode(b))[5], l = d.countries, last = l[0][2].length - 1, seen = {}, edges = [];
    var nodes = l.map(function (c) { var a = { 'Population (millions)': c[1] }; c[2].forEach(function (v, k) { a['Income per person ' + (d.first + k)] = v; }); c[3].forEach(function (v, k) { a['Life expectancy ' + (d.first + k)] = v; }); return { id: c[0], label: c[0], group: '', valence: '', ghost: false, attrs: a }; });
    l.forEach(function (c, i) { l.map(function (e, j) { return [Math.hypot(Math.log(e[2][last] / c[2][last]), (e[3][last] - c[3][last]) / 8), j]; }).filter(function (q) { return q[1] !== i; }).sort(function (p, q) { return p[0] - q[0]; }).slice(0, 2).forEach(function (q) { var k = Math.min(i, q[1]) + '|' + Math.max(i, q[1]); if (seen[k]) return; seen[k] = 1; edges.push({ from: c[0], to: l[q[1]][0], label: '', weight: 1, kind: '', attrs: {} }); }); });
    return { graph: { name: 'Income and long lives, 1990 to 2024', start: 'Rwanda', nodes: nodes, edges: edges }, report: { format: 'built in', nodes: nodes.length, edges: edges.length, ghosts: 0, counts: {}, notes: ['Links join each country to the two closest to it in income and life expectancy in 2024.'] } }; }); },
  after: function () { S.V.chart = Object.assign({}, CHART_DEFAULT, { type: 'path', rows: 'nodes', rowsPicked: true, px: 'Income per person', py: 'Life expectancy', ps: 'Population (millions)' }); saveView(); showTab('charts'); setTimeout(function () { if (CHT.path) CHT.path.pick('Rwanda'); }, 60); } }];
