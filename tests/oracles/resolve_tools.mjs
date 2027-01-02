import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Resolve a toolchain executable portably across macOS and Linux:
 *   1. Explicit environment variable (e.g. `PURS_BIN`, `NODE_BIN`, `BUN_BIN`, `SPAGO_BIN`)
 *   2. Pinned path in `tests/oracles/manifest.json` (when present on this host)
 *   3. `process.execPath` when resolving `node`
 *   4. Executable found on `PATH`
 */
export function resolveTool(name, manifestPath, envVar = null) {
  if (envVar && process.env[envVar]) return process.env[envVar];
  if (manifestPath && fs.existsSync(manifestPath)) return manifestPath;
  if (name === "node" && process.execPath && path.basename(process.execPath).startsWith("node")) {
    return process.execPath;
  }
  const which = spawnSync("which", [name], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
  return manifestPath || name;
}
