import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.ctorBox.value0, 42);
assert.equal(Main.ctorPair.value0, 7);
assert.equal(Main.ctorPair.value1, "hi");
assert.equal(Main.ctorWrap, "ok");
assert.equal(Main.resId, 10);
assert.equal(Main.resWild, "wild");
assert.strictEqual(Main.resPoly, Main.Proxy.value);
assert.equal(Main.resClassInt, "Int");
assert.equal(Main.resClassStr, "String");
assert.equal(Main.resDirectMember, "Int");
console.log("vta_class_and_ctor: OK");
