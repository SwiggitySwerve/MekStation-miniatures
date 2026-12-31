// SPDX-License-Identifier: GPL-3.0-or-later
// Finds the connection points of one body. The approved points stay. It adds
// the fewest points that place the weapons of a list of designs, and lists
// every weapon shape that stands well on each point.
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type {
  IWeaponSeat,
  IWeaponShape,
} from '@/components/gameplay/miniatureSwaps/fittings';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  frameErrors,
  rotateDirection,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { modelledStyle } from '@/components/gameplay/miniatureSwaps/fitWeapons';
import { seatedFrame } from '@/components/gameplay/miniatureSwaps/seatFrame';

import type { IBody } from './models';

import { readSource } from '../weapons/sculta';
import {
  sameOrigin,
  shapeIndex,
  type IApprovedSeat,
  type IChoice,
  type IFixes,
} from './data';
import { fitted, type Design, type Loadout } from './designs';
import { badness, type IPlace } from './measure';
import { shapes } from './models';
import {
  faceCost,
  housingAllowed,
  isFlatOnDeck,
  Ranking,
  styles,
} from './ranking';
import { sectionOf } from './sections';
import { apart, mirrored, mirrorPairs, reachOf, spots, unit } from './spots';

// Sculta's raise_tubes rotates local +Y around X before the gun is seated.
// Read each source once so a revised housing cannot leave a stale angle here.
const tubeAxes = new Map<string, FrameVec3>();
function tubeAxis(id: string): FrameVec3 {
  const known = tubeAxes.get(id);
  if (known) return known;
  const turn =
    /^def raise_tubes\([^)]*\)=[^\n]*?\brot\((\d+(?:\.\d+)?),0,0\)/m.exec(
      readSource(id).script,
    );
  if (!turn) throw Error('Cannot read the mortar tube elevation of ' + id);
  const angle = (Number(turn[1]) * Math.PI) / 180;
  const axis: FrameVec3 = [0, Math.cos(angle), Math.sin(angle)];
  tubeAxes.set(id, axis);
  return axis;
}

/** @spec docs/miniature-weapon-mounts.md */
export function mortarAllowed(seat: IPlace, shape: IWeaponShape): boolean {
  if (shape.style !== 'artillery.mortar.s2.r4') return true;
  if (seat.face !== 'front' && seat.face !== 'top') return false;
  const frame = seatedFrame(seat, shape.contacts, 1);
  return !!frame && rotateDirection(frame, tubeAxis(shape.id))[2] >= 0;
}

export const styleOf = (m: IMiniatureMount): ModuleStyle | undefined => {
  const style = weaponModuleStyle(m);
  return style && modelledStyle(style, styles);
};
const across = (location: string): string =>
  location.includes('Left')
    ? location.replace('Left', 'Right')
    : location.replace('Right', 'Left');

/** Where a weapon must go: its location, and forward or to the rear. */
interface IWhere {
  readonly location: MechLocation;
  readonly rear: boolean;
}
const isAt = (m: IMiniatureMount, { location, rear }: IWhere): boolean =>
  m.location === location && !!m.isRearMounted === rear;
const seatIsAt = (s: IWeaponSeat, { location, rear }: IWhere): boolean =>
  s.location === location && !!s.rear === rear;

/** People put two in three arm guns beyond this share of the arm. */
const NEAR_HAND = 0.7;
const UPPER_ARM = 0.5;
const SAME_PLACE = 0.5;
/** The shapes a reviewer named for the point at this place. */
const chosen = (
  choices: readonly IChoice[] | undefined,
  { origin }: IPlace,
): readonly string[] =>
  (choices ?? []).flatMap((c) =>
    apart(c.at, origin) < SAME_PLACE ? c.shapes : [],
  );
const isOutside = (face: IPlace['face']): boolean =>
  face === 'left' || face === 'right';

interface ICandidate {
  readonly seat: IPlace;
  readonly fits: readonly number[];
  /** Lower is better. */
  readonly mark: number;
  used?: boolean;
}

export class Finder {
  readonly seats: IWeaponSeat[];
  private readonly ranking: Ranking;
  private readonly byHand: NonNullable<IFixes['add']>;
  /** The points of an earlier run. */
  private readonly kept = new Set<string>();
  /** Points of a finished body: their usual shapes stay. */
  private readonly settled = new Set<string>();
  /** Points whose order may still change. */
  private readonly open = new Set<string>();

  constructor(
    private readonly body: IBody,
    approved: readonly IApprovedSeat[],
    private readonly fixes: IFixes,
    private readonly reserves: readonly IWeaponSeat[] = [],
  ) {
    this.ranking = new Ranking(body);
    // A direction written by hand is seldom of length one.
    this.byHand = (fixes.add ?? []).map((seat) => ({
      ...seat,
      ...(seat.normal ? { normal: unit(seat.normal) } : {}),
      ...(seat.forward ? { forward: unit(seat.forward) } : {}),
    }));
    this.seats = approved.map(({ shapes: names, ...seat }) => {
      const fits = this.ranking.fits(seat, styles, names.map(shapeIndex));
      return this.allowed({ ...seat, fits });
    });
  }

  private allowed(seat: IWeaponSeat): IWeaponSeat {
    const no = chosen(this.fixes.forbid, seat);
    return {
      ...seat,
      fits: seat.fits.filter(
        (i) =>
          housingAllowed(seat, shapes[i].id) &&
          mortarAllowed(seat, shapes[i]) &&
          !no.includes(shapes[i].id),
      ),
    };
  }

  private rejected(seat: IPlace): boolean {
    return this.fixes.reject?.some((r) => apart(r, seat.origin) < 1.2) ?? false;
  }

  /** Apply the ordinary board and reviewer checks without extending the list. */
  checkReserves(reserves: readonly IWeaponSeat[]): void {
    for (const seat of reserves) {
      if (this.rejected(seat))
        throw Error(`${this.body.id}: reviewer rejected reserve ${seat.id}`);
      const allowed = this.allowed(seat).fits;
      const wanted = [...new Set(seat.fits.map((i) => shapes[i].style))];
      const measured = this.ranking.fits(seat, wanted);
      for (const i of seat.fits) {
        const shape = shapes[i];
        const frame = seatedFrame(seat, shape.contacts, 1);
        if (
          !frame ||
          frameErrors(frame).length ||
          Math.sign(frame.forward[1]) !== (seat.rear ? -1 : 1) ||
          !allowed.includes(i) ||
          !measured.includes(i)
        )
          throw Error(
            `${this.body.id}: ${shape.id} does not fit reserve ${seat.id}`,
          );
      }
    }
  }

  /** Takes over the added points of an earlier run. Its shapes keep their
   * order and new ones follow. The points of a finished body stay in order. */
  keep(old: readonly IWeaponSeat[], finished = true): void {
    for (const { id, style, reserve } of old) {
      this.kept.add(id);
      if (finished || reserve) this.settled.add(id);
      else if (!style) this.open.add(id);
    }
    for (const seat of old)
      if (seat.reserve) this.seats.push(seat);
      else if (!seat.style)
        this.seats.push({ ...seat, fits: this.ranking.fits(seat, styles) });
    this.seats.forEach((seat, at) => {
      if (seat.reserve) return;
      const before = old.find(
        (s) => s.id === seat.id && apart(s.origin, seat.origin) < 1e-6,
      );
      if (!before) return;
      const order = [...new Set([...before.fits, ...seat.fits])];
      // A barrel outranks a flat port on a deck only among new choices.
      const settled = finished ? new Set(before.fits) : undefined;
      const late = (i: number) =>
        settled?.has(i)
          ? -1
          : +(shapes[i].style !== seat.style && isFlatOnDeck(seat.face, i));
      const fits = order.sort((a, b) => late(a) - late(b));
      this.seats[at] = this.allowed({ ...seat, fits });
    });
  }

  leftOff(
    designs: readonly Design[],
    seats: readonly IWeaponSeat[] = this.seats,
  ): readonly IMiniatureMount[] {
    return designs.flatMap(([, loadout]) => this.miss(seats, loadout));
  }
  private miss(seats: readonly IWeaponSeat[], loadout: Loadout) {
    return fitted(seats, loadout, this.body.tonnage).leftOff;
  }

  /** Adds at most `most` points to each place that lacks some. */
  add(designs: readonly Design[], most: number): void {
    const count = new Map<string, IWhere & { n: number }>();
    for (const { location, isRearMounted } of this.leftOff(designs)) {
      if (!location) continue;
      const key = location + (isRearMounted ? ' rear' : '');
      const at = count.get(key) ?? { location, rear: !!isRearMounted, n: 0 };
      count.set(key, { ...at, n: at.n + 1 });
    }
    const added: IWeaponSeat[] = [];
    for (const where of [...count.values()].sort((a, b) => b.n - a.n))
      added.push(...this.addAt(where, designs, most));
    // A point which the later ones made needless goes again.
    for (const seat of added.reverse()) {
      const without = this.seats.filter((s) => s !== seat);
      const lost = this.leftOff(designs, without).length;
      if (lost <= this.leftOff(designs).length)
        this.seats.splice(this.seats.indexOf(seat), 1);
    }
    for (const { id } of added) this.open.add(id);
    this.twinsFirst('Torso');
    this.twinsFirst('Arm');
    this.handFirst();
  }

  /** The game gives a gun the first of equal points. A point high on the arm
   * often suits the most guns and so is found first, but the main gun belongs
   * near the hand, and on the front rather than on the outer side. The upper
   * arm comes last. */
  private handFirst(): void {
    for (const arm of ['Left Arm', 'Right Arm'] as const) {
      const at = this.openAt(arm);
      if (at.length < 2) continue;
      const toHand = reachOf(sectionOf(this.body, arm));
      const late = (k: number) => {
        const { origin, face } = this.seats[k];
        const reach = toHand(origin);
        if (reach < UPPER_ARM) return 2;
        return +(reach < NEAR_HAND || isOutside(face));
      };
      const order = [...at].sort((a, b) => late(a) - late(b));
      const seats = order.map((k) => this.seats[k]);
      at.forEach((k, n) => (this.seats[k] = seats[n]));
    }
  }

  private openAt(location: string): number[] {
    return [...this.seats.keys()].filter((k) => {
      const seat = this.seats[k];
      return seat.location === location && !seat.rear && this.open.has(seat.id);
    });
  }

  /** Equal guns of the left and right take mirrored points: those come
   * first on both sides, in one order. Rear guns stay as they were found. */
  private twinsFirst(part: 'Torso' | 'Arm'): void {
    const sides = [this.openAt('Left ' + part), this.openAt('Right ' + part)];
    const [left, right] = sides.map((side) => side.map((k) => this.seats[k]));
    const pairs = mirrorPairs(left, right);
    [left, right].forEach((seats, n) => {
      const first = pairs.map((pair) => seats[pair[n]]);
      const order = [...first, ...seats.filter((s) => !first.includes(s))];
      order.forEach((seat, i) => (this.seats[sides[n][i]] = seat));
    });
  }

  private addAt(
    where: IWhere,
    designs: readonly Design[],
    most: number,
  ): IWeaponSeat[] {
    const here = designs.filter(([, l]) => l.some((m) => isAt(m, where)));
    const guns = here.flatMap(([, l]) => l.filter((m) => isAt(m, where)));
    const needs = new Set(guns.flatMap((m) => styleOf(m) ?? []));
    const pool = this.candidates(where, [...needs]);
    const lost = (list: readonly Design[], seats: readonly IWeaponSeat[]) =>
      list.reduce(
        (n, [, l]) =>
          n + this.miss(seats, l).filter((m) => isAt(m, where)).length,
        0,
      );
    const added: IWeaponSeat[] = [];
    for (let k = 0; k < most; k++) {
      const id = this.freeId(where);
      const short = here.filter((d) => lost([d], this.seats));
      const whole = here.filter((d) => !short.includes(d));
      const now = lost(short, this.seats);
      const best = this.bestOf(pool, now, (c) => {
        const { location } = where;
        const seat = this.allowed({ id, location, ...c.seat, fits: c.fits });
        const seats = [...this.seats, seat];
        return [lost(short, seats), () => lost(whole, seats)];
      });
      if (!best) break;
      best.used = true;
      const seat = this.allowed({
        id,
        location: where.location,
        ...best.seat,
        fits: this.ranking.fits(best.seat, styles),
      });
      this.seats.push(seat);
      added.push(seat);
    }
    return added;
  }

  /** The candidate that is most worth its price, the first of equals. Only a
   * design that misses a weapon can gain, so those are tried first: with the
   * others, which can only lose, a candidate gets no better. Most need no look
   * at them, and there can be hundreds. */
  private bestOf(
    pool: readonly ICandidate[],
    now: number,
    lostWith: (c: ICandidate) => readonly [number, () => number],
  ): ICandidate | undefined {
    if (!now) return undefined;
    const tried = pool.flatMap((c, order) => {
      if (c.used) return [];
      const [left, more] = lostWith(c);
      if (left >= now) return [];
      // One more weapon is always worth it, but of two poor places the less
      // poor one.
      const cost = Math.min(0.9, 0.5 + c.mark / 3) + 0.001 * c.mark;
      const price = cost * Math.max(1, 0.12 * now);
      return [{ c, order, left, more, price, most: now - left - price }];
    });
    tried.sort((a, b) => b.most - a.most || a.order - b.order);
    let best: { c: ICandidate; order: number; score: number } | undefined;
    for (const { c, order, left, more, price, most } of tried) {
      if (best && most < best.score) break;
      const all = left + more();
      const score = now - all - price;
      if (all >= now) continue;
      if (
        !best ||
        score > best.score ||
        (score === best.score && order < best.order)
      )
        best = { c, order, score };
    }
    return best?.c;
  }

  private freeId({ location, rear }: IWhere): string {
    const place = location.toLowerCase().replace(/ /g, '-');
    const start = place + (rear ? '-rear' : '') + '-x';
    let n = 1 + this.seats.filter((s) => s.id.startsWith(start)).length;
    // A fresh run may discover a different number of ordinary points.
    // Keep the reviewed reserve names free until we append them.
    const taken = [...this.seats, ...this.reserves];
    while (taken.some((s) => s.id === start + n)) n++;
    return start + n;
  }

  /** Places by hand first, then those of the other side, then the flat ones. */
  private candidates(
    where: IWhere,
    needs: readonly ModuleStyle[],
  ): ICandidate[] {
    const section = sectionOf(this.body, where.location);
    if (!section.length) return [];
    const hand = this.byHand
      .filter((s) => s.location === where.location && !!s.rear === where.rear)
      .map(({ location: _, ...seat }) => ({ seat, flat: 3, bonus: 1 }));
    const twin = { ...where, location: across(where.location) as MechLocation };
    const twins = this.seats
      .filter((s) => twin.location !== where.location && seatIsAt(s, twin))
      .map((s) => ({ seat: mirrored(s), flat: 3, bonus: 0.25 }));
    const found = spots(
      this.ranking.cells,
      section,
      where.location,
      where.rear,
    ).map((s) => ({
      ...s,
      bonus: 0,
    }));
    const free = [...twins, ...found].filter(
      ({ seat }) => !this.rejected(seat),
    );
    const central = across(where.location) === where.location;
    const arm = where.location.includes('Arm');
    const toHand = arm ? reachOf(section) : () => 1;
    return [...hand, ...free].flatMap(({ seat, flat, bonus }) => {
      if (this.reserves.some((r) => sameOrigin(r, seat))) return [];
      const fits = this.ranking.fits(seat, needs);
      if (!fits.length) return [];
      const marks = needs.flatMap((style) => {
        const i = fits.find((f) => shapes[f].style === style);
        if (i === undefined) return [];
        const how = badness(this.ranking.tried(seat, i)!);
        return [how + faceCost(style, seat.face)];
      });
      const mean = marks.reduce((n, v) => n + v, 0) / marks.length;
      const shoulder = 2 * Math.max(0, NEAR_HAND - toHand(seat.origin));
      // The chest and head carry their guns in the middle, and no gun stands
      // on the frame of a window.
      const beside = central ? Math.min(3, Math.abs(seat.origin[0])) : 0;
      const frame = Math.max(0, 1 - this.ranking.toWindow(seat.origin));
      // More than this drives the main gun from the forearm to the elbow.
      const outside = arm && isOutside(seat.face) ? 0.25 : 0;
      const cost = mean + shoulder + outside + 0.25 * beside + 3 * frame;
      const mark = cost - bonus - 0.04 * Math.min(2.4, flat);
      return [{ seat, fits, mark }];
    });
  }

  /** The reviewer's choices, then one look for both sides. Returns preferred
   * shapes that do not fit. */
  finish(): string[] {
    const refused = (this.fixes.prefer ?? [])
      .filter(
        ({ at }) => !this.seats.some((s) => apart(at, s.origin) < SAME_PLACE),
      )
      .map(({ at, shapes: names }) => `no point at ${at}: ${names}`);
    this.seats.forEach((seat, at) => {
      if (seat.reserve) return;
      const { fits } = this.allowed(seat);
      const wanted = chosen(this.fixes.prefer, seat);
      const first = wanted.map(shapeIndex).filter((i) => {
        if (fits.includes(i)) return true;
        refused.push(seat.id + ' ' + shapes[i].id);
        return false;
      });
      // The game compares only shapes of the requested style. Reapplying a
      // preference it already honors must not reorder other styles on a
      // finished point when a new pack adds alternatives.
      const satisfied =
        this.settled.has(seat.id) &&
        first.every(
          (i) => fits.find((j) => shapes[j].style === shapes[i].style) === i,
        );
      this.seats[at] = {
        ...seat,
        fits: satisfied ? fits : [...new Set([...first, ...fits])],
      };
    });
    this.matchPairs();
    return refused;
  }

  /** The points that belong together on the left and right: those which lie
   * mirrored, and the other new arm points in the order they fill, as a pose
   * can hold the arms apart. */
  private pairs(): [number, number][] {
    const { seats } = this;
    const nearest = (location: string, rear: boolean, to: IPlace) =>
      seats
        .map((seat, at) => ({ seat, at, off: apart(seat.origin, to.origin) }))
        .filter(
          ({ seat, off }) =>
            seat.location === location && !!seat.rear === rear && off < 1.5,
        )
        .sort((a, b) => a.off - b.off)[0];
    const found: [number, number][] = [];
    seats.forEach((left, at) => {
      if (!left.location.includes('Left')) return;
      const twin = nearest(across(left.location), !!left.rear, mirrored(left));
      // Two points of one side can lie near the same one: its nearest counts.
      if (!twin) return;
      const back = nearest(left.location, !!left.rear, mirrored(twin.seat));
      if (back?.at === at) found.push([at, twin.at]);
    });
    const single = (location: string) =>
      [...seats.keys()].filter(
        (at) =>
          seats[at].location === location &&
          !seats[at].rear &&
          !this.kept.has(seats[at].id) &&
          !found.some((pair) => pair.includes(at)),
      );
    const right = single('Right Arm');
    const arms = single('Left Arm').slice(0, right.length);
    return [...found, ...arms.map((at, k): [number, number] => [at, right[k]])];
  }

  /** Match new points to each other or to a finished twin. A reviewer's
   * choice at a new point takes precedence over copying its finished twin. */
  private matchPairs(): void {
    const { seats } = this;
    const liked = (seat: IWeaponSeat, i: number) =>
      chosen(this.fixes.prefer, seat).includes(shapes[i].id);
    for (const [at, twin] of this.pairs())
      for (const style of styles) {
        const pair = [seats[at], seats[twin]];
        if (pair.some((s) => s.style === style)) continue;
        const [l, r] = pair.map((s) =>
          s.fits.filter((i) => shapes[i].style === style),
        );
        if (!l.length || !r.length || l[0] === r[0]) continue;
        const rank = (i: number) =>
          l.indexOf(i) +
          r.indexOf(i) -
          (pair.some((s) => liked(s, i)) ? 100 : 0);
        const fixed = pair.map(({ id }) => this.settled.has(id));
        if (fixed[0] && fixed[1]) continue;
        if (fixed[0] && liked(pair[1], r[0])) continue;
        if (fixed[1] && liked(pair[0], l[0])) continue;
        const lead = fixed[0] ? l.slice(0, 1) : fixed[1] ? r.slice(0, 1) : l;
        const both = lead.filter((i) => l.includes(i) && r.includes(i));
        if (!both.length) continue;
        const [best] = both.sort((a, b) => rank(a) - rank(b));
        for (const k of [at, twin].filter((_, n) => !fixed[n])) {
          const fits = [...new Set([best, ...seats[k].fits])];
          seats[k] = { ...seats[k], fits };
        }
      }
  }
}
