/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// @spec docs/miniature-weapon-mounts.md
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  appendReserves,
  decodeReserves,
  plain,
  reservesOf,
  shapeIndex,
} from '../fitting/data';
import { stockDesigns } from '../fitting/designs';
import { addedPoints, findPoints } from '../fitting/find';
import { Finder } from '../fitting/finder';
import { gameFiles } from '../fitting/merge';
import { armed, GAME_POINTS, loadBody, modelId } from '../fitting/models';

const id = modelId('iron-cheetah');
const point = {
  id: 'left-torso-x3',
  location: MechLocation.LEFT_TORSO,
  face: 'top',
  origin: [-10.6904, -3.7267, 53.7246],
  normal: [0, 0.13179690742185057, 0.9912767399641917],
  shapes: ['ac-ac5-saddle', 'ac-ac5-lower'],
} as const;
const read = () => decodeReserves(id, { id, seats: [point] });

it('counts only new points when ordinary points were retained', () => {
  const [seat] = read();
  const kept = { ...seat, reserve: undefined };
  const extra = { ...kept, id: 'new' };
  expect(addedPoints([kept], [kept])).toBe(0);
  expect(addedPoints([kept, extra], [kept])).toBe(1);
  expect(addedPoints([kept, extra], undefined)).toBe(2);
});

itWithModels('applies reviewer exclusion zones to reserve locations', () => {
  const [seat] = read();
  const body = loadBody(id);
  const [x, y, z] = seat.origin;
  const atDistance = (d: number) =>
    new Finder(body, [], { reject: [[x + d, y, z]] }).checkReserves([seat]);
  expect(() => atDistance(1.19)).toThrow(/rejected.*left-torso-x3/);
  expect(() => atDistance(1.21)).not.toThrow();
});

it('keeps only the named shapes, in order, through repeat additions and merge', () => {
  const [seat] = read();
  const old = {
    ...seat,
    id: 'ordinary',
    origin: [1, 2, 3] as const,
    reserve: undefined,
  };
  expect(seat.fits).toEqual(point.shapes.map(shapeIndex));
  const seats = appendReserves([old], [seat]);
  expect(seats).toEqual([old, seat]);
  expect(appendReserves(seats, [seat])).toEqual(seats);
  const json = gameFiles([{ id, seats }]).get(
    GAME_POINTS + '/' + id + '.json',
  )!;
  expect(JSON.parse(json).seats[1]).toEqual({ ...plain(seat), reserve: true });
  expect(JSON.parse(json).seats[0]).not.toHaveProperty('reserve');
});

it('rejects stale, duplicate and conflicting reserve definitions', () => {
  const [seat] = read();
  expect(() => decodeReserves(id, { id: 'other', seats: [point] })).toThrow();
  for (const change of [
    { shapes: [] },
    { shapes: ['unknown'] },
    { shapes: [point.shapes[0], point.shapes[0]] },
    { style: 'laser.s2' },
    { location: 'unknown' },
    { face: 'unknown' },
    { origin: [1, 2] },
    { normal: [NaN, 0, 1] },
  ])
    expect(() =>
      decodeReserves(id, { id, seats: [{ ...point, ...change }] }),
    ).toThrow();
  expect(() => appendReserves([], [seat, seat])).toThrow();
  expect(() =>
    appendReserves([{ ...seat, reserve: undefined }], [seat]),
  ).toThrow();
  expect(() =>
    appendReserves([{ ...seat, fits: [seat.fits[1]] }], [seat]),
  ).toThrow();
  expect(() => appendReserves([seat], [])).toThrow();
});

itWithModels(
  'checks the listed pads, facing and board fit without expanding them',
  () => {
    const [seat] = read();
    const finder = new Finder(loadBody(id), [], {});
    finder.checkReserves([seat]);
    expect(seat.fits).toEqual(point.shapes.map(shapeIndex));
    finder.keep([seat], false);
    finder.finish();
    expect(finder.seats).toEqual([seat]);
    expect(() =>
      finder.checkReserves([{ ...seat, origin: [0, 1000, 0] }]),
    ).toThrow();
    expect(() =>
      finder.checkReserves([{ ...seat, forward: [0, -1, 0] }]),
    ).toThrow();
    expect(() =>
      finder.checkReserves([
        { ...seat, face: 'bottom', fits: [shapeIndex('artillery-mortar-box')] },
      ]),
    ).toThrow();
  },
  60_000,
);

itWithModels(
  'corrects a sloping stock point before appending reserves and repeats exactly',
  async () => {
    const slug = 'clint';
    const body = armed.find((b) => b.id === modelId(slug))!;
    const mortar = shapeIndex('artillery-mortar-box');
    const old = body.seats
      .filter((s) => !s.reserve)
      .map((s) =>
        s.id === 'right-arm-1'
          ? { ...s, fits: [...new Set([...s.fits, mortar])] }
          : s,
      );
    expect(old.find((s) => s.id === 'right-arm-1')!.fits).toContain(mortar);
    const designs = await stockDesigns(body.id);
    const next = findPoints(slug, designs, old);
    expect(next.refused).toEqual([]);
    expect(next.seats.find((s) => s.id === 'right-arm-1')!.fits).not.toContain(
      mortar,
    );
    const reserves = reservesOf(slug);
    expect(reserves.length).toBeGreaterThan(0);
    expect(next.seats.slice(old.length)).toEqual(reserves);
    expect(findPoints(slug, designs, next.seats)).toEqual(next);
  },
  60_000,
);
