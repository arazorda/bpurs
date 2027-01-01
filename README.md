# bpurs

`bpurs` is a clean-room PureScript 0.15.17 compiler written in stock Blood 0.0.29+. It emits optimized ES modules, source maps, CoreFn and documentation. The CLI and build daemon use the same optimizer and preserve the PureScript JavaScript ABI.

## Build and run

Install Blood on `PATH` or set `BLOOD` to its executable. The build scripts also use Bash and Python 3.

```sh
./scripts/build_release.sh
./bpurs --version
./bpurs --help
```

This builds a stripped `./bpurs` with Blood optimization level 3 and ThinLTO. For a profile-guided native build, install `llvm-profdata` and run `./scripts/build_pgo.sh -o ./bpurs-pgo`. Both binaries generate the same kind of JavaScript.

### Use with Spago

Build or watch a Spago workspace directly from `spago.lock` with zero Node/Spago startup overhead (after running `spago fetch` once to populate `.spago/p/`):

```sh
./bpurs build
./bpurs build -p my-package --test
./bpurs build --dev --main Test.Main
./bpurs build --daemon
./bpurs watch
```

Or expose the binary as `purs` to Spago 1.0.6. Run the first two commands in this checkout and the last one in your PureScript project.

```sh
mkdir -p "$HOME/.local/bpurs-bin"
ln -sf "$PWD/bpurs" "$HOME/.local/bpurs-bin/purs"
PATH="$HOME/.local/bpurs-bin:$PATH" spago build
```

`bpurs --version` reports `0.15.17`. Switching an existing output directory to `bpurs` invalidates the stock `cache-db.json`.

### Use directly

Pass the same source globs for the project and its dependencies to `graph` and `compile`. For a project with registry dependencies, for example, run

```sh
./bpurs graph 'src/**/*.purs' '.spago/p/*/src/**/*.purs'
./bpurs compile 'src/**/*.purs' '.spago/p/*/src/**/*.purs' -o output
./bpurs bundle -o output --entry Main.main --run-main --minify --bundle-out app.mjs
```

- The default target is `js`. Use `--codegen corefn,docs,js,sourcemaps` for the full Spago output. Source maps imply JavaScript and use UTF-16 columns. Only JavaScript targets need ESM foreign implementations.
- Use `--dev` for fast TCO-only development builds (fused single-stage emit), `--release` (default) for full cross-module optimization, and `--main MOD` to prune compilation to `MOD` and its transitive dependencies.
- Use `--source-globs-file FILE` for large input lists, `--jobs N` to limit workers, `--verbose-errors` for related locations and `--json-errors` for machine-readable diagnostics.
- `compile --bundle` / `build --bundle` prunes the module graph to `--entry`, compiles, and bundles into a single standalone ESM file with whole-program closed-world plain-object ADT lowering (while default per-module ESM preserves 100% PureScript `0.15.17` JS ABI). `bpurs build --daemon` routes workspace builds through a running daemon (`.cache/bpurs/daemon.port`). `daemon start`, `daemon compile`, `daemon client`, `daemon status` and `daemon stop` manage a persistent compiler. See `./bpurs --help` for the IDE, REPL, docs and graph tools.

## Incremental builds

Each build validates the output manifest, module interfaces and requested artifacts. When the output is fresh, the CLI and daemon can restore individual Spago registry and Git packages from `.cache/bpurs/` in the client's working directory. A package is reusable only when its sources, foreign files, compiler settings, output paths and imported modules match. A change to one dependency leaves unrelated packages available. Workspace modules stay outside the archives.

The compiler publishes complete packages atomically, even if an independent application module fails. It prunes the oldest archives when their combined size exceeds 512 MiB. Each output owns its files. Missing or damaged archives cause the compiler to rebuild the affected packages and their consumers. Use `--no-cache` to rebuild from source and check incremental results.

Builds of up to 128 modules store the manifest in `bpurs-manifest.bin`. Larger builds place a directory in that file and store the entries in content-addressed `bpurs-page-*.bin` files beside it. An edit to one module replaces its page and the directory. Keep those files together when copying an output tree.

The daemon keeps the module graph across edits to source bodies, imports and package files. After an error, it retries failed modules and their blocked dependents, even on an unchanged request. On macOS (`kqueue`) and Linux (`inotify`), the daemon and `bpurs watch` watch the active workspace’s outputs, sources, foreign JavaScript, glob files and directories when the output has at least 128 artifacts and the process/system watch limit permits. The daemon checks changed paths directly and rescans when directory membership changes. It verifies file stamps for any set it cannot watch. `daemon status` reports source and artifact counts in `watched_inputs` and `watched_outputs`.

Workspaces can share immutable sources, interfaces and optimizer facts. The daemon evicts the least recently used workspaces above eight entries or 64 MiB of estimated cache weight. `daemon status` reports this estimate separately from the number of cached sources and workspaces. Active builds and allocator overhead also contribute to process memory.

### Repeated builds

Run `./bpurs daemon start --port 0 --port-file .bpurs-port` in one terminal. From another terminal in the project, send one JSON array of compile arguments per line.

```sh
printf '%s\n' '["-g","js","src/**/*.purs",".spago/p/*/src/**/*.purs"]' \
              '["-g","js","src/**/*.purs",".spago/p/*/src/**/*.purs"]' |
  ./bpurs daemon client --port-file .bpurs-port
./bpurs daemon stop --port-file .bpurs-port
```

Build tools can keep the client process open across edits. Each reply is one JSON object. Check `ok` first. Compile replies include `compiled`, `skipped`, `stdout`, `stderr` and `exit_code`. Request errors include `error`. The client uses its starting directory, reconnects for each line and exits at EOF. A line over 16 MiB ends the session.

## Optimization and correctness

All JavaScript builds run the Core optimizer. It specializes dictionaries, fuses effect and array operations, turns eligible recursion into loops and simplifies pattern matches. It can use integer enums, unboxed `Maybe` values and scalar fields inside regions where their layout cannot escape. Exports and foreign calls retain the canonical constructors, dictionaries and curried functions.

For verified ordered collections, the optimizer builds fresh integer and string maps in place. It can fold a single-use `Map.toUnfoldable` array directly in key order when the callback is pure. Persistent updates retain the original map and escaping pairs retain their `Tuple` constructor.

The compiler verifies the final Core module before emitting JavaScript or publishing optimization facts. `--verify-ir` additionally checks each pass and reports the first failure.

The optimizer preserves observable behavior in foreign code, including these cases.

- Record comparisons and chained lens updates preserve field access order. Repeated array appends can preallocate their result when the compiler verifies Prelude’s `Data.Semigroup`. Each append still observes the input length, spreadability and occupied indexes in order.
- A private array builder can replace an empty-array fold when every branch returns the accumulator or appends one element. Capturing the accumulator in a callback prevents the rewrite.
- The compiler checks the relevant Prelude implementations before folding `Data.Bounded` constants or specializing primitive array equality. Custom equality functions still run.
- Eligible `State` range traversals and recursive `StateT` and `ReaderT` actions compile to loops. A `ReaderT` loop runs inside its effect thunk, so each invocation starts a fresh loop.
- The optimizer verifies the Prelude ordering implementation before specializing comparisons and sorting. Editing its foreign JavaScript invalidates dependent specializations.
- `Map.fromFoldable` over an array of integer or string keys can build a tree in place when no intermediate map escapes. The resulting map preserves the library's tree shape and duplicate-key behavior. Updates to an existing map remain persistent.
- Verified `Data.Argonaut` record encoders and decoders specialize `encodeRecord`/`decodeRecord` directly to single object/record literals and direct field validation while preserving field evaluation order, `DecodeJsonField` (`Maybe`) semantics, and `AtKey`/`MissingValue`/`TypeMismatch` errors.
- Parser rewrites recognize the pinned `parsing` 11.0.0 implementations. Failures of `string` and `takeN` retain the library's error behavior. Custom runners retain their continuation semantics.

## Benchmarks

Measured on a 16-vCPU Linux x86_64 host (Intel Xeon Platinum 8581C, Node `v26.15.1`, Bun `1.5.0`) using a standard stripped `./bpurs` release build (`--opt 3 --lto thin`, no PGO) against stock `purs 0.15.17`, pinned `purs-backend-es 1.4.3`, and `iris 0.5.0-dev`. All pipelines verified 100% identical outputs and workload checksums on both Node and Bun.

| Metric (360-module corpus, 47.8k LOC) | `bpurs` | `iris 0.5.0-dev` | `purs 0.15.17` | `purs` + `backend-es` |
| --- | ---: | ---: | ---: | ---: |
| Compiler binary size | **6.54 MiB** | 25.19 MiB | 88.15 MiB | 88.15 + 0.30 MiB (+Node) |
| Cold build (`js,sourcemaps` / `js` for ES) | 143 ms (**33.9 ms** cache restore) | **132 ms** | 8,772 ms | 10,973 ms |
| Cold build peak RSS | **83.8 MiB** | 460.0 MiB | 680.9 MiB | 710.6 MiB max |
| No-op rebuild (CLI / daemon `inotify`) | **10.9 ms** / **0.32 ms** | 125.3 ms | 256.6 ms | 3,152 ms *(ES alone)* |
| 1-module body edit (CLI / daemon `inotify`) | **14.0 ms** / **2.61 ms** | 121.7 ms | 324.8 ms | — |
| Cold build, 589-module Halogen (`js,sourcemaps`) | **143 ms** (**78.5 MiB** RSS) | 163 ms (406.1 MiB) | 6,405 ms (462.8 MiB) | 8,677 ms (466.6 MiB) |
| `RealAppBench` warm runtime, Node V8 (µs/iter) | **59.6 µs** (**3.73×**) | 216.4 µs | 222.2 µs | 192.6 µs (`--int-tags`) |
| `RealAppBench` warm runtime, Bun JSC (µs/iter) | **74.4 µs** (**3.63×**) | 271.4 µs | 270.0 µs | 292.4 µs (`--int-tags`) |
| `RealAppBench` / `Main` minified bundle | **19.2** / **9.4 KB** | 25.8 / 15.6 KB | 36.8 / 20.0 KB | 21.0 / 10.9 KB (`--int-tags`) |

### Large-Scale & Ecosystem Benchmarks (`b8x` & `polypurs`)

Against `purjs 1.1.1` on the 2,721-module `b8x` monorepo (`1,302` reachable modules under `--main Test.Main`) and the 148-case `polypurs` JS Core (`AppStable`, 303 modules, 100% oracle-validated, `--verify-ir` clean, 1-vs-N worker byte-identical):

- **`b8x` cold `--dev` (`--main Test.Main`, 1,302 modules)**: `bpurs` **460 ms** (127 MiB RSS) vs `purjs --dev` 1,201.6 ms (**2.61× faster**); all 2,721 modules: **993.9 ms** (**1.21× faster** than `purjs --dev` on half as many modules).
- **`b8x` `--release` (`--main Test.Main`, 1,368 reachable modules, `--no-cache`)**: `bpurs` CLI cold **840–940 ms** (282.8 MiB RSS; `--verify-ir` exit 0; vs `purjs --release` 7,964 ms = **8.5×–9.5× faster**); daemon warm no-op **1.84 ms** and 1-file leaf edit **6.84 ms**.
- **`polypurs` 148-case JS Core (`AppStable`, 303 modules, 3 interleaved rounds, Node V8)**:
  - **Standalone bundle**: `bpurs --release --bundle` (closed-world tagless plain-object ADTs, pure-enum SMI literal inlining + monomorphic `const C = {};` mixed nullary singletons, recursive & non-recursive local effect workers, `CE_LET`/`CE_JOIN` case-of-lambda pushing, `Data.Ord.ord*Impl` & `Data.List` `foldl` fusion, `tailRecM monadRecEither` loop + record SROA, `Foreign.Object` intrinsics, `CE_COERCE` transparency, recursive-worker unfolding guard, code-point fold/`take`/`fromCodePointArray` fusion, saturated-call workers, exact-semantics `$nubByInt`/`$sortByInt`, O(1) thunk-accumulator SCEV) compiles + bundles in **190 ms** cold (`--no-cache`, **73.2 MiB** peak RSS; `bpurs compile` 160 ms + `bpurs bundle` 20 ms) vs `purjs 1.1.1 --bundle`'s 1,570 ms (**1,128 MiB** RSS — **8.3× faster**, **15.4× less RAM**) with a **17.1% smaller bundle** (**538.2 KB** vs **649.0 KB**), achieving a **`0.9247×` geomean runtime** (`0.9206×` best-of-3, **7.5–7.9% faster than `purjs 1.1.1` bundle overall**, including **`0.24×`** on `transformers/reader-state-effect-1000`, **`0.49×`** on `array/st-splice-sort-5000`, **`0.50×`** on `game/sudoku-solver`, **`0.54×`** on `array/nub-1000`, **`0.63×`** on `rowtolist/record-codec-2000`, **`0.77×`** on `tailrec/tailRecM-either-10000`, **`0.80×`** on `list/sort-guard-struct-1000`, **`0.85×`** on `list/pipeline-10000`, **`0.91×`** on `foreign-object/fromFoldable-1000`, and **`0.10×–0.24×`** on `Lazy Evaluation`, `State Monad`, `zip-unzip`, `traverse-effect`, `enumFromTo`, and `ref-write`).
  - **Per-module ESM (100% stock PureScript `0.15.17` JS ABI)**: `bpurs --release` achieves a **`0.9349×` geomean runtime** (`0.9340×` best-of-3) vs `purjs 1.1.1` ESM — and **`0.9703×` median (`0.9575×` best)** even against `purjs 1.1.1`'s whole-program bundle — while compiling cold (`--no-cache`) in **160 ms** (**9.8× faster** than `purjs 1.1.1`).

See [full benchmark results and methodology](tests/bench/BENCHMARKS.md) (including 1,032-module Spago 4-target builds, `OptimizerLoops` microbenchmarks, `polypurs` 148-case suite, and `b8x` 2,721-module builds) and [benchmark harness instructions](tests/bench/README.md).

## Verification

```sh
./scripts/check.sh
./scripts/test.sh
./scripts/test_all.sh
```

The first command checks and lints the workspace. The second runs Blood tests with the regular build, ASan and UBSan. The third builds a temporary compiler and exercises the oracle, frontend, ABI, typechecker, incremental builds, tools and runtime suites. It installs missing [pinned test dependencies](tests/oracles/README.md) on first use. The integration tests require stock `purs`, Spago, Node and Bun. Pass `--sanitizers` to the full suite to include TSan as well.

Run the larger compatibility suites against a local build with

```sh
./tests/upstream/setup.sh
node tests/upstream/run_upstream.mjs --suite all --jobs 8 --json tests/upstream/results.json
./tests/ecosystem/setup.sh
node tests/ecosystem/run_ecosystem.mjs
node tests/compat/check_hardening.mjs --compiler ./bpurs --spago-self
```

See the [architecture and invariants](PLAN.md), [benchmark instructions](tests/bench/README.md) and [contributor guidelines](AGENTS.md).
