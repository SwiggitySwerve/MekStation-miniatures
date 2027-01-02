import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { buildPack } from '../tools/build-pack.mjs';
import { makeFixture, sha } from './fixture.mjs';

test('buildPack writes bundles that are their members joined end to end, plus index, manifests and credits', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  const result = await buildPack({ src, sources: sourcesPath, out, tag: 'pack-1', format: 1 });

  const names = readdirSync(out).sort();
  assert.deepEqual(names, [
    'CREDITS.md',
    'gallery-alpha-a1.bin',
    'gallery-beta-b2.bin',
    'gallery-manifest.json',
    'index.json',
    'mounts-alpha-a1.bin',
    'mounts-beta-b2.bin',
    'mounts-manifest.json',
    'thumbnails.bin',
  ]);

  const indexText = readFileSync(join(out, 'index.json'), 'utf8');
  const index = JSON.parse(indexText);
  assert.equal(index.tag, 'pack-1');
  assert.equal(result.indexSha256, sha(Buffer.from(indexText)));
  assert.equal(result.indexBytes, Buffer.byteLength(indexText));

  for (const bundle of index.bundles) {
    const blob = readFileSync(join(out, bundle.name));
    const joined = Buffer.concat(bundle.files.map((f) => readFileSync(join(src, f.path))));
    assert.ok(blob.equals(joined), `${bundle.name} is not its members joined`);
    assert.equal(bundle.bytes, blob.length);
    assert.equal(bundle.sha256, sha(blob));
  }
  const members = index.bundles.flatMap((b) => b.files);
  assert.equal(members.length, 18);

  assert.ok(readFileSync(join(out, 'gallery-manifest.json')).equals(readFileSync(join(src, 'miniatures/manifest.json'))));
  assert.ok(readFileSync(join(out, 'mounts-manifest.json')).equals(readFileSync(join(src, 'miniature-mounts/manifest.json'))));
  assert.match(readFileSync(join(out, 'CREDITS.md'), 'utf8'), /trial-beta-one/);
});

test('buildPack refuses a file whose size disagrees with the manifest', async () => {
  const { root, src, sourcesPath } = makeFixture();
  writeFileSync(join(src, 'miniatures/alpha-a2.studio.glb'), Buffer.alloc(14));
  await assert.rejects(
    buildPack({ src, sources: sourcesPath, out: join(root, 'out'), tag: 'pack-1', format: 1 }),
    /miniatures\/alpha-a2\.studio\.glb.*bytes/,
  );
});

test('buildPack refuses a file whose SHA-256 disagrees with the manifest, and leaves no index behind', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const p = join(src, 'miniature-mounts/trial-beta-one.webp');
  const buf = readFileSync(p);
  buf[0] ^= 0xff;
  writeFileSync(p, buf);
  const out = join(root, 'out');
  await assert.rejects(
    buildPack({ src, sources: sourcesPath, out, tag: 'pack-1', format: 1 }),
    /miniature-mounts\/trial-beta-one\.webp.*sha256/,
  );
  assert.equal(existsSync(join(out, 'index.json')), false);
});

test('buildPack refuses a missing file and an unlisted extra file', async () => {
  const a = makeFixture();
  const { rmSync } = await import('node:fs');
  rmSync(join(a.src, 'miniatures/beta-b2.board.glb'));
  await assert.rejects(buildPack({ src: a.src, sources: a.sourcesPath, out: join(a.root, 'out'), tag: 'pack-1', format: 1 }), /beta-b2\.board\.glb/);

  const b = makeFixture();
  writeFileSync(join(b.src, 'miniatures/stray.glb'), 'x');
  await assert.rejects(buildPack({ src: b.src, sources: b.sourcesPath, out: join(b.root, 'out'), tag: 'pack-1', format: 1 }), /stray\.glb/);
});

test('buildPack refuses a non-empty output folder', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const out = join(root, 'out');
  await buildPack({ src, sources: sourcesPath, out, tag: 'pack-1', format: 1 });
  await assert.rejects(buildPack({ src, sources: sourcesPath, out, tag: 'pack-1', format: 1 }), /not empty/);
});

test('buildPack refuses sources.json that disagrees with the manifest credits', async () => {
  const { root, src, sourcesPath } = makeFixture();
  const rows = JSON.parse(readFileSync(sourcesPath, 'utf8'));
  rows[1].source.author = 'Someone Else';
  writeFileSync(sourcesPath, JSON.stringify(rows));
  await assert.rejects(buildPack({ src, sources: sourcesPath, out: join(root, 'out'), tag: 'pack-1', format: 1 }), /sources\.json/);
});

test('buildPack refuses an unsafe tag', async () => {
  const { root, src, sourcesPath } = makeFixture();
  await assert.rejects(buildPack({ src, sources: sourcesPath, out: join(root, 'out'), tag: 'pack 1/..' }), /tag/);
});

test('buildPack limits concurrent member reads even when thumbnails share one bundle', async (t) => {
  const { root, src, sourcesPath } = makeFixture();
  const { readFile } = fs;
  let open = 0, peak = 0;
  const spy = t.mock.method(fs, 'readFile', async (...args) => {
    peak = Math.max(peak, ++open);
    try {
      return await readFile(...args);
    } finally {
      open--;
    }
  });
  syncBuiltinESMExports();
  try {
    const result = await buildPack({ src, sources: sourcesPath, out: join(root, 'out'), tag: 'pack-11', concurrency: 1 });
    assert.equal(result.files, 22);
    assert.equal(peak, 1);
  } finally {
    spy.mock.restore();
    syncBuiltinESMExports();
  }
});
