// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { versionProblems } from './checks.mjs';
import { repinLock, repinPackage } from './repin.mjs';

const pkg = {
  name: 'tools',
  license: 'X',
  devDependencies: { a: '*', b: '^1.0.0' },
  overrides: { old: '1' },
  engines: { node: '>=22' },
};
const appPkg = {
  dependencies: { a: '^2.0.0', app: '1' },
  devDependencies: { b: '^3.0.0' },
};
const entry = (version, more = {}) => ({
  version,
  integrity: 'sha-' + version,
  ...more,
});
const appLock = {
  lockfileVersion: 3,
  packages: {
    '': {},
    'node_modules/a': entry('2.1.0', { dependencies: { c: '1' } }),
    'node_modules/a/node_modules/c': entry('1.0.0', {
      dependencies: { d: '1' },
    }),
    'node_modules/app': entry('1.0.0'),
    'node_modules/b': entry('3.0.0', {
      optionalDependencies: { absent: '1', native: '1' },
      peerDependencies: { a: '2', plugin: '1', unwanted: '1' },
      peerDependenciesMeta: { unwanted: { optional: true } },
    }),
    'node_modules/c': entry('9.0.0'),
    'node_modules/d': entry('1.2.0', { devOptional: true }),
    'node_modules/native': entry('1.0.0', { optional: true }),
    'node_modules/plugin': entry('1.0.0'),
  },
};

test('every package takes the range of the app, and the overrides follow', () => {
  const next = repinPackage(pkg, appPkg);
  assert.deepEqual(next.devDependencies, { a: '^2.0.0', b: '^3.0.0' });
  assert.equal('overrides' in next, false);
  assert.deepEqual(next.engines, pkg.engines);
});

test('a package the app has dropped stops the move and is named', () => {
  assert.throws(
    () =>
      repinPackage({ ...pkg, devDependencies: { a: '*', gone: '1' } }, appPkg),
    /no longer has gone/,
  );
});

test('the lockfile holds what the packages need, each from its own place', () => {
  const next = repinPackage(pkg, appPkg);
  const lock = repinLock(next, appLock);
  assert.deepEqual(Object.keys(lock.packages), [
    '',
    'node_modules/a',
    'node_modules/a/node_modules/c',
    'node_modules/b',
    'node_modules/d',
    'node_modules/native',
    'node_modules/plugin',
  ]);
  assert.equal(lock.packages['node_modules/native'].optional, true);
  // The harness's own check accepts the result.
  assert.deepEqual(versionProblems({ pkg: next, lock, appPkg, appLock }), []);
});

test('a needed package without an entry is an error, not a gap', () => {
  const { 'node_modules/d': _, ...packages } = appLock.packages;
  assert.throws(
    () => repinLock(repinPackage(pkg, appPkg), { ...appLock, packages }),
    /has no d for node_modules\/a\/node_modules\/c/,
  );
});
