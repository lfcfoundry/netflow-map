/* Make your own tour: what docs/testers/story.js reads from a table and counts for the words. Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';
const S = require('../docs/testers/story.js'), fs = require('fs'), assert = require('assert'), path = require('path');
const text = fs.readFileSync(path.join(__dirname, '../docs/testers/data/people-online.csv'), 'utf8'), t = S.read(text), r = S.write(t, {}), F = r.facts;
/* counted again here, straight from the file */
const rows = text.trim().split(/\r?\n/).slice(1).map(l => { const m = /^("[^"]*"|[^,]*),("[^"]*"|[^,]*),(\d+),(.*)$/.exec(l); return [m[1].replace(/"/g, ''), +m[3], +m[4]]; }), by = new Map();
rows.forEach(([n, y, v]) => by.set(n + y, v));
const every = [...new Set(rows.map(x => x[0]))], names = every.filter(n => F.years.every(y => by.has(n + y)));
assert.strictEqual(F.n, names.length);
assert.strictEqual(r.out + F.n, every.length);
F.years.forEach((y, k) => assert.strictEqual(F.counts[k], names.filter(n => by.get(n + y) >= r.choices.line).length, 'count of ' + y));
assert.strictEqual(F.years[1] - F.years[0], F.years[F.years.length - 1] - F.years[F.years.length - 2]);
/* the same numbers as one column per year give the same tour */
const ys = [...new Set(rows.map(x => x[1]))].sort(), head = 'Country,' + ys.map(y => 'People online ' + y + ' (%)').join(',');
const wide = head + '\n' + every.map(n => '"' + n + '",' + ys.map(y => (by.has(n + y) ? by.get(n + y) : '')).join(',')).join('\n'), q = S.write(S.read(wide), {});
assert.deepStrictEqual(q.facts.counts, F.counts);
assert.strictEqual(q.choices.a, r.choices.a);
assert.strictEqual(q.facts.what, F.what);
assert.ok(q.facts.thirds && !F.thirds);
/* money with commas, quotes, semicolons, and a missing number */
const line = i => '"A ""' + i + '""";"$' + (1200 + i * 300).toLocaleString('en-US') + '";$' + (900 + i * 700);
const m = S.write(S.read('Product;2021;2022\n' + Array.from({ length: 9 }, (_, i) => line(i)).join('\n') + '\nHalf;;$5'), { a: 'A "8"' });
assert.strictEqual(m.out, 1);
assert.deepStrictEqual(m.facts.a.map(m.facts.say), ['$3,600', '$6,500']);
assert.strictEqual(m.facts.A.name, 'A "8"');
/* what a person is told when a table can't make a tour */
[['a,b\n1,2', /not enough rows/], ['Name,Thing\nA,x\nB,y\nC,z', /No years/], ['Name,Year,V\nA,2000,1\nA,2000,2\nB,2000,1\nB,2001,3', /more than one number/], ['State,2000,2001\nA,1,2\nB,1,3\nC,2,3', /at least 8/]].forEach(([s, re]) => assert.throws(() => S.write(S.read(s), {}), re));
console.log('story: all passed');
