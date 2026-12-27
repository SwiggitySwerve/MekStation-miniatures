/** Twice the oriented area of a triangle. */
export function areaVector([a, b, c]) {
  const [ux, uy, uz] = b.map((v, i) => v - a[i]);
  const [vx, vy, vz] = c.map((v, i) => v - a[i]);
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const epsilon = 1e-10;

/** Clip one convex ear at a time. Prefer the largest area relative to squared
 * edge lengths, keeping the first ear on a tie for reproducible winding and order. */
export function triangulate(loop, name) {
  if (loop.length === 3) return [loop];
  const normal = [0, 0, 0];
  for (let i = 2; i < loop.length; i++) {
    const area = areaVector([loop[0], loop[i - 1], loop[i]]);
    area.forEach((v, j) => normal[j] += v);
  }
  const length = Math.hypot(...normal);
  if (!(length > epsilon)) throw new Error(`${name}: degenerate polygon`);
  const signed = (a, b, c) => dot(areaVector([a, b, c]), normal) / length;
  const ring = loop.slice();
  const triangles = [];
  while (ring.length > 3) {
    let best, quality = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring.at(i - 1), b = ring[i], c = ring[(i + 1) % ring.length];
      const area = signed(a, b, c);
      if (area < epsilon) continue;
      const score = area / (distance(a, b) ** 2 + distance(b, c) ** 2 + distance(c, a) ** 2);
      if (score <= quality) continue;
      // Cutting across another corner would fill a notch or leave a T-junction.
      if (ring.some((p) => p !== a && p !== b && p !== c &&
          signed(a, b, p) >= -epsilon && signed(b, c, p) >= -epsilon && signed(c, a, p) >= -epsilon)) continue;
      best = { i, face: [a, b, c] };
      quality = score;
    }
    if (!best) throw new Error(`${name}: cannot triangulate polygon`);
    triangles.push(best.face);
    ring.splice(best.i, 1);
  }
  return [...triangles, ring];
}

const lengths = (face) => face.map((a, i) => distance(a, face[(i + 1) % 3]));
const altitude = (face) => Math.hypot(...areaVector(face)) / Math.max(...lengths(face));

/** A welded bevel can leave three nearly collinear points. Flip the long
 * diagonal only on an almost planar pair, without moving any boundary vertex.
 * Distances are in source units, before the body is scaled to 100. */
export function improveDiagonals(faces) {
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    for (const [i, face] of faces.entries()) {
      const height = altitude(face);
      if (height >= 0.018) continue;
      const edges = lengths(face);
      const k = edges.indexOf(Math.max(...edges));
      const a = face[k], b = face[(k + 1) % 3], c = face[(k + 2) % 3];
      const j = faces.findIndex((other, m) =>
        m !== i && other.includes(b) && other[(other.indexOf(b) + 1) % 3] === a);
      if (j < 0) continue;
      const other = faces[j];
      const d = other[(other.indexOf(b) + 2) % 3];
      const normal = areaVector(other);
      const offset = Math.abs(dot(normal, c.map((v, axis) => v - a[axis]))) / Math.hypot(...normal);
      if (offset > 0.000065 || c === d || faces.some((t) => t.includes(c) && t.includes(d))) continue;
      const first = [a, d, c], second = [d, b, c];
      if (Math.min(altitude(first), altitude(second)) < Math.max(height * 1.18, 0.00001)) continue;
      if ([first, second].some((t) => dot(areaVector(t), normal) <= 0)) continue;
      faces[i] = first;
      faces[j] = second;
      changed = true;
    }
    if (!changed) break;
  }
}
