'use strict';
/* The machinery of a guided tour that also measures: the page gives TOUR (its name, words and story), and this plays it in the live app. Copyright (c) 2026 LFC Foundry. MIT License. */
var $ = function (i) { return document.getElementById(i); }, out = [], done = 0, halt = false, bad = [], good = 0, boxes = new Set(), N, D, nap = function (m) { return new Promise(function (r) { setTimeout(r, m); }); };
/* The tour's own clock. Pause stops it, and the app's picture with it, so everything holds still. Back and Forward end the scene that plays (it throws NEXT) and set up the one asked for. */
var NEXT = { move: true }, live = false, paused = false, cur = 0, goTo = null, offAt = 0, offT = 0, sceneAt = 0;
function tnow() { return (offAt || performance.now()) - offT; }
function check() { if (halt) throw new Error('stopped'); if (live && goTo !== null) throw NEXT; }
async function sl(m) { var end = tnow() + m, left; for (;;) { check(); left = end - tnow(); if (left <= 0) return; await nap(offAt ? 50 : Math.min(left, 50)); } }
function freeze(on) { if (on && !offAt) offAt = performance.now(); if (!on && offAt) { offT += performance.now() - offAt; offAt = 0; } if (N && N.alike) N.alike.hold(on); }
function move(d) { if (!live) return; goTo = Math.max(0, Math.min(TOUR.scenes.length, (goTo === null ? cur : goTo) + d)); steer(); }
function pause(on) { if (!live) return; paused = on; if (!settling && !cutting && goTo === null) freeze(on); steer(); tickle(); }
function steer() { var at = goTo === null ? cur : goTo; $('back').disabled = !live || !at; $('next').disabled = !live || at >= TOUR.scenes.length; $('pause').disabled = !live; $('pause').textContent = paused ? 'Play' : 'Pause'; }
var settling = false;
/* plays the scenes in order; a scene reached with Back or Forward is set up first, behind a still of the last picture */
async function play() {
  var S = TOUR.scenes, i = 0, set = true; live = true;
  while (i < S.length) {
    cur = i; goTo = null; steer();
    try {
      step(S[i].n); if (set) { settling = true; steer(); freeze(false); await pose(S[i].pose); settling = false; if (paused) freeze(true); }
      sceneAt = tnow(); tickle(); await S[i].run(); set = false; i++;
    } catch (e) { settling = false; if (e !== NEXT) { live = false; throw e; } jumps++; lift2(); i = goTo; set = true; }
  }
  live = false; paused = false; freeze(false); steer(); loaded(); $('over').className = '';
  S.forEach(function (x) { (x.checks || []).forEach(function (k) { if (!rows.has(k)) row(k, 'skipped', undefined, 'you moved on before it was measured'); }); });
}
var jumps = 0, have = '', keyed = false;
function lift2() { [11, 12].forEach(function (id) { if (D && shown()) finger('pointercancel', id, .5, .5); }); }
/* puts the app into the state a scene starts from. o: ex [id, items, name, words while waiting], view, at (year, counted from 0), all, year, metric, follow */
async function pose(o) {
  var fresh = have !== o.ex[0]; if (fresh) { loading(o.ex[3], true); await sl(60); have = ''; await example(o.ex[0], o.ex[1], o.ex[2]); have = o.ex[0]; await till(function () { return filled(shown()) > 24; }); if (!keyed) { if (TOUR.key) checkKey(); keyed = true; } if (TOUR.opened) TOUR.opened(); } else { still(); await sl(320); }
  N.alike.follow([]); await clearRules(); var off = D.querySelector('.alk-foot button'); if (off) off.click(); N.alike.fit(); if (N.alike.state().mode !== o.view) tap('.alk-tabs button', { line: 'Line up', net: 'Network', deep: '3D', grid: 'Grid' }[o.view]);
  if (o.view === 'line') { if (o.metric) metric(o.metric); if (N.alike.state().every !== !!o.all) tap('#tab-alike .alk-years button', o.all ? 'All years' : 'One year'); if (!o.all) slideNow(o.at || 0); }
  else if (o.year) await year(o.year); N.alike.follow(o.follow || []); if (!fresh || o.view !== 'line') await sl(o.all ? 1700 : o.view === 'line' ? 500 : 1100); await till(function () { return filled(shown()) > 24; }); await sl(150); if (fresh) loaded(); else { $('load').className = ''; await lift(); }
}
function metric(re) { var s = D.querySelector('#tab-alike .alk-years select'), o = Array.from(s.options).find(function (x) { return re.test(x.text); }); if (!o || s.value === o.value) return; s.value = o.value; s.dispatchEvent(new w.Event('change')); }
/* stops the years at one of them */
async function restAt(v) { await till(function () { return N.alike.state().at >= v - .03; }, 60000); tap('#tab-alike .alk-years button', 'Stop'); slide(v); await sl(500); }
var rows = new Map();
/* one line of the results: ok is true, false, or left out for a plain fact */
function row(k, v, ok, note) {
  var was = rows.get(k), li = document.createElement('li'); rows.set(k, { ok: ok, li: li, line: (ok === undefined ? '' : ok ? 'passed  ' : 'FAILED  ') + k + ': ' + v + (note ? ' (' + note + ')' : '') });   /* a scene played twice keeps its last result */
   [['span', k], ['b', v], ['small', (ok === undefined ? '' : ok ? 'Passed' : 'Failed') + (note ? ', ' + note : '')]].forEach(function (x) { if (!x[1]) return; var e = document.createElement(x[0]); e.textContent = x[1]; if (x[0] === 'b' && ok !== undefined) e.className = ok ? 'good' : 'bad'; li.append(e); }); if (was) was.li.replaceWith(li); else $('r').append(li);
}
function tile(k, v) { var d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'); b.textContent = v; s.textContent = k; d.append(b, s); $('t').append(d); }
var STEPS = 0, T0 = 0, clock = 0, LONG = 0;
function ready() { STEPS = TOUR.scenes.length; LONG = TOUR.scenes.reduce(function (a, x) { return a + x.s; }, 0); document.querySelectorAll('.key').forEach(function (k) { k.textContent = ''; }); putKey(); }
function step(t) { check(); $('n').dataset.t = 'Step ' + (cur + 1) + ' of ' + STEPS + ': ' + t; tickle(); }
function tickle() { var before = 0, mine = TOUR.scenes[cur].s, el = live && !settling ? Math.min(mine * .97, (tnow() - sceneAt) / 1000) : 0; for (var i = 0; i < cur; i++) before += TOUR.scenes[i].s; before += el; $('p').value = before / LONG * 98; $('n').textContent = ($('n').dataset.t || '') + (paused ? ' Paused.' : ' About ' + Math.max(5, Math.ceil((LONG - before) / 5) * 5) + ' s left.'); }
async function till(f, ms) { var t = tnow(); while (tnow() - t < (ms || 30000)) { check(); try { if (f()) return; } catch (e) { /* not there yet */ } await sl(20); } throw new Error('waited too long'); }
function pc(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor((a.length - 1) * p)] : NaN; }
function btn(sel, t) { var b = Array.from(D.querySelectorAll(sel)).find(function (x) { return x.textContent === t; }); if (!b) throw new Error('no button called ' + t); return b; }
function dark() { return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches; }
/* while the years play, each year brings its own words, a moment before the picture shows it. words(i): [heading, text] of year i. Resolves when the picture reaches year `end`. */
async function years(end, words) { var had = Math.round(N.alike.state().at); await till(function () { var a = N.alike.state().at, i = Math.min(end, Math.round(a + .08)); if (i > had) { had = i; var q = words(i); tell(q[0], q[1], true); } return a >= end - .05; }, 60000); }
/* how many of the example's items have at least `least` in the i-th column whose name starts like this */
function reach(col, i, least) { var ns = N.state.graph.nodes, ks = Object.keys(ns[0].attrs).filter(function (k) { return col.test(k); }); return ns.filter(function (n) { return n.attrs[ks[i]] >= least; }).length; }
var opened = [], telling = 0; function tell(y, text, now) { var c = $('c'), put = function () { $('cy').textContent = y; $('cp').textContent = dark() ? text.replace('dark lines', 'white lines') : text; c.className = ''; }; clearTimeout(telling); if (now) { put(); return; } if (c.hidden) { c.hidden = false; put(); return; } c.className = 'old'; telling = setTimeout(put, 220); }
var fps = {}, change = [], watch = 0, w;
var frame = function () { return new Promise(function (r) { w.requestAnimationFrame(r); }); };
/* one scene: counts every frame in which the picture moved, and how long the app worked on each */
async function scene(label, fn) {
  var fr = [], on = true, last = 0, from = performance.now(), had = N.alike.state().names.born + N.alike.state().names.gone; N.alike.clearRounds(); (function f(t) { if (last && N.alike.state().moving) fr.push(t - last); last = t; if (on) w.requestAnimationFrame(f); })(0);
  scene1 = label; try { await fn(); } finally { on = false; scene1 = ''; }
  var work = N.alike.state().rounds, secs = (performance.now() - from) / 1000, nm = N.alike.state().names; calm[0] += nm.born + nm.gone - had; calm[1] += secs; var s = Math.round(1000 / pc(fr, .95)), m = Math.round(1000 / pc(fr, .5)); if (fr.length < 30) { row(label, 'only ' + fr.length + ' frames', false); return; }
  var sum = 0, late = []; fr.forEach(function (x) { sum += x; if (x > 25) late.push(Math.round(x) + ' at ' + (sum / 1000).toFixed(1) + ' s'); }); fps[label] = s; row(label, s + ' FPS', s >= 50, 'wanted: 50 or more; slowest 5% of ' + fr.length + ' frames, the middle is ' + m + ' FPS; the app needs ' + pc(work, .95).toFixed(1) + ' ms of the 16.7 it has for each' + (late.length ? '; ' + late.length + ' slow frames, in ms: ' + late.slice(0, 6).join(', ') : ''));
}
var calm = [0, 0], bare = [], looks = 0, scene1 = '', lookAt = 0, small = function (n) { var c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.canvas.width = c.canvas.height = n; return c; }, tiny = small(64);
/* some browsers keep the dots on a layer of their own, right behind the canvas with the words */
function under(c) { var b = c.previousSibling; return b && b.tagName === 'CANVAS' && b.style.display !== 'none' ? b : null; }
function filled(c) { if (!c || !c.width) return 0; tiny.clearRect(0, 0, 64, 64); if (under(c)) tiny.drawImage(under(c), 0, 0, 64, 64); tiny.drawImage(c, 0, 0, 64, 64); var px = tiny.getImageData(0, 0, 64, 64).data, k = 0, m = {}, best = 0, i, q; for (i = 0; i < px.length; i += 4) { q = px[i + 3] < 24 ? 'none' : (px[i] >> 3) + ',' + (px[i + 1] >> 3) + ',' + (px[i + 2] >> 3); m[q] = (m[q] || 0) + 1; if (m[q] > best) best = m[q]; } return 4096 - best; }
/* what the app shows now: the canvas of the open tab */
function shown() { return D && Array.from(D.querySelectorAll('[data-net],[data-grid]')).find(function (c) { return c.width && c.getClientRects().length; }); }
/* is anything on the picture? Looked at from Start to the results, more often between scenes than while one is measured, so an empty screen can't pass unseen. */
function look() { var now = performance.now(); if (now - lookAt < (scene1 ? 1500 : 200)) return; lookAt = now; var o = $('over'), up = Number(getComputedStyle(o).opacity), k = $('load').className ? 4096 : Math.max(up > .4 ? filled(o) : 0, up < .6 ? filled(shown()) : 0), at = scene1 || $('cy').textContent; looks++; if (k < 24 && bare.indexOf(at) < 0) bare.push(at); }
/* TOUR.key names every color in the picture; it stays on screen, and is held against the app's own key */
function putKey() { if (!TOUR.key) return; document.querySelectorAll('.key').forEach(function (k) { var b = document.createElement('b'); b.textContent = 'What the colors mean'; k.append(b); TOUR.key.forEach(function (q, k0) { var n = q[1] === undefined || typeof q === 'string' ? q : q[0], i = n === q ? k0 : q[1]; var s = document.createElement('span'), d = document.createElement('i'); d.style.background = 'var(--k' + i + ')'; s.append(d, n); k.append(s); }); }); }
function checkKey() { var rgb = function (c) { var g = document.createElement('canvas').getContext('2d'); g.fillStyle = c; return g.fillStyle; }, mine = Array.from(document.querySelectorAll('#key span')).map(function (s) { return s.textContent + rgb(getComputedStyle(s.firstChild).backgroundColor); }), app = Array.from(D.querySelectorAll('.alk-key span')).map(function (s) { return s.textContent + rgb(w.getComputedStyle(s.firstElementChild).backgroundColor); }), ok = app.filter(function (a) { return mine.indexOf(a) >= 0; }).length; row('Colors explained on screen', ok + ' of ' + app.length, ok === app.length && ok > 1); }
async function example(id, n, name) { var t = performance.now(); if (TOUR.graph) { N.setGraph(TOUR.graph, true); N.state.V.alike = { mode: 'line', w: { concepts: 0, language: 0, nouns: 0, features: 0, facts: 2 }, feat: null, fact: null, min: .9, per: 3, dye: '*' }; N.showTab('alike'); } else { N.showTab('data'); D.getElementById('examples').value = id; t = performance.now(); D.getElementById('b-example').click(); } await till(function () { var s = N.alike.state(); return N.state.tab === 'alike' && s.ready && s.n === n; }); t = (performance.now() - t) / 1000; if (!opened.some(function (o) { return o[0] === name; })) opened.push([name, t]); if (!rows.has(name + ', tap to picture')) row(name + ', tap to picture', t.toFixed(2) + ' s', t < 2, 'wanted: under 2 s'); return t; }
function slide(v) { var s = D.querySelector('#tab-alike .alk-years input'); s.value = v; s.dispatchEvent(new w.Event('change')); }
function tap(sel, t) { check(); btn(sel, t).click(); }
/* a soft change of scene: a still of the old picture stays up until the new one is drawn, then fades away over it */
function still() {
  var o = $('over'), c = shown(), f = $('f'), r = c && c.getBoundingClientRect(), d = Math.max(1, devicePixelRatio || 1), w0 = f.clientWidth, h0 = f.clientHeight; if (!c) return; o.width = Math.round(w0 * d); o.height = Math.round(h0 * d); var g = o.getContext('2d'); g.scale(d, d); g.fillStyle = w.getComputedStyle(D.documentElement).getPropertyValue('--bg').trim() || '#fff'; g.fillRect(0, 0, w0, h0); if (under(c)) g.drawImage(under(c), r.left, r.top, r.width, r.height); g.drawImage(c, r.left, r.top, r.width, r.height); o.className = 'up';
}
async function lift() { $('over').className = 'go'; await sl(800); }
var cutting = false; async function cut(fn) { still(); cutting = true; try { await sl(320); var v = await fn(); await till(function () { return filled(shown()) > 24; }); await sl(150); await lift(); } finally { cutting = false; } if (paused) freeze(true); return v; }   /* a pause during a change of scene waits for the new picture */
/* while you wait: mixed dots that keep sorting themselves into two groups. It only moves and fades, so it keeps going while the page is busy. */
for (var q0 = 0; q0 < 24; q0++) { var d0 = document.createElement('i'), w0 = (q0 * 7 + (q0 >> 2)) % 2, m0 = q0 >> 1; if (w0) d0.className = 'b'; [['--x', q0 % 6 * 27 - 68], ['--y', Math.floor(q0 / 6) * 27 - 40], ['--u', (w0 ? 1 : -1) * 62 + (m0 % 3 - 1) * 23], ['--v', Math.floor(m0 / 3) * 23 - 34]].forEach(function (v) { d0.style.setProperty(v[0], v[1] + 'px'); }); d0.style.setProperty('--d', q0 * 37 % 24 * 14 + 'ms'); $('dots').append(d0); }
function loading(t, now) { $('lt').textContent = t; $('load').className = now ? 'up now' : 'up'; }
function loaded() { $('load').className = ''; }
function gridDrawn() { var c = D.querySelector('[data-grid]'), px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (var i = 0; i < px.length; i += 4 * 97) seen.add(px[i] << 16 | px[i + 1] << 8 | px[i + 2]); row('Grid drawn', seen.size > 5 ? 'yes' : 'no', seen.size > 5); }
function short(n) { return n.replace(/ \(.*/, ''); }
function slideNow(v) { var s = D.querySelector('#tab-alike .alk-years input'); s.value = v; s.dispatchEvent(new w.Event('input')); }
async function year(y) { N.alike.years([y]); var t = N.alike.state().turn; await till(function () { return N.alike.state().done === t; }); change.push(N.alike.state().linesMs); }
/* back: ends as it began. The view stops turning at a limit, so on a wide window the finger must not go past it, or the way back overshoots. */
/* fingers on the picture: the same events a phone sends */
function finger(type, id, x, y) { var c = D.querySelector('[data-net]'), b = c.getBoundingClientRect(); c.dispatchEvent(new w.PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: b.left + x * b.width, clientY: b.top + y * b.height, bubbles: true, isPrimary: id === 11 })); }
async function glide(ms, fn) { var t = tnow(), q = 0; do { check(); await frame(); if (offAt) continue; q = Math.min(1, (tnow() - t) / ms); fn(q); } while (q < 1); }
async function turn(ms, back) { var a = N.alike.state().angle, far = 0; var side = back ? Math.min(.36, 130 / D.querySelector('[data-net]').getBoundingClientRect().width) : .36; finger('pointerdown', 11, .15, .5); await glide(ms, function (q) { var s = Math.sin(q * Math.PI); s *= s; finger('pointermove', 11, .15 + side * s + (back ? 0 : .11 * q * q * (3 - 2 * q)), .5 + .1 * s * Math.cos(q * 5)); far = Math.max(far, Math.abs(N.alike.state().angle - a)); }); finger('pointerup', 11, back ? .15 : .26, .5); return far > .5; }
async function pinch(ms, far) { var top = 1; finger('pointerdown', 11, .45, .5); finger('pointerdown', 12, .55, .5); await glide(ms, function (q) { var d = Math.sin(q * Math.PI); d = .05 + (far || .3) * d * d; finger('pointermove', 11, .5 - d, .5); finger('pointermove', 12, .5 + d, .5); top = Math.max(top, N.alike.state().zoom); }); finger('pointerup', 11, .45, .5); finger('pointerup', 12, .55, .5); return top; }
function condition(re) { var s = D.querySelector('[aria-label="Add a condition"]'), o = Array.from(s.options).find(function (x) { return re.test(x.text); }); if (!o) throw new Error('no condition ' + re); s.value = o.value; s.dispatchEvent(new w.Event('change')); }
async function pickGroup(v) { condition(/^Group$/); var l = D.querySelectorAll('.rule1 select'), s = l[l.length - 1]; s.value = v; s.dispatchEvent(new w.Event('change')); }
async function sweep(to, ms) { var s = Array.from(D.querySelectorAll('.rule1 input[type=range]')).pop(), a = 0, slow = 0, last = -1; await glide(ms, function (q) { var v = Math.round(a + (to - a) * q * q * (3 - 2 * q)); if (v === last) return; last = v; s.value = v; s.dispatchEvent(new w.Event('input')); slow = Math.max(slow, N.alike.state().filterMs); }); return slow; }
async function clearRules() { var b; while ((b = D.querySelector('.rule1 > button'))) { b.click(); await sl(30); } }
/* what this browser keeps for Netflow Map: read only, to prove that the run left it alone */
function kept() { try { return JSON.stringify(Object.keys(localStorage).filter(function (k) { return k.indexOf('nfm-') === 0; }).sort().map(function (k) { return [k, localStorage.getItem(k)]; })); } catch (e) { return ''; } }
async function run() {
  if (document.body.dataset.done) { delete document.body.dataset.done; halt = keyed = paused = false; have = ''; goTo = null; cur = jumps = looks = 0; calm = [0, 0]; bare = []; bad = []; out = []; fps = {}; change = []; opened = []; boxes.clear(); rows.clear(); $('r').textContent = $('t').textContent = ''; $('v').hidden = $('copy').hidden = true; $('stop').disabled = false; }
  $('go').hidden = true; ['back', 'pause', 'next', 'stop'].forEach(function (k) { $(k).hidden = false; }); steer(); $('r').hidden = !!TOUR.own; document.body.className = 'on'; var f = $('f'), was = kept(); $('stage').hidden = false; loading('Opening Netflow Map\u2026', true); var eye = setInterval(look, 100); T0 = performance.now(); clock = setInterval(tickle, 500); scrollTo(0, 0); if (TOUR.key) f.style.setProperty('--kh', $('key').offsetHeight + 8 + 'px');
  try {
    tell(TOUR.first[0], TOUR.first[1]); step('opening Netflow Map.'); await Fence.clean(); var html = await Fence.open(f, '../play/'), v = /20\d\d\.\d\d\.\d\d\.\d{4}/.exec(html); await till(function () { return f.contentWindow.NFM && f.contentWindow.NFM.alike; }, 60000); w = f.contentWindow; N = w.NFM; D = f.contentDocument; watch = setInterval(function () { D.querySelectorAll('dialog[open]').forEach(function (d) { var h = d.querySelector('h1,h2,h3'); boxes.add(h ? h.textContent : 'a box without a title'); d.close(); }); }, 100);
    var room = D.createElement('style'); room.textContent = 'body>header,.tabs,.alk-lens,.alk-left>.muted,.alk-top,.alk-side,.alk-foot,.alk-why,.alk-zoom,.alk-years{display:none!important}:root{--top:0px!important;--tabs:0px!important}.alk-net{border:0!important;top:0!important}.alk{grid-template-columns:minmax(0,1fr)!important;max-width:none!important}.alk-box canvas{margin:0 auto!important}'; D.head.append(room); D.getElementById('tab-alike').dataset.full = '1'; await sl(1500);   /* the picture gets the whole frame; the app's own bars come back for the fit check */
    row('Netflow Map version', v ? v[0] : 'unknown'); row('Screen', innerWidth + ' x ' + innerHeight + ' at ' + devicePixelRatio); row('Browser', (/(Firefox|Chrome|Version)\/[\d.]+/.exec(navigator.userAgent) || ['other'])[0] + ', ' + (navigator.hardwareConcurrency || '?') + ' threads');
    await play();
    if (calm[1]) row('Names that came or went', (calm[0] / calm[1]).toFixed(1) + ' a second'); if (!TOUR.own) loading('Adding up your results\u2026'); await sl(300); room.remove(); delete D.getElementById('tab-alike').dataset.full; await sl(300); var side = D.querySelector('.alk-side').getBoundingClientRect(), over = Array.from(D.querySelectorAll('.alk-panel button,.alk-panel select')).filter(function (e) { return e.getBoundingClientRect().right > side.right + 1; }).length, wide = D.documentElement.scrollWidth > D.documentElement.clientWidth + 1;
    row('Buttons past the edge', String(over), !over); row('App wider than the screen', wide ? 'yes' : 'no', !wide); var g = N.state.graph.edges[0], why; if (g) { N.alike.pair(g.from, g.to); await sl(700); why = !!D.querySelector('.alk-card h3'); row('Reasons shown for a pair', why ? 'yes' : 'no', why); }
    var slowest = pc(change, 1) / 1000; if (change.length) row('New lines after a year is picked', slowest.toFixed(3) + ' s', slowest < .1, 'wanted: under 0.1 s; the slowest, the middle one took ' + (pc(change, .5) / 1000).toFixed(3) + ' s'); row('Length of the run', Math.round((performance.now() - T0) / 1000) + ' s'); row('Dots drawn by', N.alike.state().pen || 'canvas');
  } catch (e) { live = false; freeze(false); if (!halt) row('Stopped early', e.message, false); }
  clearInterval(clock); $('p').value = 100;
  clearInterval(watch); if (N) row('Boxes that opened over the app', boxes.size ? Array.from(boxes).join(', ') : 'none', !boxes.size);
  if (!halt && !TOUR.own) loading('Adding up your results\u2026'); clearInterval(eye); row('Screens that went empty', bare.length ? bare.join(', ') : 'none', !bare.length && looks > 10, looks + ' looks, from Start to these results');
  f.src = 'about:blank'; await nap(300); await Fence.clean(); var same = kept() === was; row('Your saved maps left alone', same ? 'yes' : 'no', same);
  $('stage').hidden = true; loaded(); document.body.className = ''; if (!halt) tell(TOUR.last[0], TOUR.last[1]); ['back', 'pause', 'next', 'stop'].forEach(function (k) { $(k).hidden = true; }); $('copy').hidden = false; $('n').textContent = halt ? 'Stopped. The results so far are below.' : 'Finished. Tap Copy results and paste them in the chat.';
  rows.forEach(function (r) { out.push(r.line); }); bad = Array.from(rows.keys()).filter(function (k) { return rows.get(k).ok === false; }); good = Array.from(rows.values()).filter(function (r) { return r.ok === true; }).length;
  var verdict = bad.length ? bad.length + ' of ' + (good + bad.length) + ' checks failed: ' + bad.join(', ') + '.' : halt ? 'Stopped early. ' + good + ' checks passed so far.' : 'Everything passed: all ' + good + ' checks.' + (Array.from(rows.values()).some(function (r) { return / skipped /.test(r.line); }) ? ' Some scenes were skipped.' : '');
  $('v').textContent = verdict; $('v').className = bad.length ? 'bad' : halt ? '' : 'good'; $('v').hidden = false; out.unshift(TOUR.name + '. ' + verdict);
  opened.forEach(function (o) { tile('to open ' + o[0], o[1].toFixed(2) + ' s'); }); var all = Object.values(fps); if (all.length) tile('while moving, slowest 5%', Math.min.apply(0, all) + ' FPS'); if (change.length) tile('slowest change of year', (Math.max.apply(0, change) / 1000).toFixed(3) + ' s'); $('t').hidden = !$('t').children.length;
  if (TOUR.own) { ['v', 't', 'copy'].forEach(function (k) { $(k).hidden = true; }); $('n').textContent = rows.has('Stopped early') ? 'The tour stopped: ' + rows.get('Stopped early').line.replace(/^.*?: /, '') : ''; }
  scrollTo(0, 0); document.body.dataset.done = 1; if (TOUR.ended) TOUR.ended(halt);
}
$('go').onclick = run; $('stop').onclick = function () { halt = true; $('stop').disabled = true; }; $('back').onclick = function () { move(-1); }; $('next').onclick = function () { move(1); }; $('pause').onclick = function () { pause(!paused); };
addEventListener('keydown', function (e) { if (!live || e.altKey || e.ctrlKey || e.metaKey) return; if (e.key === 'ArrowLeft') move(-1); else if (e.key === 'ArrowRight') move(1); else if (e.key === ' ' && e.target.tagName !== 'BUTTON') pause(!paused); else return; e.preventDefault(); });
$('copy').onclick = async function () {
  var t = out.join('\n'), ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { /* the older way below */ }
  if (!ok) { var x = document.querySelector('textarea') || document.createElement('textarea'); x.value = t; x.readOnly = true; $('t').after(x); x.select(); try { ok = document.execCommand('copy'); } catch (e) { /* the text stays selected */ } if (ok) x.remove(); }
  $('copy').textContent = ok ? 'Copied' : 'Select the text below and copy it'; if (ok) setTimeout(function () { $('copy').textContent = 'Copy results'; }, 2500);
};
ready();
if (/auto=quick/.test(location.search)) run();
