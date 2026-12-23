import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.strictEqual(Main.checkSymCmp, Main.Proxy.value);
assert.equal(Main.checkSymCons.h, "😀");
assert.equal(Main.checkSymCons.t, "a");
assert.equal(Main.checkAppFwd.s, "foobar");
assert.equal(Main.checkAppRevL.s, "foo");
assert.equal(Main.checkAppRevR.s, "bar");
assert.equal(Main.checkAdd.n, 7);
assert.equal(Main.checkMul.n, -21);
assert.strictEqual(Main.checkIntCmp, Main.Proxy.value);
assert.equal(Main.checkToStr.s, "-42");
assert.equal(Main.checkBoolTrue, true);
assert.equal(Main.checkBoolFalse, false);
assert.strictEqual(Main.checkOrdProxy, Main.Proxy.value);
console.log("prim_symbol_and_int: OK");
