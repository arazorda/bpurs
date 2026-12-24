# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-24T17:45:36.392Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (6.40 MiB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

Measured `eb19249` with Blood `0.0.22` (`609f4152`) and blood-ml `0.0.11` (`08c74f5c`). The suites ran sequentially on a shared host. We checked load before each group, but unrelated jobs resumed during testing. Treat small timing differences with caution.

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 171.9 KiB | 95.8 KiB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KiB | 48.6 KiB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KiB | 47.3 KiB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 259.6 KiB | 131.3 KiB | +37.0% | +170.1% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 179.6 KiB | 79.1 KiB | -17.5% | +62.7% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 185.3 KiB | 80.7 KiB | -15.8% | +66.0% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 179.6 KiB | 79.1 KiB | -17.5% | +62.7% |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 5459 ms | 26.11 ms | 1.00x | 24.95 ms | 1.00x | 37.9 KiB (9.4 KiB) | +0.0% | 22.0 KiB (5.9 KiB) | 2.63 MiB |
| purs + purs-backend-es 1.4.3 | 7047 ms | 21.32 ms | 1.22x | 25.29 ms | 0.99x | 23.0 KiB (6.8 KiB) | -39.3% | 13.0 KiB (4.1 KiB) | 1.87 MiB |
| purs + purs-backend-es 1.4.3 --int-tags | 7009 ms | 20.83 ms | 1.25x | 24.30 ms | 1.03x | 21.5 KiB (6.6 KiB) | -43.1% | 12.4 KiB (3.9 KiB) | 1.91 MiB |
| bpurs --dev | 89 ms | 25.82 ms | 1.01x | 25.70 ms | 0.97x | 82.9 KiB (18.3 KiB) | +118.8% | 70.6 KiB (15.5 KiB) | 2.98 MiB |
| bpurs --release | 140 ms | 16.86 ms | 1.55x | 20.68 ms | 1.21x | 23.2 KiB (7.4 KiB) | -38.8% | 13.2 KiB (4.5 KiB) | 2.28 MiB |
| bpurs --release --fast-and-loose --abi=tagged-int | 135 ms | 19.60 ms | 1.33x | 23.49 ms | 1.06x | 24.3 KiB (7.5 KiB) | -35.8% | 13.9 KiB (4.6 KiB) | 2.34 MiB |
| bpurs --release --tier2 | 138 ms | 16.77 ms | 1.56x | 22.14 ms | 1.13x | 23.2 KiB (7.4 KiB) | -38.8% | 13.2 KiB (4.5 KiB) | 2.28 MiB |

### Exact RealAppBench bundle sizes and combined medians

| Compiler | Build ms | V8 ms | JSC ms | Warm V8 µs/iter | Warm JSC µs/iter | Min / gzip B | Values per engine |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Stock purs 0.15.17` | 5,458.6 | 26.11 | 24.95 | 124.985 | 119.681 | 38,795 / 9,668 | 131/131 |
| `purs + purs-backend-es 1.4.3` | 7,046.5 | 21.32 | 25.29 | 101.622 | 132.166 | 23,541 / 7,011 | 128/131 |
| `purs + purs-backend-es 1.4.3 --int-tags` | 7,009.2 | 20.83 | 24.30 | 99.378 | 124.655 | 22,055 / 6,766 | 128/131 |
| `bpurs --dev` | 89.3 | 25.82 | 25.70 | 124.408 | 119.249 | 84,866 / 18,766 | 131/131 |
| `bpurs --release` | 140.2 | 16.86 | 20.68 | 80.226 | 86.586 | 23,758 / 7,628 | 131/131 |
| `bpurs --release --fast-and-loose --abi=tagged-int` | 135.4 | 19.60 | 23.49 | 96.760 | 97.024 | 24,913 / 7,721 | 131/131 |
| `bpurs --release --tier2` | 137.7 | 16.77 | 22.14 | 81.306 | 88.326 | 23,754 / 7,626 | 131/131 |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.26 | 2.27 | 3.50 | 13.41 | 7.80 | **26.11** |
| Stock purs 0.15.17 | Bun (JSC) | 0.98 | 1.96 | 9.36 | 14.82 | 8.32 | **24.95** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.16 | 1.66 | 2.59 | 10.70 | 6.76 | **21.32** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.29 | 2.42 | 8.89 | 16.33 | 9.44 | **25.29** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.11 | 1.56 | 2.66 | 10.09 | 6.74 | **20.83** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.12 | 2.09 | 8.47 | 15.02 | 8.88 | **24.30** |
| bpurs --dev | Node (V8) | 1.17 | 2.63 | 3.06 | 13.16 | 7.85 | **25.82** |
| bpurs --dev | Bun (JSC) | 0.94 | 2.76 | 10.20 | 13.81 | 8.15 | **25.70** |
| bpurs --release | Node (V8) | 0.88 | 2.45 | 2.43 | 8.39 | 4.38 | **16.86** |
| bpurs --release | Bun (JSC) | 0.73 | 2.37 | 8.47 | 13.03 | 4.93 | **20.68** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.13 | 2.25 | 2.40 | 9.35 | 7.19 | **19.60** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.08 | 2.69 | 6.83 | 13.77 | 6.74 | **23.49** |
| bpurs --release --tier2 | Node (V8) | 0.81 | 2.33 | 2.51 | 8.69 | 4.29 | **16.77** |
| bpurs --release --tier2 | Bun (JSC) | 0.75 | 2.53 | 8.81 | 13.22 | 5.16 | **22.14** |

### 2.3 Warm steady-state median (µs/iter)

After the short benchmark, each workload (including Combined) runs 2000 additional untimed iterations, then 5 timed batches of 1000 iterations. Each batch uses the same input sequence and must match the stock checksum.

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 5.40 | 6.53 | 10.64 | 63.31 | 37.59 | **124.98** |
| Stock purs 0.15.17 | Bun (JSC) | 3.45 | 12.51 | 12.61 | 69.15 | 25.12 | **119.68** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 5.11 | 5.20 | 8.83 | 49.16 | 31.48 | **101.62** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 4.77 | 4.08 | 10.54 | 75.73 | 23.06 | **132.17** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 5.10 | 5.32 | 9.27 | 48.02 | 30.91 | **99.38** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 4.86 | 4.61 | 9.72 | 75.19 | 23.49 | **124.66** |
| bpurs --dev | Node (V8) | 4.98 | 8.52 | 10.25 | 61.99 | 37.46 | **124.41** |
| bpurs --dev | Bun (JSC) | 2.84 | 16.94 | 14.15 | 57.75 | 25.59 | **119.25** |
| bpurs --release | Node (V8) | 3.54 | 6.66 | 7.96 | 40.95 | 19.27 | **80.23** |
| bpurs --release | Bun (JSC) | 2.90 | 11.58 | 9.35 | 42.50 | 20.23 | **86.59** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 5.29 | 6.50 | 7.88 | 43.21 | 32.02 | **96.76** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 5.48 | 8.46 | 8.95 | 53.51 | 22.19 | **97.02** |
| bpurs --release --tier2 | Node (V8) | 3.53 | 6.58 | 7.86 | 40.01 | 19.15 | **81.31** |
| bpurs --release --tier2 | Bun (JSC) | 2.97 | 11.57 | 7.84 | 42.46 | 20.73 | **88.33** |

### 2.4 Release and backend-es

After warmup, the combined workload took 80.226 µs on V8 and 86.586 µs on JSC with `bpurs --release`. The backend-es defaults took 101.622 and 132.166 µs respectively. The minified bpurs bundle was 217 bytes larger, or 617 bytes larger after gzip. The runtime figures below cover the shorter 200-iteration batches.

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 361 modules in **140 ms** vs **7047 ms** for `purs + purs-backend-es` (**50.3x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 16.86 ms (1.55x vs `purs`), `--fast-and-loose --abi=tagged-int` = 19.60 ms (1.33x), `--tier2` = 16.77 ms (1.56x), vs `purs-backend-es` = 21.32 ms (1.22x).
- **JSC (Bun) runtime**: `bpurs --release` = 20.68 ms (1.21x vs `purs`), `--fast-and-loose --abi=tagged-int` = 23.49 ms (1.06x), `--tier2` = 22.14 ms (1.13x), vs `purs-backend-es` = 25.29 ms (0.99x).
- **Bundle size**: `RealAppBench` minified bundle is 23.2 KiB (`bpurs --release`, -38.8% vs `purs`), 24.3 KiB (`--abi=tagged-int`), 23.2 KiB (`--tier2`), vs 23.0 KiB (`purs-backend-es`, -39.3% vs `purs`).
