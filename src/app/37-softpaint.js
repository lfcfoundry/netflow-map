/*!
 * Soft painter: paints dots, rings, lines and flat shapes straight into a canvas's own pixels. Copyright (c) 2026 LFC Foundry. MIT License.
 * WebKitGTK keeps every small shape in a list and paints the list after the script is done: 1,250 dots and 750 lines cost it more than a whole frame. One finished picture costs it one copy.
 * It answers to the few canvas calls the Alike pictures use, so the drawing code is the same for every browser: begin() gives the pen, end() puts the picture on the canvas. Words come after that, on the canvas itself.
 */
function SoftPen() {
  var W = 0, H = 0, S = 1, img = null, px = null, u32 = null, inks = new Map(), pts = [], arc = null, on = null, dash = 0, mix = null;
  function rgb(s) { var v = inks.get(s); if (v) return v; if (!mix) { mix = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); mix.canvas.width = mix.canvas.height = 1; } mix.clearRect(0, 0, 1, 1); mix.fillStyle = s; mix.fillRect(0, 0, 1, 1); v = Array.from(mix.getImageData(0, 0, 1, 1).data); if (inks.size > 300) inks.clear(); inks.set(s, v); return v; }
  function put(p, c, k) { px[p] += (c[0] - px[p]) * k + .5; px[p + 1] += (c[1] - px[p + 1]) * k + .5; px[p + 2] += (c[2] - px[p + 2]) * k + .5; }   /* the pixels round down, so half a step is added */
  function disc(x, y, r, c, a) {
    var x0 = Math.max(0, Math.floor(x - r - .5)), x1 = Math.min(W - 1, Math.ceil(x + r + .5)), y0 = Math.max(0, Math.floor(y - r - .5)), y1 = Math.min(H - 1, Math.ceil(y + r + .5)), o = (r + .5) * (r + .5), n = r > .5 ? (r - .5) * (r - .5) : 0, i, j;
    for (j = y0; j <= y1; j++) { var dy = j + .5 - y, p = (j * W + x0) * 4; for (i = x0; i <= x1; i++, p += 4) { var dx = i + .5 - x, d = dx * dx + dy * dy; if (d < o) put(p, c, d <= n ? a : a * (r + .5 - Math.sqrt(d))); } }
  }
  function ring(x, y, r, w, c, a) {
    var far = r + w / 2 + .5, x0 = Math.max(0, Math.floor(x - far)), x1 = Math.min(W - 1, Math.ceil(x + far)), y0 = Math.max(0, Math.floor(y - far)), y1 = Math.min(H - 1, Math.ceil(y + far)), o = far * far, n = Math.max(0, r - w / 2 - .5), i, j; n *= n;
    for (j = y0; j <= y1; j++) { var dy = j + .5 - y, p = (j * W + x0) * 4; for (i = x0; i <= x1; i++, p += 4) { var dx = i + .5 - x, d = dx * dx + dy * dy; if (d < o && d >= n) { var k = Math.min(1, w, w / 2 + .5 - Math.abs(Math.sqrt(d) - r)); if (k > 0) put(p, c, k * a); } } }
  }
  function line(ax, ay, bx, by, w, c, a) {
    var dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy), t; if (l < .01) return; var steep = Math.abs(dy) > Math.abs(dx); if (steep) { t = ax; ax = ay; ay = t; t = bx; bx = by; by = t; } if (ax > bx) { t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; }
    dx = bx - ax; var g = (by - ay) / dx, f = dx / l, half = w / 2 + .5, reach = half / f, U = steep ? H : W, V = steep ? W : H, i0 = Math.max(0, Math.floor(ax)), i1 = Math.min(U - 1, Math.ceil(bx) - 1), su = steep ? W * 4 : 4, sv = steep ? 4 : W * 4, most = Math.min(1, w), i, j;
    for (i = i0; i <= i1; i++) { var m = ay + (i + .5 - ax) * g, end = Math.min(1, i + 1 - ax, bx - i) * a, j0 = Math.max(0, Math.floor(m - reach)), j1 = Math.min(V - 1, Math.ceil(m + reach) - 1), p = i * su + j0 * sv; for (j = j0; j <= j1; j++, p += sv) { var k = half - Math.abs(j + .5 - m) * f; if (k > 0) put(p, c, (k > most ? most : k) * end); } }
  }
  /* the round end at (x, y) of a line that comes from the side of (fx, fy): only the half past the end */
  function cap(x, y, fx, fy, r, c, a) { var l = Math.hypot(x - fx, y - fy) || 1, ux = (x - fx) / l, uy = (y - fy) / l, i, j; for (j = Math.max(0, Math.floor(y - r - .5)); j <= Math.min(H - 1, Math.ceil(y + r + .5)); j++) for (i = Math.max(0, Math.floor(x - r - .5)); i <= Math.min(W - 1, Math.ceil(x + r + .5)); i++) { var dx = i + .5 - x, dy = j + .5 - y, past = Math.min(1, dx * ux + dy * uy + .5), k = Math.min(1, r + .5 - Math.sqrt(dx * dx + dy * dy)); if (past > 0 && k > 0) put((j * W + i) * 4, c, k * past * a); } }
  /* a run of cells: a color met before is not worked out again */
  function run(U, u, end, c, k) { var was = 0, now = 0; for (; u < end; u++) { var v = U[u] | 0; if (v !== was) { put(u * 4, c, k); was = v; now = U[u] | 0; } else U[u] = now; } }
  /* a flat shape, row by row: in where the edges wind around it, with soft left and right ends */
  function shape(P, c, a) {
    var lo = Infinity, hi = -Infinity, j, q, n = P.length; for (q = 1; q < n; q += 2) { lo = Math.min(lo, P[q]); hi = Math.max(hi, P[q]); }
    for (j = Math.max(0, Math.floor(lo)); j < Math.min(H, Math.ceil(hi)); j++) {
      var y = j + .5, X = [], thick = Math.max(0, Math.min(j + 1, hi) - Math.max(j, lo)); if (y < lo) y = Math.min(lo + 1e-6, hi); else if (y >= hi) y = Math.max(lo, hi - 1e-6);
      for (q = 0; q < n; q += 2) { var r = (q + 2) % n, y0 = P[q + 1], y1 = P[r + 1]; if ((y0 <= y) !== (y1 <= y)) X.push([P[q] + (y - y0) / (y1 - y0) * (P[r] - P[q]), y1 > y0 ? 1 : -1]); }
      X.sort(function (s, t) { return s[0] - t[0]; }); var turn = 0;
      for (q = 0; q < X.length - 1; q++) { turn += X[q][1]; if (!turn) continue; var x0 = Math.max(0, X[q][0]), x1 = Math.min(W, X[q + 1][0]); var i0 = Math.ceil(x0), i1 = Math.floor(x1); if (i0 > i1) { put((j * W + i1) * 4, c, a * thick * (x1 - x0)); continue; }
        if (i0 > x0) put((j * W + i0 - 1) * 4, c, a * thick * (i0 - x0)); if (x1 > i1) put((j * W + i1) * 4, c, a * thick * (x1 - i1)); run(u32, j * W + i0 | 0, j * W + i1 | 0, c, a * thick); }
    }
  }
  var pen = {
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt',
    beginPath: function () { pts.length = 0; arc = null; }, moveTo: function (x, y) { pts.push(NaN, 0, x * S, y * S); }, lineTo: function (x, y) { pts.push(x * S, y * S); }, arc: function (x, y, r) { arc = [x * S, y * S, r * S]; }, setLineDash: function (d) { dash = d.length ? d[0] * S : 0; },
    fillRect: function (x, y, w, h) { shape([x * S, y * S, (x + w) * S, y * S, (x + w) * S, (y + h) * S, x * S, (y + h) * S], rgb(pen.fillStyle), pen.globalAlpha); },
    fill: function () { var c = rgb(pen.fillStyle); if (arc) disc(arc[0], arc[1], arc[2], c, pen.globalAlpha); else if (pts.length > 5) shape(pts[0] !== pts[0] ? pts.slice(2) : pts, c, pen.globalAlpha); },
    stroke: function () {
      var c = rgb(pen.strokeStyle), w = pen.lineWidth * S, a = pen.globalAlpha; if (arc) return ring(arc[0], arc[1], arc[2], w, c, a);
      for (var q = 0; q < pts.length - 3; q += 2) { if (pts[q] !== pts[q] || pts[q + 2] !== pts[q + 2]) continue; if (!dash) { line(pts[q], pts[q + 1], pts[q + 2], pts[q + 3], w, c, a); if (pen.lineCap === 'round') { cap(pts[q], pts[q + 1], pts[q + 2], pts[q + 3], w / 2, c, a); cap(pts[q + 2], pts[q + 3], pts[q], pts[q + 1], w / 2, c, a); } continue; } var dx = pts[q + 2] - pts[q], dy = pts[q + 3] - pts[q + 1], l = Math.hypot(dx, dy); for (var d = 0; d < l; d += 2 * dash) { var e = Math.min(l, d + dash); line(pts[q] + dx * d / l, pts[q + 1] + dy * d / l, pts[q] + dx * e / l, pts[q + 1] + dy * e / l, w, c, a); } }
    }
  };
  return {
    begin: function (c, ground) { on = c; var w = c.canvas.width, h = c.canvas.height; S = c.getTransform().a; if (!img || W !== w || H !== h) { W = w; H = h; img = c.createImageData(w, h); px = img.data; u32 = new Int32Array(px.buffer); } var b = rgb(ground); u32.fill((255 << 24 | b[2] << 16 | b[1] << 8 | b[0]) | 0); pen.lineWidth = 1; pen.globalAlpha = 1; dash = 0; return pen; },
    end: function () { on.putImageData(img, 0, 0); return on; }
  };
}
/* Only for browsers that paint a canvas that way: WebKit on Linux. */
var SOFT = /AppleWebKit/.test(navigator.userAgent) && /Linux/.test(navigator.userAgent) && !/Chrom|Android/.test(navigator.userAgent) ? SoftPen() : null;
