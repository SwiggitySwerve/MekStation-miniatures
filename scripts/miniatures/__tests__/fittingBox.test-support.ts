// SPDX-License-Identifier: GPL-3.0-or-later
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { Point } from '../fitting/solid';

const FACES = [
  [0, 2, 1, 1, 2, 3],
  [4, 5, 6, 5, 7, 6],
  [0, 1, 4, 1, 5, 4],
  [2, 6, 3, 3, 6, 7],
  [0, 4, 2, 2, 4, 6],
  [1, 3, 5, 3, 7, 5],
].flat();

/** A closed box whose triangles face outward. */
export function box(lo: Point, hi: Point): IMiniatureSurface {
  const corners = Array.from({ length: 8 }, (_, i) => [
    (i & 1 ? hi : lo)[0],
    (i & 2 ? hi : lo)[1],
    (i & 4 ? hi : lo)[2],
  ]);
  return {
    positions: Float32Array.from(corners.flat()),
    normals: new Float32Array(24),
    indices: Uint32Array.from(FACES),
    group: MechPartGroup.Upper,
    material: MechPartMaterial.Armor,
  };
}
