import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
const Main = await import(pathToFileURL(path.join(outDir, "Main", "index.js")).href);

// ABI-neutral assertions so this consumer works identically on both stock purs JS and purs-backend-es output
assert.equal(Main.computeNothing, 0);
assert.equal(Main.computeJust, 42);
assert.equal(Main.described, "int");
const updated = Main.recUpdate({ x: 41, y: "ok" });
assert.equal(updated.x, 42);
assert.equal(updated.y, "ok");
console.log("corefn_backend_es: OK");
