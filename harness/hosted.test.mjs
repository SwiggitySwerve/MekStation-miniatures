// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';

import { collectReports, pickFiles, splitFiles } from './hosted.mjs';

const dir = 'scripts/miniatures/__tests__/';
const files = ['galleryAtlas', 'galleryAtlasDish', 'pack', 'reviewStock'].map(
  (name) => `${dir}${name}.test.ts`,
);
const isGallery = (file) => /gallery|reviewStock/.test(file);
const names = (picked) =>
  picked.map((f) => f.slice(dir.length).replace('.test.ts', ''));

test('words name groups, single files and patterns', () => {
  const pick = (...words) => names(pickFiles(files, words, isGallery));
  assert.deepEqual(pick('all'), names(files));
  assert.deepEqual(pick('pr'), ['pack']);
  assert.deepEqual(pick('gallery'), [
    'galleryAtlas',
    'galleryAtlasDish',
    'reviewStock',
  ]);
  // An exact name does not take its longer neighbours.
  assert.deepEqual(pick('galleryAtlas'), ['galleryAtlas']);
  assert.deepEqual(pick('galleryAtlas*', 'pack', 'pack'), [
    'galleryAtlas',
    'galleryAtlasDish',
    'pack',
  ]);
  assert.deepEqual(pick(files[2]), ['pack']);
});

test('a word that names nothing, or no word, is an error', () => {
  assert.throws(
    () => pickFiles(files, ['pack', 'galleryAtlsa'], isGallery),
    /no test file matches galleryAtlsa/,
  );
  assert.throws(() => pickFiles(files, [], isGallery), /at least one/);
  assert.throws(() => pickFiles(files, ['a;b'], isGallery), /not a test name/);
});

test('the split keeps every file once and evens out the time', () => {
  const seconds = { galleryAtlas: 90, galleryAtlasDish: 50, reviewStock: 40 };
  const shards = splitFiles(files, seconds, 2);
  assert.deepEqual(shards.flat().sort(), files);
  // The unknown file counts as the average, 60.
  assert.deepEqual(shards.map(names), [
    ['galleryAtlas', 'reviewStock'],
    ['galleryAtlasDish', 'pack'],
  ]);
  assert.equal(splitFiles(files, {}, 9).length, files.length);
  for (const count of [0, NaN, 1.5]) {
    assert.throws(() => splitFiles(files, {}, count), /number of shards/);
  }
});

const report = (count, over = {}) => ({
  testResults: Array.from({ length: count }, () => ({ status: 'passed' })),
  numPassedTests: 3 * count,
  numFailedTests: 0,
  numPendingTests: 0,
  numTodoTests: 0,
  ...over,
});
const plan = { ref: 'f'.repeat(40), shards: [files.slice(0, 2), files.slice(2)] };
const fine = () => null;

test('a run passes only when every shard reports every file', () => {
  const good = collectReports(plan, [report(2), report(2)], 'success', fine);
  assert.deepEqual(good.problems, []);
  assert.equal(
    good.line,
    `RESULT hosted head=${plan.ref} rc=0 files=4/4 ` +
      'Tests: 12 passed, 0 failed, 0 skipped',
  );
  for (const [reports, problemOf, expected] of [
    [[report(2), null], fine, /shard 2: left no report/],
    [[report(2), report(1)], fine, /3 of 4 files passed/],
    [[report(2), report(2)], (_, f) => f === plan.shards[0] && 'bad', /1: bad/],
  ]) {
    const bad = collectReports(plan, reports, 'success', problemOf);
    assert.match(bad.problems.join(), expected);
    assert.match(bad.line, / rc=1 /);
  }
  const empty = collectReports({ ref: 'x', shards: [] }, [], 'success', fine);
  assert.match(empty.line, / rc=1 /);
  // Clean reports do not outweigh a test job that failed or was cancelled.
  for (const jobs of ['failure', 'cancelled', '', undefined]) {
    const late = collectReports(plan, [report(2), report(2)], jobs, fine);
    assert.match(late.problems.join(), /the test jobs ended with/);
    assert.match(late.line, / rc=1 /);
  }
});
