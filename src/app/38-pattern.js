/*!
 * Netflow Map app, part 5b: Line up the pattern, a chart you steer with a finger. The numbers of a column wind around a dial in order, colored by size. Dragging sideways changes how many fit in one turn; when that matches a pattern that repeats, the colors line up.
 * It builds on time series on spirals (Weber, Alexa and Mueller, 2001). Copyright (c) 2026 LFC Foundry. MIT License.
 */
/* ---- times as they are written in tables, in milliseconds (read as UTC, so no hour is lost or doubled) ---- */
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], HOUR = 3600000, DAY = 86400000;
function clockOf(s, dayFirst) {
  s = String(s).trim(); var m = /^(\d{4})(?:[-\/](\d\d?)(?:[-\/](\d\d?)(?:[T ]+(\d\d?)(?::(\d\d))?(?::(\d\d)(?:\.\d+)?)?\s*(?:Z|UTC|[+-]\d\d:?\d\d)?)?)?)?$/.exec(s), y, mo, d, hh = 0, mi = 0, se = 0;
  if (m) { y = +m[1]; if (y < 1500 || y > 2200) return NaN; mo = m[2] ? +m[2] : 1; d = m[3] ? +m[3] : 1; hh = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); }
  else {
    m = /^(\d\d?)[\/.-](\d\d?)[\/.-](\d{4}|\d\d)(?:,?\s+(\d\d?):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*([AaPp][Mm])?)?$/.exec(s);
    if (m) { y = +m[3]; if (m[3].length === 2) y += y < 70 ? 2000 : 1900; mo = +m[dayFirst ? 2 : 1]; d = +m[dayFirst ? 1 : 2]; hh = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); if (m[7]) hh = hh % 12 + (/p/i.test(m[7]) ? 12 : 0); }
    else { if (!/^(?:\d\d?[ -])?[A-Za-z]{3,9}\.?[ ,-]+(?:\d\d?,?[ -]+)?\d{4}$/.test(s)) return NaN; var t = Date.parse(s.replace(/-/g, ' ') + ' UTC'); return t; }
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 24 || mi > 59 || se > 60) return NaN; return Date.UTC(y, mo - 1, d, hh, mi, se);
}
function dayFirstIn(list) { return list.some(function (v) { var m = /^(\d\d?)[\/.-]\d\d?[\/.-]\d\d/.exec(String(v).trim()); return m && +m[1] > 12; }); }
function plainNum(v) { if (typeof v === 'number') return v; if (v === undefined || v === null) return NaN; v = String(v).trim(); if (!v) return NaN; var n = Number(v); return n === n ? n : /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v) ? Number(v.replace(/,/g, '')) : NaN; }
/** The number columns and the time columns of the items or of the links. A plain table of times and numbers comes in as links from a time to a number, so From and To count too. */
var RUNS = { key: '', shape: null };
function runShape(which) {
  var key = S.gver + '|' + which; if (RUNS.key === key) return RUNS.shape;
  var rows = chartRows(which), n = rows.length, step = Math.max(1, Math.floor(n / 240)), nums = [], times = [], m = which === 'edges' && S.imp && S.imp.res && S.imp.res.mapping && S.imp.res.mapping.mode === 'edges' ? S.imp.res.mapping : null, shape = null;
  if (n >= 12) chartCols(which).forEach(function (c) {
    if (which === 'edges' && c.key === 'weight' && !S.prof.edges.some(function (x) { return x.key === 'weight'; })) return;
    var full = 0, num = 0, seen = new Set(), list = [], i, v; for (i = 0; i < n; i += step) { v = chartGet(rows[i], c.key); if (v === undefined || v === null || v === '') continue; full++; list.push(v); seen.add(String(v)); if (plainNum(v) === plainNum(v)) num++; }
    if (full < 3) return; var df = dayFirstIn(list), t = list.filter(function (v) { var x = clockOf(v, df); return x === x; }).length, name = m && (c.key === 'from' || c.key === 'to') && m.cols[c.key] !== undefined ? m.headers[m.cols[c.key]] : c.name, o = { key: c.key, name: name };
    if (t >= full * .95 && seen.size > 2) times.push(o); else if (num >= full * .9 && seen.size > 1) nums.push(o);
  });
  if (nums.length) shape = { nums: nums, times: times };
  RUNS = { key: key, shape: shape }; return shape;
}
function runFill(c) {
  var s = runShape(c.rows); if (!s && !c.rowsPicked) { var o = c.rows === 'nodes' ? 'edges' : 'nodes'; if (runShape(o)) { c.rows = o; s = runShape(o); } } if (!s) return null;
  var has = function (l, k) { return l.some(function (x) { return x.key === k; }); };
  if (c.ft !== '-' && !has(s.times, c.ft)) c.ft = s.times.length ? s.times[0].key : '-';
  if (!has(s.nums, c.fv)) { var climbs = function (x) { var rs = chartRows(c.rows), up = 0, i, n = Math.min(rs.length, 60); for (i = 1; i < n; i++) if (plainNum(chartGet(rs[i], x.key)) - plainNum(chartGet(rs[i - 1], x.key)) === 1) up++; return up >= n - 2; };   /* a column that only counts the rows is not worth drawing */
    c.fv = (s.nums.filter(function (x) { return !climbs(x); })[0] || s.nums[0]).key; }
  return s;
}
/** The numbers in order, one place for each step of time (NaN where nothing was written), with what a step is. */
function runData(c) {
  var s = runFill(c); if (!s) return null; var rows = chartRows(c.rows), n = rows.length, i, x, v = new Float64Array(n), t = null, find = function (l, k) { return (l.filter(function (q) { return q.key === k; })[0] || {}).name || k; };
  for (i = 0; i < n; i++) v[i] = plainNum(chartGet(rows[i], c.fv));
  var out = { v: v, unit: 'row', ms: 0, t0: 0, pad: 0, name: find(s.nums, c.fv), when: c.ft === '-' ? '' : find(s.times, c.ft), title: S.graph.name || '', twice: false };
  if (c.ft !== '-') { t = new Float64Array(n); var some = []; for (i = 0; i < n; i += Math.max(1, n >> 9)) some.push(chartGet(rows[i], c.ft)); var df = dayFirstIn(some); for (i = 0; i < n; i++) { x = chartGet(rows[i], c.ft); t[i] = x === undefined || x === null || x === '' ? NaN : clockOf(x, df); } }
  if (!t) return out;
  var u = Array.from(new Set(t)).filter(function (q) { return q === q; }).sort(function (a, b) { return a - b; }); if (u.length < 8) return out; out.twice = u.length < n * .98;
  var gaps = new Map(), most = 0, ms = 0; for (i = 1; i < u.length; i++) { var d = u[i] - u[i - 1], k = (gaps.get(d) || 0) + 1; gaps.set(d, k); if (k > most) { most = k; ms = d; } }
  var mid = u.map(function (q, j) { return j ? q - u[j - 1] : 0; }).slice(1).sort(function (a, b) { return a - b; })[(u.length - 1) >> 1] / DAY, one = new Date(u[0]), dom = one.getUTCDate(), sameDay = u.every(function (q) { return new Date(q).getUTCDate() === dom && q % DAY === u[0] % DAY; }), place;
  var mon = function (q) { var e = new Date(q); return e.getUTCFullYear() * 12 + e.getUTCMonth(); }, m0 = mon(u[0]);
  if (sameDay && mid > 27 && mid < 32) { out.unit = 'month'; place = function (q) { return mon(q) - m0; }; out.pad = one.getUTCMonth(); }
  else if (sameDay && mid > 88 && mid < 93) { out.unit = 'quarter'; place = function (q) { return Math.round((mon(q) - m0) / 3); }; out.pad = Math.floor(one.getUTCMonth() / 3); }
  else if (sameDay && mid > 364 && mid < 367) { out.unit = 'year'; place = function (q) { return Math.round((mon(q) - m0) / 12); }; }
  else {
    out.unit = ms === HOUR ? 'hour' : ms === DAY ? 'day' : ms === 7 * DAY ? 'week' : ms === 60000 ? 'minute' : ms === 1000 ? 'second' : 'step'; out.ms = ms; place = function (q) { return Math.round((q - u[0]) / ms); };
    /* the first row starts on a Monday, or at midnight, so days and weeks sit under each other from the left edge */
    var wk = ((u[0] / DAY + 3) % 7 + 7) % 7 * DAY, md = (u[0] % DAY + DAY) % DAY; if (ms <= DAY && DAY % ms === 0) out.pad = wk / ms <= 400 ? Math.round(wk / ms) : md / ms <= 400 ? Math.round(md / ms) : 0;
  }
  out.t0 = u[0]; var len = place(u[u.length - 1]) + 1; if (len > Math.max(4000, u.length * 6) || len > 4e6) { out.unit = 'row'; out.ms = 0; out.pad = 0; var ord = Array.from(t.keys()).filter(function (j) { return t[j] === t[j]; }).sort(function (a, b) { return t[a] - t[b]; }); out.v = Float64Array.from(ord, function (j) { return v[j]; }); return out; }
  var sum = new Float64Array(len), cnt = new Uint32Array(len); for (i = 0; i < n; i++) if (t[i] === t[i] && v[i] === v[i]) { var at = place(t[i]); sum[at] += v[i]; cnt[at]++; }
  for (i = 0; i < len; i++) sum[i] = cnt[i] ? c.agg === 'mean' ? sum[i] / cnt[i] : sum[i] : NaN; out.v = sum; return out;
}
/** Row widths worth stopping at: each lines up clearly better than every narrower one and than its neighbors. Works in small bites so the page never waits; done(list) at the end. */
function findRuns(q, max, done, far) {
  /* a slow rise or fall says nothing about a pattern: take away the average of the numbers around each one first */
  var more = [], full = q.length, H = Math.max.apply(null, [max].concat(far || [])), i;
  /* a very long table is read in 4 stretches spread from its start to its end, so a pattern that starts late counts too; each stretch keeps its true place (at) */
  var many = full > 80000 ? 4 : 1, n = many > 1 ? 80000 : full, len = n / many, at = []; for (i = 0; i < many; i++) at.push(many > 1 ? Math.round(i * (full - len) / (many - 1)) : 0);
  if (many > 1) { var all = q; q = new Float64Array(n); at.forEach(function (a, k) { q.set(all.subarray(a, a + len), k * len); }); }
  var v = new Float64Array(n), sum = new Float64Array(n + 1), cnt = new Uint32Array(n + 1), w = 1, qs = [0], stop = false, tot = 0, N = 0;
  for (i = 0; i < n; i++) { var ok = q[i] === q[i]; sum[i + 1] = sum[i] + (ok ? q[i] : 0); cnt[i + 1] = cnt[i] + (ok ? 1 : 0); }
  for (i = 0; i < n; i++) { var from = i - i % len, a = Math.max(from, i - H), b = Math.min(from + len, i + H + 1), k = cnt[b] - cnt[a]; v[i] = q[i] === q[i] ? q[i] - (sum[b] - sum[a]) / k : NaN; if (v[i] === v[i]) { tot += v[i] * v[i]; N++; } }
  /* how well rows of w line up: how much of each row the average of the other rows foretells (so a chance likeness counts for nothing) */
  function score(w) {
    var S = new Float64Array(w), C = new Uint32Array(w), Z = new Float64Array(w), best = 0, k, j, i;
    /* from the sums alone: the squared misses of a column of c numbers, each guessed from the others, are (c / (c - 1))^2 times their spread around the average */
    function told(s, c, z) { var err = 0, all = 0, j, f; for (j = 0; j < w; j++) if (c[j] > 1) { f = c[j] / (c[j] - 1); err += f * f * (z[j] - s[j] * s[j] / c[j]); all += z[j]; } return all ? 1 - err / all : 0; }
    for (k = 0; k < many; k++) {
      var s = new Float64Array(w), c = new Uint32Array(w), z = new Float64Array(w), end = (k + 1) * len; for (i = k * len, j = at[k] % w; i < end; i++) { var x = v[i]; if (x === x) { s[j] += x; z[j] += x * x; c[j]++; } if (++j === w) j = 0; }
      if (many === 1) return told(s, c, z); best = Math.max(best, told(s, c, z)); for (j = 0; j < w; j++) { S[j] += s[j]; C[j] += c[j]; Z[j] += z[j]; }
    }
    return Math.max(best, told(S, C, Z));   /* a pattern that fills only one stretch of a long table is found as well */
  }
  (function bite() {
    if (stop) return; var t = performance.now(); while (w <= max + 1 && performance.now() - t < 6) { qs[w] = N && tot ? score(w) : 0; w++; }
    if (w <= max + 1) { setTimeout(bite, 0); return; }
    if (far && far.length) { var e = far.shift(); qs[e] = N && tot ? score(e) : 0; qs[Math.round(e * .93)] = score(Math.round(e * .93)); more.push(e); setTimeout(bite, 0); return; }
    var out = [], top = .1; for (i = 2; i <= max; i++) if (qs[i] > top + .03 && qs[i] > qs[i - 1] && qs[i] > qs[i + 1]) { top = qs[i]; out.push(i); }
    more.forEach(function (e) { if (qs[e] > top + .03 && qs[e] > qs[Math.round(e * .93)]) { top = qs[e]; out.push(e); } });
    if (out.length && n < 8000) return doubt(out); finish(out);
  })();
  /* a part of the real thing (every 8 hours, when the day tells far more) is not worth a stop */
  function finish(out) { done(out.filter(function (p) { return !out.some(function (r) { return r > p && r % p === 0 && qs[r] > qs[p] * 1.5; }); }), qs); }
  /* Numbers that bounce or sway on their own line up for a while by chance. So make up 39 tables that hang together from one number to the next as this one does but repeat nothing, and keep only the widths that beat the best width of at least 38 of them. */
  function doubt(out) {
    var real = v, c0 = 0, c1 = 0, c2 = 0, i, seed = 7, made = 0, high = 0, need = 39, lost = out.map(function () { return 0; });
    for (i = 2; i < n; i++) if (real[i] === real[i] && real[i - 1] === real[i - 1] && real[i - 2] === real[i - 2]) { c0 += real[i] * real[i]; c1 += real[i] * real[i - 1]; c2 += real[i] * real[i - 2]; }
    if (!c0) return finish(out); var r1 = c1 / c0, r2 = c2 / c0, d = 1 - r1 * r1, A = d > 1e-9 ? r1 * (1 - r2) / d : r1, B = d > 1e-9 ? (r2 - r1 * r1) / d : 0;
    function rnd() { seed = seed + 0x6d2b79f5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
    function live(top) { return out.some(function (p, k) { return lost[k] < 2 && qs[p] > top; }); }
    (function next() {
      if (stop) return; var t = performance.now();
      while (made < need && live(-1) && performance.now() - t < 6) {
        var u = new Float64Array(n), a = 0, b = 0, x, j, top = 0; for (j = -200; j < n; j++) { x = A * a + B * b + Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.283185 * rnd()); b = a; a = x; if (j >= 0) u[j] = real[j] === real[j] ? x : NaN; }
        v = u; for (j = 2; j <= max && live(top); j++) top = Math.max(top, score(j)); for (j = 0; j < more.length && live(top); j++) top = Math.max(top, score(more[j])); v = real;
        for (j = 0; j < out.length; j++) if (qs[out[j]] <= top) lost[j]++; made++; high = Math.max(high, top); if (made === 5 && out.every(function (p) { return qs[p] > high * 2; })) need = made;   /* twice as good as the best of five: clear enough */
      }
      if (made < need && live(-1)) setTimeout(next, 0); else finish(out.filter(function (p, k) { return lost[k] < 2; }));
    })();
  }
  return function () { stop = true; };
}
/** The chart itself. */
function LineUpRuns(host, keep) {
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', D = null, G = null, w = 20, goal = 20, raf = 0, last = 0, key = '', max = 40, top = 40, far = [], peaks = null, ask = false, none = false, Q = null, lo = 0, hi = 1, gaps = false, stop = null, drag = null, fresh = true, glide = null, cost = [], told = null, still = matchMedia('(prefers-reduced-motion: reduce)'), tipT = 0, mark = null;
  var el = { k: h('div', { class: 'pth-of' }), h: h('h3'), p: h('p'), cv: h('canvas', { tabindex: '0', role: 'img' }), less: h('button', { 'aria-label': 'One fewer in a row' }, '\u2212'), more: h('button', { 'aria-label': 'One more in a row' }, '+'), go: h('button', { class: 'primary' }, 'Line it up for me'), tip: h('div', { class: 'charts-tip', hidden: true }) };
  var root = h('div', { class: 'pth run' }, [el.k, el.h, el.p, el.cv, h('div', { class: 'alk-years' }, [el.less, el.more, el.go]), el.tip]); host.appendChild(root);
  function put(e, t) { if (e.textContent !== t) e.textContent = t; }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function brief(v) { var a = Math.abs(v); return a >= 1e9 ? +(v / 1e9).toPrecision(3) + 'B' : a >= 1e6 ? +(v / 1e6).toPrecision(3) + 'M' : a >= 1000 ? Math.round(v).toLocaleString('en-US') : String(+v.toPrecision(3)); }
  function dateAt(i) { i -= D.pad; var e; if (D.ms) return new Date(D.t0 + i * D.ms); e = new Date(D.t0); return new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + i * (D.unit === 'month' ? 1 : D.unit === 'quarter' ? 3 : 12), 1)); }
  function hourOf(d) { var a = d.getUTCHours(), m = d.getUTCMinutes(); return (a % 12 || 12) + (m ? ':' + (m < 10 ? '0' : '') + m : '') + (a < 12 ? ' AM' : ' PM'); }
  function dayOf(d) { return DAYS[(d.getUTCDay() + 6) % 7]; }
  function stamp(i, short) { var d = dateAt(i), md = MONTHS[d.getUTCMonth()].slice(0, 3); return D.unit === 'year' ? String(d.getUTCFullYear()) : D.unit === 'month' || D.unit === 'quarter' ? md + ' ' + d.getUTCFullYear() : (short ? '' : dayOf(d).slice(0, 3) + ', ') + md + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() + (short || D.ms >= DAY ? '' : ', ' + hourOf(d)); }
  function range() { var a = stamp(D.pad, true), b = stamp(D.pad + D.v.length - 1, true); return a === b ? a : (a.slice(-6) === b.slice(-6) && a.length > 6 ? a.slice(0, -6) : a) + ' to ' + b; }
  /** What a row of W numbers spans: { what: 'day' | 'week' | 'year' | '', say, times }. */
  function span(W) {
    var many = function (n, one) { return n === 1 ? 'one ' + one : n + ' ' + one + 's'; }, x, r = { what: '', times: 1, say: many(W, D.unit === 'step' || D.unit === 'row' ? 'number' : D.unit) };
    if (D.unit === 'month' || D.unit === 'quarter') { x = W / (D.unit === 'month' ? 12 : 4); if (x === Math.floor(x)) r = { what: 'year', times: x, say: many(x, 'year') }; }
    else if (D.ms) { x = W * D.ms; if (x % (7 * DAY) === 0 && D.ms < 7 * DAY) r = { what: 'week', times: x / (7 * DAY), say: many(x / (7 * DAY), 'week') }; else if (x % DAY === 0 && D.ms < DAY) r = { what: 'day', times: x / DAY, say: many(x / DAY, 'day') }; else if (x === HOUR && D.ms < HOUR) r = { what: 'hour', times: 1, say: 'one hour' }; else if (Math.abs(x / DAY - 365) < Math.max(1.1, D.ms / DAY / 2 + .5)) r = { what: 'year', times: 1, say: 'one year', about: true }; }
    return r;
  }
  function placeName(i, s, W) { var d = dateAt(i); if (s.times === 1) { if (s.what === 'day') return 'around ' + hourOf(new Date(Math.round(d.getTime() / HOUR) * HOUR)); if (s.what === 'week') return 'on ' + dayOf(d); if (s.what === 'year') return 'in ' + (D.unit === 'quarter' ? 'the ' + ['first', 'second', 'third', 'last'][Math.floor(d.getUTCMonth() / 3)] + ' quarter' : MONTHS[d.getUTCMonth()]); } return 'at place ' + (i % W + 1) + ' of ' + W; }
  function best(from) { if (!peaks || !peaks.length) return 0; return peaks[(peaks.indexOf(Math.round(from)) + 1) % peaks.length]; }
  function lined(W) { if (!peaks) return 0; for (var i = peaks.length - 1; i >= 0; i--) if (W === peaks[i]) return 1; for (i = 0; i < peaks.length; i++) if (W % peaks[i] === 0) return W / peaks[i]; return 0; }
  function data(d, k, width) {
    if (k === key) { size(); return; } key = k; D = d; if (stop) stop(); var i, n = d.v.length, all = d.v.filter(function (x) { return x === x; }).sort(); lo = all[Math.floor(all.length * .02)]; hi = all[Math.min(all.length - 1, Math.floor(all.length * .98))]; if (!(hi > lo)) { lo = all[0]; hi = all[all.length - 1]; if (!(hi > lo)) hi = lo + 1; }
    Q = new Uint8Array(d.pad + n).fill(255); gaps = all.length < n; var q = new Float64Array(d.pad + n).fill(NaN); for (i = 0; i < n; i++) if (d.v[i] === d.v[i]) { var f = Math.max(0, Math.min(1, (d.v[i] - lo) / (hi - lo))); q[d.pad + i] = f; Q[d.pad + i] = Math.round(Math.pow(f, .85) * 250); } for (i = 0; i < d.pad; i++) Q[i] = 254; mips = []; made = ''; mark = null;
    max = Math.max(4, Math.min(420, Math.floor(n / 4))); peaks = null; none = false; ask = false; told = null; fresh = true; glide = null; var guess = D.unit === 'hour' ? 23 : D.unit === 'day' ? 8 : D.unit === 'month' ? 11 : 20; w = goal = Math.max(2, width || Math.min(max, guess)); fresh = !width;
    /* a day of minutes is longer than the lengths tried one by one: a day and a week are tried on their own */
    top = max; far = D.ms && D.ms < DAY && DAY % D.ms === 0 ? [DAY / D.ms, 7 * DAY / D.ms].filter(function (x) { return x > max && x <= n / 4 && x <= 12000; }) : []; if (far.length) max = far[far.length - 1];
    stop = findRuns(q, top, function (list) { peaks = list; stop = null; if (fresh && !drag && list.length && !width) { w = goal = list[0] > 5 ? list[0] - 1 : list[0] + 1; } if (ask) { ask = false; solve(); } wake(); }, far.slice()); size();
  }
  function size() { var W = el.cv.clientWidth, H = el.cv.clientHeight, dpr = Math.max(1, window.devicePixelRatio || 1); if (!D || W < 60 || H < 60) return; G = { w: W, h: H, dpr: dpr, t: 28, b: 24 }; if (el.cv.width !== Math.round(W * dpr) || el.cv.height !== Math.round(H * dpr)) { el.cv.width = Math.round(W * dpr); el.cv.height = Math.round(H * dpr); } ring = null; wake(); }
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0; if (!D || !G || !root.isConnected || root.hidden || S.tab !== 'charts') return; var dt = Math.min(50, now - last || 16), moving = false; last = now;
    if (glide) { var f = Math.min(1, (now - glide.at) / glide.ms); f = f < .5 ? 2 * f * f : 1 - Math.pow(2 - 2 * f, 2) / 2; w = glide.a + (glide.b - glide.a) * f; if (f >= 1) { w = goal = glide.b; glide = null; keep(w); } else moving = true; }
    else if (w !== goal) { var d = goal - w, m = (Math.abs(d) * .22 + .06) * dt / 16; if (Math.abs(d) <= m) w = goal; else { w += d > 0 ? m : -m; moving = true; } }
    var t0 = performance.now(); if (draw()) moving = true; cost.push(performance.now() - t0); if (cost.length > 400) cost.shift(); words(); if (moving) wake();
  }
  /* ---- the picture: the numbers wind around a dial, the oldest at the center; one turn is one row ---- */
  var inks = { key: '', a: null }, ring = null, lite = null, fine = null, strip = null, mips = [], made = '', liteC = document.createElement('canvas'), fineC = document.createElement('canvas');
  function ink(dark) {
    if (inks.key === String(dark)) return inks; var st = dark ? [[47, 36, 58], [98, 40, 92], [190, 62, 88], [244, 140, 80], [255, 236, 184]] : [[252, 240, 216], [252, 205, 133], [238, 122, 82], [160, 42, 104], [58, 18, 84]], a = new Uint32Array(256), i;
    for (i = 0; i < 256; i++) { var t = Math.min(1, i / 250) * 4, j = Math.min(3, Math.floor(t)), c = st[j].map(function (v, q) { return Math.round(v + (st[j + 1][q] - v) * (t - j)); }); a[i] = c[2] << 16 | c[1] << 8 | c[0]; }
    inks = { key: String(dark), a: a, miss: dark ? 0x7a6e66 : 0xc9beb4 }; return inks;
  }
  function css(v) { return 'rgb(' + (v & 255) + ',' + (v >> 8 & 255) + ',' + (v >> 16 & 255) + ')'; }
  /** The numbers as colors, eight steps to a number so the colors flow into each other, and coarser copies for when many share a pixel. 255 = nothing written, 254 = before the first. */
  function smooth() {
    var n = Q.length, Z = Math.max(1, Math.min(8, Math.floor(1e6 / n))), a = new Uint8Array(n * Z), i, k, at = 0; for (i = 0; i < n; i++) for (k = 0; k < Z; k++, at++) { var me = Q[i]; if (me > 250) { a[at] = me; continue; } var f = (k + .5) / Z - .5, o = f < 0 ? i - 1 : i + 1, v = o >= 0 && o < n && Q[o] <= 250 ? Q[o] : me, g = Math.abs(f); a[at] = Math.round(me + (v - me) * g); }
    mips = [{ a: a, per: Z }]; while (a.length > 4096 && mips.length < 12) { var b = new Uint8Array(a.length + 1 >> 1); for (i = 0; i < b.length; i++) { var x = a[2 * i], y = 2 * i + 1 < a.length ? a[2 * i + 1] : x; b[i] = x > 250 ? y : y > 250 ? x : x + y + 1 >> 1; } a = b; mips.push({ a: a, per: mips[mips.length - 1].per / 2 }); }
  }
  /* Two copies of the picture: a light one with its angles worked out ahead, quick enough to draw afresh for every frame while the spiral winds, and a sharp one filled in a slice at a time once it rests. */
  function lay() {
    var dpr = G.dpr, R = Math.max(40, Math.min((G.w - 84) / 2, (G.h - G.t - 46) / 2)), r0 = Math.max(34, R * .27), q = Math.min(dpr, Math.sqrt(130000 / (3 * R * R))); if (dpr / q < 1.12) q = dpr; ring = { R: R, r0: r0, cx: G.w / 2, cy: G.t + 23 + R };
    lite = plate(q, liteC); var z = lite.side, n = 0, x, y, c = z / 2, ix = new Uint32Array(z * z), an = new Float32Array(z * z), rr = new Float32Array(z * z), A = R * q, B = r0 * q;
    for (y = 0; y < z; y++) for (x = 0; x < z; x++) { var dx = x + .5 - c, dy = y + .5 - c, d = Math.sqrt(dx * dx + dy * dy); if (d < B - 1 || d > A + 1) continue; var t = Math.atan2(dx, -dy) / (2 * Math.PI); ix[n] = y * z + x; an[n] = t < 0 ? t + 1 : t; rr[n++] = (d - B) / (A - B); }
    lite.ix = ix.slice(0, n); lite.an = an.slice(0, n); lite.rr = rr.slice(0, n); fine = q === dpr ? null : plate(dpr, fineC); made = '';
  }
  function plate(q, cv) { var z = Math.ceil(ring.R * 2 * q) + 2; cv.width = cv.height = z; var g = cv.getContext('2d'), im = g.createImageData(z, z); return { q: q, cv: cv, g: g, side: z, im: im, out: new Uint32Array(im.data.buffer), row: 0, ready: false }; }
  /** Colors the pixels IX (at angle AN, a share of a turn, and depth RR, 0 at the center hole to 1 at the rim) of a plate, N of them. */
  function paint(T, ix, an, rr, N, dark, moving) {
    var C = ink(dark), L = C.a, out = T.out, turns = Q.length / w + 1, lane = (ring.R - ring.r0) * T.q / turns, want = w / (Math.PI * 1.6 * ring.R * T.q), M = mips[0], q; for (q = 1; q < mips.length && 1 / mips[q].per <= want; q++) M = mips[q];
    var a = M.a, end = a.length, wp = w * M.per, many = lane >= 1 ? 1 : Math.min(moving ? 3 : 8, Math.ceil(1 / lane)), gap = Math.max(0, Math.min(1, (lane / T.q - 3.5) / 2)), soft = T.q * .7;
    for (q = 0; q < N; q++) {
      var t = an[q], u = rr[q] * turns - t, l = (u + 2 | 0) - 2, v, i, sum = 0, cover = 0, miss = 0, h2;
      if (many > 1) { for (h2 = 0; h2 < many; h2++) { l = Math.floor(u + ((h2 + .5) / many - .5) / lane); i = (l + t) * wp | 0; if (l < 0 || i >= end) continue; v = a[i]; if (v === 254) continue; if (v === 255) miss++; else { sum += v; cover++; } } var all = cover + miss; out[ix[q]] = all ? (cover ? L[sum / cover + .5 | 0] : C.miss) | (255 * all / many | 0) << 24 : 0; continue; }
      /* one turn is a pixel or wider: its own color, softened over the last pixel into the next one */
      var f = u - l, e = (f < .5 ? f : 1 - f) * lane; i = (l + t) * wp | 0; v = l < 0 || i >= end ? 254 : a[i]; if (e >= .5 && v < 251 && !(gap && e < soft)) { out[ix[q]] = L[v] | 0xff000000; continue; }
      var mine = e >= .5 ? 1 : .5 + e; if (v === 255) miss = mine; else if (v !== 254) { sum = v * mine; cover = mine; }
      if (mine < 1) { l += f < .5 ? -1 : 1; i = (l + t) * wp | 0; v = l < 0 || i >= end ? 254 : a[i]; if (v === 255) miss += 1 - mine; else if (v !== 254) { sum += v * (1 - mine); cover += 1 - mine; } }
      var tot = cover + miss; if (!tot) { out[ix[q]] = 0; continue; } if (gap && e < soft) tot *= 1 - gap * (1 - e / soft); out[ix[q]] = (cover >= miss ? L[sum / cover + .5 | 0] : C.miss) | (tot >= 1 ? 255 : 255 * tot | 0) << 24;
    }
  }
  /* w may be a fraction while the finger moves: the spiral winds tighter or looser, so the colors swirl and settle instead of hopping. Says whether the sharp copy still needs another slice. */
  function wind(dark) {
    var moving = !!(glide || drag || w !== goal), k = w + '|' + dark; if (!mips.length) smooth();
    if (made !== k) { made = k; paint(lite, lite.ix, lite.an, lite.rr, lite.ix.length, dark, moving); lite.g.putImageData(lite.im, 0, 0); if (fine) { fine.row = 0; fine.ready = false; } return !!fine && !moving; }
    if (!fine || fine.ready || moving) return false;
    var z = fine.side, c = z / 2, A = ring.R * fine.q, B = ring.r0 * fine.q, end = performance.now() + 6, x, n; if (!strip || strip.ix.length !== z) strip = { ix: new Uint32Array(z), an: new Float32Array(z), rr: new Float32Array(z) };
    while (fine.row < z) { var y = fine.row++, dy = y + .5 - c; n = 0; for (x = 0; x < z; x++) { var dx = x + .5 - c, d = Math.sqrt(dx * dx + dy * dy); if (d < B - 1 || d > A + 1) continue; var t = Math.atan2(dx, -dy) / (2 * Math.PI); strip.ix[n] = y * z + x; strip.an[n] = t < 0 ? t + 1 : t; strip.rr[n++] = (d - B) / (A - B); } paint(fine, strip.ix, strip.an, strip.rr, n, dark, false); if (!(y & 7) && performance.now() > end) return true; }
    fine.g.putImageData(fine.im, 0, 0); fine.ready = true; return false;
  }
  function draw() {
    var c = el.cv.getContext('2d'), s = getComputedStyle(document.documentElement), g = function (k) { return s.getPropertyValue(k).trim(); }, fg = g('--fg'), bg = g('--bg'), muted = g('--muted'), dark = themeName() === 'dark', dpr = G.dpr, C = ink(dark), i, T, more; if (!ring) lay(); more = wind(dark); T = fine && fine.ready && made === w + '|' + dark ? fine : lite;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, el.cv.width, el.cv.height); var z = T.side * dpr / T.q; c.drawImage(T.cv, Math.round(ring.cx * dpr - z / 2), Math.round(ring.cy * dpr - z / 2), z, z); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (mark && w === goal) { c.beginPath(); c.arc(mark.x, mark.y, 5, 0, 7); c.lineWidth = 4; c.strokeStyle = bg; c.stroke(); c.lineWidth = 2; c.strokeStyle = fg; c.stroke(); }
    /* the key: what a color means, and where nothing was written */
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.font = '600 13' + FACE; c.fillStyle = fg; var nm = cap(D.name), X = 0; while (nm.length > 8 && c.measureText(nm).width > G.w * .4) nm = nm.slice(0, -2) + '\u2026'; c.fillText(nm, 0, 11); X = c.measureText(nm).width + 12; c.font = '13' + FACE; c.fillStyle = muted; var a = brief(lo), b = brief(hi); c.fillText(a, X, 11); X += c.measureText(a).width + 7; for (i = 0; i < 70; i++) { c.fillStyle = css(C.a[Math.round(i / 69 * 250)]); c.fillRect(X + i, 5, 1.5, 12); } X += 78; c.fillStyle = muted; c.fillText(b, X, 11); X += c.measureText(b).width + 16;
    if (gaps && X + 74 < G.w) { c.fillStyle = css(C.miss); c.fillRect(X, 5, 12, 12); c.fillStyle = muted; c.fillText('Missing', X + 17, 11); }
    axis(c, fg, muted); return more;
  }
  /* what one turn is, in the middle; around the rim the hours, days or months once a turn is one of those */
  function axis(c, fg, muted) {
    var W = Math.round(w), sp = span(W), L = [], still2 = Math.abs(w - W) < .02, per, k, say2 = sp.say.replace(/^one /, '1 '), R = ring.R; c.textBaseline = 'middle'; c.textAlign = 'center'; c.font = '13' + FACE; c.fillStyle = muted; c.fillText('One turn', ring.cx, ring.cy - 9); k = ring.r0 < 42 ? 13 : 15; do c.font = '700 ' + k + FACE; while (c.measureText(say2).width > ring.r0 * 2 - 12 && --k > 8); c.fillStyle = fg; c.fillText(say2, ring.cx, ring.cy + 9);
    if (!still2 || !sp.what || sp.times > 2) return; per = sp.what === 'day' ? DAY / D.ms : sp.what === 'week' ? 7 * DAY / D.ms : W; for (k = 0; k < sp.times; k++) {
      if (sp.what === 'day') [0, 6, 12, 18].forEach(function (hr) { if (sp.times === 1 || hr === 0 || hr === 12) L.push([k * per + hr * HOUR / D.ms, ['12 AM', '6 AM', 'Noon', '6 PM'][hr / 6]]); });
      else if (sp.what === 'week') DAYS.forEach(function (d, j) { L.push([k * per + (j + .5) * per / 7, d.slice(0, 3), 1]); if (D.ms < DAY) L.push([k * per + j * per / 7, '']); });
      else if (D.unit === 'month') MONTHS.forEach(function (d, j) { L.push([k * 12 + j + .5, sp.times === 1 ? d.slice(0, 3) : d.charAt(0), 1]); });
      else if (D.unit === 'quarter') [1, 2, 3, 4].forEach(function (d) { L.push([k * 4 + d - .5, 'Q' + d, 1]); }); }
    c.font = '13' + FACE; c.lineWidth = 1; c.strokeStyle = muted; c.fillStyle = muted; L.forEach(function (q) { var t = q[0] / W * 2 * Math.PI, x = Math.sin(t), y = -Math.cos(t); if (!q[2]) { c.beginPath(); c.moveTo(ring.cx + x * (R + 1), ring.cy + y * (R + 1)); c.lineTo(ring.cx + x * (R + 5), ring.cy + y * (R + 5)); c.stroke(); } if (!q[1]) return; c.textAlign = x > .3 ? 'left' : x < -.3 ? 'right' : 'center'; c.fillText(q[1], ring.cx + x * (R + 8), ring.cy + y * (R + 14)); });
  }
  function means(W) { if (told && told.W === W) return told; var each = 1; if (D.ms && D.ms < DAY && W * D.ms === 7 * DAY) each = DAY / D.ms;   /* a week of hours is told by its days */
    var B = W / each, s = new Float64Array(B), c = new Uint32Array(B), i, a = -1, b = -1; for (i = 0; i < D.v.length; i++) if (D.v[i] === D.v[i]) { var j = Math.floor((i + D.pad) % W / each); s[j] += D.v[i]; c[j]++; } for (i = 0; i < B; i++) { if (!c[i]) continue; s[i] /= c[i]; if (a < 0 || s[i] > s[a]) a = i; if (b < 0 || s[i] < s[b]) b = i; } return told = { W: W, hi: a * each, lo: b * each }; }
  function ends() { var a = stamp(D.pad, true), b = stamp(D.pad + D.v.length - 1, true); if (D.unit === 'row') return 'The first row is at the center, the last at the rim.'; if (D.unit !== 'year' && a.slice(-6) === b.slice(-6)) { a = a.slice(0, -6); b = b.slice(0, -6); } return a === b ? 'The oldest is at the center, the newest at the rim.' : a + ' is at the center, ' + b + ' at the rim.'; }
  function words() {
    var W = Math.round(w), sp = span(W), up = Math.abs(w - W) < .02 && !glide ? lined(W) : 0; put(el.k, [D.title, D.unit === 'row' ? D.v.length.toLocaleString('en-US') + ' rows in order' : range()].filter(Boolean).join(': '));
    if (up === 1) { var m = means(W); put(el.h, cap(D.name) + ': the same pattern every ' + (sp.what && sp.times === 1 ? sp.what : sp.say)); put(el.p, 'Highest ' + placeName(m.hi, sp, W) + ', lowest ' + placeName(m.lo, sp, W) + '. ' + ends()); return; }
    if (up) { put(el.h, 'Lined up again: ' + up + ' repeats in one turn'); put(el.p, ends()); return; }
    if (none) { put(el.h, 'No repeating pattern found'); put(el.p, 'Tried 2 to ' + top + ' in a row' + (far.length ? far.length > 1 ? ', a day and a week' : ' and a day' : '') + '. You can still drag and look.'); return; }
    put(el.h, 'Drag sideways until the colors line up'); put(el.p, (themeName() === 'dark' ? 'Brighter' : 'Darker') + ' means a higher number. ' + ends());
  }
  function solve() { hush(); if (!peaks) { ask = true; return; } var b = best(goal); if (!b) { none = true; wake(); return; } fresh = false; none = false; if (b === Math.round(w) && w === goal) return; if (still.matches) { w = goal = b; keep(b); wake(); return; } glide = { a: w, b: b, at: performance.now(), ms: Math.min(2000, 350 + Math.abs(b - w) * 60) }; goal = b; wake(); }
  function to(v) { hush(); fresh = false; none = false; glide = null; goal = Math.max(2, Math.min(max, v)); if (still.matches) w = goal; wake(); }
  function step(d) { to(Math.round(goal) + d); keep(goal); }
  /* the finger: a step for every 14 pixels, quicker the farther it goes; the row rests on whole numbers, and longer where a pattern lines up */
  function aim(m0, dx) {
    var m = Math.abs(dx), t = m0 + (dx < 0 ? -1 : 1) * (m / 14 + Math.pow(Math.max(0, m - 60) / 14, 2) * (max > 100 ? 1 : .3)), i, f = t - Math.floor(t); if (peaks) for (i = 0; i < peaks.length; i++) if (Math.abs(t - peaks[i]) <= (peaks[i] > 60 ? 4 : .75)) return peaks[i];
    f = f < .3 ? 0 : f > .7 ? 1 : (f - .3) / .4; return Math.floor(t) + f * f * (3 - 2 * f);
  }
  function tell(e) {
    var b = el.cv.getBoundingClientRect(), none2 = function () { if (!el.tip.hidden || mark) hush(); }; if (w !== goal || !ring) { none2(); return; }
    var dx = e.clientX - b.left - ring.cx, dy = e.clientY - b.top - ring.cy, d = Math.sqrt(dx * dx + dy * dy), W = Math.round(w), turns = Q.length / W + 1, t = Math.atan2(dx, -dy) / (2 * Math.PI); if (t < 0) t += 1; var l = Math.floor((d - ring.r0) / (ring.R - ring.r0) * turns - t), i = Math.floor((l + t) * W); if (d < ring.r0 || d > ring.R || l < 0 || i < D.pad || i >= Q.length) { none2(); return; }
    var v = D.v[i - D.pad], at = (i % W + .5) / W, far2 = ring.r0 + (Math.floor(i / W) + at + .5) / turns * (ring.R - ring.r0), x = ring.cx + Math.sin(at * 2 * Math.PI) * far2, y = ring.cy - Math.cos(at * 2 * Math.PI) * far2; mark = { x: x, y: y };
    el.tip.textContent = (D.unit === 'row' ? 'Row ' + (i + 1) : stamp(i)) + ': ' + (v === v ? nfmt(v) : 'nothing written'); el.tip.hidden = false; el.tip.style.left = Math.max(4, Math.min(el.cv.offsetLeft + x + 12, root.clientWidth - el.tip.offsetWidth - 6)) + 'px'; el.tip.style.top = Math.max(4, el.cv.offsetTop + y - 44) + 'px'; wake();
  }
  function hush() { el.tip.hidden = true; mark = null; wake(); }
  el.cv.addEventListener('pointerdown', function (e) { if (!D) return; drag = { x: e.clientX, w: goal, far: 0 }; glide = null; w = goal; hush(); try { el.cv.setPointerCapture(e.pointerId); } catch (err) {} });
  el.cv.addEventListener('pointermove', function (e) { if (!D || !G) return; if (!drag) { if (e.pointerType === 'mouse') tell(e); return; } var dx = e.clientX - drag.x; drag.far = Math.max(drag.far, Math.abs(dx)); if (drag.far > 4) to(aim(drag.w, dx)); });
  el.cv.addEventListener('pointerup', function (e) { if (!drag) return; var tap = drag.far <= 4; drag = null; if (tap) { tell(e); clearTimeout(tipT); if (e.pointerType !== 'mouse') tipT = setTimeout(hush, 3000); return; } to(Math.round(goal)); keep(goal); });
  el.cv.addEventListener('pointercancel', function () { if (drag) { drag = null; to(Math.round(goal)); } }); el.cv.addEventListener('pointerleave', function () { if (!drag) hush(); });
  el.cv.addEventListener('keydown', function (e) { var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d && D) { e.preventDefault(); step(d); } });
  el.less.addEventListener('click', function () { if (D) step(-1); }); el.more.addEventListener('click', function () { if (D) step(1); }); el.go.addEventListener('click', function () { if (D) solve(); });
  return { root: root, data: data, size: size, state: function () { return { w: w, goal: goal, peaks: peaks, head: el.h.textContent, text: el.p.textContent, of: el.k.textContent, unit: D && D.unit, squares: Q && Q.length, pad: D && D.pad, max: max, cost: cost.slice(), moving: !!glide || w !== goal }; } };
}
/* The example: bicycles over one bridge, every hour for 20 weeks, packed in the page with the votes; opens here. */
var BIKES = [{ id: 'bikes', title: 'Bikes over a Seattle bridge, hour by hour (20 weeks of 2013)', blurb: 'One item is one hour; the number is how many bicycles crossed the Fremont Bridge in Seattle. 20 hours have no count. Source: City of Seattle, public domain. In the Charts tab, drag sideways until the colors line up.',
  load: function () { return ALIKE.unpack('nfm-votes-src').then(function (b) {
    var d = JSON.parse(new TextDecoder().decode(b))[6], t0 = Date.parse(d.first + 'Z'), days = {}, order = [];
    var nodes = d.bikes.map(function (v, i) { var t = new Date(t0 + i * HOUR).toISOString(), day = t.slice(0, 10), a = { Hour: day + ' ' + t.slice(11, 16) }; if (v !== null) a.Bikes = v; if (!days[day]) { days[day] = 1; order.push(day); } return { id: a.Hour, label: a.Hour, group: DAYS[(new Date(t0 + i * HOUR).getUTCDay() + 6) % 7], valence: '', ghost: false, attrs: a }; });
    return { graph: { name: 'Bikes on a Seattle bridge', start: null, nodes: nodes, edges: [] }, report: { format: 'built in', nodes: nodes.length, edges: 0, ghosts: 0, counts: {}, notes: ['One item for each hour, with no links between them.'] } }; }); },
  after: function () { S.V.chart = Object.assign({}, CHART_DEFAULT, { type: 'pattern', rows: 'nodes', rowsPicked: true, fv: 'Bikes', ft: 'Hour' }); saveView(); showTab('charts'); } }];
