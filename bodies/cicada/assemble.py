"""Assemble the CDA-2A from the credited CDA-3M print and the new Sculta parts.

The body builder supplies verified STL bytes and evaluated Sculta scenes on
standard input. Output is a named OBJ in MekStation coordinates. All indices
below refer to this specific print, whose hashes are in adaptation.json.
"""

import base64
import json
import re
import sys
from collections import Counter
from io import BytesIO

import fast_simplification
import numpy as np
import trimesh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

job = json.load(sys.stdin)


def casting(name):
    data = base64.b64decode(job["prints"][name], validate=True)
    return trimesh.load(BytesIO(data), file_type="stl", process=False)


def weld(vertices, faces, tolerance):
    """Group vertices within tolerance, using the mean of each group."""
    pairs = cKDTree(vertices).query_pairs(tolerance, output_type="ndarray")
    n = len(vertices)
    edges = coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(n, n))
    count, labels = connected_components(edges, directed=False)
    points = np.zeros((count, 3))
    weights = np.bincount(labels, minlength=count)
    for i in range(3):
        points[:, i] = np.bincount(labels, vertices[:, i], minlength=count) / weights
    a, b, c = labels[faces].T
    return points, labels[faces][(a != b) & (b != c) & (c != a)]


def groups(faces):
    """Split the print at seams shared by more than two faces."""
    edges = np.sort(
        np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), 1
    )
    owner = np.tile(np.arange(len(faces)), 3)
    _, inverse, counts = np.unique(
        edges, axis=0, return_inverse=True, return_counts=True
    )
    order = np.argsort(inverse.ravel(), kind="stable")
    start = (np.cumsum(counts) - counts)[counts == 2]
    a, b = owner[order[start]], owner[order[start + 1]]
    graph = coo_matrix((np.ones(len(a)), (a, b)), shape=(len(faces), len(faces)))
    return connected_components(graph, directed=False)[1]


def read_casting(name):
    mesh = casting(name)
    return trimesh.Trimesh(*weld(mesh.vertices, mesh.faces, 1e-3), process=False)


def split(mesh):
    groups_by_face = groups(mesh.faces)
    shells = [
        mesh.submesh([np.where(groups_by_face == i)[0]], append=True, repair=False)
        for i in np.unique(groups_by_face)
    ]
    return sorted(shells, key=lambda shell: -len(shell.faces))


def legs():
    """Use the turning pin to locate the centerline, then omit it."""
    m = casting("legs")
    W, F = weld(np.asarray(m.vertices), m.faces, 1e-3)
    g = groups(F)
    out = []
    for k in range(g.max() + 1):
        q = F[g == k]
        if len(q) < 8:
            continue
        t = trimesh.Trimesh(W, q, process=False)
        t.remove_unreferenced_vertices()
        out.append(t)
    (pin,) = [t for t in out if len(t.faces) == 1440]
    c = pin.bounds.mean(0)
    r = []
    for t in out:
        if t is pin:
            continue
        V = t.vertices - [c[0], c[1], 0]
        V[:, 1] *= -1
        r.append(trimesh.Trimesh(V, t.faces[:, ::-1], process=False))
    r.sort(key=lambda t: -len(t.faces))
    return r


def move(t, mat, off):
    T = np.eye(4)
    T[:3, :3] = mat
    T[:3, 3] = off
    return t.copy().apply_transform(T)


def together(ts, tol=0.0001):
    t = trimesh.util.concatenate(ts)
    return trimesh.Trimesh(*weld(t.vertices, t.faces, tol), process=False)


def lower():
    L = legs()
    for i in range(2):
        L[i] = together([L[i], L[i + 9]])
    return {
        i: t.apply_translation([-0.08, 0.17, 0])
        for i, t in enumerate(L)
        if i not in [9, 10]
    }


def top():
    """Undo the bed orientation and remove the facing caps at the join."""
    A, B = [split(read_casting(name)) for name in ("front", "back")]
    for i, T in enumerate([A, B]):
        s = 1 - 2 * i
        for j, t in enumerate(T):
            T[j] = move(
                t,
                [[-1, 0, 0], [0, 0, s], [0, s, 0]],
                [
                    171.0455 + 1.2997 * i,
                    -1.05,
                    23.825 + (-177.656 if not i else 172.34745),
                ],
            )

    def join(i, j):
        parts = []
        for t in (A[i], B[j]):
            q = t.copy()
            q.update_faces(np.abs(q.triangles[:, :, 1] + 1.05).max(1) > 0.0001)
            q.remove_unreferenced_vertices()
            parts.append(q)
        u = together(parts)
        assert u.is_volume, (i, j)
        return u

    return A, B, join


def shield(side, angle):
    name = "right-shield" if side == 1 else "left-shield"
    R = Rotation.from_euler("y", -angle * side, degrees=True).as_matrix() @ np.array(
        [[0, 0, side], [0, -1, 0], [side, 0, 0]]
    )
    o = (
        np.array([149.775, 168.988, 0])
        if side == 1
        else np.array([195.085, 169.245, 0])
    )
    return [
        move(t, R, [side * 10.1, -2.66, 30.67] - R @ o)
        for t in split(read_casting(name))
    ]


def sculpt(name):
    """Read each named solid from the Sculta scene before posing it."""
    scene = job["scripts"][name]
    for part, faces in scene["parts"]:
        mesh = trimesh.Trimesh(scene["vertices"], faces, process=False)
        mesh.remove_unreferenced_vertices()
        yield part, mesh


def rot(axis, angle):
    return Rotation.from_euler(axis, angle, degrees=True).as_matrix()


def about(m, p):
    return p - m @ p


def mirror(t):
    return move(t, np.diag([-1, 1, 1]), [0, 0, 0])


def glazing(t, face):
    # Extrude only the floor of a real window recess to keep glass behind the lip.
    p = t.submesh([face], append=True, repair=False)
    v = p.vertices
    f = p.faces
    n = len(v)
    d = p.face_normals.mean(0)
    v = v.mean(0) + 0.985 * (v - v.mean(0))
    borders = Counter(tuple(sorted(e)) for e in p.edges)
    edges = [(i, j) for i, j in p.edges if borders[tuple(sorted((i, j)))] == 1]
    walls = [[i, j, j + n] for i, j in edges] + [[i, j + n, i + n] for i, j in edges]
    return trimesh.Trimesh(
        np.vstack([v - 0.56 * d, v + 0.113 * d]),
        np.vstack([f[:, ::-1], f + n, walls]),
        process=False,
    )


def assemble_upper():
    """Replace the weapon fittings, cap the hull and pitch it over the waist."""
    A, B, join = top()
    hull = join(1, 3)
    q = {
        "ct-hull": hull,
        "ct-frame-turntable": join(4, 7),
        "lt-shoulder": join(14, 5),
        "rt-shoulder": join(15, 6),
        "lt-sill": join(23, 9),
        "rt-sill": join(24, 10),
        "hd-intake": A[18],
        "hd-port": A[19],
        "hd-starboard": A[20],
        "hd-brow-left": A[28],
        "hd-brow-right": A[29],
        "hd-brow": A[30],
        "rt-keel": B[11],
        "lt-keel": B[12],
    }
    for f in hull.facets:
        x, y, z = hull.triangles[f].reshape(-1, 3).mean(0)
        if (
            y > 8
            and 29.8 < z < 31.8
            and hull.area_faces[f].sum() > 3
            and hull.face_normals[f[0], 1] > 0.6
        ):
            q["hd-glass-" + ("right" if x > 1 else "left" if x < -1 else "center")] = (
                glazing(hull, f)
            )
    assert len([k for k in q if "glass" in k]) == 3
    # The last side panes are mildly folded, with six adjacent triangles each.
    quarter = glazing(hull, np.arange(46, 52))
    q["hd-glass-quarter-right"] = quarter
    q["hd-glass-quarter-left"] = mirror(quarter)
    q.update(sculpt("upper"))
    # Set the original pack behind the new solid hood and swept shoulders.
    aft = hull.vertices[:, 1] < -6.55
    hull.vertices[aft, 1] = -6.55 + 0.60 * (hull.vertices[aft, 1] + 6.55)
    for name, t in sculpt("back"):
        if name in ("ct-chevron", "ct-ledge", "ct-pad"):
            t.vertices[:, 1] += 0.57 * (t.vertices[:, 0] - 2.5)
            q[name + "-right"] = t
            q[name + "-left"] = mirror(t)
        else:
            q[name] = t
    # Keep each print's closed shield casting. Shorten its tail and add the folded
    # crest and crossbar in a local frame centered on the shoulder bearing.
    details = dict(sculpt("shields"))
    for sign in [1, -1]:
        plate = shield(sign, 0)[0]
        plate.apply_translation([-sign * 10.1, 2.66, -30.67])
        plate = move(plate, np.diag([0.82, 0.81, 0.795]), [0, 0, 0])
        items = {"ra-panel": plate, **details}
        for k, t in items.items():
            if sign < 0 and k != "ra-panel":
                t = mirror(t)
            q[k if sign > 0 else "la" + k[2:]] = move(
                t, rot("y", -sign * 20), [9.72 * sign, -1.51, 30.99]
            )
    # Slight nose-down rake. The turntable and the laser pads remain level.
    m = rot("x", -6.3)
    o = about(m, np.array([0, 0, 30.3])) + [0, 0.12, -0.24]
    for k, t in q.items():
        if k == "ct-frame-turntable":
            yield k, t
        elif k.endswith(("-cheek", "frame-plate")) or k == "ct-chin":
            yield k, t.apply_translation([0, 0, -1.02 if k.startswith("ct-") else 0])
        else:
            yield k, move(t, m, o)


def align(a, b, c, d):
    # Only scale along the joint line. Preserve cross sections of each casting.
    u = b - a
    v = d - c
    ratio = np.linalg.norm(v) / np.linalg.norm(u)
    u = u / np.linalg.norm(u)
    v = v / np.linalg.norm(v)
    w = np.cross(u, v)
    r = Rotation.from_rotvec(
        w * np.arccos(np.clip(u @ v, -1, 1)) / np.linalg.norm(w)
    ).as_matrix()
    m = r @ (np.eye(3) + (ratio - 1) * np.outer(u, u))
    return m, c - m @ a


def assemble_lower():
    """Set each leg independently using the hip, knee, hock and ankle centers."""
    L = lower()
    q = {"ct-pelvis": L[4], "ct-hip-bearing-right": L[17], "ct-hip-bearing-left": L[18]}
    q.update(sculpt("hips"))
    # Narrow the block between the original bearings. Retain the waist joint.
    q["ct-pelvis"] = move(
        q["ct-pelvis"], np.diag([0.90, 1, 0.835]), [0, 0, 23.8 * 0.165]
    )
    for name in ["ct-hip-bridge", "ct-groin-frame-intake", "ct-groin-vanes"]:
        q[name] = move(q[name], np.diag([0.9, 1, 1]), [0, 0, 1.05])
    for name in ["ct-hip-frame-grille", "ct-hip-rim-teeth"]:
        q[name] = move(q[name], np.diag([0.9, 1, 0.79]), [0, 0, 22.04 * 0.21 + 0.77])
    greaves = dict(sculpt("greave"))
    panel = dict(sculpt("calf"))["rl-outer"]
    toes = dict(sculpt("toe"))
    for s in (1, -1):
        right = s == 1
        tag = "rl-" if right else "ll-"
        h = np.array([s * 7.264, 0, 21.16])
        k, u, a = [L[i].bounds.mean(0) for i in ((2, 12, 11) if right else (3, 14, 13))]
        h1 = np.array([s * 6.84, 0, 21.16])
        k1, u1, a1 = np.array(
            [[6.47, -9.26, 16.87], [6.36, -9.07, 11.22], [6.2, -9.13, 3.88]]
            if right
            else [[-6.0, -5.92, 13.47], [-6.53, -0.97, 9.71], [-7.61, 5.17, 4.84]]
        )
        q[tag + "hip"] = L[0 if right else 1].copy().apply_translation(h1 - h)

        def group(ids, names, M, prefix=tag):
            for i, name in zip(ids, names.split(), strict=True):
                q[prefix + name] = move(L[i], *M)

        group(
            [48, 49, 40] if right else [53, 50, 41],
            "thigh thighback thighplate",
            align(h, k, h1, k1),
        )
        m, o = align(k, u, k1, u1)
        group([30, 36, 32] if right else [31, 39, 33], "reach hock heelplate", (m, o))
        # Turn the round knee disc with its housing without stretching it.
        U, _, Vh = np.linalg.svd(m)
        disc = U @ Vh @ np.diag([1, 0.876, 0.876])
        group([2 if right else 3], "bearing-knee", (disc, k1 - disc @ k))
        # Slide only the two bevel rings on the stepped lower lug. Use the
        # original local frame so the same detail follows each knee angle.
        hock = q[tag + "hock"]
        local = rot("x", np.degrees(np.arctan2((k - u)[1], (k - u)[2])))
        v = (L[36 if right else 39].vertices - k) @ local.T
        direction = np.array([0, -0.674, 0.739])
        nose = (v @ direction) > 3.6
        assert nose.sum() >= 8
        hock.vertices[nose] += 0.56 * (U @ Vh @ local.T @ direction)
        group(
            [12, 34, 37] if right else [14, 35, 38],
            "frame-hinge shank rearstrip",
            align(u, a, u1, a1),
        )
        M, O = align(np.zeros(3), np.array([0, 0, 6.534]), a1, u1)
        for name, t in greaves.items():
            q[tag + name[3:]] = move(t, M, O)
        q[tag + "outer"] = move(panel if right else mirror(panel), M, O)
        q[tag + "inner"] = move(mirror(panel) if right else panel, M, O)
        # Plant the toes independently of the leg angle. The ankle stays on
        # its old axis, with room below the boot between the three contacts.
        center = L[13].bounds.mean(0)
        yaw = rot("z", -3 if right else 8) @ np.diag([-s, 1, 1])
        group([13], "frame-ankle", (yaw, a1 - yaw @ center))
        ankle = yaw @ np.diag([1, 1, (a1[2] - 0.72) / center[2]])
        group([19], "foot", (ankle, a1 - ankle @ center))
        ground = 2.832323688473082e-6  # height of the original print bed
        for suffix, x, y, angle in [
            ("outer", -1.52, 2.65, 30),
            ("inner", 1.52, 2.65, -30),
            ("heel", 0, -3.03, 180),
        ]:
            hinge = yaw @ [x, y, 0] + [a1[0], a1[1], ground]
            frame = yaw @ rot("z", angle) @ np.diag([1, 1, 1 if right else 1.16])
            for name, t in toes.items():
                q[tag + name[3:] + "-" + suffix] = move(t, frame, hinge)
    for name, t in q.items():
        yield name, move(t, rot("z", 10), [0, 0, 0])


def simplify(t):
    # Reduce the densely sampled drums and recessed pivots. Decline any
    # collapse that changes topology, volume appreciably, or the surface envelope.
    if len(t.faces) < 450:
        return t
    for frac in [0.55, 0.36, 0.23]:
        v, f = fast_simplification.simplify(
            t.vertices.copy(), t.faces.astype(np.int32), target_reduction=frac, agg=3
        )
        m = trimesh.Trimesh(v, f, process=False)
        if (
            m.is_volume
            and m.euler_number == t.euler_number
            and abs(m.volume / t.volume - 1) < 0.003
            and abs(m.bounds - t.bounds).max() < 0.025
            and m.area_faces.min() > 1e-7
        ):
            return m
    return t


def main():
    parts = dict(assemble_upper())
    parts.update(assemble_lower())
    for key in list(parts):
        mesh = parts[key]
        assert mesh.is_volume, (key, mesh.is_winding_consistent, mesh.is_watertight)
        if (
            key.endswith("hip")
            or "bearing" in key
            or "frame-hinge" in key
            or "frame-ankle" in key
        ):
            parts[key] = simplify(mesh)
    low = min(t.bounds[0, 2] for t in parts.values())
    high = max(t.bounds[1, 2] for t in parts.values())
    first = 1
    for name, mesh in parts.items():
        if not re.fullmatch(r"(ct|hd|[lr][alt])(-[a-z0-9]+)+", name):
            raise ValueError(f"Invalid part name: {name}")
        mesh.apply_translation([0, 0, -low])
        mesh.apply_scale(100 / (high - low))
        if mesh.bounds[0, 2] < 0.015:
            mesh.vertices[mesh.vertices[:, 2] < 0.015, 2] = 0
        if not mesh.is_volume:
            raise ValueError(f"Open or reversed solid: {name}")
        print("o", name)
        # Match binary STL precision before the common body builder rounds.
        for corner in mesh.vertices.astype(np.float32):
            print("v", *map(float, corner))
        for face in mesh.faces:
            print("f", *(face + first))
        first += len(mesh.vertices)


if __name__ == "__main__":
    main()
