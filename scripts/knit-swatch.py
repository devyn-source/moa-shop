"""Resolve the projected cotton in knit-loop.cpp into a tileable yarn field.

R/G hold two tangent-plane normal components, B the exposed surface of
the loop, A the local dye mixture. No diffuse shading or scene lighting.
Use 2560 or 2048 samples on a side, then filter at two samples per texel.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def map_fields(data, single=False):
    num = int((data.size // 2)**.5)
    if num % 2 or num * num * 2 != data.size:
        raise ValueError("Expected an even, square sample of cotton")
    z, tint = np.moveaxis(data.reshape((num, num, 2)), 2, 0)
    scale = num / (8 if single else 4)

    def average(values):
        return values.reshape(num // 2, 2, num // 2, 2).mean(axis=(1, 3))

    def blur(values, width):
        return gaussian_filter(values, max(.6, width*scale), mode='wrap')

    # Preserve the round ply underneath stray fibres. Take slopes from
    # each band separately so the cotton ends don't cast hard shadows.
    strand = blur(z, .0021)
    body = blur(z, .0108)
    arc = blur(z, .0385)
    field = .21*z + .35*strand + .34*body + .10*arc

    def slope(axis):
        value = (np.roll(field, 1, axis) - np.roll(field, -1, axis)) * (scale/2)
        return np.tanh(value * .86)

    dx, dy = slope(1), slope(0)
    length = np.sqrt(.84+dx*dx+dy*dy)
    nx = .5 + .61 * average(dx / length)
    ny = .5 + .61 * average(dy / length)
    # The reverse stitches sit behind the raised ribs. Reduce contrast
    # on deep yarn gaps, where scattered light fills in the holes.
    if single:
        face = .5+.245*np.tanh(6.9*(z-.126))
    else:
        face = .5 + .258*np.tanh(7.9*(z-.044))
    rim = .145*np.tanh(26*(z-arc)) + .174*np.tanh(52*(z-body))
    lint = .162*np.tanh(141*(z-strand))
    exposed = average(np.clip(face + rim + lint, .025, .975))
    dyed = average(np.clip(.5 + (tint-.48)*1.35, .05, .95))
    fields = np.stack([nx,ny,exposed,dyed],axis=2)
    return np.uint8(4 + 8*np.rint(np.clip((fields * 255 - 4)/8,0,31)))


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('sample',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('--single',action='store_true')
    args = cli.parse_args()
    tex = map_fields(np.fromfile(args.sample,dtype='<f4'),args.single)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    Image.fromarray(tex[::-1]).save(args.out,lossless=True,exact=True,method=5)
