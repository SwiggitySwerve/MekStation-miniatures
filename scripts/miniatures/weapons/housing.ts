// SPDX-License-Identifier: GPL-3.0-or-later
// A boxed launcher is a launcher face with a housing and a short neck behind
// it. It can stand on a small point, lie on a deck or hang on a side.
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IWeaponShape } from '@/components/gameplay/miniatureSwaps/fittings';

import type { IPart, Paint } from './sculta';

import { hash } from '../../../app/scripts/miniatures/digest';
import { buildWeapon, type IBuiltWeapon, PAINTS } from './modelFiles';

/** A row of weapons/housings.json. */
export interface IHousing {
  /** The id of the launcher face. */
  readonly face: string;
  readonly depth: number;
}

const NECK = 0.7;
const paintOf = new Map(
  Object.entries(PAINTS).map(([name, m]) => [m, name as Paint]),
);

/** A box with cut corners at one place along the barrel. */
interface IRing {
  readonly y: number;
  readonly dx: number;
  readonly dz: number;
  readonly cut: number;
}

/** A closed solid between two or more rings, from the back to the front. */
function loft(rings: readonly IRing[], material: Paint): IPart {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const { y, dx, dz, cut } of rings) {
    positions.push(-dx + cut, y, -dz, dx - cut, y, -dz);
    positions.push(dx, y, -dz + cut, dx, y, dz - cut);
    positions.push(dx - cut, y, dz, -dx + cut, y, dz);
    positions.push(-dx, y, dz - cut, -dx, y, -dz + cut);
  }
  // Seen from outside, each triangle turns against the clock.
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < 8; i++) {
      const [a, b] = [8 * r + i, 8 * r + ((i + 1) % 8)];
      indices.push(a, a + 8, b, b, a + 8, b + 8);
    }
  const last = 8 * (rings.length - 1);
  for (let i = 1; i < 7; i++)
    indices.push(0, i, i + 1, last, last + i + 1, last + i);
  return { material, positions, indices };
}

/** Builds the launcher `id` from the finished `studio` model of its face. */
export function buildHousing(
  id: string,
  { depth }: IHousing,
  face: { shape: IWeaponShape; surfaces: readonly IMiniatureSurface[] },
): IBuiltWeapon {
  const { box, style } = face.shape;
  const [lo, hi] = box;
  const [width, height] = [hi[0] - lo[0], hi[2] - lo[2]];
  const middle = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const front = NECK + depth;
  const [dx, dz] = [width / 2 - 0.05, height / 2 - 0.05];
  const cut = Math.min(0.4, 0.28 * Math.min(width, height));
  const neck = {
    dx: Math.min(dx * 0.62, 1.05),
    dz: Math.min(dz * 0.7, 1.05),
    cut: 0.2,
  };
  const rim = { dx: dx + 0.12, dz: dz + 0.12, cut };
  const panel = face.surfaces.map(({ material, indices, positions }) => ({
    material: paintOf.get(material)!,
    indices: Array.from(indices),
    // The face sinks a little into the housing.
    positions: Array.from(positions, (v, i) =>
      i % 3 === 1 ? v - middle[1] + front - 0.05 : v - middle[i % 3],
    ),
  }));
  const back = {
    dx: dx - 0.35,
    dz: dz - Math.min(0.3, dz * 0.3),
    cut: cut * 0.6,
  };
  const solids: IPart[] = [
    loft(
      [
        { y: 0, ...neck },
        { y: NECK + 0.3, ...neck },
      ],
      'dark',
    ),
    loft(
      [
        { y: NECK, ...back },
        { y: NECK + 0.5, dx, dz, cut },
        { y: front, dx, dz, cut },
      ],
      'armor',
    ),
    loft(
      [
        { y: front - 0.75, ...rim },
        { y: front - 0.4, ...rim },
      ],
      'trim',
    ),
    ...panel,
  ];
  const half = +((NECK + 0.5 + front - 0.75) / 2).toFixed(4);
  const side = +rim.dx.toFixed(4);
  const contacts: IWeaponShape['contacts'] = [
    { face: 'back', point: [0, 0, 0] },
    { face: 'bottom', point: [0, half, -rim.dz.toFixed(4)] },
    { face: 'left', point: [-side, half, 0] },
    { face: 'right', point: [side, half, 0] },
  ];
  const facts = { id, name: 'Boxed launcher', style, contacts };
  return buildWeapon(facts, hash(Buffer.from(JSON.stringify(solids))), solids);
}
