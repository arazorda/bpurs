import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.resultMap, 42);
assert.equal(Main.resultBind, 42);
console.log("lazy_init_recursive_dict: OK");
