# Official Upstream PureScript `v0.15.17` Test Suite — Live Verification Report (`51f2726`)

- **Commit Tested**: `51f2726` (`main`)
- **Upstream Corpus**: `https://github.com/purescript/purescript.git` @ tag **`v0.15.17`** (`84157b377d3ca712c27bfe181dc16c4c8a3b8000`)
- **Support Libraries**: Official `tests/support/spago.yaml` (`registry: 81.11.4`) + `tests/support/psci/` — **201 support `.purs` modules** (all 201 compile cleanly on both stock `purs 0.15.17` and `bpurs`)
- **Harness & Host**: [`tests/upstream/run_upstream.mjs`](run_upstream.mjs) on Apple M4 Pro (14 logical cores, macOS arm64), Node `v26.15.1` (Bun `1.4.5` compatible), `--jobs 8`, pre-compiled support `--output` cache reuse
- **Compiler Tested**: `bpurs` (`blood build bpurs_cli --opt 3`, `5.60 MiB` / `5,869,264` bytes — **25.3× smaller**) vs. stock `/opt/homebrew/bin/purs` (`0.15.17`, `141.83 MiB` / `148,715,584` bytes)
- **Machine-Readable Results**: [`tests/upstream/results.json`](results.json)

---

## 1. Scoreboard

| Suite | `bpurs --dev` | `bpurs --release` | `bpurs --tier2` | Stock `purs 0.15.17` CLI | Verification Criteria |
|---|---:|---:|---:|---:|---|
| **`passing`** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | 363 / 367 (98.9%)\* | Compiled + executed `Main.main()` on Node (`"Done"`, empty stderr) |
| **`failing`** | **395 / 395 (100.0%)** | — | — | **395 / 395 (100.0%)** | Exact sorted `-- @shouldFailWith` multiset + valid source spans |
| **`warning`** | **63 / 63 (100.0%)** | — | — | **63 / 63 (100.0%)** | Clean exit 0 + exact sorted `-- @shouldWarnWith` multiset + valid source spans |
| **TOTAL** | **825 / 825 (100.0%)** | **367 / 367 (100.0%)** (`passing`) | **367 / 367 (100.0%)** (`passing`) | **821 / 825 (99.5%)\*** | **0 failures, 0 crashes, 0 timeouts, 0 missing-span failures** |

> **\*Note on the 4 stock `purs 0.15.17` CLI `passing` failures**:
> `DerivingContravariant`, `DerivingFunctorFromBi`, `DerivingFunctorFromPro`, and `DerivingProfunctor` fail on stock `purs 0.15.17 compile` CLI with `CannotDeriveInvalidConstructorArg` because upstream's Haskell runner (`tests/TestUtils.hs`) calls the internal API `P.rebuildModule actions supportExterns`, injecting all 201 `supportExterns` (including unimported `Data.Bitraversable`, `Data.Profunctor`, `Data.Functor.Contravariant`) into `Main`'s environment. `bpurs` passes all **367 / 367 (100.0%)** across `--dev`, `--release`, and `--tier2` (including all 363 CLI-runnable tests plus these 4 deriving tests).

---

## 2. Wall Timings & Stability (`--jobs 8`, Fresh Cold Support Build)

| Run Configuration | Scope | Result | Support Libs (201 mods, cold) | Total Wall Time | Speedup vs. Stock `purs` |
|---|---|---:|---:|---:|---:|
| **`bpurs --dev`** | `all` (825 tests + 367 Node runs) | **825 / 825 (100.0%)** | **116 ms** (**13.5× faster**) | **14.00 s** (`13,998 ms`) | **2.75× faster** end-to-end |
| **`bpurs --release`** | `passing` (367 tests + 367 Node runs) | **367 / 367 (100.0%)** | **99 ms** (**15.8× faster**) | **8.02 s** (`8,017 ms`) | — |
| **`bpurs --tier2`** | `passing` (367 tests + 367 Node runs) | **367 / 367 (100.0%)** | **84 ms** (**18.6× faster**) | **7.49 s** (`7,494 ms`) | — |
| **Stock `purs 0.15.17`** | `all` (825 tests + 367 Node runs) | 821 / 825 (99.5%)\* | 1,561 ms | 38.53 s (`38,528 ms`) | 1.00× (baseline) |

### Category Breakdown (`bpurs --dev` on `51f2726`)
- **`passing` (367 / 367)**: `367 PASS`, `0 COMPILE_ERROR`, `0 RUNTIME_ERROR`, `0 RUNTIME_BAD_OUTPUT`, `0 CRASH`, `0 TIMEOUT`.
- **`failing` (395 / 395)**: `395 PASS`, `0 WRONG_ERROR_CODE`, `0 FALSE_PASS`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.
- **`warning` (63 / 63)**: `63 PASS`, `0 WRONG_WARNING_CODE`, `0 COMPILE_ERROR`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.
- **`--dev` vs. `--release` vs. `--tier2` (`passing`)**: **0 regressions and 0 deltas** — all three optimization tiers pass **367 / 367 (100.0%)**, including TCO (`2288`, `TCO`, `TCOCase`, `TCOMutRec`), lazy recursion (`Stream`), generics (`GenericsRep`), and row-polymorphic instances (`RowPolyInstanceContext`).

---

## 3. Progression From Initial Baseline to 100%

| Milestone | `passing` (`--dev`) | `passing` (`--release` / `--tier2`) | `failing` | `warning` | Total (`--dev`) |
|---|---:|---:|---:|---:|---:|
| Initial triage baseline | 296 / 367 (80.7%) | 300 / 367 (81.7%) | 191 / 395 (48.4%) | 31 / 63 (49.2%) | 518 / 825 (62.8%) |
| **Current `main` (`51f2726`)** | **367 / 367 (100.0%)** | **367 / 367 (100.0%)** | **395 / 395 (100.0%)** | **63 / 63 (100.0%)** | **825 / 825 (100.0%)** |

All **307** failures from the initial baseline across every compiler phase have been resolved (`bpurs_typecheck`: 172 → 0, `bpurs_resolve`: 80 → 0, `bpurs_syntax`: 31 → 0, `bpurs_elab`: 14 → 0, `bpurs_js`: 6 → 0, `bpurs_driver`: 4 → 0, plus the `bpurs_opt` `Stream` lambda-hoisting regression).

---

## 4. Reproducing This Report

```bash
# 1. Fetch PureScript v0.15.17 & official 201 support libraries (idempotent)
bash tests/upstream/setup.sh

# 2. Build optimized bpurs binary
blood build bpurs_cli --opt 3 -o /tmp/bpurs-final-51f2726

# 3. Run full official suite against bpurs (Node or Bun)
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-final-51f2726 --suite all --mode dev --jobs 8 --json tests/upstream/results.json

# 4. Verify --release and --tier2 passing suites (367/367 each)
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-final-51f2726 --suite passing --mode release --jobs 8 --json /tmp/final-up-rel.json
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-final-51f2726 --suite passing --mode tier2 --jobs 8 --json /tmp/final-up-t2.json

# 5. Run stock purs 0.15.17 baseline
node tests/upstream/run_upstream.mjs --compiler /opt/homebrew/bin/purs --suite all --jobs 8
```
