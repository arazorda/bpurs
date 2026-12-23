import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.noWarnVta, 42);
assert.equal(Main.warnWildcard, 99);
console.log("typed_hole_and_wildcards: OK");
