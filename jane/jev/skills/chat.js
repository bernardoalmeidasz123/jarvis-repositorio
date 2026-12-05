import { askJSON, obj, toMessages } from "../claude.js";
import { persona } from "./persona.js";

const SCHEMA = obj({
  speech: { type: "string" },
  answer_markdown: { type: "string", description: "Full answer in Markdown. Can be longer than speech." },
});

export async function chatSkill({ task, history, language, message }) {
  const out = await askJSON({
    system: `${persona(language)}

Skill: general conversation, ideas and answers. Be genuinely helpful and creative.
When the user asks for ideas, give several concrete, original ones. If an idea could become a
3D-printed piece or an LED/animatronic project, mention that Jane can design it next.`,
    messages: toMessages(history, task === message ? message : `${message}\n\n(Jev's note: ${task})`),
    schema: SCHEMA,
  });
  return { speech: out.speech, data: { markdown: out.answer_markdown } };
}
