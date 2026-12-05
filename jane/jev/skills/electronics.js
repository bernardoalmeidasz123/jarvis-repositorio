import { askJSON, obj, toMessages } from "../claude.js";
import { persona } from "./persona.js";

const str = { type: "string" };

const SCHEMA = obj({
  speech: str,
  project: str,
  summary: { type: "string", description: "What it does, 1-3 sentences." },
  board: { type: "string", description: "Main controller, e.g. ESP32 DevKit, Arduino Nano, Raspberry Pi Pico." },
  difficulty: { type: "string", enum: ["beginner", "intermediate", "advanced"] },
  parts: { type: "array", items: obj({ name: str, qty: { type: "number" }, note: str }) },
  wiring: { type: "array", items: obj({ from: str, to: str, note: str }), description: "Every connection, pin by pin." },
  power: { type: "string", description: "Power supply sizing: voltage, current budget, and why." },
  code_language: { type: "string", enum: ["arduino", "micropython", "python", "none"] },
  code_filename: str,
  libraries: { type: "array", items: str },
  code: { type: "string", description: "Complete, commented, ready to upload. Empty if code_language is none." },
  steps: { type: "array", items: str, description: "Build and test steps in order." },
  safety: { type: "array", items: str },
  printable_parts: { type: "string", description: "Idea for a 3D-printed enclosure or mechanism Jane could design next, or empty." },
});

const SYSTEM = (language) => `${persona(language)}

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

export async function electronicsSkill({ task, history, language, message }) {
  const out = await askJSON({
    system: SYSTEM(language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})`),
    schema: SCHEMA,
    effort: "high",
  });
  const { speech, ...data } = out;
  return { speech, data };
}
