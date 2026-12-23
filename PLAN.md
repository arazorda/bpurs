# `bpurs` — Architecture & Implementation Plan (Rev 2)

> A clean-room, ultra-fast, low-memory, small-binary PureScript compiler written in **blood-ml** (targeting **Blood 0.0.20+**), engineered for **100% compatibility with PureScript `0.15.17` projects** and **state-of-the-art JavaScript code generation**—establishing a reference-compatible executable baseline first, matching `purs-backend-es` in Tier 1, and surpassing it with formally verified, type-directed optimizations in Tier 2.

---

## 1. Mission, Compatibility Contract & Measurable Targets

### 1.1 Core Goals
1. **The fastest PureScript compiler ever built**: beat stock GHC `purs 0.15.17` (and `purs` + Node.js `purs-backend-es`) on clean build time, incremental build time, peak RSS, CPU usage, and binary size.
2. **100% PureScript `0.15.17` project compatibility**: any valid PureScript project that compiles and executes on stock `purs 0.15.17` compiles cleanly with `bpurs` and behaves identically at runtime.
3. **Zero tie-in to Haskell's internal architecture**: we do *not* mirror GHC `purs`'s `mtl` monad stacks, lazy thunks, or Haskell `serialise` `externs.cbor`. Native compilation uses our own compiler-owned binary interface format (`.psmi`) and avoids unnecessary JSON/CBOR serialization on the native hot path.
4. **Tiered JS optimization**:
   * **Baseline (Phase 2–3C)**: Reference-compatible ESM JS emitted directly from pre-optimization Elaborated IR, validated continuously against stock `purs 0.15.17`.
   * **Tier 1 (Phase 5)**: Match `purescript-backend-optimizer` / `purs-backend-es` natively inside the compiler (no separate Node/V8 pass).
   * **Tier 2 (Phase 6)**: Surpass `purs-backend-es` with formally verified, region-scoped representation & allocation optimizations that respect PureScript's exact FFI and coercion semantics.

### 1.2 Compatibility Contract & Oracles
* **Behavioral oracle**: **Stock PureScript `0.15.17`** is the authoritative oracle for language acceptance, error/warning semantics, and observable runtime behavior.
* **Optimization & performance oracle**: **Pinned `purs-backend-es`** (`aristanetworks/purescript-backend-optimizer`) is the oracle for Tier 1 optimization coverage and runtime speed/bundle size.
* **When `purs` and `purs-backend-es` disagree**: `purescript-backend-optimizer` explicitly operates under *Fast and Loose* semantics (assuming purity and totality, treating some evaluation-order/bottom differences as undefined). **Default `bpurs` builds prioritize `0.15.17` compatibility.** Transformations that relax observable behavior for unsafe code, divergence, exceptions, or evaluation order require explicit opt-in flags (e.g., `--fast-and-loose` / `--int-tags`) with clearly documented semantics.
* **Public JS ABI vs. language semantics**:
  * Every exported binding, `foreign import` call, `unsafeCoerce` site, and cross-module boundary without a proven specialized contract uses the **Canonical JS ABI** (§6.2).
  * Observable unsafe behavior (`Effect.Unsafe.unsafePerformEffect`, `Debug.Trace`, `Foreign`, `Variant`, `unsafeCoerce`, exceptions, and non-termination) is modeled explicitly via independent effect/provenance analyses (§6.3) so default builds never silently miscompile real-world PureScript packages.

### 1.3 Verified Local Baselines & Measurement Matrix
Verified on this machine before Phase 0:
* Stock `purs`: `0.15.17` (`/opt/homebrew/bin/purs`), binary size **148,715,584 bytes (~142 MiB)**.
* `spago`: `1.0.6` (`/opt/homebrew/bin/spago`).
* Runtimes: `node` (V8) and `bun` (JavaScriptCore).
* Reference `blood-ml` binary (transpiler + formatter + converter + LSP): **~1.78 MiB**, linking only `/usr/lib/libSystem.B.dylib`.
* `purs-backend-es`: **not yet installed on `PATH`**—will be pinned and installed reproducibly in Phase 0A along with its `backend-es/test-snapshots` corpus.

All performance and size targets below are **engineering hypotheses to be measured** against pinned workloads in Phase 0A, separating:
* **Native `bpurs compile`** vs. **Spago-compatible `bpurs compile --codegen corefn,docs,js,sourcemaps`**
* **Cold filesystem** vs. **warm filesystem** vs. **persistent daemon/watch process**
* **Edit classes**: no-op, private-body-only, interface-changing, instance-changing, role-changing, and FFI-only
* **Worker counts**: 1, 2, 4, 8, and `N_cores`
* **Metrics**: wall time, CPU time, peak RSS (`/usr/bin/time -l`), total bytes allocated & buffer copies (`blood profile --alloc`), output bytes written, stripped binary sections (`--opt 3`, `--opt z`, `--lto full`, `--pgo`), and generated JS startup, steady-state throughput, allocations, and minified+gzipped size on V8 and JSC.

| Metric | Reference Baseline | `bpurs` Target (Hypothesis) |
|---|---|---|
| Clean build (200–500 modules, native mode) | Measured in Phase 0A (`purs` + `purs-backend-es`) | 10–50× faster wall time |
| Incremental edit (private body, native mode) | Measured in Phase 0A | <50 ms warm process / minimal downstream work |
| No-op check | Measured in Phase 0A | <15 ms persistent daemon; bounded fresh-process stat/manifest check |
| Peak RSS (500 modules) | Measured in Phase 0A (typically 1.5–6 GB) | <150–250 MB (explicitly budgeted across all stores, §4.3) |
| Stripped native binary size | ~142 MiB (`purs`) + Node/V8 (`backend-es`) | ~2–8 MiB single native binary (libc only) |
| Generated JS perf & size | `purs-backend-es` baseline | Parity in Phase 5 (Tier 1); measurable wins per pass in Phase 6 (Tier 2) |

### 1.4 Explicit Non-Goals
* **No `externs.cbor` on the hot path**: `bpurs` owns `.psmi` (§4.5).
* **No legacy CommonJS FFI (`<= 0.14`)**: ESM (`0.15+`) only; recognized CommonJS FFI constructs produce compatibility diagnostics matching `0.15.17`.
* **No `purs bundle`** (deprecated in `0.15`). Whole-program JS bundling is explicitly deferred to an independent milestone (Phase 7) because full JS ESM bundling (external npm imports, side effects, circular ESM edges, dynamic imports, live bindings, `import.meta`) is a separate problem from PureScript compilation.

---

## 2. Platform Ground Truth: Blood `0.0.20` & `blood-ml`

Verified against stock Blood `0.0.20`, `blood guide` (`ownership`, `concurrency`, `perf`, `bytes`, `traps`), `/Users/givigelashvili/Development/mlblood/FUTURE.md`, and `/Users/givigelashvili/Development/mlblood/LIMITS.md`:

### 2.1 Capabilities We Leverage
* **Zero GC, zero hidden RC**: 24-byte `{ ptr, len, cap }` buffers; `str` stores ≤23 bytes inline; deterministic drops.
* **Stdlib building blocks**: `std.arena.Arena<Id, T>`, `SlabArena`, `@derive(std.SoA)`, `std.IdSet`, `std.Worklist`, `std.BitSet`, `std.simd.u8x16`/`u8x32`, `std.hash.Blake3`/`WyHash`/`Xxh64`, `std.bytes.Bytes`, `bind.Pack`, `std.tasks.PoolTasks`, `std.sync.Atomic`, `std.sync.CachePadded`, `std.sync.Channel`, `std.json`, `std.sys.Fs`/`Net`/`Poll`/`Process`.
* **Build & profiling tooling**: `blood build --release --opt 3|z --lto full --pgo`, `--asan`/`--tsan`/`--ubsan`, `blood profile --lines --alloc --heap-live --static --against`, `blood bench`, `@overflow(wrap)`, `@inline`/`@cold`, `@budget(...)`.

### 2.2 Hard Constraints & Architectural Rules
1. **Pre-alpha stability & safety**: Blood `0.0.20` has no stability guarantee before 1.0, upstream accepts issues but no external PRs, Windows is experimental, and the ownership checker has known soundness gaps.
   * *Rule:* Pin exact Blood version in CI; run `--asan`/`--tsan`/`--ubsan` suites continuously; wrap OS/std boundaries cleanly in `bpurs_base`.
2. **No stored capturing closures (Rule 15), no `dyn` traits, no associated types, no HKTs**:
   * *Rule:* Explicit mutable context structs, flat `enum` worklists/frames, explicit undo-trail stacks for speculative work, and inline direct callbacks (`f : a -> b fails e`) only at call sites.
3. **No guaranteed TCO & stack-overflow hazards**:
   * *Rule:* Use named `loop go(...)` for tail loops and explicit heap worklist stacks (`Vec Frame`) for AST, type, row, and Core traversals. Enforce explicit compiler recursion/depth budgets (§4.6).
4. **Ownership & borrow-checker architecture** (critical in Blood `0.0.20`):
   * An outstanding `view` into an arena blocks mutation of that arena → **copy small `Copy` descriptors/IDs** out of arenas before mutating or recursing.
   * **Split `CheckCtx` into disjoint arena stores** (e.g., `types`, `metas`, `rows`, `constraints`, `evidence`, `trail`, `diags`) so borrowing one store does not block mutating another.
   * **Separate immutable input arenas from mutable output arenas** for every transformation pass (`CST -> AST`, `AST -> Elaborated`, `Elaborated -> TypedCore`, `TypedCore -> TypedCore'`).
   * **Never retain borrowed source slices (`view str`) inside long-lived summaries** (`ModSummary`, `.psmi`).
   * **Never rely on `mmap_ro_os` for live user-edited files** without a safe snapshot policy (concurrent editor writes cause SIGBUS/torn reads); default to bounded `Fs.read` into owned `Bytes` buffers and reserve `mmap_ro_os` strictly for immutable/locked cache files or verified read-only snapshots.
   * **Every `fork` handle must be joined on all paths** (including error paths), and channel cancellation must explicitly close channels so no worker hangs. Account for explicit synchronization costs in `Shared`/channels.
   * **Hidden-clone discipline**: `Vec.get`, `Map.get`, `OrderedMap.get`, `std.json.Value.get`, and untyped `s[a..b]` clone on hit → use `get_view`/`at_view`/`v[i]`/`: view str`. Because allocation counters are thread-local and `@budget` inhibits inlining, run `@budget(max_heap_allocs: 0)` checks on private test wrappers *inside worker threads* as well as single-threaded tests.
5. **190-level resolve depth limit & `@overflow(wrap)` safety**:
   * Never emit deep `else if` chains; use `case` and lookup tables.
   * Apply `@overflow(wrap)` **only** to hashers, SIMD scanners, and bitsets—**never** to arena offsets, lengths, `SliceRange` arithmetic, or bounds/narrowing logic (where Blood's checked arithmetic + explicit checked `u64 -> u32` narrowing catch bugs immediately).
6. **Typed IDs vs. monomorphization bloat**:
   * Do **not** abandon typed IDs globally. Keep typed IDs (`ExprId`, `TypeId`, `CoreId`, etc.) at API boundaries, and back large non-generic algorithms/containers with shared `u32` core implementations behind thin `@inline` typed wrappers. Audit symbol sizes regularly with `size`/`blood profile`.
7. **`blood-ml` workspace translation behavior**:
   * Per `/Users/givigelashvili/Development/mlblood/FUTURE.md:273`, `blood-ml` translates every workspace member together. Splitting packages gives clean architectural boundaries and Blood incremental check speed, but **does not automatically make `blood-ml` translation incremental**. Benchmark `blood-ml` translation latency in Phase 0B and add hash-skipped/parallel file translation to `blood-ml` if workspace translation exceeds ~200 ms.
8. **PureScript-specific stdlib primitives (built in `bpurs_base`)**:
   * **Unicode `GeneralCategory`**: compact 2-stage `const` lookup table (~10 KB) generated from `UnicodeData.txt` covering `Lu/Ll/Lt/Lm/Lo/Nd/Nl/No/Sm/Sc/Sk/So/Pc/Pd/Ps/Pe/Pi/Pf/Po/Zs` + exact PureScript lexer classification rules.
   * **`PsString` (UTF-16 + lone surrogates)**: interned `PsStrId` with UTF-8 fast path for valid scalar sequences + slow `Vec u16` table for unpaired surrogates; exposes **both** exact UTF-16 code-unit ordering (for `Prim.Symbol.Compare` & `RowToList`) **and** Unicode scalar-value decoding (for `Prim.Symbol.Cons` & reverse `Prim.Symbol.Append`!).
   * **Arbitrary-precision signed `BigInt`**: `data BigInt = Small i64 | Big { neg : bool, limbs : Vec u64 }` (zero-alloc fast path for `i64`-range integers; full exact arithmetic for `Prim.Int` and literal checks).
   * **Glob matcher**: Haskell `Glob`-compatible matching (`**`, `*`, `?`, `[...]`, `--exclude-files`, `--source-globs-file`).

---

## 3. Workspace & Package Layout

```
bpurs/
├── workspace.blood
├── PLAN.md
├── pkg/
│   ├── bpurs_base/       # Interners, PsString, BigInt, Unicode table, Span+SourceId, Arena+SliceScratch, Glob, PrimOps table, Diagnostics
│   ├── bpurs_syntax/     # Header parser, SIMD lexer, exact 0.15.17 CST layout machine, transactional CST parser
│   ├── bpurs_resolve/    # Module graph, imports/exports, value+type fixities, desugaring, 3-way ESM FFI scanner
│   ├── bpurs_typecheck/  # SCCs, PolyKinds, transactional Unifier, Rank-N, multiset rows, constraint solver, Prim.*, Coercible, derive, compat exhaustiveness, unused-import lint
│   ├── bpurs_elab/       # Pre-optimization Elaborated IR, runtime laziness/init analysis, baseline ESM emitter, CoreFn & Docs adapters
│   ├── bpurs_cache/      # .psmi versioned sectioned binary format (bind.Pack), 6-fingerprint invalidation, atomic publication
│   ├── bpurs_core/       # Optimized Typed Core IR (ANF + join points + orthogonal effect/rep analyses + IR verifier)
│   ├── bpurs_opt/        # Phase 5 Tier 1 (purs-backend-es parity) + Phase 6 Tier 2 (verified representation opts & CPR/SROA)
│   ├── bpurs_js/         # Direct Bytes ESM emitter, TDZ/lazy-init codegen, JS escaping, VLQ v3 sourcemaps
│   ├── bpurs_driver/     # Incremental discovery, manifest check, coordinator-owned DAG + byte-budgeted worker pool
│   └── bpurs_cli/        # Drop-in `purs` CLI (compile, graph, --version, Spago flags/streams), Phase 7 bundler/ide/docs/repl
└── tests/
    ├── oracles/          # Pinned purs 0.15.17, purs-backend-es, spago 1.0.6, package-set harnesses
    ├── compat/           # Official purescript passing/failing/warning + adversarial regression suite
    ├── incremental/      # Randomized incremental == clean equivalence fuzzer
    └── bench/            # Compile-time, RSS, binary-size, and V8/JSC runtime benchmarks
```

---

## 4. End-to-End Pipeline, Memory Budget & Caching

### 4.1 Incremental-First Pipeline Architecture
To guarantee fast no-op builds and bounded peak RSS, **do not full-parse every file up front**:

```text
1. Discover files (globs, --source-globs-file, --exclude-files) & load previous build manifest
                    ↓
2. Identify changed source, FFI, and compiler/mode configuration (source + foreign + artifact fingerprints)
                    ↓
3. Header-parse ONLY changed modules (module name + imports) and update dependency DAG
                    ↓
4. Load required .psmi interface summaries lazily (header/API sections only in --dev; add consumed unfolding sections in --release)
                    ↓
5. Coordinator-owned DAG with byte-budgeted bounded worker queue (admission control by active bytes AND worker count)
                    ↓
6. Per ready module (disjoint arenas, immutable in -> mutable out):
     Full CST parse → Resolve & Fixities → Typecheck & Compat Exhaustiveness
     → Elaborated IR & Runtime Init Analysis → Unused-Import Lint
     → Freeze .psmi (semantic, ABI, and optimization-fact fingerprints)
     → Optional adapters (corefn.json / docs.json if requested by --codegen)
     → Emit JS (Baseline from Elaborated IR in --dev; OR Typed Core → Tier 1/2 Opt → JS in --release)
     → Atomic write outputs → DROP all module arenas (CST, AST, CheckCtx, Elab, Core, Opt)
```

* **Scheduling**: Start with a **coordinator-owned DAG + bounded worker queue** (`PoolTasks` + explicit work/result `Channel`s). This guarantees clean failure propagation, cancellation, deterministic diagnostic ordering, and byte-budgeted memory reclamation. Only move to lock-free atomic scheduling if profiling proves coordinator contention.

### 4.2 Arena, `SliceRange` & Interner Contracts
1. **`SliceRange` construction protocol (no nested interleaving)**:
   * Appending parent and nested child lists (e.g., `f (g a b) (h c d)`) into one shared pool would interleave elements.
   * **Contract**: Every arena exposing `SliceRange { start : u32, len : u32 }` provides a reusable **scratch stack with marks (`mark() -> u32`, `push(id)`, `commit(mark) -> SliceRange`)** that copies the contiguous slice from scratch into the pool upon commit (or reserves a known-length contiguous region directly). All `u64 -> u32` narrowings are bounds-checked (never wrapping).
2. **Spans with explicit file ownership**:
   * `Span { start : u32, end : u32 }` (8 bytes) is strictly local to a module/file; cross-module spans carry `FullSpan { source : SourceId, span : Span }` (12 bytes). Line/column coordinates are computed lazily via binary search on a per-file `Vec u32` line-start table.
3. **Interner architecture (no frozen global merge barrier)**:
   * PureScript compilation synthesizes new names during desugaring, dictionary generation, and `Prim.Symbol.Append`—a frozen global interner cannot serve those phases.
   * **Contract**:
     * Small immutable `const` table for keywords & `Prim`/well-known built-ins.
     * **Module-local interners** on the hot path (zero cross-thread contention, dropped when the module finishes!).
     * **Stable external identities** (`(ModPath, Namespace, CanonicalName)`) for exported symbols.
     * Separately owned **shared interface string store** for promoted `ModSummary` strings.
     * **Deterministic serialization**: persistent hashes and `.psmi` records hash canonical UTF-8/UTF-16 string contents, **never** process-local interner IDs.

### 4.3 Explicit Peak-RSS Accounting
Every RSS budget measurement accounts for **all** live memory simultaneously:
1. Active source file snapshots & FFI buffers (bounded by byte admission budget).
2. Module-local & promoted interface string stores.
3. Resident `ModSummary` interfaces + lazily loaded `.psmi` unfolding sections.
4. Active per-worker typechecking scratch space, disjoint arenas, and undo trails.
5. Optimizer worklists & bounded inlining expansion.
6. Pending `std.bytes.Bytes` output buffers & in-flight writes.
7. Worker thread stacks & retained `Vec`/`Bytes` pool capacity (explicitly trimmed/reused between modules).

### 4.4 `.psmi` Binary Interface & 6-Fingerprint Invalidation
`bind.Pack` is the serialization primitive inside a **versioned, independently readable sectioned container** (fixed header + section table + checksums + atomic temp-file rename + corruption fallback to full recompile).

| Fingerprint | Contents | Invalidation Scope |
|---|---|---|
| **1. Source** | Source bytes + frontend-affecting flags | Reparse & recheck module |
| **2. Semantic Interface** | Exported schemes, kinds, synonyms, data/newtype constructor visibility, roles, classes, instances, chains, fixities, re-export identities, and **transitive instance/re-export closure** | Recheck affected dependents |
| **3. Runtime ABI** | Exported JS identifiers, worker signatures/arities, constructor encoding, dictionary layout, calling conventions | Regenerate affected consumers |
| **4. Optimization Facts** | Per-binding unfolding, arity, effect/representation summaries, specialization facts (tracking private helper deps) | Re-optimize **only consumers that recorded reading a changed fact** |
| **5. Foreign** | Complete foreign JS file bytes + FFI validation mode | Revalidate & re-emit (wider invalidation if foreign facts were consumed) |
| **6. Artifacts** | Compiler/schema version, target mode (`--dev`/`--release`), directives, codegen flags, sourcemap/comment/prefix options | Regenerate requested output files |

* **Fresh-process `--dev` rule**: `--dev` MUST write the full **Semantic Interface + Runtime ABI payload** to `.psmi` (not just hashes) so fresh compiler invocations recheck only edited modules without recompiling unchanged dependencies.
* **Transitive unfolding tracking**: Every module records the exact set of `(DepMod, BindingId, OptFactHash)` entries it consumed during optimization. If `A.f` inlines into `B.g` and `B.g` inlines into `C.h`, changing `A.f` re-optimizes `B`, recomputes `B.g`'s optimization fact hash, and re-optimizes `C` *if and only if* `B.g`'s published fact changed.

### 4.5 Explicit Compiler Resource Budgets
Hard, configurable safeguards against pathological inputs (never unbounded stack or exponential blowup):
* Max CST/AST/type nesting depth & lookahead backtrack budget.
* Instance-solver depth, recursion fuel, and backtracking step limit.
* Unfolding size cap, per-callsite inlining fuel, specialization count cap, and code-growth multiplier cap.
* Exhaustiveness uncovered-case search cap (matching stock `purs`'s bounded search).
* Byte-based worker admission ceiling.

---

## 5. Deep Dive: Full PureScript `0.15.17` Frontend & Type System

### 5.1 Lexer, CST Layout, Parser & `0.15.17` Syntax Coverage
* **Header parser**: Fast partial CST header parser matching `purs graph` semantics (module name, imports, duplicate-module & cycle detection).
* **SIMD Lexer**: Borrow `[u8]` once; scan ASCII whitespace, comments, identifiers, string interiors, and newline offsets with `std.simd.u8x16`/`u8x32`; `@cold` slow path for `>= 0x80` Unicode classification, escapes, shebangs, CRLF, bare CR, and tabs.
* **Exact `0.15.17` CST Layout Machine & Transactional Parser**:
  * Full layout stack (`LytRoot`, `LytLet`, `LytLetStmt`, `LytWhere`, `LytOf`, `LytDo`, `LytAdo`, `LytCase`, `LytCaseBinders`, `LytCaseGuard`, `LytIf`, `LytThen`, `LytProperty`, `LytForall`, `LytDeclLhs`, `LytDeclGuard`, `in` unwinding, comment trivia).
  * **Transactional parser checkpoints + arena rollback** for the unbounded-lookahead productions documented in `Parser.y` (ambiguous binder/expression prefixes in `do`/`ado`/guards; parenthesized class-head arguments distinguishing row syntax from kind annotations).
  * **Full `0.15.17` syntax**:
    * **Attached deriving clauses** (`data T = ... derive (Eq, Ord)` — coexisting with standalone instances, special `Generic`/`Newtype` handling, rejecting attached `derive newtype`).
    * **Visible type applications**: `@Type`, `@_`, `forall @a.`, kinded visible binders, constructor & class-member VTAs.
    * Separate value & type operator fixity tables (imported/re-exported fixities, unary `-` precedence), qualified `M.do`/`M.ado`, record puns & nested updates, wildcard sections `_.foo.bar`, `as`-patterns, class/instance method signatures, anonymous instances & generated instance names, type-level negative integers, partially applied type synonyms, `type role`, `instance ... else instance ...`, exact numeric literals & `PsString` surrogates.

### 5.2 Type-System Invariants (Day-One Representation)
Represent all of the following distinctly from day one inside disjoint `CheckCtx` arenas:
1. **Flexible metavariables**: `{ kind : TypeId, level : u32, state : Unbound | Link TypeId, rank : u8 }`.
2. **Rigid skolems**: `{ scope : ScopeId, name : SymId, kind : TypeId }`.
3. **Explicitly bound variables**: `{ name : SymId, kind : TypeId, visibility : Invisible | Visible }` preserving exact binder order.
4. **Type application vs. Kind application** (distinct IR nodes!).
5. **Constraints, dictionary evidence terms, and unresolved evidence holes**.
6. **Type synonym definitions & instantiated expansions** (preserving synonym provenance for diagnostics, partial-application checks, and cycle detection).
7. **Kinded empty rows & row tails**.

Key typechecker invariants:
* **Skolem escape validation**: Keep a **complete escape-validation pass** across types, kinds, nested binders, and elaborated expressions (a scalar level check alone is insufficient for PolyKinds).
* **Exact PureScript subsumption (`Subsumption.hs`)**: Distinguish subsumption that may insert dictionary applications from subsumption under function components and record fields where dictionary insertion is **prohibited**.
* **Generalization & recursion**: Match PureScript's local binding generalization rules, explicitly typed polymorphic recursion, and rejection of inferred recursive groups with unresolved generalized constraints.
* **Transactional speculative unification**:
  * Snapshot is **O(1)**; rollback is **O(number of mutations since snapshot)**.
  * Trail **all** speculative mutations: union-find links, ranks, path compression, levels, kind updates, fresh metavariables, speculative arena high-water marks, evidence holes & dictionary assignments, deferred constraints & wakeup queues, diagnostics/warnings, and speculative memos.
  * Default to union-by-rank with limited path compression inside speculative transactions; benchmark whether trailed full path compression pays off.
* **Multiset Rows**:
  * Labels are arbitrary `PsString`s (including lone surrogates); interner IDs accelerate equality only and never define external order.
  * Support **shared row prefixes / chunked representation with lazy normalization & versioned caching** to avoid quadratic rebuilding across long `Cons` chains.
  * Open-row unification creates fresh shared tails with occurs checks and handles shared-tail unification explicitly.
  * `Union` is left-biased (reverse solving subtracts duplicate labels from the right end); `Nub` keeps first occurrence; partially known `Union`/`Lacks` emit residual constraints; all row ops work at arbitrary row kinds.

### 5.3 Dedicated Constraint-Solving Architecture
1. **6-Step Instance Resolution (preserving full chain order)**:
   1. **Candidate discovery** (output-sensitive index supporting nullary classes, wildcard heads, multiple determinants, kind arguments, and empty-determinant fundeps)
   2. **Directional head matching**
   3. **Apartness & repeated-variable consistency** (e.g. `Same t t "Y"` against rigid `t` and `Int` yields `Unknown` → defer, never fall through to `else`!)
   4. **Fundep covering-set closure** (bidirectional improvement + re-queuing dependent constraints)
   5. **Instance commitment** (once committed, a failing prerequisite **must fail**, never silently try the next `else` arm)
   6. **Unification & subgoal resolution**
2. **Orphan & overlap checks**: Covering-set-aware orphan checks (intersection of eligible modules across covering sets) and covering-set-aware apartness overlap checks.
3. **No unconditional per-module ground dictionary memoization**: Dictionary evidence depends on local givens, superclass projections, warning propagation, and instance scope. Only cache globally closed evidence proven free of contextual dependencies.
4. **Complete Compiler-Solved Constraint Set**:
   * `Prim.Row` (`Cons`, `Lacks`, `Union`, `Nub`), `Prim.RowList` (`RowToList` in UTF-16 order)
   * `Prim.Symbol` (`Append`, `Compare`, `Cons`):
     * `Compare` operates on **UTF-16 code units**.
     * `Cons` splits a **decoded Unicode code point** (not raw UTF-16 unit!).
     * Forward `Append` may combine lone surrogates; reverse `Append` operates on decodable text.
   * `Prim.Int` (`Add`, `Mul`, `Compare` with reflexivity/symmetry/transitivity and contextual numeric facts, `ToString`)
   * `Prim.Boolean`, `Prim.Ordering`, `Prim.Partial`
   * `Data.Symbol.IsSymbol` (generating runtime dictionaries)
   * `Data.Reflectable.Reflectable` (`Int`, `Symbol`, `Boolean`, `Ordering`)
   * `Prim.TypeError` (`Fail`, `Warn` with evidence propagation, custom `Doc` forms, and exact warning multiplicity)
5. **Dedicated `Coercible` Solver**:
   * Separate **given** and **wanted** constraints, canonicalization, inert sets, rewriting, and reprocessing when new givens arrive.
   * Handles higher-kinded partially applied constructors, nominal arguments under unknown constructors, representational decomposition, phantom arguments, nominal defaults for `foreign import data`, newtype constructor visibility across qualified/hiding/re-export imports, recursive newtype termination, and row coercions beyond ordinary tail unification.
   * **Unused-import linting runs AFTER typechecking** so constructors imported solely for `Coercible` evidence are recorded as used.
6. **Full Deriving Coverage**:
   * `Eq`, `Eq1`, `Ord`, `Ord1`, `Functor`, `Foldable`, `Traversable`, `Bifunctor`, `Bifoldable`, `Bitraversable`, `Contravariant`, `Profunctor`, `Generic`, `Newtype` (including variance-sensitive analysis and class selection), plus standalone `derive newtype instance`.

### 5.4 Phase-Correct Exhaustiveness & Three-Stage Recursion
* **Compatibility Exhaustiveness (during typechecking)**:
  * Runs *before* value inference on alternatives/guards to insert `Partial` constraints where required, lowers pattern guards afterward, and matches stock `purs`'s conservative redundancy rules and bounded uncovered-case search.
  * Kept strictly separate from backend decision-tree compilation in Phase 5/6.
* **Three-Stage Recursion & Initialization**:
  1. **SCC binding groups** for type inference & generalization.
  2. **Immediate-dependency analysis** rejecting statically invalid strict value cycles (`x = x`).
  3. **Runtime initialization analysis (`bpurs_elab`)**: delay/force analysis inserting **guarded memoized lazy initializers** (equivalent to `CoreFn/Laziness.hs`) wherever static declaration ordering cannot initialize mutually recursive bindings (including ordinary typeclass dictionaries such as `Effect`). Explicit initialization dependencies are preserved through Typed Core optimization, recomputed after inlining/specialization, and incorporate foreign JS ESM cycle edges.

### 5.5 Spago `1.0.6`, CLI & 3-Way FFI Compatibility
* **Spago CLI & Stream Contract**:
  * `--version` (`0.15.17`), `compile`, `graph`
  * `--codegen` comma-separated (`js`, `sourcemaps` [implicitly enables `js`], `corefn`, `docs`), `--json-errors`, `--source-globs-file`, `--exclude-files`, `--comments`, `--no-prefix`, `--verbose-errors`, `-o/--output`
  * Exact output streams: `compile --json-errors` → diagnostics on **stdout**; `graph --json-errors` → diagnostics on **stderr**, dependency graph JSON on **stdout**.
  * Emit ESM `package.json` (`{"type":"module"}`) in `output/`.
  * CoreFn (`corefn.json`) and Docs (`docs.json`) are **optional adapters lowered directly from pre-optimization Elaborated IR** (never reconstructed from optimized ANF) and land in Phase 3C so Spago `1.0.6` works drop-in without slowing down native `bpurs compile`.
* **3-Way ESM FFI Scanner**:
  * Returns **`Validated | DefinitelyInvalid | Unrecognized`**.
  * `DefinitelyInvalid`: recognized CommonJS (`exports.`, `module.exports`) or cleanly parsed ESM missing a required `foreign import` export.
  * `Unrecognized`: unparsed modern JS syntax falls back to copying `foreign.js` verbatim without false missing-export errors (matching `purs 0.15.17`), preserving exact bytes & module initialization side effects, and **never** inferring purity from an incomplete JS parser.

---

## 6. Deep Dive: Elaborated IR, Typed Core & JS Optimization

### 6.1 Two Distinct Backend IRs
1. **Elaborated IR (`bpurs_elab`) — Pre-Optimization**:
   * Retains full constructor metadata, comments, spans, re-exports, foreign declarations, binding groups, inferred types, dictionary evidence, and runtime initialization edges.
   * Powers: **Baseline ESM codegen** (Phase 2+), **CoreFn & Docs adapters** (Phase 3C), and serves as our internal correctness oracle for every optimization pass.
2. **Optimized Typed Core (`bpurs_core`) — ANF + Join Points**:
   * Lowers from Elaborated IR for Tier 1 & Tier 2 optimizations.
   * Carries an internal **IR verifier** checking type/representation agreement, binding scoping, join-point validity, and initialization invariants after every pass in debug/test builds.

### 6.2 Canonical JS ABI & Shared Primitive Semantics Table
* **Canonical JS ABI** (externally observable across separately compiled modules, `foreign import` boundaries, `unsafeCoerce` sites, and module exports):
  * `Effect a` ↔ `() => a`; `FnN` / `EffectFnN` ↔ `(a0, ..., aN) => r`; curried `a -> b` ↔ `a => b`
  * `Record` ↔ plain JS object with exact property keys & order; `Array` ↔ JS `Array`
  * `Int` ↔ JS number with exact `0.15.17` 32-bit semantics; `Number` ↔ IEEE-754 `f64`; `String` ↔ JS UTF-16; `Char` ↔ 1-code-unit string; `Boolean` ↔ `bool`; `Unit` ↔ `undefined`
  * `newtype` ↔ erased inner canonical representation
  * Baseline closed-row record updates emit direct object literals (already in stock `0.15.17`); open-row updates preserve stock own-property copy-loop semantics (testing `__proto__`, `constructor`, getters, proxies, computed labels, and nested updates against `0.15.17`).
* **Shared Primitive Semantics Table (`bpurs_base`)** — single source of truth used by *both* constant folding and JS emission:
  * **`Int` multiplication**: matches stock `purs` `(x * y) | 0` (NOT `Math.imul`! Verified in Node: `(2147483647 * 2147483647) | 0 === 0`, whereas `Math.imul(2147483647, 2147483647) === 1`).
  * **`0.15.17` bitshifts**: exact `zshr` behavior including `zshr (-8) 0`, `zshr (-8) 32`, and negative shift counts.
  * **Floating-point & division**: preserve `-0.0`, `NaN`, `±Infinity`, non-associativity, and `div`/`mod` edge cases.
  * Note: pointer-compressed V8 uses signed **31-bit** SMIs, so `Int` optimizations target eliminating provably redundant `| 0` ops without assuming every 32-bit `Int` stays an unboxed SMI.

### 6.3 Orthogonal Effect & Representation Analyses (Replacing Simple Escape/Purity Enums)

#### Independent Effect Dimensions
Never collapse calling convention, termination, and foreign uncertainty into one linear lattice. Track six orthogonal dimensions per expression/binding:
1. **Evaluation effects & exceptions**: pure vs. may throw vs. mutates local `ST` vs. arbitrary foreign side effects.
2. **Termination**: provably terminating vs. may diverge.
3. **Allocation & observable identity**: whether allocation identity (`===`) can be observed.
4. **External provenance & mutation**: PureScript-constructed immutable object vs. foreign/aliased/mutable object.
5. **Latent invocation behavior**: separate **creating** an `Effect`/`ST` thunk or closure from **executing** it (re-running a thunk must replay effects while preserving construction-time sharing!).
6. **Calling convention & physical representation**.

* **Rule**: Separate soundness proofs govern **removal (DCE)**, **duplication (inlining/CSE)**, **speculation (hoisting)**, and **reordering**. `-- @inline` directives control **profitability only**, never purity.

#### Canonical vs. Specialized Representation Analysis
Static types alone do **not** establish physical representation safety (`Variant`, `Foreign`, `unsafeCoerce`, polymorphic containers, `Generic.Rep`, and `coerce :: Array (Maybe Age) -> Array (Maybe Int)` all break naive type-driven unboxing).

* Every optimizable value has a **Canonical representation** (shared across module boundaries) and optional **Specialized representations** allowed strictly inside a **proven closed region** where all producers, consumers, aliases, and boundary conversions are known.
* **Mandatory invariants** (checked by the IR verifier):
  * Representation agreement at all control-flow joins, recursive calls, closure environments, dictionary boundaries, and coercion sites; unknown flows stay canonical.
  * **Representational equality (`Coercible` / newtypes) constrains physical layout**: if `A` and `B` are representationally equal across a live `coerce`, any container/wrapper layout must agree on both sides!
  * Boundary conversions are explicit IR ops (never assumed "zero-cost"—they may allocate or alter reference identity, so profitability & identity checks gate them).

### 6.4 Tier 1 Passes — Matching `purs-backend-es` (Phase 5)
Introduced one pass at a time behind differential tests against stock `0.15.17` and `purs-backend-es`'s snapshot corpus:
1. **Newtype & `Coerce` complete erasure** (type + role directed).
2. **Directive system**: `-- @inline` (`always`, `never`, `arity=N`, `export`), directive precedence, and dictionary-property directives.
3. **Partial evaluation, constant folding & higher-order fusion** (using the shared primitive semantics table + orthogonal effect proofs).
4. **Arity analysis & worker/wrapper uncurrying**: emit `f$N(...)` workers + curried wrappers for exports/partial apps; only fuse `f(a)(g())` → `f$2(a, g())` when `f(a)` is proven effect-free / closure-constructing only (or preserve explicit evaluation sequencing!).
5. **Dictionary specialization & devirtualization**: specialize concrete evidence identities while preserving local given evidence, superclass projections, and recursive dictionary semantics.
6. **`Effect` & `ST` fusion + uncurried `ST` + specialized foreign semantics**: flatten sequential `Effect`/`ST` binds/loops; unbox local `STRef`s **only** under proven non-escaping region & alias analysis (including closures).
7. **Self & mutually recursive TCO + join-point loopification**: emit `while (true)` loops with **fresh per-iteration bindings for closure-captured loop variables** and simultaneous parameter updates.
8. **Recursive binding initialization preservation**: recompute delay/force lazy initializers after inlining & specialization.
9. **Proof-gated DCE, CSE & lambda hoisting**.
10. **Modern ESM output**: string constructor tags by default (matching `purs-backend-es` default) + `--int-tags` opt-in, direct `std.bytes.Bytes` emission, VLQ v3 sourcemaps.

### 6.5 Tier 2 Passes — Surpassing `purs-backend-es` (Phase 6)
Each optimization ships individually with a formal verifier, adversarial tests, and measured V8/JSC + allocation evidence:
1. **Region-proven Enum SMI integers**: nullary ADTs → integers where all uses in the region agree and canonical singleton identity is restored if observable.
2. **Region-proven Nullable `Maybe` unboxing**: prove recursive sentinel exclusion for the *actual* payload representation (e.g., excluding `undefined` and nested unboxed `Maybe`) + representational-equality consistency under `coerce`.
3. **CPR / Scalar Replacement (SROA) on `Tuple`/`Step`/`Either`**: require complete use/alias analysis, preserve strict sub-evaluations, and materialize at escape points.
4. **Optimal Maranget Decision Trees + Flat Join-Point Control Flow**: minimize tag/field reads and eliminate nested IIFEs without changing compatibility exhaustiveness diagnostics.
5. **V8 / JSC Shape Consistency & Range-Proven `Int32` Cleanup**: empirically benchmarked on V8 + JSC; remove only provably redundant `| 0` conversions without breaking `(x * y) | 0` overflow semantics.

---

## 7. Phased Execution Roadmap & De-Risking

> Calendar durations are treated as engineering hypotheses to be refined after Phase 0A/0B measurements. **Key structural rule: execute generated JS early (Phase 2) so runtime semantics validate the typechecker continuously.**

| Phase | Scope & Deliverables | Hard Exit Gate |
|---|---|---|
| **0A — Oracles & Baselines** | Pin `purs 0.15.17`, install & pin `purs-backend-es` (+ `backend-es/test-snapshots`), pin `spago 1.0.6`, Blood `0.0.20`, and compatible package sets. Build automated differential & benchmark harness. Record measured baselines (compile time, RSS, binary size, JS perf). | Reproducible oracle harness & baseline numbers checked into `tests/bench/` |
| **0B — Blood & Core Spikes** | Build `bpurs_base` (`PsString`, `BigInt`, ~10 KB Unicode table, `Span+SourceId`, `Glob`, `PrimOps` table). Spike: `SliceRange` scratch-stack builder, transactional unifier with full trail, deterministic module-local + interface interner, `.psmi` sectioned codec, coordinator-owned byte-budgeted worker pool, Blood ownership & `blood-ml` workspace translation timing. | Pathological stress tests pass under `--asan`/`--tsan`; `@budget` hot paths green |
| **1 — Frontend** | Header parser, SIMD lexer, exact `0.15.17` CST layout machine + transactional parser (incl. attached `derive`, VTAs, lookahead), resolution, value+type fixities, desugaring, 3-way FFI scanner. | Header parity vs. `purs graph`; full-CST & resolution differential parity vs. `purs 0.15.17` on pinned package sets |
| **2 — Executable Vertical Slice** | Basic type inference, `bpurs_elab` (Elaborated IR), ADTs, records, closed-row updates, simple pattern matching, minimal baseline ESM emitter + FFI. | Small PureScript + FFI programs compile and match `purs 0.15.17` runtime output on Node & Bun |
| **3A — Core Type System** | SCCs, PolyKinds, kind/type app split, full skolem escape check, bidirectional Rank-N with exact `Subsumption.hs` rules, synonyms, multiset rows (lazy normalization), visible type applications, local generalization, polymorphic recursion. | Upstream `0.15.17` positive & negative type-system tests pass + execute |
| **3B — Evidence & Solvers** | 6-step instance solver, chains (`else`), fundeps, orphan/overlap checks, all `Prim.*`/`IsSymbol`/`Reflectable`/`Warn`/`Fail` solvers, dedicated inert-set `Coercible` + role inference, full variance-sensitive deriving + `derive newtype`. | Dictionary, superclass, coercion & deriving runtime tests match `0.15.17` |
| **3C — Full Compatibility & Spago** | Compatibility exhaustiveness (`Partial`), runtime lazy initialization (`CoreFn/Laziness.hs` equiv.), post-typecheck unused-import lint, Spago `1.0.6` CLI/streams, CoreFn & Docs output adapters over Elaborated IR. | Official `0.15.17` compiler test suite (`passing`/`failing`/`warning`) + real Spago ecosystem builds (`prelude`, `aff`, `argonaut`, `codec`, `halogen`, `spago`) pass on Node & Bun |
| **4 — Incremental & Parallel** | Full `.psmi` 6-fingerprint cache, transitive instance/re-export & consumer-fact invalidation, coordinator-owned byte-budgeted parallel DAG. | Randomized incremental equivalence fuzzer proves `incremental == clean` across all edit classes & worker counts |
| **5 — Tier 1 (`purs-backend-es` Parity)** | `bpurs_core` + IR verifier + orthogonal effect analysis + Tier 1 passes landed one by one (`@inline` directives, NbE/fusion, uncurrying, dict spec, `Effect`/`ST` + `STRef`, mutual TCO, lazy-init preservation, DCE, `--int-tags`). | Zero regressions on full `0.15.17` + ecosystem suites; matches `purs-backend-es` snapshot corpus & runtime benchmarks |
| **6 — Tier 2 (Surpassing `backend-es`)** | Canonical vs. Specialized representation analysis + verified enum SMI ints, nullable `Maybe` unboxing, CPR/SROA, decision trees, V8/JSC shape & `Int32` tuning, PGO & compiler perf/size polish. | Per-pass IR verifier + adversarial suite + measured V8/JSC & allocation wins |
| **7 — Independent Tooling** | Native whole-program JS bundler (`--bundle --entry`), live-arena `ide server`/`client`, `docs`, `repl`, `hierarchy`. | Separate integration gates per tool |

---

## 8. Mandatory Adversarial Regression Suite

Run continuously as each phase lands (tested across Node/V8, Bun/JSC, clean vs. incremental, and multiple worker counts):

| Area | Required Adversarial Cases |
|---|---|
| **Syntax & `0.15.17`** | Attached `derive` + standalone coexist, attached `derive newtype` rejection, `@_` & `forall @a.`, ambiguous `do`/`ado`/guard prefixes, class-head row vs. kind lookahead, shebangs, CRLF/bare CR, lone-surrogate strings, `-2147483648` |
| **Type Inference** | `SkolemEscapeKinds`, `PolykindGeneralizationLet`, `PolykindInstanceDispatch`, `Generalization1`/`2`, `VTAsClassHeads`, higher-rank constrained records/functions (no dict insertion), local generalization |
| **Constraint Solver** | `InstanceChainSkolemUnknownMatch`, repeated vars (`Same t t "Y"`), empty fundep determinants, post-commitment subgoal failure (no fallback), contextual warnings/givens, `IsSymbol`/`Reflectable`, `Prim.Symbol.Cons` vs. `Compare` |
| **Rows** | `RowUnion` duplicate-label reverse subtraction, `Nub` first-occurrence, open/shared tails, polymorphic row kinds, surrogate labels, 200+ field `Cons` chains |
| **Coercion** | Hidden constructors, nominal foreign args, higher-kinded partial constructors, recursive newtypes, row coercions, `coerce :: Array (Maybe Age) -> Array (Maybe Int)`, unused-import retention for coercion-only constructors |
| **Runtime & Init** | Recursive dictionaries (`Effect`), forced lazy-init cycles, `Partial` matches & guards, thunk construction vs. repeated execution, FFI ESM cycles, unrecognized vs. CommonJS FFI files |
| **Representations** | `Just Nothing`, `Just undefined` via unsafe code, `Variant`, `Foreign`, `Generic.Rep` round trips, open-record `__proto__`/`constructor`/getters/proxies |
| **Optimizer** | Closures capturing TCO loop vars across iterations, aliased/escaped `STRef`, intermediate work in `f(a)(g())`, strict unused expressions, `unsafePerformEffect` / `Debug.Trace` ordering |
| **Numbers** | `(2147483647 * 2147483647) | 0` vs. `Math.imul`, `zshr (-8) 0` & `zshr (-8) 32`, negative shift counts, `-0.0`, `NaN`, `Infinity`, float non-associativity, `div`/`mod` |
| **Incremental & Determinism** | Private helper edits, transitive instance/re-export edits, role changes, FFI body edits, deleted outputs, random module order, worker count `1` vs. `N`, cache hit vs. miss byte-identical outputs |
