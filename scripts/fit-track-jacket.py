"""Restore MOA's original draped nylon shell and fit the Kaytranada trims.

Run python3 scripts/fit-track-jacket.py --dest /tmp/track
then node scripts/studio-visibility.mjs /tmp/track/models track-jacket.
Requires the original git history, numpy, scipy and gltf-transform.
"""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path
import numpy as np
from scipy.spatial import ConvexHull
from scipy.optimize import brentq
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from studio_mesh import cloth, export_model, grid, oval, patch, smooth, teeth, unit, vec, sin, cos, pi

parser = argparse.ArgumentParser()
parser.add_argument("--dest", type=Path, required=True)
args = parser.parse_args()
with tempfile.TemporaryDirectory() as folder:
    subprocess.run(["node", Path(__file__).with_name("read-track-shell.mjs"), folder], check=True)
    data = np.fromfile(Path(folder)/"fabric.bin", "<f4").reshape(-1,12).astype(float)
    faces = np.fromfile(Path(folder)/"fabric.idx", "<u4").reshape(-1,3)


def pose(p):
    # Match the front and back outline. Ease the upper arms inward and
    # rotate the sleeve opening out slightly, leaving the torso at scale.
    x,y,z = p.T
    d = abs(x)
    arm = smooth(8.18,10.2,d)
    upper = smooth(4,17,y) * smooth(27,21,y)
    lower = smooth(7,0,y)
    cuff = smooth(-1.32,-3.05,y)
    shift = -.62*upper + lower*(.29-.83*smooth(12.,9.,d))
    tilt = cuff*(.088+.063*(d-12.))
    # Roll the stand down towards the slider. Round the shoulder turn
    # without moving the neck point or stretching the printed panel.
    drop = .59*smooth(22.9,26.9,y)*smooth(-.65,2.,z)*(1.-.79*smooth(.52,3.14,d))
    drop += .27*smooth(3.53,7.8,d)*smooth(21.,24.,y)
    shift += .112*smooth(5,10,y)*smooth(17.7,12.5,y)
    shift += .08*lower*smooth(10.,13.,d)
    shift += cuff*(.08*(d-12.)-.062*(y+3.7))
    # Ease the two elbows separately so their compression is independent.
    elbow = np.exp(-((y-6.)/4.1)**2)
    tilt += elbow*(.21*sin(.49*x)-.11*cos(z*1.5+x))
    z = z+.065*elbow*arm*sin(1.4*y+.63*x)
    return vec(x+np.sign(x)*shift*arm, y+tilt*arm-drop, z)


# Ease the sleeve into the inner side of the band. The original lower
# sleeve closed inside the ring and left an overhang at the wrist.
def gather(p):
    x,y,z = p.T
    d = abs(x)
    end = y-.104*(d-12.02)
    joint = smooth(-2.23,-3.29,end)*smooth(8.4,9.7,d)
    inner = smooth(12.24,11.1,d)
    dx = (d-12.02-.62*joint*inner)/1.595
    dz = (z-1.635)/1.355
    # Turn the last folds in under the elastic. Match the oval at the
    # seam and compress the excess progressively inside the opening.
    radius = np.maximum(.001,np.hypot(dx,dz))
    theta = np.arctan2(dz,dx)
    crinkle = .011*sin(19*theta+.55*cos(5*theta))+.009*sin(13*theta+end)
    edge = .895+.185*smooth(-3.39,-2.91,end)+crinkle
    target = edge+.076*np.tanh(3.6*(radius-.96))
    scale = 1+joint*smooth(.22,.74,radius)*(target/radius-1)
    xp = dx*scale*1.595+12.02
    return vec(np.sign(x)*xp, y+.104*(xp-d), 1.635+dz*scale*1.355)



def draped(p):
    gathered = np.where(data[:,9:10]>.5,p,gather(p))
    return pose(gathered)


# Fit in the plane of each tilted opening. Its projected front width
# alone does not tell us the relaxed half-circumference.
shop = Path(__file__).resolve().parent.parent
chart = json.loads((shop/"lib/garment-specs.generated.json").read_text())["track-jacket"]["sizeChart"]
medium = {r["name"]:r["bySize"]["M"] for r in chart["poms"] if not r.get("_assumed")}
slope = .157
cosine = 1/np.hypot(1,slope)


def wrist_frame(p):
    x,y,z = p.T
    dx,dy = abs(x)-12.2,y+3.65
    return (dx+slope*dy)*cosine, (dy-slope*dx)*cosine, z-1.635


def cuff_fit(points):
    along,up,depth = wrist_frame(points)
    # Keep the opening oval. Measure a taut tape over the outer ridges
    # and solve the depth for the relaxed measurement on the chart.
    def error(k):
        hull = ConvexHull(vec(.92*along,depth*k))
        return hull.area/2-medium["SLEEVE OPENING RELAX"]
    return brentq(error,.25,1.4), medium["CUFF HEIGHT"]/np.ptp(up)


posed = draped(data[:,:3])
fits = [cuff_fit(posed[(data[:,9]>.5)&(posed[:,0]*side>0)]) for side in [-1,1]]


def shape(p):
    q = draped(p)
    x,y,z = q.T
    a,h,d = wrist_frame(q)
    scale = np.where((x>0)[:,None],fits[1],fits[0])
    w = smooth(-.46,-2.82,y)*smooth(8.1,9.75,abs(x))
    da,dh = -.08*a*w,(scale[:,1]-1)*h*w
    return vec(x+np.sign(x)*cosine*(da-slope*dh),y+cosine*(dh+slope*da),z+(scale[:,0]-1)*d*w)


p = data[:,:3]
eps = .0001
jac = np.stack([(shape(p+e)-shape(p-e))/(2*eps) for e in np.eye(3)*eps], axis=1)
assert np.min(np.linalg.det(jac)) > 0
normal = unit(np.linalg.solve(jac, data[:,3:6,None])[:,:,0])
p = shape(p)
# At the turn-under, steer the normal round the rolled edge instead of
# carrying the creases of the concealed facing out onto the visible lip.
x,y,z = p.T
end = y+3.65-.157*(abs(x)-12.36)
joint = smooth(9.,10.1,abs(x))*smooth(.84,.48,end)*(1-data[:,9])
rim = unit(vec((x-np.sign(x)*12.2)/1.83, -.81*smooth(.85,.46,end), (z-1.635)/.96))
normal = unit(normal*(1-joint[:,None])+rim*joint[:,None])
col = data[:,8:].copy()
col[:,0] = col[:,0]*(1-joint)+.55*joint
col[:,1] *= 32/255  # elastic cuffs
# The hanging scan wraps from positive front inches to negative back
# inches over the shoulder. Interpolating across that jump reproduces
# a sliver of the chest graphic on the sleeve. Clear both print flags
# on all three corners, including the unprinted edge around the torso.
# Retain continuous normals and the original developed UVs.
uv = data[:,6:8]
# Compare with the edge in space. Flat chest triangles can themselves
# span several inches, while a wrap traverses the width in one edge.
edges = np.roll(faces, -1, axis=1)
du = abs(uv[faces,0]-uv[edges,0])
distance = np.linalg.norm(p[faces]-p[edges],axis=2)
jump = np.any(du > 2*distance+.08,axis=1)
col[np.unique(faces[jump]),2:] = 0
cloth.append((p,normal,uv,col,faces))

# Follow the centre of the original shell. Sample the front face so the
# zipper rides over the chest fold and turns back under the stand.
x,y,z = p.T
levels = np.linspace(.122,26.24,262)
strip = abs(x)<.24
depth = np.array([z[strip & (abs(y-t)<.144)].max(initial=-10) for t in levels])
valid = depth > 0
assert valid.mean() > .82
depth = np.interp(levels,levels[valid],depth[valid])
zip_z = CubicSpline(levels,gaussian_filter1d(depth,2.1,mode="nearest"))
u,v = grid(221,15)
across = .46*(u-.5)
up = .105+26.102*v
lip = .028*np.exp(-((abs(across)-.128)/.039)**2)
patch(vec(across,up,zip_z(up)+.022+lip),96,.92,vec(across,up))
rows = np.arange(.16,26.17,.061)
teeth(np.zeros_like(rows),rows,zip_z(rows)+.088)


def slider(y, direction):
    # A hollow, bevelled pull hung from a raised bridge on each slider.
    z = zip_z(y)+.137
    oval(0,y,z,.152,.213,.075,.54)
    oval(0,y+direction*.061,z+.071,.079,.144,.068,.52)
    for side in (-1,1):
        oval(side*.117,y-.517,z+.16,.023,.473,.032,.43)
    for dy,h in ((.069,.033),(.532,.126),(.967,.036)):
        oval(0,y-dy,z+.16,.133,h,.032,.45)
    oval(0,y-.049,z+.178,.043,.083,.035,.62)


slider(26.008,1)
slider(.33,-1)

# A pair of continuous cords through each side of the hem. The return
# curves through the lock. Frame the section along the local tangent.
for side in (-1,1):
    anchor = side*7.48
    bottom = -4.78 if side>0 else -4.18
    u,v = grid(88,11)
    angle = u*2*pi
    down = np.minimum(v,1-v)/.476
    turn = np.clip((v-.476)/.048,0,1)*pi
    along = np.minimum(1,down)
    centre = vec(anchor+.105*cos(turn)+side*.128*along+.046*sin(4.7*along),
                 .57+(bottom-.57)*along-.122*sin(turn), 1.04+.27*along+.13*sin(3.3*along))
    tangent = unit(np.gradient(centre,axis=0))
    right = unit(np.cross(tangent,[0,0,1]))
    out = np.cross(tangent,right)
    tube = centre+.041*(right*cos(angle)[:,:,None]+out*sin(angle)[:,:,None])
    patch(tube,80,.94,vec(u,v),wrap=True)
    cx = centre[len(v)//2,0,0]
    cz = centre[len(v)//2,0,2]
    oval(cx,bottom+.035,cz,.283,.12,.145,.68)
    oval(cx,bottom+.155,cz,.141,.073,.103,.47)
    oval(cx,bottom-.09,cz,.104,.068,.113,.7)

export_model(args.dest,"track-jacket")
