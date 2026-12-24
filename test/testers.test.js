/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Every app on the web address shares one browser storage, so a hosted tester may open app pages only through docs/testers/fence.js and may never
 * write to, clear or delete the storage itself. (Before 2026-12-24 three testers replaced the person's saved map, and two deleted other apps' data.) */
'use strict';
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'docs', 'testers');
let bad = 0, n = 0; const say = (ok, t) => { n++; if (!ok) { bad++; console.log('FAIL ' + t); } };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(html|js)$/.test(e.name) ? [path.join(d, e.name)] : []);
for (const f of walk(dir)) {
  let s = fs.readFileSync(f, 'utf8'); const own = /<script src="(tour\.js)(\?[^"]*)?">/.exec(s); if (own) s += fs.readFileSync(path.join(path.dirname(f), own[1]), 'utf8');   /* a guided tour keeps its machinery in tour.js: both are read together */
  const name = path.relative(dir, f); if (name === 'fence.js' || /<title>Netflow Map<\/title>/.test(s)) continue;   /* the fence itself, and copies of the app opened through it */
  say(!/localStorage\s*\.\s*(setItem|removeItem|clear)|localStorage\s*\[|indexedDB\s*\.\s*(open|deleteDatabase)/.test(s), name + ' changes the shared browser storage itself: use fence.js');
  if (/<iframe/.test(s)) { say(/<script src="(\.\.\/)*fence\.js"><\/script>/.test(s) && /Fence\.open\(/.test(s), name + ' opens a page in a frame without fence.js'); say(!/\.src\s*=(?!\s*['"]about:blank['"])/.test(s) && !/<iframe[^>]*\ssrc=/.test(s), name + ' sets a frame address itself: use Fence.open'); }
}
say(n >= 9, 'only ' + n + ' checks ran: were testers moved?');
console.log(bad ? bad + ' failed' : 'all ' + n + ' tester storage checks passed'); process.exit(bad ? 1 : 0);
