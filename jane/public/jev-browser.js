// Jev in the browser: the same brain as the Node server (same prompts from prompts.js), but it asks
// Claude through the claude.ai artifact runtime (`sample`), on the viewer's own Claude account.
// No server and no API key needed. Every answer is checked here before the UI sees it.
import { ROUTES, LANG_NAMES, ROUTER_SYSTEM, skillSystem, incomingEmail } from "./prompts.js";
import { sanitizeModel, toOpenSCAD, SHAPES } from "./shapes.js";

// ---------- answer formats (what we ask Claude to return) ----------
const FORMATS = {
  router: `{"route": one of ${ROUTES.map((r) => `"${r}"`).join(" | ")}, "task": "the full task rewritten for that skill"}`,
  chat: `{"speech": string, "answer_markdown": "full answer in Markdown"}`,
  email: `{"speech": string, "summary": "1-2 lines about the incoming email, or empty", "to": "recipient address or empty",
 "subject": string, "body": "the complete email, plain text with \\n line breaks",
 "alternatives": [{"tone": string, "body": string}, {"tone": string, "body": string}]}`,
  model3d: `{"speech": string, "name": string, "description": "1-3 sentences",
 "parts": [{"name": string, "shape": one of ${SHAPES.map((s) => `"${s}"`).join(" | ")}, "op": "add" | "subtract",
   "dims": [numbers in mm], "position": [x, y, z], "rotation": [degrees x, y, z], "color": "#rrggbb", "text": "only for text shape, else empty"}],
 "print": {"material": string, "layer_height_mm": number, "infill_percent": number, "supports": boolean, "estimated_hours": number, "tips": [string]}}`,
  electronics: `{"speech": string, "project": string, "summary": "1-3 sentences", "board": string,
 "difficulty": "beginner" | "intermediate" | "advanced",
 "parts": [{"name": string, "qty": number, "note": string}],
 "wiring": [{"from": string, "to": string, "note": string}],
 "power": string, "code_language": "arduino" | "micropython" | "python" | "none", "code_filename": string,
 "libraries": [string], "code": "complete code, or empty", "steps": [string], "safety": [string],
 "printable_parts": "idea for a 3D-printed enclosure Jane could design next, or empty"}`,
};

// Effort per route, as on the server: routing is quick, design work thinks hardest.
const TIER = { router: "quick", chat: "default", email: "default", model3d: "complex", electronics: "complex" };

// ---------- checking answers (the browser has no JSON schema, so we check by hand) ----------
export class JevError extends Error {
  constructor(message, code = "bad_answer") { super(message); this.code = code; }
}
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v, field) => { if (typeof v !== "string") throw new JevError(`missing ${field}`); return v; };
const strOr = (v, d = "") => (typeof v === "string" ? v : d);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const strs = (v) => arr(v).filter((x) => typeof x === "string");

const CHECK = {
  router(o) {
    const route = ROUTES.includes(o.route) ? o.route : "chat";
    return { route, task: strOr(o.task) };
  },
  chat(o) {
    return { speech: str(o.speech, "speech"), data: { markdown: str(o.answer_markdown, "answer_markdown") } };
  },
  email(o) {
    return {
      speech: str(o.speech, "speech"),
      data: {
        summary: strOr(o.summary), to: strOr(o.to), subject: strOr(o.subject), body: str(o.body, "body"),
        alternatives: arr(o.alternatives).filter(isObj).map((a) => ({ tone: strOr(a.tone, "—"), body: strOr(a.body) })).filter((a) => a.body),
      },
    };
  },
  model3d(o) {
    const model = sanitizeModel({ ...o, parts: arr(o.parts).filter(isObj) });
    const speech = str(o.speech, "speech");
    if (!model.parts.some((p) => p.op === "add")) return { speech, data: null };
    const p = isObj(o.print) ? o.print : {};
    const print = {
      material: strOr(p.material, "PLA"), layer_height_mm: num(p.layer_height_mm, 0.2), infill_percent: num(p.infill_percent, 15),
      supports: Boolean(p.supports), estimated_hours: num(p.estimated_hours, 1), tips: strs(p.tips),
    };
    const name = strOr(o.name, "Jane model");
    return { speech, data: { name, description: strOr(o.description), parts: model.parts, print, openscad: toOpenSCAD({ name, parts: model.parts }) } };
  },
  electronics(o) {
    const lang = ["arduino", "micropython", "python", "none"].includes(o.code_language) ? o.code_language : "arduino";
    return {
      speech: str(o.speech, "speech"),
      data: {
        project: strOr(o.project, "Project"), summary: strOr(o.summary), board: strOr(o.board),
        difficulty: ["beginner", "intermediate", "advanced"].includes(o.difficulty) ? o.difficulty : "intermediate",
        parts: arr(o.parts).filter(isObj).map((x) => ({ name: strOr(x.name), qty: num(x.qty, 1), note: strOr(x.note) })),
        wiring: arr(o.wiring).filter(isObj).map((x) => ({ from: strOr(x.from), to: strOr(x.to), note: strOr(x.note) })),
        power: strOr(o.power), code_language: lang, code_filename: strOr(o.code_filename), libraries: strs(o.libraries),
        code: strOr(o.code), steps: strs(o.steps), safety: strs(o.safety), printable_parts: strOr(o.printable_parts),
      },
    };
  },
};

// ---------- talking to Claude ----------
/** Conversation turns for `sample`: instructions first, then the short history, ending on the user. */
function turns(instructions, history, userText) {
  const out = [{ role: "user", content: instructions }];
  for (const h of (history || []).slice(-10)) {
    if (!h?.text?.trim()) continue;
    out.push({ role: h.role === "assistant" ? "assistant" : "user", content: h.text.slice(0, 12000) });
  }
  out.push({ role: "user", content: userText });
  return out;
}

async function ask(sample, kind, instructions, history, userText, signal) {
  const prompt = `${instructions}\n\nReply with ONLY one JSON object of this shape, no other text:\n${FORMATS[kind]}`;
  let value;
  try {
    value = await sample.json(turns(prompt, history, userText), { modelTier: TIER[kind], cache: false, signal });
  } catch (e) {
    throw new JevError(MESSAGES[e?.code] || MESSAGES.upstream_error, e?.code || "upstream_error");
  }
  if (!isObj(value)) throw new JevError(MESSAGES.invalid_json, "invalid_json");
  return CHECK[kind](value);
}

const MESSAGES = {
  not_granted: "Jane needs your permission to use Claude. Reload the page and choose Allow.",
  sampling_disabled: "Claude isn't available for this account here.",
  rate_limited: "Claude is busy or your usage limit was reached. Try again in a little while.",
  session_expired: "Please sign in to Claude again.",
  refused: "Sorry, I can't help with that one.",
  invalid_json: "I got a garbled answer. Please try again.",
  bad_answer: "I got an incomplete answer. Please try again.",
  cancelled: "Stopped.",
  upstream_error: "Couldn't reach Claude just now. Please try again.",
};

/**
 * Same contract as POST /api/jane on the server.
 * @param {{message: string, history?: Array, lang?: string, route?: string, email?: string}} req
 * @param {AbortSignal} [signal]
 */
export async function handle(req, signal) {
  const sample = await window.claude?.use("sample");
  if (!sample) throw new JevError("Open Jane inside Claude to talk to her.", "unavailable");
  const message = String(req.message || "").trim();
  const language = LANG_NAMES[req.lang] || "the same language the user writes in";
  let route = ROUTES.includes(req.route) ? req.route : null;
  let task = message;
  if (!route) {
    const d = await ask(sample, "router", ROUTER_SYSTEM, req.history, message, signal);
    route = d.route;
    task = d.task || message;
  }
  const userText =
    (route === "chat" && task === message ? message : `${message}\n\n(Jev's task: ${task})`) +
    (route === "email" ? incomingEmail(String(req.email || "")) : "");
  try {
    return { route, ...(await ask(sample, route, skillSystem(route, language), req.history, userText, signal)) };
  } catch (e) {
    if (e instanceof JevError) throw e;
    throw new JevError(MESSAGES.bad_answer);
  }
}
