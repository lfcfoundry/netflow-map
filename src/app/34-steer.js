/*!
 * Netflow Map app: steered links. The Link paths choice of the Network view and its settings; the bends are worked out in the background (src/steer.js)
 * and kept until an item, a width or a setting changes. Copyright (c) 2026 LFC Foundry. MIT License.
 */
var STEER = { key: null, b: null, info: null, run: 0, wait: null, timer: 0 };
function steerOn() { return S.V.view === 'network' && S.V.steer.on === true && !!S.L && S.L.view === 'network' && !S.L.is3d; }
function steerTooMany() { return S.L.edges.length > NFMSteer.LIMIT; }
/** What the scene needs to bend the links: the bends worked out last, and the items being dragged (their links are plain until they are let go). */
function steerFor() {
  if (!steerOn() || steerTooMany() || !STEER.b) return null;
  var skip = null; if (DRAG && DRAG.ids) { skip = {}; DRAG.ids.forEach(function (id) { skip[id] = 1; }); }
  return { b: STEER.b, skip: skip };
}
/** A picture's links in the data's order (src/scene-alias.js may draw the widest last): the bends depend on the order they are worked out in. */
function inDataOrder(sc) { return sc.curves.slice().sort(function (a, b) { return a.edge - b.edge; }); }
/** After every new picture: if items, sizes, widths or settings differ from what the bends were made for, work them out again in the background and draw once more. */
function steerCheck() {
  if (!steerOn() || steerTooMany() || DRAG || !client) return;
  var L = S.L, sc = S.scene, at = new Map(), X = [], Y = [], R = [], A = [], B = [], W = [], names = [], ks = NFMSteer.keys(L.edges), st = NFMSteer.clean(S.V.steer);
  /* data with states: one set of bends for all of them, from the widest each link gets in any state, so playing and a GIF come out the same whichever state is on screen */
  var fr = hasStates() && ST.frames && ST.key === frameKey() ? ST.frames : null, wide = null;
  if (fr) { L = fr[0]; ks = NFMSteer.keys(L.edges); wide = new Map(); fr.forEach(function (f) { applyPins(f); var s = NFMScene.make(f, sceneOpts()), k = NFMSteer.keys(f.edges); inDataOrder(s).forEach(function (c) { var q = k[c.edge], w = wide.get(q); if (!w) wide.set(q, { from: c.from, to: c.to, w: c.w }); else if (c.w > w.w) w.w = c.w; }); }); }
  L.nodes.forEach(function (n) { if (n._st && n._st.hide) return; at.set(n.id, X.length); X.push(n.cx); Y.push(n.cy); R.push(n.w / 2 * (n._st && n._st.scale ? n._st.scale : 1)); });
  var add = function (c, name) { var a = at.get(c.from), b = at.get(c.to); if (a === undefined || b === undefined) return; A.push(a); B.push(b); W.push(c.w); names.push(name); };
  if (wide) wide.forEach(add); else inDataOrder(sc).forEach(function (c) { add(c, ks[c.edge]); });
  var key = JSON.stringify([st, X, Y, R, A, B, W]);
  if (key === STEER.key) return;
  STEER.key = key; var run = ++STEER.run;
  var job = client.run('steer', { X: X, Y: Y, R: R, A: A, B: B, W: W, o: st }).then(function (r) {
    if (run !== STEER.run) return;
    var p = r.res.steer, b = Object.create(null); names.forEach(function (k, i) { b[k] = p.h[i]; });
    STEER.b = b; STEER.info = { links: names.length, before: p.before, after: p.after }; STEER.wait = null; steerNote(); scheduleScene(false, true);
  }, function (err) { if (run !== STEER.run) return; STEER.wait = null; STEER.key = null; if (String(err && err.message) !== 'superseded') toast('The links could not be steered: ' + (err && err.message || err)); });
  STEER.wait = job; steerNote();
}
/** Waits until the bends match the picture (before a GIF or a saved picture). */
function steerReady() { return STEER.wait ? STEER.wait.then(nextFrame).then(nextFrame) : Promise.resolve(); }
function steerText() {
  if (!S.L || S.L.view !== 'network') return '';
  if (S.L.is3d) return 'Steering works on flat maps. This 3D map keeps its usual links.';
  if (steerTooMany()) return 'This map draws ' + nfmt(S.L.edges.length) + ' links. Steering works with up to ' + nfmt(NFMSteer.LIMIT) + ': use "Show only the strongest" on the Filter tab.';
  if (STEER.wait || !STEER.info) return 'Steering the links…';
  var i = STEER.info; var ft = function (k) { return nfmt(i.before[k]) + ' to ' + nfmt(i.after[k]); };
  return 'Straight to steered: pairs of links lying on each other ' + ft('covered') + ', links over other items ' + ft('through') + ', crossings ' + ft('cross') + '.' + (S.V.lens.on ? ' Counted without the fisheye.' : '');
}
function steerNote() { var el = $('steernote'); if (el) el.textContent = steerText(); }
function steerSet(k, x) { S.V.steer[k] = x; saveView(); clearTimeout(STEER.timer); STEER.timer = setTimeout(function () { steerCheck(); }, 60); }
/** The Link paths choice and, under it, only the settings that belong to the choice. */
function steerPanel() {
  var V = S.V, st = V.steer, now = st.on ? 'steer' : V.curve > 0 ? 'bend' : 'straight', px = function (x) { return x ? x + ' px' : 'none'; }, D = NFMSteer.DEFAULTS, pct = function (x) { return Math.round(x * 100) + '%'; };
  var kids = [field('Link paths', select([['straight', 'Straight'], ['bend', 'One bend for all'], ['steer', 'Steered (each link finds its way)']], now, function (v) {
    V.steer.on = v === 'steer'; if (V.steer.on) { STEER.b = STEER.key = STEER.info = null; } if (v === 'straight') V.curve = 0; else if (v === 'bend' && !(V.curve > 0)) V.curve = 0.2;
    saveView(); makeScene(false);
  }, { id: 'linkpaths' }))];
  if (now === 'bend') kids.push(slider('Bend', V.curve, 0.05, 0.6, 0.05, function (x) { V.curve = x; saveView(); scheduleScene(); }, pct));
  if (now !== 'steer') return kids;
  var S1 = function (label, k, step, f) { return slider(label, st[k], k === 'max' ? 0.05 : 0, k === 'max' ? 0.6 : k === 'gap' ? 30 : k === 'pair' ? 60 : k === 'cross' ? 100 : 20, step, function (x) { steerSet(k, x); }, f); };
  kids.push(S1('Most a link may bend', 'max', 0.01, pct), S1('Gap around items', 'gap', 1, px));
  var more = acc('More steering settings', [
    S1('Space between the two directions', 'pair', 1, px), S1('How hard to avoid crossings', 'cross', 5, function (x) { return x ? x + '%' : 'not at all'; }), S1('Room between arrowheads', 'head', 1, px),
    h('button', { class: 'sm', id: 'steerreset', onclick: function () { Object.keys(D).forEach(function (k) { if (k !== 'on') V.steer[k] = D[k]; }); saveView(); makeScene(false); } }, 'Put these settings back')], STEER.more === true);
  more.addEventListener('toggle', function () { STEER.more = more.open; });
  kids.push(more, h('p', { class: 'muted small', id: 'steernote', role: 'status', style: { margin: 0 } }, steerText()));
  return kids;
}
