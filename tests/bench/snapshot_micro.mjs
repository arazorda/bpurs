/**
 * Small hot loops over compiled `backend-es` snapshots, each aimed at one optimization that the
 * real-app workloads barely exercise. Runs under Node and Bun.
 *
 *   node|bun tests/bench/snapshot_micro.mjs OUT_DIR...
 *
 * Prints one JSON line: `{ [benchmark]: { [outDir]: best ns per call } }`. The best of several
 * batches is the figure least disturbed by a busy machine. The compiled outputs must agree.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

const BATCH_MS = 20;
const BATCHES = 7;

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

function bestNs(call) {
  let count = 1;
  const batch = () => {
    const t = performance.now();
    let sum = 0;
    for (let i = 0; i < count; i++) sum = (sum + Number(call(i))) | 0;
    globalThis.snapshotChecksum = sum;
    return performance.now() - t;
  };
  for (let ms = batch(); ms < BATCH_MS; ms = batch()) count = Math.ceil(count * Math.min(10, (1.2 * BATCH_MS) / Math.max(ms, 0.01)));
  let best = Infinity;
  for (let i = 0; i < BATCHES; i++) best = Math.min(best, batch());
  return (best / count) * 1e6;
}

const dirs = process.argv.slice(2);
const results = {};
for (const [name, [snapshot, make]] of Object.entries(BENCHES)) {
  results[name] = {};
  let expected;
  for (const dir of dirs) {
    const M = await import(pathToFileURL(path.resolve(dir, "Snapshot." + snapshot, "index.js")).href);
    const call = make(M);
    const got = JSON.stringify([0, 1, 2, 3, 4].map(call));
    expected ??= got;
    if (got !== expected) throw new Error(`${name}: ${dir} returned ${got}, expected ${expected}`);
    results[name][dir] = Number(bestNs(call).toFixed(1));
  }
}
console.log(JSON.stringify(results));
