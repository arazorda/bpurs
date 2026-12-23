import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

assert.equal(Main.resYes.tag, "Y");
assert.equal(Main.resNo.tag, "N");
assert.equal(Main.runSkolem.tag, "Y");
assert.equal(Main.runSkolem.other, 7);
console.log("chain_skolem_unknown: OK");
