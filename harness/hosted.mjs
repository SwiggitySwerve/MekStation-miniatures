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
// Each test job makes the plan for itself, the same one everywhere, so that no
// job has to wait for another. A file that takes long goes to several shards,
// each with a part of its tests (hosted-split.json names such files).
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
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { git } from './checks.mjs';
import parts from './fast/parts.cjs';

const toolsRoot = fileURLToPath(new URL('..', import.meta.url));
const appRoot = join(toolsRoot, 'app');
const PLAN = join(toolsRoot, 'hosted-plan.json');
const SECONDS = join(toolsRoot, 'harness', 'hosted-seconds.json');
const SPLIT = join(toolsRoot, 'harness', 'hosted-split.json');
const TOOL_TESTS = 'scripts/miniatures/__tests__/';

/** The test jobs that the workflow starts, and the Jest workers of each. */
const MAX_SHARDS = 16;
const WORKERS = 4;
/** A part of a split file is meant to take about this long. */
const PART_SECONDS = 120;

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
 * The pieces to share out: a whole file, or one part of a file that `split`
 * names, with the seconds each should take. `split` holds, for each such file,
 * the recorded seconds of its tests by full name.
 */
function unitsOf(files, seconds, split, count) {
  const known = Object.values(seconds);
  const average = known.length
    ? known.reduce((sum, s) => sum + s, 0) / known.length
    : 1;
  return files.flatMap((file) => {
    const tests = split[base(file)];
    const names = Object.keys(tests ?? {});
    const total = names.reduce((sum, name) => sum + tests[name], 0);
    const of = Math.min(
      Math.ceil(total / PART_SECONDS),
      count,
      names.length,
    );
    if (!(of > 1)) {
      return [{ file, seconds: seconds[base(file)] ?? average }];
    }
    const part = parts.assignParts(names, tests, of);
    return Array.from({ length: of }, (_, k) => ({
      file,
      part: k + 1,
      of,
      seconds: names.reduce(
        (sum, name, i) => sum + (part[i] === k ? tests[name] : 0),
        0,
      ),
    }));
  });
}

/**
 * Share the files out over at most `count` shards of WORKERS Jest workers each:
 * the longest piece first, each to the worker with the least work so far, on a
 * shard that has no other part of the same file.
 */
export function splitFiles(files, seconds, count, split = {}) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_SHARDS) {
    throw Error(
      `the number of shards must be 1 to ${MAX_SHARDS}, not ${count}`,
    );
  }
  const units = unitsOf(files, seconds, split, count);
  const shards = Array.from({ length: Math.min(count, units.length) }, () => ({
    total: 0,
    workers: Array.from({ length: WORKERS }, () => 0),
    units: [],
  }));
  units.sort(
    (a, b) =>
      b.seconds - a.seconds ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : a.part - b.part),
  );
  for (const unit of units) {
    const free = shards.filter(
      (s) => !s.units.some(({ file }) => file === unit.file),
    );
    const shard = free.reduce((best, s) => {
      const gap = Math.min(...s.workers) - Math.min(...best.workers);
      return gap < 0 || (gap === 0 && s.total < best.total) ? s : best;
    });
    const worker = shard.workers.indexOf(Math.min(...shard.workers));
    shard.workers[worker] += unit.seconds;
    shard.total += unit.seconds;
    shard.units.push(unit);
  }
  return shards.map((shard) =>
    shard.units.sort((a, b) => (a.file < b.file ? -1 : 1)),
  );
}

const relativeTo = (root, file) =>
  relative(root, file).split(sep).join('/');

/**
 * A shard's report with its split files marked as Jest marks a whole file.
 * Jest calls a file "focused" when a test in it was skipped and none failed,
 * which every part of a file is.
 */
export function markParts(root, report, units) {
  const split = new Set(units.filter((u) => u.of).map((u) => u.file));
  const testResults = report.testResults.map((result) =>
    result.status === 'focused' && split.has(relativeTo(root, result.name))
      ? { ...result, status: 'passed' }
      : result,
  );
  return { ...report, testResults };
}

/**
 * A shard's report as it would be if its split files held only the tests of
 * this shard's parts. The app's check of the report then applies unchanged, and
 * a skipped test still fails every other file.
 */
export function ownTests(root, report, units) {
  const split = new Set(units.filter((u) => u.of).map((u) => u.file));
  let others = 0;
  const testResults = report.testResults.map((result) => {
    if (!split.has(relativeTo(root, result.name))) return result;
    const own = result.assertionResults.filter(
      ({ status }) => status !== 'pending',
    );
    others += result.assertionResults.length - own.length;
    return { ...result, assertionResults: own };
  });
  return {
    ...report,
    testResults,
    numPendingTests: report.numPendingTests - others,
    numTotalTests: report.numTotalTests - others,
  };
}

/**
 * One split file from its parts. `results` holds each part's entry for the
 * file, undefined where a part has none. Every part must list the same tests in
 * the same order, and each test must have run in exactly one of them. Returns
 * whether the whole file passed, the tests that ran nowhere, and what is wrong.
 */
export function joinParts(results) {
  const problems = [];
  const lists = results.map((r) => r?.assertionResults.map((a) => a.fullName));
  for (const [k, list] of lists.entries()) {
    if (!list) problems.push(`part ${k + 1} did not report it`);
    else if (list.length === 0) problems.push(`part ${k + 1} lists no test`);
    else if (JSON.stringify(list) !== JSON.stringify(lists[0])) {
      problems.push(`part ${k + 1} lists other tests than part 1`);
    }
  }
  if (problems.length > 0) return { passed: false, skipped: 0, problems };
  const twice = lists[0].find((name, i) => lists[0].indexOf(name) !== i);
  if (twice !== undefined) problems.push(`two tests are named "${twice}"`);
  let skipped = 0;
  let passed = results.every((r) => r.status === 'passed');
  for (const [i, name] of lists[0].entries()) {
    const states = results.map((r) => r.assertionResults[i].status);
    const ran = states.filter((status) => status !== 'pending');
    if (ran.length === 0) skipped += 1;
    if (ran.length !== 1) {
      problems.push(`"${name}" ran in ${ran.length} parts, not 1`);
    } else if (ran[0] !== 'passed') {
      passed = false;
      if (ran[0] !== 'failed') problems.push(`"${name}" is ${ran[0]}`);
    }
  }
  return { passed: passed && problems.length === 0, skipped, problems };
}

/**
 * Every shard's report against the plan. `reports` has one entry per shard,
 * null where the shard left none. `jobs` is GitHub's result for all test jobs
 * together: one can fail after it wrote a clean report. `root` is the app's
 * folder, which the reports' file names start with.
 */
export function collectReports(plan, reports, jobs, problemOf, root) {
  const problems = [];
  if (jobs !== 'success') {
    problems.push(`the test jobs ended with "${jobs ?? ''}"`);
  }
  const totals = { files: 0, passed: 0, failed: 0, skipped: 0 };
  const split = new Map();
  for (const [index, units] of plan.shards.entries()) {
    const files = units.map((u) => u.file);
    const report = reports[index] && ownTests(root, reports[index], units);
    const problem = report ? problemOf(report, files) : 'left no report';
    if (problem) problems.push(`shard ${index + 1}: ${problem}`);
    const entry = new Map(
      report?.testResults.map((r) => [relativeTo(root, r.name), r]),
    );
    for (const { file, part, of } of units) {
      if (of) {
        if (!split.has(file)) split.set(file, Array(of).fill(undefined));
        // The parts are compared with their skipped tests still in them.
        split.get(file)[part - 1] = reports[index]?.testResults.find(
          (r) => relativeTo(root, r.name) === file,
        );
      } else if (entry.get(file)?.status === 'passed') totals.files += 1;
    }
    if (!report) continue;
    totals.passed += report.numPassedTests;
    totals.failed += report.numFailedTests;
    totals.skipped += report.numPendingTests + report.numTodoTests;
  }
  for (const [file, results] of split) {
    const joined = joinParts(results);
    for (const problem of joined.problems) {
      problems.push(`${file}: ${problem}`);
    }
    if (joined.passed) totals.files += 1;
    totals.skipped += joined.skipped;
  }
  const planned = new Set(plan.shards.flat().map((u) => u.file)).size;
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
  const shards = splitFiles(
    files,
    json(SECONDS),
    Number(process.env.SHARDS),
    json(SPLIT),
  );
  const ref = git(appRoot, 'rev-parse', 'HEAD').trim();
  writeFileSync(PLAN, JSON.stringify({ ref, shards }, null, 1) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    // A job whose number is past the last shard has nothing to run.
    const busy = Number(process.env.SHARD) <= shards.length;
    appendFileSync(process.env.GITHUB_OUTPUT, `busy=${busy}\n`);
  }
  console.log(`${files.length} file(s) in ${shards.length} shard(s) at ${ref}`);
  return 0;
}

/** What the tests of a shard get on top of the environment of a model test. */
export const shardEnv = (shares, durations) => ({
  HOSTED_PARTS: JSON.stringify(shares),
  JEST_TEST_DURATIONS_FILE: durations,
  // MekStation holds only the hashes of its own bodies. The files are here.
  MEKSTATION_MINIATURE_BODIES: join(toolsRoot, 'bodies'),
});

async function run(shard) {
  const { ref, shards } = json(PLAN);
  const units = shards[Number(shard) - 1];
  if (!units) throw Error(`the plan has no shard ${shard}`);
  const files = units.map((u) => u.file);
  if (git(appRoot, 'rev-parse', 'HEAD').trim() !== ref) {
    throw Error(`app/ is not at the planned commit ${ref}`);
  }
  const { jestInvocation, reportProblem } = await appRunner();
  const output = join(toolsRoot, reportName(shard));
  const { args, env } = jestInvocation(appRoot, files, output, [
    '--ci',
    `--maxWorkers=${WORKERS}`,
    '--coverage=false',
    '--config',
    join(toolsRoot, 'harness', 'fast', 'jest.config.cjs'),
  ]);
  // MekStation's sequencer starts the longest file first; give it our times.
  const durations = join(toolsRoot, 'hosted-durations.json');
  writeFileSync(
    durations,
    JSON.stringify(
      Object.fromEntries(units.map((u) => [u.file, u.seconds * 1000])),
    ),
  );
  const split = json(SPLIT);
  const shares = Object.fromEntries(
    units
      .filter((u) => u.of)
      .map(({ file, part, of }) => [
        file,
        { part, of, seconds: split[base(file)] },
      ]),
  );
  const { status } = spawnSync(process.execPath, args, {
    cwd: appRoot,
    env: { ...env, ...shardEnv(shares, durations) },
    stdio: 'inherit',
  });
  let problem = 'Jest wrote no report';
  if (existsSync(output)) {
    const report = markParts(appRoot, json(output), units);
    writeFileSync(output, JSON.stringify(report));
    problem = reportProblem(
      appRoot,
      ownTests(appRoot, report, units),
      files,
    );
  }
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
    appRoot,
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
