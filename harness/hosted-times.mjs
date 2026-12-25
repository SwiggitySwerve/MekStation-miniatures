#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Renews the times that the hosted run is split by (hosted-seconds.json and
// hosted-split.json) from finished runs:
//
//   gh run download <run id> -D <dir>/<run id>     for a few green `all` runs
//   node harness/hosted-times.mjs <dir>/<run id> ...
//
// A file or test gets the median of its times in these runs. One that ran in
// none of them keeps the time it has. Which files are split does not change.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (file) => posix.basename(file).replace(/\.test\.tsx?$/, '');

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
};

const wholeSeconds = (values) => Math.round(median(values) / 1000);

/**
 * The renewed times. `runs` holds, for each run, its shards as
 * `{ units, report }`: the plan's units and the Jest report of that shard.
 */
export function renewTimes(runs, seconds, split) {
  const files = new Map();
  const tests = new Map();
  const add = (map, key, ms) => map.set(key, [...(map.get(key) ?? []), ms]);
  for (const { units, report } of runs.flat()) {
    for (const result of report.testResults) {
      const name = base(result.name.replaceAll('\\', '/'));
      const unit = units.find(({ file }) => base(file) === name);
      if (!unit || result.status !== 'passed') continue;
      if (!unit.of) add(files, name, result.endTime - result.startTime);
      for (const test of result.assertionResults) {
        if (test.status !== 'passed') continue;
        add(tests, `${name}\n${test.fullName}`, test.duration ?? 0);
      }
    }
  }
  const renewed = { ...seconds };
  for (const [name, times] of files) renewed[name] = wholeSeconds(times);
  return {
    seconds: Object.fromEntries(
      Object.keys(renewed)
        .sort()
        .map((name) => [name, renewed[name]]),
    ),
    split: Object.fromEntries(
      Object.entries(split).map(([name, known]) => [
        name,
        Object.fromEntries(
          Object.entries(known).map(([test, old]) => {
            const times = tests.get(`${name}\n${test}`);
            return [test, times ? wholeSeconds(times) : old];
          }),
        ),
      ]),
    ),
  };
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

function readRun(dir) {
  const { shards } = json(join(dir, 'hosted-plan', 'hosted-plan.json'));
  return shards.map((units, index) => {
    const name = `hosted-report-${index + 1}`;
    return { units, report: json(join(dir, name, `${name}.json`)) };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) throw Error('name at least one downloaded run');
  const [secondsFile, splitFile] = ['seconds', 'split'].map((name) =>
    fileURLToPath(new URL(`hosted-${name}.json`, import.meta.url)),
  );
  const times = renewTimes(
    dirs.map(readRun),
    json(secondsFile),
    json(splitFile),
  );
  writeFileSync(secondsFile, JSON.stringify(times.seconds, null, 2) + '\n');
  writeFileSync(splitFile, JSON.stringify(times.split, null, 2) + '\n');
  console.log(`renewed the times from ${dirs.length} run(s)`);
}
