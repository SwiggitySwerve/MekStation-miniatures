// SPDX-License-Identifier: GPL-3.0-or-later
// Which places are inside a model, and even samples of its surface.
// All lengths are body units: a body is 100 high before its own scale.
import type { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

export type Point = [number, number, number];
/** The part of a surface that measuring needs. */
export interface IShell {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly material: MechPartMaterial;
}

export interface ISolid {
  readonly at: (x: number, y: number, z: number) => boolean;
}

export const CELL = 0.2;

export const triangle = (s: IShell, t: number): [Point, Point, Point] => {
  const corner = (k: number): Point => {
    const i = 3 * s.indices[t + k];
    return [s.positions[i], s.positions[i + 1], s.positions[i + 2]];
  };
  return [corner(0), corner(1), corner(2)];
};

/** The solid cells of closed shells, which may overlap. It counts the signed
 * crossings up each column of the grid. */
export function solid(surfaces: readonly IShell[]): ISolid {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of surfaces)
    for (let i = 0; i < positions.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], positions[i]);
      hi[i % 3] = Math.max(hi[i % 3], positions[i]);
    }
  // Off the grid lines of the models, so a column seldom runs along an edge.
  const base = [lo[0] - 0.4137, lo[1] - 0.4271, lo[2] - 0.4];
  const n = [0, 1, 2].map((d) => Math.ceil((hi[d] - base[d]) / CELL) + 3);
  const columns = new Map<number, [number, number][]>();
  for (const s of surfaces)
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = triangle(s, t);
      const area =
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-12) continue;
      const [i0, j0] = [0, 1].map((d) =>
        Math.max(0, Math.ceil((Math.min(a[d], b[d], c[d]) - base[d]) / CELL)),
      );
      const [i1, j1] = [0, 1].map((d) =>
        Math.floor((Math.max(a[d], b[d], c[d]) - base[d]) / CELL),
      );
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const x = base[0] + i * CELL;
          const y = base[1] + j * CELL;
          const u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area;
          const v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const key = i * n[1] + j;
          const hits = columns.get(key) ?? [];
          columns.set(key, hits);
          hits.push([
            u * a[2] + v * b[2] + (1 - u - v) * c[2],
            area > 0 ? -1 : 1,
          ]);
        }
    }
  const cells = new Uint8Array(n[0] * n[1] * n[2]);
  for (const [key, hits] of columns) {
    hits.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let h = 0; h + 1 < hits.length; h++) {
      wind += hits[h][1];
      if (wind <= 0) continue;
      const first = Math.ceil((hits[h][0] - base[2]) / CELL);
      const last = Math.floor((hits[h + 1][0] - base[2]) / CELL);
      cells.fill(1, key * n[2] + Math.max(0, first), key * n[2] + last + 1);
    }
  }
  return {
    at: (x, y, z) => {
      const i = Math.round((x - base[0]) / CELL);
      const j = Math.round((y - base[1]) / CELL);
      const k = Math.round((z - base[2]) / CELL);
      return (
        i >= 0 &&
        j >= 0 &&
        k >= 0 &&
        i < n[0] &&
        j < n[1] &&
        k < n[2] &&
        cells[(i * n[1] + j) * n[2] + k] === 1
      );
    },
  };
}

export interface ISample {
  readonly p: Point;
  /** The share of the surface it stands for. */
  readonly area: number;
}

/** Even samples over the surfaces. */
export function samples(
  surfaces: readonly IShell[],
  spacing = 0.35,
): ISample[] {
  const out: ISample[] = [];
  for (const s of surfaces)
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = triangle(s, t);
      const u = b.map((v, i) => v - a[i]);
      const w = c.map((v, i) => v - a[i]);
      const area =
        Math.hypot(
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ) / 2;
      const steps = Math.round(Math.sqrt(area) / spacing);
      const n = Math.max(1, Math.min(12, steps));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n - i; j++) {
          const p = (i + 1 / 3) / n;
          const q = (j + 1 / 3) / n;
          out.push({
            p: a.map((v, d) => v + p * u[d] + q * w[d]) as Point,
            area: (2 * area) / (n * (n + 1)),
          });
        }
    }
  return out;
}
