# Four-way compiler benchmark at `eb19249`

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `eb19249` is 6.40 MiB (6,708,752 B). Built with Blood `0.0.22` (`609f4152`) and blood-ml `0.0.11` (`08c74f5c`). The suites ran sequentially on a shared host. We checked load before each group, but unrelated jobs resumed during testing. Treat small timing differences with caution.

The [bpurs measurements](bpurs_results.json) use the same corpus and toolchain pins as the [recorded stock baseline](baselines.json). The archived stock baseline and the previous bpurs report were measured separately. The corpus has 360 modules, 47,834 lines, a critical path of 39 and an average DAG width of 9.23. Each fresh-process scenario uses one warmup and the median of three measured runs. Wall time includes process launch and `/usr/bin/time -l`, which also reports user CPU and peak RSS. Speedups and memory ratios divide stock by bpurs.

## 1. Spago four-target builds

The `corefn,docs,js,sourcemaps` build runs in a fresh process each time. The edit changes the checksum constant in `BenchTarget.purs` without changing its signature.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target clean | 7,750.45 | 121.31 | 63.89× | 19.12 / 0.36 | 757.69 / 69.75 | 10.86× |
| Four-target no-op | 328.86 | 19.62 | 16.76× | 0.52 / 0.01 | 239.41 / 11.92 | 20.08× |
| Four-target edit | 366.53 | 26.95 | 13.60× | 0.59 / 0.01 | 280.88 / 22.41 | 12.53× |

Clean output occupied 37.14 MiB (1,865 files) with bpurs and 74.99 MiB (1,874 files) with stock purs.

## 2. Optimized JavaScript

The stock pipeline builds CoreFn with `purs 0.15.17`, then invokes `purs-backend-es 1.4.3`. The tagged-int comparison uses `--int-tags`. Pipeline times sum stage medians, and RSS uses the larger stage median. The first two rows below exercise CoreFn interoperability through the same external backend. The remaining rows use the native optimizer.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CoreFn + backend-es | 6,542.11 | 1,575.00 | 4.15× | 14.83 / 2.81 | 732.63 / 460.38 | 1.59× |
| CoreFn + backend-es (int tags) | 6,796.70 | 1,727.65 | 3.93× | 15.20 / 3.08 | 732.63 / 450.42 | 1.63× |
| `--release` | 6,542.11 | 117.78 | 55.55× | 14.83 / 0.48 | 732.63 / 71.63 | 10.23× |
| `--release --fast-and-loose --abi=tagged-int` | 6,796.70 | 114.32 | 59.45× | 15.20 / 0.48 | 732.63 / 72.86 | 10.06× |
| `--release --fast-and-loose --abi=tagged-str` | 6,542.11 | 118.55 | 55.18× | 14.83 / 0.48 | 732.63 / 73.64 | 9.95× |
| `--release --tier2` | 6,542.11 | 118.06 | 55.41× | 14.83 / 0.50 | 732.63 / 74.95 | 9.77× |

### Fresh-process incremental builds

| Native JS flags | No-op ms | One-module edit ms |
| --- | ---: | ---: |
| `--release` | 19.09 | 25.85 |
| `--release --fast-and-loose --abi=tagged-int` | 18.75 | 25.84 |
| `--release --fast-and-loose --abi=tagged-str` | 19.05 | 25.69 |
| `--release --tier2` | 18.21 | 25.78 |

The four-target build and all four native release configurations reproduced stock `Main.main()` output on Node and Bun. Each native release configuration also passed a separate clean `--verify-ir` run. The measured release commands used `--codegen js` without verification.

## 3. Development JavaScript

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS clean | 5,553.22 | 81.87 | 67.83× | 13.61 / 0.27 | 736.23 / 48.75 | 15.10× |
| JS no-op | 312.88 | 21.14 | 14.80× | 0.55 / 0.01 | 313.30 / 11.55 | 27.13× |
| JS edit | 318.43 | 25.13 | 12.67× | 0.57 / 0.01 | 319.56 / 21.39 | 14.94× |

Clean output occupied 5.93 MiB (785 files) with bpurs and 42.72 MiB (785 files) with stock purs.

### Spago workspace

These direct compiler runs use the same 1,030 files as the [ecosystem suite](../ecosystem/REPORT.md) through `--source-globs-file`. They omit `--verify-ir` and `--json-errors`. Each edit changes the build command’s help text in an isolated copy of `bin/src/Main.purs`. The ecosystem suite measures Spago itself and runs separate optimized builds with IR verification.

| Spago sources, 1,030 modules | Clean ms | No-op ms | Edit ms | Clean RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 231.48 | 46.48 | 89.31 | 112.95 |
| `--dev --codegen corefn,docs,js,sourcemaps` | 327.05 | 51.24 | 96.71 | 139.92 |
| `--release --codegen js` | 296.22 | 48.56 | 101.87 | 155.42 |
| `--release --codegen corefn,docs,js,sourcemaps` | 380.42 | 50.79 | 107.38 | 168.42 |
| `--release --tier2 --codegen js` | 335.43 | 48.42 | 103.48 | 158.11 |
| `--release --tier2 --codegen corefn,docs,js,sourcemaps` | 420.03 | 51.27 | 110.73 | 170.81 |

In the separate ecosystem harness, `spago-self` four-target builds took **405.32 ms** in dev, **424.87 ms** in release and **485.27 ms** in tier 2. The full `spago build` took **806.35 ms** with bpurs and **15,856.50 ms** with stock purs. The [ecosystem report](../ecosystem/REPORT.md) lists the corresponding stock timings and peak RSS.

## 4. Persistent daemon

Each row used a separate loopback server and a cold build. The medians cover five requests after one warmup per operation. Direct TCP measures connecting, sending the authenticated compile request and reading the reply in Node. Each no-op reported zero compilations and skipped every module. CLI timings include `/usr/bin/time -l` and a fresh `bpurs daemon compile` client. RSS covers the server after edits. Both 360-module configurations met the CLI goals of under 15 ms for a no-op and under 50 ms for an edit. On the larger four-target workspace the edit took 54.78 ms.

| Modules | Targets | TCP no-op ms | CLI no-op ms | CLI edit ms | Server RSS MiB | Interfaces |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 360 | Four-target | 3.053 | 7.98 | 15.57 | 82.50 | 360 |
| 360 | JS | 2.077 | 6.28 | 12.31 | 63.02 | 360 |
| 1,030 | Four-target | 7.749 | 12.44 | 54.78 | 177.72 | 1,030 |
| 1,030 | JS | 5.254 | 9.44 | 45.56 | 151.08 | 1,030 |

## Profile-guided optimization

The PGO build trained on the same 360-module corpus. Each clean workload used one warmup pair and five measured pairs, always running stripped `--opt 3` first and stripped `--opt 3 --pgo` second. The first two measurement columns show median wall time and user CPU. Deltas compare medians.

| Workload | Opt 3 wall / CPU | PGO wall / CPU | Wall change | Speedup | CPU change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 87.01 ms / 0.30 s | 76.93 ms / 0.27 s | -11.58% | 1.13× | -10.00% |
| `--codegen corefn,docs,js,sourcemaps` | 125.97 ms / 0.39 s | 114.26 ms / 0.35 s | -9.30% | 1.10× | -10.26% |
| `--release --codegen js` | 117.93 ms / 0.49 s | 113.65 ms / 0.46 s | -3.63% | 1.04× | -6.12% |

Blood reported 26 stale function profiles after merging five fresh training profiles with Xcode’s `llvm-profdata`. The largest were generated drop functions. The LLVM discard bound was 1,957,289 counts and 4,807 live functions were unprofiled. The build completed and the measurements use that binary.

## Native binaries

The stock `purs 0.15.17` executable is 141.83 MiB (148,715,584 B). On macOS arm64, `otool -L` listed only `/usr/lib/libSystem.B.dylib` for each stripped `bpurs` build.

| Blood build flags | Stripped | Unstripped | Stock size / stripped |
| --- | ---: | ---: | ---: |
| `--opt 3` | 6.40 MiB (6,708,752 B) | 6.44 MiB (6,747,810 B) | 22.17× |
| `--opt 3 --lto full` | 6.42 MiB (6,727,520 B) | 6.45 MiB (6,766,710 B) | 22.11× |
| `--opt z --lto full` | 4.35 MiB (4,559,408 B) | 4.37 MiB (4,585,912 B) | 32.62× |
| `--opt 3 --pgo` | 6.65 MiB (6,974,128 B) | 6.69 MiB (7,014,758 B) | 21.32× |

## Reproduction

```bash
./scripts/build_release.sh --opt 3 -o /tmp/bpurs-opt3
./tests/bench/run_bench.sh --compiler /tmp/bpurs-opt3 --label bpurs --out /tmp/bpurs-bench.json
./scripts/build_pgo.sh --opt 3 -o /tmp/bpurs-pgo
```

The standard runner covers modes 1 and 3 and the external backend in mode 2. The supplemental runs used its timing and sample summaries with the flags above. For fresh-process scenarios, use a clean output for each clean sample, retain the final build for no-ops and make a different body edit before each edit sample. For the daemon, start `bpurs daemon start --port 0 --port-file FILE` in a temporary workspace and use the same source list and output directory for every request in the row. Send a newline-delimited JSON object with `cmd` set to `compile`, the workspace `cwd`, the `args` array and the token from `FILE.token`. Check `daemon status` after the edits, then call `daemon stop`. The [raw results](bpurs_results.json) include individual samples and the PGO warning.
