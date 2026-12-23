import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.strictEqual(Main.checkConsRev, Main.Proxy.value);
assert.strictEqual(Main.checkConsFwd, Main.Proxy.value);
assert.equal(Main.checkLacks, 11);
assert.strictEqual(Main.checkUnionRev, Main.Proxy.value);
assert.strictEqual(Main.checkNub, Main.Proxy.value);
assert.strictEqual(Main.checkRL, Main.Proxy.value);
console.log("prim_row_and_rowlist: OK");
