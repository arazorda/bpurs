# bpurs architecture and development plan

## 1. Compatibility contract

`bpurs` targets PureScript 0.15.17 and ESM projects. All JavaScript builds use the same optimizer. A successful build must be usable from stock JavaScript consumers, including hand-written foreign modules. Changes to optimization must preserve evaluation order, exception behavior, termination, effects and observable representation.

Use stock `purs` for source acceptance, diagnostic codes and spans, graph output, runtime behavior and the public JavaScript ABI. Use the pinned `purs-backend-es` for CoreFn consumption and generated-code comparisons. The external backend's assumptions do not define language semantics. The [oracle manifest](tests/oracles/manifest.json) records the reference toolchain and corpus.

Focus on clean build time, peak RSS, incremental latency, native binary size and the speed and size of generated code. Measure these separately. The primary compile workload requests Spago's four targets in one invocation. Also measure JS alone, fresh-process rebuilds and the persistent daemon.

## 2. Implementation constraints

### 2.1 Toolchain

Use stock Blood 0.0.26+ and `blood guide`. Edit the workspace packages directly. Only the Unicode tables are generated. Regenerate them with `scripts/gen_unicode_table.py` using the pinned Unicode data.

### 2.2 Engineering rules

1. Check and lint the workspace, run the native test suite with sanitizers, then verify compiled programs on Node and Bun.
2. Keep worker state explicit. Transfer owned payloads and share immutable interfaces. Release all linear handles on every exit, including failed sends and cancellation.
3. Check nesting and work budgets before recursing. Return typed diagnostics on exhaustion. Keep cold, stack-heavy branches out of recursive frames.
4. Use compact arena indices and pooled child ranges. Reserve capacity from observed input sizes. Avoid repeated string construction and cloning inside hot loops.
5. Read mutable user sources into bounded owned buffers. Keep checking arenas separate from promoted interfaces and never share a borrow into a worker's temporary storage.
6. Use checked arithmetic for sizes, offsets, counters and narrowing. Confine intentional wrapping to operations whose semantics require it, including hashing and PureScript integer operations.

## 3. Workspace

| Package under `pkg/` | Responsibility |
|---|---|
| `bpurs_base` | IDs, strings, spans, diagnostics, primitives and Unicode data |
| `bpurs_syntax` | Lexing, layout, header parsing, CST and AST |
| `bpurs_resolve` | Dependencies, scopes, fixities, desugaring and FFI |
| `bpurs_typecheck` | Kinds, types, inference, constraints, lint and promoted interfaces |
| `bpurs_elab` | Checked expressions, evidence, binding groups, CoreFn and docs |
| `bpurs_core` | Core, effects, representations, verification, unfolding encoding and JS lowering |
| `bpurs_opt` | Optimization, specialization and final fact publication |
| `bpurs_js` | JS syntax, ABI helpers, simplification, emission, source maps and bundling |
| `bpurs_cache` | Fingerprints, module interfaces, artifact validation and manifests |
| `bpurs_driver` | Commands, parallel compilation, package snapshots, daemon and IDE |
| `bpurs_cli` | Process entry point |

## 4. Compilation and caching

### 4.1 Two-stage pipeline

1. Discover sources from globs and exclusions, identify changed inputs, parse headers and build the dependency graph. Check compatible cached outputs before scheduling work. Invalidate a stock `cache-db.json` when taking over its output directory.
2. **Stage A** parses changed modules, resolves names and fixities, checks types, runs lint and elaborates bindings. Promote semantic interfaces independently of later JS optimization. Generate requested CoreFn and docs from this logical program.
3. **Stage B** runs for JavaScript targets. Wait for the required dependency optimization facts. Lower to Core, optimize, verify and publish facts from the final program. Lower Core to JS, simplify, emit ESM and generate any requested source maps.
4. Drain artifact writes and propagate failures to dependents. Commit valid results in deterministic order. The CLI and daemon invoke the same compile scheduler. The daemon can retain validated sources, interfaces and facts across requests.

### 4.2 Coordinator and admission

The coordinator owns readiness, worker credits and byte reservations. Schedule by dependency priority and release resources on both successful and failed completion.

- Maintain `in_flight = queued_work + running_workers + undrained_results`. Never exceed the capacity of the results channel. Drain results before issuing more work when no credit remains.
- Budget held elaborations as well as active work. Permit a ready Stage B job to run when no other Stage B job is running, even under byte pressure. Completing it releases memory needed by its dependents.
- Allow an oversized Stage A job to make progress once competing work drains. The byte budget controls admission and cannot reject a valid module simply because that module is large.
- Keep independent branches running after a module failure. Block descendants of a failed module and exclude their invalid results from publication.
- On shutdown, close channels and drain pending jobs, writes and results. Cancellation alone cannot dispose of owned payloads or release blocked workers.

Exercise these properties on the production scheduler with long chains, wide graphs, one worker, oversized jobs, failed writes, broken siblings and incremental retries.

### 4.3 Interface sharing and identity

Workers share immutable promoted interfaces. Each job owns handles for its dependencies and must release them after use. Read through `Shared.with` and copy only the descriptors required by the local checking context. A foreign type reference uses the pair `(InterfaceIx, TypeId)`. Local type IDs only have meaning in their own arena.

### 4.4 Storage and lifetime

1. Release syntax, checking and elaboration arenas after their last consumer. Preserve source metadata separately for CoreFn, docs, diagnostics and maps.
2. Prefer flat arena data, narrow indices and pooled ranges for variable-length children. Account for peak memory while vectors grow.
3. A child-list builder marks the scratch height, accumulates IDs and commits the suffix to a pool. Both commit and abort restore the mark. Nested lists must never capture siblings.
4. Store module-local byte spans. Derive diagnostic positions from the line index, and source-map positions as zero-based UTF-16 offsets.
5. Use module-local interners for short-lived identities and stable qualified names at module boundaries.

### 4.5 Module interfaces, invalidation and package snapshots

The versioned `.psmi` container allows independent access to semantic, runtime and optimization data. The build manifest records dependency reads, output paths, lengths and checksums. Reject unknown schema and compiler versions. Rebuild invalid entries from source.

Manifest schema 6 stores up to 128 modules inline. For larger builds, group sorted entries by the low six bits of the module name's CRC32. Hash the encoded pages, write changed pages atomically, publish the 64-digest root last and reclaim superseded pages. Verify hashes, bucket membership, complete decoding and unique names on load. Package archives always embed their complete manifest.

| Fingerprint | Contents | Invalidation Scope |
|---|---|---|
| **1. Source** | Source bytes + frontend flags | Reparse & recheck module |
| **2. Semantic Interface** | Exported schemes, kinds, synonyms, constructor visibility, roles, classes, instances, chains, fixities, re-export identities, and **canonical non-quadratic transitive closure fingerprint** (shared refs / lazy traversal—never quadratic eager copies) | Recheck affected dependents |
| **3. Runtime ABI** | Exported JS names, constructor layout, worker signatures/arities, dict layout, calling conventions | Regenerate affected consumers |
| **4. Optimization Facts** | Per-binding unfolding, arity, effect flags, representation summary, specialization facts (tracking private helper deps) | Re-optimize consumers whose recorded positive OR negative read changed |
| **5. Foreign** | Complete foreign JS bytes + presence/absence + target selection (gated by JS target) | Revalidate & re-emit when JS target is active |
| **6. Artifacts** | Compiler and schema versions, normalized targets, directives, verification, comments, prefix and source-map paths | Regenerate incompatible outputs |

Record both successful and unsuccessful lookups of exported symbols and unfolding facts. A newly available fact can invalidate a consumer. A changed export that the consumer did not use need not force a rebuild. When facts require reoptimization, recover the consumer's program from source. Never stamp invocation IDs into deterministic artifacts.

Commit successful modules even when another branch fails. Remove stale entries for unfinished modules and validate on-disk content before reuse. Incremental builds must reproduce clean artifacts. Warning replay depends on which modules the invocation checked.

The CLI and daemon use the client's working directory for `.cache/bpurs/<digest>.bpkg`. Group registry and Git sources by package root. In topological order, hash each module's path, source, foreign code, artifact settings and imported module keys. Hash the ordered module keys for each package. Exclude packages that depend on workspace modules, directly or transitively. Include the emitted paths in each module's artifact fingerprint for CoreFn, docs and source maps. Preserve resolver order in cached interfaces and track that order for module re-exports.

With an empty output manifest, check archive bounds, membership, manifest checksum and every artifact hash before writing. Restore only packages whose dependencies also passed. Restore `module.psmi` files before admitting consumers to the scheduler. Retain interfaces and artifacts smaller than 4 KiB in compact buffers. For larger artifacts, retain the archive path, byte range and expected hash. Reopen without following symlinks and verify the bytes again immediately before writing. A missing or changed range fails that module’s write. Use up to four workers for validation, package publication and interface writes according to the task pool, job limit and batch size. Use up to six writers for a large backlog of restored files. Share writers between restoration and compilation. Claim contiguous groups of 32 files and service pending compiler output between groups. When restoring packages, reserve up to half of the default worker pool for writes. Honor explicit job limits. Include the manifest schema in package keys. Join those writes before committing the manifest and propagate failures to dependents. Each output owns its files.

Publish complete packages atomically, including when a separate application branch fails. Read and verify artifacts in parallel batches of up to 192 modules and 12 MiB, allowing a single larger package. Keep at most 512 MiB of package archives per working directory by pruning older archives after publication. This limit is best effort under concurrent builds. `--no-cache` bypasses reuse.

Accept repeated requests through `daemon client` using newline-delimited arrays of compile arguments. Keep one process per client and obtain the current connection details on each request.

Use synchronous kqueue notifications on macOS for one active workspace. Arm the outputs first, then the sources, existing foreign siblings, glob files, discovery directories and their ancestors. Validate stamps after registration. Check signalled paths directly on subsequent requests so atomic replacements remain visible. A membership or glob event requires discovery and fresh input registration. Output directory moves and queue errors invalidate the whole watch. Refresh a watch set after more than 128 paths change. Require at least 128 outputs, at most 8,192 outputs and module directories combined, fewer than 16,384 descriptors overall and spare process capacity. Check all stamps for each unwatched set.

On a warm request, validate the input set, file stamps, flags, output manifest and artifacts. Reuse the indexed graph across workspace and package edits. When imports change, replace the edited edges and compute canonical topological order. Recompute dependency bitsets, ordered edges and library proofs for the affected modules and their consumers. Use dependency reads to decide which consumers need recompilation. Rebuild the plan for changed membership, module names, foreign-file presence, library producers, incompatible flags or external outputs. Resolve cycles through the normal graph diagnostic path.

Keep output slots and the validated plan when a warm build commits a partial manifest. Retry failed and blocked modules on every request until they succeed. Match partial entries by name and restore the positional mapping when the manifest is complete. A scan that fails before scheduling keeps the previous source snapshots together for the next attempt.

Share immutable source payloads by source and foreign fingerprint. Share interface and optimizer data across outputs only when the complete `module.psmi` digests match. Keep per-output lookup tables and evict least recently used workspaces above eight entries or 64 MiB of estimated weight. Charge each workspace for source bytes, serialized interfaces and manifest, graph storage and per-module overhead. This estimate governs cache admission. It excludes active compiler work and allocator overhead.

### 4.6 Resource budgets

Optimization fuel, unfolding cost, round limits and code growth bound rewrites. Exhaustion stops optional rewrites while retaining a valid program. A failed verifier is a compilation error. Limit parser depth, solver work and diagnostic accumulation with explicit failures or diagnostics. Keep the stock conservative behavior when exhaustiveness search reaches its bound.

## 5. Frontend and type system

### 5.1 Lexer, CST Layout, Parser & `0.15.17` Syntax Coverage
* **Header parser**: Partial CST header parser matching `purs graph` (module name, imports, duplicate-module & cycle detection).
* **SIMD Lexer**: Borrow `[u8]` once; scan ASCII whitespace, comments, identifiers, strings, and newlines with `std.simd.u8x16`/`u8x32`; `@cold` slow path for `>= 0x80` Unicode classification (pinned to `0.15.17`'s Unicode version), escapes, shebangs, CRLF, bare CR, tabs.
* **Exact `0.15.17` CST Layout Machine & Transactional Parser**:
  * Full layout stack (`LytRoot`, `LytLet`, `LytLetStmt`, `LytWhere`, `LytOf`, `LytDo`, `LytAdo`, `LytCase`, `LytCaseBinders`, `LytCaseGuard`, `LytIf`, `LytThen`, `LytProperty`, `LytForall`, `LytDeclLhs`, `LytDeclGuard`, `in` unwinding, comment trivia).
  * Transactional parser checkpoints + full pool high-water rollback for unbounded-lookahead productions in `Parser.y` (ambiguous binder/expression prefixes in `do`/`ado`/guards; class-head row vs. kind lookahead).
  * Complete `0.15.17` syntax: **attached deriving clauses** (`derive (Eq, Ord)` coexisting with standalone instances, special `Generic`/`Newtype` handling, rejecting attached `derive newtype`), **visible type applications** (`@Type`, `@_`, `forall @a.`, kinded visible binders, constructor & class-member VTAs), separate value & type operator fixities (imported/re-exported, unary `-`), qualified `M.do`/`M.ado`, record puns & nested updates, wildcard sections `_.foo.bar`, `as`-patterns, class/instance method signatures, anonymous & generated instance names, type-level negative ints, partially applied type synonyms, `type role`, `instance ... else instance ...`, exact numeric literals & `PsString` surrogates.

### 5.2 Type-system invariants

Keep these representations distinct inside the checking arenas.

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
1. **Six-step Instance Resolution (`Entailment.hs:264–328, 735–766`)**:
   1. Candidate discovery in exact evidence context and full chain order (output-sensitive index covering nullary classes, wildcard heads, multiple determinants, kind args, empty-determinant fundeps).
   2. Directional positional matching without mutating wanted types.
   3. **Functional-dependency covering-set closure** over matched positions *(before rejecting on non-determined output disagreements!)*.
   4. Classify `Match | Apart | Unknown` with repeated-variable consistency from relevant non-determined positions (`C Int Boolean` vs. `instance C Int String | i -> o` commits on input `i` and surfaces output mismatch via unification; `Same t t "Y"` against rigid `t` and `Int` → `Unknown`).
   5. Select and commit evidence (`Unknown` blocks only subsequent alternatives in the affected chain; commitment prohibits falling through to `else`).
   6. Unify determined outputs, solve prerequisites, and revisit deferred work (committed prerequisites may defer/generalize where permitted without trying another instance).
2. **Orphan, overlap & contextual evidence**: Covering-set-aware orphan & apartness overlap checks; no unconditional per-module ground dictionary memoization.
3. **Complete Compiler-Solved Constraint Set**: `Prim.Row` (`Cons`, `Lacks`, `Union`, `Nub`), `Prim.RowList.RowToList`, `Prim.Symbol` (`Compare` UTF-16 units; `Cons` decoded Unicode code point; forward vs. reverse `Append`), `Prim.Int` (`Add`, `Mul`, contextual `Compare`, `ToString`), `Prim.Boolean`, `Prim.Ordering`, `Prim.Partial`, `Data.Symbol.IsSymbol`, `Data.Reflectable.Reflectable` (`Int`/`Symbol`/`Boolean`/`Ordering`), `Prim.TypeError` (`Fail`, `Warn`).
4. **Dedicated `Coercible` Solver**: Separate given/wanted constraints, canonicalization, inert sets, rewriting, reprocessing, higher-kinded partial constructors, nominal args under unknown constructors, representational decomposition, phantom args, nominal foreign data, newtype visibility across qualified/hiding/re-export imports, recursive newtype termination, row coercions.
5. **Full Deriving Coverage**: `Eq`, `Eq1`, `Ord`, `Ord1`, `Functor`, `Foldable`, `Traversable`, `Bifunctor`, `Bifoldable`, `Bitraversable`, `Contravariant`, `Profunctor`, `Generic`, `Newtype` (variance-sensitive), plus standalone `derive newtype instance` (trailing param removal & superclass checks, `Deriving.hs:118–160`).

### 5.4 Exhaustiveness, General Linter, Regrouping & Three-Stage Recursion
* **Compatibility Exhaustiveness (during typechecking)**: runs before value inference to insert `Partial`, lowers guards afterward, matches stock `purs`'s conservative redundancy & bounded uncovered-case search. Keep this check separate from decision-tree compilation.
* **Full Lint Pass (post-typecheck)**:
  * Unused-import lint (after typechecking so `Coercible`-only constructor imports count as used).
  * **General linter** matching stock `0.15.17` warnings: `UnusedName`, `ShadowedName`, `MissingTypeDeclaration`, `MissingKindDeclaration`, `UnusedExplicitImport`, `UnusedDctorExplicitImport`, `ImplicitQualifiedImport`, `ScopeShadowing`, etc.
* Recreate binding groups after checking and share dictionary expressions before producing CoreFn and Core.
* **Three-Stage Recursion & Initialization**:
  1. SCC binding groups for inference & generalization.
  2. Immediate-dependency analysis rejecting strict cycles (`x = x`).
  3. **JS-specific runtime initialization analysis**: delay/force analysis emitting guarded memoized lazy initializers (`CoreFn/Laziness.hs` equiv.) for valid recursive bindings/dictionaries (e.g., `Effect`), kept JS-specific (CoreFn preserves logical recursive groups), recomputed after inlining/specialization and **revalidated after final hoisting & DCE**.

### 5.5 Spago, CLI and target-dependent FFI

- Spago 1.0.6 calls both `graph` and `compile`. Parse shared options consistently, ignore the GHC `+RTS ... -RTS` block and reject unknown compiler options.
- `--json-errors` sends compile diagnostics to stdout. Graph diagnostics go to stderr so graph JSON can use stdout.
- Normalize `--codegen` before cache lookup. `sourcemaps` implies `js`. Discover and validate ESM foreign implementations and copy `foreign.js` only when JS is requested. CoreFn and docs must work without the foreign file.
- Check missing, unused and unnecessary implementations, invalid export identifiers, CommonJS and mixed module syntax. Preserve diagnostic precedence when typechecking also fails.

## 6. Elaboration and JavaScript

### 6.1 Consumers of elaborated code

Elaboration preserves logical binding groups, evidence, constructor metadata and source information. The CoreFn adapter consumes those groups without JS-specific lazy wrappers. Docs use declaration order, resolved names, comments, original type signatures and the checked environment. The JavaScript backend always lowers the elaborated program into Core before optimization.

### 6.2 JavaScript ABI and primitive semantics

The public ABI applies at exports, foreign calls, cross-module boundaries and unsafe observations.

  * **ADT Constructors**: constructor functions with prototypes, `.create` factory, `.value` singleton for nullary constructors (`Nothing.value === returnedNothing`), `value0`/`value1`/... payload fields, `x instanceof Ctor` compatibility (`CodeGen/JS.hs:336–354`).
  * **Newtype Constructors**: erased runtime payload values + plain identity constructor function `var Age = function (x) { return x; };` (verified in stock `0.15.17`: **`Age.create` does NOT exist** and is `undefined`!).
  * Mark pure top-level applications, constructor calls and hoisted dictionaries with `/* #__PURE__ */` so bundlers can remove unused values.
  * **Typeclass Dictionaries**: canonical property names, superclass projections, dictionary CSE hoisting, and deferred/lazy dictionary initialization.
  * **Functions, Effects & Data**: `Effect a` ↔ `() => a`; `FnN`/`EffectFnN` ↔ `(a0, ..., aN) => r`; curried `a -> b` ↔ `a => b`; `Record` ↔ plain JS object with exact keys/order; `Array` ↔ JS `Array`; `Int`/`Number`/`String`/`Char`/`Boolean`/`Unit` (`undefined`).
  * **Module Namespace & Record Updates**: canonical exports, re-exports, JS name mangling, init order; closed-row updates emit direct object literals; open-row updates preserve stock own-property copy-loop semantics (`__proto__`, `constructor`, getters, proxies, computed labels, nested updates).
* Keep constant folding, operation recognition and emission consistent for the following cases.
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
* Use specialized representations only in proven closed regions. Require layout agreement at joins, recursive calls, captures, dictionaries and coercions. Account for the cost of materializing the public representation. In particular, `coerce :: Array (Maybe Age) -> Array (Maybe Int)` must preserve the element layout.

### 6.4 Simplification and recursion

The pass order lives in [pipeline.blood](pkg/bpurs_opt/src/pipeline.blood). Erase newtypes and coercions where legal, simplify records and evidence, partially evaluate expressions and specialize curried functions. Keep the public wrappers and preserve the behavior of intermediate applications. Honor `-- @inline` directives subject to legality and resource limits.

Specialize dictionaries and parameterized instances using recorded dependency facts. Fuse Effect and ST computations only when order and aliasing permit it. Unbox references only if they cannot escape through closures or other aliases. Optimize array builders and loops without exposing mutable intermediates. Lower tail calls with simultaneous updates and fresh per-iteration values for captured variables. Recheck recursive initialization after hoisting and dead code elimination.

Validate the source and foreign implementations used for transformer specialization. Propagate that evidence along dependency edges and include the resulting decisions in the module's artifact fingerprint. Recognize State range traversals before and after partial application of `applySecond` and inlining of `flip`. For strict recursive StateT construction require a terminating Int countdown and a successful unit update. Preserve the order of payload evaluation when combining a lifted failure with a conditional. Keep ReaderT effects inside the returned thunk so repeated execution starts from the original arguments.

Verify `Data.Semigroup` and its foreign implementation before simplifying array appends. Preserve empty-array identity and custom concat dispatch for field pairs. For three or more repetitions of an immutable binding after a nonempty literal, estimate capacity from the first spread and advance an independent cursor. Preserve sparse holes and observe each length and spreadability check. For chained lens updates, specialize at most two literal field accesses inside the own-property loop. Keep the original enumeration order, evaluate the update before copying, and reuse only a fresh, unaliased result with an ordinary prototype.

Verify `Data.Ord` and `Data.Ordering` before specializing comparisons and array sorting. Propagate the decision through module artifact fingerprints so a foreign-only change invalidates downstream optimizations. For `Map.fromFoldable`, also verify `Data.Map.Internal`, `Data.Tuple` and `Data.Foldable`. The fused array loop can mutate fresh nodes only when its seed is empty and each step passes the accumulator solely to a tail insertion of the current pair with `ordInt` or `ordString`. Match the original rotations, heights, sizes and duplicate replacement so a consumer can observe the same tree through the public constructors.

Lift non-escaping recursive ordered-collection workers before specializing the ordering dictionary. Remove the dictionary argument from concrete workers only after checking every self-call. Keep the dispatch separate when inlining would introduce private references into exported unfoldings. A local recursive function wrapped by `mkFnN` can initialize directly when all self-references are under its lambda.

Restrict destructive map construction to a fresh empty tree and verified primitive insertions. Reverse the search path during descent, restore links during ascent and stop rebalancing once the subtree height settles. Keep subtree counts accurate through duplicate keys and rotations. Fuse verified ascending array enumeration into a pure left fold only for a single-use producer. Construct the tuple in Core so scalar replacement can remove it when the callback only reads its fields.

### 6.5 Representation and control flow

Run enum specialization, nullable `Maybe`, scalar replacement, decision-tree lowering and shape and integer simplification as part of the same pipeline. Preserve singleton identity on escape, exclude ambiguous nullish payloads recursively and evaluate removed aggregate fields when effects require it. Pattern optimization must not change source exhaustiveness warnings.

Verify final Core before recomputing or publishing optimization facts. `--verify-ir` also verifies each intermediate result. Stop at the first invalid pass. No alternate emitter may conceal a failure.

## 7. Validation and performance work

- Run `./scripts/check.sh`, `./scripts/test.sh` and `./scripts/test_all.sh`. Exercise the production CLI and daemon with cold, incremental and repaired outputs. Run the pinned upstream and ecosystem suites for broad compiler changes.
- Use [the benchmark harnesses](tests/bench/README.md) to compare the same source corpus, build settings, targets and hardware. Record wall time, CPU time, peak RSS, output bytes and runtime results separately. Distinguish fresh-process reuse from daemon reuse.
- Run `node tests/bench/check_performance.mjs ./bpurs` on an idle benchmark host with a stripped release build to enforce time, memory, size and generated runtime budgets.
- Compile every pinned backend snapshot. Check IR, successful loads, expected failures and observable values on Node and Bun. Enforce the byte limits in `tests/bench/backend_es_parity.mjs`. Check representative applications and hot loops before accepting an optimizer change.
- Add each new optimization to the shared pipeline with positive cases, adversarial cases and a measured benefit. Keep the implementation conservative when a transformation's preconditions cannot be proved.

## 8. Adversarial regression matrix

Exercise the relevant cases on both runtimes, with single and multiple workers, and with clean and incremental builds.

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
