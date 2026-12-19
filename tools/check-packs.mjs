#!/usr/bin/env node
// Checks every committed packs/<tag>/ folder: index.json is well formed, names its own tag,
// and lists exactly the bundles and members its two manifest copies describe.
//
//   node tools/check-packs.mjs

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bundlesOf, checkIndexMatchesManifests, validateIndex } from './lib/index-file.mjs';

const root = join(import.meta.dirname, '..', 'packs');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
let failed = false;

for (const tag of readdirSync(root).sort()) {
  const dir = join(root, tag);
  try {
    const index = validateIndex(readJson(join(dir, 'index.json')));
    if (index.tag !== tag) throw new Error(`index.json names tag ${index.tag}`);
    checkIndexMatchesManifests(index, readJson(join(dir, 'gallery-manifest.json')), readJson(join(dir, 'mounts-manifest.json')));
    const bundles = bundlesOf(index);
    const files = bundles.reduce((n, b) => n + b.files.length, 0);
    console.log(`${tag}: format ${index.version}, ${bundles.length} bundles, ${files} files match the manifests`);
  } catch (err) {
    failed = true;
    console.error(`${tag}: ${err.message}`);
  }
}
process.exitCode = failed ? 1 : 0;
