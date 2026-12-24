# `bpurs` Real-World Spago `1.0.6` Ecosystem Evaluation Report (`51f2726`)

Evaluated on **Apple M4 Pro (14 logical cores, macOS arm64)** on `main` commit **`51f2726`** against stock **PureScript `0.15.17`** (`/opt/homebrew/bin/purs`, `141.83 MiB`) and **Spago `1.0.6`** across **4 real-world PureScript `0.15.17` ecosystem projects totaling 2,240 modules (266,667 LOC)**:

- **Compiler binary tested**: `/tmp/bpurs-final-51f2726` (`blood build bpurs_cli --opt 3`, `5.60 MiB` / `5,869,264` bytes unstripped — **25.3× smaller** than stock `purs 0.15.17` at `141.83 MiB` / `148,715,584` bytes).
- **Runtimes**: Node `v26.15.1` (V8) & Bun `1.4.5` (JavaScriptCore). Harness verified executable under **both** `node` and `bun`.
- **Pinned inputs**: PureScript package-set `87.8.0` (locked `spago.lock` digests in [`manifest.json`](manifest.json)) and pinned `purescript/spago` tag `1.0.6` (`641bf5f8007bdf3c7805c2d9eb46557fd7ec8fcc`, full 6-package workspace).
- **Raw measurements**: [`results.json`](results.json).

---

## 1. Executive Summary Matrix — **16 / 16 Modes PASS (100.0%)**

All direct compiler timings measure clean builds with Spago's full 4-target codegen (`--codegen corefn,docs,js,sourcemaps --json-errors`). `bpurs-spago` invokes real `PATH="<bpurs-shim>:$PATH" spago build` (plus `spago test` on `core-tests`).

| Target | Modules | LOC | `stock-purs` (Wall / RSS) | `bpurs --dev` (Wall / RSS) | `bpurs --release --verify-ir` | `bpurs --tier2 --verify-ir` | `bpurs` via `spago build` | Clean Speedup (`dev` / `rel` / `t2` / `spago`) | RSS Ratio (`dev` / `rel` / `t2`) | Node & Bun Runtime Parity |
|---|---:|---:|---|---|---|---|---|---|---|---|
| **`codec-suite`** | 265 | 30,106 | PASS (`3,320.15 ms` / `336.81 MiB`) | **PASS** (`285.02 ms` / `40.94 MiB`) | **PASS** (`291.08 ms` / `50.25 MiB`) | **PASS** (`298.21 ms` / `51.19 MiB`) | **PASS** (`479.90 ms` vs `2,793.35 ms`) | **11.65× / 11.41× / 11.13× / 5.82×** | **8.23× / 6.70× / 6.58×** | **PASS (8/8)** |
| **`core-tests`** (`spago test`) | 355 | 45,776 | PASS (`6,159.75 ms` / `711.91 MiB`) | **PASS** (`443.87 ms` / `62.08 MiB`) | **PASS** (`453.91 ms` / `89.08 MiB`) | **PASS** (`459.85 ms` / `83.13 MiB`) | **PASS** (`579.32 ms` vs `5,734.21 ms`) | **13.88× / 13.57× / 13.40× / 9.90×** | **11.47× / 7.99× / 8.56×** | **PASS (8/8 + 126/126 `spago test`)** |
| **`halogen-suite`** | 590 | 55,238 | PASS (`3,591.42 ms` / `487.03 MiB`) | **PASS** (`681.89 ms` / `62.44 MiB`) | **PASS** (`744.70 ms` / `73.63 MiB`) | **PASS** (`592.16 ms` / `72.64 MiB`) | **PASS** (`874.93 ms` vs `3,787.83 ms`) | **5.27× / 4.82× / 6.06× / 4.33×** | **7.80× / 6.62× / 6.70×** | **PASS (8/8)** |
| **`spago-self`** (full 6-pkg workspace) | 1,030 | 135,547 | PASS (`15,598.81 ms` / `1,319.59 MiB`) | **PASS** (`1,961.38 ms` / `130.52 MiB`) | **PASS** (`10,171.53 ms` / `249.72 MiB`) | **PASS** (`12,444.61 ms` / `241.34 MiB`) | **PASS** (`1,931.54 ms` vs `17,269.74 ms`) | **7.95× / 1.53× / 1.25× / 8.94×** | **10.11× / 5.28× / 5.47×** | N/A (compile-only target) |
| **TOTAL (4 suites)** | **2,240** | **266,667** | **4/4 PASS** (`28,670.13 ms` sum / `1,319.59 MiB` max) | **4/4 PASS** (`3,372.16 ms` sum / `130.52 MiB` max) | **4/4 PASS** (`11,661.22 ms` sum / `249.72 MiB` max) | **4/4 PASS** (`13,794.83 ms` sum / `241.34 MiB` max) | **4/4 PASS** (`3,865.69 ms` vs `29,585.13 ms`) | **8.50× / 2.46× / 2.08× / 7.65×** | **10.11× / 5.28× / 5.47×** (peak) | **24 / 24 (100.0%)** |

### Key Highlights
- **16 / 16 compiler modes PASS (100.0%)** with **0 errors, 0 crashes, 0 panics, and 0 IR verifier failures**: every single one of the **2,240 modules (266,667 LOC)** compiles cleanly across `--dev`, `--release --verify-ir`, `--release --tier2 --verify-ir`, and real **Spago `1.0.6` `spago build`**.
- **5.27×–13.88× faster clean builds (`--dev`)** and **4.33×–9.90× faster real `spago build`** than stock `purs 0.15.17` / `spago 1.0.6`, while using **7.80×–11.47× less peak RSS** (`130.52 MiB` vs. `1,319.59 MiB` on full 1,030-module Spago self-hosting).
- **100% Node & Bun runtime parity (24 / 24 checks)**: all 3 runnable suites (`codec-suite`, `halogen-suite`, `core-tests`) across all 4 `bpurs` build modes produce **byte-for-byte identical stdout** to stock `purs 0.15.17` on both **Node `v26.15.1`** and **Bun `1.4.5`**.
- **Real `spago test` parity (`core-tests`)**: **126 / 126 assertions PASS** across 8 core libraries (`prelude`, `arrays`, `strings`, `lists`, `ordered-collections`, `parsing`, `argonaut`, `aff`) with byte-for-byte stdout parity (`444.76 ms` via `bpurs` vs. `557.19 ms` via stock `purs`).
- **Full `--strict` verification (4 / 4 suites, including `spago-self` 1,030 / 1,030)**: all 2,240 modules compile cleanly with `--strict` enabled (`0 errors`).

---

## 2. `--strict` Mode Verification Across All 4 Suites

Verified live on `51f2726` with `/tmp/bpurs-final-51f2726 compile --strict --dev --codegen corefn,docs,js,sourcemaps --json-errors`:

| Target | Modules | Status | Wall Time | Peak RSS | Errors | Warnings |
|---|---:|---|---:|---:|---:|---:|
| **`codec-suite`** | 265 | **PASS (265 / 265)** | `211.47 ms` | `38.86 MiB` | `0` | `14` |
| **`core-tests`** | 355 | **PASS (355 / 355)** | `294.18 ms` | `64.84 MiB` | `0` | `12` |
| **`halogen-suite`** | 590 | **PASS (590 / 590)** | `496.89 ms` | `58.89 MiB` | `0` | `15` |
| **`spago-self`** | 1,030 | **PASS (1,030 / 1,030)** | `1,437.70 ms` | `130.81 MiB` | `0` | `60` |

*(Note: on `spago-self`, stock `purs 0.15.17` emits `35` warnings and `0` errors; `bpurs` emits `60` warnings and `0` errors across the 1,030-module workspace.)*

---

## 3. Node `v26.15.1` & Bun `1.4.5` Runtime Parity Details

Every runnable target is executed from its compiled ES modules (`import { main } from ".../index.js"; main();`) on both Node and Bun and compared byte-for-byte against stock `purs 0.15.17` stdout:

| Target | Mode | Node `v26.15.1` | Bun `1.4.5` | Stdout Parity vs. Stock `purs` |
|---|---|---:|---:|---|
| **`codec-suite`** | `stock-purs` | `70.00 ms` (PASS) | `62.82 ms` (PASS) | Baseline (Node == Bun) |
| | `bpurs-dev` | `79.19 ms` (PASS) | `70.62 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-release` | `82.74 ms` (PASS) | `74.19 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-tier2` | `82.50 ms` (PASS) | `72.03 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-spago` | `78.36 ms` (PASS) | `66.04 ms` (PASS) | **100% Byte-for-Byte Match** |
| **`core-tests`** | `stock-purs` | `103.49 ms` (PASS) | `87.24 ms` (PASS) | Baseline (`126/126`, Node == Bun) |
| | `bpurs-dev` | `120.36 ms` (PASS) | `97.14 ms` (PASS) | **100% Byte-for-Byte Match (`126/126`)** |
| | `bpurs-release` | `138.10 ms` (PASS) | `126.30 ms` (PASS) | **100% Byte-for-Byte Match (`126/126`)** |
| | `bpurs-tier2` | `140.96 ms` (PASS) | `127.97 ms` (PASS) | **100% Byte-for-Byte Match (`126/126`)** |
| | `bpurs-spago` | `125.41 ms` (PASS) | `104.87 ms` (PASS) | **100% Byte-for-Byte Match (`126/126`)** |
| | `spago test` | `444.76 ms` (`bpurs`) vs. `557.19 ms` (`stock`) | — | **100% Byte-for-Byte Match (`126/126`)** |
| **`halogen-suite`** | `stock-purs` | `92.71 ms` (PASS) | `78.88 ms` (PASS) | Baseline (Node == Bun) |
| | `bpurs-dev` | `145.22 ms` (PASS) | `93.08 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-release` | `153.22 ms` (PASS) | `102.06 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-tier2` | `157.24 ms` (PASS) | `102.74 ms` (PASS) | **100% Byte-for-Byte Match** |
| | `bpurs-spago` | `138.35 ms` (PASS) | `91.77 ms` (PASS) | **100% Byte-for-Byte Match** |

---

## 4. Resolution Summary (Previous Triage Bugs Closed)

All 10 root-cause bugs identified in the initial ecosystem evaluation are fixed on `51f2726`:
- **Runtime / Elaboration (`BUG-RT-1`, `BUG-RT-2`)**: Fixed off-by-one instance constraint dictionary parameter numbering (`Data.Eq.eqRowCons`) and unbound local `where` dictionary references (`Halogen` `renderItem`), unlocking **24/24** Node & Bun parity and **126/126** `spago test` assertions.
- **Parser / CST Layout (`BUG-PARSE-1..3`)**: Fixed `else\ninstance` layout separator, leading operators inside `do` blocks (`<|>`), and nested `let ... in ...` inside record literals in `do`-block `let` statements (`2,240 / 2,240` modules parse cleanly).
- **Resolver / Kind Scope (`BUG-RES-1`)**: Fixed forward references to module-local `data` types used as kinds in `foreign import data` (`Data.ArrayBuffer.Types`).
- **Typechecker & Constraint Solver (`BUG-TC-1..4`)**: Fixed rank-2 `~>` subsumption (`Halogen.VDom.Thunk`, `Control.Monad.Morph`), polymorphic `Prim.Row.{Cons,Lacks,Union}` solving with VTAs, solver depth budget on large homogeneous records (`Node.Library.HumanSignals`), and the remaining 4 localized unification/kind-scoping sites (`Halogen.VDom.Driver`, `Test.Spec`, `Spago.Path`, `PureScript.CST.*`).

---

## 5. Reproducing Locally

```bash
# 1. Build optimized bpurs into /tmp (do NOT commit binaries)
blood build bpurs_cli --opt 3 -o /tmp/bpurs-final-51f2726

# 2. Fetch pinned package-set 87.8.0 deps & clone pinned purescript/spago 1.0.6
./tests/ecosystem/setup.sh

# 3. Run full 4-target ecosystem benchmark & Node/Bun parity harness (works on both Node and Bun)
node tests/ecosystem/run_ecosystem.mjs --bpurs /tmp/bpurs-final-51f2726 --out tests/ecosystem/results.json
# or:
bun  tests/ecosystem/run_ecosystem.mjs --bpurs /tmp/bpurs-final-51f2726 --out tests/ecosystem/results.json
```
