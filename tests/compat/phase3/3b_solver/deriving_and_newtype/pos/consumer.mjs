import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);
const OrdMod = await import(pathToFileURL(path.join(outDir, "Data.Ordering", "index.js")).href);

assert.equal(Main.resEqTrue, true);
assert.equal(Main.resEqFalse, false);
assert.strictEqual(Main.resOrdBox, OrdMod.LT.value);
assert.strictEqual(Main.resOrdScore, OrdMod.LT.value);
assert.ok(Main.resMapBox instanceof Main.Full);
assert.equal(Main.resMapBox.value0, 15);
assert.ok(Main.resMapMyBox instanceof Main.Full);
assert.equal(Main.resMapMyBox.value0, 17);
assert.ok(Main.resGeneric instanceof Main.Full);
assert.equal(Main.resGeneric.value0, 99);
assert.equal(Main.resNewtype, 123);
console.log("deriving_and_newtype: OK");
