// Jev — the AI router behind Jane.
// Jev reads each request, decides which of Jane's skills should handle it,
// then hands it over. Adding a skill = add a file in ./skills and one line below.
import { askJSON, obj, toMessages } from "./claude.js";
import { emailSkill } from "./skills/email.js";
import { model3dSkill } from "./skills/model3d.js";
import { electronicsSkill } from "./skills/electronics.js";
import { chatSkill } from "./skills/chat.js";

export const SKILLS = {
  email: {
    run: emailSkill,
    when: "Reading, answering, writing, summarising or rewriting emails and messages.",
  },
  model3d: {
    run: model3dSkill,
    when: "Designing a 3D model or object to 3D print: decorations, event pieces, toys, holders, signs, figurines, cake toppers, vases, parts.",
  },
  electronics: {
    run: electronicsSkill,
    when: "Electronics projects: LEDs, LED strips, lighting effects, servos, motors, animatronics, sensors, Arduino, ESP32, Raspberry Pi, wiring and code for them.",
  },
  chat: {
    run: chatSkill,
    when: "Everything else: questions, ideas, brainstorming, planning, advice, small talk.",
  },
};

const ROUTER_SYSTEM = `You are Jev, the silent router behind the voice assistant Jane.
You never talk to the user. For the user's latest message (using the conversation for context),
pick exactly one skill and restate the task clearly and completely for that skill, keeping every
detail the user gave (sizes, colours, quantities, names, recipient, tone, language).

Skills:
${Object.entries(SKILLS).map(([k, s]) => `- ${k}: ${s.when}`).join("\n")}

If a message mixes things (e.g. a 3D-printed lamp with LEDs), choose the skill for the main
deliverable the user asked for right now.`;

const ROUTER_SCHEMA = obj({
  route: { type: "string", enum: Object.keys(SKILLS) },
  task: { type: "string", description: "The full task, rewritten for the chosen skill." },
});

const LANG_NAMES = { "pt-BR": "Brazilian Portuguese", "en-US": "English", "es-ES": "Spanish" };

/**
 * @param {{message: string, history?: Array, lang?: string, route?: string, email?: string}} req
 */
export async function handle(req) {
  const message = String(req.message || "").trim().slice(0, 8000);
  const language = LANG_NAMES[req.lang] || "the same language the user writes in";
  const ctx = { message, history: req.history, language, email: String(req.email || "").slice(0, 20000) };

  let route = req.route in SKILLS ? req.route : null; // the UI can force a skill
  let task = message;
  if (!route) {
    const decision = await askJSON({
      system: ROUTER_SYSTEM,
      messages: toMessages(req.history, message),
      schema: ROUTER_SCHEMA,
      effort: "low",
    });
    route = decision.route in SKILLS ? decision.route : "chat";
    task = decision.task || message;
  }

  const result = await SKILLS[route].run({ ...ctx, task });
  return { route, ...result };
}
