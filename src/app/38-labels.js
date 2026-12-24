/*!
 * Netflow Map app, part 5b: names that stay calm. One call per frame places names beside dots, writes them in letter by letter from left to right, and folds them away the same way.
 * A name is fixed to its dot. It keeps its side until a more important name has been in its way for a while, and it folds before it comes back anywhere else, so names never jump. Copyright (c) 2026 LFC Foundry. MIT License.
 */
function NamePlates() {
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', PAD = 4, live = new Map(), pace = new Map(), art = new Map(), last = 0, tickAt = 0, still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null, tally = { born: 0, gone: 0, flips: 0, shown: 0 };
  /* "Strom Thurmond (R-SC)": the name strong, the part in brackets smaller and quieter */
  function split(text) { var m = /^(.*\S) \(([^()]{1,16})\)$/.exec(text); return m && m[1].length > 3 ? [m[1], m[2]] : [text, '']; }
  function picture(q, o) {
    var k = q.text + '|' + q.big + '|' + q.ink + o.fg + o.bg + o.dpr + o.phone, s = art.get(k); if (s) return s; if (art.size > 900) art.clear();
    var two = split(q.text), z = o.phone ? q.big ? 14 : 12 : q.big ? 16 : 13, f1 = (q.big ? '700 ' : '600 ') + z + FACE, f2 = '500 ' + (z - 2) + FACE, cv = document.createElement('canvas'), c = cv.getContext('2d'), cut = [], x = 0, name = two[0].length > 34 ? two[0].slice(0, 33) + '\u2026' : two[0], i;
    c.font = f1; for (i = 1; i <= name.length; i++) cut.push(c.measureText(name.slice(0, i)).width); x = cut.length ? cut[cut.length - 1] : 0; var at = x + z * .35;
    if (two[1]) { c.font = f2; for (i = 1; i <= two[1].length; i++) cut.push(at + c.measureText(two[1].slice(0, i)).width); x = cut[cut.length - 1]; }
    cv.width = Math.ceil((x + 2 * PAD) * o.dpr); cv.height = Math.ceil(z * 1.9 * o.dpr); c = cv.getContext('2d'); c.scale(o.dpr, o.dpr); c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = o.bg; c.lineWidth = 4;
    var y = z * .95, put = function (t, f, X, ink, a) { c.font = f; c.globalAlpha = .92; c.strokeText(t, X, y); c.globalAlpha = a; c.fillStyle = ink; c.fillText(t, X, y); };
    if (two[1]) put(two[1], f2, PAD + at, q.ink || o.fg, q.ink ? 1 : .7); put(name, f1, PAD, o.fg, 1);
    s = { cv: cv, cut: cut, w: x, z: z, h: z * 1.9 }; art.set(k, s); return s;
  }
  function spot(q, s, side) { var r = q.r + 3; return side === 0 ? [q.x + r, q.y] : side === 1 ? [q.x - r - s.w, q.y] : side === 2 ? [q.x - s.w / 2, q.y - r - s.z * .55] : [q.x - s.w / 2, q.y + r + s.z * .55]; }
  function boxOf(p, s) { return [p[0] - 2, p[1] - s.z * .6, p[0] + s.w + 2, p[1] + s.z * .6]; }
  function meet(a, b, m) { return a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m; }
  function soon(q, b, ms) { var x = clip(q.vx * (ms || 480)), y = clip(q.vy * (ms || 480)); return [b[0] + x, b[1] + y, b[2] + x, b[3] + y]; }
  function clip(v) { return v > 140 ? 140 : v < -140 ? -140 : v || 0; }
  function clash(q, b, u, m) { return meet(b, u[0], m) || meet(soon(q, b), u[1], m) || m > 0 && u[2] && meet(soon(q, b, 1100), u[2], m); }
  /** items: [{ id, x, y, r, p (importance), text, ink, big, sides (first choice first), hold (false: fold away now) }]; o: { w, h, dpr, now, phone, fg, bg, cap, dots: [[x, y, r]], keepOff: [boxes] }. Draws, and returns true while a name is still changing. */
  function draw(c, items, o) {
    var dt = Math.min(50, Math.max(0, o.now - last)), jump = o.now - last > 600, by = new Map(), moving = false; last = o.now; items.forEach(function (q) { by.set(q.id, q); var s = live.get(q.id); if (s) q.big = s.q.big; });   /* a name keeps the size it came in with */
    /* how each dot has been moving, smoothed: names are judged by where they will be in half a second as well as by where they are */
    items.forEach(function (q) { var m = pace.get(q.id); if (!m || m.at < o.now - 200) { pace.set(q.id, { x: q.x, y: q.y, vx: 0, vy: 0, at: o.now }); q.vx = q.vy = 0; return; } if (dt) { var e = Math.min(1, dt / 110); m.vx += ((q.x - m.x) / dt - m.vx) * e; m.vy += ((q.y - m.y) / dt - m.vy) * e; } m.x = q.x; m.y = q.y; m.at = o.now; q.vx = m.vx; q.vy = m.vy; });
    live.forEach(function (s, id) { var q = by.get(id); s.q = q || s.q; if (!q || q.hold === false) { if (s.want) tally.gone++; s.want = 0; s.lost = !q; } });
    if (o.now - tickAt >= 160 || jump) {
      var gap = Math.min(200, o.now - tickAt), made = 0, on = 0, used = (o.keepOff || []).map(function (b) { return [b, b, b]; }); tickAt = o.now;
      items.forEach(function (q) { var s = live.get(q.id); q.f = q.p + (s && s.want ? 6 + q.p * .15 : 0); }); var order = items.filter(function (q) { return q.hold !== false; }).sort(function (a, b) { return b.f - a.f; });
      order.forEach(function (q) {
        var s = live.get(q.id), a = picture(q, o), b;
        if (s && s.want) {   /* on screen: it stays put, and gives way only to a more important name that keeps standing in its way */
          b = boxOf(spot(q, a, s.side), a); var bad = b[0] < -14 || b[2] > o.w + 14 || b[1] < -2 || b[3] > o.h + 2 || used.some(function (u) { return o.now - s.born > 1300 ? clash(q, b, u, -1) : meet(b, u[0], -2); }) || on >= o.cap && q.p < 1000;
          s.bad = bad ? s.bad + gap : 0; if (s.bad > 150) { s.want = 0; s.rest = o.now + 1000; tally.gone++; return; } used.push([b, soon(q, b), soon(q, b, 1100)]); on++; return;
        }
        if (s || on >= o.cap && q.p < 1000 || made >= (jump ? 99 : 3) && q.p < 1000) return;   /* still folding, or enough for one moment */
        if (q.speed > 90 && q.p < 1000) return;   /* wait until its dot has settled */
        var pick = -1, sides = q.sides || [0, 1, 2, 3], least = q.p >= 500 ? 1e9 : q.busy || 1; for (var t = 0; t < sides.length; t++) {
          b = boxOf(spot(q, a, sides[t]), a); if (b[0] < 8 || b[2] > o.w - 8 || b[1] < 0 || b[3] > o.h || used.some(function (u) { return clash(q, b, u, 5); })) continue;
          var under = 0; for (var d = 0; d < o.dots.length && under < least; d++) { var e = o.dots[d]; if (e[3] !== q.id && e[0] + e[2] > b[0] && e[0] - e[2] < b[2] && e[1] + e[2] > b[1] && e[1] - e[2] < b[3]) under++; }
          if (under < least) { least = under; pick = sides[t]; if (!under) break; }
        }
        if (pick < 0) return; live.set(q.id, { a: 0, want: 1, born: o.now, side: pick, bad: 0, q: q }); b = boxOf(spot(q, a, pick), a); used.push([b, soon(q, b), soon(q, b, 1100)]); on++; made++; tally.born++;
      });
      tally.shown = on;
    }
    live.forEach(function (s, id) {
      var q = s.q, a = picture(q, o), n = a.cut.length, time = Math.min(720, 160 + 30 * n); if (s.want) s.a = Math.min(1, s.a + dt / time); else s.a = Math.max(0, s.a - 1.7 * dt / time);
      if (s.a !== s.want) moving = true; if (!s.want && !s.a) { if (s.rest > o.now) { moving = true; return; } live.delete(id); return; }
      var p = spot(q, a, s.side), x = Math.max(p[0] < 2 ? Math.min(2, p[0] + 16) : 2, Math.min(p[0], o.w - 2 - a.w > p[0] - 16 ? o.w - 2 - a.w : p[0] - 16)) - PAD, y = p[1] - a.h / 2, k = o.dpr; if (!(q.speed > 1)) { x = Math.round(x * k) / k; y = Math.round(y * k) / k; }
      if (s.a >= 1) { c.globalAlpha = 1; c.drawImage(a.cv, x, y, a.cv.width / k, a.cv.height / k); return; }
      if (still && still.matches) { c.globalAlpha = s.a; c.drawImage(a.cv, x, y, a.cv.width / k, a.cv.height / k); return; }   /* less motion asked for: only fade */
      /* letters come in from the left, each fading up over the time of five letters while it slides the last few pixels into place */
      var head = s.a * (n + 5), full = Math.max(0, Math.floor(head - 5)), from = function (j) { return j <= 0 ? 0 : (PAD + a.cut[Math.min(n, j) - 1]) * k; };
      if (full) { var wide = full >= n ? a.cv.width : from(full); c.globalAlpha = 1; c.drawImage(a.cv, 0, 0, wide, a.cv.height, x, y, wide / k, a.cv.height / k); }
      for (var j = full; j < n && j < head; j++) { var u = Math.min(1, (head - j) / 5), x0 = from(j), x1 = j === n - 1 ? a.cv.width : from(j + 1); if (x1 <= x0) continue; c.globalAlpha = u * u * (3 - 2 * u); c.drawImage(a.cv, x0, 0, x1 - x0, a.cv.height, x + x0 / k - 5 * (1 - u), y, (x1 - x0) / k, a.cv.height / k); }
    });
    c.globalAlpha = 1; return moving || items.some(function (q) { return q.p >= 1000 && q.hold !== false && !live.has(q.id); }) && o.now - tickAt < 160;
  }
  return { draw: draw, wide: function (q, o) { return picture(q, o).w; }, clear: function () { live.clear(); pace.clear(); }, tally: tally, shown: function () { return Array.from(live).filter(function (x) { return x[1].want; }).map(function (x) { return x[0]; }); } };
}
