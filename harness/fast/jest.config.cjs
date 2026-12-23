// SPDX-License-Identifier: GPL-3.0-or-later
// MekStation's own Jest configuration, with the model tests that need no
// browser moved to a project with the fast environment. Run it with the
// MekStation checkout as the working directory:
//
//   node node_modules/jest/bin/jest.js --config <this file> \
//     --coverage=false --runTestsByPath scripts/miniatures/__tests__/x.test.ts
//
// Each file belongs to exactly one project, so none runs twice or not at all.
const { join } = require('node:path');

const app = process.cwd();
/** Model tests that draw into a document. */
const BROWSER = ['galleryAlignment', 'galleryReview'];
const FAST = `/scripts/miniatures/__tests__/(?!(?:${BROWSER.join('|')})\\.test\\.)`;

module.exports = async () => {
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
    testRegex: [`${FAST}.*\\.test\\.tsx?$`],
    testEnvironment: join(__dirname, 'environment.cjs'),
    setupFilesAfterEnv: [join(__dirname, 'setup.js')],
  };
  unit.testPathIgnorePatterns = [...unit.testPathIgnorePatterns, FAST];
  return { ...base, rootDir: app, projects: [fast, ...projects] };
};
