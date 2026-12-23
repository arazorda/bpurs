import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  throw new Error("Usage: consumer.mjs <output-dir>");
}

const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

// 1. Closed-row record update (immutability + nested update)
const closedOrig = { x: 1, y: "stay", nested: { z: 2, keep: true } };
const closedUpdated = Main.updateClosed(closedOrig);
assert.equal(closedUpdated.x, 100);
assert.equal(closedUpdated.y, "stay");
assert.equal(closedUpdated.nested.z, 200);
assert.equal(closedUpdated.nested.keep, true);
assert.equal(closedOrig.x, 1, "original closed record must not be mutated");
assert.equal(closedOrig.nested.z, 2, "original nested record must not be mutated");

// 2. Open-row record update with own `__proto__` property (no Object.prototype pollution)
const protoObj = JSON.parse('{"x":1,"__proto__":{"polluted":true},"extra":"ok"}');
assert.ok(Object.prototype.hasOwnProperty.call(protoObj, "__proto__"));
const protoUpdated = Main.updateOpen(protoObj);
assert.equal(protoUpdated.x, 99);
assert.equal(protoUpdated.extra, "ok");
assert.equal(({}).polluted, undefined, "Object.prototype must NOT be polluted");
assert.equal(protoObj.x, 1, "original protoObj must not be mutated");
// Stock copy loop does `copy[$i] = r[$i]`, which triggers JS __proto__ setter on plain `{}` when `$i === "__proto__"`
// making `protoUpdated.polluted === true` via prototype chain of `protoUpdated` (while NOT polluting Object.prototype).
assert.equal(protoUpdated.polluted, true, "stock copy-loop __proto__ semantics must match purs 0.15.17");

// 3. Open-row record update with own `constructor` property
const ctorObj = { x: 1, constructor: "customCtor", other: 5 };
const ctorUpdated = Main.updateOpen(ctorObj);
assert.equal(ctorUpdated.x, 99);
assert.equal(ctorUpdated.constructor, "customCtor");
assert.equal(ctorUpdated.other, 5);
assert.ok(Object.prototype.hasOwnProperty.call(ctorUpdated, "constructor"));
assert.equal(ctorObj.x, 1);

// 4. Open-row record update with own enumerable getter
let getterCalls = 0;
const getterObj = {
  x: 1,
  get computed() {
    getterCalls++;
    return 777;
  },
};
const getterUpdated = Main.updateOpen(getterObj);
assert.equal(getterUpdated.x, 99);
assert.equal(getterUpdated.computed, 777);
assert.equal(getterCalls, 1, "own enumerable getter must be invoked once during open-row copy loop");
// Copied property on `getterUpdated` is a data property, so reading it again does not re-invoke getter
assert.equal(getterUpdated.computed, 777);
assert.equal(getterCalls, 1);

// 5. Open-row record update with computed/quoted/unicode keys + pass-through computed keys
const compOrig = { "a-b": 1, "123": "old", "😀": false, "extra-key": "keepMe" };
const compUpdated = Main.updateOpenComputed(compOrig);
assert.equal(compUpdated["a-b"], 7);
assert.equal(compUpdated["123"], "updated");
assert.equal(compUpdated["😀"], true);
assert.equal(compUpdated["extra-key"], "keepMe");
assert.equal(compOrig["a-b"], 1);

// 6. Nested open-row record update preserves outer and inner extra fields
const nestedOpen = { outerExtra: "out", inner: { k: 1, innerExtra: "in" } };
const nestedOpenUpdated = Main.updateOpenNested(nestedOpen);
assert.equal(nestedOpenUpdated.outerExtra, "out");
assert.equal(nestedOpenUpdated.inner.k, 42);
assert.equal(nestedOpenUpdated.inner.innerExtra, "in");
assert.equal(nestedOpen.inner.k, 1);

console.log("record_updates: OK");
