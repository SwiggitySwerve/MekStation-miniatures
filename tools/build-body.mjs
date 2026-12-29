#!/usr/bin/env node
// Builds bodies/<mech>/<mech>.stl and parts.json from the .sculta scripts beside them.
//
//   node tools/build-body.mjs <mech> --sculta <path> [--source <folder> --python <path>] [--check]
//
// --check builds in memory, compares the result with the committed files and writes nothing.
// Sculta is a separate program that you install yourself. It is not part of this repository.
//
// The scripts run in name order. Sculta puts the parts of a script in alphabetical order. Together
// that fixes the default part order. The stl-parts option and print assemblies specify their own order.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { adaptationOf, assemblePrint, checkAdaptation } from './lib/adapted-body.mjs';
import { bodyProblem, joinParts, objParts, serializeParts, weldPart } from './lib/body.mjs';
import { parseArgs, sha256 } from './lib/hash.mjs';
import { improveDiagonals } from './lib/triangulation.mjs';

export const BODIES = join(import.meta.dirname, '..', 'bodies');

/** The program at `path`: its version, its SHA-256 and a way to turn a script into an OBJ. */
function scultaAt(path) {
  const run = (...args) => execFileSync(path, args, { encoding: 'utf8' });
  return {
    version: run('--version').trim().replace(/^sculta\s+/, ''),
    sha256: sha256(readFileSync(path)),
    evaluate(script) {
      const dir = mkdtempSync(join(tmpdir(), 'build-body-'));
      try {
        const obj = join(dir, 'body.obj');
        run('eval', '--no-fs', '--scene', '--out', obj, script);
        return readFileSync(obj, 'utf8');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

/** A fixed set of shared definitions, composed in the same order for every scene. */
function armorParts(dir, scripts, evaluate, triangulation) {
  const library = join(import.meta.dirname, '..', 'library', 'armor');
  const read = (file) => readFileSync(file, 'utf8').trimEnd() + '\n';
  const definitions = readdirSync(library).filter((file) => file.endsWith('.sculta')).sort()
    .map((file) => read(join(library, file))).join('');
  if (!definitions) throw new Error('Empty armor library');
  const stage = mkdtempSync(join(tmpdir(), 'armor-scenes-'));
  try {
    return scripts.flatMap((name) => {
      const scene = join(stage, name);
      writeFileSync(scene, definitions + read(join(dir, name)));
      return objParts(evaluate(scene), triangulation);
    });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** The STL and parts.json of the scripts in `dir`, as `{ stl, list }`. */
export function buildBody(dir, mech, { version, sha256: program, evaluate }, options = {}) {
  const files = readdirSync(dir);
  const scripts = files.filter((name) => name.endsWith('.sculta')).sort();
  if (!scripts.length) throw new Error(`no .sculta scripts in ${dir}`);
  const metadata = adaptationOf(dir);
  let distance, triangulation, assembly, library;
  if (files.includes('build.json')) {
    const config = JSON.parse(readFileSync(join(dir, 'build.json'), 'utf8'));
    distance = config?.weldDistance;
    if (!Number.isFinite(distance) || distance <= 0)
      throw new Error('build.json must specify a positive weldDistance');
    triangulation = config.triangulation;
    assembly = config.assembly;
    library = config.library;
    if (library !== undefined && (library !== 'armor' || metadata))
      throw new Error('Only original bodies can select the armor library');
    if (Object.keys(config).some((key) => !['weldDistance', 'triangulation', 'assembly', 'library'].includes(key)) ||
        (triangulation !== undefined && triangulation !== 'quality') ||
        (assembly !== undefined && assembly !== 'stl-parts'))
      throw new Error('build.json accepts weldDistance, optional triangulation "quality" and optional assembly "stl-parts" or library "armor"');
    if (metadata && assembly) throw new Error('assembly cannot override a print adaptation');
    if (metadata && triangulation) throw new Error('triangulation cannot override a print adaptation');
  }
  const shapes = metadata
    ? objParts(assemblePrint(dir, metadata.inputs, scripts, evaluate, options))
    : library === 'armor'
      ? armorParts(dir, scripts, evaluate, triangulation)
      : scripts.flatMap((name) => objParts(evaluate(join(dir, name)), triangulation));
  if (!shapes.length) throw new Error('body has no named parts');
  if (distance) {
    for (const shape of shapes) {
      shape[1] = weldPart(shape[1], distance);
      if (triangulation === 'quality') improveDiagonals(shape[1]);
    }
  }
  // Reproduce a collection of individual binary STLs without writing temporary files.
  // Their coordinates are float32 before scaling, and their filenames determine order.
  if (assembly === 'stl-parts') {
    for (const shape of shapes) {
      shape[1] = shape[1].map((face) => face.map((point) => point.map(Math.fround)));
    }
    shapes.sort(([a], [b]) => a === b ? 0 : a + '.stl' < b + '.stl' ? -1 : 1);
  }
  const { stl, parts } = joinParts(shapes);
  return {
    stl,
    list: { original: `${mech}.stl`, sha256: sha256(stl), sculta: { version, sha256: program }, ...metadata, parts },
  };
}

/** Read a committed body and refuse one whose STL and parts.json disagree. */
export function readBody(dir, mech) {
  const list = JSON.parse(readFileSync(join(dir, 'parts.json'), 'utf8'));
  if (list.original !== `${mech}.stl`) throw new Error(`parts.json describes ${list.original}, not ${mech}.stl`);
  const problem = bodyProblem(readFileSync(join(dir, list.original)), list);
  if (problem) throw new Error(problem);
  checkAdaptation(dir, list);
  return list;
}

/** Refuse a committed body that the scripts no longer give. The program itself may be another
 * build of Sculta: only its result counts. */
export function checkBody(dir, mech, { list }) {
  const committed = readBody(dir, mech);
  if (committed.sha256 !== list.sha256) throw new Error(`the scripts give ${list.sha256}, ${mech}.stl is ${committed.sha256}`);
  if (JSON.stringify(committed.parts) !== JSON.stringify(list.parts)) throw new Error('the scripts give other parts than parts.json lists');
}

function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2), ['check']);
  const [mech, ...rest] = positional;
  if (!/^[a-z0-9-]+$/.test(mech ?? '') || rest.length || !flags.sculta) {
    throw new Error('usage: build-body.mjs <mech> --sculta <path> [--source <folder> --python <path>] [--check]');
  }
  const dir = join(BODIES, mech);
  const built = buildBody(dir, mech, scultaAt(flags.sculta), { source: flags.source, python: flags.python });
  if (flags.check) {
    checkBody(dir, mech, built);
  } else {
    writeFileSync(join(dir, `${mech}.stl`), built.stl);
    writeFileSync(join(dir, 'parts.json'), serializeParts(built.list));
  }
  const triangles = built.list.parts.reduce((sum, [, count]) => sum + count, 0);
  console.log(`${flags.check ? 'Checked' : 'Built'} ${mech}: ${built.list.parts.length} parts, ${triangles} triangles, sha256 ${built.list.sha256}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
