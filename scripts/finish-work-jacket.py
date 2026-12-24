"""JKT101 studio sample. Run scripts/finish-work-jacket.py from the shop.
This builds a 3D fitting model, not production patterns. The construction
reference supplies visual contours, not new BOM entries or grading rules.
Needs numpy, scipy, Pillow, Blender and gltf-transform.
"""
from pathlib import Path
import argparse
import json
import struct
import subprocess
import tempfile
import numpy as np
from scipy.interpolate import PchipInterpolator as curve, CubicSpline
from scipy.optimize import brentq
from scipy.ndimage import gaussian_filter1d, map_coordinates
from scipy.spatial import cKDTree
from PIL import Image

shop = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--blender", default="/Applications/Blender.app/Contents/MacOS/Blender")
parser.add_argument("--samples",type=int,default=80)
parser.add_argument("--dest", type=Path, default=shop/"public/studio3d")
args = parser.parse_args()
chart = json.loads((shop/"lib/garment-specs.generated.json").read_text())["work-jacket"]["sizeChart"]
spec = {q["name"]: q["bySize"]["M"] for q in chart["poms"] if not q["_assumed"]}
hps = spec["FRONT BODY LENGTH, FROM HPS"]
assert hps == 27.25 and spec["SHOULDER WIDTH"] == 18.75
sin, cos, pi = np.sin, np.cos, np.pi
cloth, hardware = [], []


def vec(*args):
    return np.stack(np.broadcast_arrays(*args), -1)


def smooth(a, b, t):
    q = np.clip((t-a)/(b-a), 0, 1)
    return q*q*(3-2*q)


def bell(q):
    return np.exp(-q*q)


def unit(q):
    return q / np.maximum(1e-9, np.linalg.norm(q, axis=-1, keepdims=True))


def grid(rows, cols):
    return np.meshgrid(np.linspace(0, 1, cols), np.linspace(0, 1, rows))


def patch(p, kind=0, ao=1, uv=None, print_side=0, flip=False, metal=False, wrap=False):
    """Regular pattern grid. Vertex channels are shade, panel, front, back."""
    n, w, _ = p.shape
    a = np.arange(n*w).reshape(n, w)[:-1, :-1]
    faces = np.stack([a,a+1,a+w,a+1,a+w+1,a+w],-1).reshape(-1,3)
    if flip:
        faces = faces[:, ::-1]
    normal = np.cross(np.gradient(p,axis=1),np.gradient(p,axis=0))
    if wrap:
        normal[:,0] = normal[:,-1] = (normal[:,0]+normal[:,-1])*.5
    normal = unit(normal)*(-1 if flip else 1)
    if uv is None:
        uv = np.zeros((n,w,2))
    col = vec(np.broadcast_to(ao,(n,w)),kind/255, float(print_side==1),float(print_side==-1))
    if metal:
        # Bake the occlusion inside the rolled rim and between teeth
        # into linear colour. The renderer supplies the brass finish.
        col[:, :, 1:3] = col[:, :, :1]
        col[:, :, 3] = 1
    batch = hardware if metal else cloth
    batch.append((p.reshape(-1,3),normal.reshape(-1,3),uv.reshape(-1,2),col.reshape(-1,4),faces))


# The front and back turn into the side seam. Solve panel depth from
# the chart at each tape station, independently of the front outline.
width = curve([-1,0,2,8,14,19,23,25.2,26,27.5],
              [9.98,10.05,10.14,10.23,10.15,9.80,9.51,9.375,9.1,8.85])
hem = spec["HEM HEIGHT"]
chest = hps-spec["ARMHOLE"]-1
waist = chest-6


def turn(x):
    return np.sqrt(np.maximum(0,1-abs(x)**2.68))


neck = spec["COLLAR WIDTH"]/2


# The raised fold beside the collar turns into a straight shoulder
# before it rounds over the upper arm. HPS stays on the neck seam.
shoulder_line = curve([neck,4.4,5.2,6.,7.1,8.,8.8,9.4,10.2],
                      [hps,27.47,27.25,26.97,26.48,25.98,25.46,24.8,24.])


def top(x, side):
    a = abs(x)
    opening = spec["FRONT NECK DROP" if side==1 else "BACK NECK DROP"]
    return np.where(a < neck, hps - opening*np.sqrt(np.maximum(0,1-(a/neck)**2)),
                    shoulder_line(np.maximum(a,neck)))


def crimp(x,y,origin,angle,length,size):
    u,v = x-origin[0],y-origin[1]
    t = (u*cos(angle)+v*sin(angle))/length
    s = (v*cos(angle)-u*sin(angle))/size
    return bell(t)*bell(s+.32*t*t)


def panel(x,y,side,depth_override=None):
    a = abs(x)
    # Shoulder folds round to a closed seam. The neckline stays open.
    fall = np.maximum(0,top(x,side)-y)
    rounding = np.sqrt(np.clip(1-np.exp(-fall*.88),0,1))
    rise = smooth(2.85,3.53,a) if side==1 else smooth(2.32,3.12,a)
    z = (depth(y) if depth_override is None else depth_override)*turn(x/width(y))*(1+(rounding-1)*rise)
    # Broad panels hang between fixed points. Small folds fan away from
    # the shoulder seam, the pocket corners and the stiff hem. Leave the
    # unsupported centre calm. The two sides carry different tension.
    hand = np.sign(x)
    d = .068*sin(.71*x-.12*y+side) + .044*sin(x*1.17+.28*y+side)
    stretch = a + .04*(y-17) + hand*.16 + .14*sin(y*.36+hand)
    d += .146*crimp(a,y,(5.3,13.2),1.34-.13*hand,8.3,1.08)
    d -= .105*crimp(a,y,(4.46,15.1),1.31-.145*hand,6.8,.92)
    d += .15*crimp(a,y,(8.22,17.4),1.58+.05*hand,7.1,.84)
    d += .143*bell((stretch-7.53)/.74)*bell((y-16)/8)
    d -= .18*bell((stretch-8.32)/.45)*bell((y-18)/4.15)
    d -= .084*crimp(a,y,(8.36,21.7),1.41+hand*.21,3.2,.32)
    d += .115*crimp(a,y,(6.46,23),1.23+hand*.12,2.93,.48)
    d -= .138*crimp(a,y,(5.89,23.23),1.26+hand*.09,3.6,.33)
    d += .054*crimp(a,y,(5.34,24.2),1.18+hand*.24,1.53,.29)
    if side < 0:
        d += .169*crimp(x,y,(1.76,12.46),1.90,10.,1.79)
        d -= .131*crimp(x,y,(-.2,10.25),1.83,9.,1.46)
        d += .075*crimp(x,y,(-5.71,12.25),1.37,8.,.88)
        d -= .116*crimp(x,y,(-6.69,11.4),1.48,7.,.46)
    d += .069*crimp(a,y,(2.6,4.3+.6*hand),1.72-.26*hand,3.1,.31)
    d -= .062*crimp(a,y,(2.14,5.1+.6*hand),1.66-.22*hand,3.4,.33)
    d -= .098*crimp(a,y,(4.52,5.4+hand),1.90+hand*.16,4.5,.48)
    d += .126*crimp(a,y,(5.12,5+hand*.59),2.04+hand*.26,3.9,.79)
    d += .082*crimp(a,y,(7.25,4.58+.68*hand),2.84+hand*.08,3,.54)
    d -= .064*crimp(a,y,(6.84,3.9+.68*hand),2.79+hand*.12,2.32,.33)
    # The body eases into the band, with fine gathering at either end.
    gather = x + .073*sin(x*3.42+side) + (y-hem)*(.16*sin(x*1.23)+.08)
    ease = .32+.63*bell((a-8.2)/1.64)+.5*bell((a-1.82)/1.17)
    d += ease*(.032*sin(4.07*gather+side)+.018*sin(7.26*gather+.6*side))*bell((y-hem-.4)/.86)
    d += .028*sin(1.6*x+7.5*y+sin(x*3))*bell((y-1)/1.18)*smooth(2,8,a)
    d += .058*bell((y-hem-.27)/.26)-.052*bell((y-hem)/.09)-.058*bell(y/.072)
    d *= smooth(0,.95,fall+1-rise)*smooth(1,.94,a/width(y))
    if side==1:
        d *= .15+.85*smooth(.48,2,a)
    # Local pull where the fabric is restrained by the pocket ends.
    if side==1:
        d += .043*crimp(x,y,(2.34,17.31),2.16,1.1,.18)
        d -= .038*crimp(x,y,(8.21,17.57),1.12,1.13,.25)
        d += .033*crimp(x,y,(7.9,18.13),.26,1.34,.29)
        d += .062*crimp(a,y,(4.79,9.94),1.57,2.1,.32)
        d -= .065*crimp(a,y,(8.99,6.54),2.34,.91,.32)
        d += .036*crimp(a,y,(8.51,6.19),2.89,1.26,.18)
        d += .038*crimp(a,y,(8.81,7.36),1.92,1.19,.23)
        d -= .059*crimp(a,y,(5.12,9.93),1.42,2.19,.28)
        d += .042*sin(x*4.31+.3*sin(2*x+.75*y))*bell((a-1.62)/.95)*bell((y-4.7)/5)
    # The shoulder pulls out from the neck while the armpit pulls down.
    d += .115*crimp(a,y,(7.59,21.9+.13*hand),1.87+.08*hand,3.37,.37)
    d -= .082*crimp(a,y,(7.97,21.85+.11*hand),1.89+.07*hand,3.11,.24)
    d += .084*crimp(a,y,(6.98,15.88),.91-.12*hand,3.02,.38)
    d -= .069*crimp(a,y,(6.75,15.93),.88-.09*hand,2.71,.26)
    d += .032*sin(5.1*x+.46*y+.54*sin(x+.8*y))*bell((a-7.4)/2)*bell((y-23.5)/2.7)
    d += .014*sin(x*7+side+sin(y*3.3))*bell((fall-.6)/.8)
    # The lower zip bows just slightly with the turned tape.
    if side==1:
        d += (.041*sin(y*2.1+1)+.022*cos(y*3.42))*bell((y-2.2)/3.2)*bell(x/1.54)
    # The canvas hangs straight in the studio pose.
    # Keep short compression folds at the seam, leaving the back clear.
    d *= 1 - (.39 if side==1 else .57)*smooth(2.5,5,y)*smooth(26,23,y)
    # Bias tension from the pocket ends runs into the turned hem. Keep
    # the two hands unequal even when the pocket patterns are mirrored.
    if side == 1:
        d += .069*crimp(a,y,(5.09,8.31+.61*hand),2.17+.26*hand,2.43,.43)
        d -= .054*crimp(a,y,(5.54,8.22+.56*hand),2.19+.21*hand,1.96,.34)
        d += .052*crimp(x,y,(-2.38,12.35),1.37,5.16,.63)
        d -= .047*crimp(x,y,(2.44,16.36),2.08,1.51,.28)
    d += .028*sin(3.14*x+1.6*sin(x*1.72+y*.42)+side)*bell((y-1.86)/1.57)*smooth(10,8,a)
    # Pitch the upper back slightly forward and release the front below
    # the waist. A rigid centreline made the zip hang like a straight rod.
    bias = -.28*bell((y-10.8)/6.8) + .19*bell((y-3.9)/3.4)
    # Carry the roll of the shoulder beyond the last chest fold.
    roll = smooth(14.1,20.7,y)*smooth(6.45,9.49,a)*rounding
    return side*(z+d*smooth(0,.055,fall+1-rise)+.96*roll) + bias


# Refit over the actual folds. Include the entire cross-section, including
# the return at each side. Measure on precisely the ring samples we export.
def fitted_radius(station, tape):
    x = width(station)*sin(np.linspace(-pi/2,pi/2,157))
    def error(r):
        return sum(np.hypot(np.diff(x), np.diff(panel(x,station,s,r))).sum()
                   for s in (1,-1))-tape
    return brentq(error,.15,8)


radii = [fitted_radius(0,spec["SWEEP"]),fitted_radius(waist,spec["WAIST, 7 IN BELOW ARMHOLE"]),
         fitted_radius(chest,spec["CHEST, 1 IN BELOW ARMHOLE"])]
# A twice-continuous drape through the measured stations avoids a band
# of changing curvature across the chest in grazing light.
depth = CubicSpline([0,2.25,waist,chest,20,24,27.5,30],
                    [radii[0],radii[0]+.35,radii[1],radii[2],4.12,3.11,2.04,1.8],
                    bc_type=((1,.034),"natural"))


def arc(q, axis):
    ds = np.linalg.norm(np.diff(q,axis=axis),axis=-1)
    return np.cumsum(np.pad(ds, ((1,0),(0,0)) if axis==0 else ((0,0),(1,0))),axis=axis)


# Open the shell along two meridians and loft the sleeve heads directly
# from those edges. The old floating tube intersected the upper shell.
join_y = 19.50
cut = 59
bodies = {}
for side in (1,-1):
    u,v = grid(135,157)
    v[1] = .08/28
    for station in (hem,waist,chest,join_y):
        v[np.argmin(abs(v[:,0]*28-station))] = station/28
    # Tighten the last rows around the shoulder roll so the front and back
    # meet tangentially under the sleeve head, even in profile.
    extra = 1 - np.array([.045,.14,.30,.55,.80,1.5,2.5,3.5,4.5])/134
    u,v = np.meshgrid(u[0],np.sort(np.r_[v[:,0],extra]))
    ux = sin((u-.5)*pi)
    hi = top(ux*9.375,side)
    for j in range(7):
        hi = top(ux*width(hi),side)
    # Below the collar the rows are horizontal for the artwork datum.
    y = v*28 - smooth(join_y,28,28*v)*(28-hi)
    join_row = np.argmin(abs(v[:,0]*28-join_y))
    x = width(y)*ux
    z = panel(x,y,side)
    # Turn up under the collar without an overlapping rectangular facing.
    if side == 1:
        y += (.36+.48*abs(x))*smooth(2.65,.93,abs(x))*smooth(21.34,22.75,y)
    else:
        # Keep the turned neck edge behind the stand at each shoulder.
        turnback = smooth(2.15,2.63,abs(x))*smooth(3.44,2.75,abs(x))
        z -= .24*turnback*smooth(25.84,26.63,y)
        # The back neck allowance rolls up inside the folded collar.
        # Keep the measured neckline as the foot of this turn. Without
        # it the stand is exposed on either side of the locker loop.
        roll = smooth(23.91,26.46,y)*smooth(4.16,3.31,abs(x))
        z += roll*(-2.16+.025*x*x-z)
        y += roll*(27.61-top(x,side))
    pos = vec(x,y,z)
    # Across-panel tape lengths. Vertical print inches count down from
    # HPS on the smooth drape. Preserve the existing centre-back reversal.
    run = arc(pos,1)
    run -= run[:,78:79]
    rise = arc(pos,0)
    at = np.argmin(abs(y[:,78]-(hps-10)))
    down = hps-y[at:at+1] + rise[at:at+1]-rise
    ao = .99 - .14*bell((abs(x)-9.47)/.66)*bell((y-16)/7)*smooth(join_y,17.35,y)
    if side==1:
        ao -= .38*bell((x/3.8))*bell((y-24)/2.3)
    ao -= .10*bell((y-hem)/.16)
    # Body print coordinates stop at the fold. Keep full measured rings
    # below it and both of the original sleeve attachment edges above.
    uv = vec(side*run,down)
    # Insert the pressed edges between two existing meridians.
    # Each strip shares its first and last column with the shell.
    # The back doubles back on itself inside the action pleat.
    fixed = 54
    base = np.argmin(abs(y[:,78]-14.41))
    patch(pos[:base+1],0,ao[:base+1],uv[:base+1],side,flip=side<0)
    foot = cloth[-1][1].reshape(pos[:base+1].shape)[-1]
    mid = np.s_[base:join_row+1,78-fixed:79+fixed]
    patch(pos[mid],0,ao[mid],uv[mid],side,flip=side<0)
    centre_normals = cloth[-1][1].reshape(pos[mid].shape)
    foot[78-fixed:79+fixed] = centre_normals[0] = unit(foot[78-fixed:79+fixed]+centre_normals[0])
    wing_normals = {}
    for sign in (1,-1):
        edge = np.s_[base:join_row+1,78+cut:] if sign==1 else np.s_[base:join_row+1,:79-cut]
        patch(pos[edge],0,ao[edge],uv[edge],side,flip=side<0)
        wing = cloth[-1][1].reshape(pos[edge].shape)
        wing_normals[sign] = wing[:,0 if sign==1 else -1]
        foot[edge[1]] = wing[0] = unit(foot[edge[1]]+wing[0])
    # The sleeve joins the outside of the pleat at the last column.
    region = np.s_[join_row:,78-fixed:79+fixed]
    patch(pos[region],0,ao[region],uv[region],side,flip=side<0)
    upper = cloth[-1][1].reshape(pos[region].shape)
    centre_normals[-1] = upper[0] = unit(centre_normals[-1]+upper[0])
    upper_normals = np.empty((len(upper),2,3))
    for hand in (-1,1):
        i,j = 78+hand*fixed,78+hand*cut
        inner,outer = pos[base:,i],pos[base:,j]
        height = outer[:,1]
        left = 0 if hand<0 else -1
        # The lip is pressed into the body at the underarm.
        # Roll it round the shoulder to the matching front edge.
        f = smooth(height[0],16.82,height)
        x_tip = np.interp(height,[15.6,17.35,20.5,23.65,25.38],[9.78,9.68,9.52,9.23,8.85])
        z0 = side*inner[:,2]
        z1 = side*outer[:,2]
        # Follow the roll of the back panel past the natural armhole.
        z_tip = z0 + .17 - .49*smooth(18.38,23.9,height) - .70*smooth(19.27,15.32,height)
        z_tip += .032*sin(height*1.36+hand)*smooth(25,23,height)
        if side < 0:
            # Ease along the arc of the shoulder. Near the crown a tiny
            # change in height covers a large distance across the panel.
            f *= smooth(0,1.75,z1)
            # Carry the outside lip clear of the sleeve cap, then press
            # the lower end into the armhole below the last stitch.
            z_tip += .144*smooth(21.3,24.15,height) - .099*bell((height-17.84)/.88)
            minimum = z1 + .091 + .052*smooth(17.42,20,height) - .064*smooth(21.3,24.75,height)
            z_tip = .5*(z_tip + minimum + np.hypot(z_tip-minimum, .071))
        else:
            f *= smooth(25.37,24.2,height)
        # 3D cross section. A returned seam encloses the gusset,
        # with an open recess between it and the lower sleeve panel.
        sx = hand*inner[:,0]
        d = x_tip-sx
        dx = np.array([0,.16,.31,.47,.60,.70,.78,.85,.90,.935,.966,.988,1.,.996,.969,.905,.75,.55,.47,.5,.72,1.])
        h = np.array([0,.17,.34,.5,.64,.76,.855,.93,.977,1,1.01,.99,.90,.755,.65,.59,.55,.49,.4,.28,.13,0])
        a = sx[:,None] + d[:,None]*dx
        zz = z0[:,None] + (z_tip-z0)[:,None]*h
        zz += np.array([0,0,.008,.019,.042,.053,.046,.031,.01,0,-.015,-.046,-.089,-.127,-.153,-.165,-.18,-.188,-.20,-.17,-.11,0])
        # The turn finishes against the existing sleeve root.
        a[:,-3:] += (hand*outer[:,0]-x_tip)[:,None]*np.array([.25,.69,1])
        zz[:,-5:] += (z1-z0)[:,None]*np.array([.06,.22,.6,.93,1])
        if side < 0:
            # As the body turns in under the arm the depth gradient
            # reverses. Keep the return behind the lip on that turn.
            lip = zz[:,12]-z1
            span = a[:,12]-hand*outer[:,0]
            a[:,13:21] = hand*outer[:,:1] + span[:,None]*np.array([.994,.94,.825,.575,.25,-.032,-.183,-.119])
            zz[:,13:21] = z1[:,None] + lip[:,None]*np.array([.823,.685,.61,.585,.55,.475,.29,.077])
        # Keep the points where the base and shoulder meet the
        # original shell, including the five pinned divisions.
        u = np.interp(np.arange(len(dx)),[0,4,8,13,17,21],np.linspace(0,1,cut-fixed+1))[None,:]
        roll = vec(hand*a,inner[:,1:2]*(1-u)+outer[:,1:2]*u,side*zz)
        # Ease the fold into that side seam without a projecting tail.
        natural = np.stack([np.column_stack([np.interp(u[0],np.linspace(0,1,cut-fixed+1),q) for q in row.T])
                            for row in pos[base:,i+hand*np.arange(cut-fixed+1)]])
        band = natural + f[:,None,None]*(roll-natural)
        band[:,0],band[:,-1] = inner,outer
        start = ao[base:,i,None]*(1-u)+ao[base:,j,None]*u
        shade = start*(1-f[:,None]) + f[:,None]*(1-.55*smooth(11,15,np.arange(len(dx)))[None,:])
        across = a-x_tip[:,None]
        if side < 0:
            # Unwrap around the lip so the topstitch is sewn just once.
            across[:,13:] = abs(across[:,13:])
        fold_uv = vec(across,height[:,None])
        patch(band,48 if side<0 else 16,shade,fold_uv,flip=hand*side<0)
        bn = cloth[-1][1].reshape(band.shape)
        for section,matched in ((bn[:join_row-base+1,0],centre_normals[:,left]),(bn[join_row-base:,0],upper[:,left])):
            section[:] = matched[:] = unit(section+matched)
        if side < 0:
            edge_normals = bn[:join_row-base+1,-1]
            edge_normals[:] = wing_normals[hand][:] = unit(edge_normals + wing_normals[hand])
        upper_normals[:,left] = bn[join_row-base:,-1]
    bodies[side] = pos, upper_normals
    region = np.s_[join_row:,78-cut:79+cut]
    # Dark turned hem edge and reverse. No art on the lining.
    lin = pos.copy()
    lin[:,:,2] *= .952 - .27*smooth(24.62,26.28,y)*smooth(2.52,3.21,abs(x))
    lin[:,:,0] *= .988
    if side == -1:
        # Ease the continuous lining towards the inner neck binding.
        # A stand-alone rectangular facing left exposed edges on orbit.
        mix = smooth(22.2,26.1,y)*smooth(4.5,2.1,abs(x))
        neck_z = -1.96 + .081*x*x + .18*(y-26.2)
        neck_z -= .43*smooth(26.,26.56,y)
        lin[:,:,2] += mix*(neck_z-lin[:,:,2])
        # The lining follows the inside of the new return all the
        # way up. Its old independent curve came through the back.
        lin[:,:,2] += smooth(24.6,25.75,y)*smooth(3.25,2.47,abs(x))*(
            np.maximum(lin[:,:,2],z+.134)-lin[:,:,2])
    patch(lin[np.r_[np.arange(0,join_row,2),join_row],::2],96,.46,flip=side>0)
    patch(lin[region],96,.46,flip=side>0)
    patch(np.stack([pos[0],lin[0]]),96,.54,flip=side<0)
    patch(np.stack([pos[region][-1],lin[region][-1]]),96,.60,flip=side>0)

# Silhouette samples from the front and back photographs, aligned
# at the collar and hem. These guide the pose only. The sleeve tape,
# bicep and cuff measurements still come from the size chart.
crown_y = 22.36
outline = curve([-4,-1.65,0,2,4,7,10,14,17,join_y,21,22,22.75,23.5,24,24.5,25,25.5,26],
                [18.26,17.86,17.55,17.03,16.52,15.64,14.83,13.78,12.92,12.16,11.67,
                 11.39,11.08,10.62,10.21,9.76,9.24,8.80,8.])
inset = curve([-4,-3.1,0,2.4,5,8,14,19,23,25,26.5],[13.45,12.97,10.64,9.46,9.07,8.4,6.35,5.56,6.98,7.24,7.29])
cuff = spec["SLEEVE CUFF HEIGHT"]
sleeve_length = spec["SLEEVE LENGTH"]
arm_pitch = 1.37  # bicep station in sleeve UV space
underarm = sleeve_length - 2*arm_pitch
bicep = underarm-1
sleeves = {}


def shoulder_fold(x,y):
    # Shallow relief on the sleeve underneath the rolled shell edge.
    drop = 25.4-y
    dist = abs(x)-(8.58 + .18*drop - .006*drop**2)
    weight = smooth(18.85,19.78,y)*smooth(25.61,24.45,y)
    rise = .03864*bell((dist+.265)/.36)-.04305*bell((dist-.178)/.28)
    return weight*rise


def fit_ring(x,y,z,station,target):
    # Preserve the measured outline. Only change the depth of the tube.
    def error(k):
        ring = vec(x[station],y[station],z[station]*k)
        return np.linalg.norm(np.diff(ring,axis=0),axis=1).sum()-target
    return brentq(error,.02,2.5)



for side in (-1,1):
    rows = 92
    u,v = grid(rows,77)
    theta = 2*pi*u
    h = (join_y+2.44)*v
    bicep_row = np.argmin(abs(h[:,0]-bicep))
    h[bicep_row] = bicep
    y = h-2.44 + (.84*cos(theta)+.017*sin(3*theta))*smooth(8,0,h)
    # The inside eases over the cuff while the outer edge hangs straight.
    a = outline(y) - .042*smooth(15,0,h)
    b = inset(y) - .070*smooth(12,0,h)
    centre = (a+b)*.5
    w = (a-b)*.5
    tube = 1.32 + .85*smooth(0,8,h) + .59*smooth(9,19,h)
    t = sin(theta)
    # Cloth collapses into a few crescent folds at the elbow and cuff.
    # Localize compression on the inside instead of corrugating the tube.
    across = cos(theta)
    def crease(origin, pitch, radius, bow, centre, span):
        line = origin + pitch*across + bow*across**2 + .38*t + .17*t*across
        s = (h-line)/radius
        return (bell(s)-.72*bell((s+1.23)/.64))*bell((across-centre)/span)
    pull = .067*sin(6*theta+.11*h+.5*side)*bell((h-17)/8)
    pull += .155*sin(7*theta+.29*h+side)*bell((h-19)/6)
    pull += .096*crease(12.33+.9*side,-2.39*side,1.3,.67,.73,.59)
    pull -= .077*bell((across-.46+.206*sin(.23*h+side))/.24)*bell((h-15)/4.5)
    pull += .093*crease(9.66,2*side,.69,-.18,-.21,.69)
    pull -= .085*bell((across+.29+.079*sin(.46*h+side))/.165)*bell((h-17)/5.2)
    if side>0:
        pull += .195*crease(5.15,1.34,.71,-.43,.19,.84)
        pull += .127*crease(7.5,2.13,.93,.46,-.29,.71)
        pull += .15*crease(9.59,-2.51,1.05,.83,.67,.45)
        pull += .072*crease(3.86,.63,.4,-.33,.61,.64)
    else:
        pull += .13*crease(5.69,.91,.65,.29,-.17,.61)
        pull += .148*crease(7.44,-1.47,.89,.63,.44,.62)
        pull += .145*crease(9.42,2.28,1.2,.29,-.53,.72)
        pull += .081*crease(4.42,-.93,.52,-.41,.33,.82)
    pull += .055*sin(7*theta+.45*h+side)*bell((h-4.25)/3.48)
    pull += .039*sin(h*5.3+2.1*across+side)*bell((h-2.9)/1.83)
    pull += .059*sin(6*theta+1.48*h+side)*bell((h-3.29)/1.87)
    pull += .046*sin(12*theta+.57*h+side)*bell((h-22.8)/2.72)
    # The face bows over the wrist, while the back edge rises to
    # meet the folded vent on the underside. Blend across the outside
    # crease to preserve the tape length along the outer arm.
    # The cuff seam dips across the front, then sweeps up towards the
    # inner vent. Keep the outside edge pinned at the tape station.
    front_cup = (1.21*t*t - .68*(1-across) + .52*across*t*t
                 + .27*bell((across+.25)/.48)*t*t)*smooth(7,2.2,h)
    vent_side = smooth(-.03,-.38,t)
    back_cup = np.interp(across,[-1,-.8,-.60,-.35,0,.35,.62,.86,1],
                          [-3.33,-3.16,-2.92,-2.35,-1.31,-.19,.64,1.16,1.33])
    back_cup *= np.minimum(h/4.72,1)*smooth(9.4,5.2,h)
    cup = front_cup*smooth(0,1.8,h)*(1-vent_side) + back_cup*vent_side
    edge = h*(1.07-.08*across) + cup - cuff
    vent = smooth(48.9,49.95,u*76)+smooth(39.,37.,u*76)
    pull -= .061*bell(edge/.136)*vent+.065*bell(h/.115)
    pull += .067*bell((edge-.25)/.33)*vent
    pull += .24*crease(11.21+.37*side,-2.24,1.10,-.19,.87,.46)
    pull += .127*crease(10.8,2.45,.73,-.84,.17,.68)
    # Folds from the inside of the elbow flatten towards the back seam.
    diagonal = h-11.98-.66*side + 2.93*across + .88*t + 1.77*across**2
    pull += (.176*bell(diagonal/.92)-.142*bell((diagonal-.72)/.43))*bell((across+.07)/.58)*smooth(-.1,.92,t)
    tuck = h-8.62-.26*side-1.87*across-.52*t+.67*across**2
    pull += (.112*bell(tuck/.72)-.091*bell((tuck+.66)/.36))*bell((across-.03)/.76)*smooth(.0,.92,t)
    pull += .089*bell((h-3.75-side*.29)/1.41)*sin(10*theta+.64*h+side)
    pull -= .091*crease(13.3,-2.9,.64,.37,-.19,.8)
    pull += .122*crease(6.14,-2.87,.64,.79,.21,.66)
    pull += .146*crease(7.41,1.92,.78,.34,-.38,.72)
    pull += .114*crease(8.06+.58*side,1.02,.84,-.28,.91,.40)
    pull -= .089*crease(6.3-.42*side,-1.02,.65,.22,.77,.53)
    pull += .094*crease(12.5,2.32,.76,.12,.50,.58)
    pull += (.125*bell((across-.31+.068*sin(h*.48))/.24)
             -.083*bell((across-.46+.068*sin(h*.48))/.16))*bell((h-18)/5.1)
    # A supported sleeve has a smooth outside edge. Creasing lives
    # on the inside elbow and cuff, where the cloth folds on itself.
    pull *= smooth(22,17,h)*(.54-.42*smooth(.4,.96,across))
    # Shorter tension folds converge on the vent. Keep the sleeve crown
    # undisturbed and ease out before the pressed outer crease.
    vent_tension = (h - 4.63 - side*.32 - .88*t - .73*across + .23*sin(4*theta+side))
    pull += (.087*bell(vent_tension/.44)-.062*bell((vent_tension-.4)/.29))*bell((across+.53)/.55)
    pull += .038*sin(8.6*h+3.3*t+.63*sin(7*theta+side))*bell((h-3.)/1.19)*bell((across+.41)/.55)
    pull += .064*sin(5*theta+side+.18*h)*bell((h-3.2)/2.3)
    pull += .055*crease(1.2,.37*side,.4,-.19,.62,.75)
    pull += .046*crease(2.3,-.69,.68,-.38,.07,.89)
    pull += .037*sin(2.8*h+4.4*t+side)*bell((h-1.52)/1.33)
    # Local crumpling where the cuff closes under the sleeve.
    pull += .07*crease(2.76,-.65,.32,-.31,.51,.6)
    pull -= .061*crease(1.86,.51,.25,-.07,.52,.6)
    pull += .06*sin(3.88*h+2.01*t+side*.72)*bell((h-2.1)/1.94)*bell((across+.48)/.48)
    pull *= .56+.44*smooth(0.,1.45,h)
    pull += (.092*bell((h-4.36-.41*t)/.47) - .061*bell((h-3.83+.12*t)/.34))*bell((u*76-49.2)/5.2)
    # The outer wrist breaks forward, the elbow sits behind the body.
    # Translation is per section and therefore does not inflate the tape.
    pitch = CubicSpline([0,3,7,12.6,18,22,29],
                        [1.94,1.13,.32,-.09,-.26,-.34,0],bc_type="natural")
    x = side*(centre+(w+pull)*cos(theta))
    # Ease the inner bicep beneath the side of the hanging body. Keep
    # the outside arm full in profile and re-fit the closed ring below.
    compression = smooth(.22,5,y)*smooth(21,17.5,y)*smooth(.36,-.86,across)
    z = (tube+pull)*np.sign(t)*abs(t)**.78*(1.-.32*compression) + pitch(h)
    # Lay the inside of the sleeve underneath the edge of the
    # torso. Only compress the fabric that meets the body, letting
    # the free outer half retain its volume when seen from the side.
    contact = smooth(.72,2.56,y)*smooth(18.6,13,y)
    roll = smooth(11.3,9.1,abs(x))
    z -= (z+.12)*contact*roll*.48
    # Ease the upper arm beneath the outer pleat. Keep the bicep
    # tape continuous around the underside when the fold closes.
    recess = smooth(11.04,9.42,abs(x))*smooth(12.2,16.4,y)*smooth(19.45,16.55,y)
    z -= recess*(.21*z-.045)
    z -= smooth(11.03,9.68,abs(x))*bell((y-15.12)/2.04)*(.19*z+.039)
    z += .096*compression
    # Let the underarm compress at the body seam, retaining the
    # round section farther out where the sleeve turns in profile.
    z += .32*t*bell((abs(x)-11.46)/.92)*bell((y-15.1)/3.28)
    # Leave clearance for the inside return of the action pleat.
    # Refit the upper sleeve circumference after easing it forward.
    z += .155*bell((abs(x)-9.39)/1.16)*bell((y-18.65)/1.42)
    # Round out the fabric at the rear seam below the bicep, where
    # the outer sleeve turns under the back panel.
    z -= .457*bell((abs(x)-9.96)/1.27)*bell((y-16.44)/2.23)*smooth(.32,.82,-t)*smooth(18.67,17.36,y)
    z -= .19*bell((abs(x)-11.06)/.82)*bell((y-17.77)/1.62)*smooth(.1,.7,-t)
    z += side*(.026+.064*smooth(13,1,h))
    # Soften the forearm taper where the folded cuff is buttoned.
    x += side*.025*sin(3.79*h+.64*side)*bell((h-1.28)/1.37)*across
    y += .025*sin(3*theta+h*1.14)*bell((h-2)/3)
    y += (.05*sin(5*theta+side)*t*t - .099*smooth(-.16,-.91,across))*bell(h/1.4)
    y += .093*bell((across+.984)/.06)*bell(h/.26)
    x += .014*side*sin(h*.86+3*theta+.2*side)*smooth(19,15,y)*(1-across**2)
    y[-1] = join_y

    # Fit the pose to the actual outside run, including the curved
    # shoulder above the loft. Lifting the sleeve head while leaving
    # the cuff pinned would stretch the measured panel. Translate
    # whole sections to keep the circumference of each one unchanged.
    def crown_axis(level):
        return vec(side*outline(level),level,z[-1,0]*smooth(25.86,join_y,level))

    top_run = crown_axis(np.linspace(join_y,crown_y,100))
    lift = smooth(join_y+2.44,0,h)

    def sleeve_error(dy):
        strip = vec(x[:,0],y[:,0]+dy*lift[:,0],z[:,0])
        return np.linalg.norm(np.diff(np.vstack([strip,top_run[1:]]),axis=0),axis=-1).sum()-sleeve_length

    y += brentq(sleeve_error,-1,2)*lift
    # Fit each closed cuff and the section one inch below the armhole
    # independently after forming all of the pitch and elbow creases.
    k0 = fit_ring(x,y,z,0,spec["SLEEVE OPENING, CLOSED"])
    k1 = fit_ring(x,y,z,bicep_row,spec["BICEP, 1 IN BELOW ARMHOLE"])
    centre_z = z[:,:1]  # Scale around the measured outer ridge.
    k = 1 + (k0-1)*smooth(7,0,h) + (k1-1)*smooth(11,bicep,h)
    z = centre_z + (z-centre_z)*k
    pos = vec(x,y,z)
    # Give the folded panel clearance over the crown. Keep the
    # bicep station fixed as the underside turns into the shoulder.
    pos[:,:,2] -= .14*t*smooth(9.5,10.12,abs(x))*smooth(11.8,10.7,abs(x))*smooth(bicep,join_y+2.44,h)
    head_col = 21
    # Ease the hidden return beneath the armscye. Both halves of the
    # opening terminate at the same points as the shoulder above.
    for face in (1,-1):
        body, _ = bodies[face]
        rim = body[join_row:,78+side*cut]
        last = head_col if face>0 else pos.shape[1]-1-head_col
        delta = rim[0]-pos[-1,last]
        influence = bell((np.arange(77)-last)/4.7)
        blend = smooth(bicep,join_y+2.44,h)*influence
        pos += blend[...,None]*delta
        pos[-1,last] = rim[0]
    length = arc(pos,0)
    # Put the cuff seam and the top of the outer arm seam at the measured
    # arclength. Keep constant cross sections around the underarm.
    tape = h+(length-h)*smooth(8,4,h) + cup
    tape += (length[-1,0]-h[-1,0])*smooth(bicep,join_y+2.44,h)*smooth(-.64,1,cos(theta))
    ao = 1-.09*smooth(.05,-.95,cos(theta))*smooth(-.6,3,h)*smooth(24,17,h)
    ao -= .18*bell((tape-cuff)/.11)*vent
    ao -= .016*bell((cos(theta)+.35)/.4)*bell((h-13)/7)
    ao -= .39*bell(np.linalg.norm(pos-pos[4,47],axis=-1)/.403)
    sleeves[side] = pos
    patch(pos,32,ao,vec(theta*2.2,tape),flip=side>0,wrap=True)
    arm_normals = cloth[-1][1].reshape(pos.shape)
    caps = {}
    for face in (1,-1):
        # The upper sleeve and shoulder use one continuous outer profile.
        # Each cross section turns smoothly from the side into the shell.
        panel_pos, panel_normals = bodies[face]
        column = -1 if side == 1 else 0
        rim = panel_pos[join_row:,78+side*cut]
        pick = np.arange(head_col+1)
        if face < 0:
            pick = pos.shape[1]-1-pick
        root = pos[-1,pick]
        s = np.linspace(0,1,len(pick))[None,:]
        level = rim[:,1:2]
        dy = level-join_y
        apex = level[-1,0]
        crest = curve([25,25.29,apex],[outline(25),8.94,abs(rim[-1,0])])
        outer = np.where(level<25,outline(level),crest(level))
        span = outer-abs(rim[:,0:1])
        frac = (1-cos(1.67*s))/(1-cos(1.67))
        cx = side*(outer-span*frac)
        # Cubic roll from the shoulder ridge to the upper arm.
        # Close the crown tangentially at the centre of its last row.
        cz0 = crown_axis(level)[:,0,2:3]
        contour = sin(1.46*s)/sin(1.46)
        crown = (rim[:,2:3]-cz0)*contour
        crown += face*bell((s-.68)/.29)*.12*smooth(apex,23.4,level)
        cz = cz0+crown
        cap = vec(cx,level,cz)
        blend = smooth(0,3.15,dy)
        # Carry the original tube tangent into the lower part of the loft.
        tangent = np.clip((root-pos[-3,pick])/(join_y-pos[-3,0,1]),-.38,.38)
        # The end of the ring is being pulled onto the body. Do not
        # extrapolate that pull into the cap above the attachment.
        tangent[:,[0,2]] *= smooth(1,.58,s).T
        tangent[:,1] = 1
        start = root + tangent*dy[:,:,None]
        cap += (start-cap)*(1-blend)[...,None]
        ripple = (.024*sin(14*s+side*.6+dy*1.3)+.029*sin(7.7*s-dy*.87))
        cap[:,:,2] += face*ripple*sin(s*pi)*smooth(0,1.6,dy)*smooth(apex,23.2,level)
        cap[:,:,0] += (side*outer-cap[:,0:1,0])*(1-frac)
        cap[:,:,2] += (cz0-cap[:,0:1,2])*(1-contour)
        cap[:,-1] = rim
        cap[0] = root
        cap[-1] = rim[-1]
        # Smooth out the transition to the body, respecting its last
        # measured column and continuing its tangent into the shoulder.
        prev = panel_pos[join_row:,78+side*(cut-1)]
        slope = (rim[:,2]-prev[:,2])/(rim[:,0]-prev[:,0])
        ext = rim[:,2:3]+slope[:,None]*(cap[:,:,0]-rim[:,0:1])
        cap[:,:,2] += (ext-cap[:,:,2])*smooth(.65,1,s)*smooth(0,1.98,dy)
        # Keep a soft continuous fold as the arm turns into the shoulder.
        # Use a damped fairing pass along each section, with the two sewn
        # boundaries pinned, so the weave never crosses a split normal.
        for i in range(6):
            cap[1:-1,1:-1,2] += .27*np.diff(cap[1:-1,:,2],n=2,axis=1)
        cap[:,:,2] += face*.029*sin(10*s+dy*.97+side)*bell((dy-2)/1.45)*sin(pi*s)**2*smooth(0,.81,dy)*smooth(apex,24.,level)
        # The body turns back over the sleeve just inside the end
        # of the short armhole seam. Round the fold, tapering both
        # ends into the shell. Keep the join and outer ridge fixed.
        fold = shoulder_fold(cap[:,:,0],level)
        turn_in = smooth(.0,.42,s)*smooth(1.,.88,s)
        cap[:,:,2] += face*turn_in*fold*smooth(0,2.65,dy)*smooth(25.35,23.33,level)
        # Ease abrupt changes of curvature above the bicep in side view.
        for _ in range(5):
            cap[1:-1,1:-1,2] += .28*np.diff(cap[:,1:-1,2],n=2,axis=0)
        # All three boundaries must still be sewn after fairing.
        assert np.allclose(cap[:,-1],rim) and np.allclose(cap[0],root) and np.allclose(cap[-1],rim[-1])
        run_up = arc(cap,0)
        cap_tape = tape[-1,pick]+run_up[:,:1]
        cap_uv = vec(theta[-1,pick]*2.2,cap_tape)
        cap_shade = .99-(.99-ao[-1,pick])*bell(dy/1.13)
        cap_shade += np.minimum(0,fold)*turn_in*smooth(0,.68,dy)
        patch(cap,32,cap_shade,cap_uv,flip=side*face>0)
        normals = cloth[-1][1].reshape(cap.shape)
        # Shared position, separate unwrap. Average the tangents once
        # across each chart border to avoid hard shading splits.
        normals[0] = arm_normals[-1,pick] = unit(normals[0]+arm_normals[-1,pick])
        normals[:,-1] = panel_normals[:,column] = unit(normals[:,-1]+panel_normals[:,column])
        caps[face] = normals
    caps[1][:,0] = caps[-1][:,0] = unit(caps[1][:,0]+caps[-1][:,0])
    for normals in caps.values():
        normals[-1] = normals[-2]

    # The folded vent runs out into the rear sleeve above the cuff.
    # Sample the actual pitch and compression of each sleeve. Turn both
    # exposed edges inward so there are no paper-thin faces in profile.
    u,v = grid(41,12)
    across = u*.352
    row = v*7.6
    col = 50.21 - .88*v - .38*v**3 + across*4.4
    seam = np.stack([map_coordinates(q,[row*(rows-1)/(join_y+2.44),col],order=3) for q in np.moveaxis(pos,-1,0)],axis=-1)
    face = -side*unit(np.cross(np.gradient(seam,axis=1),np.gradient(seam,axis=0)))
    lip = .082*bell((across-.076)/.118)
    weight = smooth(1.,.78,v)*smooth(1.,.47,u)
    ridge = seam + face*((lip+.059)*weight-.016)[...,None]
    shade = map_coordinates(ao,[row*(rows-1)/(join_y+2.44),col],order=1)
    shade *= 1 - (.48*bell(across/.043)+.36*bell((across-.18)/.043))*weight
    patch(ridge,160,shade,vec(row,across),flip=side>0)
    for edge,base,n in [(ridge[0],seam[0],face[0]),(ridge[:,0],seam[:,0],face[:,0])]:
        patch(np.stack([edge,base-n*.036]),112,.19)

    lining = pos[:27].copy()
    lining[:,:,0] += side*(centre[:27]-side*x[:27])*.055
    lining[:,:,2] += (pos[:27,:,2].mean(1,keepdims=True)-lining[:,:,2])*.09
    patch(lining,96,.27,flip=side<0,wrap=True)
    patch(np.stack([pos[0],lining[0]]),32,.6,wrap=True)

# Stand, turnover and points. The ribs and the turned seam run continuously
# round the fold. A separate undercollar closes the edge at grazing angles.
def path(points, t):
    return CubicSpline(np.linspace(0,1,len(points)),points,bc_type="natural")(t)


def turn_edge(pos, inside, kind, uv, shade):
    for ix in (0,-1):
        patch(np.stack([pos[ix],inside[ix]]),kind,shade,np.stack([uv[ix],uv[ix]]))
    patch(np.stack([pos[:,0],inside[:,0]]),kind,shade,np.stack([uv[:,0],uv[:,0]]))


for side in (-1,1):
    u,v = grid(33,93)
    fold = path([[.095,23.15,3.65],[1.40,24.32,3.49],[2.23,26.17,2.68],
                 [2.72,28.32,1.18],[2.66,29.5,-.69],[2.29,29.7,-1.69],
                 [1.2,29.71,-1.99],[0,29.72,-2.09]],u)
    edge = path([[2.51,21.64,3.83],[3.57,24.18,3.14],[4.25,27.08,2.12],
                 [4.37,27.41,.22],[4.05,27.24,-1.46],[3.32,27.26,-2.38],
                 [1.78,27.35,-2.56],[0,27.38,-2.58]],u)
    grad = np.cross(np.gradient(fold,axis=1), edge-fold)
    # Match the tangent across the two halves of the back collar.
    grad[:,-1,0] = 0
    normal = -unit(grad)
    loft = (.215+.10*sin(8*u))*sin(v*pi)**.72
    loft += .039*sin(19*u+v*2)*sin(pi*v)+.009*sin(31*u+side*1.3)*sin(pi*v)-.028*bell((v-.945)/.018)
    loft -= .047*bell((1-v)/.022)+.034*bell(u/.012)+.03*bell(v/.04)
    loft += (.058*sin(21*u+4*v+side*.6)+.048*sin(36*u-2*v+.7*side))*bell((u-.24)/.16)*sin(pi*v)
    loft += .026*sin(27*u+.7*side)*bell((v-.13)/.125)*smooth(.96,.54,u)
    loft += .027*sin(10*v+4*u)*bell((u-.094)/.07)
    # Fold the undercollar closer to the shoulder near its break.
    loft -= .115*bell((u-.30)/.109)*smooth(.26,.96,v)
    # Blend to the same loft and outward surface at centre back.
    rear = .229*sin(v*pi)**.72 - .028*bell((v-.945)/.018) - .034*bell(v/.04)
    loft = loft*smooth(1,.88,u) + rear*(1-smooth(1,.88,u))
    pos = (fold+(edge-fold)*v[...,None]+normal*loft[...,None])*[side,1,1]
    pos[:,:,1] -= .076*bell((u-.57)/.077)*bell(v/.19)
    pos[:,:,1] += .046*sin(16.1*u+side*.41)*bell((u-.78)/.13)*bell(v/.19)*smooth(1,.94,u)
    pos[:,:,1] += .103*bell((v-1)/.046)*bell(u/.013)
    pos[:,:,0] -= side*.058*bell((v-1)/.05)*bell(u/.012)
    # Turn a rolled edge round the point, instead of a thin flat cut.
    pos[:,:,1] += .035*side*sin(17*u+v)*smooth(.8,.35,u)
    inside = pos - .124*normal*[side,1,1]
    for surface in (pos,inside):
        surface[:,-1,0] = 0
        surface[:,-2,1:] = surface[:,-1,1:]*.75+surface[:,-3,1:]*.25
    distance = arc(pos,1)[16:17,:]
    # Continuous wale phase at centre back, on both sides of the roll.
    distance *= (np.round(distance[:,-1:]*8)+.5)/(distance[:,-1:]*8)
    uv = vec(distance,v*3)
    patch(pos,64,.98-.23*bell((v-.945)/.023)-.14*bell(u/.013),uv,flip=side>0)
    # Share the tangent at the centre. There is no seam down the back.
    normals = cloth[-1][1].reshape(pos.shape)
    normals[:,-1,0] = 0
    normals[:,-1] = unit(normals[:,-1])
    patch(inside,64,.55,uv,flip=side<0)
    turn_edge(pos,inside,64,uv,.73)
    # Set the stand into the neckline beneath the fold.
    u,v = grid(24,93)
    base = path([[.05,22.52,2.59],[1.31,23.0,2.08],[2.60,24.10,2.10],
                 [3.12,25.54,1.48],[2.73,26.42,-.55],[2.48,26.23,-1.44],
                 [1.64,26.36,-1.92],[0,26.34,-1.99]],u)
    crown = pos[:1]
    stand = crown+(base*[side,1,1]-crown)*v[...,None]
    stand[:,:,2] += (.32*sin(pi*v)+.041*sin(17*u+v*3)*sin(pi*v))*smooth(.46,.72,u)
    stand[:,:,1] -= .065*bell((u-.79)/.11)*sin(pi*v)
    stand[:,:,0] += side*.08*sin(13*u+v*2)*sin(v*pi)*smooth(1,.7,u)
    # Bring the lining forward under the turn so the folded allowance
    # is hidden from the front and the opening reads as a rolled edge.
    stand[:,:,2] += .142*smooth(.51,.79,u)*smooth(0,.065,v)
    patch(stand,64,.68-.19*smooth(.4,.97,v),vec(uv[:1,:,0]+0*v,3*v),flip=side<0)
    # Close the seam between the stand and the lining at the upper back.
    u,v = grid(13,35)
    arc_x = fold[0,-35:,0]
    join = vec(arc_x,top(arc_x,-1)-.19,panel(arc_x,top(arc_x,-1)-.19,-1)*.86)*[side,1,1]
    gusset = stand[-1,-35:][None,:]*(1-v[...,None])+join[None,:]*v[...,None]
    patch(gusset,96,.39)
    # Bias binding turns under the neckline in one continuous strip.
    u,v = grid(17,93)
    inside_neck = stand[-1:]+vec(-side*.03*smooth(1,.8,u),.076-v*.46,
                                  .034+.041*sin(v*pi)-.016*bell((v-.77)/.08))
    patch(inside_neck,96,.36-.16*bell((v-.77)/.073),flip=side<0)

# Narrow folded locker loop.
u,v = grid(11,49)
loop = path([[-.22,26.79,-1.91],[-.22,26.37,-1.81],[-.19,26.10,-1.59],
             [0,25.94,-1.44],[.19,26.10,-1.59],[.22,26.37,-1.81],[.22,26.79,-1.91]],u)
dx,dy,_ = np.moveaxis(np.gradient(loop,axis=1),-1,0)
loop = loop + unit(vec(-dy,dx,0))*(.33*(v-.5))[...,None]
loop[:,:,2] += .067*sin(v*pi)-.015*bell((v-.82)/.055)
loop[:,:,1] -= .34*bell((u-.51)/.32)
patch(loop,112,.34-.13*bell((v-.82)/.055),flip=True)
for edge in (loop[0],loop[-1]):
    patch(np.stack([edge,edge-[0,0,.084]]),112,.15)

# Radiused hardware with separately modelled rims. The same parts sit in
# two orientations, along centre front and under the chest pocket lips.
def oval(x,y,z,rx,ry,rz,power=1,segments=17):
    u,v = grid(9,segments)
    a,b = 2*pi*u,(v-.5)*pi
    def sp(t):
        return np.sign(t)*abs(t)**power
    p = vec(x+rx*sp(cos(a)*cos(b)),y+ry*sp(sin(a)*cos(b)),z+rz*sp(sin(b)))
    patch(p,metal=True,wrap=True)


def snap(x,y,z,scale=1,tilt=0):
    u,v = grid(12,37)
    # Crown and rolled crimp. A shallow dish catches the broad source
    # as a single highlight across the face rather than concentric rings.
    r,h = np.array([[0,.132],[.13,.126],[.24,.112],[.31,.094],[.34,.079],[.355,.075],
                     [.366,.096],[.39,.108],[.416,.098],[.428,.072],[.43,.02],[.43,-.14]]).T
    h = h[:,None]+.009*sin(2*pi*u+x)*r[:,None]
    dx = r[:,None]*cos(2*pi*u)*scale
    shade = np.array([.89,.89,.85,.7,.43,.23,.52,.97,.96,.75,.51,.28])[:,None]
    shade = shade*(.96+.033*cos(7*u*pi*2+x)+.015*sin(44*pi*u+y))
    patch(vec(x+dx*cos(tilt)-h*sin(tilt),y+r[:,None]*sin(2*pi*u)*scale,
              z-dx*sin(tilt)-h*cos(tilt)),ao=shade,metal=True,wrap=True)
    # The centre row collapses to a single point. Use the crown normal
    # there so the polar singularity cannot leave a dot in the highlight.
    normals = hardware[-1][1].reshape(*u.shape,3)
    normals[0] = unit(normals[1,:-1].mean(axis=0))


def teeth(x,y,z,horizontal=False):
    # A staggered pair of rows. Low poly bevels keep the zip light on phones.
    t = np.linspace(0,2*pi,9)
    a = np.sign(cos(t))*abs(cos(t))**.52
    b = np.sign(sin(t))*abs(sin(t))**.52
    p = []
    for i in range(len(y)):
        q = np.array([1,.93,.68])[:,None]
        if horizontal:
            w,l = a*q*.053+(-1)**i*.023,b*q*.031
        else:
            w,l = a*q*.066+(-1)**i*.025,b*q*.034
        dx,dy = (l,w) if horizontal else (w,l)
        dz = np.array([-.03,.008,.027])[:,None]
        p.append(vec(x[i]+dx,y[i]+dy,z[i]+dz))
    # Pack the disconnected teeth without triangles between them.
    for i,tooth in enumerate(p):
        tooth[-1] = tooth[-1].mean(0)
        shade = np.array([.12,.47,.78])[:,None]*(.88 + .11*sin(i*2.28))
        patch(tooth,ao=shade,metal=True,wrap=True,flip=horizontal)
        normal = hardware[-1][1].reshape(tooth.shape)
        normal[-1] = unit(normal[-2,:-1].mean(axis=0))


def slider(bx,by):
    # The pull has a real opening with rolled inner and outer edges.
    # Loft its section in a local frame tangent to the pocket.
    x = bx-.37
    z = panel(x,by,1)+.101
    oval(x,by,z,.151,.092,.041,.44)
    oval(x-.042,by,z+.046,.106,.035,.035,.51)
    oval(x-.068,by,z+.071,.031,.095,.026,.48)
    u,v = grid(9,33)
    t = 2*pi*u
    def rounded(q):
        return np.sign(q)*abs(q)**.52
    rx,ry,depth = np.array([
        [.263,.082,-.025],[.264,.086,.012],[.252,.080,.024],
        [.238,.071,.026],[.184,.046,.026],[.164,.042,.019],
        [.158,.037,.008],[.158,.037,-.024],[.263,.082,-.025]
    ]).T
    a = rx[:,None]*rounded(cos(t))
    b = ry[:,None]*rounded(sin(t))
    offset = .284 - a
    px = x-offset
    py = by+b-offset*.063
    # Support the flat pull at its pivot and leading edge. The panel
    # turns back sharply here, so a level pull would clip the pocket.
    stop = panel(x-.548,by-.035,1)+.163
    pz = z+.09+(stop-z-.09)*offset/.548+depth[:,None]+.11*b
    patch(vec(px,py,pz),metal=True,wrap=True)
    oval(x-.336,by-.018,z+.09+(stop-z-.09)*.336/.548,.082,.069,.027,.47)


def pocket_curve(along,side):
    return .027*sin(1.26*along+side)+.009*cos(4*along)+.004*sin(9*along)


def welt(ax,ay,bx,by,w,side,chest):
    length = np.hypot(bx-ax,by-ay)
    dx,dy = (bx-ax)/length,(by-ay)/length
    u,v = grid(49,105)
    along = length*u
    # Slight compression and roll at a bartacked end. The opening sits
    # between independently curved edges, recessed under the outer cloth.
    end = length*np.minimum(u,1-u)
    waviness = .013*sin(4.1*along+side)+.007*sin(10*along+side)
    s = (v*2-1)*(w + waviness - .058*bell(end/.08))
    along += (.021+.008*side)*sin(v*pi)*np.sign(2*u-1)*bell(end/.16)
    bend = pocket_curve(along,side)
    x = (ax+along*dx-s*dy)*side
    y = ay+along*dy+s*dx+bend
    border = np.minimum(end,w+waviness-abs(s))
    d = abs(s)
    gap = .052 if chest else .032+.016*sin(pi*u)
    open_part = smooth(.085,.26,end)
    roll = bell((d-w*.37)/(.19 if chest else .166))
    height = .026+.047*roll*open_part+.021*bell((border-.102)/.085)
    height += (.019*side*sin(2*along)+.011*cos(8*along+side))*roll*open_part
    height += .049*bell((d-.133)/.081)*open_part
    height += .012*bell((d-.41)/.18)*sin(12.3*along+.29*sin(along*5))
    height -= .025*bell((border-.185)/.048)+.054*bell(d/gap)*open_part
    height += .034*bell((end-.103)/.076)+.01
    ao = .99-.29*bell((border-.02)/.032)-.21*bell((border-.186)/.041)
    ao -= .79*bell(d/(gap+.024))*open_part
    ao *= 1-.59*bell((end-.049)/.033)
    # Bartacks compress the rolled ends at the opening.
    ao -= .13*bell((end-.14)/.049)*(.5+.5*cos(s*131.))
    z = panel(x,y,1)+height
    p = vec(x,y,z)
    return p,ao,along,border


def pocket(side,chest=False):
    # Double welts with two turned edges, a narrow opening and stitched ends.
    if chest:
        ax,ay,bx,by,w = 2.32,17.68,8.12,17.66,.605
    else:
        ax,ay,bx,by,w = 4.73,10.12,9.25,6.16,.514
        # Measure the centreline of the actual rolled welt. Anchor the
        # lower corner inside the side seam and fit along the slant.
        def length_error(delta):
            surface = welt(ax-.77*delta,ay+.64*delta,bx,by,w,side,False)[0]
            centre = surface[len(surface)//2]
            return np.linalg.norm(np.diff(centre,axis=0),axis=1).sum()-spec["BOTTOM POCKET LENGTH"]
        delta = brentq(length_error,0,1.4)
        ax,ay = ax-.77*delta,ay+.64*delta
    p,ao,along,border = welt(ax,ay,bx,by,w,side,chest)
    patch(p,128,np.clip(ao,.07,1),vec(along,border),flip=side<0)
    for edge in (p[0],p[-1],p[:,0],p[:,-1]):
        patch(np.stack([edge,edge-[0,0,.105]]),112,.37)
    if chest:
        x = np.linspace(ax+.19,bx-.37,104)
        y = ay+(x-ax)*(by-ay)/(bx-ax)+pocket_curve(x-ax,side)
        teeth(x,y,panel(x,y,1)+.024,True)
        slider(bx,by+pocket_curve(bx-.37-ax,side))


def zipper_path(v):
    # Centre the stops. Both turned edges and all teeth share the run.
    bow = .032*sin(v*13)+.011*sin(v*28)+.035*sin(v*39)*bell(v/.19)
    return bow + .014*sin(v*81+sin(v*31))*sin(pi*v) + .023*sin(v*92)*bell(v/.23)


pocket(1,True)
for side in (-1,1):
    pocket(side)
    # Place the cuff stud along the return of the sleeve.
    sx,sy,sz = sleeves[side][4,47]
    snap(sx,sy,sz-.023,.81,side*.285)
    # Centre tape. The lips meet above the teeth.
    u,v = grid(155,28)
    bow = zipper_path(v)
    opening = .006+.082*bell(v/.021)+.048*bell((v-.08)/.062)+.023*bell((v-.99)/.047)
    x = side*(opening+.56*u)+bow
    y = .008+(23.02+.39*u)*v
    z = panel(x,y,1)+.046*smooth(22.6,23.3,y)
    rim = .061+.107*smooth(0,.094,u)+.025*sin(u*3.1)-.119*smooth(.68,1,u)
    rim += .018*sin(y*5.77+side+sin(y*1.64))*bell((u-.49)/.4)
    rim += .017*sin(y*9+side+.43*sin(y*3.6))*bell((u-.84)/.24)*bell((y-2.1)/3.01)
    rim -= .035*bell((u-.48)/.051)+.035*bell((u-.92)/.052)
    ao = .97-.66*bell(u/.072)-.32*bell((u-.48)/.057)-.42*bell((u-.92)/.055)
    patch(vec(x,y,z+rim),144,ao,vec(y,u*.56),flip=side<0)
    # Return the rolled edges into the front panel.
    for i in (0,-1):
        patch(np.stack([vec(x,y,z+rim)[:,i],vec(x,y,z-.035)[:,i]]),112,.31)
    # Back adjustment tab, with a second stud on the waistband.
    u,v = grid(22,38)
    a = 9.01+.95*u+.15*abs(2*v-1)**4
    y = .29+1.55*v
    a = np.minimum(a,width(y)-.007)
    x = side*a
    b = np.minimum(.95*u,1.55*np.minimum(v,1-v))
    z = panel(x,y,-1)-.06-.08*smooth(0,.13,b)
    p = vec(x,y,z)
    patch(p,112,.95-.48*bell((b-.096)/.035),flip=side>0)
    for edge in (p[0],p[-1],p[:,0],p[:,-1]):
        patch(np.stack([edge,edge+[0,0,.2]]),112,.35)
    for x in (7.89,9.46):
        snap(x*side,1.09,panel(x*side,1.09,-1)-(.206 if x>9 else .063),1,side*(-.84 if x>9 else -.26))

y = np.linspace(.09,22.87,326)
v = y/23.02
teeth(zipper_path(v),y,panel(zipper_path(v),y,1)+.068)
slider_y = 22.88
z = panel(0,slider_y,1)+.232
oval(0,slider_y,z,.19,.255,.097,.6)
oval(0,slider_y-.04,z+.09,.063,.245,.083,.73)
# Open pull with a solid centre bridge and rolled sides.
for x in (-.136,.136):
    oval(x,slider_y-.37,z+.174,.031,.574,.04,.46)
for offset in (-.92,.17,-.26):
    oval(0,slider_y+offset,z+.174,.155,.033,.04,.58)
oval(0,slider_y-.45,z+.174,.14,.176,.039,.46)
# Domed pivot and rolled lip at the free end of the pull.
oval(0,slider_y+.105,z+.19,.081,.082,.038)
oval(0,slider_y-.925,z+.174,.159,.046,.044,.65)
oval(0,.135,panel(0,.135,1)+.13,.094,.104,.041,.53)
oval(0,.093,panel(0,.093,1)+.148,.116,.027,.033,.46)

def bake():
    # Cast against both the textile and the hardware. Smooth in pattern
    # space only, so the zip shadow never leaks onto the raised tape.
    p,n,uv,c,tri = zip(*(cloth+hardware))
    offsets = np.cumsum([0]+list(map(len,p)))
    indices = np.concatenate([f+offset for f,offset in zip(tri,offsets)])
    marker = np.rint(np.vstack(c)[:,1]*255)
    valid = np.isin(marker,[0,16,32,48,64,112]) & (np.arange(len(marker))<offsets[len(cloth)])
    valid &= np.vstack(c)[:,0]>.57
    with tempfile.TemporaryDirectory() as folder:
        scene = Path(folder)/"shadow.npz"
        result = Path(folder)/"shade.npy"
        np.savez(scene,points=np.vstack(p),normals=np.vstack(n),faces=indices,visible=valid)
        subprocess.run([args.blender,"--background","--factory-startup","--python-exit-code","1",
                        "--python",str(shop/"scripts/jacket-occlusion.py"),"--",
                        str(scene),str(result),str(args.samples)],check=True)
        shade = np.zeros((len(marker),4))
        shade[valid] = np.load(result)
    for i,(_,_,_,color,faces) in enumerate(cloth):
        a = shade[offsets[i]:offsets[i+1]]
        for _ in range(2):
            b = np.repeat(a[faces].mean(1),3,axis=0)
            weights = np.maximum(1,np.bincount(faces.ravel()))
            a = .42*a+.58*np.column_stack([np.bincount(faces.ravel(),weights=w)/weights for w in b.T])
        # The inner sleeve receives diffuse light from the broad
        # sweep, even when key light is blocked by the body edge.
        if round(color[0,1]*255)==32:
            p = cloth[i][0]
            bounce = smooth(1.,4.,p[:,1])*smooth(21,17,p[:,1])
            a *= (1.-.50*bounce[:,None])
        color[:,0] *= 1-.81*a[:,0]
        shade[offsets[i]:offsets[i+1]] = a
    return shade[:offsets[len(cloth)],1:]


def fair_shoulders():
    # The shoulder has several UV charts. Filter the normal and the baked
    # light field in physical space near the join. Duplicated vertices on
    # opposite sides of a UV split must have identical shading on orbit.
    shell = [i for i,piece in enumerate(cloth) if round(piece[3][0,1]*255) in (0,16,32,48)]
    patches = [cloth[i] for i in shell]
    pts = np.vstack([p for p,*_ in patches])
    weight = smooth(6.85,8,abs(pts[:,0]))*smooth(17.82,19.32,pts[:,1])
    # Preserve the return above the armhole. Blend the base into
    # the adjoining fabric where the folded strip is pinned flat.
    weight *= smooth(9.74,10.33,abs(pts[:,0]))
    weight += smooth(8.15,8.71,abs(pts[:,0]))*smooth(10.,9.51,abs(pts[:,0]))*bell((pts[:,1]-14.418)/.77)
    indices = np.flatnonzero(weight>0)
    tree = cKDTree(pts)
    d, nbr = tree.query(pts[indices],k=26,distance_upper_bound=.45)
    w = bell(d/.24)
    w /= w.sum(axis=1,keepdims=True)
    nbr = np.minimum(nbr,len(pts)-1)
    def apply(components, normalize=False):
        data = np.vstack(components)
        avg = np.einsum("ij,ijk->ik",w,data[nbr])
        data[indices] += weight[indices,None]*(avg-data[indices])
        if normalize:
            data[indices] = unit(data[indices])
        cursor = 0
        for component in components:
            component[:] = data[cursor:cursor+len(component)]
            cursor += len(component)
    apply([n for _,n,*_ in patches],normalize=True)
    bend = bake() if args.samples else None
    if bend is not None:
        apply([col[:,:1] for _,_,_,col,_ in patches])
        offsets = np.cumsum([0]+[len(piece[0]) for piece in cloth])
        apply([bend[offsets[i]:offsets[i+1]] for i in shell])
    return bend


bend = fair_shoulders()


# One cloth draw call and one hardware draw call. UV is stored normalized
# about .5 and decoded back to inches by GarmentStage.
blob = bytearray()
views, accessors, primitives = [], [], []


def attribute(a, fmt, kind, normalized=False):
    assert np.isfinite(a).all()
    a = a.astype(fmt)
    entry = dict(bufferView=len(views),count=len(a),type=kind,
                 componentType={"<f4":5126,"<u4":5125,"u1":5121}[fmt])
    if normalized:
        entry.update(normalized=True)
    if kind=="VEC3":
        entry.update(min=a.min(0).tolist(),max=a.max(0).tolist())
    views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes))
    blob.extend(a.tobytes())
    blob.extend(bytes(-len(blob)%4))
    accessors.append(entry)
    return len(accessors)-1


for i,batch in enumerate([cloth,hardware]):
    p,n,uv,c,tri = zip(*batch)
    offsets = np.cumsum([0]+list(map(len,p)))
    indices = np.concatenate([f+offset for f,offset in zip(tri,offsets)]).ravel()
    attrs = dict(POSITION=attribute(np.vstack(p),"<f4","VEC3"),
                 NORMAL=attribute(np.vstack(n),"<f4","VEC3"),
                 TEXCOORD_0=attribute(.5+np.vstack(uv)/64,"<f4","VEC2"),
                 COLOR_0=attribute(np.rint(np.clip(np.vstack(c),0,1)*255),"u1","VEC4",True))
    if i==0 and bend is not None:
        # Pack the three signed moments in one four-byte GPU attribute.
        # Quantize before meshopt to keep zeroes outside creases cheap.
        bent = np.clip(np.rint(bend*240),-64,63)*2+128
        attrs["_BEND"] = attribute(np.column_stack([bent,np.zeros(len(bent))]),"u1","VEC4",True)
    primitives.append(dict(attributes=attrs,indices=attribute(indices,"<u4","SCALAR"),material=i))
doc = dict(asset=dict(version="2.0"),buffers=[dict(byteLength=len(blob))],bufferViews=views,
           accessors=accessors,materials=[dict(name="fabric"),dict(name="metal")],
           meshes=[dict(primitives=primitives)],nodes=[dict(mesh=0)],scenes=[dict(nodes=[0])],scene=0)
raw = json.dumps(doc,separators=(",", ":")).encode()
raw += b" " * (-len(raw) % 4)
model = (struct.pack("<4sIIII",b"glTF",2,28+len(raw)+len(blob),len(raw),0x4E4F534A)
         + raw + struct.pack("<II",len(blob),0x004E4942) + blob)
with tempfile.TemporaryDirectory() as tmp:
    raw_path = Path(tmp) / "work-jacket.raw.glb"
    raw_path.write_bytes(model)
    dest = args.dest / "models"
    dest.mkdir(exist_ok=True,parents=True)
    subprocess.run(["gltf-transform","meshopt",str(raw_path),str(dest/"work-jacket.glb"),
                    "--level","high","--quantize-position","15","--quantize-normal","10",
                    "--quantize-texcoord","15","--quantize-color","8"],check=True)


# Only the hem uses the projected sewing map. The shoulders are stitched
# in three dimensions, following the crown from the collar to the sleeve.
X,lo,hi,P = 19,-4,31,53
width,height = 2*X*P, (hi-lo)*P


def paint_hem():
    relief = np.zeros((height,width),np.float32)
    dye = np.zeros_like(relief)

    def stroke(points, rows=(), groove=0.015, tension=0.004, start=0.08, stop=0.08, shadow=1.0):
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
        fade = valid * smooth(0,1,(along + 0.02) / start) * smooth(0,1,(u[-1] - along + 0.02) / stop)
        h = -groove * 1.48 * np.exp(-((e / 0.043) ** 2))
        value = -shadow * (groove / 0.016) * 0.255 * np.exp(-((e / 0.043) ** 2))
        if rows:
            roll = np.exp(-(((e - np.sign(rows[0]) * 0.124) / 0.145) ** 2))
            h += 0.019 * roll
            value += 0.037 * roll
        for row in rows:
            phase = abs((along / 0.12) % 1 - 0.5)
            d = e - row
            stitch = np.exp(-((d / 0.021) ** 2)) * (1 - smooth(0,1,(phase - 0.23) / 0.245))
            h += 0.021 * stitch - 0.022 * np.exp(-((d / 0.054) ** 2))
            value += 0.365 * stitch - 0.265 * np.exp(-((d / 0.043) ** 2))
        rng = np.random.default_rng(len(points) + int(abs(x0 * 127)))
        pull = gaussian_filter1d(rng.normal(size=len(u)), 12) * 6
        h += tension * pull[k] * np.exp(-((e / 0.21) ** 2))
        relief[roi] += h * fade
        dye[roi] += value * fade

    for y0 in [hem,.104]:
        stroke([[-10.14,y0],[10.14,y0]],(.083,),.02 if y0==hem else .013)
    dy,dx = np.gradient(relief*P)
    return np.stack([dx*.5,-dy*.5,dye],axis=-1)


data = np.tile(paint_hem(),(1,2,1))
encoded = (128+np.rint(data*50)*5).clip(0,255).astype(np.uint8)
(args.dest/"detail").mkdir(exist_ok=True,parents=True)
Image.fromarray(encoded).save(args.dest/"detail/work-jacket.webp",lossless=True,method=5)
