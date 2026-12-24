// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';

import { renewTimes } from './hosted-times.mjs';

const path = (name) => `scripts/miniatures/__tests__/${name}.test.ts`;
const passed = (fullName, seconds) => ({
  fullName,
  status: 'passed',
  duration: seconds * 1000,
});
const result = (name, seconds, assertionResults = [], status = 'passed') => ({
  name: `/home/runner/work/app/${path(name)}`,
  status,
  startTime: 5000,
  endTime: 5000 + seconds * 1000,
  assertionResults,
});
const shard = (units, ...testResults) => ({
  units: units.map((unit) => ({ ...unit, file: path(unit.file) })),
  report: { testResults },
});

test('a file gets its median time; one that did not run keeps its own', () => {
  const run = (seconds) => [shard([{ file: 'b' }], result('b', seconds))];
  const { seconds } = renewTimes([run(9), run(40), run(10)], { c: 7, b: 90 }, {});
  assert.deepEqual(seconds, { b: 10, c: 7 });
  assert.deepEqual(Object.keys(seconds), ['b', 'c']);
});

test('a split file is timed by its tests, each from the part that ran it', () => {
  const skipped = (fullName) => ({ fullName, status: 'pending' });
  const run = [
    shard(
      [{ file: 'long', part: 1, of: 2 }],
      result('long', 30, [passed('one', 20), skipped('two')]),
    ),
    shard(
      [{ file: 'long', part: 2, of: 2 }],
      result('long', 50, [skipped('one'), passed('two', 45)]),
    ),
  ];
  const split = { long: { one: 1, two: 2, three: 3 } };
  const times = renewTimes([run], { long: 99 }, split);
  // A part's time is not the file's.
  assert.deepEqual(times.seconds, { long: 99 });
  assert.deepEqual(times.split, { long: { one: 20, two: 45, three: 3 } });
});

test('a failed file teaches nothing', () => {
  const run = [shard([{ file: 'b' }], result('b', 1, [], 'failed'))];
  assert.deepEqual(renewTimes([run], { b: 90 }, {}).seconds, { b: 90 });
});
