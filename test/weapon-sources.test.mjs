// Every released weapon shape comes from a source file in weapons/, or is one of the housings built around one.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { sha256 } from '../tools/lib/hash.mjs';

const root = join(import.meta.dirname, '..');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const packs = readdirSync(join(root, 'packs'))
  .filter((tag) => existsSync(join(root, 'packs', tag, 'weapons-manifest.json')))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

test('the newest weapons manifest and weapons/ describe the same shapes, byte for byte', () => {
  assert.ok(packs.length > 0);
  const { shapes } = json(`packs/${packs.at(-1)}/weapons-manifest.json`);
  const housings = json('weapons/housings.json');
  const ids = new Set(shapes.map((s) => s.id));
  for (const { id, sourceHash } of shapes) {
    if (housings[id]) {
      const { face } = housings[id];
      assert.ok(ids.has(face), `${id} is built around ${face}, which is not in the pack`);
      continue;
    }
    assert.equal(sha256(readFileSync(join(root, 'weapons', `${id}.sculta`))), sourceHash, id);
  }
  const waiting = json('weapons/new.json').map((s) => s.id);
  assert.deepEqual(waiting.filter((id) => ids.has(id)), [], 'released, so no longer new');
  const listed = [...ids, ...waiting].filter((id) => !housings[id]).map((id) => `${id}.sculta`);
  assert.deepEqual(readdirSync(join(root, 'weapons')).filter((f) => f.endsWith('.sculta')).sort(), listed.sort());
  assert.deepEqual(Object.keys(housings).filter((id) => !ids.has(id)), []);
});
