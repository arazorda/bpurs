import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.treeDepth, 2);
assert.equal(Main.letGen.value0, 42);
assert.equal(Main.letGen.value1, "hello");
assert.equal(Main.resWhereGen.value0.value0, "tag");
assert.equal(Main.resWhereGen.value0.value1, true);
assert.equal(Main.resWhereGen.value1.value0, "tag");
assert.equal(Main.resWhereGen.value1.value1, 7);
console.log("poly_rec_and_let_gen: OK");
