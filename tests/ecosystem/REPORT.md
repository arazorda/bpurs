# Spago 1.0.6 ecosystem results for `eb19249`

All **16/16 builds**, **24/24 runtime comparisons**, **126/126 core assertions** and **4/4 strict builds** passed. Node imported **1,030/1,030** modules from Spago itself in each of three configurations.

On `spago-self`, four-target builds took **405.32 ms** in dev, **424.87 ms** in release and **485.27 ms** in tier 2. The full `spago build` took **806.35 ms** with bpurs and **15,856.50 ms** with stock purs.

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `eb19249` is 6.40 MiB (6,708,752 B). Built with Blood `0.0.22` (`609f4152`) and blood-ml `0.0.11` (`08c74f5c`).

The [manifest](manifest.json) pins package set `87.8.0` and the six-package Spago workspace at `641bf5f8007bdf3c7805c2d9eb46557fd7ec8fcc`. The [raw results](results.json) include separate strict builds. The table uses the last complete run after two earlier runs overlapped unrelated compiler jobs. Node imports were measured with the hardening suite. The suites ran sequentially on a shared host. We checked load before each group, but unrelated jobs resumed during testing. Treat small timing differences with caution.

## Clean builds

Direct compiler columns show **wall ms / peak RSS MiB** for `--codegen corefn,docs,js,sourcemaps --json-errors`. Release and tier 2 include `--verify-ir`. The Spago column compares two clean `spago build` invocations with the respective compiler on `PATH`. Totals sum times and take the maximum RSS. Module and line counts include dependencies in each workspace.

| Project | Modules / LOC | Stock | Dev | Release | Tier 2 | Spago stock / bpurs (ms) | Dev speedup | Spago speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 / 30,106 | 2,606.11 / 330.61 | 91.92 / 44.34 | 101.12 / 54.70 | 107.77 / 56.83 | 3,175.90 / 305.13 | 28.35× | 10.41× |
| `core-tests` | 355 / 45,776 | 5,839.86 / 696.70 | 145.45 / 71.23 | 169.03 / 87.20 | 177.31 / 86.19 | 6,229.77 / 343.37 | 40.15× | 18.14× |
| `halogen-suite` | 590 / 55,238 | 4,000.90 / 459.77 | 206.38 / 65.53 | 230.66 / 83.72 | 234.76 / 82.31 | 4,370.29 / 425.35 | 19.39× | 10.27× |
| `spago-self` | 1,030 / 135,547 | 15,502.55 / 1,320.42 | 405.32 / 145.53 | 424.87 / 175.70 | 485.27 / 165.59 | 15,856.50 / 806.35 | 38.25× | 19.66× |
| **Total** | 2,240 / 266,667 | 27,949.42 / 1,320.42 | 849.07 / 145.53 | 925.68 / 175.70 | 1,005.11 / 165.59 | 29,632.46 / 1,880.20 | 32.92× | 15.76× |

### Stock divided by bpurs

| Project | Dev time | Release time | Tier 2 time | Dev RSS | Release RSS | Tier 2 RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 28.35× | 25.77× | 24.18× | 7.46× | 6.04× | 5.82× |
| `core-tests` | 40.15× | 34.55× | 32.94× | 9.78× | 7.99× | 8.08× |
| `halogen-suite` | 19.39× | 17.35× | 17.04× | 7.02× | 5.49× | 5.59× |
| `spago-self` | 38.25× | 36.49× | 31.95× | 9.07× | 7.52× | 7.97× |
| **Total** | 32.92× | 30.19× | 27.81× | 9.07× | 7.52× | 7.97× |

## Strict builds

Each project used the same sources and four targets as the direct builds, plus `--strict --dev`. Warnings remain visible.

| Project | Modules | Wall | Peak RSS | Errors | Warnings |
| --- | ---: | ---: | ---: | ---: | ---: |
| `codec-suite` | 265 | 78.05 ms | 44.67 MiB | 0 | 14 |
| `core-tests` | 355 | 127.92 ms | 66.97 MiB | 0 | 12 |
| `halogen-suite` | 590 | 176.76 ms | 62.69 MiB | 0 | 15 |
| `spago-self` | 1,030 | 326.45 ms | 139.73 MiB | 0 | 60 |

## Node imports of Spago itself

The separate `check_hardening.mjs --spago-self` gate compiles JavaScript, then imports every emitted `index.js` in Node with Spago’s npm dependencies available. The times exclude imports. The gate checks seven named regressions, unresolved `self_dict_` references and a 1,000,000-byte limit for `PureScript.CST.Range/index.js`.

| Compiler flags | JS build | Peak RSS | CST.Range | Loaded | Skipped / failed | Regressions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `--dev` | 306.265 ms | 109.34 MiB | 106,656 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --verify-ir` | 369.658 ms | 160.89 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |
| `--release --tier2 --verify-ir` | 409.841 ms | 160.81 MiB | 98,324 B | 1,030/1,030 | 0 / 0 | 7/7 |

## Runtime parity

The three runnable projects matched stock stdout in four bpurs configurations on Node and Bun. Both compilers passed all 126 assertions with identical stdout in `spago test`. The run took 383.23 ms with bpurs and 566.69 ms with stock purs.

| Project | Build | Node v26.15.1 | Bun 1.4.5 | Stdout |
| --- | ---: | ---: | ---: | ---: |
| `codec-suite` | `stock` | 74.32 ms | 159.77 ms | Baseline |
| `codec-suite` | `bpurs-dev` | 85.08 ms | 76.90 ms | Match |
| `codec-suite` | `bpurs-release` | 66.61 ms | 64.54 ms | Match |
| `codec-suite` | `bpurs-tier2` | 67.99 ms | 61.72 ms | Match |
| `codec-suite` | `bpurs-spago` | 85.64 ms | 73.70 ms | Match |
| `core-tests` | `stock` | 95.94 ms | 91.58 ms | Baseline |
| `core-tests` | `bpurs-dev` | 118.78 ms | 96.37 ms | Match |
| `core-tests` | `bpurs-release` | 96.54 ms | 77.44 ms | Match |
| `core-tests` | `bpurs-tier2` | 95.94 ms | 79.06 ms | Match |
| `core-tests` | `bpurs-spago` | 119.14 ms | 95.41 ms | Match |
| `halogen-suite` | `stock` | 97.84 ms | 68.61 ms | Baseline |
| `halogen-suite` | `bpurs-dev` | 141.91 ms | 94.14 ms | Match |
| `halogen-suite` | `bpurs-release` | 81.87 ms | 55.91 ms | Match |
| `halogen-suite` | `bpurs-tier2` | 80.45 ms | 56.98 ms | Match |
| `halogen-suite` | `bpurs-spago` | 138.30 ms | 89.68 ms | Match |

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
