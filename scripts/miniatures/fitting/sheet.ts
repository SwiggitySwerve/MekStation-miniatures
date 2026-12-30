// SPDX-License-Identifier: GPL-3.0-or-later
// A picture of up to six designs, one per row, from five sides.
import sharp, { type OverlayOptions } from 'sharp';
import { BufferAttribute, BufferGeometry } from 'three';

import type { IWeaponShape } from '@/components/gameplay/miniatureSwaps/fittings';
import type {
  IFittedWeapon,
  IWeaponFit,
} from '@/components/gameplay/miniatureSwaps/fitWeapons';
import type {
  IGroundPart,
  V3,
} from '@/components/gameplay/tabletop/mechMeshGround';

import { applyFrameToAll } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { paintMiniature } from '@/components/gameplay/tabletop/miniatureRendering/paintMiniature';

import type { IShell } from './solid';

import { loadShape, type IBody } from './models';

export type IRow = IWeaponFit & { readonly design: string };

type Paint = Readonly<Record<M, string>>;
const paint = (
  armor: string,
  trim: string,
  frame: string,
  weapon: string,
  eye: string,
  glint: string,
): Paint => ({
  [M.Armor]: armor,
  [M.Trim]: trim,
  [M.Helmet]: trim,
  [M.Frame]: frame,
  [M.Weapon]: weapon,
  [M.Eye]: eye,
  [M.Glint]: glint,
});
const PAINTS = {
  body: paint('#7f9fb8', '#a9bfce', '#3c4f61', '#66798a', '#52f3eb', '#efffff'),
  approved: paint(
    '#ff8d33',
    '#ffcc6b',
    '#7a3a20',
    '#dc8057',
    '#fff1aa',
    '#ffffff',
  ),
  added: paint(
    '#ff5cc0',
    '#ffb0e2',
    '#7a2060',
    '#d060a8',
    '#fff1aa',
    '#ffffff',
  ),
};
type PaintName = keyof typeof PAINTS;
// The painter looks a part's paint up by its material, so each set of paints
// gets materials of its own.
const palette = Object.fromEntries(
  Object.entries(PAINTS).flatMap(([name, set]) =>
    Object.entries(set).map(([material, color]) => [name + material, color]),
  ),
) as Paint;

const VIEWS = (
  [
    [38, 16],
    [-38, 16],
    [0, 4],
    [25, 58],
    [205, 22],
  ] as const
).map(([yaw, pitch]) => {
  const [a, b] = [yaw, pitch].map((v) => (v * Math.PI) / 180);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const axes: readonly [V3, V3, V3] = [
    [-c, s, 0],
    [s, c, 0],
    [0, 0, 1],
  ];
  return { axes, camera: [0, Math.cos(b), Math.sin(b)] as V3 };
});

/** A surface with a flat normal per triangle. */
function skin(s: IShell, name: PaintName): IGroundPart {
  const indexed = new BufferGeometry();
  indexed.setAttribute(
    'position',
    new BufferAttribute(Float32Array.from(s.positions), 3),
  );
  indexed.setIndex(new BufferAttribute(Uint32Array.from(s.indices), 1));
  const flat = indexed.toNonIndexed();
  flat.computeVertexNormals();
  const positions = flat.attributes.position.array as Float32Array;
  const indices = new Uint32Array(positions.length / 3);
  for (let i = 0; i < indices.length; i += 3) indices.set([i, i + 2, i + 1], i);
  const normals = flat.attributes.normal.array as Float32Array;
  const material = name + s.material;
  return {
    part: { id: material, material, skin: { positions, indices, normals } },
    centre: [0, 0, 0],
  } as unknown as IGroundPart;
}

const meshes = new Map<string, readonly IShell[]>();
function meshOf(shape: IWeaponShape): readonly IShell[] {
  const mesh = meshes.get(shape.id) ?? loadShape(shape);
  meshes.set(shape.id, mesh);
  return mesh;
}
const worn = ({ shape, frame, seat }: IFittedWeapon): IGroundPart[] =>
  meshOf(shape).map((s) => {
    const positions = applyFrameToAll(frame, s.positions, 'points');
    return skin({ ...s, positions }, seat.style ? 'approved' : 'added');
  });

const W = 300;
const H = 330;
const HEAD = 26;
const LIST = 390;
const SCALE = Math.min((W - 10) / 50, (H - 8) / 66);

const escaped = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (x: number, y: number, size: number, fill: string, s: string) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${escaped(s)}</text>`;

function words({ design, weapons, leftOff }: IRow, top: number): string {
  const lines = [
    ...weapons.map(({ seat, mount, shape }) => [
      `${seat.id}  ${mount.name}  ${shape.id}`,
      seat.style ? '#ffb776' : '#ff9ad8',
    ]),
    ...leftOff.map((m) => [
      `NOT SHOWN ${m.name} ${m.location ?? ''}`,
      '#ff6666',
    ]),
  ];
  const many = lines.length > 16;
  const step = many ? 280 / lines.length : 17;
  const x = W * VIEWS.length + 4;
  return [
    label(8, top + 19, 17, 'white', design),
    ...lines.map(([line, color], i) =>
      label(x, top + 36 + i * step, many ? 9 : 12, color, line),
    ),
  ].join('');
}

export async function drawSheet(
  body: IBody,
  rows: readonly IRow[],
  file: string,
): Promise<void> {
  const bare = body.surfaces.map((s) => skin(s, 'body'));
  const layers: OverlayOptions[] = [];
  for (const [r, row] of rows.entries()) {
    const top = r * (H + HEAD) + HEAD;
    const parts = [...bare, ...row.weapons.flatMap(worn)];
    for (const [i, { axes, camera }] of VIEWS.entries()) {
      const { rgba, width, height } = paintMiniature(
        { camera, axesOf: () => axes, parts, toScreen: () => [0, 0] },
        palette,
        SCALE * 2,
      );
      const raw = { width, height, channels: 4 } as const;
      // A long gun may reach a little past its square.
      const fit = Math.min(0.5, (W + 60) / width, (H + 20) / height);
      const [w, h] = [width, height].map((v) => Math.round(v * fit));
      const input = await sharp(rgba, { raw })
        .resize(w, h, { fit: 'fill' })
        .png()
        .toBuffer();
      const left = Math.max(0, Math.round(i * W + (W - w) / 2));
      layers.push({ input, left, top: Math.round(top + (H - h) / 2) });
    }
  }
  const width = W * VIEWS.length + LIST;
  const height = rows.length * (H + HEAD) + 30;
  const text = rows.map((row, r) => words(row, r * (H + HEAD))).join('');
  const page =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"` +
    ` font-family="Segoe UI, sans-serif"><rect width="100%" height="100%"` +
    ` fill="#101d2c"/>${text}</svg>`;
  // One core per body: the bodies run side by side.
  sharp.concurrency(1);
  await sharp(Buffer.from(page)).composite(layers).png().toFile(file);
}
