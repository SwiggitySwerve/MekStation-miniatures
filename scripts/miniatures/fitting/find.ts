// SPDX-License-Identifier: GPL-3.0-or-later
// Finds the connection points of bodies.
//   node harness/run.mjs tool scripts/miniatures/fitting/find.ts --out DIR
//     [--keep game|DIR|none] [--jobs 4] [slug ...]
// A body first gets the points for its stock designs, then those for weapons a
// player swaps in. It keeps the points it has in --keep, by default the game's,
// and only gets what they lack. Without names it takes every approved body.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import type { IWeaponSeat } from '@/components/gameplay/miniatureSwaps/fittings';

import {
  appendReserves,
  approved,
  fixesOf,
  readPoints,
  reservesOf,
  writePoints,
} from './data';
import { stockDesigns, swapsOf, type Design } from './designs';
import { Finder } from './finder';
import { perBody, readArgs, runTool } from './jobs';
import { loadBody, modelId, slugOf } from './models';

/** Points added per place: for the stock designs, and then for swaps. */
const STOCK = 7;
const SWAPS = 2;

/** The points of one body, and what a person should know about them. */
export function findPoints(
  slug: string,
  designs: readonly Design[],
  old?: readonly IWeaponSeat[],
): { readonly seats: readonly IWeaponSeat[]; readonly refused: string[] } {
  const id = modelId(slug);
  const body = loadBody(id);
  // Most bodies have none. Then every point is a measured one.
  const made = approved.find((b) => b.id === id)?.seats ?? [];
  const fixes = fixesOf(slug);
  const reserves = reservesOf(slug);
  // A previous reserve suffix must agree with its source. Rebuild ordinary
  // points separately so all their current fitting rules still apply.
  if (old?.some((s) => s.reserve)) appendReserves(old, reserves);
  const ordinary = old?.filter((s) => !s.reserve);
  const stage = (
    list: (seats: readonly IWeaponSeat[]) => readonly Design[],
    most: number,
    kept: readonly IWeaponSeat[] = [],
  ) => {
    const finder = new Finder(body, made, fixes, reserves);
    finder.keep(kept, !!old);
    finder.add(list(finder.seats), most);
    const refused = finder.finish();
    return { finder, refused };
  };
  // Also a body in the game gets points for the stock weapons it lacks.
  const before = stage(() => designs, STOCK, ordinary).finder.seats;
  const swaps = (seats: readonly IWeaponSeat[]) =>
    swapsOf(designs, seats, body.tonnage).map(
      ({ gun, loadout }): Design => [gun.name, loadout],
    );
  const { finder, refused } = stage(swaps, SWAPS, before);
  finder.checkReserves(reserves);
  const seats = reserves.length
    ? appendReserves(finder.seats, reserves)
    : finder.seats;
  return { seats, refused };
}

/** With no previous file, only hand-approved stock points predate this run. */
export function addedPoints(
  seats: readonly IWeaponSeat[],
  old?: readonly IWeaponSeat[],
): number {
  return old ? seats.length - old.length : seats.filter((s) => !s.style).length;
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(process.argv.slice(2), [
    'out',
    'keep',
    'jobs',
  ]);
  if (!flag.out) throw Error('Name a folder for the points with --out');
  const out = resolve(flag.out);
  mkdirSync(out, { recursive: true });
  const all = slugs.length ? slugs : approved.map((b) => slugOf(b.id));
  const keep = flag.keep ?? 'game';
  const jobs = Number(flag.jobs ?? 4);
  if (jobs > 1 && all.length > 1)
    return perBody(__filename, all, ['--out', out, '--keep', keep], jobs);
  const kept = keep === 'none' ? [] : readPoints(keep);
  for (const slug of all) {
    const id = modelId(slug);
    const start = Date.now();
    const old = kept.find((b) => b.id === id)?.seats;
    const { seats, refused } = findPoints(slug, await stockDesigns(id), old);
    writePoints(out, { id, seats });
    const extra = addedPoints(seats, old);
    const seconds = ((Date.now() - start) / 1000).toFixed(1);
    console.log(
      `${slug}: ${seats.length} points, ${extra} added, ${seconds} s`,
    );
    for (const line of refused) console.log(`${slug}: does not fit: ${line}`);
  }
}

if (require.main === module) runTool(main);
