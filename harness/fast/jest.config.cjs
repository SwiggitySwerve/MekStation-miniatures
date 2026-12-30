// SPDX-License-Identifier: GPL-3.0-or-later
// MekStation's own Jest configuration, with the model tests that need no
// browser moved to a project with the fast environment. Run it with the
// MekStation checkout as the working directory:
//
//   node node_modules/jest/bin/jest.js --config <this file> \
//     --coverage=false --runTestsByPath scripts/miniatures/__tests__/x.test.ts
//
// Each file belongs to exactly one project, so none runs twice or not at all.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const app = process.cwd();
/** Model tests that draw into a document. */
const BROWSER = ['galleryAlignment', 'galleryReview'];
const FAST = `/scripts/miniatures/__tests__/(?!(?:${BROWSER.join('|')})\\.test\\.).*\\.test\\.tsx?$`;
/** Each jest.setup.js that setup.js here is in step with, with LF endings.
 * Branches from before a change still run, so older ones stay listed. */
const SETUPS = [
  'c5d29c8ffbd3ac38ae4c5e332b39c169e8ed1829f263a2893df539eb15fe8560',
  // Adds faster test databases and React without owner stacks. No test in the
  // fast project uses either, so setup.js leaves both out.
  '924803ca854b6cdbaa939b9ce37aea7a0296413419a4bbff902919e9b7e08462',
  // Drops the shared matchers and loads the test databases from their new place.
  '0f3112f1d3d4a3becace572530c41db9d597f7b061b9bf029f57d286458b6c86',
  // Puts the browser mocks behind a check for a window, which no test in the fast
  // project has.
  '4842c135decb7c99a38868ebcf12289e56e1e0485bde83713425ba679510b47f',
  // Waits at the end of a file for a fake browser database, which no test in the
  // fast project opens.
  'd810da180bdb0e186b48e0ab534e783100ac6ab8188aa40bf43c18dd382fe264',
  // Empties the selector cache of the browser stand-in before each test, which no
  // test in the fast project has.
  'd8366eda05a0b99da92aa0b776439dbb053a82c4a2552a1ea5598714c3f52f5a',
  // Only drops comments.
  '94bb39c2dbcb8c2be12521b5e39e3d875b9f848c74e457f0f01fac25a208d0d1',
];

module.exports = async () => {
  const setup = readFileSync(join(app, 'jest.setup.js'), 'utf8');
  const hash = createHash('sha256').update(setup.replaceAll('\r\n', '\n'));
  const found = hash.digest('hex');
  if (!SETUPS.includes(found)) {
    throw new Error(
      `MekStation's jest.setup.js changed (${found}). Bring harness/fast/setup.js in step with it, then add it to SETUPS in ${__filename}`,
    );
  }
  const own = require(join(app, 'jest.config.js'));
  const base = typeof own === 'function' ? await own() : own;
  const projects = base.projects.map((project) => ({
    ...project,
    rootDir: app,
  }));
  const unit = projects.find(({ displayName }) => displayName === 'unit');
  if (!unit) throw new Error('MekStation has no Jest project named unit');
  const fast = {
    ...unit,
    displayName: 'fast',
    roots: ['<rootDir>/scripts/miniatures'],
    testMatch: undefined,
    testRegex: [FAST],
    testEnvironment: join(__dirname, 'environment.cjs'),
    setupFilesAfterEnv: [join(__dirname, 'setup.js')],
  };
  unit.testPathIgnorePatterns = [...unit.testPathIgnorePatterns, FAST];
  return { ...base, rootDir: app, projects: [fast, ...projects] };
};
