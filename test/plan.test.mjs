import assert from 'node:assert/strict';
import { test } from 'node:test';

import { planBundles } from '../tools/lib/plan.mjs';
import { serializeIndex, validateIndex } from '../tools/lib/index-file.mjs';
import { licenceName, renderCredits } from '../tools/lib/credits.mjs';
import { makeFixture, SOURCES, BY } from './fixture.mjs';

test('planBundles orders gallery bodies, then mount bases by first appearance, then thumbnails', () => {
  const { gallery, mounts } = makeFixture();
  const plan = planBundles(gallery, mounts, 1);
  assert.deepEqual(
    plan.map((b) => b.name),
    ['gallery-beta-b2.bin', 'gallery-alpha-a1.bin', 'mounts-alpha-a1.bin', 'mounts-beta-b2.bin', 'thumbnails.bin'],
  );
  assert.deepEqual(
    plan[1].files.map((f) => f.path),
    [
      'miniatures/alpha-a1.board.glb',
      'miniatures/alpha-a1.studio.glb',
      'miniatures/alpha-a2.board.glb',
      'miniatures/alpha-a2.studio.glb',
    ],
  );
  assert.deepEqual(
    plan[2].files.map((f) => f.path),
    [
      'miniature-mounts/trial-alpha-one.board.glb',
      'miniature-mounts/trial-alpha-one.studio.glb',
      'miniature-mounts/trial-alpha-two.board.glb',
      'miniature-mounts/trial-alpha-two.studio.glb',
    ],
  );
  assert.deepEqual(
    plan[4].files.map((f) => f.path),
    [
      'miniatures/beta-b2.webp',
      'miniatures/alpha-a1.webp',
      'miniatures/alpha-a2.webp',
      'miniature-mounts/trial-alpha-one.webp',
      'miniature-mounts/trial-beta-one.webp',
      'miniature-mounts/trial-alpha-two.webp',
    ],
  );
  const first = gallery.bodies[0].models[0];
  assert.deepEqual(plan[0].files[1], {
    path: 'miniatures/beta-b2.studio.glb',
    bytes: first.studio.bytes,
    sha256: first.studio.sha256,
  });
});

test('planBundles refuses a duplicated model id and an unsafe name', () => {
  const { gallery, mounts } = makeFixture();
  const dup = structuredClone(gallery);
  dup.bodies[0].models.push(structuredClone(dup.bodies[1].models[0]));
  assert.throws(() => planBundles(dup, mounts), /duplicate.*alpha-a1/i);

  const bad = structuredClone(gallery);
  bad.bodies[0].referenceId = '../escape';
  assert.throws(() => planBundles(bad, mounts), /unsafe/i);

  const badId = structuredClone(gallery);
  badId.bodies[0].models[0].id = 'Upper Case';
  assert.throws(() => planBundles(badId, mounts), /unsafe/i);
});

test('planBundles refuses a mount model without a baseId and a missing digest', () => {
  const { gallery, mounts } = makeFixture();
  const noBase = structuredClone(mounts);
  delete noBase.models[0].mountTrial.baseId;
  assert.throws(() => planBundles(gallery, noBase), /baseId/);

  const noSha = structuredClone(gallery);
  delete noSha.bodies[0].models[0].board.sha256;
  assert.throws(() => planBundles(noSha, mounts), /sha256/);
});

test('serializeIndex writes the contract layout: key order, two-space indent, LF, trailing newline', () => {
  const text = serializeIndex({
    tag: 'pack-9',
    bundles: [
      {
        sha256: 'b'.repeat(64),
        bytes: 3,
        name: 'thumbnails.bin',
        files: [{ sha256: 'a'.repeat(64), bytes: 3, path: 'miniatures/x.webp' }],
      },
    ],
  });
  const expected =
    '{\n  "version": 1,\n  "tag": "pack-9",\n  "bundles": [\n    {\n      "name": "thumbnails.bin",\n' +
    '      "bytes": 3,\n      "sha256": "' + 'b'.repeat(64) + '",\n      "files": [\n        {\n' +
    '          "path": "miniatures/x.webp",\n          "bytes": 3,\n          "sha256": "' + 'a'.repeat(64) +
    '"\n        }\n      ]\n    }\n  ]\n}\n';
  assert.equal(text, expected);
});

test('validateIndex rejects traversal paths, size disagreement and a wrong version', () => {
  const good = {
    version: 1,
    tag: 'pack-1',
    bundles: [
      {
        name: 'gallery-a.bin',
        bytes: 5,
        sha256: 'c'.repeat(64),
        files: [
          { path: 'miniatures/a.board.glb', bytes: 2, sha256: 'd'.repeat(64) },
          { path: 'miniatures/a.studio.glb', bytes: 3, sha256: 'e'.repeat(64) },
        ],
      },
    ],
  };
  assert.doesNotThrow(() => validateIndex(good));

  const traversal = structuredClone(good);
  traversal.bundles[0].files[0].path = 'miniatures/../../evil.glb';
  assert.throws(() => validateIndex(traversal), /path/);

  const sizes = structuredClone(good);
  sizes.bundles[0].bytes = 6;
  assert.throws(() => validateIndex(sizes), /bytes/);

  const version = structuredClone(good);
  version.version = 3;
  assert.throws(() => validateIndex(version), /version/);

  const dupPath = structuredClone(good);
  dupPath.bundles[0].files[1].path = 'miniatures/a.board.glb';
  assert.throws(() => validateIndex(dupPath), /duplicate/i);
});

test('licenceName maps the five known licences and refuses anything else', () => {
  assert.equal(licenceName(BY), 'CC BY 4.0');
  assert.equal(licenceName('https://creativecommons.org/licenses/by-nc-sa/4.0/'), 'CC BY-NC-SA 4.0');
  assert.equal(licenceName('https://creativecommons.org/licenses/by-sa/3.0/'), 'CC BY-SA 3.0');
  assert.equal(licenceName('https://creativecommons.org/licenses/by-nc/4.0/'), 'CC BY-NC 4.0');
  assert.equal(licenceName('https://creativecommons.org/publicdomain/zero/1.0/'), 'CC0 1.0');
  assert.throws(() => licenceName('https://example.test/custom'), /unknown licence/i);
});

test('renderCredits lists every source with its models, mounts, licence link and note', () => {
  const { gallery, mounts } = makeFixture();
  const md = renderCredits({ gallery, mounts, tag: 'pack-1' });
  assert.match(md, /^# Credits\n/);
  assert.ok(md.endsWith('\n') && !md.includes('\r'));
  assert.ok(md.includes(gallery.changes));
  // Markdown specials in titles are escaped.
  assert.ok(md.includes('\n### Alpha \\*Mech\\* \\[R1\\]\n'));
  assert.ok(md.includes('[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)'));
  assert.ok(md.includes('[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)'));
  assert.ok(md.includes('https://example.test/alpha'));
  assert.ok(md.includes('Matched by filename.'));
  for (const id of ['alpha-a1', 'alpha-a2', 'beta-b2', 'trial-alpha-one', 'trial-alpha-two', 'trial-beta-one']) {
    assert.ok(md.includes('`' + id + '`'), `missing model ${id}`);
  }
  for (const s of Object.values(SOURCES)) assert.ok(md.includes(s.author));
});

test('renderCredits refuses a model whose source has no credit', () => {
  const { gallery, mounts } = makeFixture();
  const orphan = structuredClone(mounts);
  orphan.models[0].source = 'nobody-src';
  assert.throws(() => renderCredits({ gallery, mounts: orphan, tag: 'pack-1' }), /nobody-src/);
});

test('renderCredits names the licence of an adaptation for its changes only', () => {
  const model = { id: 'x', source: 'x' };
  const credit = { title: 'Casting', author: 'Maker', listing: 'https://example.com/1', license: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', note: 'The listing states no version.' };
  const render = (source) => renderCredits({ gallery: { changes: 'c', sources: { x: source }, bodies: [{ referenceId: 'x', models: [model] }] }, mounts: { models: [] }, tag: 'pack-3' });
  assert.match(render(credit), /- Licence: \[CC BY-NC-SA 4\.0\]/);
  const adapted = render({ ...credit, licenseCovers: 'changes' });
  assert.match(adapted, /- Licence of MekStation's changes only: \[CC BY-NC-SA 4\.0\]/);
  assert.doesNotMatch(adapted, /- Licence: /);
  assert.doesNotMatch(adapted, /- Original design by/);
  assert.match(render({ ...credit, originalAuthor: 'First Maker' }), /- Original design by: First Maker\n/);
});

test('renderCredits lists MekStation’s own work apart from other artists’, each part with its counted sources and models', () => {
  const credit = (title, author) => ({ title, author, listing: 'https://example.com/' + title, license: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', note: 'Note of ' + title });
  const sources = { a: credit('Aardvark', 'Maker'), b: credit('Bear', 'MekStation'), c: credit('Cat', 'MekStation and friends'), d: credit('Dog', 'MekStation') };
  const gallery = { changes: 'Changed so.', sources, bodies: [{ referenceId: 'r', models: [{ id: 'a1', source: 'a' }, { id: 'b1', source: 'b' }, { id: 'c1', source: 'c' }] }] };
  const md = renderCredits({ gallery, mounts: { models: [{ id: 'm1', source: 'a' }] }, tag: 'pack-3' });
  const [intro, own, others, ...rest] = md.split(/^## /m);
  assert.equal(rest.length, 0);
  assert.match(own, /^Made by MekStation\n\n2 sources, 1 model\.\n\n### Bear\n/);
  assert.match(own, /### Dog\n[^]*- Models: none in this pack\n- Note: Note of Dog\n/);
  assert.match(others, /^Adapted from other artists\n\n2 sources, 3 models\.\n\nChanges made to adapted models: Changed so\.\n\n### Aardvark\n/);
  assert.match(others, /### Cat\n\n- Author: MekStation and friends\n/);
  assert.match(others, /- Models: `a1`\n- Weapon-mount models: `m1`\n- Note: Note of Aardvark\n/);
  assert.doesNotMatch(intro + own, /Changed so/);
  const alone = renderCredits({ gallery: { changes: 'Changed so.', sources: { b: sources.b }, bodies: [{ referenceId: 'r', models: [{ id: 'b1', source: 'b' }] }] }, mounts: { models: [] }, tag: 'pack-3' });
  assert.doesNotMatch(alone, /Adapted from other artists|Changed so/);
  assert.match(alone, /\n1 source, 1 model\.\n/);
});
