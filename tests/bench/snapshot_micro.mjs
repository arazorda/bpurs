/**
 * Small hot loops over compiled `backend-es` snapshots, each aimed at one optimization that the
 * real-app workloads barely exercise. Runs under Node and Bun.
 *
 *   node|bun tests/bench/snapshot_micro.mjs [--loops] OUT_DIR...
 *
 * Prints one JSON line: `{ [benchmark]: { [outDir]: median ns per call } }`. Each case and build runs
 * in its own process so different closures cannot change the JIT feedback at a call site.
 */
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const BATCH_MS = 8;
const BATCHES = 5;

const ints = (n) => Array.from({ length: n }, (_, i) => i);

/** name -> [snapshot, module => call]; `call(i)` returns a value that shows what it did. */
const BENCHES = {
  "ST.for + modify (1000)": ["STLoops02", (M) => () => {
    const ref = { value: 0 };
    M.test1(ref)(0)(1000)();
    return ref.value;
  }],
  "ST.for + if/modify (1000)": ["STLoops02", (M) => () => {
    const ref = { value: 0 };
    M.test4(ref)(0)(1000)();
    return ref.value;
  }],
  "Halogen diffWithIxE (200)": ["HalogenVDomST01", (M) => {
    const a = ints(200);
    const b = a.map((x) => x + 1);
    return () => M.diffWithIxE(a, b, (i, x, y) => x + y, () => {}, (i, y) => y).length;
  }],
  "Halogen diffWithKeyAndIxE (50)": ["HalogenVDomST01", (M) => {
    const keys = ints(50).map((i) => "k" + i);
    const old = Object.fromEntries(keys.map((k, i) => [k, i]));
    return () => M.diffWithKeyAndIxE(old, keys, (x) => x, (k, i, x) => x, () => {}, (k, i) => i).k49;
  }],
  "Record Eq (3 fields)": ["DefaultRulesEq01", (M) => {
    const a = { foo: 1, bar: "x", baz: true };
    const b = { ...a };
    return () => M.test2(a)(b);
  }],
  "Record Eq (mixed)": ["DefaultRulesEq01", (M) => {
    // Include equal pairs and a mismatch at each position in the row.
    const left = ints(256).map(foo => ({ foo, bar: "x" + (foo % 3), baz: foo % 2 === 1 }));
    const right = left.map(({ foo, bar, baz }) => ({
      foo: foo % 5 === 1 ? foo + 1 : foo,
      bar: foo % 5 === 2 ? "other" : bar,
      baz: foo % 5 === 3 ? !baz : baz,
    }));
    return i => M.test1(left[i & 255])(right[i & 255]);
  }],
  "Lens view": ["ProfunctorLenses01", (M) => {
    const rows = ints(256).map(foo => ({ foo, bar: foo + 1 }));
    return i => M.test2(rows[i & 255]);
  }],
  "Chained array appends": ["AssocArrayAppend", (M) => {
    const arrays = ints(32).map(n => ints(16).map(i => "k" + (n + i)));
    return i => {
      const xs = M.test1(arrays[i & 31]);
      return xs.length + xs[i & 63].length;
    };
  }],
  "Two lens updates": ["ProfunctorLenses01", (M) => {
    const rows = ints(256).map(foo => ({ foo, bar: foo + 1, other: foo * 2 }));
    return i => {
      const r = M.test8(rows[i & 255]);
      return r.foo + r.bar + r.other;
    };
  }],
  "Record append": ["DefaultRulesSemigroup02", (M) => {
    const rows = ints(256).map(i => ({ foo: "p" + i, bar: ["q" + i] }));
    return i => {
      const r = M.test2(rows[i & 255])(rows[(i + 7) & 255]);
      return r.foo.length + r.bar[1].length;
    };
  }],
  "Array pattern loop": ["CaseLeafTco", (M) => () => M.test1(true)([5, 6, 7]).length],
  "Maybe of an enum": ["KnownConstructors05", (M) => {
    const keys = ["foo", "bar", "baz", "qux", "zz"];
    return (i) => M.test(keys[i % 5]);
  }],
};

// Vary the trip count to prevent loop-invariant calls. Measure the entire
// public entry point, including creation and execution of the Effect thunk.
const loops = {
  ...Object.fromEntries(["stateRec", "stateFor", "stateEither", "runApp", "runPoly"].map(name => [
    name, M => i => {
      const value = M[name](300 - (i & 3));
      return name === "runApp" ? value() : value;
    },
  ])),
  eqInts: M => {
    const xs = ints(1000), ys = ints(1000);
    return i => i & 1 ? M.eqInts(xs)(ys) : M.eqInts(ys)(xs);
  },
  ...Object.fromEntries(["appendOne", "snocOne", "filteredAppend", "filteredSnoc"].map(name => [
    name, M => {
      const xs = ints(512).map(n => n - 256);
      return i => {
        const out = M[name](xs);
        return out.length + out[i & 255];
      };
    },
  ])),
};

function measureNs(call) {
  let count = 1;
  const batch = () => {
    const t = performance.now();
    let sum = 0;
    for (let i = 0; i < count; i++) sum = (sum + Number(call(i))) | 0;
    globalThis.snapshotChecksum = sum;
    return performance.now() - t;
  };
  for (let ms = batch(); ms < BATCH_MS; ms = batch()) count = Math.ceil(count * Math.min(10, (1.2 * BATCH_MS) / Math.max(ms, 0.01)));
  return median(Array.from({ length: BATCHES }, () => batch() * 1e6 / count));
}

function median(values) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

const dirs = process.argv.slice(2);
const loopMode = dirs[0] === "--loops";
if (loopMode) dirs.shift();
const cases = loopMode ? loops : BENCHES;
if (dirs[0] === "--case") {
  const [, name, dir] = dirs;
  const [moduleName, make] = loopMode ? ["OptimizerLoops", loops[name]] : ["Snapshot." + BENCHES[name][0], BENCHES[name][1]];
  const mod = await import(pathToFileURL(path.resolve(dir, moduleName, "index.js")).href);
  const call = make(mod);
  const values = [0, 1, 2, 3, 4].map(call);
  console.log(JSON.stringify({ values, ns: measureNs(call) }));
} else {
  const results = {};
  for (const name of Object.keys(cases)) {
    const samples = Object.fromEntries(dirs.map(dir => [dir, []]));
    let expected;
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < dirs.length; i++) {
        const dir = dirs[(i + round) % dirs.length];
        const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...(loopMode ? ["--loops"] : []), "--case", name, dir], { encoding: "utf8" });
        if (child.status !== 0) throw new Error(name + " / " + dir + ": " + (child.error ?? child.stderr));
        const { values, ns } = JSON.parse(child.stdout);
        const got = JSON.stringify(values);
        expected ??= got;
        if (got !== expected || !Number.isFinite(ns)) throw new Error(name + " / " + dir + " invalid result " + got + ", expected " + expected);
        samples[dir].push(ns);
      }
    }
    results[name] = Object.fromEntries(dirs.map(dir => [dir, Number(median(samples[dir]).toFixed(1))]));
  }
  console.log(JSON.stringify(results));
}
