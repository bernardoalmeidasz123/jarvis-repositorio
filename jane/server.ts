// Jane server: serves the balloon interface and POST /api/jane (Jev, the brain).
// Plain Node http, run directly as TypeScript: `node server.ts` (Node 22.18+).
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handle, SKILLS } from "./jev/router.ts";
import { JaneError, MODEL } from "./jev/claude.ts";
import { JaneRequestSchema } from "./jev/types.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "public");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const TOKEN = process.env.JANE_ACCESS_TOKEN || ""; // optional: protects your API key on a shared network

// Browser libraries served from node_modules so the app works without a CDN.
const VENDOR: Record<string, string> = {
  "/vendor/three/": path.join(here, "node_modules/three/"),
  "/vendor/three-mesh-bvh/": path.join(here, "node_modules/three-mesh-bvh/build/"),
  "/vendor/three-bvh-csg/": path.join(here, "node_modules/three-bvh-csg/build/"),
  "/vendor/opentype/": path.join(here, "node_modules/opentype.js/dist/"),
  "/vendor/fflate/": path.join(here, "node_modules/fflate/"),
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".map": "application/json",
};

function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json"): void {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function serveFile(res: http.ServerResponse, root: string, rel: string): Promise<void> {
  const file = path.resolve(root, "." + path.posix.normalize("/" + rel));
  if (!file.startsWith(root)) return send(res, 403, { error: "forbidden" });
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    send(res, 404, { error: "not found" });
  }
}

async function readJSON(req: http.IncomingMessage, limit = 200_000): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new JaneError("Request too large.", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new JaneError("Invalid JSON.", 400);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname === "/api/health") {
      return send(res, 200, { ok: true, model: MODEL, skills: Object.keys(SKILLS), auth: Boolean(TOKEN) });
    }
    if (url.pathname === "/api/jane") {
      if (req.method !== "POST") return send(res, 405, { error: "POST only" });
      if (TOKEN && req.headers["x-jane-token"] !== TOKEN) return send(res, 401, { error: "Wrong or missing access code." });
      const parsed = JaneRequestSchema.safeParse(await readJSON(req));
      if (!parsed.success) throw new JaneError(`Bad request: ${parsed.error.issues[0]?.message ?? "invalid body"}`, 400);
      const body = parsed.data;
      if (!body.message.trim() && !body.email?.trim()) throw new JaneError("Say or type something first.", 400);
      const started = Date.now();
      const result = await handle(body);
      console.log(`[jev] ${result.route} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return send(res, 200, result);
    }
    for (const [prefix, root] of Object.entries(VENDOR)) {
      if (url.pathname.startsWith(prefix)) return serveFile(res, root, url.pathname.slice(prefix.length));
    }
    if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
    return serveFile(res, PUBLIC, url.pathname === "/" ? "index.html" : url.pathname);
  } catch (err) {
    const status = err instanceof JaneError ? err.status : 500;
    if (status === 500) console.error(err);
    send(res, status, { error: err instanceof JaneError ? err.message : "Something went wrong inside Jane." });
  }
});

// Long-running safety: a stray async error is logged instead of taking Jane down,
// and stop signals (Ctrl+C, docker stop, systemd) let in-flight answers finish first.
process.on("unhandledRejection", (reason) => console.error(`[jane ${new Date().toISOString()}] unhandled rejection:`, reason));
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    console.log(`🎈 Jane is landing (${sig})…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref(); // don't wait forever on open connections
  });
}

server.listen(PORT, HOST, () => {
  console.log(`🎈 Jane is floating at http://localhost:${PORT}  (brain: Jev · model: ${MODEL})`);
  console.log(`   On your phone (same Wi-Fi): http://<this-computer-ip>:${PORT}`);
  if (!TOKEN) console.log("   Tip: set JANE_ACCESS_TOKEN to require an access code from other devices.");
});
