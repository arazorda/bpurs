# Official Upstream PureScript `v0.15.17` Test Suite — Live Verification Report (`eb19249`)

- **Commit Tested**: `eb19249`
- **Upstream Corpus**: `https://github.com/purescript/purescript.git` @ tag **`v0.15.17`** (`84157b377d3ca712c27bfe181dc16c4c8a3b8000`)
- **Support Libraries**: Official `tests/support/spago.yaml` (`registry: 81.11.4`) + `tests/support/psci/` — **201 support `.purs` modules** (all 201 compile cleanly on both stock `purs 0.15.17` and `bpurs`)
- Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `eb19249` is 6.40 MiB (6,708,752 B). Built with Blood `0.0.22` (`609f4152`) and blood-ml `0.0.11` (`08c74f5c`). The suites ran sequentially on a shared host. We checked load before each group, but unrelated jobs resumed during testing. Treat small timing differences with caution.

- [Harness](run_upstream.mjs) with eight workers. Each measured invocation built all 201 support modules once and reused the output across cases.
- [Results](results.json) include per-test dev timings and diagnostics plus summaries for the two optimized runs.

---

## 1. Scoreboard

| Suite | `bpurs --dev` | `bpurs --release` | `bpurs --tier2` | Stock `purs 0.15.17` CLI | Verification Criteria |
|---|---:|---:|---:|---:|---|
| **`passing`** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | 363 / 367 (98.9%)\* | Compiled + executed `Main.main()` on Node (`"Done"`, empty stderr) |
| **`failing`** | **395 / 395 (100.0%)** | — | — | **395 / 395 (100.0%)** | Exact sorted `-- @shouldFailWith` multiset + valid source spans |
| **`warning`** | **63 / 63 (100.0%)** | — | — | **63 / 63 (100.0%)** | Clean exit 0 + exact sorted `-- @shouldWarnWith` multiset + valid source spans |
| **TOTAL** | **825 / 825 (100.0%)** | **367 / 367 (100.0%)** (`passing`) | **367 / 367 (100.0%)** (`passing`) | **821 / 825 (99.5%)\*** | **bpurs had 0 failures, 0 crashes, 0 timeouts, 0 missing-span failures** |

> **\*Note on the 4 stock `purs 0.15.17` CLI `passing` failures**:
> `DerivingContravariant`, `DerivingFunctorFromBi`, `DerivingFunctorFromPro`, and `DerivingProfunctor` fail on stock `purs 0.15.17 compile` CLI with `CannotDeriveInvalidConstructorArg` because upstream's Haskell runner (`tests/TestUtils.hs`) calls the internal API `P.rebuildModule actions supportExterns`, injecting all 201 `supportExterns` (including unimported `Data.Bitraversable`, `Data.Profunctor`, `Data.Functor.Contravariant`) into `Main`'s environment. `bpurs` passes all **367 / 367 (100.0%)** across `--dev`, `--release`, and `--tier2` (including all 363 CLI-runnable tests plus these 4 deriving tests).

---

## 2. Cold support build and full run times

| Compiler | Scope | Passed | Cold support | Total wall | Stock / total |
| --- | ---: | ---: | ---: | ---: | ---: |
| `bpurs --dev` | `all` | 825/825 | 41 ms | 9,327 ms | 3.10× |
| `bpurs --release` | `passing` | 367/367 | 41 ms | 4,904 ms | — |
| `bpurs --release --tier2` | `passing` | 367/367 | 70 ms | 5,614 ms | — |
| `purs 0.15.17` | `all` | 821/825 | 1,502 ms | 28,895 ms | 1.00× |

The total includes support compilation. The stock row was measured earlier on the same host, so the speedup is approximate. Only the two full-suite runs have comparable totals. Each passing test must compile and run on Node.

### Category Breakdown (`bpurs --dev` on `eb19249`)
- **`passing` (367 / 367)**: `367 PASS`, `0 COMPILE_ERROR`, `0 RUNTIME_ERROR`, `0 RUNTIME_BAD_OUTPUT`, `0 CRASH`, `0 TIMEOUT`.
- **`failing` (395 / 395)**: `395 PASS`, `0 WRONG_ERROR_CODE`, `0 FALSE_PASS`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.
- **`warning` (63 / 63)**: `63 PASS`, `0 WRONG_WARNING_CODE`, `0 COMPILE_ERROR`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.
- **`--dev` vs. `--release` vs. `--tier2` (`passing`)**: **0 regressions and 0 deltas** — all three optimization tiers pass **367 / 367 (100.0%)**, including TCO (`2288`, `TCO`, `TCOCase`, `TCOMutRec`), lazy recursion (`Stream`), generics (`GenericsRep`), and row-polymorphic instances (`RowPolyInstanceContext`).

---

## 3. Progression From Initial Baseline to 100%

| Milestone | `passing` (`--dev`) | `passing` (`--release` / `--tier2`) | `failing` | `warning` | Total (`--dev`) |
|---|---:|---:|---:|---:|---:|
| Initial triage baseline | 296 / 367 (80.7%) | 300 / 367 (81.7%) | 191 / 395 (48.4%) | 31 / 63 (49.2%) | 518 / 825 (62.8%) |
| **Verified build (`eb19249`)** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | **395 / 395 (100.0%)** | **63 / 63 (100.0%)** | **825 / 825 (100.0%)** |

All **307** failures from the initial baseline across every compiler phase have been resolved (`bpurs_typecheck`: 172 → 0, `bpurs_resolve`: 80 → 0, `bpurs_syntax`: 31 → 0, `bpurs_elab`: 14 → 0, `bpurs_js`: 6 → 0, `bpurs_driver`: 4 → 0, plus the `bpurs_opt` `Stream` lambda-hoisting regression).

---

## 4. Reproducing This Report

Use a fresh checkout for cold support timings. The runner reuses a matching support cache on subsequent runs.

```bash
# 1. Fetch PureScript v0.15.17 & official 201 support libraries (idempotent)
bash tests/upstream/setup.sh

# 2. Build optimized bpurs binary
./scripts/build_release.sh --opt 3 -o /tmp/bpurs-opt3

# 3. Run full official suite against bpurs (Node or Bun)
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-opt3 --suite all --mode dev --jobs 8 --json tests/upstream/results.json

# 4. Verify --release and --tier2 passing suites (367/367 each)
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-opt3 --suite passing --mode release --jobs 8 --json /tmp/final-up-rel.json
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-opt3 --suite passing --mode tier2 --jobs 8 --json /tmp/final-up-t2.json

# 5. Run stock purs 0.15.17 baseline
node tests/upstream/run_upstream.mjs --compiler /opt/homebrew/bin/purs --suite all --jobs 8
```
