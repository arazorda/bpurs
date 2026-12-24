# `tests/oracles/` — Phase 0A Pinned Oracles & Differential Harness

This directory defines the reproducible behavioral and optimization oracles for `bpurs` against stock **PureScript `0.15.17`** and pinned **`purs-backend-es` `1.4.3`** (`aristanetworks/purescript-backend-optimizer`), per [PLAN.md](../../PLAN.md) (§1.2, §1.3, §5.5, §7 Phase 0A).

## Pinned Toolchain & Upstream Digests (`manifest.json`)

All exact binary paths, byte sizes, SHA-256 digests, git commits, and probe definitions live in [`manifest.json`](./manifest.json):

| Component | Pinned Version / Commit | Size (bytes) | Digest (SHA-256 prefix) |
|---|---|---|---|
| `purs` | `0.15.17` (GHC `9.14.1`, `base-4.22.0.0`) | `148,715,584` (~141.8 MiB) | `1682febf5c14eb49...` |
| `spago` | `1.0.6` | `3,938,211` | `e226f08bd7e9c6a6...` |
| `node` | `v26.15.1` | `147,683,328` | `7bc30ef77e903a8c...` |
| `bun` | `1.4.5` | `88,661,024` | `e2984124f1514e1e...` |
| `blood` | `0.0.20` (`#9858feae`, store vintage `#c0ae8ad1`) | `41,401,984` | `40abda3d5caecf11...` |
| `blood-ml` | `0.0.10` (commit `d5521cafa645817085f30d6de099f28b607477bd`) | `1,928,485` | `e3761b001431aaa6...` |
| `purs-backend-es` | `1.4.3` (commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`) | npm tarball | `b5361f30a9309422...` |
| PureScript package set | `87.8.0` (`purescript/registry` @ `74a213fa902c...`) | JSON snapshot | `1d31ccbcb4813c59...` |
| Corpus lockfile | `tests/oracles/corpus/spago.lock` (360 modules, 47,834 LOC) | `41 KiB` | `b2ea59a57c45b68b...` |

### Verified `purs 0.15.17` Unicode Version: **`17.0.0`**

`/opt/homebrew/Cellar/purescript/0.15.17/bin/purs` is built with **GHC `9.14.1` (`base-4.22.0.0`)**, embedding **Unicode `17.0.0`** `GeneralCategory` tables:
- Empirically **accepts** Unicode 14.0–17.0 newly assigned letters (`U+1DF00`, `U+1DF25`, `U+1C8A`, `U+A7CD`, `U+A7CF`, `U+16EBB` as `Ll` identStart; `U+2EBF0`, `U+1E5D0`, `U+11DB0`, `U+10940`, `U+1E6C0` as `Lo` identTail).
- Empirically **rejects** code points unassigned in Unicode `17.0.0` (`U+0378`, `U+1DF2B`, `U+A7DD`, `U+16D80`, `U+16ED4`).

## Setup (Idempotent & Reproducible)

Run `setup.sh` to fetch all pinned vendor artifacts into gitignored `tests/oracles/.vendor/`:

```bash
tests/oracles/setup.sh
```

What `setup.sh` installs and verifies:
1. `tests/oracles/.vendor/purs-backend-es/` — exact `purs-backend-es@1.4.3` tarball verified by SHA-256.
2. `tests/oracles/.vendor/purescript-backend-optimizer/` — shallow checkout at commit `5e7643253ebc9db16f3c9ab702fa756bd3e41b80`, containing `backend-es/test/snapshots` (150 snapshot entries) and `backend-es/test/snapshots-out`.
3. `tests/oracles/.vendor/package-set-87.8.0.json` — verified by SHA-256.
4. `tests/oracles/.vendor/corpus/` — 360-module PureScript `0.15.17` corpus fetched from checked-in `tests/oracles/corpus/{spago.yaml,spago.lock,src/}`.

## Verification & Differential Oracle Harness

Verify local toolchain digests, vendored oracle pins, and empirical Unicode `17.0.0` probes:

```bash
node tests/oracles/verify_env.mjs
# Also runs cleanly under Bun:
bun tests/oracles/verify_env.mjs
```

Run the automated 4-suite differential oracle harness (defaults to stock `purs 0.15.17` self-check; pass `--candidate /path/to/bpurs` in Phase 1+):

```bash
node tests/oracles/run_oracle.mjs --with-corpus-graph
# Or with a candidate compiler:
node tests/oracles/run_oracle.mjs --candidate /path/to/bpurs --suite all --with-corpus-graph
# Also runnable with Bun:
bun tests/oracles/run_oracle.mjs
```

### Sub-Suites in `run_oracle.mjs`
1. **`graph`**: Compares `purs graph --json-errors` stdout module graph JSON (`path` + sorted `depends`) and stderr diagnostic JSON. Supports `--with-corpus-graph` across all 360 corpus modules.
2. **`diagnostics`**: Compares `compile --json-errors` stdout JSON (`errors` and `warnings`) for exact `errorCode`, `moduleName`, relative `filename`, and 1-indexed Unicode code-point `position` (`startLine`, `startColumn`, `endLine`, `endColumn`).
3. **`runtime`**: Compiles passing fixtures with `--codegen corefn,docs,js,sourcemaps` (or fixture-specific `--codegen`, e.g. `corefn,docs` without JS FFI), executes emitted ESM on **both `node` (V8) and `bun` (JSC)**, and compares exact `stdout`, `stderr`, and exit code against stock `purs 0.15.17`.
4. **`backend-es`**: Compiles passing fixtures with `--codegen corefn`, runs pinned `purs-backend-es 1.4.3 build` on the candidate's `corefn.json`, and verifies both acceptance and Node/Bun execution parity of the optimized ESM output.

### Prelude-Free Smoke Fixtures (`fixtures/`)
- `passing/smoke_adt`: Multi-module ADTs, `newtype Age` (`Age.create === undefined` ABI check), records, closed-row update, FFI.
- `passing/smoke_primops`: Overflow `Int` multiplication (`((2147483647 * 2147483647) | 0) === 0`), `-2147483648` pattern literal, recursion, `-0.0`, non-BMP UTF-8 string, raw `zshr`.
- `passing/smoke_corefn_no_ffi`: `foreign import` with **no `.js` FFI file** compiled with `--codegen corefn,docs` and consumed by `purs-backend-es`.
- `failing/type_mismatch`: `TypesDoNotUnify` exact span check.
- `failing/unicode_span_unknown`: `UnknownName` following `"😀😀😀éλ"`, verifying 1-indexed Unicode code-point column counting (`CST/Positions.hs`).
- `failing/parse_error`: `ErrorParsingModule` exact span check.
- `warning/shadow_and_missing_sig`: `UnusedName`, `ShadowedName`, and `MissingTypeDeclaration` exact codes and spans.
