// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';

import { galleryPreviewPaths } from './packSummary';

it('imports app code and reads the manifest under the app root', () => {
  const paths = galleryPreviewPaths();
  expect(paths.length).toBeGreaterThan(0);
  expect(paths[0]).toMatch(/^\/miniatures\/.+\.webp$/);
});

it('transforms the three example modules the tools use', () => {
  const corners = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map(([x, y, z]) => new Vector3(x, y, z));
  expect(new ConvexHull().setFromPoints(corners).faces).toHaveLength(4);
});
