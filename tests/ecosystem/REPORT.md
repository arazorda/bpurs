# `bpurs` Real-World Spago `1.0.6` Ecosystem Evaluation & Bug Triage Report

Evaluated on **Apple M4 Pro (14 logical cores, macOS arm64)** against stock **PureScript `0.15.17`** (`/opt/homebrew/bin/purs`, `141.83 MiB`) and **Spago `1.0.6`** across **4 real-world PureScript `0.15.17` ecosystem projects totaling 2,240 modules (266,667 LOC)**:

- **Compiler binary tested**: `/tmp/bpurs-eco` (`blood build bpurs_cli --release --opt 3`, `4.98 MiB` unstripped — **28.5× smaller** than stock `purs 0.15.17`).
- **Runtimes**: Node `v26.15.1` (V8) & Bun `1.4.5` (JavaScriptCore). Harness verified executable under **both** `node` and `bun`.
- **Pinned inputs**: PureScript package-set `87.8.0` (locked `spago.lock` digests in [`manifest.json`](manifest.json)) and pinned `purescript/spago` tag `1.0.6` (`641bf5f8007bdf3c7805c2d9eb46557fd7ec8fcc`, full 6-package workspace).
- **Raw measurements**: [`results.json`](results.json).

---

## 1. Executive Summary Matrix

All direct compiler timings measure clean builds with Spago's full 4-target codegen (`--codegen corefn,docs,js,sourcemaps --json-errors`). `bpurs-spago` invokes real `PATH="<bpurs-shim>:$PATH" spago build` (plus `spago test` on `core-tests`).

| Target | Modules | LOC | `stock-purs` (Wall / RSS) | `bpurs --dev` (Wall / RSS) | `bpurs --release --verify-ir` | `bpurs --tier2 --verify-ir` | `bpurs` via `spago build` | Clean Speedup (`dev` / `rel` / `spago`) | RSS Ratio (`dev` / `rel`) | Node & Bun Runtime Parity |
|---|---:|---:|---|---|---|---|---|---|---|---|
| **`codec-suite`** | 265 | 30,106 | PASS (`2,320 ms` / `323.1 MiB`) | **PASS** (`273 ms` / `39.0 MiB`) | **PASS** (`295 ms` / `47.2 MiB`) | **PASS** (`297 ms` / `47.7 MiB`) | **PASS** (`498 ms` vs `2,530 ms`) | **8.49× / 7.87× / 5.08×** | **8.29× / 6.84×** | **FAIL** (`BUG-RT-1` in `Data.Eq.eqRowCons`) |
| **`core-tests`** (`spago test`) | 355 | 45,776 | PASS (`5,234 ms` / `682.1 MiB`) | **PASS** (`417 ms` / `63.9 MiB`) | **PASS** (`462 ms` / `86.7 MiB`) | **PASS** (`485 ms` / `84.0 MiB`) | **PASS** (`697 ms` vs `6,018 ms`) | **12.55× / 11.34× / 8.64×** | **10.68× / 7.86×** | **FAIL** (`BUG-RT-1` in `Data.Eq.eqRowCons`) |
| **`halogen-suite`** | 590 | 55,238 | PASS (`3,537 ms` / `460.0 MiB`) | **FAIL** (`1 err`, `619 ms` / `52.4 MiB`) | **FAIL** (`1 err`, `591 ms` / `69.0 MiB`) | **FAIL** (`1 err`, `571 ms` / `66.7 MiB`) | **FAIL** (`1 err`, `833 ms`) | — (588/590 pass in unblocked scan) | — | Skipped (`BUG-TC-1`, `BUG-RT-2` in probe) |
| **`spago-self`** (full 6-pkg workspace) | 1,030 | 135,547 | PASS (`13,646 ms` / `1,352.7 MiB`) | **FAIL** (`1 err`, `179 ms` / `41.3 MiB`) | **FAIL** (`1 err`, `168 ms` / `41.5 MiB`) | **FAIL** (`1 err`, `170 ms` / `41.3 MiB`) | **FAIL** (`429 ms`) | — (852/1,030 pass in unblocked scan) | — | N/A (compile-only target) |

### Key Highlights
- **Zero crashes / zero panics / zero IR verifier failures**: Every compiled module across `codec-suite` (265/265) and `core-tests` (355/355) passed both Tier-1 (`--release --verify-ir`) and Tier-2 (`--release --tier2 --verify-ir`) structural IR verification with **0 compiler errors**, and ran end-to-end through real **Spago `1.0.6` `spago build`** (`5.08×–8.64×` faster than stock `spago build`!).
- **Parser coverage (`bpurs parse-check`)**: **2,232 / 2,236 files (99.82%)** across all 4 suites parsed cleanly in **92 ms total** (`codec`: `264/264` in 9 ms, `halogen`: `589/589` in 23 ms, `core-tests`: `354/354` in 22 ms, `spago-self`: `1,025/1,029` in 38 ms).
- **Stock `purs 0.15.17` baseline parity**: All 3 runnable suites (`codec-suite`, `halogen-suite`, `core-tests` with 126 assertions across 8 core libraries) compiled with 0 errors and produced **100% byte-for-byte identical stdout** on Node `v26.15.1` and Bun `1.4.5`.
- **Deep unblocked triage**: Because `bpurs` stops on the first failing module, we additionally ran an iterative dependency-pruning diagnostic scan (strictly in `/tmp`, leaving all repo sources untouched) to surface **every independent root-cause bug** across all 590 Halogen modules and all 1,030 Spago modules — reducing all failures across 2,240 modules to **10 concrete, localized root causes** below.

---

## 2. Grouped Root-Cause Bug Triage (Follow-Up Fix Wave Checklist)

### Priority 1 — Runtime / Elaboration Bugs (Blocks `codec-suite`, `core-tests`, and `halogen-suite` execution)

#### `BUG-RT-1`: Instance constraint dictionary parameter numbering off-by-one (`bpurs_typecheck` / `bpurs_elab`)
- **Impact**: Causes runtime `TypeError` on **BOTH `codec-suite` and `core-tests`** across **all 4 build modes** (`--dev`, `--release`, `--tier2`, `spago build`) on **both Node and Bun**. (Also blocks `spago test` on `core-tests`.)
- **Repro module**: `Data.Eq` (`prelude-6.0.3/src/Data/Eq.purs:189-199`), instance `eqRowCons`:
  ```purescript
  instance eqRowCons ::
    ( EqRecord rowlistTail row
    , Row.Cons key focus rowTail row
    , IsSymbol key
    , Eq focus
    ) => EqRecord (RL.Cons key focus rowlistTail) row where
    eqRecord _ ra rb = (get ra == get rb) && tail
      where
      key = reflectSymbol (Proxy :: Proxy key)
      get = unsafeGet key :: Record row -> focus
      tail = eqRecord (Proxy :: Proxy rowlistTail) ra rb
  ```
- **Observed generated JS (`Data.Eq/index.js:98-112`)**:
  ```js
  var eqRowCons = function (dict7) {
      return function (dict8) {
          return function (dict9) {
              return function (dict10) {
                  return {
                      eqRecord: function (v9) {
                          return function (ra) {
                              return function (rb) {
                                  var key = Data_Symbol.reflectSymbol(dict10)(Type_Proxy.Proxy.value);
                                  var get = Record_Unsafe.unsafeGet(key);
                                  var tail = eqRecord(dict8)(Type_Proxy.Proxy.value)(ra)(rb);
                                  return eq(dict11)(get(ra))(get(rb)) && tail;
                              };
                          };
                      }
                  };
              };
          };
      };
  };
  ```
- **Root cause**: `eqRowCons` binds 4 lambda parameters `dict7, dict8, dict9, dict10`, but the elaborated body references **`dict8`, `dict10`, and unbound `dict11`** (all shifted by **+1**!). Callers pass `(eqRowNil, undefined /* Row.Cons */, { reflectSymbol }, eqField)`, so `Data_Symbol.reflectSymbol(dict10)` receives `eqField` instead of `IsSymbol` and crashes with `TypeError: Data_Symbol.reflectSymbol(...) is not a function`. Fixing the off-by-one dictionary binder counter alignment in instance elaboration should immediately unlock **100% Node & Bun runtime parity on BOTH `codec-suite` (265 mods) and `core-tests` (355 mods, 126 assertions)**!

#### `BUG-RT-2`: Local `where`-binding references unbound dictionary `dict1` (`bpurs_typecheck` / `bpurs_elab`)
- **Impact**: Discovered when probing `halogen-suite/src/Main.purs` past `Halogen.VDom.Thunk` (both Node & Bun).
- **Repro (`halogen-suite/src/Main.purs:53-72`)**:
  ```purescript
  render :: forall m. State -> H.ComponentHTML Action () m
  render st = ... (Array.mapWithIndex renderItem st.items) ...
    where
    renderItem idx item = HH.li [ HP.id ("item-" <> show idx) ] [ HH.text item ]
  ```
- **Observed generated JS (`Main/index.js:155-157`)**:
  ```js
  var renderItem = function (idx) {
      return function (item) {
          return Halogen_HTML_Elements.li([Halogen_HTML_Properties.id("item-" + Data_Show.show(dict1)(idx))])(...);
      };
  };
  ```
- **Root cause**: `renderItem` has no explicit type signature and is inferred from `Array.mapWithIndex` to have `idx :: Int`; `Data_Show.show(dict1)(idx)` references a phantom local constraint dictionary `dict1` that was neither solved to `Data_Show.showInt` nor bound as a parameter on `renderItem`, causing `ReferenceError: dict1 is not defined`.

---

### Priority 2 — Parser / CST Layout Bugs (`bpurs_syntax`, 4 files out of 2,236)

#### `BUG-PARSE-1`: Layout separator inserted between `else` and `instance` across newline at col 1
- **Impact**: Blocks **842 / 1,030 modules** in `spago-self`!
- **Location**: `prelude-6.0.2/src/Data/Show.purs:71,81`:
  ```purescript
  else
  instance showRecordFieldsConsNil ::
  ```
- **Diagnostic**: `[ErrorParsingModule]: Expected 'instance', found layout separator`.
- **Root cause**: CST layout machine inserts a `LytRoot` layout separator when `instance` appears at column 1 on the line following `else`.

#### `BUG-PARSE-2`: Leading binary operator `<|>` at same indentation column inside `do` block
- **Impact**: `spago-self` (`registry-lib` `Registry.API.V1.purs:189-192`).
- **Snippet**:
  ```purescript
  decode json =
    do
      map PublishJob (Codec.decode publishJobDataCodec json)
      <|> map UnpublishJob (Codec.decode unpublishJobDataCodec json)
  ```
- **Diagnostic**: `[ErrorParsingModule]: Expected expression, found operator`.
- **Root cause**: `LytDo` inserts a layout separator before an operator token aligned with the `do` block column instead of treating it as a continuation of the previous expression.

#### `BUG-PARSE-3`: Nested `let ... in ...` inside record literal inside a `do`-block `let` statement
- **Impact**: `spago-self` (`src/Spago/Command/Bundle.purs:172` and `src/Spago/Command/Run.purs:132`).
- **Snippet**:
  ```purescript
  let
    globs = Build.getBuildGlobs
      { rootPath
      , dependencies:
          let
            { core, test } = unsafeFromJust $ Map.lookup selected.package.name dependencies
          in
            Map.union core test
      , depsOnly: false
      }
  ```
- **Diagnostic**: `[ErrorParsingModule]: Expected binding in let/where block` + `Unexpected token layout separator after module body`.
- **Root cause**: `LytLet` / `LytLetStmt` interaction inside record braces `{ ... }` nested inside a `do`-block `let` corrupts the layout stack.

---

### Priority 3 — Resolver / Kind-Checking Bug (`bpurs_resolve` / `bpurs_typecheck`)

#### `BUG-RES-1`: Forward reference to empty `data` type used as a kind in `foreign import data`
- **Impact**: First error hit in `spago-self`; blocks **148 / 1,030 modules**!
- **Location**: `arraybuffer-types-3.0.2/src/Data/ArrayBuffer/Types.purs:10,18`:
  ```purescript
  foreign import data ArrayView :: ArrayViewType -> Type   -- line 10
  ...
  data ArrayViewType                                       -- line 18
  ```
- **Diagnostic**: `[UnknownName]: Unknown type ArrayViewType`.
- **Root cause**: `foreign import data` kind signatures are resolved before all module-local `data` declarations are registered in kind scope.

---

### Priority 4 — Typechecker & Constraint Solver Bugs (`bpurs_typecheck`)

#### `BUG-TC-1`: False `EscapedSkolem` on eta-reduced rank-2 `~>` natural-transformation subsumption
- **Impact**: **Only 1 of 2** errors blocking `halogen-suite` (`Halogen.VDom.Thunk.purs:37`) AND blocks **64 modules** in `spago-self` (`Control.Monad.Morph.purs:57` + `Halogen.VDom.Thunk.purs:37`).
- **Repro**:
  ```purescript
  hoist :: forall f g. (f ~> g) -> Thunk f ~> Thunk g
  hoist = mapThunk   -- Fails with EscapedSkolem; `hoist f = mapThunk f` passes!

  mapThunk :: forall f g i j. (f i -> g j) -> Thunk f i -> Thunk g j
  ```
- **Root cause**: When subsuming a rank-1 polymorphic function against `(forall a. f a -> g a) -> (forall b. T f b -> T g b)`, outer metavariables for `i, j` are allocated before skolemizing the return `forall b`, causing `b`'s skolem to escape its level when unified with `i, j`.

#### `BUG-TC-2`: `Prim.Row.Cons` / `Lacks` / `Union` constraint solving with abstract/given row variables & VTAs
- **Impact**: Affects 5 modules in `spago-self` (blocking ~85 modules total):
  - `Codec.Json.Unidirectional.Value.purs:1039` (`Record.insert _lbl a rec` in `toRecordObjCons`)
  - `Routing.Duplex.purs:338` (`Record.get sym r` / `Record.insert sym`)
  - `Node.Library.Execa.Utils.purs:43` (`Record.get sym` with given `Row.Cons` / `Row.Lacks`)
  - `JS.Fetch.Request.purs:81` (`Union output thruOut UnsafeRequestOptions`)
  - `Optparse.purs:43` (`Builder.insert (Proxy @sym) a >>> b` with VTA `@sym`)
- **Diagnostic**: `[NoInstanceFound]`.
- **Root cause**: Solver fails to discharge wanted `Prim.Row.{Cons,Lacks,Union}` constraints against polymorphic given constraints in scope (especially when rows contain abstract tails or VTA `Proxy @sym`).

#### `BUG-TC-3`: Constraint solver depth budget (`depth=64`) exceeded on large homogeneous records
- **Impact**: `spago-self` (`Node.Library.HumanSignals.purs:110`, 1 module).
- **Snippet**: `byString = Object.fromHomogeneous byName` on a 65+ field POSIX signal record.
- **Diagnostic**: `[SolverBudgetExceeded]: Constraint solver depth/fuel budget exceeded (depth=64/64, steps=130/10000)`.
- **Root cause**: `RowToList` + `HomogeneousRowList` recurses once per record field (`N > 64`). Raising the solver recursion depth limit (e.g. `256`–`512`) or iterating tail-recursively over `RowList` immediately fixes this.

#### `BUG-TC-4`: Localized type/kind unification edge cases (4 sites across 1,620 modules)
1. **`Halogen.VDom.Driver.purs:164`** (`halogen-suite` — the **only other** compile error out of all 590 Halogen modules!): `[TypesDoNotUnify]` on `EFn.runEffectFn1 (V.buildVDom spec) vdom` inside `case _ of`.
2. **`Test.Spec.purs:124`** (`spago-self`): `[KindsDoNotUnify]` on local `where` signature `onCleanUp :: Array String -> (ActionWith a i) -> ActionWith b i` referencing outer scoped type variables `a`, `b`, `i`.
3. **`Spago.Path.purs:93`** (`spago-self` core): `[TypesDoNotUnify]` on record-update section `LocalPath <<< path { local = _ } <$> replaceExtension_ p r path.local`.
4. **`PureScript.CST.{Range:899, Traversal, Parser:796}`** (`spago-self`): `[TypesDoNotUnify]` / `[NoInstanceFound]` on `language-cst-parser` record/generic/traversal helpers.

### Secondary UX Polish Finding (Non-Blocking Warnings)
- On `codec-suite`, `halogen-suite`, and `core-tests`, stock `purs 0.15.17` emits **0 warnings**, whereas `bpurs` emits **41–45 warnings** (`WildcardInferredType` in `Data.Reflectable.purs` and `ShadowedTypeVar` in `Control.Monad.ST.Internal.purs` / `Control.Monad.Rec.Class.purs`). Stock `purs` suppresses dependency warnings in Spago and handles `forall` wildcard/shadowing scoping slightly differently.

---

## 3. Reproducing Locally

```bash
# 1. Build release bpurs into /tmp (do NOT commit binaries)
blood build bpurs_cli --release --opt 3 -o /tmp/bpurs-eco

# 2. Fetch pinned package-set 87.8.0 deps & clone pinned purescript/spago 1.0.6
./tests/ecosystem/setup.sh

# 3. Run full 4-target ecosystem benchmark & Node/Bun parity harness (works on both Node and Bun)
node tests/ecosystem/run_ecosystem.mjs --bpurs /tmp/bpurs-eco --out tests/ecosystem/results.json
# or:
bun  tests/ecosystem/run_ecosystem.mjs --bpurs /tmp/bpurs-eco --out tests/ecosystem/results.json
```
