import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { skillSystem } from "../../public/prompts.js";

const ElectronicsAnswer = z.object({
  speech: z.string(),
  project: z.string(),
  summary: z.string().describe("What it does, 1-3 sentences."),
  board: z.string().describe("Main controller, e.g. ESP32 DevKit, Arduino Nano, Raspberry Pi Pico."),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  parts: z.array(z.object({ name: z.string(), qty: z.number(), note: z.string() })),
  wiring: z
    .array(z.object({ from: z.string(), to: z.string(), note: z.string() }))
    .describe("Every connection, pin by pin."),
  power: z.string().describe("Power supply sizing: voltage, current budget, and why."),
  code_language: z.enum(["arduino", "micropython", "python", "none"]),
  code_filename: z.string(),
  libraries: z.array(z.string()),
  code: z.string().describe("Complete, commented, ready to upload. Empty if code_language is none."),
  steps: z.array(z.string()).describe("Build and test steps in order."),
  safety: z.array(z.string()),
  printable_parts: z.string().describe("Idea for a 3D-printed enclosure or mechanism Jane could design next, or empty."),
});

export type ElectronicsData = Omit<z.infer<typeof ElectronicsAnswer>, "speech">;


export const electronicsSkill: Skill<ElectronicsData> = async ({ task, history, language, message }) => {
  const { speech, ...data } = await askJSON({
    system: skillSystem("electronics", language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})`),
    schema: ElectronicsAnswer,
    effort: "high",
  });
  return { speech, data };
};
