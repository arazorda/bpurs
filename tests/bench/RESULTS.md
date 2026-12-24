# `bpurs` Official 4-Way Benchmark Results

Measured on **Apple M4 Pro (14 logical cores, 24 GiB RAM, macOS arm64)** on the pinned **360-module real PureScript `0.15.17` ecosystem corpus** (package-set `87.8.0`, **47,834 LOC**, 1.81 MB `.purs` sources, critical path depth **39**, avg DAG width **9.23**, avg/max transitive deps **67.21 / 197**).

- **Methodology**: `node tests/bench/bench.mjs --runs 3 --warmup 1` (median of 3 measured runs after 1 warmup; `/usr/bin/time -l` for User/Sys CPU and Peak RSS).
- **Oracles**: stock `purs 0.15.17` (`tests/bench/baselines.json`), pinned `purs-backend-es 1.4.3` (`5e764325`), `spago 1.0.6`, Node `v26.15.1` (V8), Bun `1.4.5` (JSC).
- **Raw Data**: [`tests/bench/baselines.json`](baselines.json) and [`tests/bench/bpurs_results.json`](bpurs_results.json).
- **Correctness**: All 360/360 corpus modules compile with **0 errors**, pass **per-pass structural IR verification (`--verify-ir`)**, and execute `Main.main()` **100% byte-for-byte identical** to stock `purs 0.15.17` on **both Node v26.15.1 and Bun 1.4.5** across every mode (`--dev`, `--release`, `--release --fast-and-loose --abi=tagged-int`, `--release --fast-and-loose --abi=tagged-str`, and `--release --tier2`).

---

## 1. Mode 1 (Primary): Spago 4-Target Mode (`--codegen corefn,docs,js,sourcemaps`)

| Scenario (360 modules) | Stock `purs 0.15.17` | `bpurs` (`--opt 3`) | Speedup / Reduction |
|---|---:|---:|---:|
| **Clean build (Wall)** | 7,750.45 ms | **237.99 ms** | **32.6× faster** |
| **Clean build (User CPU)** | 19.12 s | **0.58 s** | **33.0× less CPU** |
| **Clean build (Peak RSS)** | 757.69 MiB | **63.09 MiB** | **12.0× less RAM** |
| **Clean output size** | 74.99 MiB (1,874 files) | **32.63 MiB** (1,865 files) | **2.3× smaller** |
| **Fresh-process no-op (Wall)** | 328.86 ms | **71.09 ms** | **4.6× faster** |
| **Fresh-process no-op (Peak RSS)** | 239.41 MiB | **17.31 MiB** | **13.8× less RAM** |
| **1-module body edit (Wall)** | 366.53 ms | **79.83 ms** | **4.6× faster** |
| **1-module body edit (Peak RSS)** | 280.88 MiB | **26.17 MiB** | **10.7× less RAM** |

> Exceeds the PLAN.md §1.3 **20× clean-build stretch target** (achieving **32.6×** wall speedup and **12.0×** lower peak RSS).

---

## 2. Mode 2: Optimized JS Pipeline — Stock `purs + purs-backend-es 1.4.3` vs. `bpurs` Native Optimizer

| Pipeline (360 modules, clean build) | Wall Time | User CPU | Peak RSS | vs. Stock `purs + backend-es` | No-op / 1-mod |
|---|---:|---:|---:|---:|---:|
| Stock `purs` (`corefn`) + `purs-backend-es` (default str tags) | 6,542.11 ms | 14.83 s | 732.63 MiB | 1.0× (baseline) | — |
| Stock `purs` (`corefn`) + `purs-backend-es --int-tags` | 6,796.70 ms | 15.20 s | 732.63 MiB | 1.0× (`--int-tags` baseline) | — |
| `bpurs` (`corefn`) + `purs-backend-es` (interop check) | 1,452.93 ms | 2.81 s | 432.27 MiB | 4.5× faster | — |
| **`bpurs --release` (Tier-1 Canonical ABI)** | **238.16 ms** | **0.74 s** | **72.98 MiB** | **27.5× faster / 10.0× less RAM** | **40.52 ms / 49.64 ms** |
| **`bpurs --release --fast-and-loose --abi=tagged-int`** | **241.87 ms** | **0.75 s** | **74.83 MiB** | **28.1× faster / 9.8× less RAM** | **41.03 ms / 49.77 ms** |
| **`bpurs --release --fast-and-loose --abi=tagged-str`** | **248.51 ms** | **0.74 s** | **74.22 MiB** | **26.3× faster / 9.9× less RAM** | **41.36 ms / 51.28 ms** |
| **`bpurs --release --tier2` (Phase 6 Tier-2 Canonical)** | **246.93 ms** | **0.77 s** | **76.77 MiB** | **26.5× faster / 9.5× less RAM** | **40.90 ms / 49.83 ms** |

---

## 3. Mode 3: Minimal Native Output Mode (`--codegen js` only, `--dev`)

| Scenario (360 modules) | Stock `purs 0.15.17` | `bpurs --dev` | Speedup / Reduction |
|---|---:|---:|---:|
| **Clean build (Wall)** | 5,553.22 ms | **169.21 ms** | **32.8× faster** |
| **Clean build (User CPU)** | 13.61 s | **0.53 s** | **25.7× less CPU** |
| **Clean build (Peak RSS)** | 736.23 MiB | **55.05 MiB** | **13.4× less RAM** |
| **Clean output size** | 42.72 MiB (785 files) | **5.64 MiB** (785 files) | **7.6× smaller** |
| **Fresh-process no-op (Wall)** | 312.88 ms | **39.29 ms** | **8.0× faster** |
| **Fresh-process no-op (Peak RSS)** | 313.30 MiB | **10.06 MiB** | **31.1× less RAM** |
| **1-module body edit (Wall)** | 318.43 ms | **47.86 ms** | **6.7× faster** |
| **1-module body edit (Peak RSS)** | 319.56 MiB | **18.83 MiB** | **17.0× less RAM** |

---

## 4. Mode 4: Persistent Daemon Mode (`bpurs daemon`)

Measured over loopback TCP (`127.0.0.1`, including `bpurs daemon compile` client process spawn, JSON round-trip, and `/usr/bin/time -l` overhead; median of 3 measured runs after 1 warmup on all **360 modules** with 360 warm resident `Shared<ModuleInterface>`s):

| Scenario (360 modules) | Stock `purs 0.15.17` | Fresh `bpurs` | **`bpurs daemon` (Mode 4)** | Speedup vs. `purs` / Fresh `bpurs` | Target |
|---|---:|---:|---:|---:|---:|
| **Spago 4-target warm no-op (Wall)** | 328.86 ms | 71.09 ms | **6.32 ms** | **52.0× / 11.2× faster** | `<15 ms` (PASS) |
| **Spago 4-target 1-mod body edit (Wall)** | 366.53 ms | 79.83 ms | **13.71 ms** | **26.7× / 5.8× faster** | `<50 ms` (PASS) |
| **JS-only warm no-op (Wall)** | 312.88 ms | 39.29 ms | **6.67 ms** | **46.9× / 5.9× faster** | `<15 ms` (PASS) |
| **JS-only 1-mod body edit (Wall)** | 318.43 ms | 47.86 ms | **12.59 ms** | **25.3× / 3.8× faster** | `<50 ms` (PASS) |
| **Daemon Resident RSS (360 warm ifaces)** | — | — | **64.33–69.91 MiB** (client: **2.97 MiB**) | — | `<100–200 MB` |

> Exceeds both PLAN.md §1.3 & §7 Mode 4 targets (**6.32 ms** vs. `<15 ms` no-op; **12.59–13.71 ms** vs. `<50 ms` warm 1-module edit). Direct Node/Bun client invocations without `/usr/bin/time -l` overhead run at **3.72–4.68 ms** no-op and **9.71–9.79 ms** 1-module edit.

---

## 5. Native Binary Size & Dynamic Dependencies

`bpurs` compiles to a **single native executable** linking **only `/usr/lib/libSystem.B.dylib`** (no GHC runtime, no Node.js/V8 runtime required for optimization):

| Binary / Toolchain | Unstripped Size | Stripped Size | vs. Stock `purs` (`141.83 MiB`) |
|---|---:|---:|---:|
| Stock `purs 0.15.17` | 141.83 MiB | 141.83 MiB | 1.0× |
| Stock `purs` + `node` + `purs-backend-es` | 282.97 MiB | 282.97 MiB | 2.0× larger |
| `bpurs` (`--release --opt 3`) | 4.28 MiB (`4,492,342 B`) | **4.26 MiB** (`4,466,400 B`) | **33.3× smaller** |
| `bpurs` (`--release --opt z`) | 3.15 MiB (`3,307,320 B`) | **3.14 MiB** (`3,288,256 B`) | **45.2× smaller** |
| `bpurs` (`--release --opt z --lto full`) | 2.84 MiB (`2,973,996 B`) | **2.82 MiB** (`2,956,880 B`) | **50.3× smaller** (**100.3×** vs. `purs+node+bes`) |
