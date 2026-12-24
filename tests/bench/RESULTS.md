# Four-way compiler benchmark at `1cdcd2d`

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `1cdcd2d` is 5.77 MiB (6,049,360 B).

The [bpurs measurements](bpurs_results.json) use the same corpus and toolchain pins as the [recorded stock baseline](baselines.json). The corpus has 360 modules, 47,834 lines, a critical path of 39 and an average DAG width of 9.23. Each scenario uses one warmup and the median of three measured runs. Wall time includes process launch and `/usr/bin/time -l`, which also reports user CPU and peak RSS. Speedups and memory ratios divide stock by bpurs. Suites ran sequentially on a shared host.

## 1. Spago four-target builds

The `corefn,docs,js,sourcemaps` build runs in a fresh process each time. The edit changes the checksum constant in `BenchTarget.purs` without changing its signature.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target clean | 7,750.45 | 249.73 | 31.04× | 19.12 / 0.55 | 757.69 / 65.63 | 11.54× |
| Four-target no-op | 328.86 | 63.00 | 5.22× | 0.52 / 0.02 | 239.41 / 18.02 | 13.29× |
| Four-target edit | 366.53 | 70.94 | 5.17× | 0.59 / 0.02 | 280.88 / 27.50 | 10.21× |

Clean output occupied 32.01 MiB (1,865 files) with bpurs and 74.99 MiB (1,874 files) with stock purs.

## 2. Optimized JavaScript

The stock pipeline builds CoreFn with `purs 0.15.17`, then invokes `purs-backend-es 1.4.3`. The tagged-int comparison uses `--int-tags`. Pipeline times sum stage medians, and RSS uses the larger stage median. The first two rows below exercise CoreFn interoperability through the same external backend. The remaining rows use the native optimizer.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CoreFn + backend-es | 6,542.11 | 1,570.63 | 4.17× | 14.83 / 2.96 | 732.63 / 471.92 | 1.55× |
| CoreFn + backend-es (int tags) | 6,796.70 | 1,576.37 | 4.31× | 15.20 / 2.97 | 732.63 / 477.80 | 1.53× |
| `--release` | 6,542.11 | 178.73 | 36.60× | 14.83 / 0.68 | 732.63 / 81.84 | 8.95× |
| `--release --fast-and-loose --abi=tagged-int` | 6,796.70 | 178.74 | 38.03× | 15.20 / 0.66 | 732.63 / 79.81 | 9.18× |
| `--release --fast-and-loose --abi=tagged-str` | 6,542.11 | 172.72 | 37.88× | 14.83 / 0.67 | 732.63 / 82.58 | 8.87× |
| `--release --tier2` | 6,542.11 | 179.99 | 36.35× | 14.83 / 0.70 | 732.63 / 81.73 | 8.96× |

### Fresh-process incremental builds

| Native JS flags | No-op | One-module edit |
| --- | ---: | ---: |
| `--release` | 43.06 ms | 57.29 ms |
| `--release --fast-and-loose --abi=tagged-int` | 39.97 ms | 49.31 ms |
| `--release --fast-and-loose --abi=tagged-str` | 40.61 ms | 46.18 ms |
| `--release --tier2` | 39.91 ms | 48.01 ms |

The four-target build and all four native release configurations reproduced stock `Main.main()` output on Node and Bun. Each native release configuration also passed a separate clean `--verify-ir` run. The measured release commands used `--codegen js` without verification.

## 3. Development JavaScript

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS clean | 5,553.22 | 160.43 | 34.61× | 13.61 / 0.48 | 736.23 / 60.70 | 12.13× |
| JS no-op | 312.88 | 37.01 | 8.45× | 0.55 / 0.01 | 313.30 / 10.63 | 29.47× |
| JS edit | 318.43 | 42.48 | 7.50× | 0.57 / 0.01 | 319.56 / 20.55 | 15.55× |

Clean output occupied 5.88 MiB (785 files) with bpurs and 42.72 MiB (785 files) with stock purs.

## 4. Persistent daemon

| Warm request | Stock fresh | bpurs fresh | Daemon | Stock / daemon | Fresh / daemon | Resident RSS | Target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target no-op | 328.86 ms | 63.00 ms | 11.29 ms | 29.13× | 5.58× | 76.83 MiB | <15 ms PASS |
| Four-target edit | 366.53 ms | 70.94 ms | 17.27 ms | 21.22× | 4.11× | 76.83 MiB | <50 ms PASS |
| JS no-op | 312.88 ms | 37.01 ms | 9.95 ms | 31.45× | 3.72× | 64.36 MiB | <15 ms PASS |
| JS edit | 318.43 ms | 42.48 ms | 14.55 ms | 21.89× | 2.92× | 64.36 MiB | <50 ms PASS |

The temporary `--daemon-cmd` hook started a separate loopback server for each target set. After a cold build it issued four no-ops and four successive edits through `bpurs daemon compile`, dropping the first sample of each. Each server reported 360 cached modules and 360 cached interfaces before shutdown. RSS is the server’s resident size after the edits, measured separately from the client.

## Profile-guided optimization

The PGO build trained on the same 360-module corpus. Each clean workload used one warmup pair and five measured pairs, always running stripped `--opt 3` first and stripped `--opt 3 --pgo` second. The first two measurement columns show median wall time and user CPU. Deltas compare medians.

| Workload | Opt 3 wall / CPU | PGO wall / CPU | Wall change | Speedup | CPU change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 173.89 ms / 0.48 s | 162.99 ms / 0.43 s | -6.27% | 1.07× | -10.42% |
| `--codegen corefn,docs,js,sourcemaps` | 262.05 ms / 0.55 s | 259.92 ms / 0.50 s | -0.81% | 1.01× | -9.09% |
| `--release --codegen js` | 181.21 ms / 0.67 s | 174.93 ms / 0.61 s | -3.47% | 1.04× | -8.96% |

Blood reported one stale function with a discarded count bound of zero and 4,391 unprofiled live functions after merging the five fresh profiles. The PGO build completed.

## Native binaries

The stock `purs 0.15.17` executable is 141.83 MiB (148,715,584 B). On macOS arm64, `otool -L` listed only `/usr/lib/libSystem.B.dylib` for each stripped `bpurs` build.

| Blood build flags | Stripped | Unstripped | Stock size / stripped |
| --- | ---: | ---: | ---: |
| `--opt 3` | 5.77 MiB (6,049,360 B) | 5.80 MiB (6,084,567 B) | 24.58× |
| `--opt 3 --lto full` | 5.73 MiB (6,003,776 B) | 5.76 MiB (6,038,731 B) | 24.77× |
| `--opt z --lto full` | 3.83 MiB (4,014,720 B) | 3.85 MiB (4,038,043 B) | 37.04× |
| `--opt 3 --pgo` | 5.96 MiB (6,248,560 B) | 5.99 MiB (6,284,950 B) | 23.80× |

## Reproduction

```bash
./scripts/build_release.sh --opt 3 -o /tmp/bpurs-opt3
./tests/bench/run_bench.sh --compiler /tmp/bpurs-opt3 --label bpurs --out /tmp/bpurs-bench.json
./scripts/build_pgo.sh --opt 3 -o /tmp/bpurs-pgo
```

The standard runner covers modes 1 and 3 and the external backend rows in mode 2. Its default mode 4 is a placeholder. To collect daemon timings, pass a hook with `--daemon-cmd`. The runner supplies the working directory, source list and edit target. The native release and PGO measurements above use separate invocations with the listed flags. The [JSON](bpurs_results.json) includes the individual samples.
