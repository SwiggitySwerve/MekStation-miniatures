// SPDX-License-Identifier: GPL-3.0-or-later
// Writes a weapon's solids as the two models the game draws: `studio` with
// every triangle, and `board` with fewer for the battle map.
import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';
import type { IWeaponShape } from '@/components/gameplay/miniatureSwaps/fittings';

import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment } from '../../../app/scripts/miniatures/convert';
import type { IPart, Paint } from './sculta';

import {
  type IBoardPart,
  simplifyBoardParts,
} from '../../../app/scripts/miniatures/boardParts';
import { hash } from '../../../app/scripts/miniatures/digest';
import { encodeMiniature } from '../../../app/scripts/miniatures/encode';
import { partition } from '../../../app/scripts/miniatures/partition';

export const PAINTS: Readonly<Record<Paint, MechPartMaterial>> = {
  armor: MechPartMaterial.Armor,
  trim: MechPartMaterial.Trim,
  metal: MechPartMaterial.Weapon,
  dark: MechPartMaterial.Frame,
  glass: MechPartMaterial.Eye,
  glow: MechPartMaterial.Glint,
};
const CREDIT = 'MekStation · CC BY-NC-SA 4.0';
const TREATMENT = {
  height: 100,
  waist: 0,
  forward: '+y',
  paint: [],
} satisfies IModelTreatment;

/** What a person says about a weapon. The rest is worked out. */
export type IWeaponFacts = Pick<
  IWeaponShape,
  'id' | 'name' | 'style' | 'contacts'
>;
export interface IBuiltWeapon {
  /** Its row in the game's weapons manifest. */
  readonly shape: IWeaponShape;
  readonly files: Readonly<Record<MiniatureLevel, Uint8Array>>;
  readonly surfaces: readonly IMiniatureSurface[];
}

type Corner = readonly [number, number, number];
const triangleArea = (a: Corner, b: Corner, c: Corner): number => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
};

/** Joins the equal corners of each solid, so light and reduction follow it. */
function weld(solids: readonly IPart[]) {
  const corners: Corner[] = [];
  const indices: number[] = [];
  const finishes: { group: MechPartGroup; material: MechPartMaterial }[] = [];
  const parts: IBoardPart[] = [];
  for (const { material, positions, indices: from } of solids) {
    const finish = { group: MechPartGroup.Lower, material: PAINTS[material] };
    const seen = new Map<string, number>();
    const ids = from.map((i) => {
      // Adding zero makes a negative zero plain.
      const [x, y, z] = [0, 1, 2].map((d) => positions[3 * i + d] + 0);
      const key = [x, y, z].join();
      let id = seen.get(key);
      if (id === undefined) {
        seen.set(key, (id = corners.length));
        corners.push([x, y, z]);
        finishes.push(finish);
      }
      return id;
    });
    const kept: number[] = [];
    for (let t = 0; t < ids.length; t += 3) {
      const [a, b, c] = ids.slice(t, t + 3);
      if (triangleArea(corners[a], corners[b], corners[c]) > 1e-12)
        kept.push(a, b, c);
    }
    for (const i of kept) indices.push(i);
    parts.push({ corners: Uint32Array.from(kept), fixed: false });
  }
  const mesh = {
    positions: Float32Array.from(corners.flat()),
    indices: Uint32Array.from(indices),
  };
  return { mesh, finishes, parts };
}

/** The smallest share of the triangles that keeps every solid whole. */
function boardIndices(
  { positions, indices }: ReturnType<typeof weld>['mesh'],
  parts: readonly IBoardPart[],
): Uint32Array {
  const total = indices.length / 3;
  for (const share of [0.22, 0.3, 0.4, 0.55, 0.75]) {
    const target = Math.max(120, Math.round(total * share));
    if (target >= total) break;
    try {
      return simplifyBoardParts(positions, parts, target);
    } catch (error) {
      if (!(error instanceof Error && /budget/.test(error.message)))
        throw error;
    }
  }
  return indices;
}

export function buildWeapon(
  { id, name, style, contacts }: IWeaponFacts,
  sourceHash: string,
  solids: readonly IPart[],
): IBuiltWeapon {
  const { mesh, finishes, parts } = weld(solids);
  const level = (which: MiniatureLevel) => {
    const indices =
      which === 'board' ? boardIndices(mesh, parts) : mesh.indices;
    const surfaces = partition({ ...mesh, indices }, TREATMENT, finishes);
    const identity = { id, sourceHash, level: which };
    const bytes = encodeMiniature(surfaces, { ...identity, credit: CREDIT });
    // The game must be able to read what was written.
    decodeSurfaces(bytes, identity);
    const triangles = surfaces.reduce((n, s) => n + s.indices.length / 3, 0);
    const facts = { sha256: hash(bytes), bytes: bytes.length, triangles };
    return { bytes, surfaces, facts };
  };
  const [studio, board] = [level('studio'), level('board')];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of studio.surfaces)
    positions.forEach((v, i) => {
      lo[i % 3] = Math.min(lo[i % 3], v);
      hi[i % 3] = Math.max(hi[i % 3], v);
    });
  const round = ([x, y, z]: readonly number[]): Corner => [
    +x.toFixed(4) + 0,
    +y.toFixed(4) + 0,
    +z.toFixed(4) + 0,
  ];
  return {
    shape: {
      id,
      name,
      style,
      sourceHash,
      contacts,
      box: [round(lo), round(hi)],
      studio: studio.facts,
      board: board.facts,
    },
    files: { studio: studio.bytes, board: board.bytes },
    surfaces: studio.surfaces,
  };
}
