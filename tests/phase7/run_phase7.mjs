#!/usr/bin/env node
/**
 * Independent Phase 7 End-to-End Integration Test Suite (`tests/phase7/run_phase7.mjs`).
 *
 * Runnable on BOTH `node` and `bun`:
 *   node tests/phase7/run_phase7.mjs --compiler /path/to/bpurs
 *   bun  tests/phase7/run_phase7.mjs --compiler /path/to/bpurs
 *
 * Independently verifies EVERY Phase 7 tool against the built `bpurs` binary:
 *   1. `bpurs bundle` & `bpurs compile --bundle` (`pure_tree_shaking` + 360-module corpus on Node & Bun)
 *   2. `bpurs daemon` (`start`, cold compile, warm no-op <15ms, warm 1-mod edit <50ms, `status`, `stop`)
 *   3. `bpurs ide server` + `bpurs ide client` (`cwd`, `load`, `type`, `complete`, `usages`, `list`, `rebuild`, `quit`)
 *   4. `bpurs docs` (`markdown`, `html`, `json`)
 *   5. `bpurs hierarchy` (Graphviz DOT structure)
 *   6. `bpurs repl` (piped stdin eval, `:type`, `:import`, `:browse`, `let`, `:clear`, `:quit`)
 */

import assert from "node:assert/strict";
import { daemonClient } from "../daemon_client.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const oraclesDir = path.join(repoRoot, "tests", "oracles");
const corpusVendorDir = path.join(oraclesDir, ".vendor", "corpus");
const pureTreeFixtureDir = path.join(repoRoot, "tests", "compat", "abi", "pure_tree_shaking");
const EXPECTED_CORPUS_STDOUT =
  'bpurs:true:{"summary":"bpurs-corpus: n=20 head=1 sum=299486107 avg=14974305.35","size":2,"checksum":299486107}';

function parseArgs(argv) {
  const opts = { compiler: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--compiler") opts.compiler = argv[++i];
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node|bun tests/phase7/run_phase7.mjs --compiler <path>");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!opts.compiler) {
    throw new Error("Missing required --compiler <path> argument");
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const compilerBin = path.resolve(opts.compiler);
const runtimeName = typeof Bun !== "undefined" ? `bun ${Bun.version}` : `node ${process.version}`;

function runSync(bin, args, options = {}) {
  const startNs = process.hrtime.bigint();
  const res = spawnSync(bin, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  const wallMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  return { ...res, wallMs };
}

function findFiles(dir, predicate) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findFiles(full, predicate));
    else if (entry.isFile() && predicate(full, entry.name)) out.push(full);
  }
  return out.sort();
}

function median(vals) {
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

async function waitForFile(filePath, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) {
      const txt = fs.readFileSync(filePath, "utf8").trim();
      if (txt.length > 0) return txt;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for file: ${filePath}`);
}

async function waitForExit(child, timeoutMs = 5000) {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {}
      reject(new Error("Timed out waiting for child process to exit"));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
}

function execEsmBundle(bundlePath, runtimeBin, invokeExport = null) {
  if (invokeExport === null) {
    const r = runSync(runtimeBin, [bundlePath]);
    assert.strictEqual(r.status, 0, `${runtimeBin} failed on ${bundlePath}:\n${r.stderr}`);
    return r.stdout.trim();
  }
  const url = pathToFileURL(bundlePath).href;
  const code = `import(${JSON.stringify(url)}).then(m => console.log(m[${JSON.stringify(invokeExport)}]))`;
  const r = runSync(runtimeBin, ["-e", code]);
  assert.strictEqual(r.status, 0, `${runtimeBin} failed importing ${bundlePath}:\n${r.stderr}`);
  return r.stdout.trim();
}

const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-phase7-e2e-")));
let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const dt = Date.now() - t0;
    passed++;
    console.log(`  [PASS] ${name} (${dt}ms)${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}: ${err.stack || err.message}`);
  }
}

console.log(`=== bpurs Phase 7 Independent Integration Suite (${runtimeName}) ===`);
console.log(`Compiler: ${compilerBin}`);

try {
  // ---------------------------------------------------------------------------
  // 1. Native Whole-Program ESM Bundler (`bpurs bundle` + `bpurs compile --bundle`)
  // ---------------------------------------------------------------------------
  await runTest("1a. bpurs compile --bundle + bpurs bundle on pure_tree_shaking (Node & Bun)", async () => {
    const dir = path.join(tmpRoot, "bundle-pts");
    const outDir = path.join(dir, "output");
    const bundle1 = path.join(dir, "pts-compile.mjs");
    const bundle2 = path.join(dir, "pts-min.mjs");
    fs.mkdirSync(dir, { recursive: true });

    const pursFiles = findFiles(pureTreeFixtureDir, (f) => f.endsWith(".purs"));
    const c = runSync(compilerBin, [
      "compile",
      "-o",
      outDir,
      "--bundle",
      "--entry",
      "Main.entryValue",
      "--bundle-out",
      bundle1,
      ...pursFiles,
    ]);
    assert.strictEqual(c.status, 0, `compile --bundle failed:\n${c.stderr}`);
    const js1 = fs.readFileSync(bundle1, "utf8");
    assert.ok(js1.includes("LIVE_ABI_SENTINEL"), "bundle missing live export");
    assert.ok(!js1.includes("DEAD_MARKER_"), "bundle failed to tree-shake DEAD_MARKER_* bindings");

    // Standalone `bpurs bundle` with --minify to stdout
    const b = runSync(compilerBin, [
      "bundle",
      "--entry",
      "Main.entryValue",
      "-o",
      outDir,
      "--minify",
    ]);
    assert.strictEqual(b.status, 0, `bpurs bundle failed:\n${b.stderr}`);
    assert.ok(!b.stdout.includes("DEAD_MARKER_"), "minified bundle failed to tree-shake dead markers");
    fs.writeFileSync(bundle2, b.stdout, "utf8");

    // Execute both bundles on Node AND Bun
    for (const rt of ["node", "bun"]) {
      assert.strictEqual(execEsmBundle(bundle1, rt, "entryValue"), "LIVE_ABI_SENTINEL");
      assert.strictEqual(execEsmBundle(bundle2, rt, "entryValue"), "LIVE_ABI_SENTINEL");
    }
    return `bundle=${js1.length}B, minified=${b.stdout.length}B (0 DEAD_MARKER_ retained)`;
  });

  await runTest("1b. bpurs bundle 360-module real corpus Main.main (Node & Bun byte-identical)", async () => {
    const dir = path.join(tmpRoot, "bundle-360");
    const outDir = path.join(dir, "output");
    const bundleRun = path.join(dir, "corpus-main.mjs");
    const bundleMin = path.join(dir, "corpus-main.min.mjs");
    fs.mkdirSync(dir, { recursive: true });

    const spagoPurs = findFiles(path.join(corpusVendorDir, ".spago", "p"), (f) => f.endsWith(".purs"));
    const srcPurs = findFiles(path.join(corpusVendorDir, "src"), (f) => f.endsWith(".purs"));
    const globsFile = path.join(dir, "sources.globs");
    fs.writeFileSync(globsFile, [...spagoPurs, ...srcPurs].join("\n") + "\n", "utf8");

    const c = runSync(compilerBin, [
      "compile",
      "--codegen",
      "js",
      "--source-globs-file",
      globsFile,
      "-o",
      outDir,
    ]);
    assert.strictEqual(c.status, 0, `360-module compile failed:\n${c.stderr}`);

    // Shorthand `--entry Main` (defaults ident to `main`) + `--run-main`
    const b1 = runSync(compilerBin, [
      "bundle",
      "--entry",
      "Main",
      "-o",
      outDir,
      "--bundle-out",
      bundleRun,
      "--run-main",
    ]);
    assert.strictEqual(b1.status, 0, `360-module bundle failed:\n${b1.stderr}`);

    // Explicit `--entry Main.main` + `--run-main` + `--minify`
    const b2 = runSync(compilerBin, [
      "bundle",
      "--entry",
      "Main.main",
      "-o",
      outDir,
      "--bundle-out",
      bundleMin,
      "--run-main",
      "--minify",
    ]);
    assert.strictEqual(b2.status, 0, `360-module minified bundle failed:\n${b2.stderr}`);

    const nodeOut1 = execEsmBundle(bundleRun, "node");
    const bunOut1 = execEsmBundle(bundleRun, "bun");
    const nodeOut2 = execEsmBundle(bundleMin, "node");
    const bunOut2 = execEsmBundle(bundleMin, "bun");

    assert.strictEqual(nodeOut1, EXPECTED_CORPUS_STDOUT);
    assert.strictEqual(bunOut1, EXPECTED_CORPUS_STDOUT);
    assert.strictEqual(nodeOut2, EXPECTED_CORPUS_STDOUT);
    assert.strictEqual(bunOut2, EXPECTED_CORPUS_STDOUT);

    const sz1 = fs.statSync(bundleRun).size;
    const sz2 = fs.statSync(bundleMin).size;
    return `std=${round(sz1 / 1024, 1)} KiB, min=${round(sz2 / 1024, 1)} KiB | ${b1.stderr.trim()}`;
  });

  // ---------------------------------------------------------------------------
  // 2. Persistent Build Daemon (`bpurs daemon start|compile|status|stop`)
  // ---------------------------------------------------------------------------
  await runTest("2. bpurs daemon (cold, warm no-op <15ms, warm 1-mod edit <50ms, status, stop)", async () => {
    const dir = path.join(tmpRoot, "daemon-test");
    const outDir = path.join(dir, "output");
    const portFile = path.join(dir, "daemon.port");
    fs.mkdirSync(dir, { recursive: true });

    const workSrc = path.join(dir, "src");
    fs.mkdirSync(workSrc, { recursive: true });
    for (const f of fs.readdirSync(path.join(corpusVendorDir, "src"))) {
      fs.copyFileSync(path.join(corpusVendorDir, "src", f), path.join(workSrc, f));
    }
    const spagoPurs = findFiles(path.join(corpusVendorDir, ".spago", "p"), (f) => f.endsWith(".purs"));
    const localPurs = findFiles(workSrc, (f) => f.endsWith(".purs"));
    const globsFile = path.join(dir, "sources.globs");
    fs.writeFileSync(globsFile, [...spagoPurs, ...localPurs].join("\n") + "\n", "utf8");
    const targetFile = path.join(workSrc, "BenchTarget.purs");
    const origTarget = fs.readFileSync(targetFile, "utf8");
    const mutateTarget = (iter) => {
      const next = origTarget.replace(
        "foldl (\\acc x -> ((acc * 31) + x) + 7) 17 xs",
        `foldl (\\acc x -> ((acc * 31) + x) + ${7 + iter}) 17 xs`
      );
      assert.notStrictEqual(next, origTarget);
      fs.writeFileSync(targetFile, next, "utf8");
    };

    const daemonProc = spawn(compilerBin, ["daemon", "start", "--port", "0", "--port-file", portFile], {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let daemonStderr = "";
    daemonProc.stderr.on("data", (d) => {
      daemonStderr += d.toString();
    });

    try {
      const portStr = await waitForFile(portFile, 10000);
      const port = parseInt(portStr, 10);
      assert.ok(port > 0, `invalid daemon port: ${portStr}`);

      const commonArgs = [
        "daemon",
        "compile",
        "--port-file",
        portFile,
        "--codegen",
        "js",
        "--source-globs-file",
        globsFile,
        "-o",
        outDir,
      ];

      // 1. Cold build
      const cold = runSync(compilerBin, commonArgs, { cwd: dir });
      assert.strictEqual(cold.status, 0, `daemon cold compile failed:\n${cold.stderr}\n${daemonStderr}`);

      // A new output only needs the application modules. Both commands
      // must accept the archive produced by the daemon's first build.
      const args = ["--codegen", "js", "--source-globs-file", globsFile, "-o"];
      for (const [cmd, output] of [[["compile"], "cli-restored"], [commonArgs.slice(0, 4), "daemon-restored"]]) {
        const r = runSync(compilerBin, [...cmd, ...args, output], { cwd: dir });
        assert.strictEqual(r.status, 0, r.stderr);
        assert.strictEqual((r.stderr.match(/\] Compiling /g) ?? []).length, localPurs.length, r.stderr);
        for (const file of ["Main/index.js", "Prelude/index.js", "Prelude/module.psmi"]) {
          assert.deepStrictEqual(fs.readFileSync(path.join(dir, output, file)), fs.readFileSync(path.join(outDir, file)));
        }
      }

      // Source maps depend on the spelling of the destination, even when
      // the daemon resolves both requests to the same workspace.
      const mapInputs = path.join(dir, "maps.globs");
      fs.writeFileSync(mapInputs, [...spagoPurs, ...localPurs.map(f => fs.realpathSync(f))].join("\n") + "\n");
      const mapped = [...commonArgs.slice(0, 4), "-g", "js,sourcemaps", "--source-globs-file", mapInputs, "-o"];
      const buildMap = (cmd, output, restored = false) => {
        const r = runSync(compilerBin, [...cmd, output], { cwd: dir });
        assert.strictEqual(r.status, 0, r.stderr);
        if (restored) assert.strictEqual((r.stderr.match(/\] Compiling /g) ?? []).length, localPurs.length, r.stderr);
        return fs.readFileSync(path.resolve(dir, output, "Main/index.js.map"), "utf8");
      };
      const firstMap = buildMap(mapped, "mapped");
      assert.strictEqual(buildMap(["compile", ...mapped.slice(4)], "sibling", true), firstMap);
      const absoluteMap = buildMap(mapped, path.join(dir, "mapped"));
      assert.notStrictEqual(absoluteMap, firstMap);
      assert.strictEqual(buildMap(mapped, "mapped"), firstMap);

      // Compile from a client working directory distinct from the daemon's.
      const client = path.join(dir, "client");
      const pkg = ".spago/p/lib-1.0.0/src";
      fs.mkdirSync(path.join(client, pkg), { recursive: true });
      fs.mkdirSync(path.join(client, "src"));
      fs.writeFileSync(path.join(client, pkg, "Lib.purs"), "module Lib where\nx = 1\n");
      const app = path.join(client, "src/App.purs");
      fs.writeFileSync(app, "module App where\nimport Lib (x)\ny :: String\ny = x\n");
      const daemon = commonArgs.slice(0, 4);
      const compilePaths = (engine, output, absolute, extra = [], status = 0) => {
        const r = runSync(compilerBin, [...engine, "-g", "js,corefn,docs", "-o", output, ...extra,
          pkg + "/*.purs", absolute ? app : "src/*.purs"], { cwd: client });
        assert.strictEqual(r.status, status, r.stderr);
        return (r.stderr.match(/\] Compiling /g) ?? []).length;
      };
      compilePaths(daemon, "bad", false, [], 1);
      fs.writeFileSync(app, "module App where\nimport Lib (x)\ny = x\n");
      assert.strictEqual(compilePaths(["compile"], "cli", false), 1);
      assert.strictEqual(compilePaths(daemon, "warm", false), 1);
      compilePaths(daemon, "mixed", true);
      compilePaths(daemon, "warm", true);
      compilePaths(daemon, "clean", true, ["--no-cache"]);
      for (const file of ["Lib/corefn.json", "App/corefn.json", "Lib/docs.json", "App/docs.json"]) {
        const read = out => fs.readFileSync(path.join(client, out, file), "utf8");
        assert.strictEqual(read("mixed"), read("clean"));
        assert.strictEqual(read("warm"), read("clean"));
      }
      assert.strictEqual(fs.readdirSync(path.join(client, ".cache/bpurs")).length, 2);

      // 2. Warm no-op
      const noopWarm = runSync(compilerBin, commonArgs, { cwd: dir });
      assert.strictEqual(noopWarm.status, 0);
      const noopSamples = [];
      for (let i = 0; i < 3; i++) {
        const r = runSync(compilerBin, commonArgs, { cwd: dir });
        assert.strictEqual(r.status, 0);
        noopSamples.push(r.wallMs);
      }
      const noopMed = round(median(noopSamples), 2);
      assert.ok(noopMed < 15.0, `Expected daemon warm no-op < 15 ms, got ${noopMed} ms (samples=${noopSamples})`);

      // 3. Warm 1-module body edit (1 warmup + 3 measured) -> MUST be <50 ms!
      mutateTarget(1);
      const editWarm = runSync(compilerBin, commonArgs, { cwd: dir });
      assert.strictEqual(editWarm.status, 0, `daemon warm edit failed:\n${editWarm.stderr}`);
      const editSamples = [];
      for (let i = 0; i < 3; i++) {
        mutateTarget(2 + i);
        const r = runSync(compilerBin, commonArgs, { cwd: dir });
        assert.strictEqual(r.status, 0, `daemon warm edit ${i} failed:\n${r.stderr}`);
        assert.ok(r.stderr.includes("[1 of 1] Compiling"), `expected only 1 module recompiled, got:\n${r.stderr}`);
        editSamples.push(r.wallMs);
      }
      const editMed = round(median(editSamples), 2);
      assert.ok(editMed < 50.0, `Expected daemon warm 1-mod edit < 50 ms, got ${editMed} ms (samples=${editSamples})`);

      // 4. Verify status JSON
      const st = runSync(compilerBin, ["daemon", "status", "--port-file", portFile], { cwd: dir });
      assert.strictEqual(st.status, 0, `daemon status failed:\n${st.stderr}`);
      const stJson = JSON.parse(st.stdout);
      assert.strictEqual(stJson.status, "running");
      assert.ok(Number.isInteger(stJson.watched_inputs));
      assert.ok(stJson.requests_served >= 9);
      assert.ok(stJson.cached_ifaces >= 360);

      // A resident client must preserve message boundaries and stay usable
      // after invalid requests. Exercise the large workspace before switching.
      const resident = daemonClient(compilerBin, dir, ["--port-file", portFile]);
      try {
        const request = () => resident.request(commonArgs.slice(4));
        for (const invalid of ["{", { cmd: "stop" }, [null], ["--unknown-flag"]]) {
          const r = await resident.request(invalid);
          assert.strictEqual(r.ok, false);
          assert.ok(r.error);
        }
        assert.strictEqual((await request()).compiled, 0);
        const pages = () => new Map(fs.readdirSync(outDir).filter(f => /^bpurs-page-.*\.bin$/.test(f))
          .map(f => [f, fs.statSync(path.join(outDir, f), { bigint: true }).ino]));
        const before = pages();
        assert.ok(before.size > 1);
        mutateTarget(17);
        assert.strictEqual((await request()).compiled, 1);
        const after = pages();
        assert.strictEqual(after.size, before.size);
        assert.strictEqual([...before].filter(([f, inode]) => after.get(f) !== inode).length, 1);
        const cli = runSync(compilerBin, ["compile", ...commonArgs.slice(4)], { cwd: dir });
        assert.strictEqual(cli.status, 0, cli.stderr);
        assert.doesNotMatch(cli.stderr, /\] Compiling /);
        // Exercise files that have never appeared in the dirty set.
        for (const [name, replace] of [["Prelude", false], ["Data.Maybe", true]]) {
          const emit = path.join(outDir, name, "index.js");
          const good = fs.readFileSync(emit);
          const dest = replace ? emit + ".new" : emit;
          fs.writeFileSync(dest, Buffer.alloc(good.length, 32));
          if (replace) fs.renameSync(dest, emit);
          assert.strictEqual((await request()).compiled, 1);
          assert.deepStrictEqual(fs.readFileSync(emit), good);
          assert.strictEqual((await request()).compiled, 0);
        }
        const page = path.join(outDir, [...after.keys()][0]);
        fs.writeFileSync(page, "broken");
        const repaired = await request();
        assert.ok(repaired.ok && repaired.compiled > 0, repaired.stderr);
        assert.ok(fs.statSync(page).size > 6);
        assert.strictEqual((await request()).compiled, 0);

        // Change the glob list and directory membership independently.
        // A second atomic replacement must not depend on the original inode.
        const mainFile = path.join(workSrc, "Main.purs");
        const main = fs.readFileSync(mainFile, "utf8");
        const listing = fs.readFileSync(globsFile, "utf8");
        const more = path.join(dir, "more");
        fs.mkdirSync(more);
        const replaceFile = (file, body) => {
          fs.writeFileSync(file + ".new", body);
          fs.renameSync(file + ".new", file);
        };
        const check = async (n) => {
          const result = await request();
          assert.ok(result.ok, result.error || result.stderr);
          assert.equal(result.compiled, n, result.stderr);
        };
        const fail = async (pattern) => {
          const result = await request();
          assert.equal(result.ok, false);
          assert.match(result.stderr, pattern);
        };
        replaceFile(globsFile, listing + more + "/*.purs\n");
        await check(0);
        const a = path.join(more, "WatchA.purs");
        const b = path.join(more, "WatchB.purs");
        const value = n => "module WatchA where\nv :: Int\nv = " + n + "\n";
        fs.writeFileSync(a, value(1));
        await check(1);
        replaceFile(a, value(2));
        await check(1);
        replaceFile(a, value(3));
        await check(1);
        const linked = "module WatchB where\nimport WatchA (v)\ny = v\n";
        fs.writeFileSync(b, linked);
        await check(1);
        fs.writeFileSync(mainFile, "module Main where\nimport WatchB (y)\nz = y\n");
        await check(1);
        fs.writeFileSync(b, "module WatchB where\ny = 4\n");
        await check(2);
        fs.writeFileSync(a, value(5));
        await check(1);
        fs.writeFileSync(b, linked);
        await check(2);
        await check(0);
        // A failed module and both of its dependents are absent from the
        // partial manifest. An unchanged request must still report the error.
        fs.writeFileSync(a, value("true"));
        await fail(/Int/);
        await fail(/Int/);
        fs.writeFileSync(a, value(6));
        await check(3);
        await check(0);
        const verify = runSync(compilerBin, ["compile", ...commonArgs.slice(4)], { cwd: dir });
        assert.equal(verify.status, 0, verify.stderr);
        assert.doesNotMatch(verify.stderr, /\] Compiling /);
        fs.writeFileSync(a, "module WatchA (\n");
        fs.writeFileSync(b, linked + "-- concurrent edit\n");
        await fail(/parse|expected|unexpected/i);
        await fail(/parse|expected|unexpected/i);
        fs.writeFileSync(a, value(8));
        await check(3);
        await check(0);
        fs.writeFileSync(a, "module WatchA where\nimport WatchB (y)\nv = y\n");
        await fail(/cycle|cyclic/i);
        fs.writeFileSync(a, value(7));
        await check(3);
        await check(0);
        // Creating a formerly absent foreign sibling has no source event.
        const foreign = path.join(more, "WatchA.js");
        fs.writeFileSync(a, "module WatchA where\nforeign import v :: Int\n");
        await fail(/foreign/i);
        fs.writeFileSync(foreign, "export const v = 8;\n");
        assert.ok((await request()).ok);
        await check(0);
        replaceFile(foreign, "export const v = 9;\n");
        assert.ok((await request()).ok);
        assert.match(fs.readFileSync(path.join(outDir, "WatchA/foreign.js"), "utf8"), /v = 9/);
        fs.unlinkSync(foreign);
        await fail(/foreign/i);
        fs.writeFileSync(mainFile, main);
        fs.unlinkSync(a);
        fs.unlinkSync(b);
        await check(1);
        replaceFile(globsFile, listing);
        await check(0);

        // Renaming a module in place keeps the source list and artifact
        // count unchanged, but changes the paths indexed by the watch.
        fs.writeFileSync(mainFile, main.replace("module Main where", "module ZzzRenamedMain where"));
        assert.strictEqual((await request()).compiled, 1);
        assert.strictEqual((await request()).compiled, 0);
        const renamed = path.join(outDir, "ZzzRenamedMain/index.js");
        const original = fs.readFileSync(renamed);
        fs.writeFileSync(renamed, Buffer.alloc(original.length, 32));
        assert.strictEqual((await request()).compiled, 1, "missed an edit to a renamed module's output");
        assert.deepStrictEqual(fs.readFileSync(renamed), original);
        assert.strictEqual((await request()).compiled, 0);
      } finally {
        await resident.close();
      }

      // Check the warm graph across import, membership and external output changes.
      const extra = path.join(client, "src/Extra.purs");
      const warm = () => compilePaths(daemon, "warm", false);
      warm();
      assert.strictEqual(warm(), 0);
      fs.writeFileSync(extra, "module Extra where\nimport Lib (x)\nz = x\n");
      fs.writeFileSync(app, "module App where\nimport Extra (z)\ny = z\n");
      assert.strictEqual(warm(), 2);
      assert.strictEqual(warm(), 0);
      fs.writeFileSync(app, "module App where\nimport Lib (x)\ny = x\n");
      assert.strictEqual(warm(), 1);
      fs.unlinkSync(extra);
      assert.strictEqual(warm(), 0);
      const target = path.join(client, "warm/App/index.js");
      const emitted = fs.readFileSync(target);
      fs.writeFileSync(target, Buffer.alloc(emitted.length, 32));
      assert.strictEqual(warm(), 1);
      assert.deepStrictEqual(fs.readFileSync(target), emitted);
      assert.strictEqual(warm(), 0);

      // A foreign-only edit can change the ordering used by transitive consumers.
      const original = spagoPurs.find(f => f.endsWith("/Data/Ord.purs"));
      const ord = path.join(dir, "Ord.purs");
      fs.copyFileSync(original, ord);
      const js = fs.readFileSync(original.replace(/\.purs$/, ".js"), "utf8");
      const reversed = js.replace("ordIntImpl = unsafeCompareImpl;",
        "ordIntImpl = lt => eq => gt => unsafeCompareImpl(gt)(eq)(lt);");
      assert.notStrictEqual(js, reversed);
      const guards = path.join(dir, "guards.globs");
      fs.writeFileSync(guards, [...spagoPurs.map(f => f === original ? ord : f),
        path.join(repoRoot, "tests/compat/OrderingProbe.purs")].join("\n") + "\n");
      for (const [source, key] of [[js, 1], [reversed, 2], [js, 1]]) {
        fs.writeFileSync(path.join(dir, "Ord.js"), source);
        const r = runSync(compilerBin, [...daemon, "-g", "js", "--source-globs-file", guards, "-o", "guarded"], { cwd: dir });
        assert.strictEqual(r.status, 0, r.stderr);
        const probe = runSync("node", ["--input-type=module", "-e",
          'import {first,built} from "./guarded/OrderingProbe/index.js"; console.log(first(1)(2),built(1)(2))'], { cwd: dir });
        assert.strictEqual(probe.status, 0, probe.stderr);
        assert.strictEqual(probe.stdout.trim(), [key, key].join(" "));
      }

      // 5. Graceful stop
      const sp = runSync(compilerBin, ["daemon", "stop", "--port-file", portFile], { cwd: dir });
      assert.strictEqual(sp.status, 0, `daemon stop failed:\n${sp.stderr}`);
      const spJson = JSON.parse(sp.stdout);
      assert.strictEqual(spJson.status, "stopping");
      const exitCode = await waitForExit(daemonProc, 5000);
      assert.strictEqual(exitCode, 0);

      return `360-mod cold=${round(cold.wallMs, 1)}ms, noop=${noopMed}ms (<15ms), 1-mod-edit=${editMed}ms (<50ms), ifaces=${stJson.cached_ifaces}`;
    } finally {
      if (daemonProc.exitCode === null) {
        try {
          daemonProc.kill("SIGKILL");
        } catch {}
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Live-Arena `bpurs ide server` + `bpurs ide client`
  // ---------------------------------------------------------------------------
  await runTest("3. bpurs ide server + client (cwd, load, type, complete, usages, list, rebuild, quit)", async () => {
    const dir = path.join(tmpRoot, "ide-test");
    const srcDir = path.join(dir, "src");
    const outDir = path.join(dir, "output");
    const portFile = path.join(dir, "ide.port");
    fs.mkdirSync(srcDir, { recursive: true });

    const libPath = path.join(srcDir, "Greeter.purs");
    const appPath = path.join(srcDir, "App.purs");
    fs.writeFileSync(
      libPath,
      "-- | Greeting module.\nmodule Greeter where\n\n-- | Produces a greeting.\ngreetUser :: String -> String\ngreetUser name = name\n\nanswerNum :: Int\nanswerNum = 42\n",
      "utf8"
    );
    fs.writeFileSync(
      appPath,
      "module App where\n\nimport Greeter (greetUser, answerNum)\n\nmainVal :: String\nmainVal = greetUser \"world\"\n",
      "utf8"
    );

    const comp = runSync(compilerBin, [
      "compile",
      "--codegen",
      "js,docs",
      "-o",
      outDir,
      libPath,
      appPath,
    ]);
    assert.strictEqual(comp.status, 0, `ide pre-compile failed:\n${comp.stderr}`);

    const server = spawn(
      compilerBin,
      ["ide", "server", "-p", "0", "--port-file", portFile, "-d", dir, "--output-directory", outDir, libPath, appPath],
      { cwd: dir, stdio: ["ignore", "pipe", "pipe"] }
    );

    const ideQuery = (obj) => {
      const r = runSync(compilerBin, ["ide", "client", "--port-file", portFile], {
        cwd: dir,
        input: JSON.stringify(obj) + "\n",
      });
      assert.strictEqual(r.status, 0, `ide client failed for ${obj.command}:\n${r.stderr}`);
      return JSON.parse(r.stdout);
    };

    try {
      await waitForFile(portFile, 10000);

      // cwd
      const rCwd = ideQuery({ command: "cwd" });
      assert.strictEqual(rCwd.resultType, "success");
      assert.strictEqual(fs.realpathSync(rCwd.result), fs.realpathSync(dir));

      // load
      const rLoad = ideQuery({ command: "load", params: {} });
      assert.strictEqual(rLoad.resultType, "success");
      assert.ok(rLoad.result.includes("Loaded 2"));

      // type
      const rType = ideQuery({ command: "type", params: { search: "greetUser" } });
      assert.strictEqual(rType.resultType, "success");
      assert.strictEqual(rType.result.length, 1);
      assert.strictEqual(rType.result[0].module, "Greeter");
      assert.strictEqual(rType.result[0].type, "String -> String");

      // complete (prefix + flex)
      const rComp = ideQuery({
        command: "complete",
        params: {
          filters: [{ filter: "prefix", params: { search: "ans" } }],
        },
      });
      assert.strictEqual(rComp.resultType, "success");
      assert.ok(rComp.result.some((e) => e.identifier === "answerNum" && e.type === "Int"));

      const rFlex = ideQuery({
        command: "complete",
        params: {
          matcher: { matcher: "flex", params: { query: "grtU" } },
        },
      });
      assert.strictEqual(rFlex.resultType, "success");
      assert.ok(rFlex.result.some((e) => e.identifier === "greetUser"));

      // usages
      const rUse = ideQuery({
        command: "usages",
        params: { module: "Greeter", identifier: "greetUser", namespace: "value" },
      });
      assert.strictEqual(rUse.resultType, "success");
      // As in purs ide, the declaration itself is not a usage.
      assert.ok(!rUse.result.some((u) => u.name.endsWith("Greeter.purs")));
      assert.ok(rUse.result.some((u) => u.name.endsWith("App.purs")));

      // list loadedModules + imports
      const rList = ideQuery({ command: "list", params: { type: "loadedModules" } });
      assert.strictEqual(rList.resultType, "success");
      assert.deepStrictEqual(rList.result, ["App", "Greeter"]);

      const rImp = ideQuery({ command: "list", params: { type: "import", file: appPath } });
      assert.strictEqual(rImp.resultType, "success");
      assert.strictEqual(rImp.result.moduleName, "App");
      assert.ok(rImp.result.imports.some((i) => i.module === "Greeter"));

      // rebuild after adding a new export
      fs.writeFileSync(
        libPath,
        "module Greeter where\n\ngreetUser :: String -> String\ngreetUser name = name\n\nanswerNum :: Int\nanswerNum = 42\n\nrebuiltFlag :: Boolean\nrebuiltFlag = true\n",
        "utf8"
      );
      const rReb = ideQuery({ command: "rebuild", params: { file: libPath } });
      assert.strictEqual(rReb.resultType, "success");

      const rNewType = ideQuery({ command: "type", params: { search: "rebuiltFlag" } });
      assert.strictEqual(rNewType.resultType, "success");
      assert.strictEqual(rNewType.result.length, 1);
      assert.strictEqual(rNewType.result[0].type, "Boolean");

      // quit
      const rQuit = ideQuery({ command: "quit" });
      assert.strictEqual(rQuit.resultType, "success");
      const code = await waitForExit(server, 5000);
      assert.strictEqual(code, 0);

      return "all 8 IDE commands verified + live rebuild refresh";
    } finally {
      if (server.exitCode === null) {
        try {
          server.kill("SIGKILL");
        } catch {}
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 4. `bpurs docs` (Markdown + HTML + JSON)
  // ---------------------------------------------------------------------------
  await runTest("4. bpurs docs (markdown, html, json output validation)", async () => {
    const dir = path.join(tmpRoot, "docs-test");
    const srcDir = path.join(dir, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    const modPath = path.join(srcDir, "DocSample.purs");
    fs.writeFileSync(
      modPath,
      "-- | Sample documented module.\nmodule DocSample where\n\n-- | A tagged color.\ndata Color = Red | Green | Blue\n\n-- | Identity over Int.\nkeepInt :: Int -> Int\nkeepInt x = x\n",
      "utf8"
    );

    const mdOut = path.join(dir, "md");
    const htmlOut = path.join(dir, "html");
    const jsonOut = path.join(dir, "json");

    for (const [fmt, out] of [
      ["markdown", mdOut],
      ["html", htmlOut],
      ["json", jsonOut],
    ]) {
      const r = runSync(compilerBin, ["docs", "--format", fmt, "-o", out, modPath]);
      assert.strictEqual(r.status, 0, `bpurs docs --format ${fmt} failed:\n${r.stderr}`);
    }

    const md = fs.readFileSync(path.join(mdOut, "DocSample.md"), "utf8");
    assert.ok(md.includes("# Module DocSample"));
    assert.ok(md.includes("data Color"));
    assert.ok(md.includes("keepInt :: Int -> Int"));
    assert.ok(fs.existsSync(path.join(mdOut, "index.md")));

    const html = fs.readFileSync(path.join(htmlOut, "DocSample.html"), "utf8");
    assert.ok(html.includes("<!DOCTYPE html>"));
    assert.ok(html.includes("Module DocSample"));
    assert.ok(html.includes("keepInt :: Int -&gt; Int"));
    assert.ok(fs.existsSync(path.join(htmlOut, "index.html")));

    const docJson = JSON.parse(fs.readFileSync(path.join(jsonOut, "DocSample.json"), "utf8"));
    assert.strictEqual(docJson.name, "DocSample");
    assert.ok(Array.isArray(docJson.declarations) && docJson.declarations.length >= 2);
    const idxJson = JSON.parse(fs.readFileSync(path.join(jsonOut, "index.json"), "utf8"));
    assert.strictEqual(idxJson.modules.length, 1);

    return "markdown, html, json + index files validated";
  });

  // ---------------------------------------------------------------------------
  // 5. `bpurs hierarchy` (Graphviz DOT structure)
  // ---------------------------------------------------------------------------
  await runTest("5. bpurs hierarchy (Graphviz DOT module dependency graph)", async () => {
    const dir = path.join(tmpRoot, "hier-test");
    fs.mkdirSync(dir, { recursive: true });
    const a = path.join(dir, "Base.purs");
    const b = path.join(dir, "Mid.purs");
    const c = path.join(dir, "Top.purs");
    fs.writeFileSync(a, "module Base where\nx :: Int\nx = 1\n", "utf8");
    fs.writeFileSync(b, "module Mid where\nimport Base\ny :: Int\ny = x\n", "utf8");
    fs.writeFileSync(c, "module Top where\nimport Mid\nimport Base\nz :: Int\nz = y\n", "utf8");

    const r = runSync(compilerBin, ["hierarchy", a, b, c]);
    assert.strictEqual(r.status, 0, `bpurs hierarchy failed:\n${r.stderr}`);
    const dot = r.stdout;
    assert.ok(dot.startsWith("digraph ModuleHierarchy {\n"), `unexpected DOT header:\n${dot}`);
    assert.ok(dot.trimEnd().endsWith("}"), "DOT missing closing brace");
    assert.ok(dot.includes('"Base";'));
    assert.ok(dot.includes('"Mid" -> "Base";'));
    assert.ok(dot.includes('"Top" -> "Base";'));
    assert.ok(dot.includes('"Top" -> "Mid";'));
    assert.ok(!dot.includes('"Prim"'), "DOT should not include built-in Prim edges");

    return "3 modules, 3 deterministic DOT edges verified";
  });

  // ---------------------------------------------------------------------------
  // 6. `bpurs repl` (piped stdin eval + :type + :import + :browse + :clear + :quit)
  // ---------------------------------------------------------------------------
  await runTest("6. bpurs repl (piped eval, :type, :import, :browse, let, :clear, :quit)", async () => {
    const dir = path.join(tmpRoot, "repl-test");
    fs.mkdirSync(dir, { recursive: true });
    const lib = path.join(dir, "Calc.purs");
    fs.writeFileSync(
      lib,
      'module Calc where\n\npiApprox :: Number\npiApprox = 3.14\n\ngreeting :: String\ngreeting = "hello-repl"\n\nidInt :: Int -> Int\nidInt n = n\n',
      "utf8"
    );

    const script = [
      ":help",
      ":import Calc",
      ":browse Calc",
      ":type idInt",
      "idInt 99",
      "let msg = greeting",
      "msg",
      ":clear",
      ":quit",
    ].join("\n") + "\n";

    const r = runSync(compilerBin, ["repl", lib], { cwd: dir, input: script });
    assert.strictEqual(r.status, 0, `bpurs repl failed:\n${r.stderr}`);
    assert.ok(r.stdout.includes(":type <expr>"), `missing :help output:\n${r.stdout}`);
    assert.ok(r.stdout.includes("greeting :: String"), `missing :browse output:\n${r.stdout}`);
    assert.ok(r.stdout.includes("Int -> Int"), `missing :type output:\n${r.stdout}`);
    assert.ok(r.stdout.includes("99"), `missing evaluated int 99:\n${r.stdout}`);
    assert.ok(r.stdout.includes('"hello-repl"'), `missing evaluated string:\n${r.stdout}`);
    assert.ok(r.stdout.includes("Session cleared."), `missing :clear confirmation:\n${r.stdout}`);

    return "all REPL commands & expression eval verified";
  });
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`\n=== Phase 7 Integration Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
