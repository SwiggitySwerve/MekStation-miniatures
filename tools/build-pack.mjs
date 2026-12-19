#!/usr/bin/env node
// Builds a release pack from a folder holding MekStation's miniatures/ and miniature-mounts/.
//
//   node tools/build-pack.mjs --src <dir> --sources <sources.json> --tag <tag> --out <empty dir>
//
// Every file is checked against its manifest size and SHA-256 before anything is written.
// index.json is written last, so a failed build never leaves a usable-looking pack.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { open, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { renderCredits } from './lib/credits.mjs';
import { parseArgs, sha256 } from './lib/hash.mjs';
import { serializeIndex, TAG, validateIndex } from './lib/index-file.mjs';
import { GALLERY_DIR, MOUNTS_DIR, planBundles } from './lib/plan.mjs';

const MANIFEST = 'manifest.json';

const creditKey = (s) => JSON.stringify([s.title, s.author, s.listing, s.license, s.note ?? null]);

/** sources.json and the manifest must describe the same set of credits. */
function checkSources(rows, gallery) {
  if (!Array.isArray(rows)) throw new Error('sources.json: expected an array of rows');
  const fromManifest = new Map(Object.entries(gallery.sources).map(([k, s]) => [creditKey(s), k]));
  const fromRows = new Set();
  for (const row of rows) {
    const key = creditKey(row.source ?? {});
    if (!fromManifest.has(key)) {
      throw new Error(`sources.json: the credit for ${row.referenceId} does not match any source in the gallery manifest`);
    }
    fromRows.add(key);
  }
  const missing = [...fromManifest].filter(([key]) => !fromRows.has(key)).map(([, id]) => id);
  if (missing.length) throw new Error(`sources.json: no row for manifest sources ${missing.join(', ')}`);
}

function checkFolderContents(src, bundles) {
  const expected = new Map([
    [GALLERY_DIR, new Set([MANIFEST])],
    [MOUNTS_DIR, new Set([MANIFEST])],
  ]);
  for (const f of bundles.flatMap((b) => b.files)) {
    const [dir, name] = f.path.split('/');
    expected.get(dir).add(name);
  }
  const problems = [];
  for (const [dir, names] of expected) {
    const actual = new Set(readdirSync(join(src, dir)));
    for (const n of names) if (!actual.has(n)) problems.push(`missing ${dir}/${n}`);
    for (const n of actual) if (!names.has(n)) problems.push(`unlisted ${dir}/${n}`);
  }
  if (problems.length) throw new Error(`source folder does not match the manifests:\n  ${problems.join('\n  ')}`);
}

async function readChecked(src, f) {
  const buf = await readFile(join(src, f.path));
  if (buf.length !== f.bytes) throw new Error(`${f.path}: ${buf.length} bytes on disk, manifest says bytes ${f.bytes}`);
  const digest = sha256(buf);
  if (digest !== f.sha256) throw new Error(`${f.path}: sha256 on disk ${digest}, manifest says ${f.sha256}`);
  return buf;
}

export async function buildPack({ src, sources, out, tag, log = () => {} }) {
  if (typeof tag !== 'string' || !TAG.test(tag)) throw new Error(`invalid tag ${JSON.stringify(tag)}`);
  src = resolve(src);
  out = resolve(out);
  if (existsSync(out) && readdirSync(out).length) throw new Error(`output folder ${out} is not empty`);

  const galleryRaw = await readFile(join(src, GALLERY_DIR, MANIFEST));
  const mountsRaw = await readFile(join(src, MOUNTS_DIR, MANIFEST));
  const gallery = JSON.parse(galleryRaw.toString('utf8'));
  const mounts = JSON.parse(mountsRaw.toString('utf8'));
  checkSources(JSON.parse(await readFile(sources, 'utf8')), gallery);

  const plan = planBundles(gallery, mounts);
  const credits = renderCredits({ gallery, mounts, tag });
  checkFolderContents(src, plan);

  // Pass 1: every member matches its manifest before anything is written.
  let checked = 0;
  for (const f of plan.flatMap((b) => b.files)) {
    await readChecked(src, f);
    if (++checked % 250 === 0) log(`checked ${checked} files`);
  }
  log(`checked ${checked} files against the manifests`);

  // Pass 2: write each bundle, re-checking every member as it is copied.
  mkdirSync(out, { recursive: true });
  const bundles = [];
  for (const b of plan) {
    const fh = await open(join(out, b.name), 'wx');
    let bytes = 0;
    const hash = createHash('sha256');
    try {
      for (const f of b.files) {
        const buf = await readChecked(src, f);
        await fh.write(buf);
        hash.update(buf);
        bytes += buf.length;
      }
    } finally {
      await fh.close();
    }
    bundles.push({ name: b.name, bytes, sha256: hash.digest('hex'), files: b.files });
  }
  log(`wrote ${bundles.length} bundles`);

  const indexText = serializeIndex({ tag, bundles });
  validateIndex(JSON.parse(indexText));
  await writeFile(join(out, 'gallery-manifest.json'), galleryRaw, { flag: 'wx' });
  await writeFile(join(out, 'mounts-manifest.json'), mountsRaw, { flag: 'wx' });
  await writeFile(join(out, 'CREDITS.md'), credits, { flag: 'wx' });
  await writeFile(join(out, 'index.json'), indexText, { flag: 'wx' });
  const files = bundles.reduce((n, b) => n + b.files.length, 0);
  return {
    out,
    bundles: bundles.length,
    files,
    bytes: bundles.reduce((n, b) => n + b.bytes, 0),
    indexBytes: Buffer.byteLength(indexText),
    indexSha256: sha256(Buffer.from(indexText)),
  };
}

async function main() {
  const { flags } = parseArgs(process.argv.slice(2));
  for (const k of ['src', 'sources', 'tag', 'out']) {
    if (!flags[k]) throw new Error('usage: node tools/build-pack.mjs --src <dir> --sources <sources.json> --tag <tag> --out <empty dir>');
  }
  const r = await buildPack({ ...flags, log: (m) => console.log(m) });
  console.log(`built ${r.bundles} bundles holding ${r.files} files (${r.bytes} bytes) in ${r.out}`);
  console.log(`index.json ${r.indexBytes} bytes sha256 ${r.indexSha256}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`build failed: ${err.message}`);
    process.exitCode = 1;
  });
}
