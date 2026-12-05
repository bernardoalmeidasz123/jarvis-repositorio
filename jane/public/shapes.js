// Shared by the server (OpenSCAD export) and the browser (3D viewer / STL export).
// Coordinates: millimetres, Z is up (printer bed at z = 0), every part is centred on `position`.
//
// shape      dims                                   notes
// box        [x, y, z]
// sphere     [r]
// ellipsoid  [rx, ry, rz]
// cylinder   [r_bottom, r_top, height]              axis = Z; r_top = 0 makes a cone
// torus      [ring_radius, tube_radius]             ring lies flat in the XY plane
// star       [outer_r, inner_r, thickness, points]  flat star extruded along Z
// heart      [width, thickness]                     flat heart extruded along Z
// text       [letter_height, thickness]             uses part.text, extruded along Z

export const SHAPES = ["box", "sphere", "ellipsoid", "cylinder", "torus", "star", "heart", "text"];

const DIM_COUNT = { box: 3, sphere: 1, ellipsoid: 3, cylinder: 3, torus: 2, star: 4, heart: 2, text: 2 };
const DEFAULT_DIMS = { box: [10, 10, 10], sphere: [5], ellipsoid: [5, 5, 5], cylinder: [5, 5, 10], torus: [10, 2], star: [10, 5, 3, 5], heart: [20, 3], text: [10, 2] };

const num = (v, def, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/** Clean up a model that came from the AI so it can never break the viewer or the exporter. */
export function sanitizeModel(model) {
  const parts = (Array.isArray(model?.parts) ? model.parts : []).slice(0, 200).flatMap((p) => {
    if (!SHAPES.includes(p?.shape)) return [];
    const n = DIM_COUNT[p.shape];
    const dims = Array.from({ length: n }, (_, i) => {
      const d = DEFAULT_DIMS[p.shape][i];
      if (p.shape === "cylinder" && i === 1) return num(p.dims?.[i], d, 0, 1000); // cone tip may be 0
      if (p.shape === "star" && i === 3) return Math.round(num(p.dims?.[i], d, 3, 24));
      return num(p.dims?.[i], d, 0.1, 1000);
    });
    const vec = (a) => [0, 1, 2].map((i) => num(a?.[i], 0, -2000, 2000));
    const color = /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : "#ff6fb5";
    const text = p.shape === "text" ? String(p.text || "Jane").slice(0, 60) : "";
    if (p.shape === "text" && !text.trim()) return [];
    return [{
      name: String(p.name || p.shape).slice(0, 60),
      shape: p.shape,
      op: p.op === "subtract" ? "subtract" : "add",
      dims,
      position: vec(p.position),
      rotation: vec(p.rotation),
      color,
      text,
    }];
  });
  return { ...model, parts };
}

/** Points of a star outline, counter-clockwise, centred on 0,0. */
export function starPoints(outer, inner, points) {
  const out = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = Math.PI / 2 + (i * Math.PI) / points;
    out.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return out;
}

/** Points of a heart outline, `width` wide, centred on 0,0. */
export function heartPoints(width, steps = 72) {
  const raw = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    raw.push([16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]);
  }
  const s = width / 34; // the curve is about 34 units wide
  // centre vertically (curve spans roughly y = -17 .. 12)
  return raw.map(([x, y]) => [x * s, (y + 2.5) * s]).reverse();
}

const f = (n) => Number(n.toFixed(3));
const v3 = (a) => `[${a.map(f).join(", ")}]`;
const poly = (pts) => `polygon([${pts.map(([x, y]) => `[${f(x)}, ${f(y)}]`).join(", ")}])`;

function scadPart(p) {
  const [a, b, c, d] = p.dims;
  let body;
  switch (p.shape) {
    case "box": body = `cube(${v3([a, b, c])}, center = true);`; break;
    case "sphere": body = `sphere(r = ${f(a)});`; break;
    case "ellipsoid": body = `scale(${v3([a, b, c])}) sphere(r = 1);`; break;
    case "cylinder": body = `cylinder(r1 = ${f(a)}, r2 = ${f(b)}, h = ${f(c)}, center = true);`; break;
    case "torus": body = `rotate_extrude() translate([${f(a)}, 0]) circle(r = ${f(b)});`; break;
    case "star": body = `translate([0, 0, ${f(-c / 2)}]) linear_extrude(${f(c)}) ${poly(starPoints(a, b, d))};`; break;
    case "heart": body = `translate([0, 0, ${f(-b / 2)}]) linear_extrude(${f(b)}) ${poly(heartPoints(a))};`; break;
    case "text": body = `translate([0, 0, ${f(-b / 2)}]) linear_extrude(${f(b)}) text(${JSON.stringify(p.text)}, size = ${f(a)}, halign = "center", valign = "center", font = "Liberation Sans:style=Bold");`; break;
  }
  return `  // ${p.name.replace(/\n/g, " ")}\n  color("${p.color}") translate(${v3(p.position)}) rotate(${v3(p.rotation)}) ${body}`;
}

/** OpenSCAD source for the model: union of "add" parts minus the "subtract" parts. */
export function toOpenSCAD(model) {
  const adds = model.parts.filter((p) => p.op === "add").map(scadPart).join("\n");
  const subs = model.parts.filter((p) => p.op === "subtract").map(scadPart).join("\n");
  const header = `// ${model.name || "Jane model"} — designed by Jane (routed by Jev)\n// Units: mm. Open in OpenSCAD, press F6 to render, then File > Export > STL.\n$fn = 96;\n\n`;
  return subs
    ? `${header}difference() {\n union() {\n${adds}\n }\n${subs}\n}\n`
    : `${header}union() {\n${adds}\n}\n`;
}
