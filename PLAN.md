# `bpurs` — Architecture & Implementation Plan (Rev 3)

> A clean-room, ultra-fast, low-memory, small-binary PureScript compiler written in **blood-ml** (targeting **Blood 0.0.20+**), engineered for **100% compatibility with PureScript `0.15.17` projects** and **state-of-the-art JavaScript code generation**—establishing a reference-compatible executable baseline first, matching `purs-backend-es` in Tier 1, and surpassing it with structurally verified and differentially validated type-directed optimizations in Tier 2.

---

## 1. Mission, Compatibility Contract & Measurable Targets

### 1.1 Core Goals
1. **The fastest PureScript compiler ever built**: beat stock GHC `purs 0.15.17` (and `purs` + Node.js `purs-backend-es`) on clean build time, incremental build time, peak RSS, CPU usage, and binary size.
2. **100% PureScript `0.15.17` project compatibility**: any valid PureScript project that compiles and executes on stock `purs 0.15.17` compiles cleanly with `bpurs` and behaves identically at runtime.
3. **Zero tie-in to Haskell's internal architecture**: we do *not* mirror GHC `purs`'s `mtl` monad stacks, lazy thunks, or Haskell `serialise` `externs.cbor`. Native compilation uses our own compiler-owned binary interface format (`.psmi`) and emits CoreFn/Docs strictly when requested by `--codegen`.
4. **Tiered JS optimization**:
   * **Baseline (Phase 2–3C)**: Reference-compatible ESM JS (including reference-compatible baseline TCO and guarded lazy initialization) emitted from pre-optimization Elaborated IR, validated continuously against stock `purs 0.15.17`.
   * **Tier 1 (Phase 5)**: Match `purescript-backend-optimizer` / `purs-backend-es` optimization coverage and performance natively inside the compiler while preserving the Canonical JS ABI at public boundaries by default (with opt-in alternate ABI modes like `--abi=tagged-str` / `--abi=tagged-int`).
   * **Tier 2 (Phase 6)**: Surpass `purs-backend-es` with region-proven representation, allocation, and control-flow optimizations gated by structural IR verification and differential testing.

### 1.2 Compatibility Contract, Oracles & Verification Levels
* **Behavioral oracle**: **Stock PureScript `0.15.17`** is the authoritative oracle for language acceptance, error/warning semantics, canonical JS ABI, and observable runtime behavior.
* **Optimization & performance oracle**: **Pinned `purs-backend-es`** (`aristanetworks/purescript-backend-optimizer`, pinned commit in Phase 0A) is the oracle for Tier 1 optimization coverage, bundle size, and runtime speed—evaluated on semantics, optimization coverage, size, and throughput rather than brittle exact JS text matching.
* **When `purs` and `purs-backend-es` disagree**: `purescript-backend-optimizer` assumes *Fast and Loose* semantics (purity, totality, and non-canonical constructor layouts). **Default `bpurs` builds prioritize `0.15.17` compatibility (both runtime semantics and Canonical JS ABI).** Transformations that relax observable unsafe behavior or expose a non-canonical external ABI require explicit opt-in flags (`--fast-and-loose`, `--abi=tagged-str`, `--abi=tagged-int`) that are folded into the `.psmi` Runtime ABI and Artifact fingerprints.
* **Three explicit verification levels** (keeping claims honest):
  1. **Structural verification** *(shipping gate)*: internal IR verifier checking typing, scoping, representation agreement, join-point legality, and initialization invariants after every pass.
  2. **Differential validation** *(shipping gate)*: automated behavioral testing against stock `0.15.17` execution, the previous optimization stage, and randomized incremental-vs-clean builds.
  3. **Formal verification** *(optional future work)*: machine-checked semantic equivalence proofs for individual transforms—*not* claimed to be established by structural IR checking or fuzzing.

### 1.3 Verified Local Baselines & Apples-to-Apples Benchmark Matrix
Verified on this machine before Phase 0:
* Stock `purs`: `0.15.17` (`/opt/homebrew/bin/purs`), binary size **148,715,584 bytes (~142 MiB)**.
* `spago`: `1.0.6` (`/opt/homebrew/bin/spago`).
* Runtimes: `node` (V8) and `bun` (JavaScriptCore).
* Reference `blood-ml` binary (transpiler + formatter + converter + LSP): **~1.78 MiB**, linking only `/usr/lib/libSystem.B.dylib`.
* `purs-backend-es`: **not yet installed on `PATH`**—pinned and installed reproducibly in Phase 0A along with its `backend-es/test-snapshots` corpus.
* Exact toolchain digests pinned in Phase 0A: `purs 0.15.17`, `purs-backend-es` commit, `spago 1.0.6`, `node`, `bun`, `blood 0.0.20`, **`blood-ml` git commit**, and PureScript package-set snapshot.

All targets below are **unmeasured engineering hypotheses** to be benchmarked in Phase 0A using **four separate apples-to-apples comparisons** (never mixing compiler speed with skipped work):
1. Stock `purs` alone vs. `bpurs` with **equivalent requested artifacts** (`--codegen js,sourcemaps` or `--codegen corefn,docs,js,sourcemaps`).
2. Stock `purs` + `purs-backend-es` vs. `bpurs --release` (full native optimization).
3. Native `bpurs` minimal-output mode (`--codegen js` only).
4. Spago-compatible `bpurs` (`--codegen corefn,docs,js,sourcemaps --json-errors`).

Measured across cold filesystem, warm filesystem, and persistent-process runs; no-op, private-body, interface, instance, role, and FFI edit classes; worker counts `1..N_cores`; wall time, CPU time, peak RSS (`/usr/bin/time -l`), allocations/copies (`blood profile --alloc`), output bytes, stripped binary sections (`--opt 3`, `--opt z`, `--lto full`, `--pgo`), and V8/JSC startup, throughput, allocations, and minified+gzipped JS size.

| Metric | Reference Baseline | `bpurs` Target (Hypothesis) |
|---|---|---|
| Clean build (200–500 modules) | Measured in Phase 0A | 10–50× faster wall time (apples-to-apples & vs. `purs + backend-es`) |
| Incremental private-body edit | Measured in Phase 0A | <50 ms warm process; bounded downstream work |
| No-op check | Measured in Phase 0A | <15 ms persistent daemon; bounded fresh-process stat/manifest check |
| Peak RSS (500 modules) | Measured in Phase 0A | <150–250 MB across all accounted stores (§4.3) |
| Stripped native binary size | ~142 MiB (`purs`) + Node/V8 | ~2–8 MiB single native binary (libc only; tested in Phase 0B) |
| Generated JS perf & size | Pinned `purs-backend-es` | Parity in Phase 5 (Tier 1); measured per-pass wins in Phase 6 (Tier 2) |

### 1.4 Explicit Non-Goals
* **No `externs.cbor` on the hot path**: `bpurs` owns `.psmi` (§4.4).
* **No legacy CommonJS FFI (`<= 0.14`)**: ESM (`0.15+`) only; recognized CommonJS constructs produce `0.15.17`-compatible diagnostics when JS codegen is requested.
* **No `purs bundle`** (deprecated in `0.15`). Native JS bundling (handling external npm imports, side effects, circular ESM edges, dynamic imports, live bindings, `import.meta`) is isolated as an independent Phase 7 project milestone.

---

## 2. Platform Ground Truth: Blood `0.0.20` & `blood-ml`

Verified against stock Blood `0.0.20`, `blood guide` (`ownership`, `concurrency`, `perf`, `bytes`, `traps`), `/Users/givigelashvili/Development/mlblood/FUTURE.md`, and `/Users/givigelashvili/Development/mlblood/LIMITS.md`:

### 2.1 Capabilities We Leverage
* **Zero GC, zero hidden RC**: 24-byte `{ ptr, len, cap }` buffers; `str` stores ≤23 bytes inline; deterministic drops.
* **Stdlib building blocks**: `std.arena.Arena<Id, T>`, `SlabArena`, `@derive(std.SoA)`, `std.IdSet`, `std.Worklist`, `std.BitSet`, `std.simd.u8x16`/`u8x32`, `std.hash.Blake3`/`WyHash`/`Xxh64`, `std.bytes.Bytes`, `bind.Pack`, `std.tasks.PoolTasks`, `std.sync.Atomic`, `std.sync.CachePadded`, `std.sync.Channel`, `std.json`, `std.sys.Fs`/`Net`/`Poll`/`Process`.
* **Build & profiling tooling**: `blood build --release --opt 3|z --lto full --pgo`, `--asan`/`--tsan`/`--ubsan`, `blood profile --lines --alloc --heap-live --static --against`, `blood bench`, `@overflow(wrap)`, `@inline`/`@cold`, `@budget(...)`.

### 2.2 Hard Constraints & Architectural Rules
1. **Pre-alpha stability & safety**: Pin exact Blood `0.0.20` and `blood-ml` commits in CI; run `--asan`/`--tsan`/`--ubsan` continuously; isolate OS/std hooks in `bpurs_base`.
2. **No stored capturing closures (Rule 15), no `dyn` traits, no associated types, no HKTs**: Use explicit mutable context structs, flat `enum` worklists/frames, explicit undo-trail stacks, and inline call-site callbacks (`f : a -> b fails e`).
3. **No guaranteed TCO & stack-overflow hazards**: Use named `loop go(...)` for tail loops and explicit heap worklists (`Vec Frame`) for deep traversals, bounded by explicit compiler resource limits (§4.5).
4. **Blood ownership & concurrency rules**:
   * An outstanding `view` into an arena blocks mutating that arena → **copy small `Copy` node descriptors/IDs** before mutating or recursing.
   * **Split `CheckCtx` into disjoint arena stores** (`types`, `metas`, `rows`, `constraints`, `evidence`, `trail`, `diags`) so reading one never blocks mutating another.
   * **Separate immutable input arenas from mutable output arenas** on every pass.
   * **Never retain borrowed source slices (`view str`) or `CheckCtx`-bound `TypeId`s inside long-lived summaries** (`ModSummary`, `.psmi`, `ElaboratedModule`); promote finalized types into independently owned interface arenas before dropping `CheckCtx`.
   * **Safe source snapshotting**: default to bounded `Fs.read` into owned `Bytes` buffers for user-edited sources (never assume `mmap_ro_os` is safe against concurrent editor writes); reserve `mmap_ro_os` strictly for immutable/locked cache files.
   * **Channel & `fork` liveness**: `Channel.new(0)` is unbounded; task cancellation does **not** wake blocked `Channel.send`/`Channel.recv`; bounded output channels must be closed/drained before joining blocked senders; channel items must satisfy Blood portability constraints; every `fork` handle must be joined on all paths.
   * **Hidden-clone discipline**: `Vec.get`, `Map.get`, `OrderedMap.get`, `std.json.Value.get`, and untyped `s[a..b]` clone on hit → use `get_view`/`at_view`/`v[i]`/`: view str`. Because allocation counters are thread-local and `@budget` inhibits inlining, put `@budget(max_heap_allocs: 0)` on private test wrappers executed *both* on the main thread and inside worker threads.
5. **190-level resolve depth limit & checked arithmetic**:
   * Never emit long `else if` chains; use `case` and lookup tables.
   * Apply `@overflow(wrap)` **only** to hashers, SIMD scanners, and bitsets—**never** to arena offsets, lengths, `SliceRange` math, or checked `u64 -> u32` narrowing.
6. **Typed IDs vs. binary size**:
   * Retain typed IDs (`ExprId`, `TypeId`, `CoreId`, etc.) at API boundaries; share heavy non-generic container/algorithm cores over `u32` behind thin `@inline` typed adapters. Run a Phase 0B binary-size experiment comparing generic arenas, shared `u32` storage, `bind.Pack`, and Unicode tables under `--opt 3`, `--opt z`, and `--lto full`.
7. **`blood-ml` workspace translation**:
   * Per `/Users/givigelashvili/Development/mlblood/FUTURE.md:273`, `blood-ml` translates all workspace members together. Measure workspace translation latency in Phase 0B and optimize `blood-ml` (hash-skipped/parallel translation) if it becomes a developer-loop bottleneck.
8. **PureScript-specific stdlib primitives (built in `bpurs_base`)**:
   * **Unicode `GeneralCategory`**: compact 2-stage `const` lookup table (~10 KB) generated from the **exact Unicode data version pinned by `purs 0.15.17`** (`Lu/Ll/Lt/Lm/Lo/Nd/Nl/No/Sm/Sc/Sk/So/Pc/Pd/Ps/Pe/Pi/Pf/Po/Zs`).
   * **`PsString` (UTF-16 + lone surrogates)**: interned `PsStrId` with UTF-8 fast path + slow `Vec u16` table for lone surrogates; provides **both** exact UTF-16 code-unit ordering (`Prim.Symbol.Compare`, `RowToList`) **and** Unicode code-point decoding (`Prim.Symbol.Cons`, reverse `Prim.Symbol.Append`).
   * **Arbitrary-precision signed `BigInt`**: `data BigInt = Small i64 | Big { neg : bool, limbs : Vec u64 }` (zero-alloc `i64` fast path).
   * **Glob matcher**: Haskell `Glob`-compatible matching (`**`, `*`, `?`, `[...]`, `--exclude-files`, `--source-globs-file`).

---

## 3. Workspace & Package Layout

```
bpurs/
├── workspace.blood
├── PLAN.md
├── pkg/
│   ├── bpurs_base/       # Interners, PsString, BigInt, Unicode table, Span+SourceId, Unicode columns, Arena+SliceScratch, Glob, PrimOps table, Diagnostics
│   ├── bpurs_syntax/     # Header parser, SIMD lexer, exact 0.15.17 CST layout machine, transactional CST parser
│   ├── bpurs_resolve/    # Module graph, imports/exports, value+type fixities, desugaring, 3-way ESM FFI scanner
│   ├── bpurs_typecheck/  # SCCs, PolyKinds, transactional Unifier, Rank-N, multiset rows, 6-step solver, Prim.*, Coercible, derive, compat exhaustiveness, post-check unused-import lint
│   ├── bpurs_elab/       # Pre-optimization Elaborated IR, optional source-metadata sidecar, regrouping, runtime lazy-init plan, baseline ESM+TCO emitter, CoreFn & Docs adapters
│   ├── bpurs_cache/      # .psmi versioned sectioned format (bind.Pack), 6-fingerprint + negative-dep tracking, generation-atomic manifest commit
│   ├── bpurs_core/       # Optimized Typed Core IR (ANF + join points + composable effect flags + representation regions + structural IR verifier)
│   ├── bpurs_opt/        # Phase 5 Tier 1 (purs-backend-es parity + representation analysis) + Phase 6 Tier 2 (verified representation/CPR/decision-tree opts)
│   ├── bpurs_js/         # Direct Bytes ESM emitter, canonical ABI & lazy-init codegen, JS escaping, VLQ v3 Unicode-column sourcemaps
│   ├── bpurs_driver/     # Incremental discovery, manifest check, coordinator-owned DAG + byte-budgeted deadlock-free worker protocol
│   └── bpurs_cli/        # Drop-in `purs` CLI (compile, graph, --version, Spago 1.0.6 flags/streams), Phase 7 bundler/ide/docs/repl
└── tests/
    ├── oracles/          # Pinned purs 0.15.17 (+ CST/resolve library test driver), purs-backend-es, spago 1.0.6, package sets
    ├── compat/           # Official 0.15.17 passing/failing/warning + public JS ABI suite + adversarial regression suite
    ├── incremental/      # Randomized incremental == clean equivalence & cache fault-injection harness
    └── bench/            # 4-way compile-time, RSS, binary-size, and V8/JSC runtime benchmarks
```

---

## 4. End-to-End Pipeline, Concurrency Protocol, Memory & Caching

### 4.1 Two-Stage Readiness Pipeline (Incremental-First, Target-Aware)
Do not full-parse unchanged modules, do not freeze optimization facts before running the optimizer, and gate target-specific work (including JS FFI validation) on `--codegen`:

```text
1. Discover files (globs, --source-globs-file, --exclude-files) & validate previous manifest generation
                    ↓
2. Check Source, Foreign (when JS requested), and Artifact fingerprints against cached generation
                    ↓
3. Header-parse ONLY changed modules (module name + imports) and update dependency DAG
                    ↓
4. Load required .psmi sections lazily (Semantic Interface for typecheck; Opt Summaries only when optimizing)
                    ↓
5. Coordinator-owned DAG with credit/byte-budgeted bounded worker pool (two readiness gates per module):
   [Stage A — Typecheck & Elaborate]
     Full CST parse → Lower to AST [DROP CST after extracting optional source sidecar]
     → Resolve & Fixities → Typecheck & Compat Exhaustiveness
     → Promote finalized types/evidence into owned InterfaceArena & ElaboratedModule [DROP AST, DROP CheckCtx]
     → Post-typecheck unused-import lint → Lower guards → Regroup bindings
     → FREEZE Semantic Interface (.psmi Semantic section) ──▶ RELEASE dependent typechecking jobs!
     → Optional adapters if requested by --codegen: corefn.json / docs.json [DROP source sidecar]
   [Stage B — Backend Lowering, Optimization & Emission (skipped if --codegen excludes js)]
     • Wait until consumed dependencies' Optimization Summaries are ready (in --release)
     • --dev: Baseline JS (with baseline TCO & guarded lazy init) directly from Elaborated IR [DROP Elaborated IR]
     • --release: Lower Elaborated IR → Typed Core [DROP Elaborated IR]
                  → Run Tier 1 / Tier 2 passes [DROP previous pass arena after each pass]
                  → Finalize Runtime ABI, Optimization Summaries & positive/negative dependency read sets
                  → FREEZE ABI + Optimization sections ──▶ RELEASE dependent optimization jobs!
                  → Emit JS + optional sourcemaps + validated/copied foreign.js (only when js requested) [DROP Core/Opt arenas]
                    ↓
6. Publish completed cache generation: write immutable generation artifacts with validated hashes,
   then commit build manifest LAST via atomic rename.
```

### 4.2 Coordinator Liveness & Deadlock-Free Cancellation Protocol
Because Blood channel cancellation does not wake blocked `send`/`recv` and bounded result channels deadlock if the coordinator blocks on `work.send` while all workers block on `results.send`:
* **Credit-bounded scheduling**: The coordinator owns an in-memory ready queue and tracks `in_flight_jobs` and `reserved_bytes`. The result channel is sized `>= max_workers` (or drained via `try_recv`/select before every `work.send`), guaranteeing workers **never** block returning a result.
* **Shutdown & cancellation protocol**: On fatal error or cancellation, coordinator sets an atomic `cancelled` flag, closes the `work` channel (`Channel.close` wakes idle workers), drains remaining in-flight `results` (releasing byte reservations and dropping owned result payloads deterministically), and joins every `fork` handle cleanly.
* **Oversized-module admission policy**: If a single module's estimated memory footprint exceeds `max_active_bytes`, admit it exclusively once `reserved_bytes == 0` (preventing starvation/deadlock on huge generated modules).
* **Mandatory Phase 0B stress tests (under ASan, TSan, UBSan with real owned results)**:
  1. 1 worker + capacity-1 queues completes without deadlock.
  2. Cancellation while work queue is full terminates and joins all workers.
  3. Cancellation while results queue is full reclaims all owned results.
  4. Worker failure while holding byte reservations releases all reservations.
  5. Single module exceeding byte admission budget runs exclusively and finishes.
  6. Repeated failed builds retain zero arenas and show no unbounded capacity growth.

### 4.3 Arenas, `SliceRange`, Interning & Earliest Reclamation
1. **Earliest Arena Reclamation**:
   | Store | Earliest Reclamation |
   |---|---|
   | CST | Immediately after lowering & extracting optional source-metadata sidecar |
   | AST | Immediately after elaboration & optional docs extraction |
   | `CheckCtx` | Immediately after promoting finalized types & evidence into owned `InterfaceArena`/`ElaboratedModule` |
   | Elaborated IR | Immediately after requested adapters (`corefn`/`docs`) and backend lowering |
   | Previous Opt Arena | Immediately after the next optimization pass finishes consuming it |
2. **`SliceRange` scratch-stack protocol**:
   * Every arena exposing `SliceRange { start : u32, len : u32 }` provides a reusable scratch stack: `mark() -> u32`, `push(id)`, `commit(mark) -> SliceRange` (**copies the contiguous range `scratch[mark..]` into the arena pool AND restores scratch height to `mark`**) and `abort(mark)` (restores scratch height).
   * Transactional parser rollback restores **every** affected pool high-water mark (tokens, CST nodes, child pools, scratch stacks).
   * All `u64 -> u32` narrowings are checked (never `@overflow(wrap)`).
3. **Spans & Unicode columns**:
   * `Span { start : u32, end : u32 }` (8 bytes) is module-local; cross-module spans carry `FullSpan { source : SourceId, span : Span }`.
   * Line lookup uses binary search on per-file newline byte offsets; column lookup converts UTF-8 byte offsets into **exact PureScript Unicode source columns (`CST/Positions.hs`)** for diagnostics and UTF-16 columns for VLQ v3 source maps!
4. **Interner architecture**:
   * Small immutable `const` keyword/builtin table + **module-local interners** on the hot path (dropped with the module!) + stable external identities `(ModPath, Namespace, CanonicalName)` + separately owned shared store for promoted interface strings.
   * Persistent hashes and `.psmi` files serialize canonical UTF-8/UTF-16 contents, **never** process-local IDs.
5. **Peak-RSS Accounting**: Measured peaks explicitly sum source snapshots, interners, resident summaries, active `CheckCtx`/trails, optimizer worklists, pending `Bytes` output buffers, and worker stacks + retained buffer capacity.

### 4.4 `.psmi` Sectioned Cache, 6 Fingerprints, Negative Deps & Generation Atomicity
`bind.Pack` encodes individual sections inside a **versioned, random-access sectioned container** with independent lazy section decoding:

| Fingerprint | Contents | Invalidation Scope |
|---|---|---|
| **1. Source** | Source bytes + frontend flags | Reparse & recheck module |
| **2. Semantic Interface** | Exported schemes, kinds, synonyms, constructor visibility, roles, classes, instances, chains, fixities, re-export identities, and **canonical non-quadratic transitive closure fingerprint** (using structurally shared summaries / canonical dep refs + lazy traversal—never quadratic eager copies!) | Recheck affected dependents |
| **3. Runtime ABI** | Exported JS names, constructor ABI mode & layout, worker signatures/arities, dict layout, calling conventions | Regenerate affected consumers |
| **4. Optimization Facts** | Per-binding unfolding, arity, effect flags, representation summary, specialization facts (tracking private helper deps) | Re-optimize consumers whose recorded positive OR negative read changed |
| **5. Foreign** | Complete foreign JS bytes + presence/absence + FFI mode (gated by JS target) | Revalidate & re-emit when JS target is active |
| **6. Artifacts** | Compiler/schema version, target (`--dev`/`--release`), ABI flag, `--codegen` targets, directives, sourcemap/comment/prefix opts | Regenerate requested outputs |

* **Fresh-process `--dev` rule**: `--dev` persists the full Semantic Interface + Runtime ABI payload (not just hashes) so fresh invocations check edited modules without recompiling dependencies.
* **Negative dependency tracking**: Every consumer records not only positive `(DepMod, BindingId, FactHash)` reads, but also **negative / threshold reads** (e.g., "`A.f` had no available unfolding / exceeded inline threshold"). If a private edit shrinks `A.f` so an unfolding becomes available, consumers that queried `A.f` are invalidated so incremental output matches clean output!
* **Multi-file crash atomicity**: Each build stamps `.psmi`, JS, sourcemaps, CoreFn, docs, and manifest entries with an **immutable generation ID** and content hashes; the build manifest commits **last** via atomic rename. Recovery rejects any `.psmi` whose companion artifacts belong to another generation or are missing/corrupt.
* **Diagnostics vs. artifact equality**: Stock `BuildPlan.hs` returns no warnings for prebuilt modules. Define incremental **artifact equality** separately from **invocation-specific warning replay** (storing per-module warnings in `.psmi` so replay behavior can match `0.15.17` cleanly or optionally replay cached warnings).

### 4.5 Explicit Compiler Resource Budgets & Exhaustion Semantics
Every limit has deterministic, soundness-preserving behavior on exhaustion:
* **Optimization fuel / unfolding size / specialization cap / code-growth cap**: conservatively **abandon the optimization** and keep the valid unoptimized IR (never fail or miscompile).
* **Instance-solver depth / fuel / backtracking limit**: emit an explicit resource diagnostic; **never treat exhaustion as a false proof of `Apart`**!
* **Parser lookahead / nesting budget**: emit an explicit resource diagnostic; **never silently choose an alternative grammar production**!
* **Exhaustiveness uncovered-case search cap**: match stock `purs`'s conservative bounded search.
* **Diagnostic accumulation budget**: cap retained diagnostics in memory with an explicit truncation notice.

---

## 5. Deep Dive: Full PureScript `0.15.17` Frontend & Type System

### 5.1 Lexer, CST Layout, Parser & `0.15.17` Syntax Coverage
* **Header parser**: Partial CST header parser matching `purs graph` (module name, imports, duplicate-module & cycle detection).
* **SIMD Lexer**: Borrow `[u8]` once; scan ASCII whitespace, comments, identifiers, strings, and newlines with `std.simd.u8x16`/`u8x32`; `@cold` slow path for `>= 0x80` Unicode classification (pinned to `0.15.17`'s Unicode version), escapes, shebangs, CRLF, bare CR, tabs.
* **Exact `0.15.17` CST Layout Machine & Transactional Parser**:
  * Full layout stack (`LytRoot`, `LytLet`, `LytLetStmt`, `LytWhere`, `LytOf`, `LytDo`, `LytAdo`, `LytCase`, `LytCaseBinders`, `LytCaseGuard`, `LytIf`, `LytThen`, `LytProperty`, `LytForall`, `LytDeclLhs`, `LytDeclGuard`, `in` unwinding, comment trivia).
  * Transactional parser checkpoints + full pool high-water rollback for unbounded-lookahead productions in `Parser.y` (ambiguous binder/expression prefixes in `do`/`ado`/guards; class-head row vs. kind lookahead).
  * Complete `0.15.17` syntax: **attached deriving clauses** (`derive (Eq, Ord)` coexisting with standalone instances, special `Generic`/`Newtype` handling, rejecting attached `derive newtype`), **visible type applications** (`@Type`, `@_`, `forall @a.`, kinded visible binders, constructor & class-member VTAs), separate value & type operator fixities (imported/re-exported, unary `-`), qualified `M.do`/`M.ado`, record puns & nested updates, wildcard sections `_.foo.bar`, `as`-patterns, class/instance method signatures, anonymous & generated instance names, type-level negative ints, partially applied type synonyms, `type role`, `instance ... else instance ...`, exact numeric literals & `PsString` surrogates.

### 5.2 Type-System Invariants (Day-One Representation)
Represent all of the following distinctly inside disjoint `CheckCtx` arenas (locked before Phase 0B spikes):
1. **Flexible metavariables**: `{ id : MetaId, kind : TypeId, level : u32, state : Unbound | Link TypeId, rank : u8 }`.
2. **Rigid skolems (independent identity & scope!)**: `Skolem { id : SkolemId, scope : ScopeId, name : SymId, kind : TypeId }`—skolem equality compares `SkolemId`, supporting `Unify.hs`'s single fresh skolem substituted into differently scoped `forall` bodies (`forall a. a -> a` vs. `forall b. b -> b`).
3. **Explicitly bound variables**: `BoundVar { id : BinderId, name : SymId, kind : TypeId, visibility : Invisible | Visible }` (or de Bruijn indices), preserving exact binder order, quantification order, and kind-dependency checks.
4. **Distinct Type Application vs. Kind Application** nodes.
5. **Constraints, dictionary evidence terms, and unresolved evidence holes**.
6. **Type synonym definitions & instantiated expansions**: reject under-saturated type synonyms with reference diagnostic precedence (`Synonyms.hs`) and check synonym cycles.
7. **Kinded empty rows & row tails**.

Key typechecker contracts:
* **Occurs check, level adjustment & capture-avoiding substitution**: applied consistently across **both kinds and types**.
* **Complete skolem-escape validation pass** across kinds, types, nested binders, and elaborated expressions (never rely on scalar level checks alone).
* **Exact PureScript subsumption (`Subsumption.hs`)**: distinguish subsumption that may insert dictionary applications from subsumption under function components and record fields where dictionary insertion is prohibited.
* **Generalization, holes & diagnostics**: local binding generalization, explicitly typed polymorphic recursion, rejection of inferred recursive groups with unresolved generalized constraints, **typed holes (`?hole`) with in-scope candidate search**, **type wildcard (`_`) warnings distinct from `@_`** VTA wildcards, transitive export checks, and hidden-constructor warnings.
* **Transactional speculative unification**:
  * Snapshot is **O(1)**; rollback is **O(mutations since snapshot)**.
  * Trail all speculative mutations (union-find links, ranks, path compression, levels, kind updates, fresh metavariables, arena high-water marks, evidence holes/assignments, deferred constraints/wakeups, diagnostics/warnings, speculative memos) and enforce that **no speculative ID escapes its transaction**.
  * Default to union-by-rank + limited path compression inside speculative transactions.
* **Finalization & Ownership Promotion**:
  * Run final zonking/substitution and validation of all exported schemes, evidence, and elaborated expressions, then **promote finalized types into an independently owned `InterfaceArena`** so `CheckCtx` can be dropped safely in Blood.
* **Multiset Rows (Stable Duplicate Ordering)**:
  * Labels are arbitrary `PsString`s (including lone surrogates).
  * **Stable normalization** ordered by UTF-16 label order, **preserving original relative order among equal labels** (`(a :: Int, a :: String)` ≠ `(a :: String, a :: Int)`!).
  * Shared row prefixes / chunked construction with lazy normalization & versioned caching that **respects transactional rollback and metavariable-link updates**.
  * Open-row unification with fresh shared tails, occurs checks, and shared-tail handling; left-biased `Union` (reverse solving subtracts duplicates from the right end); `Nub` retains first occurrence; residual constraints for partially known `Union`/`Lacks`; arbitrary row kinds.

### 5.3 Dedicated Constraint-Solving Architecture
1. **Corrected 6-Step Instance Resolution (matching `Entailment.hs:264–328, 735–766`)**:
   1. **Candidate discovery** in the exact evidence context and full chain order (output-sensitive index covering nullary classes, wildcard heads, multiple determinants, kind args, and empty-determinant fundeps).
   2. **Directional positional matching**: collect positional match results and prospective substitutions **without mutating wanted types**.
   3. **Functional-dependency covering-set closure** over matched positions *(before rejecting on non-determined output disagreements!)*.
   4. **Classify `Match | Apart | Unknown`**, verifying repeated-variable consistency from relevant non-determined positions under reference coverage rules (e.g., `C Int Boolean` against `instance C Int String | i -> o` commits on matching input `i` and surfaces the output mismatch via unification; `Same t t "Y"` against rigid `t` and `Int` yields `Unknown`).
   5. **Select and commit evidence**: `Unknown` blocks subsequent alternatives in the **affected chain** (not unrelated evidence candidates); commitment prohibits falling through to another `else` arm.
   6. **Unify determined outputs, solve prerequisites, and revisit deferred work**: a committed prerequisite may remain unresolved and be deferred or generalized where permitted without triggering fallback.
2. **Orphan, overlap & contextual evidence**: Covering-set-aware orphan & apartness overlap checks; **no unconditional per-module ground dictionary memoization** (cache only globally closed evidence proven free of local givens, superclass projections, warning propagation, and instance-scope dependencies).
3. **Complete Compiler-Solved Constraint Set**:
   * `Prim.Row` (`Cons`, `Lacks`, `Union`, `Nub`), `Prim.RowList` (`RowToList` in stable UTF-16 order)
   * `Prim.Symbol`: `Compare` (**UTF-16 code units**), `Cons` (**decoded Unicode code point**), forward `Append` (may combine lone surrogates) vs. reverse `Append` (decodable text)
   * `Prim.Int`: `Add`, `Mul`, `Compare` (reflexivity/symmetry/transitivity + contextual facts), `ToString`
   * `Prim.Boolean`, `Prim.Ordering`, `Prim.Partial`
   * `Data.Symbol.IsSymbol` (generated runtime dicts), `Data.Reflectable.Reflectable` (`Int`, `Symbol`, `Boolean`, `Ordering`)
   * `Prim.TypeError`: `Fail`, `Warn` (evidence propagation, custom `Doc`, warning multiplicity)
4. **Dedicated `Coercible` Solver**: Separate given/wanted constraints, canonicalization, inert sets, rewriting, reprocessing on new givens; higher-kinded partial constructors, nominal args under unknown constructors, representational decomposition, phantom args, nominal defaults for foreign data, newtype constructor visibility across qualified/hiding/re-export imports, recursive newtype termination, row coercions. **Post-typecheck unused-import lint** preserves constructors imported solely for `Coercible`.
5. **Full Deriving Coverage**: `Eq`, `Eq1`, `Ord`, `Ord1`, `Functor`, `Foldable`, `Traversable`, `Bifunctor`, `Bifoldable`, `Bitraversable`, `Contravariant`, `Profunctor`, `Generic`, `Newtype` (variance-sensitive analysis & class selection), plus standalone `derive newtype instance` (**including trailing parameter removal & superclass verification**, `Deriving.hs:118–160`).

### 5.4 Phase-Correct Exhaustiveness, Regrouping & Three-Stage Recursion
* **Compatibility Exhaustiveness (during typechecking)**: runs before value inference to insert `Partial` constraints where needed, lowers guards afterward, matches stock `purs`'s conservative redundancy & bounded uncovered-case search; kept strictly separate from Phase 6 decision-tree compilation.
* **Post-check binding-group recreation (regrouping)**: after import linting and guard lowering, recreate logical binding groups (matching `Make.hs:90–135`) before handing off to CoreFn and JS lowering.
* **Three-Stage Recursion & Initialization**:
  1. SCC binding groups for inference & generalization.
  2. Immediate-dependency analysis rejecting statically invalid strict value cycles (`x = x`).
  3. **JS-specific runtime initialization analysis**: delay/force analysis emitting guarded memoized lazy initializers (`CoreFn/Laziness.hs` equiv.) for valid recursive bindings/dictionaries (e.g., `Effect`), **kept JS-specific** (so CoreFn sees logical recursive binding groups), recomputed after inlining/specialization and **revalidated after final hoisting & DCE**. For opaque foreign ESM cycles, preserve module import ordering and document the achievable ESM boundary rather than claiming analysis into arbitrary opaque JS.

### 5.5 Spago `1.0.6`, CLI & Target-Dependent FFI Contract
* **CLI & Streams**: `--version` (`0.15.17`), `compile`, `graph`, comma-separated `--codegen` (`js`, `sourcemaps` [implies `js`], `corefn`, `docs`), `--json-errors` (`compile` diagnostics on **stdout**; `graph` diagnostics on **stderr**, graph JSON on **stdout**), `--source-globs-file`, `--exclude-files`, `--comments`, `--no-prefix`, `--verbose-errors`, `-o/--output`, ESM `package.json` in `output/`.
* **Codegen-Target-Dependent FFI Processing**:
  * JS FFI discovery, validation, and `foreign.js` copying are **gated on `js` being requested** (so Spago custom-backend `--codegen corefn,docs` succeeds without `.js` FFI files, matching `Make/Actions.hs:398–425`).
  * Explicitly cover: FFI presence/absence, missing/unused/unnecessary implementations, invalid exported identifiers, recognized CommonJS vs. mixed module syntax, 3-way scanner (`Validated | DefinitelyInvalid | Unrecognized`, differential-tested against the reference parser's exact recognition boundary), and incremental transitions between `corefn,docs` ↔ `js`.
  * Preserve exact foreign file bytes & module init side effects; never infer purity from incomplete JS parsing.

---

## 6. Deep Dive: Elaborated IR, Typed Core & JS Optimization

### 6.1 Elaborated IR, Source Sidecar & Three Independent Consumers
Maintain a **pre-optimization Elaborated IR (`bpurs_elab`)** plus an **optional source-metadata sidecar** (preserving original declaration order, doc comments, explicit user type signatures, and source distinctions destroyed by elaboration; populated only when `docs`/`corefn` is requested):

| Consumer | Required Inputs | Notes |
|---|---|---|
| **Baseline JS (`bpurs_elab` → `bpurs_js`)** | Elaborated expressions, evidence, regrouped bindings, JS lazy-init plan, baseline TCO | Reference-compatible execution from Phase 2 onward |
| **CoreFn Adapter (`--codegen corefn`)** | Logical regrouped bindings (without JS lazy wrappers), constructor/re-export/foreign metadata, reference normalization & renaming | Exit gate: run pinned **`purs-backend-es`** directly on emitted `corefn.json`! |
| **Docs Adapter (`--codegen docs`)** | Source-metadata sidecar, original declarations, resolved identities, comments, checked environment | Matches `Docs/Convert.hs` without polluting hot native IR |

Lowering `Elaborated IR → Optimized Typed Core (ANF + Join Points)` feeds Tier 1 & Tier 2 optimizations (`bpurs_core` + `bpurs_opt`), checked after every pass in test builds by the **structural IR verifier**.

### 6.2 Complete Canonical JS ABI & Shared Primitive Semantics Table
* **Complete Canonical JS ABI** (externally observable at module exports, `foreign import`, `unsafeCoerce`, and cross-module boundaries in default builds):
  * **ADT Constructors**: constructor functions with prototypes, `.create` factory, `.value` singleton for nullary constructors (`Nothing.value === returnedNothing`), `value0`/`value1`/... payload fields, and `x instanceof Ctor` compatibility (`CodeGen/JS.hs:336–354`).
  * **Public Newtype Facades**: erased runtime payload values *plus* exported constructor facade with identity `.create` when externally referenced.
  * **Typeclass Dictionaries**: canonical property names, superclass projection layout, and deferred/lazy dictionary initialization conventions.
  * **Functions, Effects & Data**: `Effect a` ↔ `() => a`; `FnN`/`EffectFnN` ↔ `(a0, ..., aN) => r`; curried `a -> b` ↔ `a => b`; `Record` ↔ plain JS object with exact keys/order; `Array` ↔ JS `Array`; `Int`/`Number`/`String`/`Char`/`Boolean`/`Unit` (`undefined`).
  * **Module Namespace**: canonical exported identifiers, re-exports, JS name mangling, and top-level initialization order.
  * **Baseline Record Updates**: closed-row updates emit direct object literals (matching `0.15.17`); open-row updates preserve stock own-property copy-loop semantics (testing `__proto__`, `constructor`, getters, proxies, computed labels, nested updates).
* **Shared Primitive Semantics Table (`bpurs_base`)** — single source of truth for constant folding, baseline emission, and Tier 1/2 optimization, **explicitly encoding reference operation-recognition boundaries**:
  * **Integer multiplication**: matches stock `((x * y) | 0)`—NOT `Math.imul` (`((2147483647 * 2147483647) | 0) === 0` vs. `Math.imul(2147483647, 2147483647) === 1`).
  * **Operation-recognition divergence (`zshr` & Booleans)**:
    * Recognized saturated `zshr` (`Inliner.hs:153–183`) emits `(-8 >>> 0) | 0 === -8`, whereas opaque higher-order foreign `Data.Int.Bits.js` returns `-8 >>> 0 === 4294967288`. Test saturated and higher-order calls separately!
    * Recognized Boolean operators lower to JS short-circuit `&&`/`||` (affecting divergent/effectful right operands); preserve exact recognition scope.
  * **`0.15.17` shifts & floats**: cover `zshr (-8) 0`, `zshr (-8) 32`, negative shifts, `-0.0`, `NaN`, `±Infinity`, float non-associativity, `div`/`mod`.
  * Pointer-compressed V8 uses signed **31-bit** SMIs—never claim all 32-bit `Int`s stay unboxed SMIs; only drop provably redundant `| 0` ops.

### 6.3 Composable Effect Summary & Region Representation Analysis

#### Orthogonal Composable Effect Summary
Replace mutually exclusive purity states with **composable effect flags** plus independent orthogonal dimensions:
```text
EffectFlags = bitflags {
  mayThrow
  mayDiverge
  readsMutable
  writesMutable
  callsUnknown
  allocatesObservableIdentity
}
```
Alongside independent per-expression metadata:
* **Provenance**: PureScript-constructed immutable value vs. foreign/aliased/mutable provenance.
* **Latent invocation behavior**: cleanly separates **creating** an `Effect`/`ST` thunk or closure from **executing** it (running a thunk twice replays effects while keeping construction-time allocation sharing).
* **Calling convention & physical representation**.

**Explicit per-transformation legality predicates**:
* **DCE** (removal), **CSE** (merges evaluations & changes sharing), **Inlining** (duplicates evaluations & changes sharing inversely), **Hoisting** (changes evaluation timing).
* **Uncurrying `f(a)(g()) -> f$2(a, g())`**: requires `f(a)` has `!mayThrow && !mayDiverge && !writesMutable && !callsUnknown` AND cannot `readsMutable` state mutated during `g()` (or preserve explicit sequencing!).
* **Revalidate initialization dependencies after final hoisting & DCE passes!**
* `-- @inline` directives control **profitability only**, never purity.

#### Canonical vs. Specialized Representation Analysis *(lands in Phase 5, before any pass alters layouts!)*
* Every optimizable value has a **Canonical representation** (§6.2) and optional **Specialized representations** permitted strictly inside a **proven closed region** whose producers, consumers, aliases, and conversions are completely known.
* **Mandatory invariants** (checked by structural IR verifier):
  * Representation agreement at all control-flow joins, recursive calls, closure environments, dictionary boundaries, and coercion sites; unknown flows stay canonical.
  * **Representational equality (`Coercible` / newtypes) constrains physical layout** (`coerce :: Array (Maybe Age) -> Array (Maybe Int)` requires matching element layout on both sides!).
  * Boundary materializations/conversions are explicit IR ops—never assumed zero-cost—and gated by profitability and object-identity legality.

### 6.4 Tier 1 Passes — Matching `purs-backend-es` (Phase 5)
Introduced individually with structural verification and differential validation against stock `0.15.17` and pinned `purs-backend-es` snapshots:
1. **Representation legality analysis** (enforcing Canonical ABI at external boundaries by default; unlocking alternate string/int tag ABIs inside proven regions or under explicit `--abi=tagged-str` / `--abi=tagged-int` modes).
2. **Newtype & `Coerce` runtime erasure** (preserving public constructor facades where externally referenced).
3. **Directive system**: `-- @inline` (`always`, `never`, `arity=N`, `export`), directive precedence, and dictionary-property directives.
4. **Partial evaluation, constant folding & higher-order fusion** (governed by shared primitive recognition table + composable effect predicates).
5. **Arity analysis & worker/wrapper uncurrying** (`f$N` workers + curried canonical wrappers for exports/partial apps, guarded by intermediate-application effect legality).
6. **Dictionary specialization & devirtualization** (preserving concrete local evidence identities, superclass projections, and recursive dictionary semantics).
7. **`Effect` & `ST` fusion + uncurried `ST` + specialized foreign semantics** (local `STRef` unboxing strictly under proven non-escaping region & alias analysis including closures).
8. **Self & mutually recursive TCO + join-point loopification** (emitting `while (true)` with **fresh per-iteration bindings for closure-captured loop variables** and simultaneous parameter updates).
9. **Post-optimization recursive initialization & hoisting/DCE revalidation**.
10. **Legality-gated DCE, CSE & lambda hoisting**, direct `std.bytes.Bytes` ESM emission, and Unicode-column VLQ v3 sourcemaps.

### 6.5 Tier 2 Passes — Surpassing `purs-backend-es` (Phase 6)
Each pass lands behind structural IR verification, adversarial differential tests, and measured V8/JSC + allocation wins:
1. **Region-proven Enum SMI integers** (restoring canonical singleton identity if externally observable).
2. **Region-proven Nullable `Maybe` unboxing** (recursive sentinel exclusion on actual payload representation + `Coercible` layout agreement).
3. **CPR / Scalar Replacement (SROA) on `Tuple`/`Step`/`Either`** (complete alias/use analysis, preserved strict sub-evaluations, explicit materialization on escape).
4. **Optimal Maranget Decision Trees + Flat Join-Point Control Flow** (distinct from compatibility exhaustiveness diagnostics).
5. **V8 / JSC Shape Consistency & Range-Proven `Int32` Cleanup** (empirically benchmarked on V8 + JSC, preserving `(x * y) | 0` overflow semantics).

---

## 7. Phased Execution Roadmap & Exit Gates

> Calendar durations are engineering hypotheses refined after Phase 0A/0B measurements. **Phase 0A can begin immediately.**

| Phase | Scope & Deliverables | Hard Exit Gate |
|---|---|---|
| **0A — Oracles & Baselines** | Pin `purs 0.15.17` (+ digest), install & pin `purs-backend-es` (+ `backend-es/test-snapshots`), pin `spago 1.0.6`, `node`, `bun`, `blood 0.0.20`, **`blood-ml` commit**, Unicode version, and compatible package sets. Build independent syntax, checking, runtime, and 4-way benchmark harnesses. | Reproducible oracle harness & measured baselines checked into `tests/bench/` |
| **0B — Blood & Core Spikes** | Build `bpurs_base` (`PsString`, `BigInt`, pinned ~10 KB Unicode table, `Span+SourceId` + Unicode columns, `Glob`, `PrimOps` table). Finalize & spike: independent `SkolemId`/`BinderId` transactional unifier + finalized type promotion, `SliceRange` scratch stack + parser pool rollback, module-local + promoted interface interner, `.psmi` sectioned generation codec, deadlock-free coordinator/channel protocol, resource-exhaustion semantics, `blood-ml` workspace timing, and binary-size experiment (`--opt 3`/`z`/`--lto full`). | All 6 concurrency stress tests + pathological spikes pass under ASan/TSan/UBSan; `@budget` hot paths green inside workers |
| **1 — Frontend** | Header parser, SIMD lexer, exact `0.15.17` CST layout + transactional parser (incl. attached `derive`, VTAs, lookahead), resolution, value+type fixities, desugaring, 3-way FFI scanner. | Header parity vs. `purs graph`; full-CST & resolution parity via pinned **reference-library test driver** (not CLI alone) on pinned compatible package sets |
| **2 — Executable Vertical Slice** | Basic type inference, `bpurs_elab`, ADTs, records, baseline closed-row updates, simple matching, minimal baseline ESM emitter + FFI. | Programs execute against `0.15.17` on Node & Bun **+ handwritten JS consumer Canonical ABI conformance test** (`Just.create`, `instanceof`, `.value0`, singleton `Nothing.value`, dict access, mixed imports) |
| **3A — Core Type System** | SCCs, PolyKinds, kind/type app split, full skolem escape pass, exact `Subsumption.hs`, under-saturated synonyms, stable multiset rows, VTAs, local generalization, polymorphic recursion, typed holes & wildcard warnings. | Partitioned upstream `0.15.17` positive & negative type-system tests pass & execute |
| **3B — Evidence & Solvers** | Corrected 6-step solver, chains (`else`), fundeps, orphan/overlap checks, all `Prim.*`/`IsSymbol`/`Reflectable`/`Warn`/`Fail` solvers, inert-set `Coercible` + roles, full deriving + `derive newtype` + **sufficient recursive dictionary initialization** to run the evidence suite. | Dictionary, superclass, coercion & deriving runtime tests match `0.15.17` |
| **3C — Full Compatibility & Spago** | Complete reference-compatible guarded lazy init, **reference-compatible baseline TCO** (matching `CoreImp/Optimizer.hs`, passing `TCOMutRec.purs` 100k calls AND expected arity-mismatch stack-overflow cases!), compat exhaustiveness (`Partial`), post-check unused-import lint, Spago `1.0.6` CLI/streams, CoreFn & Docs adapters (with source sidecar & regrouping), codegen-target-dependent FFI. | Full official `0.15.17` suite (`passing`/`failing`/`warning`), pinned `purs-backend-es` consumes our emitted `corefn.json`, and Spago ecosystem builds (`prelude`, `aff`, `argonaut`, `codec`, `halogen`, `spago`) pass on Node & Bun |
| **4 — Incremental & Parallel** | Full `.psmi` 6-fingerprint + negative-dep + generation-atomic cache, two-stage readiness DAG, byte-budgeted bounded workers, non-quadratic transitive summaries. | Synthetic opt-dep tests, cache fault-injection tests, and randomized incremental-vs-clean artifact equivalence fuzzer green across edit classes & worker counts (separating artifact equality from warning replay) |
| **5 — Tier 1 (`purs-backend-es` Parity)** | `bpurs_core` + structural IR verifier + composable effect flags + **representation analysis** + Tier 1 passes landed individually (`@inline` directives, NbE/fusion, uncurrying, dict spec, `Effect`/`ST` + `STRef`, mutual TCO, post-opt init revalidation, DCE, opt-in `--abi=tagged-*`). | Zero regressions on `0.15.17` + ecosystem + canonical ABI suites; repeat incremental equivalence with real opt consumers; Tier 1 coverage, size & throughput match pinned `purs-backend-es` snapshots |
| **6 — Tier 2 (Surpassing `backend-es`)** | Region-proven enum SMI ints, nullable `Maybe` unboxing, CPR/SROA, decision trees, V8/JSC shape & `Int32` tuning, PGO & compiler perf/size polish. | Per-pass structural verifier + adversarial suite + measured V8/JSC & allocation wins |
| **7 — Independent Tooling** | Native whole-program JS bundler (`--bundle --entry`), live-arena `ide server`/`client`, `docs`, `repl`, `hierarchy`. | Independent integration gates per tool |

---

## 8. Mandatory Adversarial Regression Suite

Run continuously across Node (V8), Bun (JSC), clean vs. incremental, `--dev` vs. `--release`, and worker counts `1` vs. `N`:

| Area | Required Adversarial Cases |
|---|---|
| **Syntax & `0.15.17`** | Attached `derive` + standalone coexist, attached `derive newtype` rejection, `@_` vs. wildcard `_` warnings, `forall @a.`, ambiguous `do`/`ado`/guard prefixes, class-head row vs. kind lookahead, shebangs, CRLF/bare CR, Unicode columns (`CST/Positions.hs`), lone-surrogate strings, `-2147483648` |
| **Type Inference** | `SkolemEscapeKinds`, `PolykindGeneralizationLet`, `PolykindInstanceDispatch`, `Generalization1`/`2`, `VTAsClassHeads`, `forall a. a -> a` vs. `forall b. b -> b` skolem identity, higher-rank constrained records/functions (no dict insertion), under-saturated synonyms, typed holes |
| **Constraint Solver** | `InstanceChainSkolemUnknownMatch`, repeated vars (`Same t t "Y"`), `C Int Boolean` vs. `instance C Int String \| i -> o` (fundep closure before output rejection), empty fundep determinants, post-commitment deferral/failure (no fallback), contextual warnings/givens, `IsSymbol`/`Reflectable`, `Prim.Symbol.Cons` vs. `Compare`, solver fuel exhaustion (never false `Apart`) |
| **Rows** | Stable duplicate order `(a :: Int, a :: String)` ≠ `(a :: String, a :: Int)`, `RowUnion` reverse subtraction, `Nub` first-occurrence, open/shared tails, polymorphic row kinds, surrogate labels, 200+ field `Cons` chains |
| **Coercion & Deriving** | Hidden constructors, nominal foreign args, higher-kinded partial constructors, recursive newtypes, row coercions, `coerce :: Array (Maybe Age) -> Array (Maybe Int)`, `derive newtype` trailing params & superclasses, unused-import retention for coercion-only constructors |
| **Runtime, ABI & Init** | Handwritten JS consumer (`Just.create`, `instanceof`, `.value0`, singleton `Nothing.value`, newtype `.create` facade), recursive dictionaries (`Effect`), forced lazy-init cycles, `TCOMutRec.purs` (100k calls + expected arity-mismatch overflow), `Partial` matches & guards, thunk construction vs. repeated execution, `--codegen corefn,docs` without `.js` FFI, unrecognized vs. CommonJS FFI |
| **Representations** | `Just Nothing`, `Just undefined` via unsafe code, `Variant`, `Foreign`, `Generic.Rep` round trips, open-record `__proto__`/`constructor`/getters/proxies |
| **Optimizer** | Closures capturing TCO loop vars across iterations, aliased/escaped `STRef`, intermediate throws/divergence/mutable reads in `f(a)(g())`, strict unused expressions, `unsafePerformEffect` / `Debug.Trace` ordering, CSE sharing vs. inlining duplication |
| **Numbers & Recognition** | `((2147483647 * 2147483647) \| 0) === 0` vs. `Math.imul`, saturated `zshr (-8) 0` (`-8`) vs. higher-order foreign `Data.Int.Bits.zshr` (`4294967288`), `zshr (-8) 32`, negative shifts, short-circuit vs. higher-order Booleans, `-0.0`, `NaN`, `Infinity`, float non-associativity, `div`/`mod` |
| **Incremental, Cache & Concurrency** | Private helper edits, negative-dep unfolding availability transitions (`None <-> Some`), transitive instance/re-export edits, role changes, FFI edits, `corefn,docs` ↔ `js` target switches, deleted/corrupt outputs, **cache fault injection between every publication step**, 6 scheduler deadlock/cancellation stress tests under ASan/TSan/UBSan, random module order, worker `1` vs. `N` byte-identical artifacts |
