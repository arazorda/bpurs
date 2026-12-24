# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- Compiler revision `1cdcd2d`
- **Generated**: 2026-12-24T11:54:43.203Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (5.77 MiB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 171.9 KiB | 95.8 KiB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KiB | 48.6 KiB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KiB | 47.3 KiB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 270.4 KiB | 131.2 KiB | +36.9% | +169.9% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 451.6 KiB | 146.7 KiB | +53.1% | +201.8% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 458.3 KiB | 147.8 KiB | +54.3% | +204.2% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 451.6 KiB | 146.7 KiB | +53.1% | +201.8% |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (361-Module Corpus)

Benchmark harness (`RealAppBench.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (361 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 361 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 5155.0 ms | 25.37 ms | 1.00x | 22.72 ms | 1.00x | 37.9 KiB (9.4 KiB) | +0.0% | 22.0 KiB (5.9 KiB) | 2.63 MiB |
| purs + purs-backend-es 1.4.3 | 6712.9 ms | 20.61 ms | 1.23x | 27.03 ms | 0.84x | 23.0 KiB (6.8 KiB) | -39.3% | 13.0 KiB (4.1 KiB) | 1.87 MiB |
| purs + purs-backend-es 1.4.3 --int-tags | 6752.2 ms | 21.14 ms | 1.20x | 23.77 ms | 0.96x | 21.5 KiB (6.6 KiB) | -43.1% | 12.4 KiB (3.9 KiB) | 1.91 MiB |
| bpurs --dev | 189.8 ms | 28.14 ms | 0.90x | 24.29 ms | 0.94x | 61.2 KiB (14.1 KiB) | +61.5% | 49.1 KiB (11.2 KiB) | 2.93 MiB |
| bpurs --release | 228.5 ms | 23.91 ms | 1.06x | 23.79 ms | 0.96x | 50.5 KiB (12.9 KiB) | +33.3% | 37.3 KiB (9.9 KiB) | 5.51 MiB |
| bpurs --release --fast-and-loose --abi=tagged-int | 194.8 ms | 21.81 ms | 1.16x | 25.85 ms | 0.88x | 51.5 KiB (13.1 KiB) | +36.0% | 38.0 KiB (10.0 KiB) | 5.57 MiB |
| bpurs --release --tier2 | 212.1 ms | 23.45 ms | 1.08x | 24.79 ms | 0.92x | 50.5 KiB (12.9 KiB) | +33.3% | 37.3 KiB (9.9 KiB) | 5.51 MiB |

### 2.2 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 1.20 | 2.12 | 3.34 | 13.34 | 7.84 | **25.37** |
| Stock purs 0.15.17 | Bun (JSC) | 0.86 | 1.66 | 8.51 | 13.52 | 7.30 | **22.72** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 1.15 | 1.57 | 2.42 | 10.62 | 6.49 | **20.61** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 1.20 | 2.61 | 8.23 | 15.64 | 8.88 | **27.03** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.15 | 1.57 | 2.65 | 10.50 | 6.96 | **21.14** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 1.26 | 2.22 | 8.71 | 15.13 | 6.61 | **23.77** |
| bpurs --dev | Node (V8) | 1.20 | 3.25 | 3.33 | 16.43 | 7.79 | **28.14** |
| bpurs --dev | Bun (JSC) | 0.96 | 2.59 | 8.49 | 14.75 | 7.44 | **24.29** |
| bpurs --release | Node (V8) | 1.17 | 2.09 | 2.27 | 11.29 | 7.12 | **23.91** |
| bpurs --release | Bun (JSC) | 1.16 | 1.76 | 7.98 | 11.67 | 5.46 | **23.79** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.51 | 2.25 | 2.58 | 9.59 | 6.86 | **21.81** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.15 | 2.12 | 8.09 | 14.98 | 4.62 | **25.85** |
| bpurs --release --tier2 | Node (V8) | 1.26 | 2.06 | 2.27 | 11.66 | 7.14 | **23.45** |
| bpurs --release --tier2 | Bun (JSC) | 1.16 | 1.77 | 8.90 | 12.17 | 6.08 | **24.79** |

### 2.3 Warm steady-state median (µs/iter)

After the short benchmark, each workload (including Combined) runs 2000 additional untimed iterations, then 5 timed batches of 1000 iterations. Each batch uses the same input sequence and must match the stock checksum.

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 5.095 | 6.165 | 10.633 | 61.039 | 37.455 | **122.135** |
| Stock purs 0.15.17 | Bun (JSC) | 2.914 | 10.550 | 11.601 | 61.922 | 23.466 | **113.103** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 5.012 | 5.239 | 8.774 | 48.547 | 30.843 | **101.134** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 5.238 | 4.672 | 10.743 | 74.140 | 23.306 | **133.515** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 5.136 | 5.405 | 9.007 | 46.844 | 30.766 | **98.421** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 4.669 | 4.357 | 10.731 | 72.287 | 23.268 | **127.092** |
| bpurs --dev | Node (V8) | 4.868 | 9.408 | 10.542 | 67.661 | 36.558 | **134.472** |
| bpurs --dev | Bun (JSC) | 2.687 | 13.022 | 13.068 | 59.838 | 24.837 | **118.464** |
| bpurs --release | Node (V8) | 5.241 | 6.625 | 8.308 | 56.147 | 35.710 | **114.383** |
| bpurs --release | Bun (JSC) | 5.282 | 8.038 | 9.168 | 54.479 | 23.985 | **102.098** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 5.182 | 6.622 | 8.293 | 44.266 | 33.802 | **99.430** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 5.716 | 8.969 | 9.163 | 63.288 | 23.799 | **108.236** |
| bpurs --release --tier2 | Node (V8) | 5.186 | 6.575 | 8.199 | 55.010 | 34.477 | **110.149** |
| bpurs --release --tier2 | Bun (JSC) | 4.965 | 9.938 | 9.768 | 57.851 | 24.980 | **118.729** |

### 2.4 Release comparison

With `--verify-ir`, bpurs built the application in 228.5 ms. Stock purs plus backend-es took 6712.9 ms (29.38× as long). The bpurs minified bundle was 2.20× the size of the backend-es bundle.

Warm time per iteration was 114.383 µs on V8 and 102.098 µs on JSC, compared with 101.134 µs and 133.515 µs for backend-es.
