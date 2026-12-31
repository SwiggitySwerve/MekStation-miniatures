/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// The weapon builder without Sculta. The builder's own --check runs Sculta and
// compares all shapes with the game.
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { loadShape, shapes } from '../fitting/models';
import {
  housings,
  newShapes,
  releasedShapes,
  weaponFaults,
} from '../weapons/build';
import { touches } from '../weapons/contacts';
import { buildHousing } from '../weapons/housing';
import { buildWeapon } from '../weapons/modelFiles';
import { readScene, readSource, triangulate } from '../weapons/sculta';

/** A box from `lo` to `hi`, as Sculta writes it: four corners to a side. */
function boxObj(
  name: string,
  lo: readonly number[],
  hi: readonly number[],
  first = 1,
): string {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) =>
      'v ' + [0, 1, 2].map((d) => ((i >> d) & 1 ? hi[d] : lo[d])).join(' '),
  );
  const sides = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ].map((side) => 'f ' + side.map((i) => i + first).join(' '));
  return ['o ' + name, ...corners, ...sides].join('\n');
}
const facts = {
  id: 'test-gun',
  name: 'Test gun',
  style: shapes[0].style,
  contacts: [
    { face: 'back', point: [0, 0, 0] },
    { face: 'bottom', point: [0, 2, -1] },
  ],
} as const;
const gun = readScene(
  [
    boxObj('armor_case', [-1, 0, -1], [1, 4, 1]),
    boxObj('metal_barrel', [-0.5, 3, -0.5], [0.5, 9, 0.5], 9),
  ].join('\n'),
);

describe('triangulate', () => {
  it('leaves the hollow of an outline open', () => {
    // A U in the plane y = 0, whose hollow is 1 wide and 2 deep.
    const u = [0, 0, 0, 3, 0, 0, 3, 0, 3, 2, 0, 3, 2, 0, 1, 1, 0, 1];
    const positions = [...u, 1, 0, 3, 0, 0, 3];
    const cut = triangulate([0, 1, 2, 3, 4, 5, 6, 7], positions);
    let area = 0;
    for (let t = 0; t < cut.length; t += 3) {
      const [a, b, c] = cut
        .slice(t, t + 3)
        .map((i) => [positions[3 * i], positions[3 * i + 2]]);
      const twice =
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      expect(twice).toBeGreaterThan(0);
      area += twice / 2;
    }
    expect(area).toBe(7);
  });
});

describe('readScene', () => {
  it('reads each output as a solid with its paint', () => {
    expect(gun.map((p) => p.material)).toEqual(['armor', 'metal']);
    expect(gun.map((p) => p.indices.length / 3)).toEqual([12, 12]);
    expect(Math.max(...gun[1].indices)).toBe(7);
  });

  it('refuses an open solid and an output without a paint', () => {
    const box = boxObj('armor_case', [0, 0, 0], [1, 1, 1]);
    const open = box.slice(0, box.lastIndexOf('\n'));
    expect(() => readScene(open)).toThrow('not closed');
    expect(() => readScene(box.replace('armor', 'wood'))).toThrow('no paint');
  });
});

describe('buildWeapon', () => {
  const { shape, files, surfaces } = buildWeapon(facts, 'a'.repeat(64), gun);

  it('checks the contacts of a pending shape without a game row', () => {
    expect(weaponFaults({ shape, surfaces })).toEqual([]);
    const loose = {
      ...shape,
      contacts: [{ face: 'back', point: [0, -2, 0] }] as const,
    };
    expect(weaponFaults({ shape: loose, surfaces })).toEqual([
      'its back contact is not on it',
    ]);
  });

  it('compares a released shape even when only the board file changed', () => {
    expect(weaponFaults({ shape, surfaces }, shape)).toEqual([]);
    const changed = {
      ...shape,
      board: { ...shape.board, sha256: 'b'.repeat(64) },
    };
    expect(weaponFaults({ shape, surfaces }, changed)).toEqual([
      'differs from the recorded shape',
    ]);
  });

  it('describes the files it made', () => {
    expect(shape).toMatchObject(facts);
    expect(shape.box).toEqual([
      [-1, 0, -1],
      [1, 9, 1],
    ]);
    expect(shape.studio.triangles).toBe(24);
    expect(shape.studio.bytes).toBe(files.studio.length);
    expect(shape.studio.sha256).not.toBe(shape.board.sha256);
  });

  it('finds the contacts on the weapon, and one that is off it', () => {
    for (const c of facts.contacts) expect(touches(surfaces, c)).toBe(true);
    const far = [
      { face: 'bottom', point: [0, 2, -1.6] },
      { face: 'bottom', point: [2, 2, -1] },
      // The top of the case faces away from the armor.
      { face: 'bottom', point: [0, 2, 1] },
    ] as const;
    for (const c of far) expect(touches(surfaces, c)).toBe(false);
  });
});

describe('the sources', () => {
  it('includes a release ahead of the game pin without replacing a game row', () => {
    const [game, added] = shapes;
    const previous = { ...game, name: 'Old name' };
    const released = releasedShapes([game], [previous, added]);
    expect([...released.values()]).toEqual([game, added]);
    expect(released.get(added.id)).toBe(added);
  });

  it('give each shape of the game its hash', () => {
    const wrong = shapes.filter(
      ({ id, sourceHash }) =>
        !housings[id] && readSource(id).sourceHash !== sourceHash,
    );
    expect(wrong.map((s) => s.id)).toEqual([]);
  });

  it('name each new shape once', () => {
    const ids = [...shapes, ...newShapes].map((s) => s.id);
    expect(ids.length).toBe(new Set(ids).size);
  });
});

describe('the released weapons', () => {
  itWithModels('touch the armor at each of their contacts', () => {
    const off = shapes.flatMap((shape) => {
      const surfaces = loadShape(shape, 'studio');
      return shape.contacts
        .filter((c) => !touches(surfaces, c))
        .map((c) => `${shape.id} ${c.face}`);
    });
    expect(off).toEqual([]);
  });

  itWithModels.each(Object.keys(housings))(
    'the boxed launcher %s is built from its face, byte for byte',
    (id) => {
      const face = shapes.find((s) => s.id === housings[id].face)!;
      const surfaces = loadShape(face, 'studio');
      const { shape } = buildHousing(id, housings[id], {
        shape: face,
        surfaces,
      });
      expect(shape).toEqual(shapes.find((s) => s.id === id));
    },
  );
});
