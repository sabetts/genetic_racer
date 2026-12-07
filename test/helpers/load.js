'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', '..', 'src');

const CORE_FILES = fs
  .readdirSync(SRC)
  .filter((name) => /^\d\d-.*\.js$/.test(name) && name < '90-')
  .sort();

function loadRacer() {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const name of CORE_FILES) {
    const code = fs.readFileSync(path.join(SRC, name), 'utf8');
    vm.runInContext(code, context, { filename: name });
  }
  if (!sandbox.Racer) throw new Error('Racer namespace not created');
  return sandbox.Racer;
}

module.exports = { loadRacer, CORE_FILES };
