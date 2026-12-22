"""Drape MOA's size M track jacket from the original zipped scan in inches.

Run python3 scripts/fit-track-jacket.py ~/projects/moa-express-render/studio3d
with numpy, scipy and gltf-transform on PATH. The fit target is the MOA chart.
The studio reference informs the fall of the sleeves and collar only.
"""
import argparse
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.optimize import root
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import ConvexHull
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

shop = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("studio", type=Path)
parser.add_argument("--dest", type=Path, default=shop / "public/studio3d")
args = parser.parse_args()
chart = json.loads((shop / "lib/garment-specs.generated.json").read_text())["track-jacket"]["sizeChart"]
spec = {p["name"]: p["bySize"][chart["baseSize"]] for p in chart["poms"] if not p["_assumed"]}
length = spec["FRONT BODY LENGTH"]
chest = length - spec["ARMHOLE DROP"] - 1
sweep = spec["HEM FOLDED HEIGHT"] / 2
assert chart["baseSize"] == "M" and length == 26 and chest == 12.5

data = (args.studio / "out/track-jacket.raw.glb").read_bytes()
size = struct.unpack_from("<I", data, 12)[0]
doc = json.loads(data[20:20 + size])
blob = bytearray(data[28 + size:])
primitives = doc["meshes"][0]["primitives"]


def attribute(part, name):
    acc = doc["accessors"][part["indices"] if name == "indices" else part["attributes"][name]]
    view = doc["bufferViews"][acc["bufferView"]]
    dtype = {5126: "<f4", 5125: "<u4"}[acc["componentType"]]
    return np.frombuffer(blob, dtype, view["byteLength"] // 4, view["byteOffset"]).reshape(acc["count"], -1)


def smooth(r):
    t = np.clip(r, 0, 1)
    return t * t * (3 - 2 * t)


def drape(p, depth):
    x, y, z = p.T
    a = abs(x)
    # The front is relaxed between the armholes. Ease falls towards the
    # elastic, then returns at the shoulder. Keep the zip on the centre line.
    panel = smooth((a - 1.5) / 6.3)
    gather = smooth((y - 1) / 7)
    drop = smooth((y - 15) / 10)
    let_out = panel * (.52 + .98 * gather - 1.16 * drop)
    # Support the upper sleeve and let the forearm hang close to vertical.
    sleeve = smooth((a - 7.65) / 6.45)
    elbow = smooth((y + 3.2) / 11)
    shift = let_out * (1 - sleeve) + sleeve * (-.40 + .69*elbow + .32*drop)
    # A straighter cuff with the shirring just above it.
    wrist = smooth((a - 8) / 2) * (1 - smooth((y + 3.02 - .12*(a - 12)) / .79))
    shift += wrist * (.37 - .09 * (a - 12))
    # Stand the front edge of the collar up and bring the attached slider
    # with it. The inside back neck and the high shoulder stay in place.
    neck = smooth((y - 21.65) / 3.65) * smooth((z + 2.7) / 3.5)
    dy = neck * (1 - smooth((a - .12) / 3.5)) * 1.33
    dy -= wrist * .12*(a - 12)
    dx = np.sign(x) * shift
    # The front and back share the ease. Keep the neck opening, cuffs and
    # zipper pull clear of the depth adjustment at its endpoints.
    k = depth[0] + (depth[1] - depth[0]) * smooth((y - sweep) / (chest - sweep))
    k *= (1 - smooth((y - 13) / 12)) * (1 - .76*sleeve)
    # The shell is gathered over the elastic. Carry more of the ease
    # towards the side and back instead of bowing the centre zip.
    hem = (1 - smooth((y - 1.1)/1.35)) * (1 - smooth((a - 7.5)/.65))
    pleat = .088 * np.sin(10.6*x + .94*np.sin(2.5*x) + y*.7) * smooth((a-.66)/.94)
    pleat *= smooth((abs(z) - 1.55) / 1.8)
    dz = k * (z - 1.1) - .28*neck + hem * pleat * np.tanh(z)
    dz += .84 * smooth((y - 12)/12) + .43 * smooth((y - 11)/9) * (1 - smooth((y - 19)/6))
    return np.stack([x + dx, y + dy, z + dz], axis=1)


def bind(p):
    """Gather the sleeves continuously into the slanted wrist opening."""
    q = drape(p, fit.x)
    a, y, z = abs(q[:, 0]), q[:, 1], q[:, 2]
    side = np.sign(q[:, 0])
    # The forearm narrows as it meets the elastic. Round the irregular
    # end of the old sleeve and tuck it under the top edge of the binding.
    end = smooth((-p[:, 1] - 2.05) / .99)
    u = (a-12.02)/1.08
    v = (z-1.64)/.92
    radius = np.maximum(.001, np.hypot(u, v))
    r = np.minimum(1.42, .90*radius) / radius
    q[:, 0] = side * (a + end * (a-12.02) * (r-1))
    q[:, 2] = z + end * (z-1.64) * (r-1)
    dy = .104*(abs(q[:, 0])-12.02)
    q[:, 1] = y + smooth((-p[:, 1]-1.15)/1.9) * (-.36 + dy)
    q[:, 1] = np.maximum(q[:, 1], -3.89 + dy)
    return q


fabric = next(q for q in primitives if doc["materials"][q["material"]]["name"] == "fabric")
vertices = attribute(fabric, "POSITION").astype(float)
tri = attribute(fabric, "indices").reshape(-1, 3)
assert len(vertices) == 80504, "Source scan changed. Recheck the sleeve and body boundaries."


def section(height, cutoff):
    # The scan joins the sleeves to the torso under the arms. Cut the
    # original triangle edges at the measurement plane, exclude the arms
    # at the side folds, then measure a taut tape around the body.
    d = vertices[:, 1] - height
    f = tri[(d[tri].min(1) < 0) & (d[tri].max(1) >= 0)]
    a, b = f.ravel(), np.roll(f, 1, axis=1).ravel()
    crossing = (d[a] < 0) != (d[b] < 0)
    a, b = a[crossing], b[crossing]
    t = d[a] / (d[a] - d[b])
    inside = abs(vertices[a, 0]*(1 - t) + vertices[b, 0]*t) < cutoff
    return a[inside], b[inside], t[inside, None]


sections = [section(sweep, 7.8), section(chest, 7.78)]
target = np.array([spec["SWEEP"], spec["CHEST, 1 IN BELOW ARMHOLE"]])


def points(p, cut):
    a, b, t = cut
    return ((1-t)*p[a] + t*p[b])[:, [0, 2]]


# At the waistband measure the actual gathered perimeter. Exclude the
# lining by finding the outer closed loop on the original scan.
band = points(vertices, sections[0])
nodes, ids = np.unique(band.round(4), axis=0, return_inverse=True)
edges = ids.reshape(-1, 2)
graph = coo_matrix((np.ones(len(edges)), edges.T), shape=(len(nodes), len(nodes)))
_, labels = connected_components(graph, directed=False)
outer = labels[edges[:, 0]] == labels[ids.ravel()[band[:, 0].argmax()]]


def widths(p):
    strip = points(p, sections[0]).reshape(-1, 2, 2)[outer]
    run = np.linalg.norm(strip[:, 1] - strip[:, 0], axis=1).sum()
    return np.array([run, ConvexHull(points(p, sections[1])).area]) / 2


def remeasure(uv, src):
    # Integrate distances across and down each draped panel, using the
    # same smoothed depth grid and vertical datum as the studio scan.
    depth = np.load(args.studio / "detail/track-jacket.npz")
    half, bottom, top, ppi = depth["meta"]
    step = .2
    y, x = np.mgrid[-1:29:step, -14:14.01:step]
    grid = ((top-y)*ppi - .5, (x+half)*ppi - .5)
    query = ((src[:, 1]+1)/step, (src[:, 0]+14)/step)
    for side, sign in [("front", 1), ("back", -1)]:
        raw = map_coordinates(depth[side], grid, order=0) * sign
        weights = gaussian_filter(np.isfinite(raw).astype(float), 1.3/step)
        z = gaussian_filter(np.nan_to_num(raw), 1.3/step) / weights.clip(1.e-6)
        plane = np.stack([x, y, z], axis=2)
        model = drape(plane.reshape(-1, 3), fit.x).reshape(plane.shape)
        delta = []
        for axis in (1, 0):
            def run(p):
                return np.linalg.norm(np.diff(p, axis=axis), axis=2)
            correction = np.cumsum(run(model) - run(plane), axis=axis)
            if axis == 1:
                correction = np.pad(correction, ((0, 0), (1, 0)))
                correction -= correction[:, 70:71]
                correction *= sign
            else:
                correction = np.pad(correction, ((1, 0), (0, 0)))
                anchor = round((1 + length - 10) / step)
                correction = correction[anchor:anchor+1] - correction
            delta.append(map_coordinates(correction, query, order=1, mode="nearest"))
        colors = doc["bufferViews"][doc["accessors"][fabric["attributes"]["COLOR_0"]]["bufferView"]]
        mask = np.frombuffer(blob, np.uint8, colors["byteLength"], colors["byteOffset"]).reshape(-1, 4)
        front = (mask[:, 2] > 0) | ((mask[:, 3] == 0) & (src[:, 2] >= 0))
        on = front if sign > 0 else ~front
        uv[on] += np.stack(delta, axis=1)[on] / 64
    assert np.isfinite(uv).all() and uv.min() >= 0 and uv.max() <= 1


fit = root(lambda k: widths(drape(vertices, k)) - target, [0.2, 0.2])
assert fit.success and np.max(abs(fit.x)) < .65
print("Half sweep and chest", widths(vertices), "->", widths(drape(vertices, fit.x)), "depth", fit.x)
for part in primitives:
    pos = attribute(part, "POSITION")
    normal = attribute(part, "NORMAL")
    src = pos.astype(float)
    pos[:] = drape(src, fit.x)
    # Carry normals by the inverse transpose of the local deformation.
    eps = .001
    jac = np.stack([(drape(src+v, fit.x) - drape(src-v, fit.x))/(2*eps) for v in eps*np.eye(3)], axis=1)
    assert np.linalg.det(jac).min() > .1
    n = np.linalg.solve(jac, normal[:, :, None])[:, :, 0]
    normal[:] = n / np.linalg.norm(n, axis=1, keepdims=True)
    if part is fabric:
        pos[:] = bind(src)
        # Blend the normals into the new rolled wrist.
        end = smooth((-src[:, 1] - 2.0) / 1.05)
        radial = np.stack([pos[:, 0]-np.sign(pos[:, 0])*12.02, np.full(len(pos), -.39), pos[:, 2]-1.64], axis=1)
        radial /= np.linalg.norm(radial, axis=1, keepdims=True)
        n = normal + end[:, None] * (radial - normal)
        normal[:] = n / np.linalg.norm(n, axis=1, keepdims=True)
        uv = attribute(part, "TEXCOORD_0")
        remeasure(uv, src)
        assert np.max(abs(widths(pos) - target)) < .002
    acc = doc["accessors"][part["attributes"]["POSITION"]]
    acc.update(min=pos.min(0).tolist(), max=pos.max(0).tolist())
    assert np.isfinite(normal).all()

def add_cuffs():
    # One closed, rounded binding per wrist. The inside of the turn is
    # darker, and the green channel marks elastic for the fabric shader.
    count = 192
    a = np.linspace(0, 2*np.pi, count, endpoint=False)
    height = spec["CUFF HEIGHT"]
    radius = spec["SLEEVE OPENING RELAX"] / np.pi
    profile = [(0, -.064), (.035, -.019), (.11, 0), (.88, 0), (.97, -.012),
               (1, -.049), (1, -.115), (.94, -.15), (.08, -.15), (.01, -.108)]
    rows = len(profile)
    attrs = {k: [attribute(fabric, k).copy()] for k in ["POSITION", "NORMAL", "TEXCOORD_0"]}
    color = doc["bufferViews"][doc["accessors"][fabric["attributes"]["COLOR_0"]]["bufferView"]]
    start = color["byteOffset"]
    attrs["COLOR_0"] = [np.frombuffer(bytes(blob[start:start+color["byteLength"]]), np.uint8).reshape(-1, 4)]
    faces = [tri.copy()]
    for side in (-1, 1):
        fold = .021*np.sin(48*a + np.sin(7*a)) + .015*np.sin(23*a + side)
        ring = []
        for t, roll in profile:
            r = radius + roll + fold + .038*(t-.5)
            u = 1.08*r*np.cos(a)
            ring.append(np.stack([side*12.02 + u, -4.24 + height*t + .104*side*u + .013*np.sin(a*5),
                                  1.64 + .92*r*np.sin(a)], axis=-1))
        v = np.array(ring)
        n = np.cross(np.roll(v, -1, 0)-np.roll(v, 1, 0), np.roll(v, -1, 1)-np.roll(v, 1, 1))
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        i = np.arange(rows*count).reshape(rows, count) + sum(map(len, attrs["POSITION"]))
        j = np.roll(i, -1, 0)
        k, l = np.roll(i, -1, 1), np.roll(j, -1, 1)
        faces.append(np.stack([i,j,k,k,j,l], axis=-1).reshape(-1, 3))
        attrs["POSITION"].append(v.reshape(-1, 3))
        attrs["NORMAL"].append(n.reshape(-1, 3))
        attrs["TEXCOORD_0"].append(np.full((rows*count, 2), .5))
        colors = np.tile([220, 255, 0, 0], (rows, count, 1))
        colors[6:, :, 0] = 69
        colors[5, :, 0] = 153
        attrs["COLOR_0"].append(colors.reshape(-1, 4))
    # Replace each buffer view in place in the glTF table, then repack.
    replacements = {k: np.vstack(v).astype(v[0].dtype) for k, v in attrs.items()}
    replacements["indices"] = np.vstack(faces).reshape(-1, 1).astype("<u4")
    buffers = [blob[v["byteOffset"]:v["byteOffset"]+v["byteLength"]] for v in doc["bufferViews"]]
    for key, arr in replacements.items():
        acc = doc["accessors"][fabric["indices"] if key == "indices" else fabric["attributes"][key]]
        acc["count"] = len(arr)
        if key == "POSITION":
            acc.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        buffers[acc["bufferView"]] = arr.tobytes()
    packed = bytearray()
    for view, data in zip(doc["bufferViews"], buffers):
        view.update(byteOffset=len(packed), byteLength=len(data))
        packed.extend(data)
        packed.extend(bytes(-len(packed) % 4))
    doc["buffers"][0]["byteLength"] = len(packed)
    return packed


blob = add_cuffs()

raw = json.dumps(doc, separators=(",", ":")).encode()
raw += b" " * (-len(raw) % 4)
model = (struct.pack("<4sIIII", b"glTF", 2, 28 + len(raw) + len(blob), len(raw), 0x4E4F534A)
         + raw + struct.pack("<II", len(blob), 0x004E4942) + blob)
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "track-jacket.raw.glb"
    path.write_bytes(model)
    dest = args.dest / "models"
    dest.mkdir(exist_ok=True, parents=True)
    subprocess.run(["gltf-transform", "meshopt", str(path), str(dest / "track-jacket.glb"),
                    "--level", "high", "--quantize-position", "15", "--quantize-normal", "10",
                    "--quantize-texcoord", "15", "--quantize-color", "8"], check=True)
