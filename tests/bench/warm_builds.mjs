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
import { daemonClient } from "../daemon_client.mjs";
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

function run(args, measure = false) {
  const start = performance.now();
  const isMac = process.platform === "darwin";
  const isLinux = process.platform === "linux" && fs.existsSync("/usr/bin/time");
  const timed = measure && (isMac || isLinux);
  const timeFile = timed && isLinux ? path.join(cwd, `time-${Math.random().toString(36).slice(2)}.txt`) : null;
  try {
    const timeArgs = isMac ? ["-l", compiler, ...args] : ["-v", "-o", timeFile, compiler, ...args];
    const r = spawnSync(timed ? "/usr/bin/time" : compiler, timed ? timeArgs : args, { cwd, encoding: "utf8", maxBuffer: 64 << 20, timeout: 60000 });
    const ms = +(performance.now() - start).toFixed(2);
    if (r.error) throw r.error;
    assert.equal(r.status, 0, r.stderr.slice(-1000));
    let peakBytes = null;
    if (timed && isMac) {
      peakBytes = Number(r.stderr.match(/(\d+)\s+maximum resident set size/)?.[1]);
    } else if (timed && timeFile && fs.existsSync(timeFile)) {
      const kbytes = fs.readFileSync(timeFile, "utf8").match(/Maximum resident set size \(kbytes\):\s*(\d+)/)?.[1];
      if (kbytes) peakBytes = Number(kbytes) * 1024;
    }
    return { ms, peakBytes, compiled: (r.stderr.match(/\] Compiling /g) ?? []).length, stdout: r.stdout };
  } finally {
    if (timeFile) fs.rmSync(timeFile, { force: true });
  }
}

function build(command, output) {
  const { ms, compiled } = run([...command, ...targets, "-o", output]);
  return { ms, compiled };
}

let server, client;
try {
  fs.mkdirSync(path.dirname(path.join(cwd, source)), { recursive: true });
  write("inputs", [...globs, source, "Leaf.purs"].join("\n"));
  write(source, "module Probe where\nx = 1");
  const edit = i => write("Leaf.purs", "module Leaf where\nimport Probe (x)\ny = x\nz = " + i);
  edit(0);
  const cold = [];
  for (let i = 0; i < 4; i++) {
    const dir = "cold";
    const { ms, compiled, peakBytes } = run(["compile", "--no-cache", ...targets, "-o", dir], true);
    if (i > 0) cold.push({ ms, compiled, peakBytes });
    fs.rmSync(path.join(cwd, dir), { recursive: true });
  }
  const publish = build(["compile"], "first");
  const restores = [];
  for (let i = 0; i < 3; i++) {
    const output = "hit";
    restores.push(run(["compile", ...targets, "-o", output], true));
    fs.rmSync(path.join(cwd, output), { recursive: true });
  }
  const hit = { ms: median(restores.map(r => r.ms)), compiled: restores[0].compiled,
    peakBytes: restores.every(r => r.peakBytes != null) ? Math.max(...restores.map(r => r.peakBytes)) : null };
  assert.ok(restores.every(r => r.compiled === hit.compiled));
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
  client = daemonClient(compiler, cwd, port);
  const roundtrip = async (expected = true) => {
    const reply = await client.request([...targets, "-o", "d"]);
    assert.equal(reply.ok, expected, reply.error || reply.stderr);
    return reply;
  };
  const noop = [], edits = [];
  for (let i = 1; i <= 18; i++) {
    const idle = await roundtrip();
    edit(i);
    const busy = await roundtrip();
    assert.equal(idle.compiled, 0);
    assert.equal(busy.compiled, 1);
    if (i > 3) { noop.push(idle.ms); edits.push(busy.ms); }
  }
  // Measure publication separately so the directory scan stays outside
  // the latency trials. A leaf edit should replace one page plus the root.
  const manifest = () => {
    const root = path.join(cwd, "d");
    const files = fs.readdirSync(root).filter(f => f === "bpurs-manifest.bin" || f.startsWith("bpurs-page-"));
    return new Map(files.map(f => [f, fs.statSync(path.join(root, f), { bigint: true })]));
  };
  const before = manifest();
  edit(19);
  assert.equal((await roundtrip()).compiled, 1);
  const after = manifest();
  const replaced = [...after].filter(([name, stat]) => before.get(name)?.ino !== stat.ino);
  const bytesOf = entries => entries.reduce((size, [, stat]) => size + Number(stat.size), 0);
  const manifestBytes = bytesOf([...after]);
  const editedBytes = bytesOf(replaced);
  assert.equal(before.size, after.size);
  assert.equal(replaced.length, 2);
  assert.ok(replaced.some(([f]) => f === "bpurs-manifest.bin"));
  const imports = [], packages = [], errors = [], fixes = [], afterFix = [];
  for (let i = 0; i < 12; i++) {
    write("Leaf.purs", "module Leaf where\nz = " + i);
    const removed = await roundtrip();
    edit(20 + i);
    const added = await roundtrip();
    write(source, "module Probe where\nx = " + (i + 3));
    const dependency = await roundtrip();
    write("Leaf.purs", "module Leaf where\nimport Probe (x)\ny = x\nz :: Int\nz = true");
    const error = await roundtrip(false);
    edit(40 + i);
    const fixed = await roundtrip();
    const idle = await roundtrip();
    assert.equal(removed.compiled, 1);
    assert.equal(added.compiled, 1);
    assert.equal(dependency.compiled, 2);
    assert.equal(error.errors, 1);
    assert.equal(fixed.compiled, 1);
    assert.equal(idle.compiled, 0);
    if (i >= 3) {
      imports.push(added.ms, removed.ms);
      packages.push(dependency.ms);
      errors.push(error.ms);
      fixes.push(fixed.ms);
      afterFix.push(idle.ms);
    }
  }
  const status = JSON.parse(run(["daemon", "status", ...port]).stdout);
  console.log(JSON.stringify({ cold, publish, hit, changed, addedBytes, manifestBytes, editedBytes,
    memory, watchedOutputs: status.watched_outputs, watchedInputs: status.watched_inputs,
    importMs: median(imports), packageMs: median(packages), errorMs: median(errors),
    fixMs: median(fixes), afterFixMs: median(afterFix),
    noopMs: median(noop), editMs: median(edits) }, null, 2));
} finally {
  const closed = client?.close().catch(error => error);
  if (server && server.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    const stopped = spawnSync(compiler, ["daemon", "stop", ...port], { cwd, timeout: 5000 });
    if (stopped.status !== 0) server.kill();
    await done;
  }
  fs.rmSync(cwd, { recursive: true, force: true });
  const closeError = await closed;
  if (closeError) throw closeError;
}
