import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';

import { buildPack } from '../tools/build-pack.mjs';
import { verifyPack } from '../tools/verify-pack.mjs';
import { bundleName, planBundles } from '../tools/lib/plan.mjs';
import { bundlesOf, serializeIndex, validateIndex } from '../tools/lib/index-file.mjs';
import { makeFixture, sha } from './fixture.mjs';

const H = (c) => c.repeat(64);

function tinyV2() {
  const file = (path, bytes, c) => ({ path, bytes, sha256: H(c) });
  return {
    version: 2,
    tag: 'pack-2',
    encoding: 'br',
    thumbnails: { name: 'thumbnails.bin.br', bytes: 4, sha256: H('a'), rawBytes: 3, files: [file('miniatures/x.webp', 3, 'b')] },
    gallery: [
      {
        referenceId: 'x',
        name: 'gallery.x.bin.br',
        bytes: 5,
        sha256: H('c'),
        rawBytes: 7,
        files: [file('miniatures/x.board.glb', 2, 'd'), file('miniatures/x.studio.glb', 5, 'e')],
      },
    ],
    mounts: [],
  };
}

test('planBundles tags each bundle with its kind and key, and bundleName names it per format', () => {
  const { gallery, mounts } = makeFixture();
  const plan = planBundles(gallery, mounts);
  assert.deepEqual(
    plan.map((b) => [b.kind, b.key]),
    [['gallery', 'beta-b2'], ['gallery', 'alpha-a1'], ['mounts', 'alpha-a1'], ['mounts', 'beta-b2'], ['thumbnails', null]],
  );
  assert.equal(bundleName('gallery', 'beta-b2', 2), 'gallery.beta-b2.bin.br');
  assert.equal(bundleName('mounts', 'alpha-a1', 2), 'mounts.alpha-a1.bin.br');
  assert.equal(bundleName('thumbnails', null, 2), 'thumbnails.bin.br');
  assert.equal(bundleName('gallery', 'beta-b2', 1), 'gallery-beta-b2.bin');
  assert.equal(bundleName('thumbnails', null, 1), 'thumbnails.bin');
});

test('serializeIndex writes the v2 layout: grouped by kind, thumbnails first, fixed key order', () => {
  const text = serializeIndex(tinyV2());
  const keys = (o) => Object.keys(o).join(',');
  const parsed = JSON.parse(text);
  assert.equal(keys(parsed), 'version,tag,encoding,thumbnails,gallery,mounts');
  assert.equal(keys(parsed.thumbnails), 'name,bytes,sha256,rawBytes,files');
  assert.equal(keys(parsed.gallery[0]), 'referenceId,name,bytes,sha256,rawBytes,files');
  assert.equal(keys(parsed.gallery[0].files[0]), 'path,bytes,sha256');
  assert.ok(text.startsWith('{\n  "version": 2,\n  "tag": "pack-2",\n  "encoding": "br",\n  "thumbnails": {\n'));
  assert.ok(text.endsWith('\n}\n') && !text.includes('\r'));
  assert.equal(JSON.stringify(validateIndex(parsed)), JSON.stringify(parsed));
});

test('validateIndex v2 rejects a wrong rawBytes, an unknown encoding and a name that does not match its key', () => {
  assert.doesNotThrow(() => validateIndex(tinyV2()));
  const raw = tinyV2();
  raw.gallery[0].rawBytes = 8;
  assert.throws(() => validateIndex(raw), /rawBytes/);
  const enc = tinyV2();
  enc.encoding = 'zstd';
  assert.throws(() => validateIndex(enc), /encoding/);
  const name = tinyV2();
  name.gallery[0].name = 'gallery.y.bin.br';
  assert.throws(() => validateIndex(name), /name/);
  const extra = tinyV2();
  extra.gallery[0].brotliQuality = 9;
  assert.throws(() => validateIndex(extra), /keys/);
  const extraTop = tinyV2();
  extraTop.node = 'v22';
  assert.throws(() => validateIndex(extraTop), /keys/);
  const noThumbs = tinyV2();
  delete noThumbs.thumbnails;
  assert.throws(() => validateIndex(noThumbs), /thumbnails/);
});

test('bundlesOf lists v2 bundles thumbnails first, then gallery, then mounts', () => {
  const idx = tinyV2();
  assert.deepEqual(bundlesOf(idx).map((b) => [b.kind, b.key, b.name]), [
    ['thumbnails', null, 'thumbnails.bin.br'],
    ['gallery', 'x', 'gallery.x.bin.br'],
  ]);
});

test('buildPack format 2 writes Brotli bundles that decompress to their members joined end to end', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  const r = await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  assert.deepEqual(readdirSync(out).sort(), [
    'CREDITS.md',
    'gallery-manifest.json',
    'gallery.alpha-a1.bin.br',
    'gallery.beta-b2.bin.br',
    'index.json',
    'mounts-manifest.json',
    'mounts.alpha-a1.bin.br',
    'mounts.beta-b2.bin.br',
    'thumbnails.bin.br',
  ]);
  const text = readFileSync(join(out, 'index.json'), 'utf8');
  const index = JSON.parse(text);
  assert.equal(index.version, 2);
  assert.equal(r.indexSha256, sha(Buffer.from(text)));
  assert.deepEqual(index.gallery.map((g) => g.referenceId), ['beta-b2', 'alpha-a1']);
  assert.deepEqual(index.mounts.map((m) => m.baseId), ['alpha-a1', 'beta-b2']);
  for (const b of bundlesOf(index)) {
    const asset = readFileSync(join(out, b.name));
    assert.equal(b.bytes, asset.length);
    assert.equal(b.sha256, sha(asset));
    const raw = zlib.brotliDecompressSync(asset);
    const joined = Buffer.concat(b.files.map((f) => readFileSync(join(src, f.path))));
    assert.ok(raw.equals(joined), `${b.name} does not decompress to its members`);
    assert.equal(b.rawBytes, raw.length);
  }
});

test('verifyPack checks a v2 pack locally, extracts it and compares it with the source', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  const r = await verifyPack({ location: out, compare: src, extract: join(root, 'cut'), log: () => {} });
  assert.deepEqual([r.bundles, r.files, r.compared], [5, 18, 18]);
  assert.ok(readFileSync(join(root, 'cut/miniature-mounts/trial-beta-one.webp')).equals(readFileSync(join(src, 'miniature-mounts/trial-beta-one.webp'))));
});

test('verifyPack names a corrupted v2 asset', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  const p = join(out, 'gallery.alpha-a1.bin.br');
  const buf = readFileSync(p);
  buf[buf.length - 2] ^= 0xff;
  writeFileSync(p, buf);
  await assert.rejects(verifyPack({ location: out, log: () => {} }), /gallery\.alpha-a1\.bin\.br.*sha256/);
});

test('verifyPack stops decompressing at rawBytes even when the asset hash matches the index', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  // A well-hashed asset that expands far beyond what the index promises.
  const bomb = zlib.brotliCompressSync(Buffer.alloc(5_000_000));
  writeFileSync(join(out, 'thumbnails.bin.br'), bomb);
  index.thumbnails.bytes = bomb.length;
  index.thumbnails.sha256 = sha(bomb);
  writeFileSync(join(out, 'index.json'), serializeIndex(index));
  await assert.rejects(verifyPack({ location: out, log: () => {} }), /thumbnails\.bin\.br: does not decompress within rawBytes/);
  assert.equal(existsSync(join(out, 'cut')), false);
});

test('verifyPack downloads a v2 pack from a base URL', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  const server = createServer((req, res) => {
    const m = /^\/releases\/download\/pack-2\/([^/]+)$/.exec(req.url);
    const file = m && join(out, m[1]);
    if (!file || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}/releases/download/pack-2`;
    const r = await verifyPack({ location: base, compare: src, retryDelayMs: 1, log: () => {} });
    assert.deepEqual([r.bundles, r.compared], [5, 18]);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('buildPack format 1 still writes the pack-1 layout', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-1', format: 1 });
  assert.equal(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')).version, 1);
  assert.ok(existsSync(join(out, 'gallery-beta-b2.bin')));
});

test('verifyPack refuses a v2 asset that decompresses to fewer bytes than rawBytes', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-2', format: 2 });
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  const short = zlib.brotliCompressSync(Buffer.alloc(3));
  writeFileSync(join(out, 'mounts.beta-b2.bin.br'), short);
  index.mounts[1].bytes = short.length;
  index.mounts[1].sha256 = sha(short);
  writeFileSync(join(out, 'index.json'), serializeIndex(index));
  await assert.rejects(verifyPack({ location: out, log: () => {} }), /mounts\.beta-b2\.bin\.br: decompresses to 3 bytes, index says rawBytes 16/);
});
