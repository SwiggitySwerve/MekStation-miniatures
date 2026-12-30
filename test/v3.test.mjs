// Format 3: format 2 and one bundle of weapon shapes.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';

import { buildPack } from '../tools/build-pack.mjs';
import { verifyPack } from '../tools/verify-pack.mjs';
import { bundleName, planBundles } from '../tools/lib/plan.mjs';
import { serializeIndex, validateIndex } from '../tools/lib/index-file.mjs';
import { makeFixture, sha } from './fixture.mjs';

const quiet = () => {};

async function built(options = {}) {
  const f = makeFixture();
  const out = join(f.root, 'out');
  const result = await buildPack({ src: f.src, sources: f.sourcesPath, out, tag: 'pack-7', ...options });
  return { ...f, out, result, index: JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')) };
}

test('the weapons follow the mounts in the plan, and only format 3 has a place for them', () => {
  const { gallery, mounts, weapons } = makeFixture();
  const plan = planBundles(gallery, mounts, 3, weapons);
  assert.deepEqual(plan.map((b) => b.kind), ['gallery', 'gallery', 'mounts', 'mounts', 'weapons', 'thumbnails']);
  assert.deepEqual(plan[4].files.map((f) => f.path), [
    'miniature-weapons/zap-long.board.glb',
    'miniature-weapons/zap-long.studio.glb',
    'miniature-weapons/boom-short.board.glb',
    'miniature-weapons/boom-short.studio.glb',
  ]);
  assert.equal(plan[4].name, 'weapons.bin.br');
  assert.throws(() => planBundles(gallery, mounts, 3), /needs a weapons manifest/);
  assert.throws(() => planBundles(gallery, mounts, 2, weapons), /no place for a weapons manifest/);
  assert.throws(() => bundleName('weapons', null, 2), /unknown bundle kind/);
});

test('a weapon shape id is safe and unique', () => {
  const { gallery, mounts, weapons } = makeFixture();
  const [first] = weapons.shapes;
  assert.throws(() => planBundles(gallery, mounts, 3, { shapes: [{ ...first, id: '../x' }] }), /unsafe weapon shape id/);
  assert.throws(() => planBundles(gallery, mounts, 3, { shapes: [first, first] }), /duplicate weapon shape id/);
  assert.throws(() => planBundles(gallery, mounts, 3, { shapes: [] }), /no shapes/);
});

test('buildPack writes format 3 by default, with the weapons, their manifest copy and their credit', async () => {
  const { src, out, index, result } = await built();
  assert.equal(result.format, 3);
  assert.equal(Object.keys(index).join(','), 'version,tag,encoding,thumbnails,gallery,mounts,weapons');
  assert.equal(JSON.stringify(validateIndex(index), null, 2) + '\n', readFileSync(join(out, 'index.json'), 'utf8'));
  const raw = zlib.brotliDecompressSync(readFileSync(join(out, 'weapons.bin.br')));
  assert.ok(raw.equals(Buffer.concat(index.weapons.files.map((f) => readFileSync(join(src, f.path))))));
  assert.ok(readFileSync(join(out, 'weapons-manifest.json')).equals(readFileSync(join(src, 'miniature-weapons/manifest.json'))));
  assert.match(readFileSync(join(out, 'CREDITS.md'), 'utf8'), /\n## Weapons made by MekStation\n\n1 source, 2 weapon shapes.*\n\n### .*\n\n- Author: MekStation\n[^]*CC BY-NC-SA 4\.0[^]*\n- Models: `zap-long`, `boom-short`\n/);
});

test('buildPack refuses a weapon file that differs from its manifest or that none names', async () => {
  const f = makeFixture();
  const build = () => buildPack({ src: f.src, sources: f.sourcesPath, out: join(f.root, 'out'), tag: 'pack-7' });
  const stray = join(f.src, 'miniature-weapons/stray.board.glb');
  writeFileSync(stray, 'x');
  await assert.rejects(build(), /unlisted miniature-weapons\/stray\.board\.glb/);
  rmSync(stray);
  writeFileSync(join(f.src, 'miniature-weapons/zap-long.board.glb'), 'wrong!');
  await assert.rejects(build(), /miniature-weapons\/zap-long\.board\.glb: sha256/);
});

test('verifyPack compares and extracts the weapons, and names a damaged or missing one', async () => {
  const { root, src, out } = await built();
  const r = await verifyPack({ location: out, compare: src, extract: join(root, 'cut'), log: quiet });
  assert.deepEqual([r.format, r.bundles, r.files, r.compared], [3, 6, 22, 22]);
  assert.deepEqual(readdirSync(join(root, 'cut/miniature-weapons')).sort(), readdirSync(join(src, 'miniature-weapons')).sort());
  writeFileSync(join(src, 'miniature-weapons/extra.board.glb'), 'x');
  await assert.rejects(verifyPack({ location: out, compare: src, log: quiet }), /miniature-weapons\/extra\.board\.glb: present in/);
  const p = join(out, 'weapons.bin.br');
  const bytes = readFileSync(p);
  bytes[bytes.length - 2] ^= 0xff;
  writeFileSync(p, bytes);
  await assert.rejects(verifyPack({ location: out, log: quiet }), /weapons\.bin\.br: sha256/);
});

test('an index without its weapons, with a preview among them, or with weapons in format 2 is refused', async () => {
  const { index } = await built();
  const { weapons, ...without } = index;
  assert.throws(() => validateIndex(without), /keys/);
  assert.throws(() => validateIndex({ ...index, version: 2 }), /keys/);
  assert.doesNotThrow(() => validateIndex({ ...without, version: 2 }));
  const [first, ...rest] = weapons.files;
  const preview = { ...first, path: 'miniature-weapons/zap-long.webp' };
  assert.throws(() => validateIndex({ ...index, weapons: { ...weapons, files: [preview, ...rest] } }), /invalid member path/);
});

test('--reuse keeps the published bytes of a bundle with the same members, and only of that', async () => {
  const f = makeFixture();
  const old = join(f.root, 'old');
  const common = { src: f.src, sources: f.sourcesPath };
  await buildPack({ ...common, out: old, tag: 'pack-6', format: 2 });
  // The published bundle was compressed by another program: other bytes, same members.
  const index = JSON.parse(readFileSync(join(old, 'index.json'), 'utf8'));
  const raw = zlib.brotliDecompressSync(readFileSync(join(old, 'gallery.alpha-a1.bin.br')));
  const other = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 0, [zlib.constants.BROTLI_PARAM_LGWIN]: 10 } });
  writeFileSync(join(old, 'gallery.alpha-a1.bin.br'), other);
  Object.assign(index.gallery[1], { bytes: other.length, sha256: sha(other) });
  // This one had another member list, so its bytes must not be kept.
  index.gallery[0].files[0].sha256 = 'a'.repeat(64);
  writeFileSync(join(old, 'index.json'), serializeIndex(index));

  const out = join(f.root, 'out');
  const r = await buildPack({ ...common, out, tag: 'pack-7', reuse: old });
  assert.equal(r.reused, 4);
  assert.ok(readFileSync(join(out, 'gallery.alpha-a1.bin.br')).equals(other));
  await verifyPack({ location: out, compare: f.src, log: quiet });

  writeFileSync(join(old, 'gallery.alpha-a1.bin.br'), raw);
  await assert.rejects(buildPack({ ...common, out: join(f.root, 'again'), tag: 'pack-7', reuse: old }), /gallery\.alpha-a1\.bin\.br: the copy in .* is not the published asset/);
});
