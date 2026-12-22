"""Rebuild the 3D work jacket from the MOA studio scan and traced seams.

From the shop root with numpy, scipy, Pillow and gltf-transform on PATH,
run python3 scripts/finish-work-jacket.py ~/projects/moa-express-render/studio3d
after exporting the original scan with its zipper and depth maps. The source
GLB remains untouched. All coordinates below are for this mesh in inches.
"""

import argparse
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
from scipy.ndimage import gaussian_filter1d, map_coordinates
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("studio", type=Path)
parser.add_argument("--dest", type=Path, default=Path(__file__).resolve().parents[1] / "public/studio3d")
args = parser.parse_args()
H = args.studio
st = "work-jacket"
D = np.load(H / "detail/work-jacket.npz")
X, Z0, Z1, P = map(int, D["meta"])
assert (X, Z0, Z1, P) == (18, -3, 29, 56)
src = json.loads((H / "detail/lines.json").read_text())[st]
b = (H / "out/work-jacket.raw.glb").read_bytes()
jl = struct.unpack("<I", b[12:16])[0]
J = json.loads(b[20 : 20 + jl])
blob = bytearray(b[28 + jl :])
T = {5126: np.float32, 5121: np.uint8, 5125: np.uint32}
K = {"VEC3": 3, "VEC2": 2, "VEC4": 4, "SCALAR": 1}


def get(i):
    a = J["accessors"][i]
    v = J["bufferViews"][a["bufferView"]]
    return (
        np.frombuffer(
            bytes(blob[v["byteOffset"] : v["byteOffset"] + v["byteLength"]]), T[a["componentType"]]
        )
        .reshape(-1, K[a["type"]])
        .copy()
    )


prim = next(p for p in J["meshes"][0]["primitives"] if J["materials"][p["material"]]["name"] == "fabric")
A = {k: get(i) for k, i in prim["attributes"].items()}
indices = get(prim["indices"]).ravel()
p = A["POSITION"]
x, y, z = p.T
N = A["NORMAL"]
ao = A["COLOR_0"][:, 0]


def smooth(q):
    q = np.clip(q, 0, 1)
    return q * q * (3 - 2 * q)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1.0e-10)


def blend(q, norm, occlusion):
    q = q[:, None]
    N[:] = unit((1 - q) * N + q * unit(np.broadcast_to(norm, N.shape)))
    ao[:] = np.rint(ao + (occlusion - ao) * q[:, 0]).clip(0, 255)


ax = abs(x)
tri = indices.reshape(-1, 3)
# Smooth shading across the short edges left by the scan, following only
# connected triangles. Do not average a sleeve with the nearby side panel.
edges = np.concatenate((tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]))
d = np.linalg.norm(p[edges[:, 0]] - p[edges[:, 1]], axis=1)
w = np.exp(-0.5 * (d / 0.27) ** 2)
W = coo_matrix((w, edges.T), shape=(len(x), len(x))).tocsr()
W = W + W.T
norms = np.asarray(W.sum(1))[:, 0]
intensity = 0.32 + 0.35 * smooth((6 - y) / 4) + 0.11 * smooth((y - 21) / 2)
for j in range(3):
    blend(intensity, (W @ N + N * 2), (W @ ao + ao * 2.0) / (norms + 2))
# Face the neck opening from the inside, matching the tangent of the
# back panel. Transition gradually to the side walls and rolled collar.
depth = map_coordinates(D["back"], [(Z1 - y) * P - 0.5, (x + X) * P - 0.5], order=1)
inside = (np.nan_to_num(depth) + z > 0.08) & (z < 0) & (A["COLOR_0"][:, 3] < 128)
# On the inside of the neck some scan normals face the opposite way to
# the triangles themselves. Reconstruct them using area-weighted faces
# before filtering, so opposing normals cannot cancel along a triangle.
a, b0, c = p[tri].transpose(1, 0, 2)
cross = np.cross(b0 - a, c - a)
geom = np.zeros_like(p)
for t in tri.T:
    np.add.at(geom, t, cross)
geom = unit(geom)
# A few interior vertices carry the exterior print tag. Keep the print
# channels intact and classify these using depth and connected triangles.
enclosed = (W @ inside.astype(float)) > 0.82 * norms
inside |= enclosed & (np.nan_to_num(depth) + z > 0.08) & (z < -1.44) & (geom[:, 2] > 0.18)
neck = inside & (z < -1.44) & (y > 15) & (ax < 9.4)
N[neck] = geom[neck]
for _ in range(3):
    smoothed = unit(W @ N + N * 2)
    N[neck] = smoothed[neck]
shade = (
    smooth((y - 17) / 3)
    * smooth((27.35 - y) / 0.65)
    * smooth((-z - 1.45) / 0.82)
    * smooth((9.4 - ax) / 1.6)
    * inside
)
blend(shade, N, 60 + 85 * smooth((y - 21.7) / 5.7))
# Disentangle inward and outward normals on a fold trapped against the sleeve.
side = (
    smooth(1 - (np.abs(x - 9.37) - 0.17) / 0.20)
    * smooth(1 - (np.abs(y - 4.43) - 0.29) / 0.53)
    * smooth(1 - (np.abs(z + 1.61) - 0.47) / 0.65)
)
blend(side, [1.0, -0.03, 0.015], 48.0)
# Mark the reverse surface in the free green channel, from the measured
# distance to the outer layer. Ignore the neckline on the exterior.
front = map_coordinates(D["front"], [(Z1 - y) * P - 0.5, (x + X) * P - 0.5], order=1)
inset = np.minimum(np.nan_to_num(depth) + z, np.nan_to_num(front) - z)
center = smooth((9.45 - ax) / 1.1)
sleeve = smooth((ax - 10.7) / 1.2)
interior = smooth((inset - 0.043) / 0.08)
innerBody = interior * center * smooth((12 - y) / 3)
innerSleeve = interior * sleeve * smooth((5 - y) / 2)
# Let the scan folds wrap the cuff. An overlap on the *outside* can also
# sit behind the depth map, so only treat inward normals as the reverse.
axis = np.stack(
    [np.sign(x) * (14.27 - 0.26 * y - ax), -0.24 * np.ones_like(x), -z - 0.36 * y + 0.03], axis=1
)
vote = smooth(((unit(axis) * N).sum(1) + 0.04) / 0.53)
for _ in range(4):
    vote = (W @ vote + 2 * vote) / (norms + 2)
innerSleeve *= smooth((vote - 0.42) / 0.31)
backNeck = (
    inside
    * smooth((-z - 1.35) / 0.8)
    * smooth((9.1 - ax) / 1.3)
    * smooth((y - 10) / 3)
    * smooth((26.6 - y) / 0.5)
)
reverse = np.maximum(innerBody + innerSleeve, backNeck)
A["COLOR_0"][:, 1] = np.rint(255 * reverse).astype(np.uint8)
# Smooth inside the folded hem and cuffs.
toward = np.stack([-0.058 * x, -0.08 * np.ones_like(x), -np.sign(z)], axis=1)
blend(innerBody, toward, 46 + 60 * smooth((1.3 - y) / 1.5))
sdir = np.stack(
    [np.sign(x) * (14.0 - 0.28 * y - ax), -0.24 * np.ones_like(x), -z - 0.19 - 0.24 * y], axis=1
)
blend(innerSleeve, sdir, 46 + 60 * smooth((-y) / 2.0))
# Clean the rear cuff folds without ironing out the larger pleat.
q = np.where((ax > 11) & (y < 2.1) & (z < -0.55) & (vote < 0.42))[0]
region = np.where((ax > 10) & (y < 3.5) & (z < -0.33) & (vote < 0.4) & (N[:, 2] < -0.26))[0]
dist, index = cKDTree(p[region]).query(p[q], 55)
weight = np.exp(-0.5 * (dist / 0.265) ** 2)
target = unit((N[region[index]] * weight[..., None]).sum(1))
w = (
    smooth((ax[q] - 11) / 1.7)
    * smooth((2.1 - y[q]) / 1.3)
    * smooth((-z[q] - 0.55) / 0.74)
    * smooth((y[q] + 2.2) / 0.78)
)
N[q] = unit(N[q] * (1 - w[:, None]) + target * w[:, None])
av = (ao[region[index]] * weight).sum(1) / np.maximum(weight.sum(1), 1.0e-10)
ao[q] = np.rint(ao[q] + w * (av - ao[q])).clip(0, 255)
# Align the lip highlights with the real recessed pocket, including the
# bow in the opening. The cloth positions and UVs do not change.
paths = src["front"]
for k, sg in [(6, -1), (9, 1)]:
    a, bp = np.array(paths[k])[[0, -1]]
    t = np.clip((y - a[1]) / (bp[1] - a[1]), 0, 1)
    shift = np.sin(t * np.pi) ** 1.5 * (0.23 if sg < 0 else 0.20)
    dist = ax - (abs(a[0]) + (abs(bp[0]) - abs(a[0])) * t - shift)
    near = (
        smooth((0.59 - abs(dist)) / 0.32)
        * smooth((y - bp[1] + 0.05) / 0.58)
        * smooth((a[1] + 0.1 - y) / 0.42)
    )
    near *= smooth((z - 0.66) / 0.75) * (x * sg > 0)
    nr = np.stack([sg * (0.61 + 0.34 * t), -0.04 + 0.18 * t, np.ones_like(x)], axis=1)
    blend(near, nr, 240 - 8 * t)
# Seat the lower stop, teeth and slider directly on the finished cloth.
# The original depth sampler included background near the two ends.
metal = J["meshes"][0]["primitives"][1]["attributes"]["POSITION"]
m = get(metal)
zip_faces = tri[(abs(x[tri]).min(1) < 0.5) & (z[tri].max(1) > 0)]


def ray(ax, lo, hi, u, v):
    h, k = [j for j in range(3) if j != ax]
    a = p[zip_faces]
    q = (
        (a[:, :, h].min(1) <= u)
        & (a[:, :, h].max(1) >= u)
        & (a[:, :, k].min(1) <= v)
        & (a[:, :, k].max(1) >= v)
    )
    a = a[q]
    B = a[:, 0]
    T = a[:, 1] - B
    V = a[:, 2] - B
    det = T[:, h] * V[:, k] - T[:, k] * V[:, h]
    det[det == 0] = np.nan
    ab = ((u - B[:, h]) * V[:, k] - (v - B[:, k]) * V[:, h]) / det
    ac = ((v - B[:, k]) * T[:, h] - (u - B[:, h]) * T[:, k]) / det
    depth = B[:, ax] + ab * T[:, ax] + ac * V[:, ax]
    ok = (ab >= 0) & (ac >= 0) & ((ab + ac) <= 1) & (depth <= hi) & (depth >= lo)
    return np.sort(depth[ok])


samples = np.arange(0.35, 21.95, 0.04)
surface = np.array([max(ray(2, 1, 7, -0.07, h)) for h in samples])
surface = G(surface, 1.45)


def fit(verts, lift):
    verts[:, 2] += np.interp(verts[:, 1], samples, surface) - verts[:, 2].min() + lift


# Each tooth has 33 vertices, then come the slider, bridge, ring and stop
# in the order emitted by the studio zipper generator.
assert len(m) == 9558 and len(p) == 62887, "Recheck the scan and zipper topology"
for tooth in m[:-351].reshape(-1, 33, 3):
    fit(tooth, -0.013)
fit(m[-351:-270], -0.022)
fit(m[-270:-221], 0.115)
fit(m[-221:-81], 0.184)
fit(m[-81:], -0.022)
acc = J["accessors"][metal]
acc["min"] = m.min(0).tolist()
acc["max"] = m.max(0).tolist()
v = J["bufferViews"][acc["bufferView"]]
blob[v["byteOffset"] : v["byteOffset"] + v["byteLength"]] = m.tobytes()

# Restrict de-spiking to short free edges on the hem and cuff. Keep
# the outline dimensions, front and back panels, and print UVs fixed.
bodyEdge = smooth((ax - 9.04) / 0.5) * smooth((10.5 - ax) / 0.45) * smooth((1.75 - y) / 0.85)
cuffEdge = smooth((ax - 10.6) / 0.52) * smooth((2.0 - y) / 1.2)
region = np.maximum(bodyEdge, cuffEdge)
orig = p.copy()
lower = p.min(0)
upper = p.max(0)
pinned = ((p == lower) | (p == upper)).any(1)
region[pinned] = 0
# Use welded neighbours to avoid opening cracks at duplicated vertices.
xyz, first, inverse = np.unique(p, axis=0, return_index=True, return_inverse=True)
inverse = inverse.ravel()
adj = coo_matrix((np.exp(-0.5 * (d / 0.27) ** 2), inverse[edges].T), shape=(len(xyz), len(xyz))).tocsr()
adj = adj + adj.T
total = np.asarray(adj.sum(1)).clip(1e-8)
for step in [0.53, -0.33] * 6:
    xyz += step * region[first, None] * (adj @ xyz / total - xyz)
disp = xyz[inverse] - orig
disp *= np.minimum(1.0, 0.082 / np.maximum(np.linalg.norm(disp, axis=1, keepdims=True), 1e-6))
p[:] = np.clip(orig + disp, lower, upper)
assert np.array_equal(lower, p.min(0)) and np.array_equal(upper, p.max(0))

assert np.array_equal(A["TEXCOORD_0"], get(prim["attributes"]["TEXCOORD_0"]))
assert np.array_equal(A["COLOR_0"][:, 2:], get(prim["attributes"]["COLOR_0"])[:, 2:])
assert np.all(np.isfinite(N)) and np.all(np.isfinite(m))
for key in ["POSITION", "NORMAL", "COLOR_0"]:
    v = J["bufferViews"][J["accessors"][prim["attributes"][key]]["bufferView"]]
    blob[v["byteOffset"] : v["byteOffset"] + v["byteLength"]] = A[key].tobytes()
raw = json.dumps(J, separators=(",", ":")).encode()
raw += b" " * (-len(raw) % 4)

model = (
    struct.pack("<4sIIII", b"glTF", 2, 28 + len(raw) + len(blob), len(raw), 0x4E4F534A)
    + raw
    + struct.pack("<II", len(blob), 0x004E4942)
    + blob
)
lo, hi = Z0, Z1
width, height = 2 * X * P, (hi - lo) * P


def paint(side):
    front = side == "front"
    lines = [np.array(k) for k in src[side]]
    relief = np.zeros((height, width), np.float32)
    dye = np.zeros_like(relief)

    def stroke(points, rows=(), groove=0.015, tension=0.004, start=0.08, stop=0.08, shadow=1.0, mouth=False):
        # Resample at a fraction of a texel, with sub-texel stitch phase.
        p = np.array(points)
        t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        u = np.linspace(0, t[-1], int(110 * t[-1]) + 1)
        c = np.stack([np.interp(u, t, k) for k in p.T], axis=1)
        c = gaussian_filter1d(c, 3, axis=0, mode="nearest")
        tangent = np.gradient(c, axis=0)
        tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
        left = np.stack((-tangent[:, 1], tangent[:, 0]), axis=1)
        x0, y0 = p.min(0) - 0.65
        x1, y1 = p.max(0) + 0.65
        roi = np.s_[
            max(0, int((hi - y1) * P)) : min(height, int((hi - y0) * P)),
            max(0, int((x0 + X) * P)) : min(width, int((x1 + X) * P)),
        ]
        j, i = np.mgrid[roi]
        point = np.stack(((i + 0.5) / P - X, hi - (j + 0.5) / P), axis=-1)
        dist, k = cKDTree(c).query(point, distance_upper_bound=0.63)
        valid = np.isfinite(dist)
        k[~valid] = 0
        delta = point - c[k]
        e = (delta * left[k]).sum(-1)
        along = u[k] + (delta * tangent[k]).sum(-1)
        fade = valid * smooth((along + 0.02) / start) * smooth((u[-1] - along + 0.02) / stop)
        h = -groove * 1.25 * np.exp(-((e / 0.043) ** 2))
        value = -shadow * (groove / 0.016) * 0.182 * np.exp(-((e / 0.043) ** 2))
        if mouth:
            # A pair of turned lips borders the recessed pocket opening.
            edge = np.exp(-(((abs(e) - 0.138) / 0.081) ** 2))
            slit = np.exp(-((e / 0.059) ** 2))
            h += 0.041 * edge - 0.036 * slit
            value += 0.079 * edge - 0.41 * slit
        elif rows:
            roll = np.exp(-(((e - np.sign(rows[0]) * 0.124) / 0.145) ** 2))
            h += 0.019 * roll
            value += 0.037 * roll
        for row in rows:
            phase = abs((along / 0.12) % 1 - 0.5)
            d = e - row
            stitch = np.exp(-((d / 0.021) ** 2)) * (1 - smooth((phase - 0.23) / 0.245))
            h += 0.017 * stitch - 0.011 * np.exp(-((d / 0.054) ** 2))
            value += 0.30 * stitch - 0.105 * np.exp(-((d / 0.043) ** 2))
        rng = np.random.default_rng(len(points) + int(abs(x0 * 127)))
        pull = gaussian_filter1d(rng.normal(size=len(u)), 12) * 6
        h += tension * pull[k] * np.exp(-((e / 0.21) ** 2))
        relief[roi] += h * fade
        dye[roi] += value * fade

    for sign in [-1, 1]:
        right = int(sign == 1)
        if front:
            zipline = lines[right]
            stroke(np.vstack(([zipline[0, 0], 22.32], zipline)), (0,), 0.012, start=0.45)
            shoulder = lines[4 + right]
            arm = lines[2 + right]
            join = [9.43 * sign, 23.30]
            stroke(np.vstack(([4.48 * sign, 25.7], shoulder, join)), (-0.09 * sign,), start=0.39)
            stroke(
                np.vstack(
                    (
                        [9.52 * sign, 23.5],
                        arm,
                        [8.16 * sign, 15.6],
                        [8.24 * sign, 14.35],
                        [8.18 * sign, 13.07],
                    )
                ),
                (0.095 * sign, 0.31 * sign),
                0.019,
                0.005,
                0.27,
                2.92,
            )
            inner = lines[8 if right else 7]
            outer = lines[9 if right else 6]
            t = np.linspace(0, 1, len(outer))
            outer[:, 0] -= sign * np.sin(t * np.pi) ** 1.5 * (0.20 if right else 0.23)
            stroke(inner, (0.083 * sign,), 0.015, 0.002, 0.061, 0.2)
            stroke(outer, (-0.096 * sign,), 0.017, 0.003, 0.075, 0.205)
            edge = np.column_stack([np.interp(t, np.linspace(0, 1, len(inner)), q) for q in inner.T])
            stroke(0.52 * outer + 0.48 * edge, groove=0.01, start=0.18, stop=0.24, mouth=True)
            stroke([inner[0], outer[0]], (-0.08 * sign,), 0.016, 0.001, 0.045, 0.05)
            stroke([inner[-1], outer[-1]], (0.066 * sign,), 0.011, 0.001)
            hem = lines[10 + right]
            hem = (
                np.vstack(([-10.36, 1.25], hem, zipline[-1]))
                if not right
                else np.vstack((zipline[-1], hem, [10.36, 1.25]))
            )
            stroke(hem, (0.09, 0.33), 0.02, 0.006, 0.95 if not right else 0.08, 0.95 if right else 0.08)
            stroke(lines[13 + right], (0,), 0.008, 0.002, 0.47, 0.25)
            stroke(lines[15 + right], (-0.09 * sign,), 0.018, 0.007, 0.8, 0.56)
        else:
            stroke(lines[1 + right], (0.1 * sign, 0.31 * sign), 0.019, 0.005, 0.37, 0.095)
            stroke(lines[3 + right], (0.1 * sign, 0.32 * sign), 0.015, 0.004, 1.7, 1.55)
    if front:
        stroke(lines[12], (0,), 0.006, 0.002, 0.85, 0.85)
        i = (np.arange(width) + 0.5) / P - X
        j = hi - (np.arange(height) + 0.5) / P
        zipTape = (
            smooth((0.28 - abs(i + 0.07)) / 0.044)[None, :]
            * smooth((j[:, None] - 0.12) / 0.21)
            * smooth((22.19 - j[:, None]) / 0.16)
        )
        relief -= 0.028 * zipTape
        dye += zipTape * (-0.236 + 0.05 * np.sin(j[:, None] * np.pi * 28))
    else:
        stroke(lines[0], (0.1, 0.34), 0.02, 0.006, 0.16, 0.16)
        stroke(lines[5], (0.09, 0.33), 0.019, 0.006, 0.83, 0.83)
        stroke(lines[6], (0,), 0.006, 0.003, 0.92, 0.92)
    dy, dx = np.gradient(relief * P)
    return np.stack([dx * 0.5, -dy * 0.5, dye], axis=-1)


data = np.concatenate([paint(side) for side in ["front", "back"]], axis=1)
encoded = (128 + np.rint(data * 50) * 5).clip(0, 255).astype(np.uint8)

with tempfile.TemporaryDirectory() as tmp:
    raw_path = Path(tmp) / "work-jacket.raw.glb"
    raw_path.write_bytes(model)
    dest = args.dest
    (dest / "models").mkdir(exist_ok=True, parents=True)
    (dest / "detail").mkdir(exist_ok=True, parents=True)
    subprocess.run(
        [
            "gltf-transform",
            "meshopt",
            str(raw_path),
            str(dest / "models/work-jacket.glb"),
            "--level",
            "high",
            "--quantize-position",
            "15",
            "--quantize-normal",
            "10",
            "--quantize-texcoord",
            "15",
            "--quantize-color",
            "8",
        ],
        check=True,
    )
    Image.fromarray(encoded).save(dest / "detail/work-jacket.webp", lossless=True, method=5)
