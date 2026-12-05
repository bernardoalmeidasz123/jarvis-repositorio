// Shared Claude helper used by Jev (the router) and by every Jane skill.
// One place for the model, refusal fallback and structured-output handling.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.JANE_MODEL || "claude-opus-5-5";

let client;
function getClient() {
  // Credentials come from ANTHROPIC_API_KEY or an `ant auth login` profile.
  client ??= new Anthropic();
  return client;
}

export class JaneError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
}

/**
 * Ask Claude for a JSON object that matches `schema`.
 * @param {object} opts
 * @param {string} opts.system   system prompt
 * @param {Array}  opts.messages Anthropic MessageParam[]
 * @param {object} opts.schema   JSON schema for the reply
 * @param {"low"|"medium"|"high"} [opts.effort]
 */
export async function askJSON({ system, messages, schema, effort = "medium" }) {
  let message;
  try {
    const stream = getClient().beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if the main model declines, the API retries on a fallback model
      system,
      messages,
      output_config: { effort, format: { type: "json_schema", schema } },
    });
    message = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      throw new JaneError("Claude credentials missing or invalid. Set ANTHROPIC_API_KEY (or run `ant auth login`).", 401);
    } else if (err instanceof Anthropic.RateLimitError) {
      throw new JaneError("Rate limited by the Claude API. Try again in a moment.", 429);
    } else if (err instanceof Anthropic.APIError) {
      throw new JaneError(`Claude API error ${err.status ?? ""}: ${err.message}`, 502);
    } else if (err instanceof Error && /credentials|api key|apiKey/i.test(err.message)) {
      throw new JaneError("No Claude credentials found. Set ANTHROPIC_API_KEY (or run `ant auth login`).", 401);
    }
    throw err;
  }

  if (message.stop_reason === "refusal") {
    throw new JaneError("Sorry, I can't help with that one.", 422);
  }
  if (message.stop_reason === "max_tokens") {
    throw new JaneError("The answer got too long. Try asking for something smaller.", 502);
  }
  const text = message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new JaneError("Got an unreadable answer from Claude. Please try again.", 502);
  }
}

/** Turn the browser's short history ([{role, text}]) into MessageParam[]. */
export function toMessages(history, userText) {
  const msgs = [];
  for (const h of (Array.isArray(history) ? history : []).slice(-12)) {
    if (!h || typeof h.text !== "string" || !h.text.trim()) continue;
    const role = h.role === "assistant" ? "assistant" : "user";
    // The API wants alternating turns starting with user; merge repeats.
    if (msgs.length && msgs.at(-1).role === role) {
      msgs.at(-1).content += "\n" + h.text.slice(0, 12000);
    } else if (msgs.length || role === "user") {
      msgs.push({ role, content: h.text.slice(0, 12000) });
    }
  }
  if (msgs.length && msgs.at(-1).role === "user") {
    msgs.at(-1).content += "\n" + userText;
  } else {
    msgs.push({ role: "user", content: userText });
  }
  return msgs;
}

/** Small helper so every schema is strict about extra keys. */
export const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
