import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.sampleArr.length, 3);
assert.equal(Main.sampleArr[0].value0, 10);
assert.strictEqual(Main.sampleArr[1], Main.Nothing.value);
assert.equal(Main.sampleArr[2].value0, 20);
assert.equal(Main.samplePhantom, 99);
assert.equal(Main.sampleRow.a, 42);
assert.equal(Main.sampleRow.b, "row");
assert.equal(Main.sampleHK.value0, 1);
assert.equal(Main.sampleHK.value1, 2);
assert.ok(Main.sampleMu instanceof Main.Just);
assert.strictEqual(Main.sampleMu.value0, Main.Nothing.value);
assert.equal(Main.sampleGiven.value0, 7);
console.log("coercible_and_roles: OK");
