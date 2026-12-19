import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { buildPack } from '../tools/build-pack.mjs';
import { verifyPack } from '../tools/verify-pack.mjs';
import { makeFixture } from './fixture.mjs';

async function builtFixture() {
  const f = makeFixture();
  const out = join(f.root, 'out');
  await buildPack({ src: f.src, sources: f.sourcesPath, out, tag: 'pack-1', format: 1 });
  return { ...f, out };
}

/** Serves `dir` like GitHub: /releases/download/<tag>/<name> redirects to /blob/<name>. */
async function serve(dir, { failFirst = new Set() } = {}) {
  const seen = new Map();
  const server = createServer((req, res) => {
    const m = /^\/releases\/download\/pack-1\/([^/]+)$/.exec(req.url);
    if (m) {
      const n = (seen.get(m[1]) ?? 0) + 1;
      seen.set(m[1], n);
      if (failFirst.has(m[1]) && n === 1) {
        res.writeHead(502).end('bad gateway');
        return;
      }
      res.writeHead(302, { location: `/blob/${m[1]}` }).end();
      return;
    }
    const b = /^\/blob\/([^/]+)$/.exec(req.url);
    const file = b && join(dir, b[1]);
    if (!file || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}/releases/download/pack-1`, close: () => new Promise((r) => server.close(r)), seen };
}

test('verifyPack passes a good local pack and counts bundles and files', async () => {
  const { out } = await builtFixture();
  const r = await verifyPack({ location: out, log: () => {} });
  assert.equal(r.bundles, 5);
  assert.equal(r.files, 18);
});

test('verifyPack --extract and --compare reproduce the source files byte for byte', async () => {
  const { out, src, root } = await builtFixture();
  const extract = join(root, 'cut');
  const r = await verifyPack({ location: out, extract, compare: src, log: () => {} });
  assert.equal(r.compared, 18);
  assert.ok(readFileSync(join(extract, 'miniatures/alpha-a2.studio.glb')).equals(readFileSync(join(src, 'miniatures/alpha-a2.studio.glb'))));
});

test('verifyPack --compare reports a source file that differs and an extra file the pack lacks', async () => {
  const { out, src } = await builtFixture();
  const p = join(src, 'miniatures/beta-b2.studio.glb');
  const buf = readFileSync(p);
  buf[3] ^= 1;
  writeFileSync(p, buf);
  writeFileSync(join(src, 'miniature-mounts/extra.webp'), 'x');
  await assert.rejects(verifyPack({ location: out, compare: src, log: () => {} }), (err) => {
    assert.match(err.message, /miniatures\/beta-b2\.studio\.glb/);
    assert.match(err.message, /miniature-mounts\/extra\.webp/);
    return true;
  });
});

test('verifyPack names a corrupted bundle and the member inside it', async () => {
  const { out } = await builtFixture();
  const p = join(out, 'gallery-alpha-a1.bin');
  const buf = readFileSync(p);
  buf[6] ^= 0xff; // inside alpha-a1.studio.glb (board is 5 bytes)
  writeFileSync(p, buf);
  await assert.rejects(verifyPack({ location: out, log: () => {} }), (err) => {
    assert.match(err.message, /gallery-alpha-a1\.bin.*sha256/);
    assert.match(err.message, /miniatures\/alpha-a1\.studio\.glb/);
    return true;
  });
});

test('verifyPack refuses a truncated bundle', async () => {
  const { out } = await builtFixture();
  const p = join(out, 'thumbnails.bin');
  writeFileSync(p, readFileSync(p).subarray(0, 10));
  await assert.rejects(verifyPack({ location: out, log: () => {} }), /thumbnails\.bin.*bytes/);
});

test('verifyPack refuses an index that disagrees with the manifest copies', async () => {
  const { out } = await builtFixture();
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  index.bundles.reverse();
  writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  await assert.rejects(verifyPack({ location: out, log: () => {} }), /manifest/);
});

test('verifyPack refuses an index whose SHA-256 differs from an expected pin', async () => {
  const { out } = await builtFixture();
  await assert.rejects(verifyPack({ location: out, expectIndexSha256: '0'.repeat(64), log: () => {} }), /index\.json.*sha256/);
});

test('verifyPack downloads from a base URL, follows redirects and retries a transient failure', async () => {
  const { out, src } = await builtFixture();
  const srv = await serve(out, { failFirst: new Set(['mounts-beta-b2.bin']) });
  try {
    const r = await verifyPack({ location: srv.base, compare: src, retryDelayMs: 1, log: () => {} });
    assert.equal(r.bundles, 5);
    assert.equal(r.compared, 18);
    assert.equal(srv.seen.get('mounts-beta-b2.bin'), 2);
  } finally {
    await srv.close();
  }
});

test('verifyPack reports a missing remote bundle', async () => {
  const { out } = await builtFixture();
  const { rmSync } = await import('node:fs');
  rmSync(join(out, 'mounts-alpha-a1.bin'));
  const srv = await serve(out);
  try {
    await assert.rejects(verifyPack({ location: srv.base, retryDelayMs: 1, log: () => {} }), /mounts-alpha-a1\.bin.*404/);
  } finally {
    await srv.close();
  }
});
