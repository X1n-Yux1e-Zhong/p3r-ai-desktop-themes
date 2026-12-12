import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { readAsar, sha } from '../lib/asar.mjs';
import { root } from './_helpers.mjs';

const out = path.join(root, 'out');
const required = ['app.asar', 'claude.exe', 'ion-dist.asar', 'SHA256.txt', 'BUILD.txt'];
const missing = required.filter((name) => !fs.existsSync(path.join(out, name)));

function count(haystack, needle) {
  let hits = 0;
  let at = haystack.indexOf(needle);
  while (at >= 0) { hits += 1; at = haystack.indexOf(needle, at + 1); }
  return hits;
}

function countBuffer(buf, text) {
  const needle = Buffer.from(text, 'ascii');
  let hits = 0;
  let at = buf.indexOf(needle);
  while (at >= 0) { hits += 1; at = buf.indexOf(needle, at + 1); }
  return hits;
}

test('out/ hashes, ASAR integrity, hook and ion markers agree', { skip: missing.length ? `run node patch.mjs first (missing ${missing.join(', ')})` : false }, () => {
  const sums = new Map();
  for (const line of fs.readFileSync(path.join(out, 'SHA256.txt'), 'utf8').trim().split(/\r?\n/)) {
    const m = line.match(/^([0-9a-f]{64}) \*(.+)$/);
    assert.ok(m, `bad checksum line: ${line}`);
    sums.set(m[2], m[1]);
  }
  for (const name of ['app.asar', 'claude.exe', 'ion-dist.asar']) {
    assert.equal(sha(fs.readFileSync(path.join(out, name))), sums.get(name), `${name} SHA256`);
  }

  const app = readAsar(fs.readFileSync(path.join(out, 'app.asar')));
  const build = app.header.files['.vite'].files.build.files;
  const chunkNames = Object.keys(build).filter((name) => {
    const entry = build[name];
    if (entry.files || entry.unpacked) return false;
    return app.read(`.vite/build/${name}`).includes('.session.defaultSession.webRequest.onHeadersReceived(');
  });
  assert.equal(chunkNames.length, 1, 'exactly one official registration chunk');
  const chunk = app.read(`.vite/build/${chunkNames[0]}`).toString('utf8');
  assert.equal(count(chunk, '__p3rMainInstall('), 2, 'call + definition');
  assert.equal(count(chunk, 'function __p3rMainInstall('), 1, 'one definition');
  assert.equal(count(chunk, '.session.defaultSession.webRequest.onHeadersReceived('), 1, 'one registration');
  const at = chunk.indexOf('.session.defaultSession.webRequest.onHeadersReceived(');
  assert.match(chunk.slice(Math.max(0, at - 48), at), /__p3rMainInstall\(([A-Za-z_$][\w$]*)\),\1$/);
  assert.doesNotThrow(() => new vm.Script(chunk), 'patched chunk still parses');
  assert.match(chunk, /insertCSS\(css, \{ cssOrigin: 'author' \}\)/);

  const ion = readAsar(fs.readFileSync(path.join(out, 'ion-dist.asar')));
  const exe = fs.readFileSync(path.join(out, 'claude.exe'));
  assert.equal(countBuffer(exe, app.headerHash), 1, 'new app header hash in exe');
  assert.equal(countBuffer(exe, ion.headerHash), 1, 'new ion header hash in exe');

  for (const name of ['app.asar', 'ion-dist.asar']) {
    const base = readAsar(fs.readFileSync(path.join(root, 'backup-current', name)));
    const finalHash = name === 'app.asar' ? app.headerHash : ion.headerHash;
    assert.equal(countBuffer(exe, base.headerHash), finalHash === base.headerHash ? 1 : 0);
  }

  const html = ion.read('index.html').toString('utf8');
  assert.doesNotMatch(html, /p3r-inject|p3r\.(?:css|js)/i);
  assert.equal(ion.node('p3r.css'), undefined);
  assert.equal(ion.node('p3r.js'), undefined);

  const buildInfo = fs.readFileSync(path.join(out, 'BUILD.txt'), 'utf8');
  assert.match(buildInfo, /^mode=theme$/m);
  assert.ok(buildInfo.includes(chunkNames[0]));
});
