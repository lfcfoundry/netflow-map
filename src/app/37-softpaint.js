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
      for (var q = 0; q < pts.length - 3; q += 2) { if (pts[q] !== pts[q] || pts[q + 2] !== pts[q + 2]) continue; if (!dash) { line(pts[q], pts[q + 1], pts[q + 2], pts[q + 3], w, c, a); if (pen.lineCap === 'round') { if (q < 2 || pts[q - 2] !== pts[q - 2]) cap(pts[q], pts[q + 1], pts[q + 2], pts[q + 3], w / 2, c, a); if (q + 4 >= pts.length || pts[q + 4] !== pts[q + 4]) cap(pts[q + 2], pts[q + 3], pts[q], pts[q + 1], w / 2, c, a); } continue; } var dx = pts[q + 2] - pts[q], dy = pts[q + 3] - pts[q + 1], l = Math.hypot(dx, dy); for (var d = 0; d < l; d += 2 * dash) { var e = Math.min(l, d + dash); line(pts[q] + dx * d / l, pts[q + 1] + dy * d / l, pts[q] + dx * e / l, pts[q + 1] + dy * e / l, w, c, a); } }
    }
  };
  return {
    begin: function (c, ground) { on = c; var w = c.canvas.width, h = c.canvas.height; S = c.getTransform().a; if (!img || W !== w || H !== h) { W = w; H = h; img = c.createImageData(w, h); px = img.data; u32 = new Int32Array(px.buffer); } var b = rgb(ground); u32.fill((255 << 24 | b[2] << 16 | b[1] << 8 | b[0]) | 0); pen.lineWidth = 1; pen.globalAlpha = 1; dash = 0; return pen; },
    end: function () { on.putImageData(img, 0, 0); return on; }
  };
}
/* Only for browsers that paint a canvas that way: WebKit on Linux. */
var SOFT = /AppleWebKit/.test(navigator.userAgent) && /Linux/.test(navigator.userAgent) && !/Chrom|Android/.test(navigator.userAgent) ? SoftPen() : null;
/**
 * Chip painter: the same calls, for Firefox on a computer. There a canvas is drawn with the graphics card, but every small outline is traced and sent to the card anew, so a thousand moving dots make it skip pictures (the script's own time stays at 1 to 5 ms, so timing the script does not show it).
 * Here all dots, rings, lines and flat shapes of a picture go to the card in one list and one call, onto a layer behind the canvas. The canvas itself stays clear and carries the words.
 */
function ChipPen() {
  var lay = document.createElement('canvas'), gl = null, F = new Float32Array(4096 * 9), U = new Uint32Array(F.buffer), n = 0, S = 1, W = 0, H = 0, on = null, pts = [], arc = null, dash = 0, inks = new Map(), mix = null, buf, at, size = 0, lost = false;
  try { gl = lay.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  /* one square for each piece: from a to b, half as wide as g.x, a hollow of g.y in it, round (1) or flat (0) at each end */
  var VS = '#version 300 es\nlayout(location=0) in vec4 e;layout(location=1) in vec4 g;layout(location=2) in vec4 k;uniform vec2 z;out vec2 p;flat out vec4 G;flat out float L;flat out vec4 K;void main(){vec2 d=e.zw-e.xy;float l=length(d);vec2 u=l>0.?d/l:vec2(1,0),v=vec2(-u.y,u.x),c=vec2(gl_VertexID&1,gl_VertexID>>1);float r=g.x+g.y*.5+1.;p=vec2(mix(-r,l+r,c.x),mix(-r,r,c.y));vec2 q=(e.xy+u*p.x+v*p.y)/z*2.-1.;gl_Position=vec4(q.x,-q.y,0,1);G=g;L=l;K=k;}';
  var FS = '#version 300 es\nprecision highp float;in vec2 p;flat in vec4 G;flat in float L;flat in vec4 K;out vec4 o;void main(){float a;if(G.y>0.){a=min(min(1.,G.y),G.y*.5+.5-abs(length(p)-G.x));}else{float x=p.x<0.?-p.x:max(0.,p.x-L);bool r=p.x<L*.5?G.z>0.:G.w>0.;if(r)a=min(min(1.,2.*G.x),G.x+.5-length(vec2(x,p.y)));else a=min(min(1.,2.*G.x),G.x+.5-abs(p.y))*clamp(min(p.x,L-p.x)+.5,0.,1.);}a*=K.a;if(a<=0.)discard;o=vec4(K.rgb,a);}';
  var pr, uz; function setup() {
    pr = gl.createProgram(); [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(function (q) { var h = gl.createShader(q[0]); gl.shaderSource(h, q[1]); gl.compileShader(h); gl.attachShader(pr, h); }); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
    uz = gl.getUniformLocation(pr, 'z'); buf = gl.createBuffer(); size = 0; at = gl.createVertexArray(); gl.bindVertexArray(at); gl.bindBuffer(gl.ARRAY_BUFFER, buf); [[4, gl.FLOAT, false, 0], [4, gl.FLOAT, false, 16], [4, gl.UNSIGNED_BYTE, true, 32]].forEach(function (q, k) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, q[0], q[1], q[2], 36, q[3]); gl.vertexAttribDivisor(k, 1); });
    gl.useProgram(pr); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); return true;
  }
  if (!setup()) return null;
  lay.addEventListener('webglcontextlost', function (e) { if (!lost) e.preventDefault(); lost = true; lay.style.display = 'none'; }); lay.addEventListener('webglcontextrestored', function () { W = 0; lost = !setup(); });
  function rgb(s) { var v = inks.get(s); if (v) return v; if (!mix) { mix = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); mix.canvas.width = mix.canvas.height = 1; } mix.clearRect(0, 0, 1, 1); mix.fillStyle = s; mix.fillRect(0, 0, 1, 1); v = mix.getImageData(0, 0, 1, 1).data; if (inks.size > 300) inks.clear(); inks.set(s, v); return v; }
  function add(ax, ay, bx, by, half, hollow, r0, r1, c, a) {
    if (a <= 0) return; if ((n + 1) * 9 > F.length) { var g = new Float32Array(F.length * 2); g.set(F); F = g; U = new Uint32Array(F.buffer); } var q = n++ * 9;
    F[q] = ax; F[q + 1] = ay; F[q + 2] = bx; F[q + 3] = by; F[q + 4] = half; F[q + 5] = hollow; F[q + 6] = r0; F[q + 7] = r1; U[q + 8] = (Math.round(Math.min(1, a) * 255) << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0;
  }
  /* a flat shape goes as rows one pixel high, in where the edges wind around it */
  function shape(P, c, a) {
    var lo = Infinity, hi = -Infinity, m = P.length, j, q; for (q = 1; q < m; q += 2) { lo = Math.min(lo, P[q]); hi = Math.max(hi, P[q]); }
    for (j = Math.max(0, Math.floor(lo)); j < Math.min(H, Math.ceil(hi)); j++) {
      var y0 = Math.max(j, lo), y1 = Math.min(j + 1, hi), y = (y0 + y1) / 2, X = [], turn = 0; if (y1 <= y0) continue;
      for (q = 0; q < m; q += 2) { var r = (q + 2) % m, u = P[q + 1], v = P[r + 1]; if ((u <= y) !== (v <= y)) X.push([P[q] + (y - u) / (v - u) * (P[r] - P[q]), v > u ? 1 : -1]); }
      X.sort(function (s, t) { return s[0] - t[0]; }); for (q = 0; q < X.length - 1; q++) { turn += X[q][1]; if (turn && X[q + 1][0] > X[q][0]) add(X[q][0], j + .5, X[q + 1][0], j + .5, .5, 0, 0, 0, c, a * (y1 - y0)); }
    }
  }
  var pen = {
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt',
    beginPath: function () { pts.length = 0; arc = null; }, moveTo: function (x, y) { pts.push(NaN, 0, x * S, y * S); }, lineTo: function (x, y) { pts.push(x * S, y * S); }, arc: function (x, y, r) { arc = [x * S, y * S, r * S]; }, setLineDash: function (d) { dash = d.length ? d[0] * S : 0; },
    fillRect: function (x, y, w, h) { add(x * S, (y + h / 2) * S, (x + w) * S, (y + h / 2) * S, h * S / 2, 0, 0, 0, rgb(pen.fillStyle), pen.globalAlpha); },
    fill: function () { var c = rgb(pen.fillStyle); if (arc) add(arc[0], arc[1], arc[0], arc[1], arc[2], 0, 1, 1, c, pen.globalAlpha); else if (pts.length > 5) shape(pts[0] !== pts[0] ? pts.slice(2) : pts, c, pen.globalAlpha); },
    stroke: function () {
      var c = rgb(pen.strokeStyle), w = pen.lineWidth * S, a = pen.globalAlpha, cap = pen.lineCap === 'round' ? 1 : 0, q; if (arc) { add(arc[0], arc[1], arc[0], arc[1], arc[2], w, 1, 1, c, a); return; }
      for (q = 0; q < pts.length - 3; q += 2) {
        var ax = pts[q], ay = pts[q + 1], bx = pts[q + 2], by = pts[q + 3]; if (ax !== ax || bx !== bx) continue;
        if (!dash) { add(ax, ay, bx, by, w / 2, 0, cap && (q < 2 || pts[q - 2] !== pts[q - 2]) ? 1 : 0, cap && (q + 4 >= pts.length || pts[q + 4] !== pts[q + 4]) ? 1 : 0, c, a); continue; }
        var l = Math.hypot(bx - ax, by - ay); for (var d = 0; d < l; d += 2 * dash) { var e = Math.min(l, d + dash); add(ax + (bx - ax) * d / l, ay + (by - ay) * d / l, ax + (bx - ax) * e / l, ay + (by - ay) * e / l, w / 2, 0, 0, 0, c, a); }
      }
    }
  };
  return {
    ok: function () { return !lost; }, drop: function () { lay.remove(); var x = gl.getExtension('WEBGL_lose_context'); lost = true; if (x) x.loseContext(); },
    begin: function (c, ground) {
      on = c; var cv = c.canvas; S = c.getTransform().a; n = 0; if (cv.previousSibling !== lay && cv.parentNode) { lay.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'; lay.setAttribute('aria-hidden', 'true'); cv.style.position = 'relative'; cv.parentNode.insertBefore(lay, cv); }
      if (W !== cv.width || H !== cv.height) { W = lay.width = cv.width; H = lay.height = cv.height; lay.style.width = cv.style.width; lay.style.height = cv.style.height; gl.viewport(0, 0, W, H); gl.uniform2f(uz, W, H); }
      if (lay.style.display) lay.style.display = ''; var b = rgb(ground); gl.clearColor(b[0] / 255, b[1] / 255, b[2] / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); pen.lineWidth = 1; pen.globalAlpha = 1; pen.lineCap = 'butt'; dash = 0; return pen;
    },
    end: function () { if (n) { if (size < F.length) { size = F.length; gl.bufferData(gl.ARRAY_BUFFER, F, gl.STREAM_DRAW); } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, F.subarray(0, n * 9)); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); } return on; }
  };
}
/* Which browsers need which. */
var FIRE = /Gecko\/\d/.test(navigator.userAgent) && !/Android|Mobile/.test(navigator.userAgent), CHIP = FIRE ? undefined : null;
/* The painter for the moving pictures of this browser, or null for its own canvas. The chip painter is made when it is first needed.
 * now: the time of this frame; work: what the page needed for the last one, in ms. Where the card is slow to show a layer (or is only pretended by the processor), pictures are skipped although the page has little to do: when that happens to 12 of 40 frames in a row, the chip painter is put away until the page is opened again. */
var gaps = [], paintAt = 0;
function painter(now, work) {
  if (SOFT) return SOFT; if (CHIP === undefined) CHIP = ChipPen(); if (!CHIP || !CHIP.ok()) return null; var g = now - paintAt; paintAt = now; if (!(g > 0)) return CHIP; if (g > 250) { gaps.length = 0; return CHIP; }
  if (work < 9) gaps.push(g); if (gaps.length > 40) gaps.shift(); if (gaps.length === 40 && skips(gaps) >= 12) { CHIP.drop(); CHIP = null; } return CHIP;
}
/* how many of these gaps are longer than one and a half beats of the screen */
function skips(list) { var beat = Math.max(4, list.slice().sort(function (a, b) { return a - b; })[list.length >> 3]), n = 0; list.forEach(function (g) { if (g > beat * 1.5) n++; }); return n; }
function penName() { return SOFT ? 'one finished picture' : CHIP && CHIP.ok() ? 'graphics chip, in one batch' : PLAIN2D ? 'page, without the graphics chip' : 'canvas'; }
/* Without the chip painter, Firefox is asked for a canvas that is drawn without the graphics card: slower for the page, but even. */
var PLAIN2D = FIRE ? { willReadFrequently: true } : undefined;
function pen2(cv) { return cv.getContext('2d', PLAIN2D); }
