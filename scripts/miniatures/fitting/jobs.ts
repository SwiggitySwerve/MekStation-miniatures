// SPDX-License-Identifier: GPL-3.0-or-later
// Runs a tool on many bodies, a few processes at a time.
import { spawn } from 'node:child_process';

/** Splits "--name value" and "--name" flags from the bodies. */
export function readArgs(
  argv: readonly string[],
  flags: readonly string[],
  switches: readonly string[] = [],
): { slugs: string[]; flag: Record<string, string | undefined> } {
  const slugs: string[] = [];
  const flag: Record<string, string | undefined> = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith('--') ? argv[i].slice(2) : undefined;
    if (!name) slugs.push(argv[i]);
    else if (switches.includes(name)) flag[name] = 'yes';
    else if (flags.includes(name) && argv[i + 1]) flag[name] = argv[++i];
    else throw Error('Unknown or empty option --' + name);
  }
  return { slugs, flag };
}

/** Each body gets a process of its own. The slowest take over a minute, and
 * one body uses one core. */
export const perBody = (
  tool: string,
  slugs: readonly string[],
  args: readonly string[],
  jobs: number,
): Promise<void> =>
  runAll(
    tool,
    slugs.map((slug) => [slug]),
    args,
    jobs,
  );

/** Each process gets an equal share of the bodies: for a tool which needs less
 * time for a body than a process needs to start. */
export const inShares = (
  tool: string,
  slugs: readonly string[],
  args: readonly string[],
  jobs: number,
): Promise<void> => runAll(tool, sharesOf(slugs, jobs), args, jobs);

export const sharesOf = (
  slugs: readonly string[],
  jobs: number,
): readonly (readonly string[])[] => {
  const count = Math.min(Math.ceil(jobs), slugs.length);
  return Array.from({ length: count }, (_, k) =>
    slugs.filter((_, i) => i % count === k),
  );
};

/** Does every body, also after one failed, then names those that failed. */
export async function everyBody(
  slugs: readonly string[],
  work: (slug: string) => Promise<boolean>,
): Promise<void> {
  const failed: string[] = [];
  for (const slug of slugs) {
    const good = await work(slug).catch((error: unknown) => {
      console.error(slug, error);
      return false;
    });
    if (!good) failed.push(slug);
  }
  if (failed.length) throw Error('Failed: ' + failed.join(', '));
}

async function runAll(
  tool: string,
  shares: readonly (readonly string[])[],
  args: readonly string[],
  jobs: number,
): Promise<void> {
  const queue = [...shares];
  const failed: string[] = [];
  const work = async () => {
    for (let share = queue.shift(); share; share = queue.shift()) {
      const run = spawn(
        process.execPath,
        ['--import', 'tsx', tool, ...share, ...args, '--jobs', '1'],
        { stdio: 'inherit' },
      );
      const code = await new Promise((done) => {
        run.on('close', done);
        run.on('error', () => done(1));
      });
      if (code === 0) continue;
      const [first, ...more] = share;
      failed.push(more.length ? `share of ${first}, see above` : first);
    }
  };
  await Promise.all(Array.from({ length: jobs }, work));
  if (failed.length) throw Error('Failed: ' + failed.join(', '));
}

/** Runs a tool's main function. Only a printed report belongs in its output. */
export function runTool(main: () => Promise<void>): void {
  console.debug = console.info = () => {};
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
