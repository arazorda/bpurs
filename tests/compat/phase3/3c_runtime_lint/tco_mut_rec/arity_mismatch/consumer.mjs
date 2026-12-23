import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

// Small depth returns exact value on both V8 and JSC
assert.equal(Main.f(10)(42), 42);

// On V8 (Node), baseline non-TCO arity-mismatched mutual recursion MUST overflow with RangeError.
// On JSC (Bun), ES6 strict-mode Proper Tail Calls execute `return g(...)(acc)` in constant stack.
if (typeof Bun === "undefined") {
  assert.throws(() => Main.f(100000)(42), RangeError, "Expected RangeError stack overflow on V8 for arity-mismatched mutual recursion");
} else {
  assert.equal(Main.f(100000)(42), 42);
}
console.log("tco_arity_mismatch: OK");
