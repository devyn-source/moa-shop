"""Integrate strand geometry into repeating WebGL material fields.

Build textile-field.cpp with C++17. Run e.g.
    swatches jersey 3072 /tmp/studio/jersey.bin
    python3 scripts/resolve-swatch.py /tmp/studio public/studio3d jersey
R,G are tangent normal, B is the surface exposed above adjacent yarns,
and A is intrinsic fibre density. All four channels are linear data.
"""
import argparse
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

# Input columns, slope contrast, exposed face contrast, dye contrast
# and fraction of the small strands above the yarn body.
CLOTH = {
    'corduroy': (10,.186,.173,.158,.54),
    'thermal': (20,.174,.152,.153,.51),
    'blanket': (28,.144,.142,.18,.81),
    'jersey': (32,.171,.118,.142,.42),
    'fleece': (28,.139,.099,.151,.71),
    'canvas': (46,.138,.113,.146,.39),
    'jacket-canvas': (80,.132,.133,.131,.41),
    'twill': (57,.152,.121,.141,.34),
    'nylon': (108,.079,.064,.081,.19),
}


def gather(z,pitch):
    # Sample the upper horizon along eight azimuths. This reduces the
    # local exposure deep between adjacent plies without imprinting
    # a light direction into the tangent field.
    cover=np.zeros_like(z)
    for dx,dy in ((1,0),(0,1),(1,1),(-1,1)):
        for side in (-1,1):
            slope=np.zeros_like(z)
            for dist in (.107,.24,.521,.915):
                r=max(1,int(round(dist*pitch)))
                sample=np.roll(z,(side*dy*r,side*dx*r),(0,1))
                gradient=(sample-z)*(pitch/(r*(dx*dx+dy*dy)**.5))
                np.maximum(slope,gradient,out=slope)
            cover+=slope*slope/(1.+slope*slope)
    return cover/8


def resolve(sample,name,resolution):
    columns,normal,contrast,mixture,lint=CLOTH[name]
    z0=np.fromfile(sample,dtype='<f4')
    n=int(np.sqrt(z0.size//2))
    if n*n*2!=z0.size or n%resolution:
        raise ValueError('Use a square sample at a multiple of the requested resolution')
    k=n//resolution
    pitch=n/columns
    z,density=np.moveaxis(z0.reshape(n,n,2),2,0)
    def integrate(a):
        return a.reshape(resolution,k,resolution,k).mean(axis=(1,3))
    def low(a,width):
        return gaussian_filter(a,max(.59,pitch*width),mode='wrap',truncate=3.)
    def balanced(a,amount):
        t=np.tanh(.66*(a-a.mean())/max(a.std(),1.e-8))
        b=(t-t.mean())/max(t.std(),1.e-8)
        return b*amount
    # Differentiate the compressed yarn rather than the hard sides of
    # every crossing. Keep a much smaller tangent signal from stray ends.
    spun=low(z,.026)
    fibre=low(z,.011)
    bed=low(z,.077)
    core=low(z,.188)
    surface=(.071+lint*.1)*z+.238*fibre+.40*spun+.205*bed+.086*core
    cover=gather(integrate(spun),pitch/k)
    def slope(axis):
        q=(np.roll(surface,1,axis)-np.roll(surface,-1,axis))*(.5*pitch)
        return np.tanh(q*.82)
    sx,sy=slope(1),slope(0)
    mag=np.sqrt(.81+sx*sx+sy*sy)
    u=balanced(integrate(sx/mag),normal)
    v=balanced(integrate(sy/mag),normal)
    # Optical fill softens the narrowest dark valleys. The reverse of
    # each thread remains visible where the next course crosses it.
    bundle=np.tanh(4.23*(spun-core))
    strand=np.tanh(14.7*(fibre-bed))
    fly=np.tanh(24*(z-spun))
    exposure=integrate(.346*bundle+.214*strand+.19*lint*fly)
    if name=='thermal':
        # Low frequencies carry the depth of the tucked cells through
        # the mip chain, even after separate courses are too fine to see.
        exposure+=.614*integrate(low(z,.286))
    if name=='corduroy':
        # Hold the cut pile ridges in the blue channel at catalogue
        # scale, down to the point where the wales merge into a tone.
        exposure+=2.43*integrate(.86*spun+.14*bed)
    face=balanced(exposure-.53*cover,contrast)
    fibres=density+.147*lint*fly+.061*strand
    bulk=integrate(low(density,.139))
    colour=balanced(integrate(fibres)+(.73-.32*lint)*bulk,mixture)
    fields=np.stack([u,v,face,colour],axis=2)
    # Five bits per field. Keep alpha safely above zero on every device.
    return np.uint8(8*np.clip(np.rint(16+fields*32),1,31))


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('input',type=Path)
    cli.add_argument('output',type=Path)
    cli.add_argument('cloth',nargs='+',choices=sorted(CLOTH))
    cli.add_argument('--resolution',type=int,default=1024)
    args=cli.parse_args()
    args.output.mkdir(exist_ok=True,parents=True)
    for name in args.cloth:
        field=resolve(args.input/(name+'.bin'),name,args.resolution)
        out=args.output/(name+'.webp')
        Image.fromarray(field[::-1]).save(out,lossless=True,exact=True,method=5)
        print(out,out.stat().st_size,flush=True)
