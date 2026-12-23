// SPDX-License-Identifier: GPL-3.0-or-later
// Jest for the model tools. harness/run.mjs runs it with app/ (the pinned
// MekStation checkout) as the working directory and this folder as rootDir.
// app/ holds its own copy of the old tools: only the proof mode may pick them.
const { existsSync } = require('node:fs');
const { join } = require('node:path');

const proof = process.env.HARNESS_PROOF_APP_TOOLS === '1';
const roots = proof
  ? ['app/scripts/miniatures', 'app/src']
  : ['harness', 'scripts', 'app/src'];

module.exports = {
  rootDir: __dirname,
  roots: roots
    .filter((dir) => existsSync(join(__dirname, dir)))
    .map((dir) => `<rootDir>/${dir}`),
  testEnvironment: 'jsdom',
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  testPathIgnorePatterns: [
    '/node_modules/',
    proof ? '<rootDir>/app/src/' : '<rootDir>/app/',
  ],
  // The setup, transform and aliases follow app/jest.config.js.
  setupFilesAfterEnv: ['<rootDir>/app/jest.setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/app/src/$1',
    '^.+\\.module\\.(css|sass|scss)$': 'identity-obj-proxy',
  },
  transform: {
    '^.+\\.(ts|tsx|js|jsx)$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', tsx: true, decorators: false },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'commonjs' },
      },
    ],
  },
  // ESM-only packages that Jest must transform, three's examples among them.
  transformIgnorePatterns: [
    'node_modules/(?!(react-dnd|dnd-core|@react-dnd|react-dnd-html5-backend|react-window|three/examples/jsm)/)',
  ],
};
