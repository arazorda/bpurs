# Measuring bpurs

Build `./bpurs` with `./scripts/build_release.sh`. Run the following commands from the repository root. The compiler benchmark wrapper installs the pinned corpus if needed. The timing and memory measurements use macOS `/usr/bin/time -l`.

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

The harness adds a temporary package and a leaf module, then builds all four targets into fresh outputs before and after changing that package. It records compile counts, wall time and archive growth. It also samples the daemon after each of four output directories. `rssKiB` comes from `ps` and includes active process memory. `cacheBytes` is the daemon's cache weight estimate. The reported no-op and leaf edit times are medians of 15 client round trips after three warmups. The harness checks that no-ops compile zero modules and leaf edits compile one.

For generated code and runtime measurements, use

```sh
./tests/oracles/setup.sh
node tests/bench/backend_es_parity.mjs --compiler ./bpurs --out /tmp/parity.json --md-out /tmp/parity.md
```

The parity suite compiles the pinned snapshots, checks optimized IR, compares behavior on Node and Bun, and measures hot loops and representative applications. It also checks record builder effects, emitted size and minified bundles. The stock compiler supplies the expected behavior. The external backend supplies a separate performance comparison.

Keep generated reports local. Compare runs on the same machine with the same toolchain, input set, native build settings and sample counts. Use an idle machine for timing runs.
