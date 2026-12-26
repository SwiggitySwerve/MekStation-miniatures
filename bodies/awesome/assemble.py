"""Build the unarmed AWS-8Q body from the local AWS-9Q casting and six Sculta scenes.

The caller checks the input hash. Only calf shells, soles, the turntable and
the radiator hatch come from the casting. Both arms come from the arm scene.
All coordinates use a standing height of 100, with +Y forward.
"""

import base64
import json
import math
import struct
import sys

import fast_simplification as fs
import numpy as np
import trimesh

POSE = {
    "right": {
        "sign": 1,
        "hip": [12.45, -1.7, 47.6],
        "knee": [16.75, 3.04, 29.53],
        "ankle": [18.33, -3.8, 10.3],
        "foot": [18.3, -3.35, 0],
        "turn": 26,
        "shinTurn": 26,
        "thighTurn": 20,
    },
    "left": {
        "sign": -1,
        "hip": [-12.6, 0.75, 47.6],
        "knee": [-15.67, 5.02, 27.42],
        "ankle": [-20.36, 1.45, 10.3],
        "foot": [-20.47, 1.6, 0],
        "turn": 16,
        "shinTurn": 13,
        "thighTurn": 12,
    },
}


def casting(data):
    """Exclude both arm roots before any clipping, welding or simplification."""
    b = base64.b64decode(data, validate=True)
    if len(b) != 84 + 50 * 235758 or struct.unpack_from("<I", b, 80)[0] != 235758:
        raise ValueError("Unexpected AWS-9Q casting")
    t = np.frombuffer(
        b,
        dtype=np.dtype([("n", "<f4", 3), ("p", "<f4", (3, 3)), ("att", "<u2")]),
        offset=84,
    )["p"].astype("f8")
    if not np.isfinite(t).all():
        raise ValueError("non-finite point")
    # The printer's -Y is forward. Rotation preserves winding. Sole and true sagittal midline.
    t = (t - [128.033, 133, 0]) * np.array([-1, -1, 1]) * (100 / 52.77)
    # Discard an entire triangle crossing the safety boundary. No interpolation from an arm.
    # Below the lowest wrist use full stance. Over hips trim at 22.5, inboard of both shoulder roots.
    mask = (np.max(np.abs(t[:, :, 0]), axis=1) < 22.5) | (
        np.max(t[:, :, 2], axis=1) < 46
    )
    s = t[mask]
    assert np.max(np.abs(s[s[:, :, 2].max(axis=1) >= 46, :, 0])) < 22.5
    a = np.linalg.norm(np.cross(s[:, 1] - s[:, 0], s[:, 2] - s[:, 0]), axis=1)
    m = trimesh.Trimesh(
        vertices=s[a > 1e-8].reshape(-1, 3),
        faces=np.arange(3 * np.sum(a > 1e-8)).reshape(-1, 3),
        process=True,
    )
    m.update_faces(m.unique_faces())
    m.remove_unreferenced_vertices()
    return m


def simple(m, n):
    v, f = fs.simplify(
        np.array(m.vertices), np.array(m.faces, dtype=np.int32), target_count=n, agg=5
    )
    return trimesh.Trimesh(vertices=v, faces=f, process=False)


def mesh(v, f):
    m = trimesh.Trimesh(vertices=v, faces=f, process=False)
    m.remove_unreferenced_vertices()
    return m


def cross(a, b):
    return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]


def boundary(m):
    # Directed edges for reverse-wound caps.
    i = np.bincount(m.edges_unique_inverse)[m.edges_unique_inverse] == 1
    edges = m.edges[i][:, ::-1]
    if not len(edges):
        return []
    nxt = {int(a): int(b) for a, b in edges}
    if len(nxt) != len(edges) or set(nxt) != set(nxt.values()):
        raise ValueError("open contour")
    loops = []
    while nxt:
        loop = [next(iter(nxt))]
        b = nxt.pop(loop[0])
        while b != loop[0]:
            loop.append(b)
            b = nxt.pop(b)
        loops.append(loop)
    return loops


def cap(poly, v):
    # Positive ears only. Preserve intermediate collinear vertices around the cut.
    p = v[poly]
    n = np.cross(p, np.roll(p, -1, axis=0)).sum(0)
    a = int(np.argmax(abs(n)))
    q = p[:, [(a + 1) % 3, (a + 2) % 3]]
    q[:, 1] *= np.sign(n[a])
    idx = np.arange(len(q))
    tris = []
    while len(idx) > 3:
        z = q[idx]
        pr = np.roll(z, 1, axis=0)
        ne = np.roll(z, -1, axis=0)
        cr = cross(z - pr, ne - z)
        quality = cr / np.maximum(
            1e-15, ((pr - ne) ** 2 + (ne - z) ** 2 + (z - pr) ** 2).sum(1)
        )
        for j in np.argsort(-quality, kind="stable"):
            if cr[j] < 1e-10:
                raise ValueError("degenerate ear")
            a, b, c = pr[j], z[j], ne[j]
            k = (j + 1) % len(idx)
            inside = (
                (cross(b - a, z - a) >= -1e-9)
                & (cross(c - b, z - b) >= -1e-9)
                & (cross(a - c, z - c) >= -1e-9)
            )
            inside[[j - 1, j, k]] = False
            if not inside.any():
                tris.append([poly[idx[t]] for t in [j - 1, j, k]])
                idx = np.delete(idx, j)
                break
    tris.append([poly[k] for k in idx])
    return tris


def extract(m, cuts, test=None):
    for normal, d in cuts:
        n = np.array(normal, dtype=float)
        v, f, _ = trimesh.intersections.slice_faces_plane(
            m.vertices, m.faces, n, n * d / (n @ n)
        )
        m = mesh(v, f)
        m.merge_vertices(digits_vertex=6)
        m.update_faces(m.nondegenerate_faces(height=1e-8))
        m.remove_unreferenced_vertices()
    pieces = m.split(only_watertight=False, repair=False)
    if test:
        pieces = [p for p in pieces if test(p)]
    m = max(pieces, key=lambda p: p.area)
    loops = boundary(m)
    if not loops:
        raise ValueError("expected at least one cut")
    faces = [*m.faces]
    for loop in loops:
        q = m.vertices[loop]
        if np.linalg.svd(q - q.mean(0), compute_uv=False)[-1] > 0.00005:
            raise ValueError("cut crosses a pre-existing hole or second open cut")
        faces += cap(loop, m.vertices)
    m = mesh(m.vertices, faces)
    assert m.is_volume and m.is_winding_consistent, (
        m.is_watertight,
        m.volume,
        m.is_winding_consistent,
    )
    return m


def reduce_edges(m, short=0.04, flat=0.004):
    # Collapse only link-safe edges. Preserve the orientation of each neighboring face.
    v = m.vertices.copy()
    f = m.faces.copy()
    for _ in range(600):
        t = v[f]
        ab = np.roll(t, -1, axis=1) - t
        n = np.cross(ab[:, 0], ab[:, 1])
        area = np.linalg.norm(n, axis=1)
        ln = np.linalg.norm(ab, axis=2)
        altitude = area / np.max(ln, axis=1)
        cand = np.flatnonzero((ln.min(axis=1) < short) | (altitude < flat))
        changed = False
        for j in cand[np.argsort(altitude[cand])]:
            r = ln[j].argmin()
            i1, i2 = f[j, r], f[j, (r + 1) % 3]
            A = (f == i1).any(1)
            B = (f == i2).any(1)
            if np.sum(A & B) != 2 or len(set(f[A].flat).intersection(f[B].flat)) != 4:
                continue
            rest = A ^ B
            neigh = t[rest].copy()
            source = n[rest]
            lengths = area[rest]
            norms = source / lengths[:, None]
            delta = v[i2] - v[i1]
            # Preserve sharp corners: move the cheaper vertex into the other.
            errors = [
                np.max(np.abs(norms[mask[rest]] @ delta), initial=0) for mask in (A, B)
            ]
            if min(errors) > max(short, flat) * 1.1:
                continue
            a, b = (i1, i2) if errors[0] <= errors[1] else (i2, i1)
            neigh[f[rest] == a] = v[b]
            new = np.cross(neigh[:, 1] - neigh[:, 0], neigh[:, 2] - neigh[:, 0])
            if (np.sum(new * norms, axis=1) <= 1e-8).any():
                continue
            f = f[~(A & B)]
            f[f == a] = b
            changed = True
            break
        if not changed:
            break
    p = mesh(v, f)
    assert p.is_volume
    return p


def retained(m):
    raw = {}

    def keep(name, z, count, factor, offset, short=0.11, flat=0.027):
        p = simple(z, count) if count else z
        if not p.is_volume:
            raise ValueError(f"{name} lost closure")
        p = reduce_edges(p, short, flat)
        assert abs(p.volume / z.volume - 1) < 0.005
        p.vertices = np.asarray(p.vertices) * factor + offset
        raw[name] = p

    # Keep the print's staggered calf side and rear shell. Cap the two horizontal sections,
    # then re-section the closed blank to replace the original knee and shin faces.
    c = extract(
        m, [([0, 0, 1], 16.45), ([0, 0, -1], -33.36)], lambda p: p.centroid[0] > 0
    )
    c = extract(c, [([0, -1, 0], -5.22)])
    # Recess the cut side behind the new lower returns, including where the print flares above the ankle.
    keep(
        "shin_source_calf", c, 823, [0.875, 0.97, 0.944], [-14.80 * 0.875, -1.18, 1.15]
    )
    # Tapered split sole. The pose and upper toe/heel assembly are separate.
    foot = extract(m, [([0, 0, -1], -7.96)], lambda p: p.centroid[0] > 0)
    keep(
        "foot_source_sole", foot, 408, [0.864, 0.837, 0.79], [-14.84 * 0.864, -0.94, 0]
    )
    # This is the toothed, slightly eccentric torso ring with its original fore and aft lugs.
    belt = extract(m, [([0, 0, 1], 58.19), ([0, 0, -1], -64.07)])
    keep(
        "ct_source_turntable",
        belt,
        503,
        [1.092, 0.935, 0.98],
        [0, 1.1, 55.06 - 58.19 * 0.98],
    )
    # One planar boundary behind the gallery. Retain native groove edges here.
    # Quadric reduction before edge cleanup folds the hatch's narrow central groove.
    hatch = extract(m, [([0, -1, 0], 16.44)], lambda p: p.centroid[2] > 65)
    keep(
        "ct_source_radiator",
        hatch,
        None,
        [1.094, 1.0, 1.06],
        [0, 1.70, -6.0],
        0.089,
        0.017,
    )
    return raw


def frame(ori, q):
    s = q["sign"]
    yaw = math.radians(s * q["turn" if ori == "foot" else ori + "Turn"])
    if ori == "foot":
        start = q["foot"]
        z = np.array([0, 0, 1.0])
        origin = 0
    elif ori == "shin":
        start = q["ankle"]
        z = np.subtract(q["knee"], start)
        origin = 10.0
    elif ori == "thigh":
        start = q["knee"]
        z = np.subtract(q["hip"], start)
        origin = 28.0
    else:
        raise ValueError(ori)
    z = z / np.linalg.norm(z)
    y = np.array([math.sin(yaw), math.cos(yaw), 0])
    x = np.cross(y, z)
    x /= np.linalg.norm(x)
    y = np.cross(z, x)
    return np.stack([s * x, y, z]), np.asarray(start) - origin * z


def place(name, m):
    prefix, stem = name.split("_", 1)
    if prefix not in ["foot", "shin", "thigh"]:
        if stem == "shield_cap":
            # Meet the 100-unit datum after Sculta rounds the shoulder translation to four decimals.
            dz = 100.0 - m.bounds[1, 2]
            if abs(dz) > 0.0001:
                raise ValueError("shield datum moved")
            m.apply_translation([0.0, 0.0, dz])
        return {name.replace("_", "-"): m}
    out = {}
    for i, q in POSE.items():
        if stem.startswith(("ronly_", "lonly_")):
            if stem[0] != i[0]:
                continue
            local = stem[6:]
        else:
            local = stem
        R, t = frame(prefix, q)
        v = m.vertices @ R + t
        f = m.faces if q["sign"] > 0 else m.faces[:, ::-1]
        if prefix == "foot":
            v[np.abs(v[:, 2]) < 1e-4, 2] = 0
        out[(i[0] + "l_" + local).replace("_", "-")] = trimesh.Trimesh(
            vertices=v, faces=f, process=False
        )
    return out


def sculpt(scene):
    """Triangulate in each face plane, keeping concave edges and original winding."""
    vertices = scene["vertices"]
    for name, loops in scene["polygons"]:
        faces = []
        for loop in loops:
            if len(loop) == 3:
                faces.append(loop)
            else:
                coords = np.asarray([vertices[i] for i in loop])
                faces.extend(
                    [
                        [loop[i] for i in tri]
                        for tri in cap(list(range(len(loop))), coords)
                    ]
                )
        m = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
        m.remove_unreferenced_vertices()
        m.merge_vertices(digits_vertex=6)
        m.update_faces(m.nondegenerate_faces(height=1e-7))
        m.remove_unreferenced_vertices()
        if not m.is_volume:
            raise ValueError(f"Open or inverted Sculta part {name}")
        yield name.replace("-", "_"), reduce_edges(m, 0.032, 0.004)


def main():
    job = json.load(sys.stdin)
    raw = retained(casting(job["prints"]["casting"]))
    if any(name.startswith(("la_", "ra_")) for name in raw):
        raise ValueError("An arm cannot come from the casting")
    for script, scene in job["scripts"].items():
        for name, part in sculpt(scene):
            if name.startswith(("la_", "ra_")) != (script == "5-arms"):
                raise ValueError(f"Unexpected arm source for {name}")
            if name in raw:
                raise ValueError(f"Duplicate solid {name}")
            raw[name] = part
    parts = {}
    for name, part in raw.items():
        placed = place(name, part)
        if parts.keys() & placed.keys():
            raise ValueError(f"Duplicate placed part {name}")
        parts.update(placed)
    first = 1
    for name, m in sorted(parts.items()):
        if not m.is_volume:
            raise ValueError(f"Open or inverted solid {name}")
        print("o", name)
        for pt in m.vertices.astype(np.float32):
            print("v", *map(float, pt))
        for face in m.faces:
            print("f", *(face + first))
        first += len(m.vertices)


if __name__ == "__main__":
    main()
