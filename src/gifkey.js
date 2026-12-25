/*!
 * Netflow Map: the key and the caption drawn on a picture (shared by the page and the drawing workers; needs NFMScene and NFMLook). Copyright (c) 2026 LFC Foundry. MIT License.
 */
var NFMGifKey = (function () {
  'use strict';
/* The picture was shrunk to fit a target file size: the key is one or two lines of larger words along the bottom (or top) edge, so it stays readable
 * without a box over the map. The groups that do not fit become "+ N"; a color ramp keeps its two ends. */
function drawStrip(ctx, sc, W, H, o, fontName) {
  var fs = Math.max(11, Math.min(16, Math.round(W / 30))), rowH = Math.round(fs * 1.45), pad = Math.round(fs * 0.4), font = NFMLook.fontStack(fontName);
  var items = [], ramp = null, hidden = 0;
  sc.legend.forEach(function (l) {
    if (l.k === 'swatch') items.push(l);
    else if (l.k === 'ramp') ramp = l;
    else if (l.k === 'text' && /^\+ \d+ more/.test(l.t || '')) hidden += parseInt(l.t.slice(2), 10) || 0;
  });
  if (!items.length && !ramp) return 0;
  ctx.save(); ctx.textBaseline = 'middle'; ctx.font = fs + 'px ' + font;
  var rows = [[]], x = pad, put = [];
  items.forEach(function (l) {
    var t = String(l.t || ''); if (t.length > 14) t = t.slice(0, 13) + '…';
    var w = fs * 1.25 + ctx.measureText(t).width + fs * 0.8;
    if (x + w > W - pad - fs * 2 && rows[rows.length - 1].length) { if (rows.length === 2) { hidden++; return; } rows.push([]); x = pad; }
    rows[rows.length - 1].push({ l: l, t: t, x: x }); x += w;
  });
  if (hidden) rows[rows.length - 1].push({ t: '+ ' + hidden, x: x });
  if (ramp && !items.length) rows = [[]];
  var tall = rows.length * rowH + pad, top = (o.pos || 'bl').charAt(0) === 't', y0 = top ? 0 : H - tall;
  ctx.fillStyle = NFMScene.css(NFMScene.alpha(sc.theme.box, 0.9)); ctx.fillRect(0, y0, W, tall);
  var fg = NFMScene.css(sc.theme.fg), sw = fs * 0.9;
  rows.forEach(function (r, i) {
    var y = y0 + pad / 2 + rowH * (i + 0.5);
    r.forEach(function (q) {
      if (q.l) { ctx.fillStyle = NFMScene.css(q.l.c); ctx.fillRect(q.x, y - sw / 2, sw, sw); }
      ctx.fillStyle = fg; ctx.fillText(q.t, q.x + (q.l ? fs * 1.25 : 0), y);
    });
  });
  if (ramp && !items.length) {
    var y = y0 + pad / 2 + rowH / 2, lo = String(ramp.lo || ''), hi = String(ramp.hi || ''), a = pad + ctx.measureText(lo + ' ').width, b = W - pad - ctx.measureText(' ' + hi).width;
    var g = ctx.createLinearGradient(a, 0, b, 0); for (var q = 0; q <= 4; q++) g.addColorStop(q / 4, NFMScene.css(ramp.ramp ? NFMScene.rampAt(ramp.ramp, q / 4) : NFMScene.mix(ramp.a, ramp.b, q / 4)));
    ctx.fillStyle = fg; ctx.fillText(lo, pad, y); ctx.fillText(hi, b + fs * 0.3, y); ctx.fillStyle = g; ctx.fillRect(a, y - fs * 0.35, b - a, fs * 0.7);
  }
  ctx.restore(); return top ? tall : 0;   /* how much of the top edge is taken */
}
function drawKey(ctx, sc, W, H, o, fontName) {
  if (!sc.legend || !sc.legend.length) return;
  o = o || {};
  if (o.readable) return drawStrip(ctx, sc, W, H, o, fontName);
  var fs = Math.max(11, Math.round(W / 90)), pad = fs * 0.8, rowH = fs * 1.55, font = NFMLook.fontStack(fontName), fg = NFMScene.css(sc.theme.fg), muted = NFMScene.css(NFMScene.alpha(sc.theme.fg, 0.72));
  /* A key for a big map would run the height of the picture. The first six groups stay (swatches, larger), the rest become one "+ N more" line, and the size, line width and marker lines go in a smaller block below, so the key stays short and tidy. */
  var cats = [], info = [], more = 0, MAXC = o.full ? 99 : 6;
  sc.legend.forEach(function (l) {
    if (l.k === 'swatch') cats.push(l);
    else if (l.k === 'text' && /^\+ \d+ more/.test(l.t || '')) more += parseInt(l.t.slice(2), 10) || 0;
    else if (l.k === 'mark' || l.k === 'ramp' || l.k === 'size' || l.k === 'width' || l.k === 'text') info.push(l);
  });
  if (cats.length > MAXC + (o.full ? 0 : 2)) { more += cats.length - MAXC; cats = cats.slice(0, MAXC); }
  var maxPx = fs * 15, cut = function (t) { t = String(t || ''); if (ctx.measureText(t).width <= maxPx) return t; while (t.length > 1 && ctx.measureText(t + '…').width > maxPx) t = t.slice(0, -1); return t + '…'; };
  ctx.save(); ctx.textBaseline = 'middle'; ctx.font = fs + 'px ' + font;
  var infoText = function (l) { return String(l.t || '') + (l.k === 'ramp' ? ' ' + (l.lo || '') + ' to ' + (l.hi || '') : l.lo ? ' (' + l.lo + ' to ' + l.hi + ')' : ''); };
  var rows = [], wMax = 0, w;
  if (sc.legendTitle) { ctx.font = 'bold ' + fs + 'px ' + font; w = ctx.measureText(sc.legendTitle).width; wMax = Math.max(wMax, w); ctx.font = fs + 'px ' + font; }
  cats.forEach(function (l) { var t = cut(l.t); rows.push({ l: l, t: t, cat: true }); wMax = Math.max(wMax, fs * 1.6 + ctx.measureText(t).width); });
  if (more) { var mt = '+ ' + more + ' more'; rows.push({ t: mt, more: true }); wMax = Math.max(wMax, fs * 1.6 + ctx.measureText(mt).width); }
  var infoFs = Math.round(fs * 0.92 * 10) / 10; ctx.font = infoFs + 'px ' + font;
  info.forEach(function (l) { var t = cut(infoText(l)); rows.push({ l: l, t: t, info: true }); wMax = Math.max(wMax, (l.k === 'ramp' ? infoFs * 5.5 : l.k === 'mark' ? fs * 1.6 : 0) + ctx.measureText(t).width); });
  var boxW = Math.ceil(wMax + pad * 2), nInfo = info.length, sep = nInfo && rows.length > nInfo ? pad * 0.5 : 0;
  var boxH = Math.ceil((rows.length + (sc.legendTitle ? 1 : 0)) * rowH + pad * 2 + sep);
  var pos = o.pos || 'bl', x0 = pos.charAt(1) === 'r' ? W - boxW - pad : pad, y0 = pos.charAt(0) === 't' ? pad : H - boxH - pad;
  ctx.fillStyle = NFMScene.css(NFMScene.alpha(sc.theme.box, 0.94)); ctx.strokeStyle = NFMScene.css(NFMScene.alpha(sc.theme.boxLine, 0.8)); ctx.lineWidth = 1;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x0, y0, boxW, boxH, 10); else ctx.rect(x0, y0, boxW, boxH); ctx.fill(); ctx.stroke();
  var y = y0 + pad + rowH / 2, x = x0 + pad, sw = fs * 1.05, drewSep = false;
  if (sc.legendTitle) { ctx.fillStyle = fg; ctx.font = 'bold ' + fs + 'px ' + font; ctx.fillText(sc.legendTitle, x, y); y += rowH; }
  rows.forEach(function (r) {
    var l = r.l;
    if (r.info && !drewSep && sep) { drewSep = true; ctx.strokeStyle = NFMScene.css(NFMScene.alpha(sc.theme.boxLine, 0.8)); ctx.beginPath(); ctx.moveTo(x, y - rowH / 2 + sep / 2 - 1); ctx.lineTo(x0 + boxW - pad, y - rowH / 2 + sep / 2 - 1); ctx.stroke(); y += sep; }
    if (r.cat) { ctx.fillStyle = NFMScene.css(l.c); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y - sw / 2, sw, sw, 3); else ctx.rect(x, y - sw / 2, sw, sw); ctx.fill(); ctx.fillStyle = fg; ctx.font = fs + 'px ' + font; ctx.fillText(r.t, x + fs * 1.6, y); }
    else if (r.more) { ctx.fillStyle = muted; ctx.font = fs + 'px ' + font; ctx.fillText(r.t, x + fs * 1.6, y); }
    else if (l.k === 'mark') { ctx.fillStyle = NFMScene.css(l.c); ctx.beginPath(); ctx.arc(x + sw / 2, y, sw * 0.42, 0, 7); ctx.fill(); ctx.fillStyle = muted; ctx.font = infoFs + 'px ' + font; ctx.fillText(r.t, x + fs * 1.6, y); }
    else if (l.k === 'ramp') { var g = ctx.createLinearGradient(x, 0, x + infoFs * 5, 0); for (var q = 0; q <= 4; q++) g.addColorStop(q / 4, NFMScene.css(l.ramp ? NFMScene.rampAt(l.ramp, q / 4) : NFMScene.mix(l.a, l.b, q / 4))); ctx.fillStyle = g; ctx.fillRect(x, y - infoFs * 0.35, infoFs * 5, infoFs * 0.7); ctx.fillStyle = muted; ctx.font = infoFs + 'px ' + font; ctx.fillText(r.t, x + infoFs * 5.5, y); }
    else { ctx.fillStyle = muted; ctx.font = infoFs + 'px ' + font; ctx.fillText(r.t, x, y); }
    y += rowH;
  });
  ctx.restore();
}
function drawCaption(ctx, sc, text, W, H, fontName, readable, down) {
  if (!text) return;
  var fs = readable ? Math.max(13, Math.round(H / 10)) : Math.max(14, Math.round(H / 16)), pad;
  ctx.save(); ctx.font = '700 ' + fs + 'px ' + NFMLook.fontStack(fontName); ctx.textBaseline = 'middle';
  /* a long title in a small picture: smaller until it fits across */
  while (readable && fs > 9 && ctx.measureText(text).width + fs * 2.3 > W) ctx.font = '700 ' + (--fs) + 'px ' + NFMLook.fontStack(fontName);
  pad = fs * 0.55;
  var tw = ctx.measureText(text).width, x = fs * 0.6, y = down ? H - fs * 1.6 - pad * 1.4 : fs * 0.6;   /* a key along the top edge leaves the bottom free */
  ctx.fillStyle = NFMScene.css(NFMScene.alpha(sc.theme.box, 0.92)); ctx.strokeStyle = NFMScene.css(NFMScene.alpha(sc.theme.boxLine, 0.8));
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, tw + pad * 2, fs + pad * 1.4, fs * 0.4); else ctx.rect(x, y, tw + pad * 2, fs + pad * 1.4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = NFMScene.css(sc.theme.fg); ctx.fillText(text, x + pad, y + (fs + pad * 1.4) / 2); ctx.restore();
}
  return { drawKey: drawKey, drawCaption: drawCaption };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NFMGifKey;
