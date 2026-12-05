// The shared types of Jev, Jane's brain. Everything that enters or leaves Jev is described here.
import { z } from "zod";

export const LANGS = ["pt-BR", "en-US", "es-ES"] as const;
export type Lang = (typeof LANGS)[number];

export const ROUTES = ["email", "model3d", "electronics", "chat"] as const;
export type Route = (typeof ROUTES)[number];

/** What the browser sends to POST /api/jane — validated before Jev sees it. */
export const JaneRequestSchema = z.object({
  message: z.string().max(8000).default(""),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20000) }))
    .max(40)
    .default([]),
  lang: z.enum(LANGS).optional(),
  route: z.enum(ROUTES).optional(),
  email: z.string().max(20000).optional(),
});
export type JaneRequest = z.infer<typeof JaneRequestSchema>;
export type HistoryItem = JaneRequest["history"][number];

/** What every skill receives from Jev. */
export interface SkillContext {
  /** The user's own words. */
  message: string;
  /** Jev's rewrite of the task for this skill (same as message when the UI forced the route). */
  task: string;
  history: HistoryItem[];
  /** Human name of the answer language, e.g. "Brazilian Portuguese". */
  language: string;
  /** A pasted email, or "" when there is none. */
  email: string;
}

/** What every skill returns: a sentence to speak, plus data for the UI card. */
export interface SkillResult<D> {
  speech: string;
  data: D;
}

export type Skill<D> = (ctx: SkillContext) => Promise<SkillResult<D>>;
