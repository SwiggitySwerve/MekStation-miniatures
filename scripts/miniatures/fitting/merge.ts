// SPDX-License-Identifier: GPL-3.0-or-later
// Writes found points as the files MekStation keeps.
//   node harness/run.mjs tool scripts/miniatures/fitting/merge.ts
//     --from DIR --out DIR [slug ...]
// The files have the paths of the game's repository, so the folder can be
// copied over a checkout of it. They are the points of the found bodies and the
// three lists of all bodies with points. Other bodies and every shape stay as
// they are. MekStation's own formatter (oxfmt) then lays the files out.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { IBodyPoints } from '@/components/gameplay/miniatureSwaps/fittings';

import { pick, plain, readPoints } from './data';
import { readArgs, runTool } from './jobs';
import {
  armed,
  GAME_LIST,
  GAME_MANIFEST,
  GAME_POINTS,
  manifest,
} from './models';

const pretty = (value: unknown): string =>
  JSON.stringify(value, null, 2) + '\n';

const importsOf = (ids: readonly string[]): string => `/**
 * The connection points of each body, one file per body, so the game loads
 * only those of the bodies it draws. The models repository writes this folder
 * (its \`merge\` tool). The imports are spelled out because the test cache and
 * the bundler follow them only then.
 * @spec docs/miniature-weapon-mounts.md
 */
export const BODY_POINTS: Readonly<
  Record<string, () => Promise<{ readonly default: unknown }>>
> = {
${ids.map((id) => `  '${id}': () => import('./${id}.json'),\n`).join('')}};
`;

/** What changes in the game with these points: path to text. */
export function gameFiles(
  found: readonly IBodyPoints[],
): ReadonlyMap<string, string> {
  const ids = [...new Set([...armed, ...found].map((b) => b.id))].sort();
  return new Map([
    ...found.map(({ id, seats }): [string, string] => [
      `${GAME_POINTS}/${id}.json`,
      pretty({ id, seats: seats.map(plain) }),
    ]),
    [`${GAME_POINTS}/index.ts`, importsOf(ids)],
    [GAME_LIST, pretty(ids)],
    [GAME_MANIFEST, pretty({ ...manifest, bodies: ids.map((id) => ({ id })) })],
  ]);
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(process.argv.slice(2), ['from', 'out']);
  if (!flag.from || !flag.out) throw Error('Name --from DIR and --out DIR');
  // Old points in the folder would be copied into the game with the new ones.
  if (existsSync(flag.out) && readdirSync(flag.out).length)
    throw Error(flag.out + ' is not empty');
  const found = pick(readPoints(flag.from), slugs);
  if (!found.length) throw Error('No points in ' + flag.from);
  const files = gameFiles(found);
  for (const [path, text] of files) {
    const file = resolve(flag.out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const points = found.reduce((n, b) => n + b.seats.length, 0);
  console.log(
    `${found.length} bodies with ${points} points, ${files.size} files written`,
  );
}

if (require.main === module) runTool(main);
