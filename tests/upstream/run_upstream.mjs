#!/usr/bin/env node
/**
 * Official Upstream PureScript 0.15.17 Test Suite Harness (passing / failing / warning).
 * Zero external dependencies — runnable on both Node.js and Bun.
 *
 * Usage:
 *   node tests/upstream/run_upstream.mjs [options]
 *   bun  tests/upstream/run_upstream.mjs [options]
 *
 * Options:
 *   --compiler <path>     Compiler binary (default: /opt/homebrew/bin/purs)
 *   --suite <name>        passing | failing | warning | all (default: all)
 *   --filter <substring>  Run only tests whose name or suite/name contains <substring>
 *   --limit <N>           Run at most N tests (after filtering)
 *   --mode <mode>         dev | release | tier2 (default: dev; bpurs-only flags)
 *   --jobs <N>            Parallel worker count (default: min(8, cpus))
 *   --json <outpath>      Write structured JSON report to <outpath>
 *   --timeout <ms>        Per-test compile timeout in ms (default: 30000)
 *   --run-timeout <ms>    Per-test Node execution timeout in ms (default: 15000)
 *   --no-span-check       Do not fail failing/warning tests on missing spans
 *   --verbose             Print every test result (including passes)
 *   --quiet               Print only final summary
 *   --help, -h            Show usage
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const vendorDir = path.join(__dirname, ".vendor");
const workDir = path.join(__dirname, ".work");
const pursRepoDir = path.join(vendorDir, "purescript-0.15.17");
const pursTestsDir = path.join(pursRepoDir, "tests", "purs");
const supportDir = path.join(vendorDir, "support");

function parseArgs(argv) {
  const defaultJobs = Math.max(1, Math.min(8, os.cpus().length || 4));
  const opts = {
    compiler: "/opt/homebrew/bin/purs",
    suite: "all",
    filter: null,
    limit: null,
    mode: "dev",
    jobs: defaultJobs,
    jsonOut: null,
    compileTimeoutMs: 30000,
    runTimeoutMs: 15000,
    checkSpans: true,
    verbose: false,
    quiet: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--compiler") opts.compiler = argv[++i];
    else if (a.startsWith("--compiler=")) opts.compiler = a.slice("--compiler=".length);
    else if (a === "--suite") opts.suite = argv[++i];
    else if (a.startsWith("--suite=")) opts.suite = a.slice("--suite=".length);
    else if (a === "--filter") opts.filter = argv[++i];
    else if (a.startsWith("--filter=")) opts.filter = a.slice("--filter=".length);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a.startsWith("--limit=")) opts.limit = Number(a.slice("--limit=".length));
    else if (a === "--mode") opts.mode = argv[++i];
    else if (a.startsWith("--mode=")) opts.mode = a.slice("--mode=".length);
    else if (a === "--jobs" || a === "-j") opts.jobs = Number(argv[++i]);
    else if (a.startsWith("--jobs=")) opts.jobs = Number(a.slice("--jobs=".length));
    else if (a === "--json") opts.jsonOut = argv[++i];
    else if (a.startsWith("--json=")) opts.jsonOut = a.slice("--json=".length);
    else if (a === "--timeout") opts.compileTimeoutMs = Number(argv[++i]);
    else if (a.startsWith("--timeout=")) opts.compileTimeoutMs = Number(a.slice("--timeout=".length));
    else if (a === "--run-timeout") opts.runTimeoutMs = Number(argv[++i]);
    else if (a.startsWith("--run-timeout=")) opts.runTimeoutMs = Number(a.slice("--run-timeout=".length));
    else if (a === "--no-span-check") opts.checkSpans = false;
    else if (a === "--verbose") opts.verbose = true;
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        [
          "Usage: node tests/upstream/run_upstream.mjs [options]",
          "  --compiler <path>     Compiler binary (default: /opt/homebrew/bin/purs)",
          "  --suite <name>        passing | failing | warning | all (default: all)",
          "  --filter <substring>  Substring filter on test name or suite/name",
          "  --limit <N>           Maximum number of tests to run",
          "  --mode <mode>         dev | release | tier2 (default: dev)",
          "  --jobs <N>            Parallel worker count (default: min(8, cpus))",
          "  --json <outpath>      Write structured JSON results to <outpath>",
          "  --timeout <ms>        Compile timeout per test (default: 30000)",
          "  --run-timeout <ms>    Node run timeout per passing test (default: 15000)",
          "  --no-span-check       Skip positioned span verification on diagnostics",
          "  --verbose             Print every passing and failing test",
          "  --quiet               Suppress per-test output",
        ].join("\n")
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }

  if (!["passing", "failing", "warning", "all"].includes(opts.suite)) {
    throw new Error(`Invalid --suite '${opts.suite}' (expected passing|failing|warning|all)`);
  }
  if (!["dev", "release", "tier2"].includes(opts.mode)) {
    throw new Error(`Invalid --mode '${opts.mode}' (expected dev|release|tier2)`);
  }
  if (!Number.isInteger(opts.jobs) || opts.jobs < 1) {
    throw new Error(`Invalid --jobs '${opts.jobs}' (expected integer >= 1)`);
  }
  if (opts.limit !== null && (!Number.isInteger(opts.limit) || opts.limit < 1)) {
    throw new Error(`Invalid --limit '${opts.limit}' (expected integer >= 1)`);
  }
  return opts;
}

function walkPursFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkPursFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".purs")) out.push(full);
  }
  return out.sort();
}

function extractModuleName(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  const m = content.match(/^\s*module\s+([A-Z][A-Za-z0-9_.]*)/m);
  return m ? m[1] : null;
}

function extractImportedModules(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  const imports = [];
  const re = /^\s*import\s+([A-Z][A-Za-z0-9_.]*)/gm;
  let m;
  while ((m = re.exec(content)) !== null) {
    imports.push(m[1]);
  }
  return imports;
}

function buildReverseImportGraph(supportFiles, supportModuleByFile) {
  const revDeps = new Map();
  for (const sf of supportFiles) {
    const mod = supportModuleByFile.get(sf);
    if (!mod) continue;
    for (const imp of extractImportedModules(sf)) {
      if (!revDeps.has(imp)) revDeps.set(imp, new Set());
      revDeps.get(imp).add(mod);
    }
  }
  return revDeps;
}

function collectTransitiveDependents(seedMods, revDeps) {
  const excluded = new Set(seedMods);
  const queue = Array.from(seedMods);
  while (queue.length > 0) {
    const cur = queue.shift();
    const deps = revDeps.get(cur);
    if (!deps) continue;
    for (const d of deps) {
      if (!excluded.has(d)) {
        excluded.add(d);
        queue.push(d);
      }
    }
  }
  return excluded;
}

function extractPragmas(filePath, pragma) {
  const prefix = `-- @${pragma} `;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    if (line.startsWith(prefix)) {
      out.push(line.slice(prefix.length).trim());
    }
  }
  return out;
}

function discoverSuiteTests(suite) {
  const suiteDir = path.join(pursTestsDir, suite);
  const pursFiles = walkPursFiles(suiteDir);
  const groups = new Map();

  for (const absFile of pursFiles) {
    const rel = path.relative(suiteDir, absFile).replace(/\\/g, "/");
    const dir = path.posix.dirname(rel);
    const key = dir === "." ? rel.slice(0, -".purs".length) : dir;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(absFile);
  }

  const cases = [];
  for (const key of Array.from(groups.keys()).sort()) {
    const files = groups.get(key).sort();
    // Matches TestCompiler.hs: getTestMain = minimumBy (compare `on` length)
    const mainFile = files
      .slice()
      .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];

    let expectedCodes = [];
    if (suite === "failing") {
      expectedCodes = extractPragmas(mainFile, "shouldFailWith");
    } else if (suite === "warning") {
      expectedCodes = extractPragmas(mainFile, "shouldWarnWith");
    }

    const declaredModules = files.map(extractModuleName).filter(Boolean);
    cases.push({
      suite,
      name: key,
      id: `${suite}/${key}`,
      mainFile,
      files,
      declaredModules,
      expectedCodes,
    });
  }
  return cases;
}

function detectCompiler(compilerPath) {
  const resolved = path.resolve(compilerPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Compiler not found: ${resolved}`);
  }
  const verRes = spawnSync(resolved, ["--version"], { encoding: "utf8" });
  const versionOutput = (verRes.stdout || verRes.stderr || "").trim();
  const helpRes = spawnSync(resolved, ["compile", "--help"], { encoding: "utf8" });
  const helpOutput = (helpRes.stdout || "") + "\n" + (helpRes.stderr || "");
  const isBpurs =
    helpOutput.includes("--tier2") ||
    helpOutput.includes("--release") ||
    path.basename(resolved).includes("bpurs");

  const st = fs.statSync(resolved);
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(resolved));
  const sha256 = hash.digest("hex");

  return {
    path: resolved,
    isBpurs,
    versionOutput,
    sizeBytes: st.size,
    sha256,
  };
}

function getModeFlags(compilerInfo, mode) {
  if (!compilerInfo.isBpurs) return [];
  if (mode === "dev") return ["--dev"];
  if (mode === "release") return ["--release"];
  if (mode === "tier2") return ["--release", "--tier2"];
  return [];
}

function spawnAsync(bin, args, opts = {}) {
  const { cwd, timeoutMs = 30000 } = opts;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let settled = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              child.kill("SIGKILL");
            } catch {}
          }, timeoutMs)
        : null;

    child.stdout.on("data", (c) => stdoutChunks.push(c));
    child.stderr.on("data", (c) => stderrChunks.push(c));

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        status: -1,
        signal: null,
        timedOut,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8") + "\n" + err.message,
        elapsedMs: performance.now() - t0,
      });
    });

    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        status: code,
        signal,
        timedOut,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        elapsedMs: performance.now() - t0,
      });
    });
  });
}

function cloneDirFast(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (process.platform === "darwin") {
    const res = spawnSync("cp", ["-cR", src, dst], { encoding: "utf8" });
    if (res.status === 0) return;
  }
  fs.cpSync(src, dst, { recursive: true });
}

function hasValidSpan(diag) {
  if (!diag || !diag.position) return false;
  const p = diag.position;
  const fn = diag.filename || "";
  if (!fn || fn === "<module>") return false;
  if (p.startLine === 0 && p.startColumn === 0 && p.endLine === 0 && p.endColumn === 0) {
    return false;
  }
  return true;
}

function sortedCodesEqual(a, b) {
  if (a.length !== b.length) return false;
  const sa = a.slice().sort();
  const sb = b.slice().sort();
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

function normalizeDiagFilename(fn) {
  if (!fn) return null;
  const resolved = path.resolve(fn);
  if (resolved.startsWith(pursTestsDir + path.sep)) {
    return path.relative(pursTestsDir, resolved).replace(/\\/g, "/");
  }
  if (resolved.startsWith(supportDir + path.sep)) {
    return "support/" + path.relative(supportDir, resolved).replace(/\\/g, "/");
  }
  return fn;
}

function compactDiags(list) {
  return (list || []).map((d) => ({
    errorCode: d.errorCode || "Unknown",
    moduleName: d.moduleName ?? null,
    filename: normalizeDiagFilename(d.filename),
    position: d.position ?? null,
    message: typeof d.message === "string" ? d.message.slice(0, 600) : "",
  }));
}

function checkNodeDoneOutput(stdout) {
  if (!stdout) return false;
  // Match Haskell's `lines` semantics: a single trailing newline does not add an empty element.
  const trimmedTrailingNl = stdout.endsWith("\r\n")
    ? stdout.slice(0, -2)
    : stdout.endsWith("\n")
      ? stdout.slice(0, -1)
      : stdout;
  const lines = trimmedTrailingNl.split(/\r?\n/);
  if (lines.length === 0) return false;
  return lines[lines.length - 1].trim() === "Done";
}

function findNodeBinary() {
  // Always execute compiled JS on Node.js (matches upstream TestCompiler.hs) even when harness runs under Bun.
  if (process.versions && process.versions.node && !process.versions.bun) {
    return process.execPath;
  }
  const which = spawnSync("which", ["node"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
  return "node";
}

async function ensureSupportCompiled(compilerInfo, mode, supportFiles) {
  const modeKey = compilerInfo.isBpurs ? mode : "stock";
  const cacheKey = `${compilerInfo.isBpurs ? "bpurs" : "purs"}-${modeKey}-${compilerInfo.sha256.slice(0, 12)}`;
  const cacheRoot = path.join(workDir, "support-cache", cacheKey);
  const baseOutDir = path.join(cacheRoot, "output");
  const globsPath = path.join(cacheRoot, "support-globs.txt");
  const readyStamp = path.join(cacheRoot, ".ready");

  const globsHash = crypto
    .createHash("sha256")
    .update(supportFiles.join("\n"))
    .digest("hex")
    .slice(0, 16);

  if (
    fs.existsSync(readyStamp) &&
    fs.readFileSync(readyStamp, "utf8").trim() === globsHash &&
    fs.existsSync(baseOutDir)
  ) {
    return { baseOutDir, supportCompileMs: 0, cached: true };
  }

  fs.rmSync(cacheRoot, { recursive: true, force: true });
  fs.mkdirSync(cacheRoot, { recursive: true });
  fs.writeFileSync(globsPath, supportFiles.join("\n") + "\n", "utf8");

  const args = [
    "compile",
    "--codegen",
    "js",
    "--json-errors",
    "-o",
    baseOutDir,
    ...getModeFlags(compilerInfo, mode),
    "--source-globs-file",
    globsPath,
  ];

  const res = await spawnAsync(compilerInfo.path, args, {
    timeoutMs: 180000,
  });

  if (res.timedOut || res.status !== 0) {
    throw new Error(
      `Failed to pre-compile ${supportFiles.length} support modules with ${compilerInfo.path} (mode=${mode}, rc=${res.status}, timedOut=${res.timedOut}):\nSTDOUT:\n${res.stdout.slice(0, 2000)}\nSTDERR:\n${res.stderr.slice(0, 2000)}`
    );
  }

  fs.writeFileSync(readyStamp, globsHash + "\n", "utf8");
  return { baseOutDir, supportCompileMs: Math.round(res.elapsedMs), cached: false };
}

function resetWorkerOutput(workerOutDir, baseOutDir, supportEntries, collidedModules) {
  // Remove any non-support entries (e.g., Main, Test, A, B, __run_main.mjs) from previous test
  for (const entry of fs.readdirSync(workerOutDir)) {
    if (!supportEntries.has(entry)) {
      fs.rmSync(path.join(workerOutDir, entry), { recursive: true, force: true });
    }
  }
  // Restore any collided support module directories if previously removed/overwritten
  for (const modName of collidedModules) {
    const src = path.join(baseOutDir, modName);
    const dst = path.join(workerOutDir, modName);
    if (fs.existsSync(src)) {
      cloneDirFast(src, dst);
    }
  }
  // Restore manifest / cache-db files from baseOutDir so cached support state is untouched
  for (const metaFile of ["bpurs-manifest.bin", "cache-db.json", "package.json"]) {
    const src = path.join(baseOutDir, metaFile);
    const dst = path.join(workerOutDir, metaFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst);
    }
  }
}

async function runSingleTest(tc, ctx) {
  const {
    compilerInfo,
    opts,
    nodeBin,
    baseOutDir,
    workerOutDir,
    workerGlobsFile,
    supportFiles,
    supportModuleByFile,
    supportRevDeps,
    supportEntries,
    prevCollided,
  } = ctx;

  resetWorkerOutput(workerOutDir, baseOutDir, supportEntries, prevCollided);
  prevCollided.clear();

  // Check if any module in this test collides with a support module (e.g. Data.List in DctorOperatorAliasExport).
  // Exclude both the colliding support module and any support modules transitively depending on it
  // so downstream support modules aren't spuriously recompiled against the test's dummy module.
  const testModSet = new Set(tc.declaredModules);
  const collidingSeeds = [];
  for (const sm of supportModuleByFile.values()) {
    if (testModSet.has(sm)) collidingSeeds.push(sm);
  }
  const excludedSupportMods =
    collidingSeeds.length > 0
      ? collectTransitiveDependents(collidingSeeds, supportRevDeps)
      : new Set();

  const filteredSupportFiles = [];
  for (const sf of supportFiles) {
    const sm = supportModuleByFile.get(sf);
    if (sm && excludedSupportMods.has(sm)) {
      prevCollided.add(sm);
      fs.rmSync(path.join(workerOutDir, sm), { recursive: true, force: true });
    } else {
      filteredSupportFiles.push(sf);
    }
  }

  const allGlobs = [...filteredSupportFiles, ...tc.files];
  fs.writeFileSync(workerGlobsFile, allGlobs.join("\n") + "\n", "utf8");

  const compileArgs = [
    "compile",
    "--codegen",
    "js",
    "--json-errors",
    "-o",
    workerOutDir,
    ...getModeFlags(compilerInfo, opts.mode),
    ...(compilerInfo.isBpurs && opts.jobs > 1 ? ["-j", "1"] : []),
    "--source-globs-file",
    workerGlobsFile,
  ];

  const compRes = await spawnAsync(compilerInfo.path, compileArgs, {
    timeoutMs: opts.compileTimeoutMs,
  });

  const baseRecord = {
    suite: tc.suite,
    name: tc.name,
    id: tc.id,
    files: tc.files.map((f) => path.relative(pursTestsDir, f).replace(/\\/g, "/")),
    compileMs: Math.round(compRes.elapsedMs),
    runMs: 0,
    exitCode: compRes.status,
    signal: compRes.signal,
    expectedCodes: tc.expectedCodes,
    actualErrorCodes: [],
    actualWarningCodes: [],
    errors: [],
    warnings: [],
  };

  if (compRes.timedOut) {
    return {
      ...baseRecord,
      status: "fail",
      category: "COMPILE_TIMEOUT",
      detail: `Compiler timed out after ${opts.compileTimeoutMs}ms`,
    };
  }

  let parsed = null;
  if (compRes.stdout && compRes.stdout.trim()) {
    try {
      parsed = JSON.parse(compRes.stdout);
    } catch {
      // Try last JSON object line if compiler printed extra text
      const trimmed = compRes.stdout.trim();
      const idx = trimmed.indexOf("{");
      if (idx >= 0) {
        try {
          parsed = JSON.parse(trimmed.slice(idx));
        } catch {}
      }
    }
  }

  if (!parsed || !Array.isArray(parsed.errors) || !Array.isArray(parsed.warnings)) {
    return {
      ...baseRecord,
      status: "fail",
      category: "COMPILER_CRASH",
      detail: `Non-JSON compiler output (rc=${compRes.status}, signal=${compRes.signal || "none"})`,
      stdout: compRes.stdout.slice(0, 1500),
      stderr: compRes.stderr.slice(0, 1500),
    };
  }

  const errors = compactDiags(parsed.errors);
  const warnings = compactDiags(parsed.warnings);
  baseRecord.errors = errors;
  baseRecord.warnings = warnings;
  baseRecord.actualErrorCodes = errors.map((e) => e.errorCode);
  baseRecord.actualWarningCodes = warnings.map((w) => w.errorCode);

  if (tc.suite === "passing") {
    if (compRes.status !== 0 || errors.length > 0) {
      return {
        ...baseRecord,
        status: "fail",
        category: "COMPILE_ERROR",
        detail: `Compile failed (rc=${compRes.status}): ${baseRecord.actualErrorCodes.join(", ") || compRes.stderr.slice(0, 200)}`,
      };
    }

    const mainJs = path.join(workerOutDir, "Main", "index.js");
    if (!fs.existsSync(mainJs)) {
      return {
        ...baseRecord,
        status: "fail",
        category: "MISSING_MAIN_JS",
        detail: "Compilation succeeded but output/Main/index.js was not emitted",
      };
    }

    const entryPath = path.join(workerOutDir, "__run_main.mjs");
    fs.writeFileSync(entryPath, "import('./Main/index.js').then(({ main }) => main());\n", "utf8");
    const runRes = await spawnAsync(nodeBin, [entryPath], {
      cwd: workerOutDir,
      timeoutMs: opts.runTimeoutMs,
    });
    baseRecord.runMs = Math.round(runRes.elapsedMs);

    if (runRes.timedOut) {
      return {
        ...baseRecord,
        status: "fail",
        category: "RUNTIME_TIMEOUT",
        detail: `Node execution timed out after ${opts.runTimeoutMs}ms`,
      };
    }
    if (runRes.status !== 0) {
      return {
        ...baseRecord,
        status: "fail",
        category: "RUNTIME_ERROR",
        detail: `Node exited with rc=${runRes.status}: ${(runRes.stderr || runRes.stdout).trim().slice(0, 400)}`,
        stdout: runRes.stdout.slice(0, 1000),
        stderr: runRes.stderr.slice(0, 1500),
      };
    }
    if (runRes.stderr && runRes.stderr.length > 0) {
      return {
        ...baseRecord,
        status: "fail",
        category: "RUNTIME_STDERR",
        detail: `Node wrote to stderr: ${runRes.stderr.trim().slice(0, 400)}`,
        stdout: runRes.stdout.slice(0, 1000),
        stderr: runRes.stderr.slice(0, 1500),
      };
    }
    if (!checkNodeDoneOutput(runRes.stdout)) {
      return {
        ...baseRecord,
        status: "fail",
        category: "RUNTIME_BAD_OUTPUT",
        detail: `Did not finish with 'Done': ${JSON.stringify(runRes.stdout.slice(0, 300))}`,
        stdout: runRes.stdout.slice(0, 1000),
      };
    }
    return {
      ...baseRecord,
      status: "pass",
      category: "PASS",
      detail: "OK",
    };
  }

  if (tc.suite === "failing") {
    if (compRes.status === 0 || errors.length === 0) {
      return {
        ...baseRecord,
        status: "fail",
        category: "FALSE_PASS",
        detail: `Expected failure [${tc.expectedCodes.join(", ")}] but compiled cleanly (rc=${compRes.status})`,
      };
    }
    if (!sortedCodesEqual(tc.expectedCodes, baseRecord.actualErrorCodes)) {
      return {
        ...baseRecord,
        status: "fail",
        category: "WRONG_ERROR_CODE",
        detail: `Expected [${tc.expectedCodes.slice().sort().join(", ")}], got [${baseRecord.actualErrorCodes.slice().sort().join(", ")}]`,
      };
    }
    if (opts.checkSpans && parsed.errors.some((e) => !hasValidSpan(e))) {
      return {
        ...baseRecord,
        status: "fail",
        category: "MISSING_SPAN",
        detail: `Error code(s) matched [${tc.expectedCodes.join(", ")}] but at least one diagnostic lacked a valid source span`,
      };
    }
    return {
      ...baseRecord,
      status: "pass",
      category: "PASS",
      detail: "OK",
    };
  }

  if (tc.suite === "warning") {
    if (compRes.status !== 0 || errors.length > 0) {
      return {
        ...baseRecord,
        status: "fail",
        category: "COMPILE_ERROR",
        detail: `Expected warnings [${tc.expectedCodes.join(", ")}] but failed with errors [${baseRecord.actualErrorCodes.join(", ")}]`,
      };
    }
    if (!sortedCodesEqual(tc.expectedCodes, baseRecord.actualWarningCodes)) {
      return {
        ...baseRecord,
        status: "fail",
        category: "WRONG_WARNING_CODE",
        detail: `Expected [${tc.expectedCodes.slice().sort().join(", ")}], got [${baseRecord.actualWarningCodes.slice().sort().join(", ")}]`,
      };
    }
    if (opts.checkSpans && parsed.warnings.some((w) => !hasValidSpan(w))) {
      return {
        ...baseRecord,
        status: "fail",
        category: "MISSING_SPAN",
        detail: `Warning code(s) matched [${tc.expectedCodes.join(", ")}] but at least one warning lacked a valid source span`,
      };
    }
    return {
      ...baseRecord,
      status: "pass",
      category: "PASS",
      detail: "OK",
    };
  }

  throw new Error(`Unknown suite: ${tc.suite}`);
}

async function main() {
  const wallStart = performance.now();
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(pursTestsDir) || !fs.existsSync(path.join(supportDir, ".spago", "p"))) {
    console.error("ERROR: Upstream test suite or support libraries not found.");
    console.error("Run: bash tests/upstream/setup.sh");
    process.exit(2);
  }

  const compilerInfo = detectCompiler(opts.compiler);
  const nodeBin = findNodeBinary();

  const supportFiles = [
    ...walkPursFiles(path.join(supportDir, "psci")),
    ...walkPursFiles(path.join(supportDir, ".spago", "p")),
  ].sort();

  const supportModuleByFile = new Map();
  for (const sf of supportFiles) {
    const mn = extractModuleName(sf);
    if (mn) supportModuleByFile.set(sf, mn);
  }
  const supportRevDeps = buildReverseImportGraph(supportFiles, supportModuleByFile);

  const suitesToRun = opts.suite === "all" ? ["passing", "failing", "warning"] : [opts.suite];
  let allCases = [];
  for (const s of suitesToRun) {
    allCases.push(...discoverSuiteTests(s));
  }

  if (opts.filter) {
    const f = opts.filter;
    allCases = allCases.filter((tc) => tc.id.includes(f) || tc.name.includes(f));
  }
  if (opts.limit !== null) {
    allCases = allCases.slice(0, opts.limit);
  }

  if (!opts.quiet) {
    console.log(
      `==> Upstream PureScript v0.15.17 Runner | compiler=${compilerInfo.path} (${compilerInfo.isBpurs ? `bpurs mode=${opts.mode}` : "stock purs"}) | jobs=${opts.jobs} | tests=${allCases.length}`
    );
  }

  const { baseOutDir, supportCompileMs, cached } = await ensureSupportCompiled(
    compilerInfo,
    opts.mode,
    supportFiles
  );
  if (!opts.quiet) {
    console.log(
      `==> Support libs (${supportFiles.length} modules): ${cached ? "reused cache" : `compiled in ${supportCompileMs}ms`}`
    );
  }

  const supportEntries = new Set(fs.readdirSync(baseOutDir));
  const runRoot = path.join(workDir, `run-${process.pid}-${Date.now()}`);
  fs.mkdirSync(runRoot, { recursive: true });

  const workerCount = Math.min(opts.jobs, Math.max(1, allCases.length));
  const workers = [];
  for (let i = 0; i < workerCount; i++) {
    const wDir = path.join(runRoot, `w${i}`);
    const wOut = path.join(wDir, "output");
    cloneDirFast(baseOutDir, wOut);
    workers.push({
      id: i,
      workerOutDir: wOut,
      workerGlobsFile: path.join(wDir, "globs.txt"),
      prevCollided: new Set(),
    });
  }

  const results = new Array(allCases.length);
  let nextIdx = 0;
  let completed = 0;

  async function workerLoop(w) {
    const ctx = {
      compilerInfo,
      opts,
      nodeBin,
      baseOutDir,
      workerOutDir: w.workerOutDir,
      workerGlobsFile: w.workerGlobsFile,
      supportFiles,
      supportModuleByFile,
      supportRevDeps,
      supportEntries,
      prevCollided: w.prevCollided,
    };

    while (true) {
      const idx = nextIdx++;
      if (idx >= allCases.length) break;
      const tc = allCases[idx];
      const r = await runSingleTest(tc, ctx);
      results[idx] = r;
      completed++;

      if (!opts.quiet) {
        if (opts.verbose) {
          const tag = r.status === "pass" ? "PASS" : `FAIL(${r.category})`;
          console.log(`  [${completed}/${allCases.length}] [${tag}] ${r.id} (${r.compileMs}ms${r.runMs ? `+${r.runMs}ms` : ""})${r.status === "fail" ? ` — ${r.detail}` : ""}`);
        } else if (completed % 100 === 0 || completed === allCases.length) {
          const passSoFar = results.filter((x) => x && x.status === "pass").length;
          console.log(`  ... progress: ${completed}/${allCases.length} (${passSoFar} passed)`);
        }
      }
    }
  }

  try {
    await Promise.all(workers.map((w) => workerLoop(w)));
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }

  const totalWallMs = Math.round(performance.now() - wallStart);
  const suiteSummary = {};
  for (const s of suitesToRun) {
    const sr = results.filter((r) => r.suite === s);
    const passed = sr.filter((r) => r.status === "pass").length;
    const failed = sr.length - passed;
    const byCategory = {};
    for (const r of sr) {
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    }
    suiteSummary[s] = { passed, failed, total: sr.length, byCategory };
  }

  const totalPassed = results.filter((r) => r.status === "pass").length;
  const totalFailed = results.length - totalPassed;

  const report = {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    purescriptTag: "v0.15.17",
    compiler: {
      path: compilerInfo.path,
      isBpurs: compilerInfo.isBpurs,
      version: compilerInfo.versionOutput,
      mode: compilerInfo.isBpurs ? opts.mode : "stock",
      sha256: compilerInfo.sha256,
    },
    options: {
      suite: opts.suite,
      filter: opts.filter,
      limit: opts.limit,
      jobs: opts.jobs,
      checkSpans: opts.checkSpans,
    },
    timing: {
      supportCompileMs,
      supportCached: cached,
      totalWallMs,
    },
    summary: {
      passed: totalPassed,
      failed: totalFailed,
      total: results.length,
      suites: suiteSummary,
    },
    results,
  };

  if (opts.jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(opts.jsonOut)), { recursive: true });
    fs.writeFileSync(opts.jsonOut, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  console.log("\n=== Upstream PureScript v0.15.17 Scoreboard ===");
  for (const s of suitesToRun) {
    const st = suiteSummary[s];
    const pct = st.total > 0 ? ((100 * st.passed) / st.total).toFixed(1) : "0.0";
    console.log(`  ${s.padEnd(8)}: ${String(st.passed).padStart(3)} / ${String(st.total).padEnd(3)} (${pct}%)`);
  }
  console.log(
    `  TOTAL   : ${String(totalPassed).padStart(3)} / ${String(results.length).padEnd(3)} (${results.length > 0 ? ((100 * totalPassed) / results.length).toFixed(1) : "0.0"}%) | wall=${(totalWallMs / 1000).toFixed(2)}s`
  );
  if (opts.jsonOut) {
    console.log(`  JSON    : ${opts.jsonOut}`);
  }

  process.exit(totalFailed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(2);
});
