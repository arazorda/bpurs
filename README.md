# `bpurs`

A clean-room, ultra-fast, low-memory, single-binary **PureScript `0.15.17`** compiler written directly in stock **Blood `0.0.26+`**.

<p align="center">
  <img src="docs/assets/bpurs-benchmarks.png" alt="bpurs verified benchmark and compatibility scorecard" width="100%">
</p>

- **PureScript compatibility** — All 825 official tests passed in dev. All 367 passing programs also compiled and ran in release and tier 2. The four Spago workspaces passed all 16 build configurations, and Node loaded all 1,030 Spago modules in each of the three compiler modes.
- **Spago `1.0.6` drop-in**: implements PureScript `0.15.17` CLI & JSON diagnostic stream semantics (`--version`, `compile`, `graph`, `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `--strict`, `+RTS ... -RTS` compatibility, `pursArgs` forwarding).
- **Native Tier-1 & Tier-2 cross-module JS optimizer**: eliminates the separate Node.js/V8 `purs-backend-es` pass with an in-compiler Typed Core IR (`bpurs_core`), per-pass structural IR verifier (`--verify-ir`), Canonical JS ABI preservation by default, and opt-in `--fast-and-loose --abi=tagged-int|tagged-str` and `--tier2` passes.
- **Standalone native toolchain** — The smallest stripped build weighs **4.35 MiB** (`--opt z --lto full`). All four builds link only `/usr/lib/libSystem.B.dylib` on macOS and include `bundle`, `daemon`, `ide`, `docs`, `hierarchy` and `repl`.
- **Compiler-owned incremental cache**: sectioned `.psmi` interfaces with 6-fingerprint invalidation, cross-module Stage-B optimization early cutoff, partial-success manifest commits, stock `cache-db.json` takeover invalidation, and a persistent warm-cache build daemon.

---

## Verification at `eb19249`

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `eb19249` is 6.40 MiB (6,708,752 B). Historically built at `eb19249` with Blood `0.0.22` (`609f4152`) and `blood-ml` `0.0.11` (`08c74f5c`); the codebase has since migrated completely off `blood-ml` to direct stock **Blood `0.0.26+`**.

The environment check passed before the external blood-ml checkout advanced to `4f6648b` with the same binary digest. The comparison uses stock `purs 0.15.17`, Spago `1.0.6` and `purs-backend-es 1.4.3` (`5e764325`).

The suites ran sequentially on a shared host. We checked load before each group, but unrelated jobs resumed during testing. Treat small timing differences with caution.

- **Core checks** — `./scripts/test_all.sh` passed **318/318** Blood tests, **15/15** differential oracles including the corpus graph, **67/67** frontend and ABI checks, **76/76** Phase 3 checks, **14/14** incremental checks on Node and **7/7** Phase 7 tooling tests. A separate Bun run passed **14/14** incremental checks. ASan and UBSan passed all 318 tests, and TSan passed the 127 tests of `bpurs_driver` and `bpurs_typecheck`.
- **Hardening** — `check_hardening.mjs` passed diagnostics, 20 differential programs across ten bpurs builds on Node and Bun, and long `do` blocks, `else if` and operator chains up to and past the nesting limit. With `--spago-self`, Node imported **1,030/1,030** modules in each of dev, release and tier 2 with zero skips or failures.
- **Optimizer snapshots** — All four bpurs configurations passed **147/147** IR checks, **145/145** imports, **3/3** assertion suites, **2/2** expected traps and **131/131** exported-value comparisons on each engine.

### [Official PureScript v0.15.17 suite](tests/upstream/REPORT.md)

Eight workers ran the suite with a cold build of 201 support modules included in each total. Dev matched all 367 expected successes, 395 expected failures and 63 warning cases. The stock row was measured earlier on the same host. The stock CLI failed four deriving tests that rely on support externs supplied by the upstream Haskell runner.

| Compiler | Scope | Passed | Cold support | Total wall | Stock / total |
| --- | ---: | ---: | ---: | ---: | ---: |
| `bpurs --dev` | `all` | 825/825 | 41 ms | 9,327 ms | 3.10× |
| `bpurs --release` | `passing` | 367/367 | 41 ms | 4,904 ms | — |
| `bpurs --release --tier2` | `passing` | 367/367 | 70 ms | 5,614 ms | — |
| `purs 0.15.17` | `all` | 821/825 | 1,502 ms | 28,895 ms | 1.00× |

### [Spago 1.0.6 ecosystem](tests/ecosystem/REPORT.md)

Both compilers passed **126/126** assertions with identical stdout in `spago test`. The run took 383.23 ms with bpurs and 566.69 ms with stock purs.

The four projects passed **16/16** builds and **24/24** Node and Bun runtime comparisons. Direct compiler columns show **wall ms / peak RSS MiB** for four-target builds. Release and tier 2 use `--verify-ir`. The Spago column shows `spago build` times. Totals sum wall times and use maximum RSS.

| Project | Modules / LOC | Stock | Dev | Release | Tier 2 | Spago stock / bpurs (ms) | Dev speedup | Spago speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 / 30,106 | 2,606.11 / 330.61 | 91.92 / 44.34 | 101.12 / 54.70 | 107.77 / 56.83 | 3,175.90 / 305.13 | 28.35× | 10.41× |
| `core-tests` | 355 / 45,776 | 5,839.86 / 696.70 | 145.45 / 71.23 | 169.03 / 87.20 | 177.31 / 86.19 | 6,229.77 / 343.37 | 40.15× | 18.14× |
| `halogen-suite` | 590 / 55,238 | 4,000.90 / 459.77 | 206.38 / 65.53 | 230.66 / 83.72 | 234.76 / 82.31 | 4,370.29 / 425.35 | 19.39× | 10.27× |
| `spago-self` | 1,030 / 135,547 | 15,502.55 / 1,320.42 | 405.32 / 145.53 | 424.87 / 175.70 | 485.27 / 165.59 | 15,856.50 / 806.35 | 38.25× | 19.66× |
| **Total** | 2,240 / 266,667 | 27,949.42 / 1,320.42 | 849.07 / 145.53 | 925.68 / 175.70 | 1,005.11 / 165.59 | 29,632.46 / 1,880.20 | 32.92× | 15.76× |

On `spago-self`, four-target builds took **405.32 ms** in dev, **424.87 ms** in release and **485.27 ms** in tier 2. The full `spago build` took **806.35 ms** with bpurs and **15,856.50 ms** with stock purs.

All four projects passed `--strict --dev`.

| Project | Modules | Wall | Peak RSS | Errors | Warnings |
| --- | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 | 78.05 ms | 44.67 MiB | 0 | 14 |
| `core-tests` | 355 | 127.92 ms | 66.97 MiB | 0 | 12 |
| `halogen-suite` | 590 | 176.76 ms | 62.69 MiB | 0 | 15 |
| `spago-self` | 1,030 | 326.45 ms | 139.73 MiB | 0 | 60 |

The hardening suite also measured JavaScript builds and imported every emitted Spago module in Node. The build timings exclude imports.

| Compiler flags | JS build | Peak RSS | CST.Range | Loaded | Skipped / failed | Regressions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `--dev` | 306.265 ms | 109.34 MiB | 106,656 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --verify-ir` | 369.658 ms | 160.89 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --tier2 --verify-ir` | 409.841 ms | 160.81 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |

## Benchmarks

Compared with the measurements committed in `ff369bd` for `9c14e11`, warm `--release` time per RealAppBench iteration fell from 102.628 to 80.226 µs on V8 and from 107.804 to 86.586 µs on JSC. The minified release bundle grew from 23,352 to 23,758 bytes. The dev bundle grew from 62,650 to 84,866 bytes. On the 360-module corpus, a clean four-target build took 121.31 ms (previously 109.29 ms), while a daemon CLI no-op took 7.98 ms (previously 8.81 ms).

### [Compile and daemon benchmarks](tests/bench/RESULTS.md)

The pinned 360-module corpus has 47,834 lines from package set `87.8.0`. Each scenario uses one warmup and three measured runs. The [stock baseline](tests/bench/baselines.json) uses `purs` alone for development builds and adds `purs-backend-es` for optimized builds, with `--int-tags` for tagged-int. Four-target builds emit CoreFn, docs, JS and source maps.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target clean | 7,750.45 | 121.31 | 63.89× | 19.12 / 0.36 | 757.69 / 69.75 | 10.86× |
| Four-target no-op | 328.86 | 19.62 | 16.76× | 0.52 / 0.01 | 239.41 / 11.92 | 20.08× |
| Four-target edit | 366.53 | 26.95 | 13.60× | 0.59 / 0.01 | 280.88 / 22.41 | 12.53× |
| CoreFn + backend-es | 6,542.11 | 1,575.00 | 4.15× | 14.83 / 2.81 | 732.63 / 460.38 | 1.59× |
| CoreFn + backend-es (int tags) | 6,796.70 | 1,727.65 | 3.93× | 15.20 / 3.08 | 732.63 / 450.42 | 1.63× |
| `--release` | 6,542.11 | 117.78 | 55.55× | 14.83 / 0.48 | 732.63 / 71.63 | 10.23× |
| `--release --fast-and-loose --abi=tagged-int` | 6,796.70 | 114.32 | 59.45× | 15.20 / 0.48 | 732.63 / 72.86 | 10.06× |
| `--release --fast-and-loose --abi=tagged-str` | 6,542.11 | 118.55 | 55.18× | 14.83 / 0.48 | 732.63 / 73.64 | 9.95× |
| `--release --tier2` | 6,542.11 | 118.06 | 55.41× | 14.83 / 0.50 | 732.63 / 74.95 | 9.77× |
| JS clean | 5,553.22 | 81.87 | 67.83× | 13.61 / 0.27 | 736.23 / 48.75 | 15.10× |
| JS no-op | 312.88 | 21.14 | 14.80× | 0.55 / 0.01 | 313.30 / 11.55 | 27.13× |
| JS edit | 318.43 | 25.13 | 12.67× | 0.57 / 0.01 | 319.56 / 21.39 | 14.94× |

| Native JS flags | No-op ms | One-module edit ms |
| --- | ---: | ---: |
| `--release` | 19.09 | 25.85 |
| `--release --fast-and-loose --abi=tagged-int` | 18.75 | 25.84 |
| `--release --fast-and-loose --abi=tagged-str` | 19.05 | 25.69 |
| `--release --tier2` | 18.21 | 25.78 |

### Spago clean and incremental builds

These direct compiler runs use the same 1,030 files as the [ecosystem suite](tests/ecosystem/REPORT.md) through `--source-globs-file`. They omit `--verify-ir` and `--json-errors`. Each edit changes the build command’s help text in an isolated copy of `bin/src/Main.purs`. The ecosystem suite measures Spago itself and runs separate optimized builds with IR verification.

| Spago sources, 1,030 modules | Clean ms | No-op ms | Edit ms | Clean RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 231.48 | 46.48 | 89.31 | 112.95 |
| `--dev --codegen corefn,docs,js,sourcemaps` | 327.05 | 51.24 | 96.71 | 139.92 |
| `--release --codegen js` | 296.22 | 48.56 | 101.87 | 155.42 |
| `--release --codegen corefn,docs,js,sourcemaps` | 380.42 | 50.79 | 107.38 | 168.42 |
| `--release --tier2 --codegen js` | 335.43 | 48.42 | 103.48 | 158.11 |
| `--release --tier2 --codegen corefn,docs,js,sourcemaps` | 420.03 | 51.27 | 110.73 | 170.81 |

### Persistent daemon

Each row used a separate loopback server and a cold build. The medians cover five requests after one warmup per operation. Direct TCP measures connecting, sending the authenticated compile request and reading the reply in Node. Each no-op reported zero compilations and skipped every module. CLI timings include `/usr/bin/time -l` and a fresh `bpurs daemon compile` client. RSS covers the server after edits. Both 360-module configurations met the CLI goals of under 15 ms for a no-op and under 50 ms for an edit. On the larger four-target workspace the edit took 54.78 ms.

| Modules | Targets | TCP no-op ms | CLI no-op ms | CLI edit ms | Server RSS MiB | Interfaces |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 360 | Four-target | 3.053 | 7.98 | 15.57 | 82.50 | 360 |
| 360 | JS | 2.077 | 6.28 | 12.31 | 63.02 | 360 |
| 1,030 | Four-target | 7.749 | 12.44 | 54.78 | 177.72 | 1,030 |
| 1,030 | JS | 5.254 | 9.44 | 45.56 | 151.08 | 1,030 |

### Historical 361-module real-app benchmark and 147 snapshots

The [current report](tests/bench/BACKEND_ES_PARITY.md) includes a second harness for transformer and array loops. It builds 362 modules and measures each workload in a separate process. The December 31 run shared a busy host, especially during Bun measurements. The older timings below used a shared process per build.

The combined workload exercises checksums, Argonaut JSON, parsing, ordered collections and arrays. Short runs show median time across five runs of 200 iterations. Warm runs use 2,000 additional warmup iterations and five batches of 1,000. All modes matched stock output and checksums on both engines. Bundle sizes are for `RealAppBench`. The final column counts matching snapshot values on each engine.

| Compiler | Build ms | V8 ms | JSC ms | Warm V8 µs/iter | Warm JSC µs/iter | Min / gzip B | Values per engine |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Stock purs 0.15.17` | 5,458.6 | 26.11 | 24.95 | 124.985 | 119.681 | 38,795 / 9,668 | 131/131 |
| `purs + purs-backend-es 1.4.3` | 7,046.5 | 21.32 | 25.29 | 101.622 | 132.166 | 23,541 / 7,011 | 128/131 |
| `purs + purs-backend-es 1.4.3 --int-tags` | 7,009.2 | 20.83 | 24.30 | 99.378 | 124.655 | 22,055 / 6,766 | 128/131 |
| `bpurs --dev` | 89.3 | 25.82 | 25.70 | 124.408 | 119.249 | 84,866 / 18,766 | 131/131 |
| `bpurs --release` | 140.2 | 16.86 | 20.68 | 80.226 | 86.586 | 23,758 / 7,628 | 131/131 |
| `bpurs --release --fast-and-loose --abi=tagged-int` | 135.4 | 19.60 | 23.49 | 96.760 | 97.024 | 24,913 / 7,721 | 131/131 |
| `bpurs --release --tier2` | 137.7 | 16.77 | 22.14 | 81.306 | 88.326 | 23,754 / 7,626 | 131/131 |

All three optimized bpurs builds include `--verify-ir`. The stock compiler plus backend-es took **50.26×** as long to compile the application as `bpurs --release`.

### Profile-guided optimization

The PGO build trained on the same 360-module corpus. Each clean workload used one warmup pair and five measured pairs, always running stripped `--opt 3` first and stripped `--opt 3 --pgo` second. The first two measurement columns show median wall time and user CPU. Deltas compare medians.

| Workload | Opt 3 wall / CPU | PGO wall / CPU | Wall change | Speedup | CPU change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 87.01 ms / 0.30 s | 76.93 ms / 0.27 s | -11.58% | 1.13× | -10.00% |
| `--codegen corefn,docs,js,sourcemaps` | 125.97 ms / 0.39 s | 114.26 ms / 0.35 s | -9.30% | 1.10× | -10.26% |
| `--release --codegen js` | 117.93 ms / 0.49 s | 113.65 ms / 0.46 s | -3.63% | 1.04× | -6.12% |

Blood reported 26 stale function profiles after merging five fresh training profiles with Xcode’s `llvm-profdata`. The largest were generated drop functions. The LLVM discard bound was 1,957,289 counts and 4,807 live functions were unprofiled. The build completed and the measurements use that binary.

### Native binary size and linkage

The stock `purs 0.15.17` executable is 141.83 MiB (148,715,584 B). On macOS arm64, `otool -L` listed only `/usr/lib/libSystem.B.dylib` for each stripped `bpurs` build.

| Blood build flags | Stripped | Unstripped | Stock size / stripped |
| --- | ---: | ---: | ---: |
| `--opt 3` | 6.40 MiB (6,708,752 B) | 6.44 MiB (6,747,810 B) | 22.17× |
| `--opt 3 --lto full` | 6.42 MiB (6,727,520 B) | 6.45 MiB (6,766,710 B) | 22.11× |
| `--opt z --lto full` | 4.35 MiB (4,559,408 B) | 4.37 MiB (4,585,912 B) | 32.62× |
| `--opt 3 --pgo` | 6.65 MiB (6,974,128 B) | 6.69 MiB (7,014,758 B) | 21.32× |

---

## Quick Start

### Prerequisites

- Stock **Blood `0.0.26+`** (`blood` on `PATH` or `BLOOD=/path/to/blood`)
- Optional (for PGO & oracle/benchmark suites): `llvm-profdata` (or Xcode Command Line Tools `xcrun`), `node`, `bun`, `purs 0.15.17`, `spago 1.0.6`.

### Building from Source

```bash
# Fast release build (--opt 3, stripped, libc linkage verified) -> ./bpurs
./scripts/build_release.sh

# Smallest single-binary build (4.35 MiB stripped)
./scripts/build_release.sh --opt z --lto full -o ./bpurs-small

# Profile-Guided Optimized release build (trains in /tmp on the 360-module corpus)
./scripts/build_pgo.sh --opt 3 -o ./bpurs-pgo
```

`build_release.sh` options: `--opt 3|z` (default `3`), `--lto full|thin|none` (default `none`), `--strip` (default on) / `--no-strip`, `-o <path>` (default `./bpurs`).

### Drop-in Spago `1.0.6` Usage

Because `bpurs --version` reports `0.15.17` and implements Spago `1.0.6`'s `graph` and `compile` contracts (including `--codegen corefn,docs,js,sourcemaps`, `--json-errors`, `--strict`, `pursArgs`, and ignoring GHC `+RTS ... -RTS`), expose `bpurs` as `purs` on `PATH`:

```bash
mkdir -p ~/.local/bpurs-bin
ln -sf "$(pwd)/bpurs" ~/.local/bpurs-bin/purs
PATH="$HOME/.local/bpurs-bin:$PATH" spago build
```

You can also pass `bpurs` optimization flags via Spago's `pursArgs` (`--release`, `--fast-and-loose`, `--abi=tagged-int`, `--tier2`); `bpurs graph` accepts and forwards them cleanly. When writing into an existing `output/` directory created by stock `purs`, `bpurs` automatically invalidates `output/cache-db.json` so artifacts are never mixed across compilers.

### Reuse packages in a fresh output directory

Pass `--package-cache DIR` to `bpurs compile` to save a local snapshot of the dependencies in `.spago/p/` and `.spago/g/`. A subsequent build with an empty output directory can restore the package files and compile only your application.

```bash
bpurs compile --release --package-cache .cache/bpurs -o output 'src/**/*.purs' '.spago/p/*/src/**/*.purs'
```

The cache is experimental. Use a trusted local directory. A snapshot requires the same compiler build, flags, source paths, package contents and foreign files. Source maps also require the same output path. Dependencies on local application modules disable sharing. The compiler validates each artifact before restoring it. Missing or corrupt entries trigger a normal build. Restored modules follow incremental warning behavior. Pass `--no-cache` to force a full build and recheck all diagnostics. You can delete the cache directory between builds.

### CLI Commands

| Command | Purpose |
|---|---|
| `bpurs --version` | Print `0.15.17` (Spago compatibility version) |
| `bpurs compile [FLAGS] [GLOBS...]` | Compile PureScript modules to ESM JS, sourcemaps, CoreFn, and Docs |
| `bpurs graph [FLAGS] [GLOBS...]` | Emit the module dependency graph as JSON (`purs graph` compatible) |
| `bpurs bundle --entry <Mod>[.<ident>] [-o DIR] [--bundle-out FILE] [--run-main] [--minify]` | Tree-shake and bundle compiled ESM modules into a standalone `.mjs` file |
| `bpurs daemon <start\|compile\|status\|stop> [FLAGS]` | Persistent loopback build daemon with warm resident interfaces (`<15 ms` no-op, `<50 ms` warm edits) |
| `bpurs ide <server\|client> [FLAGS]` | Live-arena `purs ide` JSON protocol server (`load`, `type`, `complete` with `Prim` and `Prim.*` completions, `import`, `caseSplit`, `addClause`, `usages`, `list`, `rebuild`, `cwd`, `reset`, `quit`) |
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

### Release optimization boundaries

- Strict record equality evaluates field comparisons in the order used by stock PureScript. `--fast-and-loose` can stop at the first mismatch, so comparisons with observable getters or effectful foreign code can behave differently.
- A fold into an empty array can use a private builder when every branch returns the accumulator or appends one element. Capturing the accumulator in a callback keeps the original fold.
- The compiler can specialize imported, parameterized dictionaries and convert tail calls in the resulting state actions into loops. Specialization is bounded by the optimizer's code growth and work limits.
- The primitive array equality path recognizes the stock `prelude` 6.0.3 implementation by its PureScript and foreign source contents. Custom equality functions still run for each compared element.
- Canonical release builds recognize the `parsing` 11.0.0 implementations of `Parsing` and `Parsing.String` by source contents. The fast paths for `string` and `takeN` use the original parser for failures. A bounded number of binds can run between trampoline steps. A custom runner keeps its own continuation behavior.

---

## Workspace Architecture

All compiler source code lives directly in `pkg/*/src/*.blood` (plain stock Blood `0.0.26+`, no translation step):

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
# Run workspace typecheck/lint, 318 Blood unit tests, release build, and all 6 JS integration/oracle suites
./scripts/test_all.sh

# First-time setup (fetches pinned purs-backend-es 1.4.3 & 360-module corpus into gitignored tests/oracles/.vendor/)
./scripts/test_all.sh --setup

# Include AddressSanitizer, UndefinedBehaviorSanitizer, and ThreadSanitizer runs
./scripts/test_all.sh --setup --sanitizers
```

### Individual & Extended Suites

- **Typecheck & lint**: `./scripts/check.sh`
- **Blood unit & sanitizer suites**: `./scripts/test.sh` (or `BLOOD_NO_VERDICT_CACHE=1 blood test --asan|--ubsan|--tsan`)
- **Differential oracle harness** (`graph`, `diagnostics`, `runtime` on Node & Bun, `purs-backend-es` CoreFn interop): `node tests/oracles/run_oracle.mjs --candidate ./bpurs --with-corpus-graph`
- **Frontend & Canonical JS ABI parity**: `node tests/oracles/check_frontend.mjs --compiler ./bpurs --corpus`
- **Phase 3A/3B/3C adversarial type-system, solver, `Coercible`, deriving & lint**: `node tests/oracles/check_phase3.mjs --compiler ./bpurs`
- **Incremental-vs-clean equivalence, cross-module Stage-B opt, fault injection & fuzzer**: `node tests/incremental/run_incremental.mjs --compiler ./bpurs` (and `bun tests/incremental/run_incremental.mjs --compiler ./bpurs`)
- **Phase 7 independent tooling** (`bundle`, `daemon`, `ide`, `docs`, `hierarchy`, `repl`): `node tests/phase7/run_phase7.mjs --compiler ./bpurs`
- **Hardening and Spago imports** — `node tests/compat/check_hardening.mjs --compiler ./bpurs --spago-self` after `./tests/ecosystem/setup.sh`. Omit `--spago-self` to run the standard hardening checks.
- **Official PureScript `v0.15.17` 825-test suite**: `node tests/upstream/run_upstream.mjs --suite all --mode dev --jobs 8 --compiler ./bpurs`
- **Diagnostic parity** — Save matching suite runs with `--json stock.json` and `--json actual.json`, then run `node tests/upstream/compare_diagnostics.mjs stock.json actual.json [baseline.json]`. This compares codes, multiplicities, file names and source ranges, including warnings on rejected programs. An optional baseline permits existing differences and fails on new ones.
- **Spago `1.0.6` 4-suite ecosystem harness (2,240 modules)**: `node tests/ecosystem/run_ecosystem.mjs --bpurs ./bpurs`
- **147-snapshot `purs-backend-es` parity & 362-module real-app and optimizer benchmarks**: `node tests/bench/backend_es_parity.mjs --bpurs ./bpurs`
- **Compare optimized loops across builds** — Compile [OptimizerLoops.purs](tests/bench/OptimizerLoops.purs) with its dependencies into a fresh directory for each build. Run `node tests/bench/snapshot_micro.mjs --loops output-before output-after` and repeat with `bun`. The harness checks results across builds and reports median nanoseconds per call.
- **Compile benchmarks**: `./tests/bench/run_bench.sh --compiler ./bpurs --label bpurs --out /tmp/bpurs-bench.json`. See [the methodology](tests/bench/RESULTS.md) for the daemon requests, native release modes and PGO pairs.

---

## Scope & Documentation

- **Scope** — `bpurs` targets PureScript `0.15.17` ESM projects. Legacy CommonJS FFI from PureScript 0.14 and earlier is unsupported. The [optimizer report](tests/bench/BACKEND_ES_PARITY.md) covers runtime performance and bundle size for the measured workloads.
- **Reports & Benchmarks**:
  - [`tests/upstream/REPORT.md`](tests/upstream/REPORT.md) — Official PureScript `v0.15.17` 825-test parity report
  - [`tests/ecosystem/REPORT.md`](tests/ecosystem/REPORT.md) — 4-suite Spago `1.0.6` ecosystem & self-hosting report
  - [`tests/bench/RESULTS.md`](tests/bench/RESULTS.md) — 4-way compile-time, CPU, RSS & daemon benchmark report
  - [`tests/bench/BACKEND_ES_PARITY.md`](tests/bench/BACKEND_ES_PARITY.md) — 147-snapshot `purs-backend-es` parity & 362-module real-app and optimizer benchmarks
- **Architecture & Roadmap**: see [`PLAN.md`](PLAN.md) for the complete architecture, invariants, and phase exit gates.
- **Contributor & Bug-Reporting Guidelines**: see [`AGENTS.md`](AGENTS.md) for Blood `0.0.26+` workflow rules and how to report Blood compiler/stdlib issues.
