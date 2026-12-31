/*!
 * Netflow Map app, part 10: start-up. Copyright (c) 2026 LFC Foundry. MIT License.
 */
(function boot() {
  try { var p = JSON.parse(LS.get('nfm-prefs') || '{}'); if (p.theme) S.theme = p.theme; if (p.method) S.method = p.method; } catch (e) { /* ignore */ }
  $('btn-credits').addEventListener('click', creditsDialog);
  $('btn-theme').addEventListener('click', function () { S.theme = themeName() === 'dark' ? 'light' : 'dark'; savePrefs(); applyTheme(); });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (S.theme === 'auto') applyTheme(); });
  TABS.forEach(function (t) { $('tabbtn-' + t).addEventListener('click', function () { showTab(t); }); });
  document.querySelector('.tabs').addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var i = TABS.indexOf(S.tab) + (e.key === 'ArrowRight' ? 1 : -1); showTab(TABS[(i + TABS.length) % TABS.length]); $('tabbtn-' + S.tab).focus(); }
  });
  bindIntake(); bindMapping();
  client = new NFMEngineClient.Client(engineSrc, getEngine);
  client.onImp = function (L) { if (S.L === L && typeof renderMapUI === 'function') renderMapUI(); };   /* traffic and choke points of a big nested view arrive just after its first picture */
  client.store = typeof NFMLayoutStore !== 'undefined' && LS.get(SAVE_LAYOUTS_KEY) !== '0' ? NFMLayoutStore.open() : null;   // saved pictures of big Network maps, kept in this browser only
  client.holdIf = function () { return SIM.st === 'running'; };   /* a running simulation lives in the worker, so it stays */
  client.keeper = typeof Worker !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof MessageChannel === 'function' ? LAYOUT_KEEPER : null;   /* a parked worker's graph is kept packed, so the restart needs no whole copy on the page (src/app/75-mapfile.js) */
  client.parkAfter = 4000;   /* a big map's engine worker is ended after 4 s of nothing to do (frees its copy of the graph); the next layout restarts it */
  startTwinGuard();
  /* The saved map: in IndexedDB (a marker in localStorage says so, src/app/00-core.js SAFE), or as text in localStorage (an older build, a
     page that closed while saving, or no IndexedDB). The IndexedDB read is the one wait before the first screen (about 20 ms for a big map). */
  var savedLS = LS.get('nfm-graph'), heldWhy = '';
  /* The database could not be read while localStorage had what there is here: hold saving when the database may hold a newer map than that. */
  function laterInDatabase() {
    if (TWIN) return null;
    var m = null; try { m = JSON.parse(LS.get('nfm-graph-at') || 'null'); } catch (e) { m = null; }
    var hold = function () { S.savedHeld = true; heldWhy = savedLS === null ? '' : 'older'; return null; };
    if (m && m.seq > +(LS.get('nfm-seq:nfm-graph') || 0)) return hold();
    if (savedLS !== null || !window.indexedDB || !indexedDB.databases) return null;
    /* nothing here at all (no room for the marker, say): the database existing is the only sign of a saved map */
    return indexedDB.databases().then(function (all) { return all.some(function (d) { return d.name === 'netflow-map-saves'; }) ? hold() : null; }, function () { return null; });
  }
  if (savedLS === null && LS.get('nfm-graph-at')) {
    var reading = window.NFM_EARLY ? window.NFM_EARLY.then(function (x) { if (x && x.db) SAFE.adopt(x.db); return x && x.r && (typeof x.r.text === 'string' || x.r.packed) ? x.r : SAFE.read('nfm-graph'); }) : SAFE.read('nfm-graph');
    var couldNotRead = function () { S.savedHeld = true; rest(null, false); showHeld(); };
    var inTime = function (p) { return new Promise(function (res, rej) { var slow = setTimeout(rej, 10000); p.then(function (r) { clearTimeout(slow); res(r); }, function (e) { clearTimeout(slow); rej(e); }); }); };
    inTime(reading)   /* a database that never answers counts as one that cannot be read */
      .then(function (r) {
        if (r && r.packed) {   /* a big map kept as map-file bytes (src/app/00-core.js saveBig) */
          var mk = null; try { mk = JSON.parse(LS.get('nfm-graph-at') || 'null'); } catch (e) { mk = null; }
          var whole = tablesToGraph;
          /* with a patch kept after the full save (src/app/00-core.js saveBig): base plus patch; any trouble with it and the full save alone comes back. Either way a full save is made soon, so the next start reads one plain file. */
          return inTime(Promise.all([mk && mk.delta ? SAFE.read('nfm-graph-delta') : null, SAFE.read('nfm-graph-late')])).then(function (both) {
            var dr = both[0], late = both[1];
            if (late && late.raw && late.seq > r.seq && !(dr && dr.seq > late.seq)) return { g: late.raw, patched: true };   /* written as the page was left: the newest */
            if (!dr || !dr.delta || dr.baseSeq !== r.seq) return undoUnpack({ bytes: r.packed }).then(function (g) { return { g: g, patched: false }; });
            return lfcReady().then(function () { return LfcPack.unpackTables(dr.delta, { base: r.packed }); }).then(function (d) { return { g: whole(d), patched: true }; }, function () { return undoUnpack({ bytes: r.packed }).then(function (g) { return { g: g, patched: false }; }); });
          }).then(function (o) { rest(null, false, o.g); if (o.patched) setTimeout(function () { if (!S.hist.length) saveGraph(); }, 3000); }, couldNotRead);
        }
        rest(r ? r.text : null, false);
      }, couldNotRead);
  }
  else rest(savedLS, true);
  function showHeld() {
    var dlg = $('dlg'); if (!S.savedHeld || dlg.open) return;
    var older = heldWhy === 'older';
    mount($('dlg-body'), [h('h3', { id: 'dlg-h' }, 'Your saved map could not be opened'),
      h('p', { style: { margin: 0 } }, older ? 'This browser did not open its storage. The map shown may not be your latest one. Nothing is being saved, so your saved map stays as it is. Keeping this map or starting a new one replaces your saved map.'
        : (heldWhy === 'bad' ? 'The saved copy is damaged, so your saved map is not shown.' : 'This browser did not open its storage, so your saved map is not shown.') + ' Nothing is being saved, so it stays as it is. Starting a new map replaces it.'),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, [
        older && h('button', { id: 'held-keep', onclick: function () { S.savedHeld = false; dlg.close(); saveGraphIfAny(); } }, 'Keep the map shown'),
        h('button', { id: 'held-new', onclick: function () { S.savedHeld = false; if (older) setGraph(NFMImport.sanitizeGraph({ name: 'Untitled', nodes: [], edges: [] })); dlg.close(); saveGraphIfAny(); } }, 'Start a new map'),
        h('button', { class: 'primary', onclick: function () { location.reload(); } }, 'Try again')])]);
    dlg.addEventListener('close', showHeld, { once: true });   /* Escape or the back button must not leave a map that silently saves nothing */
    dlg.showModal();
  }
  function saveGraphIfAny() { if (S.graph.nodes.length) saveGraph(); }   /* an empty page does not delete the old copy before there is a new map */
  function rest(saved, fromLS, gobj) {
  if (gobj) { try { S.graph = NFMLinkCols.pending(gobj) ? gobj : NFMImport.sanitizeGraph(gobj); S.gver++; } catch (e) { S.savedHeld = true; heldWhy = 'bad'; } }
  else if (saved) { try { S.graph = NFMImport.sanitizeGraph(JSON.parse(saved)); S.gver++; } catch (e) { S.savedHeld = true; heldWhy = 'bad'; } }
  applyTheme(); placeChrome(); keyboardLift();
  if (window.matchMedia) ['(hover: none) and (pointer: coarse)', '(max-width:820px)'].forEach(function (q) { matchMedia(q).addEventListener('change', function () { placeChrome(); if (S.mapBuilt) renderMapUI(); }); });
  indexGraph(); loadView(); loadAdv();
  renderReport(); renderCols();
  $('b-undo').disabled = true;
  var bootVer = S.gver;
  var newerOne = false;
  (fromLS ? SAFE.newer('nfm-graph', true).catch(laterInDatabase) : Promise.resolve(null)).then(function (r) {
    if (!r || !r.packed) return r;
    return undoUnpack({ bytes: r.packed }).then(function (g) { r.g = g; return r; }, function () { return null; });   /* a big map kept as map-file bytes */
  }).then(function (r) {   /* the browser lost the newest saves (a crash soon after them): bring back the safe copies */
    var g = S.graph;
    if (r) { try { g = r.g ? (NFMLinkCols.pending(r.g) ? r.g : NFMImport.sanitizeGraph(r.g)) : NFMImport.sanitizeGraph(JSON.parse(r.text)); } catch (e) { r = null; g = S.graph; } }
    if (S.savedHeld && !r) showHeld();   /* after the copy above is read: it may be damaged too */
    var vk = 'nfm-v:' + (g.name || 'Untitled');
    return SAFE.newer(vk).then(function (rv) {
      if ((!r && !rv) || S.gver !== bootVer || S.hist.length) return;   /* nothing newer, or a change was already made: that one stands */
      if (r) { S.savedHeld = false; SAFE.repair('nfm-graph', r); S.graph = g; S.gver++; newerOne = true; }
      if (rv) SAFE.repair(vk, rv);
      graphChanged(true); toast('Brought back your latest changes: the browser had closed before keeping them.', 6000);
    });
  }).then(function () {   /* a map kept as text in localStorage moves to IndexedDB (or goes, when IndexedDB holds a newer one) */
    if (!fromLS || saved === null || S.savedHeld) return;
    return SAFE.ready().then(function () {
      if (LS.get('nfm-graph') !== saved) return;
      if (newerOne) { LS.del('nfm-graph'); LS.del('nfm-seq:nfm-graph'); } else SAFE.set('nfm-graph', saved);
    }, function () { /* no IndexedDB: it stays in localStorage */ });
  });
  var engineUp = false;
  client.start().then(function () { engineUp = true; if (window.NFMReport) window.NFMReport.mark('engine-ready'); client.setTune(S.tune); client.setGraph(S.graph); maybeAskTune(); if (S.tab === 'map') refreshMap('boot'); return receiveWorkbenchHandoff(); });
  /* The quick test of each drawing path (a WebGL 2 test drawing, about 20 to 30 ms) runs once in an idle moment after start, so the first Map is not held up by it. Its WebGL 2 canvas is kept for the first drawing to adopt, so the browser does not build a second context. The answer is the same one the Map would get itself. */
  setTimeout(function () {
    var waited = 0, run = function () {
      if (S.canary || S.canaryP || mgr || mgrStarting) return;
      if (!engineUp && waited++ < 30) { setTimeout(function () { if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 3000 }); else run(); }, 100); return; }   /* not while the layout engine is still starting (a first Map opened at 1.7 s: Chromium 0.81, Firefox 0.88 of the old time) */
      S.canaryP = NFMProbe.canary(true).then(function (c) {
        var sp = c.webgl2 && c.webgl2.spare; if (sp) { delete c.webgl2.spare; if (S.canary || mgr || mgrStarting) { try { var x = sp.__nfmGL.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (e) { /* gone */ } } else NFMRender.setSpare(sp); }
        if (!S.canary) S.canary = c; return c;
      }, function () { S.canaryP = null; return NFMProbe.canary(); });
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 3000 }); else run();
  }, 1000);
  /* Warm the Tree, Sunburst, Chord and Bundles drawing code once in a later idle moment (6 to 11 ms each), so the first real picture of those views is not the engine's first run of it. */
  setTimeout(function () {
    var warm = function () { try { if (typeof NetflowHierarchy !== 'undefined' && NetflowHierarchy.warm) NetflowHierarchy.warm(); if (typeof NetflowCircular !== 'undefined' && NetflowCircular.warm) NetflowCircular.warm(); } catch (e) { /* only a speed-up */ } };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 4000 }); else warm();
  }, 3500);
  if (window.NFMReport) window.NFMReport.mark('first-screen');
  window.NFM = { keepUpright: keepUpright, groupSvg: groupSvg, svgText: svgText, mapFileBytes: mapFileBytes, openMapBytes: openMapBytes, neighborIds: neighborIds, routeIds: routeIds, gif: function () { return GX.result; }, gifRun: function (patch) { Object.assign(GX.opts, patch); return runGif(); }, gifTwin: function (patch) { return ensureMap().then(function () { return makeGif(Object.assign({}, GX.opts, patch, { preview: true, twin: true }), function () { }, function () { return false; }); }); }, pending: function () { return DEBOUNCING; }, moveItems: moveItems, moveBars: moveBars, dropItems: settleDrop, touch: function (v) { touchForce = v; placeChrome(); if (S.mapBuilt) renderMapUI(); }, state: S, engine: getEngine, client: function () { return client; }, manager: function () { return mgr; }, showTab: showTab, setGraph: setGraph, edit: edit, ingest: ingest, refreshMap: refreshMap, select: function (id) { setSel(id ? [id] : []); }, setSel: setSel, toggleChapter: toggleChapter, minimap: function () { var e = document.getElementById('minimap'); return { shown: !!(e && !e.hidden), w: e ? e.width : 0, h: e ? e.height : 0, box: e ? JSON.parse(JSON.stringify(e.getBoundingClientRect())) : null }; }, renderMinimap: renderMinimap, setV: setV, scheduleScene: scheduleScene, settleTurn: settleTurn, fitView: fitView, zoomAt: zoomAt, runSearch: runSearch, snapshot: snapshot, applySnapshot: applySnapshot, safe: SAFE, indexMatches: indexMatches, idx: IDX, charts: function () { return CHT; }, drawChart: drawChart, alike: ALIKE };
  }
})();
