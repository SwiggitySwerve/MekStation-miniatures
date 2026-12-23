// SPDX-License-Identifier: GPL-3.0-or-later
// Jest's Node environment with an ordinary global object.
//
// Jest runs each test file in a Node vm context. By default that context's
// global object sends every look-up of a name such as Math or Float32Array
// through C++, which is about a hundred times slower. Mesh code does it in
// every loop. With DONT_CONTEXTIFY a look-up costs what it costs elsewhere.
// Each test file still gets a fresh realm of its own.
const { createRequire } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');

// The copy that Jest itself uses, from the packages of the app under test.
const jest = createRequire(join(process.cwd(), 'node_modules/jest/bin/jest.js'));
const cli = createRequire(jest.resolve('jest-cli'));
const config = createRequire(cli.resolve('jest-config'));
const { TestEnvironment } = config('jest-environment-node');

const ordinary = vm.constants?.DONT_CONTEXTIFY;
if (!ordinary) {
  throw new Error(`Node ${process.version} has no DONT_CONTEXTIFY; use 22.12+`);
}

module.exports = class FastEnvironment extends TestEnvironment {
  constructor(...args) {
    const { createContext } = vm;
    let calls = 0;
    vm.createContext = () => {
      calls += 1;
      return createContext(ordinary);
    };
    try {
      super(...args);
    } finally {
      vm.createContext = createContext;
    }
    // Another Jest version may make its context in another way.
    if (calls !== 1) throw new Error(`Jest made ${calls} contexts, not 1`);
  }
};
