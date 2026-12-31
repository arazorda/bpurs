# `bpurs` Cross-Module Optimizer: `purs-backend-es` Snapshot Parity & Real-App Benchmarks

- **Generated**: 2026-12-31T17:25:37.172Z
- **Host**: darwin arm64 (Apple M4 Pro, 14 cores)
- **Toolchain**:
  - `bpurs`: release `--opt 3` binary (6.85 MB)
  - `purs`: `0.15.17 [development build; commit: UNKNOWN]`
  - `purs-backend-es`: `v1.4.3` (pinned commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`)
  - `node` (V8): `v26.15.1`
  - `bun` (JSC): `1.4.5`

Run timings depend on host load. Compare modes within the same run and repeat on an idle machine before using small differences to choose a compiler or optimization.

## 1. Pinned `purs-backend-es` Snapshot Parity (`backend-es/test/snapshots`)

Pinned `purescript-backend-optimizer` commit `5e7643253ebc` contains **147** `Snapshot.*.purs` modules (+ `Assert.purs` = 148 modules).
All **147/147 (100.0%)** snapshots compile cleanly across all 4 `bpurs` modes with **0 Core IR `--verify-ir` errors**, **0 optimizer crashes**, **145/145 (100%)** clean ESM loads, **3/3** `main` Assert suites, **2/2** `@fails` recursive-init traps, and **131/131 (100%)** exported-value parity on both Node (V8) & Bun (JSC).

| Mode | Compiled | `--verify-ir` | Node Load | Node `main` / `@fails` | Node Value Parity | Bun Value Parity | Raw JS (147 snaps) | Minified Bundle (`bun build`) | vs `purs` Min | vs `backend-es` Min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| purs 0.15.17 | 147/147 | — | 145/145 | 3/3 · 2/2 | 132/132 | 132/132 | 171.9 KB | 95.8 KB | +0.0% | +97.1% |
| purs + purs-backend-es 1.4.3 | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 78.3 KB | 48.6 KB | -49.3% | +0.0% |
| purs + purs-backend-es 1.4.3 --int-tags | 147/147 | — | 145/145 | 3/3 · 2/2 | 128/131 | 128/131 | 80.0 KB | 47.3 KB | -50.7% | -2.8% |
| bpurs --dev | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 258.5 KB | 110.0 KB | +14.8% | +126.3% |
| bpurs --release | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 102.4 KB | 62.2 KB | -35.1% | +27.9% |
| bpurs --release --fast-and-loose --abi=tagged-int | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 104.0 KB | 63.1 KB | -34.2% | +29.8% |
| bpurs --release --tier2 | 147/147 | 147/147 | 145/145 | 3/3 · 2/2 | 131/131 | 131/131 | 101.9 KB | 61.9 KB | -35.4% | +27.3% |

### Hot loops from the snapshots (median ns per call, three isolated processes per build)

| Benchmark | Engine | `purs` | `backend-es` | `bpurs --release` | `--tier2` | release vs `backend-es` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| ST.for + modify (1000) | Node (V8) | 76267.4 | 10590 | 1206.8 | 1321.6 | 0.11x |
| ST.for + if/modify (1000) | Node (V8) | 36115.8 | 9134.2 | 1077.8 | 1119.3 | 0.12x |
| Halogen diffWithIxE (200) | Node (V8) | 16740.4 | 2834.4 | 540.6 | 565.4 | 0.19x |
| Halogen diffWithKeyAndIxE (50) | Node (V8) | 10063.1 | 3163.5 | 2381.6 | 2346.7 | 0.75x |
| Record Eq (3 fields) | Node (V8) | 195 | 0.8 | 0.6 | 0.7 | 0.75x |
| Record Eq (mixed) | Node (V8) | 149.6 | 4.4 | 5.1 | 5.1 | 1.16x |
| Lens view | Node (V8) | 72 | 0.9 | 1.6 | 1.5 | 1.78x |
| Chained array appends | Node (V8) | 892.8 | 229.9 | 430.1 | 462.9 | 1.87x |
| Two lens updates | Node (V8) | 735.5 | 11.8 | 44 | 43.2 | 3.73x |
| Record append | Node (V8) | 310.6 | 41.8 | 101.4 | 98.7 | 2.43x |
| Array pattern loop | Node (V8) | 47.7 | 9.5 | 16.2 | 12.5 | 1.71x |
| Maybe of an enum | Node (V8) | 14.2 | 2 | 6.5 | 6.6 | 3.25x |
| ST.for + modify (1000) | Bun (JSC) | 127014.7 | 26291.9 | 1544 | 1765.1 | 0.06x |
| ST.for + if/modify (1000) | Bun (JSC) | 55064.6 | 21984.7 | 1326.2 | 1135.2 | 0.06x |
| Halogen diffWithIxE (200) | Bun (JSC) | 41588.3 | 5190 | 1218.5 | 1089.1 | 0.23x |
| Halogen diffWithKeyAndIxE (50) | Bun (JSC) | 13832.4 | 796.4 | 834 | 829 | 1.05x |
| Record Eq (3 fields) | Bun (JSC) | 197.8 | 13.2 | 13.9 | 10.6 | 1.05x |
| Record Eq (mixed) | Bun (JSC) | 155.5 | 17.1 | 16.4 | 18 | 0.96x |
| Lens view | Bun (JSC) | 169.9 | 1 | 0.9 | 0.9 | 0.90x |
| Chained array appends | Bun (JSC) | 648.7 | 193 | 265.9 | 303.3 | 1.38x |
| Two lens updates | Bun (JSC) | 534.5 | 23.4 | 30.1 | 29 | 1.29x |
| Record append | Bun (JSC) | 222 | 56.6 | 63.7 | 70.8 | 1.13x |
| Array pattern loop | Bun (JSC) | 88.3 | 21.3 | 22.5 | 17.3 | 1.06x |
| Maybe of an enum | Bun (JSC) | 9.6 | 1.8 | 2.4 | 5.5 | 1.33x |

## 2. Real-App Multi-Module V8 (Node) & JSC (Bun) Throughput + Bundle Size (362-Module Corpus)

Benchmark harnesses (`RealAppBench.purs` and `OptimizerLoops.purs`) compiled alongside the full 360-module PureScript `0.15.17` corpus (362 total modules), exercising **5 real-app multi-module workloads** (`BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, `Arrays`) for **200 iterations × 5 runs** (median reported). Every mode verified **100% byte-identical** `Main.main()` output and identical 32-bit workload checksums on both Node (V8) and Bun (JSC).

### 2.1 Overall Throughput, Compile Time & Bundle Size

| Mode | Compile Time | Node V8 Combined (ms) | Speedup vs `purs` | Bun JSC Combined (ms) | Speedup vs `purs` | `RealAppBench` Min (gz) | vs `purs` Min | `Main` Min (gz) | All 362 Raw JS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | 15856 ms | 37.98 ms | 1.00x | 86.82 ms | 1.00x | 37.9 KB (9.4 KB) | +0.0% | 22.0 KB (5.9 KB) | 2.63 MB |
| purs + purs-backend-es 1.4.3 | 19315 ms | 29.20 ms | 1.30x | 97.19 ms | 0.89x | 23.0 KB (6.8 KB) | -39.3% | 13.0 KB (4.1 KB) | 1.88 MB |
| purs + purs-backend-es 1.4.3 --int-tags | 18684 ms | 29.64 ms | 1.28x | 66.54 ms | 1.30x | 21.5 KB (6.6 KB) | -43.1% | 12.4 KB (3.9 KB) | 1.91 MB |
| bpurs --dev | 139 ms | 38.61 ms | 0.98x | 78.75 ms | 1.10x | 40.9 KB (10.2 KB) | +8.0% | 23.3 KB (6.3 KB) | 2.94 MB |
| bpurs --release | 239 ms | 15.86 ms | 2.39x | 31.80 ms | 2.73x | 23.6 KB (7.4 KB) | -37.7% | 13.6 KB (4.6 KB) | 1.63 MB |
| bpurs --release --fast-and-loose --abi=tagged-int | 283 ms | 15.82 ms | 2.40x | 51.20 ms | 1.70x | 23.0 KB (7.3 KB) | -39.2% | 13.6 KB (4.6 KB) | 1.61 MB |
| bpurs --release --tier2 | 292 ms | 15.53 ms | 2.45x | 34.60 ms | 2.51x | 23.6 KB (7.4 KB) | -37.7% | 13.6 KB (4.6 KB) | 1.63 MB |

### 2.2 Transformer and array loops (median ns per call)

Each engine, build and workload runs in isolation. Transformer loops use 297–300 steps, equality uses 1000 elements and builders use 512.

| node | purs | bes_default | bes_int | bpurs_dev | bpurs_release | bpurs_fl_int | bpurs_tier2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| stateRec | 45279.7 | 35783.5 | 42282.4 | 42575.6 | 151.4 | 139.3 | 171.8 |
| stateFor | 37923.6 | 35866.8 | 40531.4 | 57662.7 | 41353.2 | 43706.3 | 40920.2 |
| stateEither | 47975.9 | 42677.7 | 47140.2 | 49988.9 | 3412.5 | 2285.5 | 3518.5 |
| runApp | 48633.2 | 30796.7 | 32438.1 | 55950.2 | 12266.8 | 13353.3 | 13007.3 |
| runPoly | 103429.3 | 69157.5 | 65477.9 | 99420.9 | 56189.4 | 53761.8 | 55500.6 |
| eqInts | 533.8 | 516.9 | 580.2 | 571.2 | 585.6 | 594.4 | 590.8 |
| appendOne | 88114.8 | 127699.4 | 118527 | 88565.2 | 1089.4 | 1103.6 | 1050.9 |
| snocOne | 133718.2 | 132334.8 | 132831.9 | 156736.1 | 1104.5 | 1137.2 | 1102.8 |
| filteredAppend | 40859.4 | 42075.9 | 42206.5 | 34432.1 | 831.1 | 826.4 | 812.5 |
| filteredSnoc | 41739.9 | 57694.4 | 50714.4 | 62100.5 | 911.5 | 994 | 917.4 |

| bun | purs | bes_default | bes_int | bpurs_dev | bpurs_release | bpurs_fl_int | bpurs_tier2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| stateRec | 30531.5 | 33368.1 | 31822.5 | 35477.2 | 135.4 | 134.7 | 132.8 |
| stateFor | 91959.3 | 96415.3 | 72266.4 | 119403.5 | 96795 | 113931.2 | 128462 |
| stateEither | 93957.6 | 113258.4 | 99479.6 | 145155.9 | 11121.5 | 10718.6 | 11735.2 |
| runApp | 178966.7 | 63430.8 | 54088.9 | 184033.3 | 40630.4 | 26688.8 | 41729.8 |
| runPoly | 297951.2 | 313592 | 280190.5 | 360371.4 | 208239.4 | 186587 | 182168.2 |
| eqInts | 14990 | 13223.5 | 9396.1 | 11872.1 | 705.3 | 704.8 | 711.7 |
| appendOne | 73576.6 | 228809.8 | 223951 | 76114.3 | 1269.7 | 1334.2 | 1281.3 |
| snocOne | 91072.6 | 209170.3 | 204165.7 | 113225.3 | 1273.7 | 1262 | 1234.9 |
| filteredAppend | 22135.6 | 45106.8 | 45991 | 22192.4 | 724.8 | 730.4 | 734.5 |
| filteredSnoc | 32575.7 | 58126.9 | 57251.4 | 42549.4 | 723.8 | 726.1 | 701.6 |

### 2.3 Per-Workload Median Runtime (ms) — Node (V8) & Bun (JSC)

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 2.13 | 4.35 | 6.20 | 27.71 | 7.08 | **37.98** |
| Stock purs 0.15.17 | Bun (JSC) | 7.25 | 15.79 | 26.81 | 36.91 | 15.59 | **86.82** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 2.00 | 3.20 | 4.34 | 16.40 | 6.67 | **29.20** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 5.71 | 11.57 | 16.74 | 29.89 | 15.59 | **97.19** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 1.90 | 3.19 | 4.38 | 20.65 | 5.77 | **29.64** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 5.86 | 12.33 | 16.15 | 33.03 | 15.41 | **66.54** |
| bpurs --dev | Node (V8) | 2.10 | 4.46 | 5.12 | 26.22 | 7.30 | **38.61** |
| bpurs --dev | Bun (JSC) | 7.08 | 25.18 | 21.76 | 40.57 | 15.89 | **78.75** |
| bpurs --release | Node (V8) | 1.16 | 2.50 | 1.96 | 15.50 | 2.24 | **15.86** |
| bpurs --release | Bun (JSC) | 0.33 | 9.46 | 9.72 | 27.26 | 4.35 | **31.80** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.02 | 2.24 | 3.97 | 16.15 | 2.30 | **15.82** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 0.79 | 8.98 | 16.93 | 25.50 | 4.38 | **51.20** |
| bpurs --release --tier2 | Node (V8) | 1.06 | 2.92 | 1.73 | 16.91 | 2.23 | **15.53** |
| bpurs --release --tier2 | Bun (JSC) | 0.37 | 9.38 | 8.50 | 25.12 | 4.47 | **34.60** |

### 2.4 Warm steady-state median (µs/iter)

Each workload runs in isolation. The 5 batches rotate across 3 processes per build. Each process runs 2000 untimed iterations before steady-state batches of 1000 iterations. Each batch uses the same input sequence and must match the stock checksum.

| Mode | Engine | `BenchTarget` | `Argonaut` | `Parsing` | `OrderedCollections` | `Arrays` | **Combined** |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock purs 0.15.17 | Node (V8) | 7.70 | 9.88 | 15.39 | 149.78 | 31.64 | **151.70** |
| Stock purs 0.15.17 | Bun (JSC) | 3.75 | 17.05 | 15.67 | 153.41 | 25.62 | **185.15** |
| purs + purs-backend-es 1.4.3 | Node (V8) | 7.63 | 7.38 | 11.31 | 62.00 | 28.68 | **119.64** |
| purs + purs-backend-es 1.4.3 | Bun (JSC) | 3.47 | 14.48 | 9.80 | 172.33 | 28.87 | **218.48** |
| purs + purs-backend-es 1.4.3 --int-tags | Node (V8) | 7.60 | 8.21 | 11.62 | 71.23 | 27.85 | **125.04** |
| purs + purs-backend-es 1.4.3 --int-tags | Bun (JSC) | 3.03 | 14.89 | 9.30 | 190.27 | 27.41 | **127.07** |
| bpurs --dev | Node (V8) | 7.46 | 12.49 | 13.10 | 89.32 | 33.80 | **147.33** |
| bpurs --dev | Bun (JSC) | 3.25 | 22.63 | 12.55 | 152.86 | 29.46 | **123.72** |
| bpurs --release | Node (V8) | 1.21 | 6.20 | 3.06 | 78.65 | 6.53 | **58.01** |
| bpurs --release | Bun (JSC) | 1.78 | 9.51 | 3.05 | 91.58 | 6.20 | **99.65** |
| bpurs --release --fast-and-loose --abi=tagged-int | Node (V8) | 1.04 | 3.61 | 9.81 | 57.67 | 6.72 | **55.84** |
| bpurs --release --fast-and-loose --abi=tagged-int | Bun (JSC) | 1.63 | 5.64 | 7.86 | 76.18 | 6.33 | **72.36** |
| bpurs --release --tier2 | Node (V8) | 1.14 | 3.76 | 3.28 | 61.61 | 6.19 | **59.09** |
| bpurs --release --tier2 | Bun (JSC) | 1.97 | 8.31 | 3.08 | 93.44 | 6.22 | **66.69** |

### 2.5 Comparison (`bpurs --release` vs `purs-backend-es 1.4.3`)

- **Compile speed**: `bpurs --release --verify-ir` compiles and cross-module-optimizes all 362 modules in **239 ms** vs **19315 ms** for `purs + purs-backend-es` (**80.8x faster** end-to-end).
- **V8 (Node) runtime**: `bpurs --release` = 15.86 ms (2.39x vs `purs`), `--fast-and-loose --abi=tagged-int` = 15.82 ms (2.40x), `--tier2` = 15.53 ms (2.45x), vs `purs-backend-es` = 29.20 ms (1.30x).
- **JSC (Bun) runtime**: `bpurs --release` = 31.80 ms (2.73x vs `purs`), `--fast-and-loose --abi=tagged-int` = 51.20 ms (1.70x), `--tier2` = 34.60 ms (2.51x), vs `purs-backend-es` = 97.19 ms (0.89x).
- **Bundle size**: `RealAppBench` minified bundle is 23.6 KB (`bpurs --release`, -37.7% vs `purs`), 23.0 KB (`--abi=tagged-int`), 23.6 KB (`--tier2`), vs 23.0 KB (`purs-backend-es`, -39.3% vs `purs`).
