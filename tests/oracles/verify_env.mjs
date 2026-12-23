#!/usr/bin/env node
/**
 * Verifies local toolchain pins (SHA-256, byte size, version, git commit),
 * vendored oracle pins (purs-backend-es, test-snapshots, package-set, corpus),
 * and empirically probes purs 0.15.17's Unicode 17.0.0 GeneralCategory tables.
 *
 * Usage:
 *   node tests/oracles/verify_env.mjs [--skip-vendor]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(__dirname, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const skipVendor = process.argv.includes("--skip-vendor");

let failures = 0;
function pass(msg) {
  console.log(`  [PASS] ${msg}`);
}
function fail(msg) {
  console.error(`  [FAIL] ${msg}`);
  failures++;
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function parseCodePoint(cpStr) {
  return String.fromCodePoint(parseInt(cpStr.replace(/^U\+/i, ""), 16));
}

console.log("==> Verifying local toolchain digests against tests/oracles/manifest.json");
const toolChecks = [
  ["purs", manifest.tools.purs.path, manifest.tools.purs.sizeBytes, manifest.tools.purs.sha256],
  ["spago", manifest.tools.spago.path, manifest.tools.spago.sizeBytes, manifest.tools.spago.sha256],
  ["node", manifest.tools.node.path, manifest.tools.node.sizeBytes, manifest.tools.node.sha256],
  ["bun", manifest.tools.bun.path, manifest.tools.bun.sizeBytes, manifest.tools.bun.sha256],
  ["blood", manifest.tools.blood.path, manifest.tools.blood.sizeBytes, manifest.tools.blood.sha256],
  ["blood-ml", manifest.tools.bloodMl.binaryPath, manifest.tools.bloodMl.sizeBytes, manifest.tools.bloodMl.sha256],
];

for (const [name, binPath, expectedSize, expectedSha] of toolChecks) {
  if (!fs.existsSync(binPath)) {
    fail(`${name}: missing at ${binPath}`);
    continue;
  }
  const real = fs.realpathSync(binPath);
  const stat = fs.statSync(real);
  const sha = sha256File(real);
  if (stat.size !== expectedSize || sha !== expectedSha) {
    fail(`${name}: mismatch (size=${stat.size} expected=${expectedSize}, sha=${sha} expected=${expectedSha})`);
  } else {
    pass(`${name}: size=${stat.size} sha256=${sha.slice(0, 16)}...`);
  }
}

// Verify blood-ml git commit
const bmlGit = spawnSync("git", ["-C", manifest.tools.bloodMl.repoPath, "rev-parse", "HEAD"], { encoding: "utf8" });
if (bmlGit.status === 0 && bmlGit.stdout.trim() === manifest.tools.bloodMl.gitCommit) {
  pass(`blood-ml git HEAD = ${manifest.tools.bloodMl.gitCommit}`);
} else {
  fail(`blood-ml git HEAD mismatch: got ${(bmlGit.stdout || "").trim()}, expected ${manifest.tools.bloodMl.gitCommit}`);
}

console.log(`==> Empirically verifying purs 0.15.17 Unicode ${manifest.unicode.version} lexing boundary`);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-unicode-probe-"));
try {
  const pursBin = manifest.tools.purs.path;
  const runProbe = (src) => {
    const file = path.join(tmpDir, "Probe.purs");
    const out = path.join(tmpDir, "out");
    fs.rmSync(out, { recursive: true, force: true });
    fs.writeFileSync(file, src, "utf8");
    return spawnSync(pursBin, ["compile", file, "-o", out], { encoding: "utf8" }).status;
  };

  for (const p of manifest.unicode.probes.mustAcceptIdentStartLl) {
    const ch = parseCodePoint(p.codePoint);
    const rc = runProbe(`module Probe where\n${ch} = 1\n`);
    if (rc === 0) pass(`accept Ll identStart ${p.codePoint} (Unicode ${p.addedIn})`);
    else fail(`expected purs to accept ${p.codePoint} (Unicode ${p.addedIn}), rc=${rc}`);
  }

  for (const p of manifest.unicode.probes.mustAcceptIdentTailLo) {
    const ch = parseCodePoint(p.codePoint);
    const rc = runProbe(`module Probe where\na${ch} = 1\n`);
    if (rc === 0) pass(`accept Lo identTail ${p.codePoint} (Unicode ${p.addedIn})`);
    else fail(`expected purs to accept tail ${p.codePoint} (Unicode ${p.addedIn}), rc=${rc}`);
  }

  for (const p of manifest.unicode.probes.mustRejectUnassignedIn17_0) {
    const ch = parseCodePoint(p.codePoint);
    const rc = runProbe(`module Probe where\na${ch} = 1\n`);
    if (rc !== 0) pass(`reject unassigned ${p.codePoint} (${p.reason})`);
    else fail(`expected purs to reject ${p.codePoint}, got rc=0`);
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

if (!skipVendor) {
  console.log("==> Verifying vendored oracles in tests/oracles/.vendor/");
  const vendorDir = path.join(__dirname, ".vendor");
  const besBin = path.join(vendorDir, "purs-backend-es", "package", "index.js");
  if (fs.existsSync(besBin)) {
    const r = spawnSync("node", [besBin, "--version"], { encoding: "utf8" });
    const ver = `${r.stdout || ""}${r.stderr || ""}`.trim();
    if (r.status === 0 && ver.includes(manifest.pursBackendEs.version)) {
      pass(`purs-backend-es CLI version = ${ver}`);
    } else {
      fail(`purs-backend-es CLI check failed: rc=${r.status} out=${ver} err=${r.stderr}`);
    }
  } else {
    fail(`missing ${besBin} (run tests/oracles/setup.sh first)`);
  }

  const repoDir = path.join(vendorDir, "purescript-backend-optimizer");
  const snapDir = path.join(repoDir, manifest.pursBackendEs.snapshotsSubdir);
  const rev = spawnSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf8" });
  if (rev.status === 0 && rev.stdout.trim() === manifest.pursBackendEs.gitCommit && fs.existsSync(snapDir)) {
    const snapCount = fs.readdirSync(snapDir).length;
    pass(`purescript-backend-optimizer @ ${manifest.pursBackendEs.gitCommit.slice(0, 12)} (${snapCount} snapshot entries)`);
  } else {
    fail(`purescript-backend-optimizer pin check failed`);
  }

  const pkgSetPath = path.join(vendorDir, `package-set-${manifest.packageSet.version}.json`);
  if (fs.existsSync(pkgSetPath) && sha256File(pkgSetPath) === manifest.packageSet.sha256) {
    pass(`package-set-${manifest.packageSet.version}.json sha256 verified`);
  } else {
    fail(`package-set-${manifest.packageSet.version}.json missing or digest mismatch`);
  }

  const corpusLock = path.join(vendorDir, "corpus", "spago.lock");
  if (fs.existsSync(corpusLock) && sha256File(corpusLock) === manifest.packageSet.corpus.spagoLockSha256) {
    pass(`corpus spago.lock sha256 verified`);
  } else {
    fail(`corpus spago.lock missing or digest mismatch`);
  }
}

if (failures > 0) {
  console.error(`\nEnvironment verification FAILED (${failures} failures).`);
  process.exit(1);
}
console.log("\nAll environment & oracle pins verified.");
