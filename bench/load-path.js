/* Copyright (c) 2026 LFC Foundry. MIT License. End-to-end file selection, open, and first-map timing. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { open } = require('./driver.js');

const which = process.argv[2] || 'chromium';
const app = path.resolve(process.env.NFM_PAGE || path.join(__dirname, '..', 'index.html'));
const compareApp = process.env.NFM_COMPARE_PAGE ? path.resolve(process.env.NFM_COMPARE_PAGE) : null;
const input = path.resolve(process.argv[3]);
const rounds = Number(process.env.NFM_ROUNDS) || 3;
if (!process.argv[3]) throw new Error('usage: node bench/load-path.js chromium <input-file>');

(async function () {
  const all = [];
  for (let i = 0; i < rounds; i++) {
    const pageFile = compareApp && i % 2 ? compareApp : app;
    const b = await open(which, { timeout: 180000 });
    const page = b.page;
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(renderer => {
      window.__loadTrace = { fileReads: [] };
      if (renderer) { try { localStorage.setItem('nfm-prefs', JSON.stringify({ method: renderer })); } catch (e) { /* blocked storage */ } }
      const baseText = Blob.prototype.text;
      if (baseText) Blob.prototype.text = function () {
        const t = performance.now();
        return baseText.call(this).then(text => {
          window.__loadTrace.fileReads.push(performance.now() - t);
          return text;
        });
      };
    }, process.env.NFM_RENDERER || '');
    await b.goto(pathToFileURL(pageFile).href);
    await page.waitForFunction(() => window.NFM && NFM.client().mode !== 'starting', null, { timeout: 60000 });
    await page.waitForTimeout(1700);
    await page.evaluate(() => {
      const T = window.__loadTrace, now = () => performance.now();
      const c = NFM.client();
      const wrapRenderer = r => {
        if (r && !r.__loadTraceSetScene && r.setScene) {
          const setScene = r.setScene;
          r.setScene = function () {
            const t = now(), out = setScene.apply(this, arguments), ms = now() - t;
            (T.setSceneCalls || (T.setSceneCalls = [])).push({ ms, at: now() - T.start }); return out;
          };
          r.__loadTraceSetScene = true;
        }
      };
      const mp = NFMRender.Manager.prototype, managerStart = mp.start;
      mp.start = function () {
        const change = this.opts.onChange;
        this.opts.onChange = r => { wrapRenderer(r); if (change) change(r); };
        return managerStart.apply(this, arguments);
      };
      document.addEventListener('change', e => {
        if (e.target && (e.target.id === 'in-files' || e.target.id === 'in-folder')) {
          T.start = now(); T.heartbeat = { last: T.start, max: 0, blocked: 0 };
          T.tick = setInterval(() => { const n = now(), d = n - T.heartbeat.last; T.heartbeat.max = Math.max(T.heartbeat.max, d); if (d > 30) T.heartbeat.blocked += d - 4; T.heartbeat.last = n; }, 4);
        }
      }, true);
      const raw = c.rawCall;
      c.rawCall = function (msg) {
        const t = now();
        return raw.call(this, msg).then(r => {
          if (msg.type === 'import') T.workerReply = now() - t;
          return r;
        });
      };
      const imp = c.importFiles;
      c.importFiles = function (files, opts) {
        const t = now();
        T.bytes = files.reduce((n, f) => n + (f.text ? f.text.length : f.file ? f.file.size : 0), 0);
        return imp.call(this, files, opts).then(r => { T.importAndRebuild = now() - t; return r; });
      };
      const set = c.setGraph;
      c.setGraph = function () {
        const t = now(), r = set.apply(this, arguments);
        if (r && r.then) r.then(() => { T.workerAdopt = now() - t; });
        return r;
      };
      const build = c.build;
      c.build = function (opts, rough) {
        const t = now(); T.layoutStart = t;
        const preview = typeof rough === 'function' ? function (r) { T.roughAt = now(); T.roughCount = (T.roughCount || 0) + 1; return rough(r); } : rough;
        return build.call(this, opts, preview).then(r => { T.layout = now() - t; T.layoutDone = now(); return r; });
      };
      T.drawPoll = setInterval(() => {
        const m = NFM.manager(), r = m && m.r;
        if (!r) return;
        wrapRenderer(r);
        if (r.__loadTraceDraw || !r.draw) return;
        const draw = r.draw;
        r.draw = function () {
          const first = T.firstDraw === undefined, t = now();
          if (first) T.firstDraw = t;
          const out = draw.apply(this, arguments), ms = now() - t;
          if (first) T.firstDrawCost = ms;
          if (NFM.state.sceneOk && T.finalDrawAt === undefined) { T.finalDrawAt = now(); T.finalDrawCost = ms; }
          T.drawCount = (T.drawCount || 0) + 1;
          return out;
        };
        r.__loadTraceDraw = true;
      }, 16);
    });
    await page.locator('#in-files').setInputFiles(input);
    await page.waitForFunction(() => NFM.state.graph && NFM.state.graph.nodes.length > 0, null, { timeout: 120000 });
    await page.evaluate(() => { if (!NFM.state.sceneOk || !NFM.state.scene) NFM.showTab('map'); });
    await page.waitForFunction(() => NFM.state.sceneOk && NFM.state.scene && NFM.manager() && NFM.manager().r && window.__loadTrace.finalDrawAt !== undefined, null, { timeout: 180000 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const T = window.__loadTrace; T.frameReady = performance.now(); clearInterval(T.tick); clearInterval(T.drawPoll); resolve();
    }))));
    const result = await page.evaluate(() => {
      const T = window.__loadTrace, s = NFM.state;
      return {
        totalToFrame: T.frameReady - T.start,
        fileTextMs: T.fileReads.reduce((a, b) => a + b, 0),
        workerRoundTrip: T.workerReply,
        pageGraphRebuild: T.importAndRebuild === undefined ? null : T.importAndRebuild - T.workerReply,
        importPipeline: T.importAndRebuild,
        workerAdopt: T.workerAdopt,
        layout: T.layout,
        sceneBuild: s.sceneMs,
        roughLayoutAt: T.roughAt === undefined ? null : T.roughAt - T.start,
        roughLayouts: T.roughCount || 0,
        firstDrawCost: T.firstDrawCost || 0,
        finalDrawCost: T.finalDrawCost || 0,
        drawCount: T.drawCount || 0,
        firstDrawAt: T.firstDraw - T.start,
        finalDrawAt: T.finalDrawAt - T.start,
        firstFrameAt: T.frameReady - T.start,
        largestTimerGap: T.heartbeat.max,
        blockedBeyond30ms: T.heartbeat.blocked,
        bytes: T.bytes,
        nodes: s.graph.nodes.length,
        edges: s.graph.edges.length,
        mode: NFM.client().mode,
        view: s.V.view,
        renderer: NFM.manager() && NFM.manager().name,
        rendererProbe: NFM.manager() && NFM.manager().r && NFM.manager().r.instProbe || null,
        rendererUsesInstancedLinks: NFM.manager() && NFM.manager().r && NFM.manager().r.usesInst ? NFM.manager().r.usesInst() : null,
        setSceneCalls: T.setSceneCalls || [],
      };
    });
    result.browser = b.version;
    result.page = compareApp ? (pageFile === app ? 'primary' : 'compare') : path.basename(pageFile);
    result.pageErrors = errors;
    all.push(result);
    await b.close();
  }
  const pages = {};
  for (const pageFile of Array.from(new Set(all.map(x => x.page)))) {
    const runs = all.filter(x => x.page === pageFile), values = {};
    Object.keys(runs[0]).forEach(k => { if (typeof runs[0][k] === 'number') { const v = runs.map(x => x[k]).filter(Number.isFinite).sort((a, b) => a - b); if (v.length) values[k] = v[Math.floor(v.length / 2)]; } });
    pages[pageFile] = { rounds: runs.length, median: values };
  }
  console.log(JSON.stringify({ summary: { browser: all[0].browser, input: path.basename(input), pages }, runs: all }, null, 2));
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
