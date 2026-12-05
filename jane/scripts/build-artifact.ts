// Builds dist-artifact/: the files published as Jane's claude.ai link (phone + PC).
// In that version Jane's brain runs in the page (public/jev-browser.js) through the viewer's Claude.
// Usage: npm run build:artifact
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist-artifact");
const nm = (p: string) => path.join(root, "node_modules", p);

const PUBLIC = ["index.html", "style.css", "app.js", "jev-browser.js", "prompts.js", "shapes.js", "viewer.js",
  "icon.svg", "icon-192.png", "icon-512.png", "manifest.webmanifest", "fonts/JetBrainsMono-Bold.ttf"];
const VENDOR: Record<string, string> = {
  "vendor/three/build/three.module.js": nm("three/build/three.module.js"),
  "vendor/three/build/three.core.js": nm("three/build/three.core.js"),
  "vendor/three-mesh-bvh/index.module.js": nm("three-mesh-bvh/build/index.module.js"),
  "vendor/three-bvh-csg/index.module.js": nm("three-bvh-csg/build/index.module.js"),
  "vendor/opentype/opentype.module.js": nm("opentype.js/dist/opentype.module.js"),
  "vendor/fflate/esm/browser.js": nm("fflate/esm/browser.js"),
};
for (const f of ["controls/OrbitControls.js", "exporters/STLExporter.js", "loaders/TTFLoader.js", "loaders/FontLoader.js", "geometries/TextGeometry.js"]) {
  VENDOR[`vendor/three/examples/jsm/${f}`] = nm(`three/examples/jsm/${f}`);
}

fs.rmSync(out, { recursive: true, force: true });
const copy = (from: string, to: string) => {
  fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true });
  fs.copyFileSync(from, path.join(out, to));
};
for (const f of PUBLIC) copy(path.join(root, "public", f), f);
for (const [to, from] of Object.entries(VENDOR)) copy(from, to);

const files = [...PUBLIC, ...Object.keys(VENDOR)];
fs.writeFileSync(path.join(out, "files.json"), JSON.stringify(files, null, 2));
console.log(`dist-artifact/: ${files.length} files`);
