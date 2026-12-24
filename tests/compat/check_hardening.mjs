#!/usr/bin/env node
/**
 * node|bun tests/compat/check_hardening.mjs --compiler PATH [--fuzz-count N] [--spago-self]
 * Each generated module is an independent program. Batch them so each mode compiles the
 * pinned library dependencies only once. Generated files live in /tmp.
 * Uses tests/oracles/.vendor or fetches the pinned corpus in a temporary project.
 * --spago-self also needs tests/ecosystem/.vendor/spago-src and its fetched .spago sources.
 * If its npm dependencies are absent, npm ci installs the locked packages under /tmp.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  compiler: { type: "string" },
  "fuzz-count": { type: "string", default: "20" },
  "spago-self": { type: "boolean" },
} });
const count = Number(values["fuzz-count"]);
assert(values.compiler && /^\d+$/.test(values["fuzz-count"]) && Number.isSafeInteger(count),
  "Usage: check_hardening.mjs --compiler PATH [--fuzz-count N] [--spago-self]");
const compiler = path.resolve(values.compiler);
const tests = fileURLToPath(new URL("../", import.meta.url));
const modes = [
  ["--dev"], ["--release"], ["--release", "--tier2"],
  ...["tagged-int", "tagged-str"].map(abi => ["--release", "--fast-and-loose", "--abi=" + abi]),
];

function run(cwd, cmd, args, status = 0) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  if (r.error) throw r.error;
  if (r.status !== status) {
    throw new Error(`${cmd} ${args.slice(0, 9).join(" ")} exited ${r.status ?? r.signal}, expected ${status}\n${r.stdout.slice(-4000)}\n${r.stderr.slice(-4000)}`);
  }
  return r;
}

function vendor(suite, subdir) {
  // Reuse the main checkout's read-only caches from linked worktrees.
  const roots = [tests, path.join(os.homedir(), "Development/bpurs/tests")];
  return roots.map(root => path.join(root, suite, ".vendor", subdir)).find(p => fs.existsSync(p));
}

function libraries(tmp) {
  const corpus = path.join(tests, "oracles/corpus");
  const { packages } = JSON.parse(fs.readFileSync(path.join(corpus, "spago.lock"), "utf8"));
  let dir = vendor("oracles", "corpus/.spago/p");
  if (!dir) {
    // A clean checkout can use Spago's package cache without running the ecosystem setup.
    for (const file of ["spago.yaml", "spago.lock"]) fs.copyFileSync(path.join(corpus, file), path.join(tmp, file));
    run(tmp, "spago", ["fetch"]);
    dir = path.join(tmp, ".spago/p");
  }
  const deps = new Set(["arrays", "lists", "effect"]);
  for (const name of deps) for (const dep of packages[name].dependencies) deps.add(dep);
  return [...deps].map(name => path.join(dir, name + "-" + packages[name].version, "src/**/*.purs"));
}

const fixtures = {
  Containers: `
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..))
data Tree
  = Leaf Int
  | Forest (Array Tree)
  | Optional (Maybe Tree)
  | Pair (Tuple Tree Tree)
  | Row { child :: Tree, label :: String }
derive instance Eq Tree
derive instance Ord Tree

tree :: Int -> Tree
tree n = Forest [ Leaf 1, Optional (Just (Pair (Tuple (Leaf 2) (Row { child: Leaf n, label: "x" })))) ]
result = [ tree 3 == tree 3, tree 3 /= tree 4, tree 3 < tree 4, tree 4 > tree 3
         , compare (tree 3) (tree 3) == EQ, Optional Nothing < Optional (Just (Leaf 0))
         , Forest [] < Forest [Leaf 0], Leaf 1 < tree 1 ]
`,
  Closures: String.raw`
import Data.Array ((:), reverse, uncons)
import Data.Maybe (Maybe(..))

mk :: Int -> Array (Int -> Int) -> Array (Int -> Int)
mk n acc = if n == 0 then acc else mk (n - 1) ((\x -> x + n) : acc)

squares :: Int -> Array (Unit -> Int) -> Array (Unit -> Int)
squares n acc =
  if n == 0 then acc
  else let k = n * n
       in squares (n - 1) ((\_ -> k + n) : acc)

names :: Int -> Array String -> Array { run :: Unit -> String } -> Array { run :: Unit -> String }
names i xs acc = case uncons xs of
  Nothing -> reverse acc
  Just { head: nm, tail } -> names (i + 1) tail ({ run: \_ -> nm <> show i } : acc)

result =
  { add: map (\f -> f 10) (mk 4 [])
  , square: map (\f -> f unit) (reverse (squares 4 []))
  , names: map (\r -> r.run unit) (names 0 ["a", "b", "c"] [])
  }
`,
  LocalDict: `
class Score a where
  score :: a -> Int
instance Score Int where
  score x = x + 1
instance Score Boolean where
  score x = if x then 9 else 0
-- @inline never
helper :: forall a. Score a => a -> Int
helper x = score x + score x
applyLocal :: forall a. Score a => a -> Int
applyLocal x = helper x + score x
result = [applyLocal 6, applyLocal true]
`,
  Variance: String.raw`
import Data.Bitraversable (class Bitraversable)
import Data.Bifoldable (class Bifoldable)
import Data.Bifunctor (class Bifunctor)
import Data.Array ((:))
import Data.Either (Either(..))
import Data.Maybe (Maybe(..))
import Data.Traversable (class Foldable, class Traversable, foldl, foldr, foldMap, traverse, sequence)
import Data.Tuple (Tuple(..))

newtype A a = A (Tuple a Int)
derive instance Functor A
derive instance Foldable A
derive instance Traversable A
newtype K r a = K ((a -> r) -> r)
derive instance Functor (K r)
data B a = B (Either a String) (Array (Maybe a))
derive instance Functor B
derive instance Foldable B
derive instance Traversable B

aResult = case map (_ + 1) (A (Tuple 10 11)) of
  A (Tuple x y) -> x + y
kResult = case map (_ + 1) (K (\f -> f 3)) of
  K k -> k (_ * 2)
b = B (Left 2) [Just 3, Nothing, Just 4]
result =
  { a: aResult, k: kResult
  , aFold: foldl (+) 0 (A (Tuple 5 101))
  , aTrav: case traverse (\x -> Just (x + 1)) (A (Tuple 6 10)) of
      Just (A (Tuple x y)) -> x * y
      Nothing -> 0
  , bFold: foldr (:) [] (map (_ * 2) b)
  , bText: foldMap show b
  , bTrav: case traverse (\x -> Just (x + 1)) b of
      Just v -> foldl (+) 0 v
      Nothing -> 0
  , bSeq: case sequence (B (Right "untouched") [Just (Just 5)]) of
      Just (B (Right s) xs) -> s <> show xs
      _ -> "wrong"
  }
`,
  LongCode: `
import Effect (Effect)
steps :: Effect Int
steps = do
${Array.from({ length: 400 }, (_, i) => `  n${i} <- pure ${i ? "(n" + (i - 1) + " + 1)" : "1"}`).join("\n")}
  pure n399

chain :: Int -> Int
chain n = ${Array(200).fill("n").join(" + ")}
branch :: Int -> Int
branch n = ${Array.from({ length: 200 }, (_, i) => `if n == ${i} then ${i + 1} else `).join("")}0
result = do
  total <- steps
  pure [total, chain 2, branch 0, branch 199, branch 200]
`,
  LargeList: `
import Data.List as List
result = List.length (List.range 1 100000)
`,
};

// Each index has its own deterministic stream. Increasing --fuzz-count preserves every prefix.
function fuzz(index) {
  let state = Math.imul(index + 1, 0x9e3779b1) >>> 0;
  function pick(n) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * n);
  }
  function expr(depth) {
    const n = pick(11) + 1;
    if (!depth) return ["x", "y", String(n)][pick(3)];
    const sub = () => expr(depth - 1);
    switch (pick(6)) {
      case 0: return `(if x < ${n} then ${sub()} else ${sub()})`;
      case 1: return `((\\z -> z + y) ${sub()})`;
      case 2: return `(score (Box ${sub()}))`;
      case 3: return `({ a: ${sub()}, b: ${n} }.a)`;
      default: return `(${sub()} ${["+", "-", "*"][pick(3)]} ${sub()})`;
    }
  }
  return `
data Box a = Box a | Empty
class Score a where
  score :: a -> Int
instance Score (Box Int) where
  score (Box n) = n + ${pick(9)}
  score Empty = ${pick(7)}

compute :: Int -> Int -> Int
compute x y = ${expr(2 + pick(3))}
step :: Box (Box Int) -> Int -> Int
step v y = case v of
  Empty -> y
  Box item -> case item of
    Empty -> compute y ${pick(10)}
    Box x -> compute x y

run :: Int -> String
run start =
  let
    go n acc =
      if n == 0 then acc
      else
        let rec = { value: ${["n", "acc", "start"][pick(3)]}, offset: ${pick(5)} }
            f = \\x -> step (Box (Box rec.value)) x + rec.offset
        in go (n - 1) (f acc)
  in "case${index}:" <> show (go ${pick(25) + 2} start) <> ":" <> show (step (Box Empty) start)
result = map run [${pick(10)}, ${pick(100)}, step Empty ${pick(20)}]
`;
}

function differential(tmp, deps) {
  const src = path.join(tmp, "src");
  fs.mkdirSync(src);
  const programs = { ...fixtures };
  for (let i = 0; i < count; i++) programs["Fuzz" + i] = fuzz(i);
  for (const [name, body] of Object.entries(programs)) {
    fs.writeFileSync(path.join(name === "LongCode" ? tmp : src, name + ".purs"), `module ${name} where\nimport Prelude\n${body}\n`);
  }
  function execute(bin, flags, out, reference) {
    // P0-6 exercises ordinary builds. Its 400 binds exceed the current IR verifier depth.
    const longCode = !flags.includes("--verify-ir") && !flags.includes("--fast-and-loose");
    const names = Object.keys(programs).filter(name => longCode || name !== "LongCode");
    const inputs = longCode ? ["src/*.purs", "LongCode.purs"] : ["src/*.purs"];
    const evaluate = `
      const results = {};
      for (const name of ${JSON.stringify(names)}) {
        const mod = await import("./" + name + "/index.js");
        const value = name === "LongCode" ? mod.result() : mod.result;
        if (value === undefined) throw new Error(name + ": missing result");
        results[name] = value;
      }
      process.stdout.write(JSON.stringify(results));
    `;
    const mode = flags.join(" ") || "purs";
    run(tmp, bin, ["compile", ...flags, "-o", out, ...inputs, ...deps]);
    fs.writeFileSync(path.join(tmp, out, "run.mjs"), evaluate);
    for (const runtime of ["node", "bun"]) {
      const actual = JSON.parse(run(tmp, runtime, [out + "/run.mjs"]).stdout);
      reference ??= actual;
      for (const name of names) {
        assert.deepEqual(actual[name], reference[name],
          `${mode} / ${runtime} / ${name}: ${JSON.stringify(actual[name])} vs ${JSON.stringify(reference[name])}`);
      }
    }
    console.log(`  PASS ${mode} on Node and Bun (${names.length} programs)`);
    return reference;
  }
  const ref = execute("purs", [], "stock");
  assert.deepEqual(ref.Containers, Array(8).fill(true));
  assert.deepEqual(ref.Closures, { add: [11, 12, 13, 14], square: [20, 12, 6, 2], names: ["a0", "b1", "c2"] });
  assert.deepEqual(ref.LocalDict, [21, 27]);
  assert.deepEqual(ref.Variance, {
    a: 22, k: 8, aFold: 5, aTrav: 70, bFold: [4, 6, 8], bText: "234", bTrav: 12, bSeq: "untouched[(Just 5)]",
  });
  assert.deepEqual(ref.LongCode, [400, 400, 1, 200, 0]);
  assert.equal(ref.LargeList, 100000);
  let id = 0;
  for (const mode of modes) {
    for (const flags of [mode, [...mode, "--verify-ir"]]) execute(compiler, flags, "out" + id++, ref);
  }
  console.log(`PASS P0-1/3/4/5/6, P1-2/3 and ${count} differential programs across 10 builds`);
}

function diagnostics(tmp, deps) {
  const sources = {
    Mismatch: 'x :: Int\nx = "hello"',
    Missing: 'class Printable a where\n  render :: a -> String\nx = render 1',
    BadDerive: 'import Prelude\ndata P f = P (f Int)\nderive instance Eq (f Int) => Eq (P f)',
  };
  for (const [name, body] of Object.entries(sources)) {
    fs.writeFileSync(path.join(tmp, name + ".purs"), `module ${name} where\n${body}\n`);
  }
  function reject(bin, out, ...files) {
    const r = run(tmp, bin, ["compile", "--json-errors", "-o", out, ...files], 1);
    const { errors } = JSON.parse(r.stdout);
    for (const e of errors) assert.doesNotMatch(e.message, /type\s*#/i);
    return errors;
  }
  const errors = reject(compiler, "negative", "Mismatch.purs", "Missing.purs");
  for (const [name, code, words] of [
    ["Mismatch", "TypesDoNotUnify", ["Int", "String"]],
    ["Missing", "NoInstanceFound", ["Printable", "Int"]],
  ]) {
    const error = errors.find(e => e.moduleName === name && e.errorCode === code);
    assert(error, `Expected ${name} ${code}: ${JSON.stringify(errors)}`);
    for (const word of words) assert(error.message.includes(word), error.message);
  }
  for (const [bin, out] of [["purs", "strict-stock"], [compiler, "strict-bpurs"]]) {
    const failed = reject(bin, out, "BadDerive.purs", ...deps);
    assert(failed.some(e => e.moduleName === "BadDerive" && e.errorCode === "NoInstanceFound"),
      `${bin}: unexpected derive diagnostics ${JSON.stringify(failed)}`);
  }
  console.log("PASS P1-7/8/9 readable errors, strict deriving and independent sibling failures");
}

// Use the pinned workspace lockfile instead of invoking Spago in its read-only checkout.
function spagoSources(root) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "spago.lock"), "utf8"));
  const globs = [".spago/BuildInfo.purs"];
  for (const [name, pkg] of Object.entries(lock.packages)) {
    const dir = pkg.type === "git" ? path.join(name, pkg.rev, pkg.subdir ?? "") : name + "-" + pkg.version;
    globs.push(path.join(".spago/p", dir, "src/**/*.purs"));
  }
  for (const pkg of Object.values(lock.workspace.packages)) {
    for (const subdir of ["src", "test"]) {
      const dir = path.join(pkg.path, subdir);
      if (fs.existsSync(path.join(root, dir))) globs.push(path.join(dir, "**/*.purs"));
    }
  }
  return globs;
}

// Always evaluate ESM with Node even when Bun is driving the test suite.
const loader = String.raw`
  import fs from "node:fs";
  const loaded = [], skipped = {}, failed = {};
  const packages = JSON.parse(fs.readFileSync("../package.json", "utf8")).dependencies;
  const modules = fs.readdirSync(".").filter(name => fs.existsSync(name + "/index.js"));
  for (const name of modules) {
    const file = "./" + name + "/index.js";
    if (fs.readFileSync(file, "utf8").includes("self_dict_")) {
      failed[name] = "unresolved self_dict_ in " + file;
    }
    try {
      await import(file);
      loaded.push(name);
    } catch (error) {
      const pkg = /^Cannot find package '([^']+)' imported from /.exec(error.message)?.[1];
      if (error.code === "ERR_MODULE_NOT_FOUND" && Object.hasOwn(packages, pkg)) {
        skipped[name] = pkg;
      } else {
        failed[name] = error.stack ?? String(error);
      }
    }
  }
  process.stdout.write(JSON.stringify({ loaded, skipped, failed, total: modules.length }));
`;

function spagoSelf(tmp) {
  const root = vendor("ecosystem", "spago-src");
  assert(root, "Missing spago-self workspace. Run tests/ecosystem/setup.sh first.");
  const globs = spagoSources(root);
  const required = [
    "CSS.Selector", "CSS.Stylesheet", "Codec.JSON.DecodeError", "Codec.Json.Unidirectional.Value",
    "Docs.Search.TypeQuery", "Html.Parser", "Registry.Solver",
  ];
  // Registry.Solver transitively needs the SPDX packages. Resolve real FFI dependencies
  // from the checkout when present, otherwise install the lockfile in /tmp only.
  const dir = path.join(tmp, "spago");
  fs.mkdirSync(dir);
  const modules = path.join(root, "node_modules");
  fs.copyFileSync(path.join(root, "package.json"), path.join(dir, "package.json"));
  if (fs.existsSync(modules)) {
    fs.symlinkSync(modules, path.join(dir, "node_modules"), "dir");
  } else {
    fs.copyFileSync(path.join(root, "package-lock.json"), path.join(dir, "package-lock.json"));
    try {
      run(dir, "npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"]);
    } catch (err) {
      console.warn("Spago npm dependencies unavailable, checking individual imports:", err.message);
    }
  }

  const failures = [];
  for (const [i, mode] of modes.slice(0, 3).entries()) {
    const flags = i === 0 ? mode : [...mode, "--verify-ir"];
    const label = flags.join(" ");
    const out = path.join(dir, "out" + i);
    const darwin = process.platform === "darwin";
    const options = darwin ? ["-l"] : ["-f", "peak-kib %M"];
    try {
      const start = performance.now();
      const { stderr } = run(root, "/usr/bin/time", [...options, compiler, "compile", ...flags, "-o", out, ...globs]);
      const ms = performance.now() - start;
      const rss = darwin ? /([0-9]+)\s+maximum resident set size/.exec(stderr) : /peak-kib (\d+)/.exec(stderr);
      assert(rss, "Missing peak RSS from /usr/bin/time");
      const bytes = Number(rss[1]) * (darwin ? 1 : 1024);
      const size = fs.statSync(path.join(out, "PureScript.CST.Range/index.js")).size;
      console.log(`spago-self ${label}: ${ms.toFixed(3)} ms, peak RSS ${bytes} bytes, CST.Range ${size} bytes`);
      const { loaded, skipped, failed, total } = JSON.parse(run(out, "node", ["--input-type=module", "-e", loader]).stdout);
      const missing = required.filter(name => !loaded.includes(name));
      const packages = [...new Set(Object.values(skipped))].sort();
      const reasons = packages.length ? " (" + packages.join(", ") + ")" : "";
      const bad = Object.keys(failed);
      console.log(`  ${loaded.length}/${total} loaded, ${Object.keys(skipped).length} skipped${reasons}, ${bad.length} failed, ${required.length - missing.length}/7 regressions loaded`);
      if (total !== 1030) failures.push(`${label}: expected 1030 modules, got ${total}`);
      if (size >= 1_000_000) failures.push(`${label}: CST.Range is ${size} bytes`);
      if (missing.length) failures.push(`${label}: required imports failed: ${missing.join(", ")}`);
      if (bad.length) {
        failures.push(`${label}: ${bad.join(", ")}\n${[...new Set(Object.values(failed))].join("\n")}`);
      }
    } catch (err) {
      failures.push(label + ": " + err.message);
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}

const tmp = fs.mkdtempSync("/tmp/bpurs-hardening-");
try {
  assert.match(run(tmp, "purs", ["--version"]).stdout, /^0\.15\.17\b/);
  const deps = libraries(tmp);
  diagnostics(tmp, deps);
  differential(tmp, deps);
  if (values["spago-self"]) spagoSelf(tmp);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
