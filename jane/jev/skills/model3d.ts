import { z } from "zod";
import { askJSON, toMessages } from "../claude.ts";
import type { Skill } from "../types.ts";
import { persona } from "./persona.ts";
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

const SYSTEM = (language: string) => `${persona(language)}

Skill: 3D design for FDM 3D printing (decorations, event pieces, party favours, cake toppers,
centrepieces, signs, holders, figurines, gadgets...). You build the object from primitives.

Coordinate system: millimetres, Z is up, the print bed is the plane z = 0, every part is CENTRED
on its position. The final solid = union of all "add" parts minus all "subtract" parts.

Shapes and dims:
- box        [x, y, z]
- sphere     [r]
- ellipsoid  [rx, ry, rz]
- cylinder   [r_bottom, r_top, height]  (axis along Z; r_top = 0 gives a cone)
- torus      [ring_radius, tube_radius] (ring lies flat in XY)
- star       [outer_r, inner_r, thickness, points] (flat, extruded along Z)
- heart      [width, thickness]          (flat, extruded along Z, point at -Y)
- text       [letter_height, thickness]  (flat text in "text", centred, reads along +X)
To stand a flat shape (star, heart, text) upright, rotate it [90, 0, 0] so it faces -Y.

Design rules:
- Make it look good and recognisable: use enough parts (typically 8-60) for character and detail.
- Printable: a flat, stable base touching z = 0; nothing floating; overlap touching parts by
  about 1 mm so they fuse; walls at least 1.6 mm; avoid overhangs steeper than 45 degrees when
  you can, otherwise set supports = true.
- Default size fits a 200 x 200 x 200 mm bed unless the user gives sizes. Respect user sizes exactly.
- Use subtract parts for holes, slots, hollow interiors, LED channels or a cable path when useful.
- Choose pleasant colours (pink accents are Jane's signature) but follow the user's colours.`;

export const model3dSkill: Skill<Model3dData | null> = async ({ task, history, language, message }) => {
  const out = await askJSON({
    system: SYSTEM(language),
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
