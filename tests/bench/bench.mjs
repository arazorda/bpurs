#!/usr/bin/env node
/**
 * 4-Way Benchmark Harness for bpurs (Phase 0A+):
 *   Mode 1 (Primary): Spago 4-target mode (`corefn,docs,js,sourcemaps`)
 *                     — clean build, fresh-process no-op, fresh-process 1-module body edit
 *   Mode 2:           Stock `purs` (`corefn`) + pinned `purs-backend-es`
 *                     (default string tags AND `--int-tags`, ready to compare vs
 *                      `bpurs --release` and `--fast-and-loose --abi=tagged-*`)
 *   Mode 3:           Minimal `--codegen js` only
 *                     — clean build, fresh-process no-op, fresh-process 1-module body edit
 *   Mode 4:           Persistent daemon hook placeholder (Phase 7)
 *
 * Measures wall time (hrtime ms), user/sys CPU (`/usr/bin/time -l`), peak RSS
 * (`maximum resident set size` & `peak memory footprint`), output byte counts
 * broken down by artifact type, and compiler binary sizes on the real 360-module
 * PureScript 0.15.17 corpus installed by `tests/oracles/setup.sh`.
 *
 * Usage:
 *   node tests/bench/bench.mjs [--runs 3] [--warmup 1] [--compiler /path/to/purs]
 *                              [--label stock-purs-0.15.17] [--write-baselines]
 *                              [--daemon-cmd CMD] [--out FILE]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const oraclesDir = path.resolve(__dirname, "..", "oracles");
const manifest = JSON.parse(fs.readFileSync(path.join(oraclesDir, "manifest.json"), "utf8"));
const vendorDir = path.join(oraclesDir, ".vendor");
const corpusVendorDir = path.join(vendorDir, "corpus");
const backendEsBin = path.join(vendorDir, "purs-backend-es", "package", "index.js");

function parseArgs(argv) {
  const opts = {
    runs: 3,
    warmup: 1,
    compiler: manifest.tools.purs.path,
    label: `stock-purs-${manifest.tools.purs.version}`,
    writeBaselines: false,
    outFile: null,
    daemonCmd: null,
    skipBackendEs: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--runs") opts.runs = parseInt(argv[++i], 10);
    else if (arg === "--warmup") opts.warmup = parseInt(argv[++i], 10);
    else if (arg === "--compiler") opts.compiler = argv[++i];
    else if (arg === "--label") opts.label = argv[++i];
    else if (arg === "--write-baselines") opts.writeBaselines = true;
    else if (arg === "--out") opts.outFile = argv[++i];
    else if (arg === "--daemon-cmd") opts.daemonCmd = argv[++i];
    else if (arg === "--skip-backend-es") opts.skipBackendEs = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tests/bench/bench.mjs [--runs N] [--warmup N] [--compiler CMD] [--label NAME] [--write-baselines] [--out PATH] [--daemon-cmd CMD]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (!fs.existsSync(path.join(corpusVendorDir, ".spago", "p"))) {
  console.error("ERROR: Vendored corpus not found. Run `tests/oracles/setup.sh` first.");
  process.exit(1);
}
if (!opts.skipBackendEs && !fs.existsSync(backendEsBin)) {
  console.error("ERROR: Vendored purs-backend-es not found. Run `tests/oracles/setup.sh` first.");
  process.exit(1);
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

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round(n, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

function parseMacTimeL(stderr) {
  const realMatch = stderr.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  const rssMatch = stderr.match(/(\d+)\s+maximum resident set size/);
  const footprintMatch = stderr.match(/(\d+)\s+peak memory footprint/);
  return {
    timeRealSec: realMatch ? parseFloat(realMatch[1]) : null,
    userCpuSec: realMatch ? parseFloat(realMatch[2]) : null,
    sysCpuSec: realMatch ? parseFloat(realMatch[3]) : null,
    peakRssBytes: rssMatch ? parseInt(rssMatch[1], 10) : null,
    peakFootprintBytes: footprintMatch ? parseInt(footprintMatch[1], 10) : null,
  };
}

function timedExec(cmd, args, cwd) {
  const startNs = process.hrtime.bigint();
  const res = spawnSync("/usr/bin/time", ["-l", cmd, ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const endNs = process.hrtime.bigint();
  const wallMs = Number(endNs - startNs) / 1e6;
  if (res.status !== 0) {
    throw new Error(
      `Command failed (rc=${res.status}): ${cmd} ${args.slice(0, 6).join(" ")} ...\nstderr:\n${res.stderr}`
    );
  }
  const parsed = parseMacTimeL(res.stderr || "");
  return {
    wallMs: round(wallMs, 2),
    wallSec: round(wallMs / 1000, 4),
    userCpuSec: parsed.userCpuSec,
    sysCpuSec: parsed.sysCpuSec,
    peakRssBytes: parsed.peakRssBytes,
    peakRssMiB: parsed.peakRssBytes != null ? round(parsed.peakRssBytes / (1024 * 1024), 2) : null,
    peakFootprintBytes: parsed.peakFootprintBytes,
    peakFootprintMiB:
      parsed.peakFootprintBytes != null ? round(parsed.peakFootprintBytes / (1024 * 1024), 2) : null,
  };
}

function summarizeSamples(samples) {
  const walls = samples.map((s) => s.wallMs);
  const users = samples.map((s) => s.userCpuSec).filter((v) => v != null);
  const syss = samples.map((s) => s.sysCpuSec).filter((v) => v != null);
  const rsses = samples.map((s) => s.peakRssBytes).filter((v) => v != null);
  const footprints = samples.map((s) => s.peakFootprintBytes).filter((v) => v != null);
  const medWallMs = round(median(walls), 2);
  const medRss = rsses.length ? Math.round(median(rsses)) : null;
  const medFp = footprints.length ? Math.round(median(footprints)) : null;
  return {
    runs: samples.length,
    medianWallMs: medWallMs,
    medianWallSec: round(medWallMs / 1000, 4),
    minWallMs: round(Math.min(...walls), 2),
    maxWallMs: round(Math.max(...walls), 2),
    medianUserCpuSec: users.length ? round(median(users), 3) : null,
    medianSysCpuSec: syss.length ? round(median(syss), 3) : null,
    medianPeakRssBytes: medRss,
    medianPeakRssMiB: medRss != null ? round(medRss / (1024 * 1024), 2) : null,
    medianPeakFootprintBytes: medFp,
    medianPeakFootprintMiB: medFp != null ? round(medFp / (1024 * 1024), 2) : null,
    samples,
  };
}

function measureOutputDir(dir) {
  const byCategory = {
    "index.js": { files: 0, bytes: 0 },
    "foreign.js": { files: 0, bytes: 0 },
    "index.js.map": { files: 0, bytes: 0 },
    "corefn.json": { files: 0, bytes: 0 },
    "docs.json": { files: 0, bytes: 0 },
    "externs.cbor": { files: 0, bytes: 0 },
    other: { files: 0, bytes: 0 },
  };
  let totalFiles = 0;
  let totalBytes = 0;
  const files = findFiles(dir, () => true);
  for (const f of files) {
    const sz = fs.statSync(f).size;
    const base = path.basename(f);
    totalFiles++;
    totalBytes += sz;
    const bucket = byCategory[base] || byCategory.other;
    bucket.files++;
    bucket.bytes += sz;
  }
  return { totalFiles, totalBytes, byCategory };
}

function measureCorpusStats(compilerBin, corpusFiles, cwd) {
  let totalLines = 0;
  let totalBytes = 0;
  for (const f of corpusFiles) {
    const buf = fs.readFileSync(f);
    totalBytes += buf.length;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] === 10) totalLines++;
    }
  }
  const relFiles = corpusFiles.map((f) => path.relative(cwd, f));
  const graphRes = spawnSync(compilerBin, ["graph", ...relFiles], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (graphRes.status !== 0) {
    throw new Error(`purs graph failed: ${graphRes.stderr}`);
  }
  const graph = JSON.parse(graphRes.stdout);
  const mods = Object.keys(graph);
  const depthMemo = new Map();
  function depthOf(m) {
    if (depthMemo.has(m)) return depthMemo.get(m);
    const deps = (graph[m]?.depends || []).filter((d) => graph[d]);
    const d = deps.length === 0 ? 1 : 1 + Math.max(...deps.map(depthOf));
    depthMemo.set(m, d);
    return d;
  }
  const transMemo = new Map();
  function transDepsOf(m) {
    if (transMemo.has(m)) return transMemo.get(m);
    const set = new Set();
    for (const d of graph[m]?.depends || []) {
      if (!graph[d]) continue;
      set.add(d);
      for (const td of transDepsOf(d)) set.add(td);
    }
    transMemo.set(m, set);
    return set;
  }
  const depths = mods.map(depthOf);
  const criticalPathDepth = Math.max(...depths);
  const transCounts = mods.map((m) => transDepsOf(m).size);
  const avgTransitiveDeps = round(transCounts.reduce((a, b) => a + b, 0) / mods.length, 2);
  const maxTransitiveDeps = Math.max(...transCounts);
  return {
    moduleCount: mods.length,
    sourceLines: totalLines,
    sourceBytes: totalBytes,
    criticalPathDepth,
    avgDagWidth: round(mods.length / criticalPathDepth, 2),
    avgTransitiveDeps,
    maxTransitiveDeps,
  };
}

function measureBinarySizes(compilerPath) {
  const realCompiler = fs.realpathSync(compilerPath);
  const compilerBytes = fs.statSync(realCompiler).size;
  const besPkgDir = path.join(vendorDir, "purs-backend-es", "package");
  const besFiles = findFiles(besPkgDir, () => true);
  const besBytes = besFiles.reduce((acc, f) => acc + fs.statSync(f).size, 0);
  const nodeBytes = fs.statSync(fs.realpathSync(manifest.tools.node.path)).size;
  const bunBytes = fs.statSync(fs.realpathSync(manifest.tools.bun.path)).size;
  return {
    compilerPath: realCompiler,
    compilerBytes,
    compilerMiB: round(compilerBytes / (1024 * 1024), 2),
    pursBackendEsPackageBytes: besBytes,
    pursBackendEsPackageMiB: round(besBytes / (1024 * 1024), 2),
    nodeRuntimeBytes: nodeBytes,
    nodeRuntimeMiB: round(nodeBytes / (1024 * 1024), 2),
    bunRuntimeBytes: bunBytes,
    bunRuntimeMiB: round(bunBytes / (1024 * 1024), 2),
  };
}

function verifyRuntimeOutput(entryJs, runtimeBin) {
  const url = pathToFileURL(entryJs).href;
  const res = spawnSync(runtimeBin, ["-e", `import(${JSON.stringify(url)}).then(m => m.main())`], {
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`Runtime check failed on ${runtimeBin} for ${entryJs}: ${res.stderr}`);
  }
  return res.stdout.trim();
}

// Prepare an isolated working copy of the corpus sources in tests/bench/.work
const workDir = path.join(__dirname, ".work");
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(workDir, { recursive: true });

const workSrcDir = path.join(workDir, "src");
fs.mkdirSync(workSrcDir, { recursive: true });
for (const f of fs.readdirSync(path.join(corpusVendorDir, "src"))) {
  fs.copyFileSync(path.join(corpusVendorDir, "src", f), path.join(workSrcDir, f));
}

const spagoPkgPurs = findFiles(path.join(corpusVendorDir, ".spago", "p"), (f) => f.endsWith(".purs"));
const localSrcPurs = findFiles(workSrcDir, (f) => f.endsWith(".purs"));
const allPursFiles = [...spagoPkgPurs, ...localSrcPurs];

// Write a globs file so invocations match Spago's `--source-globs-file` behavior
// and stay well under OS arg-length limits.
const globsFile = path.join(workDir, "sources.globs");
fs.writeFileSync(globsFile, allPursFiles.join("\n") + "\n", "utf8");

const benchTargetPath = path.join(workSrcDir, "BenchTarget.purs");
const origBenchTarget = fs.readFileSync(benchTargetPath, "utf8");

function mutateBenchTarget(iter) {
  const mutated = origBenchTarget.replace(
    "foldl (\\acc x -> ((acc * 31) + x) + 7) 17 xs",
    `foldl (\\acc x -> ((acc * 31) + x) + ${7 + iter}) 17 xs`
  );
  if (mutated === origBenchTarget) {
    throw new Error("Failed to mutate BenchTarget.purs body");
  }
  fs.writeFileSync(benchTargetPath, mutated, "utf8");
}

function restoreBenchTarget() {
  fs.writeFileSync(benchTargetPath, origBenchTarget, "utf8");
}

function runScenario(label, totalRuns, warmup, fn) {
  process.stdout.write(`  Running ${label} (${warmup} warmup + ${totalRuns} measured)...`);
  for (let w = 0; w < warmup; w++) {
    fn(w, true);
  }
  const samples = [];
  for (let r = 0; r < totalRuns; r++) {
    samples.push(fn(r, false));
  }
  const summary = summarizeSamples(samples);
  console.log(
    ` median=${summary.medianWallMs}ms user=${summary.medianUserCpuSec}s sys=${summary.medianSysCpuSec}s rss=${summary.medianPeakRssMiB}MiB`
  );
  return summary;
}

try {
  console.log(`==> Measuring corpus graph & binary sizes (${opts.label})`);
  const corpusStats = measureCorpusStats(opts.compiler, allPursFiles, workDir);
  const binarySizes = measureBinarySizes(opts.compiler);
  console.log(
    `  Corpus: ${corpusStats.moduleCount} modules, ${corpusStats.sourceLines} LOC, critical path=${corpusStats.criticalPathDepth}, avg width=${corpusStats.avgDagWidth}, avg/max transitive deps=${corpusStats.avgTransitiveDeps}/${corpusStats.maxTransitiveDeps}`
  );
  console.log(`  Compiler binary: ${binarySizes.compilerMiB} MiB (${binarySizes.compilerBytes} bytes)`);

  // =========================================================================
  // Mode 1 (Primary): Spago 4-target mode (`corefn,docs,js,sourcemaps`)
  // =========================================================================
  console.log("\n==> [Mode 1 — Primary] Spago 4-target mode (`corefn,docs,js,sourcemaps`)");
  const outSpago = path.join(workDir, "output-spago");

  const spagoClean = runScenario("spago_4target_clean", opts.runs, opts.warmup, () => {
    fs.rmSync(outSpago, { recursive: true, force: true });
    restoreBenchTarget();
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "corefn,docs,js,sourcemaps", "--source-globs-file", globsFile, "-o", outSpago],
      workDir
    );
  });
  const spagoOutputStats = measureOutputDir(outSpago);
  const spagoNodeOut = verifyRuntimeOutput(path.join(outSpago, "Main", "index.js"), manifest.tools.node.path);
  const spagoBunOut = verifyRuntimeOutput(path.join(outSpago, "Main", "index.js"), manifest.tools.bun.path);
  if (spagoNodeOut !== spagoBunOut) {
    throw new Error(`Node vs Bun runtime mismatch on corpus: ${spagoNodeOut} != ${spagoBunOut}`);
  }

  const spagoNoop = runScenario("spago_4target_noop", opts.runs, opts.warmup, () => {
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "corefn,docs,js,sourcemaps", "--source-globs-file", globsFile, "-o", outSpago],
      workDir
    );
  });

  let editCounter = 1;
  const spago1ModEdit = runScenario("spago_4target_1mod_edit", opts.runs, opts.warmup, () => {
    mutateBenchTarget(editCounter++);
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "corefn,docs,js,sourcemaps", "--source-globs-file", globsFile, "-o", outSpago],
      workDir
    );
  });
  restoreBenchTarget();

  // =========================================================================
  // Mode 2: Stock `purs` + `purs-backend-es`
  // =========================================================================
  console.log("\n==> [Mode 2] Stock `purs` (`corefn`) + pinned `purs-backend-es`");
  let mode2Result = null;
  if (!opts.skipBackendEs) {
    const outCorefn = path.join(workDir, "output-corefn");
    const outEsDefault = path.join(workDir, "output-es-default");
    const outEsIntTags = path.join(workDir, "output-es-int-tags");

    const pursCorefnClean = runScenario("purs_corefn_clean", opts.runs, opts.warmup, () => {
      fs.rmSync(outCorefn, { recursive: true, force: true });
      return timedExec(
        opts.compiler,
        ["compile", "--codegen", "corefn", "--source-globs-file", globsFile, "-o", outCorefn],
        workDir
      );
    });
    const corefnOutputStats = measureOutputDir(outCorefn);

    const besDefaultClean = runScenario("purs_backend_es_default_clean", opts.runs, opts.warmup, () => {
      fs.rmSync(outEsDefault, { recursive: true, force: true });
      return timedExec(
        manifest.tools.node.path,
        [backendEsBin, "build", "--corefn-dir", outCorefn, "--output-dir", outEsDefault],
        workDir
      );
    });
    const esDefaultOutputStats = measureOutputDir(outEsDefault);
    const esDefaultNodeOut = verifyRuntimeOutput(
      path.join(outEsDefault, "Main", "index.js"),
      manifest.tools.node.path
    );
    const esDefaultBunOut = verifyRuntimeOutput(
      path.join(outEsDefault, "Main", "index.js"),
      manifest.tools.bun.path
    );
    if (esDefaultNodeOut !== spagoNodeOut || esDefaultBunOut !== spagoNodeOut) {
      throw new Error(`purs-backend-es default runtime output differed from stock purs!`);
    }

    const besIntTagsClean = runScenario("purs_backend_es_int_tags_clean", opts.runs, opts.warmup, () => {
      fs.rmSync(outEsIntTags, { recursive: true, force: true });
      return timedExec(
        manifest.tools.node.path,
        [backendEsBin, "build", "--int-tags", "--corefn-dir", outCorefn, "--output-dir", outEsIntTags],
        workDir
      );
    });
    const esIntTagsOutputStats = measureOutputDir(outEsIntTags);
    const esIntTagsNodeOut = verifyRuntimeOutput(
      path.join(outEsIntTags, "Main", "index.js"),
      manifest.tools.node.path
    );
    if (esIntTagsNodeOut !== spagoNodeOut) {
      throw new Error(`purs-backend-es --int-tags runtime output differed from stock purs!`);
    }

    mode2Result = {
      description:
        "Stock purs (`--codegen corefn`) followed by pinned purs-backend-es 1.4.3 (baseline for bpurs --release and --fast-and-loose --abi=tagged-*)",
      pursCorefnClean,
      corefnOutputStats,
      pursBackendEsDefaultClean: besDefaultClean,
      esDefaultOutputStats,
      pursBackendEsIntTagsClean: besIntTagsClean,
      esIntTagsOutputStats,
      combinedDefault: {
        medianWallMs: round(pursCorefnClean.medianWallMs + besDefaultClean.medianWallMs, 2),
        medianWallSec: round((pursCorefnClean.medianWallMs + besDefaultClean.medianWallMs) / 1000, 4),
        medianUserCpuSec: round(pursCorefnClean.medianUserCpuSec + besDefaultClean.medianUserCpuSec, 3),
        medianSysCpuSec: round(pursCorefnClean.medianSysCpuSec + besDefaultClean.medianSysCpuSec, 3),
        maxPeakRssMiB: Math.max(pursCorefnClean.medianPeakRssMiB, besDefaultClean.medianPeakRssMiB),
      },
      combinedIntTags: {
        medianWallMs: round(pursCorefnClean.medianWallMs + besIntTagsClean.medianWallMs, 2),
        medianWallSec: round((pursCorefnClean.medianWallMs + besIntTagsClean.medianWallMs) / 1000, 4),
        medianUserCpuSec: round(pursCorefnClean.medianUserCpuSec + besIntTagsClean.medianUserCpuSec, 3),
        medianSysCpuSec: round(pursCorefnClean.medianSysCpuSec + besIntTagsClean.medianSysCpuSec, 3),
        maxPeakRssMiB: Math.max(pursCorefnClean.medianPeakRssMiB, besIntTagsClean.medianPeakRssMiB),
      },
    };
  }

  // =========================================================================
  // Mode 3: Minimal `--codegen js` only
  // =========================================================================
  console.log("\n==> [Mode 3] Minimal `--codegen js` only");
  const outJs = path.join(workDir, "output-js");

  const jsClean = runScenario("js_only_clean", opts.runs, opts.warmup, () => {
    fs.rmSync(outJs, { recursive: true, force: true });
    restoreBenchTarget();
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "js", "--source-globs-file", globsFile, "-o", outJs],
      workDir
    );
  });
  const jsOutputStats = measureOutputDir(outJs);

  const jsNoop = runScenario("js_only_noop", opts.runs, opts.warmup, () => {
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "js", "--source-globs-file", globsFile, "-o", outJs],
      workDir
    );
  });

  const js1ModEdit = runScenario("js_only_1mod_edit", opts.runs, opts.warmup, () => {
    mutateBenchTarget(editCounter++);
    return timedExec(
      opts.compiler,
      ["compile", "--codegen", "js", "--source-globs-file", globsFile, "-o", outJs],
      workDir
    );
  });
  restoreBenchTarget();

  // =========================================================================
  // Mode 4: Persistent daemon hook placeholder (Phase 7)
  // =========================================================================
  console.log("\n==> [Mode 4] Persistent Daemon Mode (Phase 7 hook)");
  let mode4Result;
  if (opts.daemonCmd) {
    console.log(`  Invoking custom daemon benchmark hook: ${opts.daemonCmd}`);
    const daemonRes = spawnSync(opts.daemonCmd, [workDir, globsFile, benchTargetPath], {
      shell: true,
      encoding: "utf8",
    });
    if (daemonRes.status !== 0) {
      throw new Error(`Daemon hook failed: ${daemonRes.stderr}`);
    }
    mode4Result = {
      status: "measured",
      command: opts.daemonCmd,
      rawOutput: daemonRes.stdout.trim(),
    };
  } else {
    console.log("  [PLACEHOLDER] Phase 7 persistent daemon not yet implemented (pass --daemon-cmd in Phase 7).");
    mode4Result = {
      status: "placeholder_phase_7",
      description:
        "Reserved hook for Phase 7 persistent build daemon (`bpurs daemon`). Pass `--daemon-cmd` once implemented.",
      targets: {
        noopWallMs: "<15",
        oneModuleBodyEditWallMs: "<50",
      },
    };
  }

  const report = {
    schemaVersion: 1,
    measuredAt: new Date().toISOString(),
    label: opts.label,
    host: {
      platform: os.platform(),
      arch: os.arch(),
      cpu: manifest.host.cpu,
      logicalCores: os.cpus().length,
      memoryBytes: os.totalmem(),
    },
    toolchainPins: {
      pursVersion: manifest.tools.purs.version,
      pursSha256: manifest.tools.purs.sha256,
      pursBackendEsVersion: manifest.pursBackendEs.version,
      pursBackendEsGitCommit: manifest.pursBackendEs.gitCommit,
      spagoVersion: manifest.tools.spago.version,
      nodeVersion: manifest.tools.node.version,
      bunVersion: manifest.tools.bun.version,
      packageSetVersion: manifest.packageSet.version,
      corpusLockSha256: manifest.packageSet.corpus.spagoLockSha256,
    },
    config: {
      runs: opts.runs,
      warmup: opts.warmup,
      editedModule: "src/BenchTarget.purs",
    },
    corpus: corpusStats,
    binarySizes,
    verifiedRuntimeStdout: spagoNodeOut,
    modes: {
      mode1_spago_4target: {
        description: "Primary benchmark: Spago 4-target codegen (`corefn,docs,js,sourcemaps`)",
        clean: spagoClean,
        noop: spagoNoop,
        oneModuleBodyEdit: spago1ModEdit,
        outputStats: spagoOutputStats,
      },
      mode2_purs_plus_backend_es: mode2Result,
      mode3_js_only: {
        description: "Minimal native output mode (`--codegen js`)",
        clean: jsClean,
        noop: jsNoop,
        oneModuleBodyEdit: js1ModEdit,
        outputStats: jsOutputStats,
      },
      mode4_persistent_daemon: mode4Result,
    },
  };

  const targetOut = opts.outFile || (opts.writeBaselines ? path.join(__dirname, "baselines.json") : null);
  if (targetOut) {
    fs.writeFileSync(targetOut, JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log(`\nWrote benchmark report to ${targetOut}`);
  }

  console.log("\n=== Summary Table ===");
  console.log(
    `  Mode 1 (Spago 4-target) clean:       ${spagoClean.medianWallMs} ms | user=${spagoClean.medianUserCpuSec}s | rss=${spagoClean.medianPeakRssMiB} MiB | out=${round(spagoOutputStats.totalBytes / (1024 * 1024), 2)} MiB (${spagoOutputStats.totalFiles} files)`
  );
  console.log(
    `  Mode 1 (Spago 4-target) no-op:       ${spagoNoop.medianWallMs} ms | user=${spagoNoop.medianUserCpuSec}s | rss=${spagoNoop.medianPeakRssMiB} MiB`
  );
  console.log(
    `  Mode 1 (Spago 4-target) 1-mod edit:  ${spago1ModEdit.medianWallMs} ms | user=${spago1ModEdit.medianUserCpuSec}s | rss=${spago1ModEdit.medianPeakRssMiB} MiB`
  );
  if (mode2Result) {
    console.log(
      `  Mode 2 (purs corefn + backend-es):   ${mode2Result.combinedDefault.medianWallMs} ms (${mode2Result.pursCorefnClean.medianWallMs} + ${mode2Result.pursBackendEsDefaultClean.medianWallMs}) | maxRss=${mode2Result.combinedDefault.maxPeakRssMiB} MiB | esOut=${round(mode2Result.esDefaultOutputStats.totalBytes / (1024 * 1024), 2)} MiB`
    );
    console.log(
      `  Mode 2 (+ backend-es --int-tags):    ${mode2Result.combinedIntTags.medianWallMs} ms (${mode2Result.pursCorefnClean.medianWallMs} + ${mode2Result.pursBackendEsIntTagsClean.medianWallMs}) | maxRss=${mode2Result.combinedIntTags.maxPeakRssMiB} MiB | esOut=${round(mode2Result.esIntTagsOutputStats.totalBytes / (1024 * 1024), 2)} MiB`
    );
  }
  console.log(
    `  Mode 3 (--codegen js only) clean:    ${jsClean.medianWallMs} ms | user=${jsClean.medianUserCpuSec}s | rss=${jsClean.medianPeakRssMiB} MiB | out=${round(jsOutputStats.totalBytes / (1024 * 1024), 2)} MiB (${jsOutputStats.totalFiles} files)`
  );
  console.log(
    `  Mode 3 (--codegen js only) no-op:    ${jsNoop.medianWallMs} ms | user=${jsNoop.medianUserCpuSec}s | rss=${jsNoop.medianPeakRssMiB} MiB`
  );
  console.log(
    `  Mode 3 (--codegen js only) 1-mod:    ${js1ModEdit.medianWallMs} ms | user=${js1ModEdit.medianUserCpuSec}s | rss=${js1ModEdit.medianPeakRssMiB} MiB`
  );
} finally {
  restoreBenchTarget();
  fs.rmSync(workDir, { recursive: true, force: true });
}
