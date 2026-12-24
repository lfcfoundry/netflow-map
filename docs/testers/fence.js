/* Copyright (c) 2026 LFC Foundry. MIT License.
 * fence.js: opens an app page in a tester's frame with its own private storage, so a tester can never read, replace or delete what the
 * person saved. Every app on this web address shares one browser storage; testers must open app pages only through Fence.open.
 *   await Fence.open(frame, '../play/', { 'nfm-prefs': '{"theme":"light"}' });   // the third argument fills the private text storage first
 *   await Fence.clean();                                                        // deletes only the testers' own databases
 * The private storage says "never" to the app's one-time offer to tune itself, which would otherwise open a box over every run.
 * Inside the frame: localStorage is a plain object in memory, database and lock names get a prefix. If any of that cannot be set up,
 * the app is not started and open() rejects. */
var Fence = (function () {
  'use strict';
  var PRE = 'lfc-tester:', texts = {}, url = '';
  function setup(PRE, seed) {   /* runs first inside the frame, before any of the app's own scripts */
    try {
      var m = new Map(Object.entries(seed)), mem = { getItem: function (k) { k = String(k); return m.has(k) ? m.get(k) : null; }, setItem: function (k, v) { m.set(String(k), String(v)); }, removeItem: function (k) { m.delete(String(k)); }, clear: function () { m.clear(); }, key: function (i) { return Array.from(m.keys())[i] || null; }, get length() { return m.size; } };
      var real = window.indexedDB, db = real && { open: function (n, v) { return v === undefined ? real.open(PRE + n) : real.open(PRE + n, v); }, deleteDatabase: function (n) { return real.deleteDatabase(PRE + n); }, cmp: function (a, b) { return real.cmp(a, b); } };
      Object.defineProperty(window, 'localStorage', { value: mem, configurable: true }); Object.defineProperty(window, 'indexedDB', { value: db, configurable: true });
      if (navigator.locks) { var L = navigator.locks, ask = L.request; Object.defineProperty(L, 'request', { configurable: true, value: function (n) { var a = Array.from(arguments); a[0] = PRE + n; return ask.apply(L, a); } }); }
      if (window.localStorage !== mem || window.indexedDB !== db) throw new Error('storage could not be fenced');
      window.__fenced = true;
    } catch (e) { window.stop(); throw e; }
  }
  async function open(frame, page, seed) {
    var t = texts[page]; if (!t) { var r = await fetch(page, { cache: 'no-store' }); if (!r.ok) throw new Error('could not load ' + page); t = await r.text(); if (!/<head>/i.test(t)) throw new Error('not an app page: ' + page); texts[page] = t; }
    var s = '<script>(' + setup + ')(' + JSON.stringify(PRE) + ',' + JSON.stringify(Object.assign({ 'nfm-tune-ask': 'never' }, seed)).replace(/</g, '\\u003c') + ')<\/script>', i = t.search(/<head>/i) + 6, old = url;
    url = URL.createObjectURL(new Blob([t.slice(0, i), s, t.slice(i)], { type: 'text/html' }));
    await new Promise(function (ok, bad) { frame.onload = function () { if (frame.contentWindow.location.href !== 'about:blank') ok(); }; frame.onerror = bad; frame.src = url; });   /* a late load event of the blank page before it does not count */ if (old) URL.revokeObjectURL(old);
    if (!frame.contentWindow.__fenced) { frame.src = 'about:blank'; throw new Error('this browser cannot give the tester its own storage, so it did not start'); }
    return t;
  }
  async function clean() {
    try { if (indexedDB.databases) await Promise.all((await indexedDB.databases()).filter(function (d) { return d.name.indexOf(PRE) === 0; }).map(function (d) { return new Promise(function (ok) { var q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = ok; setTimeout(ok, 3000); }); })); } catch (e) { /* none to delete */ }
  }
  return { open: open, clean: clean };
})();
