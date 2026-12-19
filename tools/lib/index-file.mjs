// Reads and writes index.json in the exact layout of the pack contract.

export const INDEX_VERSION = 1;

const SHA256 = /^[0-9a-f]{64}$/;
const BUNDLE_NAME = /^[a-z0-9][a-z0-9-]*\.bin$/;
const MEMBER_PATH = /^(miniatures|miniature-mounts)\/[a-z0-9][a-z0-9-]*(\.board\.glb|\.studio\.glb|\.webp)$/;
export const TAG = /^[a-z0-9][a-z0-9.-]*$/;

/** Key order version, tag, bundles; bundle name, bytes, sha256, files; file path, bytes, sha256. */
export function serializeIndex({ tag, bundles }) {
  const ordered = {
    version: INDEX_VERSION,
    tag,
    bundles: bundles.map((b) => ({
      name: b.name,
      bytes: b.bytes,
      sha256: b.sha256,
      files: b.files.map((f) => ({ path: f.path, bytes: f.bytes, sha256: f.sha256 })),
    })),
  };
  return JSON.stringify(ordered, null, 2) + '\n';
}

/** Throws unless the parsed index is structurally sound and safe to use for writing files. */
export function validateIndex(index) {
  if (!index || index.version !== INDEX_VERSION) throw new Error(`index.json: unsupported version ${index?.version}`);
  if (typeof index.tag !== 'string' || !TAG.test(index.tag)) throw new Error(`index.json: invalid tag ${JSON.stringify(index.tag)}`);
  if (!Array.isArray(index.bundles) || index.bundles.length === 0) throw new Error('index.json: no bundles');
  const names = new Set();
  const paths = new Set();
  for (const b of index.bundles) {
    if (typeof b.name !== 'string' || !BUNDLE_NAME.test(b.name)) throw new Error(`index.json: invalid bundle name ${JSON.stringify(b.name)}`);
    if (names.has(b.name)) throw new Error(`index.json: duplicate bundle ${b.name}`);
    names.add(b.name);
    if (!SHA256.test(b.sha256 ?? '')) throw new Error(`index.json: ${b.name} has an invalid sha256`);
    if (!Array.isArray(b.files) || b.files.length === 0) throw new Error(`index.json: ${b.name} has no files`);
    let total = 0;
    for (const f of b.files) {
      if (typeof f.path !== 'string' || !MEMBER_PATH.test(f.path)) throw new Error(`index.json: ${b.name} has an invalid member path ${JSON.stringify(f.path)}`);
      if (paths.has(f.path)) throw new Error(`index.json: duplicate member path ${f.path}`);
      paths.add(f.path);
      if (!Number.isSafeInteger(f.bytes) || f.bytes < 0) throw new Error(`index.json: ${f.path} has invalid bytes`);
      if (!SHA256.test(f.sha256 ?? '')) throw new Error(`index.json: ${f.path} has an invalid sha256`);
      total += f.bytes;
    }
    if (b.bytes !== total) throw new Error(`index.json: ${b.name} bytes ${b.bytes} differ from the sum of its members ${total}`);
  }
  return index;
}
