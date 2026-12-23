import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  throw new Error("Usage: consumer.mjs <output-dir>");
}

const load = (mod) => import(pathToFileURL(path.join(outDir, mod, "index.js")).href);

const Lib = await load("Lib");
const Foreign = await load("Foreign");
const ReExport = await load("ReExport");
const Main = await load("Main");

// 1. ADT constructor ABI: .create, instanceof, .value0 / .value1
assert.equal(typeof Lib.Just, "function");
assert.equal(typeof Lib.Just.create, "function");
const j1 = Lib.Just.create(42);
assert.ok(j1 instanceof Lib.Just, "Just.create(42) must be instanceof Just");
assert.equal(j1.value0, 42);

const j2 = new Lib.Just(99);
assert.ok(j2 instanceof Lib.Just, "new Just(99) must be instanceof Just");
assert.equal(j2.value0, 99);

assert.ok(Main.returnedJust instanceof Lib.Just);
assert.equal(Main.returnedJust.value0, 42);

const p = Lib.Pair.create("hello")(123);
assert.ok(p instanceof Lib.Pair, "Pair.create must be instanceof Pair");
assert.equal(p.value0, "hello");
assert.equal(p.value1, 123);
assert.ok(Main.returnedPair instanceof Lib.Pair);
assert.equal(Main.returnedPair.value0, "key");
assert.equal(Main.returnedPair.value1, 99);

// 2. Nullary constructor singleton identity: Nothing.value === returnedNothing
assert.ok(Lib.Nothing.value instanceof Lib.Nothing, "Nothing.value must be instanceof Nothing");
assert.strictEqual(Lib.Nothing.value, Lib.mkNothing, "Nothing.value === Lib.mkNothing");
assert.strictEqual(Lib.Nothing.value, Main.returnedNothing, "Nothing.value === Main.returnedNothing");
assert.strictEqual(Lib.Nothing.value, ReExport.Nothing.value, "Re-exported Nothing.value shares identity");
assert.ok(Main.nestedJust instanceof Lib.Just);
assert.strictEqual(Main.nestedJust.value0, Lib.Nothing.value, "Just Nothing preserves singleton identity");

// 3. Newtype identity function ABI: Age(42) === 42 AND Age.create === undefined
assert.equal(typeof Lib.Age, "function");
assert.strictEqual(Lib.Age(42), 42, "Age(42) must be identity function");
assert.strictEqual(Lib.Age.create, undefined, "Newtype constructor MUST NOT define .create");
assert.strictEqual(Main.age42, 42, "Newtype runtime value is erased payload");
assert.strictEqual(Lib.unwrapAge(42), 42);
assert.strictEqual(Lib.mkAge(55), 55);

// 4. Mixed ESM imports (direct, re-exported, FFI)
assert.strictEqual(ReExport.Just, Lib.Just, "Re-exported Just === Lib.Just");
assert.strictEqual(ReExport.Age, Lib.Age, "Re-exported Age === Lib.Age");
assert.ok(Main.fromReExport instanceof Lib.Just);
assert.equal(Main.fromReExport.value0, 77);
assert.equal(Main.sumFromForeign, 42);
assert.equal(Foreign.foreignAdd(10)(32), 42);
assert.equal(ReExport.foreignTag, "from-ffi");
assert.equal(Main.tagFromReExport, "from-ffi");

// 5. Higher-order PureScript function called from JS
assert.equal(Lib.describeMaybe((n) => `val=${n}`)(Lib.Just.create(7)), "val=7");
assert.equal(Lib.describeMaybe((n) => `val=${n}`)(Lib.Nothing.value), "Nothing");

console.log("canonical_adt_newtype: OK");
