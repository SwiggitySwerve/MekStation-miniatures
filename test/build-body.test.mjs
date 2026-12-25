import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { BODIES, buildBody, checkBody, readBody } from '../tools/build-body.mjs';
import { serializeParts } from '../tools/lib/body.mjs';
import { sha } from './fixture.mjs';

/** A pyramid on z 0 as an OBJ part. `first` is the number of its first vertex in the file. */
const pyramid = (name, x, height, first) =>
  [
    `o ${name}`,
    `v ${x} 0 0`, `v ${x + 4} 0 0`, `v ${x + 4} 4 0`, `v ${x} 4 0`, `v ${x + 2} 2 ${height}`,
    `f ${first} ${first + 3} ${first + 2} ${first + 1}`,
    ...[0, 1, 2, 3].map((i) => `f ${first + i} ${first + ((i + 1) % 4)} ${first + 4}`),
  ].join('\n');

const OBJ = {
  '1-legs.sculta': [pyramid('ll_foot', -5, 2, 1), pyramid('rl_foot', 1, 2, 6)].join('\n'),
  '2-body.sculta': pyramid('ct_hull', -2, 50, 1),
};

/** A folder with made-up scripts, and a stand-in for the Sculta program. */
function fixture(objs = OBJ) {
  const dir = mkdtempSync(join(tmpdir(), 'body-test-'));
  for (const name of Object.keys(objs)) writeFileSync(join(dir, name), '# a made-up script\n');
  const program = { version: '1.2.3', sha256: 'f'.repeat(64), evaluate: (path) => objs[path.slice(dir.length + 1)] };
  const build = () => buildBody(dir, 'demo', program);
  const save = ({ stl, list }) => {
    writeFileSync(join(dir, 'demo.stl'), stl);
    writeFileSync(join(dir, 'parts.json'), serializeParts(list));
  };
  return { dir, build, save };
}

test('buildBody joins the parts of every script in order, 100 high, with their triangle counts', () => {
  const { stl, list } = fixture().build();
  assert.deepEqual(list, {
    original: 'demo.stl',
    sha256: sha(stl),
    sculta: { version: '1.2.3', sha256: 'f'.repeat(64) },
    parts: [['ll-foot', 6], ['rl-foot', 6], ['ct-hull', 6]],
  });
  assert.equal(stl.readUInt32LE(80), 18);
  assert.equal(stl.length, 84 + 50 * 18);
  const heights = Array.from({ length: 54 }, (_, i) => stl.readFloatLE(84 + 50 * Math.floor(i / 3) + 12 + 12 * (i % 3) + 8));
  assert.equal(Math.min(...heights), 0);
  // The feet were 2 of 50 high.
  assert.equal(Math.max(...heights.slice(0, 36)), 4);
  assert.equal(Math.max(...heights), 100);
  // The first triangle belongs to a floor, so it faces down.
  assert.deepEqual([0, 4, 8].map((at) => stl.readFloatLE(84 + at) + 0), [0, 0, -1]);
});

test('parts.json reads back as the list, one part per line', () => {
  const { list } = fixture().build();
  const text = serializeParts(list);
  assert.deepEqual(JSON.parse(text), list);
  assert.match(text, /\n {4}\["ll-foot", 6\],\n {4}\["rl-foot", 6\],\n/);
});

test('checkBody passes an unchanged body and refuses scripts that give another one', () => {
  const { dir, build, save } = fixture();
  save(build());
  checkBody(dir, 'demo', build());

  const other = fixture({ ...OBJ, '2-body.sculta': pyramid('ct_hull', -2, 51, 1) });
  assert.throws(() => checkBody(dir, 'demo', other.build()), /the scripts give/);
  const renamed = fixture({ ...OBJ, '2-body.sculta': pyramid('ct_trunk', -2, 50, 1) });
  assert.throws(() => checkBody(dir, 'demo', renamed.build()), /other parts/);
});

test('readBody refuses a changed STL, a wrong count and another body', () => {
  const { dir, build, save } = fixture();
  const { stl, list } = build();
  save({ stl, list });
  assert.deepEqual(readBody(dir, 'demo'), list);
  assert.throws(() => readBody(dir, 'other'), /describes demo\.stl/);

  const changed = Buffer.from(stl);
  changed[100] ^= 1;
  save({ stl: changed, list });
  assert.throws(() => readBody(dir, 'demo'), /SHA-256/);

  save({ stl, list: { ...list, parts: [['ll-foot', 6], ['rl-foot', 6], ['ct-hull', 5]] } });
  assert.throws(() => readBody(dir, 'demo'), /counts 17 triangles, demo\.stl holds 18/);
});

test('buildBody refuses a repeated name, a body off the ground, a part without area and no scripts', () => {
  assert.throws(() => fixture({ ...OBJ, '2-body.sculta': pyramid('ll_foot', -2, 50, 1) }).build(), /two parts are named ll-foot/);
  assert.throws(() => fixture({ '1.sculta': pyramid('a', 0, 5, 1).replaceAll(' 0\n', ' 1\n') }).build(), /stand on z 0/);
  const speck = 'o speck\nv 0 0 0\nv 0 0 0.000001\nv 0 0.000001 0\nf 6 7 8';
  assert.throws(() => fixture({ '1.sculta': `${pyramid('a', 0, 50, 1)}\n${speck}` }).build(), /speck has no triangles/);
  assert.throws(() => fixture({}).build(), /no \.sculta scripts/);
});

test('every committed body has the STL that its parts.json describes', () => {
  const mechs = readdirSync(BODIES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  assert.ok(mechs.length > 0);
  for (const mech of mechs) {
    const list = readBody(join(BODIES, mech), mech);
    assert.equal(readFileSync(join(BODIES, mech, 'parts.json'), 'utf8'), serializeParts(list), mech);
  }
});
