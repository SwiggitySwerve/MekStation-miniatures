// A print-based body uses only verified local STL inputs. The normal pack
// reader checks the committed adaptation and never needs the original prints.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { objScene } from './body.mjs';
import { licenceName } from './credits.mjs';
import { sha256 } from './hash.mjs';

export function adaptationOf(dir) {
  const file = join(dir, 'adaptation.json');
  if (!existsSync(file)) {
    if (existsSync(join(dir, 'assemble.py'))) throw new Error('assemble.py requires adaptation.json');
    return;
  }
  const { source, inputs } = JSON.parse(readFileSync(file, 'utf8')) ?? {};
  const fields = ['listing', 'title', 'author', 'license', 'note'];
  if (fields.some((k) => typeof source?.[k] !== 'string' || !source[k].trim()) ||
      !URL.canParse(source.listing) || new URL(source.listing).protocol !== 'https:') {
    throw new Error('adaptation.json needs an HTTPS listing, title, author, license and change note');
  }
  licenceName(source.license);
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs) || !Object.keys(inputs).length ||
      Object.entries(inputs).some(([role, hash]) =>
        !/^[a-z][a-z0-9-]*$/.test(role) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))) {
    throw new Error('adaptation.json needs a SHA-256 for each input');
  }
  return { adaptation: source, inputs };
}

export function checkAdaptation(dir, { adaptation, inputs }) {
  const metadata = adaptationOf(dir);
  if (!isDeepStrictEqual(adaptation, metadata?.adaptation) || !isDeepStrictEqual(inputs, metadata?.inputs)) {
    throw new Error('adaptation.json and parts.json disagree on the source or input hashes');
  }
}

function matchingPrints(source, inputs) {
  const remaining = new Set(Object.values(inputs));
  const found = new Map();
  for (const file of readdirSync(source, { withFileTypes: true })) {
    if (!file.isFile() || !/\.stl$/i.test(file.name)) continue;
    const data = readFileSync(join(source, file.name));
    const hash = sha256(data);
    if (remaining.delete(hash)) found.set(hash, data.toString('base64'));
    if (!remaining.size) break;
  }
  return Object.fromEntries(Object.entries(inputs).map(([role, hash]) => {
    if (!found.has(hash)) throw new Error('missing ' + role + ' print with SHA-256 ' + hash);
    return [role, found.get(hash)];
  }));
}

/** Give the assembly script the exact bytes that were checked, never a
 * program, path or module from the folder of downloaded files. */
export function assemblePrint(dir, inputs, scripts, evaluate, { source, python, assemble }) {
  if (!source) throw new Error('this body needs --source <folder of local STL files>');
  if (!assemble && !python) throw new Error('this body needs --python <path to Python>');
  const prints = matchingPrints(source, inputs);
  const shapes = Object.fromEntries(scripts.map((name) => [
    name.slice(0, -'.sculta'.length), objScene(evaluate(join(dir, name))),
  ]));
  const job = { prints, scripts: shapes };
  if (assemble) return assemble(job);
  return execFileSync(python, ['-I', '-B', join(dir, 'assemble.py')], {
    input: JSON.stringify(job), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
}
