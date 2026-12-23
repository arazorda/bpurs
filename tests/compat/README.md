# `tests/compat/` — Phase 1 & Phase 2 PureScript `0.15.17` Compatibility Suites

Prelude-free PureScript `0.15.17` compatibility fixtures pre-verified against local `/opt/homebrew/bin/purs 0.15.17`, covering PLAN.md §5.1, §5.5, §6.2, §7 (Phases 1 & 2), and §8.

## Suites

### 1. `frontend/` — Phase 1 Adversarial Frontend, Graph, FFI & Resolution Suite (40 fixtures)
- **`syntax/` (16 fixtures)**: attached `derive (Eq)`/`derive (Eq1)` coexisting with standalone instances, attached `derive newtype` rejection, VTAs (`@Type`, `@_`, `forall @a.`, kinded visible binders, `@_` vs `_` warning contrast), ambiguous `do`/`ado`/guard prefixes + qualified `M.do`/`M.ado`, class-head row vs kind lookahead, complex offside layout (`LytLet`, `LytLetStmt`, `LytWhere`, `LytOf`, `LytCaseGuard`, `LytIf`/`LytThen`, `LytDo`, `LytAdo`, `in` unwinding), shebangs + CRLF + bare CR + tabs in comments/strings, literal tab whitespace rejection (`U+0009`), Unicode 17.0.0 `Ll`/`Lo` identifiers + exact 1-indexed Unicode code-point columns (`CST/Positions.hs`), unassigned Unicode 17.0.0 rejection (`U+16ED4`), lone-surrogate strings (`\xD800`/`\xDC00`/`\xDFFF`), `-2147483648` in patterns/types vs expression `IntOutOfRange`, record puns & nested updates & wildcard sections (`_.a.c.d`), `type role` + `else instance` + `as`-patterns + method signatures, value & type fixities + unary `-`.
- **`graph/` (6 fixtures)**: header-only parsing ignoring body parse error (`rc=0`), duplicate module (`graph` `rc=0` vs `compile` `DuplicateModule`), `CycleInModules` (`rc=1`, stderr), `--source-globs-file` + `-x`/`--exclude-files`, `+RTS ... -RTS` flags ignored, `--json-errors` stdout/stderr stream split.
- **`ffi/` (9 fixtures)**: valid ESM named exports, target-gated missing FFI (`--codegen js` fails `MissingFFIModule` while `--codegen corefn,docs` succeeds!), `MissingFFIImplementations`, `UnusedFFIImplementations`, `UnnecessaryFFIModule`, CommonJS `exports.foo` (`DeprecatedFFICommonJSModule`), CommonJS `module.exports` (`DeprecatedFFICommonJSModule`), mixed ESM+CJS (`UnsupportedFFICommonJSExports`), unrecognized ES2022 JS syntax boundary (`rc=0`).
- **`resolve/` (9 fixtures)**: `UnknownImport`, `UnknownName`, `ScopeConflict` (ambiguous open imports), `DuplicateExportRef`/`DuplicateImportRef`/`DuplicateSelectiveImport`, `hiding` + `as Alias` + module re-exports, hidden data constructors (`UnknownImportDataConstructor`), value vs type operator fixity separation, `NonAssociativeError`, `MixedAssociativityError`.

### 2. `abi/` — Phase 2 Canonical JS ABI & `#__PURE__` Tree-Shaking Suite (4 fixtures)
- **`canonical_adt_newtype/`**: handwritten JS `consumer.mjs` asserting `Just.create`, `instanceof Just`, `.value0`, `Pair.create`, singleton `Nothing.value === returnedNothing`, newtype identity fn `Age(42) === 42` with `Age.create === undefined`, and mixed ESM imports (direct, re-export, FFI).
- **`record_updates/`**: closed-row and open-row record updates asserting immutability, `__proto__` (no `Object.prototype` pollution), `constructor`, own enumerable getters, computed/unicode keys, and nested open-row updates.
- **`primops_and_recognition/`**: Prelude-free local `Data.Semiring`/`Data.Ring`/`Data.Int.Bits`/`Data.HeytingAlgebra` triggering stock `Inliner.hs` PrimOps: `((2147483647 * 2147483647) | 0) === 0`, saturated `zshr (-8) 0 === -8` vs higher-order `Data.Int.Bits.zshr (-8) 0 === 4294967288`, short-circuit `&&`/`||` vs higher-order Booleans.
- **`pure_tree_shaking/`**: `bun build --minify` tree-shaking assertion verifying `/* #__PURE__ */` eliminates 12 dead top-level pure values/constructors/dictionaries (`0` dead markers, minified bundle `<= 256B`), plus sensitivity control proving stripping `/* #__PURE__ */` causes >= 5× bloat and leaks dead markers.

## Running

```bash
# Default self-check against stock purs 0.15.17 (runs on both node and bun):
node tests/oracles/check_frontend.mjs --suite all
bun  tests/oracles/check_frontend.mjs --suite all

# Test a candidate compiler (e.g., bpurs) differentially against stock purs 0.15.17:
node tests/oracles/check_frontend.mjs --compiler /path/to/bpurs --suite all

# Include 360-module corpus graph parity (requires tests/oracles/setup.sh):
node tests/oracles/check_frontend.mjs --compiler /path/to/bpurs --suite all --corpus
```
