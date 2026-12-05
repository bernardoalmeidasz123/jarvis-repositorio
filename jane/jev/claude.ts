// The single doorway from Jev to Claude.
// askJSON() takes a Zod schema and returns a value of exactly that type, already validated.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { HistoryItem } from "./types.ts";

export const MODEL = process.env.JANE_MODEL || "claude-opus-5-5";

export type Effort = "low" | "medium" | "high";

export class JaneError extends Error {
  readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

let client: Anthropic | undefined;
const getClient = () => (client ??= new Anthropic()); // ANTHROPIC_API_KEY or an `ant auth login` profile

export async function askJSON<S extends z.ZodType>(opts: {
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  schema: S;
  effort?: Effort;
}): Promise<z.infer<S>> {
  // The Zod helper converts the schema for the API and knows how to validate the reply.
  // We send only the plain JSON schema and validate ourselves, *after* checking stop_reason,
  // so a refusal or a cut-off answer gets a clear message instead of a parse error.
  const format = betaZodOutputFormat(opts.schema);
  let message;
  try {
    const stream = getClient().beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if the main model declines, the API retries on a fallback model
      system: opts.system,
      messages: opts.messages,
      output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: format.schema } },
    });
    message = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      throw new JaneError("Claude credentials missing or invalid. Set ANTHROPIC_API_KEY (or run `ant auth login`).", 401);
    } else if (err instanceof Anthropic.RateLimitError) {
      throw new JaneError("Rate limited by the Claude API. Try again in a moment.", 429);
    } else if (err instanceof Anthropic.APIError) {
      throw new JaneError(`Claude API error ${err.status ?? ""}: ${err.message}`, 502);
    } else if (err instanceof Anthropic.AnthropicError && /credentials|api ?key/i.test(err.message)) {
      throw new JaneError("No Claude credentials found. Set ANTHROPIC_API_KEY (or run `ant auth login`).", 401);
    }
    throw err;
  }

  if (message.stop_reason === "refusal") throw new JaneError("Sorry, I can't help with that one.", 422);
  if (message.stop_reason === "max_tokens") throw new JaneError("The answer got too long. Try asking for something smaller.", 502);
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return format.parse(text); // JSON.parse + Zod validation: the value now has the schema's type
  } catch {
    throw new JaneError("Got an answer from Claude that didn't match what Jane expected. Please try again.", 502);
  }
}

/** Turn the browser's short history into alternating Claude messages that end with the user. */
export function toMessages(history: HistoryItem[], userText: string): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const h of history.slice(-12)) {
    if (!h.text.trim()) continue;
    const last = msgs.at(-1);
    if (last && last.role === h.role) last.content += "\n" + h.text.slice(0, 12000);
    else if (last || h.role === "user") msgs.push({ role: h.role, content: h.text.slice(0, 12000) });
  }
  const last = msgs.at(-1);
  if (last && last.role === "user") last.content += "\n" + userText;
  else msgs.push({ role: "user", content: userText });
  return msgs;
}
