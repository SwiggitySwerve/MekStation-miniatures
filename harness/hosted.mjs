#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs MekStation's model tests on GitHub's machines, spread over many jobs,
// so that no one's own computer has to. The workflow hosted-model-tests.yml
// calls the three steps:
//
//   node harness/hosted.mjs plan <word ...>   choose the files, split them
//   node harness/hosted.mjs run <shard>       run one shard's files
//   node harness/hosted.mjs collect <dir> <result of the test jobs>
//                                             check that every file passed
//
// The MekStation commit under test is checked out in app/. It need not be the
// one in app.pin. Its own scripts/ci/miniature-model-tests.mjs decides what a
// model test is, how it is started and when a report counts as passed.

import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { git } from './checks.mjs';

const toolsRoot = fileURLToPath(new URL('..', import.meta.url));
const appRoot = join(toolsRoot, 'app');
const PLAN = join(toolsRoot, 'hosted-plan.json');
const SECONDS = join(toolsRoot, 'harness', 'hosted-seconds.json');
const TOOL_TESTS = 'scripts/miniatures/__tests__/';

const base = (file) => posix.basename(file).replace(/\.test\.tsx?$/, '');

/**
 * The files that the words name: `all`, `gallery`, `pr`, a test's name, its
 * path, or a name with `*`. A word that names nothing is an error, so that a
 * typing mistake cannot pass as a green run.
 */
export function pickFiles(files, words, isGallery) {
  if (words.length === 0) throw Error('name at least one test file or group');
  const picked = new Set();
  for (const word of words) {
    if (!/^[\w.*/-]+$/.test(word)) throw Error(`not a test name: ${word}`);
    const pattern = RegExp(
      `^${word.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*')}$`,
    );
    const found = files.filter((file) => {
      if (word === 'all') return true;
      if (word === 'gallery') return isGallery(file);
      if (word === 'pr') return !isGallery(file);
      return pattern.test(file) || pattern.test(base(file));
    });
    if (found.length === 0) throw Error(`no test file matches ${word}`);
    for (const file of found) picked.add(file);
  }
  return [...picked].sort();
}

/**
 * Split the files over at most `count` shards: the longest first, each to the
 * shard with the least work so far. A file without a known time counts as the
 * average one.
 */
export function splitFiles(files, seconds, count) {
  if (!Number.isInteger(count) || count < 1) {
    throw Error(`the number of shards must be 1 or more, not ${count}`);
  }
  const known = Object.values(seconds);
  const average = known.length
    ? known.reduce((sum, s) => sum + s, 0) / known.length
    : 1;
  const time = (file) => seconds[base(file)] ?? average;
  const shards = Array.from({ length: Math.min(count, files.length) }, () => ({
    total: 0,
    files: [],
  }));
  const longest = [...files].sort(
    (a, b) => time(b) - time(a) || (a < b ? -1 : 1),
  );
  for (const file of longest) {
    const shard = shards.reduce((least, s) =>
      s.total < least.total ? s : least,
    );
    shard.files.push(file);
    shard.total += time(file);
  }
  return shards.map((shard) => shard.files.sort());
}

/**
 * Every shard's report against the plan. `reports` has one entry per shard,
 * null where the shard left none. `jobs` is GitHub's result for all test jobs
 * together: one can fail after it wrote a clean report.
 */
export function collectReports(plan, reports, jobs, problemOf) {
  const problems = [];
  if (jobs !== 'success') {
    problems.push(`the test jobs ended with "${jobs ?? ''}"`);
  }
  const totals = { files: 0, passed: 0, failed: 0, skipped: 0 };
  for (const [index, files] of plan.shards.entries()) {
    const report = reports[index];
    const problem = report ? problemOf(report, files) : 'left no report';
    if (problem) problems.push(`shard ${index + 1}: ${problem}`);
    if (!report) continue;
    totals.files += report.testResults.filter(
      (result) => result.status === 'passed',
    ).length;
    totals.passed += report.numPassedTests;
    totals.failed += report.numFailedTests;
    totals.skipped += report.numPendingTests + report.numTodoTests;
  }
  const planned = plan.shards.flat().length;
  if (planned === 0) problems.push('no file was planned');
  if (totals.files !== planned && problems.length === 0) {
    problems.push(`${totals.files} of ${planned} files passed`);
  }
  const line =
    `RESULT hosted head=${plan.ref} rc=${problems.length ? 1 : 0} ` +
    `files=${totals.files}/${planned} Tests: ${totals.passed} passed, ` +
    `${totals.failed} failed, ${totals.skipped} skipped`;
  return { problems, line };
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const appRunner = () =>
  import(
    new URL('../app/scripts/ci/miniature-model-tests.mjs', import.meta.url)
  );
const reportName = (shard) => `hosted-report-${shard}.json`;

async function plan(words) {
  const runner = await appRunner();
  const tools = git(appRoot, 'ls-files', '-z', '--', TOOL_TESTS)
    .split('\0')
    .filter((file) => /\.test\.tsx?$/.test(file));
  const all = [...new Set([...tools, ...runner.modelTestFiles(appRoot)])];
  const files = pickFiles(all, words, runner.isGalleryPartFile);
  const shards = splitFiles(files, json(SECONDS), Number(process.env.SHARDS));
  const ref = git(appRoot, 'rev-parse', 'HEAD').trim();
  writeFileSync(PLAN, JSON.stringify({ ref, shards }, null, 1) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    const list = JSON.stringify(shards.map((_, index) => index + 1));
    appendFileSync(process.env.GITHUB_OUTPUT, `shards=${list}\n`);
  }
  console.log(`${files.length} file(s) in ${shards.length} shard(s) at ${ref}`);
  return 0;
}

async function run(shard) {
  const { ref, shards } = json(PLAN);
  const files = shards[Number(shard) - 1];
  if (!files) throw Error(`the plan has no shard ${shard}`);
  if (git(appRoot, 'rev-parse', 'HEAD').trim() !== ref) {
    throw Error(`app/ is not at the planned commit ${ref}`);
  }
  const { jestInvocation, reportProblem } = await appRunner();
  const output = join(toolsRoot, reportName(shard));
  const { args, env } = jestInvocation(appRoot, files, output, [
    '--ci',
    '--maxWorkers=4',
    '--coverage=false',
    '--config',
    join(toolsRoot, 'harness', 'fast', 'jest.config.cjs'),
  ]);
  const { status } = spawnSync(process.execPath, args, {
    cwd: appRoot,
    env,
    stdio: 'inherit',
  });
  const problem = existsSync(output)
    ? reportProblem(appRoot, json(output), files)
    : 'Jest wrote no report';
  if (problem) console.error(`hosted: FAIL: shard ${shard}: ${problem}`);
  return problem ? 1 : (status ?? 1);
}

async function collect(dir, jobs) {
  const planned = json(PLAN);
  const { reportProblem } = await appRunner();
  const found = new Set(existsSync(dir) ? readdirSync(dir) : []);
  const reports = planned.shards.map((_, index) => {
    const name = reportName(index + 1);
    return found.has(name) ? json(join(dir, name)) : null;
  });
  const { problems, line } = collectReports(
    planned,
    reports,
    jobs,
    (report, files) => reportProblem(appRoot, report, files),
  );
  for (const problem of problems) console.error(`hosted: FAIL: ${problem}`);
  console.log(line);
  writeFileSync(join(toolsRoot, 'hosted-result.txt'), line + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) {
    const text = [...problems, line].map((l) => `    ${l}`).join('\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  }
  return problems.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const words = rest.flatMap((arg) => arg.split(/\s+/)).filter(Boolean);
  const steps = {
    plan: () => plan(words),
    run: () => run(words[0]),
    collect: () => collect(words[0], words[1]),
  };
  try {
    if (!steps[command]) throw Error('use plan, run or collect');
    process.exitCode = await steps[command]();
  } catch (error) {
    console.error(`hosted: FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
