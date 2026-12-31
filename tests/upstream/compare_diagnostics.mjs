/**
 * Compare two run_upstream.mjs --json reports, keeping duplicate diagnostics.
 *   node tests/upstream/compare_diagnostics.mjs stock.json actual.json [baseline.json]
 * With a baseline, fail only on new differences. The stock runner can reject
 * programs requiring non-CLI flags, so report those explicitly as unscored.
 */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const [reference, candidate, baseline] = process.argv.slice(2);
assert(candidate, "Expected stock and candidate report paths");
let tag;
function read(file) {
  const { results, purescriptTag } = JSON.parse(readFileSync(file, "utf8"));
  assert(purescriptTag, "Missing PureScript version in " + file);
  tag ??= purescriptTag;
  assert.equal(purescriptTag, tag, "Mismatched PureScript versions");
  const cases = new Map(results.map(row => [row.id, row]));
  assert.equal(cases.size, results.length, "Duplicate fixture ID");
  return cases;
}
function key({ errorCode, filename, position }, ranges) {
  if (!ranges) return errorCode;
  const p = position;
  return [errorCode, filename, p && [p.startLine, p.startColumn, p.endLine, p.endColumn].join(":")].join(" ");
}
function differences(expected, actual, ranges) {
  const delta = new Map();
  for (const [items, sign] of [[expected, 1], [actual, -1]]) {
    for (const item of items) {
      const k = key(item, ranges);
      delta.set(k, (delta.get(k) ?? 0) + sign);
    }
  }
  return [...delta].filter(([, n]) => n).sort();
}

const stock = read(reference);
const current = read(candidate);
const previous = baseline && read(baseline);
const summary = {};
let regressions = 0;
for (const [id, ref] of stock) {
  const got = current.get(id);
  const old = previous?.get(id);
  assert(got && (!previous || old), 'Missing fixture ' + id);
  if (got.status !== "pass") {
    console.error("Failed fixture", id);
    regressions++;
  }
  if (ref.status !== "pass") {
    console.error("Unscored stock result", id, ref.status);
    continue;
  }
  for (const field of ["errors", "warnings"]) {
    const group = ref.suite + "/" + field;
    const counts = summary[group] ??= { total: 0, codes: 0, ranges: 0 };
    counts.total++;
    if (differences(ref[field], got[field], false).length) counts.codes++;
    const diff = differences(ref[field], got[field], true);
    if (!diff.length) continue;
    counts.ranges++;
    const prior = new Map(old && differences(ref[field], old[field], true));
    const worse = diff.some(([k, n]) => (prior.get(k) ?? 0) * Math.sign(n) < Math.abs(n));
    if (worse) regressions++;
    console.log(JSON.stringify({ id, field, worse, diff }));
  }
}
console.error(JSON.stringify({ summary, regressions }, null, 2));
if (regressions) process.exitCode = 1;
