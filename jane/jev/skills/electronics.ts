import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { persona } from "./persona.ts";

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

const SYSTEM = (language: string) => `${persona(language)}

Skill: electronics maker — LEDs, addressable LED strips (WS2812B/NeoPixel), lighting effects,
servos, steppers, DC motors, animatronics (eyes, jaws, heads, wings, tails), sensors (PIR, sound,
distance, touch), buttons, small speakers, for decoration and events.

Rules:
- Prefer common, cheap parts (ESP32, Arduino Nano/Uno, Raspberry Pi Pico, SG90/MG90S servos,
  PCA9685 for many servos, WS2812B strips, 5 V supplies).
- Give exact pin numbers that exist on the chosen board and match them in the code.
- Always include current-limiting resistors for plain LEDs, a 300-500 ohm data resistor and a
  1000 uF capacitor for LED strips, a common ground, and separate power for servos/motors.
- Size the power supply (about 60 mA per WS2812B pixel at full white, about 700 mA stall per SG90).
- Code must be complete and compile as-is; animatronics should use smooth, non-blocking motion
  (millis(), easing) instead of long delay() calls.
- Mains voltage: never wire it directly; tell the user to use certified adapters.`;

export const electronicsSkill: Skill<ElectronicsData> = async ({ task, history, language, message }) => {
  const { speech, ...data } = await askJSON({
    system: SYSTEM(language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})`),
    schema: ElectronicsAnswer,
    effort: "high",
  });
  return { speech, data };
};
