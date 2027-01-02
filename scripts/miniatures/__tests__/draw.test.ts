/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// @spec docs/miniature-weapon-mounts.md
import { stockRows } from '../fitting/draw';
import { sheetViews } from '../fitting/sheet';

const bare = { design: 'hauler', weapons: [], leftOff: [] };

it('shows one stock view of a body with no modelled weapons', () => {
  expect(stockRows([bare, { ...bare, design: 'loader' }])).toEqual([bare]);
  expect(stockRows([])).toEqual([]);
});

it('keeps a missing weapon visible after a bare design in the same group', () => {
  const missing = {
    design: 'escort',
    weapons: [],
    leftOff: [
      { instanceId: 'gun', equipmentId: 'medium-laser', name: 'Medium Laser' },
    ],
  };
  expect(stockRows([bare, missing])).toEqual([missing]);
});

it('projects a landmark into the five stock views in sheet order', () => {
  // An off-centre point above the ground distinguishes yaw, pitch and handedness.
  // These are its screen coordinates under the original sheet camera.
  const expected = [
    [0.270963, -3.815294],
    [-3.423006, -4.494091],
    [-2, -4.778551],
    [-0.544761, 0.372983],
    [0.544761, -5.971077],
  ];
  expect(sheetViews).toHaveLength(expected.length);
  for (const [i, view] of sheetViews.entries()) {
    const [x, y] = view([]).projectPoint([2, 3, 5]);
    expect(x).toBeCloseTo(expected[i][0], 5);
    expect(y).toBeCloseTo(expected[i][1], 5);
  }
});
