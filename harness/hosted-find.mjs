#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs MekStation's gun point finder (scripts/miniatures/findGunPoints.ts) over
// many prints on GitHub's machines. The workflow hosted-model-tests.yml calls
// the three steps in its find mode:
//
//   node harness/hosted-find.mjs plan            choose the prints, split them
//   node harness/hosted-find.mjs run <shard>     run one machine's prints
//   node harness/hosted-find.mjs collect <dir> <result of the finder jobs>
//                                                gather the files and sum up
//
// The inputs come in the environment (PRINTS, SHARDS, FINDER_SECONDS), never in
// shell text. Each print runs in a process of its own, so that a print that
// crashes or hangs costs only itself.

import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { git } from './checks.mjs';
import { splitFiles, WORKERS } from './hosted.mjs';

const toolsRoot = fileURLToPath(new URL('..', import.meta.url));
const appRoot = join(toolsRoot, 'app');
const PLAN = join(toolsRoot, 'find-plan.json');
/** Seconds that prints took in an earlier run, if someone has committed them. */
const RECORDED = join(toolsRoot, 'harness', 'find-seconds.json');
const FINDER = 'scripts/miniatures/findGunPoints.ts';
const MISSING = 'scripts/miniatures/mounts/missingStockGuns.json';

/** A print that runs this long is stopped. */
const PRINT_SECONDS = 30 * 60;
/**
 * The most that may be asked for one print. The finder prepares the print and
 * draws it besides searching, so it needs room before it is stopped.
 */
const MOST_SECONDS = PRINT_SECONDS - 5 * 60;
/** After this long a machine starts no more, so that its files still upload. */
const SHARD_SECONDS = 75 * 60;

/** A print id is a file name, and must not pass for an option. */
const PRINT_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * The prints that the words name, `all` standing for every id that `list`
 * gives, which is the finder's own --list.
 */
export function pickPrints(words, list) {
  const picked = words.flatMap((word) => (word === 'all' ? list() : [word]));
  for (const id of picked) {
    if (!PRINT_ID.test(id)) throw Error(`not a print id: ${id}`);
  }
  if (picked.length === 0) throw Error('name at least one print, or all');
  return [...new Set(picked)].sort();
}

/**
 * The seconds each print should take, only to share the work out evenly: what
 * it took before, or else a guess from how much its mech is missing.
 * `missing` is the app's list: print, then variant, then entries.
 */
export function estimates(prints, missing, recorded) {
  return Object.fromEntries(
    prints.map((id) => {
      const variants = Object.values(missing[id] ?? {});
      const entries = variants.reduce((sum, list) => sum + list.length, 0);
      return [id, recorded[id] ?? 30 + 5 * variants.length + 5 * entries];
    }),
  );
}

/** A print's report, or what is wrong with it. */
export function readReport(directory, print) {
  const file = join(directory, `${print}.report.json`);
  if (!existsSync(file)) return { problem: 'left no report' };
  let report;
  try {
    report = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { problem: 'left a report that is not JSON' };
  }
  const count = (n) => Number.isInteger(n) && n >= 0;
  if (
    report?.print !== print ||
    !count(report.entriesBefore) ||
    !count(report.entriesAfter)
  ) {
    return { problem: 'left a report without its name or entry counts' };
  }
  return { report };
}

/** One print's process. Its output goes to `<print>.log` in `out`. */
function runOne(print, { command, cwd, out, seconds }) {
  return new Promise((done) => {
    const started = Date.now();
    const log = openSync(join(out, `${print}.log`), 'w');
    // A group of its own, so that stopping it stops what it started as well.
    const group = process.platform !== 'win32';
    const child = spawn(process.execPath, command(print), {
      cwd,
      detached: group,
      stdio: ['ignore', log, log],
    });
    closeSync(log);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (group) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    }, seconds * 1000);
    const finish = (exit) => {
      clearTimeout(timer);
      done({ exit, timedOut, seconds: (Date.now() - started) / 1000 });
    };
    child.on('error', (error) => finish(error.message));
    child.on('exit', (code, signal) => finish(code ?? signal));
  });
}

/**
 * Run the prints, in the order given, `workers` at a time. `onDone` gets each
 * one's end as it comes. A print that there is no time left for gets
 * `{ exit: 'not started' }`.
 */
export async function runPrints(prints, options, onDone) {
  const { workers, printSeconds, shardSeconds } = options;
  const end = Date.now() + shardSeconds * 1000;
  const waiting = [...prints];
  const worker = async () => {
    for (let id = waiting.shift(); id; id = waiting.shift()) {
      const left = (end - Date.now()) / 1000;
      onDone(
        id,
        left <= 0
          ? { exit: 'not started', timedOut: false, seconds: 0 }
          : await runOne(id, {
              ...options,
              seconds: Math.min(printSeconds, left),
            }),
      );
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
}

const ended = ({ exit, timedOut }) => {
  if (timedOut) return 'was stopped for taking too long';
  if (exit === 0) return undefined;
  if (exit === 'not started')
    return 'did not start: its machine ran out of time';
  return `ended with exit ${exit}`;
};

/**
 * Every planned print against what the machines left in `directory`.
 * `statuses` holds how each print's process ended, `jobs` is GitHub's result
 * for the finder jobs together.
 */
export function summarize(plan, directory, statuses, jobs) {
  const problems = [];
  if (jobs !== 'success') {
    problems.push(`the finder jobs ended with "${jobs ?? ''}"`);
  }
  const planned = plan.shards.flat().map((unit) => unit.print);
  if (planned.length === 0) problems.push('no print was planned');
  const rows = [];
  const failed = [];
  const totals = { ran: 0, before: 0, after: 0 };
  for (const print of planned.sort()) {
    const status = statuses[print];
    const { report, problem } = readReport(directory, print);
    const wrong = status
      ? [ended(status), problem].filter(Boolean)
      : ['did not run'];
    // Solved entries rest on new points, which are the thing to deliver.
    if (
      report &&
      report.entriesAfter < report.entriesBefore &&
      !existsSync(join(directory, `${print}.points.json`))
    ) {
      wrong.push('solved entries but left no points file');
    }
    if (report) {
      totals.ran += 1;
      totals.before += report.entriesBefore;
      totals.after += report.entriesAfter;
    }
    if (wrong.length > 0) {
      failed.push(print);
      problems.push(`${print}: ${wrong.join(', ')}`);
    }
    const notes = [...wrong];
    if (report && !existsSync(join(directory, `${print}.png`))) {
      notes.push('no picture');
    }
    rows.push(
      [
        print,
        `entriesBefore=${report?.entriesBefore ?? '-'}`,
        `entriesAfter=${report?.entriesAfter ?? '-'}`,
        `seconds=${status ? Math.round(status.seconds) : '-'}`,
        ...(notes.length ? [`(${notes.join(', ')})`] : []),
      ].join(' '),
    );
  }
  const line =
    `RESULT finder head=${plan.ref} rc=${problems.length ? 1 : 0} ` +
    `prints=${totals.ran}/${planned.length} ` +
    `before=${totals.before} after=${totals.after}`;
  return { rows, failed, problems, line };
}

const FOLDERS = [
  ['.points.json', 'points'],
  ['.report.json', 'reports'],
  ['.png', 'pictures'],
  ['.log', 'logs'],
];

/** Copy everything the machines left into one flat folder per kind. */
export function sortFiles(from, to) {
  for (const folder of ['points', 'reports', 'pictures', 'logs']) {
    mkdirSync(join(to, folder), { recursive: true });
  }
  if (!existsSync(from)) return;
  for (const entry of readdirSync(from, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || /^status-\d+\.json$/.test(entry.name)) continue;
    const folder =
      FOLDERS.find(([end]) => entry.name.endsWith(end))?.[1] ?? 'other';
    mkdirSync(join(to, folder), { recursive: true });
    copyFileSync(
      join(entry.parentPath, entry.name),
      join(to, folder, basename(entry.name)),
    );
  }
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const optional = (file) => (existsSync(file) ? json(file) : {});
const words = (text) => (text ?? '').split(/[\s,]+/).filter(Boolean);

/** The finder's arguments for Node, run from the app's folder. */
const finder = (...args) => ['--import', 'tsx', FINDER, ...args];

function listed() {
  const chunks = [];
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, finder('--list'), {
      cwd: appRoot,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', fail);
    child.on('close', (code) => {
      if (code !== 0) return fail(Error(`--list ended with exit ${code}`));
      done(words(Buffer.concat(chunks).toString('utf8')));
    });
  });
}

async function plan() {
  const seconds = process.env.FINDER_SECONDS ?? '';
  if (!/^([1-9]\d*)?$/.test(seconds) || Number(seconds) > MOST_SECONDS) {
    throw Error(
      `seconds per print must be a whole number up to ${MOST_SECONDS}, not ${seconds}`,
    );
  }
  const asked = words(process.env.PRINTS);
  const list = asked.includes('all') ? await listed() : [];
  const prints = pickPrints(asked, () => list);
  const guess = estimates(
    prints,
    optional(join(appRoot, MISSING)),
    optional(RECORDED),
  );
  // The test mode's own split: longest first, to the least loaded worker.
  const shards = splitFiles(prints, guess, Number(process.env.SHARDS)).map(
    (units) =>
      units
        .map(({ file, seconds }) => ({ print: file, estimate: seconds }))
        .sort((a, b) => b.estimate - a.estimate),
  );
  const ref = git(appRoot, 'rev-parse', 'HEAD').trim();
  writeFileSync(PLAN, JSON.stringify({ ref, seconds, shards }, null, 1) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    const numbers = shards.map((_, index) => index + 1);
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `shards=${JSON.stringify(numbers)}\n`,
    );
  }
  console.log(
    `${prints.length} print(s) on ${shards.length} machine(s) at ${ref}`,
  );
  return 0;
}

async function run(shard) {
  const { ref, seconds, shards } = json(PLAN);
  const units = shards[Number(shard) - 1];
  if (!units) throw Error(`the plan has no shard ${shard}`);
  if (git(appRoot, 'rev-parse', 'HEAD').trim() !== ref) {
    throw Error(`app/ is not at the planned commit ${ref}`);
  }
  const out = join(toolsRoot, 'find-out');
  mkdirSync(out, { recursive: true });
  const budget = seconds ? ['--seconds', seconds] : [];
  const statuses = {};
  let bad = 0;
  await runPrints(
    units.map((unit) => unit.print),
    {
      command: (print) => finder('--out', out, ...budget, print),
      cwd: appRoot,
      out,
      workers: WORKERS,
      printSeconds: PRINT_SECONDS,
      shardSeconds: SHARD_SECONDS,
    },
    (print, status) => {
      statuses[print] = status;
      // Written after each print, so that a cancelled job still tells.
      writeFileSync(
        join(out, `status-${Number(shard)}.json`),
        JSON.stringify(statuses, null, 1) + '\n',
      );
      const wrong = ended(status) ?? readReport(out, print).problem;
      console.log(
        `${print}: ${Math.round(status.seconds)} s, ${wrong ?? 'done'}`,
      );
      if (wrong) {
        bad += 1;
        const log = join(out, `${print}.log`);
        if (existsSync(log)) {
          console.log(readFileSync(log, 'utf8').slice(-4000));
        }
      }
    },
  );
  return bad ? 1 : 0;
}

function collect(dir, jobs) {
  const result = join(toolsRoot, 'find-result');
  sortFiles(dir, result);
  // Without a plan there is nothing to check against: the planning failed.
  const planned = existsSync(PLAN)
    ? json(PLAN)
    : { ref: process.env.REF ?? '', shards: [] };
  const statuses = {};
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (/^status-\d+\.json$/.test(name)) {
      Object.assign(statuses, json(join(dir, name)));
    }
  }
  const { rows, failed, problems, line } = summarize(
    planned,
    dir,
    statuses,
    jobs,
  );
  const measured = Object.fromEntries(
    Object.entries(statuses)
      .filter(([, status]) => !ended(status))
      .map(([print, status]) => [print, Math.ceil(status.seconds)]),
  );
  // Ready to commit as harness/find-seconds.json, for a better split.
  writeFileSync(
    join(result, 'seconds.json'),
    JSON.stringify({ ...optional(RECORDED), ...measured }, null, 1) + '\n',
  );
  const text = [
    ...rows,
    ...(failed.length ? [`failed prints: ${failed.join(' ')}`] : []),
    ...problems.map((problem) => `FAIL: ${problem}`),
    line,
  ];
  console.log(text.join('\n'));
  writeFileSync(join(result, 'summary.txt'), text.join('\n') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      text.map((l) => `    ${l}`).join('\n') + '\n',
    );
  }
  return problems.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const steps = {
    plan,
    run: () => run(rest[0]),
    collect: () => collect(rest[0], rest[1]),
  };
  try {
    if (!steps[command]) throw Error('use plan, run or collect');
    process.exitCode = await steps[command]();
  } catch (error) {
    console.error(`hosted-find: FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
