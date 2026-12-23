// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  estimates,
  pickPrints,
  readReport,
  runPrints,
  sortFiles,
  summarize,
} from './hosted-find.mjs';

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('ids are taken once, and all stands for the list', () => {
  const list = () => ['wasp-1', 'atlas-r3'];
  assert.deepEqual(pickPrints(['all', 'wasp-1'], list), ['atlas-r3', 'wasp-1']);
  assert.deepEqual(pickPrints(['locust'], list), ['locust']);
  assert.throws(() => pickPrints([], list), /at least one/);
  assert.throws(() => pickPrints(['--list'], list), /not a print id/);
  assert.throws(() => pickPrints(['a;b'], list), /not a print id/);
  assert.throws(() => pickPrints(['all'], () => ['Note: x']), /not a print id/);
});

test('a recorded time wins over the guess from the missing list', () => {
  const missing = { atlas: { a: ['x', 'y'], b: ['z'] } };
  assert.deepEqual(estimates(['atlas', 'wasp'], missing, { wasp: 7 }), {
    atlas: 55,
    wasp: 7,
  });
});

/** A stand-in finder: the print's name says what it does. */
const FAKE = `
const { writeFileSync } = require('node:fs');
const [out, print] = process.argv.slice(2);
if (print === 'hangs') setInterval(() => {}, 1000);
else if (print === 'crashes') { console.error('boom'); process.exit(1); }
else {
  writeFileSync(out + '/' + print + '.report.json',
    JSON.stringify({ print, entriesBefore: 4, entriesAfter: 1 }));
  writeFileSync(out + '/' + print + '.png', 'x');
  writeFileSync(out + '/' + print + '.points.json', '{}');
}
`;

async function machine(t, prints, limits = {}) {
  const out = temp(t);
  const script = join(temp(t), 'fake.cjs');
  writeFileSync(script, FAKE);
  const statuses = {};
  await runPrints(
    prints,
    {
      command: (print) => [script, out, print],
      cwd: out,
      out,
      workers: 2,
      printSeconds: 5,
      shardSeconds: 60,
      ...limits,
    },
    (print, status) => (statuses[print] = status),
  );
  return { out, statuses };
}

const planOf = (...prints) => ({
  ref: 'abc',
  shards: [prints.map((print) => ({ print }))],
});

test('a print that crashes or hangs costs only itself', async (t) => {
  const prints = ['crashes', 'hangs', 'good', 'fine'];
  const { out, statuses } = await machine(t, prints, { printSeconds: 2 });
  assert.equal(statuses.crashes.exit, 1);
  assert.equal(statuses.hangs.timedOut, true);
  assert.equal(statuses.good.exit, 0);
  assert.equal(statuses.fine.exit, 0);
  const sum = summarize(planOf(...prints), out, statuses, 'failure');
  assert.deepEqual(sum.failed, ['crashes', 'hangs']);
  assert.equal(
    sum.line,
    'RESULT finder head=abc rc=1 prints=2/4 before=8 after=2',
  );
});

test('a print with no time left is named, not started', async (t) => {
  const { out, statuses } = await machine(t, ['good'], { shardSeconds: 0 });
  assert.equal(statuses.good.exit, 'not started');
  const sum = summarize(planOf('good'), out, statuses, 'success');
  assert.deepEqual(sum.failed, ['good']);
});

test('all good gives rc=0, and each gap in it gives rc=1', async (t) => {
  const { out, statuses } = await machine(t, ['good', 'fine']);
  const line = (plan, jobs, s = statuses) => summarize(plan, out, s, jobs).line;
  assert.equal(
    line(planOf('good', 'fine'), 'success'),
    'RESULT finder head=abc rc=0 prints=2/2 before=8 after=2',
  );
  // A print with no report, a failed job, no status and no plan.
  assert.match(line(planOf('good', 'lost'), 'success'), /rc=1 prints=1\/2/);
  assert.match(line(planOf('good'), 'cancelled'), /rc=1 prints=1\/1/);
  assert.match(line(planOf('good'), 'success', {}), /rc=1/);
  assert.match(line({ ref: 'abc', shards: [] }, 'success'), /rc=1 prints=0\/0/);
});

test('a report must carry its own name and counts', (t) => {
  const dir = temp(t);
  const write = (text) => writeFileSync(join(dir, 'a.report.json'), text);
  assert.match(readReport(dir, 'a').problem, /no report/);
  write('{');
  assert.match(readReport(dir, 'a').problem, /not JSON/);
  write('{"print":"b","entriesBefore":1,"entriesAfter":0}');
  assert.match(readReport(dir, 'a').problem, /without/);
  write('{"print":"a","entriesBefore":1,"entriesAfter":0}');
  assert.equal(readReport(dir, 'a').report.entriesBefore, 1);
});

test('solved entries without a points file are a failure', (t) => {
  const dir = temp(t);
  const report = (entriesAfter) =>
    writeFileSync(
      join(dir, 'a.report.json'),
      JSON.stringify({ print: 'a', entriesBefore: 4, entriesAfter }),
    );
  const sum = () =>
    summarize(planOf('a'), dir, { a: { exit: 0, seconds: 1 } }, 'success');
  report(1);
  assert.match(sum().line, /rc=1/);
  assert.deepEqual(sum().failed, ['a']);
  assert.match(sum().problems[0], /a: .*no points file/);
  writeFileSync(join(dir, 'a.points.json'), '{}');
  assert.match(sum().line, /rc=0/);
  // Nothing solved needs no points.
  rmSync(join(dir, 'a.points.json'));
  report(4);
  assert.match(sum().line, /rc=0/);
});

test('seconds a print could not finish in are refused', () => {
  const plan = (seconds) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('hosted-find.mjs', import.meta.url)), 'plan'],
      {
        env: {
          ...process.env,
          PRINTS: 'wasp',
          SHARDS: '1',
          FINDER_SECONDS: seconds,
          GITHUB_OUTPUT: '',
        },
        encoding: 'utf8',
      },
    ).stderr;
  for (const seconds of ['1800', '999999', '0', '-1', 'x']) {
    assert.match(plan(seconds), /seconds per print must be/, seconds);
  }
});

test('the files are sorted into flat folders by kind', (t) => {
  const from = temp(t);
  const to = temp(t);
  mkdirSync(join(from, 'deeper'));
  for (const name of [
    'a.points.json',
    'a.report.json',
    'a.png',
    'a.log',
    'status-1.json',
    'deeper/b.png',
    'deeper/notes.txt',
  ]) {
    writeFileSync(join(from, name), 'x');
  }
  sortFiles(from, to);
  assert.deepEqual(readdirSync(join(to, 'points')), ['a.points.json']);
  assert.deepEqual(readdirSync(join(to, 'reports')), ['a.report.json']);
  assert.deepEqual(readdirSync(join(to, 'pictures')).sort(), [
    'a.png',
    'b.png',
  ]);
  assert.deepEqual(readdirSync(join(to, 'logs')), ['a.log']);
  assert.deepEqual(readdirSync(join(to, 'other')), ['notes.txt']);
  assert.equal(existsSync(join(to, 'status-1.json')), false);
});
