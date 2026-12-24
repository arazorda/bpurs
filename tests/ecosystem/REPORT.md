# Spago 1.0.6 ecosystem results for `9c14e11`

All **16/16 builds**, **24/24 runtime comparisons**, **126/126 core assertions** and **4/4 strict builds** passed. Node imported **1,030/1,030** modules from Spago itself in each of three configurations.

On `spago-self`, dev takes **364.42 ms** (1,327.82 ms at `1cdcd2d`, 3.64× faster), release **426.88 ms** (1,120.53 ms, 2.62×) and tier 2 **456.90 ms** (1,144.66 ms, 2.51×). These are separate four-target runs on the same host, the earlier ones built with Blood 0.0.20.

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `9c14e11` is 6.21 MiB (6,511,136 B). The [manifest](manifest.json) pins package set `87.8.0` and the six-package Spago workspace at `641bf5f8007bdf3c7805c2d9eb46557fd7ec8fcc`. The [raw results](results.json) cover the main harness. Strict builds and Node imports were measured separately.

The suites ran sequentially on a shared host. An unrelated Python job was using one core.

## Clean builds

Direct compiler columns show **wall ms / peak RSS MiB** for `--codegen corefn,docs,js,sourcemaps --json-errors`. Release and tier 2 include `--verify-ir`. The Spago column compares two clean `spago build` invocations with the respective compiler on `PATH`. Totals sum times and take the maximum RSS. Module and line counts include dependencies in each workspace.

| Project | Modules / LOC | Stock | Dev | Release | Tier 2 | Spago stock / bpurs (ms) | Dev speedup | Spago speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 / 30,106 | 2,576.86 / 328.66 | 80.50 / 45.69 | 87.70 / 56.52 | 93.62 / 59.55 | 2,854.91 / 284.30 | 32.01× | 10.04× |
| `core-tests` | 355 / 45,776 | 5,867.42 / 681.77 | 130.24 / 67.48 | 163.91 / 93.75 | 163.06 / 90.42 | 6,183.85 / 328.58 | 45.05× | 18.82× |
| `halogen-suite` | 590 / 55,238 | 4,041.71 / 449.89 | 188.53 / 64.69 | 193.99 / 84.19 | 207.54 / 85.63 | 4,334.23 / 392.50 | 21.44× | 11.04× |
| `spago-self` | 1,030 / 135,547 | 14,897.85 / 1,437.34 | 364.42 / 146.41 | 426.88 / 179.95 | 456.90 / 176.66 | 15,727.39 / 648.04 | 40.88× | 24.27× |
| **Total** | 2,240 / 266,667 | 27,383.84 / 1,437.34 | 763.69 / 146.41 | 872.48 / 179.95 | 921.12 / 176.66 | 29,100.38 / 1,653.42 | 35.86× | 17.60× |

### Stock divided by bpurs

| Project | Dev time | Release time | Tier 2 time | Dev RSS | Release RSS | Tier 2 RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 32.01× | 29.38× | 27.52× | 7.19× | 5.81× | 5.52× |
| `core-tests` | 45.05× | 35.80× | 35.98× | 10.10× | 7.27× | 7.54× |
| `halogen-suite` | 21.44× | 20.83× | 19.47× | 6.95× | 5.34× | 5.25× |
| `spago-self` | 40.88× | 34.90× | 32.61× | 9.82× | 7.99× | 8.14× |
| **Total** | 35.86× | 31.39× | 29.73× | 9.82× | 7.99× | 8.14× |

## Strict builds

Each project used the same sources and four targets as the direct builds, plus `--strict --dev`. Warnings remain visible. Stock `purs` emitted 35 warnings on `spago-self`.

| Project | Modules | Wall | Peak RSS | Errors | Warnings |
| --- | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 | 73.28 ms | 46.08 MiB | 0 | 14 |
| `core-tests` | 355 | 112.83 ms | 70.62 MiB | 0 | 12 |
| `halogen-suite` | 590 | 165.78 ms | 66.64 MiB | 0 | 15 |
| `spago-self` | 1,030 | 318.30 ms | 147.45 MiB | 0 | 60 |

## Node imports of Spago itself

The separate `check_hardening.mjs --spago-self` gate compiles JavaScript, then imports every emitted `index.js` in Node with Spago’s npm dependencies available. The times exclude imports. The gate checks seven named regressions, unresolved `self_dict_` references and a 1,000,000-byte limit for `PureScript.CST.Range/index.js`.

| Compiler flags | JS build | Peak RSS | CST.Range | Loaded | Skipped / failed | Regressions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `--dev` | 274.490 ms | 120.11 MiB | 108,389 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --verify-ir` | 344.244 ms | 166.20 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --tier2 --verify-ir` | 374.108 ms | 165.89 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |

## Runtime parity

The three runnable projects produced byte-identical stdout to stock `purs 0.15.17` in each of four configurations on both engines. The separate `spago test` run passed all 126 assertions with identical stdout in 373.44 ms using bpurs and 547.03 ms using stock purs.

| Project | Build | Node v26.15.1 | Bun 1.4.5 | Stdout |
| --- | ---: | ---: | ---: | ---: |
| `codec-suite` | `stock` | 73.34 ms | 71.62 ms | Baseline |
| `codec-suite` | `bpurs-dev` | 83.99 ms | 77.92 ms | Match |
| `codec-suite` | `bpurs-release` | 68.95 ms | 64.69 ms | Match |
| `codec-suite` | `bpurs-tier2` | 69.84 ms | 63.89 ms | Match |
| `codec-suite` | `bpurs-spago` | 87.06 ms | 75.10 ms | Match |
| `core-tests` | `stock` | 102.39 ms | 90.53 ms | Baseline |
| `core-tests` | `bpurs-dev` | 114.71 ms | 94.50 ms | Match |
| `core-tests` | `bpurs-release` | 99.68 ms | 104.48 ms | Match |
| `core-tests` | `bpurs-tier2` | 97.16 ms | 78.25 ms | Match |
| `core-tests` | `bpurs-spago` | 116.18 ms | 92.94 ms | Match |
| `halogen-suite` | `stock` | 90.31 ms | 64.89 ms | Baseline |
| `halogen-suite` | `bpurs-dev` | 138.91 ms | 91.42 ms | Match |
| `halogen-suite` | `bpurs-release` | 78.00 ms | 57.69 ms | Match |
| `halogen-suite` | `bpurs-tier2` | 79.57 ms | 55.05 ms | Match |
| `halogen-suite` | `bpurs-spago` | 137.32 ms | 89.20 ms | Match |

## Earlier fixes

All 10 root-cause bugs identified in the initial ecosystem evaluation were already fixed at `51f2726`:
- **Runtime / Elaboration (`BUG-RT-1`, `BUG-RT-2`)**: Fixed off-by-one instance constraint dictionary parameter numbering (`Data.Eq.eqRowCons`) and unbound local `where` dictionary references (`Halogen` `renderItem`), unlocking **24/24** Node & Bun parity and **126/126** `spago test` assertions.
- **Parser / CST Layout (`BUG-PARSE-1..3`)**: Fixed `else\ninstance` layout separator, leading operators inside `do` blocks (`<|>`), and nested `let ... in ...` inside record literals in `do`-block `let` statements (`2,240 / 2,240` modules parse cleanly).
- **Resolver / Kind Scope (`BUG-RES-1`)**: Fixed forward references to module-local `data` types used as kinds in `foreign import data` (`Data.ArrayBuffer.Types`).
- **Typechecker & Constraint Solver (`BUG-TC-1..4`)**: Fixed rank-2 `~>` subsumption (`Halogen.VDom.Thunk`, `Control.Monad.Morph`), polymorphic `Prim.Row.{Cons,Lacks,Union}` solving with VTAs, solver depth budget on large homogeneous records (`Node.Library.HumanSignals`), and the remaining 4 localized unification/kind-scoping sites (`Halogen.VDom.Driver`, `Test.Spec`, `Spago.Path`, `PureScript.CST.*`).

---

## Reproduction

```bash
./scripts/build_release.sh --opt 3 -o /tmp/bpurs-opt3
./tests/ecosystem/setup.sh
node tests/ecosystem/run_ecosystem.mjs --bpurs /tmp/bpurs-opt3 --out tests/ecosystem/results.json
node tests/compat/check_hardening.mjs --compiler /tmp/bpurs-opt3 --spago-self
```

For each strict run, use the project directory and a fresh output directory. Pass each line from `spago sources` and `.spago/BuildInfo.purs` once to `bpurs compile --strict --dev --codegen corefn,docs,js,sourcemaps --json-errors`.
