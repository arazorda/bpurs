# Official Upstream PureScript `v0.15.17` Test Suite — Live Run & Root-Cause Triage Report

- **Upstream Corpus**: `https://github.com/purescript/purescript.git` @ tag **`v0.15.17`** (`84157b377d3ca712c27bfe181dc16c4c8a3b8000`)
- **Support Libraries**: Official `tests/support/spago.yaml` (`registry: 81.11.4`) + `tests/support/psci/` — **201 support `.purs` modules** (all 201 compile cleanly on both stock `purs 0.15.17` and `bpurs`)
- **Harness**: [`tests/upstream/run_upstream.mjs`](run_upstream.mjs) (Node `v26.15.1` & Bun `1.4.5` verified, `--jobs 8`, pre-compiled support `--output` cache reuse)
- **Compiler Tested**: `bpurs` (`blood build bpurs_cli.main --release --opt 3`, 5.0 MiB binary) vs. stock `/opt/homebrew/bin/purs` (`0.15.17`, 142 MiB binary)
- **Machine-Readable Results**: [`tests/upstream/results.json`](results.json)

---

## 1. Scoreboard

| Suite | `bpurs --dev` (baseline) | `bpurs --release` / `--tier2` | Stock `purs 0.15.17` CLI | Notes |
|---|---:|---:|---:|---|
| **`passing`** | **296 / 367 (80.7%)** | **300 / 367 (81.7%)** | 363 / 367 (98.9%)* | Compiled + executed `Main.main()` on Node (`"Done"`, empty stderr) |
| **`failing`** | **191 / 395 (48.4%)** | — | **395 / 395 (100.0%)** | Exact sorted `-- @shouldFailWith` multiset + valid source spans |
| **`warning`** | **31 / 63 (49.2%)** | — | **63 / 63 (100.0%)** | Clean exit 0 + exact sorted `-- @shouldWarnWith` multiset + spans |
| **TOTAL** | **518 / 825 (62.8%)** | — | **821 / 825 (99.5%)*** | **0 crashes, 0 timeouts, 0 missing-span failures** on `bpurs` |

### Timing & Stability
- **201 Support Libraries (cold build)**: `bpurs --dev` **90 ms** (`--release` 180 ms, `--tier2` 132 ms) vs. stock `purs 0.15.17` **1,980 ms** (**22.0× faster**).
- **Full 825-test run (`--jobs 8`)**:
  - `bpurs --dev`: **13.03 s** warm support cache (**22.13 s** cold run) vs. stock `purs 0.15.17`: **58.55 s** (**2.6–4.5× faster** end-to-end including 367 Node executions).
  - `bpurs --release` (`passing` only, 367 tests): **13.54 s**; `bpurs --tier2` (`passing` only, 367 tests): **8.68 s**.
- **Failure breakdown by harness category (`bpurs --dev`, 307 total failures)**:
  - `passing` (71 failures): `51 COMPILE_ERROR`, `19 RUNTIME_ERROR`, `1 RUNTIME_BAD_OUTPUT`, `0 CRASH`, `0 TIMEOUT`.
  - `failing` (204 failures): `103 WRONG_ERROR_CODE`, `101 FALSE_PASS`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.
  - `warning` (32 failures): `27 WRONG_WARNING_CODE`, `5 COMPILE_ERROR`, `0 MISSING_SPAN`, `0 CRASH`, `0 TIMEOUT`.

> **\*Note on the 4 stock `purs 0.15.17` CLI `passing` failures**:
> `DerivingContravariant`, `DerivingFunctorFromBi`, `DerivingFunctorFromPro`, and `DerivingProfunctor` fail even on clean stock `purs 0.15.17 compile` with `CannotDeriveInvalidConstructorArg`. Upstream's Haskell runner (`tests/TestUtils.hs`) invokes the internal API `P.rebuildModule actions supportExterns`, injecting all 201 `supportExterns` (including unimported `Data.Bitraversable`, `Data.Profunctor`, `Data.Functor.Contravariant`) into `Main`'s environment. CLI `purs compile` only loads transitively imported externs. Against the **363 CLI-runnable passing tests**, `bpurs --dev` passes **296 / 363 (81.5%)** and `bpurs --release`/`--tier2` passes **300 / 363 (82.6%)**.

### `--dev` vs. `--release` / `--tier2` Delta (`passing` Suite)
Switching from `--dev` (`296/367`) to `--release` or `--tier2` (`300/367`, identical across both modes) flips **6 tests**:
- **+5 fixed in `--release` / `--tier2`**: `2288`, `TCO`, `TCOCase` (Tier-1 TCO eliminates baseline stack overflow), `GenericsRep` (avoids baseline `genericEq$prime(...) is not a function`), `RowPolyInstanceContext` (eliminates unbound `dict1`).
- **−1 regression in `--release` / `--tier2` (`bpurs_opt`)**: `passing/Stream` passes in `--dev` but fails at runtime in `--release` & `--tier2` with `ReferenceError: $lazy_dones is not defined at hoist_1` — **lambda hoisting in `bpurs_opt` hoisted a closure capturing a local `$lazy_*` binding out of scope**.

---

## 2. Failure Summary by Compiler Phase

Every single one of the **307** `bpurs --dev` failures is mapped below (verified exact sum: `172 + 80 + 31 + 14 + 6 + 4 = 307`):

| Compiler Phase | Total Failures | `passing` | `failing` | `warning` | Share of All Failures |
|---|---:|---:|---:|---:|---:|
| **`bpurs_typecheck`** | **172** | 45 | 112 | 15 | 56.0% |
| **`bpurs_resolve`** | **80** | 1 | 64 | 15 | 26.1% |
| **`bpurs_syntax`** | **31** | 5 | 24 | 2 | 10.1% |
| **`bpurs_elab`** | **14** | 14 | 0 | 0 | 4.6% |
| **`bpurs_js`** | **6** | 6 | 0 | 0 | 2.0% |
| **`bpurs_driver`** | **4** | 0 | 4 | 0 | 1.3% |
| **TOTAL** | **307** | **71** | **204** | **32** | **100.0%** |

---

## 3. Prioritized Root-Cause Failure Clusters (All 307 Failures Accounted)

Clusters are ordered strictly by **descending failure count** (highest impact first) so follow-up fix waves can knock out the largest blocks cleanly.

### Priority Tier A — High-Impact Clusters (≥10 tests each; **178 / 307 = 58.0%** of all failures)

#### 1. `[28 tests]` `bpurs_typecheck` — Kind checking, quantification, VTA & type-synonym error-code / duplicate-emission mismatches
- **Breakdown**: `0 passing`, `28 failing`, `0 warning`
- **Root Cause**:
  - Duplicate emission of the same kind/synonym error (`KindsDoNotUnify` emitted 2×–4× instead of 1×; `PartiallyAppliedSynonym` emitted 2×–3× instead of 1×).
  - Wrong diagnostic code: `UndefinedTypeVariable` reported as `UnknownName`; `CannotApplyExpressionOfTypeOnType` reported as `TypesDoNotUnify`; `ExpectedType` (`KindStar`, `1570`) reported as `KindsDoNotUnify`; `KindsDoNotUnify` on rows-in-kinds (`RowsInKinds`) reported as `TypesDoNotUnify`; `SkolemEscapeKinds` reported as `KindsDoNotUnify`; `3765-kinds` reported as `InfiniteType`.
  - Missing quantification/kind checks (`FALSE_PASS`): `QuantificationCheckFailure`, `QuantificationCheckFailure2`, `QuantificationCheckFailure3`, `UnsupportedTypeInKind`, `2542`.
- **Tests (28)**: `failing/1570`, `failing/2542`, `failing/3549`, `failing/3765-kinds`, `failing/4019-1`, `failing/4019-2`, `failing/DiffKindsSameName`, `failing/InvalidDerivedInstance3`, `failing/KindStar`, `failing/PASTrumpsKDNU2`, `failing/PASTrumpsKDNU4`, `failing/PASTrumpsKDNU5`, `failing/PolykindGeneralizationLet`, `failing/QuantificationCheckFailure`, `failing/QuantificationCheckFailure2`, `failing/QuantificationCheckFailure3`, `failing/QuantifiedKind`, `failing/RowsInKinds`, `failing/ScopedKindVariableSynonym`, `failing/SkolemEscapeKinds`, `failing/StandaloneKindSignatures4`, `failing/Superclasses3`, `failing/TypeSynonyms10`, `failing/TypeSynonyms4`, `failing/TypeSynonyms8`, `failing/UnsupportedTypeInKind`, `failing/VisibleTypeApplications1`, `failing/VisibleTypeApplications2`.

#### 2. `[27 tests]` `bpurs_resolve` — Missing declaration, export & binder duplicate/conflict checks
- **Breakdown**: `0 passing`, `27 failing`, `0 warning`
- **Root Cause**:
  - Top-level namespace conflict checks missing (`FALSE_PASS`): 11 `DeclConflict*` cases (type/class/synonym/ctor collisions) and 7 `ExportConflict*` cases, plus `DuplicateTypeClass`, `DuplicateTypeVars`, `OverlappingArguments`.
  - Duplicate value/let/binder declarations not caught during resolution (`881`, `TopLevelCaseNoArgs`, `DuplicateDeclarationsInLet{,2,3}`, `OverlappingBinders`), falling through to downstream `TypesDoNotUnify` / `NoInstanceFound` / `UnknownName`.
- **Tests (27)**: `failing/881`, `failing/DeclConflictClassCtor`, `failing/DeclConflictClassSynonym`, `failing/DeclConflictClassType`, `failing/DeclConflictCtorClass`, `failing/DeclConflictCtorCtor`, `failing/DeclConflictDuplicateCtor`, `failing/DeclConflictSynonymClass`, `failing/DeclConflictSynonymType`, `failing/DeclConflictTypeClass`, `failing/DeclConflictTypeSynonym`, `failing/DeclConflictTypeType`, `failing/DuplicateDeclarationsInLet`, `failing/DuplicateDeclarationsInLet2`, `failing/DuplicateDeclarationsInLet3`, `failing/DuplicateTypeClass`, `failing/DuplicateTypeVars`, `failing/ExportConflictClass`, `failing/ExportConflictClassAndType`, `failing/ExportConflictCtor`, `failing/ExportConflictType`, `failing/ExportConflictTypeOp`, `failing/ExportConflictValue`, `failing/ExportConflictValueOp`, `failing/OverlappingArguments`, `failing/OverlappingBinders`, `failing/TopLevelCaseNoArgs`.

#### 3. `[19 tests]` `bpurs_typecheck` — PolyKinds & non-`Type` kind inference/generalization (`passing` blocker #1)
- **Breakdown**: `19 passing`, `0 failing`, `0 warning`
- **Root Cause**: Unconstrained type parameters on `data`, `newtype`, `type`, and `class` declarations (e.g., `data Proxy k = Proxy`, `data X a = X (Y a) | Z`) default eagerly to `Type` (`kind #0`) instead of generalizing polymorphic kind variables (`forall k. k -> Type`), causing `KindsDoNotUnify` (`Symbol` `#2` / `Int` `#3` / `Row` vs `Type` `#0`) across `Polykind*`, `SolvingAddInt`/`MulInt`/`CompareInt`, `RowUnion`, `QuantifiedKind`, `Rank2Kinds`, `VisibleTypeApplications`, `Coercible`, `NewtypeInstance`, `TypeOperators`, and `TypeSynonymsInKinds`.
- **Tests (19)**: `passing/Coercible`, `passing/KindUnificationInSolver`, `passing/NewtypeInstance`, `passing/PolykindBindingGroup1`, `passing/PolykindBindingGroup2`, `passing/PolykindGeneralization`, `passing/PolykindGeneralizedTypeSynonym`, `passing/PolykindInstanceDispatch`, `passing/PolykindInstantiation`, `passing/PolykindRowCons`, `passing/QuantifiedKind`, `passing/Rank2Kinds`, `passing/RowUnion`, `passing/SolvingAddInt`, `passing/SolvingCompareInt`, `passing/SolvingMulInt`, `passing/TypeOperators`, `passing/TypeSynonymsInKinds`, `passing/VisibleTypeApplications`.

#### 4. `[19 tests]` `bpurs_typecheck` — Deriving & `derive newtype` diagnostic codes and validation gaps
- **Breakdown**: `0 passing`, `19 failing`, `0 warning`
- **Root Cause**:
  - Emits generic `CannotDerive` or `NoInstanceFound` instead of `CannotDeriveInvalidConstructorArg` (`ContravariantInstance1`, `FoldableInstance{6,8,9,10}`, `FunctorInstance1`) or `ClassInstanceArityMismatch` (`InvalidDerivedInstance`).
  - Emits `InvalidNewtypeInstance` + cascade errors instead of `CannotDeriveNewtypeForData`, `ExpectedWildcard`, or single `KindsDoNotUnify` (`NewtypeInstance6`).
  - Emits cascading `CannotDerive + OrphanInstance + OverlappingInstances` instead of `InvalidInstanceHead` (`3510`, `InvalidDerivedInstance2`) or single `OrphanInstance` (`3405`).
  - Missing validation (`FALSE_PASS`): `BifunctorInstance1`, `FoldableInstance4`, `DeriveClauseEither2`, `DeriveClauseKindMismatch`.
- **Tests (19)**: `failing/3405`, `failing/3510`, `failing/BifunctorInstance1`, `failing/CannotDeriveNewtypeForData`, `failing/ContravariantInstance1`, `failing/DeriveClauseEither2`, `failing/DeriveClauseKindMismatch`, `failing/ExpectedWildcard`, `failing/FoldableInstance1`, `failing/FoldableInstance10`, `failing/FoldableInstance3`, `failing/FoldableInstance4`, `failing/FoldableInstance6`, `failing/FoldableInstance8`, `failing/FoldableInstance9`, `failing/FunctorInstance1`, `failing/InvalidDerivedInstance`, `failing/InvalidDerivedInstance2`, `failing/NewtypeInstance6`.

#### 5. `[18 tests]` `bpurs_resolve` — Missing transitive export, `Prim.*` reservation & import/export checks
- **Breakdown**: `0 passing`, `18 failing`, `0 warning`
- **Root Cause**:
  - Missing `TransitiveExportError` / `TransitiveDctorExportError` checks when exported values/classes/synonyms/operator aliases reference unexported types, kinds, or constructors (`FALSE_PASS` on 11 tests, `UnknownName` on `InstanceExport`).
  - Missing `CannotDefinePrimModules` check for `module Prim` / `module Prim.Foo`.
  - Missing `ScopeConflict` on conflicting re-exports / qualified imports (`ConflictingExports`, `ConflictingQualifiedImports2`).
  - `ExportExplicit2` reports `UnknownExport` instead of `UnknownExportDataConstructor`; `ImportExplicit2` emits `UnknownImportDataConstructor` twice.
- **Tests (18)**: `failing/3132`, `failing/ConflictingExports`, `failing/ConflictingQualifiedImports2`, `failing/DctorOperatorAliasExport`, `failing/ExportExplicit2`, `failing/ImportExplicit2`, `failing/InstanceExport`, `failing/MissingClassExport`, `failing/MissingClassMemberExport`, `failing/OperatorAliasNoExport`, `failing/PrimModuleReserved`, `failing/PrimSubModuleReserved`, `failing/RequiredHiddenType`, `failing/TransitiveDctorExport`, `failing/TransitiveDctorExportError`, `failing/TransitiveKindExport`, `failing/TransitiveSynonymExport`, `failing/TypeOperatorAliasNoExport`.

#### 6. `[17 tests]` `bpurs_typecheck` — Typeclass & instance validation gaps
- **Breakdown**: `0 passing`, `17 failing`, `0 warning`
- **Root Cause**:
  - Missing checks (`FALSE_PASS`): `ClassInstanceArityMismatch` (`MPTCs`, `TooFewClassInstanceArgs`, `TooFewUnnamedClassInstanceArgs`), `InvalidInstanceHead` for undetermined row tails (`RowInInstanceNotDetermined{0,1,2}`), `MissingClassMember` (`4483`, `MissingClassMember`), `ExtraneousClassMember`, `DuplicateInstance`, `UnknownClass` (`2379`), `OrphanInstanceFunDepCycle`.
  - Diagnostic code / extra-error mismatches: `438` reports `SolverBudgetExceeded` instead of `PossiblyInfiniteInstance`; `TypeSynonyms7` reports `OrphanInstance+OverlappingInstances` instead of `InvalidInstanceHead`; `TypeWildcards3` reports `PromoteError` instead of `InvalidInstanceHead`; `Polykind{,Unnamed}InstanceOverlapping` adds spurious `UnknownName` errors.
- **Tests (17)**: `failing/2379`, `failing/438`, `failing/4483`, `failing/DuplicateInstance`, `failing/ExtraneousClassMember`, `failing/MPTCs`, `failing/MissingClassMember`, `failing/OrphanInstanceFunDepCycle`, `failing/PolykindInstanceOverlapping`, `failing/PolykindUnnamedInstanceOverlapping`, `failing/RowInInstanceNotDetermined0`, `failing/RowInInstanceNotDetermined1`, `failing/RowInInstanceNotDetermined2`, `failing/TooFewClassInstanceArgs`, `failing/TooFewUnnamedClassInstanceArgs`, `failing/TypeSynonyms7`, `failing/TypeWildcards3`.

#### 7. `[15 tests]` `bpurs_resolve` — Missing / misnamed / under-counted import-export & scope-shadowing warnings (`warning` blocker #1)
- **Breakdown**: `0 passing`, `0 failing`, `15 warning`
- **Root Cause**:
  - Unimplemented lint warnings (`got=[]`): `ImplicitImport`, `ImplicitQualifiedImport`, `ImplicitQualifiedImportReExport`, `HidingImport`, `ScopeShadowing`, `UnusedDctorImportAll`, `UnusedExplicitImport` for value/type operators, `UnusedImport` (duplicate/unused module imports).
  - Wrong warning code names: `DuplicateSelectiveImport` instead of `DuplicateImport`; `UnusedDctorExplicitImport` instead of `UnusedDctorImport`; `UnusedImport` instead of `UnusedExplicitImport` (`Kind-UnusedExplicitImport-1`).
  - Under-counted duplicate ref warnings (`DuplicateExportRef`: 1 vs 7; `DuplicateImportRef`: 1 vs 4).
- **Tests (15)**: `warning/DuplicateExportRef`, `warning/DuplicateImport`, `warning/DuplicateImportRef`, `warning/HidingImport`, `warning/ImplicitImport`, `warning/ImplicitQualifiedImport`, `warning/ImplicitQualifiedImportReExport`, `warning/Kind-UnusedExplicitImport-1`, `warning/ScopeShadowing`, `warning/ScopeShadowing2`, `warning/UnusedDctorImportAll`, `warning/UnusedDctorImportExplicit`, `warning/UnusedExplicitImportTypeOp`, `warning/UnusedExplicitImportValOp`, `warning/UnusedImport`.

#### 8. `[13 tests]` `bpurs_typecheck` — Type unification, generalization & constraint solver soundness / multiplicity mismatches
- **Breakdown**: `0 passing`, `13 failing`, `0 warning`
- **Root Cause**:
  - Missing rejection (`FALSE_PASS`): `3531-2`, `3531-3`, `ConstraintFailure`, `OverlappingVars`, `TypeClasses2` (instance/constraint checks), `ConstraintInference` (`AmbiguousTypeVariables`), `InstanceSigsDifferentTypes` (`TypesDoNotUnify`).
  - Duplicate or wrong error code: `ArrayType`, `TypedBinders3`, `2616`, `Generalization1` emit the right error twice; `3765` reports `InfiniteType` instead of `TypesDoNotUnify`; `4408AcyclicRecursive` adds a spurious `TypesDoNotUnify` after `HoleInferredType`.
- **Tests (13)**: `failing/2616`, `failing/3531-2`, `failing/3531-3`, `failing/3765`, `failing/4408AcyclicRecursive`, `failing/ArrayType`, `failing/ConstraintFailure`, `failing/ConstraintInference`, `failing/Generalization1`, `failing/InstanceSigsDifferentTypes`, `failing/OverlappingVars`, `failing/TypeClasses2`, `failing/TypedBinders3`.

#### 9. `[12 tests]` `bpurs_typecheck` — `Coercible` & role-checking soundness / diagnostic gaps
- **Breakdown**: `0 passing`, `12 failing`, `0 warning`
- **Root Cause**:
  - Missing rejection (`FALSE_PASS`): `CoercibleRoleMismatch3`, `CoercibleRoleMismatch4`, `CoercibleRepresentational6`, `CoercibleRepresentational8`, `CoercibleConstrained3`, `CoercibleNominalWrapped`, `InvalidCoercibleInstanceDeclaration`.
  - Wrong diagnostic code: `CoercibleClosedRowsDoNotUnify` & `CoercibleConstrained2` report `NoInstanceFound` instead of `TypesDoNotUnify`; `CoercibleKindMismatch` reports `NoInstanceFound` instead of `KindsDoNotUnify`; `CoercibleNonCanonical1` reports `PossiblyInfiniteCoercibleInstance` instead of `NoInstanceFound`; `CoercibleHigherKindedData` adds spurious `KindsDoNotUnify`.
- **Tests (12)**: `failing/CoercibleClosedRowsDoNotUnify`, `failing/CoercibleConstrained2`, `failing/CoercibleConstrained3`, `failing/CoercibleHigherKindedData`, `failing/CoercibleKindMismatch`, `failing/CoercibleNominalWrapped`, `failing/CoercibleNonCanonical1`, `failing/CoercibleRepresentational6`, `failing/CoercibleRepresentational8`, `failing/CoercibleRoleMismatch3`, `failing/CoercibleRoleMismatch4`, `failing/InvalidCoercibleInstanceDeclaration`.

#### 10. `[10 tests]` `bpurs_syntax` — Overly permissive parser/lexer accepting invalid syntax (`FALSE_PASS`)
- **Breakdown**: `0 passing`, `10 failing`, `0 warning`
- **Root Cause**: Lexer/parser accepts offside instance bodies (`2947`), empty `class ... where` / `do` blocks (`EmptyClass`, `EmptyDo`), leading-zero integer literals (`LeadingZeros1/2`), apostrophes/underscores in module names (`ApostropheModuleName`, `UnderscoreModuleName`), nullary lambdas (`NullaryAbs`), constraints in `foreign import` (`ConstraintInForeignImport`), and invalid wildcard syntax (`TypeWildcards4`).
- **Tests (10)**: `failing/2947`, `failing/ApostropheModuleName`, `failing/ConstraintInForeignImport`, `failing/EmptyClass`, `failing/EmptyDo`, `failing/LeadingZeros1`, `failing/LeadingZeros2`, `failing/NullaryAbs`, `failing/TypeWildcards4`, `failing/UnderscoreModuleName`.

---

### Priority Tier B — Medium-Impact Clusters (4–9 tests each; **102 / 307 = 33.2%** of all failures)

#### 11. `[9 tests]` `bpurs_typecheck` — Exhaustiveness checker false-negatives (`passing` blocker #2)
- **Breakdown**: `8 passing`, `0 failing`, `1 warning`
- **Root Cause**: Compatibility exhaustiveness checker fails to recognize irrefutable single-constructor patterns in pattern guards (`head xs | Cons x _ <- step xs = x`), `do`/`ado`/`let`/`where` bindings, and constructors whose fields reference type synonyms (`TypeSynonymInData`), emitting spurious `NoInstanceFound (Prim.Partial)`.
- **Tests (9)**: `passing/2806`, `passing/Ado`, `passing/Do`, `passing/Let`, `passing/ShadowedTCOLet`, `passing/TopLevelCase`, `passing/TypeSynonymInData`, `passing/Where`, `warning/ShadowedBinderPatternGuard`.

#### 12. `[9 tests]` `bpurs_typecheck` — Cycle detection gaps & multiplicity mismatches
- **Breakdown**: `0 passing`, `9 failing`, `0 warning`
- **Root Cause**: Missing `CycleInTypeClassDeclaration` (`FALSE_PASS`: `SelfCycleInTypeClassDeclaration`, `Superclasses2`); `CycleInKindDeclaration` reported as `UnknownName` (`CycleInForeignDataKinds`, `SelfCycleInForeignDataKinds`, `SelfCycleInKindDeclaration`, `CycleInKindDeclaration`); multiplicity mismatch on `TypeSynonymCycle`/`TypeSynonyms` (2× vs 1×) and `MutRec` (1× vs 2×).
- **Tests (9)**: `failing/CycleInForeignDataKinds`, `failing/CycleInKindDeclaration`, `failing/MutRec`, `failing/SelfCycleInForeignDataKinds`, `failing/SelfCycleInKindDeclaration`, `failing/SelfCycleInTypeClassDeclaration`, `failing/Superclasses2`, `failing/TypeSynonymCycle`, `failing/TypeSynonyms`.

#### 13. `[8 tests]` `bpurs_typecheck` — Deriving variance, nested-class & field-constraint errors (`passing` blocker #3)
- **Breakdown**: `8 passing`, `0 failing`, `0 warning`
- **Root Cause**:
  - `DerivingFunctor` & `DerivingTraversable`: spurious `No Eq instance found for constructor field while deriving eqM`.
  - `DerivingBifunctor`, `DerivingFunctorFromContra`, `DerivingFunctorPrefersSimplerClasses`: variance propagation through `Contravariant`/`Profunctor`/`Bifunctor` fields fails or misses simpler-class preference.
  - `DerivingContravariant`, `DerivingFunctorFromBi`, `DerivingProfunctor`: also fail on stock CLI `purs` (unimported externs quirk noted in §1), though `bpurs` additionally rejects their variance positions before extern lookup.
- **Tests (8)**: `passing/DerivingBifunctor`, `passing/DerivingContravariant`, `passing/DerivingFunctor`, `passing/DerivingFunctorFromBi`, `passing/DerivingFunctorFromContra`, `passing/DerivingFunctorPrefersSimplerClasses`, `passing/DerivingProfunctor`, `passing/DerivingTraversable`.

#### 14. `[8 tests]` `bpurs_resolve` — Operator fixity, `do`-bind & name-resolution validation gaps
- **Breakdown**: `0 passing`, `8 failing`, `0 warning`
- **Root Cause**: Missing `CannotUseBindWithDo` (`BindInDo`, `BindInDo-2`), `MultipleValueOpFixities`, `UnknownName` on unimported `negate` / let-pattern recursion (`2109-negate`, `LetPatterns2`); `InvalidOperatorInBinder` reported as `UnknownName`; `MultipleTypeOpFixities` reported as `CycleInTypeSynonym`; `MixedAssociativityError` emitted 2× instead of 1×.
- **Tests (8)**: `failing/2109-negate`, `failing/BindInDo`, `failing/BindInDo-2`, `failing/InvalidOperatorInBinder`, `failing/LetPatterns2`, `failing/MixedAssociativityError`, `failing/MultipleTypeOpFixities`, `failing/MultipleValueOpFixities`.

#### 15. `[8 tests]` `bpurs_typecheck` — `Prim.Int.Compare` fundep mismatch reports `NoInstanceFound` instead of `TypesDoNotUnify`
- **Breakdown**: `0 passing`, `8 failing`, `0 warning`
- **Root Cause**: All 8 `CompareInt*` tests expect `TypesDoNotUnify` when the output `Ordering` determined by `Compare l r ord | l r -> ord` disagrees with the wanted `ord`; `bpurs` rejects the candidate instead of committing via fundep and unifying the determined output (`PLAN.md §5.3` step 4–6).
- **Tests (8)**: `failing/CompareInt2`, `failing/CompareInt4`, `failing/CompareInt5`, `failing/CompareInt6`, `failing/CompareInt7`, `failing/CompareInt8`, `failing/CompareInt9`, `failing/CompareInt10`.

#### 16. `[7 tests]` `bpurs_resolve` — Missing orphan type/kind/role signature validation
- **Breakdown**: `0 passing`, `7 failing`, `0 warning`
- **Root Cause**: Standalone `::` type signatures, kind signatures, and `type role` declarations with no matching declaration in the module/instance are accepted (`FALSE_PASS` on 6 tests; `OrphanRoleDeclaration1` emits `UnsupportedRoleDeclaration`).
- **Tests (7)**: `failing/InstanceSigsOrphanTypeDeclaration`, `failing/OrphanKindDeclaration1`, `failing/OrphanKindDeclaration2`, `failing/OrphanRoleDeclaration1`, `failing/OrphanRoleDeclaration2`, `failing/OrphanRoleDeclaration3`, `failing/OrphanTypeDecl`.

#### 17. `[6 tests]` `bpurs_syntax` — Instance chain `else` followed by newline/layout separator before `instance`
- **Breakdown**: `4 passing`, `2 failing`, `0 warning`
- **Root Cause**: Writing `else\ninstance ...` at column 1 causes the CST layout machine to emit a layout separator (`;`) between `else` and `instance`, which the parser rejects with `Expected 'instance', found layout separator`. High-leverage 1-spot fix!
- **Tests (6)**: `passing/3941`, `passing/AppendInReverse`, `passing/ExportedInstanceDeclarations`, `passing/MPTCs`, `failing/InstanceChainBothUnknownAndMatch`, `failing/InstanceChainSkolemUnknownMatch`.

#### 18. `[6 tests]` `bpurs_syntax` — Invalid syntax accepted by parser and caught later with wrong error code
- **Breakdown**: `0 passing`, `6 failing`, `0 warning`
- **Root Cause**: Parser accepts invalid `forall`/wildcard placement (`2874-forall{,2}`, `2874-wildcard`, `TypeWildcards1/2`) and multi-arg `newtype` (`NewtypeMultiArgs`), which later fail with `TypesDoNotUnify`, `NoInstanceFound`, `KindsDoNotUnify`, or `PromoteError` instead of `ErrorParsingModule`.
- **Tests (6)**: `failing/2874-forall`, `failing/2874-forall2`, `failing/2874-wildcard`, `failing/NewtypeMultiArgs`, `failing/TypeWildcards1`, `failing/TypeWildcards2`.

#### 19. `[6 tests]` `bpurs_syntax` — Missing desugar/syntax structural validations (`FALSE_PASS`)
- **Breakdown**: `0 passing`, `6 failing`, `0 warning`
- **Root Cause**: Missing validation for illegal wildcard `_` anonymous arguments (`IncorrectAnonymousArgument`), mismatched `case` branch binder counts (`CaseBinderLengthDiffers`), and trailing `<-`/`let` statements in `do` (`InvalidDoBind`, `InvalidDoLet`).
- **Tests (6)**: `failing/AnonArgument1`, `failing/AnonArgument2`, `failing/AnonArgument3`, `failing/CaseBinderLengthsDiffer`, `failing/Do`, `failing/OperatorSections2`.

#### 20. `[6 tests]` `bpurs_typecheck` — Type/kind lint warning over-/under-reporting
- **Breakdown**: `0 passing`, `0 failing`, `6 warning`
- **Root Cause**: `WildcardInferredType` emitted extra times (`4308`: 5 vs 3; `WildcardInferredType`: 3 vs 2 + spurious `MissingTypeDeclaration`; `WildcardInferredType2`: 8 vs 3); `MissingKindDeclaration` missed on `4183` and 1 of 4 declarations in `MissingKindDeclaration`; spurious `ShadowedTypeVar` on `warning/2542`.
- **Tests (6)**: `warning/2542`, `warning/4183`, `warning/4308`, `warning/MissingKindDeclaration`, `warning/WildcardInferredType`, `warning/WildcardInferredType2`.

#### 21. `[5 tests]` `bpurs_elab` — Unbound dictionary variable (`ReferenceError: dict1/dict2 is not defined`)
- **Breakdown**: `5 passing`, `0 failing`, `0 warning`
- **Root Cause**: Local `let`-generalized bindings, operator sections, and row-polymorphic instance contexts emit references to `dict1`/`dict2` without introducing the corresponding JS parameter in the enclosing function (`RowPolyInstanceContext` passes in `--release`).
- **Tests (5)**: `passing/2803`, `passing/3125`, `passing/4376`, `passing/OperatorSections`, `passing/RowPolyInstanceContext`.

#### 22. `[4 tests]` `bpurs_elab` — Baseline (`--dev`) TCO stack overflow
- **Breakdown**: `4 passing`, `0 failing`, `0 warning`
- **Root Cause**: Baseline `--dev` emitter does not TCO-transform self-recursive patterns in `2288`, `TCO`, `TCOCase` (all 3 **pass in `--release`/`--tier2`**!), and mutual recursion in `TCOMutRec` overflows in all modes (`--dev`, `--release`, `--tier2`).
- **Tests (4)**: `passing/2288`, `passing/TCO`, `passing/TCOCase`, `passing/TCOMutRec`.

#### 23. `[4 tests]` `bpurs_js` — JS import alias / local identifier collisions & duplicate ES exports
- **Breakdown**: `4 passing`, `0 failing`, `0 warning`
- **Root Cause**: Emitted JS fails to mangle/disambiguate local declarations whose mangled name equals an imported module alias (`data Effect_Console` vs `import * as Effect_Console`, `ShadowedModuleName`, `ReExportsExported`) or emits duplicate `export { thing }` (`ResolvableScopeConflict3`).
- **Tests (4)**: `passing/4174`, `passing/ReExportsExported`, `passing/ResolvableScopeConflict3`, `passing/ShadowedModuleName`.

#### 24. `[4 tests]` `bpurs_elab` — Derived/Generic instance dictionary/method elaboration runtime `TypeError`
- **Breakdown**: `4 passing`, `0 failing`, `0 warning`
- **Root Cause**: Derived `Generic`/`Foldable`/`Eq` dictionary method calls pass wrong arity/evidence ordering (`reflectSymbol(...) is not a function`, `foldMap1 is not a function`, `foldl(...) is not a function`, `genericEq$prime(...) is not a function` — note `GenericsRep` passes in `--release`).
- **Tests (4)**: `passing/Deriving`, `passing/DerivingClause`, `passing/DerivingFoldable`, `passing/GenericsRep`.

#### 25. `[4 tests]` `bpurs_driver` — FFI `.js` existence checked before typechecking
- **Breakdown**: `0 passing`, `4 failing`, `0 warning`
- **Root Cause**: `bpurs_driver` aborts with `MissingFFIModule` before running typechecking on modules with `foreign import` and no `.js` file; stock `purs 0.15.17` typechecks first and reports `TypesDoNotUnify` / `EscapedSkolem`. Easy high-confidence pipeline fix!
- **Tests (4)**: `failing/Arrays`, `failing/DuplicateProperties`, `failing/Rank2Types`, `failing/SkolemEscape`.

#### 26. `[4 tests]` `bpurs_resolve` — FFI CommonJS & prime-identifier diagnostic code mismatches
- **Breakdown**: `0 passing`, `4 failing`, `0 warning`
- **Root Cause**: FFI scanner collapses `UnsupportedFFICommonJSExports`, `UnsupportedFFICommonJSImports`, and `DeprecatedFFIPrime` into `DeprecatedFFICommonJSModule` (and misses `UnsupportedFFICommonJSImports1`).
- **Tests (4)**: `failing/DeprecatedFFIPrime`, `failing/UnsupportedFFICommonJSExports2`, `failing/UnsupportedFFICommonJSImports1`, `failing/UnsupportedFFICommonJSImports2`.

#### 27. `[4 tests]` `bpurs_typecheck` — Missing typecheck lint warnings (`HiddenConstructors`, `UnverifiableSuperclassInstance`, `UnusedTypeVar`)
- **Breakdown**: `0 passing`, `0 failing`, `4 warning`
- **Root Cause**: Four stock warning diagnostics not yet emitted by `bpurs_typecheck` linter.
- **Tests (4)**: `warning/HiddenConstructorsGeneric`, `warning/HiddenConstructorsNewtype`, `warning/NewtypeInstance4`, `warning/UnusedTypeVar`.

---

### Priority Tier C — Targeted / Long-Tail Clusters (1–3 tests each; **27 / 307 = 8.8%** of all failures)

| # | Count | Phase | Suite Split | Root Cause | Failing Tests |
|---:|---:|---|---|---|---|
| 28 | 3 | `bpurs_typecheck` | P:3 | False-positive `PartiallyAppliedSynonym` on higher-order/kinded type synonyms | `passing/4035`, `passing/4105`, `passing/KindedType` |
| 29 | 3 | `bpurs_typecheck` | P:3 | Record update / wildcard / rebindable-syntax unification mismatches | `passing/NestedRecordUpdateWildcards`, `passing/ObjectUpdater`, `passing/RebindableSyntax` |
| 30 | 3 | `bpurs_typecheck` | F:3 | Cascade errors (`TypesDoNotUnify`/`NoInstanceFound`) emitted after `IncorrectConstructorArity` | `failing/1169`, `failing/CaseDoesNotMatchAllConstructorArgs`, `failing/LetPatterns3` |
| 31 | 3 | `bpurs_typecheck` | F:3 | Row unification reports generic `TypesDoNotUnify` instead of `PropertyIsMissing` / `AdditionalProperty` | `failing/ExtraRecordField`, `failing/MissingRecordField`, `failing/Object` |
| 32 | 2 | `bpurs_typecheck` | P:2 | False-positive `EscapedSkolem` with record wildcards / rank-N scoping | `passing/4179`, `passing/TypeWildcardsRecordExtension` |
| 33 | 2 | `bpurs_syntax` | W:2 | Deprecated offside `case ... of` rejected as `ErrorParsingModule` instead of `WarningParsingModule` | `warning/DeprecatedCaseOfOffsideSyntax1`, `warning/DeprecatedCaseOfOffsideSyntax2` |
| 34 | 2 | `bpurs_typecheck` | W:2 | Valid warning tests fail typechecking (`UnusedVar`, `VTAsWildcardInferred`) | `warning/UnusedVar`, `warning/VTAsWildcardInferred` |
| 35 | 2 | `bpurs_typecheck` | W:2 | Local variable lint mismatches (missing `UnusedDeclaration`; spurious `ShadowedName` in `do`) | `warning/UnusedVarDecls`, `warning/UnusedVarDo` |
| 36 | 1 | `bpurs_elab` | P:1 | Pattern-guard TCO lowering hits runtime `Failed pattern match` | `passing/3957` |
| 37 | 1 | `bpurs_js` | P:1 | Inliner references unexported `Data_EuclideanRing.intMod` | `passing/Collatz` |
| 38 | 1 | `bpurs_js` | P:1 | `foreign import default` (`export { msg as default }`) resolves to `undefined` | `passing/FFIDefaultESExport` |
| 39 | 1 | `bpurs_syntax` | P:1 | Negated 32-bit Int lower bound `-2147483648` rejected as `IntOutOfRange` | `passing/NegativeIntInRange` |
| 40 | 1 | `bpurs_resolve` | P:1 | Resolvable scope conflict (local vs imported value) rejected too eagerly | `passing/ResolvableScopeConflict` |
| 41 | 1 | `bpurs_typecheck` | P:1 | Unresolved metavariable during interface promotion | `passing/RowConstructors` |
| 42 | 1 | `bpurs_typecheck` | P:1 | `Prim.Row.Lacks` constraint solving gap | `passing/RowLacks` |

---

## 4. Recommended Fix-Wave Execution Order

1. **Quick Wins — Drive `passing` from 80.7% → >95% first** (~55 tests in 6 focused fixes):
   - **PolyKinds kind generalization** (`bpurs_typecheck`, Cluster #3): **+19 passing**
   - **Exhaustiveness irrefutable guards/let/do/ado** (`bpurs_typecheck`, Cluster #11): **+8 passing, +1 warning**
   - **Instance-chain `else\ninstance` layout** (`bpurs_syntax`, Cluster #17): **+4 passing, +2 failing**
   - **Unbound `dict1/dict2` + baseline TCO + derived method elaboration** (`bpurs_elab`, Clusters #21, #22, #24, #36): **+14 passing**
   - **JS identifier collision, `intMod`, default FFI export + `bpurs_opt` `$lazy_*` hoist** (`bpurs_js`/`bpurs_opt`, Clusters #23, #37, #38 + `Stream`): **+6 passing** (+1 release)
   - **Deriving variance & `eqM` field constraint** (`bpurs_typecheck`, Cluster #13): **+5–8 passing**
2. **`bpurs_resolve` Validation & Warning Sweep** (Clusters #2, #5, #7, #14, #16, #26, #40): **+80 tests** (mostly mechanical, isolated to `bpurs_resolve`).
3. **`bpurs_syntax` Strictness & `bpurs_driver` FFI Ordering** (Clusters #10, #18, #19, #25, #33, #39): **+29 tests**.
4. **`bpurs_typecheck` Negative Diagnostics, `Coercible`, Fundeps & Error Multiplicity** (Clusters #1, #4, #6, #8, #9, #12, #15, #20, #27, #30, #31): **+138 tests** to close the remaining gap to 100%.

---

## 5. Reproducing This Report

```bash
# 1. Fetch PureScript v0.15.17 & official 201 support libraries (idempotent)
bash tests/upstream/setup.sh

# 2. Build release bpurs binary
blood build bpurs_cli.main --release --opt 3 -o /tmp/bpurs-up

# 3. Run full official suite against bpurs (Node or Bun)
node tests/upstream/run_upstream.mjs --compiler /tmp/bpurs-up --suite all --mode dev --jobs 8 --json tests/upstream/results.json

# 4. Run stock purs 0.15.17 baseline
node tests/upstream/run_upstream.mjs --compiler /opt/homebrew/bin/purs --suite all --jobs 8
```
