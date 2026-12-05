// Jev — Jane's brain and router.
// Jev reads each request, decides which skill should handle it, rewrites the task for that
// skill, then hands it over. The compiler checks that every route has a skill and that the
// answer the browser receives matches the skill that produced it.
import { z } from "zod";
import { askJSON, toMessages } from "./claude.ts";
import { ROUTES, type JaneRequest, type Route, type Skill, type SkillContext, type SkillResult } from "./types.ts";
import { emailSkill, type EmailData } from "./skills/email.ts";
import { model3dSkill, type Model3dData } from "./skills/model3d.ts";
import { electronicsSkill, type ElectronicsData } from "./skills/electronics.ts";
import { chatSkill, type ChatData } from "./skills/chat.ts";
import { LANG_NAMES, ROUTER_SYSTEM } from "../public/prompts.js";

/** Data each route returns. Adding a route without a data type (or the reverse) is a compile error. */
interface RouteData {
  email: EmailData;
  model3d: Model3dData | null;
  electronics: ElectronicsData;
  chat: ChatData;
}

type SkillTable = { [R in Route]: { run: Skill<RouteData[R]> } };

export const SKILLS: SkillTable = {
  email: {
    run: emailSkill,
  },
  model3d: {
    run: model3dSkill,
  },
  electronics: {
    run: electronicsSkill,
  },
  chat: {
    run: chatSkill,
  },
};

/** The answer sent to the browser: `data` is typed by `route`. */
export type JaneResponse = { [R in Route]: { route: R } & SkillResult<RouteData[R]> }[Route];

const RouteDecision = z.object({
  route: z.enum(ROUTES),
  task: z.string().describe("The full task, rewritten for the chosen skill."),
});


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
