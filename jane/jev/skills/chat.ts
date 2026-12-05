import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { persona } from "./persona.ts";

const ChatAnswer = z.object({
  speech: z.string(),
  answer_markdown: z.string().describe("Full answer in Markdown. Can be longer than speech."),
});

export interface ChatData {
  markdown: string;
}

export const chatSkill: Skill<ChatData> = async ({ task, history, language, message }) => {
  const out = await askJSON({
    system: `${persona(language)}

Skill: general conversation, ideas and answers. Be genuinely helpful and creative.
When the user asks for ideas, give several concrete, original ones. If an idea could become a
3D-printed piece or an LED/animatronic project, mention that Jane can design it next.`,
    messages: toMessages(history, task === message ? message : `${message}\n\n(Jev's note: ${task})`),
    schema: ChatAnswer,
  });
  return { speech: out.speech, data: { markdown: out.answer_markdown } };
};
