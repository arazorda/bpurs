import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.ok(Main.letPolyKind instanceof Main.Triple);
assert.strictEqual(Main.letPolyKind.value0, Main.Proxy.value);
assert.strictEqual(Main.letPolyKind.value1, Main.Proxy.value);
assert.strictEqual(Main.letPolyKind.value2, Main.Proxy.value);
assert.ok(Main.wherePolyKind instanceof Main.Triple);
assert.strictEqual(Main.wherePolyKind.value0, Main.Proxy.value);
assert.strictEqual(Main.wherePolyKind.value1, Main.Proxy.value);
assert.strictEqual(Main.wherePolyKind.value2, Main.Proxy.value);
assert.strictEqual(Main.capturedSym, Main.Proxy.value);
console.log("polykind_let_gen: OK");
