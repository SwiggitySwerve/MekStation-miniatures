// SPDX-License-Identifier: GPL-3.0-or-later
// Draws bodies with their weapons as the game would, to be judged by eye.
//   node harness/run.mjs tool scripts/miniatures/fitting/draw.ts --out DIR
//     [--from game|DIR] [--show stock|all|swaps] [--jobs 4] [slug ...]
// `stock` shows each stock shape at each point it uses. It keeps every
// incomplete loadout and draws one row for an otherwise unarmed body.
// `all` draws every design. `swaps` samples heavy guns and launchers on deck
// and side mounts. Orange marks approved points and pink marks added points.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import type { IBodyPoints } from '@/components/gameplay/miniatureSwaps/fittings';
import type { IFittedWeapon } from '@/components/gameplay/miniatureSwaps/fitWeapons';

import { pick, readPoints } from './data';
import { fitted, stockDesigns, swapsOf, type Design } from './designs';
import { perBody, readArgs, runTool } from './jobs';
import { loadBody, slugOf } from './models';
import { drawSheet, type IRow } from './sheet';

const PAGE = 6;

/** Show each shape on each point and retain every incomplete loadout.
 * A body without any modelled guns still needs one stock view for review. */
export function stockRows(rows: readonly IRow[]): IRow[] {
  const seen = new Set<string>();
  const key = (w: IFittedWeapon) => w.seat.id + ' ' + w.shape.id;
  const fresh = (row: IRow) =>
    row.weapons.filter((w) => !seen.has(key(w))).length;
  const rest = [...rows];
  const out: IRow[] = [];
  while (rest.length) {
    rest.sort((a, b) => fresh(b) - fresh(a));
    const next = rest.shift()!;
    if (!fresh(next) && !next.leftOff.length) continue;
    next.weapons.forEach((w) => seen.add(key(w)));
    out.push(next);
  }
  return out.length ? out : rows.slice(0, 1);
}

const HEAVY = [
  'AC/10',
  'AC/20',
  'ER PPC',
  'Gauss Rifle',
  'LRM 5',
  'LRM 20',
  'SRM 4',
];
/** Every other heavy gun on each of three points. Points on a front face are
 * seldom wrong, and the right arm shows what the left one does. */
export function swapsToDraw(
  seats: IBodyPoints['seats'],
  designs: readonly Design[],
  tonnage: number,
): Design[] {
  const all = swapsOf(designs, seats, tonnage).filter(
    ({ seat }) => seat.face !== 'front' && seat.location !== 'Right Arm',
  );
  const points = [...new Set(all.map((s) => s.seat.id))].slice(0, 3);
  return points.flatMap((point, i) =>
    HEAVY.filter((_, k) => (i + k) % 2 === 0).flatMap((name): Design[] => {
      const swap = all.find((s) => s.seat.id === point && s.gun.name === name);
      return swap
        ? [[`${swap.design}, ${name} on ${point}`, swap.loadout]]
        : [];
    }),
  );
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(process.argv.slice(2), [
    'out',
    'from',
    'show',
    'jobs',
  ]);
  const { from = 'game', show = 'stock' } = flag;
  if (!flag.out) throw Error('Name a folder for the pictures with --out');
  if (!['stock', 'all', 'swaps'].includes(show))
    throw Error('--show is stock, all or swaps');
  const out = resolve(flag.out);
  mkdirSync(out, { recursive: true });
  const bodies = pick(readPoints(from), slugs);
  const jobs = Number(flag.jobs ?? 4);
  if (jobs > 1 && bodies.length > 1) {
    const all = bodies.map((b) => slugOf(b.id));
    const args = ['--out', out, '--from', from, '--show', show];
    return perBody(__filename, all, args, jobs);
  }
  for (const { id, seats } of bodies) {
    const body = loadBody(id);
    const stock = await stockDesigns(id);
    const designs =
      show === 'swaps' ? swapsToDraw(seats, stock, body.tonnage) : stock;
    const rows = designs.map(([design, loadout]) => ({
      design,
      ...fitted(seats, loadout, body.tonnage),
    }));
    const drawn = show === 'stock' ? stockRows(rows) : rows;
    for (let p = 0; p * PAGE < drawn.length; p++) {
      const file = resolve(out, `${slugOf(id)}-${p + 1}.png`);
      await drawSheet(body, drawn.slice(p * PAGE, (p + 1) * PAGE), file);
    }
    console.log(`${slugOf(id)}: ${drawn.length} of ${rows.length} drawn`);
  }
}

if (require.main === module) runTool(main);
