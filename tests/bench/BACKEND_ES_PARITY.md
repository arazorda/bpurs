# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-24T08:45:06.934Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (5.11 MB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **142/147 (96.6%)** frontend-compatible snapshots compile cleanly with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **0 optimizer regressions vs `bpurs --dev`**, **+2 `IntDiv` runtime fixes over `bpurs --dev`** (`InlineReferencePrimOpInt`, `PrimOpIntDiv`), and **124/124 (100%)** exported-value parity on both Node & Bun (the 3 load/main errors — `DefaultRulesEq01`, `HalogenVDomST02`, `ProfunctorLenses01` — fail identically in `bpurs --dev` due to upstream `bpurs_typecheck`/`bpurs_elab` dictionary-parameter bugs outside this slice).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (142 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 140/140 | 3/3 · 2/2 | 126/126 | 126/126 | 158.5 KB | 88.2 KB | +0.0% | +92.6% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 140/140 | 3/3 · 2/2 | 123/126 | 123/126 | 73.0 KB | 45.8 KB | -48.1% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 140/140 | 3/3 · 2/2 | 123/126 | 123/126 | 74.7 KB | 44.5 KB | -49.6% | -2.8% |
| bpurs --dev | 142/147 | 142/142 | 136/140 | 1/3 · 2/2 | 115/115 | 115/115 | 246.5 KB | 121.1 KB | +37.2% | +164.3% |
| bpurs --release | 142/147 | 142/142 | 138/140 | 2/3 · 2/2 | 124/124 | 124/124 | 420.4 KB | 174.7 KB | +98.0% | +281.5% |
| bpurs --release --fast-and-loose --abi=tagged-int | 142/147 | 142/142 | 138/140 | 2/3 · 2/2 | 124/124 | 124/124 | 426.8 KB | 175.5 KB | +98.9% | +283.2% |
| bpurs --release --tier2 | 142/147 | 142/142 | 138/140 | 2/3 · 2/2 | 124/124 | 124/124 | 428.6 KB | 176.3 KB | +99.8% | +284.9% |

### Frontend-Blocked Snapshots (5/147, outside `bpurs_core`/`bpurs_opt`/`bpurs_driver`)

| Snapshot | Error Code | Upstream Frontend Cause |
| --- | --- | --- |
| `Snapshot.CaseGuarded` | `ErrorParsingModule` | Snapshot.CaseGuarded: Expected '->', found end of indented block |
| `Snapshot.ConvertableOptions01` | `NoInstanceFound` | ConvertableOptions: No type class instance found in instance convertRecordOptionsCons. |
| `Snapshot.Heterogeneous01` | `NoInstanceFound` | Heterogeneous.Folding: No type class instance found in instance foldlRecordCons. |
| `Snapshot.Variant01` | `TypesDoNotUnify` | Snapshot.Variant01: Could not match type #5967 with type #6428 |
| `Snapshot.Variant02` | `NoInstanceFound` | Snapshot.Variant02: No type class instance found in instance variantBuildMatchCons. |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 5079 ms | 25.45 ms | 1.00x | 23.21 ms | 1.00x | 37.9 KB (9.4 KB) | +0.0% | 22.0 KB (5.9 KB) | 2.63 MB |
| purs + purs-backend-es 1.4.3 | 6461 ms | 20.89 ms | 1.22x | 24.78 ms | 0.94x | 23.0 KB (6.8 KB) | -39.3% | 13.0 KB (4.1 KB) | 1.87 MB |
| purs + purs-backend-es 1.4.3 --int-tags | 6638 ms | 19.95 ms | 1.28x | 22.47 ms | 1.03x | 21.5 KB (6.6 KB) | -43.1% | 12.4 KB (3.9 KB) | 1.91 MB |
| bpurs --dev | 253 ms | 50.18 ms | 0.51x | 51.99 ms | 0.45x | 61.7 KB (13.7 KB) | +63.0% | 49.2 KB (10.9 KB) | 2.87 MB |
| bpurs --release | 309 ms | 26.87 ms | 0.95x | 27.78 ms | 0.84x | 94.0 KB (21.3 KB) | +148.0% | 77.1 KB (17.5 KB) | 5.38 MB |
| bpurs --release --fast-and-loose --abi=tagged-int | 273 ms | 23.15 ms | 1.10x | 28.93 ms | 0.80x | 94.3 KB (21.5 KB) | +148.9% | 77.2 KB (17.6 KB) | 5.44 MB |
| bpurs --release --tier2 | 295 ms | 27.34 ms | 0.93x | 26.45 ms | 0.88x | 94.6 KB (21.5 KB) | +149.7% | 77.5 KB (17.6 KB) | 5.45 MB |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.15 | 2.10 | 3.53 | 13.69 | 7.89 | **25.45** |
| Stock purs 0.15.17 | Bun (JSC) | 0.88 | 1.64 | 8.54 | 13.84 | 7.27 | **23.21** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.08 | 1.54 | 2.65 | 10.63 | 6.62 | **20.89** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.10 | 2.10 | 8.06 | 15.86 | 8.30 | **24.78** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.12 | 1.55 | 2.55 | 10.02 | 6.86 | **19.95** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.13 | 2.05 | 7.66 | 15.17 | 7.89 | **22.47** |
| bpurs --dev | Node (V8) | 1.14 | 2.81 | 4.52 | 36.49 | 7.71 | **50.18** |
| bpurs --dev | Bun (JSC) | 1.01 | 2.55 | 10.22 | 42.88 | 7.39 | **51.99** |
| bpurs --release | Node (V8) | 1.20 | 3.03 | 2.43 | 14.53 | 7.21 | **26.87** |
| bpurs --release | Bun (JSC) | 1.12 | 1.60 | 6.69 | 16.53 | 5.27 | **27.78** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.16 | 2.07 | 3.48 | 11.15 | 6.85 | **23.15** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.10 | 1.77 | 7.67 | 16.59 | 4.60 | **28.93** |
| bpurs --release --tier2 | Node (V8) | 1.18 | 2.34 | 2.51 | 14.92 | 7.21 | **27.34** |
| bpurs --release --tier2 | Bun (JSC) | 1.02 | 1.67 | 6.73 | 16.75 | 4.93 | **26.45** |

### 2.3 Honest Comparison Summary (`bpurs --release` vs `purs-backend-es 1.4.3`)

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 361 modules in **309 ms** vs **6461 ms** for `purs + purs-backend-es` (**20.9x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 26.87 ms (0.95x vs `purs`), `--fast-and-loose --abi=tagged-int` = 23.15 ms (1.10x), `--tier2` = 27.34 ms (0.93x), vs `purs-backend-es` = 20.89 ms (1.22x).
- **JSC (Bun) runtime**: `bpurs --release` = 27.78 ms (0.84x vs `purs`), `--fast-and-loose --abi=tagged-int` = 28.93 ms (0.80x), `--tier2` = 26.45 ms (0.88x), vs `purs-backend-es` = 24.78 ms (0.94x).
- **Bundle size**: `RealAppBench` minified bundle is 94.0 KB (`bpurs --release`, +148.0% vs `purs`), 94.3 KB (`--abi=tagged-int`), 94.6 KB (`--tier2`), vs 23.0 KB (`purs-backend-es`, -39.3% vs `purs`).
