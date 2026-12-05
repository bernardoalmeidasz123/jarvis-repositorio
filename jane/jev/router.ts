// Jev — Jane's brain and router.
// Jev reads each request, decides which skill should handle it, rewrites the task for that
// skill, then hands it over. The compiler checks that every route has a skill and that the
// answer the browser receives matches the skill that produced it.
import { z } from "zod";
import { askJSON, toMessages } from "./claude.ts";
import { ROUTES, type JaneRequest, type Lang, type Route, type Skill, type SkillContext, type SkillResult } from "./types.ts";
import { emailSkill, type EmailData } from "./skills/email.ts";
import { model3dSkill, type Model3dData } from "./skills/model3d.ts";
import { electronicsSkill, type ElectronicsData } from "./skills/electronics.ts";
import { chatSkill, type ChatData } from "./skills/chat.ts";

/** Data each route returns. Adding a route without a data type (or the reverse) is a compile error. */
interface RouteData {
  email: EmailData;
  model3d: Model3dData | null;
  electronics: ElectronicsData;
  chat: ChatData;
}

type SkillTable = { [R in Route]: { run: Skill<RouteData[R]>; when: string } };

export const SKILLS: SkillTable = {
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

/** The answer sent to the browser: `data` is typed by `route`. */
export type JaneResponse = { [R in Route]: { route: R } & SkillResult<RouteData[R]> }[Route];

const ROUTER_SYSTEM = `You are Jev, the silent router behind the voice assistant Jane.
You never talk to the user. For the user's latest message (using the conversation for context),
pick exactly one skill and restate the task clearly and completely for that skill, keeping every
detail the user gave (sizes, colours, quantities, names, recipient, tone, language).

Skills:
${ROUTES.map((r) => `- ${r}: ${SKILLS[r].when}`).join("\n")}

If a message mixes things (e.g. a 3D-printed lamp with LEDs), choose the skill for the main
deliverable the user asked for right now.`;

const RouteDecision = z.object({
  route: z.enum(ROUTES),
  task: z.string().describe("The full task, rewritten for the chosen skill."),
});

const LANG_NAMES: Record<Lang, string> = { "pt-BR": "Brazilian Portuguese", "en-US": "English", "es-ES": "Spanish" };

async function run<R extends Route>(route: R, ctx: SkillContext): Promise<JaneResponse> {
  const result: SkillResult<RouteData[R]> = await SKILLS[route].run(ctx);
  // TypeScript can't correlate a generic R with the union, but `result` is checked to be RouteData[R] above.
  return { route, ...result } as JaneResponse;
}

export async function handle(req: JaneRequest): Promise<JaneResponse> {
  const message = req.message.trim();
  const ctx: SkillContext = {
    message,
    task: message,
    history: req.history,
    language: req.lang ? LANG_NAMES[req.lang] : "the same language the user writes in",
    email: req.email ?? "",
  };

  if (req.route) return run(req.route, ctx); // the UI forced a skill

  const decision = await askJSON({
    system: ROUTER_SYSTEM,
    messages: toMessages(req.history, message),
    schema: RouteDecision,
    effort: "low",
  });
  return run(decision.route, { ...ctx, task: decision.task || message });
}
