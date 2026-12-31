import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

// One resident CLI process. Each input line has exactly one response,
// including parse errors and rejected compiles.
export function daemonClient(compiler, cwd, connection) {
  const child = spawn(compiler, ["daemon", "client", ...connection], { cwd, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const done = once(child, "exit");
  return {
    async request(args) {
      const timer = setTimeout(() => child.kill(), 60000);
      try {
        const start = performance.now();
        child.stdin.write((typeof args === "string" ? args : JSON.stringify(args)) + "\n");
        const line = await lines.next();
        if (line.done) throw Error("daemon client exited before replying");
        return { ...JSON.parse(line.value), ms: +(performance.now() - start).toFixed(3) };
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      child.stdin.end();
      const [code] = await done;
      if (code !== 0) throw Error("daemon client exited with " + code);
    },
  };
}
