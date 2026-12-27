"""Deterministic tileable material maps in fabric space for the 3D studio.
RG hold yarn slope, B the relief across one course and A fibre density.
The scale in studio3d.ts is for shading only. Requires NumPy, SciPy, Pillow.
"""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

out = Path(__file__).resolve().parents[1]/'public/studio3d'
size = 768
y,x = (np.mgrid[:size,:size].astype('f')+.5)/size
y = 1-y
tau = 2*np.pi


def noise(h,w):
    # Adjacent tiles share values and derivatives even on a turned cuff.
    a = gaussian_filter(rng.standard_normal(x.shape, dtype='f'),(h,w),mode='wrap')
    return (a-a.mean())/a.std()


def store(name, height, density, relief):
    dx = (np.roll(height,1,1)-np.roll(height,-1,1))*relief
    dy = (np.roll(height,-1,0)-np.roll(height,1,0))*relief
    norm = np.sqrt(1+dx*dx+dy*dy)
    maps = np.stack([.5*dx/norm,.5*dy/norm,.48*(height-height.mean()),density],-1)
    # Lossless. Avoid fully transparent texels where browser decoding
    # would discard slope information in the other three channels.
    data = np.clip(np.rint(maps*32)*8+128,8,248).astype('uint8')
    Image.fromarray(data).save(out/(name+'.webp'),lossless=True,exact=True,method=5)


def yarn_skin(across,along,pitch,rows):
    # Several fibres twist together over a length of yarn. Vary the twist
    # angle gently along its length and let a few ends catch the light.
    spin = tau*(pitch*across+rows*along+.105*noise(4.,3.))
    twisted = np.sin(spin)*.66+np.sin(2.*spin+.74)*.34
    fly = np.maximum(0,noise(1.69,.71)+.33*noise(.51,.51)-1.16)
    return twisted, fly


def knit(name,columns,rows,pile):
    # The legs cross at the foot, tuck behind the preceding course
    # and widen as they emerge. The centre spacing changes with tension.
    u = columns*x+.055*noise(16,4)+.089*noise(32,24)
    v = rows*y+.044*noise(4,18)+.082*noise(17,24)
    g = u%1-.5
    phase = v-.91*np.sqrt(g*g+.001)
    offset = .069*np.sin(tau*phase)+.011*noise(6.,12.)
    leg = np.abs(g)-.249-offset
    radius = .255+.013*noise(16.,4.)
    yarn = np.clip(1.-(leg/radius)**2,0.,1.)**.48
    turn = np.cos(tau*phase)
    loop = yarn*(.795-.205*turn)
    loop = gaussian_filter(loop,.63+pile*.52,mode='wrap')
    filament, fly = yarn_skin(leg,phase,7.2,2.3)
    fuzz = .53*noise(.68,.64)+.36*noise(5.1,.91)+.21*noise(.69,5.)
    density = .16*fuzz+.059*noise(4.,17.)+.046*noise(26.,1.91)+.031*noise(7.,3.)
    comb = noise(8.,1.2)*.54+noise(1.4,2.74)*.46
    density += .052*filament+.063*fly+pile*(.16*comb+.11*fly)
    height = loop*(1.-pile*.675)+.035*filament+fuzz*(.049+.27*pile)+.052*fly
    store(name,height,density,2.38)


def woven(name,cols,rows,repeat):
    # Each end and pick has a separate diameter and twist. The crossing
    # thread rolls below its neighbour, so the diagonal floats on twill
    # remain distinct from the short crossings in plain cotton duck.
    u = cols*x+.066*noise(25.,7.)+.028*noise(11.,2.)
    v = rows*y+.058*noise(6.,33.)+.031*noise(2.,13.)
    a = u%1-.5
    b = v%1-.5
    warp = np.clip(1.-(a/(.509+.024*noise(31,5)))**2,0.,1.)**.57
    weft = np.clip(1.-(b/(.521+.029*noise(5,26)))**2,0.,1.)**.62
    if repeat==3:
        mask = ((np.floor(u)-np.floor(v))%3<2).astype('f')
        mask = gaussian_filter(mask,1.76,mode='wrap')
    else:
        mask = np.tanh(4.4*np.sin(np.pi*u)*np.sin(np.pi*v))*.5+.5
    turn = mask*warp*(.68+.32*weft)+(1-mask)*weft*(.67+.33*warp)
    if repeat==3:
        turn += .136*np.cos((u-v-.5)*tau/3)
    end = noise(32.,2.6)
    pick = noise(2.57,28.)
    thick = mask*end+(1-mask)*pick
    twist1, fly = yarn_skin(a,v,4.7,1.46)
    twist2, _ = yarn_skin(b,u,4.4,1.58)
    twist = mask*twist1+(1-mask)*twist2
    if name=='nylon':
        # Continuous filament has less loose nap and a tighter specular
        # turn. Avoid a cotton-like dark grid at the thread crossings.
        density = .058*noise(.83,.85)+.038*(noise(2.6,15.)+noise(13.,2.97))+.031*twist
        height = .59*turn+.052*thick+.026*twist+.025*noise(1.57,2.51)
        store(name,height,density,1.78)
    else:
        density = .09*noise(.76,.78)+.077*(noise(19.,1.3)+noise(1.3,16.))+.063*thick
        density += .054*twist+.058*fly
        height = turn*(1.+.078*thick)+.048*twist+.039*fly+.175*density
        store(name,height,density,2.46)


if __name__ == '__main__':
    rng = np.random.default_rng(2312)
    knit('jersey',30,36,.13)
    knit('fleece',26,30,.32)
    knit('wool',16,20,.46)
    woven('twill',48,42,3)
    woven('canvas',46,42,2)
    woven('nylon',56,56,2)
