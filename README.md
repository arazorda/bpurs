# `bpurs`

A clean-room, ultra-fast, low-memory, single-binary **PureScript `0.15.17`** compiler written in **blood-ml** targeting stock **Blood `0.0.20+`**.

- **Spago `1.0.6` drop-in**: implements PureScript `0.15.17` CLI & JSON diagnostic stream semantics (`--version`, `compile`, `graph`, `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `+RTS ... -RTS` compatibility, `pursArgs` forwarding).
- **Native Tier-1 & Tier-2 JS optimizer**: eliminates the separate Node.js/V8 `purs-backend-es` pass with an in-compiler Typed Core IR (`bpurs_core`), per-pass structural IR verifier (`--verify-ir`), Canonical JS ABI preservation by default, and opt-in `--fast-and-loose --abi=tagged-int|tagged-str` and `--tier2` passes.
- **Standalone native toolchain**: compiles to a **~3.3 MiB** stripped executable (`--opt z --lto full`; `4.95 MiB` at `--opt 3`) linking **only libc** (`/usr/lib/libSystem.B.dylib` on macOS) — no GHC runtime, no Node.js/V8 dependency — with built-in `bundle`, `daemon`, `ide`, `docs`, `hierarchy`, and `repl` tooling.
- **Compiler-owned incremental cache**: sectioned `.psmi` interfaces with 6-fingerprint invalidation, partial-success manifest commits, stock `cache-db.json` takeover invalidation, and a persistent warm-cache build daemon.

---

## Verified Benchmark Summary

Measured on **Apple M4 Pro** (14 logical cores, 24 GiB RAM, macOS arm64) on the pinned **360-module** real PureScript `0.15.17` ecosystem corpus (`package-set 87.8.0`, 47,834 LOC, critical path depth 39, avg DAG width 9.23). See [`tests/bench/RESULTS.md`](tests/bench/RESULTS.md) for raw methodology, per-run samples, and JSON data.

### 4-Way Compile-Time, CPU & Peak RSS (`tests/bench/RESULTS.md`)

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

### Profile-Guided Optimization (PGO) Impact (`./scripts/build_pgo.sh`)

Measured as the median of 5 interleaved pairs (after 1 warmup pair) on the same 360-module corpus comparing stripped `--release --opt 3` vs. stripped `--release --opt 3 --pgo` (trained with Blood `0.0.20` `--pgo generate` / `--pgo use` on the 360-module corpus):

| 360-Module Clean Workload | `--release --opt 3` | `--release --opt 3 --pgo` | Wall Delta | User CPU Delta |
|---|---:|---:|---:|---:|
| **`--dev --codegen js`** | 188.16 ms (0.57 s user) | **175.99 ms** (0.51 s user) | **-6.46% (1.07×)** | **-10.53%** |
| **Spago 4-target (`corefn,docs,js,sourcemaps`)** | 293.27 ms (0.65 s user) | **285.81 ms** (0.58 s user) | **-2.54% (1.03×)** | **-10.77%** |
| **`--release --codegen js` (Tier-1 optimizer)** | 260.10 ms (0.81 s user) | **221.60 ms** (0.73 s user) | **-14.80% (1.17×)** | **-9.88%** |

*(Spago 4-target wall speedup is bounded by filesystem writes across 1,865 output files, while user CPU drops >10% across all three workloads.)*

### Native Binary Size & Linkage

| Binary | Stripped Size | Unstripped Size | vs. Stock `purs` (`141.83 MiB`) | Dynamic Libraries |
|---|---:|---:|---:|---|
| Stock `purs 0.15.17` | 141.83 MiB (`148,715,584 B`) | 141.83 MiB | 1.0× | GHC + system libs |
| `bpurs` (`--opt z --lto full`) | **3.28 MiB** (`3,437,472 B`) | 3.30 MiB | **43.2× smaller** | `/usr/lib/libSystem.B.dylib` only |
| `bpurs` (`--opt 3`) | **4.95 MiB** (`5,194,032 B`) | 4.98 MiB | **28.6× smaller** | `/usr/lib/libSystem.B.dylib` only |
| `bpurs` (`--opt 3 --pgo`) | **4.99 MiB** (`5,228,544 B`) | 5.02 MiB | **28.4× smaller** | `/usr/lib/libSystem.B.dylib` only |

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

# Smallest single-binary build (~3.28 MiB stripped)
./scripts/build_release.sh --opt z --lto full -o ./bpurs-small

# Profile-Guided Optimized release build (trains in /tmp on the 360-module corpus)
./scripts/build_pgo.sh --opt 3 -o ./bpurs-pgo
```

`build_release.sh` options: `--opt 3|z` (default `3`), `--lto full|thin|none` (default `none`), `--strip` (default on) / `--no-strip`, `-o <path>` (default `./bpurs`), `--skip-translate`.

### Drop-in Spago `1.0.6` Usage

Because `bpurs --version` reports `0.15.17` and implements Spago `1.0.6`'s `graph` and `compile` contracts (including `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `pursArgs`, and ignoring GHC `+RTS ... -RTS`), expose `bpurs` as `purs` on `PATH`:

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
| [`pkg/bpurs_cache`](pkg/bpurs_cache) | Versioned sectioned `.psmi` format (`bind.Pack`), 6-fingerprint + negative-dependency tracking, partial-success manifest commits, and stock `cache-db.json` invalidation |
| [`pkg/bpurs_core`](pkg/bpurs_core) | Optimized Typed Core IR (ANF + join points + composable effect flags + representation regions) and structural IR verifier (`--verify-ir`) |
| [`pkg/bpurs_opt`](pkg/bpurs_opt) | Tier-1 (`purs-backend-es` parity: `@inline`, fusion, uncurrying, dict specialization, `Effect`/`ST` + `STRef`, mutual TCO, DCE/CSE) and Tier-2 (enum SMI, nullable `Maybe` unboxing, CPR/SROA, decision trees) passes |
| [`pkg/bpurs_js`](pkg/bpurs_js) | Direct-to-`Bytes` ESM JS emitter, Canonical & tagged constructor ABI codegen, JS escaping, and Unicode/UTF-16 VLQ v3 sourcemaps |
| [`pkg/bpurs_driver`](pkg/bpurs_driver) | Incremental discovery, credit-bounded deadlock-free parallel scheduler, two-stage readiness DAG, CLI parsing, and Phase 7 tools (`bundle`, `daemon`, `ide`, `docs`, `hierarchy`, `repl`) |
| [`pkg/bpurs_cli`](pkg/bpurs_cli) | Native executable entry point (`bpurs_cli.main`) |

---

## Testing & Verification

### One-Command Full Verification

```bash
# Run workspace translation/typecheck, Blood unit tests, release build, and all 5 JS integration/oracle suites
./scripts/test_all.sh

# First-time setup (fetches pinned purs-backend-es 1.4.3 & 360-module corpus into gitignored tests/oracles/.vendor/)
./scripts/test_all.sh --setup

# Include AddressSanitizer, UndefinedBehaviorSanitizer, and ThreadSanitizer runs
./scripts/test_all.sh --setup --sanitizers
```

### Individual Suites

- **Translation & typecheck**: `./scripts/check.sh`
- **Blood unit & sanitizer suites**: `./scripts/test.sh` (or `BLOOD_NO_VERDICT_CACHE=1 blood test --asan|--ubsan|--tsan`)
- **Differential oracle harness** (`graph`, `diagnostics`, `runtime` on Node & Bun, `purs-backend-es` CoreFn interop): `node tests/oracles/run_oracle.mjs --candidate ./bpurs --with-corpus-graph`
- **Frontend & Canonical JS ABI parity**: `node tests/oracles/check_frontend.mjs --compiler ./bpurs --corpus`
- **Phase 3A/3B/3C adversarial type-system, solver, `Coercible`, deriving & lint**: `node tests/oracles/check_phase3.mjs --compiler ./bpurs`
- **Incremental-vs-clean equivalence, fault injection & fuzzer**: `node tests/incremental/run_incremental.mjs --compiler ./bpurs`
- **Phase 7 independent tooling** (`bundle`, `daemon`, `ide`, `docs`, `hierarchy`, `repl`): `node tests/phase7/run_phase7.mjs --compiler ./bpurs`
- **4-way benchmarks**: `./tests/bench/run_bench.sh --compiler ./bpurs --label bpurs --out /tmp/bpurs-bench.json`

---

## Current Verification Status & Documentation

- **Phases 0A–7 implemented and verified** on the pinned 360-module PureScript `0.15.17` corpus (all 360/360 modules compile with 0 errors, pass `--verify-ir`, and execute `Main.main()` byte-for-byte identically to stock `purs 0.15.17` on both Node and Bun across `--dev`, `--release`, `--fast-and-loose --abi=tagged-int|tagged-str`, and `--tier2`), plus differential oracle, ABI, Phase 3A–3C adversarial, incremental fuzzer, and Phase 7 tooling suites.
- **Honest scope note**: `bpurs` targets PureScript `0.15.17` ESM projects (legacy `<= 0.14` CommonJS FFI is intentionally not supported). Full upstream PureScript `0.15.17` test-suite parity, broader ecosystem Spago builds, and cross-module optimization coverage remain actively tracked against our roadmap.
- **Architecture & Roadmap**: see [`PLAN.md`](PLAN.md) for the complete architecture, invariants, and phase exit gates.
- **Contributor & Bug-Reporting Guidelines**: see [`AGENTS.md`](AGENTS.md) for `blood-ml` workflow rules and how to report Blood / `blood-ml` issues.
