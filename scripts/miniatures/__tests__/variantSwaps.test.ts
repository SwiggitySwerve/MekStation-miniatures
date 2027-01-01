/**
 * @jest-environment ./harness/fast/environment.cjs
 */
// SPDX-License-Identifier: GPL-3.0-or-later
// @spec docs/miniature-weapon-mounts.md
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { checkPoints } from '../fitting/check';
import { stockDesigns, swapsOf, type Design } from '../fitting/designs';
import { armed, modelId } from '../fitting/models';

const id = modelId('tarantula');
// Remove only the forward rack. The upper rack then competes with an LRM 15.
const seats = armed
  .find((b) => b.id === id)!
  .seats.filter((s) => s.id !== 'center-torso-x2');

it('counts each Preta stock design once on the assigned arm layout', async () => {
  const selected = async (slug: string) =>
    (await stockDesigns(modelId(slug))).map(([design]) => design);
  expect(await selected('preta')).toEqual([
    'preta-c-prt-o-invictus',
    'preta-c-prt-ob-infernus',
    'preta-c-prt-ou-exanimus',
  ]);
  expect(await selected('preta-l4r4')).toEqual([
    'preta-c-prt-oa-dominus',
    'preta-c-prt-od-luminos',
    'preta-c-prt-os-caelestis',
  ]);
  expect(await selected('preta-l3r3')).toEqual(['preta-c-prt-oc-comminus']);
  expect(await selected('preta-l4r3')).toEqual(['preta-c-prt-oe-eminus']);
});

async function twoDesigns(): Promise<Design[]> {
  const stock = await stockDesigns(id);
  const [, loadout] = stock.find(([name]) => name === 'tarantula-zph-1')!;
  return [
    ['pair', loadout.filter((m) => m.equipmentId === 'medium-laser')],
    ['rack', loadout.filter((m) => m.location !== MechLocation.LEFT_TORSO)],
  ];
}

it('checks every design only on request and names a missing companion', async () => {
  const designs = await twoDesigns();
  const [pair, rack] = designs.map((d) => swapsOf([d], seats, 25));
  expect(pair.length).toBeGreaterThan(0);
  expect(rack.length).toBeGreaterThan(0);
  const usual = checkPoints({ id, seats }, designs);
  expect(usual.swaps).toBe(pair.length);
  expect([...usual.notes]).toEqual([]);
  const all = checkPoints({ id, seats }, designs, true);
  expect(all.swaps).toBe(pair.length + rack.length);
  expect(all.swapsShown).toBe(all.swaps);
  expect(all.swapsComplete).toBe(all.swaps - 1);
  expect(all.missingCompanions).toBe(1);
  expect(all.companionCases).toBe(1);
  expect([...all.notes.keys()].join()).toMatch(
    /rack.*LRM 15.*right-torso-x1.*Streak SRM 2.*Center Torso/,
  );
  expect([...all.faults]).toEqual([]);
});

it('does not count the replacement itself as a missing companion', async () => {
  const [pair] = await twoDesigns();
  const limited = seats.filter((s) => s.face === 'front');
  const all = checkPoints({ id, seats: limited }, [pair], true);
  expect(all.swapsShown).toBeLessThan(all.swaps);
  expect(all.swapsComplete).toBe(all.swapsShown);
  expect(all.missingCompanions).toBe(0);
  expect(all.companionCases).toBe(0);
  expect([...all.notes.keys()].join()).toMatch(/pair.*LRM 15.*left-torso-x1/);
});

it('counts each missing companion even when two share one swap', async () => {
  const [[, pair]] = await twoDesigns();
  const unplaced = pair.map((m) => ({
    ...m,
    instanceId: 'extra-' + m.instanceId,
    location: MechLocation.HEAD,
  }));
  const result = checkPoints(
    { id, seats },
    [['crowded', [pair[0], ...unplaced]]],
    true,
  );
  expect(result.swaps).toBeGreaterThan(0);
  expect(result.companionCases).toBe(result.swaps);
  expect(result.missingCompanions).toBe(2 * result.swaps);
  expect(result.swapsComplete).toBe(0);
});
