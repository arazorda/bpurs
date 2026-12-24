# `bpurs`

A clean-room, ultra-fast, low-memory, single-binary **PureScript `0.15.17`** compiler written in **blood-ml** targeting stock **Blood `0.0.22+`**.

- **PureScript compatibility** — All 825 official tests passed in dev. All 367 passing programs also compiled and ran in release and tier 2. The four Spago workspaces passed all 16 build configurations, and Node loaded all 1,030 Spago modules in each of the three compiler modes.
- **Spago `1.0.6` drop-in**: implements PureScript `0.15.17` CLI & JSON diagnostic stream semantics (`--version`, `compile`, `graph`, `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `--strict`, `+RTS ... -RTS` compatibility, `pursArgs` forwarding).
- **Native Tier-1 & Tier-2 cross-module JS optimizer**: eliminates the separate Node.js/V8 `purs-backend-es` pass with an in-compiler Typed Core IR (`bpurs_core`), per-pass structural IR verifier (`--verify-ir`), Canonical JS ABI preservation by default, and opt-in `--fast-and-loose --abi=tagged-int|tagged-str` and `--tier2` passes.
- **Standalone native toolchain** — The smallest stripped build weighs **3.83 MiB** (`--opt z --lto full`). All four builds link only `/usr/lib/libSystem.B.dylib` on macOS and include `bundle`, `daemon`, `ide`, `docs`, `hierarchy` and `repl`.
- **Compiler-owned incremental cache**: sectioned `.psmi` interfaces with 6-fingerprint invalidation, cross-module Stage-B optimization early cutoff, partial-success manifest commits, stock `cache-db.json` takeover invalidation, and a persistent warm-cache build daemon.

---

## Verification at `1cdcd2d`

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `1cdcd2d` is 5.77 MiB (6,049,360 B). The suites ran sequentially on a shared host. Background activity can affect timings. The toolchain uses Blood `0.0.20`, stock `purs 0.15.17`, Spago `1.0.6` and `purs-backend-es 1.4.3` (`5e764325`).

- **Core checks** — `./scripts/test_all.sh` passed **263/263** Blood tests, **15/15** differential oracles including the corpus graph, **67/67** frontend and ABI checks, **76/76** Phase 3 checks, **14/14** incremental checks on Node and **7/7** Phase 7 tooling tests. A separate Bun run passed **14/14** incremental checks.
- **Hardening** — `check_hardening.mjs` passed diagnostics and 20 differential programs across ten bpurs builds on Node and Bun. With `--spago-self`, Node imported **1,030/1,030** modules in each of dev, release and tier 2 with zero skips or failures.
- **Optimizer snapshots** — All four bpurs configurations passed **147/147** IR checks, **145/145** imports, **3/3** assertion suites, **2/2** expected traps and **131/131** exported-value comparisons on each engine.

### [Official PureScript v0.15.17 suite](tests/upstream/REPORT.md)

Eight workers ran the suite with a cold build of 201 support modules included in each total. Dev matched all 367 expected successes, 395 expected failures and 63 warning cases. A background job overlapped part of the stock run. The stock CLI failed four deriving tests that rely on support externs supplied by the upstream Haskell runner.

| Compiler | Scope | Passed | Cold support | Total wall | Stock / total |
| --- | ---: | ---: | ---: | ---: | ---: |
| `bpurs --dev` | `all` | 825/825 | 87 ms | 10,011 ms | 2.89× |
| `bpurs --release` | `passing` | 367/367 | 80 ms | 6,505 ms | — |
| `bpurs --release --tier2` | `passing` | 367/367 | 106 ms | 6,714 ms | — |
| `purs 0.15.17` | `all` | 821/825 | 1,502 ms | 28,895 ms | 1.00× |

### [Spago 1.0.6 ecosystem](tests/ecosystem/REPORT.md)

The four projects passed **16/16** builds, **24/24** Node and Bun runtime comparisons and **126/126** `spago test` assertions. Direct compiler columns show **wall ms / peak RSS MiB** for four-target builds. Release and tier 2 use `--verify-ir`. The Spago column shows `spago build` times. Totals sum wall times and use maximum RSS.

| Project | Modules / LOC | Stock | Dev | Release | Tier 2 | Spago stock / bpurs (ms) | Dev speedup | Spago speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 / 30,106 | 2,411.69 / 338.72 | 269.14 / 41.20 | 266.12 / 54.19 | 294.88 / 55.22 | 2,880.03 / 484.63 | 8.96× | 5.94× |
| `core-tests` | 355 / 45,776 | 5,491.91 / 723.86 | 426.80 / 64.63 | 378.37 / 89.34 | 397.82 / 90.52 | 5,982.21 / 600.26 | 12.87× | 9.97× |
| `halogen-suite` | 590 / 55,238 | 3,683.68 / 468.89 | 708.00 / 61.42 | 682.96 / 75.36 | 654.39 / 77.36 | 3,989.82 / 886.38 | 5.20× | 4.50× |
| `spago-self` | 1,030 / 135,547 | 14,447.85 / 1,407.44 | 1,327.82 / 128.75 | 1,120.53 / 164.03 | 1,144.66 / 165.48 | 14,163.23 / 1,591.12 | 10.88× | 8.90× |
| **Total** | 2,240 / 266,667 | 26,035.13 / 1,407.44 | 2,731.76 / 128.75 | 2,447.98 / 164.03 | 2,491.75 / 165.48 | 27,015.29 / 3,562.39 | 9.53× | 7.58× |

On `spago-self`, release fell from 10,171.53 ms at `51f2726` to **1,120.53 ms** (9.08× faster). Tier 2 fell from 12,444.61 ms to **1,144.66 ms** (10.87× faster). These are separate four-target runs on the same host.

All four projects passed `--strict --dev` with zero errors. Wall times were `codec-suite` 238.22 ms, `core-tests` 307.36 ms, `halogen-suite` 530.95 ms, `spago-self` 903.52 ms.

## Benchmarks

### [360-module compile and daemon benchmarks](tests/bench/RESULTS.md)

The pinned corpus has 47,834 lines from package set `87.8.0`. Each scenario uses one warmup and three measured runs. The [stock baseline](tests/bench/baselines.json) uses `purs` alone for development builds and adds `purs-backend-es` for optimized builds, with `--int-tags` for tagged-int. Four-target builds emit CoreFn, docs, JS and source maps.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target clean | 7,750.45 | 249.73 | 31.04× | 19.12 / 0.55 | 757.69 / 65.63 | 11.54× |
| Four-target no-op | 328.86 | 63.00 | 5.22× | 0.52 / 0.02 | 239.41 / 18.02 | 13.29× |
| Four-target edit | 366.53 | 70.94 | 5.17× | 0.59 / 0.02 | 280.88 / 27.50 | 10.21× |
| `--release` | 6,542.11 | 178.73 | 36.60× | 14.83 / 0.68 | 732.63 / 81.84 | 8.95× |
| `--release --fast-and-loose --abi=tagged-int` | 6,796.70 | 178.74 | 38.03× | 15.20 / 0.66 | 732.63 / 79.81 | 9.18× |
| `--release --fast-and-loose --abi=tagged-str` | 6,542.11 | 172.72 | 37.88× | 14.83 / 0.67 | 732.63 / 82.58 | 8.87× |
| `--release --tier2` | 6,542.11 | 179.99 | 36.35× | 14.83 / 0.70 | 732.63 / 81.73 | 8.96× |
| JS clean | 5,553.22 | 160.43 | 34.61× | 13.61 / 0.48 | 736.23 / 60.70 | 12.13× |

The daemon retained 360 interfaces. Timings include the loopback client process and `/usr/bin/time -l`.

| Warm request | Stock fresh | bpurs fresh | Daemon | Stock / daemon | Fresh / daemon | Resident RSS | Target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target no-op | 328.86 ms | 63.00 ms | 11.29 ms | 29.13× | 5.58× | 76.83 MiB | <15 ms PASS |
| Four-target edit | 366.53 ms | 70.94 ms | 17.27 ms | 21.22× | 4.11× | 76.83 MiB | <50 ms PASS |
| JS no-op | 312.88 ms | 37.01 ms | 9.95 ms | 31.45× | 3.72× | 64.36 MiB | <15 ms PASS |
| JS edit | 318.43 ms | 42.48 ms | 14.55 ms | 21.89× | 2.92× | 64.36 MiB | <50 ms PASS |

### [361-module real-app benchmark and 147 snapshots](tests/bench/BACKEND_ES_PARITY.md)

The combined workload exercises checksums, Argonaut JSON, parsing, ordered collections and arrays. Short runs show median time across five runs of 200 iterations. Warm runs use 2,000 additional warmup iterations and five batches of 1,000. All modes matched stock output and checksums on both engines. Bundle sizes are for `RealAppBench`. The final column counts matching snapshot values on each engine.

| Compiler | Build ms | V8 ms | JSC ms | Warm V8 µs/iter | Warm JSC µs/iter | Min / gzip KiB | Values per engine |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Stock purs 0.15.17` | 5,155.0 | 25.37 | 22.72 | 122.135 | 113.103 | 37.9 / 9.4 | 131/131 |
| `purs + purs-backend-es 1.4.3` | 6,712.9 | 20.61 | 27.03 | 101.134 | 133.515 | 23.0 / 6.8 | 128/131 |
| `purs + purs-backend-es 1.4.3 --int-tags` | 6,752.2 | 21.14 | 23.77 | 98.421 | 127.092 | 21.5 / 6.6 | 128/131 |
| `bpurs --dev` | 189.8 | 28.14 | 24.29 | 134.472 | 118.464 | 61.2 / 14.1 | 131/131 |
| `bpurs --release` | 228.5 | 23.91 | 23.79 | 114.383 | 102.098 | 50.5 / 12.9 | 131/131 |
| `bpurs --release --fast-and-loose --abi=tagged-int` | 194.8 | 21.81 | 25.85 | 99.430 | 108.236 | 51.5 / 13.1 | 131/131 |
| `bpurs --release --tier2` | 212.1 | 23.45 | 24.79 | 110.149 | 118.729 | 50.5 / 12.9 | 131/131 |

Release compiled the application **29.38× faster** than the stock compiler plus backend-es. Its minified bundle was **2.20×** the size of the backend-es bundle. Warm time per iteration was 114.383 µs on V8 and 102.098 µs on JSC, compared with 101.134 µs and 133.515 µs for backend-es.

### Profile-guided optimization

The PGO build trained on the same 360-module corpus. Each clean workload used one warmup pair and five measured pairs, always running stripped `--opt 3` first and stripped `--opt 3 --pgo` second. The first two measurement columns show median wall time and user CPU. Deltas compare medians.

| Workload | Opt 3 wall / CPU | PGO wall / CPU | Wall change | Speedup | CPU change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 173.89 ms / 0.48 s | 162.99 ms / 0.43 s | -6.27% | 1.07× | -10.42% |
| `--codegen corefn,docs,js,sourcemaps` | 262.05 ms / 0.55 s | 259.92 ms / 0.50 s | -0.81% | 1.01× | -9.09% |
| `--release --codegen js` | 181.21 ms / 0.67 s | 174.93 ms / 0.61 s | -3.47% | 1.04× | -8.96% |

Blood reported one stale function with a discarded count bound of zero and 4,391 unprofiled live functions after merging the five fresh profiles. The PGO build completed.

### Native binary size and linkage

The stock `purs 0.15.17` executable is 141.83 MiB (148,715,584 B). On macOS arm64, `otool -L` listed only `/usr/lib/libSystem.B.dylib` for each stripped `bpurs` build.

| Blood build flags | Stripped | Unstripped | Stock size / stripped |
| --- | ---: | ---: | ---: |
| `--opt 3` | 5.77 MiB (6,049,360 B) | 5.80 MiB (6,084,567 B) | 24.58× |
| `--opt 3 --lto full` | 5.73 MiB (6,003,776 B) | 5.76 MiB (6,038,731 B) | 24.77× |
| `--opt z --lto full` | 3.83 MiB (4,014,720 B) | 3.85 MiB (4,038,043 B) | 37.04× |
| `--opt 3 --pgo` | 5.96 MiB (6,248,560 B) | 5.99 MiB (6,284,950 B) | 23.80× |

---

## Quick Start

### Prerequisites

- Stock **Blood `0.0.22+`** (`blood` on `PATH` or `BLOOD=/path/to/blood`)
- **`blood-ml`** (`blood-ml` on `PATH` or `BLOOD_ML=/path/to/blood-ml`)
- Optional (for PGO & oracle/benchmark suites): `llvm-profdata` (or Xcode Command Line Tools `xcrun`), `node`, `bun`, `purs 0.15.17`, `spago 1.0.6`.

### Building from Source

```bash
# Fast release build (--opt 3, stripped, libc linkage verified) -> ./bpurs
./scripts/build_release.sh

# Smallest single-binary build (3.83 MiB stripped)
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
# Run workspace translation/typecheck, 263 Blood unit tests, release build, and all 6 JS integration/oracle suites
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
- **Hardening and Spago imports** — `node tests/compat/check_hardening.mjs --compiler ./bpurs --spago-self` after `./tests/ecosystem/setup.sh`. Omit `--spago-self` to run the standard hardening checks.
- **Official PureScript `v0.15.17` 825-test suite**: `node tests/upstream/run_upstream.mjs --suite all --mode dev --jobs 8 --compiler ./bpurs`
- **Spago `1.0.6` 4-suite ecosystem harness (2,240 modules)**: `node tests/ecosystem/run_ecosystem.mjs --bpurs ./bpurs`
- **147-snapshot `purs-backend-es` parity & 361-module real-app V8/JSC benchmarks**: `node tests/bench/backend_es_parity.mjs --bpurs ./bpurs`
- **Compile benchmarks**: `./tests/bench/run_bench.sh --compiler ./bpurs --label bpurs --out /tmp/bpurs-bench.json`. See [the methodology](tests/bench/RESULTS.md) for the daemon hook, native release modes and PGO pairs.

---

## Scope & Documentation

- **Scope** — `bpurs` targets PureScript `0.15.17` ESM projects. Legacy CommonJS FFI from PureScript 0.14 and earlier is unsupported. The [optimizer report](tests/bench/BACKEND_ES_PARITY.md) covers runtime performance and bundle size for the measured workloads.
- **Reports & Benchmarks**:
  - [`tests/upstream/REPORT.md`](tests/upstream/REPORT.md) — Official PureScript `v0.15.17` 825-test parity report
  - [`tests/ecosystem/REPORT.md`](tests/ecosystem/REPORT.md) — 4-suite Spago `1.0.6` ecosystem & self-hosting report
  - [`tests/bench/RESULTS.md`](tests/bench/RESULTS.md) — 4-way compile-time, CPU, RSS & daemon benchmark report
  - [`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md) — 147-snapshot `purs-backend-es` parity & 361-module real-app V8/JSC benchmarks
- **Architecture & Roadmap**: see [`PLAN.md`](PLAN.md) for the complete architecture, invariants, and phase exit gates.
- **Contributor & Bug-Reporting Guidelines**: see [`AGENTS.md`](AGENTS.md) for `blood-ml` workflow rules and how to report Blood / `blood-ml` issues.
