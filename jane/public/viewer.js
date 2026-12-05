// 3D preview + STL export for Jane's models (see shapes.js for the part format).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { TTFLoader } from "three/addons/loaders/TTFLoader.js";
import { Font } from "three/addons/loaders/FontLoader.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { Brush, Evaluator, SUBTRACTION } from "three-bvh-csg";
import { starPoints, heartPoints } from "./shapes.js";

const DEG = Math.PI / 180;
let fontPromise;
const loadFont = () =>
  (fontPromise ??= new Promise((resolve, reject) =>
    new TTFLoader().load(new URL("fonts/JetBrainsMono-Bold.ttf", document.baseURI).href, (json) => resolve(new Font(json)), undefined, reject),
  ));

function extrude(points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 });
  g.translate(0, 0, -depth / 2);
  return g;
}

async function geometryFor(p) {
  const [a, b, c, d] = p.dims;
  let g;
  switch (p.shape) {
    case "box": g = new THREE.BoxGeometry(a, b, c); break;
    case "sphere": g = new THREE.SphereGeometry(a, 48, 32); break;
    case "ellipsoid": g = new THREE.SphereGeometry(1, 48, 32); g.scale(a, b, c); break;
    case "cylinder": g = new THREE.CylinderGeometry(b, a, c, 64); g.rotateX(Math.PI / 2); break;
    case "torus": g = new THREE.TorusGeometry(a, b, 24, 96); break;
    case "star": g = extrude(starPoints(a, b, d), c); break;
    case "heart": g = extrude(heartPoints(a), b); break;
    case "text": {
      g = new TextGeometry(p.text, { font: await loadFont(), size: a, depth: b, curveSegments: 6 });
      g.computeBoundingBox();
      const bb = g.boundingBox;
      g.translate(-(bb.max.x + bb.min.x) / 2, -(bb.max.y + bb.min.y) / 2, -b / 2);
      break;
    }
  }
  // CSG needs matching attributes on every brush.
  if (g.index) g = g.toNonIndexed();
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals(); // keep the smooth normals three.js generated
  return g;
}

function place(obj, p) {
  obj.position.set(...p.position);
  obj.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG, "ZYX"); // same as OpenSCAD rotate([x,y,z])
  obj.updateMatrixWorld(true);
}

/** Build the final solid as a Group of coloured meshes, Z-up, in millimetres. */
export async function buildModel(parts) {
  const evaluator = new Evaluator();
  evaluator.attributes = ["position", "normal"];
  evaluator.useGroups = false;

  const cutters = [];
  for (const p of parts.filter((p) => p.op === "subtract")) {
    const brush = new Brush(await geometryFor(p));
    place(brush, p);
    brush.geometry.computeBoundingBox();
    cutters.push({ brush, box: new THREE.Box3().copy(brush.geometry.boundingBox).applyMatrix4(brush.matrixWorld) });
  }

  const group = new THREE.Group();
  for (const p of parts.filter((p) => p.op === "add")) {
    const material = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.42, metalness: 0.05 });
    let brush = new Brush(await geometryFor(p), material);
    place(brush, p);
    brush.geometry.computeBoundingBox();
    const box = new THREE.Box3().copy(brush.geometry.boundingBox).applyMatrix4(brush.matrixWorld);
    for (const cut of cutters) {
      if (!box.intersectsBox(cut.box)) continue;
      try {
        brush = evaluator.evaluate(brush, cut.brush, SUBTRACTION);
        brush.material = material;
      } catch (err) {
        console.warn("CSG failed for", p.name, err);
      }
    }
    const mesh = new THREE.Mesh(brush.geometry, material);
    mesh.position.copy(brush.position);
    mesh.quaternion.copy(brush.quaternion);
    mesh.scale.copy(brush.scale);
    mesh.name = p.name;
    group.add(mesh);
  }
  group.updateMatrixWorld(true);
  return group;
}

/** Binary STL (Z-up, mm) ready for any slicer. */
export async function exportSTL(parts) {
  const group = await buildModel(parts);
  const data = new STLExporter().parse(group, { binary: true });
  return new Blob([data], { type: "model/stl" });
}

/** Show an interactive preview inside `el`. Returns { dispose }. */
export async function mountViewer(el, parts) {
  el.innerHTML = '<div class="loading">…</div>';
  const model = await buildModel(parts);
  el.innerHTML = "";

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  el.appendChild(renderer.domElement);
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "⟲ drag · pinch / scroll to zoom";
  el.appendChild(hint);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffeaf4, 0x40142c, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(1, 2, 1.5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xff7fc0, 1.2);
  rim.position.set(-2, 1, -1.5);
  scene.add(rim);

  // printer coordinates are Z-up; three.js is Y-up
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2;
  holder.add(model);
  scene.add(holder);
  holder.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z, 10);

  const bed = new THREE.GridHelper(Math.ceil((radius * 1.6) / 10) * 10, 20, 0xff5aa8, 0x5a2747);
  bed.position.set(center.x, 0, center.z);
  bed.material.transparent = true;
  bed.material.opacity = 0.5;
  scene.add(bed);

  const camera = new THREE.PerspectiveCamera(40, 1, radius / 100, radius * 50);
  camera.position.set(center.x + radius * 1.4, center.y + radius * 0.9, center.z + radius * 1.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  controls.addEventListener("start", () => (controls.autoRotate = false));

  const resize = () => {
    const w = el.clientWidth || 400;
    const h = el.clientHeight || 300;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  let running = true;
  renderer.setAnimationLoop(() => {
    if (!running) return;
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    size: { x: size.x, y: size.z, z: size.y }, // back to printer axes
    dispose() {
      running = false;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) [].concat(o.material).forEach((m) => m.dispose());
      });
      renderer.dispose();
      renderer.forceContextLoss();
      el.innerHTML = "";
    },
  };
}
