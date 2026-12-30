// Turns the two MekStation manifests into the ordered bundle plan of the pack contract.
//
// Contract (pack format version 1):
//   gallery-<referenceId>.bin  one per gallery body, manifest order: <id>.board.glb then <id>.studio.glb per model
//   mounts-<baseId>.bin        one per distinct mountTrial.baseId, in order of first appearance
//   thumbnails.bin             every gallery <id>.webp (bodies, then models), then every mount <id>.webp
// A bundle is its member files joined end to end in this order. Nothing else.
// Format 3 adds one weapons bundle: <id>.board.glb then <id>.studio.glb per shape of the weapons
// manifest, in its order. Weapon shapes have no preview.

export const GALLERY_DIR = 'miniatures';
export const MOUNTS_DIR = 'miniature-mounts';
export const WEAPONS_DIR = 'miniature-weapons';

const SAFE_NAME = /^[a-z0-9][a-z0-9-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

function safe(name, what) {
  if (typeof name !== 'string' || !SAFE_NAME.test(name)) {
    throw new Error(`unsafe ${what}: ${JSON.stringify(name)} (expected lowercase letters, digits and hyphens)`);
  }
  return name;
}

function member(dir, model, kind, suffix) {
  const entry = model[kind];
  const path = `${dir}/${model.id}${suffix}`;
  if (!entry || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0) {
    throw new Error(`${path}: manifest ${kind}.bytes is missing or invalid`);
  }
  if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) {
    throw new Error(`${path}: manifest ${kind}.sha256 is missing or invalid`);
  }
  return { path, bytes: entry.bytes, sha256: entry.sha256 };
}

const meshes = (dir, model) => [member(dir, model, 'board', '.board.glb'), member(dir, model, 'studio', '.studio.glb')];

/** Lists every model with its folder, refusing duplicate or unsafe ids. */
export function listModels(gallery, mounts) {
  if (!gallery || !Array.isArray(gallery.bodies)) throw new Error('gallery manifest has no bodies array');
  if (!mounts || !Array.isArray(mounts.models)) throw new Error('mounts manifest has no models array');
  const seen = new Set();
  const out = [];
  const add = (dir, model) => {
    safe(model?.id, 'model id');
    if (seen.has(model.id)) throw new Error(`duplicate model id ${model.id}`);
    seen.add(model.id);
    out.push({ dir, model });
  };
  const refs = new Set();
  for (const body of gallery.bodies) {
    safe(body.referenceId, 'referenceId');
    if (refs.has(body.referenceId)) throw new Error(`duplicate referenceId ${body.referenceId}`);
    refs.add(body.referenceId);
    if (!Array.isArray(body.models) || body.models.length === 0) throw new Error(`body ${body.referenceId} has no models`);
    for (const model of body.models) add(GALLERY_DIR, model);
  }
  for (const model of mounts.models) add(MOUNTS_DIR, model);
  return out;
}

/** Lists every weapon shape, refusing duplicate or unsafe ids. */
export function listShapes(weapons) {
  if (!weapons || !Array.isArray(weapons.shapes) || !weapons.shapes.length) throw new Error('weapons manifest has no shapes');
  const seen = new Set();
  for (const shape of weapons.shapes) {
    safe(shape?.id, 'weapon shape id');
    if (seen.has(shape.id)) throw new Error(`duplicate weapon shape id ${shape.id}`);
    seen.add(shape.id);
  }
  return weapons.shapes;
}

export const FORMATS = [1, 2, 3];

/**
 * Asset name of a bundle. Release assets cannot live in folders, so the kind is a name prefix.
 * Format 1 (pack-1): gallery-<key>.bin, mounts-<key>.bin, thumbnails.bin (plain joined members).
 * Format 2: gallery.<key>.bin.br, mounts.<key>.bin.br, thumbnails.bin.br (Brotli of the joined members).
 * Format 3: the same names, and weapons.bin.br.
 */
export function bundleName(kind, key, format) {
  if (!FORMATS.includes(format)) throw new Error(`unknown pack format ${format}`);
  if (kind === 'thumbnails') return format === 1 ? 'thumbnails.bin' : 'thumbnails.bin.br';
  if (kind === 'weapons' && format === 3) return 'weapons.bin.br';
  if (kind !== 'gallery' && kind !== 'mounts') throw new Error(`unknown bundle kind ${kind}`);
  safe(key, `${kind} key`);
  return format === 1 ? `${kind}-${key}.bin` : `${kind}.${key}.bin.br`;
}

/**
 * Returns [{ kind, key, name, files: [{ path, bytes, sha256 }] }]: gallery bodies in manifest
 * order, mount bases by first appearance, the weapon shapes (format 3), then thumbnails. Member
 * order is the same in every format.
 */
export function planBundles(gallery, mounts, format = 2, weapons = undefined) {
  if ((format === 3) !== (weapons !== undefined)) throw new Error(`format ${format} ${format === 3 ? 'needs' : 'has no place for'} a weapons manifest`);
  const all = listModels(gallery, mounts);
  const bundles = [];
  for (const body of gallery.bodies) {
    bundles.push({
      kind: 'gallery',
      key: body.referenceId,
      name: bundleName('gallery', body.referenceId, format),
      files: body.models.flatMap((m) => meshes(GALLERY_DIR, m)),
    });
  }
  const bases = new Map();
  for (const model of mounts.models) {
    const baseId = model.mountTrial?.baseId;
    if (baseId === undefined) throw new Error(`mount model ${model.id} has no mountTrial.baseId`);
    safe(baseId, 'mountTrial.baseId');
    if (!bases.has(baseId)) bases.set(baseId, []);
    bases.get(baseId).push(...meshes(MOUNTS_DIR, model));
  }
  for (const [baseId, files] of bases) bundles.push({ kind: 'mounts', key: baseId, name: bundleName('mounts', baseId, format), files });
  if (weapons) {
    bundles.push({
      kind: 'weapons',
      key: null,
      name: bundleName('weapons', null, format),
      files: listShapes(weapons).flatMap((shape) => meshes(WEAPONS_DIR, shape)),
    });
  }
  bundles.push({
    kind: 'thumbnails',
    key: null,
    name: bundleName('thumbnails', null, format),
    files: all.map(({ dir, model }) => member(dir, model, 'thumbnail', '.webp')),
  });
  const names = new Set();
  for (const b of bundles) {
    if (names.has(b.name)) throw new Error(`duplicate bundle name ${b.name}`);
    names.add(b.name);
  }
  return bundles;
}
