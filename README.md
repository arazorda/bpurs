# `bpurs`

A clean-room, ultra-fast, low-memory, single-binary **PureScript `0.15.17`** compiler written in **blood-ml** targeting stock **Blood `0.0.20+`**.

- **100% PureScript `v0.15.17` & Spago `1.0.6` ecosystem verified**: passes **825/825 (100.0%)** official PureScript `v0.15.17` compiler tests (`--dev`, `--release`, `--tier2`), **4/4** real-world Spago `1.0.6` ecosystem suites (**2,240 modules**, **266,667 LOC**, **16/16** build modes, **4/4 `--strict`**, including Spago `1.0.6` self-hosting), and **147/147 (100.0%)** pinned `purs-backend-es` optimizer snapshot tests with **0 value mismatches** on Node (V8) and Bun (JSC).
- **Spago `1.0.6` drop-in**: implements PureScript `0.15.17` CLI & JSON diagnostic stream semantics (`--version`, `compile`, `graph`, `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `--strict`, `+RTS ... -RTS` compatibility, `pursArgs` forwarding).
- **Native Tier-1 & Tier-2 cross-module JS optimizer**: eliminates the separate Node.js/V8 `purs-backend-es` pass with an in-compiler Typed Core IR (`bpurs_core`), per-pass structural IR verifier (`--verify-ir`), Canonical JS ABI preservation by default, and opt-in `--fast-and-loose --abi=tagged-int|tagged-str` and `--tier2` passes.
- **Standalone native toolchain**: compiles to a **3.69 MiB** stripped executable (`--opt z --lto full`; **5.51 MiB** at `--opt 3 --lto full`, **5.56 MiB** at `--opt 3`) linking **only libc** (`/usr/lib/libSystem.B.dylib` on macOS) — no GHC runtime, no Node.js/V8 dependency — with built-in `bundle`, `daemon`, `ide`, `docs`, `hierarchy`, and `repl` tooling.
- **Compiler-owned incremental cache**: sectioned `.psmi` interfaces with 6-fingerprint invalidation, cross-module Stage-B optimization early cutoff, partial-success manifest commits, stock `cache-db.json` takeover invalidation, and a persistent warm-cache build daemon.

---

## Verification & Parity Summary (`51f2726`)

All numbers below were measured live on **Apple M4 Pro** (14 logical cores, 24 GiB RAM, macOS arm64) with `node v26.15.1` (V8), `bun 1.4.5` (JSC), `spago 1.0.6`, stock `purs 0.15.17`, and pinned `purs-backend-es 1.4.3` (`5e764325`):

- **Official PureScript `v0.15.17` suite**: **825/825 (100.0%)** (`passing 367/367`, `failing 395/395`, `warning 63/63`) across `--dev`, plus **367/367 (100.0%)** on `--release` and **367/367 (100.0%)** on `--tier2` ([`tests/upstream/REPORT.md`](tests/upstream/REPORT.md)).
- **Spago `1.0.6` ecosystem (4 suites, 2,240 modules, 266,667 LOC)**: **16/16 (100.0%)** build modes, **24/24** Node & Bun runtime parity checks, **126/126** `spago test` assertions, and **4/4 `--strict`** builds including Spago `1.0.6` self-build (`1,030/1,030` modules) ([`tests/ecosystem/REPORT.md`](tests/ecosystem/REPORT.md)).
- **Pinned `purs-backend-es 1.4.3` snapshots**: **147/147 (100.0%)** snapshots compile with **0 `--verify-ir` errors** and **131/131 (100.0%)** exported-value parity on both Node (V8) and Bun (JSC) across `--dev`, `--release`, `--fast-and-loose --abi=tagged-int`, and `--tier2` ([`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md)).
- **Core verification (`./scripts/test_all.sh`)**: **218/218** Blood unit tests (`BLOOD_NO_VERDICT_CACHE=1 blood test`), **15/15** differential oracle checks (`--with-corpus-graph`), **67/67** frontend/ABI parity checks (`--corpus`), **76/76** Phase 3A–3C adversarial type-system/solver/`Coercible`/deriving/lint checks, **12/12** incremental equivalence tests on both Node & Bun (including cross-module Stage-B `--release` optimization & early cutoff), and **7/7** Phase 7 tooling tests.

### 1. Official PureScript `v0.15.17` Compiler Test Suite ([`tests/upstream/REPORT.md`](tests/upstream/REPORT.md))

Measured with `--jobs 8` including a cold 201-module support build:

| Configuration | Scope | Result | Support (201 mods) | Total Wall | vs. Stock `purs` |
|---|---|---:|---:|---:|---:|
| **`bpurs --dev`** | `all` (`passing 367/367`, `failing 395/395`, `warning 63/63`) | **825 / 825 (100.0%)** | **116 ms** (**13.5×**) | **14.00 s** | **2.75× faster** |
| **`bpurs --release`** | `passing` (367 tests + 367 Node runs) | **367 / 367 (100.0%)** | **99 ms** (**15.8×**) | **8.02 s** | — |
| **`bpurs --tier2`** | `passing` (367 tests + 367 Node runs) | **367 / 367 (100.0%)** | **84 ms** (**18.6×**) | **7.49 s** | — |
| Stock `purs 0.15.17` | `all` (`363/367*`, `395/395`, `63/63`) | 821 / 825 (99.5%)* | 1,561 ms | 38.53 s | 1.00× |

*(0 crashes, 0 timeouts, 0 missing spans. \*Stock `purs` CLI misses 4 `Deriving*` tests that require unimported support externs.)*

### 2. Real-World Spago `1.0.6` Ecosystem Suites ([`tests/ecosystem/REPORT.md`](tests/ecosystem/REPORT.md))

| Target | Mods / LOC | Stock `purs` (Wall / RSS) | `bpurs --dev` (Wall / RSS) | `bpurs --release --verify-ir` | `bpurs --tier2 --verify-ir` | `bpurs` via `spago build` | Speedup (`dev` / `spago`) | Peak RSS (`dev`) | Parity |
|---|---:|---|---|---|---|---|---:|---:|---|
| `codec-suite` | 265 / 30,106 | 3,320.15 ms / 336.81 MiB | **285.02 ms / 40.94 MiB** | **291.08 ms / 50.25 MiB** | **298.21 ms / 51.19 MiB** | **479.90 ms** vs 2,793.35 ms | **11.65× / 5.82×** | **8.23× less** | **8/8** |
| `core-tests` | 355 / 45,776 | 6,159.75 ms / 711.91 MiB | **443.87 ms / 62.08 MiB** | **453.91 ms / 89.08 MiB** | **459.85 ms / 83.13 MiB** | **579.32 ms** vs 5,734.21 ms | **13.88× / 9.90×** | **11.47× less** | **8/8** + **126/126 `spago test`** |
| `halogen-suite` | 590 / 55,238 | 3,591.42 ms / 487.03 MiB | **681.89 ms / 62.44 MiB** | **744.70 ms / 73.63 MiB** | **592.16 ms / 72.64 MiB** | **874.93 ms** vs 3,787.83 ms | **5.27× / 4.33×** | **7.80× less** | **8/8** |
| `spago-self` | 1,030 / 135,547 | 15,598.81 ms / 1,319.59 MiB | **1,961.38 ms / 130.52 MiB** | **10,171.53 ms / 249.72 MiB** | **12,444.61 ms / 241.34 MiB** | **1,931.54 ms** vs 17,269.74 ms | **7.95× / 8.94×** | **10.11× less** | Build + `--strict` |
| **TOTAL** | **2,240 / 266,667** | 28,670.13 ms / 1,319.59 MiB max | **3,372.16 ms / 130.52 MiB max** | **11,661.22 ms / 249.72 MiB max** | **13,794.83 ms / 241.34 MiB max** | **3,865.69 ms** vs 29,585.13 ms | **8.50× / 7.65×** | **10.11× less** | **16/16 modes · 24/24 runtime** |

- **`--strict` (4/4 PASS, 0 errors)**: `codec-suite` `211.47 ms` (`38.86 MiB`), `core-tests` `294.18 ms` (`64.84 MiB`), `halogen-suite` `496.89 ms` (`58.89 MiB`), `spago-self` **1,030/1,030** `1,437.70 ms` (`130.81 MiB`).

---

## Verified Benchmarks

### 4-Way Compile-Time, CPU & Peak RSS ([`tests/bench/RESULTS.md`](tests/bench/RESULTS.md))

Measured on the pinned **360-module** PureScript `0.15.17` corpus (`package-set 87.8.0`, 47,834 LOC, critical path depth 39, avg DAG width 9.23):

| Mode / Scenario (360 modules) | Stock `purs 0.15.17` | `bpurs` | Speedup / Reduction |
|---|---:|---:|---:|
| **Spago 4-target clean** (`corefn,docs,js,sourcemaps`) | 7,750.45 ms (19.12 s CPU, 757.69 MiB RSS) | **237.99 ms** (0.58 s CPU, **63.09 MiB** RSS) | **32.6× faster / 12.0× less RAM** |
| **Spago 4-target fresh no-op** | 328.86 ms (239.41 MiB RSS) | **71.09 ms** (17.31 MiB RSS) | **4.6× faster / 13.8× less RAM** |
| **Spago 4-target 1-module body edit** | 366.53 ms (280.88 MiB RSS) | **79.83 ms** (26.17 MiB RSS) | **4.6× faster / 10.7× less RAM** |
| **Optimized JS clean** (`purs` + `purs-backend-es 1.4.3` vs `bpurs --release`) | 6,542.11 ms (732.63 MiB RSS) | **238.16 ms** (**72.98 MiB** RSS) | **27.5× faster / 10.0× less RAM** |
| **Optimized JS (`--fast-and-loose --abi=tagged-int`)** vs `backend-es --int-tags` | 6,796.70 ms (732.63 MiB RSS) | **241.87 ms** (**74.83 MiB** RSS) | **28.1× faster / 9.8× less RAM** |
| **Optimized JS (`--release --tier2`)** | 6,542.11 ms (732.63 MiB RSS) | **246.93 ms** (**76.77 MiB** RSS) | **26.5× faster / 9.5× less RAM** |
| **Minimal `--codegen js` clean (`--dev`)** | 5,553.22 ms (736.23 MiB RSS) | **169.21 ms** (**55.05 MiB** RSS) | **32.8× faster / 13.4× less RAM** |
| **Persistent daemon warm no-op** (Spago 4-target) | 328.86 ms | **6.32 ms** (64–70 MiB resident) | **52.0× faster** (`<15 ms` target) |
| **Persistent daemon 1-module edit** (Spago 4-target) | 366.53 ms | **13.71 ms** | **26.7× faster** (`<50 ms` target) |

### Cross-Module Optimizer: Real-App V8/JSC Throughput & Bundle Size ([`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md))

Measured on 361 corpus modules (`RealAppBench.purs` exercising `BenchTarget`, `Argonaut JSON`, `Parsing`, `OrderedCollections`, and `Arrays`, 200 iterations × 5 runs median) plus all 147 pinned `purs-backend-es` snapshots:

| Mode | 361-Mod Compile | Node (V8) Combined | vs. `purs` | Bun (JSC) Combined | vs. `purs` | `RealAppBench` Min (gz) | 147 Snapshots Parity |
|---|---:|---:|---:|---:|---:|---:|---:|
| Stock `purs 0.15.17` | 4,899 ms | 24.60 ms | 1.00× | 22.18 ms | 1.00× | 37.9 KB (9.4 KB) | 131/131 |
| `purs` + `purs-backend-es 1.4.3` | 6,304 ms | 20.26 ms | 1.21× | 24.07 ms | 0.92× | 23.0 KB (6.8 KB) | 128/131 |
| `purs` + `purs-backend-es --int-tags` | 6,318 ms | 19.43 ms | 1.27× | 21.69 ms | 1.02× | 21.5 KB (6.6 KB) | 128/131 |
| `bpurs --dev` | **212 ms** | 48.03 ms | 0.51× | 50.47 ms | 0.44× | 62.9 KB (14.1 KB) | **131/131** (`147/147` IR) |
| **`bpurs --release`** | **266 ms** | 26.07 ms | 0.94× | 26.51 ms | 0.84× | 94.3 KB (21.5 KB) | **131/131** (`147/147` IR) |
| **`bpurs --release --fast-and-loose --abi=tagged-int`** | **272 ms** | **21.95 ms** | **1.12×** | 27.75 ms | 0.80× | 94.7 KB (21.7 KB) | **131/131** (`147/147` IR) |
| **`bpurs --release --tier2`** | **276 ms** | 26.58 ms | 0.93× | 27.30 ms | 0.81× | 94.9 KB (21.7 KB) | **131/131** (`147/147` IR) |

*(End-to-end compile + cross-module optimization is **23.7× faster** than `purs + purs-backend-es` (`266 ms` vs `6,304 ms`) with **1.12×** V8 runtime speedup over stock `purs` under `--fast-and-loose --abi=tagged-int`, while minified bundle size currently remains larger than `purs-backend-es` due to conservative cross-module inlining and unspecialized helper retention.)*

### Profile-Guided Optimization (PGO) Impact (`./scripts/build_pgo.sh`, `51f2726`)

Measured on `51f2726` as the median of 5 interleaved pairs (after 1 warmup pair) on the 360-module corpus comparing stripped `--release --opt 3` vs. stripped `--release --opt 3 --pgo`:

| 360-Module Clean Workload | `--release --opt 3` | `--release --opt 3 --pgo` | Wall Delta | User CPU Delta |
|---|---:|---:|---:|---:|
| **`--dev --codegen js`** | 227.93 ms (0.63 s user) | **220.00 ms** (0.56 s user) | **-3.48% (1.04×)** | **-11.11%** |
| **Spago 4-target (`corefn,docs,js,sourcemaps`)** | 415.58 ms (0.75 s user) | **413.64 ms** (0.70 s user) | **-0.47% (1.00×)** | **-6.67%** |
| **`--release --codegen js` (Tier-1 optimizer)** | 287.26 ms (0.94 s user) | **247.81 ms** (0.84 s user) | **-13.73% (1.16×)** | **-10.64%** |

*(Spago 4-target wall speedup is bounded by filesystem writes across 1,865 output files, while user CPU drops 6.7–11.1% across all three workloads and Tier-1 optimizer wall time improves by **13.73% / 1.16×**.)*

### Native Binary Size & Linkage (`51f2726`)

| Binary | Stripped Size | Unstripped Size | vs. Stock `purs` (`141.83 MiB`) | Dynamic Libraries |
|---|---:|---:|---:|---|
| Stock `purs 0.15.17` | 141.83 MiB (`148,715,584 B`) | 141.83 MiB | 1.0× | GHC + system libs |
| `bpurs` (`--opt z --lto full`) | **3.69 MiB** (`3,866,304 B`) | 3.71 MiB (`3,888,755 B`) | **38.5× smaller** | `/usr/lib/libSystem.B.dylib` only |
| `bpurs` (`--opt 3 --lto full`) | **5.51 MiB** (`5,773,696 B`) | 5.54 MiB (`5,807,299 B`) | **25.8× smaller** | `/usr/lib/libSystem.B.dylib` only |
| `bpurs` (`--opt 3`) | **5.56 MiB** (`5,835,312 B`) | 5.60 MiB (`5,869,263 B`) | **25.5× smaller** | `/usr/lib/libSystem.B.dylib` only |
| `bpurs` (`--opt 3 --pgo`) | **5.63 MiB** (`5,903,008 B`) | 5.66 MiB (`5,937,363 B`) | **25.2× smaller** | `/usr/lib/libSystem.B.dylib` only |

---

## Quick Start

### Prerequisites

- Stock **Blood `0.0.20+`** (`blood` on `PATH` or `BLOOD=/path/to/blood`)
- **`blood-ml`** (`blood-ml` on `PATH` or `BLOOD_ML=/path/to/blood-ml`)
- Optional (for PGO & oracle/benchmark suites): `llvm-profdata` (or Xcode Command Line Tools `xcrun`), `node`, `bun`, `purs 0.15.17`, `spago 1.0.6`.

### Building from Source

```bash
# Fast release build (--opt 3, stripped, libc linkage verified) -> ./bpurs
./scripts/build_release.sh

# Smallest single-binary build (3.69 MiB stripped)
./scripts/build_release.sh --opt z --lto full -o ./bpurs-small

# Profile-Guided Optimized release build (trains in /tmp on the 360-module corpus)
./scripts/build_pgo.sh --opt 3 -o ./bpurs-pgo
```

`build_release.sh` options: `--opt 3|z` (default `3`), `--lto full|thin|none` (default `none`), `--strip` (default on) / `--no-strip`, `-o <path>` (default `./bpurs`), `--skip-translate`.

### Drop-in Spago `1.0.6` Usage

Because `bpurs --version` reports `0.15.17` and implements Spago `1.0.6`'s `graph` and `compile` contracts (including `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `--strict`, `pursArgs`, and ignoring GHC `+RTS ... -RTS`), expose `bpurs` as `purs` on `PATH`:

```bash
mkdir -p ~/.local/bpurs-bin
ln -sf "$(pwd)/bpurs" ~/.local/bpurs-bin/purs
PATH="$HOME/.local/bpurs-bin:$PATH" spago build
```

You can also pass `bpurs` optimization flags via Spago's `pursArgs` (`--release`, `--fast-and-loose`, `--abi=tagged-int`, `--tier2`); `bpurs graph` accepts and forwards them cleanly. When writing into an existing `output/` directory created by stock `purs`, `bpurs` automatically invalidates `output/cache-db.json` so artifacts are never mixed across compilers.

### CLI Commands

| Command | Purpose |
|---|---|
| `bpurs --version` | Print `0.15.17` (Spago compatibility version) |
| `bpurs compile [FLAGS] [GLOBS...]` | Compile PureScript modules to ESM JS, sourcemaps, CoreFn, and Docs |
| `bpurs graph [FLAGS] [GLOBS...]` | Emit the module dependency graph as JSON (`purs graph` compatible) |
| `bpurs bundle --entry <Mod>[.<ident>] [-o DIR] [--bundle-out FILE] [--run-main] [--minify]` | Tree-shake and bundle compiled ESM modules into a standalone `.mjs` file |
| `bpurs daemon <start\|compile\|status\|stop> [FLAGS]` | Persistent loopback build daemon with warm resident interfaces (`<15 ms` no-op, `<50 ms` warm edits) |
| `bpurs ide <server\|client> [FLAGS]` | Live-arena `purs ide` JSON protocol server (`load`, `type`, `complete`, `usages`, `list`, `rebuild`, `cwd`, `quit`) |
| `bpurs docs [--format markdown\|html\|json] [-o DIR] [GLOBS...]` | Generate Markdown, HTML, or JSON module documentation |
| `bpurs hierarchy [FLAGS] [GLOBS...]` | Emit Graphviz DOT (`digraph ...`) of the module dependency graph |
| `bpurs repl [FLAGS] [GLOBS...]` | Interactive and piped-stdin PureScript REPL (`:type`, `:import`, `:browse`, `:clear`, `:quit`) |
| `bpurs parse-check [FLAGS] [GLOBS...]` | Parallel CST/AST parse diagnostics |
| `bpurs resolve-check [FLAGS] [GLOBS...]` | Parallel parse, module graph, name resolution, desugaring, and FFI validation |

### Optimization, ABI & Verification Flags

```bash
# Default development build (Canonical JS ABI, /* #__PURE__ */ annotations, baseline TCO & dict CSE)
bpurs compile --dev -o output "src/**/*.purs"

# Release build (Tier-1 native optimizer, Canonical JS ABI preserved at module boundaries)
bpurs compile --release -o output "src/**/*.purs"

# Opt-in purs-backend-es parity mode (Fast & Loose assumptions + tagged constructor ABI)
bpurs compile --release --fast-and-loose --abi=tagged-int -o output "src/**/*.purs"
bpurs compile --release --fast-and-loose --abi=tagged-str -o output "src/**/*.purs"

# Phase 6 Tier-2 passes (region-proven enum SMI, nullable Maybe unboxing, CPR/SROA, decision trees)
bpurs compile --release --tier2 -o output "src/**/*.purs"

# Run the internal structural Core IR verifier after every optimization pass
bpurs compile --release --tier2 --verify-ir -o output "src/**/*.purs"

# Compile and emit a minified standalone bundle in one command
bpurs compile --release --bundle --entry Main.main --bundle-out dist/app.mjs --run-main --minify "src/**/*.purs"
```

---

## Workspace Architecture

All compiler source code lives in `pkg/*/src/*.mbl` (translated to committed `generated/*.blood` via `blood-ml`; never hand-edit `generated/*.blood`):

| Package | Responsibility |
|---|---|
| [`pkg/bpurs_base`](pkg/bpurs_base) | Interners, UTF-16/surrogate `PsString`, arbitrary-precision `BigInt`, pinned Unicode 17.0.0 table, `Span`/`SourceId` + Unicode columns, `SliceRange` scratch pools, Haskell-compatible `Glob`, shared `PrimOps` semantics table, and JSON/text diagnostics |
| [`pkg/bpurs_syntax`](pkg/bpurs_syntax) | Header parser, SIMD-accelerated lexer (`std.simd`), exact PureScript `0.15.17` CST layout state machine, and transactional CST parser with pool rollback |
| [`pkg/bpurs_resolve`](pkg/bpurs_resolve) | Module dependency graph, imports/exports, value & type fixities, desugaring, and 3-way ESM FFI scanner |
| [`pkg/bpurs_typecheck`](pkg/bpurs_typecheck) | SCCs, PolyKinds, transactional unifier, Rank-N types, stable multiset rows, 6-step instance/fundep solver, `Prim.*`/`IsSymbol`/`Reflectable` solvers, inert-set `Coercible` & roles, deriving, compatibility exhaustiveness, and general + unused-import linter |
| [`pkg/bpurs_elab`](pkg/bpurs_elab) | Pre-optimization Elaborated IR, source-metadata sidecar, binding regrouping, dictionary CSE, lazy-init analysis, baseline ESM emitter, and direct-to-`Bytes` streaming `corefn.json` and `docs.json` emitters |
| [`pkg/bpurs_cache`](pkg/bpurs_cache) | Versioned sectioned `.psmi` format (`bind.Pack`), 6-fingerprint + negative-dependency tracking, Stage-B optimization summaries, partial-success manifest commits, and stock `cache-db.json` invalidation |
| [`pkg/bpurs_core`](pkg/bpurs_core) | Optimized Typed Core IR (ANF + join points + composable effect flags + representation regions) and structural IR verifier (`--verify-ir`) |
| [`pkg/bpurs_opt`](pkg/bpurs_opt) | Cross-module Tier-1 (`purs-backend-es` parity: `@inline`, fusion, uncurrying, dict specialization, `Effect`/`ST` + `STRef`, mutual TCO, DCE/CSE) and Tier-2 (enum SMI, nullable `Maybe` unboxing, CPR/SROA, decision trees) passes |
| [`pkg/bpurs_js`](pkg/bpurs_js) | Direct-to-`Bytes` ESM JS emitter, Canonical & tagged constructor ABI codegen, JS escaping, and Unicode/UTF-16 VLQ v3 sourcemaps |
| [`pkg/bpurs_driver`](pkg/bpurs_driver) | Incremental discovery, credit-bounded deadlock-free parallel scheduler, two-stage readiness DAG, CLI parsing, and Phase 7 tools (`bundle`, `daemon`, `ide`, `docs`, `hierarchy`, `repl`) |
| [`pkg/bpurs_cli`](pkg/bpurs_cli) | Native executable entry point (`bpurs_cli.main`) |

---

## Testing & Verification

### One-Command Full Verification

```bash
# Run workspace translation/typecheck, 218 Blood unit tests, release build, and all 5 JS integration/oracle suites
./scripts/test_all.sh

# First-time setup (fetches pinned purs-backend-es 1.4.3 & 360-module corpus into gitignored tests/oracles/.vendor/)
./scripts/test_all.sh --setup

# Include AddressSanitizer, UndefinedBehaviorSanitizer, and ThreadSanitizer runs
./scripts/test_all.sh --setup --sanitizers
```

### Individual & Extended Suites

- **Translation & typecheck**: `./scripts/check.sh`
- **Blood unit & sanitizer suites**: `./scripts/test.sh` (or `BLOOD_NO_VERDICT_CACHE=1 blood test --asan|--ubsan|--tsan`)
- **Differential oracle harness** (`graph`, `diagnostics`, `runtime` on Node & Bun, `purs-backend-es` CoreFn interop): `node tests/oracles/run_oracle.mjs --candidate ./bpurs --with-corpus-graph`
- **Frontend & Canonical JS ABI parity**: `node tests/oracles/check_frontend.mjs --compiler ./bpurs --corpus`
- **Phase 3A/3B/3C adversarial type-system, solver, `Coercible`, deriving & lint**: `node tests/oracles/check_phase3.mjs --compiler ./bpurs`
- **Incremental-vs-clean equivalence, cross-module Stage-B opt, fault injection & fuzzer**: `node tests/incremental/run_incremental.mjs --compiler ./bpurs` (and `bun tests/incremental/run_incremental.mjs --compiler ./bpurs`)
- **Phase 7 independent tooling** (`bundle`, `daemon`, `ide`, `docs`, `hierarchy`, `repl`): `node tests/phase7/run_phase7.mjs --compiler ./bpurs`
- **Official PureScript `v0.15.17` 825-test suite**: `node tests/upstream/run_upstream.mjs --suite all --mode dev --jobs 8 --compiler ./bpurs`
- **Spago `1.0.6` 4-suite ecosystem harness (2,240 modules)**: `node tests/ecosystem/run_ecosystem.mjs --bpurs ./bpurs`
- **147-snapshot `purs-backend-es` parity & 361-module real-app V8/JSC benchmarks**: `node tests/bench/backend_es_parity.mjs --bpurs ./bpurs`
- **4-way compile benchmarks**: `./tests/bench/run_bench.sh --compiler ./bpurs --label bpurs --out /tmp/bpurs-bench.json`

---

## Scope & Documentation

- **Scope note**: `bpurs` targets PureScript `0.15.17` ESM projects (legacy `<= 0.14` CommonJS FFI is intentionally unsupported). While all 825/825 official PureScript `v0.15.17` tests, 4/4 Spago `1.0.6` ecosystem suites (2,240 modules), and 147/147 `purs-backend-es` optimizer snapshots pass with 100% runtime parity, emitted JS bundle size and JSC/V8 runtime speed under `--release` still have optimization headroom compared to `purs-backend-es 1.4.3` (documented transparently in [`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md)).
- **Reports & Benchmarks**:
  - [`tests/upstream/REPORT.md`](tests/upstream/REPORT.md) — Official PureScript `v0.15.17` 825-test parity report
  - [`tests/ecosystem/REPORT.md`](tests/ecosystem/REPORT.md) — 4-suite Spago `1.0.6` ecosystem & self-hosting report
  - [`tests/bench/RESULTS.md`](tests/bench/RESULTS.md) — 4-way compile-time, CPU, RSS & daemon benchmark report
  - [`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md) — 147-snapshot `purs-backend-es` parity & 361-module real-app V8/JSC benchmarks
- **Architecture & Roadmap**: see [`PLAN.md`](PLAN.md) for the complete architecture, invariants, and phase exit gates.
- **Contributor & Bug-Reporting Guidelines**: see [`AGENTS.md`](AGENTS.md) for `blood-ml` workflow rules and how to report Blood / `blood-ml` issues.
