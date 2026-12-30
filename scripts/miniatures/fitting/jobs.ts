// SPDX-License-Identifier: GPL-3.0-or-later
// Runs a tool once per body, a few at a time.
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
export async function perBody(
  tool: string,
  slugs: readonly string[],
  args: readonly string[],
  jobs: number,
): Promise<void> {
  const queue = [...slugs];
  const failed: string[] = [];
  const work = async () => {
    for (let slug = queue.shift(); slug; slug = queue.shift()) {
      const run = spawn(
        process.execPath,
        ['--import', 'tsx', tool, slug, ...args, '--jobs', '1'],
        { stdio: 'inherit' },
      );
      const code = await new Promise((done) => {
        run.on('close', done);
        run.on('error', () => done(1));
      });
      if (code !== 0) failed.push(slug);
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
