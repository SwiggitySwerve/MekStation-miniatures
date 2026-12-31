// SPDX-License-Identifier: GPL-3.0-or-later
// Builds the two models of each weapon shape from its source.
//   node harness/run.mjs tool scripts/miniatures/weapons/build.ts
//     --sculta FILE [--out DIR] [--check] [id ...]
// Without ids it builds every shape. --out writes the models and shapes.json,
// their rows for the game's weapons manifest. --check also compares released
// shapes with the game. Every build checks contacts, including new shapes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { IWeaponShape } from '@/components/gameplay/miniatureSwaps/fittings';

import { readArgs, runTool } from '../fitting/jobs';
import { shapes } from '../fitting/models';
import { touches } from './contacts';
import { buildHousing, type IHousing } from './housing';
import {
  buildWeapon,
  type IBuiltWeapon,
  type IWeaponFacts,
} from './modelFiles';
import { checkSculta, readScene, readSource, runSculta } from './sculta';

const WEAPONS = resolve(__dirname, '../../../weapons');
const read = (name: string): unknown =>
  JSON.parse(readFileSync(join(WEAPONS, name), 'utf8'));

export const housings = read('housings.json') as Readonly<
  Record<string, IHousing>
>;
/** Shapes the game does not have yet. */
export const newShapes = read('new.json') as readonly IWeaponFacts[];

async function fromSource(sculta: string, id: string): Promise<IBuiltWeapon> {
  const facts = [...shapes, ...newShapes].find((s) => s.id === id);
  if (!facts) throw Error(`No weapon ${id} in the game or in weapons/new.json`);
  const { sourceHash, script } = readSource(id);
  return buildWeapon(
    facts,
    sourceHash,
    readScene(await runSculta(sculta, script)),
  );
}

export function weaponFaults(
  { shape, surfaces }: Pick<IBuiltWeapon, 'shape' | 'surfaces'>,
  expected?: IWeaponShape,
): string[] {
  const loose = shape.contacts.filter((c) => !touches(surfaces, c));
  const wrong = loose.map((c) => `its ${c.face} contact is not on it`);
  if (expected && !isDeepStrictEqual(shape, expected))
    wrong.push('differs from the game');
  return wrong;
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(
    process.argv.slice(2),
    ['sculta', 'out'],
    ['check'],
  );
  const { out, check } = flag;
  if (!flag.sculta || !(out || check))
    throw Error('Name --sculta FILE, and --out DIR or --check');
  const sculta = resolve(flag.sculta);
  await checkSculta(sculta);
  const all = [...shapes, ...newShapes].map((s) => s.id);
  if (out) mkdirSync(resolve(out), { recursive: true });

  const rows: IWeaponShape[] = [];
  for (const id of slugs.length ? slugs : all) {
    const housing = housings[id];
    const built = housing
      ? buildHousing(id, housing, await fromSource(sculta, housing.face))
      : await fromSource(sculta, id);
    const { shape, files } = built;
    rows.push(shape);
    const expected = check ? shapes.find((s) => s.id === id) : undefined;
    const wrong = weaponFaults(built, expected);
    if (wrong.length) process.exitCode = 1;
    for (const what of wrong) console.log(`FAULT ${id}: ${what}`);
    if (!out) continue;
    writeFileSync(join(resolve(out), id + '.studio.glb'), files.studio);
    writeFileSync(join(resolve(out), id + '.board.glb'), files.board);
  }
  if (out)
    writeFileSync(
      join(resolve(out), 'shapes.json'),
      JSON.stringify(rows, null, 2) + '\n',
    );
  const count = (level: 'studio' | 'board') =>
    rows.reduce((n, s) => n + s[level].triangles, 0);
  console.log(
    `${rows.length} shapes built: ${count('studio')} triangles, ` +
      `${count('board')} on the battle map`,
  );
}

if (require.main === module) runTool(main);
