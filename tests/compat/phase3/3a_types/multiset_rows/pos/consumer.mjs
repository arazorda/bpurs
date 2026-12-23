import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.resOpen.a, 100);
assert.equal(Main.resOpen.b, "keep");
assert.equal(Main.resGet, 100);
assert.equal(Main.readSurrogate, 7);
assert.equal(Main.surrogateRec["\uD800"], 7);
assert.equal(Main.surrogateRec["\uDC00"], "lone");
assert.strictEqual(Main.symRow, Main.RProxy.value);
assert.strictEqual(Main.ctorRow, Main.RProxy.value);
console.log("multiset_rows: OK");
