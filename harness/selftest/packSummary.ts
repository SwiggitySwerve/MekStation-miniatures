// SPDX-License-Identifier: GPL-3.0-or-later
// The harness's self-test tool: it imports app code through "@/" and reads
// public/ from the working directory, which is the app root.
import { readFileSync } from 'node:fs';

import {
  assetPath,
  type IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';

/** The preview URL of every gallery model in the pinned app's manifest. */
export function galleryPreviewPaths(): string[] {
  const pack = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  ) as IMiniaturePack;
  return pack.bodies.flatMap((body) =>
    body.models.map((model) => assetPath(model, 'thumbnail')),
  );
}

if (require.main === module) {
  console.log(`${galleryPreviewPaths().length} gallery models in the manifest`);
}
