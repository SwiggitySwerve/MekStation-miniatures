/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// @spec docs/miniature-weapon-mounts.md
import { stockRows } from '../fitting/draw';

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
