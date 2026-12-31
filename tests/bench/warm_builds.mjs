// Measure a dependency edit, daemon round trips and retained workspaces on
// the pinned Spago project. All sources we change and all outputs are temporary.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { spagoSources } from "../ecosystem/spago_sources.mjs";

const compiler = path.resolve(process.argv[2] ?? "./bpurs");
const root = fileURLToPath(new URL("../ecosystem/.vendor/spago-src/", import.meta.url));
const globs = spagoSources(root).map(g => path.join(root, g));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "bpurs-warm-"));
const port = ["--port-file", path.join(cwd, "port")];
const source = ".spago/p/probe-1/src/Probe.purs";
const targets = ["-g", "js,sourcemaps,corefn,docs", "--source-globs-file", "inputs"];
const median = xs => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const write = (name, text) => fs.writeFileSync(path.join(cwd, name), text + "\n");
const archiveBytes = () => {
  const dir = path.join(cwd, ".cache/bpurs");
  return fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
};

function run(args) {
  const start = performance.now();
  const r = spawnSync(compiler, args, { cwd, encoding: "utf8", maxBuffer: 64 << 20, timeout: 60000 });
  const ms = +(performance.now() - start).toFixed(2);
  if (r.error) throw r.error;
  assert.equal(r.status, 0, r.stderr.slice(-1000));
  return { ms, compiled: (r.stderr.match(/\] Compiling /g) ?? []).length, stdout: r.stdout };
}

function build(command, output) {
  const { ms, compiled } = run([...command, ...targets, "-o", output]);
  return { ms, compiled };
}

let server;
try {
  fs.mkdirSync(path.dirname(path.join(cwd, source)), { recursive: true });
  write("inputs", [...globs, source, "Leaf.purs"].join("\n"));
  write(source, "module Probe where\nx = 1");
  const edit = i => write("Leaf.purs", "module Leaf where\nimport Probe (x)\ny = x\nz = " + i);
  edit(0);
  const publish = build(["compile"], "first");
  const hit = build(["compile"], "second");
  const bytes = archiveBytes();
  write(source, "module Probe where\nx = 2");
  const changed = build(["compile"], "third");
  const addedBytes = archiveBytes() - bytes;
  server = spawn(compiler, ["daemon", "start", "--port", "0", ...port], { cwd, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; i < 500 && !fs.existsSync(port[1]); i++) await delay(20);
  const cmd = ["daemon", "compile", ...port];
  const memory = [];
  for (const output of ["a", "b", "c", "d"]) {
    build(cmd, output);
    const s = JSON.parse(run(["daemon", "status", ...port]).stdout);
    const rss = spawnSync("ps", ["-o", "rss=", "-p", String(server.pid)], { encoding: "utf8" });
    memory.push({ workspaces: s.cached_workspaces, modules: s.cached_modules, sources: s.cached_sources,
      cacheBytes: s.cache_weight_bytes, rssKiB: rss.status === 0 ? Number(rss.stdout) : null });
  }
  const noop = [], edits = [];
  for (let i = 1; i <= 18; i++) {
    const idle = build(cmd, "d");
    edit(i);
    const busy = build(cmd, "d");
    assert.equal(idle.compiled, 0);
    assert.equal(busy.compiled, 1);
    if (i > 3) { noop.push(idle.ms); edits.push(busy.ms); }
  }
  console.log(JSON.stringify({ publish, hit, changed, addedBytes, memory,
    noopMs: median(noop), editMs: median(edits) }, null, 2));
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    const stopped = spawnSync(compiler, ["daemon", "stop", ...port], { cwd, timeout: 5000 });
    if (stopped.status !== 0) server.kill();
    await done;
  }
  fs.rmSync(cwd, { recursive: true, force: true });
}
