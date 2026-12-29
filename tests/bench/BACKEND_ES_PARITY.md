# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-29T22:04:30.896Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (6.67 MB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 132/132 | 132/132 | 171.9 KB | 95.8 KB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KB | 48.6 KB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KB | 47.3 KB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 258.6 KB | 110.2 KB | +15.0% | +126.6% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 124.4 KB | 71.4 KB | -25.5% | +46.8% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 125.2 KB | 72.4 KB | -24.5% | +48.9% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 123.6 KB | 71.0 KB | -25.9% | +46.0% |

### Hot loops from the snapshots (best ns per call)

| Benchmark | Engine | `purs` | `backend-es` | `bpurs --release` | `--tier2` | release vs `backend-es` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| ST.for + modify (1000) | Node (V8) | 62315.8 | 8391.6 | 1008.1 | 1021.7 | 0.12x |
| ST.for + if/modify (1000) | Node (V8) | 28208.3 | 7729.9 | 784 | 779.5 | 0.10x |
| Halogen diffWithIxE (200) | Node (V8) | 12809.8 | 2136.4 | 401.4 | 394.7 | 0.19x |
| Halogen diffWithKeyAndIxE (50) | Node (V8) | 6348.9 | 2555.8 | 2173 | 2190.4 | 0.85x |
| Record Eq (3 fields) | Node (V8) | 72.4 | 11.7 | 14.1 | 13.7 | 1.21x |
| Array pattern loop | Node (V8) | 19.5 | 11.8 | 21.3 | 21.3 | 1.81x |
| Maybe of an enum | Node (V8) | 11.1 | 6.3 | 13.8 | 10.2 | 2.19x |
| ST.for + modify (1000) | Bun (JSC) | 46036.9 | 9388.5 | 812.6 | 966.6 | 0.09x |
| ST.for + if/modify (1000) | Bun (JSC) | 26127.4 | 2317.9 | 683.4 | 676.3 | 0.29x |
| Halogen diffWithIxE (200) | Bun (JSC) | 18544.7 | 790.5 | 429.6 | 425.6 | 0.54x |
| Halogen diffWithKeyAndIxE (50) | Bun (JSC) | 7065.1 | 468.2 | 413.4 | 410.6 | 0.88x |
| Record Eq (3 fields) | Bun (JSC) | 69.6 | 6.3 | 10 | 9.7 | 1.59x |
| Array pattern loop | Bun (JSC) | 50.6 | 15.5 | 38.9 | 40.3 | 2.51x |
| Maybe of an enum | Bun (JSC) | 11 | 4.1 | 10.3 | 8.8 | 2.51x |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 5477 ms | 26.72 ms | 1.00x | 24.94 ms | 1.00x | 37.9 KB (9.4 KB) | +0.0% | 22.0 KB (5.9 KB) | 2.63 MB |
| purs + purs-backend-es 1.4.3 | 7121 ms | 21.02 ms | 1.27x | 27.41 ms | 0.91x | 23.0 KB (6.8 KB) | -39.3% | 13.0 KB (4.1 KB) | 1.87 MB |
| purs + purs-backend-es 1.4.3 --int-tags | 7661 ms | 31.86 ms | 0.84x | 44.69 ms | 0.56x | 21.5 KB (6.6 KB) | -43.1% | 12.4 KB (3.9 KB) | 1.91 MB |
| bpurs --dev | 104 ms | 29.35 ms | 0.91x | 27.31 ms | 0.91x | 40.9 KB (10.2 KB) | +8.0% | 23.3 KB (6.3 KB) | 2.94 MB |
| bpurs --release | 135 ms | 11.52 ms | 2.32x | 11.83 ms | 2.11x | 22.4 KB (7.1 KB) | -40.8% | 13.3 KB (4.5 KB) | 1.69 MB |
| bpurs --release --fast-and-loose --abi=tagged-int | 132 ms | 10.00 ms | 2.67x | 12.22 ms | 2.04x | 23.0 KB (7.3 KB) | -39.4% | 13.6 KB (4.6 KB) | 1.65 MB |
| bpurs --release --tier2 | 156 ms | 10.98 ms | 2.43x | 12.04 ms | 2.07x | 22.4 KB (7.1 KB) | -40.8% | 13.3 KB (4.5 KB) | 1.69 MB |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.21 | 2.27 | 3.39 | 13.47 | 8.08 | **26.72** |
| Stock purs 0.15.17 | Bun (JSC) | 0.97 | 1.92 | 8.83 | 14.53 | 7.46 | **24.94** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.13 | 1.67 | 2.60 | 10.41 | 6.68 | **21.02** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.10 | 2.08 | 8.88 | 16.44 | 8.13 | **27.41** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 2.41 | 2.62 | 5.22 | 14.50 | 7.97 | **31.86** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.41 | 2.66 | 9.41 | 17.88 | 9.43 | **44.69** |
| bpurs --dev | Node (V8) | 1.38 | 3.29 | 3.63 | 15.23 | 9.23 | **29.35** |
| bpurs --dev | Bun (JSC) | 1.00 | 2.62 | 9.40 | 13.17 | 7.03 | **27.31** |
| bpurs --release | Node (V8) | 0.53 | 0.94 | 2.26 | 7.74 | 1.03 | **11.52** |
| bpurs --release | Bun (JSC) | 0.63 | 1.24 | 6.22 | 7.59 | 0.89 | **11.83** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 0.57 | 0.94 | 2.06 | 6.49 | 1.02 | **10.00** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 0.59 | 1.18 | 2.76 | 8.46 | 0.95 | **12.22** |
| bpurs --release --tier2 | Node (V8) | 0.52 | 0.88 | 2.01 | 7.66 | 0.99 | **10.98** |
| bpurs --release --tier2 | Bun (JSC) | 0.61 | 1.00 | 6.22 | 7.48 | 0.93 | **12.04** |

### 2.3 Warm steady-state median (µs/iter)

After the short benchmark, each workload (including Combined) runs 2000 additional untimed iterations, then 5 timed batches of 1000 iterations. Each batch uses the same input sequence and must match the stock checksum.

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 5.39 | 6.72 | 11.30 | 65.17 | 37.44 | **129.09** |
| Stock purs 0.15.17 | Bun (JSC) | 2.91 | 11.37 | 12.41 | 66.44 | 24.80 | **132.80** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 4.90 | 5.49 | 9.13 | 49.72 | 31.38 | **101.25** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 4.48 | 5.17 | 10.99 | 83.87 | 33.93 | **213.61** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 5.68 | 8.69 | 14.43 | 75.00 | 55.84 | **191.15** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 11.61 | 7.67 | 12.55 | 111.00 | 43.08 | **260.43** |
| bpurs --dev | Node (V8) | 5.60 | 8.57 | 10.09 | 61.27 | 37.44 | **124.67** |
| bpurs --dev | Bun (JSC) | 8.32 | 16.98 | 14.69 | 54.28 | 25.74 | **112.74** |
| bpurs --release | Node (V8) | 0.66 | 2.04 | 7.54 | 36.91 | 5.05 | **55.91** |
| bpurs --release | Bun (JSC) | 0.69 | 4.50 | 7.47 | 39.52 | 4.50 | **56.89** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 0.72 | 2.08 | 7.67 | 30.77 | 5.00 | **46.09** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 0.68 | 5.18 | 7.85 | 42.20 | 4.50 | **58.24** |
| bpurs --release --tier2 | Node (V8) | 0.66 | 2.11 | 7.57 | 37.89 | 4.75 | **52.42** |
| bpurs --release --tier2 | Bun (JSC) | 0.71 | 4.80 | 8.46 | 38.11 | 4.63 | **55.04** |

### 2.4 Honest Comparison Summary (`bpurs --release` vs `purs-backend-es 1.4.3`)

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 361 modules in **135 ms** vs **7121 ms** for `purs + purs-backend-es` (**52.7x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 11.52 ms (2.32x vs `purs`), `--fast-and-loose --abi=tagged-int` = 10.00 ms (2.67x), `--tier2` = 10.98 ms (2.43x), vs `purs-backend-es` = 21.02 ms (1.27x).
- **JSC (Bun) runtime**: `bpurs --release` = 11.83 ms (2.11x vs `purs`), `--fast-and-loose --abi=tagged-int` = 12.22 ms (2.04x), `--tier2` = 12.04 ms (2.07x), vs `purs-backend-es` = 27.41 ms (0.91x).
- **Bundle size**: `RealAppBench` minified bundle is 22.4 KB (`bpurs --release`, -40.8% vs `purs`), 23.0 KB (`--abi=tagged-int`), 22.4 KB (`--tier2`), vs 23.0 KB (`purs-backend-es`, -39.3% vs `purs`).
