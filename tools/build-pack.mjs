#!/usr/bin/env node
// Builds a release pack from a folder holding MekStation's miniatures/, miniature-mounts/ and miniature-weapons/.
//
//   node tools/build-pack.mjs --src <dir> --sources <sources.json> --tag <tag> --out <empty dir> [--format 1|2|3] [--reuse <dir>]
//
// Formats 2 and 3 compress each bundle with Brotli using BROTLI_SETTINGS. Format 3 (the default) also
// carries the weapon shapes. Brotli output can change between Node versions, so a rebuild is checked on
// decompressed members, never on .br bytes. --reuse names a folder with a published pack: a bundle with
// the same name and members keeps those published bytes.
//
// Every file is checked against its manifest size and SHA-256 before anything is written.
// index.json is written last, so a failed build never leaves a usable-looking pack.

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { open, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { renderCredits } from './lib/credits.mjs';
import { parseArgs, sha256 } from './lib/hash.mjs';
import { bundlesOf, makeIndex, serializeIndex, TAG, validateIndex } from './lib/index-file.mjs';
import { FORMATS, GALLERY_DIR, MOUNTS_DIR, planBundles, WEAPONS_DIR } from './lib/plan.mjs';

const brotli = promisify(zlib.brotliCompress);

/** Recorded with each published pack (packs/<tag>/BUILD.md); readers never need them. */
export const BROTLI_SETTINGS = Object.freeze({ quality: 9, lgwin: 22, mode: 'generic', sizeHint: 'raw bundle bytes' });

function compress(raw) {
  const C = zlib.constants;
  return brotli(raw, {
    params: {
      [C.BROTLI_PARAM_MODE]: C.BROTLI_MODE_GENERIC,
      [C.BROTLI_PARAM_QUALITY]: BROTLI_SETTINGS.quality,
      [C.BROTLI_PARAM_LGWIN]: BROTLI_SETTINGS.lgwin,
      [C.BROTLI_PARAM_SIZE_HINT]: raw.length,
    },
  });
}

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

function checkFolderContents(src, bundles, dirs) {
  const expected = new Map(dirs.map((dir) => [dir, new Set([MANIFEST])]));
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

/** The published asset of each bundle in `folder` with exactly these members, or undefined. */
async function publishedAssets(folder) {
  if (!folder) return async () => undefined;
  const index = validateIndex(JSON.parse(await readFile(join(folder, 'index.json'), 'utf8')));
  if (index.version === 1) throw new Error('--reuse needs a pack of format 2 or later');
  const old = new Map(bundlesOf(index).map((b) => [b.name, b]));
  return async (b) => {
    const prev = old.get(b.name);
    if (!prev || JSON.stringify(prev.files) !== JSON.stringify(b.files)) return undefined;
    const asset = await readFile(join(folder, b.name));
    if (asset.length !== prev.bytes || sha256(asset) !== prev.sha256) throw new Error(`${b.name}: the copy in ${folder} is not the published asset`);
    return asset;
  };
}

export async function buildPack({ src, sources, out, tag, format = 3, reuse, concurrency = 4, log = () => {} }) {
  if (typeof tag !== 'string' || !TAG.test(tag)) throw new Error(`invalid tag ${JSON.stringify(tag)}`);
  format = Number(format);
  if (!FORMATS.includes(format)) throw new Error(`unknown format ${format}`);
  src = resolve(src);
  out = resolve(out);
  if (existsSync(out) && readdirSync(out).length) throw new Error(`output folder ${out} is not empty`);

  const galleryRaw = await readFile(join(src, GALLERY_DIR, MANIFEST));
  const mountsRaw = await readFile(join(src, MOUNTS_DIR, MANIFEST));
  const gallery = JSON.parse(galleryRaw.toString('utf8'));
  const mounts = JSON.parse(mountsRaw.toString('utf8'));
  const weaponsRaw = format === 3 ? await readFile(join(src, WEAPONS_DIR, MANIFEST)) : undefined;
  const weapons = weaponsRaw && JSON.parse(weaponsRaw.toString('utf8'));
  checkSources(JSON.parse(await readFile(sources, 'utf8')), gallery);

  const plan = planBundles(gallery, mounts, format, weapons);
  const credits = renderCredits({ gallery, mounts, weapons, tag });
  checkFolderContents(src, plan, [GALLERY_DIR, MOUNTS_DIR, ...(weapons ? [WEAPONS_DIR] : [])]);
  const published = await publishedAssets(reuse && resolve(reuse));

  // Pass 1: every member matches its manifest before anything is written.
  let checked = 0;
  for (const f of plan.flatMap((b) => b.files)) {
    await readChecked(src, f);
    if (++checked % 250 === 0) log(`checked ${checked} files`);
  }
  log(`checked ${checked} files against the manifests`);

  // Pass 2: write each bundle, re-checking every member as it is read.
  mkdirSync(out, { recursive: true });
  let reused = 0;
  const writeBundle = async (b) => {
    // A thumbnail bundle can contain thousands of files. Each bundle worker
    // reads one member at a time so the worker count also limits open files.
    const members = [];
    for (const file of b.files) members.push(await readChecked(src, file));
    const raw = Buffer.concat(members);
    const kept = format === 1 ? undefined : await published(b);
    if (kept) reused++;
    const asset = kept ?? (format === 1 ? raw : await compress(raw));
    if (format !== 1) {
      const back = zlib.brotliDecompressSync(asset, { maxOutputLength: raw.length });
      if (!back.equals(raw)) throw new Error(`${b.name}: Brotli round trip differs`);
    }
    const fh = await open(join(out, b.name), 'wx');
    try {
      await fh.write(asset);
    } finally {
      await fh.close();
    }
    const done = { ...b, bytes: asset.length, sha256: sha256(asset), rawBytes: raw.length };
    log(`wrote ${b.name} ${asset.length} bytes (${raw.length} raw)`);
    return done;
  };
  const bundles = new Array(plan.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (next < plan.length) {
        const i = next++;
        bundles[i] = await writeBundle(plan[i]);
      }
    }),
  );
  log(`wrote ${bundles.length} bundles`);

  const indexText = serializeIndex(makeIndex({ version: format, tag, bundles }));
  validateIndex(JSON.parse(indexText));
  await writeFile(join(out, 'gallery-manifest.json'), galleryRaw, { flag: 'wx' });
  await writeFile(join(out, 'mounts-manifest.json'), mountsRaw, { flag: 'wx' });
  if (weaponsRaw) await writeFile(join(out, 'weapons-manifest.json'), weaponsRaw, { flag: 'wx' });
  await writeFile(join(out, 'CREDITS.md'), credits, { flag: 'wx' });
  await writeFile(join(out, 'index.json'), indexText, { flag: 'wx' });
  const files = bundles.reduce((n, b) => n + b.files.length, 0);
  return {
    out,
    bundles: bundles.length,
    files,
    format,
    reused,
    bytes: bundles.reduce((n, b) => n + b.bytes, 0),
    rawBytes: bundles.reduce((n, b) => n + b.rawBytes, 0),
    indexBytes: Buffer.byteLength(indexText),
    indexSha256: sha256(Buffer.from(indexText)),
  };
}

async function main() {
  const { flags } = parseArgs(process.argv.slice(2));
  for (const k of ['src', 'sources', 'tag', 'out']) {
    if (!flags[k]) throw new Error('usage: node tools/build-pack.mjs --src <dir> --sources <sources.json> --tag <tag> --out <empty dir> [--format 1|2|3] [--reuse <dir>]');
  }
  const r = await buildPack({ ...flags, log: (m) => console.log(m) });
  console.log(`built format ${r.format}: ${r.bundles} bundles holding ${r.files} files (${r.bytes} bytes, ${r.rawBytes} raw) in ${r.out}`);
  if (flags.reuse) console.log(`${r.reused} bundles keep their published bytes from ${flags.reuse}`);
  if (r.format !== 1) console.log(`brotli ${JSON.stringify(BROTLI_SETTINGS)} node ${process.version}`);
  console.log(`index.json ${r.indexBytes} bytes sha256 ${r.indexSha256}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`build failed: ${err.message}`);
    process.exitCode = 1;
  });
}
