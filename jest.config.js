// SPDX-License-Identifier: GPL-3.0-or-later
// Jest for the model tools. harness/run.mjs runs it with app/ (the pinned
// MekStation checkout) as the working directory and this folder as rootDir.
// app/ holds its own copy of the old tools: only the proof mode may pick them.
const { existsSync, readFileSync } = require('node:fs');
const { join, posix } = require('node:path');

/** "paths" of app/tsconfig.json, which tsc and tsx read too. */
function appAliases() {
  const file = join(__dirname, 'app', 'tsconfig.json');
  // Without app/ there is nothing to map; harness/run.mjs stops such a run.
  if (!existsSync(file)) return [];
  // A tsconfig may hold comments and trailing commas. Strings stay whole.
  const json = readFileSync(file, 'utf8')
    .replace(
      /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
      (_, string) => string ?? '',
    )
    .replace(
      /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g,
      (_, string) => string ?? '',
    );
  const paths = JSON.parse(json).compilerOptions?.paths;
  if (!paths?.['@/*']) throw new Error(`${file} lists no "@/*" path`);
  return Object.entries(paths);
}

const aliases = appAliases();
// Every target of every alias, kept in its order: the later ones are fallbacks.
const aliasMapper = Object.fromEntries(
  aliases.map(([alias, targets]) => [
    `^${alias.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace('*', '(.*)')}$`,
    targets.map((t) => `<rootDir>/${posix.join('app', t.replace('*', '$1'))}`),
  ]),
);
// The app's source folders: the part of each target before its "*".
const sources = aliases
  .flatMap(([, targets]) => targets)
  .filter((target) => target.includes('*'))
  .map((target) => posix.join('app', target.split('*')[0], '.'));

const proof = process.env.HARNESS_PROOF_APP_TOOLS === '1';
const roots = proof
  ? ['app/scripts/miniatures', ...sources]
  : ['harness', 'scripts', ...sources];

module.exports = {
  rootDir: __dirname,
  roots: roots
    .filter((dir) => existsSync(join(__dirname, dir)))
    .map((dir) => `<rootDir>/${dir}`),
  testEnvironment: 'jsdom',
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  testPathIgnorePatterns: [
    '/node_modules/',
    ...(proof ? sources.map((dir) => `<rootDir>/${dir}/`) : ['<rootDir>/app/']),
  ],
  // The setup, transform and aliases follow app/jest.config.js.
  setupFilesAfterEnv: ['<rootDir>/app/jest.setup.js'],
  moduleNameMapper: {
    ...aliasMapper,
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
