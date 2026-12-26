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

test('welds nearby corners only inside the same part and only when the body asks for it', () => {
  const point = (name, x, i) => [
    `o ${name}`, `v ${x} 0 0`, `v ${x + 1} 0 0`, `v ${x} 0 100`,
    `f ${i} ${i + 1} ${i + 2}`,
  ].join('\n');
  const a = point('ll_foot', 0, 1);
  const b = point('rl_foot', 0.01, 5);
  const obj = { 'legs.sculta': [a, 'v 0.02 0 0', 'f 1 4 3', 'f 2 4 3', b].join('\n') };
  const { build, dir } = fixture(obj);
  assert.deepEqual(build().list.parts, [['ll-foot', 3], ['rl-foot', 1]]);
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.03}');
  const { stl, list } = build();
  assert.deepEqual(list.parts, [['ll-foot', 2], ['rl-foot', 1]]);
  assert.equal(stl.readFloatLE(96 + 50 + 12), 0);
  assert.equal(stl.readFloatLE(96 + 100), Math.fround(0.01));
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.02}');
  assert.deepEqual(build().list.parts, [['ll-foot', 3], ['rl-foot', 1]]);
});

test('welding removes a folded flap on an edge but leaves the solid and other parts intact', () => {
  const solid = pyramid('ll_calf', 0, 5, 1);
  const flap = ['v 2 -1 1', 'v 2.01 -1 1', 'f 1 2 6', 'f 7 2 1'];
  const separate = pyramid('rl_calf', 0, 5, 8);
  const { dir, build } = fixture({ 'legs.sculta': [solid, ...flap, separate].join('\n') });
  assert.deepEqual(build().list.parts, [['ll-calf', 8], ['rl-calf', 6]]);
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.03}');
  const expected = fixture({ 'legs.sculta': [solid, pyramid('rl_calf', 0, 5, 6)].join('\n') }).build();
  const actual = build();
  assert.deepEqual(actual.list.parts, expected.list.parts);
  assert.deepEqual(actual.stl, expected.stl);
});

test('a folded triangle can touch another surface at its tip', () => {
  const first = pyramid('lt_feed', 0, 5, 1);
  const second = pyramid('other', 10, 5, 6).split('\n').slice(1);
  const solid = [first, ...second].join('\n');
  const flap = ['v 12.01 2 5', 'f 1 2 10', 'f 1 11 2'];
  const { dir, build } = fixture({ 'feed.sculta': [solid, ...flap].join('\n') });
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.03}');
  const expected = fixture({ 'feed.sculta': solid }).build();
  const actual = build();
  assert.deepEqual(actual.list.parts, expected.list.parts);
  assert.deepEqual(actual.stl, expected.stl);
});

test('welding preserves triangles with the same winding for the duplicate-face check', () => {
  const solid = pyramid('ll_calf', 0, 5, 1);
  const doubled = ['v 2 -1 1', 'v 2.01 -1 1', 'f 1 2 6', 'f 7 1 2'];
  const { dir, build } = fixture({ 'legs.sculta': [solid, ...doubled].join('\n') });
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.03}');
  assert.deepEqual(build().list.parts, [['ll-calf', 8]]);
});

test('refuses a misspelled or invalid weld distance', () => {
  const { dir, build } = fixture();
  for (const value of [{ weld: 0.03 }, { weldDistance: '0.03' }, { weldDistance: -1 }, null]) {
    writeFileSync(join(dir, 'build.json'), JSON.stringify(value));
    assert.throws(build, /build.json.*weldDistance/);
  }
});

test('every committed body has the STL that its parts.json describes', () => {
  const mechs = readdirSync(BODIES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  assert.ok(mechs.length > 0);
  for (const mech of mechs) {
    const list = readBody(join(BODIES, mech), mech);
    assert.equal(readFileSync(join(BODIES, mech, 'parts.json'), 'utf8'), serializeParts(list), mech);
  }
});
