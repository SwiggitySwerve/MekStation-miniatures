/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// The finder on real models: it must agree with the points in the game.
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { checkPoints } from '../fitting/check';
import { approved } from '../fitting/data';
import { stockDesigns } from '../fitting/designs';
import { findPoints } from '../fitting/find';
import { Finder } from '../fitting/finder';
import { good } from '../fitting/measure';
import { game, loadBody, modelId, shapes } from '../fitting/models';
import { isFlatOnDeck, Ranking, styles } from '../fitting/ranking';
import { sectionOf } from '../fitting/sections';
import { apart, mirrored, reachOf } from '../fitting/spots';
import { box } from './fittingBox.test-support';

const plainJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value));

itWithModels.each(['panther', 'spider', 'wasp'])(
  'keeps the points of the %s, and finds none missing',
  async (slug) => {
    const id = modelId(slug);
    const { seats } = game.bodies.find((b) => b.id === id)!;
    const found = findPoints(slug, await stockDesigns(id), seats);
    expect(plainJson(found.seats)).toEqual(seats);
    expect(found.refused).toEqual([]);
  },
  60_000,
);

itWithModels(
  'finds the points of a body from its stock weapons alone',
  async () => {
    const id = modelId('spider');
    const designs = await stockDesigns(id);
    const { seats } = findPoints('spider', designs);
    const stock = approved.find((b) => b.id === id)!.seats;
    expect(seats.length).toBeGreaterThan(stock.length);
    expect(new Set(seats.map((s) => s.id)).size).toBe(seats.length);
    const { complete, faults } = checkPoints({ id, seats }, designs);
    expect(complete).toBe(designs.length);
    expect([...faults]).toEqual([]);
  },
  60_000,
);

itWithModels(
  'finds every point of a body nobody made points for',
  async () => {
    const id = modelId('hussar');
    expect(approved.some((b) => b.id === id)).toBe(false);
    const designs = await stockDesigns(id);
    const { seats } = findPoints('hussar', designs);
    expect(seats.every((s) => !s.style)).toBe(true);
    const { complete, faults } = checkPoints({ id, seats }, designs);
    expect(complete).toBe(designs.length);
    expect([...faults]).toEqual([]);
  },
  60_000,
);

itWithModels(
  'puts the arm guns of a stock design near the hand',
  async () => {
    const id = modelId('valkyrie');
    const body = loadBody(id);
    const finder = new Finder(body, [], {});
    finder.add(await stockDesigns(id), 7);
    const arms = finder.seats.filter((s) => s.location.endsWith('Arm'));
    expect(arms.length).toBeGreaterThan(1);
    for (const location of new Set(arms.map((s) => s.location))) {
      const toHand = reachOf(sectionOf(body, location));
      // The first point of an arm is the one its guns take first.
      const first = arms.find((s) => s.location === location)!;
      expect(toHand(first.origin)).toBeGreaterThan(0.5);
    }
  },
  60_000,
);

itWithModels(
  'finds points on the legs of a mech with four of them',
  async () => {
    const id = modelId('goliath');
    // The designs with guns in the front legs, but few others.
    const designs = (await stockDesigns(id)).filter(
      ([, loadout]) =>
        loadout.length < 8 &&
        loadout.some((m) => m.location?.startsWith('Front')),
    );
    expect(designs.length).toBeGreaterThan(0);
    const { seats } = findPoints('goliath', designs);
    const legs = seats.filter((s) => s.location.startsWith('Front'));
    expect(new Set(legs.map((s) => s.location)).size).toBe(2);
    // Left is left, and each leg takes the outer side of its own.
    for (const { location, origin, face } of legs) {
      const left = location.includes('Left');
      expect(origin[0] < 0).toBe(left);
      expect(face).not.toBe(left ? 'right' : 'left');
    }
    const { complete } = checkPoints({ id, seats }, designs);
    expect(complete).toBe(designs.length);
  },
  60_000,
);

describe('the order of the shapes', () => {
  const id = modelId('marauder');
  const made = approved.find((b) => b.id === id)!.seats;
  const { seats: old } = game.bodies.find((b) => b.id === id)!;
  const firstOf = (fits: readonly number[], style: string) =>
    fits.find((i) => shapes[i].style === style);

  itWithModels('puts a barrel before a flat port on a deck', () => {
    const finder = new Finder(loadBody(id), made, {});
    // An earlier run which had them the other way around.
    finder.keep(old.map((s) => ({ ...s, fits: [...s.fits].reverse() })));
    const flat = finder.seats.map((s) =>
      s.fits.map(
        (i) => +(shapes[i].style !== s.style && isFlatOnDeck(s.face, i)),
      ),
    );
    expect(Math.max(...flat.flat())).toBe(1);
    for (const list of flat) expect(list).toEqual([...list].sort());
  });

  itWithModels('gives both sides of a pair the same shapes', () => {
    const finder = new Finder(loadBody(id), made, {});
    const [left, right] = ['left-arm-1', 'right-arm-1'].map((name) =>
      finder.seats.findIndex((s) => s.id === name),
    );
    const mixed = finder.seats[left];
    finder.seats[left] = { ...mixed, fits: [...mixed.fits].reverse() };
    finder.finish();
    const [l, r] = [left, right].map((at) => finder.seats[at]);
    expect(apart(mirrored(l).origin, r.origin)).toBeLessThan(1.5);
    let compared = 0;
    for (const style of styles) {
      const both = l.fits.some(
        (i) => shapes[i].style === style && r.fits.includes(i),
      );
      if (style === l.style || style === r.style || !both) continue;
      compared++;
      expect(firstOf(l.fits, style)).toBe(firstOf(r.fits, style));
    }
    expect(compared).toBeGreaterThan(5);
  });

  itWithModels('prefers a shape that also suits the other side', () => {
    const body = loadBody(id);
    const seat = old.find((s) => s.id === 'left-torso-x1')!;
    const other = mirrored(seat);
    // A plate beside the other point leaves room for narrow shapes only.
    const [x, y, z] = other.origin;
    const plate = box([x + 1.2, y, z - 4], [x + 5, y + 6, z + 4]);
    const surfaces = [...body.surfaces, plate];
    const free = new Ranking(body).fits(seat, styles);
    const tight = new Ranking({ ...body, surfaces });
    const now = tight.fits(seat, styles);
    // The point itself is as it was: the same shapes stand well on it.
    expect([...now].sort()).toEqual([...free].sort());
    const suits = (i: number) => good(tight.tried(other, i)!);
    const changed = styles
      .map((style) => [firstOf(free, style)!, firstOf(now, style)!])
      .filter(([before, after]) => before !== after);
    expect(changed.some(([before]) => !suits(before))).toBe(true);
    expect(changed.every(([, after]) => suits(after))).toBe(true);
  });
});
