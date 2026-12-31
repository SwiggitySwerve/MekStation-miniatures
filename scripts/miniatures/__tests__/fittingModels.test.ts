/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// The finder on real models: it must agree with the points in the game.
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatedFrame } from '@/components/gameplay/miniatureSwaps/seatFrame';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { checkPoints } from '../fitting/check';
import { approved, reservesOf, shapeIndex } from '../fitting/data';
import { stockDesigns, swapsOf, type Design } from '../fitting/designs';
import { findPoints } from '../fitting/find';
import { Finder } from '../fitting/finder';
import { good, type IPlace } from '../fitting/measure';
import { armed, loadBody, modelId, shapes } from '../fitting/models';
import { isFlatOnDeck, Ranking, styles } from '../fitting/ranking';
import { sectionOf } from '../fitting/sections';
import { apart, mirrored, reachOf } from '../fitting/spots';
import { box } from './fittingBox.test-support';

const plainJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value));

/** @spec docs/miniature-weapon-mounts.md */
itWithModels.each(['panther', 'spider', 'wasp', 'archer'])(
  'keeps the points of the %s, and finds none missing',
  async (slug) => {
    const id = modelId(slug);
    const { seats } = armed.find((b) => b.id === id)!;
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
    const reserves = reservesOf('spider');
    expect(reserves.length).toBeGreaterThan(0);
    expect(seats.filter((s) => s.reserve)).toEqual(reserves);
    expect(new Set(seats.map((s) => s.origin.join())).size).toBe(seats.length);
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

/** The points for the stock designs of a body, without anyone's corrections. */
async function untouched(slug: string) {
  const id = modelId(slug);
  const body = loadBody(id);
  const finder = new Finder(body, [], {});
  finder.add(await stockDesigns(id), 7);
  finder.finish();
  const at = (location: string) =>
    finder.seats.filter((s) => s.location === location);
  return { body, seats: finder.seats, at };
}

itWithModels(
  'fills the hand first and matches arms which the pose holds apart',
  async () => {
    const { body, seats, at } = await untouched('battle-cobra');
    const [left, right] = [at('Left Arm'), at('Right Arm')];
    // Compact housings let the right arm carry all its guns near the hand.
    // The left must still exercise the ordering of both near and high points.
    for (const arm of [left, right]) {
      const toHand = reachOf(sectionOf(body, arm[0].location));
      const near = arm.map((s) => toHand(s.origin) >= 0.7);
      expect(near[0]).toBe(true);
      if (arm === left) expect(near).toContain(false);
      expect(near).toEqual([...near].sort().reverse());
    }
    expect(apart(mirrored(left[0]).origin, right[0].origin)).toBeGreaterThan(
      1.5,
    );
    const firsts = [left[0], right[0]].map((s) =>
      styles.map((style) => s.fits.find((i) => shapes[i].style === style)),
    );
    const both = styles.flatMap((style, k) => {
      const shared = left[0].fits.some(
        (i) => shapes[i].style === style && right[0].fits.includes(i),
      );
      return shared ? [[firsts[0][k], firsts[1][k]]] : [];
    });
    expect(both.length).toBeGreaterThan(5);
    for (const [l, r] of both) expect(l).toBe(r);

    // Arms of an earlier run keep the order of their shapes, matched or not.
    const again = new Finder(body, [], {});
    const other = { ...right[0], fits: [...right[0].fits].reverse() };
    again.keep(seats.map((s) => (s === right[0] ? other : s)));
    const kept = () => again.seats.find((s) => s.id === other.id)!.fits;
    const before = [...kept()];
    expect(before).not.toEqual(right[0].fits);
    again.finish();
    expect(kept()).toEqual(before);
  },
  60_000,
);

itWithModels(
  'gives the left and right torso mirrored first points',
  async () => {
    const { at } = await untouched('griffin-iic');
    const [left, right] = [at('Left Torso')[0], at('Right Torso')[0]];
    expect(apart(mirrored(left).origin, right.origin)).toBeLessThan(0.5);
  },
  60_000,
);

itWithModels(
  'puts the main arm gun on the front of the arm, not on its side',
  async () => {
    const { at } = await untouched('dragon-fire');
    expect(at('Left Arm')[0].face).toBe('front');
  },
  60_000,
);

itWithModels(
  'gives equal arms mirrored first points',
  async () => {
    const { at } = await untouched('fafnir');
    const [left, right] = [at('Left Arm')[0], at('Right Arm')[0]];
    expect(apart(mirrored(left).origin, right.origin)).toBeLessThan(0.5);
  },
  60_000,
);

itWithModels(
  'lets a hand point which only the swaps need come first',
  async () => {
    const { body, seats } = await untouched('salamander');
    const designs = await stockDesigns(body.id);
    const swaps = swapsOf(designs, seats, body.tonnage).map(
      ({ gun, loadout }): Design => [gun.name, loadout],
    );
    const toHand = reachOf(sectionOf(body, 'Left Arm'));
    const first = (finished: boolean) => {
      const finder = new Finder(body, [], {});
      finder.keep(seats, finished);
      finder.add(swaps, 2);
      const arm = finder.seats.find((s) => s.location === 'Left Arm')!;
      return toHand(arm.origin);
    };
    expect(first(false)).toBeGreaterThanOrEqual(0.7);
    // A finished body keeps its order.
    expect(first(true)).toBeLessThan(0.7);
  },
  60_000,
);

itWithModels(
  'chooses no point for a shape which a reviewer ruled out there',
  async () => {
    const { body, at } = await untouched('hellhound');
    const [first] = at('Left Arm');
    const designs = await stockDesigns(body.id);
    const all = first.fits.map((i) => shapes[i]);
    const missiles = all.filter((s) => s.style.startsWith('missile'));
    expect(missiles.length).toBeGreaterThan(0);
    for (const out of [all, missiles]) {
      const names = out.map((s) => s.id);
      const fixes = { forbid: [{ at: first.origin, shapes: names }] };
      // By place: the point there may well get another name.
      const ruledOut = ({ seats }: Finder) =>
        seats
          .filter((s) => apart(s.origin, first.origin) < 0.5)
          .flatMap((s) => s.fits.filter((i) => names.includes(shapes[i].id)));
      const finder = new Finder(body, [], fixes);
      finder.add(designs, 7);
      finder.finish();
      expect(finder.leftOff(designs)).toEqual([]);
      expect(ruledOut(finder)).toEqual([]);

      // Nor do they come back with the points of the first stage.
      const next = new Finder(body, [], fixes);
      next.keep([first]);
      expect(ruledOut(next)).toEqual([]);
    }
  },
  60_000,
);

itWithModels(
  'puts a preferred shape first at its place, and reports one it cannot',
  async () => {
    const { body, at } = await untouched('hellhound');
    const [seat] = at('Left Arm');
    // Pick a real alternative. The last shape in the pack may already be
    // the only shape of its style that fits here.
    const last = seat.fits.findLast(
      (i) => seat.fits.find((j) => shapes[j].style === shapes[i].style) !== i,
    )!;
    const shapeIds = [shapes[last].id];
    const far: [number, number, number] = [99, 99, 99];
    const finder = new Finder(body, [], {
      prefer: [
        { at: seat.origin, shapes: shapeIds },
        { at: far, shapes: shapeIds },
      ],
    });
    finder.keep([seat]);
    expect(finder.seats[0].fits[0]).not.toBe(last);
    expect(finder.finish()).toEqual([`no point at 99,99,99: ${shapeIds[0]}`]);
    expect(finder.seats[0].fits[0]).toBe(last);
  },
  60_000,
);

itWithModels(
  'gives a finished body points for the stock weapons it lacks',
  async () => {
    // The head lasers are on designs whose weapons no swap tries.
    const id = modelId('battlemaster');
    const designs = await stockDesigns(id);
    const all = armed.find((b) => b.id === id)!.seats;
    // Rebuild from ordinary points. Removing only the head reserve would
    // leave a gap in the ordered list of declared reserves.
    const old = all.filter((s) => !s.reserve && s.location !== 'Head');
    const complete = (seats: typeof all) =>
      checkPoints({ id, seats }, designs).complete;
    expect(complete(old)).toBeLessThan(designs.length);
    const { seats } = findPoints('battlemaster', designs, old);
    expect(complete(seats)).toBe(designs.length);
    // The others stay where they are, and keep their usual shapes.
    const kept = seats.filter((s) => old.some((o) => o.id === s.id));
    expect(plainJson(kept)).toEqual(old);
  },
  60_000,
);

itWithModels(
  'puts the first chest and head guns in the middle',
  async () => {
    const { at } = await untouched('turkina');
    for (const place of ['Center Torso', 'Head'])
      expect(Math.abs(at(place)[0].origin[0])).toBeLessThan(0.1);
  },
  60_000,
);

itWithModels(
  'keeps a head gun off the frame of the window',
  async () => {
    const { body, at } = await untouched('mauler');
    const ranking = new Ranking(body);
    const [head] = at('Head');
    expect(ranking.toWindow(head.origin)).toBeGreaterThan(0.8);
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
    expect(seats.filter((s) => s.reserve)).toEqual(reservesOf('goliath'));
    expect(new Set(seats.map((s) => s.id)).size).toBe(seats.length);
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

/** @spec docs/miniature-weapon-mounts.md */
itWithModels(
  'keeps mortars upright on the chest and deck, even after a previous run',
  () => {
    const surfaces = [box([-6, -5, 0], [6, 5, 12])];
    const finder = new Finder({ id: 'box', surfaces, tonnage: 50 }, [], {});
    const mortar = shapeIndex('artillery-mortar-box');
    const plate = shapeIndex('artillery-mortar-plate');
    const gun = shapeIndex('artillery-short-cradle');
    const point = (
      face: IPlace['face'],
      origin: IPlace['origin'],
      fits: number[] = [],
    ) => ({
      id: face,
      location: MechLocation.CENTER_TORSO,
      face,
      origin,
      fits,
    });
    // The left side inherits a bad fit. The right has no previous choice.
    finder.keep([
      point('front', [0, 5, 6]),
      point('top', [0, 0, 12]),
      point('left', [-6, 0, 6], [mortar, gun]),
      point('right', [6, 0, 6]),
      point('bottom', [0, 0, 0], [mortar]),
    ]);
    const [, deck, left] = finder.seats;
    const faces = (i: number) =>
      finder.seats.filter((s) => s.fits.includes(i)).map((s) => s.face);
    expect(seatedFrame(deck, shapes[mortar].contacts, 1)?.up[2]).toBe(1);
    expect(left.fits).toContain(gun);
    expect(faces(plate)).toEqual(['front']);
    expect(faces(mortar)).toEqual(['front', 'top']);
  },
);

/** @spec docs/miniature-weapon-mounts.md */
itWithModels('keeps only mortars whose seated tubes clear the horizon', () => {
  const arm = armed
    .find((b) => b.id === modelId('whitworth'))!
    .seats.find((s) => s.id === 'right-arm-1')!;
  const mortar = shapeIndex('artillery-mortar-box');
  const plate = shapeIndex('artillery-mortar-plate');
  const gun = shapeIndex('artillery-short-cradle');
  const slope = (20 * Math.PI) / 180;
  const kept = (
    id: string,
    face: IPlace['face'],
    normal: IPlace['normal'],
  ) => ({
    id,
    location: arm.location,
    face,
    origin: arm.origin,
    normal,
    fits: [mortar, plate, gun],
  });
  const finder = new Finder(loadBody(modelId('whitworth')), [], {});
  finder.keep([
    kept(arm.id, arm.face, arm.normal),
    kept('slope', 'front', [0, Math.cos(slope), -Math.sin(slope)]),
    kept('deck', 'top', [0, 0.5, Math.sqrt(0.75)]),
    kept('level', 'top', [0, 0, 1]),
  ]);
  const retained = (i: number) =>
    finder.seats.filter((s) => s.fits.includes(i)).map((s) => s.id);
  expect(retained(mortar)).toEqual(['slope', 'level']);
  expect(retained(plate)).toEqual([]);
  expect(retained(gun)).toEqual([arm.id, 'slope', 'deck', 'level']);
});

describe('the order of the shapes', () => {
  const id = modelId('marauder');
  const made = approved.find((b) => b.id === id)!.seats;
  const { seats: old } = armed.find((b) => b.id === id)!;
  const firstOf = (fits: readonly number[], style: string) =>
    fits.find((i) => shapes[i].style === style);

  /** @spec docs/miniature-weapon-mounts.md */
  itWithModels(
    'keeps a finished point in order when the preferred laser already leads its style',
    () => {
      const mech = modelId('atlas');
      const seat = armed
        .find((b) => b.id === mech)!
        .seats.find((s) => s.id === 'left-torso-x1')!;
      const laser = shapeIndex('laser-handheld-crest');
      expect(firstOf(seat.fits, shapes[laser].style)).toBe(laser);
      expect(seat.fits[0]).not.toBe(laser);
      const finder = new Finder(loadBody(mech), [], {
        prefer: [{ at: seat.origin, shapes: [shapes[laser].id] }],
      });
      finder.keep([seat]);
      expect(finder.finish()).toEqual([]);
      expect(finder.seats[0].fits.slice(0, seat.fits.length)).toEqual(
        seat.fits,
      );
    },
  );

  /** @spec docs/miniature-weapon-mounts.md */
  itWithModels('keeps the reviewed flat AC/20 on the Behemoth arm', () => {
    const mech = modelId('behemoth');
    const body = loadBody(mech);
    const seat = armed
      .find((b) => b.id === mech)!
      .seats.find((s) => s.id === 'left-arm-x2')!;
    const style = 'autocannon.s3.r20';
    const rebuild = (finished: boolean) => {
      const finder = new Finder(body, [], {});
      finder.keep([seat], finished);
      finder.finish();
      return firstOf(finder.seats[0].fits, style)!;
    };
    const flat = firstOf(seat.fits, style)!;
    expect(shapes[flat].id).toBe('additions-bulwark-ac20-breakwater');
    expect(isFlatOnDeck(seat.face, flat)).toBe(true);
    expect(shapes[rebuild(false)].id).toBe('ac-ac20-gauntlet');
    expect(rebuild(true)).toBe(flat);
  });

  itWithModels('puts a barrel before a flat port on a new deck point', () => {
    const finder = new Finder(loadBody(id), made, {});
    // A first pass which had them the other way around.
    finder.keep(
      old.map((s) => ({ ...s, fits: [...s.fits].reverse() })),
      false,
    );
    const flat = finder.seats.map((s) =>
      s.fits.map(
        (i) => +(shapes[i].style !== s.style && isFlatOnDeck(s.face, i)),
      ),
    );
    expect(Math.max(...flat.flat())).toBe(1);
    for (const list of flat) expect(list).toEqual([...list].sort());
  });

  itWithModels('matches a new twin unless the reviewer chose its shape', () => {
    const left = old.find((s) => s.id === 'left-arm-1')!;
    const right = old.find((s) => s.id === 'right-arm-1')!;
    const style = 'laser.s2';
    const shared = left.fits.filter(
      (i) => shapes[i].style === style && right.fits.includes(i),
    );
    expect(shared.length).toBeGreaterThanOrEqual(3);
    const [, kept, picked] = shared;
    const settled = {
      ...left,
      fits: [kept, ...left.fits.filter((i) => i !== kept)],
    };
    const pair = (prefer: boolean, both = false) => {
      const finder = new Finder(loadBody(id), made, {
        prefer: prefer
          ? [{ at: right.origin, shapes: [shapes[picked].id] }]
          : [],
      });
      finder.keep(both ? [settled, right] : [settled]);
      expect(finder.finish()).toEqual([]);
      return [left, right].map((seat) =>
        firstOf(finder.seats.find((s) => s.id === seat.id)!.fits, style),
      );
    };
    expect(pair(false)).toEqual([kept, kept]);
    expect(pair(true)).toEqual([kept, picked]);
    expect(pair(true, true)).toEqual([kept, picked]);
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
