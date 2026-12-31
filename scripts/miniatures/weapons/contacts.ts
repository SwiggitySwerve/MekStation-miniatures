// SPDX-License-Identifier: GPL-3.0-or-later
// A contact is where a weapon touches the armor.
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IWeaponShape } from '@/components/gameplay/miniatureSwaps/fittings';

import { triangle } from '../fitting/solid';

type Contact = IWeaponShape['contacts'][number];

/** The way each contact faces: along which axis, and in which direction. */
const FACING: Readonly<Record<Contact['face'], readonly [number, number]>> = {
  back: [1, -1],
  bottom: [2, -1],
  left: [0, -1],
  right: [0, 1],
};
/** A weapon may lie on two rails or a rim, with a small gap between them. */
const GAP = 0.5;

/** Whether the weapon has a face toward the armor at the contact. */
export function touches(
  surfaces: readonly IMiniatureSurface[],
  { face, point }: Contact,
): boolean {
  const [axis, way] = FACING[face];
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  return surfaces.some((s) => {
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = triangle(s, t).map((p) =>
        p.map((x, d) => x - point[d]),
      );
      // The shares of the three corners at the contact, seen along the axis.
      const [p, q, r] = [
        b[u] * c[v] - b[v] * c[u],
        c[u] * a[v] - c[v] * a[u],
        a[u] * b[v] - a[v] * b[u],
      ].map((x) => way * x);
      const area = p + q + r;
      if (area < 1e-9 || Math.min(p, q, r) < -1e-6 * area) continue;
      const off = (p * a[axis] + q * b[axis] + r * c[axis]) / area;
      if (Math.abs(off) <= GAP) return true;
    }
    return false;
  });
}
