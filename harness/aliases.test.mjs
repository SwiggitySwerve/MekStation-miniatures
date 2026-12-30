// SPDX-License-Identifier: GPL-3.0-or-later
// The "@/" list comes from app/tsconfig.json, for all three runners. A made-up
// app lists two folders, so moving code in MekStation needs only a new pin.
// Unlike checks.test.mjs, this needs the installed packages: it runs them.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const toolsRoot = fileURLToPath(new URL('..', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'harness-aliases-'));
const modules = join(temp, 'node_modules');

after(() => {
  // Remove the link itself first: nothing may follow it into the packages.
  try {
    unlinkSync(modules);
  } catch {}
  rmSync(temp, { recursive: true, force: true });
});

function write(file, text) {
  mkdirSync(dirname(join(temp, file)), { recursive: true });
  writeFileSync(join(temp, file), text);
}

// A tools root with this repository's own configuration and a made-up app.
mkdirSync(join(temp, 'harness'));
for (const file of ['jest.config.js', 'tsconfig.json']) {
  copyFileSync(join(toolsRoot, file), join(temp, file));
}
symlinkSync(join(toolsRoot, 'node_modules'), modules, 'junction');
write(
  'app/tsconfig.json',
  `{
  // tsconfig files may hold comments and trailing commas.
  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*", "./packages/engine/src/*"], /* in this order */
    },
  },
}
`,
);
write('app/jest.setup.js', '');
write('app/config/jest/transform-ignore.js', 'module.exports = [];');
write('app/src/both.ts', "export const both = 'first' as const;\n");
write('app/packages/engine/src/both.ts', "export const both = 'second';\n");
write(
  'app/packages/engine/src/moved.ts',
  "export const moved = 'second' as const;\n",
);
// The types make tsc check the order too: only the first "both" fits.
write(
  'harness/probe.ts',
  `import { both } from '@/both';
import { moved } from '@/moved';

export const found: ['first', 'second'] = [both, moved];
console.log(found.join(' '));
`,
);
write(
  'harness/probe.test.ts',
  `import { found } from './probe';

it('finds "@/" modules in the listed order', () => {
  expect(found).toEqual(['first', 'second']);
});
`,
);

function node(cwd, ...args) {
  const env = { ...process.env };
  delete env.HARNESS_PROOF_APP_TOOLS;
  // Set by node --test, and a child would report to it instead of printing.
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: 'utf8',
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

test('Jest finds a module in the second "@/" folder', () => {
  const run = node(
    join(temp, 'app'),
    join(modules, 'jest', 'bin', 'jest.js'),
    '--config',
    join(temp, 'jest.config.js'),
    '--rootDir',
    temp,
    '--runInBand',
  );
  assert.equal(run.status, 0, run.output);
  assert.match(run.output, /Tests:\s+1 passed, 1 total/);
});

test('TypeScript finds it too, and keeps the order', () => {
  const run = node(
    temp,
    join(modules, 'typescript7', 'bin', 'tsc'),
    '-p',
    'tsconfig.json',
  );
  assert.equal(run.status, 0, run.output);
});

test('a tool run finds it too', () => {
  const run = node(
    join(temp, 'app'),
    '--import',
    'tsx',
    join(temp, 'harness', 'probe.ts'),
  );
  assert.equal(run.status, 0, run.output);
  assert.match(run.output, /first second/);
});

test('source roots and the proof-mode ignore come from the same list', () => {
  const require = createRequire(import.meta.url);
  const config = join(temp, 'jest.config.js');
  const load = (proof) => {
    delete require.cache[config];
    if (proof) process.env.HARNESS_PROOF_APP_TOOLS = '1';
    else delete process.env.HARNESS_PROOF_APP_TOOLS;
    return require(config);
  };
  const folders = ['<rootDir>/app/src', '<rootDir>/app/packages/engine/src'];
  assert.deepEqual(load(false).moduleNameMapper['^@/(.*)$'], [
    '<rootDir>/app/src/$1',
    '<rootDir>/app/packages/engine/src/$1',
  ]);
  for (const proof of [false, true]) {
    const { roots } = load(proof);
    for (const folder of folders) assert.ok(roots.includes(folder), folder);
  }
  for (const folder of folders) {
    assert.ok(load(true).testPathIgnorePatterns.includes(`${folder}/`), folder);
  }
  delete process.env.HARNESS_PROOF_APP_TOOLS;
});
