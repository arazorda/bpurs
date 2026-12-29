# `bpurs` — Architecture & Implementation Plan (Rev 4)

> **Toolchain Note:** While this plan was originally authored when `bpurs` was written in `blood-ml` (targeting Blood `0.0.20`–`0.0.22`), the codebase has since migrated completely off `blood-ml` to direct stock **Blood `0.0.26+`** (`pkg/*/src/*.blood`). The historical roadmap and design notes below are preserved for architectural reference.

> A clean-room, ultra-fast, low-memory, small-binary PureScript compiler written in **blood-ml** (targeting **Blood 0.0.22+**), engineered for **100% compatibility with PureScript `0.15.17` projects** and **state-of-the-art JavaScript code generation**—establishing a reference-compatible executable baseline first, matching `purs-backend-es` in Tier 1, and surpassing it with structurally verified and differentially validated type-directed optimizations in Tier 2.

---

## 1. Mission, Compatibility Contract & Measurable Targets

### 1.1 Core Goals
1. **The fastest PureScript compiler ever built**: beat stock GHC `purs 0.15.17` (and `purs` + Node.js `purs-backend-es`) on clean build time, incremental build time, peak RSS, CPU usage, and binary size.
2. **100% PureScript `0.15.17` project compatibility**: any valid PureScript project that compiles and executes on stock `purs 0.15.17` compiles cleanly with `bpurs` and behaves identically at runtime.
3. **Zero tie-in to Haskell's internal architecture**: we do *not* mirror GHC `purs`'s `mtl` monad stacks, lazy thunks, or Haskell `serialise` `externs.cbor`. Native compilation uses our own compiler-owned binary interface format (`.psmi`).
4. **Tiered JS optimization**:
   * **Baseline (Phase 2–3C)**: Reference-compatible ESM JS (including `/* #__PURE__ */` annotations, dictionary CSE, baseline TCO, and guarded lazy initialization) emitted from pre-optimization Elaborated IR, validated continuously against stock `purs 0.15.17`.
   * **Tier 1 (Phase 5)**: Match `purescript-backend-optimizer` / `purs-backend-es` natively inside the compiler (no separate Node/V8 pass), with separate parity targets for **default Canonical-ABI `--release`** and **opt-in `--fast-and-loose --abi=tagged-*`**.
   * **Tier 2 (Phase 6)**: Surpass `purs-backend-es` with region-proven representation, allocation, and control-flow optimizations gated by structural IR verification and differential testing.

### 1.2 Compatibility Contract, Oracles & Verification Levels
* **Behavioral oracle**: **Stock PureScript `0.15.17`** is the authoritative oracle for language acceptance, error/warning semantics, canonical JS ABI, and observable runtime behavior.
* **Optimization & performance oracle**: **Pinned `purs-backend-es`** (`aristanetworks/purescript-backend-optimizer`, pinned commit in Phase 0A) is the oracle for Tier 1 optimization coverage, bundle size, and runtime speed—evaluated on semantics, optimization coverage, size, and throughput rather than brittle exact JS text matching.
* **Default compatibility vs. opt-in fast-and-loose**: `purescript-backend-optimizer` derives part of its speedup from *Fast and Loose* assumptions (purity/totality) and tagged constructor layouts. **Default `bpurs` builds prioritize `0.15.17` compatibility (both runtime semantics and Canonical JS ABI).** Full `purs-backend-es` parity is gated under `--fast-and-loose --abi=tagged-*`, while default `--release` has its own compatibility-preserving performance target. Mode flags are folded into `.psmi` Runtime ABI and Artifact fingerprints.
* **Diagnostic equality contract**:
  * **Shipping compatibility gate (Phases 3A–3C)**: exact match on PureScript error/warning **code** + **source span** (file, line, Unicode column) + `--json-errors` JSON structure.
  * **Golden prose parity** (matching GHC `purs`'s exact type-printer prose and error context formatting) is tracked as a secondary UX metric rather than blocking semantic correctness.
* **Three explicit verification levels**:
  1. **Structural verification** *(shipping gate)*: internal IR verifier checking typing, scoping, representation agreement, join-point legality, and initialization invariants after every pass.
  2. **Differential validation** *(shipping gate)*: automated behavioral testing against stock `0.15.17` execution, the previous optimization stage, and randomized incremental-vs-clean builds.
  3. **Formal verification** *(optional future work)*: machine-checked semantic equivalence proofs for individual transforms—*not* claimed to be established by structural IR checking or fuzzing.

### 1.3 Verified Local Baselines & Apples-to-Apples Benchmark Matrix
Measured on this 14-core machine before Phase 0:
* Stock `purs`: `0.15.17` (`/opt/homebrew/bin/purs`), binary size **148,715,584 bytes (~142 MiB)**.
* `spago`: `1.0.6` (`/opt/homebrew/bin/spago`).
* Runtimes: `node` (V8) and `bun` (JavaScriptCore).
* Reference `blood-ml` binary (11.8k LOC, builds in ~3 s): **~1.78 MiB**, linking only `/usr/lib/libSystem.B.dylib`.
* `purs-backend-es`: not yet on `PATH`—pinned and installed reproducibly in Phase 0A along with `backend-es/test-snapshots`.
* Exact toolchain digests pinned in Phase 0A: `purs 0.15.17`, `purs-backend-es` commit, `spago 1.0.6`, `node`, `bun`, `blood 0.0.20`, **`blood-ml` git commit**, pinned Unicode data version, and PureScript package-set snapshot.

**Measured `purs 0.15.17` baseline on 377 real modules (45.8k LOC, 14 cores, 44-module critical path, avg DAG width 8.6):**

| Stock `purs 0.15.17` Run | Wall Time | User CPU | Peak RSS |
|---|---|---|---|
| `--codegen js` only | 3.17 s | 9.9 s | 445 MB |
| **Spago mode (`corefn,docs,js,sourcemaps`)** | **3.52 s** | **11.9 s** | **444 MB** |
| No-op fresh process | 0.13 s | 0.32 s | 230 MB |

* **Filesystem I/O & Spago hot-path reality**: Spago `1.0.6` **always** requests `corefn,docs,js,sourcemaps` (or `corefn,docs` for custom backends), refuses `--codegen` in `pursArgs`, and spawns a **fresh compiler process** every invocation. CoreFn + docs represent **~90% of output bytes** (excluding externs), and writing 2,262 × 16 KB files alone takes `0.12–0.27 s` on this machine—physically capping Spago-mode clean speedup at ~13–29×!
* Therefore, **Spago 4-target mode (`corefn,docs,js,sourcemaps`) is our primary real-world benchmark** (streaming CoreFn and docs straight to `std.bytes.Bytes` and counting the source-metadata sidecar in every Spago measurement), tracked alongside three secondary benchmarks:
  1. **Primary**: Spago 4-target `bpurs` vs. stock `purs` (`corefn,docs,js,sourcemaps`).
  2. Stock `purs` + `purs-backend-es` vs. `bpurs --release --fast-and-loose --abi=tagged-*` (and default `--release`).
  3. Native `bpurs` minimal-output mode (`--codegen js` only) vs. stock `purs --codegen js`.
  4. Persistent daemon mode (Phase 7) vs. fresh-process incremental runs.

| Metric | Measured `purs 0.15.17` (377 mods) | `bpurs` Target (Hypothesis) |
|---|---|---|
| Clean build — **Spago 4-target mode** | 3.52 s wall / 11.9 s CPU | **10× target (~0.35 s) / 20× stretch (~0.18 s)** |
| Clean build — `js`-only mode | 3.17 s wall / 9.9 s CPU | **15–30× faster** (~0.10–0.20 s) |
| Fresh-process no-op (Spago UX) | 0.13 s wall | **<30–50 ms** fresh process (<15 ms Phase 7 daemon) |
| Fresh-process 1-module body edit | Measured in Phase 0A | **<80–120 ms** fresh process (<50 ms Phase 7 daemon) |
| Peak RSS (377–500 modules) | 445 MB (up to GBs on larger repos) | **<100–200 MB** across all accounted stores (§4.4) |
| Stripped native binary size | ~142 MiB (`purs`) + Node/V8 | **~2–8 MiB** single native binary (libc only; verified in 0B) |
| Generated JS perf & size | Pinned `purs-backend-es` | Parity under `--fast-and-loose --abi=tagged-*` (Phase 5); separate default-mode target; per-pass wins in Phase 6 |

### 1.4 Explicit Non-Goals
* **No `externs.cbor` on the hot path**: `bpurs` owns `.psmi` (§4.5).
* **No legacy CommonJS FFI (`<= 0.14`)**: ESM (`0.15+`) only; recognized CommonJS constructs produce `0.15.17`-compatible diagnostics when JS codegen is requested.
* **No `purs bundle`** (deprecated in `0.15`). Native JS bundling and persistent daemon/IDE mode are independent Phase 7 milestones.

---

## 2. Platform Ground Truth: Blood `0.0.20` & `blood-ml`

Verified directly via compiled probes and `blood guide` against Blood `0.0.20`, `/Users/givigelashvili/Development/mlblood/FUTURE.md`, and `/Users/givigelashvili/Development/mlblood/LIMITS.md`:

### 2.1 Verified Capabilities
* **Zero GC, zero hidden RC**: 24-byte `{ ptr, len, cap }` buffers; `str` stores ≤23 bytes inline; deterministic drops.
* **Confirmed working on this machine**: ASan, TSan (~2 s process startup → loop stress cases inside a single process), and UBSan builds; `PoolTasks` workers match main-thread stack depth (~400,000 small frames); `std.simd.u8x16.swizzle` / `u8x32`; linear records + `Shared.with` in `blood-ml`; `std.arena.Arena`, `SlabArena`, `std.IdSet`, `std.Worklist`, `std.BitSet`, `std.hash.Blake3`/`WyHash`, `std.bytes.Bytes`, `bind.Pack`, `std.json`, `std.sys.Fs`/`Net`/`Poll`/`Process`; `blood build --release --opt 3|z --lto full --pgo`, `blood profile --lines --alloc --heap-live --static --against`, `@overflow(wrap)`, `@inline`/`@cold`, `@budget(...)`.

### 2.2 Hard Constraints & Verified Engineering Rules
1. **Pre-alpha stability & safety**: Pin exact Blood `0.0.20` and `blood-ml` commits in CI; run `--asan`/`--tsan`/`--ubsan` suites; isolate OS/std hooks in `bpurs_base`.
2. **No stored capturing closures (Rule 15), no `dyn` traits, no associated types, no HKTs**: Use explicit mutable context structs, flat `enum` worklists/frames, explicit undo-trail stacks, and inline call-site callbacks (`f : a -> b fails e`).
3. **Fatal traps/crashes kill the entire process (0 bytes stdout)**:
   * A stack overflow or runtime trap in a worker terminates the process with `SIGBUS` / exit 101 and zero JSON output for Spago.
   * **Rule**: "Worker failure releases reservations" applies **only to typed `fails` errors**. Enforce explicit recursion/nesting depth checks *before* recursing, use named `loop go(...)` + heap worklists (`Vec Frame`), and route recoverable internal compiler errors through a typed `InternalError` failure that emits structured `--json-errors` diagnostics.
4. **Compact node layouts & Arena growth**:
   * **`@derive(std.SoA)` refuses enums** in Blood `0.0.20`, and a 7-variant Blood enum takes **24 bytes vs. 12 bytes** for a flat packed struct `{ tag : u8, a : u32, b : u32 }`. Benchmark and lock compact packed-struct IR layouts in Phase 0B—they directly govern peak RSS!
   * `std.arena.Arena` is a single growable buffer whose growth briefly holds 2× memory → **pre-reserve capacities from source byte length** and include growth headroom in peak RSS accounting.
5. **Blood ownership & cross-worker interface sharing rules**:
   * An outstanding `view` into an arena blocks mutating that arena → copy small `Copy` descriptors/IDs before mutating or recursing.
   * Split `CheckCtx` into disjoint arena stores (`types`, `metas`, `rows`, `constraints`, `evidence`, `trail`, `diags`); separate immutable input arenas from mutable output arenas across passes.
   * Never retain borrowed source slices (`view str`) or `CheckCtx`-bound `TypeId`s inside long-lived summaries; promote finalized types into independently owned `InterfaceArena`s before dropping `CheckCtx`.
   * **Cross-worker interface sharing** (§4.3): pushing to `Vec<Interface>` while a worker borrows fails (`live_view`), and `Shared.with` cannot return any `view` (`view_escapes`) → pass `Vec<Shared<Iface>>` per job (verified clean under ASan & TSan!).
   * Safe source snapshotting: default to bounded `Fs.read` into owned `Bytes` buffers for live user-edited sources; reserve `mmap_ro_os` strictly for immutable/locked files.
   * Hidden-clone discipline: use `get_view`/`at_view`/`v[i]`/`: view str`; test `@budget(max_heap_allocs: 0)` on private test wrappers both on the main thread and inside worker threads.
6. **190-level resolve depth limit & checked arithmetic**:
   * Use `case` and lookup tables instead of long `else if` chains.
   * Apply `@overflow(wrap)` **only** to hashers, SIMD scanners, and bitsets—**never** to arena offsets, lengths, `SliceRange` math, or checked `u64 -> u32` narrowing.
7. **Typed IDs vs. binary size & `blood-ml` workspace builds**:
   * Keep typed IDs at API boundaries backed by shared `u32` core algorithms behind `@inline` adapters; measure binary sections in Phase 0B under `--opt 3`, `--opt z`, and `--lto full`.
   * Per `/Users/givigelashvili/Development/mlblood/FUTURE.md:273`, `blood-ml` translates all workspace members together (currently ~3 s for 11.8k LOC); benchmark workspace translation in Phase 0B and add hash-skipped/parallel file translation to `blood-ml` if it becomes slow at compiler scale.
8. **PureScript-specific stdlib primitives (`bpurs_base`)**:
   * **Unicode `GeneralCategory`**: compact ~10 KB 2-stage `const` lookup table pinned to `purs 0.15.17`'s Unicode data version.
   * **`PsString` (UTF-16 + lone surrogates)**: interned `PsStrId` with UTF-8 fast path + slow `Vec u16` table for lone surrogates; exposes both exact UTF-16 code-unit order (`Prim.Symbol.Compare`, `RowToList`) and Unicode code-point decoding (`Prim.Symbol.Cons`, reverse `Prim.Symbol.Append`).
   * **Arbitrary-precision signed `BigInt`**: `data BigInt = Small i64 | Big { neg : bool, limbs : Vec u64 }`.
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
│   ├── bpurs_typecheck/  # SCCs, PolyKinds, transactional Unifier, Rank-N, multiset rows, 6-step solver, Prim.*, Coercible, derive, compat exhaustiveness, general + unused-import lint
│   ├── bpurs_elab/       # Pre-optimization Elaborated IR, source-metadata sidecar, regrouping, dict CSE, lazy-init plan, baseline ESM+TCO+#__PURE__ emitter, streaming CoreFn & Docs Bytes emitters
│   ├── bpurs_cache/      # .psmi versioned sectioned format (bind.Pack), 6-fingerprint + negative-dep tracking, partial-success manifest commit, stock cache-db.json invalidation
│   ├── bpurs_core/       # Optimized Typed Core IR (ANF + join points + composable effect flags + representation regions + structural IR verifier)
│   ├── bpurs_opt/        # Phase 5 Tier 1 (purs-backend-es parity + representation analysis) + Phase 6 Tier 2 (verified representation/CPR/decision-tree opts)
│   ├── bpurs_js/         # Direct Bytes ESM emitter, canonical ABI & lazy-init codegen, JS escaping, VLQ v3 Unicode-column sourcemaps
│   ├── bpurs_driver/     # Incremental discovery, manifest check, coordinator-owned DAG + credit-bounded deadlock-free worker protocol
│   └── bpurs_cli/        # Drop-in `purs` CLI (compile, graph + pursArgs/+RTS, --version, Spago 1.0.6 flags/streams), Phase 7 daemon/bundler/ide/docs/repl
└── tests/
    ├── oracles/          # Pinned purs 0.15.17 (+ CST/resolve library test driver), purs-backend-es, spago 1.0.6, package sets
    ├── compat/           # Official 0.15.17 passing/failing/warning + public JS ABI & #__PURE__ bundle suite + adversarial regression suite
    ├── incremental/      # Randomized incremental == clean equivalence (incl. failed/cancelled builds & cache fault injection)
    └── bench/            # 4-way compile-time (Spago primary), RSS, binary-size, and V8/JSC runtime benchmarks
```

---

## 4. End-to-End Pipeline, Concurrency Protocol, Interfaces & Caching

### 4.1 Two-Stage Readiness Pipeline (Incremental-First, Target-Aware)
Do not full-parse unchanged modules, do not freeze optimization facts before running the optimizer, and gate target-specific work (including JS FFI validation) on `--codegen`:

```text
1. Discover files (globs, --source-globs-file, --exclude-files) & validate previous manifest content hashes
   • If taking over an output/ dir containing stock `cache-db.json`, remove/invalidate `cache-db.json`
     immediately so a later stock `purs` run cannot silently reuse bpurs JS or mix ABIs!
                    ↓
2. Check Source, Foreign (when JS requested), and Artifact fingerprints against cached manifest
                    ↓
3. Header-parse ONLY changed modules (module name + imports) and update dependency DAG
                    ↓
4. Load required .psmi sections lazily into `Shared<Iface>` handles (Semantic section for typecheck;
   Opt Summaries only when optimizing)
                    ↓
5. Coordinator-owned DAG with credit-bounded & byte-budgeted worker pool (two readiness gates per module):
   [Stage A — Typecheck & Elaborate]
     Full CST parse → Lower to AST [DROP CST after extracting source sidecar if docs/corefn requested]
     → Resolve & Fixities → Typecheck & Compat Exhaustiveness
     → Promote finalized types/evidence into owned `Shared<Iface>` & `ElaboratedModule` [DROP AST, DROP CheckCtx]
     → General lint + post-check unused-import lint → Lower guards → Regroup bindings → Dict CSE
     → FREEZE Semantic Interface (.psmi Semantic section) ──▶ RELEASE dependent Stage A jobs!
     → Stream requested compatibility adapters straight to Bytes: `corefn.json` / `docs.json` [DROP source sidecar]
   [Stage B — Backend Lowering, Optimization & Emission (skipped if --codegen excludes js)]
     • Wait until consumed dependencies' Stage B Optimization Summaries are ready (in --release)
     • --dev: Baseline JS (`/* #__PURE__ */`, dict CSE, baseline TCO, guarded lazy init) from Elaborated IR [DROP Elaborated IR]
     • --release: Lower Elaborated IR → Typed Core [DROP Elaborated IR]
                  → Run Tier 1 / Tier 2 passes [DROP previous pass arena after each pass]
                  → Finalize Runtime ABI, Optimization Summaries & positive/negative dependency read sets
                  → FREEZE ABI + Optimization sections ──▶ RELEASE dependent Stage B jobs!
                  → Emit JS + optional sourcemaps + validated/copied foreign.js (only when js requested) [DROP Core/Opt arenas]
                    ↓
6. Manifest commit (BOTH on full success AND on failed/cancelled builds for every module that succeeded!):
   Record per-module content hashes of all emitted artifacts + `.psmi` in the build manifest via atomic rename.
```

### 4.2 Verified Deadlock-Free Coordinator & Stage B Admission Protocol
Because Blood channel cancellation does not wake blocked `send`/`recv` and naive bounded result channels deadlock when `ready_jobs >> capacity`:
1. **Strict Credit Invariant (fixes P0-1)**:
   * Maintain `in_flight = queued_work + running_workers + undrained_results`.
   * **Hard invariant**: `in_flight <= results.capacity` at all times!
   * When `in_flight == results.capacity` (zero credit left), the coordinator **must `recv` from `results` and must NEVER `send` to `work`**. Workers therefore never block returning a result.
2. **Stage B Deadlock-Free Admission (fixes P0-2)**:
   * A Stage A–finished module retaining its Elaborated IR + byte reservation while waiting on a dependency's Stage B would deadlock an oversized dependency waiting for `reserved_bytes == 0`.
   * **Rule**: **Always admit the topologically earliest pending Stage B job regardless of the byte budget** (and permit spilling/dropping waiting Elaborated IR if active bytes exceed threshold), guaranteeing forward progress in `--release`!
3. **Oversized Stage A Policy**: If a single Stage A job exceeds `max_active_bytes` with no pending Stage B blockers, admit it exclusively once `reserved_bytes == 0`.
4. **Cancellation & Typed Failure Shutdown**: On fatal error or cancellation, coordinator sets atomic `cancelled`, closes `work` (`Channel.close` wakes idle workers), drains remaining in-flight `results` (releasing byte reservations and dropping owned linear payloads including `Vec<Shared<Iface>>`), commits all modules that succeeded (§4.5), and joins every `fork` handle.
5. **Mandatory Phase 0B Stress Matrix (looped in one process under ASan, TSan, UBSan with real owned `Vec<Shared<Iface>>` results)**:
   1. 1 worker + capacity-1 queues completes without deadlock.
   2. **Long ready list** (4 workers, work cap 4, results cap 4, 100+ ready jobs) completes without deadlock.
   3. Cancellation while work queue is full terminates and joins all workers.
   4. Cancellation while results queue is full reclaims all owned results.
   5. Typed worker failure while holding byte reservations releases all reservations & handles.
   6. Single oversized module exceeding byte budget completes exclusively.
   7. **Stage B admission under byte pressure**: Stage A–finished dependents holding reservations while waiting on an oversized dependency's Stage B completes without deadlock.
   8. Repeated failed builds retain zero arenas and show no unbounded capacity growth.

### 4.3 Cross-Worker Interface Sharing & Cross-Module Type Identity (Verified in Blood `0.0.20`)
In a real 377-module package set, modules average **71 transitive dependencies (max 270)**—decoding per consumer would read **57.7×** total interface bytes. Meanwhile Blood `0.0.20` forbids borrowing from a growable `Vec<Interface>` across forked workers (`live_view`) and forbids returning any `view` from `Shared.with` (`view_escapes`).
* **Verified ownership model (tested clean under ASan & TSan in Blood `0.0.20`)**:
  * Every finished module's promoted interface lives in an immutable linear `Shared<Iface>`.
  * Before dispatching a job, the coordinator shares the module's dependency slice (`Vec<Shared<Iface>>`) into the job payload; the worker explicitly releases every `Shared<Iface>` on all exit paths (via `defer` / `drain_with`).
  * Workers read dependency data inside `Shared.with` by copying compact `Copy` descriptors/types into their local `mut` context (never returning borrowed views).
  * **Cross-module type identity**: Inside a checking context, local types use `LocalTypeId(u32)` while foreign types carry **`(InterfaceIx, TypeId)`** (a compact 8-byte `Copy` pair indexing the job's `Vec<Shared<Iface>>` + that interface's promoted `InterfaceArena`), benchmarked for lookup cost in Phase 0B!

### 4.4 Arenas, Packed Node Layouts, `SliceRange`, Interning & Earliest Reclamation
1. **Earliest Arena Reclamation**:
   | Store | Earliest Reclamation |
   |---|---|
   | CST | Immediately after lowering & extracting source sidecar (if `docs`/`corefn` requested) |
   | AST | Immediately after elaboration & optional docs extraction |
   | `CheckCtx` | Immediately after promoting finalized types/evidence into owned `Shared<Iface>` & `ElaboratedModule` |
   | Elaborated IR | Immediately after requested adapters (`corefn`/`docs`) and backend lowering |
   | Previous Opt Arena | Immediately after the next optimization pass finishes consuming it |
2. **Compact Packed Node Layouts & Arena Pre-Reservation**:
   * Benchmark packed flat struct nodes (`{ tag : u8, a : u32, b : u32 }`, 12 bytes) vs. Blood enums (24 bytes) in Phase 0B—do not rely on `@derive(std.SoA)` on enums (unsupported in Blood `0.0.20`).
   * Pre-reserve `Arena` capacities from source byte length to avoid transient 2× growth spikes; account for growth headroom in peak RSS.
3. **`SliceRange` scratch-stack protocol**:
   * `mark() -> u32`, `push(id)`, `commit(mark) -> SliceRange` (copies `scratch[mark..]` into pool AND restores scratch height to `mark`), `abort(mark)`. Transactional parser rollback restores every affected pool high-water mark. Checked `u64 -> u32` narrowing only.
4. **Spans & Unicode columns**:
   * `Span { start : u32, end : u32 }` (8 bytes, module-local); `FullSpan { source : SourceId, span : Span }` across modules. Line binary search + exact PureScript Unicode source column conversion (`CST/Positions.hs`) for diagnostics and UTF-16 columns for VLQ v3 sourcemaps.
5. **Interner architecture**:
   * Small immutable `const` keyword/builtin table + module-local interners on the hot path + stable external identities `(ModPath, Namespace, CanonicalName)` + promoted interface string table inside each `Shared<Iface>`. Persistent hashes use canonical UTF-8/UTF-16 bytes, never process-local IDs.
6. **Peak-RSS Accounting**: Sum source snapshots, interners, resident `Shared<Iface>`s, active `CheckCtx`/trails, optimizer worklists, pending `Bytes` buffers, arena growth headroom, and worker stacks + retained buffer capacity.

### 4.5 `.psmi` Sectioned Cache, 6 Fingerprints, Negative Deps & Partial-Commit Semantics
`bind.Pack` encodes individual sections inside a **versioned, random-access sectioned container** with independent lazy section decoding:

| Fingerprint | Contents | Invalidation Scope |
|---|---|---|
| **1. Source** | Source bytes + frontend flags | Reparse & recheck module |
| **2. Semantic Interface** | Exported schemes, kinds, synonyms, constructor visibility, roles, classes, instances, chains, fixities, re-export identities, and **canonical non-quadratic transitive closure fingerprint** (shared refs / lazy traversal—never quadratic eager copies) | Recheck affected dependents |
| **3. Runtime ABI** | Exported JS names, constructor ABI mode & layout, worker signatures/arities, dict layout, calling conventions | Regenerate affected consumers |
| **4. Optimization Facts** | Per-binding unfolding, arity, effect flags, representation summary, specialization facts (tracking private helper deps) | Re-optimize consumers whose recorded positive OR negative read changed |
| **5. Foreign** | Complete foreign JS bytes + presence/absence + FFI mode (gated by JS target) | Revalidate & re-emit when JS target is active |
| **6. Artifacts** | Compiler/schema version, target (`--dev`/`--release`), ABI/fast-and-loose flags, `--codegen` targets, directives, sourcemap/comment/prefix opts | Regenerate requested outputs |

* **No artifact generation stamping (fixes P0-4)**: Never embed build/generation IDs inside emitted JS, `corefn.json`, or `docs.json` (preserving byte-identical determinism across builds and working cleanly with fixed `output/<Mod>/index.js` paths). Instead, the build manifest records per-module **content hashes** of every emitted artifact and `.psmi`. State plainly that a mid-build crash can leave mixed JS in `output/` until the next build detects mismatched hashes and repairs them cleanly.
* **Partial commit on failed/cancelled builds (fixes P0-5)**: Commit manifest entries for **every module that succeeded**, even when another module fails or the build is cancelled (matching stock `purs` so fixing 1 type error recompiles only that module). Fuzz partial-failure recovery in Phase 4!
* **Re-optimization input cost**: `.psmi` intentionally stores no full module function bodies by default. When a consumer's recorded optimization fact changes, the consumer **reparses and rechecks** before re-optimizing (accepted explicitly in incremental budgets; optional cached Elaborated/Core IR may be evaluated in Phase 5+ only if profiling shows re-opt latency matters).
* **Fresh-process `--dev` rule**: `--dev` persists the full Semantic Interface + Runtime ABI payload in `.psmi` so fresh invocations check edited modules without recompiling dependencies.
* **Negative dependency tracking**: Consumers record unavailable/over-threshold unfolding lookups so a private edit making `A.f` newly inlineable invalidates consumers that queried `A.f`.
* **Stock `cache-db.json` safety**: Remove/invalidate `output/cache-db.json` whenever `bpurs` writes to `output/` so stock `purs` cannot silently reuse `bpurs`-generated `index.js` files.
* **Diagnostics vs. artifact equality**: Separate incremental **artifact equality** from **invocation-specific warning replay** (stock `BuildPlan.hs` returns no warnings for prebuilt modules).

### 4.6 Explicit Compiler Resource Budgets & Exhaustion Semantics
* **Optimization fuel / unfolding size / specialization / code-growth cap**: conservatively abandon the optimization (never fail or miscompile).
* **Instance-solver depth / fuel / backtracking limit**: emit an explicit resource diagnostic; **never treat exhaustion as a false proof of `Apart`**.
* **Parser lookahead / nesting budget**: check *before* recursing (preventing worker SIGBUS crashes!); emit an explicit resource diagnostic; **never silently choose an alternate grammar production**.
* **Exhaustiveness uncovered-case search cap**: match stock `purs`'s conservative bounded search.
* **Diagnostic accumulation budget**: cap retained diagnostics with an explicit truncation notice.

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
2. **Rigid skolems (independent identity & scope)**: `Skolem { id : SkolemId, scope : ScopeId, name : SymId, kind : TypeId }`—skolem equality compares `SkolemId` (`Unify.hs:117–142`).
3. **Explicitly bound variables**: `BoundVar { id : BinderId, name : SymId, kind : TypeId, visibility : Invisible | Visible }` (or de Bruijn indices), preserving exact binder order, quantification order, and kind-dependency checks.
4. **Distinct Type Application vs. Kind Application** nodes.
5. **Constraints, dictionary evidence terms, and unresolved evidence holes**.
6. **Type synonym definitions & instantiated expansions**: reject under-saturated synonyms with reference diagnostic precedence (`Synonyms.hs`) and check synonym cycles.
7. **Kinded empty rows & row tails**, plus **cross-module foreign type references `(InterfaceIx, TypeId)`**.

Key typechecker contracts:
* **Occurs check, level adjustment & capture-avoiding substitution** across both kinds and types.
* **Complete skolem-escape validation pass** across kinds, types, nested binders, and elaborated expressions.
* **Exact PureScript subsumption (`Subsumption.hs`)**: prohibit dictionary insertion under function components and record fields.
* **Generalization, holes & diagnostics**: local binding generalization, explicitly typed polymorphic recursion, rejection of inferred recursive groups with unresolved generalized constraints, **typed holes (`?hole`) with candidate search**, **type wildcard (`_`) warnings distinct from `@_`** VTA wildcards, transitive export checks, and hidden-constructor warnings.
* **Transactional speculative unification**: O(1) snapshot, O(mutations) rollback trailing all union-find/meta/arena/evidence/constraint/diagnostic/memo mutations, enforcing that no speculative ID escapes its transaction.
* **Finalization & Ownership Promotion**: zonk/validate exported schemes, evidence, and elaborated expressions, then promote into an independently owned `Shared<Iface>` so `CheckCtx` drops immediately.
* **Multiset Rows (Stable Duplicate Ordering)**: arbitrary `PsString` labels, **stable normalization** by UTF-16 label order preserving original order among duplicate labels (`(a :: Int, a :: String)` ≠ `(a :: String, a :: Int)`), shared prefixes with lazy versioned normalization respecting rollback & meta links, open/shared-tail unification + occurs checks, left-biased `Union` (reverse subtraction from right end), `Nub` first occurrence, residual `Union`/`Lacks` constraints, arbitrary row kinds.

### 5.3 Dedicated Constraint-Solving Architecture
1. **Corrected 6-Step Instance Resolution (`Entailment.hs:264–328, 735–766`)**:
   1. Candidate discovery in exact evidence context and full chain order (output-sensitive index covering nullary classes, wildcard heads, multiple determinants, kind args, empty-determinant fundeps).
   2. Directional positional matching without mutating wanted types.
   3. **Functional-dependency covering-set closure** over matched positions *(before rejecting on non-determined output disagreements!)*.
   4. Classify `Match | Apart | Unknown` with repeated-variable consistency from relevant non-determined positions (`C Int Boolean` vs. `instance C Int String | i -> o` commits on input `i` and surfaces output mismatch via unification; `Same t t "Y"` against rigid `t` and `Int` → `Unknown`).
   5. Select and commit evidence (`Unknown` blocks only subsequent alternatives in the affected chain; commitment prohibits falling through to `else`).
   6. Unify determined outputs, solve prerequisites, and revisit deferred work (committed prerequisites may defer/generalize where permitted without fallback).
2. **Orphan, overlap & contextual evidence**: Covering-set-aware orphan & apartness overlap checks; no unconditional per-module ground dictionary memoization.
3. **Complete Compiler-Solved Constraint Set**: `Prim.Row` (`Cons`, `Lacks`, `Union`, `Nub`), `Prim.RowList.RowToList`, `Prim.Symbol` (`Compare` UTF-16 units; `Cons` decoded Unicode code point; forward vs. reverse `Append`), `Prim.Int` (`Add`, `Mul`, contextual `Compare`, `ToString`), `Prim.Boolean`, `Prim.Ordering`, `Prim.Partial`, `Data.Symbol.IsSymbol`, `Data.Reflectable.Reflectable` (`Int`/`Symbol`/`Boolean`/`Ordering`), `Prim.TypeError` (`Fail`, `Warn`).
4. **Dedicated `Coercible` Solver**: Separate given/wanted constraints, canonicalization, inert sets, rewriting, reprocessing, higher-kinded partial constructors, nominal args under unknown constructors, representational decomposition, phantom args, nominal foreign data, newtype visibility across qualified/hiding/re-export imports, recursive newtype termination, row coercions.
5. **Full Deriving Coverage**: `Eq`, `Eq1`, `Ord`, `Ord1`, `Functor`, `Foldable`, `Traversable`, `Bifunctor`, `Bifoldable`, `Bitraversable`, `Contravariant`, `Profunctor`, `Generic`, `Newtype` (variance-sensitive), plus standalone `derive newtype instance` (trailing param removal & superclass checks, `Deriving.hs:118–160`).

### 5.4 Exhaustiveness, General Linter, Regrouping & Three-Stage Recursion
* **Compatibility Exhaustiveness (during typechecking)**: runs before value inference to insert `Partial`, lowers guards afterward, matches stock `purs`'s conservative redundancy & bounded uncovered-case search; separate from Phase 6 decision-tree compilation.
* **Full Lint Pass (post-typecheck)**:
  * Unused-import lint (after typechecking so `Coercible`-only constructor imports count as used).
  * **General linter** matching stock `0.15.17` warnings: `UnusedName`, `ShadowedName`, `MissingTypeDeclaration`, `MissingKindDeclaration`, `UnusedExplicitImport`, `UnusedDctorExplicitImport`, `ImplicitQualifiedImport`, `ScopeShadowing`, etc.
* **Post-check binding-group recreation & Dictionary CSE**: recreate logical binding groups (`Make.hs:90–135`) and run **stock dictionary CSE** (`eqMaybe1`, `var eq1 = eq(dictEq)`) before emitting both Baseline JS and `corefn.json` so dictionaries aren't rebuilt on every call!
* **Three-Stage Recursion & Initialization**:
  1. SCC binding groups for inference & generalization.
  2. Immediate-dependency analysis rejecting strict cycles (`x = x`).
  3. **JS-specific runtime initialization analysis**: delay/force analysis emitting guarded memoized lazy initializers (`CoreFn/Laziness.hs` equiv.) for valid recursive bindings/dictionaries (e.g., `Effect`), kept JS-specific (CoreFn preserves logical recursive groups), recomputed after inlining/specialization and **revalidated after final hoisting & DCE**.

### 5.5 Spago `1.0.6`, CLI & Target-Dependent FFI Contract
* **CLI & Streams**:
  * `--version` (`0.15.17`), `compile`, `graph`, comma-separated `--codegen` (`js`, `sourcemaps` [implies `js`], `corefn`, `docs`), `--json-errors` (`compile` diagnostics on **stdout**; `graph` diagnostics on **stderr**, graph JSON on **stdout**), `--source-globs-file`, `--exclude-files`, `--comments`, `--no-prefix`, `--verbose-errors`, `-o/--output`, ESM `package.json` in `output/`.
  * **Spago `pursArgs` & `+RTS` compatibility**: Spago passes `pursArgs` to `purs graph` as well as `purs compile`, so **`bpurs graph` must accept `--release`, `--abi`, and `--fast-and-loose`**, and both `compile` and `graph` must accept and ignore GHC's `+RTS ... -RTS` flags!
* **Codegen-Target-Dependent FFI Processing**:
  * JS FFI discovery, validation, and `foreign.js` copying are **gated on `js` being requested** (`--codegen corefn,docs` succeeds without `.js` FFI files).
  * Cover FFI presence/absence, missing/unused/unnecessary implementations, invalid exported identifiers, recognized CommonJS vs. mixed module syntax, 3-way scanner (`Validated | DefinitelyInvalid | Unrecognized`) differential-tested against the reference parser's recognition boundary, and incremental `corefn,docs` ↔ `js` transitions. Preserve foreign bytes & init side effects; never infer purity from incomplete JS parsing.

---

## 6. Deep Dive: Elaborated IR, Typed Core & JS Optimization

### 6.1 Elaborated IR, Source Sidecar & Three Independent Consumers
Maintain a **pre-optimization Elaborated IR (`bpurs_elab`)** plus a **source-metadata sidecar** (declaration order, doc comments, explicit user type signatures; **counted in every Spago 4-target benchmark** because Spago always requests `corefn,docs`!):

| Consumer | Required Inputs | Notes |
|---|---|---|
| **Baseline JS (`bpurs_elab` → `bpurs_js`)** | Elaborated expressions, evidence, regrouped bindings, dict CSE, `/* #__PURE__ */`, JS lazy-init plan, baseline TCO | Reference-compatible execution from Phase 2 onward |
| **CoreFn Adapter (`--codegen corefn`)** | Logical regrouped bindings + dict CSE (without JS lazy wrappers), constructor/re-export/foreign metadata, reference normalization & renaming | **Streamed directly to `std.bytes.Bytes`**; gated by running pinned `purs-backend-es` on our `corefn.json`! |
| **Docs Adapter (`--codegen docs`)** | Source-metadata sidecar, original declarations, resolved identities, comments, checked environment | **Streamed directly to `std.bytes.Bytes`**; matches `Docs/Convert.hs` |

Lowering `Elaborated IR → Optimized Typed Core (ANF + Join Points)` feeds Tier 1 & Tier 2 optimizations (`bpurs_core` + `bpurs_opt`), checked after every pass in test builds by the **structural IR verifier**.

### 6.2 Complete Canonical JS ABI & Shared Primitive Semantics Table
* **Complete Canonical JS ABI** (externally observable at module exports, `foreign import`, `unsafeCoerce`, and cross-module boundaries in default builds):
  * **ADT Constructors**: constructor functions with prototypes, `.create` factory, `.value` singleton for nullary constructors (`Nothing.value === returnedNothing`), `value0`/`value1`/... payload fields, `x instanceof Ctor` compatibility (`CodeGen/JS.hs:336–354`).
  * **Newtype Constructors**: erased runtime payload values + plain identity constructor function `var Age = function (x) { return x; };` (verified in stock `0.15.17`: **`Age.create` does NOT exist** and is `undefined`!).
  * **Tree-Shaking Annotations**: emit **`/* #__PURE__ */`** annotations on pure top-level applications, constructor calls, and hoisted dictionaries matching stock `0.15.17` (verified: stripping `/* #__PURE__ */` bloated a small `bun build --minify` bundle 7× from 8 KB → 56 KB!).
  * **Typeclass Dictionaries**: canonical property names, superclass projections, dictionary CSE hoisting, and deferred/lazy dictionary initialization.
  * **Functions, Effects & Data**: `Effect a` ↔ `() => a`; `FnN`/`EffectFnN` ↔ `(a0, ..., aN) => r`; curried `a -> b` ↔ `a => b`; `Record` ↔ plain JS object with exact keys/order; `Array` ↔ JS `Array`; `Int`/`Number`/`String`/`Char`/`Boolean`/`Unit` (`undefined`).
  * **Module Namespace & Baseline Record Updates**: canonical exports, re-exports, JS name mangling, init order; closed-row updates emit direct object literals; open-row updates preserve stock own-property copy-loop semantics (`__proto__`, `constructor`, getters, proxies, computed labels, nested updates).
* **Shared Primitive Semantics Table (`bpurs_base`)** — single source of truth for constant folding, baseline emission, and Tier 1/2 optimization, encoding exact **operation-recognition boundaries**:
  * **Integer multiplication**: stock `((x * y) | 0)`—NOT `Math.imul` (`((2147483647 * 2147483647) | 0) === 0` vs. `Math.imul(2147483647, 2147483647) === 1`).
  * **Operation-recognition divergence (`zshr` & Booleans)**: saturated recognized `zshr` (`Inliner.hs:153–183`) emits `(-8 >>> 0) | 0 === -8`, whereas opaque higher-order foreign `Data.Int.Bits.js` returns `-8 >>> 0 === 4294967288`; recognized Booleans lower to short-circuit `&&`/`||`. Test saturated and higher-order calls separately!
  * **`0.15.17` shifts & floats**: `zshr (-8) 0`, `zshr (-8) 32`, negative shifts, `-0.0`, `NaN`, `±Infinity`, float non-associativity, `div`/`mod`. Pointer-compressed V8 uses signed 31-bit SMIs (never assume all 32-bit `Int`s stay unboxed SMIs).

### 6.3 Composable Effect Summary & Region Representation Analysis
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
Alongside independent per-expression metadata: **provenance** (PureScript immutable vs. foreign/aliased/mutable), **latent invocation behavior** (separating `Effect`/`ST` thunk creation from execution), and **calling convention & physical representation**.
* **Explicit per-transform legality predicates**: separate checks for **DCE** (removal), **CSE** (merging/sharing), **Inlining** (duplication/sharing), **Hoisting** (timing), and **Uncurrying `f(a)(g()) -> f$2(a, g())`** (`f(a)` cannot throw, diverge, write mutable state, call unknown code, or read mutable state mutated during `g()`).
* **Revalidate initialization dependencies after final hoisting & DCE**; `-- @inline` directives control profitability only, never purity.
* **Canonical vs. Specialized Representation Analysis *(lands in Phase 5)***:
  * External boundaries keep Canonical representation (§6.2) by default; Specialized representations are permitted strictly inside proven closed regions with verifier-checked agreement at joins, recursive calls, closures, dicts, and coercions.
  * **Representational equality (`Coercible` / newtypes) constrains physical layout** (`coerce :: Array (Maybe Age) -> Array (Maybe Int)` must agree on element layout!). Explicit boundary materializations are never assumed zero-cost.

### 6.4 Tier 1 Passes — Matching `purs-backend-es` (Phase 5)
Landed one pass at a time behind structural verification and differential validation, gated separately for **default Canonical-ABI `--release`** and **`--fast-and-loose --abi=tagged-*` (`purs-backend-es` parity)**:
1. Representation legality analysis (Canonical ABI default at public boundaries; `--abi=tagged-str`/`--abi=tagged-int` opt-in).
2. Newtype & `Coerce` runtime erasure (preserving plain identity function `var Age = x => x` when exported).
3. Directive system: `-- @inline` (`always`, `never`, `arity=N`, `export`), precedence, and dictionary-property directives.
4. Partial evaluation, constant folding & higher-order fusion (shared primitive recognition table + composable effect predicates).
5. Arity analysis & worker/wrapper uncurrying (`f$N` workers + canonical curried wrappers, guarded by intermediate-app effect legality).
6. Dictionary specialization & devirtualization (preserving concrete local evidence, superclasses, recursion).
7. `Effect` & `ST` fusion + uncurried `ST` + specialized foreign semantics (`STRef` unboxing strictly under proven non-escaping region & alias analysis including closures).
8. Self & mutually recursive TCO + join-point loopification (`while (true)` with fresh per-iteration bindings for closure-captured loop variables & simultaneous updates).
9. Post-optimization recursive initialization & hoisting/DCE revalidation.
10. Legality-gated DCE, CSE & lambda hoisting, preserving `/* #__PURE__ */`, direct `std.bytes.Bytes` ESM emission, and Unicode-column VLQ v3 sourcemaps.

### 6.5 Tier 2 Passes — Surpassing `purs-backend-es` (Phase 6)
Each pass lands behind structural IR verification, adversarial differential tests, and measured V8/JSC + allocation wins:
1. Region-proven Enum SMI integers (restoring canonical singleton identity if observable).
2. Region-proven Nullable `Maybe` unboxing (recursive sentinel exclusion on actual payload representation + `Coercible` layout agreement).
3. CPR / Scalar Replacement (SROA) on `Tuple`/`Step`/`Either` (complete alias/use analysis, preserved strict sub-evaluations, explicit materialization on escape).
4. Optimal Maranget Decision Trees + Flat Join-Point Control Flow (separate from compatibility exhaustiveness diagnostics).
5. V8 / JSC Shape Consistency & Range-Proven `Int32` Cleanup (preserving `((x * y) | 0)` overflow semantics).

---

## 7. Phased Execution Roadmap & Exit Gates

> Calendar estimates are hypotheses refined after Phase 0A/0B measurements. **Phase 0A can begin immediately.**

| Phase | Scope & Deliverables | Hard Exit Gate |
|---|---|---|
| **0A — Oracles & Baselines** | Pin `purs 0.15.17` (+ digest), install & pin `purs-backend-es` (+ `backend-es/test-snapshots`), pin `spago 1.0.6`, `node`, `bun`, `blood 0.0.20`, **`blood-ml` commit**, Unicode version, and compatible package sets. Build syntax, checking, runtime, and 4-way benchmark harnesses (Spago 4-target primary). | Reproducible oracle harness & measured baselines checked into `tests/bench/` |
| **0B — Blood & Core Spikes** | Build `bpurs_base` (`PsString`, `BigInt`, pinned ~10 KB Unicode table, `Span+SourceId` + Unicode columns, `Glob`, `PrimOps` table). Lock & spike: packed 12B struct vs. enum node layouts, `Vec<Shared<Iface>>` + `(InterfaceIx, TypeId)` lookup cost, `SkolemId`/`BinderId` transactional unifier + type promotion, `SliceRange` scratch stack + parser pool rollback, `.psmi` sectioned codec, credit-bounded deadlock-free scheduler + Stage B admission, resource-exhaustion & crash-reporting contract, `blood-ml` workspace timing, and binary-size experiment (`--opt 3`/`z`/`--lto full`). | All **8 concurrency stress tests** (looped in one process under ASan/TSan/UBSan) + pathological spikes pass; `@budget` hot paths green inside workers |
| **1 — Frontend** | Header parser, SIMD lexer, exact `0.15.17` CST layout + transactional parser (incl. attached `derive`, VTAs, lookahead), resolution, value+type fixities, desugaring, 3-way FFI scanner. | Header parity vs. `purs graph`; full-CST & resolution parity via pinned **reference-library test driver** on pinned compatible package sets |
| **2 — Executable Vertical Slice *(Prelude-free)*** | Basic type inference, `bpurs_elab`, ADTs, newtypes, records, baseline closed-row updates, simple matching, `/* #__PURE__ */`, minimal baseline ESM emitter + FFI. | **Prelude-free** programs + FFI execute against `0.15.17` on Node & Bun **+ handwritten JS consumer ABI test** (`Just.create`, `instanceof`, `.value0`, singleton `Nothing.value`, newtype identity fn `Age` with `Age.create === undefined`, mixed imports) + `bun build --minify` `#__PURE__` bundle-size test |
| **3A — Core Type System *(Prelude-free)*** | SCCs, PolyKinds, kind/type app split, full skolem escape pass, exact `Subsumption.hs`, under-saturated synonyms, stable multiset rows, VTAs, local generalization, polymorphic recursion, typed holes & wildcard warnings. | Partitioned **Prelude-free** upstream `0.15.17` positive & negative type-system tests pass (code + span diagnostic equality) & execute |
| **3B — Evidence, Solvers & Prelude** | Corrected 6-step solver, chains (`else`), fundeps, orphan/overlap checks, all `Prim.*`/`IsSymbol`/`Reflectable`/`Warn`/`Fail` solvers, inert-set `Coercible` + roles, full deriving + `derive newtype`, dict CSE, and recursive dictionary initialization needed to execute Prelude & evidence tests. | Prelude (`Data.Eq`, `Effect.Console`, etc.), dictionary-access ABI tests, superclass, coercion & deriving runtime tests match `0.15.17` |
| **3C — Full Compatibility & Spago** | Complete guarded lazy init, **reference-compatible baseline TCO** (passing `TCOMutRec.purs` 100k calls AND expected arity-mismatch stack-overflow cases), compat exhaustiveness (`Partial`), **general linter** + post-check unused-import lint, Spago `1.0.6` CLI/streams (`graph` accepting `pursArgs`, ignoring `+RTS ... -RTS`), streaming `Bytes` CoreFn & Docs adapters (with source sidecar, regrouping & dict CSE), codegen-target-dependent FFI. | Full official `0.15.17` suite (`passing`/`failing`/`warning` code+span match), pinned `purs-backend-es` consumes our `corefn.json`, and Spago ecosystem builds (`prelude`, `aff`, `argonaut`, `codec`, `halogen`, `spago`) pass on Node & Bun |
| **4 — Incremental & Parallel** | Full `.psmi` 6-fingerprint + negative-dep + partial-success manifest commit + stock `cache-db.json` invalidation, two-stage readiness DAG, credit-bounded + Stage B deadlock-free scheduler, non-quadratic transitive summaries. | Synthetic opt-dep tests, crash-repair & failed-build partial-commit tests, and randomized incremental-vs-clean artifact equivalence fuzzer green across edit classes & worker counts |
| **5 — Tier 1 (`purs-backend-es` Parity)** | `bpurs_core` + structural IR verifier + composable effect flags + **representation analysis** + Tier 1 passes landed individually (`@inline` directives, NbE/fusion, uncurrying, dict spec, `Effect`/`ST` + `STRef`, mutual TCO, post-opt init revalidation, DCE, opt-in `--fast-and-loose --abi=tagged-*`). | Zero regressions on `0.15.17` + ecosystem + Canonical ABI suites; repeat incremental equivalence with real opt consumers; **`--fast-and-loose --abi=tagged-*` matches pinned `purs-backend-es`** snapshots/perf/size; default Canonical-ABI `--release` meets its separate target |
| **6 — Tier 2 (Surpassing `backend-es`)** | Region-proven enum SMI ints, nullable `Maybe` unboxing, CPR/SROA, decision trees, V8/JSC shape & `Int32` tuning, PGO & compiler perf/size polish. | Per-pass structural verifier + adversarial suite + measured V8/JSC & allocation wins |
| **7 — Independent Tooling** | Persistent build daemon (`<15 ms` no-op / `<50 ms` warm edits), native whole-program JS bundler (`--bundle --entry`), live-arena `ide server`/`client`, `docs`, `repl`, `hierarchy`. | Independent integration gates per tool |

---

## 8. Mandatory Adversarial Regression Suite

Run continuously across Node (V8), Bun (JSC), clean vs. incremental, `--dev` vs. `--release` vs. `--fast-and-loose --abi=tagged-*`, and worker counts `1` vs. `N`:

| Area | Required Adversarial Cases |
|---|---|
| **Syntax & `0.15.17`** | Attached `derive` + standalone coexist, attached `derive newtype` rejection, `@_` vs. wildcard `_` warnings, `forall @a.`, ambiguous `do`/`ado`/guard prefixes, class-head row vs. kind lookahead, shebangs, CRLF/bare CR, Unicode columns (`CST/Positions.hs`), lone-surrogate strings, `-2147483648` |
| **Type Inference** | `SkolemEscapeKinds`, `PolykindGeneralizationLet`, `PolykindInstanceDispatch`, `Generalization1`/`2`, `VTAsClassHeads`, `forall a. a -> a` vs. `forall b. b -> b` skolem identity, higher-rank constrained records/functions (no dict insertion), under-saturated synonyms, typed holes |
| **Constraint Solver** | `InstanceChainSkolemUnknownMatch`, repeated vars (`Same t t "Y"`), `C Int Boolean` vs. `instance C Int String \| i -> o` (fundep closure before output rejection), empty fundep determinants, post-commitment deferral/failure (no fallback), contextual warnings/givens, `IsSymbol`/`Reflectable`, `Prim.Symbol.Cons` vs. `Compare`, solver fuel exhaustion (never false `Apart`) |
| **Rows** | Stable duplicate order `(a :: Int, a :: String)` ≠ `(a :: String, a :: Int)`, `RowUnion` reverse subtraction, `Nub` first-occurrence, open/shared tails, polymorphic row kinds, surrogate labels, 200+ field `Cons` chains |
| **Coercion, Deriving & Lint** | Hidden constructors, nominal foreign args, higher-kinded partial constructors, recursive newtypes, row coercions, `coerce :: Array (Maybe Age) -> Array (Maybe Int)`, `derive newtype` trailing params & superclasses, unused-import retention for coercion-only constructors, general linter (`UnusedName`, `ShadowedName`, `MissingTypeDeclaration`, `MissingKindDeclaration`) |
| **Runtime, ABI & Init** | Handwritten JS consumer (`Just.create`, `instanceof`, `.value0`, singleton `Nothing.value`, newtype fn `Age` with `Age.create === undefined`, dict access & dict CSE), `/* #__PURE__ */` `bun build --minify` tree-shaking size test, recursive dictionaries (`Effect`), forced lazy-init cycles, `TCOMutRec.purs` (100k calls + expected arity-mismatch overflow), `Partial` matches & guards, thunk creation vs. repeated execution, `--codegen corefn,docs` without `.js` FFI, `bpurs graph` with `pursArgs`/`+RTS ... -RTS`, unrecognized vs. CommonJS FFI |
| **Representations** | `Just Nothing`, `Just undefined` via unsafe code, `Variant`, `Foreign`, `Generic.Rep` round trips, open-record `__proto__`/`constructor`/getters/proxies |
| **Optimizer** | Closures capturing TCO loop vars across iterations, aliased/escaped `STRef`, intermediate throws/divergence/mutable reads in `f(a)(g())`, strict unused expressions, `unsafePerformEffect` / `Debug.Trace` ordering, CSE sharing vs. inlining duplication |
| **Numbers & Recognition** | `((2147483647 * 2147483647) \| 0) === 0` vs. `Math.imul`, saturated `zshr (-8) 0` (`-8`) vs. higher-order foreign `Data.Int.Bits.zshr` (`4294967288`), `zshr (-8) 32`, negative shifts, short-circuit vs. higher-order Booleans, `-0.0`, `NaN`, `Infinity`, float non-associativity, `div`/`mod` |
| **Incremental, Cache & Concurrency** | Private helper edits, negative-dep unfolding transitions (`None <-> Some`), transitive instance/re-export edits, role changes, FFI edits, `corefn,docs` ↔ `js` target switches, **failed/cancelled partial-commit recovery**, stock `cache-db.json` takeover invalidation, crash-repair with mismatched content hashes, **all 8 scheduler deadlock/cancellation stress tests** (incl. long ready list & Stage B oversized admission) looped in one process under ASan/TSan/UBSan, random module order, worker `1` vs. `N` byte-identical artifacts |
