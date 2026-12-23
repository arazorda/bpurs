# `bpurs` — Architecture & Implementation Plan

> A clean-room, ultra-fast, low-memory, small-binary PureScript compiler written in **blood-ml** (targeting **Blood 0.0.20+**), designed for **100% compatibility with latest PureScript (`0.15.17`) projects** and **state-of-the-art JavaScript code generation**—matching `purs-backend-es` first, then surpassing it with type-directed optimizations.

---

## 1. Mission, Targets & Non-Goals

### Core Goals
1. **The fastest PureScript compiler ever built**: beat GHC `purs 0.15.17` (and `purs` + Node.js `purs-backend-es`) across clean compile time, incremental compile time, peak RSS, CPU usage, and binary size.
2. **100% PureScript project compatibility**: any valid PureScript project that compiles and runs on latest PureScript (`0.15.17`, including Spago projects and real-world ecosystems like `prelude`, `aff`, `halogen`, `argonaut`, `spago`) compiles cleanly with `bpurs` and behaves identically at runtime.
3. **Zero tie-in to Haskell's internals**: we do *not* mirror GHC `purs`'s `mtl` monad stacks, lazy structures, Haskell `serialise` `externs.cbor` hot path, or mandatory `corefn.json` round-trips.
4. **Best-in-class JS output**:
   * **Tier 1:** Match `purescript-backend-optimizer` / `purs-backend-es` optimizations directly inside the native compiler (no separate Node/V8 pass).
   * **Tier 2:** Surpass `purs-backend-es` using full static type, row, role, and escape information preserved in our Typed Core IR.

### Quantitative Targets (vs. GHC `purs 0.15.17` + `purs-backend-es`)
| Metric | GHC `purs` (+ `purs-backend-es`) | `bpurs` Target |
|---|---|---|
| Clean build speed (200–500 modules) | ~15–60 s (+ 5–20 s `purs-backend-es`) | **10–50× faster** (~0.5–2 s) |
| Incremental rebuild (1 module body edit) | ~1–4 s (often rebuilds dependents) | **<50 ms** (interface-hash cutoff) |
| No-op incremental check | ~0.5–2 s | **<15 ms** |
| Peak RSS (500 modules) | 1.5–6 GB (GC + retained ASTs) | **<150–250 MB** (phase-drop arenas) |
| Distributable binary size | ~80–120 MB (+ Node/V8 for backend-es) | **~2–6 MB** single native binary (libc only) |
| Generated JS perf & bundle size | Baseline (`purs-backend-es`) | **Parity in Tier 1; 15–40%+ faster / smaller in Tier 2** |

### Explicit Non-Goals (Day 1)
* **No `externs.cbor` on the hot path**: `bpurs` uses its own flat binary module interface format (`.psmi` via Blood `bind.Pack`).
* **No mandatory `corefn.json`**: `--codegen corefn` is strictly opt-in for external backends (`purerl`, etc.), never serialized/deserialized during normal JS compilation.
* **No legacy CommonJS FFI (`<= 0.14`)**: ESM (`0.15+`) FFI only.
* **No `purs bundle`** (deprecated in `0.15`); instead we offer an optional native `--bundle --entry` whole-program ES bundler/optimizer in Phase 5.

---

## 2. Platform Ground Truth: Blood `0.0.20` & `blood-ml`

Every architectural choice respects the verified properties and limits of stock Blood `0.0.20` and `blood-ml` (documented in `/Users/givigelashvili/Development/mlblood/FUTURE.md` and `/Users/givigelashvili/Development/mlblood/LIMITS.md`):

### Strengths We Exploit
* **Zero GC, zero hidden reference counting**: 24-byte `{ ptr, len, cap }` buffers; `str` stores ≤23 bytes inline; deterministic drops with no GC pauses.
* **Compiler-friendly `std` primitives**: `std.arena.Arena<Id, T>`, `SlabArena`, `@derive(std.SoA)`, `std.IdSet`, `std.Worklist`, `std.BitSet`, `std.simd.u8x16`/`u8x32`, `std.hash.Blake3`/`WyHash`/`Xxh64`, `std.bytes.Bytes`, `bind.Pack`, `std.sys.Fs.mmap_ro_os`, `std.tasks.PoolTasks`, `std.sync.Atomic`, `std.sync.CachePadded`, `std.sync.Channel`, `std.json`, `std.sys.Net`/`Poll`/`Process`.
* **Native LLVM backend + profiling**: `blood build --release --opt 3|z --lto full --pgo`, `--asan`/`--tsan`/`--ubsan`, `blood profile --lines --alloc --heap-live --static --against`, `blood bench`, `@overflow(wrap)`, `@inline`/`@cold`, `@budget(max_heap_allocs: 0)`.
* **Tiny binaries**: `blood-ml` (transpiler + formatter + converter + LSP) is 1.8 MB linking only `/usr/lib/libSystem.B.dylib`.

### Hard Constraints & Engineering Rules
1. **Pre-alpha compiler (`0.0.20`, no stability before 1.0, ownership soundness gaps, experimental Windows)**:
   * Pin Blood versions in CI; run sanitizer builds (`--asan`/`--tsan`/`--ubsan`) on every milestone; isolate OS/std hooks in `bpurs_base`.
2. **No stored capturing closures (Rule 15), no `dyn` traits, no associated types, no HKTs**:
   * Never port Haskell monads or closure-based traversals/backtracking.
   * Use explicit mutable context structs (`mut ctx : CheckCtx`), flat `enum` worklists/frames, and an **undo-trail stack** for speculative unification & instance-chain matching.
   * Use inline direct callbacks (`f : a -> b fails e`) only where Blood supports callback effect polymorphism.
3. **No guaranteed tail-call optimization (TCO) & stack-overflow risk**:
   * Real PureScript programs have deeply nested rows (`Cons ...` with hundreds of fields), large generated tables, and deep type-level recursion.
   * Use named `loop go(...) = ...` for tail loops and explicit heap worklist stacks (`Vec Frame`) for deep tree/type traversals.
4. **No recursive Blood enums for IRs & strict hidden-clone avoidance**:
   * Blood recursive enum cells allocate uniquely owned heap nodes and deep-copy on `.clone()`.
   * `Vec.get`, `Map.get`, `OrderedMap.get`, `std.json.Value.get`, and untyped `s[a..b]` **clone** on hit.
   * **Rule**: Every IR node lives in a flat `std.arena.Arena<Id, T>` referenced by `u32` IDs; always use `get_view`/`at_view`/`v[i]`/`: view str`; enforce zero-alloc hot paths with `@budget(max_heap_allocs: 0)` test wrappers.
5. **190-level resolve depth limit & release overflow checks**:
   * Never emit giant `else if` chains; use `case` or lookup tables.
   * Blood keeps integer overflow checks in `--release`; annotate hashers, SIMD scanners, bitsets, and proven-safe index loops with `@overflow(wrap)`.
6. **Stdlib gaps required specifically for PureScript (built in `bpurs_base`)**:
   * **Unicode `GeneralCategory`**: Blood `std.text` lacks full `Lu/Ll/Lt/Lm/Lo/Nd/Nl/No/Sm/Sc/Sk/So/Pc/Pd/Ps/Pe/Pi/Pf/Po/Zs` classification needed by PureScript's lexer → build a compressed 2-stage `const` lookup table (~10 KB) generated from `UnicodeData.txt`.
   * **`PsString` (UTF-16 with lone surrogates)**: Blood `str` enforces valid UTF-8, while PureScript strings/symbols are UTF-16 code-unit sequences allowing unpaired surrogates (`"\xD800"`), with `Prim.Symbol.Compare` defined over UTF-16 code units → interned `PsStrId` backed by a UTF-8 fast path + slow `Vec u16` side table for unpaired surrogates + exact UTF-16 comparator.
   * **Arbitrary-precision signed `BigInt`**: Required for `Int` literal range checks (including `-2147483648`), type-level `Prim.Int` (`Add`, `Mul`, `Compare`, `ToString`), and numeric literals → `data BigInt = Small i64 | Big { neg : bool, limbs : Vec u64 }` (zero-alloc fast path for 99.99% of values).
   * **Glob matcher**: Haskell-compatible globbing (`**`, `*`, `?`, `[...]`, exclusions) on top of `pkg/walk` or `std.sys.Fs`.
7. **`blood-ml` scaling at 50k–120k LOC**:
   * Organize `bpurs` as a **Blood workspace** of small, decoupled packages so incremental translation and Blood's content-addressed checks remain sub-second.
   * Benchmark `blood-ml` translation latency early; parallelize/cache unchanged `.mbl` files in `blood-ml` if workspace translation exceeds ~200 ms.

---

## 3. Workspace & Package Architecture

```
bpurs/
├── workspace.blood
├── PLAN.md
├── pkg/
│   ├── bpurs_base/       # SymId interner, PsString, BigInt, Unicode table, Span, Arena/SliceRange, Glob, Diagnostics
│   ├── bpurs_syntax/     # SIMD lexer, exact 0.15 CST layout state machine, parser, CST arena
│   ├── bpurs_resolve/    # Module graph, imports/exports, value+type fixities, desugaring, ESM FFI export scanner
│   ├── bpurs_typecheck/  # SCCs, PolyKinds, Union-Find + undo trail, Rank-N, multiset rows, instances, Prim.*, Roles/Coerce, derive, exhaustiveness
│   ├── bpurs_core/       # Typed Core IR (ANF + join points + types + purity/escape lattice), .psmi binary cache (bind.Pack)
│   ├── bpurs_opt/        # Tier 1 (purs-backend-es parity) + Tier 2 (type-directed JS opts) + whole-program pass
│   ├── bpurs_js/         # Zero-alloc Bytes ESM emitter, TDZ ordering, JS escaping, VLQ v3 sourcemaps, optional corefn.json
│   ├── bpurs_driver/     # PoolTasks parallel parse, interface-hash cutoff, lock-free dynamic DAG scheduler, async I/O
│   └── bpurs_cli/        # Drop-in `purs` CLI (--version, compile, graph, --json-errors), Phase 5 ide/docs/repl
└── tests/
    ├── compat/           # Official purescript passing/failing/warning corpus harness
    ├── registry/         # PureScript Registry parse & build corpus scripts
    └── bench/            # Compile-time, RSS, binary-size, and V8/JSC JS runtime benchmarks
```

---

## 4. End-to-End Pipeline & Memory Lifecycle

```
.purs source files (std.sys.Fs.mmap_ro_os / Bytes)
  │
  │  [Stage 1: Embarrassingly parallel across all cores via PoolTasks]
  │  SIMD ASCII fast-path lexer + exact CST layout + CST parser
  ▼
CST Arena (u32 IDs, 8B Spans, SliceRanges) ───────▶ DROP immediately after lowering
  │
  │  [Stage 2: Module header graph + interface-hash incremental check]
  │  Fast skip via blake3/wyhash over (source, FFI exports, transitive dep hashes)
  ▼
Resolved AST Arena (imports/exports/fixities/desugaring) ──▶ DROP after typecheck
  │
  │  [Stage 3: Dynamic lock-free DAG scheduler via CachePadded<Atomic> in-degree]
  │  Typecheck + Prim solvers + Derive + Exhaustiveness
  ▼
Typed Core IR (ANF + Join Points + Static Types + Purity/Escape Lattice)
  │
  ├─▶ Emit compact .psmi binary module interface (bind.Pack):
  │     • Canonical API hash (types/exports/classes/instances/roles/fixities)
  │     • Unfolding hash (inlineable Typed Core summaries for --release)
  │     • Compact ModSummary stays resident in RAM for downstream modules
  │
  │  [Stage 4: Pipelined optimizer & async emission while downstream modules check]
  ▼
Optimizer (Tier 1: purs-backend-es parity → Tier 2: type-directed opts)
  │                                                         ──▶ DROP module Core/Opt arenas
  ▼
Direct std.bytes.Bytes Emitter
  ├─▶ Per-module ESM: output/<Mod>/{index.js, foreign.js, index.js.map}
  ├─▶ Optional: --codegen corefn (output/<Mod>/corefn.json)
  └─▶ Optional: --bundle --entry Main.main (whole-program single-file ESM)
```

### Concrete Data-Oriented Layout Rules
1. **Zero per-node `Vec` allocations**: A Blood `Vec` is 24 bytes + a heap allocation. Every variable-length child list (function args, case branches, record fields, row entries, type args) is stored in a shared arena pool (`Vec TypeId`, `Vec ExprId`, etc.), and AST/Type/Core nodes store only `SliceRange { start : u32, len : u32 }` (**8 bytes, `Copy`**).
2. **Compact fixed-width IDs**: `SymId(u32)`, `PsStrId(u32)`, `ModId(u32)`, `ExprId(u32)`, `TypeId(u32)`, `CoreId(u32)`, `TyVarId(u32)`, `Span { start : u32, end : u32 }` (8 bytes). Line/column coordinates are computed lazily via binary search on a per-file `Vec u32` newline table **only** when formatting a diagnostic or emitting a source map.
3. **Contention-free string interning**: Stage 1 workers use thread-local interners during parallel lex/parse, merged into a single read-only global interner before Stage 3 (or sharded by hash prefix), giving O(1) `u32` equality everywhere with zero lock contention.
4. **Phase-drop RSS bound**: Peak memory is `O(worker_threads × single_module_arenas + compact_ModSummaries)` instead of `O(whole_project_ASTs)`.
5. **Monomorphization discipline for binary size**: Keep generic container/algorithm instantiations tight (store raw `u32` internally in shared data structures rather than duplicating heavy generic algorithms across dozens of distinct newtype wrappers) and track binary sections with `size` / `blood profile`.

---

## 5. Deep Dive: Full PureScript `0.15.17` Compatibility

### 5.1 Lexer, CST Layout & Parser
* **SIMD Lexer**: Borrow source bytes once (`let b : [u8] = src`). Scan ASCII whitespace, comments, string interiors, identifiers, and newline offsets with `std.simd.u8x16`/`u8x32` (`load_slice`, `in_range`, `bitmask`); branch to `@cold` slow path only on `b >= 0x80` or escapes.
* **Exact Offside Layout State Machine**: Port PureScript `0.15`'s exact layout stack (`LytRoot`, `LytLet`, `LytLetStmt`, `LytWhere`, `LytOf`, `LytDo`, `LytAdo`, `LytCase`, `LytCaseBinders`, `LytCaseGuard`, `LytIf`, `LytThen`, `LytProperty`, `LytForall`, `LytDeclLhs`, `LytDeclGuard`, `in` unwinding, `|` guards vs ADT constructors, `,` in multi-scrutinee `case`, `::` inside `case`/`if`, comment trivia preservation).
* **Full Syntax Coverage**: Qualified `M.do`/`M.ado`, record puns & nested record updates `{ r { a = 1, b { c = 2 } } }`, wildcard sections `_.foo.bar`, `as`-patterns, visible kind/type signatures, `type role`, `derive [newtype] instance`, `instance ... else instance ...`, separate value & type operator fixity tables (including imported/re-exported fixities and unary `-` precedence).
* **Number & String Fidelity**: Exact `Int` 32-bit range validation (including `-2147483648` edge case), underscore separators, hex ints, IEEE-754 `f64` round-trip preservation, triple-quoted strings, char escapes, and unpaired UTF-16 surrogates in `PsString`.

### 5.2 Typechecker, Constraint Solver & Linter (The Critical Path)
Designed from the ground up for speed *and* exact `0.15.17` semantics:

1. **SCC Dependency Analysis**: Tarjan SCC over type declarations (checking synonym cycles, grouping mutually recursive data/classes/synonyms) and value declarations (generalization boundaries; explicit signatures permit polymorphic recursion).
2. **PolyKinds & Kind Inference**: Generalized kind signatures (`forall k. k -> Type`), kind variables, kind unification using the same flat Union-Find + undo trail as types.
3. **Flat Union-Find + Undo Trail**:
   * `Vec VarState` (`Unbound { level : u32, kind : TypeId } | Link TypeId`) + `Vec TrailEntry` for O(1) snapshot/rollback during speculative matching (instance chains, subsumption, row matching)—**zero cloning of substitution maps**.
4. **Bidirectional Rank-N Type Checking & Subsumption**:
   * Deep skolemization, skolem-escape checking via binding levels (fast O(1) level check instead of full free-var scans where possible!), deep instantiation, `forall` ordering/visibility.
5. **Multiset Row Polymorphism**:
   * PureScript rows allow **duplicate labels** (`(a :: Int, a :: String)` is valid; distinct labels are unordered, duplicate labels preserve order).
   * Store row labels sorted by `SymId` (preserving relative order for identical `SymId`s) so row unification is an **O(n + m) linear merge** rather than quadratic search.
6. **Indexed Typeclass Solver, Functional Dependencies & Instance Chains**:
   * **Head-constructor discrimination tree**: Index in-scope instances by `(ClassId, HeadCtorTag)` + wildcard bucket → O(1) candidate retrieval instead of GHC `purs`'s linear scans.
   * **3-valued matching (`Match | Apart | Unknown`) for `else` chains**: If an earlier arm returns `Unknown` due to unsolved unification variables, **defer** the constraint rather than falling through to `else`.
   * **Fundeps**: Track covering sets and trigger bidirectional improvement + re-queuing of waiting constraints when unification variables resolve.
   * **Ground constraint memoization**: Cache solved ground dictionaries per module (`Eq Int`, `Show String`, repeated `Row.Cons` / `Symbol.Append`).
   * Orphan & overlap checks matching `0.15.17`.
7. **Built-in `Prim.*` Solvers**:
   * `Prim.Row`: `Cons`, `Lacks`, `Union`, `Nub` (respecting multiset duplicate labels!).
   * `Prim.RowList`: `RowToList` (canonical UTF-16 label sort order!).
   * `Prim.Symbol`: `Append`, `Compare` (UTF-16 code-unit order!), `Cons` (solving in all fundep directions!).
   * `Prim.Int`: `Add`, `Mul`, `Compare`, `ToString` (arbitrary-precision `BigInt`!).
   * `Prim.TypeError`: `Fail`, `Warn` (custom structured `Doc` error/warning rendering).
   * `Prim.Coerce`: `Coercible` + **Role Inference** (`nominal`, `representational`, `phantom` fixed-point solver, `type role` annotations, newtype constructor visibility enforcement).
8. **Deriving, Holes, Recursion & Exhaustiveness**:
   * `derive instance` (`Eq`, `Eq1`, `Ord`, `Ord1`, `Functor`, `Generic`, `Newtype`) and `derive newtype instance` (arbitrary classes, eta-reduction, superclass/fundep handling).
   * Typed holes (`?hole`) reporting inferred type + in-scope candidates; type wildcards (`_`).
   * Strict value-recursion checker (`checkRecursion`: reject unguarded `x = x` / strict let cycles).
   * Maranget pattern-match exhaustiveness & redundancy checker with `Partial` constraint awareness.

### 5.3 Spago & Ecosystem Drop-In Surface
* **CLI flags**: `--version` (report `0.15.17` compat string or `--purs-version` shim for Spago checks), `compile` (globs, `-o/--output`, `--sourcemaps`, `--json-errors`, `--codegen`, plus bpurs-native `--dev`, `--release`, `--bundle`, `--entry`, `--directives`), `graph` (exact module dependency JSON).
* **Output layout**: `output/<ModuleName>/{index.js, foreign.js, index.js.map}` + `.psmi` cache.
* **FFI `.js` verification**: Lightweight ESM scanner checking `export` declarations against `foreign import`s (missing export errors, unused export warnings).
* **Phase 5 tooling**: `ide server`/`client` (reusing live in-memory arenas over `std.sys.Net`/`Poll` + `pkg/fuzzy` for sub-10 ms queries), `docs`, `repl` (via `std.sys.Process` + Node/Bun), `hierarchy`.

---

## 6. Deep Dive: Typed Core IR & JS Optimizer

### 6.1 Typed Core IR Design
Unlike `purs`'s untyped `CoreFn`, `bpurs` lowers directly from the typechecker into **Typed Core**:
* **ANF / Direct-Style with Join Points**: Simplifies inlining, CSE, loopification, and flat JS statement emission without nested IIFEs.
* **Preserved Static Metadata**: Every binder and expression retains its `TypeId` (including closed vs. open row types, `Int` vs. `Number`, enum ADT tags, `newtype` vs. `data`, `Role` info), **arity**, and **escape status** (`LocalOnly`, `ModuleInternal`, `EscapesToForeignOrUnsafe`).
* **Purity & Effect Lattice** (critical for soundness under aggressive optimization):
  * `PureTotal`: provably terminating, no side effects (literals, constructors, primitive ops, pure projections) → freely hoist, CSE, DCE, duplicate if cheap.
  * `PureMayDiverge`: pure PureScript function that may bottom out (`unsafeCrashWith`, infinite recursion) → under Fast-and-Loose semantics (matching `purs-backend-es`), eligible for DCE when unused, never duplicated inside loops without cost check.
  * `OpaqueForeign`: `foreign import` without a purity/inline directive, `unsafePerformEffect`, `Debug.Trace` → **optimization barrier**: never duplicate, never drop if evaluated strictly, never reorder across other opaque calls.
  * `EffectThunk` / `StThunk`: `Effect a` / `ST r a` computation → fuses sequentially (`bind`/`pure`/`map`/`apply`/`whileE`/`forE`) into imperative JS blocks while preserving exact execution order!

### 6.2 FFI Boundary ABI Contract
At every `foreign import` call, `unsafeCoerce` site, and exported JS boundary (unless specialized internal workers are called directly by another PureScript module):
* `Effect a` ↔ `() => a`
* `FnN` / `EffectFnN` ↔ `(a0, ..., aN) => r`
* Curried `a -> b -> c` ↔ `a => b => c`
* `Record` ↔ plain JS object with exact property keys
* `Array` ↔ JS `Array`
* `Int` ↔ 32-bit signed integer (`| 0` wraparound)
* `Number` ↔ IEEE-754 `f64`
* `String` ↔ JS UTF-16 string; `Char` ↔ 1-code-unit string; `Boolean` ↔ `bool`; `Unit` ↔ `undefined`
* `newtype` ↔ erased inner representation (required by `Safe.Coerce` and `unsafeCoerce`)
* *Strict compatibility guard*: Any ADT/type marked `EscapesToForeignOrUnsafe` keeps uniform, FFI-safe representation; representation transforms (Tier 2) apply only where statically proven safe (or cross a zero-cost boundary adapter when needed).

### 6.3 Compilation Modes
* **`--dev` (instant iteration)**: Minimal local cleanup + newtype erasure + basic TCO; `.psmi` stores API hash only so editing a function body never invalidates dependents.
* **`--release` (default production, per-module ESM)**: Full Tier 1 (`purs-backend-es` parity) + safe cross-module Tier 2 using `.psmi` Typed Core unfoldings.
* **`--bundle --entry Main.main` (maximum JS performance)**: Whole-program reachability, cross-module monomorphization & dead-dict-field stripping, full Tier 2 representation opts across the closed world, emitting a single tree-shaken ESM file.

### 6.4 Tier 1 Passes (Matching `purs-backend-es`)
1. **Newtype & `Coerce` Complete Erasure**: Erase all newtype constructors/matches and `coerce` to identity.
2. **NbE-Style Partial Evaluation, Constant Folding & Inlining**:
   * Normalize known pure applications, beta-reduce, fold primitive ops (`Int`/`Number`/`String`/`Boolean`), fold known-constructor `case` branches, inline small/single-use bindings and cross-module `.psmi` unfoldings, and honor `-- @inline` directives (`always`, `never`, `arity=N`, `export`).
3. **Arity Analysis & Worker/Wrapper Uncurrying**:
   * Emit uncurried fast workers (`foo$3(a, b, c)`) and saturate all known calls (intra- and cross-module via `.psmi` arity info); keep thin curried wrappers (`a => b => c => foo$3(a, b, c)`) only when exported or partially applied, and DCE unused wrappers.
4. **Typeclass Dictionary Specialization & Devirtualization**:
   * Inline concrete dictionaries (`Eq`, `Ord`, `Semiring`, `Ring`, `Functor`, `Applicative`, `Monad`, `Foldable`, `Semigroup`), eliminate dictionary object allocations, and specialize hot polymorphic combinators (`map`, `foldl`, `traverse`, `bind`).
5. **`Effect` & `ST` Fusion + `STRef` Unboxing**:
   * Collapse chains of `Effect`/`ST` `bind`/`pure`/`map`/`apply`/`untilE`/`whileE`/`forE`/`foreachE` into flat imperative JS statements (`const x = f(); const y = g(x); ...`), unboxing local `STRef`s from `{ value: x }` into plain JS `let x` locals.
6. **Join-Point Loopification & TCO**:
   * Compile self-tail-recursive functions and `MonadRec.tailRec` (`Loop`/`Done`) directly to `while (true)` loops.
7. **Fast-and-Loose Purity-Safe DCE & Lambda Hoisting**:
   * Remove dead local bindings, unused dict fields, dead branches, and hoist non-capturing closures to module top level.
8. **Clean Modern ESM Emission + TDZ Safety + Source Maps**:
   * Topological ordering of intra-module bindings to prevent JS `const` Temporal Dead Zone crashes; integer tags for constructors; direct `std.bytes.Bytes` emission + VLQ v3 source maps.

### 6.5 Tier 2 Passes (Surpassing `purs-backend-es` Using Static Types)
1. **Static Closed-Row Record Updates (Eliminate Object Spread)**:
   * When `{ r { x = 1 } }` has a statically known closed row `{ a :: Int, b :: String, x :: Int }`, emit `{ a: r.a, b: r.b, x: 1 }` instead of `{ ...r, x: 1 }`—eliminating V8's slow generic `CopyDataProperties` spread loop. Fall back to `{ ...r, x: 1 }` only for open polymorphic rows.
2. **Enum ADTs → Raw SMI Integers**:
   * Nullary-only ADTs (`Ordering`, `Day`, finite state tags) compile to raw integers `0, 1, 2` (zero heap allocations, single-instruction `===` and jump-table `switch`).
3. **Escape-Safe Nullable `Maybe` Unboxing**:
   * When `Maybe T` has a statically non-nullable `T` (`Int`, `Number`, `String`, `Boolean`, `Record`, `Array`, non-nullable ADT) and does not escape to polymorphic/opaque FFI or `unsafeCoerce`: `Nothing` → `undefined`, `Just x` → `x` (zero object allocation!).
4. **Constructed Product Result (CPR) & Scalar Replacement (SROA)**:
   * Eliminate per-iteration `Tuple`/`Step`/`Either` allocations inside loops and local workers by carrying fields in flat JS `let` variables (massive speedup for `tailRec`, `StateT`, `ExceptT`, parsers, `foldM`).
5. **Optimal Maranget Decision Trees + Flat Control Flow**:
   * Compile multi-column pattern matches into minimum-test decision trees with shared join points (labeled blocks / `break`), avoiding nested IIFEs `(() => { ... })()` and redundant property reads.
6. **V8 / JSC Hidden-Class (Shape) Consistency & `Int32` (`| 0`) Propagation**:
   * Emit monomorphic object shapes (verified by V8 + JSC benchmarks, not guesswork) and propagate static `Int` ranges to drop redundant `| 0` ops while keeping every `Int` in V8's unboxed SMI path.
7. **Whole-Program Bundle Mode (`--bundle --entry`)**:
   * Closed-world reachability, cross-module monomorphization, dead export/wrapper removal, and single-file ESM output in one native Blood pass.

---

## 7. Verification, Oracles & Benchmarks

Local tools already available on this machine for continuous oracle testing:
* `purs 0.15.17` (`/opt/homebrew/bin/purs`)
* `spago` (`/opt/homebrew/bin/spago`)
* `node` (V8) & `bun` (JavaScriptCore)

### Continuous Compatibility Gates
| Gate | Oracle / Corpus | Pass Criterion |
|---|---|---|
| **Gate 1 (Syntax)** | Entire PureScript Registry + `purs graph` | 100% parse parity; byte-identical module dependency graph |
| **Gate 2 (Typechecker)** | Official `purescript` compiler test suite (`passing`, `failing`, `warning`) | 100% passing tests accepted; 100% failing tests rejected with matching error category |
| **Gate 3 (Runtime + FFI)** | `prelude`, `effect`, `aff`, `argonaut`, `codec`, `routing-duplex`, `halogen`, `spago` test suites | 100% tests pass on both Node (V8) and Bun (JSC) under `--dev`, `--release`, and `--bundle` |
| **Gate 4 (Perf & Size)** | `blood profile --against`, `/usr/bin/time -l`, `blood bench`, V8/JSC JS benchmarks | Meet RSS, compile-time, binary-size, and JS runtime targets with zero-alloc `@budget` tests green |

---

## 8. Phased Execution Roadmap

### Phase 0 — Foundation, Workspace & Scale Validation (1–2 weeks)
* Initialize Blood workspace + `blood-ml` build/test/CI pipeline (including `--asan`/`--tsan` checks and release binary-size baseline with `--opt 3|z --lto full`).
* Implement `bpurs_base`: `SymId` interner, `PsString` (UTF-8 + UTF-16 surrogates), `BigInt` (`Small i64`), compressed Unicode `GeneralCategory` table, `Span` + newline table, `Arena` + `SliceRange` helpers, `Glob`.
* Stress-test `blood-ml` translation latency on synthetic multi-package workspaces; fix any scaling bottlenecks in `blood-ml` early.

### Phase 1 — SIMD CST Lexer, Exact Layout Machine, Parser & `purs graph` (3–5 weeks)
* Build `bpurs_syntax` + minimal `bpurs_driver` (parallel parse via `PoolTasks`) + `bpurs graph`.
* **Exit Gate:** Parse 100% of the PureScript Registry with zero divergences vs. `purs 0.15.17`.

### Phase 2 — Name Resolution, Fixities, Desugaring, FFI Scanner & `.psmi` Cache (3–4 weeks)
* Build `bpurs_resolve` (imports/exports, value & type operator fixities, `do`/`ado`/record/section desugaring, minimal ESM FFI `export` scanner) and initial `.psmi` `bind.Pack` codec.
* **Exit Gate:** Resolve & desugar 100% of the PureScript Registry; validate FFI export checks against `purs`.

### Phase 3 — Typechecker, Constraint Solver, `Prim.*`, Derive & Exhaustiveness (8–14 weeks)
* Build `bpurs_typecheck` incrementally:
  1. SCCs + PolyKinds + basic HM unification (Union-Find + undo trail)
  2. Bidirectional Rank-N subsumption + type synonyms + multiset rows
  3. Typeclasses + head-constructor index + fundeps + 3-valued `else` instance chains
  4. `Prim.Row`, `Prim.RowList`, `Prim.Symbol`, `Prim.Int`, `Prim.TypeError`, `Prim.Coerce` + Role inference
  5. `derive` / `derive newtype`, typed holes, strict value-recursion check, Maranget exhaustiveness + `Partial`
* **Exit Gate:** Official `purescript` compiler test suite (`passing`, `failing`, `warning`) passes.

### Phase 4 — Typed Core, Tier 1 Optimizer (`purs-backend-es` Parity) & ESM Emitter (4–6 weeks)
* Build `bpurs_core`, `bpurs_opt` (Tier 1), `bpurs_js` (direct `Bytes` ESM emitter, TDZ ordering, VLQ v3 sourcemaps), full dynamic DAG scheduler + interface-hash incremental cutoff, and drop-in Spago CLI (`compile`, `--json-errors`, `--version`).
* **Exit Gate:** Real-world ecosystem test suites (`prelude`, `aff`, `argonaut`, `halogen`, `spago`) compile via Spago and pass on Node & Bun; JS output matches `purs-backend-es` performance.

### Phase 5 — Tier 2 Type-Directed JS Opts, `--bundle`, Perf Tuning & Tooling (4–6 weeks)
* Land Tier 2 passes (closed-row record updates, enum SMI ints, escape-safe nullable `Maybe` unboxing, CPR/SROA, decision trees, V8/JSC shape tuning, `Int32` propagation) + `--bundle --entry`.
* Profile and optimize the compiler itself (SIMD tuning, PGO `--pgo`, `@budget` locks, binary size tuning).
* Add `ide server` (live-arena incremental queries), `docs`, `repl`, `hierarchy`, and opt-in `--codegen corefn`.

---

## 9. Specific Questions for Architecture Review

When reviewing this plan, please focus critically on:
1. **Typechecker & `0.15.17` semantic traps**: Which subtle interactions (e.g., PolyKinds + fundeps + instance chains + `Coercible` roles + multiset duplicate row labels + `derive newtype` + wildcards/holes) are most likely to cause architectural rework if the IR/unifier isn't shaped for them from day 1?
2. **Tier 2 JS representation safety**: Where could enum SMI ints, nullable `Maybe` unboxing, closed-row record updates, or CPR/SROA silently break real PureScript code using `unsafeCoerce`, `Variant`, `Foreign`, `Data.Generic.Rep`, polymorphic FFI, or `Effect.Unsafe`? How should the escape/representation boundary be formally specified?
3. **`.psmi` unfolding invalidation & incremental builds**: What is the cleanest split between API hash and unfolding hash so `--dev` stays <50 ms while `--release` still gets full cross-module specialization without cascading full rebuilds?
4. **Concurrency & memory architecture in Blood**: Are there hidden contention, lifetime/view, or monomorphization-bloat traps in the proposed arena + `SliceRange` + `PoolTasks` + sharded interner design?
5. **Phase ordering & de-risking**: Are any dependencies between phases inverted (e.g., should Typed Core / simple JS emission land earlier alongside Phase 3 so runtime tests can execute during typechecker development)?
