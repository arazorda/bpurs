# `bpurs` Benchmarks: `bpurs` vs `purs` vs `purs-backend-es` vs `iris`

Reproducible compiler, memory, incremental-rebuild, bundle-size, and generated-JavaScript runtime benchmarks comparing:

- **`bpurs`** (`0.15.17`, built with Blood `0.0.29`, `./scripts/build_release.sh`: `--release --opt 3 --lto thin`, stripped, libc-only, no PGO)
- **`purs`** (`0.15.17`, official Linux x86_64 release binary)
- **`purs-backend-es`** (`1.4.3`, pinned npm tarball, run on Node.js against `purs --codegen corefn` output in both default and `--int-tags` modes)
- **`iris`** (`0.5.0-dev.20261231.08ce387f3028`, official Linux x86_64 GNU release binary, `--backend javascript`)

## Environment & Binary Sizes

- **Measured**: 2027-01-01
- **Host**: Linux x86_64 (kernel `7.3.0-27-generic`), Intel Xeon Platinum 8581C @ 2.10 GHz (16 vCPUs, 27.4 GiB RAM)
- **JS Runtimes**: Node.js `v26.15.1` (V8), Bun `1.5.0` (JSC)
- **Timing & Memory**: `process.hrtime.bigint()` for wall time; GNU `/usr/bin/time -v` for user/sys CPU and peak RSS. Fast runs use 2 warmups + 5 measured runs (median reported); slow `purs` cold builds use 1 warmup + 3 measured runs.

| Tool | Version | Size on Disk | Notes |
| --- | --- | ---: | --- |
| `bpurs` | `0.15.17` | **6.61 MiB** | Stripped native ELF, `libc.so.6` only (`7.76 MiB` with PGO) |
| `iris` | `0.5.0-dev.20261231.08ce387f3028` | 25.19 MiB | Native Rust binary |
| `purs` | `0.15.17` | 88.15 MiB | Native Haskell binary |
| `purs-backend-es` | `1.4.3` | 0.30 MiB | JS bundle; requires `purs` (88.15 MiB) + Node (146.55 MiB) |

### Methodology & Fairness Notes

- **Cold builds**: `bpurs` passes `--no-cache` to bypass both module and `.cache/bpurs/` package reuse; output directories are deleted before every cold run.
- **`iris` fetch stamp**: On its very first run in a workspace, `iris build` invokes `spago fetch` and writes `.spago/iris-fetch-stamp` (497.6 ms total on the 360-module corpus). To avoid charging `spago fetch` overhead to Iris, all timed `iris` runs below were measured *after* warming that stamp once (deleting the output directory before every cold run).
- **Target parity**: `iris build --backend javascript` emits `index.js`, `index.js.map`, `metadata.json`, and `foreign.js`. Its apples-to-apples comparison target in `bpurs` and `purs` is `--codegen js,sourcemaps`.
- **Runtime verification**: Every compiled pipeline verified 100% byte-identical `Main.main()` stdout and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

---

## 1. 360-Module Corpus (`bpurs-bench-corpus`, 47,834 LOC)

Pinned PureScript `0.15.17` package-set `87.8.0` corpus (`tests/oracles/corpus/`). Incremental 1-module edits modify the function body in `src/BenchTarget.purs`.

### 1.1 JS + Sourcemaps (`--codegen js,sourcemaps` / `iris build`)

| Compiler / Mode | Cold Build | Peak RSS (Cold) | No-op Rebuild | No-op RSS | 1-Mod Body Edit | 1-Mod RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **`bpurs` (daemon, Linux `inotify`)** | — | — | **0.32 ms** | 23.4 MiB | **2.61 ms** | 23.4 MiB |
| **`bpurs` (cache restore)** | **33.9 ms** | **20.9 MiB** | — | — | — | — |
| **`bpurs` (CLI, `--no-cache`)** | 143.1 ms | **83.8 MiB** | **10.9 ms** | **7.5 MiB** | **14.0 ms** | **12.3 MiB** |
| **`iris` (CLI)** | **132.4 ms** | 460.0 MiB | 125.3 ms | 471.7 MiB | 121.7 ms | 475.6 MiB |
| **`purs 0.15.17` (CLI)** | 8,771.8 ms | 680.9 MiB | 256.6 ms | 222.3 MiB | 324.8 ms | 224.7 MiB |

- **vs `purs`**: `bpurs` cold build is **61.3× faster** and uses **8.1× less peak RAM**; CLI 1-mod edit is **23.3× faster** (**124.5× faster** with `bpurs daemon`).
- **vs `iris`**: `bpurs` cold build uses less total CPU (`0.81s` user + `0.12s` sys = `0.93s` vs `iris` `0.78s` + `0.19s` = `0.97s`) and **5.5× less peak RAM** while running full cross-module JS optimization; CLI no-op is **11.5× faster** (**392× faster** with `bpurs daemon` via Linux `inotify`) and 1-mod edit is **8.7× faster** (**46.6× faster** with `bpurs daemon`), because `iris build` currently recompiles all modules on CLI invocations.
- **Direct Spago workspace (`bpurs build`)**: Reads `spago.lock` directly with zero Node/Spago startup overhead (**14.9 ms** no-op across 360 modules).

### 1.2 JS Only (`--codegen js`) & `purs` + `purs-backend-es`

| Pipeline | Cold Wall Time | Peak RSS | No-op Rebuild |
| --- | ---: | ---: | ---: |
| **`bpurs` (`--codegen js --no-cache`)** | **160.7 ms** | **81.5 MiB** | **11.7 ms** (7.4 MiB) |
| `purs 0.15.17` (`--codegen js`) | 8,997.5 ms | 689.2 MiB | — |
| `purs 0.15.17` (`--codegen corefn`) | 7,854.6 ms | 710.6 MiB | — |
| `purs-backend-es 1.4.3` (default, standalone) | 3,117.9 ms | 439.1 MiB | 3,152.0 ms (450.2 MiB) |
| `purs-backend-es 1.4.3` (`--int-tags`, standalone) | 3,162.0 ms | 443.7 MiB | — |
| **`purs corefn` + `purs-backend-es` (combined)** | **10,972.6 ms** | 710.6 MiB max | — |

- End-to-end, `bpurs --codegen js` is **56.0× faster** than stock `purs --codegen js` and **68.3× faster** than `purs corefn` + `purs-backend-es`.

### 1.3 Full Spago 4-Target Mode (`--codegen corefn,docs,js,sourcemaps`)

| Compiler | Cold Build | Peak RSS | No-op Rebuild | 1-Mod Edit | Emitted Size |
| --- | ---: | ---: | ---: | ---: | ---: |
| **`bpurs`** | **168.6 ms** | **86.1 MiB** | **11.1 ms** (7.5 MiB) | **16.4 ms** (12.5 MiB) | **36.24 MiB** (1,928 files) |
| **`purs 0.15.17`** | 10,424.4 ms | 626.1 MiB | 246.5 ms (212.8 MiB) | 302.8 ms (229.5 MiB) | 48.94 MiB (1,874 files) |

- **61.8× faster** cold build, **7.3× less peak RAM**, **22.2× faster** no-op, **18.5× faster** 1-module edit.

---

## 2. Large Real-World Workspaces

### 2.1 589-Module Halogen Suite (`bpurs-eco-halogen`, 55,223 LOC)

Real-world Halogen 7 web-application dependency graph (`tests/ecosystem/halogen-suite/`). Incremental edits modify `src/Main.purs`.

| Compiler / Pipeline | Cold Build | Peak RSS (Cold) | No-op Rebuild | 1-Mod Edit |
| --- | ---: | ---: | ---: | ---: |
| **`bpurs` (cache restore)** | **63.5 ms** | **30.7 MiB** | — | — |
| **`bpurs` (`js,sourcemaps --no-cache`)** | **142.9 ms** | **78.5 MiB** | **15.2 ms** (9.2 MiB) | **39.6 ms** (21.7 MiB) |
| **`iris` (`--backend javascript`)** | 163.1 ms | 406.1 MiB | 143.4 ms (413.8 MiB) | 139.0 ms (417.5 MiB) |
| **`purs 0.15.17` (`js,sourcemaps`)** | 6,405.0 ms | 462.8 MiB | 487.2 ms (245.5 MiB) | 758.2 ms (371.2 MiB) |
| **`purs corefn` + `purs-backend-es`** | 8,676.6 ms (`5,170.6` + `3,506.1` ms) | 466.6 MiB max | — | — |

- On the wider 589-module Halogen dependency graph, `bpurs` beats `iris` outright on cold build (**142.9 ms** vs **163.1 ms**, **1.14× faster**) while using **5.2× less peak RAM** (**78.5 MiB** vs **406.1 MiB**), and is **44.8× faster** than `purs` (**60.7× faster** than `purs` + `purs-backend-es`).

### 2.2 1,032-Module Spago Self-Host (`tests/bench/check_performance.mjs`)

Four-target (`js,sourcemaps,corefn,docs`) performance-budget run on the pinned `purescript/spago` `1.0.6` workspace (`1,032` modules) with Linux `inotify` watching all `1,032` inputs and `5,426` output artifacts:

| Metric (1,032-module Spago workspace) | Measured (`bpurs`) | Budget Limit |
| --- | ---: | ---: |
| Four-target cold build (`--no-cache`) | **501.0 ms** (169.7 MiB RSS) | 900 ms (280 MiB) |
| Fresh-output package-cache restore | **296.6 ms** (134.4 MiB RSS) | 700 ms (210 MiB) |
| Persistent daemon no-op (`inotify`, 1,032 inputs) | **0.44 ms** | 1 ms |
| Persistent daemon leaf edit | **2.72 ms** | 10 ms |
| Persistent daemon import / package / error / recovery | **2.95 / 3.18 / 2.93 / 3.42 ms** | 10 ms |
| First idle request after error recovery | **0.43 ms** | 1 ms |

---

## 3. Generated JS Runtime Performance & Bundle Size (362 Modules)

Compiles `RealAppBench.purs` + `OptimizerLoops.purs` alongside the 360-module corpus across all five pipelines. Each workload and compiler build runs in isolated processes with rotated execution order.

### 3.1 `RealAppBench` — Warm Steady-State (median µs/iter, lower is better)

Measured over 5 batches × 1,000 iterations after 2,000 warmup iterations.

| Pipeline | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedColl.` | `Arrays` | **Combined** | vs `purs` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`bpurs`** | Node (V8) | **2.49** | **3.34** | **5.25** | **35.72** | **9.74** | **59.55** | **3.73×** |
| `purs + backend-es --int-tags` | Node (V8) | 7.83 | 12.36 | 21.44 | 75.24 | 34.48 | 192.63 | 1.15× |
| `purs + backend-es` | Node (V8) | 6.97 | 14.02 | 19.02 | 75.35 | 35.23 | 194.73 | 1.14× |
| `iris 0.5.0-dev` | Node (V8) | 6.28 | 16.58 | 17.66 | 91.65 | 35.03 | 216.35 | 1.03× |
| `purs 0.15.17` | Node (V8) | 6.82 | 13.38 | 21.19 | 98.18 | 44.77 | 222.24 | 1.00× |
| **`bpurs`** | Bun (JSC) | **2.00** | **12.10** | **5.81** | **43.91** | **9.85** | **74.40** | **3.63×** |
| `purs 0.15.17` | Bun (JSC) | 5.70 | 20.43 | 28.03 | 140.73 | 51.30 | 270.02 | 1.00× |
| `iris 0.5.0-dev` | Bun (JSC) | 5.61 | 13.26 | 21.64 | 136.85 | 47.46 | 271.40 | 0.99× |
| `purs + backend-es --int-tags` | Bun (JSC) | 4.92 | 17.56 | 18.82 | 158.34 | 45.55 | 292.43 | 0.92× |
| `purs + backend-es` | Bun (JSC) | 5.01 | 17.38 | 19.46 | 153.74 | 45.30 | 308.51 | 0.88× |

Short-run `Combined` (200 iterations × 5 runs, median ms):

- **Node (V8)**: `bpurs` **19.43 ms** vs `backend-es --int-tags` 52.96 ms vs `backend-es` 57.78 ms vs `iris` 63.32 ms vs `purs` 67.02 ms (**3.45×** faster than `purs`, **3.26×** faster than `iris`, **2.73×** faster than `backend-es --int-tags`).
- **Bun (JSC)**: `bpurs` **55.78 ms** vs `backend-es --int-tags` 119.10 ms vs `backend-es` 123.82 ms vs `iris` 144.63 ms vs `purs` 146.56 ms (**2.63×** faster than `purs`, **2.59×** faster than `iris`, **2.14×** faster than `backend-es --int-tags`).

### 3.2 `OptimizerLoops` — Transformer & Array Loops (median ns/call, lower is better)

Transformer loops run 297–300 steps; `eqInts` compares 1,000-element arrays; array builders process 512 elements.

| Benchmark | Engine | `bpurs` | `iris` | `backend-es` | `backend-es --int-tags` | `purs 0.15.17` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `stateRec` | Node (V8) | **98** | 7,460 | 44,733 | 47,670 | 51,283 |
| `stateFor` | Node (V8) | **123** | 81,312 | 81,234 | 123,459 | 70,121 |
| `stateEither` | Node (V8) | **142** | 89,156 | 80,127 | 75,850 | 96,291 |
| `runApp` (`ReaderT`) | Node (V8) | **320** | 72,836 | 77,005 | 66,160 | 89,315 |
| `runPoly` (`MonadCounter`) | Node (V8) | **106** | 137,932 | 116,978 | 122,512 | 150,832 |
| `eqInts` (1000) | Node (V8) | **846** | 868 | 860 | 878 | 863 |
| `appendOne` (512) | Node (V8) | **2,270** | 235,559 | 275,600 | 287,964 | 147,933 |
| `snocOne` (512) | Node (V8) | **1,910** | 291,130 | 301,967 | 296,970 | 248,648 |
| `filteredAppend` (512) | Node (V8) | **1,111** | 75,286 | 79,872 | 78,997 | 53,754 |
| `filteredSnoc` (512) | Node (V8) | **1,340** | 83,240 | 94,219 | 88,517 | 87,225 |
| `stateRec` | Bun (JSC) | **106** | 5,359 | 74,066 | 59,443 | 63,753 |
| `stateFor` | Bun (JSC) | **155** | 197,488 | 162,065 | 177,813 | 177,335 |
| `stateEither` | Bun (JSC) | **159** | 129,533 | 104,915 | 111,749 | 100,860 |
| `runApp` (`ReaderT`) | Bun (JSC) | **172** | 71,533 | 62,688 | 65,575 | 134,536 |
| `runPoly` (`MonadCounter`) | Bun (JSC) | **109** | 402,232 | 336,831 | 292,452 | 332,622 |
| `eqInts` (1000) | Bun (JSC) | **720** | 15,803 | 15,560 | 16,249 | 15,298 |
| `appendOne` (512) | Bun (JSC) | **3,572** | 552,223 | 508,841 | 519,698 | 247,831 |
| `snocOne` (512) | Bun (JSC) | **3,825** | 336,503 | 545,612 | 539,012 | 322,443 |
| `filteredAppend` (512) | Bun (JSC) | **1,832** | 130,998 | 133,919 | 129,737 | 74,446 |
| `filteredSnoc` (512) | Bun (JSC) | **1,609** | 90,104 | 141,537 | 152,439 | 96,443 |

### 3.3 Emitted & Minified Bundle Sizes (362 Modules)

Bundled with `bun build --minify --target=node`, gzipped at level 9.

| Pipeline | All 362 Raw JS | `Main` Minified (gzip) | `RealAppBench` Minified (gzip) |
| --- | ---: | ---: | ---: |
| **`bpurs`** | **1.68 MiB** | **9.4 KB** (3.4 KB) | **19.2 KB** (6.1 KB) |
| `purs + backend-es --int-tags` | 1.91 MiB | 10.9 KB (3.5 KB) | 21.0 KB (6.5 KB) |
| `purs + backend-es` | 1.88 MiB | 11.5 KB (3.6 KB) | 22.4 KB (6.7 KB) |
| `iris 0.5.0-dev` | 2.36 MiB | 15.6 KB (5.4 KB) | 25.8 KB (8.5 KB) |
| `purs 0.15.17` | 2.63 MiB | 20.0 KB (5.3 KB) | 36.8 KB (9.1 KB) |

---

## 4. `b8x` (2,721 Modules) & `polypurs` (148-Case JS Core) vs `purjs 1.1.1`

### 4.1 `b8x` Monorepo Compile Times (2,721 Total / 1,302 `Test.Main` Closure)

All 1,302 reachable modules compile cleanly with `--verify-ir` (exit 0) and are 100% byte-identical between `-j 1` and `-j 16`.

| Build Mode | `bpurs` | `purjs 1.1.1` | Speedup |
| --- | ---: | ---: | ---: |
| Cold CLI `--dev --main Test.Main` (1,302 mods, `--no-cache`) | **367.7 ms** (118.2 MiB RSS) | 1,201.6 ms | **3.27×** |
| Cold CLI `--dev` (all 2,721 mods vs 1,302 mods) | **993.9 ms** | 1,201.6 ms | **1.21×** (2.09× mods) |
| Cold CLI `--release --main Test.Main` (1,302 mods, `--no-cache`, `-j 14`, non-PGO) | **489.6 ms** min / **497.1 ms** med (**225.9 MiB** RSS) | 7,964.0 ms | **16.0×** |
| Cold CLI `--release --main Test.Main` (1,302 mods, `--no-cache`, `-j 1`) | **3,013.7 ms** (**106.5 MiB** RSS) | 7,964.0 ms | **2.64×** (1 thread) |
| Cold CLI `--release --verify-ir --main Test.Main` (1,302 mods) | **exit 0** (**560 ms**, 220.1 MiB RSS) | — | — |
| Cold CLI `--release` (all 2,721 mods) | **1,831.8 ms** | 7,964.0 ms | **4.35×** |
| Daemon `--release --main Test.Main` (warm no-op / 1-mod leaf edit) | **1.84 ms / 6.84 ms** | 6.2 ms / 66.5–115.5 ms | **3.4×–16.9×** |

### 4.2 `polypurs` 148-Case JS Core (`AppStable`, 303 Modules)

Fresh 3-round interleaved runs on Node V8 (`v26.15.1`), 148/148 exact oracle matches verified across all 4 variants, 1-vs-N worker byte-identical, `--verify-ir` clean on all 303 modules:

| Pipeline | Cold Compile (`--no-cache`) | Peak RSS | Bundle Size | Geomean vs `purjs` (median / best) | Total Runtime (median / best) | Exported ESM ABI |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| **`bpurs --release --bundle` (CW-ADT)** | **140 ms** (**11.5×** faster) | **73.9 MiB** (**15.7×** less) | **532.9 KB** (**−17.9%**) | **`0.9261×` / `0.9294×`** | **45.09 ms** / **44.12 ms** | Closed-world bundle |
| `purjs 1.1.1 --release --bundle` | 1,610 ms | 1,163.5 MiB | 649.0 KB | `1.0000×` | 45.04 ms / 43.46 ms | Custom tagged objects |
| **`bpurs --release` (per-module ESM)** | **120 ms** (**13.4×** faster) | **73.9 MiB** | — | **`0.9156×` / `0.9172×`** (`0.9463×` vs `purjs` bundle) | 54.29 ms / 53.38 ms | **100% stock `0.15.17`** |
| `purjs 1.1.1 --release` (modular ESM) | 1,610 ms | 1,163.5 MiB | — | `1.0000×` | 47.55 ms / 46.77 ms | Custom tagged objects |

Selected per-case highlights from the Wave 1–4 optimizer campaign (3 interleaved rounds, median µs, lower is better):

| Case | `bpurs --bundle` | `purjs 1.1.1 --bundle` | Ratio (`bpurs`/`purjs`) | Key Optimization |
| --- | ---: | ---: | ---: | --- |
| `Lazy Evaluation` | **0.03 µs** | 0.31 µs | **0.10×** (10.3× faster) | Exact O(1) affine thunk-accumulator SCEV (`Math.imul`, 0-iter identity) |
| `State Monad` | **0.04 µs** | 0.24 µs | **0.17×** (6.0× faster) | Direct `State` loop fusion + SCEV |
| `enum/enumFromTo-10000` | **17.3 µs** | 94.7 µs | **0.18×** (5.5× faster) | Direct array range builder |
| `array/zip-unzip-10000` | **32.6 µs** | 159.8 µs | **0.20×** (4.9× faster) | Fused array loop lowering |
| `foldable/traverse-effect-1000` | **2.0 µs** | 8.7 µs | **0.22×** (4.4× faster) | Unboxed `Effect` traversal loop |
| `transformers/reader-state-effect-1000` | **1.5 µs** | 5.9 µs | **0.26×** (3.9× faster) | `CE_UNCURRIED_APP` + `CE_CASE`/`CE_LET` thunk unwrapping + `loopify` |
| `array/st-splice-sort-5000` | **194.3 µs** | 399.1 µs | **0.49×** (2.05× faster) | Unboxed `ST` array loops + native int sort |
| `game/sudoku-solver` | **250.6 µs** | 498.6 µs | **0.50×** (1.99× faster) | Unboxed local workers + decision trees |
| `array/nub-1000` | **59.5 µs** | 112.4 µs | **0.53×** (1.89× faster) | Exact-semantics `$nubByInt` lowering |
| `rowtolist/record-codec-2000` | **88.6 µs** | 137.3 µs | **0.64×** (1.55× faster) | Record builder fusion + dictionary specialization |
| `vm/brainfuck-interp` | **92.2 µs** | 144.8 µs | **0.64×** (1.57× faster) | Unboxed `ST` loops + switch dispatch |
| `tailrec/tailRecM-either-10000` | **46.8 µs** | 59.6 µs | **0.79×** (1.27× faster) | Verified `tailRecM monadRecEither` fusion + linear `CE_LET` case-of-case + record SROA |
| `list/pipeline-10000` | **162.3 µs** | 183.2 µs | **0.89×** (1.13× faster) | Verified `Data.List.Types.foldableList.foldl` loop fusion |
| `list/sort-guard-struct-1000` | **338.0 µs** | 379.0 µs | **0.89×** (1.12× faster) | 3-arg `Data.Ord.ord*Impl` folding + `Data.List` `foldl` loop fusion |
| `foreign-object/fromFoldable-1000` | **120.1 µs** | 129.2 µs | **0.93×** (1.08× faster) | Verified `$objFromArray` intrinsic |
| `dp/wildcard-match-100` | **211.2 µs** | 212.1 µs | **1.00×** | Ternary-IIFE statement lowering + loop-invariant slot elimination |
| `Red-Black Tree` | **25,275 µs** | 25,332 µs | **1.00×** | Closed-world SMI enums + tagless plain-object ADTs |
| `foreign-object/union-1000` | **417.1 µs** | 416.5 µs | **1.00×** | Verified `$objUnion` / `$objFold` intrinsics |
| `Church Numerals` | **600.4 µs** | 464.0 µs | **1.29×** | Sound uncurried-return workers (`f$r<M>`, 3.7× speedup preserving partial-app divergence) |

### 4.3 Wave 5 & Wave 6 Additions (2027-01-02)

- **PGO (`./scripts/build_pgo.sh`)**: Interleaved 3-round comparison on the 360-module corpus (`--codegen js,sourcemaps --no-cache`): `bpurs` PGO **150.7 ms** median (`148.2 ms` min, `91 MiB` RSS) vs `iris 0.5.0-dev` **169.6 ms** median (`163.8 ms` min, `457 MiB` RSS — **1.13× faster, 5.0× less RAM**). On `b8x --release --main Test.Main` (1,302 modules): **504.7 ms** PGO / **550.3 ms** standard ThinLTO (`255–260 MiB` RSS; **15.8× faster** than `purjs 1.1.1`).
- **Cross-module derived `newtype AppM` specialization**: 300-step `AppM` loop drops from `63 µs/iter` to **`0.335 µs/iter`** (**188×** speedup vs prior `bpurs`, **401×** faster than stock `purs` `134.4 µs/iter`, zero runtime dictionary imports).
- **Wave 6 `polypurs` runtime wins** (quiet 2-round interleaved vs Wave 5, 148/148 exact oracle matches, `--verify-ir` clean):
  - Total runtime drops from **46.54 ms → 42.67 ms** (`−3.87 ms`, **`0.9169×`**; geomean **`0.9746×`** vs Wave 5, **`~0.902×`** vs `purjs 1.1.1`).
  - `variant/open-dispatch-2000`: **`1,774.9 µs → 207.5 µs` (`0.117×`, 8.56× faster)** via verified `Record.Builder` literal fusion + exported-worker unfolding preservation.
  - `set/ops-1000`: **`492.9 µs → 355.8 µs` (`0.722×`, 1.39× faster)** via generalized `$mapBuildInsert` for `Set.fromFoldable` and custom `Map.insert` folds (`app/sales-join-1000`: `71.9 → 66.7 µs`).
  - `Data.Map.Internal.unsafeSplit` now specializes cross-module on composite-key comparators (`unsafeSplit_spec_0`, zero `Data.Ordering` overhead).
- **Official Upstream & Ecosystem Compatibility**:
  - Upstream PureScript `v0.15.17` suite: **824/825** (`395/395` failing, `63/63` warning, `366/367` passing in 5.11 s; sole diff is `passing/TCOMutRec` where `bpurs` TCOs `ntco1..4` instead of stack-overflowing).
  - Ecosystem 4-target suites (Node & Bun `PARITY_OK`): `codec-suite` **157.5 ms** (vs `4,983 ms` purs, 31.6×), `halogen-suite` **227.8 ms** (vs `7,793 ms` purs, 34.2×), `core-tests` **233.9 ms** (vs `12,844 ms` purs, 54.9×), `spago-self` 1,030 mods **635.9 ms** (vs `32,189 ms` purs, 50.6×).
  - CoreFn → `purs-backend-es 1.4.3`: all 360 corpus modules compile cleanly (`rc=0`) with byte-identical `Main.main()` stdout.

### 4.4 Wave 8 Additions (2027-01-02)

- **360-module corpus interleaved cold build (`--codegen js,sourcemaps --no-cache`, 7 runs, non-PGO ThinLTO)**: `bpurs --release` **158.9 ms** min / **163.7 ms** med (`1.00s` user, **95.4 MiB** peak RSS) beats `iris 0.5-dev` **160.9 ms** min / **168.7 ms** med (`1.12s` user, 471.7 MiB RSS — **4.9× less RAM**) without PGO; `bpurs --dev` hits **115.7 ms** min / **117.1 ms** med (**69.0 MiB** RSS — **1.44× faster than `iris`**, **6.8× less RAM**).
- **`b8x` cold compile & memory (`--main Test.Main`, 1,302 reachable modules, `--no-cache`, non-PGO)**:
  - `--release -j 14`: **489.6 ms** min / **497.1 ms** med (**225.9 MiB** peak RSS, down from 565 ms / 266 MiB); `-j 1`: **3,013.7 ms** (**106.5 MiB** RSS, **−30%** vs Wave 7); `--verify-ir` clean across all 1,302 modules in **560 ms** (**220.1 MiB** RSS).
  - `--dev -j 14`: **367.7 ms** min / **370.9 ms** med (**118.2 MiB** RSS).
- **Runtime & Parity (`check_performance.mjs` 21/21 PASS + `polypurs` 148/148 exact match)**:
  - `Snapshot.KnownConstructors05` (`Maybe` of an enum): drops from `5.5 ns` (`3.24×`) to **1.6 ns** on Node and **1.9 ns** on Bun (**1.00×** parity with `purs-backend-es`); `147/147` snapshots (`131/131` exact values on Node & Bun vs `backend-es` `128/131`).
  - `RealAppBench` (362 modules): **15.07 ms** short-run / **48.30 µs/iter** warm on Node (**4.61×** vs `purs`, **4.00×** vs `backend-es`); **41.55 ms** / **58.71 µs/iter** warm on Bun (**4.60×** vs `purs`, **5.02×** vs `backend-es`); minified JS **18.0 KB** (gz **5.6 KB**).
  - `polypurs` `fold/existential-stream-2000`: **1,474.9 µs → 987.3 µs** (**1.49× faster**) via O(N) ANF let-of-let flattening + stale `cx.cands` join-mutation fix; all 303 modules pass `--verify-ir` with 148/148 exact outputs.
  - Hardening: immutable `Record.Builder` literal fusion, `Data.Map` `foldlWithIndex` evaluation-order guard, diamond re-export resolution, manifest-page stale-bucket clearing, deterministic cold/warm `--main` diagnostics & foreign error deferral, in-place `Record.modify`/`set` key order, and verified-library gates for `Record/Unsafe/Union.js` & `Data/Foldable.js`.
