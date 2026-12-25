/*!
 * Netflow Map app, part 5b: the Charts tab (bars, lines, donuts and more from the table's columns, drawn by vendor/netflow-plot.js, a copy of JS-modules netflow-plot). Copyright (c) 2026 LFC Foundry. MIT License.
 */
var CHT = { r: null, rP: null, scene: null, view: null, key: '' };
var CHART_DEFAULT = { rows: 'nodes', rowsPicked: false, type: 'bar', x: '', y: '', color: '', size: '', agg: 'sum', stack: 'stack', horizontal: false, sort: 'value', show: 'auto', smooth: 0, index: false, bins: 0, cols: [], px: '', py: '', ps: '', pt: '', pi: '', fv: '', ft: '', fw: 0 };
/** The module's chart types, and the two drawn here. */
function chartTypes() { return NetflowPlot.TYPES.concat([['path', 'Drag through time', 'Each dot is an item, placed by two numbers. Drag one along its own path and every dot moves through the years.'], ['pattern', 'Line up the pattern', 'Your numbers in order, winding around a dial. Drag to change how many fit in one turn; when that matches a pattern that repeats, the colors line up.']]); }
function chartSpec() { var c = S.V.chart; if (!c || typeof c !== 'object') c = S.V.chart = Object.assign({}, CHART_DEFAULT); if (c.type === 'pie') c.type = 'donut';   /* pie is no longer offered: older saves open as a donut */ Object.keys(CHART_DEFAULT).forEach(function (k) { if (c[k] === undefined) c[k] = Array.isArray(CHART_DEFAULT[k]) ? [] : CHART_DEFAULT[k]; }); return c; }
/** The columns of items or links with what kind each is (built-in ones first). */
function chartCols(rows) {
  var list = (rows === 'edges' ? S.prof.edges : S.prof.nodes) || [], out = [];
  list.forEach(function (c) { out.push({ key: c.key, name: c.name || c.key, kind: c.kind === 'number' ? 'num' : c.kind === 'date' ? 'date' : c.kind === 'category' ? 'cat' : 'text' }); });
  if (rows === 'edges') { out.unshift({ key: 'to', name: 'To', kind: 'text' }); out.unshift({ key: 'from', name: 'From', kind: 'text' }); }
  else {
    if (!out.some(function (x) { return x.key === 'group'; }) && S.graph.nodes.some(function (n) { return n.group != null && n.group !== ''; })) out.unshift({ key: 'group', name: word('Group'), kind: 'cat' });
    out.unshift({ key: 'id', name: 'Item', kind: 'text' });
  }
  if (rows === 'edges' && !out.some(function (x) { return x.key === 'weight'; })) out.push({ key: 'weight', name: 'Amount', kind: 'num' });
  return out;
}
function chartRows(rows) { return rows === 'edges' ? S.graph.edges : S.graph.nodes; }
/** Sensible columns for a chart type, from what the table has. */
function chartFill(c) {
  if (!c.rowsPicked) {   /* until Rows is picked by hand: the rows that have number columns (a flat table often comes in as links) */
    var numsIn = function (l) { return (l || []).some(function (x) { return x.kind === 'number' || x.kind === 'date'; }); };
    var want = numsIn(S.prof.nodes) || !numsIn(S.prof.edges) ? 'nodes' : 'edges'; if (want !== c.rows) { c.rows = want; c.x = c.y = c.color = c.size = ''; c.cols = []; }
  }
  var cols = chartCols(c.rows), need = NetflowPlot.NEEDS[c.type] || {}, nums = cols.filter(function (x) { return x.kind === 'num'; }), cats = cols.filter(function (x) { return x.kind === 'cat'; }), dates = cols.filter(function (x) { return x.kind === 'date'; }), texts = cols.filter(function (x) { return x.kind === 'text' && x.key !== 'id'; });
  var has = function (k) { return cols.some(function (x) { return x.key === k; }); };
  var pick = function (want, avoid) { var l = want === 'num' ? dates.concat(nums) : want === 'cat' ? cats.concat(texts) : want === 'text' ? texts.concat(cats) : cols; l = l.filter(function (x) { return x.key !== avoid; }); return l.length ? l[0].key : ''; };
  var xAuto = !has(c.x); if (xAuto && need.x) c.x = need.x === 'num' ? (dates[0] || nums[0] || {}).key || '' : pick(need.x.replace('?', ''));
  if (xAuto) {   /* a few types want a better column than the first that fits */
    var avgLen = function (k) { var rs = chartRows(c.rows), n = Math.min(rs.length, 300), t = 0; for (var i = 0; i < n; i++) { var v = chartGet(rs[i], k); t += v == null ? 0 : String(v).length; } return n ? t / n : 0; };
    if (c.type === 'words') { var best = '', bl = 0; texts.concat(cats).forEach(function (x) { var l = avgLen(x.key); if (l > bl) { bl = l; best = x.key; } }); if (best) c.x = best; }
    else if (c.type === 'heat' && dates.length) c.x = dates[0].key;
    else if (c.type === 'qq' && nums.length) c.x = nums[0].key;
  }
  if (need.y && !has(c.y)) c.y = need.y === 'num' || need.y === 'num?' ? ((nums.filter(function (x) { return x.key !== c.x; })[0]) || {}).key || '' : '';
  if (need.color === 'cat' && !has(c.color)) c.color = pick('cat', c.x);
  if (need.cols && (!c.cols || c.cols.length < 2)) c.cols = nums.slice(0, 4).map(function (x) { return x.key; });
  return c;
}
function chartGet(r, k) {
  var a = r.attrs; if (a && Object.prototype.hasOwnProperty.call(a, k)) return a[k];   /* the table's own column first: one called kind or weight must not read the app's field of that name */
  if (k === 'id' || k === 'label' || k === 'group' || k === 'from' || k === 'to' || k === 'weight' || k === 'kind' || k === 'valence') { var v = r[k]; return k === 'label' && v === undefined ? r.id : v; }
  return undefined;
}
/** Suggested chart (netflow-plot 2.9.0 auto): the chart is picked from the shape of the first 3,000 rows, only when asked; a pick is applied with the columns the module chose. */
var SUG = { key: '', res: null };
function suggestRows(which) {
  return chartRows(which).slice(0, 3000).map(function (r) {
    var o = Object.assign({}, r.attrs), b = which === 'edges' ? ['from', 'to', 'weight', 'kind'] : ['id', 'label', 'group'], i;
    for (i = 0; i < b.length; i++) if (r[b[i]] !== undefined && !Object.prototype.hasOwnProperty.call(o, b[i])) o[b[i]] = r[b[i]];
    return o;
  });
}
function suggestRun(c) {
  var res = NetflowPlot.auto(suggestRows(c.rows)), known = {};
  NetflowPlot.TYPES.forEach(function (t) { known[t[0]] = t[1]; });
  var list = [{ type: res.type, spec: res.spec, why: res.why }].concat(res.others || []).filter(function (q) { return known[q.type] !== undefined; });
  SUG = { key: S.gver + '|' + c.rows, res: { list: list, takeaway: res.takeaway } };
}
function suggestApply(c, q) {
  var k; for (k in q.spec) if (k in CHART_DEFAULT) c[k] = q.spec[k];
  c.rowsPicked = true; chartFill(c); saveView(); renderChartSide(); drawChart(true);
}
function suggestBox(c) {
  var box = h('div', { class: 'field' }), name = function (t) { var f = NetflowPlot.TYPES.filter(function (x) { return x[0] === t; })[0]; return f ? f[1] : t; };
  box.appendChild(h('button', { class: 'sm', onclick: function () { suggestRun(c); renderChartSide(); } }, 'Suggest a chart'));
  var cur = SUG.res && SUG.key === S.gver + '|' + c.rows ? SUG.res : null;
  if (cur && cur.list.length) {
    var top = cur.list[0];
    box.appendChild(h('p', { class: 'muted small', style: { margin: '4px 0' } }, name(top.type) + ': ' + top.why + '.'));
    var row = h('div', { class: 'row tight' }, [h('button', { class: 'sm primary', onclick: function () { suggestApply(c, top); } }, 'Use ' + name(top.type).toLowerCase())]);
    cur.list.slice(1).forEach(function (q) { row.appendChild(h('button', { class: 'sm', title: q.why, onclick: function () { suggestApply(c, q); } }, name(q.type))); });
    box.appendChild(row);
  } else if (cur) box.appendChild(h('p', { class: 'muted small', style: { margin: '4px 0' } }, 'Nothing in these rows suggests a chart here.'));
  return box;
}
function renderChartSide() {
  var side = $('charts-side'); if (!side) return; clear(side);
  var c = chartFill(chartSpec()); if (c.type === 'path') pathFill(c); else if (c.type === 'pattern') runFill(c); var need = NetflowPlot.NEEDS[c.type] || {}, cols = chartCols(c.rows);
  var colSel = function (label, key, kind, optional) {
    var opts = (optional ? [['', '(none)']] : []).concat(cols.filter(function (x) { return !kind || kind === 'any' || (kind === 'num' ? x.kind === 'num' || x.kind === 'date' : kind === 'cat' ? x.kind === 'cat' || x.kind === 'text' : kind === 'text' ? x.kind === 'text' || x.kind === 'cat' : true); }).map(function (x) { return [x.key, x.name + (x.kind === 'date' ? ' (date)' : '')]; }));
    return field(label, select(opts, c[key] || '', function (v) { c[key] = v; saveView(); drawChart(true); renderChartSide(); }));
  };
  var kids = [];
  kids.push(field('Rows', seg([['nodes', word('Items')], ['edges', 'Links']], c.rows, function (v) { c.rows = v; c.rowsPicked = true; c.x = c.y = c.color = c.size = ''; c.cols = []; chartFill(c); saveView(); renderChartSide(); drawChart(true); })));
  kids.push(field('Chart', select(chartTypes().map(function (t) { return [t[0], t[1]]; }), c.type, function (v) { c.type = v; chartFill(c); saveView(); renderChartSide(); drawChart(true); })));
  kids.push(h('p', { class: 'muted small', style: { margin: 0 } }, (chartTypes().filter(function (t) { return t[0] === c.type; })[0] || [])[2] || ''));
  kids.push(suggestBox(c));
  if (steered(c)) { var again = manyRows(); if (again) kids.push(h('div', { class: 'field' }, [h('span', { class: 'muted small' }, nfmt(S.imp.res.report.counts.dupEdges) + ' repeated rows were left out when this table was read.'), again])); }
  if (c.type === 'path') pathSide(c, kids);
  if (c.type === 'pattern') runSide(c, kids);
  var kindOf = function (s) { return s ? s.replace('?', '').replace('+', '') : ''; };
  if (need.x) kids.push(colSel(c.type === 'box' ? 'Split by' : c.type === 'words' ? 'Text column' : need.x === 'num' ? 'Along (x)' : 'Categories', 'x', kindOf(need.x), /\?/.test(need.x)));
  if (need.y) kids.push(colSel(c.type === 'box' || c.type === 'scatter' || c.type === 'hexbin' || c.type === 'connected' || c.type === 'voronoi' ? 'Up (y)' : 'Value', 'y', 'num', /\?/.test(need.y)));
  if (need.cols) {
    var nums = cols.filter(function (x) { return x.kind === 'num' || x.kind === 'date'; });
    kids.push(h('div', { class: 'field' }, [h('span', null, 'Number columns')].concat(nums.map(function (x) {
      var on = (c.cols || []).indexOf(x.key) >= 0;
      return h('label', { class: 'row tight' }, [h('input', { type: 'checkbox', checked: on, onchange: function (e) { var l = (c.cols || []).filter(function (k) { return k !== x.key; }); if (e.target.checked) l.push(x.key); c.cols = l; saveView(); drawChart(true); } }), h('span', null, x.name)]);
    }))));
  }
  if (need.color) kids.push(colSel(c.type === 'heat' ? 'Down (rows)' : c.type === 'ridgeline' ? 'One curve per' : 'Color by', 'color', 'cat', /\?/.test(need.color)));
  if (need.size) kids.push(colSel('Dot size', 'size', 'num', true));
  if (need.agg && c.y) kids.push(field('Combine values', select([['sum', 'Total'], ['mean', 'Average'], ['median', 'Middle (median)'], ['min', 'Lowest'], ['max', 'Highest'], ['count', 'Count of rows']], c.agg, function (v) { c.agg = v; saveView(); drawChart(true); })));
  if (need.stack && c.color) kids.push(field('Several colors', seg(c.type === 'area' ? [['stack', 'Stacked'], ['normalize', 'Shares'], ['stream', 'Stream'], ['none', 'Overlapping']] : [['stack', 'Stacked'], ['group', 'Side by side'], ['normalize', 'Shares']], c.stack, function (v) { c.stack = v; saveView(); drawChart(true); })));
  if (need.horizontal) kids.push(field('Bars', seg([['up', 'Upright'], ['side', 'Sideways']], c.horizontal ? 'side' : 'up', function (v) { c.horizontal = v === 'side'; saveView(); drawChart(true); })));
  if (need.top) kids.push(field('Long lists', seg([['auto', 'Top 10 + Others'], ['all', 'All bars']], c.show === 'all' ? 'all' : 'auto', function (v) { c.show = v; saveView(); drawChart(true); renderChartSide(); })));
  if (need.sort) kids.push(field('Order', seg([['value', 'Biggest first'], ['name', 'By name'], ['none', 'As in the table']], c.sort, function (v) { c.sort = v; saveView(); drawChart(true); })));
  if (need.smooth) kids.push(field('Smooth over', select([['0', 'No smoothing'], ['3', '3 points'], ['7', '7 points'], ['30', '30 points']], String(c.smooth || 0), function (v) { c.smooth = Number(v); saveView(); drawChart(true); }), 'A moving average: each point becomes the average of the last few.'));
  if (need.index) kids.push(field('Scale', seg([['abs', 'Values'], ['idx', 'From 100']], c.index ? 'idx' : 'abs', function (v) { c.index = v === 'idx'; saveView(); drawChart(true); }), 'From 100 starts every line at 100, to compare growth.'));
  if (need.bins) kids.push(field('Bins', select([['0', 'Auto'], ['10', '10'], ['20', '20'], ['40', '40'], ['80', '80']], String(c.bins || 0), function (v) { c.bins = Number(v); saveView(); drawChart(true); })));
  if (!steered(c)) kids.push(h('div', { class: 'row tight' }, [h('button', { class: 'sm', onclick: function () { if (CHT.scene) download(fname('-chart.svg'), NFMScene.toSvg(CHT.scene, S.graph.name || 'Chart'), 'image/svg+xml'); } }, 'Save as SVG')]));
  kids.push(h('p', { class: 'muted small', id: 'charts-note', style: { margin: 0 } }, ''));
  kids.forEach(function (k) { side.appendChild(k); });
}
/** Bars of a long list: more than 15 categories (and no value below zero) show the 10 biggest and one gray bar for the rest, unless Show says All (netflow-plot top option). Counted once per data, rows and column. */
var CHT_TOP = { key: '', n: 0, neg: false };
function chartTop(c) {
  if (c.type !== 'bar' || c.show === 'all' || !c.x) return null;
  var key = [S.gver, c.rows, c.x, c.y].join('|');
  if (CHT_TOP.key !== key) {
    var rows = chartRows(c.rows), seen = new Set(), neg = false, i, v;
    for (i = 0; i < rows.length; i++) { seen.add(chartGet(rows[i], c.x)); if (c.y && !neg) { v = Number(chartGet(rows[i], c.y)); if (v < 0) neg = true; } }
    CHT_TOP = { key: key, n: seen.size, neg: neg };
  }
  return CHT_TOP.n > 15 && !CHT_TOP.neg ? 10 : null;
}
/* Drag through time: its pickers, and a word about what the table needs when it has no years */
function pathSide(c, kids) {
  var h0 = pathFill(c); if (!h0) return; var names = {}; chartCols(c.rows).forEach(function (x) { names[x.key] = x.name; });
  var pick = function (label, key, list) { kids.push(field(label, select(list, c[key], function (v) { c[key] = v; saveView(); renderChartSide(); drawChart(true); }))); }, what = h0.what.map(function (k) { return [k, h0.wide ? k : names[k]]; });
  if (!h0.wide) { pick('One dot per', 'pi', h0.who.map(function (x) { return [x.key, x.name]; })); pick('Time', 'pt', h0.when.map(function (x) { return [x.key, x.name]; })); }
  pick('Along (x)', 'px', what.concat([['*', 'The year itself']])); pick('Up (y)', 'py', what.length > 1 ? what.filter(function (x) { return x[0] !== c.px; }) : what); pick('Dot size', 'ps', [['-', 'All the same']].concat(what, h0.wide ? h0.plain.map(function (x) { return [x.key, x.name]; }) : []));
}
/* One row for each item and year often comes in as links, and a link seen again is left out (the map needs it once). This chart needs every row: offer to read the table again, keeping them. */
function manyRows() {
  var r = S.imp && S.imp.mode !== 'merge' && S.imp.res, n = r && r.report && r.report.counts ? r.report.counts.dupEdges : 0; if (!n || !r.mapping || S.imp.opts.keepDuplicates || !(r.rows || r.rowsFrom)) return null;
  return h('button', { class: 'primary again', onclick: function () {
    var rows = importRows(S.imp), o = Object.assign({}, S.imp.opts, { delimiter: r.delimiter, keepDuplicates: true }), out = NFMImport.importTable(rows, r.mapping, S.imp.name, o), c = Object.assign({}, chartSpec());
    out.rows = rows; out.delimiter = r.delimiter; out.mapping = r.mapping; out.report.notes.unshift('Read again with every row kept, ' + out.report.rows + ' rows.'); S.imp.opts = o; S.imp.res = out; leanImport(S.imp); setGraph(out.graph, true, true); S.V.chart = c; c.rowsPicked = false; saveView(); renderChartSide(); drawChart(true);
  } }, 'Read all ' + nfmt(r.report.rows) + ' rows of ' + (S.graph.name || 'this table'));
}
/** The same offer on the page that says what the chart needs. */
function offerRows(box) { var old = box.querySelector('.again'), b = manyRows(); if (old) old.remove(); if (b) box.insertBefore(b, box.querySelector('button')); }
function drawPath(host, c) {
  var d = pathData(c), key = [S.gver, c.rows, c.px, c.py, c.ps, c.pt, c.pi].join('|'); if (!CHT.path) CHT.path = DragPath(host.parentNode); if (!CHT.none) host.parentNode.appendChild(CHT.none = h('div', { class: 'pth none' }, [h('h3', null, 'This chart needs numbers over time'), h('p', null, 'Use columns named by year, such as Income 1990 and Income 1991, or one row for each item and year.'), h('button', { class: 'primary', onclick: function () { $('examples').value = 'countries'; $('b-example').click(); } }, 'Open an example: 183 countries')]));
  if (CHT.run) CHT.run.root.hidden = true; if (!d) offerRows(CHT.none);
  if (CHT.noRun) CHT.noRun.hidden = true; CHT.path.root.hidden = !d; CHT.none.hidden = !!d; if (d) CHT.path.data(d, key); var note = $('charts-note'); if (note) note.textContent = d ? nfmt(d.items.length) + ' items over ' + d.years.length + ' years.' : '';
}
/* Line up the pattern: its pickers, and a word about what it needs when there is no number column */
function steered(c) { return c.type === 'path' || c.type === 'pattern'; }
function runSide(c, kids) {
  var s = runFill(c); if (!s) return; var pick = function (label, key, list) { kids.push(field(label, select(list, c[key], function (v) { c[key] = v; c.fw = 0; saveView(); renderChartSide(); drawChart(true); }))); }, pair = function (x) { return [x.key, x.name]; };
  pick('Numbers', 'fv', s.nums.map(pair)); pick('In order of', 'ft', s.times.map(pair).concat([['-', 'The rows as they are']]));
  if (c.ft !== '-') kids.push(field('Rows at the same time', seg([['sum', 'Total'], ['mean', 'Average']], c.agg === 'mean' ? 'mean' : 'sum', function (v) { c.agg = v; saveView(); renderChartSide(); drawChart(true); })));
}
function drawRun(host, c) {
  runFill(c); var key = [S.gver, c.rows, c.fv, c.ft, c.agg === 'mean'].join('|'), d = CHT.runGot && CHT.runGot.key === key ? CHT.runGot.d : runData(c); CHT.runGot = { key: key, d: d }; if (!CHT.run) CHT.run = LineUpRuns(host.parentNode, function (w) { chartSpec().fw = Math.round(w); saveView(); });
  if (!CHT.noRun) host.parentNode.appendChild(CHT.noRun = h('div', { class: 'pth none' }, [h('h3', null, 'This chart needs a column of numbers'), h('p', null, 'At least 12 rows, best with a date or time for each: sales by day, visits by hour, rain by month.'), h('button', { class: 'primary', onclick: function () { $('examples').value = 'bikes'; $('b-example').click(); } }, 'Open an example: bikes by the hour')]));
  if (CHT.path) { CHT.path.root.hidden = true; CHT.none.hidden = true; } if (!d) offerRows(CHT.noRun); CHT.run.root.hidden = !d; CHT.noRun.hidden = !!d; if (d) CHT.run.data(d, key, c.fw); var note = $('charts-note'); if (note) note.textContent = d ? nfmt(d.v.length) + ' numbers in order.' : '';
}
function chartSize() { var st = $('charts-stage'); return st ? [Math.max(200, st.clientWidth), Math.max(200, st.clientHeight)] : [900, 560]; }
function drawChart(rebuild) {
  var host = $('charts-host'); if (!host || S.tab !== 'charts') return;
  var c = chartFill(chartSpec()), wh = chartSize(), key = [S.gver, themeName(), S.V.palette, JSON.stringify(c), wh[0], wh[1]].join('|');
  var steer = steered(c); host.hidden = steer; $('charts-stage').parentNode.classList.toggle('steer', steer); if (steer) { $('charts-tip').hidden = true; CHT.key = ''; (c.type === 'path' ? drawPath : drawRun)(host, c); return; } [CHT.path, CHT.run].forEach(function (p) { if (p) p.root.hidden = true; }); [CHT.none, CHT.noRun].forEach(function (p) { if (p) p.hidden = true; });
  if (rebuild || key !== CHT.key || !CHT.scene) {
    CHT.key = key;
    var top = chartTop(c), spec = top ? Object.assign({}, c, { top: top }) : c;
    CHT.scene = NetflowPlot.make(chartRows(c.rows), spec, { width: wh[0], height: wh[1], theme: themeName(), palette: S.V.palette, get: chartGet }, NFMScene);
    var note = $('charts-note'); if (note) note.textContent = nfmt(chartRows(c.rows).length) + ' rows, drawn in ' + Math.round(CHT.scene.ms) + ' ms.';
  }
  var go = function (r) { r.setScene(CHT.scene); r.resize(wh[0], wh[1], window.devicePixelRatio || 1); r.draw({ k: 1, tx: -CHT.scene.x0 - 10, ty: -CHT.scene.y0 - 10 }); };
  if (CHT.r) { go(CHT.r); return; }
  if (!CHT.rP) CHT.rP = new Promise(function (ok) { ok(NFMRender.createWebGL2(host, {})); }).catch(function () { clear(host); return NFMRender.createCanvas2D(host, {}); }).then(function (r) { CHT.r = r; return r; });
  CHT.rP.then(function () { drawChart(false); });
}
TAB_HOOKS.charts = function () {
  renderChartSide();
  requestAnimationFrame(function () { drawChart(false); });
};
HOOKS.graph.push(function () { if (S.tab === 'charts') { renderChartSide(); drawChart(true); } });
(function () {
  var st = $('charts-stage'), tip = $('charts-tip'); if (!st) return;
  st.addEventListener('pointermove', function (e) {
    if (!CHT.scene || steered(chartSpec())) return; var b = st.getBoundingClientRect(), x = e.clientX - b.left + CHT.scene.x0 + 10, y = e.clientY - b.top + CHT.scene.y0 + 10, m = NetflowPlot.markAt(CHT.scene, x, y);
    if (!m) { tip.hidden = true; return; }
    tip.hidden = false; tip.textContent = m.t || ''; tip.style.left = Math.min(b.width - 200, e.clientX - b.left + 14) + 'px'; tip.style.top = (e.clientY - b.top + 14) + 'px';
  });
  st.addEventListener('pointerleave', function () { tip.hidden = true; });
  new ResizeObserver(function () { if (S.tab === 'charts') drawChart(false); }).observe(st);
})();
