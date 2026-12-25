/* story.js: reads a table of numbers over the years and writes a guided tour from it. No page needed: read(text) -> table, plan(table, choices) -> choices filled in, write(table, choices) -> the TOUR that tour.js plays.
 * Every number in the words is counted from the table. Copyright (c) 2026 LFC Foundry. MIT License. */
var Story = (function () {
  'use strict';
  var MOST = 7, LIMIT = 700, PARTY = { democrat: 0, democratic: 0, d: 0, republican: 4, r: 4, independent: 7, i: 7 };
  function cells(text) {
    text = String(text).replace(/^\ufeff/, ''); var line = text.slice(0, text.indexOf('\n') < 0 ? text.length : text.indexOf('\n')), sep = ['\t', ',', ';', '|'].map(function (s) { return [line.split(s).length, s]; }).sort(function (a, b) { return b[0] - a[0]; })[0][1], rows = [], row = [], s = '', q = false, i, c;
    for (i = 0; i < text.length; i++) { c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { s += c; i++; } else q = false; } else s += c; } else if (c === '"' && !s.trim()) { q = true; s = ''; } else if (c === sep) { row.push(s.trim()); s = ''; } else if (c === '\n') { row.push(s.trim()); s = ''; rows.push(row); row = []; } else if (c !== '\r') s += c; }
    if (s || row.length) { row.push(s.trim()); rows.push(row); } return rows.filter(function (r) { return r.some(Boolean); });
  }
  function num(s) { s = String(s === undefined ? '' : s).replace(/[$€£%\s\u00a0]/g, ''); if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1); if (/^[-+\u2212]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); s = s.replace('\u2212', '-'); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? +s : NaN; }
  var isYear = function (v) { return /^(1[5-9]|20|21)\d\d$/.test(v); };
  /** text -> { items: [{ name, group, v: Map(year -> number) }], years, measure, unit, one, many } or throws with words a person can act on */
  function read(text) {
    var R = cells(text); if (R.length < 3) throw new Error('There are not enough rows. The first row names the columns, and each row after it is one line of data.');
    var H = R[0], B = R.slice(1), n = H.length, col = function (k) { return B.map(function (r) { return r[k] || ''; }); }, wide = new Map(), k, name = -1, group = -1, items = new Map(), measure = '', twice = 0;
    H.forEach(function (h, k) { var m = /^(.*?)[\s_.-]*\b((?:1[5-9]|20|21)\d\d)\b[\s_.-]*(.*)$/.exec(h.replace(/_/g, ' ')); if (!m) return; var what = (m[1] + ' ' + m[3]).trim(); if (!wide.has(what)) wide.set(what, []); wide.get(what).push([k, +m[2]]); });
    var best = Array.from(wide).filter(function (x) { return x[1].length > 1; }).sort(function (a, b) { return b[1].length - a[1].length; })[0], C = [], pct = false, money = false;
    for (k = 0; k < n; k++) { var v = col(k), full = v.filter(Boolean), nums = full.filter(function (x) { return !isNaN(num(x)); }).length; C.push({ k: k, h: H[k], full: full.length, num: full.length > 0 && nums >= full.length * .8, year: full.length > 0 && full.every(isYear), kinds: new Set(full).size }); }
    var words = C.filter(function (c) { return !c.num && c.full > B.length * .5; }), add = function (nm, y, x, g) { if (!nm) return; var it = items.get(nm); if (!it) items.set(nm, it = { name: nm, group: g || '', v: new Map() }); if (isNaN(x)) return; if (it.v.has(y)) twice++; else it.v.set(y, x); };
    if (!words.length) throw new Error('No column of names was found. One column should say who or what each number belongs to, such as a state or a school.');
    var named = words.slice().sort(function (a, b) { return b.kinds - a.kinds; });
    name = named[0].k; var steady = function (c) { var m = new Map(); return c.k !== name && c.kinds > 1 && c.kinds <= 60 && c.kinds < named[0].kinds / 1.5 && B.every(function (r) { var a = r[name], b = r[c.k]; if (!m.has(a)) m.set(a, b); return m.get(a) === b; }); }, g = words.filter(steady).sort(function (a, b) { return a.kinds - b.kinds; })[0]; group = g ? g.k : -1;
    var raw;
    if (best) { measure = best[0]; best[1].forEach(function (y) { raw = col(y[0]); pct = pct || raw.some(function (x) { return /%/.test(x); }); money = money || raw.some(function (x) { return /\$/.test(x); }); B.forEach(function (r) { add(r[name], y[1], num(r[y[0]]), group < 0 ? '' : r[group]); }); }); }
    else {
      var yc = C.filter(function (c) { return c.year && c.kinds > 1; }).sort(function (a, b) { return /year|date|period/i.test(b.h) - /year|date|period/i.test(a.h); })[0]; if (!yc) throw new Error('No years were found. Either one column holds the year, or the columns are named by year, such as 2000, 2004 and 2008.');
      var vc = C.filter(function (c) { return c.num && c !== yc && c.kinds > 1 && !/^(id|code|rank|no|number)$/i.test(c.h); })[0]; if (!vc) throw new Error('No column of numbers was found next to the years.');
      measure = vc.h; raw = col(vc.k); pct = raw.some(function (x) { return /%/.test(x); }); money = raw.some(function (x) { return /\$/.test(x); }); B.forEach(function (r) { if (isYear(r[yc.k] || '')) add(r[name], +r[yc.k], num(r[vc.k]), group < 0 ? '' : r[group]); });
    }
    if (twice) throw new Error('Some names have more than one number for the same year (it happens ' + (twice === 1 ? 'once' : twice + ' times') + '). Each name needs one number a year.');
    var years = new Set(); items.forEach(function (it) { it.v.forEach(function (_, y) { years.add(y); }); }); years = Array.from(years).sort(function (a, b) { return a - b; }); if (years.length < 2) throw new Error('Only one year has numbers. A tour needs at least two.');
    pct = pct || /%|percent|per cent/i.test(measure); money = money || /\$|dollar|usd/i.test(measure); measure = measure.replace(/_/g, ' ').replace(/\s*\((%|\$|percent|usd)\)\s*/i, ' ').replace(/\s+/g, ' ').trim() || 'The number'; measure = measure.charAt(0).toUpperCase() + measure.slice(1);
    var one = H[name].replace(/_/g, ' ').trim().toLowerCase(); if (!one || /^(name|label|id|item|entity)$/.test(one)) one = 'item'; one = one.replace(/ name$/, '');
    return { items: Array.from(items.values()), years: years, measure: measure, unit: pct ? '%' : money ? '$' : '', one: one, many: /s$/.test(one) ? one : /[^aeiou]y$/.test(one) ? one.slice(0, -1) + 'ies' : /(ch|sh|x)$/.test(one) ? one + 'es' : one + 's' };
  }
  /* up to seven years, evenly apart, that the most items have */
  function pickYears(t) {
    var has = t.years.map(function (y) { return t.items.filter(function (i) { return i.v.has(y); }).length; }), top = Math.max.apply(0, has), Y = t.years.filter(function (_, k) { return has[k] >= top * .85; }); if (Y.length < 2) Y = t.years;
    /* equal steps back from the last year: the most years, the longest stretch and the fewest items left out, weighed together */
    var last = Y[Y.length - 1], span = last - Y[0], best = null, top2 = 0, step, l, y, q; for (step = 1; step <= span; step++) { l = [last]; for (y = last - step; y >= Y[0] && l.length < MOST; y -= step) { if (Y.indexOf(y) < 0) break; l.unshift(y); if (l.length < 3) continue; q = kept(t, l).length / top * Math.sqrt((last - y) / span) * (1 + .05 * l.length); if (q > top2 + 1e-9) { top2 = q; best = l.slice(); } } }
    if (best && last - best[0] >= span * .6) return best; l = []; var m = Math.min(MOST, Y.length); for (step = 0; step < m; step++) l.push(Y[Math.round(step * (Y.length - 1) / (m - 1))]); return l;
  }
  function kept(t, years) { return t.items.filter(function (i) { return years.every(function (y) { return i.v.has(y); }); }).slice(0, LIMIT); }
  var at = function (v, l) { return v.reduce(function (n, x) { return n + (x >= l ? 1 : 0); }, 0); };
  /** Fills in what the person did not choose: { years, a, b, line } */
  function plan(t, o) {
    o = Object.assign({}, o); o.years = o.years || pickYears(t); var K = kept(t, o.years), y0 = o.years[0], y1 = o.years[o.years.length - 1], v0 = K.map(function (i) { return i.v.get(y0); }), v1 = K.map(function (i) { return i.v.get(y1); });
    if (K.length < 8) throw new Error('Only ' + K.length + ' ' + (K.length === 1 ? t.one + ' has' : t.many + ' have') + ' a number in every year shown (' + o.years.join(', ') + '). A tour needs at least 8.');
    var all = v0.concat(v1).sort(function (a, b) { return a - b; }), wide = all[all.length - 1] - all[0] || 1, i, j, s, top = -1e9, pair = [0, 1];
    /* two that start close together and end far apart; the ends are taken from the 60 that rose and fell the most */
    var d = K.map(function (_, i) { return i; }).sort(function (a, b) { return v1[a] - v0[a] - v1[b] + v0[b]; }), pool = d.length > 120 ? d.slice(0, 60).concat(d.slice(-60)) : d; pool.forEach(function (a) { pool.forEach(function (b) { if (a >= b) return; s = Math.abs(v1[a] - v1[b]) - 4 * Math.abs(v0[a] - v0[b]); if (s > top) { top = s; pair = v1[a] > v1[b] ? [a, b] : [b, a]; } }); });
    var ok = function (x) { return K.some(function (i) { return i.name === x; }); }; if (!ok(o.a)) o.a = K[pair[0]].name; if (!ok(o.b) || o.b === o.a) o.b = K[pair[1]].name === o.a ? K[pair[0]].name : K[pair[1]].name;
    /* the round number that the most of them crossed */
    if (!(typeof o.line === 'number' && isFinite(o.line))) { var u = Math.pow(10, Math.floor(Math.log10(wide / 4))), l, most = -1; [5, 2.5, 2, 1].forEach(function (m) { for (l = Math.ceil(all[0] / (u * m)) * u * m; l <= all[all.length - 1]; l += u * m) { var x = Math.abs(at(v0, l) - at(v1, l)); if (x > most * 1.05 + .5) { most = x; o.line = +l.toPrecision(6); } } }); if (o.line === undefined) o.line = +all[all.length >> 1].toPrecision(3); }
    return o;
  }
  /** -> { tour, graph, facts, out (items left out) } */
  function write(t, o) {
    o = plan(t, o); var K = kept(t, o.years), Y = o.years, L = Y.length - 1, n = K.length, y0 = Y[0], y1 = Y[L], one = o.one || t.one, many = o.many || t.many, what = (o.measure || t.measure).trim(), unit = o.unit === undefined ? t.unit : o.unit, cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
    var big = Math.max.apply(0, K.map(function (i) { return Math.max(Math.abs(i.v.get(y0)), Math.abs(i.v.get(y1))); })), dig = big < 1 ? 3 : big < 10 ? 2 : big < 100 && unit !== '%' ? 1 : 0;
    var say = function (x) { var s = Math.abs(x) >= 1e6 ? (Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(1) + ' billion' : (x / 1e6).toFixed(1) + ' million') : (+x.toFixed(x && Math.abs(x) < 1 && dig < 1 ? 1 : dig)).toLocaleString('en-US'); return unit === '$' ? s.replace(/^(-?)/, '$1$$') : unit === '%' ? s + '%' : s; };
    var V = Y.map(function (y) { return K.map(function (i) { return i.v.get(y); }); }), cnt = V.map(function (v) { return at(v, o.line); }), A = K.find(function (i) { return i.name === o.a; }), B = K.find(function (i) { return i.name === o.b; }), T = say(o.line), noun = function (c) { return c === 1 ? one : many; };
    var way = function (i) { var p = say(i.v.get(y0)), q = say(i.v.get(y1)); return i.name + (p === q ? ' ended where it began, at ' + p : ' went from ' + p + ' to ' + q); }, ups = K.filter(function (i) { return i.v.get(y1) > i.v.get(y0); }).length, downs = K.filter(function (i) { return i.v.get(y1) < i.v.get(y0); }).length, dir = ups >= n * .6 ? 1 : downs >= n * .6 ? -1 : 0;
    var move = K.map(function (i) { return i.v.get(y1) - i.v.get(y0); }), far = move.reduce(function (m, x, k) { return Math.abs(x) > Math.abs(move[m]) ? k : m; }, 0), near0 = Math.abs(A.v.get(y0) - B.v.get(y0)), near1 = Math.abs(A.v.get(y1) - B.v.get(y1)), lo = Math.min.apply(0, V.map(function (v) { return Math.min.apply(0, v); })), hi = Math.max.apply(0, V.map(function (v) { return Math.max.apply(0, v); })), close = near0 < (hi - lo) * .1;
    /* groups, in the app's own order and colors. A table without groups gets three: where each one started. A share is named ", %" and not "(%)": the app would shade its middle half, which the words don't speak of. */
    var thirds = null, m = new Map(); K.forEach(function (i) { if (i.group) m.set(i.group, (m.get(i.group) || 0) + 1); }); var sorted = m.size > 1; if (!sorted) { var rank = K.map(function (i) { return i.v.get(y0); }).sort(function (a, b) { return a - b; }), t1 = rank[Math.floor(n / 3)], t2 = rank[Math.floor(n * 2 / 3)]; thirds = new Map(); m = new Map(); K.forEach(function (i) { var x = i.v.get(y0), g = x < t1 ? 'Started lowest' : x >= t2 && t2 > t1 ? 'Started highest' : 'Started in the middle'; thirds.set(i, g); m.set(g, (m.get(g) || 0) + 1); }); sorted = m.size > 1; } var G = Array.from(m).sort(function (a, b) { return b[1] - a[1]; }); if (sorted && !thirds && (K.some(function (i) { return !i.group; }) || G.length > 8)) { var keep = new Set(G.slice(0, 7).map(function (g) { return g[0]; })); m = new Map(); K.forEach(function (i) { var g = keep.has(i.group) ? i.group : 'Other'; m.set(g, (m.get(g) || 0) + 1); }); G = Array.from(m).sort(function (a, b) { return b[1] - a[1]; }); } else keep = null;
    var names = G.map(function (g) { return g[0]; }), party = sorted && names.every(function (g) { return PARTY[g.toLowerCase()] !== undefined; }); if (party) names.sort(function (a, b) { return PARTY[a.toLowerCase()] - PARTY[b.toLowerCase()]; });
    var grp = function (i) { return !sorted ? 'All' : thirds ? thirds.get(i) : keep && !keep.has(i.group) ? 'Other' : i.group; }, col = function (y) { return unit === '%' ? what + ', % ' + y : unit === '$' ? what + ' ' + y + ' ($)' : what + ' ' + y; };
    var safe = what.replace(/\b(1[5-9]|20|21)\d\d\b/g, '').replace(/\s+/g, ' ').trim() || 'Number'; what = safe;
    var graph = { name: (o.title || what) + ', ' + y0 + ' to ' + y1, start: K[0].name, edges: [], nodes: K.map(function (i) { var a = {}; Y.forEach(function (y) { a[col(y)] = i.v.get(y); }); return { id: i.name, label: i.name, group: grp(i), valence: '', ghost: false, attrs: a }; }) };
    var mean = function (g, l) { var q = K.filter(function (i) { return grp(i) === g; }); return q.reduce(function (s, i) { return s + i.v.get(Y[l]); }, 0) / q.length; }, slow = names.filter(function (g) { return g !== 'Other' && m.get(g) >= 3; }).map(function (g) { return [g, mean(g, 0), mean(g, L)]; }).sort(function (a, b) { return Math.abs(a[2] - a[1]) - Math.abs(b[2] - b[1]); })[0];
    var ex = ['own', n, n + ' ' + many, 'Getting ' + n + ' ' + many + ' ready\u2026'], re = /./, both = [A.name, B.name], P = function (x) { return Object.assign({ ex: ex, view: 'line', metric: re, at: 0, follow: both }, x); }, title = o.title || what, S = [];
    var count = function (l) { return cnt[l] === n ? 'all ' + n : cnt[l] === 0 ? 'none of the ' + n : cnt[l] + ' of ' + n; };
    S.push({ n: y0 + '.', s: 13, pose: P({ follow: [] }), run: async function () {
      tell(y0 + ': where the ' + many + ' start', what + ': ' + count(0) + ' ' + many + (cnt[0] === 1 ? ' was' : ' were') + ' at ' + T + ' or more.'); await sl(6000);
      N.alike.follow(both); tell('Two to follow: ' + A.name + ' and ' + B.name, say(A.v.get(y0)) + ' and ' + say(B.v.get(y0)) + ' in ' + y0 + '.' + (close ? ' They start close together.' : '')); await sl(6000); } });
    S.push({ n: 'year by year.', s: 6 + Math.round(L * 2.4), checks: ['Line up, playing the years'], pose: P(), run: async function () {
      tell('Now watch the dots ' + (dir > 0 ? 'slide right' : dir < 0 ? 'slide left' : 'move'), (dir < 0 ? 'Farther left means less.' : 'Farther right means more.') + ' The pale dots stay behind, where ' + A.name + ' and ' + B.name + ' were in ' + y0 + '.');
      await sl(3000); await scene('Line up, playing the years', async function () { tap('#tab-alike .alk-years button', 'Play'); await years(L, function (l) { return [Y[l] + ': ' + cnt[l] + ' ' + noun(cnt[l]), 'That is how many were at ' + T + ' or more. It was ' + cnt[0] + ' in ' + y0 + '.']; }); await sl(3000); }); } });
    S.push({ n: y1 + '.', s: 13, pose: P({ at: L }), run: async function () {
      tell(y1 + (near1 > near0 * 1.5 && near1 > (hi - lo) * .15 ? ': far apart' : near1 < near0 * .6 ? ': closer together' : ': where they ended'), 'The lines show the way from ' + y0 + '. ' + way(A) + '. ' + way(B) + '.'); await sl(7000);
      tell('The biggest change of all', way(K[far]) + '. No other ' + one + ' moved farther.'); await sl(5500); } });
    if (L > 1) {
      S.push({ n: 'all years at once.', s: 8, checks: ['All years, rising into 3D'], pose: P({ at: L }), run: async function () {
        tell('Their whole paths', 'Each row is one year: ' + y0 + ' at the top, ' + y1 + ' at the bottom. The two dark lines are ' + A.name + ' and ' + B.name + '.'); await scene('All years, rising into 3D', async function () { tap('#tab-alike .alk-years button', 'All years'); await sl(7500); }); } });
      S.push({ n: 'turning it.', s: 6, checks: ['All years, turning in 3D'], pose: P({ all: true }), run: async function () {
        tell('One line for each ' + one, sorted ? 'The thick lines are the averages of the largest groups.' : 'The thick line is the average of all ' + n + '.'); await scene('All years, turning in 3D', async function () { await turn(5500, true); }); } });
      if (sorted && slow) S.push({ n: 'one group.', s: 7, checks: ['All years, filtering'], pose: P({ all: true }), run: async function () {
        tell(slow[0] + (thirds ? ': the least change' : ' changed the least'), 'Only that group now. Its average went from ' + say(slow[1]) + ' to ' + say(slow[2]) + '.'); await scene('All years, filtering', async function () { await pickGroup(slow[0]); await sl(6500); }); await clearRules(); } });
    }
    var tour = { name: title, own: true, key: sorted ? names.map(function (g, k) { return [g.charAt(0).toUpperCase() + g.slice(1), party ? PARTY[g.toLowerCase()] : k]; }) : null, graph: graph, opened: function () { N.alike.onlyPicked(true); },
      first: [title, 'One dot is one ' + one + '. Farther right means more: ' + what + '.'], last: [cap(title) + ', ' + y0 + ' to ' + y1, cap(many) + ' at ' + T + ' or more: ' + cnt[0] + ' of ' + n + ' in ' + y0 + ', ' + cnt[L] + ' in ' + y1 + '. ' + way(A) + '. ' + way(B) + '.'], scenes: S };
    return { tour: tour, choices: o, out: t.items.length - n, facts: { n: n, counts: cnt, years: Y, a: [A.v.get(y0), A.v.get(y1)], b: [B.v.get(y0), B.v.get(y1)], lo: lo, hi: hi, say: say, dir: dir, thirds: !!thirds, group: grp, A: A, B: B, what: what, names: K.map(function (i) { return i.name; }).sort() } };
  }
  return { read: read, plan: plan, write: write };
})();
if (typeof module !== 'undefined') module.exports = Story;
