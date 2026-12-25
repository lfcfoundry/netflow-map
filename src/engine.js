/*!
 * Netflow Map engine: pure functions, no page, no DOM. Runs on the main thread or inside a worker.
 * Copyright (c) 2026 LFC Foundry. MIT License.
 *
 * Starts from the layered / arc / matrix / shape drawings, choke points, traffic and drawing scores of the Story Editor's
 * map (story-editor/editor/maplayout.js, MIT, copied and generalized; there is no dependency on it) and adds:
 *   - typed-array graph storage (compressed rows), so a big network is a few flat arrays
 *   - choke points as a dominator tree (Cooper-Harvey-Kennedy), same answers as the editor's remove-and-search rule, much faster
 *   - traffic in log space (no overflow on thousands of stacked split-and-rejoin diamonds)
 *   - exact odds and busyness from an absorbing Markov chain (no dice), plus seeded simulated players for "first" and "curious"
 *   - no recursion (the editor's depth-first walk overflowed on a chain of ~4,000 pages)
 *   - a stress-SGD "network" layout for data that is not a story, with overlap removal and component packing
 *   - quick groups by label propagation, for data that carries no group column
 */
var NFMEngine = (function () {
  'use strict';
  var C = typeof NFMColumns !== 'undefined' ? NFMColumns : require('./columns.js');
  var GWalk = typeof GraphWalk !== 'undefined' ? GraphWalk : require('../vendor/graph-walk.js');   /* breadth-first distances and loop marking (JS-modules graph-walk) */
  var SK = typeof NetflowSankey !== 'undefined' ? NetflowSankey : (typeof require === 'function' ? require('../vendor/netflow-sankey.js') : null);
  var MAP_W = 176, MAP_H = 56;
  var MAX_STOPS = 250000;   /* the largest layered drawing (pages plus the stand-in stops on long links) the Flow, Down, Spine and Lanes views will build; the module's own limit is 90,000. About 6,500 pages of a 3-links-per-page map: layout 0.6 s in the worker, 100 MB */
  var LN10 = Math.LN10;

  /* ---------------------------------------------------------------- small tools */
  function mulberry32(seed) {
    var s = seed | 0;
    var f = function () {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.state = function (v) { if (v !== undefined) s = v | 0; return s; };   // read or set where the random run stands (the early preview resumes from it)
    return f;
  }
  function lse(a, b) {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    return a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
  }
  function now() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  }

  /* ---------------------------------------------------------------- 1. the graph in flat arrays */
  /**
   * graph: { nodes: [{id, label, group, valence, attrs}], edges: [{from, to, label, weight, kind}], start }
   * opts:  block (ids taken out: "what if this page were gone"), hideKinds (edge kinds taken out), start, weights (bool)
   */
  function prepare(graph, opts) {
    opts = opts || {};
    var block = new Set(opts.block || []), hide = new Set(opts.hideKinds || []), keep = opts.keep ? new Set(opts.keep) : null, efs = (opts.edgeFacets && opts.edgeFacets.length ? opts.edgeFacets : opts.edgeFacet ? [opts.edgeFacet] : []).filter(function (x) { return x && x.col; });   /* the panel offers two link filters: an edge stays only when it passes every one */
    var nodes = [], index = new Map(), no = [];
    for (var i = 0; i < graph.nodes.length; i++) {
      var nd = graph.nodes[i];
      if (block.has(nd.id) || (keep && !keep.has(nd.id))) continue;
      index.set(nd.id, nodes.length);
      nodes.push(nd); no.push(i);
    }
    var n = nodes.length;
    var ME = graph.edges.length, f = new Int32Array(ME), t = new Int32Array(ME), w = new Float64Array(ME), eo = new Int32Array(ME), rw = new Float64Array(ME), m = 0, me = opts.minEdge && opts.minEdge.ch ? opts.minEdge : null, st = opts.state, stEdges = null;
    for (var k = 0; k < graph.edges.length; k++) {
      var e = graph.edges[k];
      if (hide.has(e.kind || '')) continue;
      var efOut = false; for (var fi = 0; fi < efs.length; fi++) if (efs[fi].values.indexOf(C.catOf(e, 'col:' + efs[fi].col)) < 0) { efOut = true; break; }
      if (efOut) continue;
      var a = index.get(e.from), b = index.get(e.to);
      if (a === undefined || b === undefined) continue;
      if (me) { var mv = C.numOf(e, me.ch); if (mv === mv && mv < me.min) continue; }
      var wt = Number(e.weight), gone = false, none = e.weight === null || e.weight === '';
      if (st !== undefined && st !== null && e.vals) {
        var sv = e.vals[st];
        if (sv === null || sv === undefined || !(sv > 0)) { if (opts.onlyPresent) continue; sv = 0; gone = true; }
        wt = sv; none = false;
        if (!stEdges) stEdges = graph.edges.slice();
        stEdges[k] = Object.assign({}, e, { weight: sv, absent: gone });
      }
      f[m] = a; t[m] = b; eo[m] = k;
      rw[m] = isFinite(wt) ? wt : 1;
      w[m] = opts.weights && !none && isFinite(wt) && wt >= 0 ? wt : 1;   /* 0 means nobody goes that way; no weight at all, or one below 0, counts as 1 */
      m++;
    }
    var P = {
      n: n, m: m, nodes: nodes, index: index, norig: Int32Array.from(no), rw: rw.slice(0, m),
      from: f.slice(0, m), to: t.slice(0, m), w: w.slice(0, m), eorig: eo.slice(0, m),
      outStart: new Int32Array(n + 1), outEdge: new Int32Array(m), inStart: new Int32Array(n + 1), inEdge: new Int32Array(m),
      valence: new Int8Array(n), edges: stEdges || graph.edges, stated: !!stEdges
    };
    var i2;
    for (i2 = 0; i2 < m; i2++) { P.outStart[P.from[i2] + 1]++; P.inStart[P.to[i2] + 1]++; }
    for (i2 = 0; i2 < n; i2++) { P.outStart[i2 + 1] += P.outStart[i2]; P.inStart[i2 + 1] += P.inStart[i2]; }
    var oc = P.outStart.slice(0, n), ic = P.inStart.slice(0, n);
    for (i2 = 0; i2 < m; i2++) { P.outEdge[oc[P.from[i2]]++] = i2; P.inEdge[ic[P.to[i2]]++] = i2; }
    for (i2 = 0; i2 < n; i2++) {
      var v = nodes[i2].valence;
      P.valence[i2] = v === 'good' ? 1 : v === 'bad' ? 2 : v === 'neutral' ? 3 : 0;
    }
    var want = opts.start !== undefined && opts.start !== null ? opts.start : graph.start;
    var hint = opts.saved && opts.saved.startId;   /* a saved layout of the same map (same fingerprint) remembers which start item autoStart picked, so it is not worked out again */
    P.start = index.has(want) ? index.get(want) : hint && index.has(hint) ? index.get(hint) : autoStart(P);
    P.autoStart = !index.has(want);
    return P;
  }
  function outdeg(P, v) { return P.outStart[v + 1] - P.outStart[v]; }
  function indeg(P, v) { return P.inStart[v + 1] - P.inStart[v]; }

  /** Breadth-first distances from `root` (never entering `skip`); -1 where not reached. The walk lives in the JS-modules graph-walk. */
  function bfs(P, root, skip) { return GWalk.bfs(P, root, skip); }
  /** The best place to start when the data does not say: a node nothing points to that reaches the most, else the busiest node. */
  function autoStart(P) {
    if (!P.n) return -1;
    var cands = [], i;
    for (i = 0; i < P.n; i++) {
      var inn = 0;
      for (var k = P.inStart[i]; k < P.inStart[i + 1]; k++) if (P.from[P.inEdge[k]] !== i) inn++;
      if (!inn && outdeg(P, i)) cands.push(i);
    }
    if (!cands.length) for (i = 0; i < P.n; i++) cands.push(i);
    cands.sort(function (a, b) { return outdeg(P, b) - outdeg(P, a) || a - b; });
    var best = cands[0], bestN = -1;
    {
      var d0 = bfs(P, cands[0], -1), c0 = 0;
      for (var j0 = 0; j0 < P.n; j0++) if (d0[j0] >= 0) c0++;
      if (c0 === P.n) return cands[0];   /* reaches everything: no later one can reach more, and ties keep the first */
    }
    /* How many items each of the first 40 candidates reaches, all at once: every item keeps one bit per candidate (two 32-bit words) and bits flow along the arrows
     * until nothing changes. The counts are the ones a search from each candidate alone gives. */
    var nc = Math.min(cands.length, 40), lo = new Int32Array(P.n), hi = new Int32Array(P.n), inq = new Uint8Array(P.n), q = new Int32Array(P.n), qh = 0, qt = 0, qn = 0, counts = new Int32Array(nc), n = P.n;
    for (i = 0; i < nc; i++) { var cv = cands[i]; if (i < 32) lo[cv] |= 1 << i; else hi[cv] |= 1 << (i - 32); if (!inq[cv]) { inq[cv] = 1; q[qt++] = cv; if (qt === n) qt = 0; qn++; } }
    while (qn) {
      var v = q[qh++]; if (qh === n) qh = 0; qn--; inq[v] = 0;
      var vl = lo[v], vh = hi[v];
      for (var k2 = P.outStart[v]; k2 < P.outStart[v + 1]; k2++) {
        var w = P.to[P.outEdge[k2]], nl = lo[w] | vl, nh = hi[w] | vh;
        if (nl !== lo[w] || nh !== hi[w]) { lo[w] = nl; hi[w] = nh; if (!inq[w]) { inq[w] = 1; q[qt++] = w; if (qt === n) qt = 0; qn++; } }
      }
    }
    for (var j = 0; j < n; j++) { var bl = lo[j], bh = hi[j]; while (bl) { counts[31 - Math.clz32(bl & -bl)]++; bl &= bl - 1; } while (bh) { counts[63 - Math.clz32(bh & -bh)]++; bh &= bh - 1; } }
    for (i = 0; i < nc; i++) if (counts[i] > bestN) { bestN = counts[i]; best = cands[i]; }
    return best;
  }

  /* ---------------------------------------------------------------- 2. choke points and traffic */
  /**
   * Goal: the nodes marked good; else terminals not marked bad; else every terminal; else the farthest nodes.
   * A choke point is a node every route from the start to the goal must pass: a strict dominator of a virtual sink that
   * every goal points to (Cooper, Harvey, Kennedy 2001). The start always counts.
   * Traffic: the share of all routes (loops dropped) through a node, kept as logs so it never overflows.
   */
  /** Reach only (the BFS depth every view reads): no traffic, choke points, goals or spine. Big nested views draw from this first; impFull fills the rest in right after the first picture. */
  function importanceLite(P) {
    var n = P.n, depth = bfs(P, P.start, -1), res = { choke: new Uint8Array(n), traffic: new Float64Array(n), depth: depth, goal: [], goalKind: '', spine: [], routesLog10: 0, reached: 0, lite: true }, i;
    for (i = 0; i < n; i++) if (depth[i] >= 0) res.reached++;
    return res;
  }
  var IMPTOK = 0;
  /** The full importance answers for the map a lite build was made from (hold is the caller's cache holder; tok names that build). Null when the graph has moved on. */
  function impFull(hold, tok) {
    if (!hold || !hold.piImp || !hold.piP || hold.piTok !== tok) return null;
    var P = hold.piP, imp = hold.piImp;
    if (imp.lite) { imp = hold.piImp = importance(P); }
    return { traffic: imp.traffic, choke: imp.choke, imp: { goal: imp.goal.map(function (v) { return P.nodes[v].id; }), goalKind: imp.goalKind, spine: imp.spine.map(function (v) { return P.nodes[v].id; }), routesLog10: imp.routesLog10, reached: imp.reached, chokeCount: imp.spine.length } };
  }
  function importance(P) {
    var n = P.n, start = P.start, depth = bfs(P, start, -1);
    var res = { choke: new Uint8Array(n), traffic: new Float64Array(n), depth: depth, goal: [], goalKind: '', spine: [], routesLog10: 0, reached: 0 };
    if (start < 0) return res;
    var i, reached = [];
    for (i = 0; i < n; i++) if (depth[i] >= 0) reached.push(i);
    res.reached = reached.length;
    var term = function (v) { return outdeg(P, v) === 0; };
    var goal = reached.filter(function (v) { return P.valence[v] === 1; });
    res.goalKind = 'marked good';
    if (!goal.length) { goal = reached.filter(function (v) { return term(v) && P.valence[v] !== 2; }); res.goalKind = 'ends'; }
    if (!goal.length) { goal = reached.filter(term); res.goalKind = 'all ends'; }
    if (!goal.length) {
      var md = 0;
      reached.forEach(function (v) { if (depth[v] > md) md = depth[v]; });
      goal = reached.filter(function (v) { return depth[v] === md; });
      res.goalKind = 'farthest nodes';
    }
    res.goal = goal;
    res.choke[start] = 1;
    /* --- dominators of the sink S (index n), iterative, no recursion --- */
    var S = n, isGoal = new Uint8Array(n + 1);
    goal.forEach(function (v) { isGoal[v] = 1; });
    var seen = new Uint8Array(n + 1), stack = new Int32Array(n + 2), it = new Int32Array(n + 1), po = new Int32Array(n + 1).fill(-1), order = [];
    var sp = 0; stack[sp++] = start; seen[start] = 1;
    while (sp) {
      var v = stack[sp - 1], od = v === S ? 0 : outdeg(P, v), deg = od + (v !== S && isGoal[v] ? 1 : 0), kk = it[v];
      if (kk < deg) {
        it[v]++;
        var w = kk < od ? P.to[P.outEdge[P.outStart[v] + kk]] : S;
        if (!seen[w]) { seen[w] = 1; stack[sp++] = w; }
      } else { po[v] = order.length; order.push(v); sp--; }
    }
    var idom = new Int32Array(n + 1).fill(-1);
    idom[start] = start;
    var meet = function (p, ni) {   // the nearest shared dominator of p and what was found so far
      if (!seen[p] || idom[p] < 0) return ni;
      if (ni < 0) return p;
      var x = p, y = ni;
      while (x !== y) {
        while (po[x] < po[y]) x = idom[x];
        while (po[y] < po[x]) y = idom[y];
      }
      return x;
    };
    var changed = true, guard = 0;
    while (changed && guard++ < 60) {
      changed = false;
      for (var oi = order.length - 1; oi >= 0; oi--) {
        var b = order[oi];
        if (b === start) continue;
        var ni = -1, q;   // no helper function per item: the same merges in the same order
        if (b === S) { for (q = 0; q < goal.length; q++) ni = meet(goal[q], ni); }
        else for (q = P.inStart[b]; q < P.inStart[b + 1]; q++) ni = meet(P.from[P.inEdge[q]], ni);
        if (ni !== idom[b]) { idom[b] = ni; changed = true; }
      }
    }
    if (seen[S] && idom[S] >= 0) {
      var x2 = idom[S], hops = 0;
      while (x2 !== start && x2 >= 0 && x2 < n && hops++ <= n) { res.choke[x2] = 1; x2 = idom[x2]; }
    }
    res.spine = reached.filter(function (v) { return res.choke[v]; }).sort(function (a, b) { return depth[a] - depth[b] || a - b; });
    res.idom = idom; res.rpo = order.filter(function (v) { return v < n; }).reverse();   /* the dominator tree, parents before children (the shape view reads it) */
    /* --- traffic: drop arrows that loop back (iterative depth-first), then count routes in log space --- */
    var walk = GWalk.loops(P, start), keep = walk.keep, post = walk.post;
    var lin = new Float64Array(n).fill(-Infinity), lout = new Float64Array(n).fill(-Infinity), pi, pv, pk;
    lin[start] = 0;
    for (pi = post.length - 1; pi >= 0; pi--) {
      pv = post[pi];
      for (pk = P.outStart[pv]; pk < P.outStart[pv + 1]; pk++) {
        var ee = P.outEdge[pk];
        if (keep[ee]) lin[P.to[ee]] = lse(lin[P.to[ee]], lin[pv]);
      }
    }
    for (pi = 0; pi < post.length; pi++) {
      pv = post[pi];
      var acc = -Infinity, any = false;
      for (pk = P.outStart[pv]; pk < P.outStart[pv + 1]; pk++) {
        var e3 = P.outEdge[pk];
        if (keep[e3]) { any = true; acc = lse(acc, lout[P.to[e3]]); }
      }
      lout[pv] = any ? acc : 0;
    }
    var mx = -Infinity;
    post.forEach(function (v3) { var s = lin[v3] + lout[v3]; if (s > mx) mx = s; });
    post.forEach(function (v3) { res.traffic[v3] = isFinite(mx) ? Math.exp(lin[v3] + lout[v3] - mx) : 0; });
    res.routesLog10 = isFinite(lout[start]) ? lout[start] / LN10 : 0;
    return res;
  }

  /* ---------------------------------------------------------------- 3. simulated players */
  /**
   * Exact: a random walker who picks among a node's arrows equally (or by weight) is an absorbing Markov chain, so the odds of each
   * ending and the expected visits are computed, not sampled. Same 400-step cap as the editor's simulated players.
   * Returns per node: pGood/pBad/pNeutral (chance of that ending from here), visits (expected visits per player), and per arrow: moves.
   */
  function flowExact(P, imp, o) {
    var r = absorb(P, imp, o, function (i) { return P.valence[i] === 1 ? 0 : P.valence[i] === 2 ? 1 : 2; }, 3);
    var n = P.n, pg = new Float64Array(n), pb = new Float64Array(n), pn = new Float64Array(n);
    for (var i = 0; i < n; i++) { pg[i] = r.c[i * 3]; pb[i] = r.c[i * 3 + 1]; pn[i] = r.c[i * 3 + 2]; }
    var oc = { good: r.start[0], bad: r.start[1], neutral: r.start[2], stuck: 0 };
    oc.stuck = Math.max(0, 1 - oc.good - oc.bad - oc.neutral);
    return { exact: r.converged, converged: r.converged, residual: r.residual, note: r.converged ? '' : NOT_SETTLED, runs: 1, visits: r.visits, moves: r.moves, pGood: pg, pBad: pb, pNeutral: pn, outcome: oc, mode: 'random' };
  }
  /** The seeds of a flow: [{v, mass}] from o.sources (ids with relative masses), else the start with mass 1. */
  function seedsOf(P, o) {
    var out = [];
    if (o && o.sources && o.sources.length) {
      var tot = 0;
      o.sources.forEach(function (s) { var v = P.index.get(s.id); if (v !== undefined) { var m = s.mass > 0 ? s.mass : 1; out.push({ v: v, mass: m }); tot += m; } });
      out.forEach(function (s) { s.mass /= tot || 1; });
    }
    if (!out.length && P.start >= 0) out.push({ v: P.start, mass: 1 });
    return out;
  }
  /** How the flow spreads forward from the seeds: expected visits per item and moves per link, with the same step cap as before. */
  function spread(P, p, seeds, cap) {
    var n = P.n, m = P.m, visits = new Float64Array(n), moves = new Float64Array(m), x = new Float64Array(n), y = new Float64Array(n), act = [], k, e;
    seeds.forEach(function (s) { if (x[s.v] === 0) act.push(s.v); x[s.v] += s.mass; });
    for (var step = 0; step < cap && act.length; step++) {
      var nxt = [], mass = 0;
      for (var ai = 0; ai < act.length; ai++) {
        var u = act[ai], xu = x[u];
        x[u] = 0;
        visits[u] += xu;
        if (!outdeg(P, u)) continue;
        for (k = P.outStart[u]; k < P.outStart[u + 1]; k++) {
          e = P.outEdge[k];
          var w = P.to[e], flow = xu * p[e];
          if (flow === 0) continue;   /* nobody goes that way; listing the item anyway would double the list at every step */
          moves[e] += flow;
          if (y[w] === 0) nxt.push(w);
          y[w] += flow; mass += flow;
        }
      }
      var tmp = x; x = y; y = tmp;
      act = nxt;
      if (mass < 1e-13) break;
    }
    return { visits: visits, moves: moves };
  }
  /**
   * Absorbing chain with K end classes: classOf(item with no way on) gives its class 0..K-1. Returns c (n * K: the chance of
   * finishing in each class from each item), start (the mix over the seeds), visits and moves.
   */
  /**
   * The Sankey places its own columns, order and bars (netflow-sankey reads only nodes, edges with from/to/flow/kind 'self', and pos),
   * so it gets the graph as it is, without the layered drawing first (21-36 ms at 1,500 items, same picture). Link kinds and the
   * counts in info come from the Sankey's own columns afterward (sankeyLiteKinds), so the rest of the app sees what it saw before.
   */
  function sankeyLite(G) {
    var pos = {};
    G.nodes.forEach(function (n) { pos[n.id] = n; });
    G.edges.forEach(function (e) { e.kind = e.from === e.to ? 'self' : 'fwd'; e.pts = []; });
    return { kind: 'nodes', dir: 'LR', nodes: G.nodes, edges: G.edges, pos: pos, order: [], lanes: null, width: 0, height: 0, crossings: 0, rows: {}, ruler: null, info: { columns: 0, rows: 0, stops: 0, back: 0, flat: 0, tags: 0, goldTags: 0, rowMode: 'route' }, skLite: true };
  }
  function sankeyLiteKinds(L) {
    var back = 0, flat = 0, cols = {}, per = {};
    L.nodes.forEach(function (n) { L.rows[n.id] = n.layer; cols[n.layer] = 1; per[n.layer] = (per[n.layer] || 0) + 1; });
    L.edges.forEach(function (e) { if (e.kind === 'self') return; var a = L.pos[e.from], b = L.pos[e.to]; if (!a || !b) return; if (a.layer === b.layer) { e.kind = 'flat'; flat++; } else if (b.layer < a.layer) { e.kind = 'back'; back++; } });
    L.info.columns = Object.keys(cols).length; L.info.rows = Object.keys(per).reduce(function (m, k) { return Math.max(m, per[k]); }, 0); L.info.back = back; L.info.flat = flat;
    if (L.sk && L.sk.crossingWeight !== undefined) L.crossings = L.sk.crossingWeight;
  }
  /** Items with a way on, each after every item it leads to; null when the links hold any loop (a self-link counts). */
  function topoBack(P) {
    var n = P.n, m = P.m, indeg = new Int32Array(n), q = new Int32Array(n), qh = 0, qt = 0, e, k, v;
    for (e = 0; e < m; e++) { if (P.from[e] === P.to[e]) return null; indeg[P.to[e]]++; }
    for (v = 0; v < n; v++) if (!indeg[v]) q[qt++] = v;
    while (qh < qt) { v = q[qh++]; for (k = P.outStart[v]; k < P.outStart[v + 1]; k++) { var w = P.to[P.outEdge[k]]; if (--indeg[w] === 0) q[qt++] = w; } }
    if (qt < n) return null;
    var ord = [];
    for (k = n - 1; k >= 0; k--) if (outdeg(P, q[k])) ord.push(q[k]);
    return ord;
  }
  function absorb(P, imp, o, classOf, K) {
    o = o || {};
    var n = P.n, m = P.m, cap = o.cap || 400;
    var sumw = new Float64Array(n), p = new Float64Array(m), i, k, e;
    for (e = 0; e < m; e++) sumw[P.from[e]] += P.w[e];
    for (e = 0; e < m; e++) p[e] = sumw[P.from[e]] > 0 ? P.w[e] / sumw[P.from[e]] : 0;
    var c = new Float64Array(n * K);
    for (i = 0; i < n; i++) if (!outdeg(P, i)) { var ci = classOf(i); if (ci >= 0 && ci < K) c[i * K + ci] = 1; }
    /* sweep order: with no loop at all, every item after all the items it leads to (one sweep is then exact: each item reads finished
       answers); otherwise deepest first, as before, swept until it settles */
    var ord = topoBack(P), oneSweep = !!ord;
    if (!ord) {
      ord = [];
      for (i = 0; i < n; i++) if (outdeg(P, i)) ord.push(i);
      ord.sort(function (a, b) { return imp.depth[b] - imp.depth[a] || a - b; });
    }
    var acc = new Float64Array(K), converged = false;
    for (var sweep = 0; sweep < 500; sweep++) {
      var delta = 0;
      for (var oi = 0; oi < ord.length; oi++) {
        var v = ord[oi], q;
        for (q = 0; q < K; q++) acc[q] = 0;
        for (k = P.outStart[v]; k < P.outStart[v + 1]; k++) {
          e = P.outEdge[k];
          var tK = P.to[e] * K, pe = p[e];
          for (q = 0; q < K; q++) acc[q] += pe * c[tK + q];
        }
        var d = 0;
        for (q = 0; q < K; q++) { d += Math.abs(acc[q] - c[v * K + q]); c[v * K + q] = acc[q]; }
        if (d > delta) delta = d;
      }
      if (delta < 1e-12 || oneSweep) { converged = true; break; }
    }
    var residual = 0;
    if (!converged) {   /* the sweeps ran out (heavy self-links, long back-and-forth paths): solve each loop of items as a block instead */
      var sv = solveLoops(P, p, c, K, ord);
      converged = sv.converged; residual = sv.residual;
    }
    var seeds = seedsOf(P, o), sp = o.spreadDone && o.spreadDone.cap === cap ? o.spreadDone.sp : spread(P, p, seeds, cap), start = new Float64Array(K);
    seeds.forEach(function (s) { for (var q = 0; q < K; q++) start[q] += s.mass * c[s.v * K + q]; });
    return { c: c, K: K, start: start, visits: sp.visits, moves: sp.moves, p: p, converged: converged, residual: residual };
  }
  var NOT_SETTLED = 'These odds did not fully settle: a loop of items is too big to solve in the work allowed, so the numbers are close but not exact.';
  /**
   * For chains the plain sweeps cannot finish (a heavy link back to itself, a long back-and-forth path): solves the end odds loop by loop.
   * Items are grouped into loops (strongly connected parts of the links that can really be taken) and solved from the ends backward.
   * A small loop is solved directly (Gaussian elimination), a big one by sweeping inside it up to a work limit.
   * Overwrites c for the items in `ord` (items with a way on). Returns { converged, residual: the biggest change one more sweep would still make }.
   */
  function solveLoops(P, p, c, K, ord) {
    var n = P.n, active = new Uint8Array(n), i, k, e, q;
    for (i = 0; i < ord.length; i++) { active[ord[i]] = 1; for (q = 0; q < K; q++) c[ord[i] * K + q] = 0; }
    /* Tarjan, without recursion, over items with a way on and links with a real chance */
    var idx = new Int32Array(n).fill(-1), low = new Int32Array(n), onS = new Uint8Array(n), stack = [], cs = [], cp = [], counter = 0, comps = [];
    for (var r = 0; r < ord.length; r++) {
      var root = ord[r]; if (idx[root] >= 0) continue;
      cs.push(root); cp.push(P.outStart[root]); idx[root] = low[root] = counter++; stack.push(root); onS[root] = 1;
      while (cs.length) {
        var v = cs[cs.length - 1], at = cp[cp.length - 1];
        if (at < P.outStart[v + 1]) {
          cp[cp.length - 1] = at + 1; e = P.outEdge[at];
          var w = P.to[e]; if (!(p[e] > 0) || !active[w]) continue;
          if (idx[w] < 0) { idx[w] = low[w] = counter++; stack.push(w); onS[w] = 1; cs.push(w); cp.push(P.outStart[w]); }
          else if (onS[w] && idx[w] < low[v]) low[v] = idx[w];
        } else {
          cs.pop(); cp.pop();
          if (cs.length) { var par = cs[cs.length - 1]; if (low[v] < low[par]) low[par] = low[v]; }
          if (low[v] === idx[v]) {
            var members = [], x;
            do { x = stack.pop(); onS[x] = 0; members.push(x); } while (x !== v);
            comps.push(members);
          }
        }
      }
    }
    var denseLeft = 6e8, sweepLeft = 1.2e8;
    for (var ci = 0; ci < comps.length; ci++) {   /* Tarjan lists a loop only after everything it leads to */
      var mem = comps[ci], s = mem.length, out = new Float64Array(s * K), leaves = false, j, local = new Map();
      for (j = 0; j < s; j++) local.set(mem[j], j);
      for (j = 0; j < s; j++) {
        var u = mem[j];
        for (k = P.outStart[u]; k < P.outStart[u + 1]; k++) {
          e = P.outEdge[k]; if (!(p[e] > 0)) continue;
          var t2 = P.to[e];
          if (local.has(t2)) continue;
          leaves = true;
          for (q = 0; q < K; q++) out[j * K + q] += p[e] * c[t2 * K + q];
        }
      }
      if (!leaves) continue;   /* a closed loop never finishes: its odds stay 0 */
      if (s === 1) {
        var u1 = mem[0], self = 0;
        for (k = P.outStart[u1]; k < P.outStart[u1 + 1]; k++) { e = P.outEdge[k]; if (P.to[e] === u1 && p[e] > 0) self += p[e]; }
        for (q = 0; q < K; q++) c[u1 * K + q] = out[q] / (1 - self);
        continue;
      }
      var cost = s * s * s / 3 + s * s * K;
      if (cost <= denseLeft) {
        denseLeft -= cost;
        var A = new Float64Array(s * s), B = out;
        for (j = 0; j < s; j++) {
          A[j * s + j] += 1;
          var u2 = mem[j];
          for (k = P.outStart[u2]; k < P.outStart[u2 + 1]; k++) { e = P.outEdge[k]; if (p[e] > 0 && local.has(P.to[e])) A[j * s + local.get(P.to[e])] -= p[e]; }
        }
        for (var col = 0; col < s; col++) {   /* Gaussian elimination, biggest pivot first */
          var piv = col, best = Math.abs(A[col * s + col]);
          for (j = col + 1; j < s; j++) if (Math.abs(A[j * s + col]) > best) { best = Math.abs(A[j * s + col]); piv = j; }
          if (piv !== col) {
            for (k = 0; k < s; k++) { var tA = A[col * s + k]; A[col * s + k] = A[piv * s + k]; A[piv * s + k] = tA; }
            for (q = 0; q < K; q++) { var tB = B[col * K + q]; B[col * K + q] = B[piv * K + q]; B[piv * K + q] = tB; }
          }
          var d = A[col * s + col]; if (!(Math.abs(d) > 1e-300)) continue;
          for (j = col + 1; j < s; j++) {
            var f = A[j * s + col] / d; if (f === 0) continue;
            for (k = col; k < s; k++) A[j * s + k] -= f * A[col * s + k];
            for (q = 0; q < K; q++) B[j * K + q] -= f * B[col * K + q];
          }
        }
        for (j = s - 1; j >= 0; j--) {
          for (q = 0; q < K; q++) {
            var sum = B[j * K + q];
            for (k = j + 1; k < s; k++) sum -= A[j * s + k] * B[k * K + q];
            B[j * K + q] = sum / A[j * s + j];
          }
        }
        for (j = 0; j < s; j++) for (q = 0; q < K; q++) c[mem[j] * K + q] = Math.max(0, B[j * K + q]);
      } else {   /* too big to solve directly: sweep inside the loop until it settles or the work limit is used */
        var edgesIn = 0; for (j = 0; j < s; j++) edgesIn += P.outStart[mem[j] + 1] - P.outStart[mem[j]];
        var perSweep = (edgesIn + s) * K, maxSw = Math.max(1, Math.floor(sweepLeft / perSweep)), dl = 1, sw;
        for (sw = 0; sw < maxSw && dl >= 1e-13; sw++) {
          dl = 0;
          for (j = 0; j < s; j++) {
            var u3 = mem[j];
            for (q = 0; q < K; q++) {
              var a3 = 0;
              for (k = P.outStart[u3]; k < P.outStart[u3 + 1]; k++) { e = P.outEdge[k]; if (p[e] > 0) a3 += p[e] * c[P.to[e] * K + q]; }
              dl += Math.abs(a3 - c[u3 * K + q]); c[u3 * K + q] = a3;
            }
          }
        }
        sweepLeft = Math.max(0, sweepLeft - sw * perSweep);
      }
    }
    /* the leftover: how much would one more sweep still change anything */
    var residual = 0;
    for (i = 0; i < ord.length; i++) {
      var v2 = ord[i], dd = 0;
      for (q = 0; q < K; q++) {
        var ac = 0;
        for (k = P.outStart[v2]; k < P.outStart[v2 + 1]; k++) { e = P.outEdge[k]; ac += p[e] * c[P.to[e] * K + q]; }
        dd += Math.abs(ac - c[v2 * K + q]);
      }
      if (dd > residual) residual = dd;
    }
    return { converged: residual < 1e-9, residual: residual };
  }
  /**
   * The end classes for any data. A story with good/bad marks gets good / bad / other. Everything else gets its busiest
   * ends (up to 8), one class each, and one class for all the rest. Returns { K, classOf, list: [{id, label, kind}] }.
   */
  function endClasses(P, imp, o) {
    var story = false, i;
    for (i = 0; i < P.n; i++) if (!outdeg(P, i) && (P.valence[i] === 1 || P.valence[i] === 2)) { story = true; break; }
    if (story) return { story: true, K: 3, classOf: function (v) { return P.valence[v] === 1 ? 0 : P.valence[v] === 2 ? 1 : 2; }, list: [{ id: null, label: 'good ends', kind: 'good' }, { id: null, label: 'bad ends', kind: 'bad' }, { id: null, label: 'other ends', kind: 'neutral' }] };
    var ends = [];
    for (i = 0; i < P.n; i++) if (!outdeg(P, i) && imp.depth[i] >= 0) ends.push(i);
    if (!ends.length) return { story: false, K: 1, classOf: function () { return 0; }, list: [{ id: null, label: 'no end', kind: 'neutral' }] };
    var mass = null, sp0 = null;
    if (ends.length > 8) {
      var sw = new Float64Array(P.n), pp = new Float64Array(P.m), e;
      for (e = 0; e < P.m; e++) sw[P.from[e]] += P.w[e];
      for (e = 0; e < P.m; e++) pp[e] = sw[P.from[e]] > 0 ? P.w[e] / sw[P.from[e]] : 0;   /* the same chances absorb() uses, so its spread is reused */
      var sp0 = spread(P, pp, seedsOf(P, o), o.cap || 400); mass = sp0.visits;
      ends.sort(function (a, b) { return mass[b] - mass[a] || a - b; });
    } else ends.sort(function (a, b) { return a - b; });
    var top = ends.slice(0, 8), cls = new Map(), list = [];
    top.forEach(function (v, k) { cls.set(v, k); list.push({ id: P.nodes[v].id, label: P.nodes[v].label || P.nodes[v].id, kind: 'end' }); });
    var other = ends.length > 8;
    if (other) list.push({ id: null, label: ends.length - 8 + ' other ends', kind: 'other' });
    return { story: false, K: list.length, classOf: function (v) { return cls.has(v) ? cls.get(v) : other ? 8 : 0; }, list: list, spread: sp0 ? { cap: o.cap || 400, sp: sp0 } : null };
  }
  /** Seeded simulated players for the "first" (always the first arrow) and "curious" (prefers somewhere new) styles. */
  function flowSim(P, imp, o) {
    var runs = o.runs || 1000, mode = o.mode || 'random', cap = o.cap || 400, rnd = mulberry32(0x9e3779b9);
    var n = P.n, m = P.m, visits = new Float64Array(n), moves = new Float64Array(m), thr = new Float64Array(n * 3);
    var oc = { good: 0, bad: 0, neutral: 0, stuck: 0 }, seenAt = new Int32Array(n).fill(-1), seenCur = new Int32Array(n).fill(-1);
    if (P.start < 0) return { exact: false, runs: 0, visits: visits, moves: moves, pGood: thr.slice(0, n), pBad: thr.slice(0, n), pNeutral: thr.slice(0, n), outcome: oc, mode: mode };
    for (var r = 0; r < runs; r++) {
      var v = P.start, path = [v], step;
      seenCur[v] = r;
      var edgesTaken = [], kind = 3;
      for (step = 0; step < cap; step++) {
        var od = outdeg(P, v);
        if (!od) break;
        var pick;
        if (mode === 'first') pick = 0;
        else if (mode === 'curious') {
          var fresh = [];
          for (var q = 0; q < od; q++) if (seenCur[P.to[P.outEdge[P.outStart[v] + q]]] !== r) fresh.push(q);
          pick = fresh.length ? fresh[Math.floor(rnd() * fresh.length)] : Math.floor(rnd() * od);
        } else pick = Math.floor(rnd() * od);
        var e = P.outEdge[P.outStart[v] + pick];
        edgesTaken.push(e);
        v = P.to[e]; seenCur[v] = r;
        path.push(v);
      }
      kind = outdeg(P, v) ? 3 : P.valence[v] === 1 ? 0 : P.valence[v] === 2 ? 1 : 2;
      oc[kind === 0 ? 'good' : kind === 1 ? 'bad' : kind === 2 ? 'neutral' : 'stuck']++;
      for (var pi = 0; pi < path.length; pi++) {
        var u = path[pi];
        if (seenAt[u] !== r + runs) { seenAt[u] = r + runs; visits[u] += 1; thr[u * 3 + (kind === 3 ? 2 : kind)] += kind === 3 ? 0 : 1; }
      }
      for (var ei = 0; ei < edgesTaken.length; ei++) moves[edgesTaken[ei]] += 1;
    }
    var pg = new Float64Array(n), pb = new Float64Array(n), pn = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var tot = visits[i] || 1;
      pg[i] = thr[i * 3] / tot; pb[i] = thr[i * 3 + 1] / tot; pn[i] = thr[i * 3 + 2] / tot;
      visits[i] = visits[i] / runs;
    }
    for (var e2 = 0; e2 < m; e2++) moves[e2] /= runs;
    oc.good /= runs; oc.bad /= runs; oc.neutral /= runs; oc.stuck /= runs;
    return { exact: false, runs: runs, visits: visits, moves: moves, pGood: pg, pBad: pb, pNeutral: pn, outcome: oc, mode: mode };
  }

  /** The second line of a folded chapter or part box: its first page's name and the share of all routes that go through it ("under 1%" when small). */
  function chapterSub(n, pg) {
    var name = String(pg.label || pg.id); if (name.length > 26) name = name.slice(0, 25) + '…';
    var t = n.traffic, pct = !(t > 0) ? '' : t < 0.01 ? ' · under 1% of routes' : t > 0.995 ? ' · every route' : ' · ' + Math.round(t * 100) + '% of routes';
    return name + pct;
  }
  /**
   * Chapters and parts: pieces of a big story that can be drawn as one box each (for the Flow, Top-down, Spine and Lanes views).
   * A chapter is the set of pages that can only be reached through one gate (a choke page, or any page the start has to pass first)
   * and are not choke pages themselves. Gates with fewer than `min` pages behind them stay open; a gate with more than `cap` pages
   * behind it stays open and is looked into one level deeper. When the map is still big after that (more than `partsAbove` boxes),
   * stretches of the must-pass chain are grouped into parts of about `part` pages; both ends of a part stay visible as joints.
   * Needs the dominator tree (imp.idom); without it nothing is folded.
   * Returns { list: [{ key, kind, pages (sorted), folded }], of: { page number: [keys, outermost first] } }. Keys: 'c:' + first page's id
   * for a chapter, 'p:' + the id of the part's opening joint for a part. `c.open` maps keys to true for boxes shown open.
   */
  function findChapters(P, imp, c) {
    var n = P.n, i, list = [], res = { list: list, of: {} };
    if (!imp.idom || !imp.rpo) return res;
    var size = new Int32Array(n), kids = new Array(n), q, v;
    for (q = imp.rpo.length - 1; q >= 0; q--) {
      v = imp.rpo[q];
      if (imp.choke[v] || imp.depth[v] < 0) continue;
      size[v] += 1;
      var d = imp.idom[v];
      if (d >= 0 && d !== v && !imp.choke[d]) size[d] += size[v];
      if (d >= 0 && d !== v) (kids[d] || (kids[d] = [])).push(v);
    }
    var min = c.min || 8, cap = c.cap || Math.max(60, Math.ceil(n / 12)), open = c.open || {};
    var subtree = function (roots) {
      var pages = [];
      roots.forEach(function (r) { var st = [r]; while (st.length) { var x = st.pop(); pages.push(x); var k = kids[x]; if (k) for (var j = 0; j < k.length; j++) if (!imp.choke[k[j]]) st.push(k[j]); } });
      return pages.sort(function (a, b) { return a - b; });
    };
    var chapters = [];
    var take = function (roots) { var pages = subtree(roots); chapters.push({ key: 'c:' + P.nodes[pages[0]].id, kind: 'chapter', pages: pages }); };
    var visit = function (gate) {
      var ks = (kids[gate] || []).filter(function (k) { return !imp.choke[k]; }), total = 0, j;
      if (!ks.length) return;
      for (j = 0; j < ks.length; j++) total += size[ks[j]];
      if (total < min) return;
      if (total <= cap && ks.every(function (k) { return size[k] <= cap; })) { take(ks); return; }
      ks.forEach(function (k) { if (size[k] <= cap) { if (size[k] >= min) take([k]); } else visit(k); });
    };
    for (q = 0; q < imp.rpo.length; q++) { v = imp.rpo[q]; if (imp.choke[v] && imp.depth[v] >= 0) visit(v); }
    var parts = [], hidden = 0;
    chapters.forEach(function (ch) { hidden += ch.pages.length; });
    if (c.partsAbove && n - hidden > c.partsAbove) {
      var chain = imp.spine.filter(function (x) { return x !== P.start; }), target = c.part || Math.max(80, Math.ceil(n / 40));
      var own = new Int32Array(n).fill(-1), spineAt = new Int32Array(n).fill(-1);
      imp.spine.forEach(function (x, si) { spineAt[x] = si; });
      imp.spine.forEach(function (x, si) { own[x] = si; });
      imp.rpo.forEach(function (x) { if (x === P.start || imp.depth[x] < 0) return; var dd = imp.idom[x]; if (imp.choke[x]) return; if (dd >= 0) own[x] = spineAt[dd] >= 0 ? spineAt[dd] : own[dd]; });
      var byStretch = new Array(imp.spine.length); for (i = 0; i < imp.spine.length; i++) byStretch[i] = [];
      for (i = 0; i < n; i++) if (own[i] >= 0 && i !== P.start && imp.depth[i] >= 0) byStretch[own[i]].push(i);
      /* stretch si = the choke page spine[si] (a joint, not folded) and everything it alone leads to, up to the next choke page */
      var si0 = 0, acc = [], from = 0;
      var close = function (upTo) {
        if (acc.length >= min && upTo > from) parts.push({ key: 'p:' + P.nodes[imp.spine[from]].id, kind: 'part', pages: acc.sort(function (a, b) { return a - b; }) });
        acc = []; from = upTo;
      };
      for (si0 = 0; si0 < imp.spine.length; si0++) {
        if (si0 > from) acc.push(imp.spine[si0]);
        byStretch[si0].forEach(function (pg) { if (!imp.choke[pg]) acc.push(pg); });
        if (acc.length >= target && si0 + 1 < imp.spine.length) close(si0 + 1);
      }
      /* the last stretch (everything after the last joint) is left open: it is where the story ends */
      acc = [];
    }
    parts.forEach(function (pt) { list.push(pt); });
    chapters.forEach(function (ch) { list.push(ch); });
    /* which keys cover each page (outermost first), and which boxes are folded now */
    var partOf = new Map();
    parts.forEach(function (pt) { pt.pages.forEach(function (pg) { partOf.set(pg, pt); }); });
    list.forEach(function (box) {
      box.folded = !open[box.key];
      if (box.kind !== 'chapter') return;
      var pt = partOf.get(box.pages[0]);
      var inside = box.pages.filter(function (pg) { return partOf.has(pg); }).length;
      if (pt && inside === box.pages.length && box.pages.every(function (pg) { return partOf.get(pg) === pt; })) { box.inPart = pt.key; if (!open[pt.key]) box.folded = false; }
      else if (inside) box.folded = false;   /* a chapter that straddles the edge of a part is not drawn as a chapter at all */
    });
    list.forEach(function (box) { box.pages.forEach(function (pg) { var arr = res.of[pg] || (res.of[pg] = []); if (box.kind === 'part') arr.unshift(box.key); else arr.push(box.key); }); });
    return res;
  }

  /* ---------------------------------------------------------------- 4. what to draw: runs folded, arrows merged */
  /* One box with every field the build and the Network layout fill in, made up front in one order: each box keeps one shape instead of
   * growing its store of fields one field at a time, which left about 130 MB of copies for the collector at 100,000 items (BENCHMARKS section 54). */
  /* w and h start as -0, a fraction-kind zero: starting them as 0 and then writing sizes like 12.5 made the browser re-shape every item record of every later build (the nested views ran 2.5 times slower after a tree view in the lab). -0 is 0 in every sum and comparison. */
  function gnode(id, pages, run, chapter, chKey, part) {
    return { id: id, pages: pages, run: run, chapter: chapter, chKey: chKey, part: part,
      traffic: 0, choke: false, visits: 0, pGood: 0, pBad: 0, pNeutral: 0, pi: 0, dom: -1, domP: 0, label: '', sub: '', nodeId: '', group: '',
      sizeV: NaN, colorV: NaN, start: false, end: false, valence: '', unreached: false, deg: 0, inN: 0, outN: 0, inW: 0, outW: 0, ghost: false,
      sizeK: undefined, k: 1, w: -0, h: -0, x: undefined, y: undefined, shape: undefined, layer: undefined, cx: undefined, cy: undefined };
  }
  function mapGraph(P, imp, opts) {
    opts = opts || {};
    var n = P.n, i, k, e, runs = [];
    /* runs (items in a single line) are only looked for when they fold: unfolded (the Sankey, matrix, network and shape views, or folding off) nothing reads them */
    if (opts.fold) {
    var onlyNext = new Int32Array(n).fill(-1), onlyPrev = new Int32Array(n).fill(-1);
    for (i = 0; i < n; i++) {
      var first = -1, one = true;
      for (k = P.outStart[i]; k < P.outStart[i + 1]; k++) { var w = P.to[P.outEdge[k]]; if (first < 0) first = w; else if (w !== first) { one = false; break; } }
      if (one && first >= 0) onlyNext[i] = first;
      var f2 = -1, one2 = true;
      for (k = P.inStart[i]; k < P.inStart[i + 1]; k++) { var u = P.from[P.inEdge[k]]; if (f2 < 0) f2 = u; else if (u !== f2) { one2 = false; break; } }
      if (one2 && f2 >= 0) onlyPrev[i] = f2;
    }
    var chainNext = function (u) {
      var v = onlyNext[u];
      if (v < 0 || v === u || v === P.start || !outdeg(P, v) || !outdeg(P, u) || P.valence[v]) return -1;
      return onlyPrev[v] === u ? v : -1;
    };
    var hasPrev = new Uint8Array(n);
    for (i = 0; i < n; i++) { var cn = chainNext(i); if (cn >= 0) hasPrev[cn] = 1; }
    var inRun = new Int32Array(n).fill(-1);   /* inRun[v] = the run (by start item) that already took v, so a long run is never searched item by item */
    for (i = 0; i < n; i++) {
      if (hasPrev[i] || i === P.start || imp.depth[i] < 0) continue;
      var run = [i], v2 = chainNext(i); inRun[i] = i;
      while (v2 >= 0 && inRun[v2] !== i && run.length < 100000) { inRun[v2] = i; run.push(v2); v2 = chainNext(v2); }
      if (run.length >= 2) runs.push(run);
    }
    }
    var runOf = new Int32Array(n).fill(-1);
    var chOf = new Int32Array(n).fill(-1), found = opts.chapters ? findChapters(P, imp, opts.chapters) : null;
    var chapters = found ? found.list.filter(function (ch) { return ch.folded; }) : [];
    chapters.forEach(function (ch, ci) { ch.pages.forEach(function (id) { chOf[id] = ci; }); });
    if (opts.fold) runs.forEach(function (run, ri) { if (!(opts.open && opts.open[run[0]]) && !run.some(function (id) { return chOf[id] >= 0; })) run.forEach(function (id) { runOf[id] = ri; }); });
    var nodes = [], groupOf = new Array(n), groupIx = new Int32Array(n);
    for (i = 0; i < n; i++) {
      var ri2 = runOf[i], ci2 = chOf[i];
      if (ci2 >= 0 && chapters[ci2].pages[0] !== i) continue;
      if (ri2 >= 0 && runs[ri2][0] !== i) continue;
      var node = ci2 >= 0 ? gnode('ch:' + i, chapters[ci2].pages.slice(), false, true, chapters[ci2].key, chapters[ci2].kind === 'part') : ri2 >= 0 ? gnode('run:' + i, runs[ri2].slice(), true, undefined, undefined, undefined) : gnode('n' + i, [i], false, undefined, undefined, undefined);
      node.pages.forEach(function (pg) { groupOf[pg] = node.id; groupIx[pg] = nodes.length; });
      nodes.push(node);
    }
    var edges = opts.lazyE ? new Array(P.m) : [], seen = new Map(), mergeOn = !!(opts.merge || (opts.mergeIfFolded && chapters.length)), nG = nodes.length;
    var eA = opts.ix ? new Int32Array(P.m) : null, eB = opts.ix ? new Int32Array(P.m) : null;   /* each link's item numbers, for the nested views (they then need no lookup by name) */
    for (e = 0; e < P.m; e++) {
      var fe = P.from[e], te = P.to[e], ga = groupIx[fe], gb = groupIx[te];
      if (ga === gb && fe !== te) continue;
      var key = ga * nG + gb;   /* a number, not text: no string made per link (the same links, merged the same way) */
      if (mergeOn) { var had = seen.get(key); if (had) { had.srcs.push(e); continue; } }
      if (opts.lazyE) { eA[e] = ga; eB[e] = gb; continue; }   /* nested views with plain links: the link records are made later, on the page, only if something asks (lazyLinks below) */
      var ed = { from: groupOf[fe], to: groupOf[te], srcs: [e], label: '', count: 0, flow: 0, weight: 0, orig: null, absent: undefined, widthV: NaN, colorV: NaN, colorC: '', kind: undefined, pts: undefined };   /* the fields the build fills in later, made up front in the same order, so every link keeps one shape */
      if (mergeOn) seen.set(key, ed);
      if (eA) { eA[edges.length] = ga; eB[edges.length] = gb; }
      edges.push(ed);
    }
    return { nodes: nodes, edges: edges, groupOf: groupOf, runs: runs, imp: imp, chapters: chapters, chapterInfo: found, eA: eA ? eA.subarray(0, opts.lazyE ? P.m : edges.length) : null, eB: eB ? eB.subarray(0, opts.lazyE ? P.m : edges.length) : null };
  }

  /* ---------------------------------------------------------------- 5. the layered engine (Sugiyama-style): the shared module netflow-layers (vendor/netflow-layers.js) */
  var NL = typeof NetflowLayers !== 'undefined' ? NetflowLayers : require('../vendor/netflow-layers.js');
  var SEARCH_AUTO_LITE = 800, BOTH_UNTANGLE = 500;
  var mapPlaceLine = NL.mapPlaceLine, mapCrossPairs = NL.mapCrossPairs, layered = NL.layered;

  /* ---------------------------------------------------------------- 6. the other views */
  function arcLayout(G, base) {
    var nodes = G.nodes.slice().sort(function (a, b) { return a.layer - b.layer || (base.order[a.id] || 0) - (base.order[b.id] || 0); });
    var step = 34, pad = 40, maxSpan = 1, pos = {};
    nodes.forEach(function (n, i) { n.ai = i; pos[n.id] = n; });
    G.edges.forEach(function (e) { maxSpan = Math.max(maxSpan, Math.abs(pos[e.to].ai - pos[e.from].ai)); });
    var lift = Math.min((maxSpan * step) / 2, 520), y0 = pad + lift;
    nodes.forEach(function (n) { n.cx = pad + n.ai * step; n.cy = y0; });
    return { kind: 'arc', dir: 'LR', nodes: nodes, edges: G.edges, pos: pos, baseline: y0, width: pad * 2 + nodes.length * step, height: y0 + 190 };
  }
  function matrixLayout(G, base) {
    var nodes = G.nodes.slice().sort(function (a, b) { return a.layer - b.layer || (base.order[a.id] || 0) - (base.order[b.id] || 0); });
    var pos = {};
    nodes.forEach(function (n, i) { n.mi = i; pos[n.id] = n; });
    var cell = 18, head = 150;
    return { kind: 'matrix', dir: 'LR', nodes: nodes, edges: G.edges, pos: pos, cell: cell, head: head, width: head + nodes.length * cell + 150, height: head + nodes.length * cell + 30 };
  }
  /** Story shape: the stretches between choke points, each named by its pattern. */
  function shapeLayout(P, G) {
    var imp = G.imp, spine = imp.spine.slice(), n = P.n, i;
    var owner = new Int32Array(n).fill(-1);
    /* The stretch an item belongs to is the nearest choke point that every route to it passes: its closest spine ancestor in the dominator tree (no search per choke point). */
    var isSpine = new Uint8Array(n), spineAt = new Int32Array(n).fill(-1);
    spine.forEach(function (c, si) { isSpine[c] = 1; spineAt[c] = si; });
    if (imp.idom) imp.rpo.forEach(function (v) {
      if (v === P.start) return;
      var d = imp.idom[v];
      if (d >= 0) owner[v] = spineAt[d] >= 0 ? spineAt[d] : owner[d];
    });
    spine.forEach(function (c, si) { owner[c] = si; });
    var segs = spine.map(function (c, si) { return { i: si, from: c, to: spine[si + 1] !== undefined ? spine[si + 1] : -1, pages: [], endings: { good: 0, bad: 0, neutral: 0 } }; });
    for (i = 0; i < n; i++) {
      if (imp.depth[i] < 0 || isSpine[i]) continue;
      var s = segs[owner[i] >= 0 ? owner[i] : 0];
      if (!s) continue;
      s.pages.push(i);
      if (!outdeg(P, i)) s.endings[P.valence[i] === 1 ? 'good' : P.valence[i] === 2 ? 'bad' : 'neutral']++;
    }
    /* a stretch has a loop when one of its links goes back (or sideways) in depth without leaving it: every item sits in one stretch, so one pass over the links finds them all */
    var segOf = new Int32Array(n).fill(-1);
    segs.forEach(function (sg, si) { segOf[sg.from] = si; sg.pages.forEach(function (pi) { segOf[pi] = si; }); });
    for (var e0 = 0; e0 < P.m; e0++) {
      var a0 = P.from[e0], b0 = P.to[e0], sa = segOf[a0];
      if (sa >= 0 && sa === segOf[b0] && imp.depth[b0] <= imp.depth[a0] && b0 !== segs[sa].to) segs[sa].loops = true;
    }
    segs.forEach(function (s) {
      var inside = new Set(s.pages.concat([s.from])), end = s.to, memo = new Map(), onPath = new Set();
      /* routes from this choke point to the next, loops ignored; iterative, counts kept as plain numbers capped at 1e15 */
      var count = function (root) {
        var stack = [[root, 0]], result = 0;
        var local = new Map();
        onPath.clear();
        onPath.add(root);
        var acc = new Map([[root, 0]]);
        while (stack.length) {
          var top = stack[stack.length - 1], v = top[0], lo = P.outStart[v], hi = P.outStart[v + 1];
          if (top[1] < hi - lo) {
            var w = P.to[P.outEdge[lo + top[1]++]];
            if (w === end) { acc.set(v, Math.min(1e15, acc.get(v) + 1)); continue; }
            if (!(inside.has(w) && w !== s.from)) continue;
            if (local.has(w)) { acc.set(v, Math.min(1e15, acc.get(v) + local.get(w))); continue; }
            if (onPath.has(w)) continue;
            onPath.add(w); acc.set(w, 0); stack.push([w, 0]);
          } else {
            stack.pop(); onPath.delete(v); local.set(v, acc.get(v));
            if (stack.length) { var pv = stack[stack.length - 1][0]; acc.set(pv, Math.min(1e15, acc.get(pv) + acc.get(v))); }
            else result = acc.get(v);
          }
        }
        return result;
      };
      s.routes = end >= 0 ? count(s.from) : 0;
      var loops = s.loops === true;
      s.loops = loops;
      var ends = s.endings.good + s.endings.bad + s.endings.neutral;
      var rest = s.pages.filter(function (id) { return outdeg(P, id) > 0; }).length;
      s.pattern = end < 0 ? (ends ? 'The finale' : 'Still open') : !rest ? 'Straight on' : s.routes <= 1 ? 'A straight road' : 'Branch and rejoin';
      if (end >= 0 && ends) s.pattern += ', with ' + ends + ' end' + (ends === 1 ? '' : 's') + ' off it';
      if (loops) s.pattern += ', with a loop';
      s.pages = s.pages.map(function (id) { return id; });
    });
    return { kind: 'shape', segs: segs, spine: spine, width: 0, height: 0 };
  }

  /* ---------------------------------------------------------------- 7. network layout (stress SGD) */
  /* ---- arrangements for the network view: force (Barnes-Hut), circle, rings, groups, radial tree, grid, and three 3D ones ---- */
  /** Push overlapping circles apart (grid buckets, a few passes). X has `dim` numbers per item; only the first two count. */
  /** Same job as separate, for a few big things (every pair is checked, so large radii work). */
  function separateBig(X, k, dim, rad, passes) {
    for (var pass = 0; pass < (passes || 60); pass++) {
      var moved = false;
      for (var i = 0; i < k; i++) for (var o = i + 1; o < k; o++) {
        var dx = X[o * dim] - X[i * dim], dy = X[o * dim + 1] - X[i * dim + 1], dd = Math.sqrt(dx * dx + dy * dy) || 0.01, need = rad(i) + rad(o);
        if (dd < need) { var push = (need - dd) / 2 + 0.5, ux = dx / dd || 1, uy = dy / dd; X[i * dim] -= ux * push; X[i * dim + 1] -= uy * push; X[o * dim] += ux * push; X[o * dim + 1] += uy * push; moved = true; }
      }
      if (!moved) break;
    }
  }
  /** Pushes the group circles of the "Group clusters" arrangement apart. Every pair is checked only while there are few groups (as before); thousands of groups use the grid, which stays fast. */
  function separateGroups(X, k, rad) {
    if (k <= 600) separateBig(X, k, 2, rad, 200); else clearOverlaps(X, k, 2, rad, 60, 4, 1.1);
  }
  /** separate's passes in WebAssembly. Returns 0 (settled) or 1 (still moving), or -(pass+1) when the grid grew over 4,000,000 cells at that pass (X is as the earlier passes left it). X is written only at the end. */
  function separateWasm(mod, X, k, rads, rmax, passes, active) {
    var ex = new WebAssembly.Instance(mod, {}).exports, mem = ex.memory, n = X.length, startCap = Math.min(4000004, Math.max(65536, 8 * k)), done = 0, r, ptr, first = 1;
    for (;;) {
      ptr = wasmLayout(ex, [n * 8, k * 8, k * 4, k * 4, k + 8, k + 8, startCap * 4]);   // the start table is last, so a bigger one leaves the rest where it was
      if (first) { new Float64Array(mem.buffer, ptr[0], n).set(X); new Float64Array(mem.buffer, ptr[1], k).set(rads); }
      r = active ? ex.separate2(ptr[0], k, ptr[1], rmax, passes - done, ptr[2], ptr[3], ptr[6], startCap, ptr[4], ptr[5], first) : ex.separate(ptr[0], k, ptr[1], rmax, passes - done, ptr[2], ptr[3], ptr[6], startCap);
      first = 0;
      if (r > -100000) break;
      done += -r - 100000; startCap = 4000004;   // the start table was too small for this pass: the biggest allowed grid always fits
    }
    X.set(new Float64Array(mem.buffer, ptr[0], n));
    return r >= 0 ? r : -(done - r);   // a sparse hand-over reports the pass counted from the first call
  }
  function separate(X, k, dim, rad, passes, active) {
    var rads = new Float64Array(k), cellOf = new Int32Array(k), sorted = new Int32Array(k), start = null, i, o, pass, rmax = 0;
    active = !!active && dim === 2;   // active: the touching test on squared distances, and an item that did not move in the last pass is only tested from the side of a neighbor that did (see separate2 in wasm/stress.c)
    var act = active ? new Uint8Array(k).fill(1) : null, nxt = active ? new Uint8Array(k) : null;
    for (i = 0; i < k; i++) { rads[i] = rad(i); if (rads[i] > rmax) rmax = rads[i]; }
    var wm = dim === 2 && STRESS_WASM.on && k >= STRESS_WASM.minItems ? wasmLoad(STRESS_WASM) : null;
    if (wm) {   // the WebAssembly build of the passes below (wasm/stress.c): the same positions to the last digit; any trouble falls through to JavaScript with X untouched
      try {
        var wr = separateWasm(wm, X, k, rads, rmax, passes || 30, active);
        STRESS_WASM.sepCalls++;
        if (wr >= 0) return !!wr;
        return separateSparse(X, k, dim, rad, (passes || 30) - (-wr - 1));   // the grid got too big, as in the JavaScript: the rest of the passes use the sparse version
      } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    var cell = Math.max(2 * rmax, 20);   // a cell as wide as the longest reach of two touching items: only the 3 x 3 cells around an item matter
    for (pass = 0; pass < (passes || 30); pass++) {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (i = 0; i < k; i++) { var px = X[i * dim], py = X[i * dim + 1]; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
      var GW = Math.floor((x1 - x0) / cell) + 3, GH = Math.floor((y1 - y0) / cell) + 3;
      if (!(GW * GH <= 4000000)) { return separateSparse(X, k, dim, rad, (passes || 30) - pass); }
      if (!start || start.length < GW * GH + 1) start = new Int32Array(GW * GH + 1); else start.fill(0, 0, GW * GH + 1);
      // counting sort of the items into grid cells: items of one cell sit next to each other in `sorted`
      for (i = 0; i < k; i++) { var c = (Math.floor((X[i * dim + 1] - y0) / cell) + 1) * GW + Math.floor((X[i * dim] - x0) / cell) + 1; cellOf[i] = c; start[c + 1]++; }
      for (c = 0; c < GW * GH; c++) start[c + 1] += start[c];
      for (i = 0; i < k; i++) sorted[start[cellOf[i]]++] = i;
      for (c = GW * GH; c > 0; c--) start[c] = start[c - 1];
      start[0] = 0;
      var moved = false;
      if (active) nxt.fill(0);
      for (var si = 0; si < k; si++) {
        i = dim === 2 && !active ? sorted[si] : si;   // flat pictures walk the items in grid order, as wasm/stress.c does (the same pairs; 3D keeps item order)
        if (active && !act[i]) continue;
        var ci = cellOf[i], ra = rads[i];
        for (var row = -1; row <= 1; row++) {
          var from = start[ci + row * GW - 1], to = start[ci + row * GW + 2];   // three neighboring cells in a row are one slice
          for (var q = from; q < to; q++) {
            o = sorted[q];
            var dx, dy, dd, need;
            if (active) {
              if (o === i || (o < i && act[o])) continue;
              dx = X[o * dim] - X[i * dim]; dy = X[o * dim + 1] - X[i * dim + 1]; need = ra + rads[o];
              var d2 = dx * dx + dy * dy; if (!(d2 < need * need)) continue;
              dd = Math.sqrt(d2); if (dd === 0 || dd !== dd) dd = 0.01;
              nxt[i] = 1; nxt[o] = 1;
            } else {
              if (o <= i) continue;
              dx = X[o * dim] - X[i * dim]; dy = X[o * dim + 1] - X[i * dim + 1]; dd = Math.sqrt(dx * dx + dy * dy) || 0.01; need = ra + rads[o];
              if (!(dd < need)) continue;
            }
            var push = (need - dd) / 2, ux = dx / dd || 1, uy = dy / dd; X[i * dim] -= ux * push; X[i * dim + 1] -= uy * push; X[o * dim] += ux * push; X[o * dim + 1] += uy * push; moved = true;
          }
        }
      }
      if (active) act.set(nxt);
      if (!moved) break;
    }
    return !!moved;   // true when the last pass still had to move something
  }
  /** The stretch (1 or more, at most smax) after which at most `target` touching pairs per item are left: every touching pair stops touching at its own stretch (the room it needs over the room it has), so one walk over the touching pairs and a tally of those stretches answers it. */
  function overlapScale(X, k, rad, target, smax) {
    var rads = new Float64Array(k), rmax = 0, i, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (i = 0; i < k; i++) { rads[i] = rad(i); if (rads[i] > rmax) rmax = rads[i]; if (X[2 * i] < x0) x0 = X[2 * i]; if (X[2 * i] > x1) x1 = X[2 * i]; if (X[2 * i + 1] < y0) y0 = X[2 * i + 1]; if (X[2 * i + 1] > y1) y1 = X[2 * i + 1]; }
    var cell = Math.max(2 * rmax, 20), GW = Math.floor((x1 - x0) / cell) + 3, GH = Math.floor((y1 - y0) / cell) + 3;
    if (!(GW * GH <= 4000000)) return 1;
    var start = new Int32Array(GW * GH + 2), cellOf = new Int32Array(k), sorted = new Int32Array(k), c, o, q, NB = 512, hist = new Int32Array(NB), lg = NB / Math.log(smax), n = 0;
    for (i = 0; i < k; i++) { c = (Math.floor((X[2 * i + 1] - y0) / cell) + 1) * GW + Math.floor((X[2 * i] - x0) / cell) + 1; cellOf[i] = c; start[c + 1]++; }
    for (c = 0; c < GW * GH; c++) start[c + 1] += start[c];
    for (i = 0; i < k; i++) sorted[start[cellOf[i]]++] = i;
    for (c = GW * GH; c > 0; c--) start[c] = start[c - 1];
    start[0] = 0;
    for (i = 0; i < k; i++) {
      var ci = cellOf[i];
      for (var row = -1; row <= 1; row++) {
        var from = start[ci + row * GW - 1], to = start[ci + row * GW + 2];
        for (q = from; q < to; q++) {
          o = sorted[q]; if (o <= i) continue;
          var dx = X[2 * o] - X[2 * i], dy = X[2 * o + 1] - X[2 * i + 1], need = rads[i] + rads[o], d2 = dx * dx + dy * dy;
          if (d2 < need * need) { var b = d2 > 0 ? Math.floor(0.5 * Math.log(need * need / d2) * lg) : NB - 1; hist[b < NB ? b : NB - 1]++; n++; }
        }
      }
    }
    var allow = target * k, acc = 0;
    if (n <= allow) return 1;
    for (c = NB - 1; c >= 0; c--) { acc += hist[c]; if (acc > allow) break; }
    return Math.exp((c + 1) / lg);
  }
  /** How many touching pairs there are for every item (a grid with cells as wide as the longest reach of two items, 2D). */
  function overlapsPerItem(X, k, rad) {
    var rads = new Float64Array(k), rmax = 0, i, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (i = 0; i < k; i++) { rads[i] = rad(i); if (rads[i] > rmax) rmax = rads[i]; if (X[2 * i] < x0) x0 = X[2 * i]; if (X[2 * i] > x1) x1 = X[2 * i]; if (X[2 * i + 1] < y0) y0 = X[2 * i + 1]; if (X[2 * i + 1] > y1) y1 = X[2 * i + 1]; }
    var cell = Math.max(2 * rmax, 20), GW = Math.floor((x1 - x0) / cell) + 3, GH = Math.floor((y1 - y0) / cell) + 3;
    if (!(GW * GH <= 4000000)) return 0;
    var start = new Int32Array(GW * GH + 2), cellOf = new Int32Array(k), sorted = new Int32Array(k), c, n = 0, o, q;
    for (i = 0; i < k; i++) { c = (Math.floor((X[2 * i + 1] - y0) / cell) + 1) * GW + Math.floor((X[2 * i] - x0) / cell) + 1; cellOf[i] = c; start[c + 1]++; }
    for (c = 0; c < GW * GH; c++) start[c + 1] += start[c];
    for (i = 0; i < k; i++) sorted[start[cellOf[i]]++] = i;
    for (c = GW * GH; c > 0; c--) start[c] = start[c - 1];
    start[0] = 0;
    for (i = 0; i < k; i++) {
      var ci = cellOf[i];
      for (var row = -1; row <= 1; row++) {
        var from = start[ci + row * GW - 1], to = start[ci + row * GW + 2];
        for (q = from; q < to; q++) {
          o = sorted[q]; if (o <= i) continue;
          var dx = X[2 * o] - X[2 * i], dy = X[2 * o + 1] - X[2 * i + 1], need = rads[i] + rads[o];
          if (dx * dx + dy * dy < need * need) n++;
        }
      }
    }
    return n / k;
  }
  /**
   * Overlap removal that cannot end with touching items. Push-apart passes first; if some pairs still touch, the whole picture is
   * stretched a little (the truth score ignores the overall scale, so this costs nothing in truth, only page area) and the passes run
   * again; the few that remain are placed by settleOverlaps. `margin` is the gap kept between items.
   */
  function clearOverlaps(X, k, dim, rad, passes, rounds, grow, direct) {
    var i, r, dirty;
    if (direct && dim === 2) {   // Distances: stretch once to where few pairs still touch, a few push-apart passes, and leave the last ones to settleOverlaps (the same end, no touching items, without the long first round on a crowded picture)
      var pre = overlapScale(X, k, rad, STRESS.ovTarget, STRESS.ovMax), mx = 0, my = 0;
      for (r = 0; ; r++) {
        if (pre > 1) { mx = 0; my = 0; for (i = 0; i < k; i++) { mx += X[i * 2]; my += X[i * 2 + 1]; } mx /= k; my /= k; for (i = 0; i < k; i++) { X[i * 2] = mx + (X[i * 2] - mx) * pre; X[i * 2 + 1] = my + (X[i * 2 + 1] - my) * pre; } }
        dirty = separate(X, k, dim, rad, STRESS.ovPasses, true);
        if (!dirty || r >= rounds || overlapsPerItem(X, k, rad) <= STRESS.ovLeave) return;
        pre = grow;
      }
    }
    if (dim === 2 && k >= STRESS.jumpFirstMin) {   // very big and very crowded: stretch before the first passes (at 100,000 items those passes took 0.5 s and only cut touching pairs from 4.7 to 4.4 per item; stretching first gives the same final size)
      var ov0 = overlapsPerItem(X, k, rad);
      if (ov0 > 2) {
        var jump0 = Math.min(STRESS.jumpMax, 1 + STRESS.jumpPer * ov0), ax = 0, ay = 0;
        for (i = 0; i < k; i++) { ax += X[i * 2]; ay += X[i * 2 + 1]; }
        ax /= k; ay /= k;
        for (i = 0; i < k; i++) { X[i * 2] = ax + (X[i * 2] - ax) * jump0; X[i * 2 + 1] = ay + (X[i * 2 + 1] - ay) * jump0; }
      }
    }
    dirty = separate(X, k, dim, rad, passes);
    if (dirty && dim === 2 && k >= STRESS.jumpMin) {   // very crowded (about 2 or more touching pairs per item): one bigger stretch first instead of ten small ones; it stays well under what the small ones would reach
      var ov = overlapsPerItem(X, k, rad);
      if (ov > 2) {
        var jump = Math.min(STRESS.jumpMax, 1 + STRESS.jumpPer * ov), cx0 = 0, cy0 = 0;
        for (i = 0; i < k; i++) { cx0 += X[i * 2]; cy0 += X[i * 2 + 1]; }
        cx0 /= k; cy0 /= k;
        for (i = 0; i < k; i++) { X[i * 2] = cx0 + (X[i * 2] - cx0) * jump; X[i * 2 + 1] = cy0 + (X[i * 2 + 1] - cy0) * jump; }
        dirty = separate(X, k, dim, rad, Math.max(6, passes >> 1));
      }
    }
    for (r = 0; r < rounds && dirty; r++) {
      var cx = 0, cy = 0;
      for (i = 0; i < k; i++) { cx += X[i * dim]; cy += X[i * dim + 1]; }
      cx /= k; cy /= k;
      for (i = 0; i < k; i++) { X[i * dim] = cx + (X[i * dim] - cx) * grow; X[i * dim + 1] = cy + (X[i * dim + 1] - cy) * grow; }
      dirty = separate(X, k, dim, rad, Math.max(6, passes >> 1));
    }
  }

  /**
   * The last word on overlaps. The push-apart passes above get close but, in crowded cores, can stop with a few touching items. This walks
   * the items once; an item that touches another is lifted out and put at the nearest free place on an outward spiral. A moved item only
   * lands where nothing is, so when the walk ends nothing touches anything (by construction, not by hope). `rad(i)` is the item's radius.
   */
  function settleOverlaps(X, k, dim, rad) {
    var rads = new Float64Array(k), rmax = 1, i, j, c;
    for (i = 0; i < k; i++) { rads[i] = rad(i); if (rads[i] > rmax) rmax = rads[i]; }
    var cell = 2 * rmax + 1, tsize = 16; while (tsize < 2 * k) tsize <<= 1;
    var mask = tsize - 1, head = new Int32Array(tsize).fill(-1), next = new Int32Array(k).fill(-1), bucket = new Int32Array(k);
    var hashOf = function (cx, cy) { return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & mask; };
    var link = function (a) { var b = hashOf(Math.floor(X[a * dim] / cell), Math.floor(X[a * dim + 1] / cell)); bucket[a] = b; next[a] = head[b]; head[b] = a; };
    var unlink = function (a) { var b = bucket[a], o = head[b], prev = -1; while (o !== a && o >= 0) { prev = o; o = next[o]; } if (o === a) { if (prev < 0) head[b] = next[a]; else next[prev] = next[a]; } };
    var clash = function (a, x, y, ra) {   // does a disc of radius ra at (x, y) touch any item other than a?
      var cx = Math.floor(x / cell), cy = Math.floor(y / cell);
      for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++) {
        for (var o = head[hashOf(gx, gy)]; o >= 0; o = next[o]) {
          if (o === a) continue;
          var dx = X[o * dim] - x, dy = X[o * dim + 1] - y, need = ra + rads[o];
          if (dx * dx + dy * dy < need * need) return true;
        }
      }
      return false;
    };
    for (i = 0; i < k; i++) link(i);
    var maxX = -Infinity, far = 0;
    for (i = 0; i < k; i++) if (X[i * dim] > maxX) maxX = X[i * dim];
    for (i = 0; i < k; i++) {
      var ra = rads[i], x0 = X[i * dim], y0 = X[i * dim + 1];
      if (!clash(i, x0, y0, ra)) continue;
      unlink(i);
      var placed = false, step = Math.max(2, ra * 0.6);
      for (c = 1; c < 6000; c++) {
        var rho = step * Math.sqrt(c), th = c * 2.399963, nx = x0 + rho * Math.cos(th), ny = y0 + rho * Math.sin(th);
        if (!clash(i, nx, ny, ra)) { X[i * dim] = nx; X[i * dim + 1] = ny; placed = true; break; }
      }
      if (!placed) { far++; X[i * dim] = maxX + cell * far; X[i * dim + 1] = y0; }
      link(i);
    }
  }

  /** separateSparse's passes in WebAssembly (wasm/stress.c, separate_sparse). X is written only at the end. */
  function separateSparseWasm(mod, X, k, rads, passes) {
    var ex = new WebAssembly.Instance(mod, {}).exports, mem = ex.memory, n = X.length, cap = 16; while (cap < 2 * k) cap *= 2;
    var ptr = wasmLayout(ex, [n * 8, k * 8, k * 4 + 4, cap * 8, cap * 4]);
    new Float64Array(mem.buffer, ptr[0], n).set(X); new Float64Array(mem.buffer, ptr[1], k).set(rads);
    var r = ex.separate_sparse(ptr[0], k, ptr[1], passes, ptr[2], ptr[3], ptr[4], cap);
    X.set(new Float64Array(mem.buffer, ptr[0], n));
    return r;
  }
  function separateSparse(X, k, dim, rad, passes) {   // the same job on a hash grid, for pictures too spread out for a plain grid
    var cell = 90, next = new Int32Array(k), head = new Map(), rads = new Float64Array(k), i;
    for (i = 0; i < k; i++) rads[i] = rad(i);
    var wm = dim === 2 && STRESS_WASM.on && k >= STRESS_WASM.minItems ? wasmLoad(STRESS_WASM) : null;
    if (wm) {   // the WebAssembly build of the passes below: the same positions to the last digit; any trouble falls through to JavaScript with X untouched
      try { var sr = separateSparseWasm(wm, X, k, rads, passes || 30); STRESS_WASM.sparseCalls++; return !!sr; } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    for (var pass = 0; pass < (passes || 30); pass++) {
      head.clear(); var moved = false;
      for (i = 0; i < k; i++) { var key = (Math.floor(X[i * dim] / cell) + 4096) * 8192 + Math.floor(X[i * dim + 1] / cell) + 4096; var h0 = head.get(key); next[i] = h0 === undefined ? -1 : h0; head.set(key, i); }
      for (i = 0; i < k; i++) {
        var cx = Math.floor(X[i * dim] / cell) + 4096, cy = Math.floor(X[i * dim + 1] / cell) + 4096, ra = rads[i];
        for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++) {
          var o = head.get(gx * 8192 + gy); if (o === undefined) continue;
          for (; o >= 0; o = next[o]) {
            if (o <= i) continue;
            var dx = X[o * dim] - X[i * dim], dy = X[o * dim + 1] - X[i * dim + 1], dd = Math.sqrt(dx * dx + dy * dy) || 0.01, need = ra + rads[o];
            if (dd < need) { var push = (need - dd) / 2, ux = dx / dd || 1, uy = dy / dd; X[i * dim] -= ux * push; X[i * dim + 1] -= uy * push; X[o * dim] += ux * push; X[o * dim + 1] += uy * push; moved = true; }
          }
        }
      }
      if (!moved) break;
    }
    return !!moved;
  }
  /**
   * Force-directed placement with Barnes-Hut repulsion (quadtree in 2D, octree in 3D). Edges pull like springs, every item pushes
   * every other, heavier (better connected) items push harder, a weak gravity keeps pieces together. X is changed in place.
   * pairs: flat [a, b, a, b, ...]. dim: 2 or 3. hiT, loT: starting and ending step size in units of K (default 2 and 0.02; a gentle clean-up uses less).
   */
  function forceSim(X, k, dim, pairs, mass, iters, K, rnd, hiT, loT) {
    var i, msum = 0;
    for (i = 0; i < k; i++) msum += mass[i];
    var mnorm = msum > 0 ? k / msum : 1; for (i = 0; i < k; i++) mass[i] *= mnorm;
    var wm = FORCE_WASM.on && k >= FORCE_WASM.minItems ? forceModule() : null;
    if (wm) {   // the WebAssembly build of the same rounds (wasm/force.c): same positions to the last digit, about twice as fast; any trouble falls through to the JavaScript below
      try { forceSimWasm(wm, X, k, dim, pairs, mass, iters, K, rnd, hiT, loT); FORCE_WASM.calls++; return; } catch (err) { FORCE_WASM.error = String(err && err.message || err); }
    }
    forceSimJs(X, k, dim, pairs, mass, iters, K, rnd, hiT, loT);
  }
  /* The Force rounds in WebAssembly. Source: wasm/force.c; build: sh wasm/build.sh; embed: python3 wasm/embed.py (puts the bytes between the markers below). The page may carry no
   * WebAssembly rule at all (this page has none); if it does, only 'wasm-unsafe-eval' is needed. `on = false` turns it off, `used()` says whether it ran. */
  var FORCE_WASM = { b64: /*WASM:force:BEGIN*/'AGFzbQEAAAABJgRgAAF8YBJ/f39/f39/f39/f39/f39/fHwAYAN/f38AYAJ/fwF/AgsBA2VudgNybmQAAAMEAwECAwQFAXABAQEFBgEBEICAAgYPAn8BQcDIAAt/AEHAyAALByYDBm1lbW9yeQIAC2ZvcmNlX3JvdW5kAAELX19oZWFwX2Jhc2UDAQrONwOBHAQFfwN8AnsBfCOAgICAAEHAAGsiEiSAgICAAEEAIRNBACABNgKEiICAAEEAIAA2AoCIgIAAQQAgAjYCiIiAgABBACADNgKMiICAAEEAIAQ2ApCIgIAAQQAgBTYClIiAgABBACAGNgKYiICAAEEAIAc2ApyIgIAAQQAgCDYCoIiAgABBACAJNgKkiICAAEEAIAo2AqiIgIAAQQAgCzYCrIiAgABBACANNgKwiICAAEEAIA82AriIgIAAQQBBASANdCIUNgK0iICAAAJAAkACQAJAAkAgDUEBSA0AAkACQCANQQFGDQAgEkEgaiEBIBIhAiANQf7///8HcSITIQoDQCAC/QygyOuF88zh/6DI64XzzOH//QsEACAB/QygyOuF88zhf6DI64XzzOF//QsEACACQRBqIQIgAUEQaiEBIApBfmoiCg0ACyATIA1GDQELIA0gE2shCiASQSBqIBNBA3QiAmohASASIAJqIQIDQCACQqCRr6+4nvNwNwMAIAFCoJGvr7ie8/D/ADcDACABQQhqIQEgAkEIaiECIApBf2oiCg0ACwsCQCAMQQBKIhVFDQBBASEWIA1BAUgNAiANQQN0IQ9BACELA0AgEiEBIBJBIGohAiAAIQogDSETA0ACQCAKKwMAIhcgAisDAGNFDQAgAiAXOQMACwJAIBcgASsDAGRFDQAgASAXOQMACyAKQQhqIQogAkEIaiECIAFBCGohASATQX9qIhMNAAsgACAPaiEAIAtBAWoiCyAMRw0ACwsCQCANQQFODQAgFSEWDAILIA1BAXEhAAJAAkAgDUEBRw0ARAAAAAAAAPA/IRdBACEKDAELIA1B/v///wdxIRNBACEKIBIhASASQSBqIQJEAAAAAAAA8D8hFwNAIAFBCGorAwAgAkEIaisDAKFEAAAAAAAA4D+iRAAAAAAAAPA/oCIYIAErAwAgAisDAKFEAAAAAAAA4D+iRAAAAAAAAPA/oCIZIBcgGSAXZBsiFyAYIBdkGyEXIAJBEGohAiABQRBqIQEgEyAKQQJqIgpHDQALCwJAIABFDQAgEiAKQQN0IgFqKwMAIBJBIGogAWorAwChRAAAAAAAAOA/okQAAAAAAADwP6AiGCAXIBggF2QbIRcLQQBBATYCvIiAgAAgBiAXOQMAIAdBADYCACADQgA3AwAgCEF/NgIAIBUhFiANQR9HDQIMAwsgDEEASiEWC0EAQQE2AryIgIAAIAZCgICAgICAgPg/NwMAIAdBADYCACADQgA3AwAgCEF/NgIACyAUQQEgFEEBShshE0EAIQoCQAJAIBRBBEgNACATQfz///8HcSIKIQIgCSEBA0AgAf0M//////////////////////0LAgAgAUEQaiEBIAJBfGoiAg0ACyAKDQELIBMgCmshAiAJIApBAnRqIQEDQCABQX82AgAgAUEEaiEBIAJBf2oiAg0ACwsgFiEVIA1BAUgNAQtBACELAkACQCANQQJJDQAgBCAFa0EQSQ0AIBJBIGohASASIQIgDUF+cSILIQAgBCEKIAUhEwNAIBMgAf0ABAAgAv0ABAD98AH9DAAAAAAAAOA/AAAAAAAA4D/98gH9CwMAIAr9DAAAAAAAAAAAAAAAAAAAAAD9CwMAIApBEGohCiATQRBqIRMgAkEQaiECIAFBEGohASAAQX5qIgANAAsgCyANRg0BCyALIQICQCANQQFxRQ0AIAUgC0EDdCIBaiASQSBqIAFqKwMAIBIgAWorAwCgRAAAAAAAAOA/ojkDACAEIAFqQgA3AwAgC0EBciECCyALIA1Bf2pGDQAgAkEDdCEBIA0gAmshEyASIQIgEkEgaiEKA0AgBSABaiIAIAogAWoiCysDACACIAFqIg8rAwCgRAAAAAAAAOA/ojkDACAEIAFqIhRCADcDACAAQQhqIAtBCGorAwAgD0EIaisDAKBEAAAAAAAA4D+iOQMAIBRBCGpCADcDACAKQRBqIQogAkEQaiECIAVBEGohBSAEQRBqIQQgE0F+aiITDQALCyAVIRYLAkAgFkUNAEEAIQEDQEEAIAFBABCCgICAACAMIAFBAWoiAUcNAAtBACgCsIiAgAAhDQsCQCANIAxsIgpBAUgNAEEAIRNBACgCiIiAgAAhBAJAIApBAUYNACAKQf7///8HcSITIQIgBCEBA0AgAf0MAAAAAAAAAAAAAAAAAAAAAP0LAwAgAUEQaiEBIAJBfmoiAg0ACyAKIBNGDQELIAogE2shAiAEIBNBA3RqIQEDQCABQgA3AwAgAUEIaiEBIAJBf2oiAg0ACwsCQCAWRQ0AIBAgEKIhGSANIQsgDSEKQQAhEwNAQQAoAqiIgIAAQQA2AgAgE0EDbCEDQQEhAQNAAkBBACgCnIiAgABBACgCqIiAgAAiBCABQX9qIgFBAnRqKAIAIgJBAnQiBWooAgAiAEUNAEEAKAKAiICAACAKIBNsQQN0aiIU/QADAEEAKAKQiICAACAKIAJsQQN0aiIJ/QADAEEAKAKMiICAACACQQN0Ig9qKwMAIhj9FP3zAf3xASEaRAAAAAAAAAAAIRcCQCAKQQNHDQAgFEEQaisDACAJQRBqKwMAIBijoSEXCyAaIBr98gEiG/0hACAb/SEBoCAXIBeioCEYQQAoAqCIgIAAIAVqKAIAIQUCQAJAIABBAUcNACAFIBNGDQIMAQsgBUF+Rg0AQQAoApiIgIAAIA9qKwMAIhwgHEQAAAAAAAAQQKKiIBhEldYm6AsuET4gGEQAAAAAAAAAAGIbo0TsUbgehevpP2MNAEEAKAK0iICAACIAQQFIDQEgAEEBcSEUQQAhBUEAKAKkiICAACAAIAJsQQJ0aiEJAkAgAEEBRg0AIABB/v///wdxIQ9BACEFIAkhAgNAAkAgAigCACIAQQBIDQAgAUH5AUoNACAEIAFBAnRqIAA2AgAgAUEBaiEBCwJAIAJBBGooAgAiAEEASA0AIAFB+QFKDQAgBCABQQJ0aiAANgIAIAFBAWohAQsgAkEIaiECIA8gBUECaiIFRw0ACwsgFEUNASAJIAVBAnRqKAIAIgJBAEgNASABQfkBSg0BIAQgAUECdGogAjYCACABQQFqIQEMAQsCQCAYRI3ttaD3xrA+Y0UNABCAgICAAP0UEICAgIAA/SIB/QwAAAAAAADgvwAAAAAAAOC//fAB/QyamZmZmZm5P5qZmZmZmbk//fIBIRpEexSuR+F6hD8hGAJAQQAoArCIgIAAIg1BA0cNABCAgICAAEQAAAAAAADgv6BEmpmZmZmZuT+iIRdBACgCsIiAgAAhDQsgDSELC0EAKAKIiICAACIKIAsgE2xBA3RqIgIgAv0AAwAgGiAZQQAoAoSIgIAAIBNBA3RqKwMAokEAKAKMiICAACAPaisDAKIgGKMiGP0U/fIB/fAB/QsDAAJAIAtBA0YNACALIQoMAQtBAyELIAogA0EDdGpBEGoiAiAXIBiiIAIrAwCgOQMAQQMhCgsgAQ0ACyATQQFqIhMgDEcNAAsLAkAgDkEBSA0AQQAhE0EAKAKIiICAACIEQRBqIQlBACgCgIiAgAAhBUEAKAKsiICAACEBA0AgBSANIAEoAgAiD2xBA3QiAmoiCv0AAwAgBSANIAFBBGooAgBsQQN0IgBqIhT9AAMA/fEBIRpEAAAAAAAAAAAhFwJAIA1BA0ciCw0AIApBEGorAwAgFEEQaisDAKEhFwsgBCACaiIKIAorAwAgGv0hAESN7bWg98awPiAaIBr98gEiG/0hACAb/SEBoCAXIBeioJ8iGCAYRAAAAAAAAAAAYRsgEKMiGKIiGaE5AwAgBCAAaiICIAIrAwAgGaA5AwAgCkEIaiIKIAorAwAgGv0hASAYoiIZoTkDACACQQhqIgogGSAKKwMAoDkDAAJAIAsNACAJIA9BGGxqIgogCisDACAXIBiiIhehOQMAIAJBEGoiAiAXIAIrAwCgOQMACyABQQhqIQEgE0ECaiITIA5IDQALCwJAIBZFDQBBACEAIA1BA3QhCyANQQFxIQ4gDUH+////B3EhFEEAKAKEiICAACEJIA1BBElBACgCgIiAgAAiFkEAKAKIiICAACIGIA0gDGxBA3QiAWpJIAYgFiABaklxIA1BgICAgAFxQRx2cnIhAyAWIQQgBiEFA0BEAAAAAAAAAAAhGAJAIA1BAUgiDw0AIAkgAEEDdGohE0QAAAAAAAAAACEYIAQhAiAFIQEgDSEKA0AgASABKwMAIAIrAwBEexSuR+F6lL+iIBMrAwCioCIXOQMAIAJBCGohAiABQQhqIQEgGCAXIBeioCEYIApBf2oiCg0ACwsCQCAPDQBEldYm6AsuET4gGJ8iFyAXRAAAAAAAAAAAYRsiFyARIBcgEWMbIBejIRdBACECAkAgAw0AIBf9FCEaQQAhASAUIQIDQCAEIAFqIgogGiAFIAFq/QADAP3yASAK/QADAP3wAf0LAwAgAUEQaiEBIAJBfmoiAg0ACyAUIQIgDSAURg0BCyACQQFyIQECQCAORQ0AIBYgAiANIABsakEDdCICaiIKIBcgBiACaisDAKIgCisDAKA5AwAgASECCyANIAFGDQAgAkEDdCEBIA0gAmshCgNAIAQgAWoiAiAXIAUgAWoiEysDAKIgAisDAKA5AwAgAkEIaiICIBcgE0EIaisDAKIgAisDAKA5AwAgAUEQaiEBIApBfmoiCg0ACwsgBCALaiEEIAUgC2ohBSAAQQFqIgAgDEcNAAsLIBJBwABqJICAgIAAC5EUCQd/AXwHfwF7An8CewN/AXwBeyABQQN0IgNBCGohBEEAKAKwiICAACEFQQAoAoyIgIAAIQZBACgChIiAgAAhBwJAA0AgBiAAQQN0IghqIgkgByADaisDACIKIAkrAwCgOQMAAkAgBUEBSCILDQBBACEMQQAoApCIgIAAIg0gBSAAbEEDdCIOaiEPQQAoAoCIgIAAIhAgBSABbEEDdGohEQJAIAVBBEkNAAJAIA8gECAEIAVsak8NACARIA0gBSAIQQhqbGpJDQELIAr9FCESIAVB/v///wdxIgwhEyAPIQkgESEUA0AgCSASIBT9AAMA/fIBIAn9AAMA/fAB/QsDACAJQRBqIQkgFEEQaiEUIBNBfmoiEw0ACyAFIAxGDQELIAxBAXIhCQJAIAVBAXFFDQAgDyAMQQN0IhRqIhMgCiARIBRqKwMAoiATKwMAoDkDACAJIQwLIAUgCUYNACAQIAMgBWwgDEEDdCIJamohFCANIA4gCWpqIQkgBSAMayETA0AgCSAKIBQrAwCiIAkrAwCgOQMAIAlBCGoiDCAKIBRBCGorAwCiIAwrAwCgOQMAIBRBEGohFCAJQRBqIQkgE0F+aiITDQALC0EAKAKgiICAACAAQQJ0IhRqIQkCQAJAAkACQAJAQQAoApyIgIAAIBRqIhQoAgAiEw4CBAABCyAJKAIAIg9BAEgNAQJAAkAgAkEXSg0AQQAoArSIgIAAIgZBACgCvIiAgABqQQAoAriIgIAASA0BCyAJQX42AgAgFEECNgIADwsgCUF/NgIAIBRBAjYCAAJAAkAgC0UNAEEAIQwMAQtBACEJQQAoApSIgIAAIQtBACgCgIiAgAAhB0EAIQwCQCAFQQFGDQAgCyAFIABsQQN0aiEUIAcgDyAFbEEDdGohE/0MAAAAAAEAAAAAAAAAAAAAACESIAVB/v///wdxIgkhDP0MAAAAAAAAAAAAAAAAAAAAACIVIRYDQCAVQQEgEv0bAHT9EUEBIBL9GwF0/RwBQQEgEv0bAnT9HAJBASAS/RsDdP0cAyAT/QADACAU/QADAP1M/U0gEv0NAAECAwgJCgsAAQIDAAECA/1SIBb9UCEWIBRBEGohFCATQRBqIRMgEv0MAgAAAAIAAAACAAAAAgAAAP2uASESIAxBfmoiDA0ACyAWIBYgEv0NBAUGBwABAgMAAQIDAAECA/1Q/RsAIQwgBSAJRg0BCyAHIAVBA3QiEyAPbCAJQQN0IhFqaiEUIAsgEyAAbCARamohEwNAQQEgCXRBACAUKwMAIBMrAwBmGyAMciEMIBRBCGohFCATQQhqIRMgBSAJQQFqIglHDQALCwJAQQAoAqSIgIAAIAYgAGxBAnRqIAxBAnQiFGooAgAiCUF/Sg0AIAAgDBCDgICAACEJQQAoAqSIgIAAQQAoArSIgIAAIABsQQJ0aiAUaiAJNgIACyAJIA8gAkEBahCCgICAAEEAKAKwiICAACEFQQAoAoyIgIAAIQZBACgChIiAgAAhBwwCCyAJKAIAIQ8LIBQgE0EBajYCACAPQX5GDQMLAkACQCAFQQFIIhBFDQBBACEMDAELIAUgAGxBA3QhD0EAIQlBACgClIiAgAAhC0EAKAKAiICAACERQQAhDAJAIAVBAUYNACALIA9qIRQgESAFIAFsQQN0aiET/QwAAAAAAQAAAAAAAAAAAAAAIRIgBUH+////B3EiCSEM/QwAAAAAAAAAAAAAAAAAAAAAIhUhFgNAIBVBASAS/RsAdP0RQQEgEv0bAXT9HAFBASAS/RsCdP0cAkEBIBL9GwN0/RwDIBP9AAMAIBT9AAMA/Uz9TSAS/Q0AAQIDCAkKCwABAgMAAQID/VIgFv1QIRYgFEEQaiEUIBNBEGohEyAS/QwCAAAAAgAAAAIAAAACAAAA/a4BIRIgDEF+aiIMDQALIBYgFiAS/Q0EBQYHAAECAwABAgMAAQID/VD9GwAhDCAFIAlGDQELIBEgAyAFbCAJQQN0IhNqaiEUIAsgDyATamohEwNAQQEgCXRBACAUKwMAIBMrAwBmGyAMciEMIBRBCGohFCATQQhqIRMgBSAJQQFqIglHDQALCwJAQQAoAqSIgIAAIg9BACgCtIiAgAAiEyAAbEECdGogDEECdGoiESgCACILQX9KDQACQEEAKAK8iICAACILQQAoAriIgIAASA0AQQAoAqCIgIAAIABBAnRqQX42AgAPC0EAIAtBAWo2AryIgIAAQQAoApyIgIAAIAtBAnQiCWpBADYCAEEAKAKYiICAACIUIAtBA3QiDWogFCAIaisDAEQAAAAAAADgP6IiCjkDAEEAKAKgiICAACAJakF/NgIAIAYgDWpCADcDAAJAIBNBAUgNACALIBNsQQJ0IRdBACEOAkAgE0EESQ0AIA8gF2ohCSATQfz///8HcSIOIRQDQCAJ/Qz//////////////////////QsCACAJQRBqIQkgFEF8aiIUDQALIBMgDkYNAQsgDyAXIA5BAnRqaiEJIBMgDmshFANAIAlBfzYCACAJQQRqIQkgFEF/aiIUDQALCwJAIBANAEEAIQ9BACgClIiAgAAiECALIAVsQQN0IglqIRcgECAFIABsQQN0aiEYQQAoApCIgIAAIg4gCWohGSAKmiEaAkAgBUEGSQ0AIAUgCCANa2wgEGogDmtBEEkNACAQIA5rQRBJDQAgBSANIAhrbEEQSQ0AIAr9FCEVIBr9FCEbIAz9ESEW/QwAAAAAAQAAAAAAAAAAAAAAIRIgBUH+////B3EiDyEIIBchCSAYIRQgGSETA0AgE/0MAAAAAAAAAAAAAAAAAAAAAP0LAwAgCSAU/QADACAbIBUgFv0bACAS/RsAdv0RIBb9GwEgEv0bAXb9HAEgFv0bAiAS/RsCdv0cAiAW/RsDIBL9GwN2/RwD/QwBAAAAAQAAAAEAAAABAAAA/U79DAAAAAAAAAAAAAAAAAAAAAD9N/3HAf1S/fAB/QsDACAJQRBqIQkgFEEQaiEUIBNBEGohEyAS/QwCAAAAAgAAAAIAAAACAAAA/a4BIRIgCEF+aiIIDQALIAUgD0YNAQsgD0EBciEJAkAgBUEBcUUNACAZIA9BA3QiFGpCADcDACAXIBRqIBggFGorAwAgCiAaIAwgD3ZBAXEboDkDACAJIQ8LIAUgCUYNACAQIAVBA3QiFCALbCAPQQN0IhNqIghqIQkgECAUIABsIBNqaiEUIA4gCGohEwNAIBNCADcDACAJIBQrAwAgCiAaIAwgD3YiAEEBcRugOQMAIBNBCGpCADcDACAJQQhqIBRBCGorAwAgCiAaIABBAnEboDkDACAJQRBqIQkgFEEQaiEUIBNBEGohEyAFIA9BAmoiD0cNAAsLIBEgCzYCAAsgAkEBaiECIAshAAwBCwsgCSABNgIAIBRBATYCAAsLtQcFBH8BfAl/AXwEe0EAQQAoAryIgIAAIgJBAWo2AryIgIAAQQAoApyIgIAAIAJBAnQiA2pBADYCAEEAKAKYiICAACIEIAJBA3QiBWogBCAAQQN0aisDAEQAAAAAAADgP6IiBjkDAEEAKAKgiICAACADakF/NgIAQQAoAoyIgIAAIAVqQgA3AwACQEEAKAK0iICAACIFQQFIDQAgBSACbCEHQQAoAqSIgIAAIQhBACEJAkAgBUEESQ0AIAggB0ECdGohAyAFQfz///8HcSIJIQQDQCAD/Qz//////////////////////QsCACADQRBqIQMgBEF8aiIEDQALIAUgCUYNAQsgCCAHQQJ0IAlBAnRqaiEDIAUgCWshBANAIANBfzYCACADQQRqIQMgBEF/aiIEDQALCwJAQQAoArCIgIAAIgdBAUgNAEEAIQlBACgClIiAgAAiCCAHIAJsIgpBA3QiA2ohCyAIIAcgAGwiDEEDdGohDUEAKAKQiICAACIOIANqIQ8gBpohEAJAIAdBDEkNACAHIABBA3QiAyACQQN0IgRrbCAIaiAOa0EQSQ0AIAggDmtBEEkNACAHIAQgA2tsQRBJDQAgBv0UIREgEP0UIRIgAf0RIRP9DAAAAAABAAAAAAAAAAAAAAAhFCAHQf7///8HcSIJIQAgCyEDIA0hBCAPIQUDQCAF/QwAAAAAAAAAAAAAAAAAAAAA/QsDACADIBIgESAT/RsAIBT9GwB2/REgE/0bASAU/RsBdv0cASAT/RsCIBT9GwJ2/RwCIBP9GwMgFP0bA3b9HAP9DAEAAAABAAAAAQAAAAEAAAD9Tv0MAAAAAAAAAAAAAAAAAAAAAP03/ccB/VIgBP0AAwD98AH9CwMAIANBEGohAyAEQRBqIQQgBUEQaiEFIBT9DAIAAAACAAAAAgAAAAIAAAD9rgEhFCAAQX5qIgANAAsgByAJRg0BCyAJQQFyIQMCQCAHQQFxRQ0AIA8gCUEDdCIEakIANwMAIAsgBGogBiAQIAEgCXZBAXEbIA0gBGorAwCgOQMAIAMhCQsgByADRg0AIA4gCkEDdCAJQQN0IgRqIgVqIQMgCCAMQQN0IARqaiEEIAggBWohBQNAIANCADcDACAFIAYgECABIAl2IgBBAXEbIAQrAwCgOQMAIANBCGpCADcDACAFQQhqIAYgECAAQQJxGyAEQQhqKwMAoDkDACADQRBqIQMgBEEQaiEEIAVBEGohBSAHIAlBAmoiCUcNAAsLIAIL'/*WASM:force:END*/, mod: null, tried: false, on: true, minItems: 150, calls: 0, error: '', rnd: null };
  /* The stress layout's pair building, shuffle and sweeps, and the overlap push-apart, in WebAssembly (wasm/stress.c, same rules as the Force module above). Pairs are kept as a Uint16 hop code
   * (10 bytes a pair instead of 16, the same numbers). `on = false` turns it off; `minItems`, `min3d` (Distances 3D) and `minClose` (Closeness) are the smallest sizes that use it (the timings in the four browsers showed a small loss below them); `calls`, `calls3` (Distances 3D), `closeCalls`, `sparseCalls` and `sepCalls` count the runs; `error` says why the last try stayed on JavaScript. */
  var STRESS_WASM = { b64: /*WASM:stress:BEGIN*/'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'/*WASM:stress:END*/, mod: null, tried: false, on: true, minItems: 150, min3d: 3000, minClose: 20000, simd: true, calls: 0, calls3: 0, closeCalls: 0, sepCalls: 0, sparseCalls: 0, pairs: 0, error: '' };
  /* Compiles a module's embedded bytes once. Null (and `error` filled in) when WebAssembly is missing, blocked by the page rule, too big to compile on the main thread in some browsers, or broken: callers then stay on JavaScript. */
  function wasmLoad(W) {
    if (!W.tried) {
      W.tried = true;
      try {
        if (typeof WebAssembly === 'object' && W.b64) {
          var b;
          if (typeof Uint8Array.fromBase64 === 'function') b = Uint8Array.fromBase64(W.b64);
          else { var raw = typeof atob === 'function' ? atob(W.b64) : Buffer.from(W.b64, 'base64').toString('binary'); b = new Uint8Array(raw.length); for (var q = 0; q < raw.length; q++) b[q] = raw.charCodeAt(q); }
          W.mod = new WebAssembly.Module(b);
        }
      } catch (err) { W.mod = null; W.error = String(err && err.message || err); }
    }
    return W.mod;
  }
  function forceModule() { return wasmLoad(FORCE_WASM); }
  function forceSimWasm(mod, X, k, dim, pairs, mass, iters, K, rnd, hiT, loT) {
    FORCE_WASM.rnd = rnd;
    /* One instance is kept: the Alike tab asks for one round at a time, and a new instance with a new memory each time took WebKitGTK about 20 ms. A round sets up everything it reads, so nothing is left over from the last call. */
    var ex = FORCE_WASM.kept || new WebAssembly.Instance(mod, { env: { rnd: function () { return FORCE_WASM.rnd(); } } }).exports, mem = ex.memory; FORCE_WASM.kept = null;
    var NC = 1 << dim, cap = 6 * k + 64, np = pairs.length;
    var sizes = [k * dim * 8, k * 8, k * dim * 8, cap * 8, cap * dim * 8, cap * dim * 8, cap * 8, cap * 4, cap * 4, cap * NC * 4, 256 * 4, np * 4];
    var off = (ex.__heap_base.value + 15) & ~15, ptr = sizes.map(function (sz) { var p = off; off = (off + sz + 15) & ~15; return p; });
    var need = off + 65536; if (mem.buffer.byteLength < need) mem.grow(Math.ceil((need - mem.buffer.byteLength) / 65536));
    new Float64Array(mem.buffer, ptr[0], k * dim).set(X.length > k * dim ? X.slice(0, k * dim) : X); new Float64Array(mem.buffer, ptr[1], k).set(mass.length > k ? mass.slice(0, k) : mass); new Int32Array(mem.buffer, ptr[11], np).set(pairs);
    var temp0 = K * (hiT || 2), tempN = K * (loT || 0.02);
    for (var it = 0; it < iters; it++) {
      var temp = temp0 * Math.pow(tempN / temp0, it / Math.max(1, iters - 1));
      ex.force_round(ptr[0], ptr[1], ptr[2], ptr[3], ptr[4], ptr[5], ptr[6], ptr[7], ptr[8], ptr[9], ptr[10], ptr[11], k, dim, np, cap, K, temp);
    }
    X.set(new Float64Array(mem.buffer, ptr[0], k * dim));   // only now: if anything above threw, X is untouched and the JavaScript starts from the same picture
    FORCE_WASM.rnd = null; if (mem.buffer.byteLength <= 16777216) FORCE_WASM.kept = ex;   /* the memory of a very big map is given back; after a fault nothing is kept */
  }
  function forceSimJs(X, k, dim, pairs, mass, iters, K, rnd, hiT, loT) {
    var NC = 1 << dim, cap = 6 * k + 64, FX = new Float64Array(k * dim), i, j, d, it;
    var tm = new Float64Array(cap), tcx = new Float64Array(cap * dim), tc = new Float64Array(cap * dim), th = new Float64Array(cap), tn = new Int32Array(cap), tb = new Int32Array(cap), tch = new Int32Array(cap * NC);
    var cnt, stack = new Int32Array(256), K2 = K * K, theta2 = 0.81;
    function newNode(parent, q) {
      var id = cnt++, h = th[parent] / 2;
      th[id] = h; tm[id] = 0; tn[id] = 0; tb[id] = -1; for (var c = 0; c < NC; c++) tch[id * NC + c] = -1;
      for (var a = 0; a < dim; a++) { tcx[id * dim + a] = 0; tc[id * dim + a] = tc[parent * dim + a] + ((q >> a) & 1 ? h : -h); }
      return id;
    }
    function quad(nd, i) { var q = 0; for (var a = 0; a < dim; a++) if (X[i * dim + a] >= tc[nd * dim + a]) q |= 1 << a; return q; }
    function ins(nd, i, depth) {
      var m = mass[i];
      tm[nd] += m; for (var a = 0; a < dim; a++) tcx[nd * dim + a] += X[i * dim + a] * m;
      if (tn[nd] === 0) { tb[nd] = i; tn[nd] = 1; return; }
      if (tn[nd] === 1 && tb[nd] >= 0) {
        var b = tb[nd];
        if (depth >= 24 || cnt + NC >= cap) { tb[nd] = -2; tn[nd] = 2; return; }
        tb[nd] = -1; tn[nd] = 2;
        var qb = quad(nd, b), cb = tch[nd * NC + qb]; if (cb < 0) cb = tch[nd * NC + qb] = newNode(nd, qb);
        ins(cb, b, depth + 1);
      } else if (tb[nd] === -2) { tn[nd]++; return; } else tn[nd]++;
      var qi = quad(nd, i), ci = tch[nd * NC + qi]; if (ci < 0) { if (cnt >= cap) { tb[nd] = -2; return; } ci = tch[nd * NC + qi] = newNode(nd, qi); }
      ins(ci, i, depth + 1);
    }
    var temp0 = K * (hiT || 2), tempN = K * (loT || 0.02);
    for (it = 0; it < iters; it++) {
      var temp = temp0 * Math.pow(tempN / temp0, it / Math.max(1, iters - 1));
      // bounds and tree
      var lo = new Array(dim).fill(Infinity), hi = new Array(dim).fill(-Infinity);
      for (i = 0; i < k; i++) for (d = 0; d < dim; d++) { var v = X[i * dim + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; }
      var half = 1; for (d = 0; d < dim; d++) half = Math.max(half, (hi[d] - lo[d]) / 2 + 1);
      cnt = 1; th[0] = half; tm[0] = 0; tn[0] = 0; tb[0] = -1; for (var c0 = 0; c0 < NC; c0++) tch[c0] = -1;
      for (d = 0; d < dim; d++) { tc[d] = (lo[d] + hi[d]) / 2; tcx[d] = 0; }
      for (i = 0; i < k; i++) ins(0, i, 0);
      FX.fill(0);
      // repulsion
      for (i = 0; i < k; i++) {
        var sp = 0; stack[sp++] = 0;
        while (sp) {
          var nd = stack[--sp]; if (!tn[nd]) continue;
          var dv0 = X[i * dim] - tcx[nd * dim] / tm[nd], dv1 = X[i * dim + 1] - tcx[nd * dim + 1] / tm[nd], dv2 = dim === 3 ? X[i * dim + 2] - tcx[nd * dim + 2] / tm[nd] : 0;   // plain numbers, not a small array per visit (Firefox pays for those)
          var r2 = dv0 * dv0 + dv1 * dv1 + dv2 * dv2;
          if (tn[nd] === 1 && tb[nd] === i) continue;
          var leaf = tn[nd] === 1 || tb[nd] === -2 || (4 * th[nd] * th[nd]) / (r2 || 1e-9) < theta2;
          if (leaf) {
            if (r2 < 1e-6) { dv0 = (rnd() - 0.5) * 0.1; dv1 = (rnd() - 0.5) * 0.1; if (dim === 3) dv2 = (rnd() - 0.5) * 0.1; r2 = 0.01; }
            var f = K2 * mass[i] * tm[nd] / r2;
            FX[i * dim] += dv0 * f; FX[i * dim + 1] += dv1 * f; if (dim === 3) FX[i * dim + 2] += dv2 * f;
          } else for (var cc = 0; cc < NC; cc++) { var ch = tch[nd * NC + cc]; if (ch >= 0 && sp < 250) stack[sp++] = ch; }
        }
      }
      // springs
      for (j = 0; j < pairs.length; j += 2) {
        var a2 = pairs[j], b2 = pairs[j + 1], e0 = X[a2 * dim] - X[b2 * dim], e1 = X[a2 * dim + 1] - X[b2 * dim + 1], e2 = dim === 3 ? X[a2 * dim + 2] - X[b2 * dim + 2] : 0;
        var dist = Math.sqrt(e0 * e0 + e1 * e1 + e2 * e2) || 1e-6, fa = dist / K;
        FX[a2 * dim] -= e0 * fa; FX[b2 * dim] += e0 * fa; FX[a2 * dim + 1] -= e1 * fa; FX[b2 * dim + 1] += e1 * fa;
        if (dim === 3) { FX[a2 * dim + 2] -= e2 * fa; FX[b2 * dim + 2] += e2 * fa; }
      }
      // gravity and move
      for (i = 0; i < k; i++) {
        var mag2 = 0;
        for (d = 0; d < dim; d++) { FX[i * dim + d] -= X[i * dim + d] * 0.02 * mass[i]; mag2 += FX[i * dim + d] * FX[i * dim + d]; }
        var mag = Math.sqrt(mag2) || 1e-9, step = Math.min(mag, temp) / mag;
        for (d = 0; d < dim; d++) X[i * dim + d] += FX[i * dim + d] * step;
      }
    }
  }
  /** Where each arrangement puts things. All return centers (dim numbers per item) around the origin. */

  /**
   * Plain-words advice about the network arrangements for a network of n items: what the chosen one is best at and, where it matters,
   * what a different choice would give. Returns { text, offer, secs }; offer is the arrangement worth suggesting (or ''), secs the rough
   * time of best quality here (browsers, a typical laptop).
   */
  function arrangeAdvice(arr, n, card, est) {
    var cardOk = !!(card && card.max >= n && n >= (card.min || 0) && n > STRESS.fullMax), secs = Math.max(1, Math.round(cardOk ? (est && est.card ? est.card(n) : 0.07 * n / 1000 + 0.3) : (est && est.cpu ? est.cpu(n) : 3.5e-8 * n * n))), big = n > STRESS.fullMax && (n <= STRESS.exactMax || cardOk), since = ' (about ' + secs + (secs === 1 ? ' second' : ' seconds') + ' for ' + n.toLocaleString('en-US') + ' items' + (cardOk ? ', with your graphics card' : '') + ')';
    if (arr === 'stress') return n > STRESS.exactMax && !cardOk ? { text: 'Page distances follow the number of links between items. At this size a quick sample of pairs is used.', offer: '', secs: 0 }
      : big ? { text: 'Page distances follow the number of links between items. At this size a quick sample of pairs is used; "Distances, best quality" uses every pair and is truer' + since + '.', offer: 'stressBest', secs: secs }
      : { text: 'Page distances follow the number of links between items. At this size every pair is used.', offer: '', secs: 0 };
    if (arr === 'stressBest') return big ? { text: 'Uses every pair of items for the truest distances' + since + '.', offer: '', secs: secs }
      : { text: n <= STRESS.fullMax ? 'At this size "Distances" already uses every pair, so this gives the same picture.' : 'Above ' + STRESS.exactMax.toLocaleString('en-US') + ' items this falls back to the quick sample of pairs.', offer: '', secs: 0 };
    if (arr === 'closeness') return { text: 'Linked items sit nearest each other. Best for "who is next to whom?"; distances across the picture are less true than with Distances.', offer: '', secs: 0 };
    if (arr === 'force') return { text: 'Springs pull linked items together while everything pushes apart: the classic network picture.', offer: '', secs: 0 };
    return { text: '', offer: '', secs: 0 };
  }
  var ARRANGE_NAMES = { stress: 'Distances (stress)', closeness: 'Closeness (nearest are linked)', stressBest: 'Distances, best quality (slower)', force: 'Force (springs)', circle: 'Circle', rings: 'Rings by importance', groups: 'Group clusters', radial: 'Radial tree', grid: 'Grid', force3d: '3D force', stress3d: 'Distances 3D (stress)', sphere: 'Sphere', stack: 'Stacked group planes' };
  function arrangeAll(kind, nodes, adj, size, rnd, EDGE) {
    var k = nodes.length, i, dim = /3d|sphere|stack/.test(kind) ? 3 : 2, X = new Float64Array(k * dim);
    var deg = nodes.map(function (n, ix) { return adj[ix].length; });
    var byImp = nodes.map(function (n, ix) { return ix; }).sort(function (a, b) { return deg[b] - deg[a] || a - b; });
    var gOrder = function () {
      var gs = new Map(); nodes.forEach(function (n, ix) { var g = n.group || ''; if (!gs.has(g)) gs.set(g, []); gs.get(g).push(ix); });
      var keys = Array.from(gs.keys()).sort(function (a, b) { return gs.get(b).length - gs.get(a).length || (a < b ? -1 : 1); });
      keys.forEach(function (g) { gs.get(g).sort(function (a, b) { return deg[b] - deg[a] || a - b; }); });
      return { keys: keys, map: gs };
    };
    var avgSize = nodes.reduce(function (a, n) { return a + size(n); }, 0) / Math.max(1, k) + 14;
    if (kind === 'circle') {
      var gg = gOrder(), ord = []; gg.keys.forEach(function (g) { gg.map.get(g).forEach(function (ix) { ord.push(ix); }); });
      var R = Math.max(120, ord.length * avgSize * 0.8 / (2 * Math.PI));
      ord.forEach(function (ix, r) { var a = (r / ord.length) * 2 * Math.PI - Math.PI / 2; X[ix * 2] = R * Math.cos(a); X[ix * 2 + 1] = R * Math.sin(a); });
    } else if (kind === 'rings') {
      var left = byImp.slice(), ring = 0, placed = 0;
      while (left.length) {
        var R2 = ring === 0 ? 0 : ring * avgSize * 1.7, cap = ring === 0 ? 1 : Math.max(6, Math.floor(2 * Math.PI * R2 / (avgSize * 1.15)));
        var take = left.splice(0, cap), gm = new Map(); take.forEach(function (ix) { var g = nodes[ix].group || ''; if (!gm.has(g)) gm.set(g, []); gm.get(g).push(ix); });
        var seq = []; Array.from(gm.keys()).sort().forEach(function (g) { gm.get(g).forEach(function (ix) { seq.push(ix); }); });
        seq.forEach(function (ix, r) { var a = (r / seq.length) * 2 * Math.PI + ring * 0.5; X[ix * 2] = R2 * Math.cos(a); X[ix * 2 + 1] = R2 * Math.sin(a); });
        ring++; placed += take.length;
      }
    } else if (kind === 'grid') {
      var g2 = gOrder(), ord2 = []; g2.keys.forEach(function (g) { g2.map.get(g).forEach(function (ix) { ord2.push(ix); }); });
      var cols = Math.max(1, Math.ceil(Math.sqrt(ord2.length * 1.5))), cw = avgSize * 1.5;
      ord2.forEach(function (ix, r) { X[ix * 2] = (r % cols) * cw; X[ix * 2 + 1] = Math.floor(r / cols) * cw; });
    } else if (kind === 'groups') {
      var g3 = gOrder(), gi = g3.keys.length, gc = new Float64Array(gi * 2), grad = new Float64Array(gi), gidx = new Map();
      g3.keys.forEach(function (g, q) { gidx.set(g, q); grad[q] = Math.sqrt(g3.map.get(g).length + 0.5) * avgSize * 0.62 * 1.35 + avgSize * 1.1; });
      var between = new Map();
      nodes.forEach(function (n, ix) { adj[ix].forEach(function (o) { if (o > ix) { var a = gidx.get(nodes[ix].group || ''), b = gidx.get(nodes[o].group || ''); if (a !== b) { var kk = a < b ? a * 100003 + b : b * 100003 + a; between.set(kk, (between.get(kk) || 0) + 1); } } }); });
      var gp = []; between.forEach(function (c, kk) { gp.push(Math.floor(kk / 100003), kk % 100003); });
      g3.keys.forEach(function (g, q) { var a = q * 2.399963, r = Math.sqrt(q + 1) * 160; gc[q * 2] = r * Math.cos(a); gc[q * 2 + 1] = r * Math.sin(a); });
      var gm2 = new Float64Array(gi).fill(1); for (i = 0; i < gi; i++) gm2[i] = grad[i] / 40;
      if (gi > 1) { forceSim(gc, gi, 2, gp, gm2, 160, 220, rnd);
        separateGroups(gc, gi, function (q) { return grad[q] + 10; });
      }
      g3.keys.forEach(function (g, q) { g3.map.get(g).forEach(function (ix, r) { var a = r * 2.399963, rad = avgSize * 0.62 * Math.sqrt(r + 0.5) * 1.35; X[ix * 2] = gc[q * 2] + rad * Math.cos(a); X[ix * 2 + 1] = gc[q * 2 + 1] + rad * Math.sin(a); }); });
    } else if (kind === 'sphere') {
      var g4 = gOrder(), ord4 = []; g4.keys.forEach(function (g) { g4.map.get(g).forEach(function (ix) { ord4.push(ix); }); });
      var Rs = Math.max(150, Math.sqrt(ord4.length) * avgSize * 0.8), ga = Math.PI * (3 - Math.sqrt(5));
      ord4.forEach(function (ix, r) { var y = ord4.length > 1 ? 1 - 2 * r / (ord4.length - 1) : 0, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = r * ga; X[ix * 3] = Rs * rr * Math.cos(th); X[ix * 3 + 1] = Rs * y; X[ix * 3 + 2] = Rs * rr * Math.sin(th); });
    } else if (kind === 'stack') {
      var g5 = gOrder(), nL = g5.keys.length, gapZ = Math.max(120, avgSize * 3);
      g5.keys.forEach(function (g, q) { g5.map.get(g).forEach(function (ix, r) { var a = r * 2.399963, rad = avgSize * 0.62 * Math.sqrt(r + 0.5) * 1.5; X[ix * 3] = rad * Math.cos(a); X[ix * 3 + 1] = rad * Math.sin(a); X[ix * 3 + 2] = (q - (nL - 1) / 2) * gapZ; }); });
    }
    return { X: X, dim: dim };
  }

  /** One sweep of stochastic gradient descent over the pairs, in the order given (a small function on purpose: engines compile small hot loops best). */
  function sgdPass(X, pa, pb, pd, pw, ord, cnt, eta) {
    for (var q = 0; q < cnt; q++) {
      var p = ord[q], mu = pw[p] * eta; if (mu > 1) mu = 1;
      var a2 = pa[p] * 2, b2 = pb[p] * 2, dx = X[a2] - X[b2], dy = X[a2 + 1] - X[b2 + 1], mag = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      var r = (mu * (mag - pd[p])) / (2 * mag), rx = r * dx, ry = r * dy;
      X[a2] -= rx; X[a2 + 1] -= ry; X[b2] += rx; X[b2 + 1] += ry;
    }
  }

  /** The same sweep over the pairs as they lie in memory (forward or backward): no index lookups, so the memory is read in a straight line. */
  function sgdSweep(X, pa, pb, pd, pw, cnt, eta, back) {
    var q = back ? cnt - 1 : 0, step = back ? -1 : 1;
    for (var n = 0; n < cnt; n++, q += step) {
      var mu = pw[q] * eta; if (mu > 1) mu = 1;
      var a2 = pa[q] * 2, b2 = pb[q] * 2, dx = X[a2] - X[b2], dy = X[a2 + 1] - X[b2 + 1], mag = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      var r = (mu * (mag - pd[q])) / (2 * mag), rx = r * dx, ry = r * dy;
      X[a2] -= rx; X[a2 + 1] -= ry; X[b2] += rx; X[b2 + 1] += ry;
    }
  }

  /* Tuning knobs for the flat Force arrangement (the benchmark may change them; the app never does). stressMin and stressMax: pieces of at least stressMin and under stressMax items start from the Distances picture (stressMin 0 = never; at 30,000 items the timings in the four browsers were mixed on dense maps, so bigger pieces keep the old start); polish: force rounds after it. */
  /* The graphics card may do the Force rounds of a big piece (see engine-client.js): external(X, k, pairs, mass, rounds) fills X and returns true, or returns false to let the engine do them. */
  var FORCE_EXT = { external: null };
  var FORCE2 = { tinyMax: 40, tinyRounds: 60, stressMin: 5000, stressMax: 20000, polish: 40, polishHi: 3, polishLo: 0.05, spread: 0.6, linkPow: 0.75, linkMax: 8, linkA: 1.3, linkDense: 4, denseHi: 1, denseRounds: 40, fanTight: 0.4, fanTightDense: 1 };
  /* Tuning knobs for the closeness arrangement. */
  var CLOSE = { epochs: 150, neg: 10, a: 1, b: 1, clip: 4, fromStress: 1, alpha0: 0.25 };

  /**
   * Closeness arrangement for one connected piece: starts from the Stress picture (so the overall shape is right), then linked items are pulled together and random other items are pushed away, with a force
   * that falls off slowly with distance (the kernel of t-SNE and UMAP; sampled repulsion as in LargeVis). It asks "are my links my nearest
   * items?", where Stress asks "is the distance right?".
   */
  function closenessComponent(X, k, members, adj, locArr, root, EDGE, rnd) {
    if (CLOSE.fromStress) stressComponent(X, k, members, adj, locArr, root, EDGE, rnd);
    var C = CLOSE, i, j, e, ep, r, nE = 0, sc = 1 / EDGE, U = new Float64Array(2 * k);
    for (i = 0; i < 2 * k; i++) U[i] = X[i] * sc;
    var ea = [], eb = [];
    for (i = 0; i < k; i++) { var lst = adj[members[i]]; for (j = 0; j < lst.length; j++) { var w = locArr[lst[j]]; if (w > i) { ea.push(i); eb.push(w); } } }
    nE = ea.length;
    var s = (rnd() * 4294967296) | 0 || 1;
    function nextInt(n) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296 * n) | 0; }
    var a = C.a, b = C.b, bOne = b === 1, clip = C.clip, epochs = k <= 20000 ? C.epochs : k <= 100000 ? 60 : 20, neg = k <= 20000 ? C.neg : 5;   // big pieces: fewer rounds and fewer pushes
    var wm = STRESS_WASM.on && bOne && k >= STRESS_WASM.minClose ? wasmLoad(STRESS_WASM) : null;
    if (wm) {   // the rounds below in WebAssembly (wasm/stress.c, closeness): the same positions to the last digit; any trouble leaves U as it was and the JavaScript runs
      try { closenessWasm(wm, U, k, ea, eb, nE, s, epochs, neg, a, b, clip, C.alpha0); STRESS_WASM.closeCalls++; epochs = 0; } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    for (ep = 0; ep < epochs; ep++) {
      var alpha = C.alpha0 * (1 - ep / epochs);
      for (e = 0; e < nE; e++) {
        var p = ea[e], q = eb[e], dx = U[2 * p] - U[2 * q], dy = U[2 * p + 1] - U[2 * q + 1], d2 = dx * dx + dy * dy;
        var g = d2 > 0 ? (bOne ? -2 * a / (1 + a * d2) : -2 * a * b * Math.pow(d2, b - 1) / (1 + a * Math.pow(d2, b))) : 0;   // with b = 1 (always, in the app) the powers are 1 and d2 exactly: no pow() calls
        var mx = g * dx, my = g * dy; if (mx > clip) mx = clip; else if (mx < -clip) mx = -clip; if (my > clip) my = clip; else if (my < -clip) my = -clip;
        U[2 * p] += alpha * mx; U[2 * p + 1] += alpha * my; U[2 * q] -= alpha * mx; U[2 * q + 1] -= alpha * my;
        for (r = 0; r < neg; r++) {
          var c = nextInt(k); if (c === p) continue;
          var rx = U[2 * p] - U[2 * c], ry = U[2 * p + 1] - U[2 * c + 1], r2 = rx * rx + ry * ry;
          var gr = 2 * b / ((0.001 + r2) * (1 + a * (bOne ? r2 : Math.pow(r2, b))));
          var qx = gr * rx, qy = gr * ry; if (qx > clip) qx = clip; else if (qx < -clip) qx = -clip; if (qy > clip) qy = clip; else if (qy < -clip) qy = -clip;
          U[2 * p] += alpha * qx; U[2 * p + 1] += alpha * qy;
        }
      }
    }
    // scale so that the middle link is EDGE long
    var ls = new Float64Array(nE); for (e = 0; e < nE; e++) ls[e] = Math.hypot(U[2 * ea[e]] - U[2 * eb[e]], U[2 * ea[e] + 1] - U[2 * eb[e] + 1]);
    ls.sort(); var med = nE ? ls[nE >> 1] : 1; if (!(med > 1e-9)) med = 1;
    var f = EDGE / med; for (i = 0; i < 2 * k; i++) X[i] = U[i] * f;
  }

  /* Tuning knobs for the stress layout (the benchmark page changes them to compare settings; the app never does). */
  var exactNow = false;
  var previewCache = null;   // the grown-back picture of the biggest piece, kept by an early-preview build so the final build skips the work that made it
  var STRESS = { previewSmall: 0.5, fullMax: 4000, pivMin: 30, pivMax: 120, pivBudget: 300000, iters: 36, fullIters: 30, near: 100, nearBig: 60, pivW: 0.3, settle: 1, growRounds: 12, grow: 1.1, reshuffle: false, sepPasses: 30, sepBigMin: 50000, sepPassesBig: 10, spread: 0.35, exactMax: 20000, exactIters: 0, multi: 1, multiMin: 4000, multiCoarse: 2000, multiEta: 0.12, multiIters: 3, multiJitter: 0.05, multiPiv: 6, multiNear: 6, jumpMin: 20000, jumpFirstMin: 80000, jumpMax: 1.7, jumpPer: 0.2, previewMin: 40000, previewStop: false, previewHit: false, direct: 1, ovTarget: 0.7, ovMax: 6, ovPasses: 10, ovLeave: 0.6, dense: 1, denseMax: 4000, refitMax: 4000, refitMin: 0, refitEta: 4, refitBase: 1000, refitCost: 2e8, refitShare: 0.5 };   // exactIters 0 = by size

  /**
   * "Best quality" stress for one connected piece: every pair of items is used, with the hop counts kept in one byte each (k*k bytes,
   * 100 MB for 10,000 items) instead of 16 bytes per pair. Items are numbered in a random order first, so sweeping each item against
   * the next items in that numbering is a random pair order, and the memory is read in straight lines.
   */
  function stressExact(X, k, off, nbr, EDGE, rnd, iters) {
    var T = STRESS, nm = k >> 1, D = new Uint8Array(nm * k), rp = new Int32Array(k), i, j, t, m, r, c;
    for (i = 0; i < k; i++) rp[i] = i;
    for (i = k - 1; i > 0; i--) { j = (rnd() * (i + 1)) | 0; r = rp[i]; rp[i] = rp[j]; rp[j] = r; }
    var ri = new Int32Array(k), off2 = new Int32Array(k + 1), nbr2 = new Int32Array(nbr.length), dist = new Int32Array(k), queue = new Int32Array(k), maxD = 1;
    for (r = 0; r < k; r++) ri[rp[r]] = r;
    for (r = 0; r < k; r++) { off2[r + 1] = off2[r] + off[rp[r] + 1] - off[rp[r]]; for (j = off[rp[r]], c = off2[r]; j < off[rp[r] + 1]; j++, c++) nbr2[c] = ri[nbr[j]]; }   // the same links, in the new numbering
    // D[(m-1)*k + i] = hops between numbered items i and (i+m) mod k, for offsets m = 1..k/2: each pair once, and one offset lies in a straight line.
    // 32 searches run side by side: every item holds a 32-bit mask of the searches that have reached it, so one pass over a link moves 32 searches
    // one step. Rows of a block are kept in a small table and written across in pieces (writing one byte at a time down a column is slow).
    var BL = 64, tmp = new Uint8Array(BL * nm), rL = new Int32Array(k), rH = new Int32Array(k), fL = new Int32Array(k), fH = new Int32Array(k), aL = new Int32Array(k), aH = new Int32Array(k);
    var list = new Int32Array(k), list2 = new Int32Array(k), touched = new Int32Array(k), seenT = new Uint8Array(k);
    for (var r0 = 0; r0 < k; r0 += BL) {
      var nb = Math.min(BL, k - r0), nl = nb, level = 0, bb;
      rL.fill(0); rH.fill(0); tmp.fill(0);
      for (bb = 0; bb < nb; bb++) { if (bb < 32) rL[r0 + bb] = fL[r0 + bb] = 1 << bb; else rH[r0 + bb] = fH[r0 + bb] = 1 << (bb - 32); list[bb] = r0 + bb; }
      while (nl > 0) {
        level++; var nt = 0, u, e, e1, v;
        if (level > 254) return false;   // hop counts are kept in one byte; a piece this stretched out is left to the pivot version
        for (var li = 0; li < nl; li++) {   // push: every item that just got reached hands its masks to its neighbors
          u = list[li]; var fl = fL[u], fh = fH[u];
          for (e = off2[u], e1 = off2[u + 1]; e < e1; e++) { v = nbr2[e]; if (!seenT[v]) { seenT[v] = 1; touched[nt++] = v; } aL[v] |= fl; aH[v] |= fh; }
        }
        for (li = 0; li < nl; li++) { fL[list[li]] = 0; fH[list[li]] = 0; }
        var nl2 = 0, dv = level > 255 ? 255 : level;
        for (var ti = 0; ti < nt; ti++) {
          v = touched[ti]; seenT[v] = 0;
          var nxL = aL[v] & ~rL[v], nxH = aH[v] & ~rH[v]; aL[v] = 0; aH[v] = 0;
          if (!(nxL | nxH)) continue;
          rL[v] |= nxL; rH[v] |= nxH; fL[v] = nxL; fH[v] = nxH; list2[nl2++] = v;
          if (dv > maxD) maxD = dv;
          var base = v - r0; if (base < 0) base += k;
          if (base - (nb - 1) > nm) continue;   // all of this item's pairs are the second half of their pair (offset above k/2): nothing to write
          for (var wd = 0; wd < 2; wd++) {
            var nx = wd ? nxH : nxL;
            while (nx) {
              var low = nx & -nx; nx ^= low; bb = 31 - Math.clz32(low) + wd * 32;
              m = v - (r0 + bb); if (m < 0) m += k;
              if (m > nm || (m + m === k && r0 + bb >= nm)) continue;
              tmp[bb * nm + m - 1] = dv;
            }
          }
        }
        var sw = list; list = list2; list2 = sw; nl = nl2;
      }
      for (m = 0; m < nm; m++) { var ob = m * k + r0; for (var b2 = 0; b2 < nb; b2++) D[ob + b2] = tmp[b2 * nm + m]; }
    }
    var Yx = new Float64Array(k), Yy = new Float64Array(k);   // x and y in separate arrays: faster to read in a straight line
    for (r = 0; r < k; r++) { Yx[r] = X[2 * rp[r]]; Yy[r] = X[2 * rp[r] + 1]; }
    var pdT = new Float64Array(256), wT = new Float64Array(256), ord = new Int32Array(nm);
    for (i = 1; i < 256; i++) { pdT[i] = i * EDGE; wT[i] = 1 / (i * i); }
    for (m = 0; m < nm; m++) ord[m] = m + 1;
    var sched = iters <= 2 ? [0.1, 0.5] : iters === 3 ? [0.3, 0.3] : [1, 0.1], etaMax = maxD * maxD * (STRESS.exHi || sched[0]), etaMin = STRESS.exLo || sched[1], lambda = Math.log(etaMax / etaMin) / Math.max(1, iters - 1);   // fewer sweeps start from a smaller first step
    for (t = 0; t < iters; t++) {
      var eta = etaMax * Math.exp(-lambda * t);
      for (m = nm - 1; m > 0; m--) { j = (rnd() * (m + 1)) | 0; c = ord[m]; ord[m] = ord[j]; ord[j] = c; }
      for (var q = 0; q < nm; q++) {   // one offset at a time, in a random order: successive pairs are far apart in the picture's history
        m = ord[q];
        var row = (m - 1) * k, lim = m + m === k ? nm : k;
        for (var seg = 0; seg < 2; seg++) {   // items i with i+m inside the list, then the ones that wrap round to the start
          var i0 = seg ? k - m : 0, i1 = seg ? lim : Math.min(lim, k - m), sh = seg ? m - k : m;
          for (i = i0; i < i1; i++) {
            var dd = D[row + i]; if (dd === 0) continue;
            j = i + sh;
            var mu = wT[dd] * eta; if (mu > 1) mu = 1;
            var dx = Yx[i] - Yx[j], dy = Yy[i] - Yy[j], mag = Math.sqrt(dx * dx + dy * dy) + 1e-9, f = 0.5 * mu * (1 - pdT[dd] / mag), rx = f * dx, ry = f * dy;
            Yx[i] -= rx; Yy[i] -= ry; Yx[j] += rx; Yy[j] += ry;
          }
        }
      }
    }
    for (r = 0; r < k; r++) { X[2 * rp[r]] = Yx[r]; X[2 * rp[r] + 1] = Yy[r]; }
  }

  /** Shrinks a piece by about half: each item is paired with an unpaired neighbor (the neighbor with the fewest links first, items taken in a random order); pairs become one item. Returns the map from items to merged items and the merged piece's links (compressed rows). */
  function coarsenCsr(k, off, nbr, rnd) {
    var map = new Int32Array(k).fill(-1), ord = new Int32Array(k), i, j, kc = 0;
    for (i = 0; i < k; i++) ord[i] = i;
    for (i = k - 1; i > 0; i--) { j = (rnd() * (i + 1)) | 0; var t = ord[i]; ord[i] = ord[j]; ord[j] = t; }
    for (i = 0; i < k; i++) {
      var u = ord[i]; if (map[u] >= 0) continue;
      var best = -1, bd = 1e9;
      for (j = off[u]; j < off[u + 1]; j++) { var w = nbr[j]; if (map[w] < 0 && w !== u) { var dw = off[w + 1] - off[w]; if (dw < bd) { bd = dw; best = w; } } }
      map[u] = kc; if (best >= 0) map[best] = kc; kc++;
    }
    var cnt = new Int32Array(kc + 1), stamp = new Int32Array(kc).fill(-1), members = new Int32Array(k), mo = new Int32Array(kc + 1);
    for (i = 0; i < k; i++) cnt[map[i] + 1]++;
    for (i = 0; i < kc; i++) cnt[i + 1] += cnt[i];
    var fill = cnt.slice(0, kc);
    for (i = 0; i < k; i++) members[fill[map[i]]++] = i;
    var off2 = new Int32Array(kc + 1), nb2 = new Int32Array(nbr.length), m = 0;
    for (var c = 0; c < kc; c++) {
      for (var q = cnt[c]; q < cnt[c + 1]; q++) {
        var v = members[q];
        for (j = off[v]; j < off[v + 1]; j++) { var d = map[nbr[j]]; if (d !== c && stamp[d] !== c) { stamp[d] = c; nb2[m++] = d; } }
      }
      off2[c + 1] = m;
    }
    return { kc: kc, map: map, off: off2, nbr: nb2.slice(0, m) };
  }
  /** The scale (positions times it) at which the page's distances best fit the hop counts times EDGE, from a few breadth-first searches. */
  /* Math.hypot of two numbers as V8 works it out (largest part first, then a compensated sum), written out: the same digits in Chromium and
   * Node, and no list of arguments made for each call (25 MB of garbage at 100,000 items). */
  function hyp2(a, b) {
    a = a < 0 ? -a : a; b = b < 0 ? -b : b;
    if (a !== a || b !== b) return a === Infinity || b === Infinity ? Infinity : NaN;
    var m = a > b ? a : b; if (m === Infinity) return Infinity; if (m === 0) return 0;
    var p = a / m, q = b / m, sum = p * p + q * q;
    return Math.sqrt(sum) * m;
  }
  /* Used only where it gives exactly this browser's own Math.hypot (V8 does; Firefox and WebKit work hypot out another way, so they keep
   * Math.hypot and their pictures stay exactly as before). Checked once on 4,000 pairs of every size. */
  var HYP_SAME = null;   /* worked out on first use (fitScale), not at load: the 4,000-pair check took about 2 ms of every engine start, in the page and in each helper thread */
  var hypSame = function () { return HYP_SAME === null ? (HYP_SAME = hypCheck()) : HYP_SAME; };
  function hypCheck() {
    var s = 0x2545f491, r = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    for (var i = 0; i < 4000; i++) { var a = (r() - 0.5) * Math.pow(10, (i % 9) - 2), b = (r() - 0.5) * Math.pow(10, ((i * 7) % 9) - 2); if (hyp2(a, b) !== Math.hypot(a, b)) return false; }
    return true;
  }
  function fitScale(X, k, off, nbr, EDGE) {
    var dist = new Int32Array(k), queue = new Int32Array(k), num = 0, den = 0, ns = Math.min(8, k), s, t, hs = hypSame(), m2 = off[k];
    for (s = 0; s < ns; s++) {
      var src = Math.floor(s * k / ns); dist.fill(-1); dist[src] = 0; queue[0] = src;
      // level by level; once the newest level has more links than what is left, every item not yet reached looks for one link into it instead (the same hop counts, far fewer links read on dense maps)
      var h = 0, tl = 1, level = 0, left = k - 1, mu = m2 - (off[src + 1] - off[src]), u, e, w, e1;
      while (h < tl && left > 0) {
        var end = tl, mf = 0;
        for (var q = h; q < end; q++) { u = queue[q]; mf += off[u + 1] - off[u]; }
        if (mf > mu) {
          for (var v = 0; v < k; v++) if (dist[v] < 0) { for (e = off[v], e1 = off[v + 1]; e < e1; e++) if (dist[nbr[e]] === level) { dist[v] = level + 1; queue[tl++] = v; left--; mu -= e1 - off[v]; break; } }
        } else {
          for (q = h; q < end; q++) { u = queue[q]; for (e = off[u], e1 = off[u + 1]; e < e1; e++) { w = nbr[e]; if (dist[w] < 0) { dist[w] = level + 1; queue[tl++] = w; left--; mu -= off[w + 1] - off[w]; } } }
        }
        h = end; level++;
      }
      for (t = 0; t < k; t += 3) if (t !== src && dist[t] > 0) { var dx0 = X[2 * src] - X[2 * t], dy0 = X[2 * src + 1] - X[2 * t + 1], ex = (hs ? hyp2(dx0, dy0) : Math.hypot(dx0, dy0)) / (dist[t] * EDGE); num += ex; den += ex * ex; }
    }
    return den > 0 && num > 0 ? num / den : 1;
  }

  /**
   * Stress layout of one connected piece: X (x,y per item) is moved so that the distance on the page follows the hop count.
   * Hop counts come from every item (small pieces) or from far-apart "pivot" items plus the links and a few near neighbors (big pieces).
   * Pairs live in typed arrays (two Int32 index lists, two Float32 lists), not one small array per pair: about a fifth of the memory and
   * no garbage for the collector.
   */
  var topK = 0;   // the size of the piece being laid out (the shrunken copies inside it ask whether the whole is big enough to be worth a refit)
  function stressComponent(X, k, members, adj, locArr, root, EDGE, rnd) {
    topK = k;
    var off = new Int32Array(k + 1), m2 = 0, i, j;
    for (i = 0; i < k; i++) { m2 += adj[members[i]].length; off[i + 1] = m2; }
    var nbr = new Int32Array(m2);
    for (i = 0; i < k; i++) { var lst = adj[members[i]], o0 = off[i]; for (j = 0; j < lst.length; j++) nbr[o0 + j] = locArr[lst[j]]; }
    stressCsr(X, k, off, nbr, locArr[root], EDGE, rnd, false);
  }
  /** stressComponent's work on a piece given as compressed rows (off, nbr): rootL is the item the far-apart "pivot" items are counted from; deep marks a shrunken copy of a bigger piece, upK is the size of the copy it was shrunk from, and baseMax is the size at which shrinking stops (multiCoarse when left out). */
  function stressCsr(X, k, off, nbr, rootL, EDGE, rnd, deep, upK, baseMax) {
    var T = STRESS, full = k <= T.fullMax, i, j, h, u, w, m2 = nbr.length;
    if (exactNow && T.external && k > T.fullMax && T.external(X, k, off, nbr, EDGE) === true) return;   // a picture computed elsewhere (the graphics card): the page's own clean-up below still runs on it
    if (exactNow && k > T.fullMax && k <= T.exactMax) {   // 'best quality': every pair; if the device cannot give the memory (k*k/2 bytes), fall through to the pivot version
      var X0 = X.slice();
      try { if (stressExact(X, k, off, nbr, EDGE, rnd, T.exactIters || (k <= 12000 ? 3 : 2)) !== false) return; } catch (err) { if (!(err instanceof RangeError)) throw err; }
      X.set(X0);
    }
    var eta0 = 0, tIters = 0, pkey = '', bmax = baseMax || T.multiCoarse, refit = false;
    // The biggest shrunken copy that every pair still fits (refitMax items) is fitted twice when that is affordable (refitCost caps items times links, which is what counting every pair's hops costs):
    // its own start comes from a much smaller copy (refitBase) and it is then fitted again against every pair, from gentle steps (see below). Its finer grain is what the full picture inherits.
    if (deep && T.dense && T.refitMax && topK >= T.refitMin && !T.reshuffle && k <= T.refitMax && upK > T.refitMax && k > T.refitBase && k * (k + m2) <= T.refitCost) { refit = true; bmax = T.refitBase; }
    if (T.multi && !deep && !full && k > T.multiMin && (T.previewStop || previewCache)) {   // early preview: same piece, same settings -> same key
      var hh = 2166136261 | 0;
      for (i = 0; i < m2; i++) hh = Math.imul(hh ^ nbr[i], 16777619);
      pkey = k + ':' + m2 + ':' + hh + ':' + EDGE + ':' + [T.multiMin, T.multiCoarse, T.multiJitter, T.multiEta, T.multiIters].join(',');
    }
    if (pkey && !T.previewStop && previewCache && previewCache.key === pkey) {   // the preview already did the start: continue from its picture and its random run
      X.set(previewCache.X); rnd.state(previewCache.rs); previewCache = null;
      eta0 = T.multiEta; tIters = T.multiIters; full = false;
    } else if (T.multi && (deep ? k > bmax : !full && k > T.multiMin)) {   // multilevel start: lay out a half-size copy first (itself multilevel when still big), grow it back, then polish with gentle sweeps
      var cs = coarsenCsr(k, off, nbr, rnd), Xc = new Float64Array(cs.kc * 2), ci;
      if (cs.kc < k * 0.95) {
        var croot = 0, cbd = -1, coff = cs.off, cnb = cs.nbr, kc = cs.kc;   // the shrunken copy stays in compressed rows: no small array per item
        for (ci = 0; ci < kc; ci++) if (coff[ci + 1] - coff[ci] > cbd) { cbd = coff[ci + 1] - coff[ci]; croot = ci; }
        var cseen = new Uint8Array(kc), cord = new Int32Array(kc), ct = 1, co, cj, cw; cord[0] = croot; cseen[croot] = 1;
        for (co = 0; co < ct; co++) { var cu = cord[co]; for (cj = coff[cu]; cj < coff[cu + 1]; cj++) { cw = cnb[cj]; if (!cseen[cw]) { cseen[cw] = 1; cord[ct++] = cw; } } }
        for (co = 0; co < ct; co++) { var ca = co * 2.399963, crad = EDGE * 0.6 * Math.sqrt(co + 1); Xc[cord[co] * 2] = crad * Math.cos(ca); Xc[cord[co] * 2 + 1] = crad * Math.sin(ca); }
        stressCsr(Xc, kc, coff, cnb, croot, EDGE, rnd, true, k, bmax);
        var jit = EDGE * T.multiJitter;
        for (i = 0; i < k; i++) { var pc2 = cs.map[i]; X[2 * i] = Xc[2 * pc2] + (rnd() - 0.5) * jit; X[2 * i + 1] = Xc[2 * pc2 + 1] + (rnd() - 0.5) * jit; }
        var sc = fitScale(X, k, off, nbr, EDGE); for (i = 0; i < 2 * k; i++) X[i] *= sc;
        eta0 = T.multiEta; tIters = T.multiIters; full = false;
        if (pkey && T.previewStop) { previewCache = { key: pkey, X: X.slice(), rs: rnd.state() }; T.previewHit = true; return; }   // a rough picture is enough for now
      }
    }
    if (refit && eta0) {   // the grown-back copy, fitted again against every pair; a hop count over 255 leaves it to the usual polish below
      if (stressDense(X, k, off, nbr, EDGE, (rnd() * 4294967296) | 0 || 1, k <= 700 ? T.fullIters : k <= 1500 ? 20 : 12, T.refitEta)) return;
    }
    // Huge pieces: keep the pairs to a memory budget (about 12 million pairs, 120 MB) by using fewer pivots and fewer near neighbors.
    var near = Math.min(k > 20000 ? T.nearBig : T.near, Math.max(2, Math.floor(4e6 / k)));
    var nPiv = full ? k : Math.min(k, Math.max(4, Math.min(Math.max(T.pivMin, Math.min(T.pivMax, Math.round(T.pivBudget / k))), Math.floor(8e6 / k))));
    if (eta0) { if (T.multiPiv) nPiv = Math.min(nPiv, T.multiPiv); if (T.multiNear) near = Math.min(near, T.multiNear); }   // polishing a grown-back picture needs far fewer pairs than building one from scratch
    var cap = full ? (k * (k - 1)) / 2 : nPiv * k + m2 / 2 + k * near;
    var tmax = full ? (k <= 700 ? T.fullIters : k <= 1500 ? 20 : 12) : (tIters || T.iters);
    var seed = (rnd() * 4294967296) | 0 || 1;   // drawn once, before any try, so a try that gives up leaves the next one the same random order
    if (full && T.dense && k <= T.denseMax && !T.reshuffle && stressDense(X, k, off, nbr, EDGE, seed, tmax, 0)) return;   // every pair, from a table of hop counts instead of a pair list
    var wm = STRESS_WASM.on && !T.reshuffle && k >= STRESS_WASM.minItems ? wasmLoad(STRESS_WASM) : null;
    if (wm) {   // the WebAssembly build of everything below (wasm/stress.c): the same picture to the last digit; any trouble falls through to JavaScript with X untouched
      try { if (stressWasm(wm, X, k, off, nbr, EDGE, seed, full, nPiv, near, rootL, cap, tmax, T, eta0)) { STRESS_WASM.calls++; return; } } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    var OVER = {};
    if (T.reshuffle) return stressJs(false);
    try { return stressJs(true); } catch (err) { if (err !== OVER) throw err; }   // a hop count over 511 does not fit the code: this piece keeps Float32 distances and weights
    stressJs(false);

    function stressJs(code) {
      var dist = new Int32Array(k), queue = new Int32Array(k);
      function bfs(src) {
        dist.fill(-1); dist[src] = 0; queue[0] = src;
        var head = 0, tail = 1;
        while (head < tail) { u = queue[head++]; var du = dist[u] + 1; for (var e = off[u], e1 = off[u + 1]; e < e1; e++) { w = nbr[e]; if (dist[w] < 0) { dist[w] = du; queue[tail++] = w; } } }
      }
      /* Two item numbers per pair plus either one Uint16 hop code (the hop count, +512 for a pivot pair; distance and weight come from two 1,024-entry tables rounded to float32 like the old lists) or, when a hop count is over 511 or the tuning option reshuffles, two Float32 lists. */
      var pa = new Int32Array(cap), pb = new Int32Array(cap), pc = code ? new Uint16Array(cap) : null, pd = code ? null : new Float32Array(cap), pw = code ? null : new Float32Array(cap), cnt = 0, maxD = 1;
      function add(a, b, d, wm2) {
        if (cnt >= cap) throw new Error('internal: stress pair list overflow');
        pa[cnt] = a; pb[cnt] = b;
        if (code) { if (d > 511) throw OVER; pc[cnt] = d + (wm2 && wm2 !== 1 ? 512 : 0); } else { pd[cnt] = d * EDGE; pw[cnt] = (wm2 || 1) / (d * d); }
        cnt++; if (d > maxD) maxD = d;
      }
      if (full) {
        for (i = 0; i < k; i++) { bfs(i); for (j = i + 1; j < k; j++) if (dist[j] > 0) add(i, j, dist[j]); }
      } else {
        var minD = new Int32Array(k).fill(1e9), piv = rootL;
        for (h = 0; h < nPiv; h++) {
          bfs(piv);
          var far = -1, fd = -1;
          for (j = 0; j < k; j++) { var dj = dist[j]; if (dj < minD[j]) minD[j] = dj; if (minD[j] > fd) { fd = minD[j]; far = j; } if (j !== piv && dj > 0) add(piv, j, dj, T.pivW); }
          piv = far;
        }
        for (i = 0; i < k; i++) for (j = off[i]; j < off[i + 1]; j++) if (nbr[j] > i) add(i, nbr[j], 1);
        if (near > 0) {   // a few more near neighbors per item (two or three hops away), found by a short breadth-first walk
          // any item two or more hops away counts (not only later-numbered ones); each list is entered at a place that depends on the item, so the items around a hub do not all pick the same few; the walk has a budget, so a hub costs no more than a quiet item
          var stamp = new Int32Array(k).fill(-1), dl = new Int32Array(k);
          for (i = 0; i < k; i++) {
            var tail2 = 1, head2 = 0, got = 0, budget = 16 * near + (off[i + 1] - off[i]), scanned = 0, hsh = Math.imul(i, 2654435761 | 0) >>> 8; queue[0] = i; stamp[i] = i; dl[i] = 0;
            while (head2 < tail2 && got < near && scanned < budget) {
              u = queue[head2++];
              var e0 = off[u], dg = off[u + 1] - e0, st = u === i || dg === 0 ? 0 : hsh % dg, du = dl[u] + 1;
              for (var t3 = 0; t3 < dg && got < near && scanned < budget; t3++) {
                var e2 = st + t3; if (e2 >= dg) e2 -= dg;
                w = nbr[e0 + e2]; scanned++;
                if (stamp[w] !== i) { stamp[w] = i; dl[w] = du; queue[tail2++] = w; if (du >= 2) { add(i, w, du); got++; } }
              }
            }
          }
        }
      }
      STRESS_WASM.pairs = cnt;
      var wMin = 1 / (maxD * maxD), etaMax = eta0 || 1 / wMin, etaMin = 0.1, lambda = Math.log(etaMax / etaMin) / Math.max(1, tmax - 1);
      var s = seed, t, p, q;
      function nextInt(n) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296 * n) | 0; }
      if (T.reshuffle) {   // a fresh random order every sweep (an index list is shuffled; the pairs stay where they are)
        var ord = new Int32Array(cnt);
        for (q = 0; q < cnt; q++) ord[q] = q;
        for (t = 0; t < tmax; t++) {
          for (q = cnt - 1; q > 0; q--) { j = nextInt(q + 1); p = ord[q]; ord[q] = ord[j]; ord[j] = p; }
          sgdPass(X, pa, pb, pd, pw, ord, cnt, etaMax * Math.exp(-lambda * t));
        }
      } else {   // one random order, made once in memory; sweeps then go forward and backward through it
        for (q = cnt - 1; q > 0; q--) {
          j = nextInt(q + 1);
          p = pa[q]; pa[q] = pa[j]; pa[j] = p; p = pb[q]; pb[q] = pb[j]; pb[j] = p;
          if (code) { var cc = pc[q]; pc[q] = pc[j]; pc[j] = cc; } else { var f = pd[q]; pd[q] = pd[j]; pd[j] = f; f = pw[q]; pw[q] = pw[j]; pw[j] = f; }
        }
        if (code) { var tb = hopTables(EDGE, T.pivW, new Float64Array(1024), new Float64Array(1024)); for (t = 0; t < tmax; t++) sgdSweepCode(X, pa, pb, pc, tb[0], tb[1], cnt, etaMax * Math.exp(-lambda * t), t & 1); }
        else for (t = 0; t < tmax; t++) sgdSweep(X, pa, pb, pd, pw, cnt, etaMax * Math.exp(-lambda * t), t & 1);
      }
    }
  }

  /**
   * Every-pair stress without a pair list: the hop counts of all pairs sit in a table of bytes kept by offset (row r - 1 holds the count between i and i + r for every i),
   * and a sweep walks the offsets r = 1 .. k/2 in a fresh random order, taking the pairs (i, i + r) for i = 0, 1, 2, ... (wrapping round). Every pair comes once per sweep, the items are read in order, and nothing is shuffled or stored per pair.
   * etaStart > 0 skips the big first steps (a picture that is already close). Returns false, with X untouched, when a hop count is over 255. WebAssembly (dense, sweepsd in
   * wasm/stress.c) and the JavaScript below give the same positions to the last digit.
   */
  function stressDense(X, k, off, nbr, EDGE, seed, tmax, etaStart) {
    var T = STRESS, n = 2 * k, t, tSkip = 0, i, j, maxD = 1, lambda, etaMax, use = etaStart && T.refitShare < 1 ? Math.max(1, Math.round((k >> 1) * T.refitShare)) : k >> 1;   // a refit may take an even sample of the pairs each sweep
    var wm = STRESS_WASM.on && k >= STRESS_WASM.minItems ? wasmLoad(STRESS_WASM) : null;
    if (wm) {
      try {
        var ex = new WebAssembly.Instance(wm, {}).exports, mem = ex.memory;
        var ptr = wasmLayout(ex, [n * 8, (k + 1) * 4, nbr.length * 4 + 4, (k >> 1) * k + 8, k * 8, k * 36 + 8, tmax * 8, 4096, 4096, (k >> 1) * 4 + 8, k * 64 + 8]);
        new Int32Array(mem.buffer, ptr[1], k + 1).set(off); new Int32Array(mem.buffer, ptr[2], nbr.length).set(nbr);
        maxD = ex.dense(k, ptr[1], ptr[2], ptr[3], ptr[4], ptr[5], ptr[10]);
        if (maxD < 0) return false;
        new Float64Array(mem.buffer, ptr[0], n).set(X);
        hopTables(EDGE, 1, new Float32Array(mem.buffer, ptr[7], 1024), new Float32Array(mem.buffer, ptr[8], 1024));
        etaMax = maxD * maxD; lambda = Math.log(etaMax / 0.1) / Math.max(1, tmax - 1);
        var et = new Float64Array(mem.buffer, ptr[6], tmax); for (t = 0; t < tmax; t++) et[t] = etaMax * Math.exp(-lambda * t);
        if (etaStart) while (tSkip < tmax - 1 && et[tSkip] > etaStart) tSkip++;
        ex.sweepsd(ptr[0], k, ptr[3], ptr[7], ptr[8], ptr[6] + 8 * tSkip, tmax - tSkip, seed >>> 0, ptr[9], use, ptr[10]);
        X.set(new Float64Array(mem.buffer, ptr[0], n)); STRESS_WASM.calls++; STRESS_WASM.denseCalls = (STRESS_WASM.denseCalls || 0) + 1;
        return true;
      } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    var nr = k >> 1, D = new Uint8Array(nr * k), dist = new Int32Array(k), queue = new Int32Array(k), u, w, e, head, tail, d, r;
    for (i = 0; i < k; i++) {
      dist.fill(-1); dist[i] = 0; queue[0] = i; head = 0; tail = 1;
      while (head < tail && tail < k) { u = queue[head++]; d = dist[u] + 1; for (e = off[u]; e < off[u + 1]; e++) { w = nbr[e]; if (dist[w] < 0) { dist[w] = d; queue[tail++] = w; } } }
      for (r = 1; r <= nr; r++) { j = i + r; if (j >= k) j -= k; d = dist[j]; if (d > 255) return false; if (d < 0) d = 0; D[(r - 1) * k + i] = d; if (d > maxD) maxD = d; }
    }
    var tb = hopTables(EDGE, 1, new Float64Array(1024), new Float64Array(1024)), dT = tb[0], wT = tb[1], ord = new Int32Array(nr), s = seed, q, p, seg, c;
    etaMax = maxD * maxD; lambda = Math.log(etaMax / 0.1) / Math.max(1, tmax - 1);
    var etas = new Float64Array(tmax); for (t = 0; t < tmax; t++) etas[t] = etaMax * Math.exp(-lambda * t);
    if (etaStart) while (tSkip < tmax - 1 && etas[tSkip] > etaStart) tSkip++;
    // single precision, like the WebAssembly sweeps: every step is rounded with Math.fround, so both give the same positions
    var fr = Math.fround, F = new Float32Array(n), tiny = fr(1e-6);
    for (q = 0; q < n; q++) F[q] = X[q];
    for (q = 0; q < nr; q++) ord[q] = q + 1;
    for (t = tSkip; t < tmax; t++) {
      var eta = fr(etas[t]);
      for (q = nr - 1; q > 0; q--) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; j = ((s >>> 0) / 4294967296 * (q + 1)) | 0; p = ord[q]; ord[q] = ord[j]; ord[j] = p; }
      for (q = 0; q < use; q++) {
        r = ord[q]; var lim = 2 * r === k ? nr : k, rb = (r - 1) * k;
        for (seg = 0; seg < 2; seg++) {
          var i0 = seg ? k - r : 0, i1 = seg ? lim : Math.min(lim, k - r), sh = seg ? r - k : r;
          for (i = i0; i < i1; i++) {
            c = D[rb + i]; if (!c) continue; j = i + sh;
            var mu = fr(wT[c] * eta); if (mu > 1) mu = 1;
            var a2 = i * 2, b2 = j * 2, dx = fr(F[a2] - F[b2]), dy = fr(F[a2 + 1] - F[b2 + 1]), mag = fr(Math.sqrt(fr(fr(dx * dx) + fr(dy * dy))));
            if (mag === 0 || mag !== mag) mag = tiny;
            var rr = fr(fr(mu * fr(mag - dT[c])) / fr(2 * mag)), rx = fr(rr * dx), ry = fr(rr * dy);
            F[a2] = F[a2] - rx; F[a2 + 1] = F[a2 + 1] - ry; F[b2] = F[b2] + rx; F[b2 + 1] = F[b2 + 1] + ry;
          }
        }
      }
    }
    for (q = 0; q < n; q++) X[q] = F[q];
    return true;
  }
  /** The two 1,024-entry tables behind a hop code c (1 to 511 hops, +512 for a pivot pair): distance hops * EDGE and weight 1 / hops^2 (pivot pairs: pivW / hops^2), rounded to float32 like the old per-pair lists. Fills and returns [dist, weight]. */
  function hopTables(EDGE, pivW, dT, wT) {
    for (var c = 1; c < 512; c++) { dT[c] = dT[c + 512] = c * EDGE; wT[c] = 1 / (c * c); wT[c + 512] = (pivW && pivW !== 1 ? pivW : 1) / (c * c); }
    if (dT instanceof Float64Array) for (var q = 0; q < 1024; q++) { dT[q] = Math.fround(dT[q]); wT[q] = Math.fround(wT[q]); }   // (a Float32Array table rounds on its own)
    return [dT, wT];
  }
  /** The sweep over pairs that carry a hop code. Same arithmetic as sgdSweep, so the same picture. */
  function sgdSweepCode(X, pa, pb, pc, dT, wT, cnt, eta, back) {
    var q = back ? cnt - 1 : 0, step = back ? -1 : 1;
    for (var n = 0; n < cnt; n++, q += step) {
      var c = pc[q], mu = wT[c] * eta; if (mu > 1) mu = 1;
      var a2 = pa[q] * 2, b2 = pb[q] * 2, dx = X[a2] - X[b2], dy = X[a2 + 1] - X[b2 + 1], mag = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      var r = (mu * (mag - dT[c])) / (2 * mag), rx = r * dx, ry = r * dy;
      X[a2] -= rx; X[a2 + 1] -= ry; X[b2] += rx; X[b2 + 1] += ry;
    }
  }
  /** Reserves aligned pieces of a module's memory (growing it when needed); returns the offsets in the order of `sizes`. */
  function wasmLayout(ex, sizes) {
    var off = (ex.__heap_base.value + 15) & ~15, ptr = sizes.map(function (sz) { var p = off; off = (off + sz + 15) & ~15; return p; });
    var need = off + 65536, mem = ex.memory; if (mem.buffer.byteLength < need) mem.grow(Math.ceil((need - mem.buffer.byteLength) / 65536));
    return ptr;
  }
  /** The Closeness rounds in WebAssembly. U is written back only at the end. */
  function closenessWasm(mod, U, k, ea, eb, nE, seed, epochs, neg, a, b, clip, alpha0) {
    var ex = new WebAssembly.Instance(mod, {}).exports, mem = ex.memory, ptr = wasmLayout(ex, [U.length * 8, nE * 4 + 4, nE * 4 + 4]);
    new Float64Array(mem.buffer, ptr[0], U.length).set(U);
    var ia = new Int32Array(mem.buffer, ptr[1], nE), ib = new Int32Array(mem.buffer, ptr[2], nE);
    for (var e = 0; e < nE; e++) { ia[e] = ea[e]; ib[e] = eb[e]; }
    ex.closeness(ptr[0], k, ptr[1], ptr[2], nE, seed >>> 0, epochs, neg, a, b, clip, alpha0);
    U.set(new Float64Array(mem.buffer, ptr[0], U.length));
  }
  /** stressComponent's (and, with dim 3, stress3d's) pair building, shuffle and sweeps in WebAssembly. Returns true when X holds the finished picture, false when this piece needs the JavaScript (a hop count over 511, a full pair list); X is written only at the end. */
  function stressWasm(mod, X, k, off, nbr, EDGE, seed, full, nPiv, near, rootL, cap, tmax, T, eta0, dim) {
    var ex = new WebAssembly.Instance(mod, {}).exports, mem = ex.memory, n = X.length;
    var ptr = wasmLayout(ex, [n * 8, (k + 1) * 4, nbr.length * 4 + 4, cap * 4, cap * 4, cap * 2, k * 4, k * 4 + 4, k * 4, k * 4, k * 4, 8, tmax * 8, 4096, 4096]);
    new Float64Array(mem.buffer, ptr[0], n).set(X); new Int32Array(mem.buffer, ptr[1], k + 1).set(off); new Int32Array(mem.buffer, ptr[2], nbr.length).set(nbr);
    hopTables(EDGE, T.pivW, new Float32Array(mem.buffer, ptr[13], 1024), new Float32Array(mem.buffer, ptr[14], 1024));
    var cnt = ex.build(k, ptr[1], ptr[2], ptr[3], ptr[4], ptr[5], cap, full ? 0 : dim === 3 ? 1 : 2, nPiv, near, rootL, T.pivW && T.pivW !== 1 ? 1 : 0, ptr[6], ptr[7], ptr[8], ptr[9], ptr[10], ptr[11]);
    if (cnt < 0) return false;
    STRESS_WASM.pairs = cnt;
    var maxD = new Int32Array(mem.buffer, ptr[11], 1)[0], wMin = 1 / (maxD * maxD), etaMax = eta0 || (dim === 3 ? maxD * maxD : 1 / wMin), etaMin = 0.1, lambda = Math.log(etaMax / etaMin) / Math.max(1, tmax - 1);
    ex.shuffle(ptr[3], ptr[4], ptr[5], cnt, seed >>> 0);
    var et = new Float64Array(mem.buffer, ptr[12], tmax); for (var t = 0; t < tmax; t++) et[t] = etaMax * Math.exp(-lambda * t);
    (dim === 3 ? ex.sweeps3 : STRESS_WASM.simd && ex.sweepsv ? ex.sweepsv : ex.sweeps)(ptr[0], ptr[3], ptr[4], ptr[5], ptr[13], ptr[14], cnt, ptr[12], tmax);
    X.set(new Float64Array(mem.buffer, ptr[0], n));
    return true;
  }

  /* Saved layouts (the page keeps finished Network pictures in the browser's own storage so a second open of the same map skips the layout). The key is a 106-bit fingerprint of everything
   * the layout can read: the data, the options of the build, the tuning numbers and the text of the layout code itself, so a changed map, option or method never reuses an old picture.
   * It is made from the data as it comes in (no start of a build needed), which costs about 16 ms for 10,000 items. */
  var LAYOUT_EPOCH = 'nfm-layout-6', layoutCodeHash = null;
  function fnv(h, s) { for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
  /* Options that never move an item in the Network view: colors, link widths, labels, and the settings of the other views. They are left out
   * of the key, so changing a color finds the picture already made instead of laying the whole map out again (6 s at 100,000 items) and
   * saving a second copy of the same places. agg only matters through item sizes, so it counts when sizeBy is set. Each one is checked
   * in test/layout-saved.test.js: the same places with and without it. */
  var LOOK_ONLY = /^(saved|wantSave|saveKey|previewOnly|gpuPicture|forcePicture|colorBy|edgeColorBy|widthBy|widthMax|labelCol|linkLabels|wantFlow|traffic|dir|spread|rows|bundle|wrap|downLanes|laneBy|tagLen|spineCol|better|openCh|chapters|chapterMin|chapterCap|partsAbove|fold|merge|taper|sk|amounts)$/;
  /** Two running hashes of a text, carried on from (h1, h2). */
  function hash2(str, h) {   /* two independent multiply chains with a mix at the end: about 4 times faster than the earlier chain with a shift in the loop, which waited on itself; same 64-bit key size */
    var h1 = h[0] | 0, h2 = h[1] | 0, c, n = str.length;
    for (var i = 0; i < n; i++) { c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 0x85ebca6b) + c | 0; }
    h1 ^= h1 >>> 16; h2 ^= h2 >>> 13; h1 = Math.imul(h1, 0x7feb352d); h2 = Math.imul(h2, 0x846ca68b);
    return [(h1 ^ h1 >>> 15) >>> 0, (h2 ^ h2 >>> 16) >>> 0];
  }
  /** The fingerprint the page looks the saved picture up by (null when this build's picture cannot be saved: not the Network view, or a picture from the graphics card).
   * `memo` (optional) is the worker's state object, whose G is the graph copy it holds (never changed in place; a new graph is a new object):
   * the data's part of the hash is kept on it with the graph it was made from, so a second key for the same data hashes only the options
   * (the data part is about 330 ms at 100,000 items) and a new graph is always hashed afresh. */
  function layoutKey(graph, o, memo) {
    o = o || {};
    if (o.view !== 'network' || STRESS.external || FORCE_EXT.external || o.gpuPicture || o.forcePicture || o.previewOnly) return null;
    if (layoutCodeHash === null) {
      layoutCodeHash = fnv(fnv(fnv(fnv(fnv(0x811c9dc5, LAYOUT_EPOCH), networkLayout.toString()), stressComponent.toString() + stressCsr.toString() + stressDense.toString()), forceSim.toString()), clearOverlaps.toString());
      layoutCodeHash = fnv(fnv(fnv(fnv(fnv(fnv(layoutCodeHash, importance.toString()), autoStart.toString()), prepare.toString()), bfs.toString()), packImp.toString()), restoreImp.toString());   /* the saved answers of these steps are only good for the code that made them */
    }
    var oo = {};
    Object.keys(o).sort().forEach(function (k) { if (!LOOK_ONLY.test(k) && !(k === 'agg' && !o.sizeBy)) oo[k] = o[k]; });
    var gh = memo && memo.layoutHashOf === graph ? memo.layoutHash : null;   /* kept with the graph it was made from: the worker's memo stays when a new graph arrives */
    if (!gh) { gh = hash2(JSON.stringify(graph), [2166136261, 0x9747b28c]); if (memo && memo.G === graph) { memo.layoutHash = gh; memo.layoutHashOf = graph; } }
    var h = hash2(JSON.stringify([LAYOUT_EPOCH, layoutCodeHash, STRESS, FORCE2, CLOSE, oo]), gh);
    return LAYOUT_EPOCH + ':' + graph.nodes.length + ':' + h[0].toString(36) + h[1].toString(36);
  }

  /**
   * For data that is not a story: places nodes so that the distance on the page is close to the number of hops between them
   * (stress, minimized by stochastic gradient descent, Zheng, Pawar and Goodman 2018). Small graphs use every pair, large ones
   * use pivots. Components are laid out one by one and packed in rows. Seeded: same data, same picture.
   */
  /**
   * One connected piece of a Network map, laid out on its own: start spiral, the arrangement, stretch, push-apart and settle, then moved so
   * its box starts at 0,0. members are the piece's items (indices into adj, sizeAt and locArr), root its best-connected item, SN a
   * { at, run } stamp table as long as adj. It reads nothing else of the map, so a helper thread given the piece alone (items numbered
   * 0 to k-1 in the same order, neighbors in the same order) works out exactly the same numbers.
   */
  function pieceBody(members, adj, locArr, sizeAt, root, rnd, arr, EDGE, SN) {
    var k = members.length, X = new Float64Array(k * 2), loc = { get: function (g) { return locArr[g]; } };
    var order = [root], seenRun = ++SN.run, seenAt = SN.at; seenAt[root] = seenRun;
    for (var oi = 0; oi < order.length; oi++) { var ao = adj[order[oi]]; for (var aj = 0; aj < ao.length; aj++) { var w1 = ao[aj]; if (seenAt[w1] !== seenRun) { seenAt[w1] = seenRun; order.push(w1); } } }
    for (var r1 = 0; r1 < order.length; r1++) { var a1 = r1 * 2.399963, rad1 = EDGE * 0.6 * Math.sqrt(r1 + 1), l1 = locArr[order[r1]]; X[l1 * 2] = rad1 * Math.cos(a1); X[l1 * 2 + 1] = rad1 * Math.sin(a1); }
    if (arr === 'force' || arr === 'radial') {
      if (arr === 'force') {
        var lpairs = [], lmass = new Float64Array(k), avgDeg = members.reduce(function (a, g) { return a + adj[g].length; }, 0) / k;
        members.forEach(function (g, li) { lmass[li] = 1 + Math.sqrt(adj[g].length); adj[g].forEach(function (w) { var lw = loc.get(w); if (lw > li) { lpairs.push(li, lw); if (FORCE2.linkPow && avgDeg < FORCE2.linkDense) { for (var lr = Math.min(FORCE2.linkMax, Math.round(FORCE2.linkA * Math.pow(Math.min(adj[g].length, adj[w].length) / avgDeg, FORCE2.linkPow))); lr > 1; lr--) lpairs.push(li, lw); } } }); });
        var dense = FORCE2.denseHi && avgDeg >= FORCE2.linkDense && k < FORCE2.stressMax;
        if (dense || (FORCE2.stressMin && k >= FORCE2.stressMin && k < FORCE2.stressMax)) {   // big maps start from the Distances picture (so far-apart items start far apart, and its multilevel start and WebAssembly do the heavy part), then a few gentle force rounds
          stressComponent(X, k, members, adj, locArr, root, EDGE, rnd);
          forceSim(X, k, 2, lpairs, lmass, dense ? FORCE2.denseRounds : FORCE2.polish, EDGE * 0.55, rnd, dense ? FORCE2.denseHi : FORCE2.polishHi, FORCE2.polishLo);
        } else {
          var frounds = k <= (FORCE2.tinyMax || 0) ? FORCE2.tinyRounds : k <= 1000 ? 220 : k <= 5000 ? 240 : k <= 12000 ? 120 : 60;
          if (!(FORCE_EXT.external && FORCE_EXT.external(X, k, lpairs, lmass, frounds))) forceSim(X, k, 2, lpairs, lmass, frounds, EDGE * 0.55, rnd);
        }
        var fanT = avgDeg >= FORCE2.linkDense ? FORCE2.fanTightDense : FORCE2.fanTight;
        if (fanT) {   // pull each fan (items with one link) in toward its center item, to fanTight x the typical center-to-center link
          var hl = [], fp, fq;
          for (fp = 0; fp < lpairs.length; fp += 2) { var fa0 = lpairs[fp], fb0 = lpairs[fp + 1]; if (adj[members[fa0]].length > 1 && adj[members[fb0]].length > 1) hl.push(Math.hypot(X[fa0 * 2] - X[fb0 * 2], X[fa0 * 2 + 1] - X[fb0 * 2 + 1])); }
          if (hl.length) {
            hl.sort(function (a, b) { return a - b; });
            var want = fanT * hl[hl.length >> 1], kidsOf = new Map();
            for (fq = 0; fq < k; fq++) { var fg = members[fq]; if (adj[fg].length === 1 && adj[adj[fg][0]].length > 1) { var pl = loc.get(adj[fg][0]); if (!kidsOf.has(pl)) kidsOf.set(pl, []); kidsOf.get(pl).push(fq); } }
            kidsOf.forEach(function (ks, pl) {
              var ds = ks.map(function (q) { return Math.hypot(X[q * 2] - X[pl * 2], X[q * 2 + 1] - X[pl * 2 + 1]); }).sort(function (a, b) { return a - b; });
              var f = want / (ds[ds.length >> 1] || 1); if (f >= 1) return;
              ks.forEach(function (q) { X[q * 2] = X[pl * 2] + (X[q * 2] - X[pl * 2]) * f; X[q * 2 + 1] = X[pl * 2 + 1] + (X[q * 2 + 1] - X[pl * 2 + 1]) * f; });
            });
          }
        }
      } else {
        var rpar = new Map([[root, -1]]), rkids = new Map(), rdep = new Map([[root, 0]]), rq = [root], rleaf = new Map(), rcount = [];
        for (var rh = 0; rh < rq.length; rh++) { var ru = rq[rh]; rkids.set(ru, []); adj[ru].forEach(function (w) { if (!rpar.has(w)) { rpar.set(w, ru); rdep.set(w, rdep.get(ru) + 1); rkids.get(ru).push(w); rq.push(w); } }); }
        for (var rr = rq.length - 1; rr >= 0; rr--) { var rn = rq[rr], kd = rkids.get(rn); rleaf.set(rn, kd.length ? kd.reduce(function (a, c) { return a + rleaf.get(c); }, 0) : 1); var dd0 = rdep.get(rn); rcount[dd0] = (rcount[dd0] || 0) + 1; }
        var rrad = [0]; for (var rd = 1; rd < rcount.length; rd++) rrad[rd] = Math.max(rrad[rd - 1] + EDGE, rcount[rd] * 56 / (2 * Math.PI));
        var span = new Map([[root, [0, 2 * Math.PI]]]);
        rq.forEach(function (rn2) {
          var sp = span.get(rn2), a0 = sp[0], tot = rleaf.get(rn2), kd2 = rkids.get(rn2), mid = (sp[0] + sp[1]) / 2, R = rrad[rdep.get(rn2)] || 0;
          X[loc.get(rn2) * 2] = R * Math.cos(mid); X[loc.get(rn2) * 2 + 1] = R * Math.sin(mid);
          kd2.forEach(function (c) { var w = (sp[1] - sp[0]) * rleaf.get(c) / tot; span.set(c, [a0, a0 + w]); a0 += w; });
        });
      }
    } else if (arr === 'closeness') {
      closenessComponent(X, k, members, adj, locArr, root, EDGE, rnd);
    } else {
    STRESS.previewHit = false;
    stressComponent(X, k, members, adj, locArr, root, EDGE, rnd);
    }
    var rough = STRESS.previewHit; STRESS.previewHit = false;   // this piece stopped at the early-preview stage: no clean-up, the final build does it
    /* push overlapping nodes apart (grid buckets, a few passes) */
    var spreadBy = arr === 'stress' || arr === 'closeness' ? STRESS.spread : arr === 'force' ? FORCE2.spread : 0;
    if (spreadBy) {   // crowded pictures are first stretched so the items cover about a third of the page; then little is left to push apart
      var bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity, discs = 0, rr0;
      for (var si = 0; si < k; si++) { rr0 = sizeAt[members[si]] / 2 + 8; discs += Math.PI * rr0 * rr0; if (X[si * 2] < bx0) bx0 = X[si * 2]; if (X[si * 2] > bx1) bx1 = X[si * 2]; if (X[si * 2 + 1] < by0) by0 = X[si * 2 + 1]; if (X[si * 2 + 1] > by1) by1 = X[si * 2 + 1]; }
      var f0 = Math.sqrt((discs / spreadBy) / (Math.max(1, bx1 - bx0) * Math.max(1, by1 - by0)));
      if (f0 > 1) { f0 = Math.min(f0, 8); for (var sj = 0; sj < k * 2; sj++) X[sj] *= f0; }
    }
    if (!rough && ((arr !== 'stress' && arr !== 'closeness') || STRESS.sepPasses > 0)) clearOverlaps(X, k, 2, function (li) { return sizeAt[members[li]] / 2 + 8; }, arr === 'stress' || arr === 'closeness' ? (k > STRESS.sepBigMin ? STRESS.sepPassesBig : STRESS.sepPasses) : 30, STRESS.growRounds, STRESS.grow, arr === 'stress' && !!STRESS.direct);
    if (STRESS.settle && !rough) settleOverlaps(X, k, 2, function (li) { return sizeAt[members[li]] / 2 + 2; });
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (var li4 = 0; li4 < k; li4++) { var rr = sizeAt[members[li4]] / 2; x0 = Math.min(x0, X[li4 * 2] - rr); x1 = Math.max(x1, X[li4 * 2] + rr); y0 = Math.min(y0, X[li4 * 2 + 1] - rr); y1 = Math.max(y1, X[li4 * 2 + 1] + rr); }
    for (var li5 = 0; li5 < k; li5++) { X[li5 * 2] -= x0; X[li5 * 2 + 1] -= y0; }
    return { X: X, w: x1 - x0 + 40, h: y1 - y0 + 40, rough: rough };
  }
  /* Pieces on helper threads. A piece of 2 to STRESS.fullMax items in the Distances arrangement draws exactly one random number (the seed
   * of its WebAssembly sweeps) and reads nothing else of the map, so it can be laid out elsewhere from its own items and links, with that
   * number drawn here in order: the same picture as laying it out here. buildPieces asks for them; the engine worker's helpers take the jobs. */
  var PIECES = { on: true, minWork: 1000000, minPieces: 2, capturing: false, local: false, jobs: 0, sent: 0, error: '' };
  function pieceOk(k) { return k >= Math.max(2, STRESS_WASM.minItems) && k <= STRESS.fullMax; }
  /**
   * build() for maps of many pieces, with the big all-pairs pieces laid out by run(jobs) (a promise of one { X, w, h, rough } per job, in
   * order; helper threads in the engine worker). The first build stops after the pieces loop and hands back the jobs (pieces it laid out
   * itself are kept); the second build is given every piece. Any failure of run: the jobs are laid out here, the same numbers.
   */
  function buildPieces(graph, o, run) {
    var plan = null, first;
    PIECES.capturing = true;
    try { first = build(graph, o); } catch (err) { if (!err || err.message !== 'nfm-pieces') throw err; plan = err.pieces; plan.EDGE = err.EDGE; } finally { PIECES.capturing = false; }
    if (!plan) return Promise.resolve(first);
    PIECES.jobs += plan.jobs.length;
    var local = function () { return plan.jobs.map(function (j) { return pieceRun(j.inp, j.draw, plan.EDGE); }); };
    var tun = { STRESS: tuneCopy(STRESS), simd: STRESS_WASM.simd };
    return Promise.resolve().then(function () { return run(plan.jobs, plan.EDGE, tun); }).then(function (res) {
      var bad = !res || res.length !== plan.jobs.length;
      for (var q = 0; !bad && q < res.length; q++) bad = !res[q] || !res[q].X || res[q].X.length !== 2 * plan.jobs[q].inp.k;
      if (bad) throw new Error('the helpers gave back ' + (res && res.length) + ' pieces for ' + plan.jobs.length + ', or pieces of the wrong size');
      PIECES.sent += res.length; return res;
    }).catch(function (err) { PIECES.error = String(err && err.message || err); return local(); }).then(function (res) {
      var give = Object.assign({}, plan.done);
      plan.jobs.forEach(function (j, q) { give[j.ci] = res[q]; });
      PIECES.give = give;
      try { return build(graph, o); } finally { PIECES.give = null; }
    });
  }
  /** The plain numbers and flags of a tuning object (what a helper needs to lay out a piece the same way). */
  function tuneCopy(T) { var c = {}; for (var key in T) if (Object.prototype.hasOwnProperty.call(T, key) && (typeof T[key] === 'number' || typeof T[key] === 'boolean')) c[key] = T[key]; return c; }
  /** In a helper: lay out one piece with the parent's tuning. */
  function pieceJob(d) {
    var keepS = tuneCopy(STRESS), keepSimd = STRESS_WASM.simd;
    Object.assign(STRESS, d.tun.STRESS); STRESS_WASM.simd = d.tun.simd; exactNow = false;
    try { return pieceRun(d.inp, d.draw, d.EDGE); } finally { Object.assign(STRESS, keepS); STRESS_WASM.simd = keepSimd; }
  }
  /** A piece as numbers only: its items 0 to k-1 in the piece's own order, neighbors in the same order, sizes, and the root. */
  function pieceInput(members, adj, locArr, sizeAt, root) {
    var k = members.length, off = new Int32Array(k + 1), m = 0, i, j;
    for (i = 0; i < k; i++) { m += adj[members[i]].length; off[i + 1] = m; }
    var nbr = new Int32Array(m), sizes = new Float64Array(k);
    for (i = 0; i < k; i++) { var a = adj[members[i]]; for (j = 0; j < a.length; j++) nbr[off[i] + j] = locArr[a[j]]; sizes[i] = sizeAt[members[i]]; }
    return { k: k, off: off, nbr: nbr, sizes: sizes, root: locArr[root] };
  }
  /** Lays out a piece given as pieceInput, with `draw` the one random number it uses (here, or in a helper thread). */
  function pieceRun(inp, draw, EDGE) {
    var k = inp.k, adj = new Array(k), members = new Array(k), ident = new Int32Array(k), used = 0, i;
    for (i = 0; i < k; i++) { members[i] = i; ident[i] = i; adj[i] = Array.prototype.slice.call(inp.nbr, inp.off[i], inp.off[i + 1]); }
    var rnd1 = function () { if (used++) throw new Error('a piece asked for a second random number'); return draw; };
    var keep = STRESS.previewHit; STRESS.previewHit = false;
    try { return pieceBody(members, adj, ident, inp.sizes, inp.root, rnd1, 'stress', EDGE, { at: new Int32Array(k), run: 0 }); }
    finally { STRESS.previewHit = keep; }
  }
  function networkLayout(P, G, opts) {
    opts = opts || {};
    var nodes = G.nodes, nb = nodes.length, i, e;
    var idxOf = {};
    nodes.forEach(function (nd, k) { idxOf[nd.id] = k; });
    var adj = nodes.map(function () { return []; });
    G.edges.forEach(function (ed) {
      var a = idxOf[ed.from], b = idxOf[ed.to];
      if (a !== b) { adj[a].push(b); adj[b].push(a); }
    });
    var comp = new Int32Array(nb).fill(-1), comps = [];
    for (i = 0; i < nb; i++) {
      if (comp[i] >= 0) continue;
      var cid = comps.length, q = [i];
      comp[i] = cid;
      for (var h = 0; h < q.length; h++) { var aq = adj[q[h]]; for (var ai = 0; ai < aq.length; ai++) { var w0 = aq[ai]; if (comp[w0] < 0) { comp[w0] = cid; q.push(w0); } } }
      comps.push(q);
    }
    if (STRESS.previewStop && STRESS.previewSmall) {   /* a rough picture only pays when one big piece is most of the map: when the many small pieces are most of it, they would be solved twice (once now, once in the finished build), so build the finished picture right away */
      var smallN = 0; for (i = 0; i < comps.length; i++) if (comps[i].length <= STRESS.fullMax) smallN += comps[i].length;
      if (smallN >= nb * STRESS.previewSmall) STRESS.previewStop = false;
    }
    var SN = { at: new Int32Array(nb), run: 0 };   /* "already in the start order" for one piece: a stamp per item, not a new Set for each piece */
    var rnd = mulberry32(12345), EDGE = 130, locArr = new Int32Array(nb);
    var size = function (nd) { if (nd.sizeK !== undefined) return 20 + 52 * nd.sizeK; return 26 + Math.min(26, 8 * Math.sqrt((nd.traffic || 0))) + Math.min(14, Math.sqrt(adj[idxOf[nd.id]].length) * 3); };
    var sizeAt = new Float64Array(nb); for (i = 0; i < nb; i++) sizeAt[i] = size(nodes[i]);   /* each item's size worked out once: the push-apart and the packing ask for it about a million times at 100,000 items (the same numbers) */
    var arr = opts.arrange || 'stress';
    exactNow = arr === 'stressBest' || !!opts.exact;
    if (arr === 'stressBest') arr = 'stress';
    if (arr !== 'stress' && arr !== 'force' && arr !== 'radial' && arr !== 'closeness') return globalNetwork(arr, nodes, G, adj, size, rnd, EDGE, idxOf);
    var lk = opts.saveKey || null, sv = opts.saved;
    if (lk && sv && !opts.previewOnly && sv.key === lk && sv.xy && sv.xy.length === nb * 2) {   // the same map was laid out before: put every item where it was
      for (i = 0; i < nb; i++) {
        var sd = nodes[i], sz0 = size(sd);
        sd.w = sd.h = sz0; sd.x = sv.xy[i * 2]; sd.y = sv.xy[i * 2 + 1]; sd.shape = 'dot'; sd.layer = 0; sd.cx = sd.x + sz0 / 2; sd.cy = sd.y + sz0 / 2;
      }
      var pos0 = {};
      nodes.forEach(function (nd) { pos0[nd.id] = nd; });
      G.edges.forEach(function (ed) { ed.kind = ed.from === ed.to ? 'self' : 'fwd'; ed.pts = []; });
      return { kind: 'network', dir: 'none', nodes: nodes, edges: G.edges, pos: pos0, order: {}, width: sv.width, height: sv.height, crossings: 0, arrange: arr, is3d: false, rough: !!sv.rough, fromSaved: true };
    }
    var packs = [], roughAny = false;
    /* pieces for helper threads: only when there are enough of them and enough all-pairs work to pay for starting helpers */
    var give = PIECES.give, plan = null;
    if (!give && PIECES.on && PIECES.capturing && arr === 'stress' && !exactNow && !opts.previewOnly && !STRESS.external && !STRESS.previewStop && wasmLoad(STRESS_WASM)) {
      var work = 0, cnt = 0;
      for (i = 0; i < comps.length; i++) { var kc = comps[i].length; if (pieceOk(kc)) { work += kc * kc; cnt++; } }
      if (cnt >= PIECES.minPieces && work >= PIECES.minWork) plan = { jobs: [], done: {} };
    }
    comps.forEach(function (members, ci) {
      var k = members.length;
      if (give && k > 1) { var gv = give[ci]; if (!gv || gv.X.length !== 2 * k) throw new Error('a piece came back for another map'); if (gv.rough) roughAny = true; packs.push({ members: members, X: gv.X, w: gv.w, h: gv.h }); return; }
      for (var mi0 = 0; mi0 < k; mi0++) locArr[members[mi0]] = mi0;   /* an item's place in its piece */
      if (k === 1) { packs.push({ members: members, X: new Float64Array(2), w: size(nodes[members[0]]) + 20, h: size(nodes[members[0]]) + 20 }); return; }
      /* start (in pieceBody): a spiral in breadth-first order from the best-connected node, so neighbors begin close */
      var root = members[0];   /* the best-connected item, the lowest number on a tie: what sorting a copy picked, without the copy */
      for (var ri0 = 1; ri0 < k; ri0++) { var cand = members[ri0], dc = adj[cand].length - adj[root].length; if (dc > 0 || (dc === 0 && cand < root)) root = cand; }
      if (plan && pieceOk(k)) { plan.jobs.push({ ci: ci, inp: pieceInput(members, adj, locArr, sizeAt, root), draw: rnd() }); return; }
      var pb = PIECES.local && arr === 'stress' && pieceOk(k) && !exactNow ? pieceRun(pieceInput(members, adj, locArr, sizeAt, root), rnd(), EDGE) : pieceBody(members, adj, locArr, sizeAt, root, rnd, arr, EDGE, SN);
      if (plan) plan.done[ci] = pb;
      if (pb.rough) roughAny = true;
      packs.push({ members: members, X: pb.X, w: pb.w, h: pb.h });
    });
    if (plan && plan.jobs.length) { var cap = new Error('nfm-pieces'); cap.pieces = plan; cap.EDGE = EDGE; throw cap; }   /* buildPieces sends the jobs out and builds again with every piece given */
    /* pack the components in rows, biggest first, aiming at a wide picture */
    var sorted = packs.slice().sort(function (a, b) { return b.members.length - a.members.length; });
    var area = 0;
    sorted.forEach(function (p) { area += p.w * p.h; });
    var rowW = Math.max(sorted.length ? sorted[0].w : 0, Math.sqrt(area * 1.6)), cx2 = 0, cy2 = 0, rowH = 0, W = 0, H = 0;
    sorted.forEach(function (p) {
      if (cx2 > 0 && cx2 + p.w > rowW) { cx2 = 0; cy2 += rowH; rowH = 0; }
      for (var li = 0; li < p.members.length; li++) {
        var nd = nodes[p.members[li]], sz = p.sz ? p.sz[li] : size(nd);
        nd.w = nd.h = sz;
        nd.x = 20 + cx2 + p.X[li * 2] - sz / 2 + 20;
        nd.y = 20 + cy2 + p.X[li * 2 + 1] - sz / 2 + 20;
        nd.shape = 'dot';
        nd.layer = 0;
        nd.cx = nd.x + sz / 2; nd.cy = nd.y + sz / 2;
        W = Math.max(W, nd.x + sz); H = Math.max(H, nd.y + sz);
      }
      cx2 += p.w; rowH = Math.max(rowH, p.h);
    });
    var pos = {};
    nodes.forEach(function (nd) { pos[nd.id] = nd; });
    G.edges.forEach(function (ed) { ed.kind = ed.from === ed.to ? 'self' : 'fwd'; ed.pts = []; });
    var outL = { kind: 'network', dir: 'none', nodes: nodes, edges: G.edges, pos: pos, order: {}, width: W + 60, height: H + 60, crossings: 0, arrange: arr, is3d: false, rough: roughAny };
    if (lk && opts.wantSave && !roughAny) {   // handed back so the page can keep it (typed numbers: x then y for every item, in order)
      var xy = new Float64Array(nb * 2);
      for (i = 0; i < nb; i++) { xy[i * 2] = nodes[i].x; xy[i * 2 + 1] = nodes[i].y; }
      outL.saveLayout = { key: lk, xy: xy, width: outL.width, height: outL.height, rough: false };
    }
    return outL;
  }

  /* Tuning knobs for the 3D force arrangement (the benchmark may change them; the app never does). */
  var FORCE3 = { fullMax: 700, pivMin: 24, pivMax: 150, pivBudget: 250000, pivW: 1, near: 40, nearBig: 24, iters: 20, old: false, polish: null, polishHi: 3, polishLo: 0.05, ml: 1, mlMin: 700, mlCoarse: 700, mlEta: 0.2, mlIters: 5, mlJitter: 0.3, mlPiv: 6, mlNear: 6 };   // polish: force steps after the stress start (null = by size); ml*: the multilevel start of Distances 3D (not used by 3D force)

  /** One sweep of stress gradient descent in 3D over the pairs as they lie in memory (forward or backward). */
  function sgdSweep3(X, pa, pb, pd, pw, cnt, eta, back) {
    var q = back ? cnt - 1 : 0, step = back ? -1 : 1;
    for (var n = 0; n < cnt; n++, q += step) {
      var mu = pw[q] * eta; if (mu > 1) mu = 1;
      var a3 = pa[q] * 3, b3 = pb[q] * 3, dx = X[a3] - X[b3], dy = X[a3 + 1] - X[b3 + 1], dz = X[a3 + 2] - X[b3 + 2], mag = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      var r = (mu * (mag - pd[q])) / (2 * mag), rx = r * dx, ry = r * dy, rz = r * dz;
      X[a3] -= rx; X[a3 + 1] -= ry; X[a3 + 2] -= rz; X[b3] += rx; X[b3 + 1] += ry; X[b3 + 2] += rz;
    }
  }

  /**
   * Stress layout in 3D for one connected piece (local numbering, links as off/nbr): distance in space follows the hop count.
   * Same method as the flat Distances layout (pivot items far apart + links + a few near neighbors, weights 1/hops^2, stochastic
   * gradient descent that cools), carried to three dimensions. X holds 3 numbers per item and is changed in place.
   */
  function fitScale3(X, k, off, nbr, EDGE) {   // fitScale in three dimensions
    var dist = new Int32Array(k), queue = new Int32Array(k), num = 0, den = 0, ns = Math.min(8, k), s, t;
    for (s = 0; s < ns; s++) {
      var src = Math.floor(s * k / ns); dist.fill(-1); dist[src] = 0; queue[0] = src;
      var h = 0, tl = 1;
      while (h < tl) { var u = queue[h++]; for (var e = off[u]; e < off[u + 1]; e++) { var w = nbr[e]; if (dist[w] < 0) { dist[w] = dist[u] + 1; queue[tl++] = w; } } }
      for (t = 0; t < k; t += 3) if (t !== src && dist[t] > 0) { var ex = Math.hypot(X[3 * src] - X[3 * t], X[3 * src + 1] - X[3 * t + 1], X[3 * src + 2] - X[3 * t + 2]) / (dist[t] * EDGE); num += ex; den += ex * ex; }
    }
    return den > 0 && num > 0 ? num / den : 1;
  }
  function stress3d(X, k, off, nbr, EDGE, rnd, ml, deep) {
    var T = FORCE3, full = k <= T.fullMax, i, j, h, u, w, m2 = off[k], eta0 = 0, tIters = 0, grown = false;
    if (ml && T.ml && (deep ? k > T.mlCoarse : k > T.mlMin)) {   // multilevel start (Distances 3D): lay out a half-size copy first (itself multilevel while still big), grow it back, then polish with gentle sweeps
      var cs = coarsenCsr(k, off, nbr, rnd);
      if (cs.kc < k * 0.95) {
        var Xc = new Float64Array(cs.kc * 3);
        stress3d(Xc, cs.kc, cs.off, cs.nbr, EDGE, rnd, ml, true);
        var jit = EDGE * T.mlJitter;
        for (i = 0; i < k; i++) { var pc2 = cs.map[i]; X[3 * i] = Xc[3 * pc2] + (rnd() - 0.5) * jit; X[3 * i + 1] = Xc[3 * pc2 + 1] + (rnd() - 0.5) * jit; X[3 * i + 2] = Xc[3 * pc2 + 2] + (rnd() - 0.5) * jit; }
        var sc = fitScale3(X, k, off, nbr, EDGE); for (i = 0; i < 3 * k; i++) X[i] *= sc;
        eta0 = T.mlEta; tIters = T.mlIters; grown = true; full = false;
      }
    }
    var dist = new Int32Array(k), queue = new Int32Array(k);
    function bfs(src) {
      dist.fill(-1); dist[src] = 0; queue[0] = src;
      var head = 0, tail = 1;
      while (head < tail) { u = queue[head++]; var du = dist[u] + 1; for (var e = off[u], e1 = off[u + 1]; e < e1; e++) { w = nbr[e]; if (dist[w] < 0) { dist[w] = du; queue[tail++] = w; } } }
    }
    var near = Math.min(k > 20000 ? T.nearBig : T.near, Math.max(2, Math.floor(4e6 / k)));
    var nPiv = full ? k : Math.min(k, Math.max(4, Math.min(Math.max(T.pivMin, Math.min(T.pivMax, Math.round(T.pivBudget / k))), Math.floor(8e6 / k))));
    if (grown) { nPiv = Math.min(nPiv, T.mlPiv); near = Math.min(near, T.mlNear); }   // polishing a grown-back picture needs far fewer pairs than building one from scratch
    var cap = full ? (k * (k - 1)) / 2 : nPiv * k + m2 / 2 + k * near, root = 0;
    for (i = 1; i < k; i++) if (off[i + 1] - off[i] > off[root + 1] - off[root]) root = i;
    var tmax = full ? (k <= 300 ? 30 : 20) : (tIters || T.iters), seed = (rnd() * 4294967296) | 0 || 1;   // the seed is drawn once, before any try, so a try that gives up leaves the JavaScript the same random order
    var pa, pb, pd, pw, cnt = 0, maxD = 1;
    function add(a, b, d, wm) { if (cnt >= cap) return; pa[cnt] = a; pb[cnt] = b; pd[cnt] = d * EDGE; pw[cnt] = (wm || 1) / (d * d); cnt++; if (d > maxD) maxD = d; }
    if (!grown) bfs(root);   // start: items in breadth-first order from the best-connected one along a spiral over a sphere, so neighbors begin close
    var ga = Math.PI * (3 - Math.sqrt(5)), R0 = EDGE * Math.cbrt(k) * 0.9;
    for (i = 0; i < k && !grown; i++) { var yy = k > 1 ? 1 - 2 * i / (k - 1) : 0, rr0 = Math.sqrt(Math.max(0, 1 - yy * yy)), th0 = i * ga, q0 = queue[i] * 3; X[q0] = R0 * rr0 * Math.cos(th0); X[q0 + 1] = R0 * yy; X[q0 + 2] = R0 * rr0 * Math.sin(th0); }
    var wm = STRESS_WASM.on && k >= STRESS_WASM.min3d ? wasmLoad(STRESS_WASM) : null;
    if (wm) {   // the WebAssembly build of everything below (wasm/stress.c, sweeps3): the same picture to the last digit; any trouble falls through to JavaScript with X untouched
      try { if (stressWasm(wm, X, k, off, nbr, EDGE, seed, full, nPiv, near, root, cap, tmax, T, eta0, 3)) { STRESS_WASM.calls3++; return; } } catch (err) { STRESS_WASM.error = String(err && err.message || err); }
    }
    pa = new Int32Array(cap); pb = new Int32Array(cap); pd = new Float32Array(cap); pw = new Float32Array(cap);
    if (full) {
      for (i = 0; i < k; i++) { bfs(i); for (j = i + 1; j < k; j++) if (dist[j] > 0) add(i, j, dist[j]); }
    } else {
      var minD = new Int32Array(k).fill(1e9), piv = root;
      for (h = 0; h < nPiv; h++) {
        bfs(piv);
        var far = -1, fd = -1;
        for (j = 0; j < k; j++) { var dj = dist[j]; if (dj < minD[j]) minD[j] = dj; if (minD[j] > fd) { fd = minD[j]; far = j; } if (j !== piv && dj > 0) add(piv, j, dj, T.pivW); }
        piv = far;
      }
      for (i = 0; i < k; i++) for (j = off[i]; j < off[i + 1]; j++) if (nbr[j] > i) add(i, nbr[j], 1);
      if (near > 0) {
        var stamp = new Int32Array(k).fill(-1), dl = new Int32Array(k);
        for (i = 0; i < k; i++) {
          var tail2 = 1, head2 = 0, got = 0; queue[0] = i; stamp[i] = i; dl[i] = 0;
          while (head2 < tail2 && got < near) {
            u = queue[head2++];
            for (var e2 = off[u], e3 = off[u + 1]; e2 < e3 && got < near; e2++) {
              w = nbr[e2];
              if (stamp[w] !== i) { stamp[w] = i; dl[w] = dl[u] + 1; queue[tail2++] = w; if (dl[w] >= 2 && w > i) { add(i, w, dl[w]); got++; } }
            }
          }
        }
      }
    }
    var etaMax = eta0 || maxD * maxD, etaMin = 0.1, lambda = Math.log(etaMax / etaMin) / Math.max(1, tmax - 1);
    var s = seed, t, p, q;
    function nextInt(n) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296 * n) | 0; }
    for (q = cnt - 1; q > 0; q--) {
      j = nextInt(q + 1);
      p = pa[q]; pa[q] = pa[j]; pa[j] = p; p = pb[q]; pb[q] = pb[j]; pb[j] = p;
      var f = pd[q]; pd[q] = pd[j]; pd[j] = f; f = pw[q]; pw[q] = pw[j]; pw[j] = f;
    }
    for (t = 0; t < tmax; t++) sgdSweep3(X, pa, pb, pd, pw, cnt, etaMax * Math.exp(-lambda * t), t & 1);
  }

  /**
   * Start picture for the 3D force arrangement: every connected piece gets its own 3D stress layout (so far-apart items start far apart
   * and the whole is already unfolded), then the pieces are set on a sphere around the biggest one. Returns the 3D positions.
   */
  function stressStart3d(nb, adj, rnd, EDGE, ml) {
    var X = new Float64Array(nb * 3), comp = new Int32Array(nb).fill(-1), comps = [], i, j, c;
    for (i = 0; i < nb; i++) {
      if (comp[i] >= 0) continue;
      var q = [i]; comp[i] = comps.length;
      for (var h = 0; h < q.length; h++) { var l = adj[q[h]]; for (j = 0; j < l.length; j++) if (comp[l[j]] < 0) { comp[l[j]] = comps.length; q.push(l[j]); } }
      comps.push(q);
    }
    comps.sort(function (a, b) { return b.length - a.length || a[0] - b[0]; });
    var rad = new Float64Array(comps.length), loc = new Int32Array(nb), ctr = new Float64Array(comps.length * 3);
    comps.forEach(function (mem, ci) {
      var k = mem.length, a, b;
      if (k === 1) { rad[ci] = EDGE * 0.5; return; }
      var off = new Int32Array(k + 1), tot = 0;
      for (a = 0; a < k; a++) { loc[mem[a]] = a; tot += adj[mem[a]].length; off[a + 1] = tot; }
      var nbr = new Int32Array(tot), Y = new Float64Array(3 * k);
      for (a = 0; a < k; a++) { var ls = adj[mem[a]]; for (b = 0; b < ls.length; b++) nbr[off[a] + b] = loc[ls[b]]; }
      stress3d(Y, k, off, nbr, EDGE, rnd, ml);
      var mx = 0, my = 0, mz = 0, r2 = 0;
      for (a = 0; a < k; a++) { mx += Y[3 * a]; my += Y[3 * a + 1]; mz += Y[3 * a + 2]; }
      mx /= k; my /= k; mz /= k;
      for (a = 0; a < k; a++) { Y[3 * a] -= mx; Y[3 * a + 1] -= my; Y[3 * a + 2] -= mz; r2 = Math.max(r2, Y[3 * a] * Y[3 * a] + Y[3 * a + 1] * Y[3 * a + 1] + Y[3 * a + 2] * Y[3 * a + 2]); X.set(Y.subarray(3 * a, 3 * a + 3), 3 * mem[a]); }
      rad[ci] = Math.sqrt(r2) + EDGE * 0.5;
    });
    if (comps.length > 1) {   // the other pieces sit on a shell around the biggest, in order of size
      var area = 0; for (c = 1; c < comps.length; c++) area += rad[c] * rad[c] * 4;
      var Rsh = Math.max(rad[0] + rad[1] + EDGE, Math.sqrt(area / (4 * Math.PI) * 1.5)), ga2 = Math.PI * (3 - Math.sqrt(5)), m = comps.length - 1;
      for (c = 1; c < comps.length; c++) {
        var yy = m > 1 ? 1 - 2 * (c - 1) / (m - 1) : 0, rr = Math.sqrt(Math.max(0, 1 - yy * yy)), th = (c - 1) * ga2, mem2 = comps[c], dx = Rsh * rr * Math.cos(th), dy = Rsh * yy, dz = Rsh * rr * Math.sin(th);
        for (j = 0; j < mem2.length; j++) { X[3 * mem2[j]] += dx; X[3 * mem2[j] + 1] += dy; X[3 * mem2[j] + 2] += dz; }
      }
    }
    return X;
  }

  /** Arrangements that place everything at once (no component packing): circle, rings, grid, groups, and the 3D ones. */
  function globalNetwork(arr, nodes, G, adj, size, rnd, EDGE, idxOf) {
    var nb = nodes.length, res, X, dim, i;
    if (arr === 'stress3d') {   // Distances 3D: the flat Distances method carried to three dimensions, with its multilevel start; no force steps afterward
      dim = 3; X = stressStart3d(nb, adj, rnd, EDGE, true);
    } else if (arr === 'force3d') {
      dim = 3; X = new Float64Array(nb * 3);
      var mass = new Float64Array(nb), pairs = [];
      for (i = 0; i < nb; i++) { mass[i] = 1 + Math.sqrt(adj[i].length); adj[i].forEach(function (w) { if (w > i) pairs.push(i, w); }); }
      if (FORCE3.old) {   // the old start (Fibonacci sphere) and iteration counts, kept for the benchmark's before/after
        var Rs = Math.sqrt(nb) * EDGE * 0.35 + 40, ga = Math.PI * (3 - Math.sqrt(5));
        for (i = 0; i < nb; i++) { var y = nb > 1 ? 1 - 2 * i / (nb - 1) : 0, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = i * ga; X[i * 3] = Rs * rr * Math.cos(th) + (rnd() - 0.5); X[i * 3 + 1] = Rs * y; X[i * 3 + 2] = Rs * rr * Math.sin(th); }
        forceSim(X, nb, 3, pairs, mass, nb <= 300 ? 260 : nb <= 1500 ? 160 : nb <= 6000 ? 90 : 45, EDGE * 0.55, rnd);
      } else {
        X = stressStart3d(nb, adj, rnd, EDGE);
        var pit = FORCE3.polish !== null ? FORCE3.polish : nb <= 15000 ? 20 : nb <= 30000 ? 12 : 5;
        if (pit > 0) forceSim(X, nb, 3, pairs, mass, pit, EDGE * 0.55, rnd, FORCE3.polishHi, FORCE3.polishLo);
      }
    } else { res = arrangeAll(arr, nodes, adj, size, rnd, EDGE); X = res.X; dim = res.dim; }
    if (dim === 2) { clearOverlaps(X, nb, 2, function (q) { return size(nodes[q]) / 2 + 8; }, 40, STRESS.growRounds, STRESS.grow); if (STRESS.settle) settleOverlaps(X, nb, 2, function (q) { return size(nodes[q]) / 2 + 2; }); }
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (i = 0; i < nb; i++) { var r = size(nodes[i]) / 2; x0 = Math.min(x0, X[i * dim] - r); x1 = Math.max(x1, X[i * dim] + r); y0 = Math.min(y0, X[i * dim + 1] - r); y1 = Math.max(y1, X[i * dim + 1] + r); if (dim === 3) { z0 = Math.min(z0, X[i * 3 + 2]); z1 = Math.max(z1, X[i * 3 + 2]); } }
    if (!nb) { x0 = x1 = y0 = y1 = 0; }
    var zc = dim === 3 ? (z0 + z1) / 2 : 0;
    nodes.forEach(function (nd, q) {
      var sz = size(nd); nd.w = nd.h = sz; nd.cx = X[q * dim] - x0 + 40; nd.cy = X[q * dim + 1] - y0 + 40; nd.x = nd.cx - sz / 2; nd.y = nd.cy - sz / 2; nd.shape = 'dot'; nd.layer = 0;
      if (dim === 3) nd.z = X[q * 3 + 2] - zc;
    });
    var pos = {}; nodes.forEach(function (nd) { pos[nd.id] = nd; });
    G.edges.forEach(function (ed) { ed.kind = ed.from === ed.to ? 'self' : 'fwd'; ed.pts = []; });
    var W = x1 - x0 + 80, H = y1 - y0 + 80;
    return { kind: 'network', dir: 'none', nodes: nodes, edges: G.edges, pos: pos, order: {}, width: W, height: H, crossings: 0, arrange: arr, is3d: dim === 3, c3: [W / 2, H / 2, 0], radius3: Math.max(W, H, dim === 3 ? z1 - z0 : 0) / 2 };
  }


  /** Quick groups for data that has no group column: label propagation, deterministic. Returns group number per node (0 = biggest). */
  function communities(P) {
    var n = P.n, lab = new Int32Array(n), i, k;
    for (i = 0; i < n; i++) lab[i] = i;
    var order = [], dg = new Int32Array(n);
    for (i = 0; i < n; i++) { order.push(i); dg[i] = outdeg(P, i) + indeg(P, i); }
    var dmax = 0; for (i = 0; i < n; i++) if (dg[i] > dmax) dmax = dg[i];
    if (dmax < 4 * n + 1000) {   // most links first, then item number: a counting sort gives the order the comparison sort gave
      var bstart = new Int32Array(dmax + 2); for (i = 0; i < n; i++) bstart[dmax - dg[i] + 1]++;
      for (i = 0; i <= dmax; i++) bstart[i + 1] += bstart[i];
      for (i = 0; i < n; i++) order[bstart[dmax - dg[i]]++] = i;
    } else order.sort(function (a, b) { return dg[b] - dg[a] || a - b; });
    // the weight seen per label is tallied in typed lists (acc by label, seenAt marks this item's labels, touched keeps them in first-seen order): the same sums in the same order as a Map gave, without building one per item
    var acc = new Float64Array(n), seenAt = new Int32Array(n), touched = new Int32Array(n), mark = 0, nt, l, t2;
    // each item's neighbors and link weights in one row (arrows out, then arrows in: the order the sums were always made in), and a flag per item: an item is looked at
    // again only when its own label or a neighbor's changed since its last look (nothing else can change its answer), so later sweeps touch only the items still moving
    var cst = new Int32Array(n + 1), tot = 0;
    for (i = 0; i < n; i++) { tot += P.outStart[i + 1] - P.outStart[i] + P.inStart[i + 1] - P.inStart[i]; cst[i + 1] = tot; }
    var cnb = new Int32Array(tot), cw = new Float64Array(tot), cp = 0, dirty = new Uint8Array(n).fill(1);
    for (i = 0; i < n; i++) {
      for (k = P.outStart[i]; k < P.outStart[i + 1]; k++) { var e = P.outEdge[k]; cnb[cp] = P.to[e]; cw[cp++] = P.w[e]; }
      for (k = P.inStart[i]; k < P.inStart[i + 1]; k++) { var e2 = P.inEdge[k]; cnb[cp] = P.from[e2]; cw[cp++] = P.w[e2]; }
    }
    for (var sweep = 0; sweep < 20; sweep++) {
      var changed = 0;
      for (var oi = 0; oi < n; oi++) {
        var v = order[oi];
        if (!dirty[v]) continue;
        dirty[v] = 0;
        var c0 = cst[v], c1 = cst[v + 1];
        if (c0 === c1) continue;
        mark++; nt = 0;
        for (k = c0; k < c1; k++) { l = lab[cnb[k]]; if (seenAt[l] !== mark) { seenAt[l] = mark; acc[l] = 0; touched[nt++] = l; } acc[l] += cw[k]; }
        var bestL = lab[v], bestW = seenAt[bestL] === mark ? acc[bestL] || 0 : 0;
        for (t2 = 0; t2 < nt; t2++) { l = touched[t2]; var wt = acc[l]; if (wt > bestW + 1e-12 || (Math.abs(wt - bestW) <= 1e-12 && l < bestL)) { bestW = wt; bestL = l; } }
        if (bestL !== lab[v]) { lab[v] = bestL; changed++; dirty[v] = 1; for (k = c0; k < c1; k++) dirty[cnb[k]] = 1; }
      }
      if (!changed) break;
    }
    var size = new Map();
    for (i = 0; i < n; i++) size.set(lab[i], (size.get(lab[i]) || 0) + 1);
    var ranked = Array.from(size.keys()).sort(function (a, b) { return size.get(b) - size.get(a) || a - b; });
    var rankOf = new Map(ranked.map(function (l, r) { return [l, r]; }));
    var out = new Int32Array(n);
    for (i = 0; i < n; i++) out[i] = rankOf.get(lab[i]);
    return out;
  }

  /* ---------------------------------------------------------------- 8. scoring a drawing */
  function segCross(a, b, c, d) {
    var o = function (p, q, r) { return Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); };
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  }
  function metrics(L, ms, cls, prevPos, quick) {
    var nodes = L.nodes, n = nodes.length, C = {};
    nodes.forEach(function (nd) { C[nd.id] = [nd.cx !== undefined ? nd.cx : nd.x + nd.w / 2, nd.cy !== undefined ? nd.cy : nd.y + nd.h / 2]; });
    var cross = 0, segs = [], notMeasured = [];
    if (L.kind === 'arc') {
      /* every arc is drawn above the line, forward or back, so two arcs cross when their ends interleave: a < c < b < d. Counted in n log n (a tree over the right ends). */
      var iv = L.edges.filter(function (e) { return e.from !== e.to; }).map(function (e) { return [Math.min(L.pos[e.from].ai, L.pos[e.to].ai), Math.max(L.pos[e.from].ai, L.pos[e.to].ai)]; });
      iv.sort(function (p, q) { return p[0] - q[0]; });
      var bit = new Float64Array(n + 3), bitAdd = function (x) { for (x += 1; x < bit.length; x += x & -x) bit[x]++; }, bitSum = function (x) { var r = 0; for (x += 1; x > 0; x -= x & -x) r += bit[x]; return r; };
      for (var i = 0; i < iv.length;) {
        var i2 = i; while (i2 < iv.length && iv[i2][0] === iv[i][0]) i2++;
        for (var j = i; j < i2; j++) cross += bitSum(iv[j][1] - 1) - bitSum(iv[j][0]);
        for (j = i; j < i2; j++) bitAdd(iv[j][1]);
        i = i2;
      }
    } else if (L.kind !== 'matrix') {
      L.edges.forEach(function (e, ei) {
        if (e.from === e.to || e.kind === 'tag') return;   /* a tagged link is not drawn across the page, so it crosses nothing */
        var pts = [C[e.from]].concat(e.pts || [], [C[e.to]]);
        for (var q = 0; q + 1 < pts.length; q++) segs.push([pts[q], pts[q + 1], ei]);
      });
      if (segs.length <= 4000) {
        var box = segs.map(function (sg) { return [Math.min(sg[0][0], sg[1][0]), Math.max(sg[0][0], sg[1][0]), Math.min(sg[0][1], sg[1][1]), Math.max(sg[0][1], sg[1][1])]; });
        for (var x = 0; x < segs.length; x++) for (var y = x + 1; y < segs.length; y++) {
          var bi = box[x], bj = box[y];
          if (bi[1] < bj[0] || bj[1] < bi[0] || bi[3] < bj[2] || bj[3] < bi[2]) continue;
          if (segs[x][2] === segs[y][2]) continue;
          if (segCross(segs[x][0], segs[x][1], segs[y][0], segs[y][1])) cross++;
        }
      } else { cross = null; notMeasured.push('crossings'); }   /* too many segments to test every pair: say so, never report a perfect score */
    }
    var fwd = 0, fl = 0;
    L.edges.forEach(function (e) {
      if (e.from === e.to) return;
      var a2 = C[e.from], b2 = C[e.to], dd = L.dir === 'TB' ? b2[1] - a2[1] : b2[0] - a2[0];
      fl++; if (dd > 0) fwd++;
    });
    var ne = Math.max(1, L.edges.length);
    if (quick) return { scores: null, notMeasured: notMeasured, raw: { crossings: cross, ms: ms, backward: fl - fwd, edges: L.edges.length } };
    var dist = function (a3, b3) { return Math.hypot(C[a3][0] - C[b3][0], C[a3][1] - C[b3][1]); };
    var adj = {}, np = 0, npn = 0;
    L.edges.forEach(function (e) { if (e.from !== e.to) { (adj[e.from] = adj[e.from] || new Set()).add(e.to); (adj[e.to] = adj[e.to] || new Set()).add(e.from); } });
    if (n > 600) notMeasured.push('neighbors');
    if (n > 1 && n <= 600) nodes.forEach(function (nd) {
      var k = adj[nd.id] ? adj[nd.id].size : 0;
      if (!k) return;
      var near = [];
      for (var oi = 0; oi < nodes.length; oi++) {
        var o = nodes[oi];
        if (o === nd) continue;
        var dd = dist(nd.id, o.id);
        if (near.length === k && dd >= near[k - 1][0]) continue;
        var at = near.length;
        while (at > 0 && near[at - 1][0] > dd) at--;
        near.splice(at, 0, [dd, o]);
        if (near.length > k) near.pop();
      }
      np += near.filter(function (z) { return adj[nd.id].has(z[1].id); }).length / k; npn++;
    });
    var gs = 0, gsn = 0;
    if (cls && n > 600) notMeasured.push('groups');
    if (cls && n > 1 && n <= 600) nodes.forEach(function (nd) {
      if (!cls[nd.id]) return;
      var bestN = null, bd = Infinity;
      nodes.forEach(function (o) { if (o !== nd && cls[o.id]) { var dd = dist(nd.id, o.id); if (dd < bd) { bd = dd; bestN = o; } } });
      if (bestN) { gs += cls[bestN.id] === cls[nd.id] ? 1 : 0; gsn++; }
    });
    var mv = 0, mvn = 0;
    if (prevPos) nodes.forEach(function (nd) { var p = prevPos[nd.id]; if (p) { mv += Math.hypot(C[nd.id][0] - p[0], C[nd.id][1] - p[1]); mvn++; } });
    var W = L.width || 1, H = L.height || 1, r = W / H, target = 1.6, area = 0;
    nodes.forEach(function (nd) { area += (nd.w || 12) * (nd.h || 12); });
    var fill = Math.min(1, (area / (W * H)) * 4);
    var grid = L.kind === 'matrix', noDir = L.dir === 'none';
    return {
      notMeasured: notMeasured,
      scores: {
        crossings: grid || cross === null ? null : 1 / (1 + cross / ne), neighbors: n > 600 ? null : npn ? np / npn : 1, groups: gsn ? gs / gsn : null,
        stability: mvn ? Math.max(0, 1 - mv / mvn / MAP_W) : null, flow: grid || noDir ? null : fl ? fwd / fl : 1,
        compact: (Math.min(r, target) / Math.max(r, target)) * 0.5 + fill * 0.5, speed: 1 / (1 + ms / 60)
      },
      raw: { crossings: cross, moved: mvn ? mv / mvn : 0, ms: ms, backward: fl - fwd, edges: L.edges.length }
    };
  }
  var TASKS = {
    edit: { label: 'Editing the structure', w: { crossings: 0.3, neighbors: 0.2, stability: 0.2, flow: 0.15, compact: 0.1, speed: 0.05 } },
    beats: { label: 'Reading the story beats', w: { flow: 0.3, crossings: 0.25, compact: 0.2, neighbors: 0.1, stability: 0.1, speed: 0.05 } },
    groups: { label: 'Seeing the groups', w: { groups: 0.35, crossings: 0.2, neighbors: 0.2, stability: 0.15, speed: 0.1 } }
  };
  function taskScore(scores, task) {
    var s = 0, w = 0;
    Object.keys(TASKS[task].w).forEach(function (k) {
      if (scores[k] !== null && scores[k] !== undefined) { s += scores[k] * TASKS[task].w[k]; w += TASKS[task].w[k]; }
    });
    return w ? s / w : 0;
  }

  /* ---------------------------------------------------------------- 9. one call: data in, drawing out */
  var VIEWS = [
    ['flow', 'Flow', 'Left to right: how things lead on from the start.'],
    ['down', 'Top-down', 'The same drawing, top to bottom.'],
    ['spine', 'Choke-point spine', 'Places every route to the goal must pass, held on one line.'],
    ['lanes', 'Lanes', 'One band per group; items in several groups sit in the middle.'],
    ['shape', 'Shape', 'The stretches between choke points, each named by its pattern.'],
    ['sankey', 'Sankey', 'Simulated walkers pour through; the wider the band, the more take that arrow.'],
    ['arc', 'Arc', 'Everything on one line; arcs show the links, long arcs are long jumps.'],
    ['matrix', 'Matrix', 'A grid of who links to whom; patterns show clusters and loops.'],
    ['network', 'Network', 'Closeness on the page follows closeness in the data; for data that is not a story.']
  ].concat(typeof NFMCharts !== 'undefined' ? NFMCharts.VIEWS : []);
  var CHART = typeof NFMCharts !== 'undefined' ? NFMCharts.IS : {};
  /* ---------------------------------------------------------------- channels: numbers and categories from the data */
  function aggOf(vals, how) {
    var s = 0, c = 0, mx = -Infinity;
    for (var i = 0; i < vals.length; i++) { var v = vals[i]; if (v === v) { s += v; c++; if (v > mx) mx = v; } }
    if (!c) return NaN;
    return how === 'mean' ? s / c : how === 'max' ? mx : s;
  }
  function rangeOf(arr) {
    var mn = Infinity, mx = -Infinity, sm = 0, c = 0;
    for (var i = 0; i < arr.length; i++) { var v = arr[i]; if (v === v) { if (v < mn) mn = v; if (v > mx) mx = v; sm += v; c++; } }
    return c ? { min: mn, max: mx, sum: sm, n: c } : { min: 0, max: 0, sum: 0, n: 0 };
  }
  /** One number per drawn box for a channel string (NaN where the data has none). */
  function nodeChan(P, G, ch, how, imp, flow, o) {
    var out = new Float64Array(G.nodes.length).fill(NaN), t = C.split(ch);
    if (!t) return out;
    var one = function (i) {
      if (t.t === 'col' || t.t === 'weight') return C.numOf(P.nodes[i], t);
      if (t.t !== 'sys') return NaN;
      var k = t.key, v, a, e;
      if (k === 'degree') return outdeg(P, i) + indeg(P, i);
      if (k === 'in') return indeg(P, i);
      if (k === 'out') return outdeg(P, i);
      if (k === 'inW') { v = 0; for (a = P.inStart[i]; a < P.inStart[i + 1]; a++) v += P.rw[P.inEdge[a]]; return v; }
      if (k === 'outW') { v = 0; for (e = P.outStart[i]; e < P.outStart[i + 1]; e++) v += P.rw[P.outEdge[e]]; return v; }
      if (k === 'traffic') return imp.traffic[i];
      if (k === 'visits') return flow ? flow.visits[i] : NaN;
      if (k === 'sim') return o.sim && o.sim.visits ? o.sim.visits[P.norig[i]] : NaN;
      return NaN;
    };
    G.nodes.forEach(function (n, gi) {
      if (n.pages.length === 1) { out[gi] = one(n.pages[0]); return; }
      var vals = n.pages.map(one);
      out[gi] = aggOf(vals, how);
    });
    return out;
  }
  /** One number per drawn arrow for a channel string. */
  function edgeChan(P, G, ch, how, flow, o) {
    var out = new Float64Array(G.edges.length).fill(NaN), t = C.split(ch);
    if (!t) return out;
    G.edges.forEach(function (ed, gi) {
      var vals = ed.srcs.map(function (ei) {
        if (t.t === 'col' || t.t === 'weight') return C.numOf(P.edges[P.eorig[ei]], t);
        if (t.t === 'sys') {
          if (t.key === 'count') return 1;
          if (t.key === 'flow') return flow ? flow.moves[ei] : NaN;
          if (t.key === 'sim') return o.sim && o.sim.moves ? o.sim.moves[P.eorig[ei]] : NaN;
        }
        return NaN;
      });
      out[gi] = aggOf(vals, t.t === 'sys' || how === 'sum' ? 'sum' : how);
    });
    return out;
  }
  /** Is a column on the items mostly numbers? ('num'), words ('cat'), or not a column ('special'). */
  function colorMode(P, ch) {
    var t = C.split(ch);
    if (!t || t.t !== 'col' || t.key === 'group') return { t: 'special' };
    var num = 0, any = 0, n = Math.min(P.n, 4000);
    for (var i = 0; i < n; i++) {
      var node = P.nodes[i], at = node.attrs, v = at && t.key in at ? at[t.key] : node[t.key];
      if (v === undefined || v === null || v === '') continue;
      any++; if (C.num(v) === C.num(v)) num++;
    }
    return { t: any && num >= 0.9 * any ? 'num' : 'cat', key: t.key };
  }

  function groupKey(nd, by) {
    var g = by === 'group' || !by ? nd.group : nd.attrs && nd.attrs[by];
    return g === undefined || g === null || g === '' ? '(none)' : String(g);
  }
  /**
   * o: { view, dir, fold, merge, open, laneBy, colorBy ('group'|'choke'|'traffic'|'odds'|'heat'|'found'), mode ('random'|'first'|'curious'),
   *      runs, weights, block, hideKinds, start, prev (order from last time), traffic (size by traffic) }
   * Returns the drawing L with everything the screen needs on the boxes and arrows; nothing in it needs the engine.
   */
  /** The importance answers as plain typed lists (ids as numbers), to be kept beside a saved layout; restoreImp reads them back, or gives null when they do not fit this build. */
  function packImp(imp, P) {
    if (!imp || P.start < 0 || !imp.rpo) return null;
    var ints = function (a) { return Int32Array.from(a); };
    return { n: P.n, startId: P.nodes[P.start].id, choke: imp.choke, traffic: imp.traffic, depth: imp.depth, idom: imp.idom, rpo: ints(imp.rpo), goal: ints(imp.goal), spine: ints(imp.spine), goalKind: imp.goalKind, routesLog10: imp.routesLog10, reached: imp.reached };
  }
  function restoreImp(r, P) {
    if (!r || P.start < 0 || r.n !== P.n || r.startId !== P.nodes[P.start].id || !r.choke || r.choke.length !== P.n || !r.traffic || r.traffic.length !== P.n || !r.depth || r.depth.length !== P.n || !r.idom || r.idom.length !== P.n + 1 || !r.rpo || !r.goal || !r.spine) return null;
    return { choke: r.choke, traffic: r.traffic, depth: r.depth, idom: r.idom, rpo: Array.from(r.rpo), goal: Array.from(r.goal), spine: Array.from(r.spine), goalKind: r.goalKind, routesLog10: r.routesLog10, reached: r.reached };
  }
  /* nested views whose picture and panel never read the link records (the tree lines of the tree view do, so it is not here) */
  var LAZY_VIEWS = { treemap: true, icicle: true, sunburst: true, pack: true };
  var NOLINKS = [];
  /** Makes the link records a lazily-built layout stands for: the same records the build makes, one for each link, in link order. rawEdges() gives the data's own links (their labels). */
  function makeLinks(lz, rawEdges) {
    var m = lz.m, out = new Array(m), raw = null, k;
    for (k = 0; k < m; k++) {
      var oq = lz.orig[k], lab = '';
      if (raw === null) raw = rawEdges() || false;
      var src = raw && raw[oq]; if (src && src.label) lab = '' + src.label;
      out[k] = { from: 'n' + lz.a[k], to: 'n' + lz.b[k], srcs: NOLINKS, label: lab, count: 1, flow: 0, weight: lz.w[k], orig: [oq], absent: undefined, widthV: NaN, colorV: NaN, colorC: '', kind: undefined, pts: undefined };
    }
    return out;
  }
  function plainEdges(L, v) { Object.defineProperty(L, 'edges', { value: v, writable: true, enumerable: true, configurable: true }); }
  /** On the page: L.edges becomes a getter that makes the records the first time anything reads them (a 155,000-link treemap saved about 300 ms in the helper and 200 ms on the page by not making them for the first picture). */
  function lazyLinks(L, rawEdges) {
    var lz = L && L.lazyLinks; if (!lz) return L;
    Object.defineProperty(L, 'edges', { configurable: true, enumerable: true, get: function () { var v = makeLinks(lz, rawEdges); plainEdges(L, v); return v; }, set: function (v) { plainEdges(L, v); } });
    return L;
  }
  /* the per-link fields of the built map: label, count, flow, weight, the original links, and the channel values */
  function fillEdges(P, edges, flow, widthV, ecV, ecT, ecNum, amountMass, amountMax) {
    for (var gi = 0, ne = edges.length; gi < ne; gi++) {
      var e = edges[gi], lab = '', nl = 0, fw = 0, wsum = 0, srcs = e.srcs, ns = srcs.length, origs = [];   /* plain loops: no function, label list or mapped copy made for each link */
      for (var si = 0; si < ns; si++) {
        var ei = srcs[si], oq = P.eorig[ei], orig = P.edges[oq];
        origs.push(oq);
        if (orig.label && nl < 4) { lab = nl ? lab + ' / ' + orig.label : '' + orig.label; nl++; }
        if (flow) fw += flow.moves[ei];
        wsum += P.w[ei];
      }
      e.label = lab; e.count = ns; e.flow = fw; e.weight = wsum; e.orig = origs;
      if (P.stated) e.absent = e.srcs.every(function (q) { return P.edges[P.eorig[q]].absent === true; });
      e.widthV = widthV ? widthV[gi] : NaN; e.colorV = ecV ? ecV[gi] : NaN;
      e.colorC = ecT && !ecNum ? (C.catOf(P.edges[P.eorig[e.srcs[0]]], ecT) || '(none)') : '';
      if (amountMass) { var av = widthV[gi]; e.flow = av === av && av > 0 && amountMax > 0 ? av / amountMax : 0; }
    }
  }
  function build(graph, o) {
    o = o || {};
    var t0 = now(), view = o.view || 'flow';
    /* the flat arrays and the importance answers belong to the graph and the few options prepare reads, not to the view: the caller's holder (o.cacheHolder, one for each graph it has) keeps them, so switching views or settings on a big map does not work them out again (50,000 items: about 250 ms of each build) */
    var hold = o.cacheHolder && !o.saved ? o.cacheHolder : null, psig = hold ? JSON.stringify([o.block, o.hideKinds, o.keep, o.edgeFacets, o.edgeFacet, o.minEdge, o.state, o.onlyPresent, o.weights, o.start]) : null, P, imp;
    /* a big nested view that colors and sizes by nothing the flow analysis answers draws from the reach alone; traffic and choke points follow right after the first picture (impFull) */
    var liteBase = !!hold && !!o.lazyLinks && LAZY_VIEWS[view] === true && !o.wantFlow && !o.merge && ![o.sizeBy, o.colorBy, o.widthBy, o.edgeColorBy].some(function (c) { return c && /traffic/.test(c); });
    if (hold && hold.piG === graph && hold.piSig === psig) { P = hold.piP; imp = hold.piImp; if (imp.lite && !(liteBase && !P.stated)) imp = hold.piImp = importance(P); }
    else {
      P = prepare(graph, o);
      imp = (o.saved && restoreImp(o.saved.imp, P)) || (liteBase && !P.stated ? importanceLite(P) : importance(P));   /* a saved layout of the same map also keeps the importance answers */
      if (hold) { hold.piG = graph; hold.piSig = psig; hold.piP = P; hold.piImp = imp; hold.piTok = ++IMPTOK; }
    }
    var flowing = view === 'sankey', amounts = flowing && !!o.amounts;
    var sysFlow = [o.sizeBy, o.widthBy, o.edgeColorBy, o.colorBy].some(function (c) { return c && /^sys:(flow|visits)$/.test(c); });
    var needFlow = (flowing && !amounts) || o.colorBy === 'odds' || o.colorBy === 'heat' || o.wantFlow || sysFlow;
    var flow = null, classes = null;
    if (needFlow && P.start >= 0) {
      if (o.mode && o.mode !== 'random') flow = flowSim(P, imp, o);
      else {
        classes = endClasses(P, imp, o);
        var ab = absorb(P, imp, classes.spread ? Object.assign({}, o, { spreadDone: classes.spread }) : o, classes.classOf, classes.K), nn0 = P.n, zg = new Float64Array(nn0), zb = new Float64Array(nn0), zn = new Float64Array(nn0), q0;
        if (classes.story) for (q0 = 0; q0 < nn0; q0++) { zg[q0] = ab.c[q0 * 3]; zb[q0] = ab.c[q0 * 3 + 1]; zn[q0] = ab.c[q0 * 3 + 2]; }
        var oc0 = classes.story ? { good: ab.start[0], bad: ab.start[1], neutral: ab.start[2], stuck: 0 } : { good: 0, bad: 0, neutral: 0, stuck: 0 };
        var got = 0; for (q0 = 0; q0 < ab.K; q0++) got += ab.start[q0];
        oc0.stuck = Math.max(0, 1 - got);
        flow = { exact: ab.converged, converged: ab.converged, residual: ab.residual, note: ab.converged ? '' : NOT_SETTLED, runs: 1, visits: ab.visits, moves: ab.moves, pGood: zg, pBad: zb, pNeutral: zn, outcome: oc0, mode: 'random', c: ab.c, K: ab.K, story: classes.story, start: ab.start, classes: classes.list.map(function (cl, k) { return { id: cl.id, label: cl.label, kind: cl.kind, p: ab.start[k] }; }) };
      }
    }
    var lazyE = !!o.lazyLinks && LAZY_VIEWS[view] === true && !flow && !flowing && !o.widthBy && !o.edgeColorBy && !P.stated && !o.merge && !o.saved;
    var foldOn = o.fold !== false && !flowing && view !== 'matrix' && view !== 'network' && view !== 'shape' && !CHART[view];
    var chOn = foldOn && o.chapters > 0 && P.n > o.chapters && (view === 'flow' || view === 'down' || view === 'spine' || view === 'lanes');
    var G = mapGraph(P, imp, { lazyE: lazyE, ix: !!CHART[view], fold: foldOn, open: o.open, mergeIfFolded: chOn, chapters: chOn ? { min: o.chapterMin, cap: o.chapterCap, open: o.openCh, partsAbove: o.partsAbove === undefined ? 600 : o.partsAbove, part: o.partPages } : null, merge: !!o.merge || flowing || view === 'matrix' || view === 'arc' || view === 'network' || !!CHART[view] });
    var found = o.colorBy === 'found' || o.laneBy === 'found' ? communities(P) : null;
    var how = o.agg || 'sum', colCh = o.colorBy === 'sim' ? 'sys:sim' : o.colorBy, cmode = colCh && /^sys:/.test(colCh) ? { t: 'num' } : colorMode(P, colCh);
    var sizeV = o.sizeBy ? nodeChan(P, G, o.sizeBy, how, imp, flow, o) : null, sizeR = sizeV ? rangeOf(sizeV) : null;
    var colV = cmode.t === 'num' ? nodeChan(P, G, colCh, 'mean', imp, flow, o) : null, colR = colV ? rangeOf(colV) : null;
    var nodeIdx = 0;
    G.nodes.forEach(function (n) {
      var gi = nodeIdx++;
      var pg = P.nodes[n.pages[0]];
      n.traffic = 0; n.choke = false; n.visits = 0; n.pGood = 0; n.pBad = 0; n.pNeutral = 0;
      var one = n.pages.length === 1, p0 = n.pages[0];   // most items stand for one page: no inner loops for those
      if (one) {
        if (imp.traffic[p0] > 0) n.traffic = imp.traffic[p0];
        if (imp.choke[p0]) n.choke = true;
        if (flow && flow.visits[p0] > 0) n.visits = flow.visits[p0];
      } else n.pages.forEach(function (pi) {
        if (imp.traffic[pi] > n.traffic) n.traffic = imp.traffic[pi];
        if (imp.choke[pi]) n.choke = true;
        if (flow) { if (flow.visits[pi] > n.visits) n.visits = flow.visits[pi]; }
      });
      n.pi = n.pages[0]; n.dom = -1; n.domP = 0;
      if (flow) {
        n.pGood = flow.pGood[n.pi]; n.pBad = flow.pBad[n.pi]; n.pNeutral = flow.pNeutral[n.pi];
        if (flow.c) { var bk = -1, bv = 0.0005; for (var qk = 0; qk < flow.K; qk++) { var cv = flow.c[n.pi * flow.K + qk]; if (cv > bv) { bv = cv; bk = qk; } } n.dom = bk; n.domP = bk >= 0 ? bv : 0; }
      }
      n.label = n.chapter ? (n.part ? 'Part · ' : 'Chapter · ') + n.pages.length.toLocaleString('en-US') + ' pages' : n.run ? n.pages.length + ' in a row' : pg.label || pg.id;
      n.sub = n.chapter ? chapterSub(n, pg) : n.run ? P.nodes[n.pages[0]].label + ' … ' + P.nodes[n.pages[n.pages.length - 1]].label : '';
      n.nodeId = pg.id;
      n.group = o.colorBy === 'found' && found ? 'group ' + (found[n.pages[0]] + 1) : groupKey(pg, cmode.t === 'cat' ? cmode.key : 'group');
      n.sizeV = sizeV ? sizeV[gi] : NaN; n.colorV = colV ? colV[gi] : NaN;
      n.start = n.pages.indexOf(P.start) >= 0;
      n.end = !n.run && !n.chapter && outdeg(P, n.pages[0]) === 0;
      n.valence = n.end ? (P.valence[n.pages[0]] === 1 ? 'good' : P.valence[n.pages[0]] === 2 ? 'bad' : 'neutral') : '';
      n.unreached = imp.depth[n.pages[0]] < 0;
      n.deg = indeg(P, n.pages[0]) + outdeg(P, n.pages[0]);
      n.inN = 0; n.outN = 0; n.inW = 0; n.outW = 0;
      if (one) { var q0, iw = 0, ow = 0; for (q0 = P.inStart[p0]; q0 < P.inStart[p0 + 1]; q0++) iw += P.rw[P.inEdge[q0]]; for (q0 = P.outStart[p0]; q0 < P.outStart[p0 + 1]; q0++) ow += P.rw[P.outEdge[q0]]; n.inN = indeg(P, p0); n.outN = outdeg(P, p0); n.inW = iw; n.outW = ow; }
      else n.pages.forEach(function (pi2) { n.inN += indeg(P, pi2); n.outN += outdeg(P, pi2); var q; for (q = P.inStart[pi2]; q < P.inStart[pi2 + 1]; q++) n.inW += P.rw[P.inEdge[q]]; for (q = P.outStart[pi2]; q < P.outStart[pi2 + 1]; q++) n.outW += P.rw[P.outEdge[q]]; });
      n.ghost = !!pg.ghost;
      var k = 1;
      if (o.traffic) k = 1 + 0.45 * n.traffic;
      if (sizeR && sizeR.n) { var sv = n.sizeV; k = sv === sv && sizeR.max > 0 ? 0.7 + 0.9 * Math.sqrt(Math.max(0, sv) / sizeR.max) : 0.7; n.sizeK = sv === sv && sizeR.max > 0 ? Math.sqrt(Math.max(0, sv) / sizeR.max) : 0; }
      if (view === 'spine' && n.choke) k = Math.max(k, 1.2);
      n.k = k; n.w = MAP_W * k; n.h = MAP_H * k;
      if (flowing) { n.k = 1; n.w = 14; n.h = Math.max(6, n.visits * 420); }
    });
    var widthV = o.widthBy ? edgeChan(P, G, o.widthBy, how, flow, o) : null, widthR = widthV ? rangeOf(widthV) : null;
    if (widthR && o.widthMax > widthR.max) widthR.max = o.widthMax;
    var ecT = C.split(o.edgeColorBy), ecNum = false, ecV = null, ecR = null;
    if (ecT && ecT.t === 'col' && ecT.key !== 'kind') {
      var ne = 0, an = 0; for (var ei0 = 0; ei0 < Math.min(P.m, 4000); ei0++) { var rv = (P.edges[P.eorig[ei0]].attrs || {})[ecT.key]; if (rv === undefined || rv === '') continue; an++; if (C.num(rv) === C.num(rv)) ne++; }
      ecNum = an > 0 && ne >= 0.9 * an;
    }
    if (ecNum) { ecV = edgeChan(P, G, o.edgeColorBy, 'mean', flow, o); ecR = rangeOf(ecV); }
    var ei1 = 0, amountMass = null, amountMax = 0;
    if (amounts && widthV) {
      amountMass = new Float64Array(G.nodes.length);
      var gidx = new Map(); G.nodes.forEach(function (n, k) { gidx.set(n.id, k); });
      var ins2 = new Float64Array(G.nodes.length), outs2 = new Float64Array(G.nodes.length);
      G.edges.forEach(function (e, k) { var v = widthV[k]; if (v === v && v > 0) { outs2[gidx.get(e.from)] += v; ins2[gidx.get(e.to)] += v; } });
      for (var gk = 0; gk < amountMass.length; gk++) { amountMass[gk] = Math.max(ins2[gk], outs2[gk]); if (amountMass[gk] > amountMax) amountMax = amountMass[gk]; }
    }
    if (!lazyE) fillEdges(P, G.edges, flow, widthV, ecV, ecT, ecNum, amountMass, amountMax);   /* a function of its own, not a callback inside build(): the browser makes it fast sooner (a 155,000-link map spent 190 ms in the callback, 25 ms once warm) */
    if (amountMass) { var gj = 0; G.nodes.forEach(function (n) { n.visits = amountMax > 0 ? amountMass[gj] / amountMax : 0; gj++; }); }
    /* a Sankey whose start item has no links out has nothing flowing: draw the link weights instead of one empty column (the page says so) */
    var weightsFallback = false;
    if (flowing && !amountMass && G.edges.length && !G.edges.some(function (e) { return e.from !== e.to && e.flow > 1e-12; })) {
      var gix = new Map(), wIn = new Float64Array(G.nodes.length), wOut = new Float64Array(G.nodes.length), wMax = 0, mMax = 0;
      G.nodes.forEach(function (n, k) { gix.set(n.id, k); });
      G.edges.forEach(function (e) { if (e.from !== e.to && e.weight > 0) { wOut[gix.get(e.from)] += e.weight; wIn[gix.get(e.to)] += e.weight; if (e.weight > wMax) wMax = e.weight; } });
      for (var wk = 0; wk < wIn.length; wk++) mMax = Math.max(mMax, wIn[wk], wOut[wk]);
      if (mMax > 0) {
        G.edges.forEach(function (e) { e.flow = e.from !== e.to && e.weight > 0 ? e.weight / mMax : 0; });
        G.nodes.forEach(function (n, k) { n.visits = Math.max(wIn[k], wOut[k]) / mMax; });
        weightsFallback = true;
      }
    }
    /* groups for lanes and for the "groups" score */
    var cls = {}, laneNames = [], laneOfBox = {};
    var useLanes = view === 'lanes' || true;
    var keyOf = function (n) { return o.laneBy === 'found' && found ? 'group ' + (found[n.pages[0]] + 1) : groupKey(P.nodes[n.pages[0]], o.laneBy || 'group'); };
    var meanDepth = new Map(), kOf = new Array(G.nodes.length);   /* a Map, not {}: a group called __proto__ or constructor must not hit Object.prototype */
    /* one pass: each box's group and its group's depth total (the group order below is a full sort, so the order the groups are met in does not matter) */
    G.nodes.forEach(function (n, i) { var k = keyOf(n), md = meanDepth.get(k); cls[n.id] = k; kOf[i] = k; if (!md) meanDepth.set(k, md = [0, 0]); md[0] += Math.max(0, imp.depth[n.pages[0]]); md[1]++; });
    var keys = Array.from(meanDepth.keys());
    keys.sort(function (a, b) { var ma = meanDepth.get(a), mb = meanDepth.get(b); return ma[0] / ma[1] - mb[0] / mb[1] || (a < b ? -1 : 1); });
    var laneIdx = new Map();
    keys.forEach(function (k, i) { laneNames.push(k); laneIdx.set(k, i); });
    if (view === 'lanes' || view === 'down') G.nodes.forEach(function (n, i) { laneOfBox[n.id] = laneIdx.get(kOf[i]); });   /* only the lane views place boxes by lane */
    var root = P.start >= 0 ? G.groupOf[P.start] : undefined, prev = o.prev || undefined, Lr;
    /* layered-drawing choices: see layered(). deep: the crossing search above; rows 'best' tries both row rules and keeps the one with fewer crossings */
    /* the crossing search (o.search, the app's Crossing search setting): 'deep' (netflow-layers deep: true), 'lite' (deep left out: the
       module's lighter search, at most 12 rounds), 'sift' (Deeper, then netflow-layers sift: each box slides to its best place in its row; fewer crossings, about 1.3x the time), or 'auto' (the default): deep under SEARCH_AUTO_LITE boxes, lite from there. On 47 test
       maps the lighter search drew more crossings on 8 (0.1 to 7%), all at 700 boxes or fewer but one (0.1%); on the 1,000- and 1,500-item
       comparison data it drew the same picture in about 0.55 to 0.6 of the time (Chromium 132 to 73 ms, 298 to 182 ms). deep: false still means none. */
    var deepOpt = o.deep === false ? false : o.search === 'lite' ? undefined : o.search === 'deep' || o.search === 'sift' || o.deep === true || G.nodes.length < SEARCH_AUTO_LITE ? true : undefined;
    var LO = { rows: o.rows === 'story' || o.rows === 'best' ? o.rows : deepOpt === undefined ? 'route' : undefined, deep: deepOpt, sift: o.search === 'sift' ? true : undefined, tagLen: o.tagLen > 1 ? o.tagLen : 0, better: !!o.better, bundle: !!o.bundle, spread: o.spread === 'wide' ? 'wide' : undefined, maxVertices: MAX_STOPS };
    var withLO = function (x) { return Object.assign(x, LO); };
    /* Auto on small maps (under BOTH_UNTANGLE boxes, 'Untangle harder' off, Crossing search Auto): the layout runs with and without the harder
       untangling and keeps the one with fewer crossings. Neither wins every time (40 imported tables under 500 boxes: harder fewer on about
       half, more on the rest); together 3.7% fewer crossings there, and on the 400-item comparison data 5,351 to 4,663 (ELK 5,313). The
       harder run works on copies of the boxes and links; when it wins the map takes those copies. */
    var both = !o.better && o.untangleBoth !== false && (o.search === undefined || o.search === 'auto') && o.deep !== false && G.nodes.length < BOTH_UNTANGLE;
    var copyG = function () { var c = {}, k; for (k in G) c[k] = G[k]; c.nodes = G.nodes.map(function (n) { return Object.assign({}, n); }); c.edges = G.edges.map(function (e) { return Object.assign({}, e); }); return c; };
    var lay = function (x) {
      var A = layered(G, withLO(Object.assign({}, x)));
      if (!both) return A;
      var hard = function () { var y = withLO(Object.assign({}, x)); y.better = true; return y; };   /* LO carries better: false, so it is set after */
      var c = copyG(), B = layered(c, hard());
      if (!(B.crossings < A.crossings)) return A;
      G.nodes = c.nodes; G.edges = c.edges;   /* the copies hold the winning layout (boxes and links copied after every value on them was set) */
      return B;
    };
    /* top to bottom (and the Flow view turned that way): a map more than about twice as tall as wide can be cut into columns (o.wrap) */
    var downLanes = view === 'down' && o.downLanes && laneNames.length > 1;
    var topDown = function (dir) {
      var base = { dir: dir, root: root, prev: prev, spine: !!o.spineCol }, L1;
      if (downLanes) base.lane = function (n) { return Math.max(0, laneOfBox[n.id]); };
      L1 = lay(base);
      if (o.wrap && dir === 'TB' && L1.height > 2.2 * L1.width) {
        var K = Math.round(Math.sqrt(1.6 * L1.height / L1.width)), R = Math.ceil(L1.info.rows / Math.max(1, K));
        if (K >= 2 && R >= 2 && R < L1.info.rows) L1 = lay(Object.assign({ wrapRows: R }, base));
      }
      return L1;
    };
    if (view === 'down') Lr = topDown('TB');
    else if (view === 'spine') Lr = lay({ dir: 'LR', root: root, prev: prev, spine: true });
    else if (view === 'lanes' && laneNames.length > 1) Lr = lay({ dir: 'LR', root: root, prev: prev, lane: function (n) { return Math.max(0, laneOfBox[n.id]); } });
    else if (view === 'sankey') { Lr = SK && o.sk && o.skLite !== false ? sankeyLite(G, o) : layered(G, { dir: 'LR', root: root, prev: prev, gapLayer: 190, gapNode: 14, deep: false, rows: 'route', orderRounds: o.skOrder0 !== false && SK && o.sk ? 0 : undefined }); if (SK && o.sk) { var skOpts = SK.options(o.sk); skOpts.stopCap = typeof o.skStopCap === 'number' ? o.skStopCap : 500;   /* maps of 1,000+ items (netflow-sankey stopCapFrom): at most 500 stand-ins, the lightest long links drawn straight */ SK.apply(Lr, SK.layout(Lr, skOpts)); if (Lr.skLite) sankeyLiteKinds(Lr); } }
    else if (view === 'arc') { Lr = arcLayout(G, layered(G, { dir: 'LR', root: root, prev: o.prevFlow, deep: false, rows: 'route' }))   /* netflow-layers 1.7.0 searches lightly when deep is left out: these views keep the plain order they had */; }
    else if (view === 'matrix') {
      Lr = matrixLayout(G, layered(G, { dir: 'LR', root: root, prev: o.prevFlow, deep: false, rows: 'route' }));
      Lr.nodes.forEach(function (n) { n.cx = n.cy = Lr.head + n.mi * Lr.cell + Lr.cell / 2; n.w = n.h = Lr.cell; });
    } else if (view === 'shape') Lr = shapeLayout(P, G);
    else if (CHART[view]) Lr = NFMCharts.layout(view, G, { chordBy: o.chordBy, chordOrder: o.chordOrder, nest: o.nest, treeShape: o.treeShape, sized: !!o.sizeBy });
    else if (view === 'network') { STRESS.previewStop = !!o.previewOnly; try { Lr = networkLayout(P, G, o); } finally { STRESS.previewStop = false; } }
    else Lr = topDown(o.dir === 'TB' ? 'TB' : 'LR');
    if ((view === 'lanes' || downLanes) && laneNames.length > 1) Lr.laneNames = laneNames;
    if (Lr && Lr.saveLayout && P.start >= 0) { Lr.saveLayout.startId = P.nodes[P.start].id; Lr.saveLayout.imp = packImp(imp, P); }
    Lr.view = view;
    if (lazyE) { Lr.edges = []; Lr.lazyLinks = { m: P.m, a: P.from, b: P.to, orig: P.eorig, w: P.w }; }
    Lr.cls = cls;
    Lr.imp = {
      goal: imp.goal.map(function (v) { return P.nodes[v].id; }), goalKind: imp.goalKind,
      spine: imp.spine.map(function (v) { return P.nodes[v].id; }), routesLog10: imp.routesLog10, reached: imp.reached,
      chokeCount: imp.spine.length
    };
    if (imp.lite) { Lr.imp.lite = true; Lr.imp.tok = hold ? hold.piTok : 0; }
    if (chOn) {   /* which boxes every page is inside (outermost first, by the id of the page that names the box), so a search or a click on a page can open what hides it */
      var ci = G.chapterInfo, folded = G.chapters;
      Lr.chapters = { chapters: folded.filter(function (c) { return c.kind === 'chapter'; }).length, parts: folded.filter(function (c) { return c.kind === 'part'; }).length, hidden: 0, all: ci.list.length, of: {} };
      folded.forEach(function (ch) { Lr.chapters.hidden += ch.pages.length; });
      ci.list.forEach(function (ch) { if (!ch.folded) return; ch.pages.forEach(function (pi) { Lr.chapters.of[P.nodes[pi].id] = ci.of[pi]; }); });
      Lr.chapters.openOf = {};   /* pages shown now that sit inside a box the reader opened: the keys to fold it back */
      ci.list.forEach(function (ch) { if (!(o.openCh && o.openCh[ch.key])) return; ch.pages.forEach(function (pi) { if (ci.of[pi]) { var id = P.nodes[pi].id, a = Lr.chapters.openOf[id] || (Lr.chapters.openOf[id] = []); a.push(ch.key); } }); });
    }
    Lr.n = P.n; Lr.m = P.m; Lr.startId = P.start >= 0 ? P.nodes[P.start].id : null; Lr.autoStart = P.autoStart;
    Lr.flow = flow ? { exact: flow.exact, note: flow.note || '', mode: flow.mode, runs: flow.runs, outcome: flow.outcome, K: flow.K || 0, classes: flow.classes || null, story: !!flow.story } : (amounts ? { exact: true, mode: 'amounts', runs: 1, outcome: null, K: 0, classes: null, story: false } : null);
    Lr.amounts = !!amountMass || weightsFallback;
    if (weightsFallback) Lr.weightsFallback = true;
    Lr.ch = { size: sizeR ? Object.assign({ ch: o.sizeBy }, sizeR) : null, width: widthR ? Object.assign({ ch: o.widthBy }, widthR) : null, color: colR ? Object.assign({ ch: colCh, kind: 'num' }, colR) : (cmode.t === 'cat' ? { ch: colCh, kind: 'cat' } : null), ecolor: ecR ? Object.assign({ ch: o.edgeColorBy, kind: 'num' }, ecR) : (ecT && ecT.t === 'col' ? { ch: o.edgeColorBy, kind: 'cat' } : null), linkLabels: o.linkLabels || '' };
    Lr.groups = laneNames;
    if (view === 'shape') {
      Lr.segs.forEach(function (s) {
        s.fromId = P.nodes[s.from].id; s.toId = s.to >= 0 ? P.nodes[s.to].id : null;
        s.fromLabel = P.nodes[s.from].label; s.toLabel = s.to >= 0 ? P.nodes[s.to].label : '';
        s.pageIds = s.pages.map(function (pi) { return P.nodes[pi].id; });
      });
    }
    /* the drawing does not need the engine's working lists: free them so a big result stays small */
    var NOLIST = [];
    (Lr.edges || []).forEach(function (ed) { ed.srcs = NOLIST; if (ed.pts && !ed.pts.length) ed.pts = NOLIST; });
    (Lr.nodes || []).forEach(function (nd) { nd.pages = nd.pages.length === 1 ? [nd.pages[0]] : nd.pages; });
    Lr.ms = now() - t0;
    return Lr;
  }

  /** Scores every view for the Compare table. */
  function compare(graph, o) {
    var rows = [];
    ['flow', 'down', 'spine', 'lanes', 'sankey', 'arc', 'matrix', 'network'].forEach(function (v) {
      var oo = Object.assign({}, o, { view: v });
      try {
        var L = build(graph, oo);
        if (v === 'lanes' && !L.laneNames) { rows.push({ view: v, skipped: 'needs two or more groups' }); return; }
        var m = metrics(L, L.ms, L.cls, null, false);
        var tasks = {};
        Object.keys(TASKS).forEach(function (t) { tasks[t] = taskScore(m.scores, t); });
        rows.push({ view: v, scores: m.scores, notMeasured: m.notMeasured, raw: m.raw, tasks: tasks, ms: L.ms });
      } catch (err) { rows.push({ view: v, skipped: String(err && err.message || err) }); }
    });
    return rows;
  }

  return {
    MAP_W: MAP_W, MAP_H: MAP_H, VIEWS: VIEWS, TASKS: TASKS, prepare: prepare, importance: importance, flowExact: flowExact, flowSim: flowSim, absorb: absorb, endClasses: endClasses, spread: spread, seedsOf: seedsOf,
    lazyLinks: lazyLinks, impFull: impFull, makeLinks: makeLinks, layoutKey: layoutKey, separateGroups: separateGroups, mapGraph: mapGraph, layered: layered, arcLayout: arcLayout, matrixLayout: matrixLayout, shapeLayout: shapeLayout, networkLayout: networkLayout, closeTuning: CLOSE, ARRANGE_NAMES: ARRANGE_NAMES, arrangeAdvice: arrangeAdvice, forceSim: forceSim, stressWasm: STRESS_WASM, separate: separate, forceWasm: FORCE_WASM, stressTuning: STRESS, pieces: PIECES, pieceRun: pieceRun, pieceJob: pieceJob, buildPieces: buildPieces, forceExt: FORCE_EXT, force3dTuning: FORCE3, force2dTuning: FORCE2,
    communities: communities, metrics: metrics, taskScore: taskScore, build: build, compare: compare, bfs: bfs, mapCrossPairs: mapCrossPairs, mapPlaceLine: mapPlaceLine, autoStart: autoStart
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NFMEngine;
