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
    # Fuzzy loose ends break up the course edges. Fleece is brushed
    # along the wale. Keep the compact jersey loops more sharply defined.
    tip = np.maximum(0, noise(.71,2.4)-1.28)
    hair = noise(3.9,.64)*.51+noise(.9,1.38)*.49
    dye += pile*(.19*hair+.16*tip)
    strand_height = loop*(1-pile*.71)+fuzz*pile*.40+.10*pile*tip
    store(name,strand_height,dye,1.64)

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
    if name=='nylon':
        # Fine filament yarn has a smaller tonal spread than spun cotton.
        fibre = .066*noise(.68,.6)+.047*noise(1.3,6.8)+.048*noise(5.9,1.4)
        thread = .72*thread+.042*noise(.94,1.42)
    else:
        # Thick and thin sections run along the individual ends and picks.
        yarn = mask*noise(15,1.34)+(1-mask)*noise(1.5,13)
        thread *= 1+.102*yarn
        fibre += .072*yarn
    store(name,thread+fibre*.22,fibre,1.1 if name=='nylon' else 1.55)
