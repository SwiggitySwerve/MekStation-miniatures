// SPDX-License-Identifier: GPL-3.0-or-later
// The points a person approved or corrected, and files of found points.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type {
  IBodyPoints,
  IWeaponSeat,
} from '@/components/gameplay/miniatureSwaps/fittings';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IPlace } from './measure';

import { armed, modelId, shapes, slugOf } from './models';

const POINTS = resolve(__dirname, '../../../weapons/points');

const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** A point made for a stock weapon, with the shapes a reviewer approved. */
export type IApprovedSeat = Omit<IWeaponSeat, 'fits'> & {
  readonly shapes: readonly string[];
};
export interface IApprovedBody {
  readonly id: string;
  readonly seats: readonly IApprovedSeat[];
}
export const approved = json(
  join(POINTS, 'approved.json'),
) as readonly IApprovedBody[];

/** A reviewer's corrections of one body. See weapons/points/README.md. */
export interface IFixes {
  readonly reject?: readonly FrameVec3[];
  readonly add?: readonly (IPlace & Pick<IWeaponSeat, 'location'>)[];
  readonly forbid?: readonly IChoice[];
  readonly prefer?: readonly IChoice[];
}
/** Weapon shapes for the point at a place. Not for a name: a correction can
 * give the name to another point. */
export interface IChoice {
  readonly at: FrameVec3;
  readonly shapes: readonly string[];
}
export function fixesOf(slug: string): IFixes {
  const file = join(POINTS, 'fixes', slug + '.json');
  return existsSync(file) ? (json(file) as IFixes) : {};
}

const places = new Map(shapes.map((s, i) => [s.id, i]));
export function shapeIndex(id: string): number {
  const i = places.get(id);
  if (i === undefined) throw Error('No weapon shape ' + id);
  return i;
}

/** A point with its fields in the order of the game's file. */
export const plain = (s: IWeaponSeat): IWeaponSeat => ({
  id: s.id,
  location: s.location,
  style: s.style,
  reserve: s.reserve,
  rear: s.rear,
  face: s.face,
  origin: s.origin,
  normal: s.normal,
  forward: s.forward,
  fits: s.fits,
});

/** A reserve is an added point with an exact, reviewed list of shapes. */
export function decodeReserves(id: string, source: unknown): IWeaponSeat[] {
  const body = source as IApprovedBody;
  if (body?.id !== id || !Array.isArray(body.seats) || !body.seats.length)
    throw Error('Invalid reserve points for ' + id);
  const vector = (v: FrameVec3) =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  return body.seats.map((point: IApprovedSeat) => {
    if (
      !point ||
      typeof point.id !== 'string' ||
      !point.id.trim() ||
      !Object.values(MechLocation).includes(point.location) ||
      !['front', 'left', 'right', 'top', 'bottom'].includes(point.face) ||
      !vector(point.origin) ||
      (point.normal !== undefined && !vector(point.normal)) ||
      (point.forward !== undefined && !vector(point.forward)) ||
      (point.rear !== undefined && point.rear !== true) ||
      'style' in point ||
      'reserve' in point ||
      'fits' in point ||
      !Array.isArray(point.shapes) ||
      !point.shapes.length ||
      new Set(point.shapes).size !== point.shapes.length
    )
      throw Error('Invalid reserve point on ' + id + ': ' + point?.id);
    const { shapes: names, ...seat } = point;
    return plain({ ...seat, reserve: true, fits: names.map(shapeIndex) });
  });
}

export function reservesOf(slug: string): IWeaponSeat[] {
  const file = join(POINTS, 'reserves', slug + '.json');
  return existsSync(file) ? decodeReserves(modelId(slug), json(file)) : [];
}

export function sameOrigin(a: IPlace, b: IPlace): boolean {
  return a.origin.every((v, i) => v === b.origin[i]);
}

/** The game keeps reserves last, in the order of their source file. */
export function appendReserves(
  old: readonly IWeaponSeat[],
  reserves: readonly IWeaponSeat[],
): IWeaponSeat[] {
  const seats = old.filter((s) => !s.reserve);
  for (const seat of reserves) {
    if (seats.some((s) => s.id === seat.id || sameOrigin(s, seat)))
      throw Error('Duplicate reserve point ' + seat.id);
    seats.push(seat);
  }
  for (const [i, seat] of old.entries()) {
    if (
      !seats[i] ||
      JSON.stringify(plain(seat)) !== JSON.stringify(plain(seats[i]))
    )
      throw Error('Reserve points disagree at ' + seat.id);
  }
  return seats;
}

/** The points of the game, or of a folder which `find` wrote. */
export function readPoints(from: string): readonly IBodyPoints[] {
  if (from === 'game') return armed;
  const files = readdirSync(resolve(from)).filter((f) => f.endsWith('.json'));
  const found = files.sort().map((f) => json(resolve(from, f)) as IBodyPoints);
  if (!found.length) throw Error('No points in ' + from);
  if (new Set(found.map((b) => b.id)).size < found.length)
    throw Error('Two files for one body in ' + from);
  return found;
}
export function writePoints(dir: string, { id, seats }: IBodyPoints): void {
  const file = resolve(dir, slugOf(id) + '.json');
  writeFileSync(file, JSON.stringify({ id, seats: seats.map(plain) }) + '\n');
}

/** The named bodies of a set of points, or all of them. */
export function pick(
  bodies: readonly IBodyPoints[],
  slugs: readonly string[],
): readonly IBodyPoints[] {
  if (!slugs.length) return bodies;
  return slugs.map((slug) => {
    const body = bodies.find((b) => b.id === modelId(slug));
    if (!body) throw Error('No points for ' + slug);
    return body;
  });
}
