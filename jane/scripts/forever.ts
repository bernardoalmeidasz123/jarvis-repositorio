// Keeps Jane running 24/7: starts server.ts and restarts it whenever it stops unexpectedly.
// Usage: npm run forever   (Ctrl+C stops it for good)
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let child: ChildProcess | undefined;
let stopping = false;
let delay = 1000;

const stamp = () => new Date().toISOString();

function start(): void {
  const startedAt = Date.now();
  child = spawn(process.execPath, ["--env-file-if-exists=.env", "server.ts"], { cwd: root, stdio: "inherit" });
  child.on("exit", (code, signal) => {
    if (stopping) return process.exit(0);
    // ran for over a minute → it was healthy, so retry quickly again next time
    if (Date.now() - startedAt > 60_000) delay = 1000;
    console.error(`[forever ${stamp()}] Jane stopped (code ${code ?? "-"}, signal ${signal ?? "-"}). Restarting in ${delay / 1000}s…`);
    setTimeout(start, delay);
    delay = Math.min(delay * 2, 30_000);
  });
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopping = true;
    if (!child || child.exitCode !== null) process.exit(0);
    child.kill(sig);
  });
}

console.log(`[forever ${stamp()}] keeping Jane alive — Ctrl+C to stop`);
start();
