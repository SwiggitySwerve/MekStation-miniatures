// SPDX-License-Identifier: GPL-3.0-or-later
// The triangles of a body that belong to each hit location.
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { shellsOf } from '@/components/gameplay/miniatureHierarchy/meshShells';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import type { IBody } from './models';

import { triangle, type Point } from './solid';

const SECTIONS: Readonly<Record<string, readonly S[]>> = {
  Head: [S.HEAD],
  'Center Torso': [S.CENTER_TORSO],
  'Left Torso': [S.LEFT_TORSO],
  'Right Torso': [S.RIGHT_TORSO],
  'Left Arm': [S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
  'Right Arm': [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
  'Left Leg': [S.LEFT_THIGH, S.LEFT_SHIN, S.LEFT_FOOT],
  'Right Leg': [S.RIGHT_THIGH, S.RIGHT_SHIN, S.RIGHT_FOOT],
  'Center Leg': [S.CENTER_THIGH, S.CENTER_SHIN, S.CENTER_FOOT],
  'Front Left Leg': [S.FRONT_LEFT_THIGH, S.FRONT_LEFT_SHIN, S.FRONT_LEFT_FOOT],
  'Front Right Leg': [
    S.FRONT_RIGHT_THIGH,
    S.FRONT_RIGHT_SHIN,
    S.FRONT_RIGHT_FOOT,
  ],
  'Rear Left Leg': [S.REAR_LEFT_THIGH, S.REAR_LEFT_SHIN, S.REAR_LEFT_FOOT],
  'Rear Right Leg': [S.REAR_RIGHT_THIGH, S.REAR_RIGHT_SHIN, S.REAR_RIGHT_FOOT],
};

type Surfaces = readonly IMiniatureSurface[];
type Box = readonly [Point, Point];

const onlyTriangles = (
  surfaces: Surfaces,
  keeps: (surface: number, t: number) => boolean,
): IMiniatureSurface[] =>
  surfaces
    .map((s, k) => {
      const indices: number[] = [];
      for (let t = 0; t < s.indices.length; t += 3)
        if (keeps(k, t)) indices.push(...s.indices.subarray(t, t + 3));
      return { ...s, indices: Uint32Array.from(indices) };
    })
    .filter((s) => s.indices.length);

/** The box of each separate piece, by its number. */
function piecesOf(surfaces: Surfaces) {
  const { shells } = shellsOf(surfaces);
  const boxes = new Map<number, Box>();
  surfaces.forEach((s, k) =>
    shells[k].forEach((id, t) => {
      const [lo, hi] = boxes.get(id) ?? [
        [Infinity, Infinity, Infinity] as Point,
        [-Infinity, -Infinity, -Infinity] as Point,
      ];
      boxes.set(id, [lo, hi]);
      for (const corner of triangle(s, 3 * t))
        for (let d = 0; d < 3; d++) {
          lo[d] = Math.min(lo[d], corner[d]);
          hi[d] = Math.max(hi[d], corner[d]);
        }
    }),
  );
  return { shells, boxes };
}

/** A thin piece between torso and arm is the shoulder joint: no torso gun
 * stands on it. */
export function withoutJoints(surfaces: Surfaces, arm: Surfaces): Surfaces {
  const { shells, boxes } = piecesOf(surfaces);
  const arms = [...piecesOf(arm).boxes.values()];
  const meets = ([lo, hi]: Box) =>
    arms.some(([a, b]) =>
      [0, 1, 2].every(
        (d) => Math.min(hi[d], b[d]) - Math.max(lo[d], a[d]) > -0.3,
      ),
    );
  const joint = new Map(
    [...boxes].map(([id, box]) => [
      id,
      box[1][0] - box[0][0] < 3 && meets(box),
    ]),
  );
  return onlyTriangles(surfaces, (k, t) => !joint.get(shells[k][t / 3]));
}

export function sectionOf(body: IBody, location: string): Surfaces {
  // The center is what every other section leaves.
  if (location === 'Center Torso') {
    const others = Object.entries(SECTIONS)
      .filter(([name]) => name !== location)
      .flatMap(([, ids]) => ids);
    const turns = body.surfaces.some((s) => s.group === MechPartGroup.Upper);
    return segmentBodySurfaces(
      body.surfaces,
      others,
      body.cuts,
    ).surfaces.filter((s) => s.group === MechPartGroup.Upper || !turns);
  }
  let { surfaces } = body;
  // The box of a side torso takes in its arm, which goes first.
  if (location.endsWith('Torso')) {
    const arm = location.replace('Torso', 'Arm');
    surfaces = withoutJoints(
      segmentBodySurfaces(surfaces, SECTIONS[arm], body.cuts).surfaces,
      sectionOf(body, arm),
    );
  }
  // A section is what its removal takes away.
  const rest = segmentBodySurfaces(surfaces, SECTIONS[location], body.cuts);
  const key = (s: IMiniatureSurface, t: number) =>
    s.material +
    triangle(s, t)
      .map((corner) => corner.map((v) => v.toFixed(3)).join())
      .join('|');
  const left = new Set<string>();
  for (const s of rest.surfaces)
    for (let t = 0; t < s.indices.length; t += 3) left.add(key(s, t));
  return onlyTriangles(surfaces, (k, t) => !left.has(key(surfaces[k], t)));
}
