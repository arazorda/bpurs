import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.redundant(Main.Red.value), 1);
assert.equal(Main.redundant(Main.Green.value), 2);
assert.equal(Main.redundant(Main.Blue.value), 3);
assert.equal(Main.call0, 100);
assert.equal(Main.call1, 200);
assert.throws(() => Main.callAny(2), Error, "Expected failed pattern match Error on unmatched guarded partial input");
console.log("partial_exhaustiveness: OK");
