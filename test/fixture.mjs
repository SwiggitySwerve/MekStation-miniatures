// Builds a tiny, made-up source folder shaped like MekStation's two packs.
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const BY = 'https://creativecommons.org/licenses/by/4.0/';
export const BY_NC_SA = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function fakeFile(label, size) {
  const buf = Buffer.alloc(size);
  for (let i = 0; i < size; i++) buf[i] = (label.charCodeAt(i % label.length) + i) & 0xff;
  return buf;
}

/** A made-up weapon shape: two meshes and no preview. */
function makeShape(dir, id, sizes) {
  const files = { board: fakeFile(`${id}.board`, sizes[0]), studio: fakeFile(`${id}.studio`, sizes[1]) };
  for (const level of ['board', 'studio']) writeFileSync(join(dir, `${id}.${level}.glb`), files[level]);
  const entry = (level) => ({ sha256: sha(files[level]), bytes: files[level].length, triangles: 10 });
  return { id, name: id, style: 'laser.s1', sourceHash: sha(Buffer.from(id)), board: entry('board'), studio: entry('studio') };
}

function makeModel(dir, id, source, sizes, extra = {}) {
  const files = {
    board: fakeFile(`${id}.board`, sizes[0]),
    studio: fakeFile(`${id}.studio`, sizes[1]),
    thumbnail: fakeFile(`${id}.webp`, sizes[2]),
  };
  writeFileSync(join(dir, `${id}.board.glb`), files.board);
  writeFileSync(join(dir, `${id}.studio.glb`), files.studio);
  writeFileSync(join(dir, `${id}.webp`), files.thumbnail);
  return {
    id,
    name: id.toUpperCase(),
    source,
    original: `${id}.stl`,
    sourceHash: sha(Buffer.from(id)),
    ...extra,
    board: { sha256: sha(files.board), bytes: sizes[0], triangles: 10 },
    studio: { sha256: sha(files.studio), bytes: sizes[1], triangles: 20 },
    thumbnail: { sha256: sha(files.thumbnail), bytes: sizes[2] },
  };
}

export const SOURCES = {
  'alpha-src': {
    title: 'Alpha *Mech* [R1]',
    author: 'Ann Maker',
    listing: 'https://example.test/alpha',
    license: BY,
    note: 'Matched by filename.',
  },
  'beta-src': {
    title: 'Beta Mech',
    author: 'Bo Sculptor',
    listing: 'https://example.test/beta',
    license: BY_NC_SA,
  },
};

/** Returns { root, src, sourcesPath } for a fresh fixture. */
export function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), 'mmpack-test-'));
  const src = join(root, 'public');
  const gdir = join(src, 'miniatures');
  const mdir = join(src, 'miniature-mounts');
  mkdirSync(gdir, { recursive: true });
  mkdirSync(mdir, { recursive: true });

  const gallery = {
    version: 1,
    changes: 'Test adaptation. Converted to binary glTF.',
    sources: SOURCES,
    bodies: [
      {
        referenceId: 'beta-b2',
        chassis: 'Beta',
        tonnage: 20,
        variantIds: ['beta-b2'],
        defaultModel: 'beta-b2',
        models: [makeModel(gdir, 'beta-b2', 'beta-src', [7, 11, 3])],
      },
      {
        referenceId: 'alpha-a1',
        chassis: 'Alpha',
        tonnage: 40,
        variantIds: ['alpha-a1', 'alpha-a2'],
        defaultModel: 'alpha-a1',
        models: [
          makeModel(gdir, 'alpha-a1', 'alpha-src', [5, 9, 4], { designId: 'alpha-a1' }),
          makeModel(gdir, 'alpha-a2', 'alpha-src', [6, 13, 2]),
        ],
      },
    ],
  };
  const trial = (baseId) => ({ stockId: `${baseId}-stock`, baseId, rosterHash: 'x' });
  const mounts = {
    version: 1,
    models: [
      makeModel(mdir, 'trial-alpha-one', 'alpha-src', [8, 10, 3], { mountTrial: trial('alpha-a1') }),
      makeModel(mdir, 'trial-beta-one', 'beta-src', [4, 12, 5], { mountTrial: trial('beta-b2') }),
      makeModel(mdir, 'trial-alpha-two', 'alpha-src', [9, 14, 2], { mountTrial: trial('alpha-a1') }),
    ],
  };
  const wdir = join(src, 'miniature-weapons');
  mkdirSync(wdir);
  const weapons = { version: 1, shapes: [makeShape(wdir, 'zap-long', [6, 8]), makeShape(wdir, 'boom-short', [3, 5])], bodies: [] };

  // Manifests are written with a distinctive layout so byte-for-byte copying is observable.
  writeFileSync(join(gdir, 'manifest.json'), JSON.stringify(gallery, null, '\t'));
  writeFileSync(join(mdir, 'manifest.json'), JSON.stringify(mounts) + '\r\n');

  writeFileSync(join(wdir, 'manifest.json'), JSON.stringify(weapons, null, 1));

  const sourcesPath = join(root, 'sources.json');
  const rows = [
    { referenceId: 'alpha-a1', source: { ...SOURCES['alpha-src'] }, models: [] },
    { referenceId: 'beta-b2', source: { ...SOURCES['beta-src'] }, models: [] },
  ];
  writeFileSync(sourcesPath, JSON.stringify(rows, null, 2));
  return { root, src, sourcesPath, gallery, mounts, weapons };
}

export { sha };
