#!/usr/bin/env node
/**
 * 147+ `purs-backend-es` Snapshot Parity & Real-App 360-Module V8/JSC Runtime + Bundle-Size Harness.
 *
 * Compares `bpurs` (with cross-module Stage-B optimization) against stock `purs 0.15.17` and
 * pinned `purs-backend-es 1.4.3` (default & `--int-tags`):
 *
 *   Part A — Pinned `purescript-backend-optimizer/backend-es/test/snapshots` Parity:
 *     - Compile + `--verify-ir` pass rate across all 147 `Snapshot.*` (+ `Assert`) modules
 *     - Runtime semantic parity on BOTH Node (V8) & Bun (JSC) for:
 *         * All `main :: Effect Unit` Assert suites
 *         * `@fails` recursive-init trap tests (`RecursiveBindingGroup01/02`)
 *         * Clean ESM load + exported primitive/record/array value equality across all 142+ snapshots
 *     - Emitted raw JS size & minified (`bun build --minify`) + gzipped bundle size
 *     - Hot loops from a few snapshots (`snapshot_micro.mjs`)
 *
 *   Part B — Real-App Multi-Module 360-Module Corpus V8 (Node) & JSC (Bun) Benchmarks:
 *     - Exercises 5 real-app workloads across the 360-module corpus:
 *         1. `BenchTarget` (checksum + formatted summary over 200-element arrays)
 *         2. `Argonaut JSON` (encodeJson + stringify + jsonParser + decodeJson round-trip)
 *         3. `Parsing` (structured key=val CSV parser via Parsing.String + Combinators)
 *         4. `OrderedCollections` (Data.Map insert/lookup/delete/fold over 200 keys)
 *         5. `Arrays` (range/mapWithIndex/filter/sort/zipWith/foldl over 500 elements)
 *     - Runs OptimizerLoops.purs in isolated processes for transformer and array timings.\n *     - Measures 7 modes on BOTH Node (V8) & Bun (JSC), verifying 100% identical outputs:
 *         1. Stock `purs 0.15.17`
 *         2. Stock `purs 0.15.17` + `purs-backend-es 1.4.3` (default)
 *         3. Stock `purs 0.15.17` + `purs-backend-es 1.4.3 --int-tags`
 *         4. `bpurs --dev`
 *         5. `bpurs --release` (Canonical ABI + cross-module opt)
 *         6. `bpurs --release --fast-and-loose --abi=tagged-int` (cross-module opt)
 *         7. `bpurs --release --tier2` (cross-module opt + Tier-2)
 *
 * Usage:
 *   node tests/bench/backend_es_parity.mjs --bpurs /tmp/bpurs-xmod [--iterations 200] [--runs 5]
 *                                          [--out /tmp/bes.json] [--md-out /tmp/bes.md]
 *                                          [--vendor /path/to/.vendor] [--no-write] [--keep-tmp]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const MANIFEST_PATH = path.join(REPO_ROOT, "tests", "oracles", "manifest.json");

/** Release output for all snapshots was 104,856 bytes raw and 63,557 bundled. */
const MAX_RELEASE_SNAPSHOT_BYTES = 106_000;
const MAX_RELEASE_BUNDLE_BYTES = 65_000;

function parseArgs(argv) {
  const opts = {
    compiler: "/tmp/bpurs-xmod",
    vendor: path.join(REPO_ROOT, "tests", "oracles", ".vendor"),
    out: null,
    mdOut: null,
    iterations: 200,
    runs: 5,
    writeReports: true,
    keepTmp: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eq = raw.indexOf("=");
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    const nextVal = () => (eq >= 0 ? raw.slice(eq + 1) : argv[++i]);
    if (flag === "--compiler" || flag === "--bpurs") opts.compiler = nextVal();
    else if (flag === "--vendor") opts.vendor = nextVal();
    else if (flag === "--out") opts.out = nextVal();
    else if (flag === "--md-out") opts.mdOut = nextVal();
    else if (flag === "--iterations") opts.iterations = Number.parseInt(nextVal(), 10);
    else if (flag === "--runs") opts.runs = Number.parseInt(nextVal(), 10);
    else if (flag === "--no-write") opts.writeReports = false;
    else if (flag === "--keep-tmp") opts.keepTmp = true;
    else if (flag === "-h" || flag === "--help") {
      console.log(
        "Usage: node tests/bench/backend_es_parity.mjs [--bpurs|--compiler PATH] [--out PATH] [--md-out PATH] [--vendor PATH] [--iterations N] [--runs N] [--no-write] [--keep-tmp]"
      );
      process.exit(0);
    } else throw new Error(`Unknown flag: ${raw}`);
  }
  if (!Number.isSafeInteger(opts.runs) || opts.runs < 1 || !Number.isSafeInteger(opts.iterations) || opts.iterations < 1) {
    throw new Error("--runs and --iterations must be positive integers");
  }
  return opts;
}

const OPTS = parseArgs(process.argv.slice(2));
const VENDOR_DIR = path.resolve(OPTS.vendor);
const SNAP_DIR = path.join(VENDOR_DIR, "purescript-backend-optimizer", "backend-es", "test", "snapshots");
const CORPUS_DIR = path.join(VENDOR_DIR, "corpus");
const EXTRA_DIR = path.join(VENDOR_DIR, "snapshot-extra");
const BES_CLI = path.join(VENDOR_DIR, "purs-backend-es", "package", "index.js");
const COMPILER = path.resolve(OPTS.compiler);
if (!fs.existsSync(COMPILER)) {
  console.error(`Compiler binary not found: ${COMPILER}`);
  process.exit(2);
}

function runCmd(cmd, args, cwd = REPO_ROOT) {
  const t0 = performance.now();
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  return {
    status: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    ms: performance.now() - t0,
  };
}

function toolVersion(cmd, args = ["--version"]) {
  const r = runCmd(cmd, args);
  return (r.stdout || r.stderr).trim().split(/\r?\n/)[0] || "unknown";
}

function ensureSnapshotExtraDeps() {
  const convDir = path.join(EXTRA_DIR, ".spago", "p", "convertable-options-1.0.0");
  const hetDir = path.join(EXTRA_DIR, ".spago", "p", "heterogeneous-0.7.0");
  if (fs.existsSync(convDir) && fs.existsSync(hetDir)) return;
  fs.mkdirSync(path.join(EXTRA_DIR, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(EXTRA_DIR, "spago.yaml"),
    [
      "package:",
      "  name: snapshot-extra",
      "  dependencies:",
      "    - convertable-options",
      "    - heterogeneous",
      "    - prelude",
      "    - effect",
      "    - console",
      "workspace:",
      "  packageSet:",
      "    registry: 87.8.0",
      "",
    ].join("\n"),
    "utf8"
  );
  const r = runCmd("spago", ["fetch"], EXTRA_DIR);
  if (r.status !== 0) {
    throw new Error(`Failed to fetch snapshot extra deps via spago: ${r.stderr}`);
  }
}

function sumJsBytes(outDir, modFilter = null) {
  if (!fs.existsSync(outDir)) return { files: 0, rawBytes: 0, gzipBytes: 0 };
  let files = 0;
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const ent of fs.readdirSync(outDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    if (modFilter && !modFilter(ent.name)) continue;
    const idx = path.join(outDir, ent.name, "index.js");
    if (fs.existsSync(idx)) {
      const buf = fs.readFileSync(idx);
      files++;
      rawBytes += buf.length;
      gzipBytes += zlib.gzipSync(buf, { level: 9 }).length;
    }
    const fgn = path.join(outDir, ent.name, "foreign.js");
    if (fs.existsSync(fgn)) {
      const buf = fs.readFileSync(fgn);
      rawBytes += buf.length;
      gzipBytes += zlib.gzipSync(buf, { level: 9 }).length;
    }
  }
  return { files, rawBytes, gzipBytes };
}

function bundleMinified(entryPath, tmpDir, label) {
  const outPath = path.join(tmpDir, `bundle_${label}.mjs`);
  const r = runCmd("bun", ["build", entryPath, "--minify", "--target=node", "--outfile", outPath]);
  if (r.status !== 0) {
    throw new Error(`bun build failed for ${label}: ${r.stderr}`);
  }
  const buf = fs.readFileSync(outPath);
  return {
    minifiedBytes: buf.length,
    gzipBytes: zlib.gzipSync(buf, { level: 9 }).length,
  };
}

function median(xs) {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function pctDelta(val, base) {
  if (!base) return "n/a";
  const d = ((val - base) / base) * 100;
  return `${d >= 0 ? "+" : ""}${d.toFixed(1)}%`;
}

// =============================================================================
// Part A: 147 `purs-backend-es` Snapshot Parity Suite
// =============================================================================

function parseFailsAnnotation(pursPath) {
  const txt = fs.readFileSync(pursPath, "utf8");
  for (const line of txt.split(/\r?\n/).slice(0, 10)) {
    const t = line.trim();
    const m = t.match(/^--\s*@fails\s+(.+)$/);
    if (m) return m[1].trim();
  }
  return null;
}

function parseModuleName(pursPath) {
  const txt = fs.readFileSync(pursPath, "utf8");
  const m = txt.match(/^\s*module\s+([A-Za-z0-9_.]+)/m);
  if (!m) throw new Error(`Could not find module header in ${pursPath}`);
  return m[1].trim();
}

function evalSnapshotsInRuntime(runtime, outDir, snapNames, failsMap) {
  const script = `
    import path from "node:path";
    import { pathToFileURL } from "node:url";

    const outDir = process.argv[1];
    const snapNames = JSON.parse(process.argv[2]);
    const failsMap = JSON.parse(process.argv[3]);

    function safeVal(v, depth = 0) {
      if (depth > 4) return undefined;
      if (v === null) return { t: "null" };
      const ty = typeof v;
      if (ty === "boolean" || ty === "string") return { t: ty, v };
      if (ty === "number") {
        if (Number.isNaN(v)) return { t: "num", v: "NaN" };
        if (Object.is(v, -0)) return { t: "num", v: "-0" };
        if (!Number.isFinite(v)) return { t: "num", v: String(v) };
        return { t: "num", v };
      }
      if (ty === "undefined") return { t: "undef" };
      if (ty === "function") return undefined;
      if (Array.isArray(v)) {
        const arr = [];
        for (let i = 0; i < Math.min(v.length, 32); i++) {
          const elem = safeVal(v[i], depth + 1);
          if (elem === undefined) return undefined;
          arr.push(elem);
        }
        return { t: "arr", v: arr };
      }
      // Only inspect plain records (prototype === Object.prototype), NOT ADT class instances!
      if (ty === "object" && Object.getPrototypeOf(v) === Object.prototype) {
        const keys = Object.keys(v).sort();
        // Skip purs-backend-es / tagged-int ADT objects that carry a "tag" property with value0/value1
        if (keys.includes("tag") && (keys.includes("_1") || keys.includes("value0") || keys.length === 1)) {
          return undefined;
        }
        const obj = {};
        for (const k of keys) {
          const fv = safeVal(v[k], depth + 1);
          if (fv === undefined) return undefined;
          obj[k] = fv;
        }
        return { t: "rec", v: obj };
      }
      return undefined;
    }

    const report = {};
    for (const name of snapNames) {
      const idx = path.join(outDir, name, "index.js");
      const url = pathToFileURL(idx).href;
      const expectedFail = failsMap[name] || null;
      const entry = { loaded: false, hasMain: false, mainOk: null, failMatched: null, error: null, values: {} };
      try {
        const mod = await import(url);
        entry.loaded = true;
        if (typeof mod.main === "function") {
          entry.hasMain = true;
          try {
            mod.main();
            entry.mainOk = true;
          } catch (e) {
            entry.mainOk = false;
            entry.error = String(e && e.message ? e.message : e);
          }
        }
        for (const k of Object.keys(mod).sort()) {
          if (k === "main" || /\$(\d|f$)/.test(k)) continue;
          const sv = safeVal(mod[k]);
          if (sv !== undefined) entry.values[k] = sv;
        }
        if (expectedFail) {
          entry.failMatched = false;
        }
      } catch (e) {
        const msg = String(e && e.message ? e.message : e);
        entry.error = msg;
        if (expectedFail) {
          // Stock purs 0.15.17 & bpurs emit "<name> was needed before it finished initializing";
          // purs-backend-es rewrites this message to "Binding demanded before initialized".
          entry.failMatched =
            msg.includes(expectedFail) ||
            (expectedFail === "Binding demanded before initialized" &&
              msg.includes("was needed before it finished initializing"));
        }
      }
      report[name] = entry;
    }
    process.stdout.write(JSON.stringify(report));
  `;
  const r = runCmd(runtime, ["--input-type=module", "-e", script, outDir, JSON.stringify(snapNames), JSON.stringify(failsMap)]);
  if (r.status !== 0) {
    throw new Error(`${runtime} snapshot evaluator crashed on ${outDir}: ${r.stderr}`);
  }
  return JSON.parse(r.stdout);
}

function checkRecordBuilders(modeOutputs, bpursModes) {
  for (const { key, label } of bpursModes) {
    if (key === "bpurs_dev") continue;
    const code = fs.readFileSync(path.join(modeOutputs[key].outDir, "RecordBuilders/index.js"), "utf8");
    if (/\.(hmapWithIndexRecord|convertOptionsWithDefaultsRecord)\b/.test(code)) {
      throw new Error(`${label} did not specialize known record builders`);
    }
    if (!/\.mapRecordWithIndexCons\b/.test(code)) {
      throw new Error(`${label} did not keep the __proto__ fallback`);
    }
    if (code.match(/hasOwnProperty\.call/g)?.length !== 1) {
      throw new Error(`${label} expected one shared own-property loop`);
    }
  }
  for (const runtime of ["node", "bun"]) {
    const evaluate = ({ outDir, label }) => {
      const r = runCmd(runtime, [path.join(__dirname, "record_builders.mjs"), outDir]);
      if (r.status !== 0) throw new Error(`${runtime} ${label} record builders failed: ${r.stderr}`);
      return r.stdout;
    };
    const expected = evaluate(modeOutputs.purs);
    for (const { key, label } of bpursModes) {
      const actual = evaluate(modeOutputs[key]);
      if (actual !== expected) throw new Error(`${runtime} ${label} record builders differ from purs\n${actual}\n${expected}`);
    }
  }
  console.log("  [OK] Record builder results, getter order and partial applications match purs on Node and Bun");
}

function runSnapshotParity(tmpRoot) {
  console.log("\n==> [Part A] Pinned purs-backend-es Snapshot Parity Suite");
  const allSnapFiles = fs
    .readdirSync(SNAP_DIR)
    .filter((f) => f.startsWith("Snapshot.") && f.endsWith(".purs"))
    .sort();
  const snapFileByMod = new Map();
  const allSnapNames = [];
  const failsMap = {};
  for (const sf of allSnapFiles) {
    const full = path.join(SNAP_DIR, sf);
    const modName = parseModuleName(full);
    snapFileByMod.set(modName, sf);
    allSnapNames.push(modName);
    const ann = parseFailsAnnotation(full);
    if (ann) failsMap[modName] = ann;
  }

  const corpusSpagoGlob = path.join(CORPUS_DIR, ".spago", "p", "*", "src", "**", "*.purs");
  const convGlob = path.join(EXTRA_DIR, ".spago", "p", "convertable-options-1.0.0", "src", "**", "*.purs");
  const hetGlob = path.join(EXTRA_DIR, ".spago", "p", "heterogeneous-0.7.0", "src", "**", "*.purs");
  const assertFile = path.join(SNAP_DIR, "Assert.purs");
  // Test the same packages without adding the probe to the measured barrel.
  const builderProbe = path.join(__dirname, "RecordBuilders.purs");

  // 1. Stock purs 0.15.17 (all 147 snapshots + Assert)
  const outPurs = path.join(tmpRoot, "snap_purs");
  const pursRes = runCmd("purs", [
    "compile",
    "-o",
    outPurs,
    "-g",
    "corefn,js",
    path.join(SNAP_DIR, "*.purs"),
    builderProbe,
    corpusSpagoGlob,
    convGlob,
    hetGlob,
  ]);
  if (pursRes.status !== 0) {
    throw new Error(`Stock purs failed on snapshots: ${pursRes.stderr}`);
  }
  console.log(`  [OK] stock purs 0.15.17: ${allSnapNames.length}/${allSnapNames.length} snapshots (${pursRes.ms.toFixed(0)} ms)`);

  // 2. Pinned purs-backend-es 1.4.3 (default & --int-tags)
  const outBes = path.join(tmpRoot, "snap_bes_default");
  const besRes = runCmd("node", [BES_CLI, "build", "--corefn-dir", outPurs, "--output-dir", outBes]);
  if (besRes.status !== 0) {
    throw new Error(`purs-backend-es build failed: ${besRes.stderr}`);
  }
  console.log(`  [OK] purs-backend-es 1.4.3 (default): ${allSnapNames.length}/${allSnapNames.length} (${besRes.ms.toFixed(0)} ms)`);

  const outBesInt = path.join(tmpRoot, "snap_bes_int");
  const besIntRes = runCmd("node", [BES_CLI, "build", "--corefn-dir", outPurs, "--output-dir", outBesInt, "--int-tags"]);
  if (besIntRes.status !== 0) {
    throw new Error(`purs-backend-es --int-tags failed: ${besIntRes.stderr}`);
  }
  console.log(`  [OK] purs-backend-es 1.4.3 (--int-tags): ${allSnapNames.length}/${allSnapNames.length} (${besIntRes.ms.toFixed(0)} ms)`);

  // 3. Probe which snapshots have upstream frontend gaps vs compile cleanly with bpurs
  //    First compile base libs + Assert once, then probe each snapshot only if needed.
  const knownFrontendBlocked = new Set([
    "Snapshot.CaseGuarded",
    "Snapshot.ConvertableOptions01",
    "Snapshot.Heterogeneous01",
    "Snapshot.Variant01",
    "Snapshot.Variant02",
  ]);
  const frontendFailures = [];
  const probeBaseOut = path.join(tmpRoot, "snap_probe_base");
  const probeBaseRes = runCmd(COMPILER, [
    "compile",
    "--json-errors",
    "-o",
    probeBaseOut,
    "--release",
    "--verify-ir",
    assertFile,
    corpusSpagoGlob,
  ]);
  if (probeBaseRes.status !== 0) {
    throw new Error(`bpurs base libs failed: ${probeBaseRes.stdout.slice(0, 500)}`);
  }

  for (const name of [...knownFrontendBlocked].sort()) {
    const sf = path.join(SNAP_DIR, snapFileByMod.get(name) || `${name}.purs`);
    const extra = [];
    if (name === "Snapshot.ConvertableOptions01") extra.push(convGlob);
    if (name === "Snapshot.Heterogeneous01") extra.push(hetGlob);
    const pr = runCmd(COMPILER, [
      "compile",
      "--json-errors",
      "-o",
      probeBaseOut,
      "--release",
      "--verify-ir",
      sf,
      assertFile,
      corpusSpagoGlob,
      ...extra,
    ]);
    if (pr.status === 0) {
      knownFrontendBlocked.delete(name);
    } else {
      let code = "UnknownError";
      let msg = pr.stderr.trim().slice(0, 160);
      try {
        const j = JSON.parse(pr.stdout);
        if (j.errors && j.errors.length > 0) {
          code = j.errors[0].errorCode || code;
          msg = `${j.errors[0].moduleName || name}: ${(j.errors[0].message || "").trim().split("\n")[0]}`;
        }
      } catch {}
      frontendFailures.push({ snapshot: name, errorCode: code, detail: msg });
    }
  }

  const bpursSnapNames = allSnapNames.filter((n) => !knownFrontendBlocked.has(n));
  const bpursSnapPaths = bpursSnapNames.map((n) => path.join(SNAP_DIR, snapFileByMod.get(n)));

  // 4. Compile ALL frontend-compatible snapshots together in ONE multi-module batch across all 4 bpurs modes!
  const bpursModes = [
    { key: "bpurs_dev", label: "bpurs --dev", args: ["--dev", "--verify-ir"] },
    { key: "bpurs_release", label: "bpurs --release", args: ["--release", "--verify-ir"] },
    {
      key: "bpurs_fl_int",
      label: "bpurs --release --fast-and-loose --abi=tagged-int",
      args: ["--release", "--fast-and-loose", "--abi=tagged-int", "--verify-ir"],
    },
    { key: "bpurs_tier2", label: "bpurs --release --tier2", args: ["--release", "--tier2", "--verify-ir"] },
  ];

  const modeOutputs = {
    purs: { label: "purs 0.15.17", outDir: outPurs, compileMs: pursRes.ms, compiled: allSnapNames.length },
    bes_default: {
      label: "purs + purs-backend-es 1.4.3",
      outDir: outBes,
      compileMs: pursRes.ms + besRes.ms,
      compiled: allSnapNames.length,
    },
    bes_int: {
      label: "purs + purs-backend-es 1.4.3 --int-tags",
      outDir: outBesInt,
      compileMs: pursRes.ms + besIntRes.ms,
      compiled: allSnapNames.length,
    },
  };

  for (const m of bpursModes) {
    const outDir = path.join(tmpRoot, `snap_${m.key}`);
    const cr = runCmd(COMPILER, [
      "compile",
      "--json-errors",
      "-o",
      outDir,
      ...m.args,
      assertFile,
      ...bpursSnapPaths,
      builderProbe,
      corpusSpagoGlob,
      convGlob,
      hetGlob,
    ]);
    if (cr.status !== 0) {
      let errSummary = cr.stderr.slice(0, 600);
      try {
        const j = JSON.parse(cr.stdout);
        if (j.errors && j.errors.length > 0) errSummary = JSON.stringify(j.errors.slice(0, 3), null, 2);
      } catch {}
      throw new Error(`${m.label} failed on ${bpursSnapNames.length} snapshots:\n${errSummary}`);
    }
    modeOutputs[m.key] = {
      label: m.label,
      outDir,
      compileMs: cr.ms,
      compiled: bpursSnapNames.length,
      verifyIrPassed: bpursSnapNames.length,
    };
    console.log(`  [OK] ${m.label}: ${bpursSnapNames.length}/${allSnapNames.length} compiled + --verify-ir PASS (${cr.ms.toFixed(0)} ms)`);
  }

  // 5. Runtime semantic parity across Node (V8) and Bun (JSC) for all common snapshots.
  checkRecordBuilders(modeOutputs, bpursModes);
  const refNode = evalSnapshotsInRuntime("node", outPurs, bpursSnapNames, failsMap);
  const refBun = evalSnapshotsInRuntime("bun", outPurs, bpursSnapNames, failsMap);

  const runtimeSummary = {};
  for (const [key, info] of Object.entries(modeOutputs)) {
    const resNode = key === "purs" ? refNode : evalSnapshotsInRuntime("node", info.outDir, bpursSnapNames, failsMap);
    const resBun = key === "purs" ? refBun : evalSnapshotsInRuntime("bun", info.outDir, bpursSnapNames, failsMap);

    const checkRt = (actualMap, refMap) => {
      let loadedOk = 0;
      let mainTotal = 0;
      let mainPass = 0;
      let failsTotal = 0;
      let failsPass = 0;
      let valChecked = 0;
      let valMatched = 0;
      const mismatches = [];

      for (const name of bpursSnapNames) {
        const act = actualMap[name];
        const ref = refMap[name];
        if (failsMap[name]) {
          failsTotal++;
          if (act.failMatched === true) failsPass++;
          else mismatches.push({ name, kind: "fails-mismatch", error: act.error });
          continue;
        }
        if (act.loaded) loadedOk++;
        else mismatches.push({ name, kind: "load-error", error: act.error });

        if (ref.hasMain) {
          mainTotal++;
          if (act.hasMain && act.mainOk === true) mainPass++;
          else mismatches.push({ name, kind: "main-failed", error: act.error });
        }

        // Compare every plain exported value present in BOTH ref and actual
        for (const [vk, rv] of Object.entries(ref.values)) {
          if (vk in act.values) {
            valChecked++;
            if (JSON.stringify(act.values[vk]) === JSON.stringify(rv)) {
              valMatched++;
            } else {
              mismatches.push({ name, kind: "value-mismatch", export: vk, expected: rv, actual: act.values[vk] });
            }
          }
        }
      }
      return { loadedOk, loadableTotal: bpursSnapNames.length - failsTotal, mainPass, mainTotal, failsPass, failsTotal, valMatched, valChecked, mismatches };
    };

    const nodeChk = checkRt(resNode, refNode);
    const bunChk = checkRt(resBun, refBun);

    // Measure raw JS for the common Snapshot.* modules and the minified barrel size.
    const snapSet = new Set(bpursSnapNames);
    const rawSizes = sumJsBytes(info.outDir, (d) => snapSet.has(d));

    // Barrel importing all non-`@fails` executable/loadable snapshots to measure real tree-shaken/minified size!
    const barrelPath = path.join(tmpRoot, `barrel_${key}.mjs`);
    const loadableSnaps = bpursSnapNames.filter((n) => !failsMap[n]);
    const barrelLines = loadableSnaps.map((n, i) => `import * as S${i} from ${JSON.stringify(path.join(info.outDir, n, "index.js"))};`);
    barrelLines.push(`export const all = [${loadableSnaps.map((_, i) => `S${i}`).join(",")}];`);
    fs.writeFileSync(barrelPath, barrelLines.join("\n"), "utf8");
    const minSizes = bundleMinified(barrelPath, tmpRoot, `snap_${key}`);

    runtimeSummary[key] = {
      label: info.label,
      compiled: info.compiled,
      totalSnapshots: allSnapNames.length,
      verifyIrPassed: info.verifyIrPassed ?? null,
      compileMs: Number(info.compileMs.toFixed(1)),
      node: nodeChk,
      bun: bunChk,
      snapshotJsRawBytes: rawSizes.rawBytes,
      snapshotJsGzipBytes: rawSizes.gzipBytes,
      minifiedBundleBytes: minSizes.minifiedBytes,
      minifiedGzipBytes: minSizes.gzipBytes,
    };

    console.log(
      `  [${key}] Node load=${nodeChk.loadedOk}/${nodeChk.loadableTotal} main=${nodeChk.mainPass}/${nodeChk.mainTotal} @fails=${nodeChk.failsPass}/${nodeChk.failsTotal} vals=${nodeChk.valMatched}/${nodeChk.valChecked} | Bun vals=${bunChk.valMatched}/${bunChk.valChecked} | raw=${fmtBytes(rawSizes.rawBytes)} min=${fmtBytes(minSizes.minifiedBytes)}`
    );
    if (nodeChk.mismatches.length > 0) {
      console.log(`    Node mismatches (${nodeChk.mismatches.length}):`, nodeChk.mismatches.slice(0, 5));
    }
    if (bunChk.mismatches.length > 0) {
      console.log(`    Bun mismatches (${bunChk.mismatches.length}):`, bunChk.mismatches.slice(0, 5));
    }
  }

  const micro = {};
  for (const runtime of ["node", "bun"]) {
    const keys = Object.keys(modeOutputs);
    const res = runCmd(runtime, [path.join(__dirname, "snapshot_micro.mjs"), ...keys.map((k) => modeOutputs[k].outDir)]);
    if (res.status !== 0) throw new Error(`snapshot_micro failed under ${runtime}:\n${res.stderr}`);
    micro[runtime] = {};
    for (const [name, byDir] of Object.entries(JSON.parse(res.stdout))) {
      const ns = Object.fromEntries(keys.map((k) => [k, byDir[modeOutputs[k].outDir]]));
      micro[runtime][name] = ns;
      console.log(`  [micro ${runtime}] ${name}: bpurs ${ns.bpurs_release} ns, backend-es ${ns.bes_default} ns (${(ns.bpurs_release / ns.bes_default).toFixed(2)}x)`);
    }
  }

  return {
    totalSnapshots: allSnapNames.length,
    commonCompiledSnapshots: bpursSnapNames.length,
    frontendBlockedSnapshots: frontendFailures,
    modes: runtimeSummary,
    micro,
  };
}

// =============================================================================
// Part B: Real-App Multi-Module 360-Module Corpus V8 (Node) & JSC (Bun) Benchmarks
// =============================================================================

const REAL_APP_BENCH_PURS = `module RealAppBench
  ( benchBenchTarget
  , benchArgonaut
  , benchParsing
  , benchOrderedCollections
  , benchArrays
  , benchAllChecksum
  ) where

import Prelude

import BenchTarget (computeChecksum, formatSummary)
import Data.Argonaut.Core (stringify)
import Data.Argonaut.Decode (decodeJson)
import Data.Argonaut.Encode (encodeJson)
import Data.Argonaut.Parser (jsonParser)
import Data.Array as Array
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Data.Int.Bits ((.&.))
import Data.Map as Map
import Data.Maybe (fromMaybe)
import Data.String.CodeUnits as SCU
import Data.Tuple (Tuple(..), snd)
import Parsing (Parser, runParser)
import Parsing.String (string, takeN)

-- 1. BenchTarget workload (checksum + summary formatting on 200-element array)
benchBenchTarget :: Int -> Int
benchBenchTarget seed =
  let
    xs = Array.range 1 200 # map (\\n -> n + seed)
    c = computeChecksum xs
    s = formatSummary "bench-run" xs
  in
    c + SCU.length s

-- 2. Argonaut JSON workload (encodeJson -> stringify -> jsonParser -> decodeJson)
type Payload =
  { id :: Int
  , tag :: String
  , values :: Array Int
  , ok :: Boolean
  }

benchArgonaut :: Int -> Int
benchArgonaut seed =
  let
    rec :: Payload
    rec =
      { id: seed
      , tag: "item-" <> show seed
      , values: Array.range 1 40 # map (\\i -> i * 3 + seed)
      , ok: (seed .&. 1) == 0
      }
    txt = stringify (encodeJson rec)
  in
    case jsonParser txt of
      Right j -> case decodeJson j of
        Right (p :: Payload) ->
          p.id + SCU.length p.tag + Array.length p.values + foldl (+) 0 p.values
        Left _ -> -1
      Left _ -> -1

-- 3. Parsing workload (structured key=val CSV records via Parsing.String + Combinators)
pairP :: Parser String Int
pairP = do
  k <- takeN 4
  _ <- string "="
  v <- takeN 3
  pure (SCU.length k + SCU.length v)

parseNPairs :: Int -> Int -> Parser String Int
parseNPairs rem acc =
  if rem <= 0 then
    pure acc
  else do
    _ <- string ","
    n <- pairP
    parseNPairs (rem - 1) (acc + n)

pairsP :: Parser String Int
pairsP = do
  _ <- string "hdr:"
  first <- pairP
  parseNPairs 9 first

benchParsing :: Int -> Int
benchParsing seed =
  let
    pad3 n =
      let s = show (100 + (n .&. 511))
      in SCU.take 3 s
    v0 = pad3 seed
    v1 = pad3 (seed + 7)
    input =
      "hdr:k001=" <> v0 <> ",k002=" <> v1 <> ",k003=300,k004=400,k005=500,k006=600,k007=700,k008=800,k009=900,k010=999"
  in
    case runParser input pairsP of
      Right n -> n
      Left _ -> -1

-- 4. OrderedCollections workload (Data.Map insert, lookup, delete, foldlWithIndex over 200 keys)
benchOrderedCollections :: Int -> Int
benchOrderedCollections seed =
  let
    pairs = Array.range 1 200 # map (\\i -> Tuple ("k" <> show ((i * 73 + seed) .&. 255)) (i * 11 + seed))
    m0 = Map.fromFoldable pairs
    m1 = Map.insert "extra" (seed * 5) m0
    m2 = Map.delete "k10" m1
    hit = fromMaybe 0 (Map.lookup "extra" m2)
    entries :: Array (Tuple String Int)
    entries = Map.toUnfoldable m2
    summed = foldl (\\acc kv -> acc + snd kv) 0 entries
  in
    hit + Map.size m2 + summed

-- 5. Arrays workload (range, mapWithIndex, filter, sort, zipWith, foldl over 500 elements)
benchArrays :: Int -> Int
benchArrays seed =
  let
    xs = Array.range 1 500
    mapped = Array.mapWithIndex (\\i v -> (v * 17 + i * 3 + seed) .&. 1023) xs
    filtered = Array.filter (\\v -> (v .&. 3) /= 0) mapped
    sorted = Array.sort filtered
    paired = Array.zipWith (\\a b -> a + b) sorted (Array.reverse sorted)
  in
    foldl (\\acc x -> (acc * 31 + x) - 7) 13 paired

benchAllChecksum :: Int -> Int
benchAllChecksum seed =
  benchBenchTarget seed
    + benchArgonaut seed
    + benchParsing seed
    + benchOrderedCollections seed
    + benchArrays seed
`;

// Measure steady state separately so extra JIT training cannot affect the original short runs.
const warmupIterations = 2000;
const steadyIterations = 1000;

// Isolate the hot call site per engine, build and workload. Rotate the
// build order between independent processes, including the combined case.
function runRuntimeBench(runtime, configs, iterations, runs) {
  const workloads = ["BenchTarget", "Argonaut", "Parsing", "OrderedCollections", "Arrays", "Combined"];
  const script = `
    const [url, name, runs] = process.argv.slice(1);
    const B = await import(url);
    const fn = name === "Combined" ? B.benchAllChecksum : B["bench" + name];
    const checksums = {}, times = [], steadyUs = [];
    function batch(count, suffix, samples) {
      let acc = 0;
      const t0 = performance.now();
      for (let i = 0; i < count; i++) acc = (acc + fn(i)) | 0;
      const elapsed = performance.now() - t0;
      if (samples) samples.push(suffix === "_steady" ? elapsed * 1000 / count : elapsed);
      const key = name + suffix;
      if ((checksums[key] ??= acc) !== acc) throw new Error("Unstable checksum: " + key);
    }
    batch(Math.min(30, ${iterations}), "");
    for (let i = 0; i < runs; i++) batch(${iterations}, "_full", times);
    batch(${warmupIterations}, "_warmup");
    for (let i = 0; i < runs; i++) batch(${steadyIterations}, "_steady", steadyUs);
    process.stdout.write(JSON.stringify({ checksums, times, steadyUs }));
  `;
  const results = Object.fromEntries(configs.map(c => [c.key, { times: {}, steadyUs: {}, checksums: {} }]));
  const rounds = Math.min(3, runs);
  for (const name of workloads) {
    for (let round = 0; round < rounds; round++) {
      const batches = Math.floor((runs + rounds - round - 1) / rounds);
      for (let i = 0; i < configs.length; i++) {
        const c = configs[(i + round) % configs.length];
        const url = pathToFileURL(path.join(c.outDir, "RealAppBench", "index.js")).href;
        const r = runCmd(runtime, ["--input-type=module", "-e", script, url, name, String(batches)]);
        if (r.status !== 0) throw new Error(runtime + " " + name + " " + c.key + ": " + r.stderr);
        const sample = JSON.parse(r.stdout), result = results[c.key];
        for (const [key, value] of Object.entries(sample.checksums)) {
          if ((result.checksums[key] ??= value) !== value) throw new Error("Unstable checksum: " + key);
        }
        (result.times[name] ??= []).push(...sample.times);
        (result.steadyUs[name] ??= []).push(...sample.steadyUs);
      }
    }
  }
  return results;
}

function runRealAppBenchmarks(tmpRoot) {
  console.log(`\n==> [Part B] Real-App 360-Module Corpus V8 (Node) & JSC (Bun) Benchmarks (${OPTS.iterations} iters × ${OPTS.runs} runs)`);

  // Build both harnesses alongside the unchanged corpus.
  const benchSrcDir = path.join(tmpRoot, "bench_src");
  fs.mkdirSync(benchSrcDir, { recursive: true });
  fs.copyFileSync(path.join(CORPUS_DIR, "src", "BenchTarget.purs"), path.join(benchSrcDir, "BenchTarget.purs"));
  fs.copyFileSync(path.join(CORPUS_DIR, "src", "Main.purs"), path.join(benchSrcDir, "Main.purs"));
  fs.copyFileSync(path.join(__dirname, "OptimizerLoops.purs"), path.join(benchSrcDir, "OptimizerLoops.purs"));
  fs.writeFileSync(path.join(benchSrcDir, "RealAppBench.purs"), REAL_APP_BENCH_PURS, "utf8");

  const srcGlob = path.join(benchSrcDir, "*.purs");
  const spagoGlob = path.join(CORPUS_DIR, ".spago", "p", "*", "src", "**", "*.purs");

  const outPurs = path.join(tmpRoot, "app_purs");
  const pursRes = runCmd("purs", ["compile", "-o", outPurs, "-g", "corefn,js", srcGlob, spagoGlob]);
  if (pursRes.status !== 0) {
    throw new Error(`Stock purs failed on RealAppBench:\n${pursRes.stdout}\n${pursRes.stderr}`);
  }
  console.log(`  [OK] stock purs 0.15.17 compiled 362 modules (${pursRes.ms.toFixed(0)} ms)`);

  const outBes = path.join(tmpRoot, "app_bes_default");
  const besRes = runCmd("node", [BES_CLI, "build", "--corefn-dir", outPurs, "--output-dir", outBes]);
  if (besRes.status !== 0) throw new Error(`purs-backend-es failed: ${besRes.stderr}`);
  console.log(`  [OK] purs-backend-es 1.4.3 (default) (${besRes.ms.toFixed(0)} ms)`);

  const outBesInt = path.join(tmpRoot, "app_bes_int");
  const besIntRes = runCmd("node", [BES_CLI, "build", "--corefn-dir", outPurs, "--output-dir", outBesInt, "--int-tags"]);
  if (besIntRes.status !== 0) throw new Error(`purs-backend-es --int-tags failed: ${besIntRes.stderr}`);
  console.log(`  [OK] purs-backend-es 1.4.3 (--int-tags) (${besIntRes.ms.toFixed(0)} ms)`);

  const configs = [
    { key: "purs", label: "Stock purs 0.15.17", outDir: outPurs, compileMs: pursRes.ms },
    { key: "bes_default", label: "purs + purs-backend-es 1.4.3", outDir: outBes, compileMs: pursRes.ms + besRes.ms },
    { key: "bes_int", label: "purs + purs-backend-es 1.4.3 --int-tags", outDir: outBesInt, compileMs: pursRes.ms + besIntRes.ms },
  ];

  const bpursConfigs = [
    { key: "bpurs_dev", label: "bpurs --dev", args: ["--dev"] },
    { key: "bpurs_release", label: "bpurs --release", args: ["--release", "--verify-ir"] },
    {
      key: "bpurs_fl_int",
      label: "bpurs --release --fast-and-loose --abi=tagged-int",
      args: ["--release", "--fast-and-loose", "--abi=tagged-int", "--verify-ir"],
    },
    { key: "bpurs_tier2", label: "bpurs --release --tier2", args: ["--release", "--tier2", "--verify-ir"] },
  ];

  for (const bc of bpursConfigs) {
    const outDir = path.join(tmpRoot, `app_${bc.key}`);
    const cr = runCmd(COMPILER, ["compile", "-o", outDir, ...bc.args, srcGlob, spagoGlob]);
    if (cr.status !== 0) {
      throw new Error(`${bc.label} failed on 362-module corpus:\n${cr.stderr}\n${cr.stdout.slice(0, 1000)}`);
    }
    console.log(`  [OK] ${bc.label} compiled 362 modules (${cr.ms.toFixed(0)} ms)`);
    configs.push({ key: bc.key, label: bc.label, outDir, compileMs: cr.ms });
  }

  const timings = {}, loops = {};
  for (const engine of ["node", "bun"]) {
    timings[engine] = runRuntimeBench(engine, configs, OPTS.iterations, OPTS.runs);
    const res = runCmd(engine, [path.join(__dirname, "snapshot_micro.mjs"), "--loops", ...configs.map(c => c.outDir)]);
    if (res.status !== 0) throw new Error("Optimizer loops failed on " + engine + ": " + res.stderr);
    loops[engine] = Object.fromEntries(Object.entries(JSON.parse(res.stdout)).map(([name, byDir]) =>
      [name, Object.fromEntries(configs.map(c => [c.key, byDir[c.outDir]]))]));
  }

  let refChecksums = null;
  let refMainStdout = null;
  const results = {};

  for (const c of configs) {
    // Verify Main.main() byte-identical stdout on BOTH Node & Bun
    const mainUrl = pathToFileURL(path.join(c.outDir, "Main", "index.js")).href;
    const mn = runCmd("node", ["--input-type=module", "-e", `import(${JSON.stringify(mainUrl)}).then(m => m.main())`]);
    const mb = runCmd("bun", ["-e", `import(${JSON.stringify(mainUrl)}).then(m => m.main())`]);
    if (mn.status !== 0 || mb.status !== 0) {
      throw new Error(`Main.main() failed for ${c.label}: node=${mn.stderr} bun=${mb.stderr}`);
    }
    if (refMainStdout === null) refMainStdout = mn.stdout;
    if (mn.stdout !== refMainStdout || mb.stdout !== refMainStdout) {
      throw new Error(`Main.main() stdout mismatch for ${c.label}!\nExpected: ${refMainStdout}\nNode: ${mn.stdout}\nBun: ${mb.stdout}`);
    }

    // Run V8 (Node) and JSC (Bun) timed benchmarks
    const nodeRes = timings.node[c.key];
    const bunRes = timings.bun[c.key];

    if (refChecksums === null) refChecksums = nodeRes.checksums;
    if (JSON.stringify(nodeRes.checksums) !== JSON.stringify(refChecksums)) {
      throw new Error(`Node checksum mismatch for ${c.label}: got ${JSON.stringify(nodeRes.checksums)} expected ${JSON.stringify(refChecksums)}`);
    }
    if (JSON.stringify(bunRes.checksums) !== JSON.stringify(refChecksums)) {
      throw new Error(`Bun checksum mismatch for ${c.label}: got ${JSON.stringify(bunRes.checksums)} expected ${JSON.stringify(refChecksums)}`);
    }

    const nodeMedians = {};
    const bunMedians = {};
    const nodeSteadyMedianUs = {};
    const bunSteadyMedianUs = {};
    for (const wk of Object.keys(nodeRes.times)) {
      nodeMedians[wk] = Number(median(nodeRes.times[wk]).toFixed(2));
      bunMedians[wk] = Number(median(bunRes.times[wk]).toFixed(2));
      nodeSteadyMedianUs[wk] = Number(median(nodeRes.steadyUs[wk]).toFixed(3));
      bunSteadyMedianUs[wk] = Number(median(bunRes.steadyUs[wk]).toFixed(3));
    }

    // Measure raw 362-module JS + minified RealAppBench & Main bundles
    const rawAll = sumJsBytes(c.outDir);
    const appBundle = bundleMinified(path.join(c.outDir, "RealAppBench", "index.js"), tmpRoot, `app_${c.key}`);
    const mainBundle = bundleMinified(path.join(c.outDir, "Main", "index.js"), tmpRoot, `main_${c.key}`);

    results[c.key] = {
      label: c.label,
      compileMs: Number(c.compileMs.toFixed(1)),
      parityVerified: true,
      nodeMedianMs: nodeMedians,
      bunMedianMs: bunMedians,
      nodeSteadyMedianUs,
      bunSteadyMedianUs,
      allModulesRawBytes: rawAll.rawBytes,
      allModulesGzipBytes: rawAll.gzipBytes,
      realAppBundleMinBytes: appBundle.minifiedBytes,
      realAppBundleGzipBytes: appBundle.gzipBytes,
      mainBundleMinBytes: mainBundle.minifiedBytes,
      mainBundleGzipBytes: mainBundle.gzipBytes,
    };

    console.log(
      `  [${c.key}] Node=${nodeMedians.Combined}ms | Bun=${bunMedians.Combined}ms | warm Node/Bun=${nodeSteadyMedianUs.Combined}/${bunSteadyMedianUs.Combined} µs/iter | RealApp min=${fmtBytes(appBundle.minifiedBytes)} (gz ${fmtBytes(appBundle.gzipBytes)}) | Main min=${fmtBytes(mainBundle.minifiedBytes)} | raw362=${fmtBytes(rawAll.rawBytes)}`
    );
  }

  return {
    moduleCount: 362,
    loops,
    iterations: OPTS.iterations,
    runs: OPTS.runs,
    warmupIterations,
    steadyIterations,
    verifiedMainStdout: refMainStdout.trim(),
    verifiedChecksums: refChecksums,
    modes: results,
  };
}

// =============================================================================
// Markdown Report Writer
// =============================================================================

function buildMarkdownReport(data) {
  const s = data.snapshots;
  const a = data.realApp;
  const pursApp = a.modes.purs;
  const besApp = a.modes.bes_default;
  const pursSnap = s.modes.purs;
  const besSnap = s.modes.bes_default;

  const lines = [];
  lines.push("# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks");
  lines.push("");
  lines.push(`- **Generated**: ${data.timestamp}`);
  lines.push(`- **Host**: ${data.host.platform} ${data.host.arch} (${data.host.cpu}, ${data.host.cores} cores)`);
  lines.push(`- **Toolchain**:`);
  lines.push(`  - \`bpurs\`: release \`--opt 3\` binary (${fmtBytes(data.tools.bpursSizeBytes)})`);
  lines.push(`  - \`purs\`: \`${data.tools.purs}\``);
  lines.push(`  - \`purs-backend-es\`: \`${data.tools.pursBackendEs}\` (pinned commit \`${data.tools.backendOptimizerCommit}\`)`);
  lines.push(`  - \`node\` (V8): \`${data.tools.node}\``);
  lines.push(`  - \`bun\` (JSC): \`${data.tools.bun}\``);
  lines.push("");

  lines.push("Run timings depend on host load. Compare modes within the same run and repeat on an idle machine before using small differences to choose a compiler or optimization.", "");
  lines.push("## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)");
  lines.push("");
  lines.push(
    `Pinned \`purescript-backend-optimizer\` commit \`${data.tools.backendOptimizerCommit.slice(0, 12)}\` contains **${s.totalSnapshots}** \`Snapshot.*.purs\` modules (+ \`Assert.purs\` = ${s.totalSnapshots + 1} modules).`
  );
  const bpursKeys = ["bpurs_dev", "bpurs_release", "bpurs_fl_int", "bpurs_tier2"];
  const allBpursPerfect =
    s.commonCompiledSnapshots === s.totalSnapshots &&
    bpursKeys.every((k) => {
      const m = s.modes[k];
      return m.node.mismatches.length === 0 && m.bun.mismatches.length === 0;
    });
  const relSnap = s.modes.bpurs_release;
  const pctCompiled = ((s.commonCompiledSnapshots / s.totalSnapshots) * 100).toFixed(1);
  if (allBpursPerfect) {
    lines.push(
      `All **${s.commonCompiledSnapshots}/${s.totalSnapshots} (100.0%)** snapshots compile cleanly across all 4 \`bpurs\` modes with **0 Core IR \`--verify-ir\` errors**, **0 optimizer crashes**, **${relSnap.node.loadedOk}/${relSnap.node.loadableTotal} (100%)** clean ESM loads, **${relSnap.node.mainPass}/${relSnap.node.mainTotal}** \`main\` Assert suites, **${relSnap.node.failsPass}/${relSnap.node.failsTotal}** \`@fails\` recursive-init traps, and **${relSnap.node.valMatched}/${relSnap.node.valChecked} (100%)** exported-value parity on both Node (V8) & Bun (JSC).`
    );
  } else {
    const mismatchCount = relSnap.node.mismatches.length + relSnap.bun.mismatches.length;
    lines.push(
      `**${s.commonCompiledSnapshots}/${s.totalSnapshots} (${pctCompiled}%)** snapshots compile cleanly with **0 Core IR \`--verify-ir\` errors**, **0 optimizer crashes**, **${relSnap.node.loadedOk}/${relSnap.node.loadableTotal}** Node loads, **${relSnap.node.mainPass}/${relSnap.node.mainTotal}** \`main\` Assert suites, **${relSnap.node.failsPass}/${relSnap.node.failsTotal}** \`@fails\` traps, and **${relSnap.node.valMatched}/${relSnap.node.valChecked}** Node / **${relSnap.bun.valMatched}/${relSnap.bun.valChecked}** Bun exported-value parity in \`bpurs --release\` (${mismatchCount} total release mismatch(es)).`
    );
  }
  lines.push("");
  lines.push(
    `| Mode | Compiled | \`--verify-ir\` | Node Load | Node \`main\` / \`@fails\` | Node Value Parity | Bun Value Parity | Raw JS (${s.commonCompiledSnapshots} snaps) | Minified Bundle (\`bun build\`) | vs \`purs\` Min | vs \`backend-es\` Min |`
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const key of ["purs", "bes_default", "bes_int", "bpurs_dev", "bpurs_release", "bpurs_fl_int", "bpurs_tier2"]) {
    const m = s.modes[key];
    const ver = m.verifyIrPassed === null ? "—" : `${m.verifyIrPassed}/${m.compiled}`;
    lines.push(
      `| ${m.label} | ${m.compiled}/${m.totalSnapshots} | ${ver} | ${m.node.loadedOk}/${m.node.loadableTotal} | ${m.node.mainPass}/${m.node.mainTotal} · ${m.node.failsPass}/${m.node.failsTotal} | ${m.node.valMatched}/${m.node.valChecked} | ${m.bun.valMatched}/${m.bun.valChecked} | ${fmtBytes(m.snapshotJsRawBytes)} | ${fmtBytes(m.minifiedBundleBytes)} | ${pctDelta(m.minifiedBundleBytes, pursSnap.minifiedBundleBytes)} | ${pctDelta(m.minifiedBundleBytes, besSnap.minifiedBundleBytes)} |`
    );
  }
  lines.push("");

  if (s.frontendBlockedSnapshots.length > 0) {
    lines.push(`### Frontend-Blocked Snapshots (${s.frontendBlockedSnapshots.length}/${s.totalSnapshots}, outside \`bpurs_core\`/\`bpurs_opt\`/\`bpurs_driver\`)`);
    lines.push("");
    lines.push("| Snapshot | Error Code | Upstream Frontend Cause |");
    lines.push("| --- | --- | --- |");
    for (const f of s.frontendBlockedSnapshots) {
      lines.push(`| \`${f.snapshot}\` | \`${f.errorCode}\` | ${f.detail.replace(/\|/g, "\\|")} |`);
    }
    lines.push("");
  }

  lines.push("### Hot loops from the snapshots (median ns per call, three isolated processes per build)");
  lines.push("");
  lines.push("| Benchmark | Engine | `purs` | `backend-es` | `bpurs --release` | `--tier2` | release vs `backend-es` |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const [runtime, engine] of [["node", "Node (V8)"], ["bun", "Bun (JSC)"]]) {
    for (const [name, ns] of Object.entries(s.micro[runtime])) {
      lines.push(`| ${name} | ${engine} | ${ns.purs} | ${ns.bes_default} | ${ns.bpurs_release} | ${ns.bpurs_tier2} | ${(ns.bpurs_release / ns.bes_default).toFixed(2)}x |`);
    }
  }
  lines.push("");

  lines.push("## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (362-Module Corpus)");
  lines.push("");
  lines.push(
    `Benchmark harnesses (\`RealAppBench.purs\` and \`OptimizerLoops.purs\`) compiled alongside the full 360-module PureScript \`0.15.17\` corpus (${a.moduleCount} total modules), exercising **5 real-app multi-module workloads** (\`BenchTarget\`, \`Argonaut JSON\`, \`Parsing\`, \`OrderedCollections\`, \`Arrays\`) for **${a.iterations} iterations × ${a.runs} runs** (median reported). Every mode verified **100% byte-identical** \`Main.main()\` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).`
  );
  lines.push("");

  lines.push("### 2.1 Overall Throughput, Compile Time & Bundle Size");
  lines.push("");
  lines.push(
    "| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 362 Raw JS |"
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const key of ["purs", "bes_default", "bes_int", "bpurs_dev", "bpurs_release", "bpurs_fl_int", "bpurs_tier2"]) {
    const m = a.modes[key];
    const nSpd = `${(pursApp.nodeMedianMs.Combined / m.nodeMedianMs.Combined).toFixed(2)}x`;
    const bSpd = `${(pursApp.bunMedianMs.Combined / m.bunMedianMs.Combined).toFixed(2)}x`;
    lines.push(
      `| ${m.label} | ${m.compileMs.toFixed(0)} ms | ${m.nodeMedianMs.Combined.toFixed(2)} ms | ${nSpd} | ${m.bunMedianMs.Combined.toFixed(2)} ms | ${bSpd} | ${fmtBytes(m.realAppBundleMinBytes)} (${fmtBytes(m.realAppBundleGzipBytes)}) | ${pctDelta(m.realAppBundleMinBytes, pursApp.realAppBundleMinBytes)} | ${fmtBytes(m.mainBundleMinBytes)} (${fmtBytes(m.mainBundleGzipBytes)}) | ${fmtBytes(m.allModulesRawBytes)} |`
    );
  }
  lines.push("");

  lines.push("### 2.2 Transformer and array loops (median ns per call)", "");
  lines.push("Each engine, build and workload runs in isolation. Transformer loops use 297–300 steps, equality uses 1000 elements and builders use 512.", "");
  for (const [engine, rows] of Object.entries(a.loops)) {
    lines.push("| " + engine + " | " + Object.keys(a.modes).join(" | ") + " |");
    lines.push("| --- |" + " ---: |".repeat(Object.keys(a.modes).length));
    for (const [name, times] of Object.entries(rows)) lines.push("| " + name + " | " + Object.values(times).join(" | ") + " |");
    lines.push("");
  }

  function runtimeTable(nodeKey, bunKey) {
    const workloads = ["BenchTarget", "Argonaut", "Parsing", "OrderedCollections", "Arrays"];
    lines.push("| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |");
    lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const m of Object.values(a.modes)) {
      for (const [engine, values] of [["Node (V8)", m[nodeKey]], ["Bun (JSC)", m[bunKey]]]) {
        const cells = workloads.map((wk) => values[wk].toFixed(2)).join(" | ");
        lines.push(`| ${m.label} | ${engine} | ${cells} | **${values.Combined.toFixed(2)}** |`);
      }
    }
    lines.push("");
  }

  lines.push("### 2.3 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)");
  lines.push("");
  runtimeTable("nodeMedianMs", "bunMedianMs");

  lines.push("### 2.4 Warm steady-state median (µs/iter)");
  lines.push("");
  lines.push(`Each workload runs in isolation. The ${a.runs} batches rotate across ${Math.min(a.runs, 3)} processes per build. Each process runs ${a.warmupIterations} untimed iterations before steady-state batches of ${a.steadyIterations} iterations. Each batch uses the same input sequence and must match the stock checksum.`);
  lines.push("");
  runtimeTable("nodeSteadyMedianUs", "bunSteadyMedianUs");

  lines.push("### 2.5 Comparison (`bpurs --release` vs `purs-backend-es 1.4.3`)");
  lines.push("");
  const br = a.modes.bpurs_release;
  const bfl = a.modes.bpurs_fl_int;
  const bt2 = a.modes.bpurs_tier2;
  lines.push(
    `- **Compile speed**: \`bpurs --release --verify-ir\` compiles and cross-module-optimizes all ${a.moduleCount} modules in **${br.compileMs.toFixed(0)} ms** vs **${besApp.compileMs.toFixed(0)} ms** for \`purs + purs-backend-es\` (**${(besApp.compileMs / br.compileMs).toFixed(1)}x faster** end-to-end).`
  );
  lines.push(
    `- **V8 (Node) runtime**: \`bpurs --release\` = ${br.nodeMedianMs.Combined.toFixed(2)} ms (${(pursApp.nodeMedianMs.Combined / br.nodeMedianMs.Combined).toFixed(2)}x vs \`purs\`), \`--fast-and-loose --abi=tagged-int\` = ${bfl.nodeMedianMs.Combined.toFixed(2)} ms (${(pursApp.nodeMedianMs.Combined / bfl.nodeMedianMs.Combined).toFixed(2)}x), \`--tier2\` = ${bt2.nodeMedianMs.Combined.toFixed(2)} ms (${(pursApp.nodeMedianMs.Combined / bt2.nodeMedianMs.Combined).toFixed(2)}x), vs \`purs-backend-es\` = ${besApp.nodeMedianMs.Combined.toFixed(2)} ms (${(pursApp.nodeMedianMs.Combined / besApp.nodeMedianMs.Combined).toFixed(2)}x).`
  );
  lines.push(
    `- **JSC (Bun) runtime**: \`bpurs --release\` = ${br.bunMedianMs.Combined.toFixed(2)} ms (${(pursApp.bunMedianMs.Combined / br.bunMedianMs.Combined).toFixed(2)}x vs \`purs\`), \`--fast-and-loose --abi=tagged-int\` = ${bfl.bunMedianMs.Combined.toFixed(2)} ms (${(pursApp.bunMedianMs.Combined / bfl.bunMedianMs.Combined).toFixed(2)}x), \`--tier2\` = ${bt2.bunMedianMs.Combined.toFixed(2)} ms (${(pursApp.bunMedianMs.Combined / bt2.bunMedianMs.Combined).toFixed(2)}x), vs \`purs-backend-es\` = ${besApp.bunMedianMs.Combined.toFixed(2)} ms (${(pursApp.bunMedianMs.Combined / besApp.bunMedianMs.Combined).toFixed(2)}x).`
  );
  lines.push(
    `- **Bundle size**: \`RealAppBench\` minified bundle is ${fmtBytes(br.realAppBundleMinBytes)} (\`bpurs --release\`, ${pctDelta(br.realAppBundleMinBytes, pursApp.realAppBundleMinBytes)} vs \`purs\`), ${fmtBytes(bfl.realAppBundleMinBytes)} (\`--abi=tagged-int\`), ${fmtBytes(bt2.realAppBundleMinBytes)} (\`--tier2\`), vs ${fmtBytes(besApp.realAppBundleMinBytes)} (\`purs-backend-es\`, ${pctDelta(besApp.realAppBundleMinBytes, pursApp.realAppBundleMinBytes)} vs \`purs\`).`
  );
  lines.push("");

  return lines.join("\n");
}

function main() {
  ensureSnapshotExtraDeps();
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs_bes_parity_"));
  try {
    const snapshots = runSnapshotParity(tmpRoot);
    const realApp = runRealAppBenchmarks(tmpRoot);

    const data = {
      schemaVersion: 1,
      timestamp: new Date().toISOString(),
      host: {
        platform: os.platform(),
        arch: os.arch(),
        cpu: os.cpus()[0]?.model || "unknown",
        cores: os.cpus().length,
      },
      tools: {
        bpursPath: path.basename(COMPILER),
        bpursSizeBytes: fs.statSync(COMPILER).size,
        purs: toolVersion("purs"),
        pursBackendEs: toolVersion("node", [BES_CLI, "--version"]),
        backendOptimizerCommit: manifest.pursBackendEs.gitCommit,
        node: toolVersion("node"),
        bun: toolVersion("bun"),
      },
      snapshots,
      realApp,
    };

    if (OPTS.writeReports) {
      let jsonPath = path.join(__dirname, "backend_es_parity.json");
      let mdPath = path.join(__dirname, "BACKEND_ES_PARITY.md");
      if (OPTS.out) {
        const resolvedOut = path.resolve(OPTS.out);
        const isDir =
          OPTS.out.endsWith("/") ||
          OPTS.out.endsWith(path.sep) ||
          (fs.existsSync(resolvedOut) && fs.statSync(resolvedOut).isDirectory());
        if (isDir) {
          fs.mkdirSync(resolvedOut, { recursive: true });
          jsonPath = path.join(resolvedOut, "backend_es_parity.json");
          mdPath = OPTS.mdOut ? path.resolve(OPTS.mdOut) : path.join(resolvedOut, "BACKEND_ES_PARITY.md");
        } else {
          fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
          jsonPath = resolvedOut;
          mdPath = OPTS.mdOut ? path.resolve(OPTS.mdOut) : null;
        }
      } else if (OPTS.mdOut) {
        mdPath = path.resolve(OPTS.mdOut);
      }

      fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2) + "\n", "utf8");
      const written = [jsonPath];
      if (mdPath) {
        fs.mkdirSync(path.dirname(mdPath), { recursive: true });
        fs.writeFileSync(mdPath, buildMarkdownReport(data), "utf8");
        written.push(mdPath);
      }
      const disp = written.map((p) => {
        const rel = path.relative(REPO_ROOT, p);
        return rel && !rel.startsWith("..") ? rel : p;
      });
      console.log(`\n==> Wrote ${disp.join(" and ")}`);
    }

    // Verify ZERO new optimizer regressions vs bpurs --dev across all 3 release modes!
    const devSnap = snapshots.modes.bpurs_dev;
    const devFailSet = new Set(devSnap.node.mismatches.map((m) => `${m.name}:${m.kind}`));
    for (const key of ["bpurs_release", "bpurs_fl_int", "bpurs_tier2"]) {
      const m = snapshots.modes[key];
      const newNodeFails = m.node.mismatches.filter((x) => !devFailSet.has(`${x.name}:${x.kind}`));
      const newBunFails = m.bun.mismatches.filter((x) => !devFailSet.has(`${x.name}:${x.kind}`));
      if (newNodeFails.length > 0 || newBunFails.length > 0) {
        console.error(`ERROR: Optimizer regression(s) in ${key} vs bpurs --dev:`, { newNodeFails, newBunFails });
        process.exit(1);
      }
    }
    const releaseBytes = snapshots.modes.bpurs_release.snapshotJsRawBytes;
    if (releaseBytes > MAX_RELEASE_SNAPSHOT_BYTES) {
      console.error(`ERROR: release snapshots emit ${releaseBytes} bytes of JS, over the limit of ${MAX_RELEASE_SNAPSHOT_BYTES}`);
      process.exit(1);
    }
    const bundleBytes = snapshots.modes.bpurs_release.minifiedBundleBytes;
    if (bundleBytes > MAX_RELEASE_BUNDLE_BYTES) {
      console.error(`ERROR: minified release bundle is ${bundleBytes} bytes, over the limit of ${MAX_RELEASE_BUNDLE_BYTES}`);
      process.exit(1);
    }
  } finally {
    if (!OPTS.keepTmp) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }
}

main();
