import { askJSON, obj, toMessages } from "../claude.js";
import { persona } from "./persona.js";
import { SHAPES, sanitizeModel, toOpenSCAD } from "../../public/shapes.js";

const num = { type: "number" };
const vec3 = { type: "array", items: num, description: "[x, y, z]" };

const SCHEMA = obj({
  speech: { type: "string" },
  name: { type: "string" },
  description: { type: "string", description: "What the piece is and how it can be used, 1-3 sentences." },
  parts: {
    type: "array",
    items: obj({
      name: { type: "string" },
      shape: { type: "string", enum: SHAPES },
      op: { type: "string", enum: ["add", "subtract"] },
      dims: { type: "array", items: num, description: "Dimensions in mm, meaning depends on shape." },
      position: vec3,
      rotation: { ...vec3, description: "Rotation in degrees around X, then Y, then Z." },
      color: { type: "string", description: "Hex colour like #ff6fb5, for the preview / multicolour printing." },
      text: { type: "string", description: "Only for shape=text; empty string otherwise." },
    }),
  },
  print: obj({
    material: { type: "string" },
    layer_height_mm: num,
    infill_percent: num,
    supports: { type: "boolean" },
    estimated_hours: num,
    tips: { type: "array", items: { type: "string" } },
  }),
});

const SYSTEM = (language) => `${persona(language)}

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

export async function model3dSkill({ task, history, language, message }) {
  const out = await askJSON({
    system: SYSTEM(language),
    messages: toMessages(history, `${message}\n\n(Jev's task: ${task})`),
    schema: SCHEMA,
    effort: "high",
  });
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
}
