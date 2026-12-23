import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  throw new Error("Usage: consumer.mjs <output-dir>");
}

const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

// 1. Int multiplication overflow: stock `((x * y) | 0)` === 0 (distinct from Math.imul === 1)
assert.strictEqual(Main.mulOverflowConst, 0, "((2147483647 * 2147483647) | 0) must be 0, not Math.imul's 1");
assert.strictEqual(Main.mulDyn(2147483647)(2147483647), 0, "dynamic Int mul overflow must also be 0");
assert.strictEqual(Main.mulDyn(6)(7), 42);

// 2. Saturated recognized `zshr` vs opaque higher-order `Data.Int.Bits.zshr`
assert.strictEqual(Main.zshrSatConst, -8, "saturated zshr (-8) 0 must emit (-8 >>> 0) | 0 === -8");
assert.strictEqual(Main.zshrSatDyn(-8)(0), -8, "dynamic saturated zshr (-8) 0 must be -8");
assert.strictEqual(Main.zshrShift32, -8, "saturated zshr (-8) 32 must be -8");
assert.strictEqual(
  Main.zshrHigherOrder,
  4294967288,
  "higher-order opaque Data.Int.Bits.zshr (-8) 0 must return unsigned 4294967288"
);

// 3. Short-circuit Booleans (saturated `conj` / `disj` must NOT evaluate RHS thunk)
let conjThunkCalled = 0;
assert.strictEqual(
  Main.shortConj(false)(() => {
    conjThunkCalled++;
    throw new Error("shortConj(false) MUST short-circuit and not invoke RHS");
  }),
  false
);
assert.strictEqual(conjThunkCalled, 0);
assert.strictEqual(
  Main.shortConj(true)(() => {
    conjThunkCalled++;
    return true;
  }),
  true
);
assert.strictEqual(conjThunkCalled, 1);

let disjThunkCalled = 0;
assert.strictEqual(
  Main.shortDisj(true)(() => {
    disjThunkCalled++;
    throw new Error("shortDisj(true) MUST short-circuit and not invoke RHS");
  }),
  true
);
assert.strictEqual(disjThunkCalled, 0);
assert.strictEqual(
  Main.shortDisj(false)(() => {
    disjThunkCalled++;
    return true;
  }),
  true
);
assert.strictEqual(disjThunkCalled, 1);

// 4. Higher-order Boolean operations
assert.strictEqual(Main.hoConj(true)(false), false);
assert.strictEqual(Main.hoConj(true)(true), true);
assert.strictEqual(Main.hoDisj(false)(true), true);
assert.strictEqual(Main.hoDisj(false)(false), false);

console.log("primops_and_recognition: OK");
