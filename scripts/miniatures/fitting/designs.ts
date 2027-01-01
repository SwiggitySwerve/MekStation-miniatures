import type { IWeaponSeat } from '@/components/gameplay/miniatureSwaps/fittings';
// SPDX-License-Identifier: GPL-3.0-or-later
// The weapons that a body must be able to show: those of its stock designs,
// and every weapon type in turn in place of each of them.
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { automaticModel } from '@/components/gameplay/miniatureAssets/gallery';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  fitWeapons,
  type IWeaponFit,
} from '@/components/gameplay/miniatureSwaps/fitWeapons';

// MekStation's own reader of stock designs, until that tool moves here too.
import { stockMounts } from '../../../app/scripts/miniatures/mounts/checks';
import { galleryEntry, shapes } from './models';

export type Loadout = readonly IMiniatureMount[];
/** A name to show, and the weapons. */
export type Design = readonly [string, Loadout];

export const fitted = (
  seats: readonly IWeaponSeat[],
  loadout: Loadout,
  tonnage: number,
  choices?: Readonly<Record<string, string>>,
): IWeaponFit => fitWeapons(seats, loadout, tonnage, choices, shapes);

export async function stockDesigns(id: string): Promise<readonly Design[]> {
  const body = galleryEntry(id);
  const ids = body.variantIds.filter(
    (variant) => automaticModel(body, variant)?.id === id,
  );
  const designs: Design[] = [];
  for (const variant of new Set(ids)) {
    const mounts = await stockMounts(variant);
    designs.push([variant, mounts.filter((m) => weaponModuleStyle(m))]);
  }
  return designs;
}

/** One weapon of each type a player often swaps in: name and critical slots. */
const GUNS: Readonly<Record<string, readonly [string, number]>> = {
  'ac-2': ['AC/2', 1],
  'ac-5': ['AC/5', 4],
  'ac-10': ['AC/10', 7],
  'ac-20': ['AC/20', 10],
  'lb-10-x-ac': ['LB 10-X AC', 6],
  'ultra-ac-20': ['Ultra AC/20', 10],
  'gauss-rifle': ['Gauss Rifle', 7],
  ppc: ['PPC', 3],
  'er-ppc': ['ER PPC', 3],
  'small-laser': ['Small Laser', 1],
  'medium-laser': ['Medium Laser', 1],
  'large-laser': ['Large Laser', 2],
  'er-medium-laser': ['ER Medium Laser', 1],
  'er-large-laser': ['ER Large Laser', 2],
  'medium-pulse-laser': ['Medium Pulse Laser', 1],
  'large-pulse-laser': ['Large Pulse Laser', 2],
  'machine-gun': ['Machine Gun', 1],
  flamer: ['Flamer', 1],
  'lrm-5': ['LRM 5', 1],
  'lrm-10': ['LRM 10', 2],
  'lrm-15': ['LRM 15', 3],
  'lrm-20': ['LRM 20', 5],
  'srm-2': ['SRM 2', 1],
  'srm-4': ['SRM 4', 1],
  'srm-6': ['SRM 6', 2],
  'streak-srm-2': ['Streak SRM 2', 1],
  'narc-beacon': ['Narc Missile Beacon', 2],
  ams: ['Anti-Missile System', 1],
};
/** Slots to spare. The other locations have room for every weapon above. */
const ROOM: Readonly<Record<string, number>> = { Head: 1, 'Center Torso': 2 };

export interface ISwap {
  readonly design: string;
  readonly loadout: Loadout;
  /** The new weapon, one of the loadout. */
  readonly gun: IMiniatureMount;
  /** Where the weapon it replaces stood. */
  readonly seat: IWeaponSeat;
}

/** Every weapon type in turn in place of each weapon of one design: the one
 * that uses the most approved points, or the most points if none is. */
export function swapsOf(
  designs: readonly Design[],
  seats: readonly IWeaponSeat[],
  tonnage: number,
): ISwap[] {
  const approved = seats.some((s) => s.style);
  const rows = designs.map(([design, loadout]) => {
    const { weapons } = fitted(seats, loadout, tonnage);
    const own = weapons.filter((w) => !approved || w.seat.style).length;
    return { design, loadout, weapons, own };
  });
  const most = rows.reduce((a, b) => (b.own > a.own ? b : a));
  return most.weapons.flatMap(({ mount, seat }) =>
    Object.entries(GUNS)
      .filter(([, [, slots]]) => slots <= (ROOM[seat.location] ?? Infinity))
      .map(([equipmentId, [name]]) => {
        const gun: IMiniatureMount = {
          ...mount,
          instanceId: 'swap',
          equipmentId,
          name,
          category: undefined,
        };
        const loadout = most.loadout.map((m) =>
          m.instanceId === mount.instanceId ? gun : m,
        );
        return { design: most.design, loadout, gun, seat };
      }),
  );
}
