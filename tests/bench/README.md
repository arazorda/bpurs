# Measuring bpurs

See [BENCHMARKS.md](BENCHMARKS.md) for full comparative results against stock `purs 0.15.17`, `purs-backend-es 1.4.3`, and `iris 0.5.0-dev` (compile speed, peak RSS, incremental latency, bundle size, and Node/Bun runtime throughput).

Build `./bpurs` with `./scripts/build_release.sh`. Run the following commands from the repository root. The compiler benchmark wrapper installs the pinned corpus if needed. The timing and memory measurements use `/usr/bin/time -l` on macOS and GNU `/usr/bin/time -v` on Linux.

```sh
./tests/bench/run_bench.sh --runs 3 --warmup 1 --out /tmp/bpurs.json
./tests/bench/run_bench.sh --compiler "$(command -v purs)" --label purs --out /tmp/purs.json
```

The compiler benchmark measures a clean build, a fresh-process no-op and an edit to one module. It covers the four Spago targets together and JavaScript alone. Cold `bpurs` runs bypass package and module reuse. The external backend measurement uses stock `purs` to emit CoreFn, then runs the pinned `purs-backend-es` with each of its tag conventions.

To measure package reuse and warm daemon edits on the pinned Spago workspace, run

```sh
./tests/ecosystem/setup.sh
node tests/bench/warm_builds.mjs ./bpurs > /tmp/bpurs-warm.json
```

The harness adds a temporary package and a leaf module, then builds all four targets into fresh outputs before and after changing that package. It records compile counts, wall time and archive growth. It also samples the daemon after each of four output directories. `rssKiB` comes from `ps` and includes active process memory. `cacheBytes` is the daemon's cache weight estimate. The cold builds use `--no-cache` and record three samples after a warmup, including peak RSS on macOS and Linux. Restore time is the median of three fresh outputs. The reported no-op and leaf edit times are medians of 15 round trips through a persistent `daemon client` after three warmups. The harness also measures adding and removing an import, editing a package, reporting a type error, fixing it and making the first idle request after recovery. It records nine cycles after three warmups. `watchedInputs` and `watchedOutputs` report source and artifact counts under `kqueue` (macOS) or `inotify` (Linux). The harness checks that no-ops compile zero modules and leaf edits compile one. A separate leaf edit checks that exactly the manifest root and one page changed. `editedBytes` gives their combined size and `manifestBytes` gives the total manifest size.

For generated code and runtime measurements, use

```sh
./tests/oracles/setup.sh
node tests/bench/backend_es_parity.mjs --compiler ./bpurs --out /tmp/parity.json --md-out /tmp/parity.md
```

The parity suite compiles the pinned snapshots, checks optimized IR, compares behavior on Node and Bun, and measures hot loops and representative applications. It also checks record builder effects, emitted size and minified bundles. The stock compiler supplies the expected behavior. The external backend supplies a separate performance comparison.

Keep generated reports local. Compare runs on the same machine with the same toolchain, input set, native build settings and sample counts. Use an idle machine for timing runs.


## Performance budgets

After running both setup scripts above, build a stripped release with `./scripts/build_release.sh`. On an idle macOS or Linux benchmark host (with at least 8,192 file descriptors on macOS or 16,384 `max_user_watches` on Linux), run

```sh
node tests/bench/check_performance.mjs ./bpurs
```

The command runs both harnesses. It checks the pinned Spago module counts, cold and restore wall times, peak cold and restore RSS, retained daemon memory, package growth and warm timings. It also limits the native binary and minified application size and checks generated code against stock `purs` on Node and Bun. The warm limits are 10 ms for edits, errors and recovery, and 1 ms for idle requests with all input watches active. The idle limit is 5 ms when the daemon checks file stamps. The restore RSS limit is 210 MiB and uses the maximum of three fresh outputs. Run this separately from sanitizer and correctness suites because CPU and filesystem contention affect the measurements.
