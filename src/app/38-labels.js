/*!
 * Calm names: writes names beside dots on a canvas and keeps them steady while everything moves. One call per frame, no other parts needed.
 * Copyright (c) 2026 LFC Foundry. MIT License.
 *
 * The rules, in order:
 *  1. A name is fixed to its dot. It never chases or changes size, so it cannot lag, shake or jump. It changes sides only to make room, in one slow glide.
 *  2. New names are chosen for where the dots are going, and let in only if their boxes stay apart on the whole straight way there (with `land`, only once their dots have nearly arrived).
 *  3. A name on screen comes before any new name; only a picked one may take its place. If another name will stand in its way it glides to a free side of its dot, and folds away only when there is none.
 *  4. With `pass`, two names that only cross on the way both stay, and the younger one turns faint for that moment.
 *  5. Names write themselves in letter by letter from left to right, a few at a time, and fold away in reverse. One that needs another's room waits until it is gone.
 * After ideas in Been, Daiches and Yap 2006 (names never blink), Gemsa, Niedermann and Noellenburg 2013 (choose along the known path) and Heer and Robertson 2007 (moves in stages).
 */
function NamePlates(opt) {
  var O = Object.assign({ every: 100, rest: 2000, letter: 30, base: 160, longest: 720, fold: 1.7, gap: 8, pace: 45, few: 1, measure: 80, young: 900, keep: .15, slack: 4, soft: 6, early: -250, far: 2.2, lean: 16, rush: 2.2, slide: 320, faint: .16 }, opt);
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', PAD = 4, CELL = 48, live = new Map(), pace = new Map(), art = new Map(), sizes = new Map(), pen = null, last = 0, tickAt = 0, owed = 0, were = new Map(), still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null, tally = { born: 0, gone: 0, slid: 0, shown: 0 };
  /* "Strom Thurmond (R-SC)": the name strong, the part in brackets smaller and quieter */
  function split(text) { var m = /^(.*\S) \(([^()]{1,16})\)$/.exec(text); return m && m[1].length > 3 ? [m[1], m[2]] : [text, '']; }
  function size(q, o) { return q.size || (o.phone ? q.big ? 14 : 12 : q.big ? 16 : 13); }
  /* how wide each name is: worked out once, without drawing */
  function measure(q, o) {
    var z = size(q, o), k = (q.big ? 'b' : 'n') + z + q.text, s = sizes.get(k); if (s) return s; if (sizes.size > 6000) sizes.clear(); if (!pen) pen = document.createElement('canvas').getContext('2d');
    var two = split(q.text), c = pen, f1 = (q.big ? '700 ' : '600 ') + z + FACE, f2 = '500 ' + (z - 2) + FACE, name = two[0].length > 34 ? two[0].slice(0, 33) + '\u2026' : two[0], x, at;
    c.font = f1; x = c.measureText(name).width; at = x + z * .35; if (two[1]) { c.font = f2; x = at + c.measureText(two[1]).width; }
    s = { key: k, name: name, tail: two[1], f1: f1, f2: f2, at: at, cut: null, n: name.length + two[1].length, w: x, z: z, h: z * 1.9, time: Math.min(O.longest, O.base + O.letter * (name.length + two[1].length)) }; sizes.set(k, s); return s;
  }
  /* where each letter ends: only for names that are shown */
  function letters(m) { var cut = m.cut = [], c = pen, i; c.font = m.f1; for (i = 1; i <= m.name.length; i++) cut.push(c.measureText(m.name.slice(0, i)).width); if (m.tail) { c.font = m.f2; for (i = 1; i <= m.tail.length; i++) cut.push(m.at + c.measureText(m.tail.slice(0, i)).width); } }
  /* a name is drawn once, with its outline, into a small picture that later frames copy */
  function picture(s, o) {
    var q = s.q, m = s.m; if (s.cv && s.ink === q.ink && s.fg === o.fg && s.bg === o.bg && s.dpr === o.dpr) return s.cv; s.ink = q.ink; s.fg = o.fg; s.bg = o.bg; s.dpr = o.dpr;
    var k = m.key + '|' + q.ink + o.fg + o.bg + o.dpr, cv = art.get(k); if (cv) return s.cv = cv; if (art.size > 900) art.clear();
    cv = document.createElement('canvas'); if (!m.cut) letters(m); cv.width = Math.ceil((m.w + 2 * PAD) * o.dpr); cv.height = Math.ceil(m.h * o.dpr); var c = cv.getContext('2d'), y = m.z * .95; c.scale(o.dpr, o.dpr); c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = o.bg; c.lineWidth = 4;
    var put = function (t, f, X, ink, a) { c.font = f; c.globalAlpha = .92; c.strokeText(t, X, y); c.globalAlpha = a; c.fillStyle = ink; c.fillText(t, X, y); };
    if (m.tail) put(m.tail, m.f2, PAD + m.at, q.ink || o.fg, q.ink ? 1 : .7); put(m.name, m.f1, PAD, o.fg, 1); art.set(k, cv); return s.cv = cv;
  }
  function left(x, r, w, side) { return side === 0 ? x + r + 3 : side === 1 ? x - r - 3 - w : x - w / 2; }
  function mid(y, r, z, side) { return side === 2 ? y - r - 3 - z * .55 : side === 3 ? y + r + 3 + z * .55 : y; }
  function nudge(x, w, W, stay) { var n = stay ? 1e4 : O.lean, a = x < 2 ? Math.min(2, x + n) : 2, b = W - 2 - w > x - n ? W - 2 - w : x - n; return Math.max(a, Math.min(x, b)); }   /* a name may lean in from the edge a little; one with `stay` never leaves the picture */
  /* the box of a name, by its middle, now (x, y) and where it is going (X, Y) */
  /* a name that changes sides glides there: this is how much of the old place is left, 1 to 0 */
  function rest(s, now) { var u = (now - s.sat) / s.sms; return u >= 1 ? 0 : 1 - u * u * (3 - 2 * u); }
  function boxNow(q, s, side, o) { var b = boxOf(q, s.m, side, o.w), a = s.sms ? boxOf(q, s.m, s.side, o.w) : b, k = s.sms ? rest(s, o.now) : 0; if (!s.sms && side !== s.side) a = boxOf(q, s.m, s.side, o.w); b.x = a.x + s.ox * k; b.y = a.y + s.oy * k; return b; }
  function boxOf(q, m, side, W) { return { x: nudge(left(q.x, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, y: mid(q.y, q.r, m.z, side), X: nudge(left(q.gx, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, Y: mid(q.gy, q.r, m.z, side), w: m.w + 4, h: m.z * 1.2 }; }
  /* When do two boxes on their straight ways first touch? 0 is now, 1 is when both arrive, Infinity is never before `reach`. Closed form: the slab test. */
  function meet(a, b, pad, reach) {
    var lo = 0, hi = reach, k, d, v, half, t1, t2, s;
    for (k = 0; k < 2; k++) {
      d = k ? a.y - b.y : a.x - b.x; v = (k ? a.Y - b.Y : a.X - b.X) - d; half = (k ? a.h + b.h : a.w + b.w) / 2 + pad;
      if (v < 1e-6 && v > -1e-6) { if (d >= half || d <= -half) return Infinity; continue; }
      t1 = (-half - d) / v; t2 = (half - d) / v; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > lo) lo = t1; if (t2 < hi) hi = t2; if (lo >= hi) return Infinity;
    }
    return lo;
  }
  /* do two boxes overlap once both have arrived? */
  function there(a, b, pad) { return Math.abs(a.X - b.X) < (a.w + b.w) / 2 + pad && Math.abs(a.Y - b.Y) < (a.h + b.h) / 2 + pad; }
  function clip(v) { return v > 140 ? 140 : v < -140 ? -140 : v || 0; }
  function gridOf(dots) { var g = new Map(); dots.forEach(function (e) { var x = e.length > 4 ? e[4] : e[0], y = e.length > 4 ? e[5] : e[1], k = Math.floor(x / CELL) * 4096 + Math.floor(y / CELL), l = g.get(k); if (!l) g.set(k, l = []); l.push(x, y, e[2], e[3]); }); return g; }
  function under(b, g, me, most) {   /* how many dots the name would cover where it is going */
    var x1 = b.X - b.w / 2, x2 = b.X + b.w / 2, y1 = b.Y - b.h / 2, y2 = b.Y + b.h / 2, n = 0, i, j, k, l, r;
    for (i = Math.floor((x1 - 9) / CELL); i <= Math.floor((x2 + 9) / CELL); i++) for (j = Math.floor((y1 - 9) / CELL); j <= Math.floor((y2 + 9) / CELL); j++) { l = g.get(i * 4096 + j); if (l) for (k = 0; k < l.length; k += 4) { r = l[k + 2]; if (l[k + 3] !== me && l[k] + r > x1 && l[k] - r < x2 && l[k + 1] + r > y1 && l[k + 1] - r < y2 && ++n >= most) return n; } }
    return n;
  }
  /** Draws the names, and returns true while one is still changing.
   *  items: [{ id, x, y, r (size of its dot), p (importance: 500 or more goes first, 1000 or more ignores the cap), text, ink, big,
   *            gx, gy (where the dot is going, if known; otherwise judged from how it has been moving),
   *            sides (first choice first: 0 right, 1 left, 2 above, 3 below), hold (false: fold away now), speed, busy (how many dots it may cover), stay (true: always wholly inside the picture) }],
   *         or a function that returns that list, asked only about ten times a second. Then o.at(id, q) puts the present x, y, gx and gy of a showing name in q every frame, and returns false once it is gone.
   *  o: { w, h, dpr, now (ms), phone, fg, bg, cap (how many names), dots: [[x, y, r, id, gx, gy]] or a function, keepOff: [[x1, y1, x2, y2]] such as buttons or a headline,
   *       ahead (ms until the dots are where gx, gy say; 400), reach (how much farther they go on after that; 1 is not at all), few (how many new names each time; 3),
   *       land (px: a new name waits until its dot is this near to its goal), pass (names may cross each other on the way) } */
  function draw(c, items, o) {
    var gap = o.now - last, dt = Math.min(50, Math.max(0, gap)), jump = gap > 600, asked = typeof items === 'function', moving = false, list = null, due = jump || o.now - tickAt >= O.every; last = o.now;
    if (!asked) {
      list = items; var by = new Map();
      items.forEach(function (q) {
        by.set(q.id, q); if (q.gx !== undefined) return;
        var m = pace.get(q.id); if (!m || m.at < o.now - 200) { pace.set(q.id, { x: q.x, y: q.y, vx: 0, vy: 0, at: o.now }); q.gx = q.x; q.gy = q.y; return; }
        if (dt) { var e = Math.min(1, dt / 110); m.vx += ((q.x - m.x) / dt - m.vx) * e; m.vy += ((q.y - m.y) / dt - m.vy) * e; } m.x = q.x; m.y = q.y; m.at = o.now; q.gx = q.x + clip(m.vx * 400); q.gy = q.y + clip(m.vy * 400);
      });
      live.forEach(function (s, id) { var q = by.get(id); if (q) { q.big = s.q.big; s.q = q; } if ((!q || q.hold === false) && s.want) { s.want = 0; tally.gone++; } });   /* a name keeps the size it came in with */
    } else live.forEach(function (s, id) { if (o.at(id, s.q) === false && s.want) { s.want = 0; tally.gone++; } });
    if (due) { tickAt = o.now; choose(list || items(), o, jump, asked); }
    if (o.pass) {   /* two names that only pass each other both stay: the younger one turns faint for that moment */
      var row = []; live.forEach(function (s) { if (s.a) { var b = boxNow(s.q, s, s.side, o); row.push([s, b.x, b.y, b.w / 2, b.h / 2]); } }); 
      row.forEach(function (a, i) { var hit = false, j, b; for (j = 0; j < i && !hit; j++) { b = row[j]; hit = Math.abs(a[1] - b[1]) < a[3] + b[3] - 4 && Math.abs(a[2] - b[2]) < a[4] + b[4] - 3; } var s = a[0], to = hit ? O.faint : 1; if (s.dim !== to) { s.dim += Math.max(-dt / 90, Math.min(dt / 160, to - s.dim)); moving = true; } });
    }
    live.forEach(function (s, id) {
      var q = s.q, m = s.m, n = m.n; if (s.want) { if (o.now >= s.at) s.a = Math.min(1, s.a + dt / m.time); } else s.a = Math.max(0, s.a - (s.rate || O.fold) * dt / m.time);
      if (s.a !== s.want) moving = true; if (!s.want && !s.a) { if (s.rest > o.now) { moving = true; return; } live.delete(id); if (q.stay) { moving = true; tickAt = -1e9; } return; } if (!s.a) return;
      var a = picture(s, o), k = o.dpr, g = s.sms ? rest(s, o.now) : 0, x = nudge(left(q.x, q.r, m.w, s.side), m.w, o.w, q.stay) - PAD + s.ox * g, ym = mid(q.y, q.r, m.z, s.side) + s.oy * g, y = ym - m.h / 2, W = a.width, H = a.height; if (Math.abs(q.x - s.px) + Math.abs(q.y - s.py) < .02) { x = Math.round(x * k) / k; y = Math.round(y * k) / k; } s.px = q.x; s.py = q.y; if (s.sms) { moving = true; if (!g) s.sms = 0; }
      if (s.a >= 1) { c.globalAlpha = s.dim; c.drawImage(a, x, y, W / k, H / k); return; }
      if (still && still.matches) { c.globalAlpha = s.a; c.drawImage(a, x, y, W / k, H / k); return; }   /* less motion asked for: only fade */
      /* each letter fades up over the time of five letters while it slides the last few pixels into place */
      var head = s.a * (n + 5), full = Math.max(0, Math.floor(head - 5)), from = function (j) { return j <= 0 ? 0 : (PAD + m.cut[Math.min(n, j) - 1]) * k; };
      if (full) { var wide = full >= n ? W : from(full); c.globalAlpha = 1; c.drawImage(a, 0, 0, wide, H, x, y, wide / k, H / k); }
      for (var j = full; j < n && j < head; j++) { var u = Math.min(1, (head - j) / 5), x0 = from(j), x1 = j === n - 1 ? W : from(j + 1); if (x1 <= x0) continue; c.globalAlpha = u * u * (3 - 2 * u); c.drawImage(a, x0, 0, x1 - x0, H, x + x0 / k - 5 * (1 - u), y, (x1 - x0) / k, H / k); }
    });
    if (list) list.forEach(function (q) { if (!q.stay) return; var at = q.x + q.y * 4096; if (Math.abs((were.get(q.id) || 0) - at) > .5) { owed = o.now + 700; were.set(q.id, at); } });   /* after a followed dot moved, its name gets a few more looks, also when everything else stands still */
    c.globalAlpha = 1; return moving || o.now < owed;
  }
  function choose(list, o, jump, asked) {
    var now = o.now, ahead = o.ahead || 400, reach = o.reach || 2.5, blocks = (o.keepOff || []).map(function (b) { var x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return { x: x, y: y, X: x, Y: y, w: b[2] - b[0], h: b[3] - b[1] }; }), used = blocks.slice(), dots = null, made = [], on = 0, fresh = O.measure, order = [];
    if (asked) { var has = new Set(list.map(function (q) { return q.id; })); live.forEach(function (s, id) { if (s.want && !has.has(id)) list.push(s.q); }); }   /* a showing name is judged even when the list leaves it out */
    list.forEach(function (q) { var s = live.get(q.id); if (asked && s) { q.big = s.q.big; s.q = q; } if (q.hold === false) return; if (q.gx === undefined) { q.gx = q.x; q.gy = q.y; } q.f = s && s.want && q.p < 1000 ? 500 + Math.min(499, q.p * .5 + (now - s.born < O.young ? 100 : 0)) : q.p >= 1000 ? q.p : Math.min(499, q.p * .5);   /* names on screen come before new ones: only a picked name may take another's place */ order.push(q); });
    order.sort(function (a, b) { return b.f - a.f; });
    var tops = order.filter(function (q) { return q.p >= 1000; }), over = function (b, id) { var n = 0; tops.forEach(function (t) { if (t.id !== id && t.gx + t.r > b.X - b.w / 2 && t.gx - t.r < b.X + b.w / 2 && t.gy + t.r > b.Y - b.h / 2 && t.gy - t.r < b.Y + b.h / 2) n++; }); return n; };   /* picked dots and their matches are never hidden under a name */
    for (var i = 0; i < order.length; i++) {
      var q = order[i], s = live.get(q.id), top = q.p >= 1000, b, k, t;
      if (s && s.want) {   /* on screen: it stays put, and folds only when something is about to reach it */
        b = boxNow(q, s, s.side, o); var near = Infinity, ex0 = o.pass ? b.X : b.x, ey0 = o.pass ? b.Y : b.y, bad = ex0 - b.w / 2 < -14 || ex0 + b.w / 2 > o.w + 14 || ey0 - b.h / 2 < -4 || ey0 + b.h / 2 > o.h + 4 || on >= o.cap && !top, moved = tops.length && over(b, q.id) > (s.over || 0); if (moved) bad = true; var bent = q.stay && Math.abs(left(q.gx, q.r, s.m.w, s.side) + s.m.w / 2 - b.X) > q.r;   /* pushed in over its own dot: time to change sides */
        for (k = 0; k < used.length; k++) { if (k >= blocks.length && o.pass && !there(b, used[k], -O.slack)) continue; t = k < blocks.length ? Math.max(0, meet(b, used[k], 2, reach) - 120 / ahead) : meet(b, used[k], -(now - s.born < 1000 ? O.soft : O.slack), reach); if (t < near) near = t; }
        if ((near < Infinity || moved || bent || bad && on < o.cap) && !(q.sides && q.sides.length < 2) && o.now - s.sat > 350) {   /* in the way of another name: glide to a free side of the dot instead of leaving */
          var to = null, few = 1e9, all = q.sides || [0, 1, 2, 3], e; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
          for (var y = 0; y < all.length; y++) {
            if (all[y] === s.side) continue; e = boxNow(q, s, all[y], o); if (e.X - e.w / 2 < 2 || e.X + e.w / 2 > o.w - 2 || e.Y - e.h / 2 < 0 || e.Y + e.h / 2 > o.h) continue;
            for (k = 0; k < used.length; k++) if (o.pass && k >= blocks.length ? there(e, used[k], -O.slack) : meet(e, used[k], k < blocks.length ? 0 : -O.slack, reach) < Infinity) break; if (k < used.length || tops.length && over(e, q.id) > (s.over || 0)) continue;
            var c = under(e, dots, q.id, few); if (c < few) { few = c; to = e; to.side = all[y]; }
          }
          if (to && (q.stay || few <= (q.p >= 500 ? 4 : 2))) { var h = boxOf(q, s.m, to.side, o.w); s.ox = to.x - h.x; s.oy = to.y - h.y; s.side = to.side; s.sat = o.now; s.sms = Math.max(O.slide, Math.min(ahead, 600)); tally.slid++; used.push(to); on++; continue; }
        }
        if (bad || near * ahead < s.a * s.m.time / O.fold + O.early) { s.want = 0; s.rest = moved || q.stay ? 0 : now + O.rest; s.rate = bad ? O.fold : Math.max(O.fold, Math.min(O.fold * O.rush, s.a * s.m.time / Math.max(50, near * ahead))); tally.gone++; continue; }
        used.push(b); on++; continue;
      }
      if (s || on >= o.cap && !top || made.length >= (jump ? 99 : o.few || O.few) && !top || (q.speed > 90 || o.land && Math.abs(q.gx - q.x) + Math.abs(q.gy - q.y) > o.land) && !top) { if (on >= o.cap && q.p < 500) { if (!live.size) break; } continue; }
      var known = sizes.size, m = measure(q, o); if (sizes.size > known && !--fresh) break;
      var pick = null, sides = q.sides || [0, 1, 2, 3], least = q.p >= 500 ? 1e9 : q.busy || 1; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
      for (var z = 0; z < sides.length; z++) {
        b = boxOf(q, m, sides[z], o.w); var far = reach * O.far, ex = far > 1 ? b.x + (b.X - b.x) * far : b.X, ey = far > 1 ? b.y + (b.Y - b.y) * far : b.Y; if (ex - b.w / 2 < 4 || ex + b.w / 2 > o.w - 4 || ey - b.h / 2 < 0 || ey + b.h / 2 > o.h || b.x - b.w / 2 < -14 || b.x + b.w / 2 > o.w + 14) continue;
        for (k = 0; k < used.length; k++) if (meet(b, used[k], k < blocks.length ? 0 : q.sides ? 2 : O.gap, reach * O.far) < Infinity) break; if (k < used.length) continue;
        var hid = tops.length ? over(b, q.id) : 0, n = under(b, dots, q.id, least) + 20 * hid; if (n < least) { least = n; pick = b; b.side = sides[z]; b.over = hid; if (!n) break; }
      }
      if (!pick) continue; used.push(pick); on++; made.push([q, m, pick]);
    }
    /* written in reading order, one after another, each once the names it replaces are gone */
    made.sort(function (a, b) { return Math.round((a[2].Y - b[2].Y) / 30) || a[2].X - b[2].X; });
    made.forEach(function (a, j) {
      var wait = 0; live.forEach(function (s) { if (!s.want && s.a) { var g = s.a * s.m.time / (s.rate || O.fold), q = s.q; if (g > wait && meet(boxOf(q, s.m, s.side, o.w), a[2], 0, reach) < Infinity) wait = g; } });
      live.set(a[0].id, { a: 0, want: 1, born: now, at: now + Math.max(wait, j * O.pace), side: a[2].side, q: a[0], m: a[1], rest: 0, over: a[2].over, dim: 1, ox: 0, oy: 0, sat: -1e9, sms: 0, px: 0, py: 0, cv: null }); tally.born++;
    });
    tally.shown = on;
  }
  return { draw: draw, wide: function (q, o) { return measure(q, o).w; }, clear: function () { live.clear(); pace.clear(); were.clear(); }, tally: tally, shown: function () { return Array.from(live).filter(function (x) { return x[1].want; }).map(function (x) { return x[0]; }); } };
}
