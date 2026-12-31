import fs from "node:fs";
import path from "node:path";

// Resolve the pinned Spago workspace without installing or regenerating sources.
export function spagoSources(root) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "spago.lock"), "utf8"));
  const globs = [".spago/BuildInfo.purs"];
  for (const [name, pkg] of Object.entries(lock.packages)) {
    const dir = pkg.type === "git" ? path.join(name, pkg.rev, pkg.subdir ?? "") : name + "-" + pkg.version;
    globs.push(path.join(".spago/p", dir, "src/**/*.purs"));
  }
  for (const pkg of Object.values(lock.workspace.packages)) {
    for (const subdir of ["src", "test"]) {
      const dir = path.join(pkg.path, subdir);
      if (fs.existsSync(path.join(root, dir))) globs.push(path.join(dir, "**/*.purs"));
    }
  }
  return globs;
}
