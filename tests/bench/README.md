# `tests/bench/` — Phase 0A 4-Way Benchmark Harness & Stock Baselines

Automated, reproducible 4-way benchmark suite matching [PLAN.md](../../PLAN.md) (§1.3, §7 Phase 0A), measuring wall time (`process.hrtime.bigint`), user/sys CPU and peak RSS (`/usr/bin/time -l`), per-category output byte counts, and compiler binary sizes against a real **360-module (`47,834` LOC)** PureScript `0.15.17` ecosystem corpus (`package-set 87.8.0`).

## Corpus Characteristics (`tests/oracles/corpus/`)

- **Modules**: `360` PureScript `0.15.17` modules (`prelude`, `effect`, `console`, `aff`, `argonaut`, `argonaut-codecs`, `codec-argonaut`, `parsing`, `profunctor-lenses`, `variant`, `free`, `transformers`, `ordered-collections`, `arrays`, `strings`, `record`, `unicode`, plus `BenchTarget.purs` and `Main.purs`)
- **Source size**: `47,834` LOC (`1,808,214` bytes)
- **Dependency DAG**: critical path depth `39`, average DAG width `9.23`, average transitive deps `67.21` (max `197`)
- **Incremental edit target**: `src/BenchTarget.purs` (body-only constant mutation preserving exported type signatures)
- **Runtime verification**: after every clean build (both stock `purs` and `purs-backend-es`), `Main.main()` is executed on **both `node` (`v26.15.1`) and `bun` (`1.4.5`)** and verified to match identically.

## Measured Stock `purs 0.15.17` + `purs-backend-es 1.4.3` Baselines (`baselines.json`)

Measured on Apple M4 Pro (14 logical cores, 24 GiB RAM, Darwin arm64), median of 3 measured runs after 1 warmup (`tests/bench/run_bench.sh --runs 3 --warmup 1 --write-baselines`):

### Compiler & Runtime Binary Sizes
| Binary / Package | Size (bytes) | Size (MiB) |
|---|---:|---:|
| Stock `purs 0.15.17` | `148,715,584` | `141.83` |
| `purs-backend-es 1.4.3` JS package | `316,000` | `0.30` |
| `node v26.15.1` (required by `purs-backend-es`) | `147,683,328` | `140.84` |
| `bun 1.4.5` | `88,661,024` | `84.55` |

### 4-Way Compile-Time, CPU, RSS & Output Matrix

| Mode & Scenario | Median Wall (ms) | User / Sys CPU (s) | Peak RSS (MiB) | Output Bytes (files) |
|---|---:|---:|---:|---:|
| **Mode 1 (Primary) — Spago 4-target (`corefn,docs,js,sourcemaps`) clean** | **7,750.45** | **19.12 / 3.84** | **757.69** | `78,628,183` (1,874) |
| **Mode 1 (Primary) — Spago 4-target fresh-process no-op** | **328.86** | **0.52 / 0.28** | **239.41** | — |
| **Mode 1 (Primary) — Spago 4-target fresh-process 1-mod body edit** | **366.53** | **0.59 / 0.29** | **280.88** | — |
| **Mode 2a — `purs --codegen corefn` clean** | 4,969.16 | 12.06 / 2.62 | 732.63 | `67,235,088` (722) |
| **Mode 2b — `purs-backend-es` (default string tags) clean** | 1,572.95 | 2.77 / 0.24 | 455.88 | `1,952,719` (425) |
| **Mode 2 (Combined) — `purs` + `purs-backend-es` (default)** | **6,542.11** | **14.83 / 2.86** | **732.63** (max) | `1,852,585` `index.js` |
| **Mode 2 (Combined) — `purs` + `purs-backend-es --int-tags`** | **6,796.70** | **15.20 / 2.93** | **732.63** (max) | `1,889,547` `index.js` |
| **Mode 3 — Minimal `--codegen js` only clean** | **5,553.22** | **13.61 / 2.97** | **736.23** | `44,793,937` (785) |
| **Mode 3 — Minimal `--codegen js` only fresh-process no-op** | **312.88** | **0.55 / 0.29** | **313.30** | — |
| **Mode 3 — Minimal `--codegen js` only fresh-process 1-mod edit** | **318.43** | **0.57 / 0.31** | **319.56** | — |
| **Mode 4 — Persistent daemon (Phase 7 placeholder)** | _Phase 7 hook_ | — | — | Target: `<15 ms` no-op / `<50 ms` warm edit |

### Key Output-Size Observations (Mode 1 vs Mode 2)
- In Spago 4-target mode, `externs.cbor` is `41.85 MB` (`53.2%`), `corefn.json` is `25.19 MB`, `docs.json` is `8.04 MB`, `index.js` is `2.66 MB`, `index.js.map` is `0.60 MB`, and `foreign.js` is `0.10 MB`. Excluding `externs.cbor`, `corefn.json` + `docs.json` account for **90.4%** of emitted bytes.
- `purs-backend-es 1.4.3` shrinks `index.js` from `2,658,171` bytes down to `1,852,585` bytes (**30.3% reduction**) in default mode (and `1,889,547` bytes with `--int-tags`).

## Running Benchmarks

```bash
# Run full 4-way suite against stock purs 0.15.17 + purs-backend-es 1.4.3
tests/bench/run_bench.sh --runs 3 --warmup 1

# Refresh checked-in baselines.json
tests/bench/run_bench.sh --runs 3 --warmup 1 --write-baselines

# Benchmark a candidate bpurs binary (Phases 3C+)
tests/bench/run_bench.sh --compiler /path/to/bpurs --label bpurs-dev --out /tmp/bpurs-bench.json

# Hook in Phase 7 persistent daemon benchmark
tests/bench/run_bench.sh --daemon-cmd /path/to/daemon_bench_hook.sh
```
