/* Is a very big map (30,000 items) still there after the page is left, or the browser closed, 60 ms after an edit?
 *   node test/reopen.js chromium|firefox|webkit [page.html]      (same browser programs as test/browser.test.js; about 15 seconds)
 * Part of every release: version 2026.12.31.0350 passed the whole browser test and still could not reopen a big map in Chromium.
 * Chromium and Firefox are closed and started again with the same profile. WebKitGTK leaves the page and comes back: its driver keeps no profile,
 * and an edit made just before leaving is not kept there (a known limit), so only the map itself must come back. */
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const which = process.argv[2] || 'chromium', file = process.argv[3] || path.join(__dirname, '..', 'index.html'), home = process.env.HOME || '/root';
const z = (t) => new Promise((r) => setTimeout(r, t)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nfm-reopen-'));
async function start() {
  if (which === 'webkit') { const b = await require('../bench/webkit-driver.js').launch({ browser: 'webkitgtk' }); return { p: b.page, end: () => b.close() }; }
  if (which === 'firefox') {
    const b = await require(process.env.NFM_PUPPETEER || 'puppeteer-core').launch({ browser: 'firefox', executablePath: process.env.NFM_FIREFOX || home + '/browsers/firefox/firefox', headless: true, protocol: 'webDriverBiDi', userDataDir: dir });
    return { p: await b.newPage(), end: () => b.close() };
  }
  const c = await require(process.env.NFM_PLAYWRIGHT || 'playwright').chromium.launchPersistentContext(dir, { executablePath: process.env.NFM_CHROME, headless: true, args: ['--no-sandbox'] });
  return { p: c.pages()[0] || await c.newPage(), end: () => c.close() };
}
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(file)); }).listen(0, async () => {
  const url = 'http://localhost:' + server.address().port + '/', K = 30000; let bad = 0, b = null;
  const say = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + which + ': ' + m); if (!ok) bad++; };
  const seen = async (p, min) => { let v = null; for (let t = Date.now(); Date.now() - t < 15000; await z(200)) { v = await p.evaluate(() => window.NFM && NFM.state ? { n: NFM.state.graph.nodes.length, last: NFM.state.graph.nodes.some((n) => n.id === 'last') } : null).catch(() => null); if (v && v.n >= min) break; } return v; };
  try {
    b = await start(); await b.p.goto(url); await seen(b.p, 0);
    await b.p.evaluate((k) => { NFM.setGraph({ name: 'My map', nodes: Array.from({ length: k }, (_, i) => ({ id: 'n' + i, label: 'Item ' + i })), edges: Array.from({ length: k }, (_, i) => ({ source: 'n' + i, target: 'n' + (i * 7 + 1) % k, value: 1 })) }); }, K);
    await z(6000);
    for (const round of [1, 2]) {
      await b.p.evaluate((r) => { NFM.edit((g) => { g.nodes.push({ id: r === 1 ? 'last' : 'last2', label: 'last' }); }); }, round); await z(60);
      await b.p.goto('about:blank');
      if (which !== 'webkit') { await b.end(); b = await start(); }
      await b.p.goto(url); const v = await seen(b.p, K);
      say(v && v.n >= K && (which === 'webkit' || (v.last && v.n === K + round)), 'a map of 30,000 items is back after leaving 60 ms after an edit, time ' + round + ': ' + JSON.stringify(v));
      if (!v || v.n < K) break;
      await z(4500);
    }
  } catch (e) { say(false, String(e.stack || e).slice(0, 400)); }
  if (b) await b.end().catch(() => {});
  server.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
});
