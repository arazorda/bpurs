import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.resA.value0, 42);
assert.equal(Main.resA.value1, "ok");
assert.equal(Main.resB.value0, 42);
assert.equal(Main.resB.value1, "ok");
assert.equal(Main.resNested, 99);
console.log("skolem_identity: OK");
