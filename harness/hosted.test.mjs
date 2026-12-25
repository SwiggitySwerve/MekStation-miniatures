// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import parts from './fast/parts.cjs';
import {
  collectReports,
  joinParts,
  markParts,
  ownTests,
  pickFiles,
  shardEnv,
  splitFiles,
} from './hosted.mjs';

const { assignParts, skipOtherParts } = parts;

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

test('the tests of a shard find the body files of this repository', () => {
  const env = shardEnv({}, 'times.json');
  const list = join(env.MEKSTATION_MINIATURE_BODIES, 'valkyrie', 'parts.json');
  assert.ok(existsSync(list), list);
  assert.equal(env.JEST_TEST_DURATIONS_FILE, 'times.json');
});

const flat = (shards) => shards.map((units) => units.map((u) => u.file));

test('the split keeps every file once and evens out the time', () => {
  const seconds = { galleryAtlas: 90, galleryAtlasDish: 50, reviewStock: 40 };
  const shards = splitFiles(files, seconds, 2);
  assert.deepEqual(flat(shards).flat().sort(), files);
  // The unknown file counts as the average, 60.
  assert.deepEqual(flat(shards).map(names), [
    ['galleryAtlas', 'reviewStock'],
    ['galleryAtlasDish', 'pack'],
  ]);
  assert.equal(splitFiles(files, {}, 9).length, files.length);
  for (const count of [0, NaN, 1.5, 17]) {
    assert.throws(() => splitFiles(files, {}, count), /number of shards/);
  }
});

test('a long file that may be split goes to several shards', () => {
  const split = { galleryAtlas: { a: 150, b: 100, c: 50, d: 40 } };
  const shards = splitFiles(files, { pack: 10 }, 4, split);
  const units = shards.flat().filter((u) => u.file === files[0]);
  // 340 s in parts of about 120 s: three, the longest test alone in one.
  assert.deepEqual(
    units.map((u) => [u.part, u.of, u.seconds]).sort(),
    [
      [1, 3, 150],
      [2, 3, 100],
      [3, 3, 90],
    ],
  );
  // No shard holds two parts of one file: Jest would run the file once.
  for (const shard of flat(shards)) {
    assert.equal(new Set(shard).size, shard.length);
  }
  // One shard, one test or a short file: nothing to split.
  for (const [count, tests] of [
    [1, split.galleryAtlas],
    [4, { a: 500 }],
    [4, { a: 60, b: 50 }],
  ]) {
    const whole = splitFiles(files, {}, count, { galleryAtlas: tests });
    assert.equal(whole.flat().length, files.length);
    assert.ok(whole.flat().every((u) => !u.of));
  }
});

test('parts are the same on every machine and hold every test once', () => {
  const tests = ['a', 'b', 'c', 'd', 'new'];
  const seconds = { a: 10, b: 70, c: 20, d: 60, gone: 40 };
  // The test without a time counts as the average, 40: b to the first part,
  // d and new to the second, then c and a to the first.
  assert.deepEqual(assignParts(tests, seconds, 2), [0, 0, 0, 1, 1]);
  assert.deepEqual(assignParts(tests, seconds, 1), [0, 0, 0, 0, 0]);
  // No recorded time at all, or none above zero, still fills every part.
  for (const none of [{}, { a: 0, b: 0, c: 0 }]) {
    assert.equal(new Set(assignParts(['a', 'b', 'c'], none, 3)).size, 3);
  }
  // A name such as "constructor" is not a recorded time.
  assert.equal(assignParts(['constructor', 'b'], {}, 2).length, 2);
  for (const of of [0, 1.5, NaN, undefined]) {
    assert.throws(() => assignParts(tests, seconds, of), /number of parts/);
  }
});

const tree = () => {
  const t = (name, mode) => ({ type: 'test', name, mode });
  const inner = { type: 'describeBlock', name: 'group', children: [t('two')] };
  return { children: [t('one'), inner, t('left out', 'skip')] };
};
const modes = (block) =>
  block.children.flatMap((c) => (c.children ? modes(c) : [c.mode]));

test('each part skips the other tests and leaves a skipped one skipped', () => {
  const seconds = { one: 3, 'group two': 2, 'left out': 1 };
  const of = 2;
  const runs = [1, 2].map((part) => {
    const block = tree();
    skipOtherParts(block, { part, of, seconds });
    return modes(block);
  });
  assert.deepEqual(runs, [
    [undefined, 'skip', 'skip'],
    ['skip', undefined, 'skip'],
  ]);
  for (const part of [0, 3, 1.5, undefined]) {
    assert.throws(
      () => skipOtherParts(tree(), { part, of, seconds }),
      /there is no part/,
    );
  }
});

const entry = (states, names = ['x', 'y', 'z'], status) => ({
  status: status ?? (states.includes('failed') ? 'failed' : 'passed'),
  assertionResults: states.map((state, i) => ({
    fullName: names[i],
    status: state,
  })),
});
const P = 'passed';
const S = 'pending';

test('parts join only when each test ran in exactly one of them', () => {
  const good = joinParts([entry([P, S, S]), entry([S, P, P])]);
  assert.deepEqual(good, { passed: true, skipped: 0, problems: [] });
  // A failure is a result: the file failed, but the parts add up.
  const failed = joinParts([entry(['failed', S, S]), entry([S, P, P])]);
  assert.deepEqual(failed, { passed: false, skipped: 0, problems: [] });
  // So is a part that Jest failed around its tests, in an afterAll.
  const around = entry([S, P, P], undefined, 'failed');
  assert.equal(joinParts([entry([P, S, S]), around]).passed, false);

  const cases = [
    [[entry([P, S, S]), entry([S, P, S])], /"z" ran in 0 parts/],
    [[entry([P, P, S]), entry([S, P, P])], /"y" ran in 2 parts/],
    [[entry([P, S, S]), undefined], /part 2 did not report it/],
    [[undefined, entry([S, P, P])], /part 1 did not report it/],
    [[entry([]), entry([])], /part 1 lists no test/],
    [[entry([P, S]), entry([S, P, P])], /part 2 lists other tests/],
    [[entry([P, S, S], ['x', 'z', 'y']), entry([S, P, P])], /other tests/],
    [[entry([P, S, S]), entry([S, P, P], ['x', 'y', 'w'])], /other tests/],
    [[entry([P, S, 'todo']), entry([S, P, 'todo'])], /"z" ran in 2 parts/],
    [[entry([P, S, S]), entry([S, P, 'todo'])], /"z" is todo/],
    // Two tests of one name, even when each ran once.
    [
      [entry([P, S], ['x', 'x']), entry([S, P], ['x', 'x'])],
      /two tests are named "x"/,
    ],
  ];
  for (const [results, expected] of cases) {
    const bad = joinParts(results);
    assert.match(bad.problems.join(), expected);
    assert.equal(bad.passed, false);
  }
  assert.equal(joinParts(cases[0][0]).skipped, 1);
});

const root = '/work/app';
/** A report like Jest's; a file passes all of its tests unless given. */
const report = (list, over = {}) => {
  const testResults = list.map((file) => ({
    ...(file.name ? file : entry([P, P, P])),
    name: `${root}/${file.name ?? file}`,
  }));
  const tests = testResults.flatMap((r) => r.assertionResults);
  const count = (state) => tests.filter((t) => t.status === state).length;
  return {
    testResults,
    numTotalTests: tests.length,
    numPassedTests: count('passed'),
    numFailedTests: count('failed'),
    numPendingTests: count('pending'),
    numTodoTests: count('todo'),
    ...over,
  };
};
const unit = (file, part, of) => ({ file, part, of });
const plan = {
  ref: 'f'.repeat(40),
  shards: [files.slice(0, 2).map((f) => unit(f)), files.slice(2).map((f) => unit(f))],
};
const good = () => [report(files.slice(0, 2)), report(files.slice(2))];
/** What the app's own check says about skipped and failed tests. */
const check = (r) =>
  (r.numPendingTests > 0 && `${r.numPendingTests} test(s) skipped`) ||
  (r.numFailedTests > 0 && 'failed') ||
  null;

test('a run passes only when every shard reports every file', () => {
  const run = collectReports(plan, good(), 'success', check, root);
  assert.deepEqual(run.problems, []);
  assert.equal(
    run.line,
    `RESULT hosted head=${plan.ref} rc=0 files=4/4 ` +
      'Tests: 12 passed, 0 failed, 0 skipped',
  );
  for (const [reports, problemOf, expected] of [
    [[good()[0], null], check, /shard 2: left no report/],
    [[good()[0], report([files[2]])], check, /3 of 4 files passed/],
    [good(), (_, f) => f[0] === files[0] && 'bad', /1: bad/],
  ]) {
    const bad = collectReports(plan, reports, 'success', problemOf, root);
    assert.match(bad.problems.join(), expected);
    assert.match(bad.line, / rc=1 /);
  }
  const none = { ref: 'x', shards: [] };
  const empty = collectReports(none, [], 'success', check, root);
  assert.match(empty.line, / rc=1 /);
  // Clean reports do not outweigh a test job that failed or was cancelled.
  for (const jobs of ['failure', 'cancelled', '', undefined]) {
    const late = collectReports(plan, good(), jobs, check, root);
    assert.match(late.problems.join(), /the test jobs ended with/);
    assert.match(late.line, / rc=1 /);
  }
});

const whole = files[2];
const halved = {
  ref: plan.ref,
  shards: [
    [unit(files[0], 1, 2), unit(whole)],
    [unit(files[0], 2, 2)],
  ],
};
const half = (states) => ({ name: files[0], ...entry(states) });

test('a split file counts once and only its parts may skip tests', () => {
  const run = (first, second) =>
    collectReports(halved, [first, second], 'success', check, root);
  const first = report([half([P, S, S]), whole]);
  const second = report([half([S, P, P])]);
  const fine = run(first, second);
  assert.deepEqual(fine.problems, []);
  assert.match(fine.line, / rc=0 files=2\/2 Tests: 6 passed, 0 failed, 0 s/);

  // The other file of a shard with a part may skip nothing.
  const skips = { name: whole, ...entry([P, P, S]) };
  const other = run(report([half([P, S, S]), skips]), second);
  assert.match(other.problems.join(), /shard 1: 1 test\(s\) skipped/);
  assert.match(other.line, / rc=1 .* 1 skipped/);

  // A test that no part ran is a skipped test.
  const gap = run(first, report([half([S, P, S])]));
  assert.match(gap.problems.join(), /"z" ran in 0 parts/);
  assert.match(gap.line, / rc=1 files=1\/2 .* 1 skipped/);

  const twice = run(first, report([half([P, P, P])]));
  assert.match(twice.problems.join(), /"x" ran in 2 parts/);
  const lost = run(first, null);
  assert.match(lost.problems.join(), /part 2 did not report it/);
  const red = run(first, report([half([S, P, 'failed'])]));
  assert.match(red.line, / rc=1 files=1\/2 Tests: 5 passed, 1 failed, 0 s/);
});

test('only the split files of a shard lose their skipped tests', () => {
  const skips = { name: whole, ...entry([P, P, S]) };
  const before = report([half([P, S, S]), skips]);
  const after = ownTests(root, before, halved.shards[0]);
  assert.equal(after.numPendingTests, 1);
  assert.equal(after.numTotalTests, 4);
  assert.equal(after.testResults[0].assertionResults.length, 1);
  assert.equal(after.testResults[1].assertionResults.length, 3);
  assert.equal(before.testResults[0].assertionResults.length, 3);
});

test('a part that only skipped tests of other parts counts as passed', () => {
  const focused = (name, states) => ({
    name,
    ...entry(states),
    status: states.includes('failed') ? 'failed' : 'focused',
  });
  const raw = report([
    focused(files[0], [P, S, S]),
    focused(whole, [P, P, S]),
  ]);
  const marked = markParts(root, raw, halved.shards[0]);
  // Only the split file: any other file with a skipped test stays as it is.
  assert.deepEqual(
    marked.testResults.map((r) => r.status),
    ['passed', 'focused'],
  );
  assert.equal(raw.testResults[0].status, 'focused');
  const red = report([focused(files[0], ['failed', S, S])]);
  assert.equal(
    markParts(root, red, halved.shards[0]).testResults[0].status,
    'failed',
  );
  // Unmarked, the part does not count as passed.
  const parts = [focused(files[0], [P, S, S]), entry([S, P, P])];
  assert.equal(joinParts(parts).passed, false);
});
