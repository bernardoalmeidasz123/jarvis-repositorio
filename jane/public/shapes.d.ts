// Types for shapes.js (plain JS so the browser can load it too).
export type Shape = "box" | "sphere" | "ellipsoid" | "cylinder" | "torus" | "star" | "heart" | "text";
export type Vec3 = [number, number, number];

export interface Part {
  name: string;
  shape: Shape;
  op: "add" | "subtract";
  dims: number[];
  position: Vec3;
  rotation: Vec3;
  color: string;
  text: string;
}

export declare const SHAPES: readonly Shape[];
/** Clamps every number and drops unknown shapes, keeping the rest of the object as-is. */
export declare function sanitizeModel<M extends { parts?: unknown }>(model: M): Omit<M, "parts"> & { parts: Part[] };
export declare function toOpenSCAD(model: { name?: string; parts: Part[] }): string;
export declare function starPoints(outer: number, inner: number, points: number): Array<[number, number]>;
export declare function heartPoints(width: number, steps?: number): Array<[number, number]>;
