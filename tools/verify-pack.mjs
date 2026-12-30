#!/usr/bin/env node
// Verifies a pack in a local folder or at a release base URL.
//
//   node tools/verify-pack.mjs <folder | base URL> [--index-sha256 <hex>] [--extract <empty dir>] [--compare <dir>]
//
// Reads index.json and its manifest copies, checks that the index is exactly what the manifests
// describe, then fetches every bundle, checks its size and SHA-256, decompresses a Brotli bundle
// (never past its rawBytes), cuts it into members and checks each member. --extract writes the members out; --compare checks them byte for byte
// against a folder laid out like MekStation's public/ (and reports files the pack lacks).

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { parseArgs, sha256 } from './lib/hash.mjs';
import { bundlesOf, checkIndexMatchesManifests, manifestNames, validateIndex } from './lib/index-file.mjs';
import { GALLERY_DIR, MOUNTS_DIR, WEAPONS_DIR } from './lib/plan.mjs';

const DIRS = [GALLERY_DIR, MOUNTS_DIR, WEAPONS_DIR];

const brotliDecompress = promisify(zlib.brotliDecompress);
const isUrl = (location) => /^https?:\/\//i.test(location);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeReader(location, { retries = 3, retryDelayMs = 2000, log }) {
  if (!isUrl(location)) {
    const dir = resolve(location);
    return (name) => readFile(join(dir, name));
  }
  const base = location.replace(/\/+$/, '');
  return async (name) => {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt) {
        log(`retrying ${name} (attempt ${attempt + 1}) after: ${lastError.message}`);
        await sleep(retryDelayMs * 2 ** (attempt - 1));
      }
      try {
        const res = await fetch(`${base}/${encodeURIComponent(name)}`, { redirect: 'follow' });
        if (!res.ok) {
          lastError = new Error(`${name}: HTTP ${res.status}`);
          if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
          continue;
        }
        return Buffer.from(await res.arrayBuffer());
      } catch (err) {
        lastError = new Error(`${name}: ${err.message}`);
      }
    }
    throw lastError;
  };
}

/** Members present in the compare folder that the pack does not contain. */
function extraFiles(compareDir, paths, dirs) {
  const extras = [];
  for (const dir of dirs) {
    const full = join(compareDir, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      if (name === 'manifest.json') continue;
      if (!paths.has(`${dir}/${name}`)) extras.push(`${dir}/${name}`);
    }
  }
  return extras;
}

export async function verifyPack({
  location,
  extract,
  compare,
  expectIndexSha256,
  concurrency = 4,
  retries = 3,
  retryDelayMs = 2000,
  log = console.log,
}) {
  const read = makeReader(location, { retries, retryDelayMs, log });
  const indexRaw = await read('index.json');
  const indexSha = sha256(indexRaw);
  if (expectIndexSha256 && indexSha !== expectIndexSha256.toLowerCase()) {
    throw new Error(`index.json: sha256 ${indexSha}, expected ${expectIndexSha256}`);
  }
  const index = validateIndex(JSON.parse(indexRaw.toString('utf8')));
  /** The manifest copy of each folder this pack fills. */
  const manifests = [];
  for (const [i, name] of manifestNames(index.version).entries()) manifests.push([DIRS[i], await read(name)]);
  checkIndexMatchesManifests(index, ...manifests.map(([, raw]) => JSON.parse(raw.toString('utf8'))));
  const bundles = bundlesOf(index);
  log(`index.json ${indexRaw.length} bytes sha256 ${indexSha}: format ${index.version}, ${bundles.length} bundles match the manifests`);

  if (extract) {
    extract = resolve(extract);
    if (existsSync(extract) && readdirSync(extract).length) throw new Error(`extract folder ${extract} is not empty`);
  }
  if (compare) compare = resolve(compare);

  const problems = [];
  let files = 0;
  let compared = 0;
  let bytes = 0;
  let rawBytes = 0;
  let done = 0;

  const checkBundle = async (b) => {
    let blob;
    try {
      blob = await read(b.name);
    } catch (err) {
      problems.push(err.message);
      return;
    }
    if (blob.length !== b.bytes) {
      problems.push(`${b.name}: ${blob.length} bytes, index says bytes ${b.bytes}`);
      return;
    }
    const digest = sha256(blob);
    if (index.version !== 1) {
      // A compressed asset is only opened once its own hash matches the index.
      if (digest !== b.sha256) {
        problems.push(`${b.name}: sha256 ${digest}, index says ${b.sha256}`);
        return;
      }
      const asset = blob;
      try {
        blob = await brotliDecompress(asset, { maxOutputLength: b.rawBytes });
      } catch (err) {
        problems.push(`${b.name}: does not decompress within rawBytes ${b.rawBytes} (${err.code ?? err.message})`);
        return;
      }
      if (blob.length !== b.rawBytes) {
        problems.push(`${b.name}: decompresses to ${blob.length} bytes, index says rawBytes ${b.rawBytes}`);
        return;
      }
      rawBytes += blob.length;
      bytes += asset.length;
    }
    const bad = [];
    let offset = 0;
    for (const f of b.files) {
      const part = blob.subarray(offset, offset + f.bytes);
      offset += f.bytes;
      if (sha256(part) !== f.sha256) {
        bad.push(f.path);
        continue;
      }
      files++;
      if (extract) {
        const target = join(extract, f.path);
        mkdirSync(dirname(target), { recursive: true });
        await writeFile(target, part, { flag: 'wx' });
      }
      if (compare) {
        const theirs = await readFile(join(compare, f.path)).catch(() => null);
        if (!theirs) problems.push(`${f.path}: missing from ${compare}`);
        else if (!theirs.equals(part)) problems.push(`${f.path}: differs from ${join(compare, f.path)}`);
        else compared++;
      }
    }
    if (index.version === 1 && digest !== b.sha256) {
      problems.push(`${b.name}: sha256 ${digest}, index says ${b.sha256}${bad.length ? `; bad members: ${bad.join(', ')}` : ''}`);
    } else if (bad.length) {
      problems.push(`${b.name}: bad members: ${bad.join(', ')}`);
    }
    if (index.version === 1) {
      bytes += blob.length;
      rawBytes += blob.length;
    }
    done++;
    if (done % 25 === 0) log(`checked ${done}/${bundles.length} bundles`);
  };

  const queue = [...bundles];
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (queue.length) await checkBundle(queue.shift());
    }),
  );

  if (compare) {
    const paths = new Set(bundles.flatMap((b) => b.files.map((f) => f.path)));
    for (const extra of extraFiles(compare, paths, manifests.map(([dir]) => dir))) problems.push(`${extra}: present in ${compare} but not in the pack`);
    for (const [dir, raw] of manifests) {
      const theirs = await readFile(join(compare, dir, 'manifest.json')).catch(() => null);
      if (!theirs || !theirs.equals(raw)) problems.push(`${dir}/manifest.json: differs from the pack's manifest copy`);
    }
  }
  if (extract) {
    for (const [dir, raw] of manifests) await writeFile(join(extract, dir, 'manifest.json'), raw, { flag: 'wx' });
  }

  if (problems.length) {
    throw new Error(`verification failed with ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  }
  return { format: index.version, bundles: bundles.length, files, compared, bytes, rawBytes, indexBytes: indexRaw.length, indexSha256: indexSha };
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (positional.length !== 1) {
    throw new Error('usage: node tools/verify-pack.mjs <folder | base URL> [--index-sha256 <hex>] [--extract <empty dir>] [--compare <dir>]');
  }
  const r = await verifyPack({
    location: positional[0],
    extract: flags.extract,
    compare: flags.compare,
    expectIndexSha256: flags['index-sha256'],
  });
  console.log(
    `PASS: format ${r.format}, ${r.bundles} bundles (${r.bytes} bytes downloaded, ${r.rawBytes} raw), ${r.files} member files checked` +
      (flags.compare ? `, ${r.compared} identical to ${flags.compare}` : '') +
      (flags.extract ? `, extracted to ${flags.extract}` : ''),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`FAIL: ${err.message}`);
    process.exitCode = 1;
  });
}
