// SPDX-License-Identifier: GPL-3.0-or-later
// What MekStation's jest.setup.js does that needs no browser, database or React.
// jest.config.cjs stops when that file changes, so the two stay in step.
const { join } = require('node:path');

const helper = (name) => join(process.cwd(), 'src/__tests__/helpers', name);

require(helper('assertions'));
require(helper('unownedAppendGuard')).installUnownedAppendGuard();
globalThis.__MEKSTATION_FREEZE_FOLDED_STATE__ = true;

jest.setTimeout(30000);
beforeEach(() => {
  jest.clearAllMocks();
});
