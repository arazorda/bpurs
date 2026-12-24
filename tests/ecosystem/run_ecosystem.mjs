#!/usr/bin/env node
/**
 * Real-World Spago 1.0.6 Ecosystem Harness for `bpurs` vs Stock `purs 0.15.17`.
 * Compatible with BOTH Node.js and Bun.
 *
 * Targets (pinned in tests/ecosystem/manifest.json):
 *   1. codec-suite    (codec, codec-argonaut, profunctor, bifunctors, argonaut-core, quickcheck)
 *   2. halogen-suite  (halogen, halogen-vdom, halogen-subscriptions, halogen-css, css, web-*, aff, free, fork, dom-indexed)
 *   3. core-tests     (prelude, arrays, strings, lists, ordered-collections, parsing, argonaut, aff + `spago test`)
 *   4. spago-self     (pinned purescript/spago 1.0.6 full workspace — ALL of Spago's own PureScript modules!)
 *
 * Modes tested per target:
 *   - stock-purs       : stock `purs 0.15.17 compile --codegen corefn,docs,js,sourcemaps`
 *   - stock-spago      : stock `spago build` (plus `spago test` for core-tests)
 *   - bpurs-dev        : `bpurs compile --dev --codegen corefn,docs,js,sourcemaps`
 *   - bpurs-release    : `bpurs compile --release --verify-ir --codegen corefn,docs,js,sourcemaps`
 *   - bpurs-tier2      : `bpurs compile --release --tier2 --verify-ir --codegen corefn,docs,js,sourcemaps`
 *   - bpurs-spago      : real `PATH="<bpurs-shim>:$PATH" spago build` (plus `spago test` for core-tests)
 *
 * Measures exact module counts, source LOC, clean build wall time (ms), user/sys CPU (s),
 * peak RSS (`/usr/bin/time -l`), error/warning counts, grouped diagnostic breakdowns,
 * and byte-for-byte Node + Bun runtime execution parity vs stock `purs 0.15.17`.
 *
 * Usage:
 *   node tests/ecosystem/run_ecosystem.mjs [--bpurs /tmp/bpurs-eco] [--stock-purs /opt/homebrew/bin/purs]
 *                                          [--targets codec-suite,halogen-suite,core-tests,spago-self]
 *                                          [--out tests/ecosystem/results.json]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(__dirname, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

function parseArgs(argv) {
  const opts = {
    bpurs: "/tmp/bpurs-eco",
    stockPurs: "/opt/homebrew/bin/purs",
    spago: "/opt/homebrew/bin/spago",
    nodeBin: process.env.NODE_BIN || "/Users/givigelashvili/.nvm/versions/node/v26.15.1/bin/node",
    bunBin: process.env.BUN_BIN || "/Users/givigelashvili/.bun/bin/bun",
    targets: Object.keys(manifest.targets),
    outFile: path.join(__dirname, "results.json"),
    keepOutputs: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--bpurs") opts.bpurs = path.resolve(argv[++i]);
    else if (a === "--stock-purs") opts.stockPurs = path.resolve(argv[++i]);
    else if (a === "--spago") opts.spago = path.resolve(argv[++i]);
    else if (a === "--node") opts.nodeBin = argv[++i];
    else if (a === "--bun") opts.bunBin = argv[++i];
    else if (a === "--targets") opts.targets = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--out") opts.outFile = path.resolve(argv[++i]);
    else if (a === "--keep-outputs") opts.keepOutputs = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node tests/ecosystem/run_ecosystem.mjs [--bpurs PATH] [--stock-purs PATH] [--targets a,b] [--out PATH]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${a}`);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

function round(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function bytesToMiB(b) {
  return b === null || b === undefined ? null : round(b / (1024 * 1024), 2);
}

function parseMacTimeL(stderr) {
  const realMatch = stderr.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  const rssMatch = stderr.match(/(\d+)\s+maximum resident set size/);
  const fpMatch = stderr.match(/(\d+)\s+peak memory footprint/);
  return {
    timeRealSec: realMatch ? parseFloat(realMatch[1]) : null,
    userCpuSec: realMatch ? parseFloat(realMatch[2]) : null,
    sysCpuSec: realMatch ? parseFloat(realMatch[3]) : null,
    peakRssBytes: rssMatch ? parseInt(rssMatch[1], 10) : null,
    peakRssMiB: rssMatch ? bytesToMiB(parseInt(rssMatch[1], 10)) : null,
    peakFootprintBytes: fpMatch ? parseInt(fpMatch[1], 10) : null,
    peakFootprintMiB: fpMatch ? bytesToMiB(parseInt(fpMatch[1], 10)) : null,
  };
}

function timedExec(cmd, args, { cwd, env, timeoutMs = 180_000 } = {}) {
  const startNs = process.hrtime.bigint();
  const res = spawnSync("/usr/bin/time", ["-l", cmd, ...args], {
    cwd,
    env: env || process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
  });
  const wallMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  const stderr = res.stderr || "";
  const stdout = res.stdout || "";
  const metrics = parseMacTimeL(stderr);
  return {
    status: res.status,
    signal: res.signal || null,
    timedOut: res.error?.code === "ETIMEDOUT",
    wallMs: round(wallMs, 2),
    ...metrics,
    stdout,
    stderr,
  };
}

function stripTimeL(stderr) {
  // `/usr/bin/time -l` appends stats lines at the end of stderr.
  const idx = stderr.search(/\n?\s*[\d.]+\s+real\s+[\d.]+\s+user\s+[\d.]+\s+sys/);
  return idx >= 0 ? stderr.slice(0, idx).trim() : stderr.trim();
}

function parseJsonErrors(stdout, stderr) {
  // PureScript / bpurs `--json-errors` emits JSON to stdout (or stderr on fatal/graph).
  const tryParse = (text) => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    // Try whole text first, then last JSON line.
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (Array.isArray(parsed.errors) || Array.isArray(parsed.warnings))) {
        return parsed;
      }
    } catch {}
    const lines = trimmed.split("\n").reverse();
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("{") && t.endsWith("}")) {
        try {
          const parsed = JSON.parse(t);
          if (parsed && (Array.isArray(parsed.errors) || Array.isArray(parsed.warnings))) {
            return parsed;
          }
        } catch {}
      }
    }
    return null;
  };
  return tryParse(stdout) || tryParse(stripTimeL(stderr));
}

function summarizeDiagnostics(parsedJson, rawStdout, rawStderr) {
  if (parsedJson) {
    const errors = Array.isArray(parsedJson.errors) ? parsedJson.errors : [];
    const warnings = Array.isArray(parsedJson.warnings) ? parsedJson.warnings : [];
    const byCode = {};
    const affectedModules = new Set();
    const samples = [];
    for (const err of errors) {
      const code = err.errorCode || "UnknownError";
      byCode[code] = (byCode[code] || 0) + 1;
      if (err.moduleName) affectedModules.add(err.moduleName);
      else if (err.filename) affectedModules.add(err.filename);
      if (samples.length < 30) {
        samples.push({
          errorCode: code,
          moduleName: err.moduleName || null,
          filename: err.filename || null,
          position: err.position || null,
          message: (err.message || "").split("\n").slice(0, 6).join("\n"),
        });
      }
    }
    // Group samples by errorCode (up to 5 per code for triage).
    const groupedSamples = {};
    for (const err of errors) {
      const code = err.errorCode || "UnknownError";
      if (!groupedSamples[code]) groupedSamples[code] = [];
      if (groupedSamples[code].length < 8) {
        groupedSamples[code].push({
          moduleName: err.moduleName || null,
          filename: err.filename || null,
          position: err.position || null,
          message: (err.message || "").trim().slice(0, 400),
        });
      }
    }
    return {
      jsonParsed: true,
      errorCount: errors.length,
      warningCount: warnings.length,
      errorsByCode: byCode,
      affectedModuleCount: affectedModules.size,
      affectedModules: [...affectedModules].sort().slice(0, 50),
      groupedSamples,
    };
  }
  const cleanErr = stripTimeL(rawStderr);
  const combined = `${rawStdout}\n${cleanErr}`.trim();
  return {
    jsonParsed: false,
    errorCount: null,
    warningCount: null,
    errorsByCode: {},
    affectedModuleCount: null,
    affectedModules: [],
    groupedSamples: {},
    rawTail: combined.split("\n").slice(-40).join("\n"),
  };
}

function collectFilesFromGlob(baseDir, globPattern) {
  // Handle simple `<dir>/**/*.purs` and literal file paths emitted by `spago sources`.
  if (!globPattern.includes("*")) {
    const full = path.resolve(baseDir, globPattern);
    return fs.existsSync(full) ? [full] : [];
  }
  const suffix = ".purs";
  const prefix = globPattern.split("**")[0].replace(/\/$/, "");
  const root = path.resolve(baseDir, prefix);
  if (!fs.existsSync(root)) return [];
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(suffix)) out.push(full);
    }
  };
  walk(root);
  return out;
}

function getSpagoGlobs(suiteDir, targetCfg) {
  const args = ["sources"];
  if (targetCfg.spagoPackageFlag) {
    args.push("-p", targetCfg.spagoPackageFlag);
  }
  const res = spawnSync(opts.spago, args, { cwd: suiteDir, encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`spago sources failed in ${suiteDir}: ${res.stderr}`);
  }
  const globs = res.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.endsWith(".purs"));
  const buildInfo = path.join(suiteDir, ".spago", "BuildInfo.purs");
  if (fs.existsSync(buildInfo) && !globs.includes(".spago/BuildInfo.purs")) {
    globs.push(".spago/BuildInfo.purs");
  }
  const fileSet = new Set();
  for (const g of globs) {
    for (const f of collectFilesFromGlob(suiteDir, g)) {
      fileSet.add(f);
    }
  }
  const files = [...fileSet].sort();
  let totalLines = 0;
  let totalBytes = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f);
    totalBytes += buf.length;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] === 10) totalLines++;
    }
  }
  return { globs, files, moduleCount: files.length, totalLines, totalBytes };
}

function runCompiledModule(runtimeBin, outputDir, entryModule) {
  const entryJs = path.join(outputDir, entryModule, "index.js");
  if (!fs.existsSync(entryJs)) {
    return {
      ok: false,
      status: -1,
      wallMs: 0,
      stdout: "",
      stderr: `Missing compiled entrypoint: ${entryJs}`,
    };
  }
  const url = pathToFileURL(entryJs).href;
  const code = `import { main } from ${JSON.stringify(url)}; main();`;
  const startNs = process.hrtime.bigint();
  const res = spawnSync(runtimeBin, ["--input-type=module", "-e", code], {
    cwd: outputDir,
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const wallMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  return {
    ok: res.status === 0,
    status: res.status,
    signal: res.signal || null,
    wallMs: round(wallMs, 2),
    stdout: res.stdout || "",
    stderr: res.stderr || "",
  };
}

function runCompiledModuleBun(bunBin, outputDir, entryModule) {
  const entryJs = path.join(outputDir, entryModule, "index.js");
  if (!fs.existsSync(entryJs)) {
    return {
      ok: false,
      status: -1,
      wallMs: 0,
      stdout: "",
      stderr: `Missing compiled entrypoint: ${entryJs}`,
    };
  }
  const url = pathToFileURL(entryJs).href;
  const code = `import { main } from ${JSON.stringify(url)}; main();`;
  const startNs = process.hrtime.bigint();
  const res = spawnSync(bunBin, ["-e", code], {
    cwd: outputDir,
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const wallMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  return {
    ok: res.status === 0,
    status: res.status,
    signal: res.signal || null,
    wallMs: round(wallMs, 2),
    stdout: res.stdout || "",
    stderr: res.stderr || "",
  };
}

function getToolVersion(bin, args = ["--version"]) {
  const res = spawnSync(bin, args, { encoding: "utf8" });
  return (res.stdout || res.stderr || "").trim().split("\n")[0];
}

function makeCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function main() {
  if (!fs.existsSync(opts.bpurs)) {
    console.error(`ERROR: bpurs binary not found at ${opts.bpurs}`);
    process.exit(1);
  }
  if (!fs.existsSync(opts.stockPurs)) {
    console.error(`ERROR: stock purs binary not found at ${opts.stockPurs}`);
    process.exit(1);
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-eco-run-"));
  const bpursShimDir = path.join(tmpRoot, "bpurs-bin");
  fs.mkdirSync(bpursShimDir, { recursive: true });
  fs.symlinkSync(opts.bpurs, path.join(bpursShimDir, "purs"));

  const bpursEnv = {
    ...process.env,
    PATH: `${bpursShimDir}:${process.env.PATH || ""}`,
  };
  const stockEnv = {
    ...process.env,
    PATH: `${path.dirname(opts.stockPurs)}:${process.env.PATH || ""}`,
  };

  const results = {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    runtimeHarness: typeof Bun !== "undefined" ? `bun ${Bun.version}` : `node ${process.version}`,
    host: {
      platform: os.platform(),
      arch: os.arch(),
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model || "unknown",
    },
    tools: {
      bpursPath: opts.bpurs,
      bpursVersion: getToolVersion(opts.bpurs),
      bpursSizeBytes: fs.statSync(opts.bpurs).size,
      stockPursPath: opts.stockPurs,
      stockPursVersion: getToolVersion(opts.stockPurs),
      stockPursSizeBytes: fs.statSync(opts.stockPurs).size,
      spagoVersion: getToolVersion(opts.spago),
      nodeVersion: getToolVersion(opts.nodeBin),
      bunVersion: getToolVersion(opts.bunBin),
    },
    targets: {},
  };

  console.log(`==> Running bpurs ecosystem suite (${results.runtimeHarness})`);
  console.log(`    bpurs:      ${opts.bpurs} (${results.tools.bpursVersion}, ${bytesToMiB(results.tools.bpursSizeBytes)} MiB)`);
  console.log(`    stock purs: ${opts.stockPurs} (${results.tools.stockPursVersion}, ${bytesToMiB(results.tools.stockPursSizeBytes)} MiB)`);
  console.log(`    spago:      ${results.tools.spagoVersion}`);
  console.log(`    runtimes:   node ${results.tools.nodeVersion}, bun ${results.tools.bunVersion}`);

  for (const targetName of opts.targets) {
    const cfg = manifest.targets[targetName];
    if (!cfg) throw new Error(`Unknown target: ${targetName}`);
    const suiteDir = path.join(__dirname, cfg.dir);
    if (!fs.existsSync(path.join(suiteDir, ".spago", "p"))) {
      throw new Error(`Dependencies not fetched for ${targetName}. Run tests/ecosystem/setup.sh first.`);
    }

    console.log(`\n==================== [${targetName}] ====================`);
    const targetOutRoot = path.join(tmpRoot, targetName);
    fs.mkdirSync(targetOutRoot, { recursive: true });

    // Run stock `spago build` first so `.spago/BuildInfo.purs` is definitely generated.
    const stockSpagoOut = path.join(targetOutRoot, "stock-spago");
    makeCleanDir(stockSpagoOut);
    const spagoBuildArgs = ["build", "--output", stockSpagoOut];
    console.log(`  [1/6] stock-spago: spago ${spagoBuildArgs.join(" ")}`);
    const stockSpagoRes = timedExec(opts.spago, spagoBuildArgs, { cwd: suiteDir, env: stockEnv });

    // Now collect exact source globs (including generated `.spago/BuildInfo.purs`).
    const srcInfo = getSpagoGlobs(suiteDir, cfg);
    console.log(`        modules=${srcInfo.moduleCount}, lines=${srcInfo.totalLines}, bytes=${srcInfo.totalBytes}`);

    const codegenArgs = ["--codegen", "corefn,docs,js,sourcemaps", "--json-errors"];

    // 2. Direct stock `purs compile`
    const stockPursOut = path.join(targetOutRoot, "stock-purs");
    makeCleanDir(stockPursOut);
    console.log(`  [2/6] stock-purs:  purs compile --codegen corefn,docs,js,sourcemaps (${srcInfo.moduleCount} mods)`);
    const stockPursRes = timedExec(
      opts.stockPurs,
      ["compile", ...codegenArgs, "-o", stockPursOut, ...srcInfo.globs],
      { cwd: suiteDir, env: stockEnv }
    );
    const stockPursDiag = summarizeDiagnostics(
      parseJsonErrors(stockPursRes.stdout, stockPursRes.stderr),
      stockPursRes.stdout,
      stockPursRes.stderr
    );

    // 3. Direct `bpurs --dev`
    const bpursDevOut = path.join(targetOutRoot, "bpurs-dev");
    makeCleanDir(bpursDevOut);
    console.log(`  [3/6] bpurs-dev:   bpurs compile --dev --codegen corefn,docs,js,sourcemaps`);
    const bpursDevRes = timedExec(
      opts.bpurs,
      ["compile", "--dev", ...codegenArgs, "-o", bpursDevOut, ...srcInfo.globs],
      { cwd: suiteDir }
    );
    const bpursDevDiag = summarizeDiagnostics(
      parseJsonErrors(bpursDevRes.stdout, bpursDevRes.stderr),
      bpursDevRes.stdout,
      bpursDevRes.stderr
    );

    // 4. Direct `bpurs --release --verify-ir`
    const bpursRelOut = path.join(targetOutRoot, "bpurs-release");
    makeCleanDir(bpursRelOut);
    console.log(`  [4/6] bpurs-rel:   bpurs compile --release --verify-ir --codegen corefn,docs,js,sourcemaps`);
    const bpursRelRes = timedExec(
      opts.bpurs,
      ["compile", "--release", "--verify-ir", ...codegenArgs, "-o", bpursRelOut, ...srcInfo.globs],
      { cwd: suiteDir }
    );
    const bpursRelDiag = summarizeDiagnostics(
      parseJsonErrors(bpursRelRes.stdout, bpursRelRes.stderr),
      bpursRelRes.stdout,
      bpursRelRes.stderr
    );

    // 5. Direct `bpurs --release --tier2 --verify-ir`
    const bpursTier2Out = path.join(targetOutRoot, "bpurs-tier2");
    makeCleanDir(bpursTier2Out);
    console.log(`  [5/6] bpurs-tier2: bpurs compile --release --tier2 --verify-ir --codegen corefn,docs,js,sourcemaps`);
    const bpursTier2Res = timedExec(
      opts.bpurs,
      ["compile", "--release", "--tier2", "--verify-ir", ...codegenArgs, "-o", bpursTier2Out, ...srcInfo.globs],
      { cwd: suiteDir }
    );
    const bpursTier2Diag = summarizeDiagnostics(
      parseJsonErrors(bpursTier2Res.stdout, bpursTier2Res.stderr),
      bpursTier2Res.stdout,
      bpursTier2Res.stderr
    );

    // 6. Real `PATH="<bpurs-bin>:$PATH" spago build`
    const bpursSpagoOut = path.join(targetOutRoot, "bpurs-spago");
    makeCleanDir(bpursSpagoOut);
    console.log(`  [6/6] bpurs-spago: PATH=<bpurs>:$PATH spago build --output ...`);
    const bpursSpagoRes = timedExec(opts.spago, ["build", "--output", bpursSpagoOut], {
      cwd: suiteDir,
      env: bpursEnv,
    });

    // Optional real `spago test` for core-tests
    let spagoTestStock = null;
    let spagoTestBpurs = null;
    if (cfg.spagoCommand === "test") {
      console.log(`  [+]   stock spago test vs bpurs spago test`);
      spagoTestStock = timedExec(opts.spago, ["test", "--output", stockSpagoOut], {
        cwd: suiteDir,
        env: stockEnv,
      });
      spagoTestBpurs = timedExec(opts.spago, ["test", "--output", bpursSpagoOut], {
        cwd: suiteDir,
        env: bpursEnv,
      });
    }

    // Runtime execution & Node/Bun parity for runnable targets
    const runtime = {};
    if (cfg.runnable && cfg.entryModule) {
      const stockNode = runCompiledModule(opts.nodeBin, stockPursOut, cfg.entryModule);
      const stockBun = runCompiledModuleBun(opts.bunBin, stockPursOut, cfg.entryModule);
      runtime.stock = {
        node: { ok: stockNode.ok, status: stockNode.status, wallMs: stockNode.wallMs, stdout: stockNode.stdout, stderr: stockNode.stderr.slice(0, 500) },
        bun: { ok: stockBun.ok, status: stockBun.status, wallMs: stockBun.wallMs, stdout: stockBun.stdout, stderr: stockBun.stderr.slice(0, 500) },
        nodeBunMatch: stockNode.ok && stockBun.ok && stockNode.stdout === stockBun.stdout,
      };

      const modesToRun = [
        ["bpurs-dev", bpursDevRes.status === 0, bpursDevOut],
        ["bpurs-release", bpursRelRes.status === 0, bpursRelOut],
        ["bpurs-tier2", bpursTier2Res.status === 0, bpursTier2Out],
        ["bpurs-spago", bpursSpagoRes.status === 0, bpursSpagoOut],
      ];
      for (const [label, builtOk, outDir] of modesToRun) {
        if (!builtOk) {
          runtime[label] = { skipped: true, reason: "build_failed" };
          continue;
        }
        const n = runCompiledModule(opts.nodeBin, outDir, cfg.entryModule);
        const b = runCompiledModuleBun(opts.bunBin, outDir, cfg.entryModule);
        runtime[label] = {
          node: {
            ok: n.ok,
            status: n.status,
            wallMs: n.wallMs,
            matchesStock: n.ok && stockNode.ok && n.stdout === stockNode.stdout,
            stdoutTail: n.stdout.split("\n").slice(-5).join("\n"),
            stderr: n.stderr.slice(0, 500),
          },
          bun: {
            ok: b.ok,
            status: b.status,
            wallMs: b.wallMs,
            matchesStock: b.ok && stockBun.ok && b.stdout === stockBun.stdout,
            stdoutTail: b.stdout.split("\n").slice(-5).join("\n"),
            stderr: b.stderr.slice(0, 500),
          },
        };
      }
    }

    const packMode = (res, diag = null) => ({
      ok: res.status === 0,
      status: res.status,
      signal: res.signal,
      timedOut: res.timedOut,
      wallMs: res.wallMs,
      userCpuSec: res.userCpuSec,
      sysCpuSec: res.sysCpuSec,
      peakRssBytes: res.peakRssBytes,
      peakRssMiB: res.peakRssMiB,
      peakFootprintMiB: res.peakFootprintMiB,
      diagnostics: diag,
      ...(diag === null && res.status !== 0
        ? { rawTail: `${res.stdout}\n${stripTimeL(res.stderr)}`.trim().split("\n").slice(-40).join("\n") }
        : {}),
    });

    const modes = {
      "stock-purs": packMode(stockPursRes, stockPursDiag),
      "stock-spago": packMode(stockSpagoRes, null),
      "bpurs-dev": packMode(bpursDevRes, bpursDevDiag),
      "bpurs-release": packMode(bpursRelRes, bpursRelDiag),
      "bpurs-tier2": packMode(bpursTier2Res, bpursTier2Diag),
      "bpurs-spago": packMode(bpursSpagoRes, null),
    };

    const ratios = {
      devWallSpeedupVsStockPurs:
        modes["bpurs-dev"].ok && modes["stock-purs"].ok
          ? round(modes["stock-purs"].wallMs / modes["bpurs-dev"].wallMs, 2)
          : null,
      devRssRatioVsStockPurs:
        modes["bpurs-dev"].ok && modes["stock-purs"].ok && modes["bpurs-dev"].peakRssBytes
          ? round(modes["stock-purs"].peakRssBytes / modes["bpurs-dev"].peakRssBytes, 2)
          : null,
      releaseWallSpeedupVsStockPurs:
        modes["bpurs-release"].ok && modes["stock-purs"].ok
          ? round(modes["stock-purs"].wallMs / modes["bpurs-release"].wallMs, 2)
          : null,
      releaseRssRatioVsStockPurs:
        modes["bpurs-release"].ok && modes["stock-purs"].ok && modes["bpurs-release"].peakRssBytes
          ? round(modes["stock-purs"].peakRssBytes / modes["bpurs-release"].peakRssBytes, 2)
          : null,
      tier2WallSpeedupVsStockPurs:
        modes["bpurs-tier2"].ok && modes["stock-purs"].ok
          ? round(modes["stock-purs"].wallMs / modes["bpurs-tier2"].wallMs, 2)
          : null,
      tier2RssRatioVsStockPurs:
        modes["bpurs-tier2"].ok && modes["stock-purs"].ok && modes["bpurs-tier2"].peakRssBytes
          ? round(modes["stock-purs"].peakRssBytes / modes["bpurs-tier2"].peakRssBytes, 2)
          : null,
      spagoBuildWallSpeedupVsStockSpago:
        modes["bpurs-spago"].ok && modes["stock-spago"].ok
          ? round(modes["stock-spago"].wallMs / modes["bpurs-spago"].wallMs, 2)
          : null,
    };

    results.targets[targetName] = {
      packageName: cfg.packageName,
      entryModule: cfg.entryModule,
      runnable: cfg.runnable,
      moduleCount: srcInfo.moduleCount,
      totalLines: srcInfo.totalLines,
      totalBytes: srcInfo.totalBytes,
      modes,
      ratios,
      runtime: cfg.runnable ? runtime : null,
      spagoTest:
        cfg.spagoCommand === "test"
          ? {
              stock: {
                ok: spagoTestStock.status === 0,
                status: spagoTestStock.status,
                wallMs: spagoTestStock.wallMs,
                stdout: spagoTestStock.stdout,
              },
              bpurs: {
                ok: spagoTestBpurs.status === 0,
                status: spagoTestBpurs.status,
                wallMs: spagoTestBpurs.wallMs,
                stdout: spagoTestBpurs.stdout,
                stderrTail: stripTimeL(spagoTestBpurs.stderr).split("\n").slice(-20).join("\n"),
              },
              stdoutParity:
                spagoTestStock.status === 0 &&
                spagoTestBpurs.status === 0 &&
                spagoTestStock.stdout === spagoTestBpurs.stdout,
            }
          : null,
    };

    // Concise per-target summary print
    for (const [mName, m] of Object.entries(modes)) {
      const errStr = m.ok
        ? "PASS"
        : `FAIL(exit=${m.status}${m.signal ? ` sig=${m.signal}` : ""}, errs=${m.diagnostics?.errorCount ?? "?"})`;
      console.log(
        `    ${mName.padEnd(14)} ${errStr.padEnd(28)} wall=${String(m.wallMs).padStart(8)}ms  rss=${String(m.peakRssMiB).padStart(7)} MiB`
      );
    }
    if (cfg.runnable) {
      for (const label of ["bpurs-dev", "bpurs-release", "bpurs-tier2", "bpurs-spago"]) {
        const rt = runtime[label];
        if (!rt || rt.skipped) {
          console.log(`    runtime[${label}]: SKIPPED (${rt?.reason || "n/a"})`);
        } else {
          console.log(
            `    runtime[${label}]: node=${rt.node.matchesStock ? "PARITY_OK" : `DIFF/FAIL(${rt.node.status})`} (${rt.node.wallMs}ms) | bun=${rt.bun.matchesStock ? "PARITY_OK" : `DIFF/FAIL(${rt.bun.status})`} (${rt.bun.wallMs}ms)`
          );
        }
      }
    }
  }

  fs.writeFileSync(opts.outFile, JSON.stringify(results, null, 2) + "\n");
  console.log(`\n==> Wrote results to ${opts.outFile}`);

  if (!opts.keepOutputs) {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } else {
    console.log(`==> Kept temp outputs in ${tmpRoot}`);
  }
}

main();
