// SPDX-License-Identifier: GPL-3.0-or-later
// The builder and the source inventory both follow the newest recorded pack.
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

function latestWeaponShapes() {
  const packs = join(__dirname, '../../packs');
  const file = (tag) => join(packs, tag, 'weapons-manifest.json');
  const latest = readdirSync(packs)
    .filter((tag) => /^pack-\d+$/.test(tag) && existsSync(file(tag)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1);
  if (!latest) throw Error('No recorded pack has a weapons manifest');
  return JSON.parse(readFileSync(file(latest), 'utf8')).shapes;
}

exports.latestWeaponShapes = latestWeaponShapes;
