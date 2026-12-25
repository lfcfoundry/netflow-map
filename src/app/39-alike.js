/*!
 * Netflow Map app, part 5c: the Alike tab. Which items are alike, by meaning, wording, names, values and numbers: a network (dots joined to their closest matches)
 * in 2D or 3D) and a grid (every pair at once), all driven by the same choices. The comparing runs in a worker (src/alike.js, src/alike-worker.js). Copyright (c) 2026 LFC Foundry. MIT License.
 */
var ALIKE = (function () {
  var HUE_L = ['#2563d6', '#c2410c', '#1e7d32', '#9333a8', '#b3261e', '#0f766e', '#8a6100', '#475569'], HUE_D = ['#7fabff', '#ff9a5c', '#5fcf7f', '#d29bf0', '#ff8078', '#3fcdbd', '#e2b13c', '#a9b7cc'];
  var LEVEL = ['Off', 'A little', 'Normal', 'A lot'], AMT = [0, .4, 1, 2.5], CUT = [.8, .9, .95, .98, .99], CUTS = ['very loose', 'loose', 'normal', 'strict', 'very strict'], LIMIT = 800, K = 60;
  var SAY = { concepts: 'what the words mean', language: 'how the text is worded', nouns: 'things and names mentioned', features: 'values in common', facts: 'numbers that are close', links: 'linked to the same items' };
  var root = null, el = {}, W = null, map = null, R = null, key = 0, C = null, mode = 'net', cur = {}, F = [], f = 0, zoom = null, pick = null, dot = -1, geo = null, X = null, L = [], keep = null, hueOf = null, HUE = HUE_L;
  var heat = 0, raf = 0, view = null, cam = { k: 1, x: 0, y: 0 }, before = null, want = null, busy = false, turn = 0, asked = null, rounds = [], axes = null, playT = 0, dye = null, restT = 0, askAt = 0, widths = new Map(), laid = false, doneTurn = 0;
  var frozen = false, tracked = new Set(), clock = 0, bareOnly = false, arrive = false, sorting = null, yaw = .5, tilt = .35, spin = false, view3 = null, goal = null, fam = null, conds = [], where = [], filterMs = 0, line = null, plates = null, frameAt = 0, camAt = null, turnAt = null, lineCol = '', frameMs = 16, morph = null, famU = 0, famWas = null, camV = [0, 0, 0], viewV = [0, 0, 0, 0], view3V = [0, 0, 0, 0, 0];   /* the 3D view's angle; where the camera is heading (a list of items, empty for all of them); the family looked at; the conditions */
  var defaults = function () { return { w: {}, feat: null, fact: null, min: .95, per: 3, dye: '' }; };
  var cap1 = function (s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }, short = function (k) { return String(k).replace(/ \(.*/, ''); }, bare = function (k) { return String(k).replace(/ \((%|\$|sq km|years)\)/, ''); };
  var midway = function (s) { return /^.[A-Z0-9]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); };   /* mid-sentence: Passage 2017 becomes passage 2017, GDP stays */
  var many = function () { return word('items'); }, one = function () { return word('item'); };
  var join = function (l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]; };
  var factWord = function () { return map && /\bvot(e|es|ed|ing)\b/i.test(map.name) ? 'votes' : 'facts'; }, lens = function (k) { return k === 'facts' ? factWord() : k; };   /* numbers that are votes are called votes */
  var isDate = function (k) { return map.dates.has(k); };
  function big(v) { v = +v; return isNaN(v) ? '' : Math.abs(v) >= 1e9 ? +(v / 1e9).toPrecision(3) + ' billion' : Math.abs(v) >= 1e6 ? +(v / 1e6).toPrecision(3) + ' million' : (+v.toPrecision(Math.abs(v) < 100 ? 3 : 6)).toLocaleString('en-US'); }
  function unit(k, v) { return isDate(k) ? new Date(+v).toISOString().slice(0, 10) : /\(%\)/.test(k) ? big(v) + '%' : /\(\$\)/.test(k) ? '$' + big(v) : /\(sq km\)/.test(k) ? big(v) + ' sq km' : /\byear\b/i.test(k) && Number.isInteger(+v) ? String(v) : big(v); }
  var nm = function (i) { return map.nodes[i].label; }, P = function (i, j) { return cur.P[i * R.n + j]; };

  /* ---------------------------------------------------------------- the data: up to LIMIT items, with what each column holds */
  /* how much of the table an item fills, 0 to 1: a senator of many years stays through a change of year, so that name goes first */
  function held(i) { if (!map.held) { var most = 1; map.held = map.nodes.map(function (x) { var n = Object.keys(x.attrs).length; if (n > most) most = n; return n; }).map(function (n) { return n / most; }); } return map.held[i]; }
  /* the name each family is known by: its most typical member, or one that fills clearly more of the table */
  var ledBy = null, led = null;
  function leaders() { if (ledBy !== cur.list) { ledBy = cur.list; led = new Set(cur.list.map(function (g) { var b = g.star; g.items.forEach(function (i) { if (held(i) > held(b) + .1) b = i; }); return b; })); } return led; }
  function pairsIn() { return map.deg.some(function (d) { return d > 0; }); }
  function gather() {
    var g = S.dg || S.graph, all = g.nodes, lc = NFMLinkCols.pending(S.graph), deg = new Float64Array(all.length), pos = new Map(), pairs = [], i;
    for (i = 0; i < all.length; i++) pos.set(all[i].id, i);
    var see = function (a, b) { if (a === undefined || b === undefined || a === b) return; deg[a]++; deg[b]++; pairs.push(a, b); };
    if (lc) S.graph.edges.length; S.graph.edges.forEach(function (e) { see(pos.get(e.from), pos.get(e.to)); });
    var ids = all.map(function (_, q) { return q; }).filter(function (q) { return !all[q].ghost; });
    if (ids.length > LIMIT) { ids.sort(function (a, b) { return deg[b] - deg[a] || a - b; }); 
      /* the items with the most links; where many tie for the last places, they are taken evenly from the whole list, not from its top */
      var last = deg[ids[LIMIT - 1]], sure = ids.filter(function (q) { return deg[q] > last; }), tie = ids.filter(function (q) { return deg[q] === last; }), room = LIMIT - sure.length;
      for (i = 0; i < room; i++) sure.push(tie[Math.floor((i + .5) * tie.length / room)]); ids = sure.sort(function (a, b) { return a - b; }); }
    var at = new Int32Array(all.length).fill(-1); ids.forEach(function (q, k) { at[q] = k; });
    var links = []; for (i = 0; i < pairs.length; i += 2) if (at[pairs[i]] >= 0 && at[pairs[i + 1]] >= 0) links.push([at[pairs[i]], at[pairs[i + 1]]]);
    var nodes = ids.map(function (q) { var x = all[q]; return { id: x.id, label: x.label === undefined || x.label === '' ? String(x.id) : String(x.label), group: x.group === undefined || x.group === null ? '' : String(x.group), attrs: {} }; });
    var cols = [], dates = new Set(), prof = S.prof.nodes.filter(function (c) { return c.key !== 'label' && c.key !== 'valence'; });
    prof.forEach(function (c) {
      var k = c.name || c.key, vals = ids.map(function (q) { var x = all[q], v = x.attrs && own(x.attrs, c.key) ? x.attrs[c.key] : c.key === 'group' ? x.group : undefined; return v === null || v === '' ? undefined : v; });
      if (cols.some(function (y) { return y[0] === k; })) return;
      var full = vals.filter(function (v) { return v !== undefined; }); if (full.length < 2) return;
      var num = c.kind === 'date' ? NFMColumns.dateMs : c.kind === 'number' ? function (v) { return NFMColumns.num(v); } : null;
      if (num) {
        vals = vals.map(function (v) { if (v === undefined) return v; var n = num(v); return n === n && n !== null ? n : undefined; }); full = vals.filter(function (v) { return v !== undefined; });
        var uniq = new Set(full).size; if (uniq < 2) return;
        if (c.kind === 'number' && /(^|[\s_.-])(id|key|index|row|zip|postal|phone|code|no)$/i.test(k) && full.every(Number.isInteger)) return;   /* a label written in digits, not an amount */
        cols.push([k, 'fact']); if (c.kind === 'date') dates.add(k);
      } else {
        var len = 0, parts = 0, seen = new Map(); full.forEach(function (v) { var p = String(v).split(/[;|]/); len += String(v).length / p.length; parts += p.length; p.forEach(function (s) { s = s.trim().toLowerCase(); seen.set(s, (seen.get(s) || 0) + 1); }); });
        if (len / full.length > 60) cols.push([k, 'text']);
        else { var shared = false; seen.forEach(function (n) { if (n > 1) shared = true; }); if (!shared || seen.size === 1 && full.length === vals.length) return; cols.push([k, 'feature']); }   /* every value different, or all the same: nothing to compare by */
      }
      vals.forEach(function (v, q) { if (v !== undefined) nodes[q].attrs[k] = v; });
    });
    return { nodes: nodes, cols: cols, links: links, dates: dates, total: all.length, deg: Float64Array.from(ids, function (q) { return deg[q]; }), name: S.graph.name || 'Untitled' };
  }

  /* ---------------------------------------------------------------- the worker and its word lists, unpacked on first use */
  function un(id) { var s = $(id).textContent, b = typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); }
  function begin() {
    stopWorker(); stopPlay(); key++; var my = key; map = gather(); R = null; busy = false; want = null; cur = {}; X = null; pick = null; dot = -1; zoom = null; keep = null; before = null; L = []; conds = []; fam = null; goal = null; spin = false; view3 = null; laid = false; plates = NamePlates(); line = null; tracked = new Set();
    var n = map.nodes.length; el.body.hidden = true; el.wait.hidden = false; el.wait.textContent = '';
    if (n < 5) { el.wait.append(h('p', null, map.total ? 'Comparing needs at least 5 ' + many() + '. This map has ' + map.total + '.' : 'Bring in some data first, and this tab shows which ' + many() + ' are alike.'), h('button', { class: 'primary', onclick: function () { showTab('data'); } }, 'Go to Data')); return; }
    var byLinks = map.links.length > 0 && map.cols.every(function (c) { return /^(group|label)$/i.test(c[0]) || c[0] === word('Group'); }); if (byLinks) map.cols = []; if (!byLinks && !map.cols.length) { el.wait.append(h('p', null, 'There is nothing to compare yet: the ' + many() + ' have no columns and no links.')); return; }
    el.wait.append(gathering(), h('p', { role: 'status' }, 'Comparing all ' + (n * (n - 1) / 2).toLocaleString('en-US') + ' pairs\u2026'));
    startWorker(my, byLinks);
  }
  function startWorker(my, byLinks) {
    /* both stand after the app in the page, so the app starts before the browser reads them */
    (document.readyState === 'loading' ? new Promise(function (r) { document.addEventListener('DOMContentLoaded', r, { once: true }); }) : Promise.resolve()).then(function () { return Promise.all([un('nfm-alike-src'), un('nfm-words-src')]); }).then(function (r) {
      if (my !== key) return; var code = new TextDecoder().decode(r[0]), len = new DataView(r[1]).getUint32(0, true), tab = JSON.parse(new TextDecoder().decode(new Uint8Array(r[1], 4, len))), vec = r[1].slice(4 + len), url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      W = new Worker(url); URL.revokeObjectURL(url); W.onmessage = heard; W.onerror = function (e) { trouble(e.message); };
      W.postMessage({ map: { nodes: map.nodes, cols: map.cols, links: byLinks ? map.links : null }, tab: tab, vec: vec, deg: map.deg, want: Math.max(2, Math.min(8, Math.round(Math.sqrt(map.nodes.length / 2)))), key: my }, [vec]);
    }).catch(function (e) { if (my === key) trouble(e && e.message); });
  }
  /* shown while the comparing runs: mixed dots that keep sorting themselves into two groups. Only moves and fades, so it keeps going while the page is busy. */
  function gathering() { var l = [], k, c, w; for (k = 0; k < 24; k++) { c = k % 6; w = (k * 7 + (k >> 2)) % 2; l.push(h('i', { class: w ? 'b' : '', style: { '--x': (c * 18 - 45) + 'px', '--y': ((k / 6 | 0) * 18 - 27) + 'px', '--u': ((w ? 1 : -1) * 42 + ((k >> 1) % 3 - 1) * 15) + 'px', '--v': (((k >> 1) / 3 | 0) * 15 - 22) + 'px', '--d': (k * 37 % 24) * 14 + 'ms' } })); } return h('div', { class: 'alk-dots', 'aria-hidden': 'true' }, l); }
  function stopWorker() { if (W) { W.terminate(); W = null; } }
  function trouble(why) { stopWorker(); if (window.NFMReport && NFMReport.error) try { NFMReport.error(new Error('alike: ' + why)); } catch (e) { /* only a note */ } el.body.hidden = true; el.wait.hidden = false; el.wait.textContent = ''; el.wait.append(h('p', null, 'The comparing stopped with an error, so there is nothing to show.'), h('button', { onclick: begin }, 'Try again')); }
  function post(m) { m.key = key; if (W) W.postMessage(m); }
  function heard(e) {
    var d = e.data; if (d.key !== key) return; if (d.bad) { trouble(d.bad); return; }
    if (d.n) { R = d; map.group = map.cols.some(function (c) { return c[0].toLowerCase() === 'group'; }) ? 'Group' : word('Group'); ready(); return; }
    if (d.why) { if (asked && pick && asked[0] === d.i && asked[1] === d.j) card(d); return; }
    if (d.P) { busy = false; if (want) { send(); return; } cur.P = d.P; if (sieve()) sift(); api.linesMs = performance.now() - d.t; relink(true); panel(); if (mode !== 'grid') { if (dot >= 0) spot(); else head(); } return; }
    if (d.list && d.go === turn) { settle(d); if (mode === 'grid') show(); else { fams(); wake(0); } doneTurn = d.go; }
  }
  function send() { busy = true; post(want); want = null; }

  /* ---------------------------------------------------------------- the reader's choice, kept with the map's view settings */
  function lvl(k) { return C.w[k] === undefined ? 2 : C.w[k]; }
  function colsOf(k) { return k === 'features' ? R.feat : k === 'facts' ? R.fact : null; }
  function pickedOf(k) { var a = colsOf(k); return a && ((k === 'features' ? C.feat : C.fact) || a); }
  /* Number columns named by year ("Passage 2017", "Passage 2018") are picked by what and by when, instead of one long list. */
  function yearsOf(cols) {
    var A = { of: {}, what: [], when: [] }; cols.forEach(function (c) { var m = /^(.*?)[\s_.-]*\b((?:19|20)\d\d)\b[\s_.-]*(.*)$/.exec(c); if (!m) return; var k = (m[1] + (m[1] && m[3] && m[3].charAt(0) !== '(' ? ' ' : m[3] ? ' ' : '') + m[3]).trim() || 'Value'; A.of[c] = [k, m[2]]; if (A.what.indexOf(k) < 0) A.what.push(k); if (A.when.indexOf(m[2]) < 0) A.when.push(m[2]); });
    A.when.sort(); return A.when.length > 1 && Object.keys(A.of).length === cols.length && cols.length >= A.what.length * 1.5 ? A : null;
  }
  function chosen(q) { var l = C.fact || R.fact, k = q === 'what' ? 0 : 1; return axes[q].filter(function (v) { return l.some(function (c) { return axes.of[c][k] === v; }); }); }
  function pickAxes(what, when) { var l = R.fact.filter(function (c) { return what.indexOf(axes.of[c][0]) >= 0 && when.indexOf(axes.of[c][1]) >= 0; }); C.fact = !l.length || l.length === R.fact.length ? null : l; if (!lvl('facts')) C.w.facts = 2; }
  function used() { return R.on.filter(function (k) { return lvl(k) > 0; }); }
  function by() {
    var u = used(); if (!u.length) return '';
    if (u.length === R.on.length && u.length > 1 && u.every(function (k) { return lvl(k) === lvl(u[0]) && (!colsOf(k) || pickedOf(k).length === colsOf(k).length); })) return 'everything';
    var l = []; u.forEach(function (k) { var a = colsOf(k), p = pickedOf(k); if (k === 'facts' && axes && p.length < a.length) { var what = chosen('what'), when = chosen('when'); l.push((what.length < axes.what.length ? what.length > 3 ? what.length + ' types of ' + factWord() : join(what.map(function (x) { return midway(short(x)); })) : factWord()) + (when.length < axes.when.length ? ' in ' + (when.length > 3 ? when[0] + ' to ' + when[when.length - 1] : join(when)) : '')); } else if (a && (p.length < a.length && p.length <= 3 || a.length === 1 && u.length === 1)) p.forEach(function (x) { l.push(midway(short(x))); }); else l.push(lens(k)); });
    return join(l) + (l.length === 1 ? ' only' : '');
  }
  function onlyName(k) { var a = colsOf(k); return (a && a.length === 1 ? midway(short(a[0])) : lens(k)) + ' only'; }
  function store() { S.V.alike = { mode: mode, w: C.w, feat: C.feat, fact: C.fact, min: C.min, per: C.per, dye: C.dye }; saveView(); }
  function recall() {   /* saved text can say anything: take only what fits this map */
    var v = S.V && S.V.alike, c = defaults(); if (!isPlain(v)) { C = c; return; }
    if (['grid', 'net', 'deep', 'line'].indexOf(v.mode) >= 0) mode = v.mode;
    if (isPlain(v.w)) R.on.forEach(function (k) { if (own(v.w, k) && [0, 1, 2, 3].indexOf(v.w[k]) >= 0) c.w[k] = v.w[k]; });
    [['feat', R.feat], ['fact', R.fact]].forEach(function (q) { if (Array.isArray(v[q[0]])) { var l = v[q[0]].filter(function (x) { return q[1].indexOf(x) >= 0; }); if (l.length && l.length < q[1].length) c[q[0]] = l; } });
    if (CUT.indexOf(v.min) >= 0) c.min = v.min; if ([1, 2, 3, 4, 5, 6].indexOf(v.per) >= 0) c.per = v.per; if (typeof v.dye === 'string') c.dye = v.dye; C = c;
  }
  function set(fn, quiet) { before = quiet ? null : cur.P; fn(); relined(); pick = null; dot = -1; fam = null; goal = null; zoom = null; store(); panel(); ask(); }
  function only(k, col) { return function () { C.w = {}; R.on.forEach(function (x) { C.w[x] = x === k ? 2 : 0; }); C.feat = C.fact = null; if (col && colsOf(k).length > 1) C[k === 'features' ? 'feat' : 'fact'] = [col]; }; }
  function every() { C.w = {}; C.feat = C.fact = null; }
  function ask() {   /* works it out again in the background; only the newest choice counts */
    var u = used(), w = {}; if (!u.length) { L = []; X.deg.fill(0); counts(); wake(0); say('Nothing is turned on, so nothing is joined. Turn one on.'); return; }
    R.on.forEach(function (k) { w[k] = AMT[lvl(k)]; });
    want = { go: ++turn, t: performance.now(), pick: { w: w, feat: C.feat, fact: C.fact }, only: u.length === 1 && colsOf(u[0]) && pickedOf(u[0]).length < colsOf(u[0]).length ? pickedOf(u[0]) : null }; if (!busy) send();
  }

  /* ---------------------------------------------------------------- families: a number and a color that stay with most of their members */
  function settle(d) {
    /* the grid too runs from Democrats to Republicans */
    var at = [0, 0], c = [0, 0]; d.order.forEach(function (i, q) { var s = wing(i); if (s) { s = s < 0 ? 0 : 1; at[s] += q; c[s]++; } }); if (c[0] && c[1] && at[0] / c[0] > at[1] / c[1]) { d.order.reverse(); d.list.reverse(); d.list.forEach(function (g) { g.items.reverse(); }); }
    var old = cur.full && cur.full.list;
    if (old) {
      var all = [], taken = new Set(), done = new Set(); d.list.forEach(function (g, a) { old.forEach(function (o) { var s = new Set(o.items), c = g.items.filter(function (i) { return s.has(i); }).length; if (c) all.push([c / Math.sqrt(g.items.length * o.items.length), a, o.hue]); }); });
      all.sort(function (x, y) { return y[0] - x[0]; }); all.forEach(function (q) { if (!done.has(q[1]) && !taken.has(q[2])) { done.add(q[1]); taken.add(q[2]); d.list[q[1]].hue = q[2]; } });
      d.list.forEach(function (g) { if (g.hue === undefined) { var x = 0; while (taken.has(x)) x++; g.hue = x; taken.add(x); } });
    } else d.list.forEach(function (g, k) { g.hue = k; });
    cur.full = { order: d.order, list: d.list }; cur.weak = !!d.weak; sift();
  }
  function sift() {
    var a = cur.full; if (!a) return; cur.order = a.order.filter(function (i) { return !keep || keep[i]; });
    cur.list = a.list.map(function (g) { return Object.assign({}, g, { items: g.items.filter(function (i) { return !keep || keep[i]; }) }); }).filter(function (g) { return g.items.length; });
    cur.list.forEach(function (g) { if (g.items.indexOf(g.star) < 0) g.star = g.items[0]; }); a.list.forEach(function (g) { g.items.forEach(function (i) { hueOf[i] = g.hue; }); });
  }
  function hue(k) { return HUE[k % HUE.length]; }
  function groupWords(g) {
    if (R.on[0] === 'links') return 'Linked to the same ' + many();
    var rg = g.traits.filter(function (t) { return t.kind === 'range'; }), out = [];
    if (rg.length) return rg.map(function (t) { return cap1(bare(t.col)) + ': ' + unit(t.col, t.lo) + (t.lo === t.hi ? '' : ' to ' + unit(t.col, t.hi)); }).join('; ');
    var take = function (low) { g.traits.some(function (t) { var s = t.kind === 'fact' ? (t.high ? (isDate(t.col) ? 'late ' : 'high ') : isDate(t.col) ? 'early ' : 'low ') + midway(short(t.col)) : String(t.value); if (t.kind === 'fact' ? t.lift < .3 : low ? t.lift < .1 : t.lift < .25 || t.in < .5) return false; if (out.indexOf(s) < 0) out.push(s); return out.length === 3; }); };
    take(false); if (out.length) return (g.items.length > 1 ? 'Most have ' : 'Has ') + out.join(', '); take(true); return out.length ? (g.items.length > 1 ? 'Many have ' : 'Has ') + out.join(', ') : 'A mixed group';
  }

  /* ---------------------------------------------------------------- one plain finding at the top */
  function say(t) { el.h.textContent = t; }
  function best(Q, i) { var b = -1, k = -1, n = R.n; for (var j = 0; j < n; j++) if (j !== i && (!keep || keep[j]) && Q[i * n + j] > b) { b = Q[i * n + j]; k = j; } return k; }
  /* The biggest thing the picture shows: colors that keep to themselves, or a few items off on their own, or separate clusters. */
  function pattern() {
    var n = R.n, i, up = Int32Array.from({ length: n }, function (_, q) { return q; }), top = function (q) { while (up[q] !== q) q = up[q] = up[up[q]]; return q; }, size = new Map(), out = [];
    if (L.length < 5) return '';
    L.forEach(function (l) { up[top(l[0])] = top(l[1]); }); for (i = 0; i < n; i++) if (X.deg[i]) { var r = top(i); if (!size.has(r)) size.set(r, []); size.get(r).push(i); }
    var parts = Array.from(size.values()), big = parts.filter(function (p) { return p.length >= 5; }), few = parts.filter(function (p) { return p.length < 4; }), shown = 0, mix = [];
    if (dye) {
      var has = new Map(), same = 0, luck = 0; for (i = 0; i < n; i++) if (!keep || keep[i]) { shown++; has.set(tint(i), (has.get(tint(i)) || 0) + 1); }
      L.forEach(function (l) { if (tint(l[0]) === tint(l[1])) same++; }); has.forEach(function (c) { luck += c * c / shown / shown; });
      var two = dye.key.filter(function (k) { return has.get(k[1]) >= Math.max(5, shown * .1); }).sort(function (a, b) { return has.get(b[1]) - has.get(a[1]); }), name = function (k) { return PARTY[k[0].toLowerCase()] !== undefined ? k[0] + 's' : '\u201c' + k[0] + '\u201d'; };
      if (two.length === 2) {
        mix = L.filter(function (l) { var a = tint(l[0]), b = tint(l[1]); return a === two[0][1] && b === two[1][1] || a === two[1][1] && b === two[0][1]; }); var ab = name(two[0]) + ' and ' + name(two[1]), rare = 2 * has.get(two[0][1]) * has.get(two[1][1]) / shown / shown * L.length / 4;
        if (!mix.length) out.push('no line joins ' + ab + '.'); else if (mix.length <= 3 && mix.length < rare) out.push(mix.length === 1 ? 'only one line joins ' + ab + ': ' + nm(mix[0][0]) + ' and ' + nm(mix[0][1]) + '.' : 'only ' + mix.length + ' of ' + nfmt(L.length) + ' lines join ' + ab + '.');
      }
      if (!out.length && same / L.length >= .7 && same / L.length >= 1.5 * luck) out.push((same === L.length ? 'every line stays' : Math.floor(100 * same / L.length) + '% of lines stay') + ' within one ' + (dye.key.every(function (k) { return PARTY[k[0].toLowerCase()] !== undefined; }) ? 'party.' : 'color.'));
    }
    if (mix.length === 1 && few.length === 1 && few[0].length === 2 && few[0].indexOf(mix[0][0]) >= 0) out[0] = out[0].replace(/\.$/, ', who stand apart from the rest.');
    else if (big.length && few.length === 1) out.push((out.length ? cap1(join(few[0].map(nm))) : join(few[0].map(nm))) + ' stand apart, joined only to each other.');
    else if (!out.length && big.length > 1 && big.length < 6) out.push('the joined ' + many() + ' form ' + big.length + ' separate clusters.');
    return out.join(' ');
  }
  function head() {
    fam = null; if (mode === 'line') { if (line) lineWord(); return; } if (conds.length && !X.ids.length && !X.lone.length) { say('Nothing meets ' + (conds.length > 1 ? 'all of these conditions.' : 'this condition.')); return; }
    /* the biggest pattern on screen, or else whose closest match changed the most, among matches that are drawn */
    var Q = cur.P, n = R.n, w = by(), t = '', d = map.deg, g = [0];
    if (before) { for (var i = 0; i < n; i++) { if (keep && !keep[i]) continue; var a = best(before, i), b = best(Q, i); if (a < 0 || b < 0 || a === b || Q[i * n + b] < C.min) continue; var s = (Q[i * n + b] - Math.max(0, Q[i * n + a])) * Math.log(2 + d[i]) * Math.log(2 + d[b]) * Math.log(2 + d[a]); if (s > g[0]) g = [s, i, a, b]; } if (g[0] > 0) t = nm(g[1]) + ' is now closest to ' + nm(g[3]) + ', not ' + nm(g[2]) + '.'; }
    var p = pattern(); if (p) { say(w === 'everything' || R.on[0] === 'links' ? cap1(p) : 'Comparing ' + w.replace(/ only$/, '') + ': ' + p); return; }
    var each = 'ach ' + one() + ' is joined to the ' + (C.per > 1 ? C.per + ' it is' : 'one it is') + ' most like.';
    say(!L.length ? 'No two ' + many() + ' are this alike. Loosen \u201cHow alike to be joined\u201d.' : C.min > .95 && !t ? 'Only very alike ' + many() + ' are joined.' : (w === 'everything' || R.on[0] === 'links') && !t ? 'E' + each.replace('most like', R.on[0] === 'links' ? 'most like by shared links' : 'most like') : 'Comparing ' + w + ': ' + (t || 'e' + each));
  }
  function findings() {
    var n = R.n, A = R.P.all, pairs = [], link = new Set(), i, j, all = function (k) { return function () { return k; }; }; F = [];
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) if (A[i * n + j] > .9) pairs.push([A[i * n + j], i, j]); pairs.sort(function (a, b) { return b[0] - a[0]; });
    map.links.forEach(function (l) { link.add(Math.min(l[0], l[1]) * n + Math.max(l[0], l[1])); });
    F.push({ t: function () { return !cur.order.length ? 'Nothing meets ' + (conds.length > 1 ? 'all of these conditions.' : 'this condition.') : 'The ' + nfmt(cur.order.length) + ' ' + many() + (cur.weak && cur.list.length > 1 ? ' do not fall into clear families. These ' + cur.list.length + ' are only the closest fit.' : ' fall into ' + cur.list.length + (cur.list.length === 1 ? ' family.' : ' families.')); } });
    if (pairs[0]) F.push({ t: all(nm(pairs[0][1]) + ' and ' + nm(pairs[0][2]) + ' are the most alike of all.'), p: pairs[0] });
    var far = pairs.find(function (p) { var a = map.nodes[p[1]].group, b = map.nodes[p[2]].group; return a && b && a !== b; }); if (far) F.push({ t: all(nm(far[1]) + ' and ' + nm(far[2]) + ' are the most alike pair from different groups.'), p: far });
    var no = link.size ? pairs.find(function (p) { return p !== pairs[0] && p !== far && !link.has(p[1] * n + p[2]); }) : null; if (no) F.push({ t: all(nm(no[1]) + ' and ' + nm(no[2]) + ' are very alike, yet nothing links them on the map.'), p: no });
    if (R.on.indexOf('language') >= 0 && R.on.length > 1) { var Q = R.P.language, w = [-1]; pairs.forEach(function (p) { var v = Q[p[1] * n + p[2]]; if (v > w[0]) w = [v, p[1], p[2]]; }); if (w[0] > 0) F.push({ t: all(nm(w[1]) + ' and ' + nm(w[2]) + ' are described in the most similar words.'), p: w, lens: 'language' }); }
    var odd = [2]; for (i = 0; i < n; i++) { var b = -1, k = 0; for (j = 0; j < n; j++) if (j !== i && A[i * n + j] > b) { b = A[i * n + j]; k = j; } if (b < odd[0]) odd = [b, i, k]; } if (odd[0] < .95) F.push({ t: all(nm(odd[1]) + ' is the odd one out: its closest match is only ' + nm(odd[2]) + '.'), p: odd });
  }
  function find(k, stay) {
    f = k; var x = F[k]; zoom = null; if (!stay) { var l = x.lens || 'all', w = l === 'all' ? (R.on.length > 1 ? 'everything' : R.on[0] + ' only') : l + ' only'; if (by() !== w) set(l === 'all' ? every : only(l)); }
    pick = x.p ? [x.p[1], x.p[2]] : null; say(x.t()); el.pos.textContent = (k + 1) + ' of ' + F.length; show();
  }

  /* ---------------------------------------------------------------- the network */
  function relink(move) {
    var n = R.n, was = X.deg.slice(), i; L = AlikeLines(cur.P, n, C.per, C.min, keep); X.deg.fill(0); L.forEach(function (l) { X.deg[l[0]]++; X.deg[l[1]]++; });
    for (i = 0; i < n; i++) if (X.deg[i] && !was[i]) { var x = 0, y = 0, x3 = 0, y3 = 0, z3 = 0, m = 0; near(i).forEach(function (_, j) { if (was[j]) { x += X.xy[j * 2]; y += X.xy[j * 2 + 1]; x3 += X.q[j * 3]; y3 += X.q[j * 3 + 1]; z3 += X.q[j * 3 + 2]; m++; } }); if (m) { X.xy[i * 2] = x / m + (i % 7 - 3) * 6; X.xy[i * 2 + 1] = y / m + (i % 5 - 2) * 6; X.q[i * 3] = x3 / m + (i % 7 - 3) * 6; X.q[i * 3 + 1] = y3 / m + (i % 5 - 2) * 6; X.q[i * 3 + 2] = z3 / m + (i % 3 - 1) * 9; } if (!(X.t[i] < 1)) snap(i); }
    wire(); if (move) wake(1); counts();
  }
  function counts() {
    var n = keep ? keep.reduce(function (a, b) { return a + b; }, 0) : R.n, lone = 0; for (var i = 0; i < R.n; i++) if ((!keep || keep[i]) && !X.deg[i]) lone++;
    el.count.textContent = nfmt(L.length) + ' lines join ' + nfmt(n - lone) + ' of ' + nfmt(n) + ' ' + many() + '.' + (lone ? ' The ' + (lone === 1 ? 'other one is' : 'other ' + nfmt(lone) + ' are') + ' not this alike to any.' : '') + (map.total > R.n ? ' Compared: ' + (pairsIn() ? 'the ' + nfmt(R.n) + ' with the most links, of ' : nfmt(R.n) + ' taken evenly from the whole list of ') + nfmt(map.total) + '.' : '');
  }
  function near(i) { var s = new Map(); L.forEach(function (l) { if (l[0] === i) s.set(l[1], l[2]); else if (l[1] === i) s.set(l[0], l[2]); }); return s; }
  function wire() { X.ids = []; X.lone = []; for (var i = 0; i < R.n; i++) if (!keep || keep[i]) { if (X.deg[i]) { X.at[i] = X.ids.length; X.ids.push(i); } else X.lone.push(i); } X.lone.sort(function (a, b) { return map.deg[b] - map.deg[a]; }); X.pairs = new Int32Array(L.length * 2); L.forEach(function (l, k) { X.pairs[k * 2] = X.at[l[0]]; X.pairs[k * 2 + 1] = X.at[l[1]]; }); X.wire.forEach(function (l) { l.on = false; }); L.forEach(function (l) { var q = l[0] * R.n + l[1], o = X.wire.get(q); if (o) { o.on = true; o.s = l[2]; } else X.wire.set(q, { i: l[0], j: l[1], s: l[2], a: 0, on: true }); }); X.sub = new Float64Array(X.ids.length * 2); X.sub3 = new Float64Array(X.ids.length * 3); X.ver++; }
  /* What is drawn glides after the worked-out places on a soft spring (no overshoot), so nothing shakes. Dots and lines fade in and out. */
  function follow(dt) {   /* a new line waits until both of its dots are nearly in place, so a change never flashes a web of long lines */
    var calm = function (i) { return !keep || Math.abs(B[i * D] - A[i * D]) + Math.abs(B[i * D + 1] - A[i * D + 1]) < 9 && heat < .45; };
    var D = mode === 'deep' ? 3 : 2, A = D === 3 ? X.q : X.xy, B = D === 3 ? X.g3 : X.g2, V = D === 3 ? X.v3 : X.v2, n = R.n, mv = false, i, d, k, w = 7.5, h = dt / 1000, e = Math.exp(-w * h), want, fade = 1 - Math.exp(-dt / 170);
    for (i = 0; i < n; i++) {
      var on = !keep || keep[i]; want = on ? 1 : conds.length && !(X.gone && X.gone[i]) ? .13 : 0; if (Math.abs(want - X.al[i]) > .01) { X.al[i] += (want - X.al[i]) * fade; mv = true; } else X.al[i] = want;
      for (d = 0; d < D; d++) { k = i * D + d; var x = B[k] - A[k], c = V[k] + w * x; B[k] = A[k] + (x + c * h) * e; V[k] = (V[k] - w * c * h) * e; if (on && X.deg[i] && Math.abs(B[k] - A[k]) > .35) mv = true; }
    }
    X.wire.forEach(function (l, key) { want = l.on ? 1 : 0; if (Math.abs(want - l.a) > .02) { if (!want || l.a > .3 || calm(l.i) && calm(l.j)) l.a += (want - l.a) * fade; mv = true; } else { l.a = want; if (!want) X.wire.delete(key); } });
    return mv;
  }
  function snap(i) { for (var d = 0; d < 3; d++) { X.g3[i * 3 + d] = X.q[i * 3 + d]; X.v3[i * 3 + d] = 0; if (d < 2) { X.g2[i * 2 + d] = X.xy[i * 2 + d]; X.v2[i * 2 + d] = 0; } } }
  /* Places: the engine's own Force rounds, a gentle one at a time from where the dots already are, so a change glides. */
  function round(hot) {
    var l = X.ids, m = l.length, pull = 1 - .012 * Math.min(1, hot * 2), a, d, D = mode === 'deep' && laid ? 3 : 2, A = D === 3 ? X.q : X.xy, B = D === 3 ? X.sub3 : X.sub; if (!m) return;
    for (a = 0; a < m; a++) { for (d = 0; d < D; d++) B[a * D + d] = A[l[a] * D + d]; X.m[a] = 1; }
    getEngine().forceSim(B, m, D, X.pairs, X.m, 1, K, X.rnd, hot, hot);
    for (a = 0; a < m; a++) for (d = 0; d < D; d++) A[l[a] * D + d] = B[a * D + d] * pull;
  }
  /* 3D starts from the flat picture with a little depth, and the same rounds pull it apart. */
  function deepen() { if (X.isDeep) return; X.isDeep = true; for (var i = 0; i < R.n; i++) { X.q[i * 3] = X.xy[i * 2]; X.q[i * 3 + 1] = X.xy[i * 2 + 1]; X.q[i * 3 + 2] = (X.rnd() - .5) * K; snap(i); } }
  function place(then) {   /* the first layout, worked out in short turns so the page stays responsive */
    var n = R.n, s = 11; X = { t: new Float32Array(n), xy: new Float64Array(n * 2), at: new Int32Array(n), m: new Float64Array(n), sub: null, deg: new Int32Array(n), ids: [], lone: [], pairs: null, sx: new Float32Array(n), sy: new Float32Array(n), q: new Float64Array(n * 3), sub3: null, bx: new Float32Array(n), by: new Float32Array(n), gx: new Float32Array(n), gy: new Float32Array(n), far: new Float32Array(n), size: new Float32Array(n).fill(1), ver: 0, seen: {}, isDeep: false, g2: new Float64Array(n * 2), v2: new Float64Array(n * 2), g3: new Float64Array(n * 3), v3: new Float64Array(n * 3), al: new Float32Array(n), wire: new Map(), gone: null, ox: new Float32Array(n).fill(-99), oy: new Float32Array(n), lx: new Float32Array(n).fill(-1), ly: new Float32Array(n), strip: -1, rnd: function () { s = s * 16807 % 2147483647; return s / 2147483647; } };
    cur.order.forEach(function (i, q) { var a = q / n * 6.2832, r = K * Math.sqrt(n / 171) * (4 + 2 * (q % 3)); X.xy[i * 2] = r * Math.cos(a); X.xy[i * 2 + 1] = r * Math.sin(a); });
    relink(false); var turns = n > 400 ? 160 : 260, q = 0, my = key; (function some() { if (my !== key || !X) return; var t = performance.now(); while (q < turns && performance.now() - t < 7) round(1.2 * Math.pow(.02, q++ / turns)); if (q < turns) setTimeout(some, 0); else { upright(9); for (var i = 0; i < R.n; i++) snap(i); then(); } })();
  }
  function wake(t) { heat = Math.max(heat, t); if (mode !== 'grid' && !raf && !frozen && S.tab === 'alike' && X) raf = requestAnimationFrame(tick); }
  function tick(beat) {   /* beat: the time of the frame itself, so everything moves by even steps */
    raf = 0; if (frozen || mode === 'grid' || S.tab !== 'alike' || !X) return; var t = performance.now(); if (spin) yaw += Math.min(.05, (beat - (tick.at || beat)) * .0004); tick.at = beat; clock = beat; X.seen[mode] = X.ver; if (mode === 'line') heat = 0;
    if (heat > .004) { round(.55 * heat); if (performance.now() - t < 4) round(.55 * heat); heat *= .955; upright(.08); } else heat = 0;   /* a second round only when the first was quick */
    var moving = paint(); rounds.push(performance.now() - t); if (rounds.length > 600) rounds.shift(); if (heat || moving || spin) raf = requestAnimationFrame(tick); else tick.at = 0;
  }
  function width(c, s, font) { var k = font + s, w = widths.get(k); if (w === undefined) { c.font = font; widths.set(k, w = c.measureText(s).width); if (widths.size > 6000) widths.clear(); } return w; }
  /* A name is drawn once, with its outline, into a small picture that later frames copy: writing outlined text every frame was the slowest part of a moving network. */
  function sizeOf() { var phone = innerWidth <= 820, w = el.nbox.clientWidth, H = root.clientHeight; return { phone: phone, w: w, h: root.dataset.full ? Math.max(240, H - (mode === 'line' ? 78 : 22)) : phone ? Math.round(Math.min(H * .56, w * 1.05)) : Math.max(380, H - 160) }; }
  function fit(cv, w, h2) { var d = Math.max(1, window.devicePixelRatio || 1), a = Math.round(w * d), b = Math.round(h2 * d); if (cv.width !== a || cv.height !== b) { cv.style.width = w + 'px'; cv.style.height = h2 + 'px'; cv.width = a; cv.height = b; return true; } return false; }
  /* the color key; made again when the app turns dark or light, so it always shows the colors of the dots */
  function legend() { mount(el.key, dye ? dye.key.map(function (k) { return h('span', null, [h('i', { style: { background: hue(k[1]) } }), k[0]]); }) : []); }
  function colors() { var s = getComputedStyle(document.documentElement), g = function (k) { return s.getPropertyValue(k).trim(); }; var dark = themeName() === 'dark', was = HUE; HUE = dark ? HUE_D : HUE_L; if (HUE !== was && dye) legend(); return { fg: g('--fg'), bg: g('--bg'), muted: g('--muted'), cell: dark ? '#e8ebf2' : '#1d2330', on: dark ? '#0d1220' : '#fff' }; }
  function paint() {
    var z = sizeOf(), phone = z.phone, w = z.w, h2 = z.h, cv = el.net, dpr = Math.max(1, window.devicePixelRatio || 1), c = pen2(cv), co = colors(), n = R.n, moving = false, i, q; if (w < 40) return false;
    if (fit(cv, w, h2)) { view = null; if (line) line.redo(); }
    var now = clock, dt = Math.min(50, now - frameAt || 16); frameAt = now; frameMs = dt;
    if (mode === 'line') { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h2); moving = chase(w, h2, 0, 0) || moving; moving = line.paint(c, { w: w, h: h2, dpr: dpr, now: now, phone: phone, cam: cam, co: co, hot: dot, only: bareOnly, follow: tracked, soft: painter(now, rounds[rounds.length - 1] || 0) }) || moving; if (!playT && !dot0()) lineWord(); if (cv.getAttribute('aria-label') !== el.h.textContent) cv.setAttribute('aria-label', el.h.textContent); return moving; }
    if (follow(dt)) moving = true;
    /* the row of items that are not this alike to any */
    var face0 = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', fs = phone ? 11 : 12.5, sf = fs + face0, slot = new Map(), strip = 0, more = null, lead = 'Not this alike to any:'; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h2);
    if (X.lone.length) {
      var lines = [[]], x0 = width(c, lead, sf) + 18, face = { phone: phone, dpr: dpr, fg: co.fg, bg: co.bg }, left = 0, rowsMax = phone ? 2 : 3;
      X.lone.forEach(function (i) { if (left) { left++; return; } var wd = plates.wide({ text: nm(i), ink: hue(tint(i)) }, face) + 26; if (x0 + wd > w - 60 && lines[lines.length - 1].length) { if (lines.length === rowsMax) { left = 1; return; } lines.push([]); x0 = 6; } lines[lines.length - 1].push([i, x0 + 5]); x0 += wd; });
      strip = lines.length * (fs + 9) + 8; lines.forEach(function (l, r) { l.forEach(function (s) { slot.set(s[0], [s[1], h2 - strip + 14 + r * (fs + 9)]); }); }); if (left) more = ['+' + left + ' more', x0 + 2, h2 - strip + 14 + (lines.length - 1) * (fs + 9)];
    }
    if (X.strip < 0) X.strip = strip; else if (Math.abs(strip - X.strip) > .4) { X.strip += (strip - X.strip) * .12; moving = true; } else X.strip = strip;
    var ids = X.ids, m = ids.length, x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity, H = h2 - X.strip, px = phone ? 26 : 58, py = phone ? 16 : 24;
    for (q = 0; q < m; q++) { var vx = X.g2[ids[q] * 2], vy = X.g2[ids[q] * 2 + 1]; if (vx < x1) x1 = vx; if (vx > x2) x2 = vx; if (vy < y1) y1 = vy; if (vy > y2) y2 = vy; } if (!m) x1 = x2 = y1 = y2 = 0;
    var deep = mode === 'deep', bx = X.bx, by = X.by, far = X.far, size = X.size; if (deep) moving = look3(w, H, px, py);
    var kx = Math.min(4, (w - 2 * px) / Math.max(1, x2 - x1)), ky = Math.min(4, (H - 2 * py) / Math.max(1, y2 - y1)), to = [Math.min(kx, ky * 1.35), Math.min(ky, kx * 1.35), (x1 + x2) / 2, (y1 + y2) / 2];
    if (deep) view = null; else if (!view) view = to; else view = view.map(function (v, r) { if (Math.abs(to[r] - v) > (r < 2 ? 1e-3 : .3)) moving = true; return spring(v, viewV, r, to[r], 11); });
    if (!deep) for (q = 0; q < R.n; q++) { bx[q] = (X.g2[q * 2] - view[2]) * view[0]; by[q] = (X.g2[q * 2 + 1] - view[3]) * view[1]; }
    /* where every dot is going: names are chosen for that place */
    var gx = X.gx, gy = X.gy; if (!deep) for (q = 0; q < R.n; q++) { gx[q] = (X.xy[q * 2] - to[2]) * to[0]; gy[q] = (X.xy[q * 2 + 1] - to[3]) * to[1]; }
    camAt = null; if (chase(w, H, px, py)) moving = true; var go2 = camAt || cam, steer = deep && turnAt.on;
    if (!camAt) { var cv0 = X.cam || (X.cam = [cam.k, cam.x, cam.y, 0, 0, 0]), e0 = Math.min(1, dt / 90); cv0[3] += (Math.log(cam.k / cv0[0]) / dt - cv0[3]) * e0; cv0[4] += ((cam.x - cv0[1]) / dt - cv0[4]) * e0; cv0[5] += ((cam.y - cv0[2]) / dt - cv0[5]) * e0; if (Math.abs(cv0[3]) > 1e-4 || Math.abs(cv0[4]) + Math.abs(cv0[5]) > .02) { steer = true; go2 = { k: Math.max(1, cam.k * Math.exp(cv0[3] * 300)), x: cam.x + cv0[4] * 300, y: cam.y + cv0[5] * 300 }; } }
    if (X.cam) { X.cam[0] = cam.k; X.cam[1] = cam.x; X.cam[2] = cam.y; }
    var k0 = cam.k, all = ids.concat(X.lone), faint = [], al = X.al, f0 = pick ? pick[0] : dot, N = pick ? new Map([[pick[1], 1]]) : f0 >= 0 ? near(f0) : null, sx = X.sx, sy = X.sy; sx.fill(-99); sy.fill(-99);
    for (q = 0; q < all.length; q++) { i = all[q]; var s = slot.get(i), go = X.deg[i] ? 0 : 1; if (Math.abs(go - X.t[i]) > .004) { X.t[i] += (go - X.t[i]) * .12; moving = true; } else X.t[i] = go; if (go && (!s || cam.k > 1)) { X.lx[i] = -1; continue; } if (s) { if (X.lx[i] < 0) { X.lx[i] = s[0]; X.ly[i] = s[1]; } else { var ex = s[0] - X.lx[i], ey = s[1] - X.ly[i]; if (Math.abs(ex) + Math.abs(ey) > .4) moving = true; X.lx[i] += ex * .12; X.ly[i] += ey * .12; } s = [X.lx[i], X.ly[i]]; } else X.lx[i] = -1; var a = bx[i] * k0 + w / 2 + cam.x, b = by[i] * k0 + H / 2 + cam.y, u = X.t[i]; sx[i] = s ? a + (s[0] - a) * u : a; sy[i] = s ? b + (s[1] - b) * u : b; if (s && go) { gx[i] = s[0]; gy[i] = s[1]; } else { gx[i] = gx[i] * go2.k + w / 2 + go2.x; gy[i] = gy[i] * go2.k + H / 2 + go2.y; } }
    if (morph) { morph.u = Math.min(1, morph.u + dt / 900); var mu = 1 - morph.u * morph.u * (3 - 2 * morph.u); for (i = 0; i < R.n; i++) if (sx[i] > -90 && morph.x[i] > -90) { sx[i] += (morph.x[i] - sx[i]) * mu; sy[i] += (morph.y[i] - sy[i]) * mu; } if (morph.u === 1) morph = null; moving = true; }   /* flat to 3D and back: every dot glides from where it was */
    if (keep) for (i = 0; i < R.n; i++) if (!keep[i] && al[i] > .015) { faint.push(i); sx[i] = bx[i] * k0 + w / 2 + cam.x; sy[i] = by[i] * k0 + H / 2 + cam.y; }
    var rowHead = function () { if (strip && !N && cam.k === 1) { c.font = sf; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = co.muted; c.fillText(lead, 4, h2 - strip + 14); if (more) c.fillText(more[0], more[1], more[2]); } }; var soft = painter(now, rounds[rounds.length - 1] || 0); if (soft) c = soft.begin(c, co.bg); else rowHead();
    if (fam) famWas = fam.set; var fu = fam ? 1 : 0; if (Math.abs(fu - famU) > .01) { famU += (fu - famU) * (1 - Math.exp(-dt / 170)); moving = true; } else famU = fu;
    var few = Math.sqrt(Math.min(1, 200 / Math.max(1, m))), r0 = (phone ? 3.4 : 4.6) * Math.max(.6, few) * Math.min(1.6, Math.sqrt(k0)), rad = function (i) { return (r0 + Math.min(phone ? 3 : 5, Math.sqrt(X.deg[i]) * (phone ? .7 : 1.1) * few)) * (deep ? size[i] : 1); }, G = famU > 0 && !N ? famWas : null, dimmer = famU, lit = function (i) { return N ? i === f0 || N.has(i) : !G || G.has(i); };
    if (deep) all.sort(function (a, b) { return far[b] - far[a]; });   /* the nearest is drawn last */
    /* lines, gathered by look so the pen changes rarely, but each stroked by itself: one long path of many lines took WebKitGTK 28 ms a frame instead of 19 */
    var bins = new Map(); X.wire.forEach(function (o) { var l = [o.i, o.j, o.s, o.a]; if (sx[l[0]] < -90 || sx[l[1]] < -90) return; var on = N && (l[0] === f0 && N.has(l[1]) || l[1] === f0 && N.has(l[0])), s = Math.round(4 * Math.max(0, (l[2] - C.min) / (1 - C.min))), z3 = deep ? Math.round((far[l[0]] + far[l[1]]) * 1.5) : 0, dim = G && !(G.has(l[0]) && G.has(l[1])), aq = Math.ceil(o.a * 6), k = (on ? 'a' : s) + '|' + aq + '|' + z3 + (dim ? 'd' : '') + '|' + (tint(l[0]) === tint(l[1]) ? tint(l[0]) : 'x'), p = bins.get(k); if (!p) bins.set(k, p = { a: aq / 6, on: on, dim: dim, z: 1 - .22 * z3, s: s / 4, c: tint(l[0]) === tint(l[1]) ? hue(tint(l[0])) : co.fg, l: [] }); p.l.push(l); });
    bins.forEach(function (p) { c.globalAlpha = p.a * (N ? p.on ? .95 : .07 : (.22 + .4 * p.s) * p.z * (p.dim ? 1 - dimmer * .85 : 1)); c.strokeStyle = p.c; c.lineWidth = p.on ? 2.6 : (.7 + 1.5 * p.s) * Math.max(.6, few); p.l.forEach(function (l) { c.beginPath(); c.moveTo(sx[l[0]], sy[l[0]]); c.lineTo(sx[l[1]], sy[l[1]]); c.stroke(); }); });
    if (pick && !L.some(function (l) { return l[0] === Math.min(pick[0], pick[1]) && l[1] === Math.max(pick[0], pick[1]); })) { c.globalAlpha = .9; c.strokeStyle = co.fg; c.lineWidth = 2; c.setLineDash([5, 5]); c.beginPath(); c.moveTo(sx[pick[0]], sy[pick[0]]); c.lineTo(sx[pick[1]], sy[pick[1]]); c.stroke(); c.setLineDash([]); }
    faint.forEach(function (i) { c.globalAlpha = al[i]; c.fillStyle = hue(tint(i)); c.beginPath(); c.arc(sx[i], sy[i], rad(i), 0, 7); c.fill(); });
    for (q = 0; q < all.length; q++) { i = all[q]; if (sx[i] < -50) continue; c.globalAlpha = al[i] * (lit(i) || !N ? (deep && i !== f0 ? 1 - .5 * far[i] : 1) * (lit(i) ? 1 : 1 - .84 * dimmer) : .16); c.fillStyle = hue(tint(i)); c.beginPath(); c.arc(sx[i], sy[i], rad(i) * (tracked.has(i) ? 1.35 : 1), 0, 7); c.fill(); c.lineWidth = i === f0 || tracked.has(i) ? 2.5 : 1.2; c.strokeStyle = i === f0 || tracked.has(i) ? co.fg : co.bg; c.stroke(); }
    if (soft) { c = soft.end(); rowHead(); }
    /* names: chosen and kept steady by NamePlates (38-labels.js) */
    var stars = leaders(), list = [], dots = [];
    all.forEach(function (i) {
      if (sx[i] < -50) { X.ox[i] = -99; return; } var sp = X.ox[i] < -90 ? 0 : Math.hypot(sx[i] - X.ox[i], sy[i] - X.oy[i]) * 1000 / dt; X.ox[i] = sx[i]; X.oy[i] = sy[i]; dots.push([sx[i], sy[i], rad(i), i, gx[i], gy[i]]);
      var row = !X.deg[i], p = i === f0 || pick && i === pick[1] ? 9e3 : tracked.has(i) && lit(i) ? 8e3 : !lit(i) && (N || fam) ? 0 : N ? 1e3 + N.get(i) : row ? 400 : stars.has(i) ? 500 : X.deg[i] * 2 + 30 * held(i) + Math.log(1 + map.deg[i]) - (deep ? far[i] * 8 : 0); if (!lit(i) && (N || fam) && !(p >= 9e3)) return;
      list.push({ id: i, x: sx[i], y: sy[i], gx: gx[i], gy: gy[i], r: rad(i), p: Math.max(.1, p), text: nm(i), ink: hue(tint(i)), big: p >= 500, sides: row ? [0] : null, hold: al[i] > .6 && (row ? X.t[i] > .97 : X.t[i] < .06), speed: sp, busy: row ? 1e9 : 1 });
    });
    if (plates.draw(c, list, { w: w, h: h2, dpr: dpr, now: now, phone: phone, fg: co.fg, bg: co.bg, cap: slot.size + Math.round((phone ? 16 : 30) * Math.min(1.8, Math.sqrt(k0))), dots: dots, ahead: steer ? 300 : 350, reach: steer ? 3 : 1.4, land: steer ? 0 : 40, pass: !steer, keepOff: [[w - (deep ? 152 : 104) - (el.fit.hidden ? 0 : 50), 0, w, 48]] })) moving = true;
    c.globalAlpha = 1; cv.setAttribute('aria-label', el.h.textContent + ' ' + el.count.textContent); return moving;
  }
  /* 3D: every dot turned, then drawn smaller and paler the farther it is. far runs from 0 (nearest) to 1. */
  function look3(w, H, px, py) {
    var l = X.ids.length ? X.ids : Array.from({ length: R.n }, function (_, i) { return i; }), m = l.length, c = [0, 0, 0], q, i, d, r = 1, mv = false;   /* nothing left after the conditions: the faint rest still has a place */
    for (q = 0; q < m; q++) for (d = 0; d < 3; d++) c[d] += X.g3[l[q] * 3 + d] / m;
    for (q = 0; q < m; q++) { i = l[q] * 3; r = Math.max(r, Math.hypot(X.g3[i] - c[0], X.g3[i + 1] - c[1], X.g3[i + 2] - c[2])); }
    /* a family looked at up close is turned around its own middle, so it never swings out of the picture */
    var own = fam ? fam.g.items.filter(function (i) { return X.deg[i] && (!keep || keep[i]); }) : []; if (own.length) { c = [0, 0, 0]; own.forEach(function (i) { for (d = 0; d < 3; d++) c[d] += X.g3[i * 3 + d] / own.length; }); }
    var to = [Math.min(w - 2 * px, H - 2 * py) / 2 / r, c[0], c[1], c[2], r]; if (!view3) view3 = to; else view3 = view3.map(function (v, k) { if (Math.abs(to[k] - v) > (k ? .3 : 1e-3)) mv = true; return spring(v, view3V, k, to[k], 11); });
    var cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), R3 = view3[4], eye = R3 * 3.2;
    var T = turnAt || (turnAt = { yaw: yaw, tilt: tilt, a: 0, b: 0, t: 0 }), nowT = clock, dT = Math.max(4, Math.min(100, nowT - T.t)), eT = Math.min(1, dT / 80); T.a += ((yaw - T.yaw) / dT - T.a) * eT; T.b += ((tilt - T.tilt) / dT - T.b) * eT; T.yaw = yaw; T.tilt = tilt; T.t = nowT; T.on = Math.abs(T.a) + Math.abs(T.b) > 3e-5; if (T.on) mv = true; else T.a = T.b = 0;
    var put = function (A, V, cy, sy, ct, st, X1, Y1, size, far) { for (var q = 0; q < R.n; q++) { var i = q * 3, x = A[i] - V[1], y = A[i + 1] - V[2], z = A[i + 2] - V[3], x1 = x * cy + z * sy, z1 = z * cy - x * sy, y1 = y * ct - z1 * st, z2 = z1 * ct + y * st, p = eye / Math.max(eye * .3, eye + z2); X1[q] = x1 * p * V[0]; Y1[q] = y1 * p * V[0]; if (size) { size[q] = p; far[q] = Math.max(0, Math.min(1, (z2 / R3 + 1) / 2)); } } };
    put(X.g3, view3, cy, sy, ct, st, X.bx, X.by, X.size, X.far); var ya = yaw + T.a * 300, ta = tilt + T.b * 300; put(X.q, view3, Math.cos(ya), Math.sin(ya), Math.cos(ta), Math.sin(ta), X.gx, X.gy);
    return mv;
  }
  /* one step of a soft spring without overshoot: it sets off gently, settles gently, and takes the same time at any frame rate */
  function spring(v, V, k, to, w) { var h = frameMs / 1000, e = Math.exp(-w * h), x = v - to, c = V[k] + w * x; V[k] = (V[k] - w * c * h) * e; return to + (x + c * h) * e; }
  /* Glides the camera to a family (or, for an empty list, back to everything), and stays with it while it moves or turns. */
  function chase(w, H, px, py) {
    if (!goal) { camV = [0, 0, 0]; return false; } var l = mode === 'line' ? [] : goal.filter(function (i) { return X.deg[i] && (!keep || keep[i]); }), to = { k: 1, x: 0, y: 0 };
    if (l.length) { var mid = function (A) { var v = l.map(function (i) { return A[i]; }).sort(function (a, b) { return a - b; }), cut = Math.floor(v.length * .05); return [v[cut], v[v.length - 1 - cut]]; }, a = mid(X.bx), b = mid(X.by), k = Math.max(1, Math.min(6, (w - 4 * px) / Math.max(1, a[1] - a[0]), (H - 6 * py) / Math.max(1, b[1] - b[0]))); if (k > 1.02) to = { k: k, x: -(a[0] + a[1]) / 2 * k, y: -(b[0] + b[1]) / 2 * k }; }
    var near = (camAt = to, Math.abs(to.k - cam.k) < .004 * to.k && Math.abs(to.x - cam.x) < .5 && Math.abs(to.y - cam.y) < .5);
    cam = near ? to : { k: spring(cam.k, camV, 0, to.k, 6), x: spring(cam.x, camV, 1, to.x, 6), y: spring(cam.y, camV, 2, to.y, 6) }; if (near) camV = [0, 0, 0]; if (near && !l.length) goal = null; if (el.fit.hidden !== (cam.k === 1)) { el.fit.hidden = cam.k === 1; free(); } return !near;
  }
  function focus(g) { pick = null; dot = -1; before = null; fam = { set: new Set(g.items), g: g }; goal = g.items.slice(); say(famName(g) + '.'); side(); wake(0); }
  function famName(g) { return g.items.length > 1 ? nm(g.star) + ' and ' + (g.items.length - 1) + ' more like it' : nm(g.star) + ', on its own'; }
  function pairUp(p) { fam = null; pick = p; say(nm(p[0]) + ' and ' + nm(p[1])); side(); asked = p; post({ i: p[0], j: p[1] }); wake(0); }
  function mates() { return Array.from(near(dot)).sort(function (a, b) { return b[1] - a[1]; }); }
  function spot() { fam = null; var l = mates(), w = by(); if (mode === 'line') { say(nm(dot) + '.'); side(); wake(0); return; } say(l.length ? nm(dot) + ' is most like ' + nm(l[0][0]) + (w === 'everything' ? '' : ', comparing ' + w) + '.' : nm(dot) + ' is not this alike to any other ' + one() + '.'); side(); wake(0); }
  function back() { if (mode === 'line') { dot = -1; pick = null; head(); side(); wake(0); return; } if (pick && dot >= 0) { pick = null; spot(); } else { if (fam) goal = []; pick = null; dot = -1; before = null; head(); side(); wake(0); } }
  function side() {
    var net = mode !== 'grid', l; el.spot.hidden = !(net && (dot >= 0 || fam) && !pick); el.card.hidden = el.why.hidden = !pick; el.fams.hidden = mode === 'line' || !!pick || dot >= 0 || !!fam;
    if (!el.spot.hidden && fam) { var g = fam.g; mount(el.spot, [h('h3', null, famName(g)), h('p', { style: { margin: 0 } }, groupWords(g) + '.'), h('button', { onclick: function () { dot = g.star; goal = null; spot(); } }, 'Closest matches of ' + nm(g.star)), g.items.length > 1 ? h('button', { onclick: function () { conds.push({ set: fam.set, name: famName(g) }); filter(); } }, 'Show only these ' + g.items.length) : null].filter(Boolean)); }
    else if (!el.spot.hidden) { l = mates(); mount(el.spot, [h('h3', null, l.length ? 'Closest to ' + nm(dot) : nm(dot))].concat(l.map(function (q) { return h('button', { class: 'mate', onclick: function () { pairUp([dot, q[0]]); } }, [h('i', { style: { background: hue(tint(q[0])) } }), h('span', null, nm(q[0])), h('small', null, 'See why \u203a')]); })).concat([h('button', { onclick: function () { var id = map.nodes[dot].id; showTab('map'); setSel([id]); } }, 'Show ' + nm(dot) + ' on the map')])); }
    if (net) { mount(el.hint2, pick || dot >= 0 || fam ? h('button', { onclick: back }, '\u2039 Back to all') : h('span', null, T('Click', 'Tap') + (mode === 'line' ? ' a dot to follow it through the years.' : ' a dot for its closest matches, or a line to see why two are alike.') + (mode === 'deep' || turns() ? ' Drag to turn it.' + T(' Scroll to zoom.', ' Pinch to zoom.') : T(' Scroll to zoom, drag to move.', ' Pinch to zoom.')))); if (!pick && dot < 0 && !fam) fams(); }
  }

  /* ---------------------------------------------------------------- the choices */
  function panel() {
    var kids = el.rows.children, i;
    for (i = 0; i < kids.length; i++) {
      var d = kids[i], k = d.dataset.k, v = lvl(k), a = colsOf(k); d.classList.toggle('off', !v); d.querySelector('[type=checkbox]').checked = v > 0; d.querySelector('[type=range]').value = v; d.querySelector('output').textContent = LEVEL[v];
      if (k === 'facts' && axes) { d.querySelectorAll('.chips').forEach(function (box) { var q = box.dataset.q, l = chosen(q), all = l.length === axes[q].length; box.querySelectorAll('button[data-c]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.c ? !all && l.indexOf(b.dataset.c) >= 0 : all)); }); }); }
      else if (a && a.length > 1) { var p = k === 'features' ? C.feat : C.fact; d.querySelector('summary').textContent = p ? 'Only ' + join(p.slice(0, 3).map(function (x) { return midway(short(x)); })) + (p.length > 3 ? ' and ' + (p.length - 3) + ' more' : '') : a.length === 2 ? 'Both columns. Pick one' : 'All ' + a.length + ' columns. Pick some'; d.querySelectorAll('.chips button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.c ? !!p && p.indexOf(b.dataset.c) >= 0 : !p)); }); }
    }
    el.min.value = CUT.indexOf(C.min); el.minv.textContent = CUTS[CUT.indexOf(C.min)]; el.per.value = C.per; el.perv.textContent = 'up to ' + C.per + ' each';
    var now = by(); [el.quick, el.lens].forEach(function (q) { q.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.on === now)); }); });
  }
  function fillPanel() {
    clear(el.rows); R.on.forEach(function (k) {
      var a = colsOf(k), fk = k === 'features' ? 'feat' : 'fact', row = h('div', { class: 'cmp', 'data-k': k }, [
        h('label', null, [h('input', { type: 'checkbox', onchange: function (e) { var on = e.target.checked; set(function () { C.w[k] = on ? 2 : 0; }); } }), h('span', null, [h('b', null, cap1(lens(k))), h('small', null, SAY[k])])]),
        h('div', { class: 'amt' }, [h('input', { type: 'range', min: 0, max: 3, step: 1, 'aria-label': 'How much ' + k + ' count', oninput: function (e) { var v = +e.target.value; if (v !== lvl(k)) set(function () { C.w[k] = v; }); } }), h('output')])]);
      if (k === 'facts' && axes) row.append(h('div', { class: 'axes' }, ['when', 'what'].map(function (q) {
        return h('div', { class: 'chips', 'data-q': q }, [''].concat(axes[q]).map(function (v) { return h('button', { 'data-c': v, onclick: function () { stopPlay(); set(function () { var o = { what: chosen('what'), when: chosen('when') }, now = o[q]; o[q] = !v || now.length === 1 && now[0] === v ? axes[q] : now.length === axes[q].length ? [v] : now.indexOf(v) >= 0 ? now.filter(function (x) { return x !== v; }) : now.concat([v]); pickAxes(o.what, o.when); }); } }, v ? short(v) : q === 'when' ? 'All years' : 'All types'); }).concat(q === 'when' ? [el.play = h('button', { class: 'play', onclick: function () { if (playT) stopPlay(); else play(0); } }, 'Play the years')] : []));
      })));
      else if (a && a.length > 1) row.append(h('details', null, [h('summary'), h('div', { class: 'chips' }, [''].concat(a).map(function (col) { return h('button', { 'data-c': col, onclick: function () { set(function () { if (!col) C[fk] = null; else { var now = C[fk] || []; now = now.indexOf(col) >= 0 ? now.filter(function (x) { return x !== col; }) : now.concat([col]); C[fk] = !now.length || now.length === a.length ? null : now; if (!lvl(k)) C.w[k] = 2; } }); } }, col ? short(col) : 'All'); }))]));
      el.rows.append(row);
    });
    var quick = []; if (R.on.length > 1) quick.push(['Everything', every, 'everything']);
    R.feat.slice().sort(function (a, b) { return coverage(b) - coverage(a); }).slice(0, 3).forEach(function (c) { if (R.on.length > 1 || R.feat.length > 1) quick.push([short(c), only('features', c), midway(short(c)) + ' only']); }); if (axes) { if (R.on.length > 1) quick.push(['Numbers only', only('facts'), factWord() + ' only']); }
    else R.fact.slice(0, 5 - Math.min(3, R.feat.length)).forEach(function (c) { if (R.on.length > 1 || R.fact.length > 1) quick.push([short(c), only('facts', c), midway(short(c)) + ' only']); });
    mount(el.quick, quick.map(function (q) { return h('button', { 'data-on': q[2], onclick: function () { set(q[1]); } }, q[0]); }));
    mount(el.lens, R.on.length < 2 ? [] : [h('span', { class: 'muted' }, 'Compare by')].concat(['all'].concat(R.on).map(function (k) { return h('button', { 'data-on': k === 'all' ? 'everything' : onlyName(k), onclick: function () { set(k === 'all' ? every : only(k)); say(F[0].t()); } }, k === 'all' ? 'Everything' : cap1(lens(k))); })));
    var n = R.n; where = [];
    [[map.group, null]].concat(R.feat.map(function (c) { return [c, c]; })).forEach(function (g) { if (g[1] && g[1].toLowerCase() === 'group') return; var m = new Map(), i; for (i = 0; i < n; i++) valuesOf(i, g[1]).forEach(function (v) { if (v) m.set(v, (m.get(v) || 0) + 1); }); var l = Array.from(m).filter(function (x) { return x[1] > 1 && x[1] < n; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 60); if (l.length) where.push({ name: g[0], col: g[1], list: l }); });
    R.fact.forEach(function (c) { var v = map.nodes.map(function (x) { return x.attrs[c]; }).filter(function (x) { return typeof x === 'number'; }).sort(function (a, b) { return a - b; }); if (v.length && v[0] < v[v.length - 1]) where.push({ name: c, col: c, lo: v[0], hi: v[v.length - 1], mid: v[v.length >> 1] }); });
    clear(el.add); el.add.append(opt('', 'Add a condition\u2026')); where.forEach(function (w, k) { el.add.append(opt(String(k), cap1(bare(w.name)))); }); el.showbox.hidden = !where.length; rules();
    var d = el.dye; clear(d); d.append(opt('', 'Family')); [[map.group, '*']].concat(R.feat.map(function (c) { return [c, c]; })).forEach(function (g) { if (g[1] !== '*' && g[1].toLowerCase() === 'group') return; var m = new Set(), many = false; for (var i = 0; i < R.n; i++) { var v = g[1] === '*' ? [map.nodes[i].group] : R.parts[i][g[1]] || []; if (v.length > 1) many = true; if (v[0]) m.add(v[0]); } if (!many && m.size > 1 && m.size <= 12) d.append(opt(g[1], g[0])); }); el.dyebox.hidden = d.children.length < 2;
    if (!Array.from(d.children).some(function (o) { return o.value === C.dye; })) C.dye = ''; d.value = C.dye; colorBy(C.dye);
  }
  /** Steps through the years, one every few seconds, then goes back to all of them. */
  function play(k) { var what = chosen('what'); if (S.tab !== 'alike') { stopPlay(); return; } var end = k >= axes.when.length; set(function () { pickAxes(what, end ? axes.when : [axes.when[k]]); }); if (end) { stopPlay(); return; } el.play.textContent = 'Stop'; clearTimeout(playT); playT = setTimeout(function () { play(k + 1); }, 3000); }
  function stopPlay() { clearTimeout(playT); playT = 0; if (el.play) el.play.textContent = 'Play the years'; }
  /* Colors: by family, or by a column with few values. American parties keep the colors everyone knows them by. */
  var PARTY = { democrat: 0, democratic: 0, d: 0, republican: 4, r: 4, independent: 7, i: 7 };
  function colorBy(c) {
    var by = c === '' ? null : c === '*' ? null : c; dye = null; C.dye = c; if (c !== '') { var m = new Map(), val = []; for (var i = 0; i < R.n; i++) { var v = by === null ? map.nodes[i].group : (R.parts[i][by] || [])[0]; v = v || 'None'; val.push(v); m.set(v, (m.get(v) || 0) + 1); }
      var l = Array.from(m).sort(function (a, b) { return b[1] - a[1]; }).map(function (x) { return x[0]; }), party = l.every(function (x) { return PARTY[x.toLowerCase()] !== undefined; }), at; if (party) l.sort(function (a, b) { return PARTY[a.toLowerCase()] - PARTY[b.toLowerCase()]; }); at = new Map(l.map(function (x, k) { return [x, party ? PARTY[x.toLowerCase()] : Math.min(k, 7)]; }));
      dye = { of: Int32Array.from(val, function (v) { return at.get(v); }), key: l.slice(0, 8).map(function (x, k) { return [k === 7 && l.length > 8 ? 'Others' : cap1(x), at.get(x)]; }) }; }
    if (line) line.redo(); colors(); legend(); wake(0);
  }
  /* -1 for a Democrat, 1 for a Republican, 0 for anyone else: every picture puts them left and right */
  function wing(i) { if (!map.wing) map.wing = map.nodes.map(function (x) { var p = PARTY[String(x.group).toLowerCase()]; return p === 0 ? -1 : p === 4 ? 1 : 0; }); return map.wing[i]; }
  /* turns the layout by up to `most` so that the Democrats' middle is straight left of the Republicans' */
  function upright(most) {
    var c = [0, 0, 0, 0, 0, 0, 0], A = mode === 'deep' && laid ? X.q : X.xy, D = A === X.q ? 3 : 2, a = 0; X.ids.forEach(function (i) { var s = wing(i), k; if (s) { k = s < 0 ? 0 : 3; c[k] += A[i * D]; c[k + 1] += A[i * D + 1]; c[k + 2]++; } });
    if (c[2] < 3 || c[5] < 3) return; var x = c[3] / c[5] - c[0] / c[2], y = c[4] / c[5] - c[1] / c[2]; a = -Math.atan2(y, x); if (Math.hypot(x, y) < 1e-3) return; a = Math.max(-most, Math.min(most, a)); if (Math.abs(a) < .002) return;
    var cs = Math.cos(a), sn = Math.sin(a), i, u, v; for (i = 0; i < R.n; i++) { u = A[i * D]; v = A[i * D + 1]; A[i * D] = u * cs - v * sn; A[i * D + 1] = u * sn + v * cs; }
  }
  function tint(i) { return dye ? dye.of[i] : hueOf[i]; }
  function coverage(c) { var m = new Map(), t = 0; for (var i = 0; i < R.n; i++) (R.parts[i][c] || []).forEach(function (v) { m.set(v, (m.get(v) || 0) + 1); }); m.forEach(function (x) { if (x > 1 && x < R.n) t += x; }); return Math.min(t, R.n * 3) * Math.min(1, m.size / 6); }
  function valuesOf(i, col) { return col === null ? [map.nodes[i].group] : R.parts[i][col] || []; }
  /* The conditions, one row each; an item is shown when it meets them all. */
  function rules() {
    mount(el.rules, conds.map(function (q) {
      var drop = h('button', { 'aria-label': 'Remove this condition', onclick: function () { conds.splice(conds.indexOf(q), 1); filter(); } }, '\u00d7'), w = q.of; if (q.set) return h('div', { class: 'rule1' }, [h('b', null, q.name), drop]);
      if (w.list) { var pickV = h('select', { 'aria-label': cap1(w.name) + ' is', onchange: function () { q.v = pickV.value; filter(true); } }, w.list.map(function (x) { return opt(x[0], cap1(x[0]) + ' (' + x[1] + ')'); })); pickV.value = q.v; return h('div', { class: 'rule1' }, [h('b', null, cap1(bare(w.name)) + ' is'), drop, pickV]); }
      var out = h('output', null, unit(w.col, q.v)), op = h('select', { 'aria-label': 'At least or at most', onchange: function () { q.op = op.value; filter(true); } }, [opt('min', 'at least'), opt('max', 'at most')]); op.value = q.op;
      return h('div', { class: 'rule1' }, [h('b', null, cap1(bare(w.name)) + ' is'), drop, h('div', { class: 'rule2' }, [op, h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round((q.v - w.lo) / (w.hi - w.lo) * 100), 'aria-label': cap1(bare(w.name)), oninput: function (e) { q.v = w.lo + (w.hi - w.lo) * e.target.value / 100; out.textContent = unit(w.col, q.v); filter(true); } }), out])]);
    }));
  }
  function meets(i) { return conds.every(function (q) { if (q.set) return q.set.has(i); if (q.of.list) return valuesOf(i, q.of.col).indexOf(q.v) >= 0; var v = map.nodes[i].attrs[q.of.col]; return typeof v === 'number' && (q.op === 'min' ? v >= q.v - 1e-9 : v <= q.v + 1e-9); }); }
  /* Picked years in which an item has no number at all (a senator not yet elected) leave it out. */
  function away() { var u = used(), l = C.fact; if (u.length !== 1 || u[0] !== 'facts' || !l) return null; return function (i) { var a = map.nodes[i].attrs; return !l.some(function (c) { return a[c] !== undefined; }); }; }
  function sieve() {
    var gone = away(), k = conds.length || gone ? Uint8Array.from({ length: R.n }, function (_, i) { return +(meets(i) && !(gone && gone(i))); }) : null; if (k && !conds.length && k.every(Boolean)) k = null;
    var same = keep === k || keep && k && keep.every(function (v, i) { return v === k[i]; }); keep = k; if (X) X.gone = gone ? Uint8Array.from({ length: R.n }, function (_, i) { return +gone(i); }) : null; return !same;
  }
  /* round numbers along the line, three to six of them */
  function evenly(lo, hi) { var raw = (hi - lo) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(function (x) { return x * p; }).find(function (x) { return x >= raw * .8; }), l = [], v; for (v = Math.ceil(lo / st - 1e-9) * st; v <= hi + st * 1e-6; v += st) l.push(+v.toPrecision(12)); return l; }
  /* Line up: the picked number columns, one layer for each year they are named by, or a single layer. */
  function lined() {
    if (!R.fact.length) return; if (!line) line = LineUp({ n: R.n, name: nm, tint: tint, hue: hue, on: function (i) { return meets(i); }, groups: sides2, word: one(), low: midway, year: yearWord, ended: yearWord });
    var cols, layers, what, title, pct, kinds = [];
    if (axes) { what = chosen('what'); if (!what.length) what = axes.what; kinds = what; if (what.length > 1 && !R.fact.every(function (c) { return /\(%\)/.test(c); })) what = [what.indexOf(lineCol) >= 0 ? lineCol : what[0]]; else kinds = []; layers = axes.when.map(function (y) { var l = R.fact.filter(function (c) { return axes.of[c][1] === y && what.indexOf(axes.of[c][0]) >= 0; }); return { name: y, cols: l }; }); cols = R.fact.filter(function (c) { return what.indexOf(axes.of[c][0]) >= 0; }); }
    else { if (R.fact.indexOf(lineCol) < 0) lineCol = (C.fact || R.fact)[0]; cols = [lineCol]; layers = [{ name: '', cols: cols }]; }
    pct = cols.every(function (c) { return /\(%\)/.test(c); }); var lo = Infinity, hi = -Infinity, all = []; layers.forEach(function (y) { y.v = Float64Array.from({ length: R.n }, function (_, i) { var t = 0, k = 0; y.cols.forEach(function (c) { var v = map.nodes[i].attrs[c]; if (typeof v === 'number') { t += v; k++; } }); if (!k) return NaN; t /= k; all.push(t); return t; }); });
    all.forEach(function (v) { lo = Math.min(lo, v); hi = Math.max(hi, v); }); pct = pct && lo >= 0 && hi <= 100; var c0 = cols[0], log = !pct && lo > 0 && hi / lo > 300 && !isDate(c0); if (pct) { lo = 0; hi = 100; } else if (log) { layers.forEach(function (y) { y.v = y.v.map(Math.log10); }); lo = Math.log10(lo); hi = Math.log10(hi); } if (!(hi > lo)) hi = lo + 1;
    if (axes) { var w = what.map(bare).map(function (x) { return x.trim(); }), head = 0; if (w.length > 1) { while (w.every(function (x) { return x.charAt(head) && x.charAt(head) === w[0].charAt(head); })) head++; head = w[0].slice(0, head).lastIndexOf(' ') + 1; } title = cap1(w[0].slice(0, head) + join(w.map(function (x) { return x.slice(head); }))); if (title.length > 58) title = cap1(w[0].slice(0, head).trim()) || 'The average'; } else title = cap1(bare(c0));
    /* how often someone sided with a party: Democrats stand on the left and Republicans on the right, whichever of them the column counts */
    var by2 = pct && cols.every(function (c) { return /^With Democrats\b/.test(c); }) ? 1 : pct && cols.every(function (c) { return /^With Republicans\b/.test(c); }) ? 2 : 0; if (by2) title = cap1(title.replace(/^With \S+\s*/, '')) || 'All votes'; if (title === 'On') title = 'All votes';
    line.data({ sides: by2 ? [['Democrats', 0], ['Republicans', 4]] : null, flip: by2 === 1, layers: layers, lo: lo, hi: hi, percent: pct, title: title, say: pct ? function (v) { return Math.round(v) + '%'; } : function (v) { return unit(c0, log ? Math.pow(10, v) : v); }, about: function (v) { return pct || log || isDate(c0) ? this.say(v) : unit(c0, Math.abs(v) >= 100 ? Math.round(v) : +v.toPrecision(3)); }, ticks: pct ? [0, 25, 50, 75, 100] : log || isDate(c0) ? [lo, (lo + hi) / 2, hi] : evenly(lo, hi) });
    el.year.max = Math.max(1, layers.length - 1); el.year.hidden = el.yplay.hidden = el.yall.hidden = layers.length < 2; if (!axes) kinds = R.fact; el.ycol.hidden = kinds.length < 2; clear(el.ycol); if (kinds.length > 1) { kinds.forEach(function (c) { el.ycol.append(opt(c, cap1(bare(c)))); }); el.ycol.value = axes ? what[0] : lineCol; } yearWord();
  }
  function sides2() { if (!dye) return []; var m = new Map(), t = 0, i; for (i = 0; i < R.n; i++) if (meets(i)) { m.set(tint(i), (m.get(tint(i)) || 0) + 1); t++; } return dye.key.filter(function (k) { return k[0] !== 'Others' && m.get(k[1]) >= Math.max(3, t * .1); }).slice(0, 4).map(function (k) { return [k[0], k[1], PARTY[k[0].toLowerCase()] !== undefined ? k[0] + 's' : k[0]]; }); }
  /* runs for every picture while the years play: only what changed is written, because each write makes the browser lay the page out again */
  function put(e, k, v) { if (e[k] !== v) e[k] = v; }
  function yearWord() { if (!line) return; var at = line.at(), one = el.year.max / 200; if (Math.abs(el.year.value - at) >= one || at === Math.round(at)) put(el.year, 'value', String(Math.round(at * 100) / 100)); put(el.yplay, 'textContent', line.playing() ? 'Stop' : 'Play'); put(el.yall, 'textContent', line.isAll() ? 'One year' : 'All years'); put(el.year, 'disabled', line.isAll()); free(); }
  function dot0() { return dot >= 0 || !!pick; }
  function lineWord() { var t = line.sentence(); if (t && el.h.textContent !== t) say(t); }
  function filter(same) {
    var t = performance.now(); sieve(); if (!same) rules();
    pick = null; dot = -1; before = null; zoom = null; goal = []; sift(); relink(true); if (mode === 'grid') { say(F[0].t()); show(); } else { head(); side(); } if (line) line.redo(); filterMs = performance.now() - t;
  }
  function relined() { if (mode === 'line') lined(); }
  function tune(fn) { fn(); pick = null; dot = -1; before = null; store(); panel(); relink(true); if (mode !== 'grid') { side(); head(); } }

  /* ---------------------------------------------------------------- the grid */
  function fams() {
    var co = colors(); mount(el.fams, cur.list.map(function (g, k) {
      return h('button', { class: 'fam', onclick: function () { if (mode !== 'grid') { focus(g); return; } zoom = [k, k]; say(g.items.length > 1 ? nm(g.star) + ' and the ' + (g.items.length - 1) + ' ' + (g.items.length === 2 ? one() : many()) + ' most like it.' : nm(g.star) + ', on its own.'); show(); } },
        [h('i', { style: dye && mode === 'grid' ? { background: co.fg, color: co.bg } : { background: hue(g.hue), color: co.on } }, g.hue + 1), h('b', null, famName(g)), h('small', null, groupWords(g))]);
    }));
  }
  function show() {
    if (mode !== 'grid') return; panel(); draw(); el.spot.hidden = true; el.fams.hidden = !!pick; el.card.hidden = el.why.hidden = !pick;
    if (pick) { asked = pick; post({ i: pick[0], j: pick[1] }); } else fams();
    mount(el.hint, zoom ? h('button', { onclick: function () { zoom = null; if (!pick) say(F[0].t()); show(); } }, '\u2039 All families') : h('span', null, 'Every row and every column is one of the ' + many() + ', in the same order, so each square is a pair. Darker is more alike, and each numbered block is a family. ' + T('Click', 'Tap') + ' a square to see why.'));
  }
  function card(d) {
    var w = d.why, i = d.i, j = d.j, rows = [], below = 0, all = 0, n = R.n, a, b, v = P(i, j); for (a = 0; a < n; a++) for (b = a + 1; b < n; b++) { all++; if (cur.P[a * n + b] < v) below++; } var pct = below >= all - 1 ? 100 : Math.floor(below / all * 1000) / 10;
    var add = function (t, x) { if (x) rows.push(h('div', null, [h('dt', null, t), h('dd', null, x)])); }, uniq = Array.from(new Set(w.shared.map(function (x) { return String(x.value); }))), links = R.on[0] === 'links';
    el.why.textContent = uniq.length ? (links ? 'Both linked to: ' : 'In common: ') + join(uniq.slice(0, 4)) + '.' : 'They share no single thing outright.';
    add(links ? 'Both linked to' : 'The same', cap1(uniq.slice(0, 7).join(', ')) + (uniq.length > 7 ? ', and ' + (uniq.length - 7) + ' more' : ''));
    add('Nearly the same', w.near.slice(0, 2).map(function (x) { return cap1(x.a) + ' \u2248 ' + x.b + (x.kind && x.a.indexOf(x.kind) < 0 && x.b.indexOf(x.kind) < 0 ? ' (both ' + x.kind + ')' : ''); }).join('; '));
    add('Both texts mention', Array.from(new Set(w.nouns.filter(function (x) { return x.name; }).slice(0, 5).map(function (x) { return x.word; }))).join(', '));
    var kids = [h('h3', null, nm(i) + ' and ' + nm(j)), h('div', null, 'More alike than ' + (pct >= 100 ? 'every other pair' : pct + '% of pairs') + (by() === 'everything' ? '' : ', comparing ' + by()) + '.'), h('dl', null, rows)];
    if (w.close.length) kids.push(h('div', null, [h('small', { class: 'muted' }, 'Close numbers'), h('table', null, [h('tr', null, [h('th'), h('th', null, nm(i)), h('th', null, nm(j))])].concat(w.close.slice(0, 3).map(function (x) { return h('tr', null, [h('td', null, bare(x.col)), h('td', null, unit(x.col, x.a)), h('td', null, unit(x.col, x.b))]); })))]));
    var q = w.apart[0]; if (q && q.gap > .15) kids.push(h('div', null, 'Biggest difference: ' + midway(short(q.col)) + ', ' + unit(q.col, q.a) + ' and ' + unit(q.col, q.b) + '.')); mount(el.card, kids);
  }
  function draw() {
    var n = R.n, cv = el.cv, dpr = Math.max(1, window.devicePixelRatio || 1), wide = el.box.clientWidth, phone = innerWidth <= 820, H = phone ? wide : Math.min(wide, Math.max(360, root.clientHeight - 210)), co = colors(), gs = cur.list, X1 = [], Y1 = [], fam = new Int32Array(n), a, b; if (wide < 40) return;
    var rows = zoom ? gs[zoom[0]].items : cur.order, cols = zoom ? gs[zoom[1]].items : cur.order, pad = zoom ? (phone ? 96 : 150) : 0, gap = zoom ? 0 : phone ? 2 : 4, extra = zoom ? 0 : gap * (gs.length - 1), cell = Math.min((H - pad - extra) / rows.length, (wide - pad - extra) / cols.length, 34);
    var lay = function (l, z, o) { var k = 0, c = 0; for (var q = 0; q < l.length; q++) { z.push(o); o += cell; if (!zoom && ++c === gs[k].items.length) { o += gap; k++; c = 0; } } return o; }, wx = lay(cols, X1, pad), hy = lay(rows, Y1, pad); fit(cv, wx, hy); var c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, wx, hy);
    gs.forEach(function (g, k) { g.items.forEach(function (i) { fam[i] = k; }); });
    for (a = 0; a < rows.length; a++) for (b = 0; b < cols.length; b++) { var i = rows[a], j = cols[b], inn = dye ? dye.of[i] === dye.of[j] : fam[i] === fam[j], s = i === j ? 1 : Math.max(0, P(i, j)), al = inn ? .22 + .78 * Math.pow(Math.max(0, (s - .5) / .5), 1.6) : dye ? .035 + .6 * Math.pow(Math.max(0, (s - .5) / .5), 2.4) : .035 + .4 * Math.pow(Math.max(0, (s - .82) / .18), 1.5), g1 = cell > 9 ? 1 : -.35; c.globalAlpha = pick && !zoom ? al * .5 : al; c.fillStyle = inn ? hue(dye ? dye.of[i] : gs[fam[i]].hue) : co.cell; c.fillRect(X1[b], Y1[a], cell - g1, cell - g1); }
    c.globalAlpha = 1; c.fillStyle = co.fg; var ff = 'px system-ui,sans-serif', first = arrive && !zoom && !pick && rows.length > 2 && !reduceMotion ? copyOf(cv) : null; arrive = false; if (sorting) cancelAnimationFrame(sorting.raf); sorting = null;
    if (zoom) { c.font = Math.max(7, Math.min(14, cell * .92)) + ff; c.textBaseline = 'middle'; c.textAlign = 'right'; if (cell > 6) { rows.forEach(function (i, a) { c.fillText(nm(i), pad - 6, Y1[a] + cell / 2, pad - 8); }); cols.forEach(function (j, b) { c.save(); c.translate(X1[b] + cell / 2, pad - 6); c.rotate(-Math.PI / 2); c.textAlign = 'left'; c.fillText(nm(j), 0, 0, pad - 8); c.restore(); }); } }
    else if (!pick) { var at = 0; gs.forEach(function (g) { var o = X1[at], z = cell * g.items.length, r = Math.min(z * .8, phone ? 20 : 28), mx = o + z / 2; at += g.items.length; if (r < 12) return; c.fillStyle = dye ? co.fg : hue(g.hue); c.beginPath(); c.roundRect(mx - r / 2, mx - r / 2, r, r, 5); c.fill(); c.strokeStyle = co.on; c.lineWidth = 1.5; c.stroke(); c.fillStyle = dye ? co.bg : co.on; c.font = '700 ' + r * .62 + ff; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(g.hue + 1, mx, mx + 1); }); }
    if (pick) {
      var ra = rows.indexOf(pick[0]), rb = cols.indexOf(pick[1]), ps = pick; if (!zoom && ra > rb) { ps = [pick[1], pick[0]]; ra = rows.indexOf(ps[0]); rb = cols.indexOf(ps[1]); }
      if (ra >= 0 && rb >= 0) { var r = Math.max(phone ? 9 : 11, cell * .75), x = X1[rb] + cell / 2, y = Y1[ra] + cell / 2; c.beginPath(); c.arc(x, y, r, 0, 7); c.lineWidth = 6; c.strokeStyle = co.bg; c.stroke(); c.lineWidth = 3; c.strokeStyle = co.fg; c.stroke();
        if (!zoom) { var t = nm(pick[0]) + ' + ' + nm(pick[1]); c.font = '600 ' + (phone ? 14 : 15) + ff; c.textAlign = 'left'; c.textBaseline = 'middle'; var tw = Math.min(wx - 8, c.measureText(t).width + 18), lx = Math.max(2, Math.min(wx - tw - 2, x > wx / 2 ? x - r - 8 - tw : x + r + 8)), ly = lx + tw > x - r && lx < x + r ? (y > hy / 2 ? y - 34 : y + 34) : y; ly = Math.max(15, Math.min(hy - 15, ly)); c.fillStyle = co.fg; c.beginPath(); c.roundRect(lx, ly - 14, tw, 28, 7); c.fill(); c.fillStyle = co.bg; c.fillText(t, lx + 9, ly + 1, tw - 18); } }
    }
    cv.setAttribute('aria-label', el.h.textContent); geo = { X: X1, Y: Y1, cell: cell, rows: rows, cols: cols, fam: fam }; if (first) sortIn(first, X1, cell, wx, hy, dpr);
  }
  /* The grid arrives mixed up and sorts itself, rows first and then columns, so the blocks are seen forming. Whole rows and columns are copied from the finished picture, so a frame costs one copy for each item. */
  function copyOf(cv) { var o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height; o.getContext('2d').drawImage(cv, 0, 0); return o; }
  function sortIn(pic, at, cell, w, h2, dpr, hold, each, done) {
    var n = at.length, whole = done || copyOf(el.cv), mixed = document.createElement('canvas'), m = null, c = el.cv.getContext('2d'), to = [], s = 7, k, j, x, z = cell * dpr, t0 = 0, me; hold = hold || 250; each = each || 800; if (sorting) cancelAnimationFrame(sorting.raf);
    for (k = 0; k < n; k++) to.push(k); for (k = n - 1; k > 0; k--) { s = s * 16807 % 2147483647; j = s % (k + 1); x = to[k]; to[k] = to[j]; to[j] = x; }
    mixed.width = pic.width; mixed.height = pic.height; m = mixed.getContext('2d'); for (k = 0; k < n; k++) m.drawImage(pic, at[k] * dpr, 0, z, pic.height, at[to[k]] * dpr, 0, z, pic.height);
    var ease = function (u) { u = Math.max(0, Math.min(1, u)); return u * u * u * (u * (u * 6 - 15) + 10); };
    me = sorting = { wide: el.box.clientWidth, raf: 0, again: function (a, b) { sortIn(pic, at, cell, w, h2, dpr, a, b, whole); }, step: 0 };
    (function one1(t) {
      if (me !== sorting) return; if (!t) t = performance.now(); if (!t0) t0 = t; if (frozen) { t0 += t - (me.t || t); me.t = t; me.raf = requestAnimationFrame(one1); return; } me.t = t; var from = performance.now(), q = t - t0 - hold, u = ease(q / each), v = ease((q - each * 1.15) / each), f = Math.max(0, Math.min(1, (q - each * 2.15) / 300)), k, y; me.step = q < 0 ? 0 : v < 1 ? u < 1 ? 1 : 2 : 3;
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, pic.width, pic.height);
      if (u < 1) for (k = 0; k < n; k++) { y = (at[to[k]] + (at[k] - at[to[k]]) * u) * dpr; c.drawImage(mixed, 0, at[k] * dpr, pic.width, z, 0, y, pic.width, z); }
      else if (v < 1) for (k = 0; k < n; k++) { y = (at[to[k]] + (at[k] - at[to[k]]) * v) * dpr; c.drawImage(pic, at[k] * dpr, 0, z, pic.height, y, 0, z, pic.height); }
      else { if (f < 1) { c.globalAlpha = 1 - f; c.drawImage(pic, 0, 0); c.globalCompositeOperation = 'lighter'; c.globalAlpha = f; } c.drawImage(whole, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }   /* the squares are see-through, so the two pictures are blended, never stacked */
      rounds.push(performance.now() - from); if (rounds.length > 600) rounds.shift(); if (f < 1) me.raf = requestAnimationFrame(one1); else me.over = true;
    })(0);
  }
  function hit(e) { var r = el.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, a = geo.Y.length - 1, b = geo.X.length - 1; while (a >= 0 && geo.Y[a] > y) a--; while (b >= 0 && geo.X[b] > x) b--; return a < 0 || b < 0 || geo.rows[a] === geo.cols[b] ? null : [geo.rows[a], geo.cols[b]]; }
  function gridTap(e) {
    var t = hit(e); if (!t) return;
    if (!zoom && geo.cell < 9) { zoom = [geo.fam[t[0]], geo.fam[t[1]]]; if (geo.cell < 2.5 || innerWidth <= 820) { pick = null; var a = cur.list[zoom[0]], b = cur.list[zoom[1]]; say(zoom[0] === zoom[1] ? nm(a.star) + ' and the ' + many() + ' like it. ' + T('Click', 'Tap') + ' a square.' : 'Families ' + (a.hue + 1) + ' and ' + (b.hue + 1) + ', side by side. ' + T('Click', 'Tap') + ' a square.'); show(); return; } }
    pick = t; say(nm(t[0]) + ' and ' + nm(t[1])); show();
  }

  /* ---------------------------------------------------------------- the page */
  function ready() {
    axes = yearsOf(R.fact); recall(); hueOf = new Int32Array(R.n); cur.P = R.P.all; settle(R.first); widths.clear(); cam = { k: 1, x: 0, y: 0 }; el.fit.hidden = true; free(); view = null; place(function () { el.wait.hidden = true; el.body.hidden = false; laid = true; findings(); fillPanel(); panel(); go(mode, true); if (by() !== 'everything' && !(R.on.length === 1 && lvl(R.on[0]) && !C.feat && !C.fact)) { before = null; ask(); } });
  }
  function go(m, quiet) {
    morph = X && X.sx && (m === 'net' && mode === 'deep' || m === 'deep' && mode === 'net') ? { x: X.sx.slice(), y: X.sy.slice(), u: 0 } : null;
    if (m !== mode) { cam = { k: 1, x: 0, y: 0 }; el.fit.hidden = true; } if (m === 'line' && !R.fact.length) m = 'net'; mode = m; spin = false; goal = null; fam = null; view3 = null; free(); if (m === 'deep') deepen(); turnWord(); if (!quiet) store(); zoom = null; pick = null; dot = -1; before = null; root.dataset.mode = m; Array.from(el.tabs.children).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.m === m)); }); var net = m !== 'grid';
    if (plates && !morph) plates.clear(); if (m === 'line') lined(); el.ybar.hidden = m !== 'line'; el.count.hidden = m === 'line'; Array.from(el.tabs.children).forEach(function (b) { if (b.dataset.m === 'line') b.hidden = !R.fact.length; }); el.nbox.hidden = el.foot.hidden = !net; el.left.hidden = el.nav.hidden = net; el.panel.open = net; if (raf) cancelAnimationFrame(raf); raf = 0; if (net) { head(); side(); wake(X.seen[m] === X.ver || m === 'net' && !X.seen.net ? 0 : 1); } else { arrive = true; find(0, true); arrive = false; }
  }
  function aim(e) {
    var r = el.net.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = 324, k = -1, i, l = null; if (mode === 'line') { k = line.hit(x, y); return k < 0 ? null : [k]; } for (i = 0; i < R.n; i++) { if (keep && !keep[i]) continue; var d = Math.pow(X.sx[i] - x, 2) + Math.pow(X.sy[i] - y, 2); if (d < b) { b = d; k = i; } } if (k >= 0) return [k];
    b = 8; L.forEach(function (q) { var ax = X.sx[q[0]], ay = X.sy[q[0]], dx = X.sx[q[1]] - ax, dy = X.sy[q[1]] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + t * dx - x, ay + t * dy - y); if (d < b) { b = d; l = [q[0], q[1]]; } }); return l;
  }
  function turnWord() { el.spin.hidden = mode !== 'deep'; el.spin.textContent = spin ? 'Stop' : 'Turn'; }
  function zoomBy(z, mx, my) { goal = null; var s = sizeOf(), k = Math.max(1, Math.min(8, cam.k * z)), q = k / cam.k, cx = s.w / 2, cy = s.h / 2; cam = k === 1 ? { k: 1, x: 0, y: 0 } : { k: k, x: (cam.x - (mx - cx)) * q + (mx - cx), y: (cam.y - (my - cy)) * q + (my - cy) }; el.fit.hidden = k === 1; free(); wake(0); }
  function step(z) { var s = sizeOf(); zoomBy(z, s.w / 2, s.h / 2); }
  function turns() { return mode === 'deep' || mode === 'line' && line && line.isAll(); }
  function free() { put(el.net.style, 'touchAction', turns() || cam.k > 1 ? 'none' : 'pan-y'); }   /* in 3D one finger turns the picture; zoomed in: one finger moves the picture; otherwise it scrolls the page */
  function build() {
    root = $('tab-alike'); var mk = function (k, tag, attrs, kids) { return (el[k] = h(tag, attrs, kids)); };
    root.append(mk('wait', 'div', { class: 'alk-wait' }), mk('body', 'div', { class: 'alk', hidden: true }, [
      h('div', { class: 'alk-top' }, [mk('h', 'h2', { 'aria-live': 'polite' }), mk('nav', 'div', { class: 'alk-nav' }, [h('button', { 'aria-label': 'Previous finding', onclick: function () { find((f + F.length - 1) % F.length); } }, '\u2039'), mk('pos', 'span'), h('button', { class: 'primary', onclick: function () { find((f + 1) % F.length); } }, 'Next finding \u203a')]),
        mk('tabs', 'div', { class: 'alk-tabs', role: 'group', 'aria-label': 'View' }, [['line', 'Line up'], ['net', 'Network'], ['deep', '3D'], ['grid', 'Grid']].map(function (q) { return h('button', { 'data-m': q[0], onclick: function () { if (mode !== q[0]) go(q[0]); } }, q[1]); }))]),
      mk('why', 'div', { class: 'alk-why', hidden: true }),
      mk('nbox', 'div', { class: 'alk-net' }, [mk('net', 'canvas', { role: 'img', 'data-net': true }), h('div', { class: 'alk-zoom' }, [mk('spin', 'button', { hidden: true, onclick: function () { spin = !spin; turnWord(); wake(0); } }, 'Turn'), mk('fit', 'button', { hidden: true, onclick: function () { goal = []; wake(0); } }, 'Fit'), h('button', { 'aria-label': 'Zoom in', onclick: function () { step(1.6); } }, '+'), h('button', { 'aria-label': 'Zoom out', onclick: function () { step(1 / 1.6); } }, '\u2212')]), mk('ybar', 'div', { class: 'alk-years', hidden: true }, [mk('yplay', 'button', { class: 'primary', onclick: function () { line.play(!line.playing()); yearWord(); wake(0); } }, 'Play'), mk('year', 'input', { type: 'range', min: 0, max: 1, step: .01, 'aria-label': 'Year', oninput: function () { line.go(+el.year.value, true); el.yplay.textContent = 'Play'; wake(0); }, onchange: function () { line.go(+el.year.value); wake(0); } }), mk('ycol', 'select', { 'aria-label': 'Lined up by', onchange: function () { lineCol = el.ycol.value; lined(); wake(0); } }), mk('yall', 'button', { onclick: function () { line.every(!line.isAll()); yearWord(); side(); wake(0); } }, 'All years')])]),
      mk('left', 'div', { class: 'alk-left' }, [mk('lens', 'div', { class: 'alk-lens' }), mk('box', 'div', { class: 'alk-box' }, [mk('cv', 'canvas', { role: 'img', 'data-grid': true })]), mk('hint', 'div', { class: 'muted' })]),
      h('aside', { class: 'alk-side' }, [mk('spot', 'div', { class: 'card', hidden: true }), mk('card', 'div', { class: 'card alk-card', hidden: true }), mk('panel', 'details', { class: 'alk-panel' }, [h('summary', null, 'What counts as alike'), mk('quick', 'div', { class: 'chips' }), mk('rows', 'div'),
        h('label', { class: 'rng' }, [h('span', null, ['How alike to be joined', mk('minv', 'output')]), mk('min', 'input', { type: 'range', min: 0, max: 4, step: 1, oninput: function (e) { var v = CUT[+e.target.value]; tune(function () { C.min = v; }); } })]),
        h('label', { class: 'rng' }, [h('span', null, ['Lines', mk('perv', 'output')]), mk('per', 'input', { type: 'range', min: 1, max: 6, step: 1, oninput: function (e) { var v = +e.target.value; tune(function () { C.per = v; }); } })]),
        mk('showbox', 'div', { class: 'rng' }, [h('span', null, 'Show only'), mk('rules', 'div'), mk('add', 'select', { 'aria-label': 'Add a condition', onchange: function () { var w = where[+el.add.value]; if (el.add.value === '' || !w) return; conds.push(w.list ? { of: w, v: w.list[0][0] } : { of: w, op: 'min', v: w.mid }); el.add.value = ''; filter(); } })]),
        mk('dyebox', 'label', { class: 'rng' }, [h('span', null, 'Color by'), mk('dye', 'select', { onchange: function () { colorBy(el.dye.value); store(); if (mode === 'grid') show(); else if (!pick && dot < 0 && !fam) head(); } })]),
        h('button', { class: 'wide', onclick: function () { conds = []; rules(); filter(true); stopPlay(); set(function () { C = defaults(); }, true); goal = []; el.dye.value = ''; colorBy(''); if (mode === 'grid') say(F[0].t()); } }, 'Start over')]), mk('fams', 'div', { class: 'alk-fams' })]),
      mk('foot', 'div', { class: 'alk-foot muted' }, [mk('key', 'span', { class: 'alk-key' }), mk('count', 'span'), mk('hint2', 'span')])]));
    var pts = new Map(), moved = 0, was = null, nb = el.net;
    el.cv.onclick = gridTap; el.cv.onpointermove = function (e) { if (e.pointerType === 'touch' || !geo) return; var t = hit(e); el.cv.title = t ? nm(t[0]) + ' and ' + nm(t[1]) : ''; };
    nb.onpointerdown = function (e) { pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; was = null; if (e.pointerType !== 'touch') nb.setPointerCapture(e.pointerId); };
    nb.onpointermove = function (e) {
      var o = pts.get(e.pointerId); if (!o) { if (e.pointerType !== 'touch') nb.style.cursor = aim(e) ? 'pointer' : cam.k > 1 ? 'grab' : 'default'; return; }
      var dx = e.clientX - o[0], dy = e.clientY - o[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { var a = Array.from(pts.values()), d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]), r = nb.getBoundingClientRect(); if (was) zoomBy(d / was, (a[0][0] + a[1][0]) / 2 - r.left, (a[0][1] + a[1][1]) / 2 - r.top); was = d; }
      if (turns() && pts.size === 1 && !e.shiftKey) { if (moved > 4) { if (mode === 'line') { line.turn(-dx * .006, dy * .006); wake(0); return; } if (spin) { spin = false; turnWord(); } yaw -= dx * .008; tilt = Math.max(-1.45, Math.min(1.45, tilt - dy * .006)); wake(0); } return; }
      if (cam.k > 1 && moved > 4) { goal = null; cam.x += dx / pts.size; cam.y += dy / pts.size; wake(0); }
    };
    nb.onpointerup = nb.onpointercancel = function (e) { pts.delete(e.pointerId); was = null; };
    nb.onclick = function (e) { if (moved > 6) return; var t = aim(e); if (!t) { if (pick || dot >= 0 || fam) { if (fam) goal = []; pick = null; dot = -1; before = null; head(); side(); wake(0); } } else if (t.length === 1) { if (t[0] === dot && !pick) back(); else { pick = null; dot = t[0]; spot(); } } else pairUp(t); };
    nb.addEventListener('wheel', function (e) { var out = e.deltaY > 0; if (out && cam.k === 1) return; e.preventDefault(); var r = nb.getBoundingClientRect(); zoomBy(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * .003), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    new ResizeObserver(redraw).observe(root); new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  function redraw() { if (!laid || !R || S.tab !== 'alike' || !X) return; if (mode === 'grid') { if (sorting && !sorting.over && sorting.wide === el.box.clientWidth) return; show(); } else { view = view3 = null; colors(); colorBy(C.dye); fams(); wake(0); } }
  var seen = -1, api = {
    linesMs: 0, unpack: un, years: function (l) { if (axes) set(function () { pickAxes(chosen('what'), l.map(String)); }); }, open: function () { clearTimeout(restT); if (!root) build(); if (seen !== S.gver) { seen = S.gver; begin(); } else if (R) { if (!W) { seen = S.gver; begin(); } else if (laid) redraw(); } },
    changed: function () { if (S.tab === 'alike' && root) { clearTimeout(askAt); askAt = setTimeout(api.open, 120); } },
    left: function () { stopPlay(); spin = false; if (el.spin) turnWord(); clearTimeout(restT); restT = setTimeout(function () { if (S.tab !== 'alike') { stopWorker(); if (R && laid) { R = null; X = null; cur = {}; seen = -1; plates = null; line = null; } } }, 60000); },   /* a minute away: the worker and its tables go, and coming back compares again */
    state: function () { return { ready: laid && !!R && !!X, n: R && R.n, on: R && R.on, ms: R && R.ms, laps: R && R.laps, turn: turn, done: doneTurn, linesMs: api.linesMs, pen: penName(), lines: L.length, moving: mode === 'grid' ? !!sorting && !sorting.over : !!raf, sorting: sorting && sorting.step, rounds: rounds, head: el.h && el.h.textContent, mode: mode, shown: X && X.ids.length + X.lone.length, zoom: cam.k, angle: mode === 'line' && line ? line.spun() : yaw, at: line && line.at(), every: !!line && line.isAll(), facts: line && line.facts(), names: (mode === 'line' && line ? line.names : plates || NamePlates()).tally, labels: (mode === 'line' && line ? line.names : plates || NamePlates()).shown().map(function (i) { return nm(i); }), focus: !!fam, filterMs: filterMs, order: cur.order, list: cur.list, choice: C }; },
    under: function () { return mode === 'line' && line ? line.under() : null; },
    hold: function (v) { frozen = !!v; if (!v) { tick.at = 0; wake(0); } }, follow: function (list) { tracked = new Set(map.nodes.map(function (x, i) { return list.indexOf(x.label) >= 0 ? i : -1; }).filter(function (i) { return i >= 0; })); wake(0); }, fit: function () { if (cam.k !== 1 || goal) { cam.k = 1; cam.x = cam.y = 0; } goal = fam = null; wake(0); }, onlyPicked: function (v) { bareOnly = !!v; wake(0); }, dot: function (label) { dot = map.nodes.findIndex(function (x) { return x.label === label; }); pick = null; spot(); }, pair: function (a, b) { var ix = function (s) { return map.nodes.findIndex(function (x) { return x.label === s; }); }; dot = -1; if (mode === 'grid') { pick = [ix(a), ix(b)]; say(a + ' and ' + b); show(); } else pairUp([ix(a), ix(b)]); }, name: function (i) { return nm(i); }, clearRounds: function () { rounds = []; }, sortGrid: function (hold, each) { if (mode === 'grid' && sorting) sorting.again(hold, each); }
  };
  return api;
})();
/** The lines of the network: each item's few strongest matches that are alike enough (the same rule as `lines` in src/alike.js, kept on the page because it follows the sliders). */
function AlikeLines(P, n, per, min, keep) {
  var got = new Map(), i, j, q, l, v; for (i = 0; i < n; i++) { if (keep && !keep[i]) continue; l = []; for (j = 0; j < n; j++) { v = P[i * n + j]; if (j === i || v < min || keep && !keep[j]) continue; q = l.length; while (q && l[q - 1][0] < v) q--; if (q < per) { l.splice(q, 0, [v, j]); if (l.length > per) l.pop(); } } l.forEach(function (x) { got.set(Math.min(i, x[1]) * n + Math.max(i, x[1]), x[0]); }); }
  return Array.from(got, function (g) { return [Math.floor(g[0] / n), g[0] % n, g[1]]; });
}
/* Examples of real votes and of family size, packed in the page (made by tools/congress-votes and tools/world-families); they open here, colored by party or region. */
function voteExample(id, title, blurb, at, min) {
  return { id: id, title: title, blurb: blurb, load: function () { return ALIKE.unpack('nfm-votes-src').then(function (b) { var g = JSON.parse(new TextDecoder().decode(b))[at]; g.nodes.forEach(function (x) { x.valence = ''; x.ghost = false; }); g.edges.forEach(function (e) { e.kind = ''; e.attrs = {}; });
      return { graph: g, report: { format: 'built in', nodes: g.nodes.length, edges: g.edges.length, ghosts: 0, counts: {}, notes: [at === 7 ? 'Links join each country to the two whose family sizes went the most alike way.' : at === 4 ? 'Links join each senator to the two who sided with the Democrats about as often in the same years.' : 'Links join each member to the three who voted the same way most often.'] } }; }); },
    after: function () { S.V.alike = { mode: at >= 4 ? 'line' : 'net', w: { concepts: 0, language: 0, nouns: 0, features: 0, facts: 2 }, feat: null, fact: null, min: min || .95, per: 3, dye: '*' }; saveView(); showTab('alike'); } };
}
var VOTES = [
  voteExample('senate', 'How senators voted, 2019 to 2026 (69 senators)', 'Each number is the share of votes of that type in that year on which the senator voted yes: nominees, ending debate, amendments, passage and other motions, from Voteview.com. Members who served the whole time are shown. In the Alike tab, pick a year or a type of vote, or press Play the years.', 0),
  voteExample('house', 'How House members voted, 2019 to 2026 (230 members)', 'Each number is the share of votes of that type in that year on which the member voted yes: passage, fast-track bills, amendments, sending a bill back and rules for debate, from Voteview.com. Members who served the whole time are shown. In the Alike tab, pick a year or a type of vote, or press Play the years.', 1),
  voteExample('senate15', 'How senators voted, 2015 to 2018 (90 senators)', 'Each number is the share of votes of that type in that year on which the senator voted yes: nominees, ending debate, amendments, passage and other motions, from the Senate\'s own records. Members who served the whole time are shown. In the Alike tab, pick a year or a type of vote, or press Play the years.', 2),
  voteExample('house15', 'How House members voted, 2015 to 2018 (363 members)', 'Each number is the share of votes of that type in that year on which the member voted yes: passage, fast-track bills, amendments, sending a bill back and rules for debate, from the House Clerk\'s own records. Members who served the whole time are shown. In the Alike tab, pick a year or a type of vote, or press Play the years.', 3),
  voteExample('senate60', 'Sixty years of the Senate, 1965 to 2026 (470 senators)', 'Every senator from one Congress in every three, named by its first year. Each number covers two years: of the votes where most Democrats and most Republicans took opposite sides, the share on which the senator took the Democrats\' side, from Voteview.com. In the Alike tab, press Play to watch the parties pull apart, or All years to see all of it in one picture.', 4, .8),
  voteExample('families', 'Family size around the world, 1963 to 2023 (159 countries)', 'How many children a woman has on average, and how long people live, every ten years, from the World Bank (CC BY 4.0). Countries with a million people or more. In the Alike tab, press Play to watch families get smaller, or All years to see all of it in one picture.', 7, .95)];
TAB_HOOKS.alike = function () { ALIKE.open(); };
HOOKS.graph.push(function () { ALIKE.changed(); });
