// SPDX-License-Identifier: GPL-3.0-or-later
// Turns a weapon's Sculta source into closed solids, one per named output.
import { execFile } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { hash } from '../../../app/scripts/miniatures/digest';

const ROOT = resolve(__dirname, '../../..');
const VERSION = 'sculta 0.5.0';
const run = promisify(execFile);

export type Paint = 'armor' | 'trim' | 'metal' | 'dark' | 'glass' | 'glow';
/** One solid of a weapon. Each three indices are a triangle, seen from outside. */
export interface IPart {
  readonly material: Paint;
  readonly positions: readonly number[];
  readonly indices: readonly number[];
}
export interface ISource {
  readonly sourceHash: string;
  readonly script: string;
}

/** A source after the shared definitions. The hash covers the source alone. */
export function readSource(id: string): ISource {
  const library = join(ROOT, 'library/armor');
  const shared = readdirSync(library)
    .filter((f) => f.endsWith('.sculta'))
    .sort()
    .map((f) => readFileSync(join(library, f), 'utf8'));
  const source = readFileSync(join(ROOT, 'weapons', id + '.sculta'));
  const script = [...shared, source.toString('utf8')].join('\n');
  return { sourceHash: hash(source), script };
}

/** Cuts a flat outline into triangles, hollows and all, and keeps its turn. */
export function triangulate(
  outline: readonly number[],
  positions: readonly number[],
): number[] {
  // The file has six decimals, so whole numbers make every test exact.
  const at = (i: number, d: number) => Math.round(positions[3 * i + d] * 1e6);
  const ring = [...outline];
  const areas = [0, 1, 2].map((d) => {
    const [u, v] = [(d + 1) % 3, (d + 2) % 3];
    return ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return sum + at(a, u) * at(b, v) - at(b, u) * at(a, v);
    }, 0);
  });
  const sizes = areas.map(Math.abs);
  const axis = sizes.indexOf(Math.max(...sizes));
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  const turn = (a: number, b: number, c: number) =>
    Math.sign(areas[axis]) *
    ((at(b, u) - at(a, u)) * (at(c, v) - at(a, v)) -
      (at(b, v) - at(a, v)) * (at(c, u) - at(a, u)));
  const out: number[] = [];
  while (ring.length > 3) {
    const n = ring.length;
    const ear = ring.findIndex((b, i) => {
      const [a, c] = [ring[(i + n - 1) % n], ring[(i + 1) % n]];
      const inside = (p: number) =>
        turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0;
      const others = ring.filter((p) => p !== a && p !== b && p !== c);
      return turn(a, b, c) > 0 && !others.some(inside);
    });
    if (ear < 0) throw Error('Cannot cut an outline into triangles');
    out.push(ring[(ear + n - 1) % n], ring[ear], ring[(ear + 1) % n]);
    ring.splice(ear, 1);
  }
  if (turn(ring[0], ring[1], ring[2]) <= 0) throw Error('Flat outline');
  return [...out, ...ring];
}

/** The solids of a scene Sculta wrote as OBJ. */
export function readScene(obj: string): IPart[] {
  const solids: { material: Paint; positions: number[]; indices: number[] }[] =
    [];
  // OBJ counts corners through the whole file, from one.
  let first = 1;
  for (const line of obj.split(/\r?\n/)) {
    const [kind, ...values] = line.trim().split(/\s+/);
    const solid = solids.at(-1);
    if (kind === 'o') {
      const paint = /^(armor|trim|metal|dark|glass|glow)_\w+$/.exec(values[0]);
      if (!paint) throw Error('An output has no paint in its name: ' + line);
      first += (solid?.positions.length ?? 0) / 3;
      const material = paint[1] as Paint;
      solids.push({ material, positions: [], indices: [] });
    } else if (kind === 'v' && solid) {
      solid.positions.push(...values.map(Number));
    } else if (kind === 'f' && solid) {
      const ring = values.map((s) => parseInt(s, 10) - first);
      solid.indices.push(...triangulate(ring, solid.positions));
    }
  }
  if (!solids.length) throw Error('Empty scene');
  for (const solid of solids) checkClosed(solid);
  return solids;
}

/** Each edge of a closed solid has one triangle on either side. */
function checkClosed({ material, indices }: IPart): void {
  const edges = new Set<string>();
  for (let t = 0; t < indices.length; t += 3)
    for (let k = 0; k < 3; k++)
      edges.add(`${indices[t + k]} ${indices[t + ((k + 1) % 3)]}`);
  const open = [...edges].some(
    (edge) => !edges.has(edge.split(' ').reverse().join(' ')),
  );
  if (open || !indices.length || edges.size !== indices.length)
    throw Error(`A solid with ${material} paint is not closed`);
}

export async function checkSculta(sculta: string): Promise<void> {
  const { stdout } = await run(sculta, ['--version']);
  if (stdout.trim() !== VERSION)
    throw Error(`This is ${stdout.trim()}, not ${VERSION}`);
}

/** Sculta's own report on one output. It lists more than this. */
interface IPartReport {
  readonly components: number;
  readonly watertight: boolean;
  readonly consistent_winding: boolean;
  readonly signed_volume: number;
}

/** The scene of a script, as OBJ. The script cannot read or write files. */
export async function runSculta(
  sculta: string,
  script: string,
): Promise<string> {
  const cwd = mkdtempSync(join(tmpdir(), 'weapon-'));
  try {
    writeFileSync(join(cwd, 'model.sculta'), script);
    const flags = ['--no-fs', '--scene', '--strict', '--json'];
    const { stdout } = await run(
      sculta,
      ['eval', ...flags, '--out', 'scene.obj', 'model.sculta'],
      { cwd, timeout: 25_000, maxBuffer: 4 * 2 ** 20 },
    );
    const { parts } = JSON.parse(stdout) as {
      parts: Record<string, IPartReport>;
    };
    for (const [name, p] of Object.entries(parts))
      if (
        p.components !== 1 ||
        !p.watertight ||
        !p.consistent_winding ||
        !(p.signed_volume > 0)
      )
        throw Error(name + ' is not one closed solid');
    return readFileSync(join(cwd, 'scene.obj'), 'utf8');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
