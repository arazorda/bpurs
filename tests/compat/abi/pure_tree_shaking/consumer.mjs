import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  throw new Error("Usage: consumer.mjs <output-dir>");
}

const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);
assert.strictEqual(Main.entryValue, "LIVE_ABI_SENTINEL");

// Verify compiler emitted `/* #__PURE__ */` annotations in DeadLib/index.js
const deadLibJs = fs.readFileSync(path.join(outDir, "DeadLib", "index.js"), "utf8");
const pureCount = (deadLibJs.match(/\/\*\s*#__PURE__\s*\*\//g) || []).length;
assert.ok(pureCount >= 12, `Expected >= 12 /* #__PURE__ */ annotations in DeadLib/index.js, found ${pureCount}`);

console.log(`pure_tree_shaking: OK (pureAnnotations=${pureCount})`);
