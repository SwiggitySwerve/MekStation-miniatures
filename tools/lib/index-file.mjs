// Reads and writes index.json in the exact layout of each pack format.
//
// Format 1 (pack-1): { version, tag, bundles: [{ name, bytes, sha256, files }] }, plain bundles.
// Format 2 (pack-2 on): { version, tag, encoding: "br", thumbnails, gallery: [...], mounts: [...] }.
//   Each bundle is { [referenceId | baseId], name, bytes, sha256, rawBytes, files }. bytes and sha256
//   describe the downloaded .br asset; rawBytes is its decompressed length, the sum of member bytes.
// Format 3 (pack-7 on): format 2 with a last key, weapons, holding one bundle like thumbnails.
// Every file is { path, bytes, sha256 }. Objects carry exactly these keys; a new key is a new version.

import { bundleName, FORMATS, planBundles } from './plan.mjs';

const SHA256 = /^[0-9a-f]{64}$/;
const MEMBER_PATH = /^((miniatures|miniature-mounts)\/[a-z0-9][a-z0-9-]*(\.board\.glb|\.studio\.glb|\.webp)|miniature-weapons\/[a-z0-9][a-z0-9-]*\.(board|studio)\.glb)$/;
export const TAG = /^[a-z0-9][a-z0-9.-]*$/;
const KEY_FIELD = { gallery: 'referenceId', mounts: 'baseId', thumbnails: null, weapons: null };

const files = (list) => list.map((f) => ({ path: f.path, bytes: f.bytes, sha256: f.sha256 }));

function v2Bundle(b) {
  const keyField = KEY_FIELD[b.kind];
  return {
    ...(keyField ? { [keyField]: b.key } : {}),
    name: b.name,
    bytes: b.bytes,
    sha256: b.sha256,
    rawBytes: b.rawBytes,
    files: files(b.files),
  };
}

/**
 * Builds the index object from bundles in plan order, each carrying kind, key, name, bytes, sha256,
 * files and, from format 2 on, rawBytes.
 */
export function makeIndex({ version, tag, bundles }) {
  if (version === 1) {
    return { version, tag, bundles: bundles.map((b) => ({ name: b.name, bytes: b.bytes, sha256: b.sha256, files: files(b.files) })) };
  }
  const only = (kind) => {
    const found = bundles.filter((b) => b.kind === kind);
    if (found.length !== 1) throw new Error(`a pack needs exactly one ${kind} bundle`);
    return v2Bundle(found[0]);
  };
  return {
    version,
    tag,
    encoding: 'br',
    thumbnails: only('thumbnails'),
    gallery: bundles.filter((b) => b.kind === 'gallery').map(v2Bundle),
    mounts: bundles.filter((b) => b.kind === 'mounts').map(v2Bundle),
    ...(version === 3 ? { weapons: only('weapons') } : {}),
  };
}

/** Two-space indent, LF, trailing newline, keys in contract order. */
export function serializeIndex(index) {
  const version = index.version ?? 1;
  if (version === 1) {
    return JSON.stringify(makeIndex({ version: 1, tag: index.tag, bundles: index.bundles }), null, 2) + '\n';
  }
  return JSON.stringify(makeIndex({ version, tag: index.tag, bundles: bundlesOf(index) }), null, 2) + '\n';
}

/**
 * Every bundle as { kind, key, name, bytes, sha256, rawBytes?, files }, in download order:
 * format 1 in index order; later ones thumbnails first, then gallery, mounts and weapons.
 */
export function bundlesOf(index) {
  if (index.version === 1) {
    return index.bundles.map((b) => {
      const m = /^(gallery|mounts)-(.+)\.bin$/.exec(b.name);
      return { ...b, kind: m ? m[1] : 'thumbnails', key: m ? m[2] : null };
    });
  }
  const tag = (kind) => (b) => ({ ...b, kind, key: KEY_FIELD[kind] ? b[KEY_FIELD[kind]] : null });
  return [tag('thumbnails')(index.thumbnails), ...index.gallery.map(tag('gallery')), ...index.mounts.map(tag('mounts')), ...(index.version === 3 ? [tag('weapons')(index.weapons)] : [])];
}

function exactKeys(obj, keys, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`index.json: ${where} is not an object`);
  const have = Object.keys(obj).join(',');
  if (have !== keys.join(',')) throw new Error(`index.json: ${where} has keys ${have}, expected ${keys.join(',')}`);
}

function checkBundle(b, where, paths, names, version) {
  if (names.has(b.name)) throw new Error(`index.json: duplicate bundle ${b.name}`);
  names.add(b.name);
  let expected;
  try {
    expected = bundleName(b.kind, b.key, version);
  } catch (err) {
    throw new Error(`index.json: ${where}: ${err.message}`);
  }
  if (b.name !== expected) throw new Error(`index.json: ${where} has name ${JSON.stringify(b.name)}, expected ${expected}`);
  if (!Number.isSafeInteger(b.bytes) || b.bytes < 0) throw new Error(`index.json: ${b.name} has invalid bytes`);
  if (!SHA256.test(b.sha256 ?? '')) throw new Error(`index.json: ${b.name} has an invalid sha256`);
  if (!Array.isArray(b.files) || b.files.length === 0) throw new Error(`index.json: ${b.name} has no files`);
  let total = 0;
  for (const f of b.files) {
    exactKeys(f, ['path', 'bytes', 'sha256'], `a member of ${b.name}`);
    if (typeof f.path !== 'string' || !MEMBER_PATH.test(f.path)) throw new Error(`index.json: ${b.name} has an invalid member path ${JSON.stringify(f.path)}`);
    if (paths.has(f.path)) throw new Error(`index.json: duplicate member path ${f.path}`);
    paths.add(f.path);
    if (!Number.isSafeInteger(f.bytes) || f.bytes < 0) throw new Error(`index.json: ${f.path} has invalid bytes`);
    if (!SHA256.test(f.sha256 ?? '')) throw new Error(`index.json: ${f.path} has an invalid sha256`);
    total += f.bytes;
  }
  const rawField = version === 1 ? 'bytes' : 'rawBytes';
  if (b[rawField] !== total) throw new Error(`index.json: ${b.name} ${rawField} ${b[rawField]} differ from the sum of its members ${total}`);
}

/** Throws unless the parsed index is exactly a known format and safe to use for writing files. */
export function validateIndex(index) {
  if (!index || !FORMATS.includes(index.version)) throw new Error(`index.json: unsupported version ${index?.version}`);
  if (typeof index.tag !== 'string' || !TAG.test(index.tag)) throw new Error(`index.json: invalid tag ${JSON.stringify(index.tag)}`);
  const paths = new Set();
  const names = new Set();
  if (index.version === 1) {
    exactKeys(index, ['version', 'tag', 'bundles'], 'the index');
    if (!Array.isArray(index.bundles) || index.bundles.length === 0) throw new Error('index.json: no bundles');
    for (const b of index.bundles) exactKeys(b, ['name', 'bytes', 'sha256', 'files'], `bundle ${b?.name}`);
  } else {
    exactKeys(index, ['version', 'tag', 'encoding', 'thumbnails', 'gallery', 'mounts', ...(index.version === 3 ? ['weapons'] : [])], 'the index');
    if (index.encoding !== 'br') throw new Error(`index.json: unsupported encoding ${JSON.stringify(index.encoding)}`);
    if (!index.thumbnails) throw new Error('index.json: no thumbnails bundle');
    exactKeys(index.thumbnails, ['name', 'bytes', 'sha256', 'rawBytes', 'files'], 'thumbnails');
    if (index.version === 3) exactKeys(index.weapons, ['name', 'bytes', 'sha256', 'rawBytes', 'files'], 'weapons');
    for (const [kind, field] of [['gallery', 'referenceId'], ['mounts', 'baseId']]) {
      if (!Array.isArray(index[kind])) throw new Error(`index.json: ${kind} is not a list`);
      for (const b of index[kind]) exactKeys(b, [field, 'name', 'bytes', 'sha256', 'rawBytes', 'files'], `${kind} bundle ${b?.name}`);
    }
  }
  for (const b of bundlesOf(index)) checkBundle(b, `${b.kind} bundle ${b.name}`, paths, names, index.version);
  return index;
}

/** Names of the manifest copies a pack of this format carries beside its index. */
export const manifestNames = (version) => ['gallery', 'mounts', ...(version === 3 ? ['weapons'] : [])].map((kind) => `${kind}-manifest.json`);

/** Throws unless the index lists exactly the bundles, order and members the manifests describe. */
export function checkIndexMatchesManifests(index, gallery, mounts, weapons) {
  const plan = planBundles(gallery, mounts, index.version, weapons);
  // The plan ends with the thumbnails; from format 2 on the index starts with them.
  const ordered = index.version === 1 ? plan : [plan.at(-1), ...plan.slice(0, -1)];
  const shape = (b) => ({ kind: b.kind, key: b.key, name: b.name, files: b.files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })) });
  const want = ordered.map(shape);
  const have = bundlesOf(index).map(shape);
  if (JSON.stringify(want) !== JSON.stringify(have)) {
    const firstBad = want.findIndex((w, i) => JSON.stringify(w) !== JSON.stringify(have[i]));
    const where = firstBad === -1 ? `bundle count ${have.length} vs ${want.length}` : `bundle ${firstBad} (${have[firstBad]?.name ?? 'none'} vs ${want[firstBad]?.name ?? 'none'})`;
    throw new Error(`index.json does not match the manifest copies: first difference at ${where}`);
  }
}
