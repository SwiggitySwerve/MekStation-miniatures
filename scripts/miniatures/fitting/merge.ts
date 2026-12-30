// SPDX-License-Identifier: GPL-3.0-or-later
// Puts found points into a copy of the game's weapons manifest.
//   node harness/run.mjs tool scripts/miniatures/fitting/merge.ts
//     --from DIR --out FILE [slug ...]
// The other bodies of the game, and every shape, stay as they are. MekStation's
// own formatter (oxfmt) then lays the file out as in its repository.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { pick, plain, readPoints, type IBodyPoints } from './data';
import { readArgs, runTool } from './jobs';
import { game } from './models';

/** The manifest with these points in place of the game's own for their body. */
export function manifestWith(found: readonly IBodyPoints[]): typeof game {
  const bodies = new Map([...game.bodies, ...found].map((b) => [b.id, b]));
  const list = [...bodies.values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map(({ id, seats }) => ({ id, seats: seats.map(plain) }));
  return { ...game, bodies: list };
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(process.argv.slice(2), ['from', 'out']);
  if (!flag.from || !flag.out) throw Error('Name --from DIR and --out FILE');
  const found = pick(readPoints(flag.from), slugs);
  if (!found.length) throw Error('No points in ' + flag.from);
  const manifest = manifestWith(found);
  const { bodies } = manifest;
  writeFileSync(resolve(flag.out), JSON.stringify(manifest, null, 2) + '\n');
  const points = bodies.reduce((n, b) => n + b.seats.length, 0);
  console.log(
    `${found.length} bodies merged: ${bodies.length} bodies, ${points} points`,
  );
}

if (require.main === module) runTool(main);
