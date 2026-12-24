# `bpurs` — Agent & Contributor Guidelines

`bpurs` is a clean-room, ultra-fast, low-memory, small-binary PureScript `0.15.17` compiler written in **blood-ml**, targeting stock **Blood `0.0.22+`**.

## Authoritative References
- **Architecture & Roadmap**: Read [`PLAN.md`](PLAN.md) before making architectural decisions or advancing phases.
- **Language & Tooling Ground Truth**:
  - Read `/Users/givigelashvili/Development/mlblood/LIMITS.md` and `/Users/givigelashvili/Development/mlblood/FUTURE.md` before writing `.mbl` code.
  - Use `blood guide` (`std`, `ownership`, `concurrency`, `perf`, `traps`, `packages`) as ground truth for stock Blood `0.0.22`.
- **Source & Generated Files**: Write code in `src/*.mbl`, translate with `/Users/givigelashvili/Development/mlblood/blood-ml`, commit both `*.mbl` and `generated/*.blood`, and **never hand-edit `generated/*.blood`**.

---

## Reporting Bugs & Improvements in Blood and `blood-ml`

Do **not** silently work around compiler/tooling bugs or ergonomic friction without surfacing them.

### 1. Bugs in Blood (`blood 0.0.22+` compiler or `std`)
Whenever you encounter a suspected bug, compiler crash, unexpected refusal, sanitizer/codegen defect, or stdlib bug in stock Blood:
1. **Report it immediately** (on the swarm board to `@coordinator`, or directly to the user) before moving on or applying a workaround.
2. Include:
   - The smallest standalone reproducer (ideally a plain `.blood` snippet confirming it is in Blood itself rather than `blood-ml`),
   - The exact command run and full error/output,
   - `blood --version` and OS details,
   - Any workaround you used to stay unblocked.
3. **Wait for a decision before filing upstream**: We will review reported Blood bugs together and decide whether to file an upstream issue on `anomalyco/blood` (following the criteria in `/Users/givigelashvili/Development/mlblood/AGENTS.md`). Do not file external issues unilaterally.

### 2. Bugs or Improvement Wishes in `blood-ml`
Whenever you hit a bug, translation issue, confusing error message, or wish for a syntax/ergonomic/tooling improvement in `blood-ml` (e.g., workspace translation speed, syntax conveniences, better error mapping, missing Blood feature coverage):
1. **Report it explicitly** (to `@coordinator` / the user) so we can get it fixed or implemented in `/Users/givigelashvili/Development/mlblood`.
2. Include:
   - For bugs: a minimal `.mbl` reproducer, the generated `.blood` output, and the error observed.
   - For improvement wishes: a concrete before/after `.mbl` snippet showing what hurts today and what you wish you could write (or the workflow bottleneck you hit).
