import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { incomingEmail, skillSystem } from "../../public/prompts.js";

const EmailAnswer = z.object({
  speech: z.string(),
  summary: z.string().describe("One or two lines summarising the incoming email, or empty if there is none."),
  to: z.string().describe("Recipient email address if known, otherwise empty."),
  subject: z.string(),
  body: z.string().describe("The complete email, ready to send, plain text with line breaks."),
  alternatives: z
    .array(z.object({ tone: z.string(), body: z.string() }))
    .describe("Two short alternative replies in different tones (e.g. more formal, more casual)."),
});

export type EmailData = Omit<z.infer<typeof EmailAnswer>, "speech">;

export const emailSkill: Skill<EmailData> = async ({ task, history, language, email, message }) => {
  const incoming = incomingEmail(email);
  const { speech, ...data } = await askJSON({
    system: skillSystem("email", language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})${incoming}`),
    schema: EmailAnswer,
  });
  return { speech, data };
};
