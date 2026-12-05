import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { skillSystem } from "../../public/prompts.js";
import { sanitizeModel, toOpenSCAD, type Part } from "../../public/shapes.js";

const Vec3 = z.array(z.number()).describe("[x, y, z]");

const PartSchema = z.object({
  name: z.string(),
  shape: z.enum(["box", "sphere", "ellipsoid", "cylinder", "torus", "star", "heart", "text"]),
  op: z.enum(["add", "subtract"]),
  dims: z.array(z.number()).describe("Dimensions in mm, meaning depends on shape."),
  position: Vec3,
  rotation: Vec3.describe("Rotation in degrees around X, then Y, then Z."),
  color: z.string().describe("Hex colour like #ff6fb5, for the preview / multicolour printing."),
  text: z.string().describe("Only for shape=text; empty string otherwise."),
});

const PrintSettings = z.object({
  material: z.string(),
  layer_height_mm: z.number(),
  infill_percent: z.number(),
  supports: z.boolean(),
  estimated_hours: z.number(),
  tips: z.array(z.string()),
});

const ModelAnswer = z.object({
  speech: z.string(),
  name: z.string(),
  description: z.string().describe("What the piece is and how it can be used, 1-3 sentences."),
  parts: z.array(PartSchema),
  print: PrintSettings,
});

export interface Model3dData {
  name: string;
  description: string;
  parts: Part[];
  print: z.infer<typeof PrintSettings>;
  openscad: string;
}


export const model3dSkill: Skill<Model3dData | null> = async ({ task, history, language, message }) => {
  const out = await askJSON({
    system: skillSystem("model3d", language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})`),
    schema: ModelAnswer,
    effort: "high",
  });
  // The schema guarantees the shape of the answer; sanitizeModel guarantees sane numbers.
  const model = sanitizeModel(out);
  if (!model.parts.some((p) => p.op === "add")) {
    return { speech: out.speech || "I couldn't shape that one, can you describe it differently?", data: null };
  }
  return {
    speech: out.speech,
    data: {
      name: model.name,
      description: model.description,
      parts: model.parts,
      print: model.print,
      openscad: toOpenSCAD(model),
    },
  };
};
