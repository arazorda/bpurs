#!/usr/bin/env node
/**
 * Phase 1 & Phase 2 Frontend & Canonical JS ABI Parity Runner for bpurs.
 * Runs cleanly on BOTH `node` and `bun` with zero external dependencies.
 *
 * Usage:
 *   node tests/oracles/check_frontend.mjs [--compiler /path/to/bpurs] [--oracle /path/to/purs]
 *                                         [--suite frontend|abi|all] [--corpus] [--json]
 *   bun  tests/oracles/check_frontend.mjs [--compiler /path/to/bpurs] [--suite all]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolveTool } from "./resolve_tools.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const compatRoot = path.join(repoRoot, "tests", "compat");
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8"));

function parseArgs(argv) {
  const opts = {
    compiler: path.join(repoRoot, "bpurs"),
    oracle: resolveTool("purs", manifest.tools.purs.path, "PURS_BIN"),
    suite: "all",
    corpus: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--compiler") opts.compiler = path.resolve(argv[++i]);
    else if (arg === "--oracle") opts.oracle = path.resolve(argv[++i]);
    else if (arg === "--suite") opts.suite = argv[++i];
    else if (arg === "--corpus") opts.corpus = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tests/oracles/check_frontend.mjs [--compiler PATH] [--oracle PATH] [--suite frontend|abi|all] [--corpus] [--json]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!["frontend", "abi", "all"].includes(opts.suite)) {
    throw new Error(`Invalid --suite value: ${opts.suite} (expected frontend|abi|all)`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const nodeBin = resolveTool("node", manifest.tools.node.path, "NODE_BIN");
const bunBin = resolveTool("bun", manifest.tools.bun.path, "BUN_BIN");
const isDifferential = path.resolve(opts.compiler) !== path.resolve(opts.oracle);

function findPursFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findPursFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".purs")) out.push(full);
  }
  return out.sort();
}

function normalizeDiagList(items, baseDir) {
  return (items || [])
    .map((d) => ({
      errorCode: d.errorCode,
      moduleName: d.moduleName ?? null,
      filename: d.filename
        ? path.relative(baseDir, path.resolve(baseDir, d.filename)).replace(/\\/g, "/")
        : null,
      position: d.position
        ? {
            startLine: d.position.startLine,
            startColumn: d.position.startColumn,
            endLine: d.position.endLine,
            endColumn: d.position.endColumn,
          }
        : null,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function normalizeGraph(graphObj, baseDir) {
  const result = {};
  for (const modName of Object.keys(graphObj).sort()) {
    const entry = graphObj[modName];
    result[modName] = {
      path: entry.path
        ? path.relative(baseDir, path.resolve(baseDir, entry.path)).replace(/\\/g, "/")
        : null,
      depends: [...(entry.depends || [])].sort(),
    };
  }
  return result;
}

function deepEqualJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function runCmd(bin, args, cwd) {
  return spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function executeFrontendCheck(bin, fxDir, check, outDir) {
  const relFiles = findPursFiles(fxDir).map((f) => path.relative(fxDir, f));
  const extra = check.extraArgs || [];
  const passFiles = check.passFiles !== false;
  let args;
  if (check.mode === "graph") {
    args = ["graph", "--json-errors", ...extra, ...(passFiles ? relFiles : [])];
  } else {
    const codegen = check.codegen || "js";
    args = [
      "compile",
      "--json-errors",
      "--codegen",
      codegen,
      "-o",
      outDir,
      ...extra,
      ...(passFiles ? relFiles : []),
    ];
  }
  const res = runCmd(bin, args, fxDir);
  if (check.mode === "graph") {
    let graph = null;
    if (res.stdout && res.stdout.trim()) {
      graph = normalizeGraph(JSON.parse(res.stdout), fxDir);
    }
    let errors = [];
    let warnings = [];
    if (res.stderr && res.stderr.trim()) {
      const parsed = JSON.parse(res.stderr);
      errors = normalizeDiagList(parsed.errors, fxDir);
      warnings = normalizeDiagList(parsed.warnings, fxDir);
    }
    return {
      status: res.status,
      stdoutEmpty: !res.stdout || res.stdout.trim().length === 0,
      stderrEmpty: !res.stderr || res.stderr.trim().length === 0,
      graph,
      errors,
      warnings,
      rawStdout: res.stdout,
      rawStderr: res.stderr,
    };
  } else {
    if (!res.stdout || !res.stdout.trim()) {
      throw new Error(
        `Compiler ${bin} produced empty stdout under compile --json-errors (rc=${res.status}, stderr=${res.stderr})`
      );
    }
    const parsed = JSON.parse(res.stdout);
    return {
      status: res.status,
      stdoutEmpty: false,
      stderrEmpty: !res.stderr || res.stderr.trim().length === 0,
      graph: null,
      errors: normalizeDiagList(parsed.errors, fxDir),
      warnings: normalizeDiagList(parsed.warnings, fxDir),
      rawStdout: res.stdout,
      rawStderr: res.stderr,
    };
  }
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function stripPureCommentsRecursive(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      stripPureCommentsRecursive(full);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      const content = fs.readFileSync(full, "utf8");
      fs.writeFileSync(full, content.replace(/\/\*\s*#__PURE__\s*\*\//g, ""));
    }
  }
}

const results = [];
function record(suite, name, ok, detail) {
  results.push({ suite, name, ok, detail });
  if (!opts.json) {
    const tag = ok ? "PASS" : "FAIL";
    console.log(`  [${tag}] [${suite}] ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Phase 1 Adversarial Frontend & Resolution Compat Suite
// ---------------------------------------------------------------------------
if (opts.suite === "frontend" || opts.suite === "all") {
  const frontendRoot = path.join(compatRoot, "frontend");
  const categories = ["syntax", "graph", "ffi", "resolve"];
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-frontend-"));

  try {
    for (const cat of categories) {
      const catDir = path.join(frontendRoot, cat);
      if (!fs.existsSync(catDir)) continue;
      if (!opts.json) console.log(`==> [frontend/${cat}]`);

      const fixtures = fs
        .readdirSync(catDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();

      for (const fxName of fixtures) {
        const fxDir = path.join(catDir, fxName);
        const expPath = path.join(fxDir, "expected.json");
        if (!fs.existsSync(expPath)) {
          record(`frontend/${cat}`, fxName, false, "missing expected.json");
          continue;
        }
        const expected = JSON.parse(fs.readFileSync(expPath, "utf8"));

        for (const check of expected.checks || []) {
          const testLabel = `${fxName}:${check.name}`;
          const cOutDir = path.join(tmpRoot, "cand", cat, fxName, check.name);
          const oOutDir = path.join(tmpRoot, "oracle", cat, fxName, check.name);
          try {
            const actual = executeFrontendCheck(opts.compiler, fxDir, check, cOutDir);
            const diffs = [];

            if (actual.status !== check.expectedExitCode) {
              diffs.push(`rc=${actual.status} (expected ${check.expectedExitCode})`);
            }
            if (check.expectStdoutEmpty && !actual.stdoutEmpty) {
              diffs.push(`expected empty stdout, got ${JSON.stringify(actual.rawStdout.slice(0, 120))}`);
            }
            if (check.expectStderrEmpty && !actual.stderrEmpty) {
              diffs.push(`expected empty stderr, got ${JSON.stringify(actual.rawStderr.slice(0, 120))}`);
            }

            const expErrs = normalizeDiagList(check.expectedErrors || [], fxDir);
            const expWarns = normalizeDiagList(check.expectedWarnings || [], fxDir);
            if (!deepEqualJson(actual.errors, expErrs)) {
              diffs.push(`errors mismatch: got ${JSON.stringify(actual.errors)} expected ${JSON.stringify(expErrs)}`);
            }
            if (!deepEqualJson(actual.warnings, expWarns)) {
              diffs.push(`warnings mismatch: got ${JSON.stringify(actual.warnings)} expected ${JSON.stringify(expWarns)}`);
            }
            if (check.expectedGraph !== undefined && !deepEqualJson(actual.graph, check.expectedGraph)) {
              diffs.push(`graph mismatch: got ${JSON.stringify(actual.graph)} expected ${JSON.stringify(check.expectedGraph)}`);
            }
            if (check.expectArtifacts) {
              for (const rel of check.expectArtifacts) {
                if (!fs.existsSync(path.join(cOutDir, rel))) {
                  diffs.push(`missing expected artifact ${rel}`);
                }
              }
            }

            // Differential cross-check against stock purs 0.15.17 when testing a candidate compiler
            if (diffs.length === 0 && isDifferential) {
              const oracle = executeFrontendCheck(opts.oracle, fxDir, check, oOutDir);
              const oracleMatchesPinned =
                oracle.status === check.expectedExitCode &&
                deepEqualJson(oracle.errors, expErrs) &&
                deepEqualJson(oracle.warnings, expWarns) &&
                (check.expectedGraph === undefined || deepEqualJson(oracle.graph, check.expectedGraph));
              if (
                !(fxName.startsWith("unicode17") && !oracleMatchesPinned) &&
                (actual.status !== oracle.status ||
                  !deepEqualJson(actual.errors, oracle.errors) ||
                  !deepEqualJson(actual.warnings, oracle.warnings) ||
                  !deepEqualJson(actual.graph, oracle.graph))
              ) {
                diffs.push(
                  `diverged from oracle ${opts.oracle}: oracle=${JSON.stringify({
                    rc: oracle.status,
                    errors: oracle.errors,
                    warnings: oracle.warnings,
                    graph: oracle.graph,
                  })}`
                );
              }
            }

            const detail =
              diffs.length === 0
                ? `rc=${actual.status} err=${actual.errors.length} warn=${actual.warnings.length}`
                : diffs.join("; ");
            record(`frontend/${cat}`, testLabel, diffs.length === 0, detail);
          } catch (err) {
            record(`frontend/${cat}`, testLabel, false, err.message);
          }
        }
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 2. Phase 2 Canonical JS ABI & `#__PURE__` Tree-Shaking Bundle Suite
// ---------------------------------------------------------------------------
if (opts.suite === "abi" || opts.suite === "all") {
  if (!opts.json) console.log("==> [abi] Canonical JS ABI & #__PURE__ Bundle-Size Suite");
  const abiRoot = path.join(compatRoot, "abi");
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-abi-"));

  try {
    const fixtures = fs.existsSync(abiRoot)
      ? fs
          .readdirSync(abiRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
          .sort()
      : [];

    for (const fxName of fixtures) {
      const fxDir = path.join(abiRoot, fxName);
      const expPath = path.join(fxDir, "expected.json");
      if (!fs.existsSync(expPath)) {
        record("abi", fxName, false, "missing expected.json");
        continue;
      }
      const expected = JSON.parse(fs.readFileSync(expPath, "utf8"));
      const pursFiles = findPursFiles(fxDir).map((f) => path.relative(fxDir, f));
      const outDir = path.join(tmpRoot, fxName, "output");
      const codegen = expected.codegen || "js";

      try {
        // 1. Compile fixture with candidate compiler
        const comp = runCmd(
          opts.compiler,
          ["compile", "--json-errors", "--codegen", codegen, "-o", outDir, ...pursFiles],
          fxDir
        );
        if (comp.status !== 0) {
          record("abi", `${fxName}:compile`, false, `compile failed (rc=${comp.status}): ${comp.stdout || comp.stderr}`);
          continue;
        }
        const diag = JSON.parse(comp.stdout);
        if ((diag.errors || []).length > 0) {
          record("abi", `${fxName}:compile`, false, `unexpected errors: ${JSON.stringify(diag.errors)}`);
          continue;
        }

        // 2. Execute handwritten JS consumer on BOTH node and bun
        const consumerPath = path.join(fxDir, expected.consumer || "consumer.mjs");
        const nodeRes = runCmd(nodeBin, [consumerPath, outDir], fxDir);
        const bunRes = runCmd(bunBin, [consumerPath, outDir], fxDir);

        const consumerOk =
          nodeRes.status === 0 &&
          bunRes.status === 0 &&
          nodeRes.stdout === bunRes.stdout &&
          nodeRes.stderr === "" &&
          bunRes.stderr === "";

        record(
          "abi",
          `${fxName}:consumer(node+bun)`,
          consumerOk,
          consumerOk
            ? nodeRes.stdout.trim()
            : `node(rc=${nodeRes.status},out=${JSON.stringify(nodeRes.stdout)},err=${JSON.stringify(nodeRes.stderr)}) bun(rc=${bunRes.status},out=${JSON.stringify(bunRes.stdout)},err=${JSON.stringify(bunRes.stderr)})`
        );

        // 3. Optional `bun build --minify` `#__PURE__` tree-shaking assertion
        if (expected.bundleCheck) {
          const bc = expected.bundleCheck;
          const bundleDir = path.join(tmpRoot, fxName, "bundle");
          fs.mkdirSync(bundleDir, { recursive: true });
          const entryModJs = path.join(outDir, bc.entryModule, "index.js");
          const entryFile = path.join(bundleDir, "entry.mjs");
          const outBundle = path.join(bundleDir, "bundle.min.js");

          fs.writeFileSync(
            entryFile,
            `import { ${bc.entryExport} } from ${JSON.stringify(entryModJs)};\nconsole.log(${bc.entryExport});\n`
          );

          const buildRes = runCmd(
            bunBin,
            ["build", "--minify", "--target=node", entryFile, "--outfile", outBundle],
            bundleDir
          );
          if (buildRes.status !== 0 || !fs.existsSync(outBundle)) {
            record("abi", `${fxName}:bun-build-pure`, false, `bun build failed: ${buildRes.stderr || buildRes.stdout}`);
            continue;
          }

          const bundleText = fs.readFileSync(outBundle, "utf8");
          const bundleBytes = Buffer.byteLength(bundleText, "utf8");
          const issues = [];

          if (bundleBytes > bc.maxBytes) {
            issues.push(`bundle size ${bundleBytes}B > maxBytes ${bc.maxBytes}B`);
          }
          for (const s of bc.mustContain || []) {
            if (!bundleText.includes(s)) issues.push(`missing live marker ${JSON.stringify(s)}`);
          }
          for (const s of bc.mustNotContain || []) {
            if (bundleText.includes(s)) issues.push(`dead marker leaked into bundle: ${JSON.stringify(s)}`);
          }

          // Execute minified bundle on BOTH node and bun
          const bNode = runCmd(nodeBin, [outBundle], bundleDir);
          const bBun = runCmd(bunBin, [outBundle], bundleDir);
          if (bNode.status !== 0 || bNode.stdout !== bc.expectedStdout) {
            issues.push(`node bundle exec failed: rc=${bNode.status} out=${JSON.stringify(bNode.stdout)}`);
          }
          if (bBun.status !== 0 || bBun.stdout !== bc.expectedStdout) {
            issues.push(`bun bundle exec failed: rc=${bBun.status} out=${JSON.stringify(bBun.stdout)}`);
          }

          // Control check: verify stripping `/* #__PURE__ */` actually causes dead code bloat
          let controlDetail = "";
          if (bc.verifyPureSensitivity && issues.length === 0) {
            const strippedOutDir = path.join(tmpRoot, fxName, "output-stripped");
            copyDirRecursive(outDir, strippedOutDir);
            stripPureCommentsRecursive(strippedOutDir);
            const strippedEntry = path.join(bundleDir, "entry-stripped.mjs");
            const strippedBundle = path.join(bundleDir, "bundle-stripped.min.js");
            fs.writeFileSync(
              strippedEntry,
              `import { ${bc.entryExport} } from ${JSON.stringify(path.join(strippedOutDir, bc.entryModule, "index.js"))};\nconsole.log(${bc.entryExport});\n`
            );
            const sBuild = runCmd(
              bunBin,
              ["build", "--minify", "--target=node", strippedEntry, "--outfile", strippedBundle],
              bundleDir
            );
            if (sBuild.status !== 0 || !fs.existsSync(strippedBundle)) {
              issues.push(`control stripped bun build failed: ${sBuild.stderr}`);
            } else {
              const sText = fs.readFileSync(strippedBundle, "utf8");
              const sBytes = Buffer.byteLength(sText, "utf8");
              const leakedCount = (bc.mustNotContain || []).filter((m) => sText.includes(m)).length;
              const ratio = sBytes / Math.max(bundleBytes, 1);
              if (leakedCount === 0) {
                issues.push("control check failed: stripping /* #__PURE__ */ did not retain any dead markers");
              }
              if (bc.minStrippedRatio && ratio < bc.minStrippedRatio) {
                issues.push(`control check ratio ${ratio.toFixed(1)}x < ${bc.minStrippedRatio}x`);
              }
              controlDetail = `, stripped=${sBytes}B (${ratio.toFixed(1)}x, ${leakedCount} dead markers retained)`;
            }
          }

          record(
            "abi",
            `${fxName}:bun-build-pure`,
            issues.length === 0,
            issues.length === 0
              ? `minified=${bundleBytes}B <= ${bc.maxBytes}B, 0 dead markers, node+bun ok${controlDetail}`
              : issues.join("; ")
          );
        }
      } catch (err) {
        record("abi", fxName, false, err.message);
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 3. Optional 360-Module Corpus Graph Parity (`--corpus`)
// ---------------------------------------------------------------------------
if (opts.corpus) {
  if (!opts.json) console.log("==> [corpus] 360-Module Corpus Graph Parity");
  const corpusDir = path.join(__dirname, ".vendor", "corpus");
  if (!fs.existsSync(path.join(corpusDir, ".spago", "p"))) {
    record("corpus", "graph-360", false, "missing vendored corpus (run tests/oracles/setup.sh first)");
  } else {
    try {
      const corpusFiles = [
        ...findPursFiles(path.join(corpusDir, ".spago", "p")),
        ...findPursFiles(path.join(corpusDir, "src")),
      ].map((f) => path.relative(corpusDir, f));

      const cRes = runCmd(opts.compiler, ["graph", "--json-errors", ...corpusFiles], corpusDir);
      const oRes = isDifferential
        ? runCmd(opts.oracle, ["graph", "--json-errors", ...corpusFiles], corpusDir)
        : cRes;

      if (cRes.status !== 0 || oRes.status !== 0) {
        record("corpus", "graph-360", false, `graph failed: compiler rc=${cRes.status}, oracle rc=${oRes.status}`);
      } else {
        const cGraph = normalizeGraph(JSON.parse(cRes.stdout), corpusDir);
        const oGraph = normalizeGraph(JSON.parse(oRes.stdout), corpusDir);
        const modCount = Object.keys(cGraph).length;
        const ok = deepEqualJson(cGraph, oGraph) && modCount >= 360;
        record("corpus", "graph-360", ok, `${modCount} modules matched`);
      }
    } catch (err) {
      record("corpus", "graph-360", false, err.message);
    }
  }
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;

if (opts.json) {
  console.log(
    JSON.stringify(
      {
        compiler: opts.compiler,
        oracle: opts.oracle,
        suite: opts.suite,
        passed,
        failed,
        total: results.length,
        results,
      },
      null,
      2
    )
  );
} else {
  console.log(`\nFrontend/ABI parity summary: ${passed}/${results.length} passed, ${failed} failed.`);
}

process.exit(failed === 0 ? 0 : 1);
