# Phase 0B Concurrency & Resource-Safety Spike — Results

Standalone Blood package (`spikes/scheduler_stress`, migrated from `blood-ml` to direct Blood `0.0.26+`) validating the Coordinator-owned DAG + Credit-Bounded Deadlock-Free Worker Scheduler, Stage B Admission Protocol, cross-worker `Vec<Shared<Iface>>` ownership, pre-recursion crash safety, `@budget(max_heap_allocs: 0)` inside worker threads, and all 8 mandatory deadlock/cancellation stress tests (`PLAN.md` §2.2 rule 3, §4.1, §4.2, §4.3, §4.6, §7 Phase 0B).

## Historical Measurement Toolchain

- `blood`: `0.0.20 (#9858feae, store vintage #c0ae8ad1)` (originally translated from `blood-ml 0.0.9`; now maintained directly as plain Blood `0.0.26+`)
- Verification checks: `blood check`, `blood lint`, `blood test` — **0 errors, 0 warnings**.

## Architecture & Verified Invariants

| Contract (`PLAN.md`) | Implementation | Verification |
|---|---|---|
| **Hard credit invariant** (§4.2 rule 1) | `in_flight = queued_work + running_workers + undrained_results <= results.capacity`; coordinator never calls `work.try_send` when `in_flight == cfg.results_cap` and immediately calls `results.recv()`. | Checked dynamically on every coordinator iteration (`credit_invariant_violated == false`, `max_in_flight <= results_cap`), including asymmetric `work_cap < results_cap` rollback (`try_send -> .Err(.Full)`). |
| **Two-stage readiness & Stage B deadlock-free admission** (§4.1, §4.2 rule 2) | Topological ranks via Kahn's algorithm (`compute_dag_layout`). Stage A frees dependent Stage A immediately; Stage B prioritizes minimum `topo_rank` and **always admits the topologically earliest pending Stage B job regardless of `max_active_bytes`**. Active bytes over `spill_threshold_bytes` spill/drop furthest-downstream waiting `ElaboratedIr` arenas, which cleanly re-materialize during Stage B. | Verified in Test 7a (no spilling: dependents keep `ElaboratedIr` reservations held while oversized Stage B runs under pressure, `max_reserved_bytes >= 660`) and Test 7b (spilling active: `spilled_elabs >= 2`, peak reserved bytes strictly reduced, zero deadlock). |
| **Oversized Stage A exclusive admission** (§4.2 rule 3) | Stage A job with `stage_a_bytes > max_active_bytes` is admitted only when `ready_b.is_empty() && active_stage_b == 0 && reserved_bytes == 0 && in_flight == 0`. | Verified in Test 6 via atomic `active_workers_now` checked inside the worker (`oversized_a_exclusive_violation == false`, `oversized_a_completed == 1`). |
| **Real owned `Vec<Shared<Iface>>` + deterministic reclamation** (§4.3) | `Iface` owns heap-backed `Vec<TypeEntry>` (12-byte packed structs) + `Vec<u8>`. Wrapped in linear `Shared<Iface>` (`make_shared_iface`), transferred via linear `Job`/`JobResult` over `Channel<Job>` / `Channel<JobResult>`, released on every exit path via `Shared.release_with` tracking exact `live_ifaces` atomic refcount (`1 -> 0`) and `live_elabs` for `ElaboratedIr`. | Statically checked by Blood's linear type checker + dynamically asserted `final_live_ifaces == 0`, `final_live_elabs == 0`, `final_reserved_bytes == 0`, `final_in_flight == 0` on every run, plus ASan. |
| **Explicit cancellation shutdown & partial-success commit** (§4.2 rule 4, §4.5) | Sets atomic `cancelled`, calls `Channel.close(work)`, drains queued `work` via `work.try_recv()` and remaining `in_flight` `results` via `results.recv()`, records all completed modules in `committed_modules`, and joins every `fork` handle (`Task.join_ok`). | Verified in Tests 3, 4, 5, and 8. |
| **Resource exhaustion & crash-safety** (§2.2 rule 3, §4.6) | Pre-recursion depth guard `guarded_recurse` checks `depth >= max_depth` **before** recursing and fails with typed `WorkerError { kind = .RecursionDepthExceeded }` (plus `worklist_walk` heap worklist loop). Routed cleanly through `JobResult` without SIGBUS/traps, releasing all reservations & handles. | Verified in Tests 5b and 8. |
| **`@budget(max_heap_allocs: 0)` inside worker threads** (§2.2 rule 5, §4.3) | `verify_zero_alloc_dep_scan` (`@budget(max_heap_allocs: 0)` in `src/types.blood`) scans `[Shared<Iface>]` via `lookup_foreign_type` (`ForeignTypeRef { iface_ix, type_id }`) using `Shared.with` copying 12-byte `Copy` `TypeEntry` descriptors — executed inside worker threads on every dispatched job. | Verified across all 8 stress tests under normal, release, ASan, TSan, and UBSan (`budget_scans_completed == total_jobs`). |

## Mandatory 8-Test Stress Matrix (Single-Process Looped Suite)

All 8 tests run inside one test (`scheduler_stress.stress_suite.all 8 scheduler stress tests looped in one process`) so TSan's ~2s startup overhead is paid once:

1. **T1 (10×)**: 1 worker + capacity-1 queues (`workers=1, work_cap=1, results_cap=1`) on a 24-module two-stage diamond DAG (`budget_scans_completed == 48`).
2. **T2 (10×)**: Long ready list (`workers=4, work_cap=4, results_cap=4`, 120 simultaneously ready roots + 16 fan-in dependents = 136 modules, Stage A + B) **plus** asymmetric queue rollback (`work_cap=2, results_cap=6` stressing `work.try_send -> .Err(.Full)`).
3. **T3 (10×)**: Cancellation while `work` queue is deterministically full (`workers=2` paused via `Latch`/`WaitFlag`, `work_cap=4`, `results_cap=6`, `work_full_observed == true`) — both 3a (root wave) and 3b (2 roots commit first, then `work` fills with dependent jobs carrying real `Vec<Shared<Iface>>` handles).
4. **T4 (10×)**: Cancellation while `results` queue is deterministically full (`workers=4, work_cap=4, results_cap=4`, `Latch(4)` guarantees `results.len() == 4` filled with real owned `Shared<Iface>` + `ElaboratedIr`, `results_full_observed == true`), draining and reclaiming all handles.
5. **T5 (10×)**: Typed worker failure while holding byte reservations & 4 `Shared<Iface>` dependency handles — both 5a (`ErrorKind.TypeError`) and 5b (`ErrorKind.RecursionDepthExceeded` via pre-recursion depth guard) — recording `>= 4` partial successes and reclaiming all reservations/handles.
6. **T6 (10×)**: Single oversized Stage A module (`600 > max_active_bytes=200`) admitted exclusively once `reserved_bytes == 0` with zero Stage B blockers (`oversized_a_exclusive_violation == false`).
7. **T7 (10×)**: Stage B admission under byte pressure — 7a (no spilling: dependents retain `ElaboratedIr` reservations while oversized `500`-byte dependency Stage B is admitted under pressure, `max_reserved_bytes >= 660`) and 7b (spilling at `120` bytes: `spilled_elabs >= 2`, peak reserved bytes reduced, spilled dependents cleanly re-materialize in Stage B).
8. **T8 (64×)**: 64 repeated failed/cancelled builds in one process cycling `TypeError`, `RecursionDepthExceeded`, `SolverFuelExhausted`, and mid-flight cancellation — verifying zero retained arenas (`final_live_ifaces == 0`, `final_live_elabs == 0`, `final_reserved_bytes == 0`) and constant manifest buffer capacity (`cap() == initial_cap`) on every iteration.

## Sanitizer & Execution Results

Every run executed with `BLOOD_NO_VERDICT_CACHE=1` from `spikes/scheduler_stress/`:

| Lane | Command | Result | In-Process Total | Per-Test Breakdown (ms) | Wall Time |
|---|---|---|---|---|---|
| **Normal (`--dev`)** | `BLOOD_NO_VERDICT_CACHE=1 blood test --show-output` | **PASS** (1/1, 0 warnings) | **19 ms** | `T1=4 T2=7 T3=0 T4=0 T5=0 T6=0 T7=1 T8=2` | 1.31 s (incl. build) |
| **Release (`--release`)** | `BLOOD_NO_VERDICT_CACHE=1 blood test --release --show-output` | **PASS** (1/1, 0 warnings) | **9 ms** | `T1=1 T2=4 T3=0 T4=0 T5=0 T6=0 T7=0 T8=1` | 1.19 s (incl. build) / 0.34 s warm |
| **ASan (`--asan`)** | `BLOOD_NO_VERDICT_CACHE=1 blood test --asan --show-output` | **PASS** (0 leaks/errors) | **36 ms** | `T1=3 T2=13 T3=1 T4=0 T5=2 T6=1 T7=3 T8=8` | 0.63 s |
| **TSan (`--tsan`)** | `BLOOD_NO_VERDICT_CACHE=1 blood test --tsan --show-output` | **PASS** (0 races/deadlocks) | **164 ms** | `T1=13 T2=80 T3=7 T4=2 T5=7 T6=5 T7=10 T8=35` | 2.74 s (~2.5 s TSan startup paid once) |
| **UBSan (`--ubsan`)** | `BLOOD_NO_VERDICT_CACHE=1 blood test --ubsan --show-output` | **PASS** (0 UB) | **13 ms** | `T1=1 T2=6 T3=0 T4=0 T5=0 T6=0 T7=0 T8=2` | 0.58 s |
| **Release + ASan** | `BLOOD_NO_VERDICT_CACHE=1 blood test --release --asan --show-output` | **PASS** (0 leaks/errors) | **38 ms** | `T1=3 T2=13 T3=1 T4=0 T5=2 T6=2 T7=3 T8=10` | — |
| **Release + TSan** | `BLOOD_NO_VERDICT_CACHE=1 blood test --release --tsan --show-output` | **PASS** (0 races/deadlocks) | **94 ms** | `T1=6 T2=43 T3=4 T4=1 T5=6 T6=3 T7=6 T8=20` | — |
| **Release + UBSan** | `BLOOD_NO_VERDICT_CACHE=1 blood test --release --ubsan --show-output` | **PASS** (0 UB) | **12 ms** | `T1=3 T2=4 T3=0 T4=0 T5=0 T6=0 T7=0 T8=1` | — |

## Key Engineering Notes for Phase 4 Integration

1. **Linear ownership ergonomics in Blood `0.0.20`**:
   - Linear records (`Job`, `JobResult`) must be constructed and destructured inside their defining module (Blood enforces `privacy_violation` on cross-module linear literals/patterns).
   - Storing linear `Shared<Iface>` handles in a dense append-only `Vec (Shared Iface)` (`Vec.new_linear` / `Vec.push_linear` / `Vec.view_linear` / `Vec.drain_with`) paired with a `Vec u64` slot index table (`sem_slot`, `opt_slot`) avoids `Option<Shared<Iface>>` in-place replacement friction while guaranteeing O(1) share and statically checked linear cleanup.
   - `assert` inside a scope holding live linear values is rejected by the linearity checker because an assertion exit bypasses linear drops; record invariant flags cleanly, run full teardown/join/drain, and assert on the returned `BuildReport`.
2. **TSan efficiency**: Looping all 8 tests (134+ multi-threaded scheduler runs total) inside a single test process runs in **164 ms** in-process under TSan (`2.74 s` total wall time), confirming `PLAN.md` §2.1's single-process stress strategy.
