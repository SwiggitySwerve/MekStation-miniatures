// A body's files: one binary STL that holds every part, one after the other, and parts.json,
// which names the parts in that order with their triangle counts.

import { sha256 } from './hash.mjs';
import { areaVector, triangulate } from './triangulation.mjs';

/** MekStation keeps coordinates rounded to 1e-5, as 32-bit floats. With the same rounding here,
 * its own STL writer gives back these exact bytes. */
const stored = (v) => Math.fround(Math.round(v * 1e5) / 1e5);
/** The same with one zero only: -0 and 0 are the same place. */
const place = (v) => stored(v) + 0;

/** Keep the complete face loops for assemblers that triangulate concave plates.
 * Existing scripts and unadapted bodies use the same triangle fans as before. */
export function objScene(text) {
  const vertices = [];
  const parts = [];
  const polygons = [];
  const corner = (word) => {
    const index = parseInt(word, 10) - 1;
    if (!vertices[index]) throw new Error(`the OBJ has no vertex ${word}`);
    return index;
  };
  for (const line of text.split('\n')) {
    const [kind, ...words] = line.trim().split(/\s+/);
    if (kind === 'v') {
      const vertex = words.slice(0, 3).map(Number);
      if (vertex.length !== 3 || !vertex.every(Number.isFinite)) throw new Error(`bad OBJ vertex: ${line}`);
      vertices.push(vertex);
    } else if (kind === 'o') {
      const name = words[0].replaceAll('_', '-');
      parts.push([name, []]);
      polygons.push([name, []]);
    } else if (kind === 'f') {
      if (!parts.length) throw new Error('the OBJ has a face before its first part');
      const face = words.map(corner);
      polygons.at(-1)[1].push(face);
      for (let i = 2; i < face.length; i++) parts.at(-1)[1].push([face[0], face[i - 1], face[i]]);
    }
  }
  return { vertices, parts, polygons };
}

/** Named triangle sets in the order in which the objects appear in the file. */
export function objParts(text, triangulation) {
  const { vertices, parts, polygons } = objScene(text);
  if (triangulation === 'quality') {
    return polygons.map(([name, loops]) => [
      name, loops.flatMap((loop) => triangulate(loop.map((i) => vertices[i]), name)),
    ]);
  }
  return parts.map(([name, faces]) => [name, faces.map((face) => face.map((i) => vertices[i]))]);
}

/** Coalesce tiny bevel slivers before scaling. The first matching corner wins.
 * Parts move independently, so even coincident points in different parts stay separate. */
export function weldPart(mesh, distance) {
  const kept = [];
  const corners = new Map();
  function weld(p) {
    if (corners.has(p)) return corners.get(p);
    const found = kept.find((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < distance);
    if (!found) kept.push(p);
    corners.set(p, found ?? p);
    return found ?? p;
  }
  const faces = mesh.map((face) => face.map(weld)).filter(([a, b, c]) => a !== b && b !== c && a !== c);
  // A bevel can fold flat against an edge. Two opposite faces then hang
  // on that edge, with no neighbors on either of the other two edges.
  const incident = new Map();
  for (const face of faces) {
    for (const point of face) {
      if (!incident.has(point)) incident.set(point, []);
      incident.get(point).push(face);
    }
  }
  const around = (a, b) => incident.get(a).filter((face) => face.includes(b));
  const folded = new Set();
  for (const face of faces) {
    for (let i = 0; i < 3; i++) {
      const a = face[i], b = face[(i + 1) % 3], tip = face[(i + 2) % 3];
      const edge = around(a, b);
      if (edge.length !== 4) continue;
      const pair = around(a, tip);
      if (pair.length !== 2 || around(b, tip).length !== 2) continue;
      const other = pair.find((f) => f !== face);
      const j = other.indexOf(tip);
      if (other[(j + 1) % 3] !== b || other[(j + 2) % 3] !== a) continue;
      folded.add(face);
      folded.add(other);
    }
  }
  return faces.filter((face) => !folded.has(face));
}

function normal(face) {
  const n = areaVector(face);
  const scale = 1 / (Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1);
  return n.map((v) => stored(v * scale));
}

/** Join the parts into one STL. The body is scaled evenly to stand 100 high, the height that
 * MekStation's tools expect. Its lowest point must already be at z 0. */
export function joinParts(parts) {
  const names = parts.map(([name]) => name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice) throw new Error(`two parts are named ${twice}`);
  const heights = parts.flatMap(([, mesh]) => mesh.flat().map((p) => p[2]));
  const [low, high] = heights.reduce(([lo, hi], z) => [Math.min(lo, z), Math.max(hi, z)], [Infinity, -Infinity]);
  if (!(Math.abs(low) < 0.001 && high > 0)) throw new Error(`the body must stand on z 0, not reach from ${low} to ${high}`);
  const list = [];
  const faces = [];
  for (const [name, mesh] of parts) {
    const kept = mesh
      .map((t) => t.map((p) => p.map((v) => place((v * 100) / high))))
      // Rounding can join two corners. Such a triangle has no area, and readers drop it.
      .filter((t) => new Set(t.map(String)).size === 3);
    if (!kept.length) throw new Error(`${name} has no triangles`);
    faces.push(...kept);
    list.push([name, kept.length]);
  }
  const stl = Buffer.alloc(84 + 50 * faces.length);
  stl.writeUInt32LE(faces.length, 80);
  faces.forEach((t, i) => {
    [normal(t), ...t].flat().forEach((v, k) => stl.writeFloatLE(v, 84 + 50 * i + 4 * k));
  });
  return { stl, parts: list };
}

/** parts.json with one part per line. */
export function serializeParts({ parts, ...rest }) {
  const head = JSON.stringify(rest, null, 2).slice(0, -2);
  const lines = parts.map((part) => `    ${JSON.stringify(part).replace(',', ', ')}`);
  return `${head},\n  "parts": [\n${lines.join(',\n')}\n  ]\n}\n`;
}

/** Why `stl` is not the file that `list` (a parsed parts.json) describes, or null. */
export function bodyProblem(stl, list) {
  if (sha256(stl) !== list.sha256) return `${list.original} does not have the SHA-256 in parts.json`;
  const listed = list.parts.reduce((sum, [, count]) => sum + count, 0);
  const held = (stl.length - 84) / 50;
  if (listed !== held) return `parts.json counts ${listed} triangles, ${list.original} holds ${held}`;
  return null;
}
