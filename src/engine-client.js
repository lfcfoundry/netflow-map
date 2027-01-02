/*!
 * Netflow Map engine client: runs the engine in a Web Worker made from the page's own text (no extra files), and falls back
 * to running it on the page if workers are not allowed. Copyright (c) 2026 LFC Foundry. MIT License.
 */
var NFMEngineClient = (function () {
  'use strict';
  /**
   * What the engine does for each kind of job. It runs inside the worker (its text is copied there) or on the page, so it may only
   * use its arguments: st = { G, ver, P, sim }, API = { E, SIM, CHK, C, STEER }.
   */
  function dispatch(d, st, API) {
    var E = API.E, i;
    switch (d.type) {
      case 'build': {
        var gp = d.opts && d.opts.gpuPicture, fp = d.opts && d.opts.forcePicture;   // a finished picture of the big piece, made on the graphics card: the engine goes on with its own clean-up
        if (fp) {   // the Force rounds were done on the card
          var o3 = Object.assign({}, d.opts); delete o3.forcePicture;
          E.forceExt.external = function (X, k, pairs, mass, rounds) { if (k !== fp.k || pairs.length !== fp.pairs) return false; for (var q = 0; q < 2 * k; q++) X[q] = fp.X[q]; return true; };
          try { return E.build(st.G, o3); } finally { E.forceExt.external = null; }
        }
        if (!gp) return API.pieces && E.buildPieces ? E.buildPieces(st.G, Object.assign({ cacheHolder: st }, d.opts), API.pieces) : E.build(st.G, Object.assign({ cacheHolder: st }, d.opts));   // many big pieces: some go to helper threads (same picture)
        var o2 = Object.assign({}, d.opts); delete o2.gpuPicture;
        E.stressTuning.external = function (X, k) { if (k !== gp.k) return false; for (var q = 0; q < 2 * k; q++) X[q] = gp.X[q]; return true; };
        try { return E.build(st.G, o2); } finally { E.stressTuning.external = null; }
      }
      case 'forcePiece': {   // the start, springs and masses of the big piece, found by running the build up to its Force rounds
        var fc = null;
        E.forceExt.external = function (X, k, pairs, mass, rounds) { if (fc || k < d.min) return false; fc = { k: k, X: Float64Array.from(X), pairs: Int32Array.from(pairs), mass: Float64Array.from(mass), iters: rounds, K: 130 * 0.55 }; throw new Error('nfm-captured'); };
        try { E.build(st.G, d.opts); } catch (err) { if (!fc) throw err; } finally { E.forceExt.external = null; }
        return { forcePiece: fc };
      }
      case 'gpuPiece': {   // the hop structure of the big piece (what the graphics card needs), found by running the build up to that point
        var cap = null;
        E.stressTuning.external = function (X, k, off, nbr, edge) { if (cap) return false; cap = { k: k, off: Int32Array.from(off), nbr: Int32Array.from(nbr), edge: edge }; throw new Error('nfm-captured'); };
        try { E.build(st.G, d.opts); } catch (err) { if (!cap) throw err; } finally { E.stressTuning.external = null; }
        return { gpuPiece: cap };
      }
      case 'compare': return E.compare(st.G, d.opts);
      case 'impFull': return E.impFull(st, d.opts && d.opts.tok);
      case 'layoutKey': return { layoutKey: E.layoutKey(st.G, d.opts, st) };
      case 'steer': return { steer: API.STEER.plan(d.opts) };
      case 'check': return API.CHK.run(st.G, d.opts);
      case 'simStart': {
        st.P = E.prepare(st.G, d.prep || {});
        st.cfg = API.SIM.fromSpec(st.P, d.spec);
        st.sim = API.SIM.create(st.P, st.cfg);
        return { K: st.sim.K, ends: st.sim.ends.map(function (v) { return st.P.nodes[v].id; }), sources: st.cfg.sources ? st.cfg.sources.length : 1 };
      }
      case 'simRun': {
        if (!st.sim) throw new Error('Start the simulation first.');
        var r = st.sim.run(d.trials || 200, d.budgetMs || 120), snap = st.sim.snapshot(), vo = new Float64Array(st.G.nodes.length), mo = new Float64Array(st.G.edges.length);
        for (i = 0; i < st.P.n; i++) vo[st.P.norig[i]] = snap.visits[i];
        for (i = 0; i < st.P.m; i++) mo[st.P.eorig[i]] = snap.moves[i];
        snap.visits = vo; snap.moves = mo;
        return { done: r.done, snap: snap };
      }
      case 'simExact': {
        var P1 = E.prepare(st.G, d.prep || {}), cfg1 = API.SIM.fromSpec(P1, d.spec), ex = API.SIM.exactSummary(P1, cfg1);
        if (!ex) return null;
        var vo2 = new Float64Array(st.G.nodes.length), mo2 = new Float64Array(st.G.edges.length);
        for (i = 0; i < P1.n; i++) vo2[P1.norig[i]] = ex.visits[i];
        for (i = 0; i < P1.m; i++) mo2[P1.eorig[i]] = ex.moves[i];
        ex.visits = vo2; ex.moves = mo2;
        return ex;
      }
      case 'sweep': {
        var P2 = E.prepare(st.G, d.prep || {}), cfg2 = API.SIM.fromSpec(P2, d.spec);
        return API.SIM.sweep(P2, cfg2, d.sweep || {});
      }
      case 'distinfo': return API.SIM.DISTS;
      default: throw new Error('Unknown job: ' + d.type);
    }
  }
  /* A small made-up network (600 items, six communities) laid out once in an idle worker so the browser has already sped up the layout code (the WebAssembly Force rounds take about 300 to 400 ms to speed up in Chromium) before the first real map arrives. It never touches the worker's real graph. */
  function warmBuild(API) {
    var s = 7, r = function () { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }, n = 600, per = 100, nodes = [], edges = [], seen = {}, i, j, k, t;
    var add = function (a, b) { if (a === b || seen[a + '>' + b]) return; seen[a + '>' + b] = 1; edges.push({ from: 'w' + a, to: 'w' + b, label: '', kind: '', attrs: {} }); };
    for (i = 0; i < n; i++) nodes.push({ id: 'w' + i, label: 'w' + i, group: '', valence: '', ghost: false, attrs: {} });
    for (j = 0; j < n; j++) {
      k = 2 + Math.floor(r() * 3);
      while (k--) { t = Math.floor(j / per) * per + Math.floor(r() * per); add(j, t); }
      if (r() < 0.12) add(j, Math.floor(r() * n));
    }
    var net = API.E.build(API.C.derive({ name: 'warm', start: null, nodes: nodes, edges: edges }), { view: 'network', colorBy: 'group' });
    /* then a small made-up Sankey (24 items in 4 columns): the Sankey's first call also pays for the browser speeding the code up (about 14 ms at 100 items in Chromium, 8.6 after this), and the app's first Sankey is usually a switch from another view */
    try {
      var sn = [], se = [], sseen = {}, q, a, b;
      for (q = 0; q < 24; q++) sn.push({ id: 's' + q, label: 's' + q, group: 'g' + (q % 3), valence: '', ghost: false, attrs: {} });
      for (q = 1; q < 24; q++) { a = Math.max(0, (Math.floor(q / 6) - 1) * 6) + Math.floor(r() * 6); if (a >= q) a = 0; sseen[a + '>' + q] = 1; se.push({ from: 's' + a, to: 's' + q, label: '', kind: '', weight: 1 + Math.floor(r() * 4), attrs: {} }); }
      for (q = 0; q < 14; q++) { a = Math.floor(r() * 18); b = a + 1 + Math.floor(r() * 5); if (b > 23 || sseen[a + '>' + b]) continue; sseen[a + '>' + b] = 1; se.push({ from: 's' + a, to: 's' + b, label: '', kind: '', weight: 1 + Math.floor(r() * 4), attrs: {} }); }
      API.E.build(API.C.derive({ name: 'warm-sankey', start: 's0', nodes: sn, edges: se }), { view: 'sankey', colorBy: 'group', sk: { color: 'target', opacity: 0.45, labels: 'auto', nodeW: 14, pad: 12, justify: true } });
    } catch (err) { /* the warm-up is only a help */ }
    /* and the nested views (treemap, groups nest): their first big build paid about 250 ms of cold code in the 50,000-item lab (850 ms cold, 600 after a small one) */
    try {
      var gn = [];
      for (i = 0; i < n; i++) gn.push({ id: 'w' + i, label: 'w' + i, group: 'g' + Math.floor(i / per), valence: '', ghost: false, attrs: {} });
      API.E.build(API.C.derive({ name: 'warm-nested', start: null, nodes: gn, edges: edges }), { view: 'treemap' });
    } catch (err2) { /* the warm-up is only a help */ }
    return net;
  }
  /*
   * Helper threads for the separate pieces of a Network map (engine buildPieces). Runs in the engine worker. The page makes the helpers when the
   * worker asks (a worker made inside a worker fails in WebKitGTK) and gives each one a message port to this worker: up to 3 and one fewer than
   * the processor's cores. This thread lays out pieces too, from the small end. Helpers are ended 30 s after their last job, which gives their
   * memory back. Any trouble: the promise fails and the engine lays the pieces out itself (the same picture).
   */
  function helperPool(API) {
    var P = { can: false, ports: [], idle: null, asked: null, made: 0, runs: 0, fail: null };
    P.stop = function () { var had = P.ports.length; P.ports.forEach(function (pt) { try { pt.onmessage = null; pt.close(); } catch (e) { /* gone */ } }); P.ports = []; if (P.idle) clearTimeout(P.idle); P.idle = null; if (had) self.postMessage({ type: 'helpersDone' }); };
    P.got = function (ports, error) {
      var a = P.asked; P.asked = null;
      if (!a) { ports.forEach(function (pt) { try { pt.close(); } catch (e) { /* gone */ } }); return; }
      clearTimeout(a.t);
      if (error || !ports.length) { a.bad(new Error(error || 'no helper threads')); return; }
      ports.forEach(function (pt) { P.ports.push(pt); P.made++; }); a.ok();
    };
    P.need = function (n) {
      if (n <= 0) return Promise.resolve();
      return new Promise(function (ok, bad) {
        P.asked = { ok: ok, bad: bad, t: setTimeout(function () { P.asked = null; bad(new Error('the page did not make helper threads in time')); }, 3000) };
        self.postMessage({ type: 'needHelpers', n: n });
      });
    };
    P.run = function (jobs, EDGE, tun) {
      var cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2, want = Math.min(3, cores - 1, jobs.length);
      if (!P.can || want < 1) return Promise.reject(new Error('no helper threads'));
      if (P.idle) { clearTimeout(P.idle); P.idle = null; }
      P.runs++;
      return P.need(want - P.ports.length).then(function () {
        return new Promise(function (ok, bad) {
          var order = jobs.map(function (j, q) { return q; }).sort(function (a, b) { return jobs[b].inp.k - jobs[a].inp.k || a - b; });
          var res = new Array(jobs.length), lo = 0, hi = order.length, left = jobs.length, dead = false, hs = P.ports.slice(0, want);
          var done = function () { if (--left === 0) { P.fail = null; hs.forEach(function (pt) { pt.onmessage = null; }); P.idle = setTimeout(P.stop, 30000); ok(res); } };
          var fail = function (why) { if (dead) return; dead = true; P.fail = null; P.stop(); bad(new Error(why)); };
          P.fail = fail;   // the page says a helper stopped
          var feed = function (pt) {
            if (dead || lo >= hi) return;
            var q = order[lo++], j = jobs[q];
            pt.onmessage = function (e) { var m = e.data; if (dead) return; if (!m || !m.ok) { fail(m && m.error || 'a helper failed'); return; } res[q] = m.result; done(); feed(pt); };
            pt.postMessage({ type: 'piece', inp: j.inp, draw: j.draw, EDGE: EDGE, tun: tun });
          };
          hs.forEach(feed);
          var mine = function () {   // this thread takes the smallest pieces, one at a time, so helper answers are read in between
            if (dead || lo >= hi) return;
            var q = order[--hi], j = jobs[q];
            try { res[q] = API.E.pieceJob({ inp: j.inp, draw: j.draw, EDGE: EDGE, tun: tun }); } catch (err) { fail(String(err && err.message || err)); return; }
            done(); setTimeout(mine, 0);
          };
          setTimeout(mine, 0);
        });
      });
    };
    return P;
  }
  var WORKER_MAIN = '\nvar warmBuild = ' + warmBuild.toString() + '\nfunction __warm(){warmBuild(__API);}\nvar dispatch = ' + dispatch.toString() + '\nvar helperPool = ' + helperPool.toString() + '\nvar __st={G:null,R:null,ver:-1,P:null,sim:null};function __back(d,b){if(d.same)return b;if(d.at){var a=b.slice();for(var k=0;k<d.at.length;k++)a[d.at[k]]=d.was[k];return a;}return b.slice(0,d.p).concat(d.mid,b.slice(b.length-d.s));}function __parts(g){var o=Object.assign({},g),n=g.nodes,e=g.edges,i,Z=6000,r={n:[],e:[]};o.nodes=[];o.edges=[];r.head=JSON.stringify(o);for(i=0;i<n.length;i+=Z)r.n.push(JSON.stringify(n.slice(i,i+Z)));for(i=0;i<e.length;i+=Z)r.e.push(JSON.stringify(e.slice(i,i+Z)));return r;}var __API={E:NFMEngine,SIM:NFMSim,CHK:NFMCheck,C:NFMColumns,STEER:typeof NFMSteer==="undefined"?null:NFMSteer};var __HP=helperPool(__API);self.onmessage=function(e){var d=e.data;try{' +
    'if(d.type==="port"){var pt=e.ports[0];pt.onmessage=function(m){var r1;try{r1=__API.E.pieceJob(m.data);}catch(er){pt.postMessage({ok:false,error:String(er&&er.message||er)});return;}pt.postMessage({ok:true,result:r1},r1.X&&r1.X.buffer?[r1.X.buffer]:[]);};return;}' +   // in a helper thread: pieces come on the port from the engine worker
    'if(d.type==="helpersOk"){__HP.can=true;__API.pieces=__HP.run;return;}' +
    'if(d.type==="helperPorts"){__HP.got(Array.prototype.slice.call(e.ports||[]),d.error);return;}' +
    'if(d.type==="helperFailed"){if(__HP.fail)__HP.fail("a helper failed ("+(d.error||"error")+")");else __HP.stop();return;}' +
    'if(d.type==="graphLC"){var lg=JSON.parse(d.text);lg.edges=NFMLinkCols.rows(d.lc,lg.nodes);__st.R=lg;__st.G=NFMColumns.derive(lg);__st.ver=d.ver;__st.sim=null;self.postMessage({id:d.id,ok:true,result:true});return;}' +
    'if(d.type==="graph"){if(d.text!==undefined)d.graph=JSON.parse(d.text);__st.R=d.graph;__st.G=NFMColumns.derive(d.graph);__st.ver=d.ver;__st.sim=null;self.postMessage({id:d.id,ok:true,result:true});return;}' +
    'if(d.type==="import"){try{var ir=NFMImport.importAny(d.files,d.opts),ig=ir.graph;if(ir.rows&&ir.delimiter&&d.files.length===1){ir.rowsDropped=true;ir.rows=null;}ir.graph=null;__st.next={R:ig,ver:d.ver};var ipf=null,ix=null,ie=ig.edges,inn=ig.nodes,ipos=new Map(),ik=0,ikinds=new Set(),ifr=null,ito=null;try{if(NFMColumns.derive(ig)===ig)ipf=NFMColumns.profile(ig);}catch(pe){ipf=null;}try{for(ik=0;ik<inn.length;ik++)ipos.set(inn[ik].id,ik);ifr=new Int32Array(ie.length);ito=new Int32Array(ie.length);for(ik=0;ik<ie.length;ik++){var ia=ipos.get(ie[ik].from),ib=ipos.get(ie[ik].to);ifr[ik]=ia===undefined?-1:ia;ito[ik]=ib===undefined?-1:ib;if(ie[ik].kind)ikinds.add(ie[ik].kind);}ix={fi:ifr,ti:ito,kinds:Array.from(ikinds).sort()};}catch(xe){ix=null;}self.postMessage({id:d.id,ok:true,result:{res:ir,parts:__parts(ig),prof:ipf,ix:ix}},ix?[ifr.buffer,ito.buffer]:[]);try{var sg=NFMColumns.derive(ig),spm={G:sg};__API.E.layoutKey(sg,{view:"network"},spm);__st.next.G=sg;__st.next.lh=spm.layoutHash;}catch(se){__st.next.G=null;}}catch(ie){self.postMessage({id:d.id,ok:false,error:String(ie&&ie.message||ie)});}return;}' +   // reads the file here, off the page: the page gets the graph as text (reading text is about a quarter of reading a file)
    'if(d.type==="adopt"){var nx=__st.next;__st.next=null;if(!nx||nx.ver!==d.ver){self.postMessage({id:d.id,ok:true,result:"full"});return;}__st.R=nx.R;__st.G=nx.G||NFMColumns.derive(nx.R);if(nx.G&&nx.lh){__st.layoutHash=nx.lh;__st.layoutHashOf=nx.G;}__st.ver=nx.ver;__st.sim=null;self.postMessage({id:d.id,ok:true,result:true});return;}' +
    'if(d.type==="graphDiff"){if(__st.ver!==d.base||!__st.R){self.postMessage({id:d.id,ok:true,result:"full"});return;}var R=__st.R,g={},k;for(k in d.meta)g[k]=d.meta[k];g.nodes=__back(d.nodes,R.nodes);g.edges=__back(d.edges,R.edges);__st.R=g;__st.G=NFMColumns.derive(g);__st.ver=d.ver;__st.sim=null;self.postMessage({id:d.id,ok:true,result:true});return;}' +   // only what changed since the graph it has (graphDiff below)
    'if(d.type==="handOver"){var hp=e.ports[0];hp.postMessage({graph:__st.R,ver:__st.ver});hp.close();return;}' +   // parking: the graph goes to the keeper thread on a port, never through the page
    'if(d.type==="graphFromPort"){var gp=e.ports[0];gp.onmessage=function(m){gp.close();__st.R=m.data.graph;__st.G=NFMColumns.derive(__st.R);__st.ver=d.ver;__st.sim=null;self.postMessage({id:d.id,ok:true,result:true});};return;}' +
    'if(d.type==="ping"){self.postMessage({id:d.id,ok:true,result:"pong"});return;}' +
    'if(d.type==="warm"){var w0=Date.now();__warm();self.postMessage({id:d.id,ok:true,result:"warm",ms:Date.now()-w0});return;}' +
    'if(d.ver!==__st.ver)throw new Error("The worker has an older copy of the data.");' +
    'var t0=Date.now();var r=dispatch(d,__st,__API);' +
    'var fin=function(r){var tr=[];try{var pk=NFMPack.packResult(r,tr);r=pk;}catch(pe){tr=[];}self.postMessage({id:d.id,ok:true,result:r,ms:Date.now()-t0},tr);};' +   // big layouts travel as typed arrays (src/pack.js); any trouble: send the objects as they are
    'if(r&&typeof r.then==="function")r.then(fin,function(err){self.postMessage({id:d.id,ok:false,error:String(err&&err.message||err)});});else fin(r);' +   // a build with pieces on helpers answers later
    '}catch(err){self.postMessage({id:d.id,ok:false,error:String(err&&err.message||err)});}};';

  function Client(engineSrc, onMain) {
    this.pageSankey = 1501;   /* a Sankey of up to 1,500 items is laid out on the page, not in the helper: the same picture (same engine code), without the hand-over, 0.67 to 0.98 of the first-draw time in 3 browsers; 0 = always the helper */
    this.src = engineSrc; this.onMain = onMain; this.w = null; this.mode = 'starting'; this.seq = 0; this.pending = new Map();
    this.ver = 0; this.graph = null; this.sent = null; this.sentVer = -1; this.queue = null; this.busy = null; this.why = '';
    /* Parking (off unless the page sets parkAfter): when nothing has been asked for parkAfter ms, a big graph's worker is ended, which frees the graph copy and everything else it holds; the next job starts a fresh worker and sends the graph again. */
    this.parkAfter = 0; this.parkMin = 20000; this.parked = false; this.parks = 0; this.unparks = 0; this.unparkMs = 0; this.parkTimer = null; this.holdIf = null; this.keepWarm = false;
    this.warmAfter = 1500; this.warmed = false; this.warmTimer = null;
  }
  /** Tells the worker it may ask for helper threads (for maps of many big pieces), unless there is only one core or helpers are off. */
  Client.prototype.sendHelperSrc = function () {
    try { if (this.helpersOff || ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 1) < 2) return; this.w.postMessage({ type: 'helpersOk' }); } catch (e) { /* no helpers: pieces are laid out in the worker */ }
  };
  /** The worker asked for n helper threads: each is made from the worker's own text and gets one end of a message channel, the worker the other. */
  Client.prototype.makeHelpers = function (n) {
    var self = this, w = this.w, ports = [], url = null;
    if (!w) return;
    this.helpers = this.helpers || [];
    try {
      url = URL.createObjectURL(new Blob([this.src + WORKER_MAIN], { type: 'text/javascript' }));
      for (var i = 0; i < n; i++) {
        var h = new Worker(url), ch = new MessageChannel();
        h.onerror = function (ev) { if (self.w) self.w.postMessage({ type: 'helperFailed', error: ev && ev.message || 'error' }); self.endHelpers(); };
        h.postMessage({ type: 'port' }, [ch.port1]); ports.push(ch.port2); this.helpers.push(h);
      }
      w.postMessage({ type: 'helperPorts' }, ports);
    } catch (err) { this.endHelpers(); try { w.postMessage({ type: 'helperPorts', error: String(err && err.message || err) }); } catch (e) { /* gone */ } }
    if (url) URL.revokeObjectURL(url);
  };
  /** Ends the helper threads (the worker is done with them, or is ending). */
  Client.prototype.endHelpers = function () { (this.helpers || []).forEach(function (h) { try { h.terminate(); } catch (e) { /* gone */ } }); this.helpers = []; };
  Client.prototype.start = function () {
    var self = this;
    return new Promise(function (resolve) {
      var fallback = function (why) { self.mode = 'page'; self.why = why; self.sent = null; if (self.w) { try { self.w.terminate(); } catch (e) { /* gone */ } self.w = null; self.endHelpers(); } resolve(self); };
      try {
        var blob = new Blob([self.src + WORKER_MAIN], { type: 'text/javascript' }), url = URL.createObjectURL(blob);
        self.w = new Worker(url);
        URL.revokeObjectURL(url);
        self.sendHelperSrc();
        self.attach(self.w, function (ev) { fallback('The worker could not start (' + (ev && ev.message || 'blocked') + ').'); });
        var t = setTimeout(function () { if (self.mode === 'starting') fallback('The worker did not answer in time.'); }, 3000);
        self.call({ type: 'ping' }).then(function () { clearTimeout(t); if (self.mode === 'starting') { self.mode = 'worker'; self.armWarm(); resolve(self); } }, function () { clearTimeout(t); fallback('The worker test failed.'); });
      } catch (err) { fallback(String(err && err.message || err)); }
    });
  };
  /** Once, a little after the worker starts, if it is still idle: lay out a small made-up map in it so the first real map does not pay for the browser speeding the layout code up. A real job that arrives first simply does that speeding up itself. */
  Client.prototype.armWarm = function (delay) {
    var self = this;
    if (this.warmed || this.warmTimer || !(this.warmAfter > 0 || delay > 0)) return;
    this.warmTimer = setTimeout(function () {
      self.warmTimer = null;
      if (self.warmed || self.mode !== 'worker' || !self.w || self.parked || self.busy || self.pending.size) return;
      self.warmed = true;
      self.rawCall({ type: 'warm' }).then(function () { /* done */ }, function () { /* the warm-up is only a help */ });
    }, delay || this.warmAfter);
  };
  /** Hooks a worker's events up to this client. startFail is called for an error while the client is still starting. */
  Client.prototype.attach = function (w, startFail) {
    var self = this;
    w.onerror = function (ev) { if (self.mode === 'starting' && startFail) startFail(ev); else self.died('The background engine stopped (' + (ev && ev.message || 'unknown reason') + ').'); };
    w.onmessageerror = function () { if (self.mode !== 'starting') self.died('The background engine sent something the page could not read.'); };
    w.onmessage = function (e) { self.onMsg(e.data); };
  };
  /** The worker died or broke while jobs were out: every job waiting for it fails with a plain-words message (the one running frees the line), and from now on the page does the work itself, as when a worker cannot start. */
  Client.prototype.died = function (why) {
    if (this.mode === 'page') return;
    var self = this, waiting = Array.from(this.pending.values());
    this.mode = 'page'; this.why = why; this.st = null;
    if (this.w) { try { this.w.terminate(); } catch (e) { /* gone */ } this.w = null; } this.sent = null; this.kept = null; this.endHelpers();
    this.pending.clear();
    waiting.forEach(function (p) { if (p.type === 'graph' || p.type === 'graphDiff' || p.type === 'graphFromPort') p.resolve(true); else p.reject(new Error('The background engine stopped, so that step was canceled. Try again: the page will do the work itself now.')); });
  };
  Client.prototype.onMsg = function (d) {
    if (d && d.type === 'needHelpers') { this.makeHelpers(d.n); return; }
    if (d && d.type === 'helpersDone') { this.endHelpers(); return; }
    var p = this.pending.get(d.id);
    if (!p) return;
    this.pending.delete(d.id);
    if (d.ok && d.result !== true && d.result !== 'pong' && d.result !== 'warm' && p.type === 'build' && typeof NFMPack !== 'undefined' && NFMPack.sliceWorth(d.result)) {   /* a big result on a page that builds no code from text: unpacked in slices so the page keeps answering; a newer build drops it */
      var tok = this.buildTok, self = this;
      p.resolve(NFMPack.unpackResultSliced(d.result, function () { return self.buildTok !== tok; }).then(function (L) { return { L: L, ms: d.ms }; }));
      return;
    }
    if (d.ok) p.resolve(d.result === true || d.result === 'pong' || d.result === 'warm' ? d.result : { L: typeof NFMPack !== 'undefined' ? NFMPack.unpackResult(d.result) : d.result, ms: d.ms }); else p.reject(new Error(d.error));
  };
  /** A nested view drawn from the reach alone (L.imp.lite) gets its traffic and choke points a moment after its first picture: asked of the helper, then put on the nodes. */
  Client.prototype.impLate = function (L) {
    var self = this;
    if (!L || !L.imp || !L.imp.lite || !L.nodes) return;
    var tok = L.imp.tok, ver = this.ver;
    setTimeout(function () {
      if (self.ver !== ver) return;
      self.run('impFull', { tok: tok }).then(function (r) {
        var f = r && r.L; if (!f || !f.traffic || self.ver !== ver) return;
        var stub = L.__stub && L.__stub.src === L.nodes ? L.__stub.nodes : null, i, j, n, tr, ch, pg;
        for (i = 0; i < L.nodes.length; i++) {
          n = L.nodes[i]; pg = n.pages; tr = 0; ch = false;
          for (j = 0; pg && j < pg.length; j++) { if (f.traffic[pg[j]] > tr) tr = f.traffic[pg[j]]; if (f.choke[pg[j]]) ch = true; }
          n.traffic = tr; n.choke = ch;
          if (stub && stub[i]) { stub[i].traffic = tr; stub[i].choke = ch; }
        }
        L.imp = f.imp; L.impLate = true;
        if (typeof self.onImp === 'function') self.onImp(L);
      }).catch(function () { /* superseded or gone: the next picture asks again */ });
    }, 0);
  };
  /** A layout that left its link records unmade (L.lazyLinks) gets them made on first use, from this client's graph (the labels). */
  Client.prototype.lazy = function (L) {
    var self = this;
    if (L && L.lazyLinks && typeof NFMEngine !== 'undefined' && NFMEngine.lazyLinks) NFMEngine.lazyLinks(L, function () { return self.graph && self.graph.edges; });
  };
  Client.prototype.call = function (msg) {
    var self = this;
    if (this.parked) return this.unpark().then(function () { return self.call(msg); });
    return this.rawCall(msg);
  };
  Client.prototype.rawCall = function (msg, transfer) {
    var self = this, id;
    if (this.gate && !this.bypass) { return this.gate.then(function () { return self.rawCall(msg, transfer); }); }   /* a big graph is still being turned into text: it goes first */
    id = ++this.seq;
    return new Promise(function (resolve, reject) { self.pending.set(id, { resolve: resolve, reject: reject, type: msg.type }); msg.id = id; try { self.w.postMessage(msg, transfer || []); } catch (err) { self.pending.delete(id); reject(err); } });
  };
  /** What the worker needs to go from graph a (which it has) to graph b: null when sending b whole is the better choice. */
  function graphDiff(a, b) {
    if (typeof NFMUndo === 'undefined' || !a.nodes || !b.nodes || (typeof NFMLinkCols !== 'undefined' && (NFMLinkCols.pending(a) || NFMLinkCols.pending(b))) || !a.edges || !b.edges) return null;
    var n = b.nodes.length + b.edges.length; if (n < 2000) return null;   // small: the whole graph is quick
    var dn = NFMUndo.listDiff(b.nodes, a.nodes), de = NFMUndo.listDiff(b.edges, a.edges);
    var held = function (d) { return d.same ? 0 : d.at ? d.at.length : d.mid.length; };
    if ((held(dn) + held(de)) * 4 >= n) return null;
    var meta = {}; Object.keys(b).forEach(function (k) { if (k !== 'nodes' && k !== 'edges') meta[k] = b[k]; });
    return { meta: meta, nodes: dn, edges: de };
  }
  /**
   * Gives the engine a new graph. Call whenever the data changes.
   * Handing a whole graph to the worker copies every item and link on the page's own thread (structured clone): at 750,000 items and links
   * that held the page 0.7 to 2 s on every change. A change made through the app copies the two lists and replaces only the objects it
   * changes, so when the worker already has the graph before it, only the difference goes (graphDiff): the changed slots, or the stretch
   * between a common start and end. The worker rebuilds the new lists from the ones it has. A big difference, a small graph, or a worker
   * that does not have the graph before gets the whole graph, as before.
   */
  /** A whole graph for the worker, as text: a string is copied at memory speed (the page is held about 35 ms instead of 75-160 ms on 30,000 items) and the worker reads it off the page. */
  var jsonText = JSON.stringify.bind(JSON);   /* kept at load, so a page that swaps JSON.stringify later cannot change what the worker is sent */
  function graphMsg(graph, ver) { return { type: 'graph', text: jsonText(graph), ver: ver }; }
  /** The same text as jsonText(graph), made in slices of 6,000 items or links with the page free in between (one stringify of 190,000 items and 592,086 links held the page 170 ms). */
  function graphTextSliced(g) {
    var keys = Object.keys(g), ki = 0, Z = 6000, parts = [], at = 0, cur = null, ch = new MessageChannel(), first = true;
    return new Promise(function (ok) {
      var out = function (t) { parts.push(t); }, kq;
      var step = function () {
        var t0 = Date.now();
        while (Date.now() - t0 < 8) {   /* about 8 ms a slice */
          if (cur) {
            var a = cur.list;
            if (at < a.length) { var t = jsonText(a.slice(at, at + Z)).slice(1, -1); if (t) out((at ? ',' : '') + t); at += Z; continue; }
            out(']'); cur = null; at = 0; continue;
          }
          if (ki >= keys.length) { ch.port1.onmessage = null; ch.port1.close(); ok('{' + parts.join('') + '}'); return; }
          var k = keys[ki++], v = g[k];
          if ((k === 'nodes' || k === 'edges') && Array.isArray(v)) { out((first ? '' : ',') + jsonText(k) + ':['); first = false; cur = { list: v }; at = 0; continue; }
          var tv = jsonText(v); if (tv === undefined) continue;
          out((first ? '' : ',') + jsonText(k) + ':' + tv); first = false;
        }
        ch.port2.postMessage(0);
      };
      ch.port1.onmessage = step; step();
    });
  }
  /** Sends a whole graph to the worker. A big one is turned into text in slices (graphTextSliced) with the page free in between; every other message to the worker waits until it has gone (this.gate), so the worker still sees the graph before anything that depends on it. */
  Client.prototype.sendWhole = function (call, graph, ver) {
    var self = this, lc = typeof NFMLinkCols !== 'undefined' ? NFMLinkCols.pending(graph) : null, head = graph;
    if (lc) { head = {}; Object.keys(graph).forEach(function (k) { if (k !== 'edges') head[k] = graph[k]; }); }   /* links still columns: the worker gets them as numbers beside the items' text and builds the link rows itself */
    if (!lc && (graph.nodes.length + graph.edges.length < 60000 || typeof MessageChannel !== 'function')) return call(graphMsg(graph, ver));
    var prev = this.gate, res = null, P = graphTextSliced(head).then(function (text) { return prev ? prev.then(function () { return text; }) : text; }).then(function (text) {
      if (self.gate === P) self.gate = null;
      if (!self.w || self.mode === 'page' || self.parked) { res = Promise.resolve(true); return; }   /* the engine ended meanwhile: it gets the graph when it starts again */
      self.bypass = true; try { res = call(lc ? { type: 'graphLC', text: text, lc: lc, ver: ver } : { type: 'graph', text: text, ver: ver }); } finally { self.bypass = false; }
    });
    this.gate = P;
    return P.then(function () { return res; });
  };
  /** The graph read back from the worker's pieces, one short slice at a time with the page free in between (one 90,000-item read held the page 130 ms). */
  function readParts(p) {
    var g = JSON.parse(p.head), list = p.n.map(function (t) { return [g.nodes, t]; }).concat(p.e.map(function (t) { return [g.edges, t]; })), i = 0;
    var ch = typeof MessageChannel === 'function' ? new MessageChannel() : null;
    return new Promise(function (ok) {
      var step = function () {
        if (i >= list.length) { if (ch) { ch.port1.onmessage = null; ch.port1.close(); } ok(g); return; }
        var a = list[i++], v = JSON.parse(a[1]), k, dst = a[0];
        for (k = 0; k < v.length; k++) dst.push(v[k]);
        if (ch) ch.port2.postMessage(0); else setTimeout(step, 0);
      };
      if (ch) { ch.port1.onmessage = step; }
      step();
    });
  }
  /** Reads files in the worker. Resolves to { res, graph } (the graph read back from text), or null when the worker cannot take it (not running, parked, busy starting): the page then reads the files itself. */
  Client.prototype.importFiles = function (files, opts) {
    var self = this;
    if (this.mode !== 'worker' || !this.w || this.parked) return Promise.resolve(null);
    var ver = this.ver + 1;
    return this.rawCall({ type: 'import', files: files, opts: opts, ver: ver }).then(function (r) {
      var q = r.L;
      return readParts(q.parts).then(function (g) { q.res.graph = g; q.res.prof = q.prof || null; q.res.ix = q.ix || null; self.adopt = { graph: g, ver: ver }; return q.res; });
    });
  };
  Client.prototype.setGraph = function (graph) {
    var ad = this.adopt; this.adopt = null;
    if (ad && ad.graph === graph && ad.ver === this.ver + 1 && this.mode === 'worker' && !this.parked) {   // the worker already has this graph (it read the file): one small message makes it the current one
      var me = this, prevSent = this.sent, prevVer = this.sentVer;
      this.graph = graph; this.ver++; this.st = null; this.lastPic = null; this.sent = graph; this.sentVer = this.ver;
      return this.call({ type: 'adopt', ver: this.ver }).then(function (r) { if (r === true || me.sent !== graph) return true; return me.sendWhole(me.call.bind(me), graph, me.ver); });
    }
    this.graph = graph; this.ver++; this.st = null; this.lastPic = null;
    if (this.parked) return Promise.resolve(true);   // the fresh worker gets this graph when the next job starts it
    if (this.mode !== 'worker') return Promise.resolve(true);
    return this.sendGraph(this.call.bind(this));
  };
  /** Sends this.graph to the live worker: the difference from the graph it has (this.sent), or the whole graph. */
  Client.prototype.sendGraph = function (call) {
    var self = this, prev = this.sent, base = this.sentVer, graph = this.graph, ver = this.ver, msg = prev && this.w ? graphDiff(prev, graph) : null;
    this.sent = graph; this.sentVer = ver;
    if (!msg) return this.sendWhole(call, graph, ver);
    msg.type = 'graphDiff'; msg.base = base; msg.ver = ver; this.diffs = (this.diffs || 0) + 1;
    return call(msg).then(function (r) {
      if (r === true || self.sent !== graph) return true;   // applied, or a newer graph went after it
      self.fulls = (self.fulls || 0) + 1;
      return self.sendWhole(call, graph, ver);   // the worker did not have the graph before: the whole graph
    });
  };
  /** Runs a job (build, compare, steer, check, simStart, simRun, simExact, sweep). If a newer request of the same kind arrives while one waits, only the newest waits its turn. */
  Client.prototype.run = function (type, opts, extra) {
    var self = this;
    if (this.parkTimer) { clearTimeout(this.parkTimer); this.parkTimer = null; }
    return new Promise(function (resolve, reject) {
      self.queues = self.queues || {};
      var key = type === 'build' || type === 'compare' || type === 'gpuPiece' || type === 'forcePiece' || type === 'layoutKey' ? 'view' : type;
      if (self.queues[key]) self.queues[key].reject(new Error('superseded'));
      self.queues[key] = { type: type, opts: opts, extra: extra || {}, resolve: resolve, reject: reject };
      self.pump();
    });
  };
  Client.prototype.pump = function () {
    var self = this;
    if (self.busy || !self.queues) return;
    var key = null, order = ['view', 'steer', 'check', 'simStart', 'simRun', 'simExact', 'sweep'], i;
    for (i = 0; i < order.length; i++) if (self.queues[order[i]]) { key = order[i]; break; }
    if (!key) return;
    var job = self.queues[key]; self.queues[key] = null; self.busy = job;
    var done = function () { self.busy = null; self.pump(); if (!self.busy) self.armPark(); };
    var t0 = Date.now(), ver = self.ver, msg = Object.assign({ type: job.type, opts: job.opts, ver: ver }, job.extra);
    if (job.type === 'build' && job.opts && !job.opts.lazyLinks) msg.opts = Object.assign({}, job.opts, { lazyLinks: true });   /* nested views leave the link records for the page to make if something asks */
    if (self.mode === 'worker' && !(job.type === 'build' && job.opts && job.opts.view === 'sankey' && self.graph && self.graph.nodes.length < self.pageSankey && self.mode === 'worker' && self.onMain)) {
      self.call(msg).then(function (r) { r.total = Date.now() - t0; self.lazy(r.L); self.impLate(r.L); r.res = r.L; self.keepWarm = job.type === 'gpuPiece' || !!(r.L && r.L.rough); job.resolve(r); }, function (err) { job.reject(err); }).then(done);
    } else {
      setTimeout(function () {
        try {
          self.pageRuns = (self.pageRuns || 0) + 1;
          var E = self.onMain(), API = { E: E, SIM: NFMSim, CHK: NFMCheck, C: NFMColumns, STEER: typeof NFMSteer === 'undefined' ? null : NFMSteer };
          if (!self.st || self.st.ver !== ver) self.st = { G: NFMColumns.derive(self.graph), ver: ver, P: null, sim: null };
          var r = dispatch(msg, self.st, API); self.lazy(r); self.impLate(r); job.resolve({ L: r, res: r, ms: Date.now() - t0, total: Date.now() - t0 });
        } catch (err) { job.reject(err); }
        done();
      }, 0);
    }
  };
  /** Starts the idle timer; when it fires, park() runs. */
  Client.prototype.armPark = function () {
    var self = this;
    if (this.parkTimer) { clearTimeout(this.parkTimer); this.parkTimer = null; }
    if (!(this.parkAfter > 0) || this.mode !== 'worker' || this.parked) return;
    this.parkTimer = setTimeout(function () { self.parkTimer = null; self.park(); }, this.parkAfter);
  };
  /** Ends the worker if nothing needs it: no job out or waiting, holdIf() (set by the page) not true, no rough picture waiting to be finished, and a graph big enough (parkMin items) to be worth it. Returns true when it parked. */
  Client.prototype.park = function () {
    var q = this.queues, k;
    if (this.mode !== 'worker' || !this.w || this.parked || this.busy || this.pending.size || this.keepWarm || (this.holdIf && this.holdIf())) return false;
    if (q) for (k in q) if (q[k]) return false;
    if (!this.graph || !this.graph.nodes || this.graph.nodes.length < this.parkMin) return false;
    var w = this.w, self = this;
    this.endHelpers(); this.w = null; this.parked = true; this.parks++; this.kept = null;
    /* With a keeper (set by the page), the worker's graph is packed off the page before the worker ends: it goes to the keeper's thread on
       a port and comes back as bytes, so the restart needs no copy of the whole graph on the page's thread. */
    if (this.keeper && this.sent && typeof MessageChannel === 'function') {
      var from = this.sent, fromVer = this.sentVer, ch = new MessageChannel(), end = function () { try { w.terminate(); } catch (e) { /* gone */ } };
      /* The worker is asked for its graph only once the keeper's thread has its end of the channel: in Firefox, messages that reach a port
         still on the page are lost when that port then moves to another thread (a small graph arrived that fast, and the keep never ended).
         A keep that has not ended in 20 s is given up (the restart then sends the whole graph, as without a keeper). */
      var keep = new Promise(function (ok, bad) {
        Promise.resolve(self.keeper.keep(ch.port2, function () { w.postMessage({ type: 'handOver' }, [ch.port1]); })).then(ok, bad);
        setTimeout(function () { bad(new Error('keep timed out')); }, 20000);
      });
      this.keepP = keep.then(function (bytes) { end(); if (self.parked && !self.w) self.kept = { bytes: bytes, from: from, ver: fromVer }; }, function () { end(); })
        .then(function () { self.keepP = null; });
    } else { try { w.terminate(); } catch (e) { /* gone already */ } }
    this.sent = null;
    return true;
  };
  /** Starts a fresh worker and gives it the graph again (called by the next job). */
  Client.prototype.unpark = function () {
    var self = this;
    if (this.unparkP) return this.unparkP;
    var t0 = Date.now();
    this.unparkP = new Promise(function (resolve, reject) {
      var fail = function (why) { self.unparkP = null; self.parked = false; self.died(why); reject(new Error(why)); };
      try {
        var blob = new Blob([self.src + WORKER_MAIN], { type: 'text/javascript' }), url = URL.createObjectURL(blob);
        self.w = new Worker(url);
        URL.revokeObjectURL(url);
        self.sendHelperSrc();
        self.attach(self.w);
        self.parked = false;
        var raw = self.rawCall.bind(self), done = function () { self.unparkMs = Date.now() - t0; self.unparks++; self.unparkP = null; resolve(true); };
        var whole = function () { self.sent = null; return self.sendGraph(raw); };
        (self.keepP || Promise.resolve()).then(function () {
          var kept = self.kept; self.kept = null;
          if (!kept || !self.keeper || (kept.from !== self.graph && !graphDiff(kept.from, self.graph))) return whole();   // nothing kept, or the data changed too much since
          var ch = new MessageChannel();
          return Promise.all([raw({ type: 'graphFromPort', ver: kept.ver }, [ch.port1]), self.keeper.give(kept.bytes, ch.port2)]).then(function () {
            self.sent = kept.from; self.sentVer = kept.ver; self.fromKept = (self.fromKept || 0) + 1;
            return kept.from === self.graph ? true : self.sendGraph(raw);   // changes made while parked go as a difference
          }, function () {   /* the keeper failed: the worker's wait for the port is dropped and the whole graph goes, as before */
            self.pending.forEach(function (p, id) { if (p.type === 'graphFromPort') { self.pending.delete(id); p.resolve(true); } });
            return whole();
          });
        }).then(done, function (err) { fail('The background engine could not restart (' + (err && err.message || err) + ').'); });
      } catch (err) { fail('The background engine could not restart (' + String(err && err.message || err) + ').'); }
    });
    return this.unparkP;
  };
  /** Cancels a running Monte Carlo simulation (it simply stops being asked for more). */
  /** Start-up test of the graphics card, once (resolves the card record: { state: 'ready' | 'none', max, info, why, layout }). Needs NFMGpuStress on the page. */
  Client.prototype.cardProbe = function () {
    var self = this;
    if (!this.cardP) this.cardP = (typeof NFMGpuStress === 'undefined' ? Promise.resolve({ state: 'none', why: 'No graphics-card code on this page.' }) : NFMGpuStress.probe()).then(function (c) { self.card = c; if (c.state === 'ready' && self.tune && self.tune.card) c.prof = self.tune.card; if (c.state === 'none') { self.cardWhy = c.why || ''; if (c.retry && (self.probeTries = (self.probeTries || 0) + 1) < 3) self.cardP = null; } return c; });   // a card that was only slow to answer is asked again next time
    return this.cardP;
  };
  /** What advice text and builds may assume right now: { max } when the card passed its test (and the tuning test, if it ran, did not rule it out), otherwise null. */
  Client.prototype.cardInfo = function () { return this.card && this.card.state === 'ready' && !(this.tune && this.tune.card && this.tune.card.use === false) ? { max: this.card.max, info: this.card.info, min: this.tune && this.tune.card && this.tune.card.minItems || 0 } : null; };
  /** Saved results of the tuning test (or null): the page sets this at start-up and after a test. */
  Client.prototype.setTune = function (t) { this.tune = t || null; if (this.card && this.card.state === 'ready') this.card.prof = t && t.card || null; };
  /** Builds a map: from the browser's saved pictures when the same map was laid out before, with the graphics card for "Distances, best quality" on a big piece, otherwise on the processor. */
  Client.prototype.build = function (opts, onPreview) {
    var self = this, p = this.build1(opts, onPreview);
    /* A big Network map in view: test the graphics card once now, after the picture is made, so that switching to Force later does not wait for the test (about a second on a phone). The test is the same one buildForce would run, and its answer is kept. */
    if (opts && opts.view === 'network' && opts.arrange !== 'force' && !opts.previewOnly && this.graph && this.graph.nodes.length >= (this.forceMin || 20000) && !this.cardP && !this.cardOff && !this.forceOff && typeof NFMGpuStress !== 'undefined') {
      p.then(function () { if (self.cardP) return; var go = function () { if (!self.cardP) self.cardProbe(); }; if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 500); }, function () { /* a stopped build: nothing to warm */ });
    }
    return p;
  };
  Client.prototype.build1 = function (opts, onPreview) {
    var self = this, tok = this.buildTok = (this.buildTok || 0) + 1, big = false, E = null;
    try { E = this.onMain(); big = opts && opts.arrange === 'stressBest' && this.graph && this.graph.nodes.length > E.stressTuning.fullMax && !this.cardOff && !(this.tune && this.tune.card && this.tune.card.use === false) && !(this.card && this.card.state !== 'ready'); } catch (e) { big = false; }
    if (!big) {
      var St = this.store, Tn0 = E && E.stressTuning;
      /* Saved layouts: a Network map of a few thousand items or more that was laid out before is put back from the browser's storage (nothing is sent anywhere); a new one is laid out as usual and then saved. */
      /* The last finished picture is also kept here, in memory, for the open map only (St or not): a change that moves nothing (a color, a link
       * width, labels) gets the same key and puts the same places back instead of laying the map out again. A new graph drops it (setGraph). */
      if (E && opts && opts.view === 'network' && !opts.previewOnly && !opts.gpuPicture && !opts.saved && this.graph && this.graph.nodes.length >= (this.storeMin || 1500) && /^(stress|stressBest|force|radial|closeness)$/.test(opts.arrange || 'stress')) {
        var gone = function () { if (tok !== self.buildTok) throw new Error('superseded'); };
        var ver0 = this.ver, keep = function (rec) { if (rec && self.ver === ver0) self.lastPic = { ver: ver0, rec: rec }; };
        return this.run('layoutKey', opts).then(function (kr) {
          gone();
          var key = kr && kr.L && kr.L.layoutKey;
          if (!key) return self.buildPlain(opts, onPreview, tok, Tn0, false);
          var mem = self.lastPic && self.lastPic.ver === ver0 && self.lastPic.rec.key === key ? self.lastPic.rec : null;
          return (mem ? Promise.resolve(mem) : St ? St.get(key) : Promise.resolve(null)).then(function (rec) {
            gone();
            if (rec) { keep(rec); return self.run('build', Object.assign({}, opts, { saved: rec, saveKey: key })).then(function (r) { r.fromSaved = !!(r.L && r.L.fromSaved); r.fromMemory = !!mem && r.fromSaved; return r; }); }
            return self.buildPlain(Object.assign({}, opts, { saveKey: key }), onPreview, tok, Tn0, true).then(function (r) { if (r && r.L && r.L.saveLayout) { keep(r.L.saveLayout); if (St) St.put(r.L.saveLayout.key, r.L.saveLayout); } return r; });
          });
        }, function (err) { if (err && err.message === 'superseded') throw err; return self.buildPlain(opts, onPreview, tok, Tn0, false); });
      }
      return this.buildPlain(opts, onPreview, tok, Tn0, false);
    }
    return this.buildBig(opts, tok, E);
  };
  /** The Force arrangement of a big map: the card does the rounds when its own timing says it beats the engine on this device, the engine does the rest. Any problem: the processor does it as before. */
  Client.prototype.buildForce = function (opts, onPreview, tok, Tn, wantSave) {
    var self = this, FM = this.forceMin || 20000, plain = function () { if (tok !== self.buildTok) throw new Error('superseded'); return self.buildPlain(opts, onPreview, tok, Tn, wantSave, true); };
    return this.cardProbe().then(function (card) {
      if (tok !== self.buildTok) throw new Error('superseded');
      if (card.state !== 'ready' || !card.force) return plain();
      return self.run('forcePiece', opts, { min: FM }).then(function (r) {
        if (tok !== self.buildTok) throw new Error('superseded');
        var cap = r.L && r.L.forcePiece;
        if (!cap) return plain();
        var t0 = Date.now();
        /* the engine's own time for these rounds is about 5 microseconds an item a round on every device measured (phone and laptop, 100,000 and 200,000 items); the card has to be clearly faster */
        return card.force(cap, { budgetMs: cap.k * cap.iters * (self.forceCost || 0.004) }).then(function (res) {
          if (tok !== self.buildTok) throw new Error('superseded');
          if (!res || res.error || res.stopped) { self.forceWhy = res && (res.error || (res.stopped ? 'slower than the engine on this device' : '')) || 'no answer'; if (res && res.error && /lost|adapter|memory/i.test(res.error)) self.forceOff = true; return plain(); }
          var o2 = Object.assign({}, opts, { forcePicture: { k: cap.k, pairs: cap.pairs.length, X: res.X } });
          return self.run('build', o2).then(function (b) { b.cardForce = { ms: Date.now() - t0, k: cap.k, rounds: cap.iters, info: card.info }; self.forceWhy = ''; return b; });
        });
      });
    }).catch(function (err) {
      if (err && err.message === 'superseded') throw err;
      self.forceWhy = String(err && err.message || err).slice(0, 160); self.forceOff = true;
      return plain();
    });
  };
  /** The ordinary build: a big Network map first gets a rough picture, then the finished build. wantSave asks the engine to hand back the finished picture so the page can keep it. */
  Client.prototype.buildPlain = function (opts, onPreview, tok, Tn, wantSave, noCard) {
    var self = this;
    if (!noCard && opts && opts.view === 'network' && opts.arrange === 'force' && !opts.previewOnly && this.graph && this.graph.nodes.length >= (this.forceMin || 20000) && !this.forceOff && !this.cardOff && !(this.tune && this.tune.card && this.tune.card.use === false) && !(this.card && this.card.state !== 'ready') && typeof NFMGpuStress !== 'undefined') return this.buildForce(opts, onPreview, tok, Tn, wantSave);
    if (wantSave) opts = Object.assign({}, opts, { wantSave: true });
    /* A big Network map first gets a rough picture (the start of the layout, grown back but not yet polished or cleaned of touching items), handed to onPreview; the finished build follows and continues from it. */
    if (!onPreview || !Tn || !opts || opts.view !== 'network' || opts.arrange !== 'stress' || !this.graph || this.graph.nodes.length < Tn.previewMin) return this.run('build', opts);
    return this.run('build', Object.assign({}, opts, { previewOnly: true })).then(function (r) {
      if (!r.L || !r.L.rough) return r;   // nothing to polish later: this already is the finished picture
      if (tok !== self.buildTok) throw new Error('superseded');
      var fin = self.run('build', opts);   // the finished build is sent to the worker first (on the next turn, once this job is marked done), so it runs while the page makes and draws the rough picture
      setTimeout(function () { if (tok !== self.buildTok) return; try { onPreview(r); } catch (err) { /* a preview that cannot be shown must not stop the real build */ } }, 0);
      return fin;
    });
  };
  /** "Distances, best quality" on a big piece: the card makes the picture, the engine finishes it. Any problem: the processor does it as before. */
  Client.prototype.buildBig = function (opts, tok, E) {
    var self = this;
    var stale = function () { return tok !== self.buildTok; }, plain = function () { if (stale()) throw new Error('superseded'); return self.run('build', opts); };
    return this.cardProbe().then(function (card) {
      if (stale()) throw new Error('superseded');
      if (card.state !== 'ready') return self.run('build', opts);
      return self.run('gpuPiece', opts).then(function (r) {
        if (stale()) throw new Error('superseded');
        var cap = r.L && r.L.gpuPiece;
        if (!cap || cap.k <= E.stressTuning.fullMax || cap.k > card.max || (self.tune && self.tune.card && cap.k < (self.tune.card.minItems || 0))) return self.run('build', opts);
        var t0 = Date.now();
        return card.layout(cap).then(function (res) {
          if (stale()) throw new Error('superseded');
          if (!res || res.error) { self.cardWhy = res && res.error || 'no answer'; if (res && (res.oom || res.insane || res.thrown || /lost|adapter/i.test(res.error))) self.cardOff = true; return self.run('build', opts); }
          var o2 = Object.assign({}, opts, { gpuPicture: { k: cap.k, X: res.X } });
          return self.run('build', o2).then(function (b) { b.card = { ms: Date.now() - t0, k: cap.k, method: res.method === 'sgd' ? 'parallel pair sweeps' : 'majorization steps', info: card.info }; self.cardWhy = ''; return b; });
        });
      });
    }).catch(function (err) {
      if (err && err.message === 'superseded') throw err;
      self.cardWhy = String(err && err.message || err).slice(0, 160); self.cardOff = true;
      return plain();
    });
  };
  Client.prototype.compare = function (opts) { return this.run('compare', opts); };
  Client.prototype.check = function (opts) { return this.run('check', opts || {}); };
  Client.prototype.simStart = function (spec, prep) { return this.run('simStart', null, { spec: spec, prep: prep }); };
  Client.prototype.simRun = function (trials, budgetMs) { return this.run('simRun', null, { trials: trials, budgetMs: budgetMs }); };
  Client.prototype.simExact = function (spec, prep) { return this.run('simExact', null, { spec: spec, prep: prep }); };
  Client.prototype.sweep = function (spec, prep, sweep) { return this.run('sweep', null, { spec: spec, prep: prep, sweep: sweep }); };
  return { Client: Client, workerMain: WORKER_MAIN };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NFMEngineClient;
