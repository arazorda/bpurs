import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

// Exercise both termination paths and reuse the partially applied function.
const depth = Number(process.argv[3] ?? 100);
for (const n of [0, 1, 10, depth, depth + 1]) {
  const partial = Main.f(n);
  assert.equal(partial(42), 42);
  assert.equal(partial(-7), -7);
}
console.log("tco_arity_mismatch: OK");
