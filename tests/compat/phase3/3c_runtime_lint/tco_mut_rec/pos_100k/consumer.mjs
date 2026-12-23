import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.even(100000), true);
assert.equal(Main.even(100001), false);
assert.equal(Main.count(100000)(0), 100000);
assert.equal(Main.mod3(100001), 2);
console.log("tco_mut_rec_100k: OK");
