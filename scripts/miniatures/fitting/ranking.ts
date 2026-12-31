import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
// SPDX-License-Identifier: GPL-3.0-or-later
// Which weapon shapes stand well on a point of one body, best first.
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { SeatFace } from '@/components/gameplay/miniatureSwaps/seatFrame';

import {
  usualWeaponFaces,
  weaponFace,
} from '@/components/gameplay/miniatureSwaps/weaponFaces';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import {
  badness,
  good,
  measure,
  shapeSamples,
  type IMeasure,
  type IPlace,
} from './measure';
import { shapes, type IBody } from './models';
import { samples, solid, type ISolid, type Point } from './solid';
import { apart, mirrored } from './spots';

export const styles: readonly ModuleStyle[] = [
  ...new Set(shapes.map((s) => s.style)),
];
const family = (style: string): string => style.split('.')[0];
const isLauncher = (style: string): boolean => /missile|streak/.test(style);

const span = (i: number): readonly number[] => {
  const [lo, hi] = shapes[i].box;
  return hi.map((v, d) => v - lo[d]);
};
const usual = usualWeaponFaces(shapes);

// These tall housings clear the Archer's rear deck. Measure them on named
// reserves, but don't offer them on ordinary points during discovery.
const reserveOnly = new Set(['ac-ac2-pintle', 'pulse-watchlight']);
export const housingAllowed = (seat: IPlace, id: string): boolean =>
  !!seat.reserve || !reserveOnly.has(id);

/** What a face costs a weapon family, in the way the classic art carries it. */
const SMALL = { front: 0, side: 0.3, top: 0.5 };
const BEAM = { front: 0, side: 0.35, top: 0.5 };
const TUBES = { front: 0, side: 0.4, top: 0.1 };
const FACE: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  laser: BEAM,
  pulse: BEAM,
  'machine-gun': SMALL,
  flamer: SMALL,
  missile: TUBES,
  streak: TUBES,
  autocannon: { front: 0.05, side: 0, top: 0 },
  gauss: { front: 0.1, side: 0, top: 0 },
  ppc: { front: 0, side: 0.1, top: 0.1 },
};
export function faceCost(style: ModuleStyle, face: SeatFace): number {
  const side = face === 'left' || face === 'right' ? 'side' : face;
  return FACE[family(style)]?.[side] ?? 0.2;
}

/** A gun lying on a deck shows its barrel: a flat port belongs in a face which
 * looks ahead. */
export const isFlatOnDeck = (face: SeatFace, i: number): boolean =>
  face !== 'front' &&
  !isLauncher(shapes[i].style) &&
  span(i)[1] < 0.8 * span(i)[0];
/** A shape far larger than others of its kind only serves where they do not
 * fit. */
const bulky = (i: number): number => {
  const ratio = weaponFace(shapes[i]) / usual.get(shapes[i].style)!;
  return 0.6 * Math.max(0, Math.log(ratio) - 0.7);
};
/** Of one family it keeps the build of the gun it replaces: a long barrel for a
 * long barrel. */
function unlike(i: number, stock: number | undefined): number {
  if (stock === undefined) return 0;
  if (family(shapes[i].style) !== family(shapes[stock].style)) return 0;
  const other = span(stock);
  const off = span(i).map((v, d) => Math.abs(Math.log(v / other[d])));
  return Math.min(1.2, 0.35 * off.reduce((n, v) => n + v, 0));
}

type Tried = IMeasure & {
  /** The share of the windows it covers. */
  readonly hides: number;
};

export class Ranking {
  readonly cells: ISolid;
  private readonly windows: readonly Point[];
  private readonly memo = new Map<string, Tried | undefined>();

  constructor(private readonly body: IBody) {
    this.cells = solid(body.surfaces);
    const glass = body.surfaces.filter(
      (s) => s.material === MechPartMaterial.Eye,
    );
    this.windows = samples(glass, 0.6)
      .map(({ p }) => p)
      .filter((p) => p[1] > 0);
  }

  /** How far a place is from the nearest window. */
  toWindow(p: FrameVec3): number {
    return Math.min(...this.windows.map((q) => apart(p, q)));
  }

  private hides([lo, hi]: IMeasure['box']): number {
    if (!this.windows.length) return 0;
    const covered = this.windows.filter(
      ([x, y, z]) =>
        hi[1] > y + 0.3 && x > lo[0] && x < hi[0] && z > lo[2] && z < hi[2],
    );
    return covered.length / this.windows.length;
  }

  tried(seat: IPlace, i: number): Tried | undefined {
    const { face, origin, normal, forward, rear } = seat;
    const key = JSON.stringify([face, origin, normal, forward, rear, i]);
    if (!this.memo.has(key)) {
      const { tonnage } = this.body;
      const samplesOf = shapeSamples(shapes[i]);
      const m = measure(this.cells, seat, shapes[i], tonnage, samplesOf);
      this.memo.set(key, m && { ...m, hides: this.hides(m.box) });
    }
    return this.memo.get(key);
  }

  /** Both sides of a pair take the same shape: the one which stands well on
   * both. */
  private cost(seat: IPlace, i: number, level: number): number {
    const extra = (isFlatOnDeck(seat.face, i) ? 0.8 : 0) + bulky(i);
    // An aim as far off level as the approved gun's is no fault.
    const mark = (m: Tried) => {
      const share = Math.max(0, 1 - level / Math.max(m.level, 1e-6));
      return badness({ ...m, stray: m.stray * share }) + extra;
    };
    const own = mark(this.tried(seat, i)!);
    if (Math.abs(seat.origin[0]) <= 1) return own;
    const other = this.tried(mirrored(seat), i);
    if (!other) return own;
    return good(other, { level }) ? Math.max(own, mark(other)) : own + 0.5;
  }

  /** The shapes for a point, style by style, best first. The approved ones of
   * a stock point lead. */
  fits(
    seat: IPlace,
    wanted: readonly ModuleStyle[],
    stock: readonly number[] = [],
  ): number[] {
    const made = stock.flatMap((i) => this.tried(seat, i) ?? []);
    const most = (k: 'level' | 'tall' | 'buried' | 'blocked' | 'long') =>
      Math.max(...made.map((m) => m[k]));
    const own = made.length
      ? {
          held: Math.min(...made.map((m) => m.held)),
          level: most('level'),
          tall: most('tall'),
          buried: most('buried'),
          blocked: most('blocked'),
          long: most('long'),
        }
      : undefined;
    const hidden = Math.max(0, ...made.map((m) => m.hides)) + 0.03;
    return wanted.flatMap((style) => {
      const costs = shapes.flatMap((s, i): [number, number][] => {
        if (s.style !== style || stock.includes(i)) return [];
        if (!housingAllowed(seat, s.id)) return [];
        const m = this.tried(seat, i);
        if (!m || !good(m, own) || m.hides > hidden) return [];
        const cost = this.cost(seat, i, own?.level ?? 0) + unlike(i, stock[0]);
        return [[i, cost]];
      });
      costs.sort((a, b) => a[1] - b[1]);
      return [
        ...stock.filter((i) => shapes[i].style === style),
        ...costs.map(([i]) => i),
      ];
    });
  }
}
