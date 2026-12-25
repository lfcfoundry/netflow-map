/* Copyright (c) 2026 LFC Foundry. MIT License. The soft painter (src/app/37-softpaint.js) must lay down as much ink as the shape is large, in the right place, and stay inside the picture. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let bad = 0; const t = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { bad++; console.log('FAIL ' + n + ': ' + e.message); } }, near = (a, b, d, m) => { if (!(Math.abs(a - b) <= d)) throw new Error(m + ': ' + a + ', wanted ' + b); };
const inks = { '#fff': [255, 255, 255], '#000': [0, 0, 0] };
const mixer = { canvas: {}, clearRect() {}, fillRect() {}, getImageData() { return { data: [...inks[mixer.fillStyle], 255] }; } };
const box = { document: { createElement: () => ({ getContext: () => mixer }) }, navigator: { userAgent: 'Chrome' }, Math, Map, Int32Array, Infinity, NaN };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/app/37-softpaint.js'), 'utf8') + ';this.SoftPen=SoftPen;this.SOFT=SOFT', box);
const N = 100, sheet = (scale) => { let out = null; return { canvas: { width: N, height: N }, getTransform: () => ({ a: scale || 1 }), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData(i) { out = i.data; }, get out() { return out; } }; };
const soft = box.SoftPen(), draw = (f, scale) => { const c = sheet(scale), p = soft.begin(c, '#fff'); p.globalAlpha = 1; p.lineCap = 'butt'; p.fillStyle = p.strokeStyle = '#000'; p.lineWidth = 1; p.setLineDash([]); f(p); soft.end(); let ink = 0, x = 0, y = 0; for (let i = 0; i < N * N; i++) { const v = 1 - c.out[i * 4] / 255; ink += v; x += v * (i % N + .5); y += v * (((i / N) | 0) + .5); } return { ink, x: x / ink, y: y / ink }; };
t('only WebKit on Linux gets it', () => { if (box.SOFT !== null) throw new Error('on in Chrome'); });
t('a dot', () => { const r = draw((p) => { p.beginPath(); p.arc(40.3, 60.7, 6, 0, 7); p.fill(); }); near(r.ink, Math.PI * 36, 2.5, 'ink'); near(r.x, 40.3, .1, 'x'); near(r.y, 60.7, .1, 'y'); });
t('a ring', () => { const r = draw((p) => { p.lineWidth = 2; p.beginPath(); p.arc(50, 50, 12, 0, 7); p.stroke(); }); near(r.ink, 2 * Math.PI * 12 * 2, 6, 'ink'); });
t('lines in every direction', () => { for (const [x, y] of [[80, 20], [20, 83], [80, 50], [50, 80], [15, 30]]) { const r = draw((p) => { p.lineWidth = 3; p.beginPath(); p.moveTo(50.5, 50.5); p.lineTo(x, y); p.stroke(); }), l = Math.hypot(x - 50.5, y - 50.5); near(r.ink, l * 3, l * .2 + 3, 'ink to ' + x + ',' + y); near(r.x, (50.5 + x) / 2, .6, 'x'); near(r.y, (50.5 + y) / 2, .6, 'y'); } });
t('a flat shape, on a screen with two dots to a point', () => { const r = draw((p) => { p.beginPath(); p.moveTo(10, 10); p.lineTo(40, 10); p.lineTo(40, 30); p.lineTo(10, 30); p.fill(); }, 2); near(r.ink, 60 * 40, 12, 'ink'); });
t('shapes past the edges stay inside the picture', () => { for (const f of [(p) => { p.arc(-2, 50, 8, 0, 7); p.fill(); }, (p) => { p.moveTo(-40, -40); p.lineTo(160, 170); p.stroke(); }, (p) => { p.moveTo(-50, -50); p.lineTo(150, -50); p.lineTo(150, 150); p.lineTo(-50, 150); p.fill(); }]) { const r = draw((p) => { p.beginPath(); f(p); }); if (!(r.ink > 0 && r.ink <= N * N + 1)) throw new Error('ink ' + r.ink); } });
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
