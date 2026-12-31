/* Copyright (c) 2026 LFC Foundry. MIT License. Dropping or choosing more files than the limit (5,000), with pretend folders. Run: node test/drop-limit.test.js */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
var src = fs.readFileSync(path.join(__dirname, '..', 'src/app/10-data.js'), 'utf8').split('function importMode')[0];
var page = vm.createContext({ Promise: Promise, setTimeout: setTimeout, busy: function () {}, NFMZip: {}, MAPFILE: { queue: [] } });
vm.runInContext(src + ';this.drop=filesFromDrop;this.choose=filesFromInput;this.notes=function(){var n=archiveNotes;archiveNotes=[];return n.join(" ")};this.skipped=function(){var n=skippedCount;skippedCount=0;return n}', page);
var read = 0, listed = 0, NOTE = 'Only the first 5,000 files were read.';
function real(name) { return { name: name, size: 1, type: 'text/plain', text: function () { read++; return Promise.resolve('x'); } }; }
function file(name) { return { isFile: true, name: name, file: function (ok) { setTimeout(function () { ok(real(name)); }, 0); } }; }
function gone(name) { return { isFile: true, name: name, file: function (ok, no) { setTimeout(no, 0); } }; }
function files(n) { return Array.from({ length: n }, function (_, i) { return file(i + '.md'); }); }
function folder(name, inside) { return { isDirectory: true, name: name, createReader: function () { var at = 0; return { readEntries: function (ok) { listed++; var b = inside.slice(at, at + 100); at += 100; setTimeout(function () { ok(b); }, 0); } }; } }; }
function drop(entries) { read = listed = 0; return page.drop({ files: [], items: entries.map(function (e) { return { webkitGetAsEntry: function () { return e; } }; }) }); }
async function check(what, entries, kept, note, skipped) {
  var got = await drop(entries);
  assert.strictEqual(got.length, kept, what); assert.strictEqual(read, kept, what + ': files read'); assert.strictEqual(page.notes(), note, what + ': note'); assert.strictEqual(page.skipped(), skipped || 0, what + ': skipped');
  console.log('ok   ' + what);
}
(async function () {
  await check('a small folder', [folder('a', files(250))], 250, '');
  await check('exactly the limit gives no note', [folder('a', files(5000))], 5000, '');
  await check('one folder over the limit', [folder('a', files(30000))], 5000, NOTE); assert.ok(listed < 60, 'the walk went on after the limit: ' + listed + ' batches');
  await check('twelve folders over the limit', Array.from({ length: 12 }, function (_, i) { return folder('d' + i, files(1000)); }), 5000, NOTE);
  await check('folders in a folder', [folder('t', Array.from({ length: 12 }, function (_, i) { return folder('d' + i, files(1000)); }))], 5000, NOTE);
  await check('loose files', files(6000), 5000, NOTE);
  await check('hidden files and folders take no place', [folder('a', [file('.x.md'), folder('.git', files(5000)), folder('node_modules', files(5000))].concat(files(5000)))], 5000, '');
  await check('a file that cannot be opened is counted as skipped', [folder('a', [gone('x.md'), file('y.md')])], 1, '', 1);
  read = 0; var got = await page.choose(Array.from({ length: 6000 }, function (_, i) { return real(i + '.md'); })); assert.strictEqual(got.length, 5000); assert.strictEqual(read, 5000); assert.strictEqual(page.notes(), NOTE); console.log('ok   chosen files over the limit');
  /* total size: the sizes are pretend, nothing big is made */
  var MB = 1000000, TOTAL = 'Files past a total of 300 MB in one go were not read.';
  function big(name) { return { name: name, size: 50 * MB, type: 'text/plain', text: function () { read++; return Promise.resolve('x'); } }; }
  read = 0; got = await page.choose(Array.from({ length: 10 }, function (_, i) { return big(i + '.csv'); }));
  assert.deepStrictEqual(Array.from(got, function (f) { return f.name; }), ['0.csv', '1.csv', '2.csv', '3.csv', '4.csv', '5.csv']); assert.strictEqual(read, 6, 'read past the total'); assert.strictEqual(page.notes(), TOTAL); console.log('ok   chosen files over the total size, in order');
  await check('a dropped folder over the total size', [folder('a', Array.from({ length: 10 }, function (_, i) { return { isFile: true, name: i + '.csv', file: function (ok) { ok(big(i + '.csv')); } }; }))], 6, TOTAL);
  await check('the next drop starts from zero', [folder('a', files(3))], 3, '');
  var open = 0, most = 0;
  got = await page.choose(Array.from({ length: 40 }, function (_, i) { return { name: i + '.csv', size: 1, type: 'text/plain', text: function () { most = Math.max(most, ++open); return new Promise(function (ok) { setTimeout(function () { open--; ok('x'); }, 2); }); } }; }));
  assert.strictEqual(got.length, 40); assert.strictEqual(most, 8, 'files open at once'); console.log('ok   no more than 8 files read at once');
  console.log('\ndrop-limit: all 13 checks passed');
})().catch(function (e) { console.log('FAIL ' + (e && e.message)); process.exit(1); });
