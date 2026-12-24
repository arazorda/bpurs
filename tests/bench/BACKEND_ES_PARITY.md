# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-24T10:04:25.026Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (5.56 MB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 171.9 KB | 95.8 KB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KB | 48.6 KB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KB | 47.3 KB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 268.7 KB | 131.2 KB | +36.9% | +169.9% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 446.7 KB | 183.3 KB | +91.3% | +277.0% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 453.4 KB | 184.2 KB | +92.2% | +278.9% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 455.2 KB | 184.8 KB | +92.9% | +280.3% |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 4899 ms | 24.60 ms | 1.00x | 22.18 ms | 1.00x | 37.9 KB (9.4 KB) | +0.0% | 22.0 KB (5.9 KB) | 2.63 MB |
| purs + purs-backend-es 1.4.3 | 6304 ms | 20.26 ms | 1.21x | 24.07 ms | 0.92x | 23.0 KB (6.8 KB) | -39.3% | 13.0 KB (4.1 KB) | 1.87 MB |
| purs + purs-backend-es 1.4.3 --int-tags | 6318 ms | 19.43 ms | 1.27x | 21.69 ms | 1.02x | 21.5 KB (6.6 KB) | -43.1% | 12.4 KB (3.9 KB) | 1.91 MB |
| bpurs --dev | 212 ms | 48.03 ms | 0.51x | 50.47 ms | 0.44x | 62.9 KB (14.1 KB) | +65.9% | 50.4 KB (11.3 KB) | 2.91 MB |
| bpurs --release | 266 ms | 26.07 ms | 0.94x | 26.51 ms | 0.84x | 94.3 KB (21.5 KB) | +148.9% | 77.4 KB (17.6 KB) | 5.39 MB |
| bpurs --release --fast-and-loose --abi=tagged-int | 272 ms | 21.95 ms | 1.12x | 27.75 ms | 0.80x | 94.7 KB (21.7 KB) | +149.9% | 77.5 KB (17.8 KB) | 5.46 MB |
| bpurs --release --tier2 | 276 ms | 26.58 ms | 0.93x | 27.30 ms | 0.81x | 94.9 KB (21.7 KB) | +150.5% | 77.8 KB (17.7 KB) | 5.46 MB |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.13 | 2.03 | 3.38 | 13.00 | 7.62 | **24.60** |
| Stock purs 0.15.17 | Bun (JSC) | 0.93 | 1.73 | 8.41 | 14.41 | 7.12 | **22.18** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.09 | 1.47 | 2.34 | 10.30 | 6.45 | **20.26** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.09 | 2.02 | 7.66 | 15.40 | 7.81 | **24.07** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.11 | 1.60 | 2.35 | 9.98 | 6.30 | **19.43** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.08 | 2.06 | 7.65 | 14.76 | 7.69 | **21.69** |
| bpurs --dev | Node (V8) | 1.13 | 2.70 | 4.10 | 35.07 | 7.65 | **48.03** |
| bpurs --dev | Bun (JSC) | 0.94 | 2.57 | 10.02 | 40.89 | 7.29 | **50.47** |
| bpurs --release | Node (V8) | 1.17 | 2.26 | 2.56 | 14.92 | 7.09 | **26.07** |
| bpurs --release | Bun (JSC) | 1.14 | 1.62 | 6.75 | 16.31 | 5.08 | **26.51** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.14 | 2.16 | 2.51 | 11.26 | 6.79 | **21.95** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.08 | 1.76 | 7.51 | 16.51 | 4.70 | **27.75** |
| bpurs --release --tier2 | Node (V8) | 1.16 | 2.26 | 2.49 | 14.48 | 6.99 | **26.58** |
| bpurs --release --tier2 | Bun (JSC) | 1.11 | 1.71 | 6.60 | 16.70 | 4.96 | **27.30** |

### 2.3 Honest Comparison Summary (`bpurs --release` vs `purs-backend-es 1.4.3`)

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 361 modules in **266 ms** vs **6304 ms** for `purs + purs-backend-es` (**23.7x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 26.07 ms (0.94x vs `purs`), `--fast-and-loose --abi=tagged-int` = 21.95 ms (1.12x), `--tier2` = 26.58 ms (0.93x), vs `purs-backend-es` = 20.26 ms (1.21x).
- **JSC (Bun) runtime**: `bpurs --release` = 26.51 ms (0.84x vs `purs`), `--fast-and-loose --abi=tagged-int` = 27.75 ms (0.80x), `--tier2` = 27.30 ms (0.81x), vs `purs-backend-es` = 24.07 ms (0.92x).
- **Bundle size**: `RealAppBench` minified bundle is 94.3 KB (`bpurs --release`, +148.9% vs `purs`), 94.7 KB (`--abi=tagged-int`), 94.9 KB (`--tier2`), vs 23.0 KB (`purs-backend-es`, -39.3% vs `purs`).
