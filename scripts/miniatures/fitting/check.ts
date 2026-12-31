import type { IBodyPoints } from '@/components/gameplay/miniatureSwaps/fittings';
// SPDX-License-Identifier: GPL-3.0-or-later
// Tries points the way the game uses them, on every stock design and swap.
//   node harness/run.mjs tool scripts/miniatures/fitting/check.ts
//     [--from game|DIR] [--all-variants] [--jobs 4] [slug ...]
// It fails on what the game must never do: draw another weapon type's shape,
// change a second weapon when a player picks a shape, or let a pick run
// further into a neighbor. It also lists what a person should judge: weapons
// that are not shown, and pairs that do not match.
import type { IFittedWeapon } from '@/components/gameplay/miniatureSwaps/fitWeapons';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { Point } from './solid';

import { pick, readPoints } from './data';
import { fitted, stockDesigns, swapsOf, type Design } from './designs';
import { styleOf } from './finder';
import { everyBody, inShares, readArgs, runTool } from './jobs';
import { galleryEntry, slugOf } from './models';
import { apart, mirrored } from './spots';

export interface ICheck {
  readonly designs: number;
  readonly complete: number;
  readonly weapons: number;
  readonly swaps: number;
  readonly swapsShown: number;
  /** A visible replacement may leave one or more other weapons off. */
  readonly swapsComplete: number;
  readonly missingCompanions: number;
  readonly companionCases: number;
  readonly choices: number;
  readonly pairs: number;
  /** What a person should judge, with how often it happens. */
  readonly notes: ReadonlyMap<string, number>;
  /** What must not happen at all. */
  readonly faults: ReadonlyMap<string, number>;
}

type Box = readonly [Point, Point];
function boxOf({ shape, frame }: IFittedWeapon): Box {
  const [lo, hi] = shape.box;
  const corners = Array.from({ length: 8 }, (_, i) =>
    applyFrame(frame, [
      (i & 1 ? hi : lo)[0],
      (i & 2 ? hi : lo)[1],
      (i & 4 ? hi : lo)[2],
    ]),
  );
  const side = (choose: typeof Math.min) =>
    [0, 1, 2].map((d) => choose(...corners.map((c) => c[d]))) as Point;
  return [side(Math.min), side(Math.max)];
}
const depth = (a: Box, b: Box): number =>
  Math.min(
    ...[0, 1, 2].map(
      (d) => Math.min(a[1][d], b[1][d]) - Math.max(a[0][d], b[0][d]),
    ),
  );
/** Neighbors may touch by this much, as in the game. */
const TOUCH = 0.3;

const tally = () => {
  const count = new Map<string, number>();
  const add = (what: string) => count.set(what, (count.get(what) ?? 0) + 1);
  return { count, add };
};

export function checkPoints(
  { id, seats }: IBodyPoints,
  designs: readonly Design[],
  allVariants = false,
): ICheck {
  const { tonnage } = galleryEntry(id);
  const notes = tally();
  const faults = tally();
  let [complete, weapons, choices, pairs] = [0, 0, 0, 0];

  const tryChoices = (
    [design, loadout]: Design,
    base: readonly IFittedWeapon[],
  ) => {
    const boxes = base.map(boxOf);
    for (const [i, { mount, seat, shape, options }] of base.entries()) {
      if (options[0] !== shape) faults.add(`${design}: usual shape not first`);
      for (const option of options) {
        choices++;
        const at = `${design}: ${seat.id} ${option.id}`;
        if (option.style !== styleOf(mount)) faults.add(at + ': wrong type');
        const got = fitted(seats, loadout, tonnage, {
          [seat.id]: option.id,
        }).weapons;
        if (got[i]?.shape !== option) {
          faults.add(at + ': not drawn');
          continue;
        }
        const same = base.every(
          (w, k) =>
            k === i || (got[k]?.shape === w.shape && got[k].seat === w.seat),
        );
        if (!same || got.length !== base.length)
          faults.add(at + ': changes another weapon');
        const mine = boxOf(got[i]);
        const deeper = boxes.some(
          (box, k) =>
            k !== i &&
            depth(mine, box) > Math.max(TOUCH, depth(boxes[i], box)) + 1e-9,
        );
        if (deeper) faults.add(at + ': runs into a neighbor');
      }
    }
  };
  const comparePairs = (base: readonly IFittedWeapon[]) => {
    for (const a of base)
      for (const b of base) {
        if (a.seat.origin[0] >= b.seat.origin[0]) continue;
        if (a.mount.name !== b.mount.name) continue;
        const { origin } = mirrored(a.seat);
        if (apart(origin, b.seat.origin) > 0.6) continue;
        if (a.shape === b.shape) pairs++;
        else notes.add(`${a.seat.id} and ${b.seat.id} differ: ${a.mount.name}`);
      }
  };

  for (const design of designs) {
    const fit = fitted(seats, design[1], tonnage);
    weapons += fit.weapons.length + fit.leftOff.length;
    if (!fit.leftOff.length) complete++;
    for (const { name, location } of fit.leftOff)
      notes.add(
        `${allVariants ? design[0] + ': ' : ''}not shown: ${name}, ${location ?? 'no location'}`,
      );
    comparePairs(fit.weapons);
    tryChoices(design, fit.weapons);
  }
  const swaps = allVariants
    ? designs.flatMap((design) => swapsOf([design], seats, tonnage))
    : swapsOf(designs, seats, tonnage);
  let swapsShown = 0,
    swapsComplete = 0,
    missingCompanions = 0,
    companionCases = 0;
  for (const { design, gun, loadout, seat } of swaps) {
    const { weapons: drawn, leftOff } = fitted(seats, loadout, tonnage);
    const shown = drawn.some((w) => w.mount === gun);
    if (shown) swapsShown++;
    if (shown && !leftOff.length) {
      swapsComplete++;
      continue;
    }
    const at = `${gun.name}, ${seat.id} (${seat.face})`;
    if (!shown)
      notes.add(`${allVariants ? design + ': ' : ''}swap not shown: ${at}`);
    const companions = leftOff.filter((m) => m !== gun);
    if (companions.length) companionCases++;
    missingCompanions += companions.length;
    if (allVariants)
      for (const { name, location } of companions)
        notes.add(
          `${design}: ${at}, companion not shown: ${name}, ${location ?? 'no location'}`,
        );
  }
  return {
    designs: designs.length,
    complete,
    weapons,
    swaps: swaps.length,
    swapsShown,
    swapsComplete,
    missingCompanions,
    companionCases,
    choices,
    pairs,
    notes: notes.count,
    faults: faults.count,
  };
}

async function main(): Promise<void> {
  const { slugs, flag } = readArgs(
    process.argv.slice(2),
    ['from', 'jobs'],
    ['all-variants'],
  );
  const allVariants = !!flag['all-variants'];
  const from = flag.from ?? 'game';
  const bodies = pick(readPoints(from), slugs);
  const jobs = Number(flag.jobs ?? 4);
  const all = bodies.map((b) => slugOf(b.id));
  if (jobs > 1 && bodies.length > 1) {
    const args = ['--from', from];
    if (allVariants) args.push('--all-variants');
    return inShares(__filename, all, args, jobs);
  }
  return everyBody(all, async (slug) => {
    const [body] = pick(bodies, [slug]);
    const r = checkPoints(body, await stockDesigns(body.id), allVariants);
    const coverage = allVariants
      ? `${r.swapsShown} of ${r.swaps} replacements shown, ` +
        `${r.swapsComplete} complete loadouts, ` +
        `${r.missingCompanions} missing companions in ${r.companionCases} swaps`
      : `${r.swapsShown} of ${r.swaps} swaps shown`;
    const lines = [
      `${slug}: ${r.complete} of ${r.designs} designs complete, ` +
        `${r.weapons} weapons, ${coverage}, ` +
        `${r.choices} choices, ${r.pairs} pairs, ${r.faults.size} faults`,
      ...[...r.notes].map(([what, n]) => `  ${n} x ${what}`),
      ...[...r.faults].map(([what, n]) => `  FAULT ${n} x ${what}`),
    ];
    console.log(lines.join('\n'));
    return !r.faults.size;
  });
}

if (require.main === module) runTool(main);
