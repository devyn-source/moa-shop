"""Generate the jacket's repeatable tangent-space canvas map.

R and G encode surface gradients. B contains shadowing between yarns and
A contains fibre tone. Frequencies are visual fits to the supplied studio
close-ups, independent of the production specification and print scale.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

rng = np.random.default_rng(101)
size = 256
y, x = (np.mgrid[:size, :size] + 0.5) / size
y = 1 - y  # Y points up after the WebGL texture upload.


def noise(sy, sx):
    field = gaussian_filter(rng.normal(size=x.shape), (sy, sx), mode="wrap")
    return (field - field.mean()) / field.std()


# A warp strand passes above one weft and under the next. The threads
# flatten where they meet. Modulate the two banks of yarn independently.
turn = 2 * np.pi
u = x * 32 + .066 * noise(5, 2) + .042 * noise(8, 15)
v = y * 26 + .043 * noise(2, 8) + .035 * noise(12, 9)
warp = .5 - .5 * np.cos(turn * u)
weft = .5 - .5 * np.cos(turn * v)
crossing = np.sin(np.pi * u) * np.sin(np.pi * v)
thread = .5 + .5 * np.tanh(crossing * 4)
twist = np.sin(turn * (16*x - 10*y + .035*noise(4,4)))
fibre = noise(0.52, 0.44)
lengthwise = warp**.48 * (.84 + .16 * weft)
crosswise = weft**.52 * (.72 + .16 * warp)
height = thread*lengthwise + (1-thread)*crosswise + .082*twist + .043*fibre
sx = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * 1.65
sy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 1.65
norm = np.sqrt(1 + sx**2 + sy**2)
shade = .5 + .62*(height-height.mean()) + .088*crossing
dye = .5 + .105 * fibre + .088 * noise(.94, 10) + .061 * noise(7, .83)
packed = np.stack([0.5 + 0.5 * sx / norm, 0.5 + 0.5 * sy / norm, shade, dye], axis=-1)
output = Path(__file__).resolve().parents[1] / "public/studio3d/jacket-canvas.webp"
Image.fromarray((np.clip(packed, 0, 1) * 255).round().astype(np.uint8)).save(
    output, lossless=True, exact=True
)
