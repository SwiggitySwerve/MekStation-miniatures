// SPDX-License-Identifier: GPL-3.0-or-later
// Flat, open places on the front, top and outer side of a section.
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { SeatFace } from '@/components/gameplay/miniatureSwaps/seatFrame';

import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import type { IPlace } from './measure';

import {
  samples,
  triangle,
  type IShell,
  type ISolid,
  type Point,
} from './solid';

export interface ISpot {
  readonly seat: IPlace;
  /** How far around the spot the armor stays flat, up to 2.8. */
  readonly flat: number;
}

const PER_FACE = 14;
const round = (v: number): number => +v.toFixed(4) + 0;
export const unit = (n: FrameVec3): Point => {
  const l = Math.hypot(...n);
  return n.map((v) => v / l) as Point;
};
export const apart = (a: FrameVec3, b: FrameVec3): number =>
  Math.hypot(...a.map((v, d) => v - b[d]));

const flip = ([x, y, z]: FrameVec3): Point => [-x + 0, y, z];
const otherFace = (face: SeatFace): SeatFace =>
  face === 'left' ? 'right' : face === 'right' ? 'left' : face;

/** The same place on the other side of the body. */
export const mirrored = (seat: IPlace): IPlace => ({
  face: otherFace(seat.face),
  origin: flip(seat.origin),
  ...(seat.normal ? { normal: flip(seat.normal) } : {}),
  ...(seat.forward ? { forward: flip(seat.forward) } : {}),
  ...(seat.rear ? { rear: true as const } : {}),
});

/** The places of two sides that lie mirrored, as pairs of their numbers. Each
 * place is in one pair at most, also where two of one side lie close. */
export function mirrorPairs(
  left: readonly IPlace[],
  right: readonly IPlace[],
): [number, number][] {
  const free = [...right.keys()];
  return left.flatMap((seat, l): [number, number][] => {
    const { origin } = mirrored(seat);
    const at = free.findIndex((r) => apart(origin, right[r].origin) < 0.5);
    return at < 0 ? [] : [[l, free.splice(at, 1)[0]]];
  });
}

/** Even samples with the way each one faces. No gun stands on a window. */
function facing(surfaces: readonly IShell[]): { p: Point; n: Point }[] {
  return surfaces
    .filter(
      ({ material }) =>
        material !== MechPartMaterial.Eye &&
        material !== MechPartMaterial.Glint,
    )
    .flatMap((s) => {
      const out: { p: Point; n: Point }[] = [];
      for (let t = 0; t < s.indices.length; t += 3) {
        const [a, b, c] = triangle(s, t);
        const u = b.map((v, i) => v - a[i]);
        const w = c.map((v, i) => v - a[i]);
        const n: Point = [
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ];
        if (Math.hypot(...n) < 1e-6) continue;
        const one = { ...s, indices: s.indices.subarray(t, t + 3) };
        for (const { p } of samples([one], 0.6)) out.push({ p, n: unit(n) });
      }
      return out;
    });
}

/** How far the armor around a place stays flat and open. */
function flatness(cells: ISolid, p: Point, n: Point): number {
  const off = (d: number, q: Point = p) =>
    cells.at(q[0] + d * n[0], q[1] + d * n[1], q[2] + d * n[2]);
  if (off(0.35) || off(0.8) || off(1.5) || !off(-0.35)) return 0;
  const e = unit(Math.abs(n[2]) < 0.9 ? [n[1], -n[0], 0] : [0, n[2], -n[1]]);
  const f = [
    n[1] * e[2] - n[2] * e[1],
    n[2] * e[0] - n[0] * e[2],
    n[0] * e[1] - n[1] * e[0],
  ];
  let flat = 0;
  for (let r = 0.4; r <= 2.8; r += 0.4) {
    let held = 0;
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      const q = p.map(
        (v, i) => v + r * (Math.cos(a) * e[i] + Math.sin(a) * f[i]),
      ) as Point;
      if (off(-0.35, q) && !off(0.4, q)) held++;
    }
    if (held < 10) break;
    flat = r;
  }
  return flat;
}

export function spots(
  cells: ISolid,
  section: readonly IShell[],
  location: string,
  rear: boolean,
): ISpot[] {
  const faces: [SeatFace, Point, number][] = [
    ['front', [0, rear ? -1 : 1, 0], 0.8],
    ['top', [0, 0, 1], 0.82],
  ];
  if (location.includes('Left')) faces.push(['left', [-1, 0, 0], 0.82]);
  if (location.includes('Right')) faces.push(['right', [1, 0, 0], 0.82]);
  const all = facing(section);
  // The middle of the chest or head, where a sample only comes close to it.
  const central = !/Left|Right/.test(location);
  if (central)
    for (const { p, n } of [...all])
      if (Math.abs(p[0]) < 0.5)
        all.push({ p: [0, p[1], p[2]], n: unit([0, n[1], n[2]]) });
  return faces.flatMap(([face, axis, least]) => {
    const found: ISpot[] = [];
    for (const { p, n } of all) {
      const lean = n[0] * axis[0] + n[1] * axis[1] + n[2] * axis[2];
      if (lean < least) continue;
      const flat = flatness(cells, p, n);
      if (flat < 0.4) continue;
      // A front that slopes much is aimed level instead.
      const sloped = lean < 0.9995 && (face !== 'front' || lean > 0.955);
      const seat: IPlace = {
        face,
        origin: p.map(round) as Point,
        ...(rear ? { rear: true as const } : {}),
        ...(sloped ? { normal: unit(n) } : {}),
      };
      found.push({ seat, flat });
    }
    const aside = ({ seat }: ISpot) => (central ? Math.abs(seat.origin[0]) : 0);
    found.sort((a, b) => b.flat - a.flat || aside(a) - aside(b));
    const kept: ISpot[] = [];
    for (const spot of found) {
      if (kept.length >= PER_FACE) break;
      if (kept.every((k) => apart(k.seat.origin, spot.seat.origin) > 1.7))
        kept.push(spot);
    }
    return kept;
  });
}

/** How far down an arm a place lies: 0 at the shoulder, 1 at the far end. An arm
 * may hang down or point ahead. */
export function reachOf(arm: readonly IShell[]): (p: FrameVec3) => number {
  const all = arm.flatMap((s) => samples([s], 0.6).map(({ p }) => p));
  const heights = all.map((p) => p[2]);
  const [lo, hi] = [Math.min(...heights), Math.max(...heights)];
  const top = all.filter((p) => p[2] > hi - 0.15 * (hi - lo));
  const shoulder = [0, 1, 2].map(
    (d) => top.reduce((n, p) => n + p[d], 0) / top.length,
  ) as Point;
  const end = Math.max(...all.map((p) => apart(p, shoulder)));
  return (p) => apart(p, shoulder) / end;
}
