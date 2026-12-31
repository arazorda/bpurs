#!/usr/bin/env node
/**
 * Phase 4 Incremental-vs-Clean Equivalence & Fault-Injection Harness for `bpurs`.
 * Runnable on BOTH `node` and `bun` with zero external dependencies.
 *
 * Tests 16 incremental compilation scenarios:
 *   1. No-op rebuild (0 modules compiled, fast fresh-process latency, byte-identical artifacts)
 *   2. Same-interface body edit invalidates consumers of inlined code
 *   3. Exported type / interface edit (invalidates dependents, byte-identical to clean)
 *   4. FFI edit & target switch (`corefn,docs` <-> `js`)
 *   5. Failed-build partial-commit recovery (fix failing leaf -> compiles ONLY leaf)
 *   6. Crash-repair corrupted artifacts (`index.js`, `module.psmi`, `corefn.json`, `bpurs-manifest.bin`)
 *   7. Stock `cache-db.json` takeover invalidation (both clean & no-op builds)
 *   8. Worker `1` vs `N` determinism (`--jobs 1` vs `--jobs 4` vs default vs `--no-cache`)
 *   9. Randomized incremental edit fuzzer (multi-step edit/switch/fault/error sequence vs clean build)
 *
 *  10–12. Cross-module optimization dependencies, workerization and early cutoff
 *  13. Unchanged retry after an incompatible interface edit (also checked against stock purs)
 *  14. Recovery after an inlined value changes while an independent sibling fails
 *  15. Invalidate a folded bound when only its foreign implementation changes
 *  16. Restore a closed Spago package snapshot across fresh output directories
 *
 * Usage:
 *   node tests/incremental/run_incremental.mjs --compiler ./bpurs [--seed 42] [--fuzz-steps 20] [--json]
 *   bun  tests/incremental/run_incremental.mjs --compiler ./bpurs [--seed 42] [--fuzz-steps 20] [--json]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const opts = {
    compiler: "",
    seed: 42,
    fuzzSteps: 20,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--compiler") opts.compiler = argv[++i];
    else if (a === "--seed") opts.seed = Number.parseInt(argv[++i], 10);
    else if (a === "--fuzz-steps") opts.fuzzSteps = Number.parseInt(argv[++i], 10);
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node tests/incremental/run_incremental.mjs --compiler PATH [--seed N] [--fuzz-steps N] [--json]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!opts.compiler) {
    throw new Error("Missing required --compiler PATH argument");
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const compilerBin = path.resolve(opts.compiler);
const runtimeName = typeof Bun !== "undefined" ? "bun" : "node";

if (!fs.existsSync(compilerBin)) {
  console.error(`Compiler binary not found: ${compilerBin}`);
  process.exit(2);
}

// =============================================================================
// Utilities: Temp dirs, Compiler Runner, Artifact Tree Comparison, PRNG
// =============================================================================

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (content === null) {
      if (fs.existsSync(full)) fs.rmSync(full, { force: true });
    } else {
      fs.writeFileSync(full, content, "utf8");
    }
  }
}

function runBpurs(cwd, outDir, globs, extraArgs = []) {
  const args = ["compile", "--json-errors", "-o", outDir, ...extraArgs, ...globs];
  const t0 = performance.now();
  const res = spawnSync(compilerBin, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const elapsedMs = performance.now() - t0;
  const compiledModules = [];
  for (const line of (res.stderr || "").split(/\r?\n/)) {
    const m = line.match(/^\[\d+\s+of\s+\d+\]\s+Compiling\s+(.+)$/);
    if (m) compiledModules.push(m[1].trim());
  }
  let diagJson = null;
  if (res.stdout && res.stdout.trim()) {
    try {
      diagJson = JSON.parse(res.stdout);
    } catch {
      diagJson = null;
    }
  }
  return {
    status: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    elapsedMs,
    compiledModules,
    diagJson,
  };
}

function collectFilesMap(dir, excludeSet = new Set()) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  function walk(cur, relBase) {
    const entries = fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full, rel);
      } else if (ent.isFile()) {
        if (!excludeSet.has(rel)) {
          out.set(rel, fs.readFileSync(full));
        }
      }
    }
  }
  walk(dir, "");
  return out;
}

/**
 * Compare two output directories byte-for-byte.
 * When `expectedTargets` is provided, only compares files belonging to `expectedTargets`
 * (since switching from `corefn,docs,js` -> `js` legitimately leaves previous `corefn.json`
 * files on disk in incremental mode, while clean `js` only produces `js` files!).
 */
function assertDirsByteEqual(incrDir, cleanDir, label, compareAllExact = true) {
  const incrMap = collectFilesMap(incrDir);
  const cleanMap = collectFilesMap(cleanDir);

  const diffs = [];
  // Every file in cleanDir MUST exist in incrDir with 100% identical bytes!
  for (const [rel, cleanBuf] of cleanMap.entries()) {
    const incrBuf = incrMap.get(rel);
    if (!incrBuf) {
      diffs.push(`missing in incremental: ${rel}`);
    } else if (!cleanBuf.equals(incrBuf)) {
      diffs.push(`byte mismatch in ${rel} (incr=${incrBuf.length}B vs clean=${cleanBuf.length}B)`);
    }
  }
  if (compareAllExact) {
    for (const rel of incrMap.keys()) {
      if (!cleanMap.has(rel)) {
        diffs.push(`unexpected extra file in incremental: ${rel}`);
      }
    }
  }
  if (diffs.length > 0) {
    throw new Error(`[${label}] Output mismatch vs clean build:\n  ${diffs.join("\n  ")}`);
  }
  return cleanMap.size;
}

async function importExportVal(outDir, moduleName, exportName) {
  const jsPath = path.join(outDir, moduleName, "index.js");
  const url = pathToFileURL(jsPath).href;
  const script = `import(${JSON.stringify(url)}).then((m) => { process.stdout.write(JSON.stringify(m[${JSON.stringify(exportName)}])); })`;
  const res = spawnSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`Runtime import of ${moduleName}.${exportName} failed (rc=${res.status}): ${res.stderr}`);
  }
  return JSON.parse(res.stdout);
}

function assertEq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(`${msg}: expected ${b}, got ${a}`);
  }
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Mulberry32 deterministic PRNG
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =============================================================================
// Standard Multi-Module Fixture Builder
// =============================================================================

function makeDiamondProject({
  coreVal = 10,
  privFactor = 2,
  mathBodyBonus = 1,
  mathExportedRet = "Int",
  appUsesNewType = false,
  ffiAdd = 5,
  extraMathExport = false,
} = {}) {
  const coreSrc = [
    "module Core (Box(..), unbox, baseVal, addInt, (+)) where",
    "foreign import addInt :: Int -> Int -> Int",
    "infixl 6 addInt as +",
    "data Box a = Box a",
    "unbox :: forall a. Box a -> a",
    "unbox (Box x) = x",
    "baseVal :: Int",
    `baseVal = ${coreVal}`,
    "",
  ].join("\n");

  const coreJs = "export const addInt = (a) => (b) => (a + b) | 0;\n";

  const mathExports = extraMathExport ? "(compute, extraHelper)" : "(compute)";
  const mathComputeSig = mathExportedRet === "Int" ? "compute :: Int -> Int" : "compute :: Int -> { val :: Int, tag :: String }";
  const mathComputeBody =
    mathExportedRet === "Int"
      ? `compute x = privateScale x + ${mathBodyBonus}`
      : `compute x = { val: privateScale x + ${mathBodyBonus}, tag: "v2" }`;

  const mathSrc = [
    `module MathLib ${mathExports} where`,
    "import Core (Box(..), unbox, baseVal, (+))",
    "privateScale :: Int -> Int",
    `privateScale n = n + baseVal + ${privFactor}`,
    mathComputeSig,
    mathComputeBody,
    ...(extraMathExport ? ["extraHelper :: Int -> Int", "extraHelper n = n + 7"] : []),
    "",
  ].join("\n");

  const strSrc = [
    "module StrLib (greet, foreignBias) where",
    "foreign import foreignBias :: Int -> Int",
    "greet :: String -> String",
    'greet s = s',
    "",
  ].join("\n");

  const strJs = `export const foreignBias = (n) => (n + ${ffiAdd}) | 0;\n`;

  const appBody = appUsesNewType
    ? [
        "module App (runApp) where",
        "import MathLib (compute)",
        "import StrLib (foreignBias)",
        "runApp :: Int -> Int",
        "runApp n = foreignBias (compute n).val",
        "",
      ].join("\n")
    : [
        "module App (runApp) where",
        "import MathLib (compute)",
        "import StrLib (foreignBias)",
        "runApp :: Int -> Int",
        "runApp n = foreignBias (compute n)",
        "",
      ].join("\n");

  const mainSrc = [
    "module Main (answer) where",
    "import App (runApp)",
    "import Core (Box(..), unbox)",
    "answer :: Int",
    "answer = runApp (unbox (Box 3))",
    "",
  ].join("\n");

  return {
    "src/Core.purs": coreSrc,
    "src/Core.js": coreJs,
    "src/MathLib.purs": mathSrc,
    "src/StrLib.purs": strSrc,
    "src/StrLib.js": strJs,
    "src/App.purs": appBody,
    "src/Main.purs": mainSrc,
  };
}

// =============================================================================
// Test Runner & All 9 Phase 4 Exit Gate Scenarios
// =============================================================================

const results = [];

async function runCase(name, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    const ms = (performance.now() - t0).toFixed(1);
    results.push({ name, ok: true, ms: Number(ms), detail: detail || "" });
    if (!opts.json) {
      console.log(`  [PASS] ${name} (${ms} ms)${detail ? ` — ${detail}` : ""}`);
    }
  } catch (err) {
    const ms = (performance.now() - t0).toFixed(1);
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, ms: Number(ms), detail });
    if (!opts.json) {
      console.log(`  [FAIL] ${name} (${ms} ms) — ${detail}`);
    }
  }
}

async function main() {
  if (!opts.json) {
    console.log(`==> Phase 4 Incremental & Parallel Equivalence Suite (${runtimeName})`);
    console.log(`    compiler: ${compilerBin}`);
  }

  // 1. No-op rebuild
  await runCase("1. No-op rebuild (0 modules compiled, byte-identical)", async () => {
    const root = makeTempDir("bpurs_p4_noop_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");
      writeFiles(proj, makeDiamondProject());

      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 0, "clean build exit");
      assertEq(r1.compiledModules.length, 5, "initial compile count");

      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r2.status, 0, "no-op build exit");
      assertEq(r2.compiledModules.length, 0, "no-op compiled module count");
      assertEq(r2.stderr, "", "no-op stderr empty");
      assertTrue(r2.diagJson && r2.diagJson.errors.length === 0, "no-op JSON empty errors");

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rc.status, 0, "reference clean build exit");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "no-op");

      const ans = await importExportVal(outIncr, "Main", "answer");
      assertEq(ans, 3 + 10 + 2 + 1 + 5, "runtime answer");
      return `0 modules recompiled in ${r2.elapsedMs.toFixed(1)} ms, ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 2. Changed optimizer inputs
  await runCase("2. Inlined body edit (only consumers rebuild)", async () => {
    const root = makeTempDir("bpurs_p4_priv_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");
      writeFiles(proj, makeDiamondProject({ privFactor: 2, mathBodyBonus: 1 }));

      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 0, "build 1 exit");
      assertEq(r1.compiledModules.length, 5, "build 1 count");

      // Edit private helper + body of exported function `compute` in MathLib (signature unchanged!).
      writeFiles(proj, makeDiamondProject({ privFactor: 100, mathBodyBonus: 7 }));
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r2.status, 0, "build 2 exit");
      assertEq(r2.compiledModules, ["MathLib", "App", "Main"], "rebuild the transitive consumers of compute");

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rc.status, 0, "clean build exit");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "private-body-edit");

      const ans = await importExportVal(outIncr, "Main", "answer");
      assertEq(ans, 3 + 10 + 100 + 7 + 5, "updated runtime answer");
      return `recompiled [MathLib, App, Main], ${nfiles} files byte-identical, answer=${ans}`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 3. Exported type / interface edit
  await runCase("3. Exported type/interface edit (invalidates downstream dependents)", async () => {
    const root = makeTempDir("bpurs_p4_iface_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");
      writeFiles(proj, makeDiamondProject({ mathExportedRet: "Int", appUsesNewType: false }));

      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 0, "build 1 exit");

      // 3a: Change exported return type of `MathLib.compute` WITHOUT updating `App` -> must fail in `App`!
      writeFiles(proj, makeDiamondProject({ mathExportedRet: "Record", appUsesNewType: false }));
      const rFail = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rFail.status, 1, "broken interface edit must fail");
      assertTrue(
        rFail.diagJson && rFail.diagJson.errors.some((e) => e.moduleName === "App"),
        `expected type error in App, got: ${rFail.stdout}`
      );

      // 3b: Update `App` to consume the new record type -> succeeds & matches clean build byte-for-byte!
      writeFiles(proj, makeDiamondProject({ mathExportedRet: "Record", appUsesNewType: true }));
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r2.status, 0, "fixed build 2 exit");
      // MathLib was already partially committed on rFail! So only App & Main need to compile now!
      assertTrue(!r2.compiledModules.includes("Core"), "Core should remain skipped");
      assertTrue(!r2.compiledModules.includes("StrLib"), "StrLib should remain skipped");
      assertTrue(r2.compiledModules.includes("App"), "App must recompile");

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rc.status, 0, "clean build exit");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "exported-iface-edit");

      const ans = await importExportVal(outIncr, "Main", "answer");
      assertEq(ans, 3 + 10 + 2 + 1 + 5, "runtime answer after iface update");
      return `invalidated App on breaking sig, recovered with [${r2.compiledModules.join(",")}], ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 4. FFI edit & target switch (`corefn,docs` <-> `js`)
  await runCase("4. FFI edit & target switch (corefn,docs <-> js)", async () => {
    const root = makeTempDir("bpurs_p4_ffi_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outCleanJs = path.join(root, "out_clean_js");
      writeFiles(proj, makeDiamondProject({ ffiAdd: 5 }));

      // 4a: Compile `--codegen corefn,docs`
      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs"]);
      assertEq(r1.status, 0, "corefn,docs build exit");
      assertTrue(fs.existsSync(path.join(outIncr, "StrLib", "corefn.json")), "corefn.json exists");
      assertTrue(fs.existsSync(path.join(outIncr, "StrLib", "docs.json")), "docs.json exists");
      assertTrue(!fs.existsSync(path.join(outIncr, "StrLib", "index.js")), "no index.js under corefn,docs");
      assertTrue(!fs.existsSync(path.join(outIncr, "StrLib", "foreign.js")), "no foreign.js under corefn,docs");

      // 4b: Edit `StrLib.js` (even with broken CommonJS!) -> ignored under `--codegen corefn,docs`!
      writeFiles(proj, { "src/StrLib.js": "exports.foreignBias = function(n) { return n + 99; };\n" });
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs"]);
      assertEq(r2.status, 0, "FFI edit under corefn,docs must succeed");
      assertEq(r2.compiledModules.length, 0, "FFI edit under corefn,docs must compile 0 modules");

      // 4c: Restore valid ESM `StrLib.js` and switch target to `--codegen js`!
      writeFiles(proj, { "src/StrLib.js": "export const foreignBias = (n) => (n + 50) | 0;\n" });
      const r3 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "js"]);
      assertEq(r3.status, 0, "target switch to js exit");
      assertTrue(fs.existsSync(path.join(outIncr, "StrLib", "index.js")), "index.js generated on switch");
      assertTrue(fs.existsSync(path.join(outIncr, "StrLib", "foreign.js")), "foreign.js copied on switch");

      // 4d: Edit `StrLib.js` under `--codegen js` -> ONLY `StrLib` recompiles!
      writeFiles(proj, { "src/StrLib.js": "export const foreignBias = (n) => (n + 77) | 0;\n" });
      const r4 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "js"]);
      assertEq(r4.status, 0, "FFI edit under js exit");
      assertEq(r4.compiledModules, ["StrLib"], "FFI edit under js must recompile ONLY StrLib");

      const rc = runBpurs(proj, outCleanJs, ["src/**/*.purs"], ["--codegen", "js"]);
      assertEq(rc.status, 0, "clean js build exit");
      // Compare all clean js outputs byte-for-byte (ignoring old corefn.json/docs.json left from step 4a)
      const nfiles = assertDirsByteEqual(outIncr, outCleanJs, "ffi-target-switch", false);
      const ans = await importExportVal(outIncr, "Main", "answer");
      assertEq(ans, 3 + 10 + 2 + 1 + 77, "updated FFI runtime answer");
      return `ignored FFI under corefn,docs, switched cleanly to js, FFI edit compiled ONLY [StrLib], ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 5. Failed-build partial-commit recovery
  await runCase("5. Failed-build partial-commit recovery (fix leaf -> compiles ONLY leaf)", async () => {
    const root = makeTempDir("bpurs_p4_partial_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");
      const chainFiles = {
        "src/Base.purs": "module Base where\nforeign import add :: Int -> Int -> Int\ninfixl 6 add as +\nbase :: Int\nbase = 10\n",
        "src/Base.js": "export const add = (a) => (b) => (a + b) | 0;\n",
        "src/Mid.purs": "module Mid where\nimport Base (base, (+))\nmid :: Int\nmid = base + 20\n",
        "src/Upper.purs": "module Upper where\nimport Base ((+))\nimport Mid (mid)\nupper :: Int\nupper = mid + 30\n",
        "src/Leaf.purs": 'module Leaf where\nimport Upper (upper)\nleaf :: Int\nleaf = "oops_not_int"\n',
      };
      writeFiles(proj, chainFiles);

      // Build 1: Leaf fails with type error; Base, Mid, Upper succeed & commit!
      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 1, "broken leaf build must fail");
      assertTrue(fs.existsSync(path.join(outIncr, "bpurs-manifest.bin")), "manifest committed on partial build");
      assertTrue(fs.existsSync(path.join(outIncr, "Base", "module.psmi")), "Base .psmi committed");
      assertTrue(fs.existsSync(path.join(outIncr, "Mid", "module.psmi")), "Mid .psmi committed");
      assertTrue(fs.existsSync(path.join(outIncr, "Upper", "module.psmi")), "Upper .psmi committed");

      // Fix Leaf.purs and rebuild -> MUST compile ONLY Leaf!
      writeFiles(proj, {
        "src/Leaf.purs": "module Leaf where\nimport Base ((+))\nimport Upper (upper)\nleaf :: Int\nleaf = upper + 40\n",
      });
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r2.status, 0, "fixed leaf build must succeed");
      assertEq(r2.compiledModules, ["Leaf"], "partial-commit recovery must compile ONLY Leaf");

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rc.status, 0, "clean build exit");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "partial-commit-recovery");

      const val = await importExportVal(outIncr, "Leaf", "leaf");
      assertEq(val, 100, "leaf runtime value");
      return `failed build committed [Base,Mid,Upper], fix compiled ONLY [Leaf], ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 6. Crash-repair corrupted artifact
  await runCase("6. Crash-repair corrupted artifacts (index.js, module.psmi, corefn.json, manifest)", async () => {
    const root = makeTempDir("bpurs_p4_repair_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");
      writeFiles(proj, makeDiamondProject());

      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 0, "initial build exit");
      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rc.status, 0, "clean build exit");

      // 6a: Corrupt `MathLib/index.js`
      fs.writeFileSync(path.join(outIncr, "MathLib", "index.js"), "// CORRUPTED\n");
      const ra = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(ra.status, 0, "repair index.js exit");
      assertEq(ra.compiledModules, ["MathLib"], "repairing index.js compiles ONLY MathLib");
      assertDirsByteEqual(outIncr, outClean, "repair-index-js");

      // 6b: Truncate `MathLib/module.psmi`
      fs.writeFileSync(path.join(outIncr, "MathLib", "module.psmi"), Buffer.from([80, 83, 77, 73, 0]));
      const rb = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rb.status, 0, "repair module.psmi exit");
      assertEq(rb.compiledModules, ["MathLib"], "repairing module.psmi compiles ONLY MathLib");
      assertDirsByteEqual(outIncr, outClean, "repair-psmi");

      // 6c: Delete `App/corefn.json`
      fs.rmSync(path.join(outIncr, "App", "corefn.json"));
      const rdel = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rdel.status, 0, "repair missing corefn.json exit");
      assertEq(rdel.compiledModules, ["App"], "repairing missing corefn.json compiles ONLY App");
      assertDirsByteEqual(outIncr, outClean, "repair-corefn");

      // 6d: Corrupt `bpurs-manifest.bin`
      fs.writeFileSync(path.join(outIncr, "bpurs-manifest.bin"), Buffer.from("CORRUPT_MANIFEST_BYTES"));
      const rman = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rman.status, 0, "recover corrupt manifest exit");
      assertEq(rman.compiledModules.length, 5, "corrupt manifest rebuilds all 5 modules");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "repair-manifest");
      return `repaired index.js, module.psmi, missing corefn.json, and corrupt manifest (${nfiles} files byte-identical)`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 7. Stock `cache-db.json` takeover
  await runCase("7. Stock cache-db.json takeover invalidation (clean & no-op)", async () => {
    const root = makeTempDir("bpurs_p4_cachedb_");
    try {
      const proj = path.join(root, "proj");
      const outDir = path.join(root, "out");
      writeFiles(proj, makeDiamondProject());
      fs.mkdirSync(outDir, { recursive: true });

      // Plant stock `cache-db.json` before clean build
      const cacheDbPath = path.join(outDir, "cache-db.json");
      fs.writeFileSync(cacheDbPath, '{"Main":{"index.js":[12345,"abc"]}}\n');
      const r1 = runBpurs(proj, outDir, ["src/**/*.purs"], ["--codegen", "js"]);
      assertEq(r1.status, 0, "clean build over cache-db.json exit");
      assertTrue(!fs.existsSync(cacheDbPath), "cache-db.json must be removed on clean build");

      // Plant stock `cache-db.json` again before a NO-OP rebuild
      fs.writeFileSync(cacheDbPath, '{"stale":true}\n');
      const r2 = runBpurs(proj, outDir, ["src/**/*.purs"], ["--codegen", "js"]);
      assertEq(r2.status, 0, "no-op build over cache-db.json exit");
      assertEq(r2.compiledModules.length, 0, "no-op build compiles 0 modules");
      assertTrue(!fs.existsSync(cacheDbPath), "cache-db.json must be removed even on no-op build");
      return "cache-db.json removed cleanly on both clean and no-op builds";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 8. Worker 1 vs N determinism (+ --no-cache)
  await runCase("8. Worker 1 vs N determinism (--jobs 1 == --jobs 4 == default == --no-cache)", async () => {
    const root = makeTempDir("bpurs_p4_det_");
    try {
      const proj = path.join(root, "proj");
      const outJ1 = path.join(root, "out_j1");
      const outJ4 = path.join(root, "out_j4");
      const outDef = path.join(root, "out_def");
      writeFiles(proj, makeDiamondProject({ extraMathExport: true }));
      // Add an extra parallel branch to exercise concurrent scheduling across independent subgraphs.
      writeFiles(proj, {
        "src/ExtraA.purs": "module ExtraA where\nimport Core (baseVal, (+))\naVal :: Int\naVal = baseVal + 11\n",
        "src/ExtraB.purs": "module ExtraB where\nimport Core (baseVal, (+))\nbVal :: Int\nbVal = baseVal + 22\n",
        "src/ExtraC.purs": "module ExtraC where\nimport Core ((+))\nimport ExtraA (aVal)\nimport ExtraB (bVal)\ncVal :: Int\ncVal = aVal + bVal\n",
      });

      const r1 = runBpurs(proj, outJ1, ["src/**/*.purs"], ["--jobs", "1", "--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r1.status, 0, "--jobs 1 exit");
      const r4 = runBpurs(proj, outJ4, ["src/**/*.purs"], ["--jobs", "4", "--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(r4.status, 0, "--jobs 4 exit");
      const rDef = runBpurs(proj, outDef, ["src/**/*.purs"], ["--codegen", "corefn,docs,js,sourcemaps"]);
      assertEq(rDef.status, 0, "default jobs exit");

      assertEq(r1.stderr, r4.stderr, "--jobs 1 vs --jobs 4 deterministic stderr");
      assertEq(r1.stderr, rDef.stderr, "--jobs 1 vs default deterministic stderr");
      const n1 = assertDirsByteEqual(outJ4, outJ1, "jobs4-vs-jobs1");
      const n2 = assertDirsByteEqual(outDef, outJ1, "default-vs-jobs1");

      // Also verify `--no-cache` rebuilds all modules in an already-populated output dir and stays byte-identical!
      const rNoCache = runBpurs(
        proj,
        outJ4,
        ["src/**/*.purs"],
        ["--no-cache", "--jobs", "4", "--codegen", "corefn,docs,js,sourcemaps"]
      );
      assertEq(rNoCache.status, 0, "--no-cache exit");
      assertEq(rNoCache.compiledModules.length, 8, "--no-cache must compile all 8 modules");
      assertDirsByteEqual(outJ4, outJ1, "nocache-vs-jobs1");
      return `8 modules, ${n1}/${n2} files (incl. .psmi, sourcemaps, manifest) 100% byte-identical across -j 1 / -j 4 / default / --no-cache`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 9. Randomized incremental edit fuzzer
  await runCase(`9. Randomized incremental edit fuzzer (seed=${opts.seed}, steps=${opts.fuzzSteps})`, async () => {
    const root = makeTempDir("bpurs_p4_fuzz_");
    const rng = makeRng(opts.seed);
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const state = {
        coreVal: 10,
        privFactor: 2,
        mathBodyBonus: 1,
        mathExportedRet: "Int",
        appUsesNewType: false,
        ffiAdd: 5,
        extraMathExport: false,
        codegen: "corefn,docs,js,sourcemaps",
        brokenMain: false,
      };
      const codegenChoices = ["js", "js,sourcemaps", "corefn,docs", "corefn,docs,js,sourcemaps"];
      const jobsChoices = [null, "1", "2", "4"];

      const syncProj = () => {
        const files = makeDiamondProject(state);
        if (state.brokenMain) {
          files["src/Main.purs"] =
            'module Main (answer) where\nimport App (runApp)\nanswer :: Int\nanswer = "broken_by_fuzzer"\n';
        }
        writeFiles(proj, files);
      };

      syncProj();
      const initRes = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--codegen", state.codegen]);
      assertEq(initRes.status, 0, "fuzzer initial build");

      let validSteps = 0;
      let errorSteps = 0;
      let corruptSteps = 0;

      for (let step = 1; step <= opts.fuzzSteps; step++) {
        // Guarantee hitting error-injection + recovery & fault-injection even on short runs,
        // while keeping the remaining steps driven by the seeded PRNG.
        const action = step === 5 ? 7 : step === 10 ? 8 : Math.floor(rng() * 10);
        // If previous step injected an error, recover on this step.
        if (state.brokenMain) {
          state.brokenMain = false;
        } else {
          switch (action) {
            case 0: // Private helper edit
              state.privFactor = 1 + Math.floor(rng() * 500);
              break;
            case 1: // Exported body-only edit
              state.mathBodyBonus = 1 + Math.floor(rng() * 500);
              break;
            case 2: // Core value edit
              state.coreVal = 1 + Math.floor(rng() * 200);
              break;
            case 3: // Exported interface shape toggle (Int <-> Record) + matching App update
              if (state.mathExportedRet === "Int") {
                state.mathExportedRet = "Record";
                state.appUsesNewType = true;
              } else {
                state.mathExportedRet = "Int";
                state.appUsesNewType = false;
              }
              break;
            case 4: // Toggle extra export in MathLib
              state.extraMathExport = !state.extraMathExport;
              break;
            case 5: // FFI edit
              state.ffiAdd = 1 + Math.floor(rng() * 300);
              break;
            case 6: // Codegen target switch
              state.codegen = codegenChoices[Math.floor(rng() * codegenChoices.length)];
              break;
            case 7: // Injected error in leaf `Main`
              state.brokenMain = true;
              break;
            case 8: {
              // Corrupt an output artifact or manifest + plant cache-db.json
              corruptSteps++;
              const targetPick = Math.floor(rng() * 4);
              if (targetPick === 0 && fs.existsSync(path.join(outIncr, "MathLib", "index.js"))) {
                fs.writeFileSync(path.join(outIncr, "MathLib", "index.js"), "/* fuzz corrupt */\n");
              } else if (targetPick === 1 && fs.existsSync(path.join(outIncr, "Core", "module.psmi"))) {
                fs.writeFileSync(path.join(outIncr, "Core", "module.psmi"), Buffer.from([1, 2, 3]));
              } else if (targetPick === 2 && fs.existsSync(path.join(outIncr, "bpurs-manifest.bin"))) {
                fs.writeFileSync(path.join(outIncr, "bpurs-manifest.bin"), Buffer.from("BAD"));
              } else {
                fs.writeFileSync(path.join(outIncr, "cache-db.json"), '{"fuzz":true}\n');
              }
              break;
            }
            case 9: // Pure no-op step
              break;
          }
        }

        syncProj();
        const jobsPick = jobsChoices[Math.floor(rng() * jobsChoices.length)];
        const extra = ["--codegen", state.codegen];
        if (jobsPick) extra.push("--jobs", jobsPick);

        const rIncr = runBpurs(proj, outIncr, ["src/**/*.purs"], extra);
        if (state.brokenMain) {
          errorSteps++;
          assertEq(rIncr.status, 1, `fuzz step ${step} expected compile error`);
          continue;
        }

        validSteps++;
        assertEq(rIncr.status, 0, `fuzz step ${step} incremental build failed: ${rIncr.stdout} ${rIncr.stderr}`);
        assertTrue(!fs.existsSync(path.join(outIncr, "cache-db.json")), `fuzz step ${step} cache-db.json must not survive`);

        // Fresh clean reference build for exact byte-for-byte verification!
        const outClean = path.join(root, `out_clean_${step}`);
        const rClean = runBpurs(proj, outClean, ["src/**/*.purs"], ["--codegen", state.codegen]);
        assertEq(rClean.status, 0, `fuzz step ${step} clean build failed`);
        // Note: when switching from a superset codegen to a subset codegen, previous target files may
        // remain on disk; `compareAllExact = false` verifies EVERY file produced by clean build matches byte-for-byte!
        assertDirsByteEqual(outIncr, outClean, `fuzz-step-${step}(codegen=${state.codegen},jobs=${jobsPick || "def"})`, false);

        if (state.codegen.includes("js") || state.codegen.includes("sourcemaps")) {
          const expectedAns = 3 + state.coreVal + state.privFactor + state.mathBodyBonus + state.ffiAdd;
          const ans = await importExportVal(outIncr, "Main", "answer");
          assertEq(ans, expectedAns, `fuzz step ${step} runtime answer`);
        }
        fs.rmSync(outClean, { recursive: true, force: true });
      }

      return `${validSteps} valid steps + ${errorSteps} error-recovery steps + ${corruptSteps} fault-injection steps: 100% byte-identical & runtime-verified`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 10. Cross-module `Absent -> Present` negative-dep transition
  await runCase("10. Cross-mod Absent->Present transition invalidates consumer & matches clean", async () => {
    const root = makeTempDir("bpurs_xmod_abs_pres_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");

      const makeProj = (inlineDirective, bonus) => ({
        "src/Base.purs": [
          "module Base (addInt, (+)) where",
          "foreign import addInt :: Int -> Int -> Int",
          "infixl 6 addInt as +",
          "",
        ].join("\n"),
        "src/Base.js": "export const addInt = (a) => (b) => (a + b) | 0;\n",
        "src/ModA.purs": [
          "module ModA (calc) where",
          "import Base ((+))",
          inlineDirective,
          "calc :: Int -> Int",
          `calc x = x + ${bonus}`,
          "",
        ].join("\n"),
        "src/ModB.purs": [
          "module ModB (answer) where",
          "import ModA (calc)",
          "answer :: Int",
          "answer = calc 10",
          "",
        ].join("\n"),
      });

      // Step 1: `ModA.calc` is `-- @inline never` (arity 1 -> absent opt fact -> ModB records Negative Absent dep!)
      writeFiles(proj, makeProj("-- @inline never", 5));
      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r1.status, 0, `build 1 failed: ${r1.stdout} ${r1.stderr}`);
      assertEq(r1.compiledModules.length, 3, "initial build compiles all 3 modules");
      const jsB1 = fs.readFileSync(path.join(outIncr, "ModB", "index.js"), "utf8");
      assertTrue(jsB1.includes("ModA.calc("), `expected un-inlined ModA.calc call in step 1:\n${jsB1}`);
      assertEq(await importExportVal(outIncr, "ModB", "answer"), 15, "step 1 answer");

      // Step 2: Make `ModA.calc` newly inlineable (`-- @inline always`, same type sig!) -> Absent -> Present!
      writeFiles(proj, makeProj("-- @inline always", 5));
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r2.status, 0, `build 2 failed: ${r2.stdout} ${r2.stderr}`);
      assertTrue(r2.compiledModules.includes("ModA"), "ModA must recompile");
      assertTrue(r2.compiledModules.includes("ModB"), `ModB MUST re-optimize on Absent->Present transition! compiled=[${r2.compiledModules.join(",")}]`);
      assertTrue(!r2.compiledModules.includes("Base"), "Base should remain skipped");

      const jsB2 = fs.readFileSync(path.join(outIncr, "ModB", "index.js"), "utf8");
      assertTrue(!jsB2.includes("ModA.calc("), `expected ModA.calc to be inlined into ModB in step 2:\n${jsB2}`);

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(rc.status, 0, "clean build failed");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "xmod-absent-to-present");
      assertEq(await importExportVal(outIncr, "ModB", "answer"), 15, "step 2 answer");
      // Change only the exported policy. Both transitions must invalidate the
      // consumer, even when the producer's function body is byte-identical.
      for (const policy of ["never", "always"]) {
        writeFiles(proj, makeProj(`-- @inline export calc ${policy}`, 5));
        const edited = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
        assertEq(edited.status, 0, edited.stderr);
        assertTrue(edited.compiledModules.includes("ModB"), `consumer skipped on export calc ${policy}`);
        const js = fs.readFileSync(path.join(outIncr, "ModB", "index.js"), "utf8");
        assertEq(js.includes("ModA.calc("), policy === "never", `wrong policy for ModB on ${policy}`);
        const clean = runBpurs(proj, outClean, ["src/**/*.purs"], ["--verify-ir", "--no-cache"]);
        assertEq(clean.status, 0, clean.stderr);
        assertDirsByteEqual(outIncr, outClean, `export-calc-${policy}`);
      }
      return `ModB followed each inline policy change, ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 11. Cross-module body edit of inlined & workerized functions
  await runCase("11. Cross-mod inlined & workerized body edit matches clean byte-for-byte", async () => {
    const root = makeTempDir("bpurs_xmod_body_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean1 = path.join(root, "out_clean_1");
      const outClean2 = path.join(root, "out_clean_2");

      const makeProj = (tinyBonus, heavyBonus) => ({
        "src/Base.purs": [
          "module Base (addInt, (+)) where",
          "foreign import addInt :: Int -> Int -> Int",
          "infixl 6 addInt as +",
          "",
        ].join("\n"),
        "src/Base.js": "export const addInt = (a) => (b) => (a + b) | 0;\n",
        "src/ModA.purs": [
          "module ModA (tinyAdd, heavyPair) where",
          "import Base ((+))",
          "tinyAdd :: Int -> Int -> Int",
          `tinyAdd a b = a + b + ${tinyBonus}`,
          "-- @inline never",
          "heavyPair :: Int -> Int -> Int",
          `heavyPair a b = a + b + ${heavyBonus}`,
          "",
        ].join("\n"),
        "src/ModB.purs": [
          "module ModB (run) where",
          "import ModA (tinyAdd, heavyPair)",
          "run :: Int -> Int",
          "run x = heavyPair (tinyAdd x 2) 3",
          "",
        ].join("\n"),
      });

      writeFiles(proj, makeProj(1, 10));
      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r1.status, 0, `build 1 failed: ${r1.stdout} ${r1.stderr}`);
      const jsB1 = fs.readFileSync(path.join(outIncr, "ModB", "index.js"), "utf8");
      assertTrue(!jsB1.includes("ModA.tinyAdd"), `tinyAdd should be inlined cross-module:\n${jsB1}`);
      assertTrue(jsB1.includes("ModA.heavyPair$2("), `heavyPair should use cross-module worker:\n${jsB1}`);

      // Edit 11a: change body of inlined `ModA.tinyAdd` -> MUST invalidate & re-optimize `ModB`!
      writeFiles(proj, makeProj(100, 10));
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r2.status, 0, `build 2 failed: ${r2.stdout} ${r2.stderr}`);
      assertTrue(r2.compiledModules.includes("ModA"), "ModA must recompile on tinyAdd edit");
      assertTrue(r2.compiledModules.includes("ModB"), `ModB MUST re-optimize when inlined ModA.tinyAdd changes! compiled=[${r2.compiledModules.join(",")}]`);
      const rc1 = runBpurs(proj, outClean1, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(rc1.status, 0, "clean build 11a failed");
      assertDirsByteEqual(outIncr, outClean1, "xmod-inlined-body-edit");

      // Verify runtime output for `run(5)` = (5 + 2 + 100) + 3 + 10 = 120
      const evalRun = (dir, arg) => {
        const url = pathToFileURL(path.join(dir, "ModB", "index.js")).href;
        const res = spawnSync(process.execPath, ["-e", `import(${JSON.stringify(url)}).then(m => process.stdout.write(JSON.stringify(m.run(${arg}))))`], { encoding: "utf8" });
        if (res.status !== 0) throw new Error(`run failed: ${res.stderr}`);
        return JSON.parse(res.stdout);
      };
      assertEq(evalRun(outIncr, 5), 120, "11a runtime run(5)");

      // Edit 11b: change body of non-inlined workerized `ModA.heavyPair` (same arity/effect!)
      // -> `ModB` keeps calling `ModA.heavyPair$2` (early cutoff!) AND matches clean byte-for-byte!
      writeFiles(proj, makeProj(100, 500));
      const r3 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r3.status, 0, `build 3 failed: ${r3.stdout} ${r3.stderr}`);
      assertEq(r3.compiledModules, ["ModA"], `ONLY ModA should recompile when @inline never worker body changes with same arity/effect! got=[${r3.compiledModules.join(",")}]`);
      const rc2 = runBpurs(proj, outClean2, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(rc2.status, 0, "clean build 11b failed");
      const nfiles = assertDirsByteEqual(outIncr, outClean2, "xmod-worker-body-edit");
      assertEq(evalRun(outIncr, 5), 610, "11b runtime run(5)");
      return `inlined edit re-optimized ModB (120), worker-only edit hit early cutoff (610), ${nfiles} files byte-identical`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 12. Cross-module un-inlined private body edit preserves early cutoff
  await runCase("12. Cross-mod un-inlined private body edit preserves early cutoff", async () => {
    const root = makeTempDir("bpurs_xmod_priv_cutoff_");
    try {
      const proj = path.join(root, "proj");
      const outIncr = path.join(root, "out_incr");
      const outClean = path.join(root, "out_clean");

      const makeProj = (secretBonus) => ({
        "src/Base.purs": [
          "module Base (addInt, (+)) where",
          "foreign import addInt :: Int -> Int -> Int",
          "infixl 6 addInt as +",
          "",
        ].join("\n"),
        "src/Base.js": "export const addInt = (a) => (b) => (a + b) | 0;\n",
        "src/ModA.purs": [
          "module ModA (publicApi) where",
          "import Base ((+))",
          "privateHelper :: Int -> Int",
          `privateHelper n = n + ${secretBonus}`,
          "-- @inline never",
          "publicApi :: Int -> Int",
          "publicApi x = privateHelper x + 1",
          "",
        ].join("\n"),
        "src/ModB.purs": [
          "module ModB (answer) where",
          "import ModA (publicApi)",
          "answer :: Int",
          "answer = publicApi 40",
          "",
        ].join("\n"),
      });

      writeFiles(proj, makeProj(5));
      const r1 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r1.status, 0, `build 1 failed: ${r1.stdout} ${r1.stderr}`);
      assertEq(await importExportVal(outIncr, "ModB", "answer"), 46, "step 1 answer");

      // Edit private helper body in ModA (publicApi stays @inline never, arity 1) -> ModB MUST be skipped!
      writeFiles(proj, makeProj(500));
      const r2 = runBpurs(proj, outIncr, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(r2.status, 0, `build 2 failed: ${r2.stdout} ${r2.stderr}`);
      assertEq(r2.compiledModules, ["ModA"], `ONLY ModA should recompile under private body edit! got=[${r2.compiledModules.join(",")}]`);

      const rc = runBpurs(proj, outClean, ["src/**/*.purs"], ["--verify-ir"]);
      assertEq(rc.status, 0, "clean build failed");
      const nfiles = assertDirsByteEqual(outIncr, outClean, "xmod-private-body-cutoff");
      assertEq(await importExportVal(outIncr, "ModB", "answer"), 541, "step 2 answer");
      return `recompiled ONLY [ModA] after the edit, ModB skipped via early cutoff, ${nfiles} files byte-identical, answer=541`;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  const libInt = (val) => `module Lib where\nval :: Int\nval = ${val}\n`;
  const main = "module Main where\nimport Lib (val)\nanswer :: Int\nanswer = val\n";

  await runCase("13. Incompatible Lib.val edit fails again on unchanged retry", async () => {
    const root = makeTempDir("bpurs_retry_type_");
    try {
      for (const bin of ["purs", compilerBin]) {
        const out = bin === "purs" ? "stock" : "candidate";
        const build = () => spawnSync(bin, ["compile", "--json-errors", "-o", out, "*.purs"], {
          cwd: root, encoding: "utf8",
        });
        writeFiles(root, { "Lib.purs": libInt(1), "Main.purs": main });
        assertEq(build().status, 0, `${bin} initial build`);
        writeFiles(root, { "Lib.purs": 'module Lib where\nval :: String\nval = "bad"\n' });
        for (const attempt of [1, 2]) {
          const r = build();
          const label = `${bin} attempt ${attempt}`;
          assertEq(r.status, 1, `${label} exit: ${r.stderr}`);
          assertTrue(JSON.parse(r.stdout).errors.some(
            (e) => e.moduleName === "Main" && e.errorCode === "TypesDoNotUnify"
          ), `${label} missing Main type error: ${r.stdout}`);
        }
      }
      return "both attempts reported Main's type mismatch, matching stock purs";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await runCase("14. Recover inlined Lib.val after sibling failure", async () => {
    const root = makeTempDir("bpurs_retry_body_");
    try {
      const sibling = "module Sibling where\ny :: Int\ny = 0\n";
      for (const mode of ["default", "verified"]) {
        const out = path.join(root, mode);
        const clean = path.join(root, mode + "_clean");
        const flags = mode === "verified" ? ["--verify-ir"] : [];
        const build = (dir = out) => runBpurs(root, dir, ["*.purs"], flags);
        writeFiles(root, { "Lib.purs": libInt(1), "Main.purs": main, "Sibling.purs": sibling });
        assertEq(build().status, 0, `${mode} initial build`);
        assertEq(await importExportVal(out, "Main", "answer"), 1, `${mode} initial answer`);

        writeFiles(root, { "Lib.purs": libInt(2), "Sibling.purs": sibling.replace("= 0", "= true") });
        const failed = build();
        assertEq(failed.status, 1, `${mode} sibling failure`);
        assertTrue(failed.diagJson?.errors.some((e) => e.moduleName === "Sibling" &&
          e.errorCode === "TypesDoNotUnify"), `${mode} missing sibling error: ${failed.stdout}`);

        writeFiles(root, { "Sibling.purs": sibling });
        assertEq(build().status, 0, `${mode} recovery`);
        assertEq(await importExportVal(out, "Main", "answer"), 2, `${mode} recovered answer`);
        assertEq(build(clean).status, 0, `${mode} clean build`);
        assertDirsByteEqual(out, clean, `${mode} sibling recovery`);
      }
      return "Main.answer changed from 1 to 2, both builds byte-identical to clean";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await runCase("15. Replace and restore foreign bounds used by a dependent", async () => {
    const root = makeTempDir("bpurs_bounds_");
    const standard = `export const topInt = 2147483647;
export const bottomInt = -2147483648;
export const topChar = String.fromCharCode(65535);
export const bottomChar = String.fromCharCode(0);
export const topNumber = Number.POSITIVE_INFINITY;
export const bottomNumber = Number.NEGATIVE_INFINITY;
`;
    try {
      writeFiles(root, {
        "Bounded.purs": `module Data.Bounded where
foreign import topInt :: Int
foreign import bottomInt :: Int
foreign import topChar :: Char
foreign import bottomChar :: Char
foreign import topNumber :: Number
foreign import bottomNumber :: Number
class Limit a where
  minimum :: a
instance limitInt :: Limit Int where
  minimum = bottomInt
`,
        "Main.purs": "module Main where\nimport Data.Bounded (minimum)\nanswer :: Int\nanswer = minimum\n",
      });
      for (const mode of ["default", "verified"]) {
        const flags = mode === "verified" ? ["--verify-ir"] : [];
        const out = path.join(root, mode);
        const build = dir => runBpurs(root, dir, ["*.purs"], flags);
        for (const n of [-2147483648, -117, -2147483648]) {
          writeFiles(root, { "Bounded.js": standard.replace("-2147483648", String(n)) });
          assertEq(build(out).status, 0, `${mode} compile ${n}`);
          assertEq(await importExportVal(out, "Main", "answer"), n, `${mode} value`);
          const code = fs.readFileSync(path.join(out, "Main/index.js"), "utf8");
          assertEq(code.includes("Data.Bounded/index.js"), n === -117, `${mode} foreign fallback`);
          const clean = makeTempDir("bpurs_bounds_clean_");
          try {
            assertEq(build(clean).status, 0, `${mode} clean`);
            assertDirsByteEqual(out, clean, `${mode} updated bound ${n}`);
          } finally {
            fs.rmSync(clean, { recursive: true, force: true });
          }
        }
      }
      return "Foreign-only edits invalidated the importer in both builds";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await runCase("16. Reuse and validate a precompiled Spago package snapshot", async () => {
    const root = makeTempDir("bpurs_packages_");
    const dir = ".spago/p/local-1.0.0/src";
    const inputs = ["*.purs", dir + "/*.purs"];
    const cache = path.join(root, ".cache", "bpurs");
    const build = (out, extra = []) => {
      const result = runBpurs(root, path.join(root, out), inputs, extra);
      assertEq(result.status, 0, out);
      return result.compiledModules.sort();
    };
    const all = ["App", "Lib", "Value"];
    try {
      writeFiles(root, {
        [dir + "/Value.purs"]: "module Value where\nforeign import value :: Int\n",
        [dir + "/Value.js"]: "export const value = 41;\n",
        [dir + "/Lib.purs"]: "module Lib where\nimport Value (value)\nz = value\nx = z\ninfixl 5 z as <+>\ninfixl 5 x as <!>\n",
        "App.purs": "module App (module Lib, answer) where\nimport Lib\nanswer = x\n",
      });
      fs.mkdirSync(cache, { recursive: true });
      const old = path.join(cache, "a".repeat(64) + ".bpkg");
      const other = path.join(cache, "unrelated.bpkg");
      fs.writeFileSync(old, "");
      fs.truncateSync(old, 512 * 1024 * 1024);
      fs.writeFileSync(other, "keep");
      const before = fs.readdirSync(cache).sort();
      const lib = path.join(root, dir, "Lib.purs");
      const source = fs.readFileSync(lib);
      fs.writeFileSync(lib, "module Lib where\nx :: Int\nx = false\n");
      assertEq(runBpurs(root, "bad-lib", inputs).status, 1, "dependency type error");
      assertEq(fs.readdirSync(cache).sort(), before, "no incomplete archive");
      fs.writeFileSync(lib, source);
      fs.mkdirSync(path.join(root, "blocked/Lib/index.js"), { recursive: true });
      assertEq(runBpurs(root, "blocked", inputs).status, 1, "failed dependency write");
      assertEq(fs.readdirSync(cache).sort(), before, "no archive after failed write");
      assertEq(build("first"), all, "initial compile");
      assertTrue(!fs.existsSync(old), "over-budget archive evicted");
      assertEq(fs.readFileSync(other, "utf8"), "keep", "unrelated files preserved");
      fs.rmSync(other);
      assertEq(build("second"), ["App"], "fresh output hit");
      const onlyPackages = runBpurs(root, "packages", [inputs[1]]);
      assertEq(onlyPackages.status, 0, "archive-only restore");
      assertEq(onlyPackages.compiledModules, [], "no application jobs");
      assertTrue(fs.existsSync(path.join(root, "packages/Value/foreign.js")), "restore joined all writes");
      assertDirsByteEqual(path.join(root, "first"), path.join(root, "second"), "restored artifacts");
      assertEq(build("second"), [], "incremental after restore");
      assertEq(build("nocache", ["--no-cache"]), all, "bypass");
      const archive = path.join(cache, fs.readdirSync(cache)[0]);
      const packed = fs.readFileSync(archive);
      packed[packed.length - 1] ^= 1;
      fs.writeFileSync(archive, packed);
      assertEq(build("corrupt"), all, "reject bad artifact");
      assertEq(build("repaired"), ["App"], "repopulate");
      fs.writeFileSync(archive, packed.subarray(0, 7));
      assertEq(build("short"), all, "reject truncated archive");
      assertEq(build("flags", ["--no-prefix"]), all, "prefix changed");
      assertEq(build("target", ["-g", "js,corefn"]), all, "different targets");
      const absolute = inputs.map(file => path.join(fs.realpathSync(root), file));
      const rebuilt = runBpurs(root, "target", absolute, ["-g", "js,corefn"]);
      assertEq(rebuilt.status, 0, "switch spelling");
      const libPath = JSON.parse(fs.readFileSync(path.join(root, "target/Lib/corefn.json"))).modulePath;
      assertEq(libPath, path.join(fs.realpathSync(root), dir, "Lib.purs"), "absolute module path");
      const maps = ["-g", "js,corefn,docs,sourcemaps"];
      assertEq(build("mapped", maps), all, "first mapped build");
      assertEq(build("renamed", [...maps, "-j", "1"]), ["App"], "same depth, one worker");
      assertDirsByteEqual(path.join(root, "mapped"), path.join(root, "renamed"), "mapped restore");
      // The relative spelling of an absolute output changes the map's sources.
      const relative = runBpurs(root, "renamed", inputs, maps);
      assertEq(relative.status, 0, "switch to relative output");
      assertEq(relative.compiledModules.sort(), all, "map root changed");
      const clean = runBpurs(root, "clean", inputs, [...maps, "--no-cache"]);
      assertEq(clean.status, 0, "clean relative compile");
      assertDirsByteEqual(path.join(root, "renamed"), path.join(root, "clean"), "relative map root");
      const deep = runBpurs(root, "sub/deep", inputs, maps);
      assertEq(deep.status, 0, "nested output");
      assertEq(deep.compiledModules.sort(), all, "nested map root");
      const sources = file => JSON.parse(fs.readFileSync(path.join(root, file, "App/index.js.map"), "utf8")).sources;
      assertEq(sources("sub/deep"), sources("clean").map(s => "../" + s), "relative paths at different depths");
      writeFiles(root, { [dir + "/Value.js"]: "export const value = 42;\n" });
      assertEq(build("foreign"), all, "foreign edit");
      assertEq(build("changed"), ["App"], "after foreign edit");
      assertEq(await importExportVal(path.join(root, "changed"), "App", "answer"), 42, "changed value");
      const libSource = fs.readFileSync(path.join(root, dir, "Lib.purs"), "utf8");
      writeFiles(root, { [dir + "/Lib.purs"]: libSource.replace("z = value\nx = z", "x = z\nz = value") });
      assertEq(build("changed"), ["App", "Lib"], "re-export order changed");
      build("ordered", ["--no-cache"]);
      assertDirsByteEqual(path.join(root, "changed"), path.join(root, "ordered"), "incremental export order");
      writeFiles(root, { [dir + "/Lib.purs"]: "module Lib where\nx = 43\n" });
      writeFiles(root, { "App.purs": "module App where\nimport Lib (x)\nanswer :: String\nanswer = x\n" });
      assertEq(runBpurs(root, "bad-app", inputs).status, 1, "application type error");
      writeFiles(root, { "App.purs": "module App where\nimport Lib (x)\nanswer = x\n" });
      assertEq(build("source"), ["App"], "packages published despite application error");
      writeFiles(root, { "App.purs": "module App where\nimport Lib (x)\nanswer = [x]\n" });
      assertEq(build("app"), ["App"], "local edit");
      writeFiles(root, {
        "Local.purs": "module Local where\ny = 3\n",
        [dir + "/Lib.purs"]: "module Lib where\nimport Local (y)\nx = y\n",
      });
      build("open");
      assertEq(build("open2"), ["App", "Lib", "Local", "Value"], "dependency outside package set");
      return "Validated reuse, bypass, damage recovery, flags, source and foreign invalidation";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await runCase("17. Reuse independent packages across dependency changes", async () => {
    const root = makeTempDir("bpurs_packs_");
    const base = ".spago/p/base-1/src/Base.purs";
    const dep = ".spago/p/dep-1/src/Dep.purs";
    const side = ".spago/g/repo/rev/src/Side.purs";
    const inputs = ["App.purs", dep, side, base];
    const cache = path.join(root, ".cache/bpurs");
    const compile = (out, expected, extra = []) => {
      const r = runBpurs(root, out, inputs, extra);
      assertEq(r.status, 0, r.stderr);
      assertEq(r.compiledModules.sort(), expected, out);
    };
    try {
      writeFiles(root, {
        [base]: "module Base where\nx = 1\n",
        [dep]: "module Dep where\nimport Base (x)\ny = x\n",
        [side]: "module Side where\nz = 0\n",
        "App.purs": "module App where\nimport Dep (y)\nimport Side (z)\na = [y,z]\n",
      });
      const all = ["App", "Base", "Dep", "Side"];
      compile("a", all);
      const old = fs.readdirSync(cache);
      assertEq(old.length, 3, "one archive per package");
      compile("b", ["App"]);
      const restored = runBpurs(root, "packages", [dep, side, base], ["-j", "1"]);
      assertEq(restored.status, 0, restored.stderr);
      assertEq(restored.compiledModules, [], "single-worker dependency-only restore");
      for (const name of ["Base", "Side", "Dep"]) {
        assertDirsByteEqual(path.join(root, "a", name), path.join(root, "packages", name), "restored " + name);
      }
      writeFiles(root, { [side]: "module Side where\nz = 2\n" });
      compile("c", ["App", "Side"]);
      const added = fs.readdirSync(cache).filter(name => !old.includes(name));
      assertEq(added.length, 1, "only the edited archive was published");
      compile("clean", all, ["--no-cache"]);
      assertDirsByteEqual(path.join(root, "clean"), path.join(root, "c"), "partial restore");
      fs.truncateSync(path.join(cache, added[0]), 32);
      compile("d", ["App", "Side"]);
      compile("e", ["App"]);
      writeFiles(root, { [base]: "module Base where\nx = 5\n" });
      compile("f", ["App", "Base", "Dep"]);
      compile("g", ["App"]);
      compile("clean2", all, ["--no-cache"]);
      assertDirsByteEqual(path.join(root, "clean2"), path.join(root, "g"), "transitive package key");
      writeFiles(root, { [side]: "module Side where\nz = 7\n" });
      const update = runBpurs(root, "g", inputs);
      assertEq(update.status, 0, update.stderr);
      compile("h", ["App"]);
      assertDirsByteEqual(path.join(root, "g"), path.join(root, "h"), "republish an incremental edit");
      return "Independent, corrupt, transitive and in-place package changes";
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  const passed = results.filter((r) => r.ok).length;
  const total = results.length;
  if (opts.json) {
    console.log(JSON.stringify({ runtime: runtimeName, compiler: compilerBin, passed, total, results }, null, 2));
  } else {
    console.log(`\n==> Incremental Equivalence Summary (${runtimeName}): ${passed}/${total} PASS`);
  }
  if (passed !== total) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
