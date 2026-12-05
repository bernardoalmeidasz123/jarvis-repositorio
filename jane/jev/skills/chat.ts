import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { skillSystem } from "../../public/prompts.js";

const ChatAnswer = z.object({
  speech: z.string(),
  answer_markdown: z.string().describe("Full answer in Markdown. Can be longer than speech."),
});

export interface ChatData {
  markdown: string;
}

export const chatSkill: Skill<ChatData> = async ({ task, history, language, message }) => {
  const out = await askJSON({
    system: skillSystem("chat", language),
    messages: toMessages(history, task === message ? message : `${message}\n\n(Jev's note: ${task})`),
    schema: ChatAnswer,
  });
  return { speech: out.speech, data: { markdown: out.answer_markdown } };
};
