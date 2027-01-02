#!/usr/bin/env node
/**
 * Automated Differential Oracle Harness for bpurs (Phase 0A+).
 * Runnable with BOTH `node` and `bun` with zero external dependencies.
 *
 * Sub-suites:
 *   1. graph       — Syntax/header graph parity (`purs graph --json-errors` JSON comparison)
 *   2. diagnostics — Compile diagnostic parity (`compile --json-errors` exact error/warning code + source span)
 *   3. runtime     — Runtime execution differential on BOTH `node` and `bun` (stdout/stderr/exit code vs stock purs 0.15.17)
 *   4. backend-es  — Pinned `purs-backend-es` consumption checker on candidate `corefn.json` (+ runtime parity when executable)
 *
 * Usage:
 *   node tests/oracles/run_oracle.mjs [--candidate /path/to/bpurs] [--oracle /path/to/purs]
 *                                     [--suite all|graph|diagnostics|runtime|backend-es]
 *                                     [--fixtures path] [--with-corpus-graph] [--json]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveTool } from "./resolve_tools.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8"));

function parseArgs(argv) {
  const opts = {
    oracle: resolveTool("purs", manifest.tools.purs.path, "PURS_BIN"),
    candidate: path.resolve(__dirname, "../../bpurs"),
    suite: "all",
    fixturesDir: path.join(__dirname, "fixtures"),
    withCorpusGraph: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--oracle") opts.oracle = path.resolve(argv[++i]);
    else if (arg === "--candidate") opts.candidate = path.resolve(argv[++i]);
    else if (arg === "--suite") opts.suite = argv[++i];
    else if (arg === "--fixtures") opts.fixturesDir = argv[++i];
    else if (arg === "--with-corpus-graph") opts.withCorpusGraph = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tests/oracles/run_oracle.mjs [--candidate CMD] [--oracle CMD] [--suite all|graph|diagnostics|runtime|backend-es] [--fixtures DIR] [--with-corpus-graph] [--json]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const nodeBin = resolveTool("node", manifest.tools.node.path, "NODE_BIN");
const bunBin = resolveTool("bun", manifest.tools.bun.path, "BUN_BIN");
const backendEsBin = path.join(__dirname, ".vendor", "purs-backend-es", "package", "index.js");

function findPursFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findPursFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".purs")) out.push(full);
  }
  return out.sort();
}

function listFixtures(groupDir) {
  if (!fs.existsSync(groupDir)) return [];
  return fs
    .readdirSync(groupDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const dir = path.join(groupDir, d.name);
      const expectedPath = path.join(dir, "expected.json");
      return {
        name: d.name,
        dir,
        pursFiles: findPursFiles(dir),
        expected: fs.existsSync(expectedPath) ? JSON.parse(fs.readFileSync(expectedPath, "utf8")) : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeDiagList(items, baseDir) {
  return (items || [])
    .map((d) => ({
      errorCode: d.errorCode,
      moduleName: d.moduleName ?? null,
      filename: d.filename ? path.relative(baseDir, path.resolve(baseDir, d.filename)).replace(/\\/g, "/") : null,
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
      path: entry.path ? path.relative(baseDir, path.resolve(baseDir, entry.path)).replace(/\\/g, "/") : null,
      depends: [...(entry.depends || [])].sort(),
    };
  }
  return result;
}

function deepEqualJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function runCompiler(bin, args, cwd) {
  return spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function runGraph(bin, pursFiles, baseDir) {
  const relFiles = pursFiles.map((f) => path.relative(baseDir, f));
  const res = runCompiler(bin, ["graph", "--json-errors", ...relFiles], baseDir);
  let graph = null;
  let diags = null;
  if (res.stdout && res.stdout.trim()) {
    graph = normalizeGraph(JSON.parse(res.stdout), baseDir);
  }
  if (res.stderr && res.stderr.trim()) {
    const parsed = JSON.parse(res.stderr);
    diags = {
      errors: normalizeDiagList(parsed.errors, baseDir),
      warnings: normalizeDiagList(parsed.warnings, baseDir),
    };
  }
  return { status: res.status, graph, diags, rawStdout: res.stdout, rawStderr: res.stderr };
}

function runCompile(bin, pursFiles, baseDir, outDir, codegen) {
  const relFiles = pursFiles.map((f) => path.relative(baseDir, f));
  const args = ["compile", "--json-errors", "--codegen", codegen, "-o", outDir, ...relFiles];
  const res = runCompiler(bin, args, baseDir);
  if (!res.stdout || !res.stdout.trim()) {
    throw new Error(
      `Compiler ${bin} produced empty stdout under --json-errors (rc=${res.status}, stderr=${res.stderr})`
    );
  }
  const parsed = JSON.parse(res.stdout);
  return {
    status: res.status,
    errors: normalizeDiagList(parsed.errors, baseDir),
    warnings: normalizeDiagList(parsed.warnings, baseDir),
    stderr: res.stderr,
  };
}

function runEsmOnRuntime(runtimeBin, entryJsPath, exportName, invokeEntry) {
  const url = pathToFileURL(entryJsPath).href;
  const script = invokeEntry
    ? `import(${JSON.stringify(url)}).then((m) => { if (typeof m[${JSON.stringify(exportName)}] !== "function") throw new Error("Missing export ${exportName}"); m[${JSON.stringify(exportName)}](); })`
    : `import(${JSON.stringify(url)}).then((m) => { if (!m) throw new Error("Empty module"); })`;
  const res = spawnSync(runtimeBin, ["-e", script], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

const results = [];
function record(suite, name, ok, detail) {
  results.push({ suite, name, ok, detail });
  if (!opts.json) {
    const tag = ok ? "PASS" : "FAIL";
    console.log(`  [${tag}] [${suite}] ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const passingFixtures = listFixtures(path.join(opts.fixturesDir, "passing"));
const failingFixtures = listFixtures(path.join(opts.fixturesDir, "failing"));
const warningFixtures = listFixtures(path.join(opts.fixturesDir, "warning"));

const runSuite = (name) => opts.suite === "all" || opts.suite === name;

// 1. Graph parity suite
if (runSuite("graph")) {
  if (!opts.json) console.log("==> [1/4] Syntax/Graph Parity (`purs graph --json-errors`)");
  for (const fx of [...passingFixtures, ...warningFixtures]) {
    try {
      const o = runGraph(opts.oracle, fx.pursFiles, fx.dir);
      const c = runGraph(opts.candidate, fx.pursFiles, fx.dir);
      let ok = o.status === 0 && c.status === 0 && deepEqualJson(o.graph, c.graph) && deepEqualJson(o.diags, c.diags);
      let detail = `${Object.keys(c.graph || {}).length} module(s)`;
      if (ok && fx.expected && fx.expected.expectedGraph) {
        for (const [mod, exp] of Object.entries(fx.expected.expectedGraph)) {
          if (!c.graph[mod] || !deepEqualJson(c.graph[mod].depends, [...exp.depends].sort())) {
            ok = false;
            detail = `graph mismatch against expected.json for ${mod}`;
          }
        }
      }
      if (!ok && detail.endsWith("module(s)")) {
        detail = `oracle(rc=${o.status}) != candidate(rc=${c.status})`;
      }
      record("graph", fx.name, ok, detail);
    } catch (err) {
      record("graph", fx.name, false, err.message);
    }
  }

  if (opts.withCorpusGraph) {
    const corpusDir = path.join(__dirname, ".vendor", "corpus");
    if (!fs.existsSync(path.join(corpusDir, ".spago"))) {
      record("graph", "corpus-360", false, "missing vendored corpus (run tests/oracles/setup.sh)");
    } else {
      const corpusFiles = [...findPursFiles(path.join(corpusDir, ".spago", "p")), ...findPursFiles(path.join(corpusDir, "src"))];
      const o = runGraph(opts.oracle, corpusFiles, corpusDir);
      const c = runGraph(opts.candidate, corpusFiles, corpusDir);
      const ok = o.status === 0 && c.status === 0 && deepEqualJson(o.graph, c.graph);
      record("graph", "corpus-360", ok, `${Object.keys(c.graph || {}).length} modules matched`);
    }
  }
}

// 2. Compile diagnostic parity suite
if (runSuite("diagnostics")) {
  if (!opts.json) console.log("==> [2/4] Compile Diagnostic Parity (`compile --json-errors`)");
  const diagFixtures = [...failingFixtures, ...warningFixtures];
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-oracle-diag-"));
  try {
    for (const fx of diagFixtures) {
      try {
        const oOut = path.join(tmpRoot, `oracle-${fx.name}`);
        const cOut = path.join(tmpRoot, `cand-${fx.name}`);
        const o = runCompile(opts.oracle, fx.pursFiles, fx.dir, oOut, "js");
        const c = runCompile(opts.candidate, fx.pursFiles, fx.dir, cOut, "js");

        let ok = o.status === c.status && deepEqualJson(o.errors, c.errors) && deepEqualJson(o.warnings, c.warnings);
        let detail = `rc=${c.status} errors=${c.errors.length} warnings=${c.warnings.length}`;

        if (ok && fx.expected) {
          const expErrs = normalizeDiagList(fx.expected.expectedErrors, fx.dir);
          const expWarns = normalizeDiagList(fx.expected.expectedWarnings, fx.dir);
          if (c.status !== fx.expected.expectedExitCode) {
            ok = false;
            detail = `expected rc=${fx.expected.expectedExitCode}, got ${c.status}`;
          } else if (!deepEqualJson(c.errors, expErrs)) {
            ok = false;
            detail = `errors mismatch: got ${JSON.stringify(c.errors)} vs expected ${JSON.stringify(expErrs)}`;
          } else if (!deepEqualJson(c.warnings, expWarns)) {
            ok = false;
            detail = `warnings mismatch: got ${JSON.stringify(c.warnings)} vs expected ${JSON.stringify(expWarns)}`;
          }
        } else if (!ok) {
          detail = `oracle != candidate: oracle=${JSON.stringify({ rc: o.status, errors: o.errors, warnings: o.warnings })} cand=${JSON.stringify({ rc: c.status, errors: c.errors, warnings: c.warnings })}`;
        }
        record("diagnostics", fx.name, ok, detail);
      } catch (err) {
        record("diagnostics", fx.name, false, err.message);
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// 3. Runtime execution differential suite (Node + Bun)
if (runSuite("runtime")) {
  if (!opts.json) console.log("==> [3/4] Runtime Execution Differential (Node + Bun vs stock purs 0.15.17)");
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-oracle-rt-"));
  try {
    for (const fx of passingFixtures) {
      const codegen = fx.expected?.codegen || "corefn,docs,js,sourcemaps";
      try {
        const oOut = path.join(tmpRoot, `oracle-${fx.name}`);
        const cOut = path.join(tmpRoot, `cand-${fx.name}`);
        const o = runCompile(opts.oracle, fx.pursFiles, fx.dir, oOut, codegen);
        const c = runCompile(opts.candidate, fx.pursFiles, fx.dir, cOut, codegen);

        if (o.status !== 0 || c.status !== 0) {
          record("runtime", fx.name, false, `compile failed: oracle rc=${o.status}, candidate rc=${c.status}`);
          continue;
        }
        if (!codegen.split(",").includes("js")) {
          // Verify corefn & docs artifacts exist without JS FFI
          const corefnExists = fs.existsSync(path.join(cOut, fx.expected.entryModule, "corefn.json"));
          const docsExists = fs.existsSync(path.join(cOut, fx.expected.entryModule, "docs.json"));
          record(
            "runtime",
            fx.name,
            corefnExists && docsExists,
            `codegen=${codegen} corefn=${corefnExists} docs=${docsExists} (no JS FFI required)`
          );
          continue;
        }

        const entryMod = fx.expected?.entryModule || "Main";
        const entryExport = fx.expected?.entryExport || "main";
        const invokeEntry = fx.expected?.invokeEntry !== false;
        const oEntry = path.join(oOut, entryMod, "index.js");
        const cEntry = path.join(cOut, entryMod, "index.js");

        const oNode = runEsmOnRuntime(nodeBin, oEntry, entryExport, invokeEntry);
        const cNode = runEsmOnRuntime(nodeBin, cEntry, entryExport, invokeEntry);
        const oBun = runEsmOnRuntime(bunBin, oEntry, entryExport, invokeEntry);
        const cBun = runEsmOnRuntime(bunBin, cEntry, entryExport, invokeEntry);

        let ok =
          oNode.status === 0 &&
          cNode.status === 0 &&
          oBun.status === 0 &&
          cBun.status === 0 &&
          oNode.stdout === cNode.stdout &&
          oNode.stderr === cNode.stderr &&
          oBun.stdout === cBun.stdout &&
          oBun.stderr === cBun.stderr &&
          cNode.stdout === cBun.stdout;

        let detail = `node+bun matched (${cNode.stdout.split("\n").filter(Boolean).length} lines)`;
        if (ok && fx.expected?.expectedStdout !== undefined && cNode.stdout !== fx.expected.expectedStdout) {
          ok = false;
          detail = `stdout differed from expected.json: got ${JSON.stringify(cNode.stdout)}`;
        } else if (!ok) {
          detail = `mismatch: oNode=${JSON.stringify(oNode)} cNode=${JSON.stringify(cNode)} cBun=${JSON.stringify(cBun)}`;
        }
        record("runtime", fx.name, ok, detail);
      } catch (err) {
        record("runtime", fx.name, false, err.message);
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// 4. purs-backend-es consumption checker
if (runSuite("backend-es")) {
  if (!opts.json) console.log("==> [4/4] purs-backend-es CoreFn Consumption Checker");
  if (!fs.existsSync(backendEsBin)) {
    record("backend-es", "setup", false, `missing ${backendEsBin} (run tests/oracles/setup.sh)`);
  } else {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-oracle-bes-"));
    try {
      for (const fx of passingFixtures) {
        if (fx.expected?.checkBackendEs === false) continue;
        try {
          const corefnDir = path.join(tmpRoot, `corefn-${fx.name}`);
          const esOutDir = path.join(tmpRoot, `output-es-${fx.name}`);
          const c = runCompile(opts.candidate, fx.pursFiles, fx.dir, corefnDir, "corefn");
          if (c.status !== 0) {
            record("backend-es", fx.name, false, `candidate --codegen corefn failed (rc=${c.status})`);
            continue;
          }
          // Copy foreign .js files next to corefn.json just as purs --codegen corefn does?
          // Note: stock `purs --codegen corefn` only copies foreign.js if `js` is requested OR purs-backend-es reads foreign from corefn dir?
          // Let's check: purs-backend-es copies foreign.js from source path stored in corefn.json!
          const bes = spawnSync(
            nodeBin,
            [backendEsBin, "build", "--corefn-dir", corefnDir, "--output-dir", esOutDir],
            { cwd: fx.dir, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
          );
          if (bes.status !== 0) {
            record(
              "backend-es",
              fx.name,
              false,
              `purs-backend-es build failed (rc=${bes.status}): ${(bes.stderr || bes.stdout).trim()}`
            );
            continue;
          }
          const entryMod = fx.expected?.entryModule || "Main";
          const esEntry = path.join(esOutDir, entryMod, "index.js");
          if (!fs.existsSync(esEntry)) {
            record("backend-es", fx.name, false, `missing emitted ${entryMod}/index.js`);
            continue;
          }

          if (fx.expected?.backendEsExecute !== false && fx.expected?.invokeEntry !== false) {
            const entryExport = fx.expected?.entryExport || "main";
            const rNode = runEsmOnRuntime(nodeBin, esEntry, entryExport, true);
            const rBun = runEsmOnRuntime(bunBin, esEntry, entryExport, true);
            const ok =
              rNode.status === 0 &&
              rBun.status === 0 &&
              rNode.stdout === rBun.stdout &&
              (fx.expected?.expectedStdout === undefined || rNode.stdout === fx.expected.expectedStdout);
            record(
              "backend-es",
              fx.name,
              ok,
              ok
                ? `corefn accepted & optimized ESM matched on node+bun`
                : `exec mismatch: node=${JSON.stringify(rNode)} bun=${JSON.stringify(rBun)}`
            );
          } else {
            record("backend-es", fx.name, true, `corefn accepted & emitted ${entryMod}/index.js`);
          }
        } catch (err) {
          record("backend-es", fx.name, false, err.message);
        }
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;

if (opts.json) {
  console.log(JSON.stringify({ passed, failed, total: results.length, results }, null, 2));
} else {
  console.log(`\nOracle harness summary: ${passed}/${results.length} passed, ${failed} failed.`);
}

process.exit(failed === 0 ? 0 : 1);
