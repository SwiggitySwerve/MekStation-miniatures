// SPDX-License-Identifier: GPL-3.0-or-later
// The checks harness/run.mjs makes. Node built-ins only: no install needed.

import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function git(dir, ...args) {
  const env = { ...process.env };
  // A Git hook sets these, and they would override -C.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) {
    delete env[name];
  }
  return execFileSync('git', ['-C', dir, '--no-optional-locks', ...args], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1 << 26,
  }).trim();
}

/** True when `path` is `dir` or lies under it. */
export function isInside(dir, path) {
  const rel = relative(dir, path);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Why `appRoot` is not a clean checkout of `pin`, or null when it is. */
export function appProblem(appRoot, pin) {
  if (!/^[0-9a-f]{40}$/.test(pin)) {
    return `app.pin must hold a full 40-character commit SHA, not "${pin}"`;
  }
  // A link resolves to a checkout elsewhere, where app code would load its
  // packages (a second three) from that folder's parents.
  if (lstatSync(appRoot, { throwIfNoEntry: false })?.isSymbolicLink()) {
    return `${appRoot} is a link; make it a real clone or worktree at that path`;
  }
  const notCheckout = `${appRoot} is not a Git checkout of MekStation; see README.md`;
  let top;
  try {
    top = git(appRoot, 'rev-parse', '--show-toplevel');
  } catch {
    return notCheckout;
  }
  // A plain folder inside another checkout answers with that checkout's top.
  if (realpathSync.native(top) !== realpathSync.native(appRoot)) {
    return notCheckout;
  }
  const head = git(appRoot, 'rev-parse', 'HEAD');
  if (head !== pin) return `app/ is at ${head}, but the pin is ${pin}`;
  // lstat, so that a dangling link counts too.
  if (lstatSync(join(appRoot, 'node_modules'), { throwIfNoEntry: false })) {
    return 'app/ has its own node_modules; remove it, so packages (and three) load only from the repository root';
  }
  const status = git(
    appRoot,
    'status',
    '--porcelain',
    '--untracked-files=normal',
  );
  if (status) return `app/ is not clean:\n${status}`;
  return null;
}

const directSpecs = (pkg) => ({
  ...pkg.dependencies,
  ...pkg.devDependencies,
});

/** Where package.json or the lockfile differ from the pinned app's. */
export function versionProblems({ pkg, lock, appPkg, appLock }) {
  const problems = [];
  const compare = (field, ours, theirs) => {
    for (const [name, spec] of Object.entries(ours)) {
      if (JSON.stringify(theirs[name]) === JSON.stringify(spec)) continue;
      problems.push(
        `package.json ${field}: ${name} is ${JSON.stringify(spec)}, the pinned app has ${JSON.stringify(theirs[name]) ?? 'no such entry'}`,
      );
    }
  };
  compare('packages', directSpecs(pkg), directSpecs(appPkg));
  compare('overrides', pkg.overrides ?? {}, appPkg.overrides ?? {});
  for (const name of Object.keys(directSpecs(pkg))) {
    if (!lock.packages[`node_modules/${name}`]) {
      problems.push(`package-lock.json: ${name} has no entry`);
    }
  }
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path === '') continue;
    const app = appLock.packages[path];
    if (app?.version !== entry.version || app?.integrity !== entry.integrity) {
      problems.push(
        `package-lock.json: ${path} is ${entry.version}, the pinned app has ${app?.version ?? 'no such entry'}`,
      );
    }
  }
  return problems;
}

// Print files, archives, and built model files.
const FORBIDDEN = new Set(
  '.stl .3mf .obj .step .zip .7z .rar .glb .webp'.split(' '),
);
/** The one STL that may be published: MekStation's own built body, beside its list of parts. */
const isBody = (file, files) => {
  const [, dir] = /^(bodies\/([a-z0-9-]+))\/\2\.stl$/.exec(file) ?? [];
  return dir !== undefined && files.includes(`${dir}/parts.json`);
};
// A path into somebody's home folder. Placeholders such as <name> do not match.
const USER_PATHS = [
  /[a-z]:[\\/]+Users[\\/]+[\w.-]+/i, // Windows, also JSON-escaped
  /(?<![\w.])\/(?:mnt\/)?[a-z]\/Users\/[\w.-]+/i, // Git Bash and WSL
  /(?<![\w.])\/(?:home|Users)\/[\w.-]+/, // Linux and macOS
];

/**
 * What must not be published among `files` (repository-relative paths).
 * `read(file)` returns its text, or null when there is nothing to read.
 */
export function publicationProblems(files, read) {
  const problems = [];
  for (const file of files) {
    if (file === 'app' || file.startsWith('app/')) {
      problems.push(`${file}: the MekStation checkout must not be committed`);
    } else if (FORBIDDEN.has(extname(file).toLowerCase())) {
      if (!isBody(file, files)) {
        problems.push(
          `${file}: print, archive and model files are not published`,
        );
      }
    } else {
      const lines = (read(file) ?? '').split('\n');
      const line = lines.findIndex((text) =>
        USER_PATHS.some((pattern) => pattern.test(text)),
      );
      if (line !== -1) {
        problems.push(`${file}: line ${line + 1} holds a user-folder path`);
      }
    }
  }
  return problems;
}

/**
 * Why a Jest JSON report does not prove that the tests passed. `requested`
 * holds the absolute test files named on the command line. In proof mode every
 * test must be one of the old tools' tests in app/; otherwise none may be.
 */
export function reportProblems({
  report,
  toolsRoot,
  appRoot,
  proof,
  requested,
  requireModels,
}) {
  const problems = [];
  const name = (file) => relative(toolsRoot, file).split(sep).join('/');
  if (report.testResults.length === 0 || !report.numTotalTests) {
    problems.push('no tests ran');
  }
  for (const result of report.testResults) {
    const ran = result.assertionResults.some(
      ({ status }) => status === 'passed' || status === 'failed',
    );
    if (!ran) problems.push(`${name(result.name)} ran no test`);
    if (!proof && isInside(appRoot, result.name)) {
      problems.push(`${name(result.name)} is inside app/`);
    }
    if (
      proof &&
      !isInside(join(appRoot, 'scripts', 'miniatures'), result.name)
    ) {
      problems.push(`${name(result.name)} is outside app/scripts/miniatures`);
    }
  }
  const reported = new Set(report.testResults.map((r) => resolve(r.name)));
  for (const file of requested) {
    if (!reported.has(resolve(file)))
      problems.push(`${name(file)} did not run`);
  }
  if (
    !report.success ||
    report.numFailedTests ||
    report.numFailedTestSuites ||
    report.numRuntimeErrorTestSuites
  ) {
    problems.push(`Jest failed: ${report.numFailedTests} failed test(s)`);
  }
  const skipped = report.numPendingTests + (report.numTodoTests ?? 0);
  if (requireModels && skipped > 0) {
    problems.push(`${skipped} test(s) skipped, with model files required`);
  }
  return problems;
}
