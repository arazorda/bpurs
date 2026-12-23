import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.okFirst, 100);
assert.equal(Main.okElse, 42);
console.log("chain_commit_no_fallback: OK");
