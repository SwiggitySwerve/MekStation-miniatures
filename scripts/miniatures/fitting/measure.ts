// SPDX-License-Identifier: GPL-3.0-or-later
// How well a weapon shape stands on a point of a body, and what is good enough.
import type {
  IWeaponSeat,
  IWeaponShape,
} from '@/components/gameplay/miniatureSwaps/fittings';

import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  rotateDirection,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { seatedFrame } from '@/components/gameplay/miniatureSwaps/seatFrame';

import { loadShape } from './models';
import { CELL, samples, type ISample, type ISolid, type Point } from './solid';

/** A place on a body, before it has a name or weapons. */
export type IPlace = Omit<IWeaponSeat, 'id' | 'location' | 'style' | 'fits'>;

/** Shares are 0 to 1. */
export interface IMeasure {
  /** How tall it stands for the depth of its foot. */
  readonly tall: number;
  /** How far its aim is off level, as the length between the two directions. */
  readonly level: number;
  /** The upward part of its aim. */
  readonly up: number;
  readonly long: number;
  /** How far its tip is from where a level aim would put it. */
  readonly stray: number;
  /** The share of the weapon inside the body. */
  readonly buried: number;
  /** The share of its foot with armor under it. */
  readonly held: number;
  /** The share of its muzzle that looks into the body. */
  readonly blocked: number;
  readonly box: readonly [Point, Point];
}

/** The limits sit just outside 711 fits approved by eye: 98% of those are
 * inside each limit. */
export const LIMITS = {
  buried: 0.16,
  held: 0.8,
  blocked: 0.02,
  stray: 1.9,
  tall: 3.2,
} as const;

type Own = Partial<Omit<IMeasure, 'box'>>;

/** What the approved gun of a point does, others may do there as well: hang
 * down with the arm, stand tall, aim up where that gun is a long barrel too, or
 * be gripped by a hand, which no armor holds up. */
export function good(m: IMeasure, own: Own = {}): boolean {
  const aims =
    m.stray <= LIMITS.stray ||
    ((m.up < 0.05 || (own.long ?? 0) > 3) &&
      m.level <= (own.level ?? 0) + 0.02);
  return (
    aims &&
    m.held >= Math.min(LIMITS.held, (own.held ?? 1) - 0.05) &&
    m.buried <= Math.max(LIMITS.buried, own.buried ?? 0) &&
    m.blocked <= Math.max(LIMITS.blocked, own.blocked ?? 0) &&
    m.tall <= Math.max(LIMITS.tall, own.tall ?? 0)
  );
}

/** Lower is better. A loose base and a covered muzzle show most. */
export const badness = ({
  buried,
  held,
  blocked,
  stray,
  tall,
}: Omit<IMeasure, 'box'>): number =>
  0.15 * stray +
  0.2 * Math.max(0, tall - 1.2) +
  2 * Math.max(0, 1 - held) +
  3 * blocked +
  2 * Math.max(0, buried - 0.1) +
  0.2 * buried;

export interface ISampledShape {
  readonly all: readonly ISample[];
  readonly lo: Point;
  readonly hi: Point;
  readonly area: number;
}

export function sampled(all: readonly ISample[]): ISampledShape {
  const corner = (pick: typeof Math.min) =>
    [0, 1, 2].map((d) => pick(...all.map((s) => s.p[d]))) as Point;
  const area = all.reduce((n, s) => n + s.area, 0);
  return { all, lo: corner(Math.min), hi: corner(Math.max), area };
}

const cache = new Map<string, ISampledShape>();
/** The samples of a shape in its own axes, made once. */
export function shapeSamples(shape: IWeaponShape): ISampledShape {
  const have = cache.get(shape.id) ?? sampled(samples(loadShape(shape)));
  cache.set(shape.id, have);
  return have;
}

/** How far ahead of its muzzle a weapon needs a clear view. */
const REACH = 8.9;
const INTO: Readonly<Record<string, Point>> = {
  back: [0, -1, 0],
  bottom: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};

/** Nothing when no side of the weapon suits the point. */
export function measure(
  body: ISolid,
  seat: IPlace,
  shape: Pick<IWeaponShape, 'style' | 'contacts'>,
  tonnage: number,
  { all, lo, hi, area }: ISampledShape,
): IMeasure | undefined {
  const scale = gunFactors(shape.style, { tonnage }).across;
  const contact = shape.contacts.find((c) => seatedFrame(seat, [c], scale));
  if (!contact) return undefined;
  const frame = seatedFrame(seat, [contact], scale)!;
  const into = INTO[contact.face];
  const axis = into.findIndex((v) => v !== 0);
  const [ix, iy, iz] = rotateDirection(frame, into);
  const [fx, fy, fz] = frame.forward;
  const lo3 = [Infinity, Infinity, Infinity];
  const hi3 = [-Infinity, -Infinity, -Infinity];
  const foot = [Infinity, -Infinity];
  // This runs millions of times per body, so it makes no arrays.
  const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = rotation(frame);
  const [ox, oy, oz] = frame.origin;
  /** Whether the body is met along a direction, from one step to another. */
  const meets = (
    [x, y, z]: Point,
    [dx, dy, dz]: Point,
    from: number,
    to: number,
    step: number,
  ) => {
    for (let s = from; s <= to; s += step)
      if (body.at(x + s * dx, y + s * dy, z + s * dz)) return true;
    return false;
  };
  const w: Point = [0, 0, 0];
  const place = (x: number, y: number, z: number) => {
    w[0] = ox + (ax * x + bx * y + cx * z) * frame.scale;
    w[1] = oy + (ay * x + by * y + cy * z) * frame.scale;
    w[2] = oz + (az * x + bz * y + cz * z) * frame.scale;
  };
  const inward: Point = [ix, iy, iz];
  const ahead: Point = [fx, fy, fz];
  const nose = hi[1] - 0.15 * (hi[1] - lo[1]);
  let [buried, pad, held, front, blocked] = [0, 0, 0, 0, 0];
  for (const { p, area: a } of all) {
    place(p[0], p[1], p[2]);
    for (let d = 0; d < 3; d++) {
      if (w[d] < lo3[d]) lo3[d] = w[d];
      if (w[d] > hi3[d]) hi3[d] = w[d];
    }
    if (body.at(w[0], w[1], w[2])) buried += a;
    if (p[1] > nose) {
      front += a;
      if (meets(w, ahead, CELL, REACH, CELL)) blocked += a;
    }
    // The base is what lies just above the pad, laid flat on the pad's plane.
    const { point } = contact;
    if (Math.abs(p[axis] - point[axis]) < 0.3) {
      foot[0] = Math.min(foot[0], p[1]);
      foot[1] = Math.max(foot[1], p[1]);
      pad += a;
      place(
        axis === 0 ? point[0] : p[0],
        axis === 1 ? point[1] : p[1],
        axis === 2 ? point[2] : p[2],
      );
      if (meets(w, inward, 0, 0.5, CELL / 2)) held += a;
    }
  }
  const deep = Math.max(0.2, foot[1] - foot[0]);
  const level = Math.hypot(fx, fy - (seat.rear ? -1 : 1), fz);
  return {
    tall: axis === 1 ? 0 : (hi[axis] - lo[axis]) / deep,
    level,
    up: fz,
    long: hi[1] - lo[1],
    stray: level * (hi[1] - lo[1]) * scale,
    buried: buried / area,
    held: pad ? held / pad : 0,
    blocked: blocked / front,
    box: [lo3 as Point, hi3 as Point],
  };
}
