// SPDX-License-Identifier: GPL-3.0-or-later
// Tests for the harness checks. Node built-ins only: no install needed.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import {
  appProblem,
  publicationProblems,
  reportProblems,
  versionProblems,
} from './checks.mjs';

const temp = mkdtempSync(join(tmpdir(), 'harness-checks-'));
after(() => rmSync(temp, { recursive: true, force: true }));

const git = (dir, ...args) =>
  execFileSync(
    'git',
    ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@invalid', ...args],
    { encoding: 'utf8' },
  ).trim();

function checkout(name) {
  const dir = join(temp, name);
  mkdirSync(dir);
  git(dir, 'init', '-q');
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', '.gitignore', 'a.txt');
  git(dir, 'commit', '-qm', 'a');
  return { dir, head: git(dir, 'rev-parse', 'HEAD') };
}

test('a clean checkout at the pin passes', () => {
  const { dir, head } = checkout('good');
  assert.equal(appProblem(dir, head), null);
});

test('a missing app folder, a plain folder and a wrong pin stop the run', () => {
  const { dir, head } = checkout('pin');
  assert.match(appProblem(join(temp, 'absent'), head), /not a Git checkout/);
  mkdirSync(join(dir, 'sub'));
  assert.match(appProblem(join(dir, 'sub'), head), /not a Git checkout/);
  assert.match(appProblem(dir, 'f'.repeat(40)), /pin is/);
  assert.match(appProblem(dir, head.slice(0, 10)), /full 40-character/);
});

test('a dirty checkout and its own node_modules stop the run', () => {
  const { dir, head } = checkout('dirty');
  writeFileSync(join(dir, 'planted.txt'), 'x');
  assert.match(appProblem(dir, head), /not clean[\s\S]*planted\.txt/);
  rmSync(join(dir, 'planted.txt'));
  mkdirSync(join(dir, 'node_modules'));
  assert.match(appProblem(dir, head), /node_modules/);
});

// App code would load packages from beside the link's target, three included.
test('a link to a good checkout elsewhere stops the run', () => {
  const { dir, head } = checkout('target');
  const link = join(temp, 'linked');
  symlinkSync(dir, link, 'junction');
  assert.match(appProblem(link, head), /is a link/);
});

test('print files, models, the app folder and user paths are not publishable', () => {
  const user = ['C:', 'Users', 'somebody', 'x.stl'];
  const files = {
    'a/part.STL': 'solid',
    'b.3mf': '',
    'c.obj': '',
    'd.step': '',
    'e.zip': '',
    'f.7z': '',
    'g.rar': '',
    'h.glb': '',
    'i.webp': '',
    app: null,
    'app/package.json': '{}',
    'win.md': user.join('\\'),
    'json.json': JSON.stringify(user.join('\\')),
    'bash.sh': ['', 'c', 'Users', 'somebody', 'x'].join('/'),
    'linux.txt': ['', 'home', 'somebody', 'x'].join('/'),
    'mac.txt': ['', 'Users', 'somebody', 'x'].join('/'),
  };
  const problems = publicationProblems(Object.keys(files), (f) => files[f]);
  for (const name of Object.keys(files)) {
    assert.ok(
      problems.some((p) => p.startsWith(`${name}: `)),
      `${name} was not reported`,
    );
  }
});

test('only a built body beside its list of parts may be an STL', () => {
  const list = 'bodies/demo/parts.json';
  const problems = (...files) => publicationProblems(files, () => '');
  assert.deepEqual(problems(list, 'bodies/demo/demo.stl'), []);
  assert.equal(problems('bodies/demo/demo.stl').length, 1);
  for (const file of [
    'bodies/demo/other.stl',
    'bodies/demo/demo.obj',
    'bodies/demo/old/demo.stl',
    'bodies/demo.stl',
    'x/bodies/demo/demo.stl',
  ]) {
    assert.equal(problems(list, file).length, 1, file);
  }
});

test('ordinary source and web addresses are publishable', () => {
  const files = {
    'tools/build-pack.mjs': "const url = 'https://example.com/home/page';",
    'readme.md': 'Put the path in <home>/pack or C:/work/pack.',
    'route.ts': "fetch('/api/users/123/profile')",
  };
  assert.deepEqual(
    publicationProblems(Object.keys(files), (f) => files[f]),
    [],
  );
});

const appPackage = {
  dependencies: { three: '0.1.0' },
  devDependencies: { jest: '^2.0.0' },
  overrides: { postcss: '1.0.0' },
};
const lockOf = (packages) => ({ packages: { '': {}, ...packages } });
const appLock = lockOf({
  'node_modules/three': { version: '0.1.0', integrity: 'sha-a' },
  'node_modules/jest': { version: '2.1.0', integrity: 'sha-b' },
});
const same = {
  pkg: {
    devDependencies: { three: '0.1.0', jest: '^2.0.0' },
    overrides: { postcss: '1.0.0' },
  },
  lock: appLock,
  appPkg: appPackage,
  appLock,
};

test('versions equal to the app pass', () => {
  assert.deepEqual(versionProblems(same), []);
});

test('a changed, extra or unlocked package version fails', () => {
  const problem = (change) =>
    versionProblems({ ...same, ...change }).join('\n');
  const { pkg } = same;
  assert.match(
    problem({ pkg: { ...pkg, devDependencies: { three: '0.2.0' } } }),
    /three.*0\.2\.0.*0\.1\.0/,
  );
  assert.match(
    problem({ pkg: { ...pkg, devDependencies: { leftpad: '1' } } }),
    /leftpad/,
  );
  assert.match(
    problem({ pkg: { ...pkg, overrides: { postcss: '2.0.0' } } }),
    /postcss/,
  );
  assert.match(
    problem({
      lock: lockOf({
        'node_modules/three': { version: '0.1.1', integrity: 'sha-c' },
      }),
    }),
    /node_modules\/three/,
  );
  assert.match(
    problem({ lock: lockOf({ 'node_modules/other': { version: '1' } }) }),
    /node_modules\/other/,
  );
  assert.match(
    problem({
      lock: lockOf({ 'node_modules/jest': appLock.packages['node_modules/jest'] }),
    }),
    /package-lock\.json: three has no entry/,
  );
});

const toolsRoot = join(temp, 'tools');
const appRoot = join(toolsRoot, 'app');
const result = (file, ...statuses) => ({
  name: join(toolsRoot, file),
  assertionResults: statuses.map((status) => ({ status })),
});
const report = (testResults, counts = {}) => ({
  success: true,
  numTotalTests: testResults.flatMap((r) => r.assertionResults).length,
  numFailedTests: 0,
  numPendingTests: 0,
  testResults,
  ...counts,
});
const problemsOf = (jestReport, options = {}) =>
  reportProblems({
    report: jestReport,
    toolsRoot,
    appRoot,
    proof: false,
    requested: [],
    requireModels: false,
    ...options,
  }).join('\n');

test('a run proves nothing without tests, or with a file that ran none', () => {
  assert.match(problemsOf(report([])), /no tests ran/);
  assert.match(
    problemsOf(report([result('a.test.ts', 'passed'), result('b.test.ts')])),
    /b\.test\.ts ran no test/,
  );
  assert.match(
    problemsOf(report([result('a.test.ts', 'pending')])),
    /a\.test\.ts ran no test/,
  );
  assert.match(
    problemsOf(report([result('a.test.ts', 'passed')]), {
      requested: [join(toolsRoot, 'b.test.ts')],
    }),
    /did not run/,
  );
  assert.equal(problemsOf(report([result('a.test.ts', 'passed')])), '');
});

test('failures, and skips when models are required, fail the run', () => {
  const skipped = report([result('a.test.ts', 'passed', 'pending')], {
    numPendingTests: 1,
  });
  assert.equal(problemsOf(skipped), '');
  assert.match(problemsOf(skipped, { requireModels: true }), /skipped/);
  assert.match(
    problemsOf(
      report([result('a.test.ts', 'failed')], {
        success: false,
        numFailedTests: 1,
      }),
    ),
    /failed/,
  );
});

test('app/ tests are accepted only in proof mode, and only the old tools', () => {
  const inside = report([
    result('app/scripts/miniatures/__tests__/a.test.ts', 'passed'),
  ]);
  assert.match(problemsOf(inside), /inside app/);
  assert.equal(problemsOf(inside, { proof: true }), '');
  assert.match(
    problemsOf(report([result('a.test.ts', 'passed')]), { proof: true }),
    /outside app\/scripts\/miniatures/,
  );
});

// The tools still inside app/ must never stand in for the moved ones.
test('outside proof mode Jest ignores every test under app/', () => {
  const require = createRequire(import.meta.url);
  const planted = '<rootDir>/app/scripts/miniatures/__tests__/a.test.ts';
  const load = (proof) => {
    delete require.cache[require.resolve('../jest.config.js')];
    if (proof) process.env.HARNESS_PROOF_APP_TOOLS = '1';
    else delete process.env.HARNESS_PROOF_APP_TOOLS;
    return require('../jest.config.js');
  };
  const ignored = (config) =>
    config.testPathIgnorePatterns.some((p) => new RegExp(p).test(planted));
  assert.equal(ignored(load(false)), true);
  assert.ok(!load(false).roots.some((r) => r.includes('app/scripts')));
  assert.equal(ignored(load(true)), false);
});
