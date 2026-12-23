import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
let caught = null;
try {
  await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);
} catch (err) {
  caught = err;
}

assert.ok(caught instanceof ReferenceError, `Expected ReferenceError on forced lazy-init cycle, got: ${caught}`);
assert.match(caught.message, /was needed before it finished initializing/);
console.log("lazy_init_forced_cycle: OK");
