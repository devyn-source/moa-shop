"""Build data textures for knitted faces and shell fabrics. R and G encode
thread slope, B local shading and A fibre density. Tile sizes in studio3d.ts
are for visual sampling, not supplier specifications. Run with scipy + Pillow.
"""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

out = Path(__file__).resolve().parents[1]/'public/studio3d'
rng = np.random.default_rng(2312)
size = 384
y,x = (np.mgrid[:size,:size]+.5)/size
y = 1-y
tau = 2*np.pi

def noise(h,w):
    a = gaussian_filter(rng.normal(size=x.shape),(h,w), mode="wrap")
    return (a-a.mean())/a.std()

def store(name, surface, dye, relief):
    dx = (np.roll(surface,1,1)-np.roll(surface,-1,1))*relief
    dy = (np.roll(surface,-1,0)-np.roll(surface,1,0))*relief
    norm = np.sqrt(1+dx**2+dy**2)
    maps = np.stack([.5*dx/norm,.5*dy/norm,.48*(surface-surface.mean()),dye],-1)
    data = np.clip(np.rint(maps*32)*8+128,0,255).astype('uint8')
    Image.fromarray(data).save(out/(name+'.webp'),lossless=True,exact=True,method=5)

# Loops in adjacent courses alternate their exposed leg. Each leg curves
# toward the next row and narrows toward the tuck. Break up the repeating V.
for name,columns,rows,pile in [('jersey',30,36,.13),('fleece',26,30,.28),('wool',16,20,.47)]:
    u = columns*x+.042*noise(10,2)+.083*noise(21,12)
    v = rows*y+.049*noise(2,9)+.07*noise(9,15)
    g = u%1-.5
    phase = v - .82*np.sqrt(g*g+.001)
    leg = np.abs(g)-.25-.079*np.sin(tau*phase)
    filament = np.sin(tau*(phase*3.0+leg*4))*.032
    strand = np.maximum(0,1-(leg/.25)**2)**.46
    loop = strand*(.81-.19*np.cos(tau*phase)) + filament
    fuzz = .6*noise(.46,.48)+.30*noise(3,.55)+.16*noise(.4,3)
    dye = fuzz*.184+.075*noise(2,8)+.063*noise(12,1.2)+.04*noise(3.2,2)
    store(name,loop*(1-pile*.81)+fuzz*pile*.48,dye,1.6)

for name,cols,rows,step in [('twill',48,42,3),('canvas',46,42,2),('nylon',56,56,2)]:
    u=cols*x+.049*noise(14,4)+.035*noise(6,1)
    v=rows*y+.047*noise(3,16)+.031*noise(1,8)
    warp = np.abs(np.sin(np.pi*u))**.82
    weft = np.abs(np.sin(np.pi*v))**.94
    mask = np.tanh(4*np.sin(np.pi*u)*np.sin(np.pi*v))*.5+.5
    if step==3:
        mask = np.where((np.floor(u)-np.floor(v))%step<2,1.,0.)
        mask = gaussian_filter(mask,.86,mode='wrap')
    fibre = .11*noise(.52,.54)+.092*noise(9,.68)+.075*noise(.65,7)
    thread = mask*warp*(.8+.2*weft)+(1-mask)*weft*(.74+.26*warp)
    if step==3:
        thread+=.13*np.cos((u-v-.5)*tau/3)
    store(name,thread+fibre*.22,fibre,1.1 if name=='nylon' else 1.55)
