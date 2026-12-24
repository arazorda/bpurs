# Spago 1.0.6 ecosystem results for `1cdcd2d`

All **16/16 builds**, **24/24 runtime comparisons**, **126/126 core assertions** and **4/4 strict builds** passed. Node imported **1,030/1,030** modules from Spago itself in each of three configurations.

On `spago-self`, release fell from 10,171.53 ms at `51f2726` to **1,120.53 ms** (9.08× faster). Tier 2 fell from 12,444.61 ms to **1,144.66 ms** (10.87× faster). These are separate four-target runs on the same host.

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `1cdcd2d` is 5.77 MiB (6,049,360 B). The [manifest](manifest.json) pins package set `87.8.0` and the six-package Spago workspace at `641bf5f8007bdf3c7805c2d9eb46557fd7ec8fcc`. The [raw results](results.json) cover the main harness. Strict builds and Node imports were measured separately.

The suites ran sequentially on a shared host. Of three full runs, the one reported here had the least observed competing build activity. One CPU sample showed an unrelated Cargo job.

## Clean builds

Direct compiler columns show **wall ms / peak RSS MiB** for `--codegen corefn,docs,js,sourcemaps --json-errors`. Release and tier 2 include `--verify-ir`. The Spago column compares two clean `spago build` invocations with the respective compiler on `PATH`. Totals sum times and take the maximum RSS. Module and line counts include dependencies in each workspace.

| Project | Modules / LOC | Stock | Dev | Release | Tier 2 | Spago stock / bpurs (ms) | Dev speedup | Spago speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 / 30,106 | 2,411.69 / 338.72 | 269.14 / 41.20 | 266.12 / 54.19 | 294.88 / 55.22 | 2,880.03 / 484.63 | 8.96× | 5.94× |
| `core-tests` | 355 / 45,776 | 5,491.91 / 723.86 | 426.80 / 64.63 | 378.37 / 89.34 | 397.82 / 90.52 | 5,982.21 / 600.26 | 12.87× | 9.97× |
| `halogen-suite` | 590 / 55,238 | 3,683.68 / 468.89 | 708.00 / 61.42 | 682.96 / 75.36 | 654.39 / 77.36 | 3,989.82 / 886.38 | 5.20× | 4.50× |
| `spago-self` | 1,030 / 135,547 | 14,447.85 / 1,407.44 | 1,327.82 / 128.75 | 1,120.53 / 164.03 | 1,144.66 / 165.48 | 14,163.23 / 1,591.12 | 10.88× | 8.90× |
| **Total** | 2,240 / 266,667 | 26,035.13 / 1,407.44 | 2,731.76 / 128.75 | 2,447.98 / 164.03 | 2,491.75 / 165.48 | 27,015.29 / 3,562.39 | 9.53× | 7.58× |

### Stock divided by bpurs

| Project | Dev time | Release time | Tier 2 time | Dev RSS | Release RSS | Tier 2 RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 8.96× | 9.06× | 8.18× | 8.22× | 6.25× | 6.13× |
| `core-tests` | 12.87× | 14.51× | 13.81× | 11.20× | 8.10× | 8.00× |
| `halogen-suite` | 5.20× | 5.39× | 5.63× | 7.63× | 6.22× | 6.06× |
| `spago-self` | 10.88× | 12.89× | 12.62× | 10.93× | 8.58× | 8.51× |
| **Total** | 9.53× | 10.64× | 10.45× | 10.93× | 8.58× | 8.51× |

## Strict builds

Each project used the same sources and four targets as the direct builds, plus `--strict --dev`. Warnings remain visible. Stock `purs` emitted 35 warnings on `spago-self`.

| Project | Modules | Wall | Peak RSS | Errors | Warnings |
| --- | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 | 238.22 ms | 43.25 MiB | 0 | 14 |
| `core-tests` | 355 | 307.36 ms | 65.52 MiB | 0 | 12 |
| `halogen-suite` | 590 | 530.95 ms | 61.05 MiB | 0 | 15 |
| `spago-self` | 1,030 | 903.52 ms | 132.12 MiB | 0 | 60 |

## Node imports of Spago itself

The separate `check_hardening.mjs --spago-self` gate compiles JavaScript, then imports every emitted `index.js` in Node with Spago’s npm dependencies available. The times exclude imports. The gate checks seven named regressions, unresolved `self_dict_` references and a 1,000,000-byte limit for `PureScript.CST.Range/index.js`.

| Compiler flags | JS build | Peak RSS | CST.Range | Loaded | Skipped / failed | Regressions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `--dev` | 887.972 ms | 127.12 MiB | 108,389 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --verify-ir` | 657.729 ms | 160.66 MiB | 277,497 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --tier2 --verify-ir` | 692.251 ms | 159.48 MiB | 277,497 B | 1,030/1,030 | 0 / 0 | 7/7 |

## Runtime parity

The three runnable projects produced byte-identical stdout to stock `purs 0.15.17` in each of four configurations on both engines. The separate `spago test` run passed all 126 assertions with identical stdout in 414.69 ms using bpurs and 521.64 ms using stock purs.

| Project | Build | Node v26.15.1 | Bun 1.4.5 | Stdout |
| --- | ---: | ---: | ---: | ---: |
| `codec-suite` | `stock` | 67.83 ms | 124.48 ms | Baseline |
| `codec-suite` | `bpurs-dev` | 76.49 ms | 74.16 ms | Match |
| `codec-suite` | `bpurs-release` | 82.74 ms | 76.28 ms | Match |
| `codec-suite` | `bpurs-tier2` | 82.08 ms | 71.13 ms | Match |
| `codec-suite` | `bpurs-spago` | 77.67 ms | 66.44 ms | Match |
| `core-tests` | `stock` | 92.49 ms | 93.43 ms | Baseline |
| `core-tests` | `bpurs-dev` | 110.02 ms | 88.62 ms | Match |
| `core-tests` | `bpurs-release` | 129.34 ms | 95.30 ms | Match |
| `core-tests` | `bpurs-tier2` | 130.67 ms | 95.10 ms | Match |
| `core-tests` | `bpurs-spago` | 107.50 ms | 87.04 ms | Match |
| `halogen-suite` | `stock` | 90.27 ms | 65.57 ms | Baseline |
| `halogen-suite` | `bpurs-dev` | 138.21 ms | 100.13 ms | Match |
| `halogen-suite` | `bpurs-release` | 144.92 ms | 101.03 ms | Match |
| `halogen-suite` | `bpurs-tier2` | 154.34 ms | 95.44 ms | Match |
| `halogen-suite` | `bpurs-spago` | 139.26 ms | 85.48 ms | Match |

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
