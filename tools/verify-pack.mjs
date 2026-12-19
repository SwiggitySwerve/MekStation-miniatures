#!/usr/bin/env node
// Verifies a pack in a local folder or at a release base URL.
//
//   node tools/verify-pack.mjs <folder | base URL> [--index-sha256 <hex>] [--extract <empty dir>] [--compare <dir>]
//
// Reads index.json and both manifest copies, checks that the index is exactly what the manifests
// describe, then fetches every bundle, checks its size and SHA-256, cuts it into members and
// checks each member. --extract writes the members out; --compare checks them byte for byte
// against a folder laid out like MekStation's public/ (and reports files the pack lacks).

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parseArgs, sha256 } from './lib/hash.mjs';
import { validateIndex } from './lib/index-file.mjs';
import { GALLERY_DIR, MOUNTS_DIR, planBundles } from './lib/plan.mjs';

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

function compareIndexWithManifests(index, plan) {
  const want = plan.map((b) => ({ name: b.name, files: b.files }));
  const have = index.bundles.map((b) => ({ name: b.name, files: b.files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })) }));
  if (JSON.stringify(want) !== JSON.stringify(have)) {
    const firstBad = want.findIndex((w, i) => JSON.stringify(w) !== JSON.stringify(have[i]));
    const where = firstBad === -1 ? `bundle count ${have.length} vs ${want.length}` : `bundle ${firstBad} (${have[firstBad]?.name ?? 'none'} vs ${want[firstBad]?.name ?? 'none'})`;
    throw new Error(`index.json does not match the manifest copies: first difference at ${where}`);
  }
}

/** Members present in the compare folder that the pack does not contain. */
function extraFiles(compareDir, paths) {
  const extras = [];
  for (const dir of [GALLERY_DIR, MOUNTS_DIR]) {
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
  const galleryRaw = await read('gallery-manifest.json');
  const mountsRaw = await read('mounts-manifest.json');
  const plan = planBundles(JSON.parse(galleryRaw.toString('utf8')), JSON.parse(mountsRaw.toString('utf8')));
  compareIndexWithManifests(index, plan);
  log(`index.json ${indexRaw.length} bytes sha256 ${indexSha}: ${index.bundles.length} bundles match the manifests`);

  if (extract) {
    extract = resolve(extract);
    if (existsSync(extract) && readdirSync(extract).length) throw new Error(`extract folder ${extract} is not empty`);
  }
  if (compare) compare = resolve(compare);

  const problems = [];
  let files = 0;
  let compared = 0;
  let bytes = 0;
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
    if (digest !== b.sha256) {
      problems.push(`${b.name}: sha256 ${digest}, index says ${b.sha256}${bad.length ? `; bad members: ${bad.join(', ')}` : ''}`);
    } else if (bad.length) {
      problems.push(`${b.name}: bad members: ${bad.join(', ')}`);
    }
    bytes += blob.length;
    done++;
    if (done % 25 === 0) log(`checked ${done}/${index.bundles.length} bundles`);
  };

  const queue = [...index.bundles];
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (queue.length) await checkBundle(queue.shift());
    }),
  );

  if (compare) {
    const paths = new Set(index.bundles.flatMap((b) => b.files.map((f) => f.path)));
    for (const extra of extraFiles(compare, paths)) problems.push(`${extra}: present in ${compare} but not in the pack`);
    for (const [dir, raw] of [[GALLERY_DIR, galleryRaw], [MOUNTS_DIR, mountsRaw]]) {
      const theirs = await readFile(join(compare, dir, 'manifest.json')).catch(() => null);
      if (!theirs || !theirs.equals(raw)) problems.push(`${dir}/manifest.json: differs from the pack's manifest copy`);
    }
  }
  if (extract) {
    await writeFile(join(extract, GALLERY_DIR, 'manifest.json'), galleryRaw, { flag: 'wx' });
    await writeFile(join(extract, MOUNTS_DIR, 'manifest.json'), mountsRaw, { flag: 'wx' });
  }

  if (problems.length) {
    throw new Error(`verification failed with ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  }
  return { bundles: index.bundles.length, files, compared, bytes, indexBytes: indexRaw.length, indexSha256: indexSha };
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
    `PASS: ${r.bundles} bundles (${r.bytes} bytes), ${r.files} member files checked` +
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
