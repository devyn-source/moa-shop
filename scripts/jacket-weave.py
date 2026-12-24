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
size = 384
y, x = (np.mgrid[:size, :size] + 0.5) / size
y = 1 - y  # Y points up after the WebGL texture upload.


def noise(sy, sx):
    field = gaussian_filter(rng.normal(size=x.shape), (sy, sx), mode="wrap")
    return (field - field.mean()) / field.std()


# A warp strand passes above one weft and under the next. The threads
# flatten where they meet. Modulate the two banks of yarn independently.
turn = 2 * np.pi
# Use a wider repeat to avoid lines of identical slubs when fitting
# the whole jacket on a phone. Fibre colour and height share a twist
# but vary independently along the length of each strand.
# Alternate highlights one pick apart. Both thread counts must be even
# for the crossing order to continue across the repeat boundary.
u = x * 50 + .043 * noise(6, 2) + .072 * noise(19, 14)
v = y * 36 + .035 * noise(2, 8) + .067 * noise(14, 17)
warp = .5 - .5 * np.cos(turn * u)
weft = .5 - .5 * np.cos(turn * v)
crossing = np.sin(np.pi * u) * np.sin(np.pi * v)
thread = .5 + .5 * np.tanh(crossing * 4)
fibre = noise(.44, .41)
twist = np.sin(turn * (2*u - 1.5*v + .12*noise(2,2)))
fine = .029 * twist + .041 * fibre
a, b = noise(8, .84), noise(.78, 9)
lengthwise = warp**.46 * (.82 + .18*weft + .061*a)
crosswise = weft**.52 * (.77 + .15*warp + .074*b)
height = thread*lengthwise + (1-thread)*crosswise + fine
sx = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * 1.54
sy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 1.54
norm = np.sqrt(1 + sx**2 + sy**2)
# The top strand catches a pinpoint highlight. Let the sides fall
# into a softer valley instead of outlining each yarn as a dark grid.
glint = np.maximum(0, crossing)**1.65
shade = .5 + .29*(height-height.mean()) + .42*(glint-glint.mean()) + .235*crossing
dye = .5 + .163*fibre + .051*twist + .037*a + .087*b
dye += .048*noise(1.8,4.2) + .038*noise(3.2,1.8)
packed = np.stack([0.5 + 0.5 * sx / norm, 0.5 + 0.5 * sy / norm, shade, dye], axis=-1)
output = Path(__file__).resolve().parents[1] / "public/studio3d/jacket-canvas.webp"
# A bounded palette per component compresses without WebP chroma
# subsampling, which would wipe out the thread normals.
packed = np.rint((packed - .5)*32)*8 + 128
Image.fromarray(np.clip(packed, 0, 255).astype(np.uint8)).save(
    output, lossless=True, exact=True
)
