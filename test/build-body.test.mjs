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
  const build = (options) => buildBody(dir, 'demo', program, options);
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

const source = {
  listing: 'https://example.com/print',
  title: 'Walking print',
  author: 'A miniature maker',
  license: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  note: 'Changed the pose and replaced the feet.',
};

function adapted() {
  const demo = fixture();
  const folder = mkdtempSync(join(tmpdir(), 'body-input-'));
  const path = join(demo.dir, 'adaptation.json');
  const inputs = { legs: sha(Buffer.from('legs')), torso: sha(Buffer.from('hull')) };
  const metadata = { source, inputs };
  writeFileSync(path, JSON.stringify(metadata));
  writeFileSync(join(folder, 'a.stl'), 'hull');
  writeFileSync(join(folder, 'b.stl'), 'legs');
  writeFileSync(join(folder, 'unrelated.stl'), 'unused');
  const assemble = ({ prints, scripts }) => {
    assert.deepEqual(Object.keys(prints).sort(), ['legs', 'torso']);
    assert.equal(Buffer.from(prints.torso, 'base64').toString(), 'hull');
    assert.equal(Buffer.from(prints.legs, 'base64').toString(), 'legs');
    assert.deepEqual(scripts['1-legs'].vertices[0], [-5, 0, 0]);
    assert.equal(scripts['1-legs'].parts[1][0], 'rl-foot');
    assert.deepEqual(scripts['1-legs'].parts[1][1][0], [5, 8, 7]);
    return pyramid('ct_assembled', 0, 10, 1);
  };
  return { ...demo, folder, metadata, path, options: { source: folder, assemble } };
}

const stlParts = JSON.stringify({ weldDistance: 0.02, assembly: 'stl-parts' });

test('STL assembly uses filename order across scenes and binary corners before scaling', () => {
  const main = (x) => pyramid('ct_base', x, 100, 1);
  const latch = pyramid('ct_base_latch', 10, 5, 1);
  const offset = 54.0000051;
  const { dir, build } = fixture({ '1-base.sculta': main(offset), '2-latch.sculta': latch });
  const original = build();
  // In file order "ct-base-latch.stl" precedes "ct-base.stl".
  const expected = fixture({ '1-latch.sculta': latch, '2-base.sculta': main(Math.fround(offset)) }).build();
  const sortedOnly = fixture({ '1-latch.sculta': latch, '2-base.sculta': main(offset) }).build();
  assert.notDeepEqual(sortedOnly.stl, expected.stl);
  writeFileSync(join(dir, 'build.json'), stlParts);
  const built = build();
  assert.deepEqual(built.list.parts, [['ct-base-latch', 6], ['ct-base', 6]]);
  assert.deepEqual(built.stl, expected.stl);
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.02}');
  assert.deepEqual(build(), original);
});

test('STL assembly refuses other modes and leaves print assembly to its own script', () => {
  const { dir, build } = fixture();
  for (const assembly of [null, false, 'parts', 'stl']) {
    writeFileSync(join(dir, 'build.json'), JSON.stringify({ weldDistance: 0.02, assembly }));
    assert.throws(build, /build.json.*assembly/);
  }
  const print = adapted();
  writeFileSync(join(print.dir, 'build.json'), stlParts);
  assert.throws(() => print.build(print.options), /assembly.*adaptation/);
});

const quality = JSON.stringify({ weldDistance: 0.022, triangulation: 'quality' });

test('quality clips a concave notch without reversing faces and leaves default fans unchanged', () => {
  const plate = ['o ct_plate', 'v 0 0 0', 'v 4 0 0', 'v 4 0 100', 'v 2 0 30', 'v 0 0 100'];
  const model = (...faces) => fixture({ 'plate.sculta': [...plate, ...faces].join('\n') });
  const { build, dir } = model('f 1 2 3 4 5');
  const fan = model('f 1 2 3', 'f 1 3 4', 'f 1 4 5').build();
  assert.deepEqual(build().stl, fan.stl);
  writeFileSync(join(dir, 'build.json'), '{"weldDistance":0.022}');
  assert.deepEqual(build().stl, fan.stl);
  writeFileSync(join(dir, 'build.json'), quality);
  const actual = build();
  assert.deepEqual(actual.list.parts, [['ct-plate', 3]]);
  // A fan also gives three triangles, but the middle one points backwards.
  for (let i = 0; i < 3; i++) assert.equal(actual.stl.readFloatLE(88 + 50 * i), -1);
  assert.deepEqual(actual.stl, model('f 2 3 4', 'f 1 2 4', 'f 1 4 5').build().stl);
});

test('quality repairs a thin folded face even when its normal opposes its neighbor', () => {
  // The third corner lies just inside the larger face. The old diagonal
  // doubles back across the plate. Both replacements must face the same way.
  const plate = (...faces) => fixture({
    'fold.sculta': ['o ct_fold', 'v 0 0 2', 'v 4 0 2', 'v 2 0 1.995', 'v 2 0 0',
      'v 0 0 100', 'f 1 3 5', ...faces].join('\n'),
  });
  const { build, dir } = plate('f 1 2 3', 'f 2 1 4');
  writeFileSync(join(dir, 'build.json'), quality);
  assert.deepEqual(build().stl, plate('f 1 4 3', 'f 4 2 3').build().stl);
});

test('quality changes a thin diagonal only across a flat, consistently wound pair', () => {
  const plate = (depth, ...faces) => fixture({
    'edge.sculta': ['o ct_edge', 'v 0 0 2', 'v 4 0 2', 'v 2 0 2.005', `v 2 ${depth} 0`,
      'v 0 0 100', 'f 1 3 5', ...faces].join('\n'),
  });
  for (const depth of [0, 1]) {
    const { build, dir } = plate(depth, 'f 1 2 3', 'f 2 1 4');
    const unchanged = build().stl;
    writeFileSync(join(dir, 'build.json'), quality);
    const expected = depth ? unchanged : plate(0, 'f 1 4 3', 'f 4 2 3').build().stl;
    assert.deepEqual(build().stl, expected);
  }
});

test('quality rejects a collapsed polygon and unknown build options', () => {
  const { dir, build } = fixture({ 'flat.sculta': 'o ct_flat\nv 0 0 0\nv 0 0 1\nv 0 0 2\nv 0 0 3\nf 1 2 3 4' });
  const file = join(dir, 'build.json');
  for (const value of [{ triangulation: 'fan' }, { triangulation: null }, { triangulation: 'quality', typo: 1 }]) {
    writeFileSync(file, JSON.stringify({ weldDistance: 0.02, ...value }));
    assert.throws(build, /build.json/);
  }
  writeFileSync(file, quality);
  assert.throws(build, /ct-flat.*degenerate polygon/);
});

test('print assemblies keep their own triangulation', () => {
  const { build, dir, options } = adapted();
  writeFileSync(join(dir, 'build.json'), quality);
  assert.throws(() => build(options), /triangulation.*adaptation/);
});

test('passes the original polygon loops to the assembler alongside the triangle fans', () => {
  const { build, options } = adapted();
  build({
    ...options,
    assemble(job) {
      const { polygons, parts } = job.scripts['1-legs'];
      // A fan alone loses the boundary between an n-gon and adjacent faces.
      assert.deepEqual(polygons?.[1], [
        'rl-foot',
        [[5, 8, 7, 6], [5, 6, 9], [6, 7, 9], [7, 8, 9], [8, 5, 9]],
      ]);
      assert.deepEqual(parts[1][1].slice(0, 2), [[5, 8, 7], [5, 7, 6]]);
      assert.equal(job.scripts['2-body'].polygons[0][0], 'ct-hull');
      return options.assemble(job);
    },
  });
});

test('an adaptation needs the matching local prints before it can be built', () => {
  const { build, folder, options } = adapted();
  assert.throws(() => build(), /--source/);
  assert.throws(() => build({ source: folder }), /--python/);
  writeFileSync(join(folder, 'b.stl'), 'different legs');
  assert.throws(() => build(options), /legs.*SHA-256/);
});

test('selects prints by hash and stores the credit and input hashes with the assembled body', () => {
  const { build, options, metadata, dir, save } = adapted();
  const result = build(options);
  assert.deepEqual(result.list.parts, [['ct-assembled', 6]]);
  assert.deepEqual(result.list.adaptation, metadata.source);
  assert.deepEqual(result.list.inputs, metadata.inputs);
  save(result);
  checkBody(dir, 'demo', build(options));
});

test('refuses to verify a body after its attribution or source pins change', () => {
  const { build, options, metadata, dir, save, path } = adapted();
  save(build(options));
  for (const changed of [
    { ...metadata, source: { ...source, author: 'A different artist' } },
    { ...metadata, inputs: { ...metadata.inputs, torso: '0'.repeat(64) } },
  ]) {
    writeFileSync(path, JSON.stringify(changed));
    assert.throws(() => readBody(dir, 'demo'), /adaptation.json/);
  }
});

test('requires attribution, a known licence, a change note and valid print hashes', () => {
  const { build, options, metadata, path } = adapted();
  for (const bad of [
    { source, inputs: {} },
    { source, inputs: { hull: 'bad' } },
    { ...metadata, source: { ...source, author: '  ' } },
    { ...metadata, source: { ...source, note: '' } },
    { ...metadata, source: { ...source, license: 'unknown' } },
    { ...metadata, source: { ...source, listing: 'http://example.com/print' } },
  ]) {
    writeFileSync(path, JSON.stringify(bad));
    assert.throws(() => build(options), /adaptation.json|unknown licence/);
  }
});

test('missing metadata cannot silently turn the detail scripts into a whole body', () => {
  const { dir, build } = fixture();
  writeFileSync(join(dir, 'assemble.py'), '# assembly recipe');
  assert.throws(() => build(), /adaptation.json/);
});

test('keeps the Awesome casting credit separate from its new arms', () => {
  const dir = join(BODIES, 'awesome');
  const { adaptation, inputs, parts } = readBody(dir, 'awesome');
  assert.equal(adaptation.listing, 'https://makerworld.com/en/models/1917958');
  assert.equal(adaptation.author, 'BroncoEndoSteed');
  assert.match(adaptation.note, /CC BY-NC with no version specified/);
  assert.match(adaptation.note, /Thunderhead_Studio, are excluded/);
  assert.equal(adaptation.license, 'https://creativecommons.org/licenses/by-nc-sa/4.0/');
  assert.deepEqual(Object.keys(inputs), ['casting']);
  assert.deepEqual(parts.filter(([name]) => name.includes('-source-')).map(([name]) => name), [
    'ct-source-radiator', 'ct-source-turntable', 'll-source-calf', 'll-source-sole',
    'rl-source-calf', 'rl-source-sole',
  ]);
  const arms = parts.filter(([name]) => /^[lr]a-/.test(name));
  assert.equal(arms.length, 131);
  assert.equal(arms.reduce((total, [, count]) => total + count, 0), 12076);
});

test('pins the Banshee casting without its base and keeps both replacement hands', () => {
  const { adaptation, inputs, parts } = readBody(join(BODIES, 'banshee'), 'banshee');
  assert.equal(adaptation.listing, 'https://makerworld.com/en/models/2449074');
  assert.equal(adaptation.author, 'BroncoEndoSteed');
  assert.match(adaptation.note, /CC BY-NC-SA with no version specified/);
  assert.equal(adaptation.license, 'https://creativecommons.org/licenses/by-nc-sa/4.0/');
  assert.deepEqual(inputs, { casting: 'edf7ef24a5578c438d3a5e0cdfd4471033063add7e58885ef5c711f82c44b19f' });
  const names = parts.map(([name]) => name);
  for (const side of ['la', 'ra']) {
    for (const part of ['hand-index', 'hand-middle', 'hand-ring', 'hand-little', 'hand-thumb', 'hand-thumb-tip']) {
      assert.ok(names.includes(side + '-' + part), side + '-' + part);
    }
  }
  assert.ok(!names.some((name) => /hex-base|barrel|muzzle/.test(name)));
});

test('every committed body has the STL that its parts.json describes', () => {
  const mechs = readdirSync(BODIES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  assert.ok(mechs.length > 0);
  for (const mech of mechs) {
    const list = readBody(join(BODIES, mech), mech);
    assert.equal(readFileSync(join(BODIES, mech, 'parts.json'), 'utf8'), serializeParts(list), mech);
  }
});
