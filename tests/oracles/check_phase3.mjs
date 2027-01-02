#!/usr/bin/env node
/**
 * Phase 3A/3B/3C Adversarial Type-System, Solver, Coercible, Deriving, Lint & Runtime Compat Runner.
 * Runs cleanly on BOTH `node` and `bun` with zero external dependencies.
 *
 * Usage:
 *   node tests/oracles/check_phase3.mjs [--compiler /path/to/bpurs] [--oracle /path/to/purs]
 *                                       [--suite 3a|3b|3c|all] [--json]
 *   bun  tests/oracles/check_phase3.mjs [--compiler /path/to/bpurs] [--suite all]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolveTool } from "./resolve_tools.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const phase3Root = path.join(repoRoot, "tests", "compat", "phase3");
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
const backendEsBin = path.join(__dirname, ".vendor", "purs-backend-es", "package", "index.js");

const SUITE_MAP = {
  "3a": "3a_types",
  "3b": "3b_solver",
  "3c": "3c_runtime_lint",
};

function parseArgs(argv) {
  const opts = {
    compiler: path.join(repoRoot, "bpurs"),
    oracle: resolveTool("purs", manifest.tools.purs.path, "PURS_BIN"),
    suite: "all",
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--compiler") opts.compiler = path.resolve(argv[++i]);
    else if (arg === "--oracle") opts.oracle = path.resolve(argv[++i]);
    else if (arg === "--suite") opts.suite = argv[++i];
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tests/oracles/check_phase3.mjs [--compiler PATH] [--oracle PATH] [--suite 3a|3b|3c|all] [--json]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!["3a", "3b", "3c", "all"].includes(opts.suite)) {
    throw new Error(`Invalid --suite value: ${opts.suite} (expected 3a|3b|3c|all)`);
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

function deepEqualJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function runCmd(bin, args, cwd) {
  return spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function compileCase(bin, caseDir, outDir, codegen, extraArgs) {
  const relFiles = findPursFiles(caseDir).map((f) => path.relative(caseDir, f));
  const args = [
    "compile",
    "--json-errors",
    "--codegen",
    codegen,
    "-o",
    outDir,
    ...(extraArgs || []),
    ...relFiles,
  ];
  const res = runCmd(bin, args, caseDir);
  if (!res.stdout || !res.stdout.trim()) {
    throw new Error(
      `Compiler ${bin} produced empty stdout under compile --json-errors (rc=${res.status}, stderr=${res.stderr})`
    );
  }
  const parsed = JSON.parse(res.stdout);
  return {
    status: res.status,
    errors: normalizeDiagList(parsed.errors, caseDir),
    warnings: normalizeDiagList(parsed.warnings, caseDir),
    rawStdout: res.stdout,
    rawStderr: res.stderr,
  };
}

function validateCoreFnSchema(corefnPath, expectedModule) {
  if (!fs.existsSync(corefnPath)) {
    return `missing ${corefnPath}`;
  }
  const obj = JSON.parse(fs.readFileSync(corefnPath, "utf8"));
  const requiredFields = [
    "builtWith",
    "moduleName",
    "decls",
    "exports",
    "imports",
    "foreign",
    "reExports",
    "sourceSpan",
  ];
  for (const field of requiredFields) {
    if (!(field in obj)) {
      return `${expectedModule}/corefn.json missing required field ${field}`;
    }
  }
  const joinedName = Array.isArray(obj.moduleName) ? obj.moduleName.join(".") : String(obj.moduleName);
  if (joinedName !== expectedModule) {
    return `moduleName mismatch in corefn.json: got ${joinedName}, expected ${expectedModule}`;
  }
  return null;
}

const results = [];
function record(suite, name, ok, detail) {
  results.push({ suite, name, ok, detail });
  if (!opts.json) {
    const tag = ok ? "PASS" : "FAIL";
    console.log(`  [${tag}] [${suite}] ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const selectedKeys = opts.suite === "all" ? ["3a", "3b", "3c"] : [opts.suite];
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-phase3-"));

try {
  for (const suiteKey of selectedKeys) {
    const suiteDirName = SUITE_MAP[suiteKey];
    const suiteDir = path.join(phase3Root, suiteDirName);
    if (!fs.existsSync(suiteDir)) continue;
    if (!opts.json) console.log(`==> [phase3/${suiteDirName}]`);

    const fixtures = fs
      .readdirSync(suiteDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    for (const fxName of fixtures) {
      const fxDir = path.join(suiteDir, fxName);
      const expPath = path.join(fxDir, "expected.json");
      if (!fs.existsSync(expPath)) {
        record(suiteDirName, fxName, false, "missing expected.json");
        continue;
      }
      const expected = JSON.parse(fs.readFileSync(expPath, "utf8"));

      for (const testCase of expected.cases || []) {
        const caseLabel = `${fxName}:${testCase.name}`;
        const caseDir = testCase.subdir ? path.join(fxDir, testCase.subdir) : fxDir;
        const codegen = testCase.codegen || "js";
        const cOutDir = path.join(tmpRoot, "cand", suiteDirName, fxName, testCase.name);
        const oOutDir = path.join(tmpRoot, "oracle", suiteDirName, fxName, testCase.name);

        try {
          // 1. Compile & validate diagnostics (exit code, error/warning codes + 1-indexed spans)
          const actual = compileCase(opts.compiler, caseDir, cOutDir, codegen, testCase.extraArgs);
          const diffs = [];

          if (actual.status !== testCase.expectedExitCode) {
            diffs.push(`rc=${actual.status} (expected ${testCase.expectedExitCode})`);
          }
          const expErrs = normalizeDiagList(testCase.expectedErrors || [], caseDir);
          const expWarns = normalizeDiagList(testCase.expectedWarnings || [], caseDir);
          if (!deepEqualJson(actual.errors, expErrs)) {
            diffs.push(
              `errors mismatch: got ${JSON.stringify(actual.errors)} expected ${JSON.stringify(expErrs)}`
            );
          }
          if (!deepEqualJson(actual.warnings, expWarns)) {
            diffs.push(
              `warnings mismatch: got ${JSON.stringify(actual.warnings)} expected ${JSON.stringify(expWarns)}`
            );
          }

          let oracle = null;
          if (diffs.length === 0 && isDifferential) {
            oracle = compileCase(opts.oracle, caseDir, oOutDir, codegen, testCase.extraArgs);
            if (
              actual.status !== oracle.status ||
              !deepEqualJson(actual.errors, oracle.errors) ||
              !deepEqualJson(actual.warnings, oracle.warnings)
            ) {
              diffs.push(
                `diverged from oracle ${opts.oracle}: oracle=${JSON.stringify({
                  rc: oracle.status,
                  errors: oracle.errors,
                  warnings: oracle.warnings,
                })}`
              );
            }
          }

          record(
            suiteDirName,
            `${caseLabel}:compile`,
            diffs.length === 0,
            diffs.length === 0
              ? `rc=${actual.status} err=${actual.errors.length} warn=${actual.warnings.length}`
              : diffs.join("; ")
          );

          if (diffs.length > 0 || actual.status !== 0) {
            continue;
          }

          // 2. Runtime execution parity on BOTH Node and Bun (when runnable consumer is present)
          if (testCase.consumer && codegen.split(",").includes("js")) {
            const consumerPath = path.join(caseDir, testCase.consumer);
            const nodeRes = runCmd(nodeBin, [consumerPath, cOutDir], caseDir);
            const bunRes = runCmd(bunBin, [consumerPath, cOutDir], caseDir);
            const rtIssues = [];

            if (nodeRes.status !== 0 || nodeRes.stderr !== "") {
              rtIssues.push(
                `node failed (rc=${nodeRes.status}, out=${JSON.stringify(nodeRes.stdout)}, err=${JSON.stringify(nodeRes.stderr)})`
              );
            }
            if (bunRes.status !== 0 || bunRes.stderr !== "") {
              rtIssues.push(
                `bun failed (rc=${bunRes.status}, out=${JSON.stringify(bunRes.stdout)}, err=${JSON.stringify(bunRes.stderr)})`
              );
            }
            if (rtIssues.length === 0 && nodeRes.stdout !== bunRes.stdout) {
              rtIssues.push(
                `node/bun stdout mismatch: node=${JSON.stringify(nodeRes.stdout)} bun=${JSON.stringify(bunRes.stdout)}`
              );
            }
            if (
              rtIssues.length === 0 &&
              testCase.expectedStdout !== undefined &&
              nodeRes.stdout !== testCase.expectedStdout
            ) {
              rtIssues.push(
                `stdout mismatch: got ${JSON.stringify(nodeRes.stdout)} expected ${JSON.stringify(testCase.expectedStdout)}`
              );
            }
            if (rtIssues.length === 0 && isDifferential) {
              const oNode = runCmd(nodeBin, [consumerPath, oOutDir], caseDir);
              const oBun = runCmd(bunBin, [consumerPath, oOutDir], caseDir);
              if (
                oNode.status !== 0 ||
                oBun.status !== 0 ||
                nodeRes.stdout !== oNode.stdout ||
                bunRes.stdout !== oBun.stdout
              ) {
                rtIssues.push(
                  `runtime diverged from oracle: oracleNode=${JSON.stringify(oNode.stdout)} candNode=${JSON.stringify(nodeRes.stdout)}`
                );
              }
            }

            record(
              suiteDirName,
              `${caseLabel}:runtime(node+bun)`,
              rtIssues.length === 0,
              rtIssues.length === 0 ? nodeRes.stdout.trim() : rtIssues.join("; ")
            );
          }

          // 3. CoreFn + optional purs-backend-es consumption check
          if (testCase.corefnCheck) {
            const cf = testCase.corefnCheck;
            const cfOutDir = codegen.split(",").includes("corefn")
              ? cOutDir
              : path.join(tmpRoot, "corefn", suiteDirName, fxName, testCase.name);

            const cfIssues = [];
            if (cfOutDir !== cOutDir) {
              const cfComp = compileCase(opts.compiler, caseDir, cfOutDir, "corefn", testCase.extraArgs);
              if (cfComp.status !== 0 || cfComp.errors.length > 0) {
                cfIssues.push(`--codegen corefn failed (rc=${cfComp.status})`);
              }
            }

            if (cfIssues.length === 0) {
              for (const modName of cf.modules || ["Main"]) {
                const err = validateCoreFnSchema(path.join(cfOutDir, modName, "corefn.json"), modName);
                if (err) cfIssues.push(err);
              }
            }

            let besDetail = "";
            if (cfIssues.length === 0) {
              if (fs.existsSync(backendEsBin)) {
                const esOutDir = path.join(tmpRoot, "backend-es", suiteDirName, fxName, testCase.name);
                const bes = runCmd(
                  nodeBin,
                  [backendEsBin, "build", "--corefn-dir", cfOutDir, "--output-dir", esOutDir],
                  caseDir
                );
                if (bes.status !== 0) {
                  cfIssues.push(
                    `purs-backend-es build failed (rc=${bes.status}): ${(bes.stderr || bes.stdout).trim()}`
                  );
                } else {
                  for (const modName of cf.modules || ["Main"]) {
                    if (!fs.existsSync(path.join(esOutDir, modName, "index.js"))) {
                      cfIssues.push(`purs-backend-es did not emit ${modName}/index.js`);
                    }
                  }
                  if (cfIssues.length === 0 && cf.consumer) {
                    const consumerPath = path.join(caseDir, cf.consumer);
                    const bNode = runCmd(nodeBin, [consumerPath, esOutDir], caseDir);
                    const bBun = runCmd(bunBin, [consumerPath, esOutDir], caseDir);
                    if (
                      bNode.status !== 0 ||
                      bBun.status !== 0 ||
                      bNode.stdout !== bBun.stdout ||
                      bNode.stderr !== "" ||
                      bBun.stderr !== "" ||
                      (cf.expectedStdout !== undefined && bNode.stdout !== cf.expectedStdout)
                    ) {
                      cfIssues.push(
                        `purs-backend-es runtime failed: node(rc=${bNode.status},out=${JSON.stringify(bNode.stdout)},err=${JSON.stringify(bNode.stderr)}) bun(rc=${bBun.status},out=${JSON.stringify(bBun.stdout)},err=${JSON.stringify(bBun.stderr)})`
                      );
                    }
                  }
                  besDetail = ", purs-backend-es build+exec(node+bun) ok";
                }
              } else {
                besDetail = ", purs-backend-es skipped (.vendor/ not installed)";
              }
            }

            record(
              suiteDirName,
              `${caseLabel}:corefn+backend-es`,
              cfIssues.length === 0,
              cfIssues.length === 0
                ? `${(cf.modules || ["Main"]).length} corefn.json validated${besDetail}`
                : cfIssues.join("; ")
            );
          }
        } catch (err) {
          record(suiteDirName, caseLabel, false, err.message);
        }
      }
    }
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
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
  console.log(`\nPhase 3 parity summary: ${passed}/${results.length} passed, ${failed} failed.`);
}

process.exit(failed === 0 ? 0 : 1);
