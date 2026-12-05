// End-to-end test of Jev (the brain) against a fake Claude API, so it runs without an API key.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";

type Reply = { json?: unknown; stop?: string };
const requests: any[] = [];
let script: Reply[] = [];

function sse(res: http.ServerResponse, reply: Reply) {
  const text = reply.json === undefined ? "" : JSON.stringify(reply.json);
  const ev = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
  ev("content_block_stop", { index: 0 });
  ev("message_delta", { delta: { stop_reason: reply.stop ?? "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } });
  ev("message_stop", {});
  res.end();
}

const fake = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
  sse(res, script.shift() ?? { json: {} });
});

let jev: typeof import("../jev/router.ts");
let claude: typeof import("../jev/claude.ts");
let types: typeof import("../jev/types.ts");

before(async () => {
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  process.env.ANTHROPIC_API_KEY = "test-key";
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  jev = await import("../jev/router.ts");
  claude = await import("../jev/claude.ts");
  types = await import("../jev/types.ts");
});
after(() => fake.close());

const model = {
  speech: "Pronto!", name: "Estrela", description: "Uma estrela.",
  parts: [
    { name: "estrela", shape: "star", op: "add", dims: [20, 9, 4, 5], position: [0, 0, 2], rotation: [0, 0, 0], color: "#ff5aa8", text: "" },
    { name: "furo", shape: "cylinder", op: "subtract", dims: [2, 2, 10], position: [0, 15, 2], rotation: [0, 0, 0], color: "#000000", text: "" },
    { name: "huge", shape: "box", op: "add", dims: [99999, 1, 1], position: [0, 0, 0], rotation: [0, 0, 0], color: "pink", text: "" },
  ],
  print: { material: "PLA", layer_height_mm: 0.2, infill_percent: 15, supports: false, estimated_hours: 1, tips: [] },
};

test("Jev routes, then the skill answers with typed, validated data", async () => {
  script = [{ json: { route: "model3d", task: "Design a 5-point star ornament" } }, { json: model }];
  requests.length = 0;
  const req = types.JaneRequestSchema.parse({ message: "faz uma estrela", lang: "pt-BR" });
  const out = await jev.handle(req);

  assert.equal(out.route, "model3d");
  if (out.route !== "model3d" || !out.data) throw new Error("expected a model");
  assert.equal(out.speech, "Pronto!");
  assert.equal(out.data.parts.length, 3);
  assert.equal(out.data.parts[2]!.dims[0], 1000, "sizes are clamped");
  assert.equal(out.data.parts[2]!.color, "#ff6fb5", "bad colours are replaced");
  assert.match(out.data.openscad, /difference\(\)/);

  // what Jev actually sent to Claude
  assert.equal(requests.length, 2);
  const [router, skill] = requests.map((r) => r.body);
  assert.equal(router.model, "claude-opus-5-5");
  assert.equal(router.output_config.effort, "low");
  assert.equal(router.output_config.format.type, "json_schema");
  assert.deepEqual(router.output_config.format.schema.properties.route.enum, ["email", "model3d", "electronics", "chat"]);
  assert.equal(router.fallbacks, "default");
  assert.match(String(requests[0].headers["anthropic-beta"]), /server-side-fallback-2026-07-01/);
  assert.match(skill.system, /Brazilian Portuguese/);
  assert.match(skill.messages.at(-1).content, /Design a 5-point star ornament/);
});

test("a forced route skips the router call", async () => {
  script = [{ json: { speech: "Oi!", answer_markdown: "**oi**" } }];
  requests.length = 0;
  const out = await jev.handle(types.JaneRequestSchema.parse({ message: "oi", route: "chat" }));
  assert.equal(requests.length, 1);
  assert.deepEqual(out, { route: "chat", speech: "Oi!", data: { markdown: "**oi**" } });
});

test("an answer that breaks the schema is rejected, not passed to the UI", async () => {
  script = [{ json: { speech: "Oi!" } }]; // answer_markdown missing
  await assert.rejects(jev.handle(types.JaneRequestSchema.parse({ message: "oi", route: "chat" })), (e: any) => e instanceof claude.JaneError && e.status === 502);
});

test("a refusal becomes a friendly 422", async () => {
  script = [{ stop: "refusal" }];
  await assert.rejects(jev.handle(types.JaneRequestSchema.parse({ message: "x", route: "chat" })), (e: any) => e instanceof claude.JaneError && e.status === 422);
});

test("bad requests from the browser are refused before reaching Jev", () => {
  assert.equal(types.JaneRequestSchema.safeParse({ message: "hi", route: "hack" }).success, false);
  assert.equal(types.JaneRequestSchema.safeParse({ message: 42 }).success, false);
  assert.equal(types.JaneRequestSchema.safeParse({ message: "hi", history: [{ role: "system", text: "x" }] }).success, false);
});

test("history becomes alternating turns that end with the user", () => {
  const msgs = claude.toMessages(
    [{ role: "assistant", text: "hi" }, { role: "user", text: "a" }, { role: "user", text: "b" }, { role: "assistant", text: "c" }],
    "new",
  );
  assert.deepEqual(msgs, [{ role: "user", content: "a\nb" }, { role: "assistant", content: "c" }, { role: "user", content: "new" }]);
});
