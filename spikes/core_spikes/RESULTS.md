# Phase 0B Core Architecture Spikes — Empirical Results

Standalone Blood / `blood-ml` package: `spikes/core_spikes/`
Toolchain: `blood 0.0.20 (#9858feae, store vintage #c0ae8ad1)`, `blood-ml` (`/Users/givigelashvili/Development/mlblood/blood-ml`), macOS ARM64.

---

## Executive Summary

All 4 Phase 0B core architecture spikes compile cleanly with **zero lint warnings/advice**, pass all **11/11 tests** under **plain, `--asan`, `--tsan`, and `--ubsan`**, and lock the following empirical decisions for `bpurs`:

1. **Node Layout & Binary Size**: A flat packed struct (`{ tag : u8, a : u32, b : u32 }`) is **12 bytes** (align 4); a 3-`u32`/1-`u64` 8-variant Blood `data` enum is **16 bytes** (align 8); any enum variant carrying a `u64 + u32` or 4×`u32` (e.g. inline `Span` or `ty`) expands to **24 bytes** (+60% payload, +29.7% isolated process Peak RSS, +19.5% slower build, +22.3% slower isolated traversal vs. 12B packed). **Lock**: use **12B packed nodes + auxiliary `extra : Vec<u32>` pool** (or parallel `Vec<Span>` side tables so enums never cross 16B). Stripped native binaries link **only `/usr/lib/libSystem.B.dylib`**, shrink **-35.7% total / -43.5% `__text`** under `--release --opt z --lto full` (409 KiB for the full 4-spike harness), and typed newtype IDs wrapping shared `u32` core algorithms behind `@inline` adapters save **9.0–12.1% `__text`** over naive generic monomorphization even after full LTO.
2. **`Vec<Shared<Iface>>` + `(InterfaceIx, TypeId)` Cross-Worker Lookup**: Confirmed Blood `0.0.20` requires transferring owned `Vec<Shared<Iface>>` payloads to forked workers via `Channel<Job>` (moving a linear `Vec` directly by capture into `fork` is refused; `Shared.share()` inside `fork` works for single handles). Compact `ForeignTypeRef` (8B) + `CompactTypeDesc` (16B) lookups inside `Shared.with` achieve **~487 M lookups/s (1 worker, ~2.05 ns/lookup)** scaling to **~2.35 B lookups/s (8 workers)** across 270 resident modules (71 avg / 270 max fan-in) in **5.00 MiB Peak RSS**, with `@budget(max_heap_allocs = 0)` + zero buffer copies verified on **both the main thread and every forked worker thread**, 100% clean under ASan/TSan/UBSan.
3. **Transactional `SkolemId`/`BinderId` Unifier + Type Promotion + `SliceRange` Rollback**: Disjoint `CheckCtx` arenas with a **52-byte O(1) `CheckSnapshot`** and O(mutations) undo trail unwind union-find links (including trailed path compression), meta states/levels/ranks, evidence, `SliceRange` scratch/pool high-water marks, and arena lengths at **~93 ns/speculative transaction (~10.7 M txns/s)** with zero escaping speculative IDs. Finalized types promote cleanly into an independently owned `Shared<InterfaceArena>` so `CheckCtx` drops immediately; clean under ASan/TSan/UBSan.
4. **`.psmi` Versioned Random-Access Sectioned Codec (`bind.Pack` → `std.bytes.Bytes`)**: 212B fixed header (magic, version, CRC32, 6×32B BLAKE3 fingerprints) + 60B section directory + 3 independently `bind.Pack`-encoded sections (`Semantic`, `RuntimeAbi`, `OptFacts` with positive + negative dep records). Byte-identical deterministic encoding at **~2.2–2.6 GB/s**; Stage A lazy decode reads **only 16.7–21.8%** of medium/large files (**3.1–3.7× faster** than full decode) and succeeds even when `OptFacts` payload bytes are deliberately corrupted.

---

## Sanitizer & Verification Matrix

Every test in `spikes/core_spikes` (including looped multi-wave `PoolTasks` 71/270 fan-in stress and `@budget(max_heap_allocs = 0)` inside workers) ran freshly with `BLOOD_NO_VERDICT_CACHE=1`:

| Check | Command | Result |
|---|---|---|
| Format | `blood-ml fmt --check src/*.mbl` | **PASS** (0 diffs) |
| Typecheck | `blood-ml check` | **PASS** (`ok: 5 files`) |
| Lint | `blood-ml lint` | **PASS** (0 errors, 0 warnings, 0 advice) |
| Native tests | `blood-ml test` | **PASS** (`11/11 passed`) |
| **ASan** | `BLOOD_NO_VERDICT_CACHE=1 blood-ml test --asan` | **PASS** (`executed=11 passed=11 failed=0`) |
| **TSan** | `BLOOD_NO_VERDICT_CACHE=1 blood-ml test --tsan` | **PASS** (`executed=11 passed=11 failed=0`) |
| **UBSan** | `BLOOD_NO_VERDICT_CACHE=1 blood-ml test --ubsan` | **PASS** (`executed=11 passed=11 failed=0`) |

---

## Spike 1: Packed 12B Struct vs. 16B/24B Enum Layout & Binary-Size Experiment

Source: [`src/layout_spike.mbl`](src/layout_spike.mbl)

### 1A. 1,000,000-Node AST/IR Construction, Traversal & Peak RSS (`--release --opt 3`)

All three layouts build an identical deterministic 1M-node AST/IR mixing all 8 node kinds and produce the exact same traversal checksum (`826095890`). In-process times are medians of 3 runs; Peak RSS & memory footprint were measured in **isolated processes** via `/usr/bin/time -l`:

| Layout | `size_of` / `align_of` | Node + Extra Payload | Build (1M nodes) | Traverse (1M nodes, warm / isolated) | Isolated Max RSS (`time -l`) | Isolated Peak Footprint |
|---|---|---|---|---|---|---|
| **`PackedNode`** (`{ tag: u8, a: u32, b: u32 }` + `extra: Vec<u32>`) | **12 B** / 4 B | **15.00 MB** (`12 MB` + `3 MB`) | **1.62 ms** (617 M/s) | **1.47 ms** / **1.46 ms** | **25.19 MiB** (`26,411,008 B`) | **24.38 MiB** (`25,559,424 B`) |
| **`EnumNode16`** (8 variants, ≤12B / 1×`u64`, no inline `Span`) | **16 B** / 8 B | **16.00 MB** (+6.7%) | **1.67 ms** (+2.7%) | **1.12 ms** / **1.46 ms** | **25.08 MiB** (`26,296,320 B`) | **24.25 MiB** (`25,428,352 B`) |
| **`EnumNode24`** (8 variants, realistic `{ u64, u32 }` / 4×`u32` w/ `Span`/`ty`) | **24 B** / 8 B | **24.00 MB** (+60.0%) | **1.94 ms** (+19.5%) | **1.32 ms** / **1.78 ms** (+22.3%) | **32.66 MiB** (`34,242,560 B`, **+7.47 MiB**) | **31.88 MiB** (`33,423,768 B`, **+7.50 MiB**) |

**Key findings**:
- Blood `0.0.20` packs an 8-variant enum with ≤3×`u32` (or 1×`u64`) into **16 bytes**, NOT 24 bytes, but adding a single `u32` (such as an inline `Span` or `ty`) to any `u64` or 3-`u32` variant bumps the entire enum to **24 bytes**.
- In the isolated 1M-node run (which also holds an 8 MB `Vec<u64>` traversal scratch buffer), `EnumNode24` consumes **+7.5 MiB more Peak RSS** than `PackedNode` and slows cold/isolated build + traversal by **+20–22%**.
- Note: `PackedNode` + `extra` hit a slight capacity overshoot because 3/8 of nodes spilled 2 `u32`s (`375k` > `250k` pre-reserve, doubling `extra` once to `500k` = 2 MB), which matches why `EnumNode16` had nearly identical RSS (`25.08 MiB` vs `25.19 MiB`). Pre-reserving `extra` cleanly from source-size ratios keeps 12B packed nodes strictly smaller, and keeping `Span` out-of-line in parallel `Vec<Span>` side tables guarantees we never pay 24B nodes anywhere in `bpurs`.

### 1B. Stripped Native Binary Size, Sections & Monomorphization Overhead

All binaries built cleanly, stripped with `strip -x`, and inspected via `ls -l`, `size -m`, and `otool -L`.
Dynamic library dependencies (`otool -L`): **only `/usr/lib/libSystem.B.dylib`** (zero runtime/GC/C++ dependencies).

| Target | Build Flags | Stripped File Size | `__TEXT` Segment | `__text` Section | `__const` + `__cstring` | `__DATA` + `__DATA_CONST` |
|---|---|---|---|---|---|---|
| `core_spikes.main` (all 4 spikes + CLI + PoolTasks + Pack + Blake3) | `--release --opt 3` | **650,647 B** (635 KiB) | 606,208 B | 524,780 B | 40,882 B | 32,768 B |
| `core_spikes.main` | `--release --opt z` | **469,079 B** (458 KiB, **-27.9%**) | 425,984 B | 344,192 B (**-34.4%**) | 41,127 B | 32,768 B |
| `core_spikes.main` | `--release --opt z --lto full` | **418,603 B** (409 KiB, **-35.7%**) | 376,832 B | 296,352 B (**-43.5%**) | 39,522 B | 32,768 B |
| `entry_typed_adapters` (6 typed IDs → `@inline` adapters → 1 `u32` core) | `--release --opt 3` | **152,392 B** | 114,688 B | 100,248 B | 5,385 B | 32,768 B |
| `entry_monomorph_naive` (6 typed IDs → generic `Ordinal` monomorph) | `--release --opt 3` | **168,951 B** (**+10.9%**) | 131,072 B | 109,272 B (**+9.0%**) | 6,428 B | 32,768 B |
| `entry_typed_adapters` | `--release --opt z` | **101,976 B** | — | — | — | — |
| `entry_monomorph_naive` | `--release --opt z` | **118,567 B** (**+16.3%**) | — | — | — | — |
| `entry_typed_adapters` | `--release --opt z --lto full` | **101,692 B** | 65,536 B | **44,368 B** | 4,746 B | 32,768 B |
| `entry_monomorph_naive` | `--release --opt z --lto full` | **101,787 B** (same 64 KiB page) | 65,536 B | **49,736 B** (**+12.1%**) | 5,728 B | 32,768 B |

**Key findings**:
- Even for just **4 tiny union-find/dedup functions** across 6 ID types, naive monomorphization inflates `__text` by **+9.0% to +12.1%** (+5.4 KiB to +9.0 KiB) even under `--opt z --lto full`. Across a full compiler with dozens of typed IDs and algorithms, typed `@inline` adapters over shared `u32` cores will save hundreds of KiB–MiB of code size and instruction-cache footprint.
- `--release --opt z --lto full` cuts `__text` by **43.5%**, putting the ~2–8 MiB `bpurs` binary target comfortably within reach (vs. 142 MiB stock `purs 0.15.17`).

---

## Spike 2: `Vec<Shared<Iface>>` + `(InterfaceIx, TypeId)` Cross-Worker Lookup

Source: [`src/shared_iface_spike.mbl`](src/shared_iface_spike.mbl)

### Ownership & Memory Layout
- `ForeignTypeRef { iface : InterfaceIx, ty : IfaceTypeId }`: **8 bytes** (`Copy`).
- `CompactTypeDesc`: **16 bytes** (`Copy`), copied out of `Shared.with` with zero escaping views.
- **Verified Blood `0.0.20` concurrency pattern**: moving a linear `Vec<Shared<PromotedIface>>` directly by capture into `fork { ... }` is rejected by the checker; transferring `LookupJob { deps : Vec<Shared<PromotedIface>>, ... }` through a bounded `std.sync.Channel<LookupJob>` to forked `PoolTasks` workers compiles cleanly and releases every handle deterministically via `defer release_iface_vec(move deps)` (`Vec.drain_with` + `Shared.release`). Every pool handle returns to `strong_count() == 1` after all waves complete.

### Throughput, Scaling & Peak Memory (270 Resident Modules × 128 Types, 71 Avg / 270 Max Fan-In)

500,016 lookups/worker (median of 3 runs, `--release --opt 3`; Peak RSS from isolated `shared` process via `/usr/bin/time -l`):

| Workers | Total Lookups | Elapsed Time | Aggregate Throughput | Per-Lookup Latency (Effective) | Isolated Process Peak RSS |
|---|---|---|---|---|---|
| **1** | 500,016 | **1.026 ms** | **487 M lookups/s** | **2.05 ns/lookup** | 4.13 MiB |
| **4** | 2,000,064 | **1.090 ms** | **1,835 M lookups/s** (3.77×) | **0.55 ns/lookup** | 4.50 MiB |
| **8** | 4,000,128 | **1.663 ms** | **2,405 M lookups/s** (4.94×) | **0.42 ns/lookup** | **5.00 MiB** (`5,242,880 B` max RSS / `4.17 MiB` footprint) |

### Zero-Allocation Budget & Sanitizer Verification
- `@budget(max_heap_allocs = 0)` on `checked_zero_alloc_lookup_batch` PLUS explicit `std.perf.heap_allocs()` and `std.perf.buffer_copies()` before/after assertions (`delta == 0`) passed **both on the main thread and inside every forked `PoolTasks` worker thread**.
- Looped single-process stress test (6 waves × 8 workers = 48 worker jobs mixing 71-dep and 270-dep fan-in slices) passed **100% clean under `--asan`, `--tsan`, and `--ubsan`**.

---

## Spike 3: Transactional `SkolemId`/`BinderId` Unifier + Type Promotion + `SliceRange` Rollback

Source: [`src/unifier_spike.mbl`](src/unifier_spike.mbl)

### Verified Invariants
- **Disjoint `CheckCtx` arenas**: `types`, `metas`, `rows`, `constraints`, `evidence`, `diags`, `slices.{pool, scratch}`, `trail`, `symbols`.
- **Distinct day-one type nodes**: `Meta(MetaId)`, `Skolem { id : SkolemId, scope : ScopeId, scope_level : u32, name : SymId, kind }`, `BoundVar { id : BinderId, name, kind, visible }`, `TypeApp` vs. `KindApp`, `ForeignRef { iface, ty }`, `Row(RowId)`, `Con`, `Fun`, `Forall`, `Tuple(SliceRange)`.
- **Semantic checks verified in tests**:
  - Two skolems sharing name `"a"` with distinct `SkolemId`s fail with `UnifyError.SkolemMismatch`.
  - `TypeApp` vs. `KindApp` fails with `UnifyError.KindVsTypeApp`.
  - Infinite type `?m ~ F ?m` fails with `UnifyError.OccursCheck`.
  - Unifying outer meta (level 0) with inner skolem (scope level 2) fails with `UnifyError.SkolemEscape`.
- **O(1) Snapshot / O(mutations) Rollback**:
  - `CheckSnapshot` is **52 bytes** (`Copy`, 13×`u32` high-water marks).
  - `rollback` unwinds `trail` in reverse order (restoring union-find links including trailed path compression, meta levels/ranks, and evidence resolution) and truncates every arena, `SliceScratch.pool`, `SliceScratch.scratch`, and counter (`next_skolem`, `next_binder`, `next_scope`).
  - Nested transactions + `slice_mark`/`slice_push`/`slice_commit`/`slice_abort` verified with **zero speculative IDs or pool entries escaping**.
- **Type Promotion & Immediate `CheckCtx` Drop**:
  - `promote_to_shared_iface` rejects unresolved metas (`UnresolvedMeta`) and escaping skolems (`EscapingSkolem`), zonks all links, copies reachable types/rows/slices/strings into an independently owned `InterfaceArena`, and wraps it in `Shared<InterfaceArena>`.
  - `check_and_promote_module` drops `CheckCtx` on return; the returned `Shared<InterfaceArena>` is shared across `PoolTasks` workers cleanly under **ASan, TSan, and UBSan**.

### Throughput (`--release --opt 3`, median of 3 runs)
- **100,000 speculative transactions** (snapshot + 2 fresh metas + 2 `TypeApp`s + `SliceRange` commit + `Tuple` + 3 unifications ending in type conflict + full undo-trail & arena rollback): **9.32 ms** (**~93.2 ns/transaction**, **~10.7 M speculative transactions/sec**).

---

## Spike 4: `.psmi` Versioned Random-Access Sectioned Codec (`bind.Pack`)

Source: [`src/psmi_spike.mbl`](src/psmi_spike.mbl)

### Binary Container Format
- **Fixed Container Header (212 bytes, LE)**:
  - `[0..4]` Magic `b"PSMI"`
  - `[4..6]` Format version (`u16 = 1`)
  - `[6..8]` Flags (`u16`)
  - `[8..10]` Section count (`u16 = 3`)
  - `[10..12]` Reserved (`u16`)
  - `[12..16]` `total_bytes` (`u32`)
  - `[16..20]` `header_crc32` (`u32`, covers header + 6 fingerprints + section directory with slot zeroed)
  - `[20..212]` **6 × 32-byte BLAKE3 Fingerprints** (`source`, `semantic`, `runtime_abi`, `opt_facts`, `foreign`, `artifacts`)
- **Section Directory (`3 × 20 = 60` bytes, LE)**:
  - `{ kind : u16, flags : u16, offset : u32, length : u32, crc32 : u32, reserved : u32 }` for `SEC_SEMANTIC (1)`, `SEC_RUNTIME_ABI (2)`, `SEC_OPT_FACTS (3)`.
- **Independent Section Payloads**: each packed independently via `@derive(bind.Pack)` into `buf<u8>` and appended into `std.bytes.Bytes`, enabling O(1) random-access slicing (`bytes[offset..offset+length]`) + per-section CRC32 validation + `bind.Pack.unpack`. `OptFactsSection` includes both `pos_deps` (`OptPosDep`) and `neg_deps` (`OptNegDep`).

### Verification Results
- **Byte-Identical Determinism**: Two independently constructed modules produce identical byte arrays and identical BLAKE3 digests.
- **Stage-A Lazy Decode Proof**: Deliberately flipping bytes inside `OptFactsSection` causes `decode_opt_facts` to return `PsmiError.SectionCorrupt { kind = 3 }`, while `decode_semantic_only` still succeeds with exact `SemanticSection` equality and `DecodeTrace { abi_decoded = false, opt_decoded = false }`.
- **Typed Error Matrix**: All failure modes tested and verified: `Truncated`, `BadMagic`, `VersionMismatch { found = 99, expected = 1 }`, `HeaderCorrupt`, `InvalidDirectory`, `SectionCorrupt { kind = 3 }`, and `DecodeFailed { kind = 1 }` (valid CRC over garbage `bind.Pack` payload).

### Size Breakdown & Codec Benchmarks (`--release --opt 3`, median of 3 runs)

| Synthetic Module | Total Bytes | Hdr+Dir | Semantic (%) | Runtime ABI | Opt Facts (%) | Encode (µs / GB/s) | **Stage-A Only Decode** | Full Decode | Stage-A Speedup |
|---|---|---|---|---|---|---|---|---|---|
| **Small** (10 exports, 8 opt, 6+6 deps) | **1,639 B** | 272 B | 289 B (17.6%) | 181 B | 897 B (54.7%) | **0.74 µs** (2.21 GB/s) | **0.44 µs** (34.2% bytes) | 1.26 µs | **2.85×** |
| **Medium** (60 exports, 40 opt, 30+30 deps) | **7,158 B** | 272 B | 1,290 B (18.0%) | 1,031 B | 4,565 B (63.8%) | **2.97 µs** (2.41 GB/s) | **1.48 µs** (21.8% bytes) | 4.54 µs | **3.06×** |
| **Large** (250 exports, 200 opt, 150+150 deps) | **33,058 B** | 272 B | 5,240 B (15.9%) | 4,412 B | 23,134 B (70.0%) | **12.64 µs** (2.62 GB/s) | **5.74 µs** (16.7% bytes) | 21.42 µs | **3.73×** |

---

## Reproducing All Checks & Benchmarks

```sh
cd spikes/core_spikes

# Translate, format check, lint, and test
/Users/givigelashvili/Development/mlblood/blood-ml fmt --check src/*.mbl
/Users/givigelashvili/Development/mlblood/blood-ml check
/Users/givigelashvili/Development/mlblood/blood-ml lint
/Users/givigelashvili/Development/mlblood/blood-ml test

# Sanitizers (all 11 tests uncached)
BLOOD_NO_VERDICT_CACHE=1 /Users/givigelashvili/Development/mlblood/blood-ml test --asan
BLOOD_NO_VERDICT_CACHE=1 /Users/givigelashvili/Development/mlblood/blood-ml test --tsan
BLOOD_NO_VERDICT_CACHE=1 /Users/givigelashvili/Development/mlblood/blood-ml test --ubsan

# Release benchmark & isolated Peak RSS
blood build core_spikes.main --release --opt 3 -o /tmp/cs_main_o3
/tmp/cs_main_o3 all
/usr/bin/time -l /tmp/cs_main_o3 layout-packed
/usr/bin/time -l /tmp/cs_main_o3 layout-enum16
/usr/bin/time -l /tmp/cs_main_o3 layout-enum24
/usr/bin/time -l /tmp/cs_main_o3 shared

# Stripped binary-size experiment
blood build core_spikes.main --release --opt z --lto full -o /tmp/cs_main_oz_lto
strip -x /tmp/cs_main_oz_lto
ls -l /tmp/cs_main_oz_lto && size -m /tmp/cs_main_oz_lto && otool -L /tmp/cs_main_oz_lto
rm -f /tmp/cs_*
```
