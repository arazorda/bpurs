# Four-way compiler benchmark at `9c14e11`

Apple M4 Pro (14 cores, 24 GiB RAM), macOS 27.0.1 arm64, Node v26.15.1 (V8) and Bun 1.4.5 (JSC). The stripped `--opt 3` build of `9c14e11` is 6.21 MiB (6,511,136 B).

The [bpurs measurements](bpurs_results.json) use the same corpus and toolchain pins as the [recorded stock baseline](baselines.json). The corpus has 360 modules, 47,834 lines, a critical path of 39 and an average DAG width of 9.23. Each scenario uses one warmup and the median of three measured runs. Wall time includes process launch and `/usr/bin/time -l`, which also reports user CPU and peak RSS. Speedups and memory ratios divide stock by bpurs. Suites ran sequentially on a shared host. bpurs is built with Blood 0.0.22.

## 1. Spago four-target builds

The `corefn,docs,js,sourcemaps` build runs in a fresh process each time. The edit changes the checksum constant in `BenchTarget.purs` without changing its signature.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target clean | 7,750.45 | 109.29 | 70.92× | 19.12 / 0.36 | 757.69 / 72.45 | 10.46× |
| Four-target no-op | 328.86 | 17.63 | 18.65× | 0.52 / 0.00 | 239.41 / 12.81 | 18.69× |
| Four-target edit | 366.53 | 24.18 | 15.16× | 0.59 / 0.01 | 280.88 / 23.63 | 11.89× |

Clean output occupied 35.54 MiB (1,865 files) with bpurs and 74.99 MiB (1,874 files) with stock purs.

## 2. Optimized JavaScript

The stock pipeline builds CoreFn with `purs 0.15.17`, then invokes `purs-backend-es 1.4.3`. The tagged-int comparison uses `--int-tags`. Pipeline times sum stage medians, and RSS uses the larger stage median. The first two rows below exercise CoreFn interoperability through the same external backend. The remaining rows use the native optimizer.

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CoreFn + backend-es | 6,542.11 | 1,568.96 | 4.17× | 14.83 / 2.89 | 732.63 / 478.97 | 1.53× |
| CoreFn + backend-es (int tags) | 6,796.70 | 1,610.22 | 4.22× | 15.20 / 2.92 | 732.63 / 454.72 | 1.61× |
| `--release` | 6,542.11 | 108.82 | 60.12× | 14.83 / 0.50 | 732.63 / 78.83 | 9.29× |
| `--release --fast-and-loose --abi=tagged-int` | 6,796.70 | 109.55 | 62.04× | 15.20 / 0.51 | 732.63 / 78.41 | 9.34× |
| `--release --fast-and-loose --abi=tagged-str` | 6,542.11 | 108.94 | 60.05× | 14.83 / 0.50 | 732.63 / 78.08 | 9.38× |
| `--release --tier2` | 6,542.11 | 112.68 | 58.06× | 14.83 / 0.54 | 732.63 / 77.88 | 9.41× |

### Fresh-process incremental builds

| Native JS flags | No-op | One-module edit |
| --- | ---: | ---: |
| `--release` | 17.84 ms | 24.59 ms |
| `--release --fast-and-loose --abi=tagged-int` | 18.66 ms | 25.63 ms |
| `--release --fast-and-loose --abi=tagged-str` | 18.35 ms | 25.53 ms |
| `--release --tier2` | 18.82 ms | 25.41 ms |

The four-target build and all four native release configurations reproduced stock `Main.main()` output on Node and Bun. Each native release configuration also passed a separate clean `--verify-ir` run. The measured release commands used `--codegen js` without verification.

## 3. Development JavaScript

| Scenario | Stock ms | bpurs ms | Speedup | Stock / bpurs user s | Stock / bpurs RSS MiB | RSS ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS clean | 5,553.22 | 76.89 | 72.22× | 13.61 / 0.29 | 736.23 / 53.81 | 13.68× |
| JS no-op | 312.88 | 17.45 | 17.93× | 0.55 / 0.00 | 313.30 / 12.41 | 25.25× |
| JS edit | 318.43 | 25.67 | 12.40× | 0.57 / 0.01 | 319.56 / 22.61 | 14.13× |

Clean output occupied 5.88 MiB (785 files) with bpurs and 42.72 MiB (785 files) with stock purs.

## 4. Persistent daemon

| Warm request | Stock fresh | bpurs fresh | Daemon | Stock / daemon | Fresh / daemon | Resident RSS | Target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Four-target no-op | 328.86 ms | 17.63 ms | 8.81 ms | 37.33× | 2.00× | 81.75 MiB | <15 ms PASS |
| Four-target edit | 366.53 ms | 24.18 ms | 16.14 ms | 22.71× | 1.50× | 81.75 MiB | <50 ms PASS |
| JS no-op | 312.88 ms | 17.45 ms | 7.57 ms | 41.33× | 2.31× | 66.73 MiB | <15 ms PASS |
| JS edit | 318.43 ms | 25.67 ms | 13.43 ms | 23.71× | 1.91× | 66.73 MiB | <50 ms PASS |

The temporary `--daemon-cmd` hook started a separate loopback server for each target set. After a cold build it issued six no-ops and six successive edits through `bpurs daemon compile`, dropping the first sample of each. Each server reported 360 cached modules and 360 cached interfaces before shutdown. RSS is the server’s resident size after the edits, measured separately from the client.

## Profile-guided optimization

The PGO build trained on the same 360-module corpus. Each clean workload used one warmup pair and five measured pairs, always running stripped `--opt 3` first and stripped `--opt 3 --pgo` second. The first two measurement columns show median wall time and user CPU. Deltas compare medians.

| Workload | Opt 3 wall / CPU | PGO wall / CPU | Wall change | Speedup | CPU change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `--dev --codegen js` | 77.59 ms / 0.29 s | 70.17 ms / 0.27 s | -9.56% | 1.11× | -6.90% |
| `--codegen corefn,docs,js,sourcemaps` | 112.79 ms / 0.37 s | 103.19 ms / 0.34 s | -8.51% | 1.09× | -8.11% |
| `--release --codegen js` | 105.67 ms / 0.50 s | 102.12 ms / 0.47 s | -3.36% | 1.03× | -6.00% |

Blood discarded the profile of 29 functions as stale, mostly generated drop code (up to 3.4 million counts), and left 4,596 live functions unprofiled after merging the five fresh profiles. The PGO build completed.

## Native binaries

The stock `purs 0.15.17` executable is 141.83 MiB (148,715,584 B). On macOS arm64, `otool -L` listed only `/usr/lib/libSystem.B.dylib` for each stripped `bpurs` build.

| Blood build flags | Stripped | Unstripped | Stock size / stripped |
| --- | ---: | ---: | ---: |
| `--opt 3` | 6.21 MiB (6,511,136 B) | 6.25 MiB (6,549,048 B) | 22.84× |
| `--opt 3 --lto full` | 6.18 MiB (6,481,056 B) | 6.22 MiB (6,518,804 B) | 22.95× |
| `--opt z --lto full` | 4.21 MiB (4,410,912 B) | 4.23 MiB (4,436,532 B) | 33.72× |
| `--opt 3 --pgo` | 6.57 MiB (6,891,200 B) | 6.61 MiB (6,931,330 B) | 21.58× |

## Reproduction

```bash
./scripts/build_release.sh --opt 3 -o /tmp/bpurs-opt3
./tests/bench/run_bench.sh --compiler /tmp/bpurs-opt3 --label bpurs --out /tmp/bpurs-bench.json
./scripts/build_pgo.sh --opt 3 -o /tmp/bpurs-pgo
```

The standard runner covers modes 1 and 3 and the external backend rows in mode 2. Its default mode 4 is a placeholder. To collect daemon timings, pass a hook with `--daemon-cmd`. The runner supplies the working directory, source list and edit target. The native release and PGO measurements above use separate invocations with the listed flags. The [JSON](bpurs_results.json) includes the individual samples.
