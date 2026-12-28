# `bpurs` — Agent & Contributor Guidelines

`bpurs` is a clean-room, ultra-fast, low-memory, small-binary PureScript `0.15.17` compiler written in **blood-ml**, targeting stock **Blood `0.0.26+`**.

## Authoritative References
- **Architecture & Roadmap**: Read [`PLAN.md`](PLAN.md) before making architectural decisions or advancing phases.
- **Language & Tooling Ground Truth**:
  - Read `/Users/givigelashvili/Development/mlblood/LIMITS.md` and `/Users/givigelashvili/Development/mlblood/FUTURE.md` before writing `.mbl` code.
  - Use `blood guide` (`std`, `ownership`, `concurrency`, `perf`, `traps`, `packages`) as ground truth for stock Blood `0.0.26`.
- **Source & Generated Files**: Write code in `src/*.mbl`, translate with `/Users/givigelashvili/Development/mlblood/blood-ml`, commit both `*.mbl` and `generated/*.blood`, and **never hand-edit `generated/*.blood`**.

## Idiomatic `blood-ml` & Blood `0.0.26` Quick Reference (Already Supported)
Prefer these built-in forms over verbose workarounds:
- **Early-exit unwrapping**: `let x = opt ?? return .None`, `let .Some(x) = opt else return .None`, `let .Ok(v) = res else return false`, and multi-line indented `??` fallback blocks.
- **Record update**: `Item { name = "new", ..old }` (preserves Blood ownership/moves).
- **Negated pattern checks**: `if not x is .None then ...` (or `not (x is .None)`).
- **Raw multiline strings**: `r#" ... "#` (preserves literal quotes, backslashes, `${...}`, and whitespace — ideal for JS/PureScript fixtures).
- **Integer `min` / `max`**: `import std.num (min, max)`.
- **Zero-copy `Map` / `Set` lookups & iteration**: `for x in my_set.items_view()`, `map.keys_view()`, `map.get_view(k)` / `map.get_view_str(s)`, `map.contains_str(s)`, `set.contains_str(s)`, `map.insert_str_view(s, v)`, `map.push_entry(k, v)`.
- **Zero-copy `Bytes`/`str` transfers**: `Bytes.into_str(move b)?`, `std.text.into_bytes(move s)`, `std.text.from_utf8_slice(bytes[a..b])`, `buf.push_scalar(cp)`, `Vec.filled(n, val)`, and `let bytes : [u8] = s` (borrow UTF-8 byte slice once before loops).
- **Exit status from `main`**: `pub def main() -> u8` (cleanly runs libc `atexit`/PGO `.profraw` flush without hitting `anomalyco/blood#3822`).
- **Constant patterns**: single integer, boolean, or character `const`s work directly in `case` patterns (newtype constants still need guards).
- **Performance/stack traps to avoid** (tracked upstream):
  - Split nested `case` patterns through `Option (view V)` into two `case`s (`anomalyco/blood#3783` — nested `.Some(.Lst { items })` copies `items`).
  - Outline heavy cold `match` arms out of recursive functions (`@inline(never)` helper) so mutually exclusive arms do not sum additively into the recursive stack frame (`anomalyco/blood#4200`).
  - Wrap multi-field payloads of `linear data` variants in a single-arg `linear record` / `record` tuple variant (`.Foo FooPayload` instead of `.Foo { a, b }`): in Blood `0.0.26`, `match move` on a `linear enum` struct variant deep-clones every non-linear owned field before dropping the original.

---

## Reporting Bugs & Improvements in Blood and `blood-ml`

Do **not** silently work around compiler/tooling bugs or ergonomic friction without surfacing them.

### 1. Bugs in Blood (`blood 0.0.26+` compiler or `std`)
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
