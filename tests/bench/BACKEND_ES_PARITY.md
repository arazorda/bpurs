# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-24T15:47:56.239Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (6.25 MB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.0`
  - `bun` (JSC): `1.4.5`

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 171.9 KB | 95.8 KB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KB | 48.6 KB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KB | 47.3 KB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 270.4 KB | 131.2 KB | +36.9% | +169.9% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 179.2 KB | 78.8 KB | -17.7% | +62.2% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 184.9 KB | 80.4 KB | -16.1% | +65.5% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 179.2 KB | 78.8 KB | -17.7% | +62.2% |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 5345 ms | 25.46 ms | 1.00x | 25.52 ms | 1.00x | 37.9 KB (9.4 KB) | +0.0% | 22.0 KB (5.9 KB) | 2.63 MB |
| purs + purs-backend-es 1.4.3 | 6920 ms | 21.34 ms | 1.19x | 25.33 ms | 1.01x | 23.0 KB (6.8 KB) | -39.3% | 13.0 KB (4.1 KB) | 1.87 MB |
| purs + purs-backend-es 1.4.3 --int-tags | 6907 ms | 20.33 ms | 1.25x | 24.77 ms | 1.03x | 21.5 KB (6.6 KB) | -43.1% | 12.4 KB (3.9 KB) | 1.91 MB |
| bpurs --dev | 80 ms | 27.71 ms | 0.92x | 24.91 ms | 1.02x | 61.2 KB (14.1 KB) | +61.5% | 49.1 KB (11.2 KB) | 2.93 MB |
| bpurs --release | 122 ms | 20.87 ms | 1.22x | 22.99 ms | 1.11x | 22.8 KB (7.3 KB) | -39.8% | 12.9 KB (4.4 KB) | 2.54 MB |
| bpurs --release --fast-and-loose --abi=tagged-int | 122 ms | 19.97 ms | 1.27x | 25.20 ms | 1.01x | 24.3 KB (7.5 KB) | -35.8% | 13.9 KB (4.6 KB) | 2.60 MB |
| bpurs --release --tier2 | 120 ms | 20.94 ms | 1.22x | 21.68 ms | 1.18x | 22.8 KB (7.3 KB) | -39.8% | 12.9 KB (4.4 KB) | 2.54 MB |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.17 | 2.22 | 3.35 | 13.12 | 7.93 | **25.46** |
| Stock purs 0.15.17 | Bun (JSC) | 1.16 | 2.14 | 9.91 | 14.56 | 8.86 | **25.52** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.12 | 1.56 | 2.57 | 10.54 | 6.66 | **21.34** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.16 | 2.26 | 9.00 | 16.42 | 9.29 | **25.33** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.11 | 1.54 | 2.42 | 9.96 | 6.74 | **20.33** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.23 | 2.25 | 8.86 | 15.68 | 5.70 | **24.77** |
| bpurs --dev | Node (V8) | 1.17 | 2.76 | 3.29 | 14.30 | 7.63 | **27.71** |
| bpurs --dev | Bun (JSC) | 0.98 | 3.18 | 8.73 | 14.96 | 7.86 | **24.91** |
| bpurs --release | Node (V8) | 1.22 | 2.29 | 2.20 | 10.43 | 6.90 | **20.87** |
| bpurs --release | Bun (JSC) | 1.04 | 2.37 | 8.21 | 13.11 | 6.00 | **22.99** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.23 | 2.31 | 2.29 | 9.19 | 6.76 | **19.97** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.14 | 2.93 | 8.00 | 14.25 | 6.08 | **25.20** |
| bpurs --release --tier2 | Node (V8) | 1.21 | 2.32 | 2.28 | 10.47 | 6.81 | **20.94** |
| bpurs --release --tier2 | Bun (JSC) | 1.19 | 2.92 | 8.33 | 14.13 | 6.25 | **21.68** |

### 2.3 Warm steady-state median (µs/iter)

After the short benchmark, each workload (including Combined) runs 2000 additional untimed iterations, then 5 timed batches of 1000 iterations. Each batch uses the same input sequence and must match the stock checksum.

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 5.22 | 6.54 | 10.84 | 61.95 | 37.19 | **122.95** |
| Stock purs 0.15.17 | Bun (JSC) | 2.90 | 11.96 | 13.24 | 70.22 | 25.65 | **122.71** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 4.84 | 5.25 | 9.55 | 48.78 | 31.43 | **103.32** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 4.57 | 4.41 | 10.13 | 70.65 | 23.50 | **126.11** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 4.98 | 5.17 | 9.00 | 45.85 | 30.77 | **98.80** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 4.55 | 4.22 | 10.86 | 72.67 | 24.20 | **126.39** |
| bpurs --dev | Node (V8) | 4.89 | 9.70 | 10.70 | 70.41 | 38.55 | **137.89** |
| bpurs --dev | Bun (JSC) | 3.00 | 14.04 | 13.54 | 63.71 | 26.10 | **125.14** |
| bpurs --release | Node (V8) | 5.14 | 6.61 | 7.80 | 49.45 | 31.83 | **102.63** |
| bpurs --release | Bun (JSC) | 6.84 | 11.66 | 9.00 | 56.66 | 22.13 | **107.80** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 5.26 | 6.16 | 7.85 | 44.41 | 32.69 | **100.25** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 7.50 | 8.93 | 9.27 | 60.26 | 25.29 | **104.94** |
| bpurs --release --tier2 | Node (V8) | 5.11 | 6.53 | 7.69 | 48.70 | 32.20 | **103.82** |
| bpurs --release --tier2 | Bun (JSC) | 6.49 | 12.70 | 8.65 | 60.49 | 22.08 | **102.15** |

### 2.4 Honest Comparison Summary (`bpurs --release` vs `purs-backend-es 1.4.3`)

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 361 modules in **122 ms** vs **6920 ms** for `purs + purs-backend-es` (**56.7x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 20.87 ms (1.22x vs `purs`), `--fast-and-loose --abi=tagged-int` = 19.97 ms (1.27x), `--tier2` = 20.94 ms (1.22x), vs `purs-backend-es` = 21.34 ms (1.19x).
- **JSC (Bun) runtime**: `bpurs --release` = 22.99 ms (1.11x vs `purs`), `--fast-and-loose --abi=tagged-int` = 25.20 ms (1.01x), `--tier2` = 21.68 ms (1.18x), vs `purs-backend-es` = 25.33 ms (1.01x).
- **Bundle size**: `RealAppBench` minified bundle is 22.8 KB (`bpurs --release`, -39.8% vs `purs`), 24.3 KB (`--abi=tagged-int`), 22.8 KB (`--tier2`), vs 23.0 KB (`purs-backend-es`, -39.3% vs `purs`).
