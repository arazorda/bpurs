# `tests/compat/phase3/` — Phase 3A/3B/3C PureScript `0.15.17` Compatibility Suite

Self-contained, Prelude-free (or minimal-Prim) PureScript `0.15.17` compatibility fixtures pre-verified against local `/opt/homebrew/bin/purs 0.15.17`, Node, and Bun, covering `PLAN.md` §5.2, §5.3, §5.4, §7 (Phases 3A–3C), and §8.

## Suites (24 fixture directories, 53 compile cases, 76 total checks)

### 1. `3a_types/` — Core Type System & Multiset Rows (9 fixtures, 18 cases, 24 checks)
- `skolem_escape_kinds/`: `EscapedSkolem` across type-level and kind-level (`forall k (a :: k).`, `KindOnly (f :: k -> Type)`) scopes.
- `skolem_identity/`: positive alpha-equivalence (`forall a. a -> a` vs `forall b. b -> b`) and nested shadowed `forall a.`; negative distinct-skolem & same-name shadowed-skolem unification (`TypesDoNotUnify`).
- `polykind_let_gen/`: `PolykindGeneralizationLet` (`let`/`where` polymorphic kind generalization across `Type`, `Symbol`, and `Row Type`, plus outer kind capture).
- `higher_rank_subsumption/`: `ConstrainedTypeUnified` prohibiting dictionary insertion under function arguments and record fields (`Subsumption.hs`).
- `undersaturated_synonym/`: `PartiallyAppliedSynonym` in type signatures and higher-kinded positions.
- `typed_hole_and_wildcards/`: `?help` (`HoleInferredType`), type wildcard `_` (`WildcardInferredType`) vs VTA wildcard `@_` (zero warnings).
- `multiset_rows/`: stable duplicate label ordering (`(a :: Int, a :: String)` != `(a :: String, a :: Int)`), open/shared tails, polymorphic row kinds (`Row Symbol`, `Row (Type -> Type)`), lone-surrogate row labels (`"\xD800"`, `"\xDC00"`).
- `poly_rec_and_let_gen/`: explicitly typed polymorphic recursion (`Nested a`) + local `let`/`where` generalization; negative unannotated recursive group constraint (`CannotGeneralizeRecursiveFunction`).
- `vta_class_and_ctor/`: constructor VTAs (`Box @Int`, `Pair @Int @_`, `Wrap @String`), visible-forall & kinded visible binders, class-head/class-member VTAs.

### 2. `3b_solver/` — Constraint Solver, Coercible & Deriving (10 fixtures, 25 cases, 34 checks)
- `fundep_closure_before_output/`: `C Int Boolean` vs `instance C Int String | i -> o` commits on input `i` and reports `TypesDoNotUnify` on output mismatch (not `NoInstanceFound`).
- `chain_skolem_unknown/`: `InstanceChainSkolemUnknownMatch` (`Same t t "Y"` against rigid `t` and `Int` yields `Unknown` and blocks fallthrough to `else`, while unrelated instances still resolve).
- `chain_commit_no_fallback/`: post-commitment prerequisite failure (`Helper Int`) does NOT fall through to `else instance`, while `Apart` head falls through.
- `empty_fundep_determinant/`: `class Default a | -> a` (positive inference + negative output mismatch).
- `orphan_and_overlap/`: `OrphanInstance` across 3 modules + `OverlappingInstances`.
- `prim_row_and_rowlist/`: `Prim.Row.Cons` (forward/reverse), `Lacks` (pos + neg), `Union` reverse subtraction from right end with duplicates, `Nub` first-occurrence wins (pos + neg), `Prim.RowList.RowToList` UTF-16 code-unit order (`"😀"` < `"\xE000"`).
- `prim_symbol_and_int/`: `Prim.Symbol.Compare` UTF-16 order (pos + neg), `Prim.Symbol.Cons` Unicode code point, `Prim.Symbol.Append` forward + reverse left/right, `Prim.Int.Add`/`Mul`/`Compare`/`ToString` (including negative ints), `Prim.Boolean`, `Prim.Ordering`, plus compiler-solved `Data.Symbol.IsSymbol` & `Data.Reflectable.Reflectable`.
- `prim_typeerror_warn_fail/`: `Prim.TypeError.Fail` (`NoInstanceFound`) and `Prim.TypeError.Warn` (`UserDefinedWarning`).
- `coercible_and_roles/`: `Prim.Coerce.Coercible`, `type role` (`phantom`/`nominal`), `coerce :: Array (Maybe Age) -> Array (Maybe Int)`, row coercions, higher-kinded partial ctors, single-step recursive newtype wrap/unwrap; negative hidden constructor (`NoInstanceFound`), nominal foreign data (`TypesDoNotUnify`), nominal role (`TypesDoNotUnify`), infinite recursive newtype (`PossiblyInfiniteCoercibleInstance`).
- `deriving_and_newtype/`: `derive instance` (`Eq`, `Ord`, `Functor`, `Generic`, `Newtype`) + `derive newtype instance` (including higher-kinded trailing param eta-reduction); negative `MissingNewtypeSuperclassInstance` warning and `InvalidNewtypeInstance` trailing-parameter error.

### 3. `3c_runtime_lint/` — Runtime, Exhaustiveness, Lint & CoreFn (5 fixtures, 10 cases, 18 checks)
- `tco_mut_rec/`: 100,000-call 2-way, 2-arg accumulator, and 3-way mutual TCO passing on Node & Bun + separate arity-mismatch expected stack-overflow case (`RangeError` on V8/Node).
- `lazy_init_recursive_dict/`: guarded `$runtime_lazy` recursive `Eff` `Functor`/`Apply`/`Applicative`/`Bind` dictionary initialization succeeding + forced cycle throwing `ReferenceError` on Node & Bun.
- `partial_exhaustiveness/`: non-exhaustive match without `Partial` (`NoInstanceFound`), redundant pattern (`OverlappingPattern`), guards + `Partial` runtime check.
- `general_and_unused_lint/`: `UnusedName`, `ShadowedName`, `MissingTypeDeclaration`, `MissingKindDeclaration`, `UnusedExplicitImport`, `UnusedDctorExplicitImport`, plus dedicated positive check verifying coercion-only constructor import (`Age(Age)`) produces zero warnings.
- `corefn_backend_es/`: `--codegen corefn` CoreFn schema verification, `--codegen js` Node+Bun runtime check, and pinned `purs-backend-es` build + Node/Bun execution (when `tests/oracles/.vendor/` is installed).

## Running

```bash
# Default self-check against stock purs 0.15.17 (runs on both node and bun):
node tests/oracles/check_phase3.mjs --suite all
bun  tests/oracles/check_phase3.mjs --suite all

# Individual sub-suites and JSON output:
node tests/oracles/check_phase3.mjs --suite 3a
node tests/oracles/check_phase3.mjs --suite 3b
node tests/oracles/check_phase3.mjs --suite 3c --json

# Differential check for a candidate compiler (e.g., bpurs):
node tests/oracles/check_phase3.mjs --compiler /path/to/bpurs --suite all
```
