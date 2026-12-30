#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Moves app.pin to the commit checked out in app/, with the same packages.
//
//   git -C app fetch origin && git -C app checkout --detach origin/main
//   node harness/repin.mjs
//   npm ci
//
// Each package this repository names takes the range of the app's package.json.
// The lockfile is the part of the app's lockfile those packages need, so both
// repositories install the same versions. Nothing is downloaded.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { appProblem, git } from './checks.mjs';

const text = (value) => JSON.stringify(value, null, 2) + '\n';

/** package.json with the app's ranges. A package the app no longer has is an error. */
export function repinPackage(pkg, appPkg) {
  const wanted = { ...appPkg.dependencies, ...appPkg.devDependencies };
  const names = Object.keys(pkg.devDependencies);
  const gone = names.filter((name) => !wanted[name]);
  if (gone.length > 0) {
    throw new Error(
      `the app no longer has ${gone.join(', ')}: replace or drop it in package.json first`,
    );
  }
  const { overrides: _, engines, ...rest } = pkg;
  return {
    ...rest,
    devDependencies: Object.fromEntries(names.map((n) => [n, wanted[n]])),
    ...(appPkg.overrides ? { overrides: appPkg.overrides } : {}),
    ...(engines ? { engines } : {}),
  };
}

/** Where `name` resolves from the package at `from`, as Node looks it up. */
function lookup(packages, from, name) {
  for (let at = from; ; ) {
    const path = (at ? at + '/' : '') + 'node_modules/' + name;
    if (packages[path]) return path;
    if (!at) return undefined;
    const up = at.lastIndexOf('/node_modules/');
    at = up === -1 ? '' : at.slice(0, up);
  }
}

/** The app's lockfile, cut down to what `pkg` needs. */
export function repinLock(pkg, appLock) {
  const { packages } = appLock;
  const kept = new Set();
  const queue = Object.keys(pkg.devDependencies).map((name) => ['', name]);
  while (queue.length > 0) {
    const [from, name, optional] = queue.pop();
    const path = lookup(packages, from, name);
    if (!path) {
      if (optional) continue;
      throw new Error(`the app's lockfile has no ${name} for ${from || 'us'}`);
    }
    if (kept.has(path)) continue;
    kept.add(path);
    const entry = packages[path];
    const peers = entry.peerDependenciesMeta ?? {};
    for (const next of Object.keys(entry.dependencies ?? {}))
      queue.push([path, next, false]);
    for (const next of Object.keys(entry.optionalDependencies ?? {}))
      queue.push([path, next, true]);
    for (const next of Object.keys(entry.peerDependencies ?? {}))
      queue.push([path, next, !!peers[next]?.optional]);
  }
  const { name, license, devDependencies, engines } = pkg;
  return {
    name,
    lockfileVersion: appLock.lockfileVersion,
    requires: true,
    packages: {
      '': { name, license, devDependencies, engines },
      ...Object.fromEntries(
        [...kept].sort().map((path) => {
          // Every package here only serves development.
          const { dev: _, devOptional: __, ...entry } = packages[path];
          return [path, { ...entry, dev: true }];
        }),
      ),
    },
  };
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const app = join(root, 'app');
  const read = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'));
  const head = git(app, 'rev-parse', 'HEAD');
  const problem = appProblem(app, head);
  if (problem) throw new Error(problem);
  const pkg = repinPackage(
    read(root, 'package.json'),
    read(app, 'package.json'),
  );
  const lock = repinLock(pkg, read(app, 'package-lock.json'));
  writeFileSync(join(root, 'package.json'), text(pkg));
  writeFileSync(join(root, 'package-lock.json'), text(lock));
  writeFileSync(join(root, 'app.pin'), head + '\n');
  console.log(
    `app.pin is ${head}, ${Object.keys(lock.packages).length - 1} packages. Now run npm ci.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`repin: ${error.message}`);
    process.exitCode = 1;
  }
}
