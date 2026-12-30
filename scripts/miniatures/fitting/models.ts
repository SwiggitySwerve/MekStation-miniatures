// SPDX-License-Identifier: GPL-3.0-or-later
// The unarmed bodies and weapon shapes, read from the game's public/ folder,
// which is under the working directory.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';
import type {
  IMiniatureBody,
  IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpointTypes';
import type {
  IWeaponFittings,
  IWeaponShape,
} from '@/components/gameplay/miniatureSwaps/fittings';

import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { unarmedBodyCuts } from '@/components/gameplay/miniatureHierarchy/unarmedBodyCuts';

const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

export const GAME_POINTS = 'public/miniature-weapons/manifest.json';
/** The shapes, and the points of the bodies which are in the game already. */
export const game = json(GAME_POINTS) as IWeaponFittings & {
  readonly version: number;
};
export const { shapes } = game;
export const gallery = (
  json('public/miniatures/manifest.json') as IMiniaturePack
).bodies;

/** `marauder` is the short name of the model `marauder-original`. */
export const modelId = (slug: string): string => slug + '-original';
export const slugOf = (id: string): string => id.replace(/-original$/, '');

export interface IBody {
  readonly id: string;
  readonly tonnage: number;
  readonly surfaces: readonly IMiniatureSurface[];
  readonly cuts?: readonly ISectionCut[];
}

export function galleryEntry(id: string): IMiniatureBody {
  const entry = gallery.find((b) => b.models.some((m) => m.id === id));
  if (!entry) throw Error('No gallery model ' + id);
  return entry;
}

export function loadBody(id: string, level: MiniatureLevel = 'board'): IBody {
  const { models, tonnage } = galleryEntry(id);
  const { sourceHash } = models.find((m) => m.id === id)!;
  const file = readFileSync(join('public/miniatures', `${id}.${level}.glb`));
  const surfaces = decodeSurfaces(file, { id, sourceHash, level });
  return { id, tonnage, surfaces, cuts: unarmedBodyCuts(id) };
}

export function loadShape(
  { id, sourceHash }: IWeaponShape,
  level: MiniatureLevel = 'board',
): readonly IMiniatureSurface[] {
  const file = join('public/miniature-weapons', `${id}.${level}.glb`);
  return decodeSurfaces(readFileSync(file), { id, sourceHash, level });
}
