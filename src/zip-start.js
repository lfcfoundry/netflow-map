/*!
 * Netflow Map: starts the zip reader (vendor/zip-open.js, the JS-modules zip-open module) the first time the page is quiet or a zip is opened.
 * Copyright (c) 2026 LFC Foundry. MIT License.
 * The module's text sits in the page packed (deflate, then base64), so reading the page does not run it. Running it at the first quiet moment
 * (never in the first screen's way) means the first zip open still finds it warmed up: the 130 KB the page did not run at load cost
 * Chromium 156 about 8 ms of start-up when it ran with the rest. NFMZip.ready() gives a promise for the module; NFMZip.get() is the module or null.
 */
var NFMZip = (function () {
  'use strict';
  var pending = null;
  function b64(s) { if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(s); var r = atob(s), u = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; }
  function ready() {
    if (typeof ZipOpen !== 'undefined') return Promise.resolve(ZipOpen);
    if (pending) return pending;
    pending = Promise.resolve().then(function () {
      var el = document.getElementById('nfm-zip-src');
      return new Response(new Blob([b64(el.textContent.trim())]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }).then(function (src) {
      var sc = document.createElement('script'); sc.textContent = src; document.head.appendChild(sc); sc.remove();
      return ZipOpen;
    });
    pending.catch(function () { pending = null; });
    return pending;
  }
  function soon() { var go = function () { ready().catch(function () { /* started again when a zip is opened */ }); }; if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500); }
  if (typeof document !== 'undefined' && typeof window !== 'undefined') { if (document.readyState === 'complete') soon(); else window.addEventListener('load', function () { setTimeout(soon, 300); }); }
  return { ready: ready, get: function () { return typeof ZipOpen !== 'undefined' ? ZipOpen : null; } };
})();
