// SPDX-License-Identifier: GPL-3.0-or-later
// Shares the tests of one long file out to several machines. The planner of the
// hosted run (hosted.mjs) and the Jest environment both use assignParts, on
// each machine by itself, so it must give the same answer everywhere.

/**
 * The part, from 0, of each test: the longest test first, each to the part with
 * the least work so far. `seconds` holds recorded times by full test name; a
 * test without one counts as the average. `names` are the file's tests in the
 * order they are declared.
 */
function assignParts(names, seconds, of) {
  if (!Number.isInteger(of) || of < 1) {
    throw new Error(`the number of parts must be 1 or more, not ${of}`);
  }
  const known = Object.values(seconds);
  const average = known.length
    ? known.reduce((sum, s) => sum + s, 0) / known.length
    : 1;
  const time = (i) =>
    Object.hasOwn(seconds, names[i]) ? seconds[names[i]] : average;
  const totals = Array.from({ length: of }, () => 0);
  // Ties: the test declared first, then the part with the lowest number. A test
  // of no length still weighs a little, so that no part is left without one.
  const longest = names.map((_, i) => i);
  longest.sort((a, b) => time(b) - time(a) || a - b);
  const parts = new Array(names.length);
  for (const i of longest) {
    const part = totals.indexOf(Math.min(...totals));
    parts[i] = part;
    totals[part] += Math.max(time(i), 0.001);
  }
  return parts;
}

/** The tests of a jest-circus tree in the order declared, with full names. */
function listTests(block, titles = []) {
  return block.children.flatMap((child) =>
    child.type === 'describeBlock'
      ? listTests(child, [...titles, child.name])
      : [{ test: child, name: [...titles, child.name].join(' ') }],
  );
}

/**
 * Skip the tests of the other parts. `part` counts from 1. A test that the file
 * itself skips stays skipped, and so passes in no part.
 */
function skipOtherParts(rootBlock, { part, of, seconds }) {
  if (!Number.isInteger(part) || part < 1 || part > of) {
    throw new Error(`there is no part ${part} of ${of}`);
  }
  const tests = listTests(rootBlock);
  const parts = assignParts(
    tests.map(({ name }) => name),
    seconds,
    of,
  );
  tests.forEach(({ test }, i) => {
    if (parts[i] !== part - 1) test.mode = 'skip';
  });
}

module.exports = { assignParts, skipOtherParts };
