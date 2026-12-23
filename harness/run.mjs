#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the model tools and their tests against the MekStation checkout in app/.
//
//   node harness/run.mjs check
//   node harness/run.mjs test [flags] [file ...] [-- <jest args>]
//   node harness/run.mjs tool [flags] <script.ts> [args ...]
//   node harness/run.mjs fetch [args ...]
//
// Two roots are kept apart. The tools root is this repository: test files,
// Jest, its config and every package come from it. The app root is app/: it
// is the working directory, because the tools read public/... from there.
//
// Flags, before the first file:
//   --proof-app-tools  run the old tools still inside app/scripts/miniatures.
//                      Paths are then relative to app/. Only for proving the
//                      harness before the tools move here.
//   --require-models   fail if a model test is skipped or a file is missing.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appProblem,
  git,
  isInside,
  publicationProblems,
  reportProblems,
  versionProblems,
} from './checks.mjs';

const toolsRoot = fileURLToPath(new URL('..', import.meta.url));
const appRoot = join(toolsRoot, 'app');
const PROOF = '--proof-app-tools';
const REQUIRE_MODELS = '--require-models';

const json = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'));
const pin = () => readFileSync(join(toolsRoot, 'app.pin'), 'utf8').trim();

function fail(problems) {
  for (const problem of problems) console.error(`harness: FAIL: ${problem}`);
  return 1;
}

function packageProblems() {
  return versionProblems({
    pkg: json(toolsRoot, 'package.json'),
    lock: json(toolsRoot, 'package-lock.json'),
    appPkg: json(appRoot, 'package.json'),
    appLock: json(appRoot, 'package-lock.json'),
  });
}

/** What stops a run: app/ is not the pin, or the package versions differ. */
function runProblems() {
  const app = appProblem(appRoot, pin());
  return app ? [app] : packageProblems();
}

function check() {
  const app = appProblem(appRoot, pin());
  const problems = app ? [app] : [];
  if (statSync(join(appRoot, 'package.json'), { throwIfNoEntry: false })) {
    problems.push(...packageProblems());
  }
  // Tracked files, and new ones that the next commit could pick up.
  const files = git(
    toolsRoot,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  )
    .split('\0')
    .filter(Boolean);
  problems.push(
    ...publicationProblems(files, (file) => {
      const path = join(toolsRoot, file);
      return statSync(path, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(path, 'utf8')
        : null;
    }),
  );
  if (problems.length > 0) return fail(problems);
  console.log(
    `harness check: OK: app/ is clean at ${pin()}, package versions match it, ${files.length} files are publishable`,
  );
  return 0;
}

/** Runs a TypeScript file with app/ as the working directory. */
function script(file, args) {
  // tsx reads app/tsconfig.json there, which maps "@/" to app/src.
  const run = spawnSync(process.execPath, ['--import', 'tsx', file, ...args], {
    cwd: appRoot,
    stdio: 'inherit',
  });
  console.log(
    `harness: ${relative(toolsRoot, resolve(appRoot, file))} exited ${run.status}`,
  );
  return run.status ?? 1;
}

/** Resolves a named file, keeping the old tools and the moved ones apart. */
function locate(file, proof) {
  const path = resolve(proof ? appRoot : toolsRoot, file);
  const allowed = proof
    ? isInside(join(appRoot, 'scripts', 'miniatures'), path)
    : isInside(toolsRoot, path) && !isInside(appRoot, path);
  if (!allowed) {
    throw new Error(
      proof
        ? `${file} is not under app/scripts/miniatures`
        : `${file} is not a file of this repository outside app/`,
    );
  }
  return path;
}

function test(rest, proof, requireModels) {
  const split = rest.indexOf('--');
  const named = split === -1 ? rest : rest.slice(0, split);
  const jestArgs = split === -1 ? [] : rest.slice(split + 1);
  if (proof && named.length === 0) {
    throw new Error(`${PROOF} needs the test files to run`);
  }
  const requested = named.map((file) => locate(file, proof));
  const dir = mkdtempSync(join(tmpdir(), 'harness-jest-'));
  const reportFile = join(dir, 'report.json');
  const env = { ...process.env };
  delete env.HARNESS_PROOF_APP_TOOLS;
  if (proof) env.HARNESS_PROOF_APP_TOOLS = '1';
  if (requireModels) env.MEKSTATION_REQUIRE_MODELS = '1';
  try {
    const run = spawnSync(
      process.execPath,
      [
        join(toolsRoot, 'node_modules', 'jest', 'bin', 'jest.js'),
        '--config',
        join(toolsRoot, 'jest.config.js'),
        '--rootDir',
        toolsRoot,
        '--json',
        `--outputFile=${reportFile}`,
        ...(requested.length > 0 ? ['--runTestsByPath', ...requested] : []),
        ...jestArgs,
      ],
      { cwd: appRoot, env, stdio: 'inherit' },
    );
    if (!statSync(reportFile, { throwIfNoEntry: false })) {
      return fail([`Jest wrote no report (exit ${run.status})`]);
    }
    const report = json(reportFile);
    for (const result of report.testResults) {
      console.log(`harness: ran ${relative(toolsRoot, result.name)}`);
    }
    console.log(
      `harness test${proof ? ' (proof: old tools in app/)' : ''}: ${report.testResults.length} file(s), ${report.numPassedTests} passed, ${report.numFailedTests} failed, ${report.numPendingTests} skipped`,
    );
    const problems = reportProblems({
      report,
      toolsRoot,
      appRoot,
      proof,
      requested,
      requireModels: env.MEKSTATION_REQUIRE_MODELS === '1',
    });
    if (problems.length > 0) return fail(problems);
    return run.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main([command, ...rest]) {
  if (command === 'check' && rest.length === 0) return check();
  if (command !== 'test' && command !== 'tool' && command !== 'fetch') {
    throw new Error('the command is check, test, tool or fetch');
  }
  const flags = new Set();
  while (command !== 'fetch' && [PROOF, REQUIRE_MODELS].includes(rest[0])) {
    flags.add(rest.shift());
  }
  const problems = runProblems();
  if (problems.length > 0) return fail(problems);
  // The fetcher stays in MekStation, so it always runs from app/.
  if (command === 'fetch') return script('scripts/miniatures/fetch.ts', rest);
  const proof = flags.has(PROOF);
  if (command === 'test') return test(rest, proof, flags.has(REQUIRE_MODELS));
  const [file, ...args] = rest;
  if (!file) throw new Error('tool needs a script to run');
  return script(locate(file, proof), args);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.exitCode = fail([error.message]);
}
