/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// The fitting tools on made-up boxes and on the committed data. No model files.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { automaticModel } from '@/components/gameplay/miniatureAssets/gallery';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { checkPoints } from '../fitting/check';
import { approved, fixesOf, readPoints, shapeIndex } from '../fitting/data';
import { stockDesigns, swapsOf } from '../fitting/designs';
import { everyBody, sharesOf } from '../fitting/jobs';
import { good, measure, sampled, type IPlace } from '../fitting/measure';
import { gameFiles } from '../fitting/merge';
import { armed, galleryEntry, modelId, shapes } from '../fitting/models';
import { withoutJoints } from '../fitting/sections';
import { samples, solid, type Point } from '../fitting/solid';
import { mirrored, mirrorPairs, reachOf, spots } from '../fitting/spots';
import { box } from './fittingBox.test-support';

const torso = box([-6, -5, 0], [6, 5, 12]);
const body = solid([torso]);
const barrel = sampled(samples([box([-0.8, 0, -0.8], [0.8, 4, 0.8])]));
const laser = {
  style: 'laser.s2',
  contacts: [{ face: 'back', point: [0, 0, 0] }],
} as const;
const onFront = (x: number, y: number): IPlace => ({
  face: 'front',
  origin: [x, y, 6],
});
const tryAt = (seat: IPlace, on = body) =>
  measure(on, seat, laser, 50, barrel)!;

describe('solid', () => {
  it('knows the inside of overlapping boxes from the outside', () => {
    const two = solid([torso, box([4, -5, 0], [10, 5, 12])]);
    expect([two.at(0, 0, 6), two.at(5, 0, 6), two.at(9, 0, 6)]).toEqual([
      true,
      true,
      true,
    ]);
    expect([two.at(11, 0, 6), two.at(0, 6, 6), two.at(0, 0, 13)]).toEqual([
      false,
      false,
      false,
    ]);
  });
});

describe('measure', () => {
  it('accepts a gun which stands on flat armor and looks ahead', () => {
    const m = tryAt(onFront(0, 5));
    expect(m.held).toBe(1);
    expect(m.blocked).toBe(0);
    expect(good(m)).toBe(true);
  });

  it.each([
    ['floats before the armor', onFront(0, 6.5), 'held'],
    ['hangs over an edge', onFront(6, 5), 'held'],
    ['sits deep in the body', onFront(0, 3), 'buried'],
  ] as const)('refuses a gun which %s', (_, seat, why) => {
    const m = tryAt(seat);
    expect(good(m)).toBe(false);
    expect(good({ ...m, [why]: why === 'held' ? 1 : 0 })).toBe(true);
  });

  it('refuses a gun which follows a steep slope and aims up', () => {
    // The front leans back by one in one.
    const positions = torso.positions.map((v, i, all) =>
      i % 3 === 1 && v > 0 ? v + 6 - all[i + 1] : v,
    );
    const normal: Point = [0, Math.SQRT1_2, Math.SQRT1_2];
    const seat = { ...onFront(0, 5), normal };
    const m = tryAt(seat, solid([{ ...torso, positions }]));
    expect([m.held, m.blocked]).toEqual([1, 0]);
    expect(good(m)).toBe(false);
    // Where the approved gun aims up as well, it may.
    expect(good(m, { level: m.level, long: 4 })).toBe(true);
  });

  it('refuses a gun which looks into the armor before it', () => {
    const wall = solid([torso, box([-6, 11, 0], [6, 13, 12])]);
    const m = tryAt(onFront(0, 5), wall);
    expect(m.blocked).toBe(1);
    expect(good(m)).toBe(false);
  });

  it('has no measure where no side of the gun suits the point', () => {
    const seat: IPlace = { face: 'top', origin: [0, 0, 12] };
    expect(measure(body, seat, laser, 50, barrel)).toBeUndefined();
  });
});

describe('sections', () => {
  it('leave the thin joint between a torso and its arm out of the torso', () => {
    const joint = box([6, -1, 8], [8, 1, 10]);
    const pod = box([-2, -1, 12.5], [0, 1, 14]);
    const arm = box([8, -2, 2], [12, 2, 11]);
    const kept = withoutJoints([torso, joint, pod], [arm]);
    expect(kept.map((s) => s.positions)).toEqual([
      torso.positions,
      pod.positions,
    ]);
  });
});

describe('spots', () => {
  const at = (location: string, rear = false) =>
    spots(body, [torso], location, rear).map((s) => s.seat);

  it('finds flat places on the front, the top and the outer side', () => {
    const left = at('Left Torso');
    expect(new Set(left.map((s) => s.face))).toEqual(
      new Set(['front', 'top', 'left']),
    );
    expect(left.filter((s) => s.face === 'front')[0].origin[1]).toBe(5);
    expect(new Set(at('Center Torso').map((s) => s.face))).toEqual(
      new Set(['front', 'top']),
    );
  });

  it('looks for rear guns on the back', () => {
    const [seat] = at('Center Torso', true);
    expect(seat).toMatchObject({ face: 'front', rear: true });
    expect(seat.origin[1]).toBe(-5);
  });

  it('mirrors a place and its directions', () => {
    const seat: IPlace = {
      face: 'left',
      origin: [-4, 1, 2],
      normal: [-1, 0, 0],
    };
    expect(mirrored(seat)).toEqual({
      face: 'right',
      origin: [4, 1, 2],
      normal: [1, 0, 0],
    });
    expect(mirrored(mirrored(seat))).toEqual(seat);
  });
});

describe('mirrorPairs', () => {
  it('pair each place once, also where two of one side lie close', () => {
    const places = (...xs: number[]) => xs.map((x) => onFront(x, 5));
    expect(mirrorPairs(places(-3, -3.2, -6), places(6, 3, 9))).toEqual([
      [0, 1],
      [2, 0],
    ]);
    expect(mirrorPairs(places(-3), places(3, 3.2))).toEqual([[0, 0]]);
  });
});

describe('reachOf', () => {
  it('runs from the shoulder to the hand, down or ahead', () => {
    const shoulder = box([-1, -1, 8], [1, 1, 10]);
    const down = reachOf([shoulder, box([-1, -1, 0], [1, 1, 8])]);
    const ahead = reachOf([shoulder, box([-1, 1, 8], [1, 9, 9])]);
    expect(down([0, 1, 9])).toBeLessThan(0.2);
    expect(down([0, 1, 1])).toBeGreaterThan(0.8);
    expect(ahead([0, 0, 10])).toBeLessThan(0.5);
    expect(ahead([0, 9, 8.5])).toBeGreaterThan(0.8);
  });
});

describe('the committed points', () => {
  it('name shapes and bodies of the game', () => {
    for (const { id, seats } of approved) {
      expect(galleryEntry(id).defaultModel).toBe(id);
      for (const seat of seats)
        for (const shape of seat.shapes)
          expect(shapes[shapeIndex(shape)].style).toBe(seat.style);
    }
  });

  it('are the stock points of every body in the game', () => {
    for (const { id, seats } of armed) {
      const stock = seats
        .filter((s) => s.style)
        .map(({ fits: _, ...seat }) => seat);
      const made = approved.find((b) => b.id === id)?.seats ?? [];
      expect(stock).toEqual(made.map(({ shapes: _, ...seat }) => seat));
    }
  });

  it('have fixes only for unarmed bodies and known shapes', () => {
    const dir = resolve(__dirname, '../../../weapons/points/fixes');
    const files = readdirSync(dir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const slug = file.replace(/\.json$/, '');
      const id = modelId(slug);
      const body = galleryEntry(id);
      expect(body.models.find((asset) => asset.id === id)?.unarmed).toBe(true);
      expect(
        body.variantIds.some(
          (design) => automaticModel(body, design)?.id === id,
        ),
      ).toBe(true);
      const { forbid = [], prefer = [], ...rest } = fixesOf(slug);
      expect(
        Object.keys(rest).filter((k) => !/^(add|reject)$/.test(k)),
      ).toEqual([]);
      for (const { at, shapes: names } of [...forbid, ...prefer]) {
        expect(at).toHaveLength(3);
        names.forEach(shapeIndex);
      }
    }
  });
});

describe('swaps', () => {
  const id = modelId('hunchback');
  const { seats } = armed.find((b) => b.id === id)!;

  it('put no large gun in a head or a center torso', async () => {
    const swaps = swapsOf(await stockDesigns(id), seats, 50);
    const at = (location: MechLocation) =>
      swaps.filter((s) => s.seat.location === location).map((s) => s.gun.name);
    expect(at(MechLocation.HEAD)).toContain('Medium Laser');
    expect(at(MechLocation.HEAD)).not.toContain('LRM 10');
    expect(at(MechLocation.RIGHT_TORSO)).toContain('Gauss Rifle');
  });

  it('replace one weapon and keep the others', async () => {
    const [{ loadout, gun }] = swapsOf(await stockDesigns(id), seats, 50);
    expect(loadout.filter((m) => m.instanceId === 'swap')).toEqual([gun]);
    expect(loadout.length).toBeGreaterThan(1);
  });
});

describe('check', () => {
  const id = modelId('hunchback');
  const points = armed.find((b) => b.id === id)!;

  it('finds no fault in the points of the game', async () => {
    const result = checkPoints(points, await stockDesigns(id));
    expect(result.designs).toBeGreaterThan(10);
    expect(result.choices).toBeGreaterThan(result.weapons);
    expect([...result.faults]).toEqual([]);
  });

  it('says which weapons lose their place without a point', async () => {
    const seats = points.seats.filter((s) => s.location !== MechLocation.HEAD);
    const designs = await stockDesigns(id);
    const result = checkPoints({ id, seats }, designs);
    expect(result.complete).toBeLessThan(checkPoints(points, designs).complete);
    expect([...result.notes.keys()].join()).toMatch(/not shown: .+, Head/);
  });
});

describe('a folder of points', () => {
  const folder = (...ids: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'points-'));
    ids.forEach((id, n) =>
      writeFileSync(join(dir, `${n}.json`), JSON.stringify({ id, seats: [] })),
    );
    return dir;
  };

  it('is refused when it is empty or names a body twice', () => {
    expect(readPoints(folder('a', 'b')).map((b) => b.id)).toEqual(['a', 'b']);
    expect(() => readPoints(folder())).toThrow('No points');
    expect(() => readPoints(folder('a', 'a'))).toThrow('Two files');
  });
});

describe('shares', () => {
  it.each([1, 2.5, 3, 4, 9])(
    'hold each of seven bodies once for %i jobs',
    (jobs) => {
      const slugs = [...'abcdefg'];
      const shares = sharesOf(slugs, jobs);
      expect(shares).toHaveLength(Math.min(Math.ceil(jobs), 7));
      expect(shares.flat().sort()).toEqual(slugs);
      const sizes = shares.map((s) => s.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    },
  );
});

describe('every body', () => {
  it('goes on after a failure and names only the bodies that failed', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const seen: string[] = [];
    const run = everyBody([...'abcd'], async (slug) => {
      seen.push(slug);
      if (slug === 'b') throw Error('broken');
      return slug !== 'c';
    });
    await expect(run).rejects.toThrow(/^Failed: b, c$/);
    expect(seen).toEqual([...'abcd']);
    log.mockRestore();
  });
});

describe('merge', () => {
  /** The formatter of the game changes only the white space. */
  const words = (text: string) => text.replace(/\s+/g, '');
  const inGame = (path: string) => words(readFileSync(path, 'utf8'));

  it('writes the files of the game again when nothing is new', () => {
    const files = gameFiles(armed);
    expect(files.size).toBe(armed.length + 3);
    const other = [...files].filter(([path, s]) => words(s) !== inGame(path));
    expect(other.map(([path]) => path)).toEqual([]);
  });

  it('adds a body to every list and leaves the other bodies alone', () => {
    // No mech has this id, so the game can never have points for it.
    const id = 'mech-without-points';
    const files = [...gameFiles([{ id, seats: armed[0].seats }])];
    const [[path, points], ...lists] = files;
    expect(path).toMatch(/\/points\/mech-without-points\.json$/);
    expect(JSON.parse(points)).toEqual({ id, seats: armed[0].seats });
    const ids = [...armed.map((b) => b.id), id].sort();
    expect(lists).toHaveLength(3);
    for (const [, text] of lists)
      expect(ids.filter((name) => !text.includes(name))).toEqual([]);
    expect(JSON.parse(lists[1][1])).toEqual(ids);
  });
});
