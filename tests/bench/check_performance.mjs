#!/usr/bin/env node
// Run separately from correctness tests so concurrent sanitizers do not
// contaminate wall time. Use the pinned sources and a stripped release build.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const compiler = path.resolve(process.argv[2] ?? "./bpurs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-budget-"));
const MiB = 1024 * 1024;
const failures = [];
function budget(name, measured, max) {
  const passed = Number.isFinite(measured) && measured >= 0 && measured <= max;
  console.log(passed ? "PASS" : "FAIL", name, measured, "limit", max);
  if (!passed) failures.push(name);
}
function median(values) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

try {
  const bench = JSON.parse(execFileSync(process.execPath, [path.join(here, "warm_builds.mjs"), compiler],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  const { cold, publish, hit, changed, memory } = bench;
  if (cold.length !== 3 || cold.some(r => r.compiled !== 1032) || publish.compiled !== 1032 ||
      hit.compiled !== 120 || changed.compiled !== 121 || memory.length !== 4 || !(bench.addedBytes > 0)) {
    throw Error("Unexpected corpus, warm cache or module reuse counts " + JSON.stringify(bench));
  }
  budget("Four-target cold build (ms)", median(cold.map(r => r.ms)), 900);
  budget("Fresh-output restore (ms)", hit.ms, 700);
  budget("Leaf manifest bytes rewritten", bench.editedBytes, 96 * 1024);
  budget("Package edit archive growth (bytes)", bench.addedBytes, 8192);
  if (process.platform === "darwin") {
    const limit = execFileSync("/bin/sh", ["-c", "ulimit -n"], { encoding: "utf8" }).trim();
    if ((limit === "unlimited" || Number(limit) >= 16384) && bench.watchedInputs !== 1032) {
      throw Error("Expected input watches for all 1032 sources, got " + bench.watchedInputs);
    }
  } else if (process.platform === "linux" && fs.existsSync("/proc/sys/fs/inotify/max_user_watches")) {
    const limit = Number(fs.readFileSync("/proc/sys/fs/inotify/max_user_watches", "utf8").trim());
    if (limit >= 16384 && bench.watchedInputs !== 1032) {
      throw Error("Expected input watches for all 1032 sources, got " + bench.watchedInputs);
    }
  }
  if (hit.peakBytes != null) {
    budget("Peak restore RSS (MiB)", hit.peakBytes / MiB, 210);
  }
  if (cold.every(r => r.peakBytes != null)) {
    budget("Peak cold RSS (MiB)", Math.max(...cold.map(r => r.peakBytes)) / MiB, 280);
  }
  budget("Retained daemon RSS (MiB)", Math.max(...memory.map(r => r.rssKiB || Infinity)) / 1024, 400);
  budget("Daemon cache weight (MiB)", Math.max(...memory.map(r => r.cacheBytes)) / MiB, 64);
  const idleLimit = bench.watchedInputs === 1032 ? 1 : 5;
  budget("Persistent no-op (ms)", bench.noopMs, idleLimit);
  budget("Persistent import edit (ms)", bench.importMs, 10);
  budget("Persistent package edit (ms)", bench.packageMs, 10);
  budget("Persistent type error (ms)", bench.errorMs, 10);
  budget("Persistent error recovery (ms)", bench.fixMs, 10);
  budget("First idle request after recovery (ms)", bench.afterFixMs, idleLimit);
  budget("Persistent leaf edit (ms)", bench.editMs, 10);

  const report = path.join(tmp, "parity.json");
  execFileSync(process.execPath, [path.join(here, "backend_es_parity.mjs"), "--compiler", compiler,
    "--runs", "3", "--out", report, "--md-out", path.join(tmp, "parity.md")], { stdio: "inherit" });
  const { tools, snapshots, realApp } = JSON.parse(fs.readFileSync(report, "utf8"));
  const { bpurs, purs } = realApp.modes;
  budget("Stripped binary (MiB)", tools.bpursSizeBytes / MiB, 7.25);
  budget("Application minified JS (bytes)", bpurs.realAppBundleMinBytes, 27500);
  for (const engine of ["node", "bun"]) {
    const metric = engine + "SteadyMedianUs";
    for (const workload of ["Combined", "OrderedCollections"]) {
      const ratio = bpurs[metric][workload] / purs[metric][workload];
      budget(engine + " " + workload + " time relative to purs", ratio, 0.75);
    }
  }
  for (const [name, maxRatio] of [
    ["ST.for + modify (1000)", 1.0],
    ["ST.for + if/modify (1000)", 1.0],
    ["Halogen diffWithIxE (200)", 1.0],
    ["Halogen diffWithKeyAndIxE (50)", 1.5],
    ["Maybe of an enum", 1.5],
  ]) {
    const ns = snapshots.micro.node[name];
    budget(`node micro ${name} vs backend-es`, ns.bpurs / ns.bes_default, maxRatio);
  }
  if (failures.length) throw Error("Performance budgets exceeded for " + failures.join(", "));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
