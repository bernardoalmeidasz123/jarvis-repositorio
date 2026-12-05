// Types for prompts.js (plain JS so the browser can load it too).
import type { Route } from "../jev/types.ts";
export declare const ROUTES: readonly Route[];
export declare const LANG_NAMES: Record<"pt-BR" | "en-US" | "es-ES", string>;
export declare const SKILL_WHEN: Record<Route, string>;
export declare const ROUTER_SYSTEM: string;
export declare function persona(language: string): string;
export declare const SKILL_RULES: Record<Route, string>;
export declare function skillSystem(route: Route, language: string): string;
export declare function incomingEmail(email: string): string;
