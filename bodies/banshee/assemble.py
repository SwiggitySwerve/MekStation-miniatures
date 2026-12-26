"""Build the unarmed BNC-3E from a verified casting and four Sculta scenes.

The source includes two loose hands. We use the main shell, split it into
sections, and fit new forearms, closed fists, face armor and gun seats.
Heights are measured from the soles on a model 100 units tall. +Y is forward.
"""

import base64
import json
import math
import re
import struct
import sys
from itertools import pairwise

import manifold3d as mf
import numpy as np

M = mf.Manifold


DT = np.dtype([("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attrib", "<u2")])


def stl_tri(b):
    if len(b) < 84 or len(b) != 84 + 50 * struct.unpack_from("<I", b, 80)[0]:
        raise ValueError("invalid binary STL size")
    pts = np.frombuffer(b, DT, offset=84)["v"].astype("f8")
    if not np.isfinite(pts).all():
        raise ValueError("invalid coordinate")
    return pts


def mesh(v, f):
    m = M(
        mf.Mesh64(
            np.ascontiguousarray(v, dtype="f8"), np.ascontiguousarray(f, dtype="u8")
        )
    )
    if m.status() != mf.Error.NoError:
        raise ValueError(m.status())
    return m


def weld(t):
    v, fl = np.unique(t.reshape((-1, 3)), axis=0, return_inverse=True)
    return mesh(v, fl.reshape(-1, 3))


def arrays(m):
    a = m.to_mesh64()
    return a.vert_properties[:, :3].copy(), a.tri_verts.copy()


def triangles(m):
    v, f = arrays(m)
    return v[f]


def stored_triangles(m):
    """Round the machined edges to the same precision as the body file."""
    t = triangles(m)
    return np.float32(np.floor(t * 1e5 + 0.5) / 1e5).astype("f8")


def casting(data):
    t = stl_tri(base64.b64decode(data, validate=True))
    lo, hi = t.min((0, 1)), t.max((0, 1))
    t = (t - [(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, lo[2]]) * (
        100 / (hi[2] - lo[2])
    )
    t = t[:, :, [1, 0, 2]]
    t[:, :, 1] *= -1
    m = weld(t)
    q = sorted(m.decompose(), key=lambda k: -k.volume())
    if [k.num_tri() for k in q] != [31472, 1390, 1386]:
        raise ValueError("unexpected shells")
    return q[0]


def box(x0, x1, y0, y1, z0, z1):
    return M.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


def info(m):
    return (
        m.num_tri(),
        round(m.volume(), 3),
        tuple(round(n, 3) for n in m.bounding_box()),
    )


def field(t):
    edges = np.roll(t, -1, 1) - t
    d = np.linalg.norm(edges, axis=2)
    normals = np.cross(edges[:, 0], edges[:, 1])
    area2 = np.linalg.norm(normals, axis=1)
    return (
        normals / np.maximum(area2[:, None], 1e-16),
        area2 / np.maximum(d.max(1), 1e-16),
        d,
    )


def clean(body, goal=0.012):
    startVolume = body.volume()
    v, f = arrays(body)
    f = f.astype("i8")
    # Subdivide the good side of a nearly straight edge at the existing middle vertex.
    # Collapse a very short edge only when it has exactly the link of an interior edge.
    for _ in range(24):
        N, h, L = field(v[f])
        marked = np.where(h < goal)[0]
        if not len(marked):
            break
        live = np.ones(len(f), bool)
        touched = set()
        star = [set() for i in v]
        for i, (a, b, c) in enumerate(f):
            star[a].add(i)
            star[b].add(i)
            star[c].add(i)
        for i in marked[np.argsort(h[marked])]:
            if not live[i] or any(j in touched for j in f[i]):
                continue
            j = int(L[i].argmin())
            a, b, c = np.roll(f[i], -j)
            best = None
            if L[i, j] < max(0.036, goal * 2.1):
                A = star[a]
                B = star[b]
                common = A & B
                if (
                    len(common) == 2
                    and len(set(f[sorted(A)].flat) & set(f[sorted(B)].flat)) == 4
                ):
                    for drop, keep in [(a, b), (b, a)]:
                        changed = sorted(star[drop] - common)
                        if not changed or (not live[changed].all()):
                            continue
                        ff = f[changed].copy()
                        ff[ff == drop] = keep
                        newN, newH, _l = field(v[ff])
                        cos = np.sum(newN * N[changed], axis=1)
                        if np.any((cos < 0.5) & (h[changed] > 0.003)) or np.any(
                            newH < np.minimum(h[changed] * 0.28, goal * 0.60)
                        ):
                            continue
                        score = np.sum((1 - cos) * np.minimum(h[changed], 1)) + np.sum(
                            np.maximum(0.01 - newH, 0)
                        )
                        if best is None or score < best[0]:
                            best = (score, changed, ff)
                    if best is not None:
                        _, changed, ff = best
                        f[changed] = ff
                        live[sorted(common)] = False
                        touched.update(f[sorted(A | B)].flat)
                        touched.update([a, b])
                        continue
            # The longest edge is AB, the thin triangle ABC and its neighbor BAD.
            j = int(L[i].argmax())
            a, b, c = np.roll(f[i], -j)
            other = star[a] & star[b] - {i}
            if len(other) != 1:
                continue
            k = next(iter(other))
            if not live[k] or any(t in touched for t in f[k]):
                continue
            d = next(t for t in f[k] if t != a and t != b)
            if star[d] & star[c]:
                continue
            alt = np.array([[a, d, c], [c, d, b]])
            newN, newH, _l = field(v[alt])
            if min(newH) < min(goal * 1.04, h[i] * 2.2) or np.min(newN @ N[k]) < 0.89:
                continue
            if np.min(newH) < min(h[i], h[k]) * 1.20:
                continue
            if np.dot(N[i], N[k]) < 0.75 and h[i] > 0.003:
                continue
            f[[i, k]] = alt
            touched.update([a, b, c, d])
        if not touched:
            break
        f = f[live]
    # For isolated almost-collinear vertices with three non-collinear neighbors,
    # adjust the middle point in its own face by the subpixel deficit only.
    for _ in range(8):
        N, h, L = field(v[f])
        bad = np.where(h < goal * 0.96)[0]
        if not len(bad):
            break
        done = set()
        for i in bad[np.argsort(h[bad])]:
            if any(t in done for t in f[i]):
                continue
            best = None
            for j in np.argsort(-L[i]):
                a, b, c = np.roll(f[i], -j)
                edge = v[b] - v[a]
                foot = v[a] + np.dot(edge, v[c] - v[a]) / np.dot(edge, edge) * edge
                step = v[c] - foot
                norm = np.linalg.norm(step)
                if norm < 1e-12:
                    continue
                new = v[c] + (goal * 1.12 - norm) * step / norm
                if abs(v[c, 2]) < 1e-6 or abs(v[c, 2] - 100) < 1e-6:
                    new[2] = v[c, 2]
                if np.linalg.norm(new - v[c]) > goal * 1.15:
                    continue
                sel = np.flatnonzero((f == c).any(1))
                local = v[f[sel]].copy()
                local[f[sel] == c] = new
                nn, hh, _d = field(local)
                cos = np.sum(nn * N[sel], axis=1)
                if np.min(cos) < 0.7 or np.any(
                    hh < np.minimum(h[sel] * 0.8, goal * 0.94)
                ):
                    continue
                gain = hh[sel == i][0] / goal
                if gain < h[i] / goal + 0.01:
                    continue
                score = np.minimum(1, gain) - 0.25 * np.sum(1 - cos)
                if best is None or score > best[0]:
                    best = (score, c, new, sel)
            if best is not None:
                _, c, new, sel = best
                v[c] = new
                done.update(f[sel].flat)
        if not done:
            break
    result = mesh(v, f)
    if abs(result.volume() - startVolume) > max(0.15, 0.0005 * startVolume):
        raise ValueError("excessive cleanup displacement")
    return result


# Tiny folded faces in this specific cut of the print, measured after binary STL
# quantization. Adjust the common vertex of each fan, without removing any face.
# The input point must exist exactly once. A changed cutter or pose must be
# remeasured instead of accidentally moving an unrelated point.
FOLDS = {
    "ct-breast": [
        ([6.01388, 4.00753, 86.81326], [6.01387, 4.00843, 86.81559]),
    ],
    "hd-helmet": [
        ([2.14047, 6.25574, 89.25952], [2.14047, 6.26774, 89.25952]),
        ([3.36114, 6.16801, 86.76835], [3.36578, 6.17017, 86.76521]),
        ([3.57773, 3.34737, 98.57219], [3.57523, 3.34737, 98.57219]),
    ],
    "ll-shoe": [
        ([-20.0581, -5.16518, 6.99335], [-20.0578, -5.16766, 6.99335]),
        ([-13.04962, 0.00151, 9.81351], [-13.0508, 0.01338, 9.83586]),
        ([-11.39103, 14.52067, 1.02847], [-11.38853, 14.52067, 1.02847]),
    ],
    "lt-mantle": [
        ([-8.41722, -16.04874, 89.06565], [-8.41722, -16.04874, 89.06315]),
    ],
    "rl-shoe": [
        ([12.80841, -7.17319, 9.81351], [12.80841, -7.16119, 9.83451]),
        ([13.36508, 7.42979, 1.02847], [13.36258, 7.42979, 1.02847]),
        ([18.95473, -13.34054, 6.99335], [18.95405, -13.34295, 6.99335]),
    ],
    "rt-mantle": [
        ([14.16189, 2.99596, 80.36193], [14.16189, 2.99846, 80.36193]),
        ([15.62013, -5.29948, 88.20683], [15.62263, -5.29948, 88.20683]),
    ],
}


def unfold(name, solid):
    if name not in FOLDS:
        return solid
    v, f = arrays(solid)
    rounded = np.float32(np.floor(v * 1e5 + 0.5) / 1e5)
    for src, dst in FOLDS[name]:
        (i,) = np.flatnonzero((rounded == np.float32(src)).all(1))
        if np.linalg.norm(v[i] - dst) > 0.026:
            raise ValueError(("stale correction", name, src))
        v[i] = dst
    return mesh(v, f)


def sculta(stem):
    """Triangulate the concave finger curls and chevrons in their own face planes."""
    scene = scenes[stem]
    vertices = np.array(scene["vertices"])
    result = {}
    for name, loops in scene["polygons"]:
        if name in result:
            raise ValueError(f"Duplicate part {name}")
        faces = []
        for indices in loops:
            if len(indices) == 3:
                faces.append(indices)
                continue
            poly = vertices[indices]
            axis = np.cross(poly, np.roll(poly, -1, axis=0)).sum(0)
            k = int(np.argmax(abs(axis)))
            plane = poly[:, [(k + 1) % 3, (k + 2) % 3]].copy()
            if axis[k] < 0:
                plane[:, 1] *= -1
            tris = mf.triangulate([plane], 1e-9, False)
            if len(tris) != len(indices) - 2:
                raise ValueError(f"Invalid face in {name}")
            faces.extend(np.asarray(indices)[tris].tolist())
        part = weld(vertices[faces])
        if len(part.decompose()) != 1 or part.volume() <= 0:
            raise ValueError(f"Invalid solid {name}")
        result[name] = part
    return result


parts = {}


def piece(name, m, eps=0.003):
    if name in parts or not re.fullmatch(
        r"(?:hd|ct|lt|rt|la|ra|ll|rl)(?:-[a-z0-9]+)+", name
    ):
        raise ValueError(name)
    if m.status() != mf.Error.NoError or m.is_empty():
        raise ValueError((name, m.status()))
    m = m.as_original().simplify(eps)
    if m.volume() <= 0:
        raise ValueError((name, info(m)))
    q = m.decompose()
    if len(q) > 1:
        q.sort(key=lambda v: -v.volume())
        if abs(q[1].volume()) > 1.25:
            raise ValueError((name, [info(a) for a in q]))
        m = q[0]
    if name.endswith("-shoe"):
        v, f = arrays(m)
        v[v[:, 2] < 0.045, 2] = 0
        m = mesh(v, f)
    if eps > 0.003:
        m = clean(m)
        stored = weld(stored_triangles(m))
        if stored.num_tri() != m.num_tri():
            m = clean(stored)
    parts[name] = unfold(name, m)


def kept(name, m, eps=0.018):
    # Output individual connected solids. Discard only separately identified cut waste.
    q = sorted(m.decompose(), key=lambda k: -k.volume())
    if not q:
        raise ValueError(name)
    for i, p in enumerate(q):
        if i and (p.volume() < 1.25 or name.endswith("-calf") and p.volume() < 2.1):
            continue
        piece(name if not i else name + "-section" + str(i + 1), p, eps)


def front(p, a, b):
    return (
        mf.CrossSection.even_odd([p])
        .extrude(b - a)
        .rotate((90, 0, 0))
        .translate((0, b, 0))
    )


def side(p, a, b):
    return front(p, -b, -a).rotate((0, 0, 90))


def yz(c, r, L, n=16):
    return M.cylinder(L, r, quality=n, center=True).rotate((0, 90, 0)).translate(c)


def reflect(m):
    return m.mirror((1, 0, 0))


def signed(m, sg):
    return m if sg == 1 else reflect(m)


def unit(x):
    return x / np.linalg.norm(x)


def two_joints(old0, old1, new0, new1, yaw):
    # Match both pin centers, keep the transverse shape and set the facing in the joint frame.
    def frame(lo, hi, a):
        z = np.subtract(hi, lo)
        y = unit(np.cross(z, [math.cos(math.radians(a)), math.sin(math.radians(a)), 0]))
        x = unit(np.cross(y, z))
        return np.column_stack((x, y, z))

    matrix = frame(new0, new1, yaw) @ np.linalg.inv(frame(old0, old1, 0))
    return np.column_stack((matrix, np.array(new0) - matrix @ old0))


def helmet(upper):
    # Just above the sloped collar, then over the high horizontal shoulder deck.
    def mask(d):
        lower = side(
            [
                (-5.6, 89.72 + d),
                (-3.72, 89.72 + d),
                (7.79, 85.22 + d),
                (7.79, 92.7),
                (-5.6, 92.7),
            ],
            -5.68,
            5.68,
        )
        return box(-7.51, 7.51, -15.28, 8.41, 89.72 + d, 104) + lower

    head = upper ^ mask(0)
    # The molded aperture was filled with unpainted solid resin. Replace it in full depth.
    head = head - box(-5.62, 5.62, -0.53, 10.1, 91.785, 95.372)
    face = sculta("face")
    kept("hd-helmet", head, 0.012)
    for name, q in face.items():
        if name.startswith("hd-ear-"):
            piece(name + "-r", q)
            piece(name + "-l", reflect(q))
        else:
            piece(name, q)
    return upper - max((upper ^ mask(-0.074)).decompose(), key=lambda u: u.volume())


def chest(m):
    # Retain the two different rear housings. Remove the printed tubes and all their bore walls.
    core = m ^ box(-15.72, 15.72, -24, 23, 65.06, 105)
    core = helmet(core)
    for sg in (1, -1):
        core -= signed(box(6.30, 15.81, 4.37, 25, 65, 73.64), sg)
        # One plane replaces the little triangular buckle on each outer breast facet.
        wedge = box(8.79, 17.0, 1.5, 18, 76.0, 87)
        n = np.array([1.02, 1, -0.24])
        wedge = wedge.trim_by_plane(n, (19.24 - 0.24 * 82) / np.linalg.norm(n))
        core -= signed(wedge, sg)
    # Follow the flank of the breast up to the shoulder deck. On the front, split
    # the plate and both wing solids with the same tool so the original pattern continues.
    breast = box(-8.79, 8.79, 1.5, 17, 74.45, 86.67)
    center = core ^ (box(-6.58, 6.58, -24, 24, 65, 91) + breast)
    spine = box(-7.41, 7.41, -14.82, 4.19, 74.95, 85.04)
    center += spine
    kept("ct-breast", center, 0.014)
    for sg, name in [(1, "rt"), (-1, "lt")]:
        wing = (core ^ signed(box(6.69, 16.2, -25, 25, 65, 91), sg)) - breast
        kept(name + "-mantle", wing, 0.015)
    hull = sculta("hull")
    for n, q in hull.items():
        if n in ("ct-frame-grille", "ct-blade"):
            continue
        piece(n, q)
    # The exhaust outlets sit on a plate falling 0.59 Y for every 1 Z.
    for sg, k in [(1, "r"), (-1, "l")]:

        def grille(q, sg=sg):
            return signed(q.rotate((30.57, 0, 0)).translate((3.55, -17.07, 77.70)), sg)

        piece("ct-frame-intake-" + k, grille(hull["ct-frame-grille"]))
        for i, z in enumerate([-0.83, 0.50]):
            piece(
                "ct-vane-" + k + str(i),
                grille(hull["ct-blade"].translate((0, -1.39, z))),
            )
    # Keep both torso side plates coupled to the keel well behind the gun plugs.
    piece("ct-frame-crossmember", box(-9.59, 9.59, -6.3, -0.83, 69.37, 77.42))
    piece("ct-frame-neck", box(-4.13, 4.13, -10.63, 4.04, 86.7, 91.04))


def arms(m):
    right = m ^ box(17.88, 34.32, -20, 12, 70.51, 99.1)
    # Cut a narrow return into each actual edge of the guard. Preserve the cast
    # bolts and stop the last chamfer above the linkage that projects below it.
    rim = [
        (19.52, 92.17),
        (23.14, 92.81),
        (28.68, 82.57),
        (29.63, 77.14),
        (28.14, 75.01),
    ]
    for (x, z), (xx, zz) in pairwise(rim):
        nx, nz = unit(np.array([z - zz, xx - x]))
        for sy, y in [(1, -0.48), (-1, -13.36)]:
            n = np.array([nx, sy, nz])
            d = (nx * x + nz * z + sy * y - 0.42) / np.linalg.norm(n)
            trim = box(17, 35, -18, 4, 74.98, 98).trim_by_plane(n, d)
            right -= trim
    extras = sculta("arm")
    for sg, prefix, pitch, yaw in [(1, "ra", -43, -6), (-1, "la", 0, 0)]:
        kept(prefix + "-pauldron", signed(right, sg), 0.017)
        for n, q in extras.items():
            if n.startswith("ra-"):
                piece(prefix + n[2:], signed(q, sg))
            else:
                geom = q.rotate((pitch, 0, yaw)).translate((25.55, -6.82, 66.72))
                piece(prefix + "-" + n, signed(geom, sg))


def legs(m):
    # Work on the clearer right half. The 3E's hips, calves and feet are mirrored.
    base = m ^ box(-21.32, 21.32, -24, 21, 0, 64.95)
    # The angled edge avoids taking the lower inner corner off the thigh.
    mask = front(
        [
            (2.51, -1),
            (22, -1),
            (22, 62),
            (12.46, 62),
            (12.46, 59.72),
            (9.96, 59.14),
            (9.96, 56.0),
            (8.55, 55.39),
            (8.55, 51.3),
            (5.48, 47.52),
            (5.48, 44.4),
            (2.51, 43.2),
        ],
        -22,
        22,
    )
    # Belt wings extend beyond the top of the leg. Follow their underside.
    mask -= box(12.35, 22, -17, 16, 59.76, 64)
    belt = base - mask - reflect(mask)
    # Remove the two wafer-thin remnants left at the ends of the waist wings.
    for sgn in (1, -1):
        belt -= signed(box(12.29, 22, -17, 16, 58.9, 59.86), sgn)
    kept("ct-pelvis", belt, 0.018)
    right = (base ^ mask).translate((-12.66, 0, 0))
    # Trim off the printed hexagonal knee and keep the original split thigh and calf outline.
    kneeWaste = box(-6.03, 6.03, 5.79, 14.92, 28.72, 41.54)
    local = right - kneeWaste
    thigh = (local ^ box(-10, 10, -18, 15, 35.07, 61)) - yz(
        (0, -0.89, 36.36), 3.81, 19, 32
    )
    # The old lower lip lies across the new switch recess. Mill to a plane
    # inside the apron, including the lip where the printed kneecap joined it.
    thigh -= (
        box(-5.22, 4.68, -0.81, 5.72, -2.96, 2.58)
        .rotate((6.8, 0, 0))
        .translate((0, 7.17, 43.18))
    )
    calf = local ^ box(-10, 10, -18, 14, 11.31, 34.96)
    foot = right ^ box(-10, 10, -18, 21, -0.06, 11.19)
    # Molded soles were within hundredths of the bed. Machine them onto one true plane.
    v, f = arrays(foot)
    v[v[:, 2] < 0.06, 2] = 0
    foot = mesh(v, f)
    # Inverted U-shaped recess across each side, with the bottom of the cut
    # following the taper of the boot. A solid floor remains below the channel.
    shell = foot
    groove = side(
        [
            (4.60, -0.3),
            (5.31, -0.3),
            (8.03, 6.5),
            (12.50, 4.1),
            (10.55, -0.3),
            (11.26, -0.3),
            (13.39, 4.50),
            (7.65, 7.66),
        ],
        4.12,
        10.6,
    )
    for sgn in [1, -1]:
        foot -= signed(groove, sgn) - shell.translate((-0.65 * sgn, 0, 0))
        foot -= signed(box(3.49, 4.05, 14.7, 18.1, -0.38, 1.71), sgn)
    details = sculta("leg")
    hip = [0, -2.95, 54.03]
    knee = [0, -0.89, 36.36]
    ankle = [0, -0.83, 11.04]
    for sg, prefix, H, K, A, angle in [
        (
            1,
            "rl",
            [12.48, -2.95, 53.9],
            [16.33, 0.25, 36.52],
            [17.67, -4.56, 11.04],
            -15.5,
        ),
        (
            -1,
            "ll",
            [12.48, -2.95, 53.9],
            [14.61, 2.83, 36.17],
            [17.46, 3.32, 11.04],
            -6.8,
        ),
    ]:
        u = two_joints(knee, hip, K, H, angle)
        l = two_joints(ankle, knee, A, K, angle)

        def upper(b, transform=u, sign=sg):
            return signed(b.transform(transform), sign)

        def lower(b, transform=l, sign=sg):
            return signed(b.transform(transform), sign)

        def shoe(b, angle=angle, A=A, sg=sg):
            return signed(
                b.translate((0, 0.83, -11.04)).rotate((0, 0, angle)).translate(A), sg
            )

        kept(prefix + "-thigh", upper(thigh), 0.018)
        kept(prefix + "-calf", lower(calf), 0.021)
        kept(prefix + "-shoe", shoe(foot), 0.016)
        for n, q in details.items():
            move = lower
            if n.startswith("knee-"):
                q = q.rotate((-8.35, 0, 0)).translate((0, 9.72, 35.27))
                if n == "knee-wing":
                    piece(prefix + "-knee-return", move(reflect(q)))
            if n.startswith("toe-"):
                move = shoe
                q = q.rotate((-11.55, 0, 0)).translate((0, 15.95, 0))
            if n.startswith("ankle-"):
                move = shoe
            if n.startswith("thigh-"):
                move = upper
                if n == "thigh-latch":
                    q = q.translate((-2.74, 0, -0.29))
                q = q.rotate((6.8, 0, 0)).translate((0, 7.17, 43.18))
            piece(prefix + "-" + n, move(q))


def section_sweep(rows, symmetric=True):
    """Closed strip through ordered transverse profiles, two true end caps."""
    if symmetric:
        rows = [[(-x, y, z) for x, y, z in row] for row in rows[:0:-1]] + rows
    v = np.asarray(rows).reshape(-1, 3)
    m = len(rows[0])
    end = len(v) - m
    faces = []
    for i in range(0, end, m):
        for j in range(m):
            a, b = i + j, i + (j + 1) % m
            faces.extend([(a, a + m, b + m), (a, b + m, b)])
    for j in range(1, m - 1):
        faces.extend([(0, j, j + 1), (end, end + j + 1, end + j)])
    q = mesh(v, faces)
    if q.volume() <= 0:
        raise ValueError("Inverted helmet section")
    return q.as_original().simplify(0.0002)


# Right half, centre first. X,Y are the pane, DX,DY give the local offset
# out of that plane. Last three columns are sill, brow and cheek edge Z.
# The last two sections close the face against the temple behind the glass.
STATIONS = [
    (0, 6.82, 0, 1, 92.63, 93.92, 90.06),
    (0.82, 6.82, 0.21, 1, 92.63, 94.17, 90.06),
    (1.52, 6.50, 0.42, 0.91, 92.32, 94.26, 89.39),
    (2.40, 6.10, 0.42, 0.91, 92.32, 94.40, 89.39),
    (3.31, 5.69, 0.42, 0.91, 92.72, 94.54, 90.15),
    (3.88, 5.43, 0.59, 0.82, 92.79, 94.61, 90.33),
    (4.38, 4.94, 0.90, 0.5, 92.94, 94.67, 90.49),
    (4.93, 2.60, 0.97, 0.23, 93.16, 94.82, 91.38),
    (5.11, 1.83, 0.97, 0.23, 93.28, 94.87, 91.57),
    (5.32, 0.94, 0.97, 0.23, 94.68, 94.93, 91.98),
    (5.36, 0.72, 1, 0.09, 95.17, 94.95, 92.10),
    (5.23, -0.84, 1, 0, 95.27, 95.02, 92.36),
]

# The same sections, in the same order. Gap below the ridge, jaw
# projection, lower bevel height and optional recessed channel offset.
# A negative gap closes the channel inboard of the temple.
JAW = [
    (0.76, 0.38, 87.32, 0.045),
    (0.76, 0.38, 87.32, 0.045),
    (0.83, 0.31, 86.91, 0.12),
    (0.83, 0.31, 86.91, 0.18),
    (0.92, 0.24, 86.91, 0.055),
    (0.97, 0.19, 87.14, -0.015),
    (0.95, 0.17, 87.40, -0.17),
    (0.43, 0.10, 88.12, -0.25),
    (-0.20, 0.07, 88.47, -0.29),
    (-0.25, 0.01, 88.83, None),
    (-0.29, -0.03, 88.94, None),
    (-0.33, -0.08, 89.52, None),
]


def mask():
    lens, hood, ridge, duct, jaw, seat = [], [], [], [], [], []
    for i, (x, y, dx, dy, sill, brow, edge) in enumerate(STATIONS):

        def at(offset, z, x=x, y=y, dx=dx, dy=dy):
            return (x + offset * dx, y + offset * dy, z)

        flank = min(1, max(0, (x - 3.88) / 1.18))
        seat.append(at(-0.14, 0)[:2])
        if i < len(STATIONS) - 2:
            lens.append([at(-0.51, brow), at(0, brow), at(0, sill), at(-0.51, sill)])
        hood.append(
            [
                at(-0.74, 95.68),
                at(0.17, 95.68),
                at(0.17, brow + 0.19),
                at(0.045, brow + 0.065),
                at(-0.74, brow + 0.065),
            ]
        )
        # The centre projects as part of the cheek, with a short bevel at
        # each edge. A separate beak would split the plate in the front view.
        d = 0.41 - 0.22 * flank
        ridge.append(
            [
                at(-0.88, sill - 0.065),
                at(d - 0.155, sill - 0.065),
                at(d, sill - 0.22),
                at(d, edge + 0.17),
                at(d - 0.135, edge),
                at(-0.88, edge),
            ]
        )
        # The chin is retained below the cut. The raised jaw angles back
        # toward the ears and leaves one dark, bent channel below the ridge.
        gap, depth, foot, wall = JAW[i]
        top = edge - gap
        # Draft the cheeks in one direction so the front of each plate is
        # planar. The lower chamfer runs into the original chin and collar.
        outer = at(depth, top - 0.15)
        drop = outer[2] - foot
        if i < 2:
            lower = (outer[0], 7.05, foot)
        elif i <= 6:
            lower = (outer[0] - 0.105 * drop, outer[1] + 0.085 * drop, foot)
        else:
            lower = (outer[0] - 0.016 * drop, outer[1], foot)
        lx, ly, lz = lower
        chamfer = (lx - dx * 0.28, ly - dy * 0.28, lz - 0.52)
        jaw.append(
            [
                at(-0.92, top),
                at(depth - 0.12, top),
                outer,
                lower,
                chamfer,
                at(-0.92, lz - 0.52),
            ]
        )
        if wall is not None:
            duct.append(
                [
                    at(-0.75, edge + 0.39),
                    at(wall, edge + 0.39),
                    at(wall, top - 0.54),
                    at(-0.75, top - 0.54),
                ]
            )
    # A solid, recessed backer closes the aperture into the crown and nape.
    seat = [seat[k] for k in (0, 1, 5, 6, 10, 11)]
    seat[-1] = (seat[-1][0], -1.46)
    plan = seat + [(-x, y) for x, y in seat[:0:-1]]
    back = mf.CrossSection.even_odd([plan]).extrude(4.06).translate((0, 0, 91.56))
    # Overlap the channel behind the visible bend. Its return faces
    # must not weld to the centre intake during game simplification.
    centre = section_sweep(duct[:2])
    inner_return = [(x - 0.10, y - 0.01, z + 0.04) for x, y, z in duct[1]]
    channel = section_sweep([inner_return, *duct[2:]], symmetric=False)
    return (
        {
            "hd-frame-sight": back,
            "hd-glass": section_sweep(lens),
            "hd-bridge": section_sweep(ridge),
            "hd-frame-intake": centre,
            "hd-frame-cheek-r": channel,
            "hd-frame-cheek-l": channel.mirror((1, 0, 0)),
        },
        section_sweep(hood),
        section_sweep(jaw),
    )


def recut(head):
    update, hood, jaw = mask()
    q = head["hd-helmet"]
    v, f = arrays(q)
    x = v[:, 0]
    # Keep the central casting and crown intact. The two outer temple
    # shields are cast into the helmet above the sloping collar.
    temple = (v[:, 1] > -7.4) & (v[:, 2] >= 89.18) & (v[:, 2] < 95.3)
    x -= np.sign(x) * 0.60 * np.clip((np.abs(x) - 5.99) / 1.19, 0, 1) * temple
    # Recess only the casting behind the two new bends. A tiny tip at
    # this corner otherwise emerges through the chamfer from below.
    a = np.abs(x)
    corner = (a > 3.32) & (a < 3.41) & (v[:, 1] > 6.12) & (v[:, 1] < 6.20)
    corner &= (v[:, 2] > 86.74) & (v[:, 2] < 86.80)
    if corner.sum() != 5:
        raise ValueError("Unexpected temple profile")
    v[corner, 1] -= 0.34
    # Stop the cut along the line of the original swept temple, keeping
    # the edge of the printed chin immediately below the projecting plates.
    limit = mf.CrossSection.even_odd(
        [[(1.70, 88.41), (9, 88.41), (9, 92.1), (0.12, 92.1)]]
    )
    shell = mesh(v, f) - limit.extrude(12.2).rotate((90, 0, 90)).translate((-6.1, 0, 0))
    shell = (shell + hood + jaw).as_original().simplify(0.000001)
    update["hd-helmet"] = clean(shell, 0.0061)
    for n in head:
        if n.startswith("hd-ear-"):
            update[n] = head[n].translate((-0.60 if n.endswith("-r") else 0.60, 0, 0))
    return update


def build(job):
    global scenes
    scenes = job["scripts"]
    model = casting(job["prints"]["casting"])
    original = model.translate((-0.18, 0, 0)).simplify(0.004)
    chest(original)
    arms(original)
    legs(original)
    cut = {
        n: weld(stored_triangles(m))
        for n, m in parts.items()
        if n.startswith("hd-") and not n.startswith("hd-sensor-")
    }
    for name, solid in recut(cut).items():
        parts[name] = solid
    rounded = {name: stored_triangles(m) for name, m in parts.items()}
    # The gallery welds exact corners. The casting cuts left a few identical
    # vertices along the collar and chest. Give each side of a seam its own
    # corner so a detached section can leave without taking its neighbor.
    chest_points = {tuple(v) for v in rounded["ct-breast"].reshape(-1, 3)}
    helmet_points = {tuple(v) for v in rounded["hd-helmet"].reshape(-1, 3)}
    for name, contacts, axis, delta, expected in [
        ("lt-mantle", chest_points, 0, 0.001, 10),
        ("rt-mantle", chest_points | helmet_points, 0, -0.001, 8),
        ("hd-helmet", chest_points, 2, -0.001, 1),
    ]:
        points = rounded[name].reshape(-1, 3)
        shared = np.array([tuple(p) in contacts for p in points])
        if len(np.unique(points[shared], axis=0)) != expected:
            raise ValueError(f"Unexpected seam at {name}")
        points[shared, axis] += delta
    start = 1
    for name, points in sorted(rounded.items()):
        closed = weld(points)
        if (
            closed.num_tri() != len(points)
            or len(closed.decompose()) != 1
            or closed.volume() <= 0
        ):
            raise ValueError(f"Open or inverted solid {name}")
        # Keep the original face order through the final STL conversion.
        verts, indices = np.unique(points.reshape(-1, 3), axis=0, return_inverse=True)
        print("o", name)
        for vertex in verts:
            print("v", *map(float, vertex))
        for face in indices.reshape(-1, 3):
            print("f", *(face + start))
        start += len(verts)


if __name__ == "__main__":
    build(json.load(sys.stdin))
