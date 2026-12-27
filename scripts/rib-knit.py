"""Recover the 52 ribs from the fitted hat before mesh optimization.

The same out/rib-knit-beanie.knit.npz written by studio3d/prep.py
contains the original angle and each fitted ring of the folded tube.
Preserve the artwork UVs. Send a separate 4-byte coordinate per vertex
through studio-visibility.mjs for continuous knitting over the whole hat.
"""
from pathlib import Path
import sys

import numpy as np
from scipy.spatial import cKDTree


def coordinates(file, vertices):
    rings = 52
    samples = rings * 8
    with np.load(file) as source:
        # Original Z-up world to the Y-up coordinates of the glTF.
        p = source['co'][:, [0, 2, 1]].reshape(-1, samples, 3)
        p[..., 2] *= -1
        turns = source['th'].reshape(-1, samples) * (rings / (2 * np.pi))
    if np.max(abs(np.diff(turns, axis=0))) > .0001:
        raise ValueError('Original rows must be in needle order')

    # Count the yarn around the cuff return and into the crown. Using
    # world height would squash the top rows and reverse the underside.
    arc = np.linalg.norm(np.diff(p, axis=0), axis=2).cumsum(axis=0)
    length = np.vstack([np.zeros(samples), arc])
    if length.max() >= 16:
        raise ValueError('Knit length exceeds packed range')
    # Split normals can address the same stitch. Match the quantized mesh
    # in world coordinates to keep their yarn phase exactly the same.
    distance, ids = cKDTree(p.reshape(-1, 3)).query(vertices)
    if distance.max() > .001:
        raise ValueError('Mesh and fitted pattern differ')
    uv = np.column_stack((turns.ravel() % 1., length.ravel() / 16.))
    return np.rint(uv[ids] * 65535).astype('<u2')


if __name__ == '__main__':
    pattern, folder = map(Path, sys.argv[1:])
    points = np.fromfile(folder / 'mesh', dtype='<f4').reshape(-1, 6)
    coordinates(pattern, points[:, :3]).tofile(folder / 'rib')
