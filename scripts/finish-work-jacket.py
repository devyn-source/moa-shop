"""JKT101 studio sample. Run scripts/finish-work-jacket.py from the shop.
This builds a 3D fitting model, not production patterns. The construction
reference supplies visual contours, not new BOM entries or grading rules.
Needs numpy, scipy and gltf-transform. Follow with studio-transfer.mjs.
Use --samples to request the optional Blender diffuse pass instead.
"""
from pathlib import Path
import argparse
import json
import work_collar
from studio_zip import teeth, mount_slide, slide, stop
from studio_mesh import furrow, sin, cos, pi, cloth, hardware, vec, smooth, bell, unit, grid, patch, arc, oval, export_model
import subprocess
import tempfile
import numpy as np
from scipy.interpolate import PchipInterpolator as curve, CubicSpline, LinearNDInterpolator
from scipy.optimize import brentq
from scipy.ndimage import gaussian_filter1d, map_coordinates
from scipy.spatial import cKDTree

shop = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--blender", default="/Applications/Blender.app/Contents/MacOS/Blender")
parser.add_argument("--samples",type=int,default=0)
parser.add_argument("--dest", type=Path, default=shop/"public/studio3d")
args = parser.parse_args()
chart = json.loads((shop/"lib/garment-specs.generated.json").read_text())["work-jacket"]["sizeChart"]
spec = {q["name"]: q["bySize"]["M"] for q in chart["poms"] if not q["_assumed"]}
hps = spec["FRONT BODY LENGTH, FROM HPS"]
assert hps == 27.25 and spec["SHOULDER WIDTH"] == 18.75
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
    # A slight bias between the shoulder and the straight back.
    if side < 0:
        d += .138*crimp(x,y,(1.76,12.46),1.90,10.,1.79)
        d -= .092*crimp(x,y,(-.2,10.25),1.83,9.,1.46)
    d *= .423
    # The body eases into the band, with fine gathering at either end.
    gather = x + .073*sin(x*3.42+side) + (y-hem)*(.16*sin(x*1.23)+.08)
    ease = .32+.63*bell((a-8.2)/1.64)+.5*bell((a-1.82)/1.17)
    d += ease*.014*sin(4.07*gather+side)*bell((y-hem-.4)/.86)
    d += .058*bell((y-hem-.27)/.26)-.052*bell((y-hem)/.09)-.058*bell(y/.072)
    d *= smooth(0,.95,fall+1-rise)*smooth(1,.94,a/width(y))
    if side==1:
        d *= .15+.85*smooth(.48,2,a)
    # Press each welt flat over its backing. Preserve the slight
    # pucker where the topstitch comes down to the zip tape.
    if side>0:
        d*=1.-.68*bell((x-5.27)/3.47)*bell((y-17.68)/1.19)
        d*=1.-.56*bell((y-8.26+(a-7.)*.84)/1.23)*bell((a-7.)/2.83)
        d+=.036*crimp(x,y,(8.37,17.05),1.57,1.03,.17)
        d-=.075*crimp(x,y,(2.25,17.75),1.1,1.22,.26)
    # Pitch the upper back slightly forward and release the front below
    # the waist. A rigid centreline made the zip hang like a straight rod.
    bias = -.28*bell((y-10.8)/6.8) + .19*bell((y-3.9)/3.4)
    if side>0:
        # The pocket welts are held at the ends. The lighter panel in
        # between eases around the thick corners as each tack pulls.
        phase = hand*.59+.42
        below = .661*(a-4.68)+.751*(y-10.23)
        across = .751*(a-4.68)-.661*(y-10.23)
        d -= .036*bell((abs(below)-.58)/.12)*smooth(-.28,.01,across)*smooth(6.56,6.,across)
        d += .035*bell((abs(below)-.791)/.25)*bell((across-3.1)/2.98)
        d += .012*bell((across-3.)/3.6)*bell((abs(below)-.64)/.42)*sin(8.1*across+phase+.51*sin(2.7*across))
        d += .025*crimp(a,y,(4.79,9.94),1.57,2.1,.32)
        d -= .032*crimp(a,y,(8.99,6.54),2.34,.91,.32)
        d += .014*bell((x-5.5)/3.)*bell((abs(y-17.68)-.68)/.43)*sin(x*8.68+.41*sin(y*11.2+x*6.3))
    # Carry the roll of the shoulder beyond the last chest fold.
    roll = smooth(14.1,20.7,y)*smooth(6.45,9.49,a)*rounding
    base = side*(z+d*smooth(0,.055,fall+1-rise)+.96*roll) + bias
    return base


# Roll the unprinted side seam inwards as the weight of the arm compresses
# the body. Use one curve over the two faces. The inboard turn reaches
# its deepest point where the sleeve head is sewn to the shell.
side_fold = curve([0,2,5,8,11,13,14.5,16.8,18.8,19.5],[0,.0,.15,.25,.52,.69,.98,2.89,4.74,4.94])
def side_position(x,y,z):
    theta = np.arccos(np.clip(abs(x)/width(y),0,1))*156/pi
    seam = smooth(19.,0.,theta)
    # The welt stays on the flat part of the chest.
    w = smooth(14.,0.,theta)
    f = smooth(8.,15.,y)
    amount = side_fold(np.clip(y,0,19.5))
    px = x - np.sign(x)*amount*((1-f)*w+f*seam)
    centre = -.28*bell((y-10.8)/6.8) + .19*bell((y-3.9)/3.4)
    # Keep the rounded shoulder volume out of the side seam.
    amount = smooth(10.,17.,y)
    closure = 1.-smooth(15.,0.,theta)*amount
    pz = centre + (z-centre)*closure*smooth(0.,1.,theta)
    return vec(px,y,pz)

# Refit over the actual folds. Include the entire cross-section, including
# the return at each side. Measure on precisely the ring samples we export.
def fitted_radius(station, tape):
    x = width(station)*sin(np.linspace(-pi/2,pi/2,157))
    def error(r):
        return sum(np.linalg.norm(np.diff(side_position(x,station,panel(x,station,s,r)),axis=0),axis=1).sum()
                   for s in (1,-1))-tape
    return brentq(error,.15,8)


radii = [fitted_radius(0,spec["SWEEP"]),fitted_radius(waist,spec["WAIST, 7 IN BELOW ARMHOLE"]),
         fitted_radius(chest,spec["CHEST, 1 IN BELOW ARMHOLE"])]
# A twice-continuous drape through the measured stations avoids a band
# of changing curvature across the chest in grazing light.
depth = CubicSpline([0,2.25,waist,chest,20,24,27.5,30],
                    [radii[0],radii[0]+.35,radii[1],radii[2],4.12,3.11,2.04,1.8],
                    bc_type=((1,.034),"natural"))


# Open the shell along two meridians and loft the sleeve heads directly
# from those edges. The old floating tube intersected the upper shell.
def turn_direction(surface, flip, zone):
    # At the return of a pressed fold the two faces span different
    # distances. Bisect unit tangents to avoid a sharp step on the lip.
    along=unit(np.diff(surface,axis=1))
    vertical=unit(np.gradient(surface,axis=0))
    tangent=along[:,zone-1]+along[:,zone]
    return unit(np.cross(tangent,vertical[:,zone]))*(-1 if flip else 1)


join_y = 19.50
cut = 59

def turn_hem(shell,lining,cutoff,kind,flip,wrap):
    # Roll the outside ply down over the cord of the edge and up into
    # the facing. The outside and the folded return share their full
    # edge with the shell and the lining, including the side seams.
    body=shell[0]; interior=lining[0]
    mid=(interior+body)*.5
    half=(body-interior)*.5
    length=np.linalg.norm(half,axis=1,keepdims=True)
    if wrap:
        aim=unit(shell[0]-shell[2])
        span=unit(np.gradient(mid,axis=0))
        drop=unit(np.cross(half,span))
        drop*=np.sign(np.sum(aim*drop,axis=1,keepdims=True))
        drop[0]=drop[-1]=unit(drop[0]+drop[-1])
    else:
        drop=np.array([0.,-1.,0.])
    curve=pi*np.linspace(0.,1.,11)[:,None,None]
    detail=.00079*sin(mid[:,0]*36.43+mid[:,2]*8.71)
    r=.049+.012*sin(mid[:,0]*2.165-.823*mid[:,2])+.008*cos(mid[:,0]*5.244+.543*mid[:,2])
    r+=.0038*cos(8.57*mid[:,0]+3.799*mid[:,2])+detail
    depth=(.24*length+.676*r[:,None]) if not wrap else (.55*length+.34*r[:,None])
    cap=mid+half*cos(curve)+drop*depth*sin(curve)
    cap[0]=body;cap[-1]=interior
    turned=np.concatenate((cap,lining[1:cutoff+1]),axis=0)
    # Signed distance into the inner band, then the overlap where the
    # blanket is attached to it. Keep the width along the actual cloth.
    d=arc(turned,0)
    d-=d[10:11].copy()
    around=arc(shell[:1],1)
    shade=.88-.44*smooth(.0,.49,d)+.054*bell((d-.13)/.173)
    patch(turned,kind,shade,vec(around,d),flip=flip,wrap=wrap)


bodies = {}
neck_edges={}
turns = {}
shoulder_normals = {}
for side in (1,-1):
    u,v = grid(177,157)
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
    # Pin both sides of the shoulder to a common centre line. The
    # square root in the rolled section magnifies tiny differences
    # between the front and the back, which split the grazing edge.
    seam = abs(x[-1])>3.59
    z[-1,seam] = 0.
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
    pos = side_position(x,y,z)
    work_collar.neckline(pos,side,bodies)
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
    shoulder_normals[side] = {0: upper[-1]}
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
            f *= smooth(0,1.42,z1)
            height_over = .189-.064*smooth(21.82,24.85,height)
            z_tip += .11*smooth(21.12,23.62,height)
            minimum = z1 + height_over
            z_tip = .5*(z_tip + minimum + np.hypot(z_tip-minimum, .071))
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
        if side != 0:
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
        turns[side,hand] = band
        start = ao[base:,i,None]*(1-u)+ao[base:,j,None]*u
        shade = start*(1-f[:,None]) + f[:,None]*(1-.55*smooth(11,15,np.arange(len(dx)))[None,:])
        across = a-x_tip[:,None]
        if side < 0:
            # Unwrap around the lip so the topstitch is sewn just once.
            across[:,13:] = abs(across[:,13:])
        fold_uv = vec(across,height[:,None])
        patch(band,48 if side<0 else 16,shade,fold_uv,flip=hand*side<0)
        bn = cloth[-1][1].reshape(band.shape)
        zcorner=np.arange(17,21)
        bn[:,zcorner]=turn_direction(band,hand*side<0,zcorner)
        for section,matched in ((bn[:join_row-base+1,0],centre_normals[:,left]),(bn[join_row-base:,0],upper[:,left])):
            section[:] = matched[:] = unit(section+matched)
        if side < 0:
            edge_normals = bn[:join_row-base+1,-1]
            edge_normals[:] = wing_normals[hand][:] = unit(edge_normals + wing_normals[hand])
        upper_normals[:,left] = bn[join_row-base:,-1]
        shoulder_normals[side][hand] = bn[-1]
    bodies[side] = pos, upper_normals
    region = np.s_[join_row:,78-cut:79+cut]
    # Dark turned hem edge and reverse. No art on the lining.
    lin = pos.copy()
    lin[:,:,2] *= .952 - .27*smooth(24.62,26.28,y)*smooth(2.52,3.21,abs(x))
    lin[:,:,0] *= .988
    pressure = smooth(12.9,17.1,y)*smooth(8.91,9.44,abs(x))*smooth(20.,19.52,y)
    lin[:,:,2] += .171*side*pressure*smooth(0.,1.88,abs(z))
    neck_edges[side]=work_collar.facing(pos,lin,side)
    hem_row=np.argmin(abs(v[:,0]*28-hem))
    inward=smooth(4.6,2.21,lin[...,1])
    lin[...,0]*=1.-.004*inward
    lin[...,2]*=1.-.019*inward
    patch(lin[np.r_[np.arange(hem_row,join_row,2),join_row]],96,.46,flip=side>0)
    patch(lin[region],96,.46,flip=side>0)
    turn_hem(pos,lin,hem_row,94,side>0,False)


# Smooth the normals over that pinned edge. The topstitch is
# offset forward of it, so it should have no visible crease.
for section,front in shoulder_normals[1].items():
    back=shoulder_normals[-1][section]
    connected=seam[78-fixed:79+fixed] if section==0 else slice(None)
    front[connected]=back[connected]=unit(front[connected]+back[connected])

# Silhouette samples from the front and back photographs, aligned
# at the collar and hem. These guide the pose only. The sleeve tape,
# bicep and cuff measurements still come from the size chart.
crown_y = 22.36
outline = curve([-4,-1.65,0,2,4,7,10,14,17,join_y,21,22,22.75,23.5,24,24.5,25,25.5,26],
                [18.26,17.86,17.493,17.03,16.533,15.723,14.886,13.78,12.92,12.16,11.67,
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
    rows = 174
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
    # Hold the outside edge straight. Let a small amount of cloth
    # collect at the inside elbow and at the turn of the tab.
    across = cos(theta)
    def crease(origin, pitch, radius, bow, centre, span):
        line = origin + pitch*across + bow*across**2 + .38*t + .17*t*across
        s = (h-line)/radius
        return (bell(s)-.72*bell((s+1.23)/.64))*bell((across-centre)/span)
    pull = .038*sin(6*theta+.11*h+.5*side)*bell((h-17)/8)
    pull += .053*sin(7*theta+.29*h+side)*bell((h-19)/6)
    pull += .052*crease(12.33+.9*side,-2.39*side,1.3,.67,.73,.59)
    pull -= .06*bell((across-.46+.206*sin(.23*h+side))/.24)*bell((h-15)/4.5)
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
    pull *= smooth(22,17,h)*(.54-.42*smooth(.4,.96,across))
    # Shorter tension folds converge on the vent. Keep the sleeve crown
    # undisturbed and ease out before the pressed outer crease.
    vent_tension = (h - 4.63 - side*.32 - .88*t - .73*across + .23*sin(4*theta+side))
    pull += .038*bell(vent_tension/.51)*bell((across+.53)/.55)
    pull += .023*sin(5*theta+side+.18*h)*bell((h-3.2)/2.3)
    pull += .029*crease(2.3,-.69,.68,-.38,.07,.89)
    active=smooth(.048,.74,abs(t))*smooth(-1.,-.44,across)
    relief=.046*crease(10.1+side*.54,-1.18*side,1.35,.17,.18,.79)*active
    edge_turn=h-1.92-.77*across+.36*t-.14*sin(3*theta+side)
    relief+=active*(.056*bell((edge_turn+.37)/.57)-.037*bell((edge_turn-.35)/.36))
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
    z += np.sign(t)*relief
    # Soften the forearm taper where the folded cuff is buttoned.
    x += side*.025*sin(3.79*h+.64*side)*bell((h-1.28)/1.37)*across
    y += .025*sin(3*theta+h*1.14)*bell((h-2)/3)
    y += (.05*sin(5*theta+side)*t*t - .099*smooth(-.16,-.91,across))*bell(h/1.4)
    y += .093*bell((across+.984)/.06)*bell(h/.26)
    # At the outer wrist the canvas bulges a little above the opened
    # cuff, then follows the turn and narrows at the stitched edge.
    x += side*(.154*bell((edge-.63)/.9)-.091*bell((edge+.065)/.4))*smooth(.2,.98,across)*smooth(.45,1.78,h)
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
    # after setting the pitch of the hanging sleeve.
    k0 = fit_ring(x,y,z,0,spec["SLEEVE OPENING, CLOSED"])
    k1 = fit_ring(x,y,z,bicep_row,spec["BICEP, 1 IN BELOW ARMHOLE"])
    centre_z = z[:,:1]  # Scale around the measured outer ridge.
    k = 1 + (k0-1)*smooth(7,0,h) + (k1-1)*smooth(11,bicep,h)
    z = centre_z + (z-centre_z)*k
    # The inside of the pleat needs clearance over the rear bicep.
    z+=.107*bell((abs(x)-9.48)/.68)*bell((y-17.71)/1.07)*smooth(-.48,-.67,t)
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
    # The two free edges at the outside of the forearm are sewn
    # along their common section, below the sleeve cap.
    pos[:,-1] = pos[:,0]
    # Sew the inner half of the sleeve to the folded side of the body.
    # Insert four meridians in the flat part of the sleeve for a shared
    # edge with the same vertex count and positions on each side.
    wing = 78+side*np.arange(cut,79)
    front, back = [bodies[face][0][:join_row+1,wing] for face in (1,-1)]
    seam = np.concatenate([front,back[:,-2::-1]],axis=1)
    seat = curve(front[:,0,1],seam)(np.clip(y[:,0],0.,join_y))
    extra_cols = [30.5,35.5,40.5,45.5]
    marks = np.sort(np.r_[np.arange(77),extra_cols])
    def extend(data):
        lo,hi = np.floor(marks).astype(int),np.ceil(marks).astype(int)
        scale = (marks-lo).reshape((1,-1)+(1,)*(data.ndim-2))
        return data[:,lo]+(data[:,hi]-data[:,lo])*scale
    grown = extend(pos)
    # The cuff passes the hem tabs. Let the folded return slide
    # down along the side as the forearm moves forward at the elbow.
    height = grown[:,:,1]
    wall = curve([0,1.8,3.,6.,10.,12.5,15.,17.,19.5],[10.24,10.269,10.18,10.086,9.966,9.85,9.62,9.51,9.30])
    gate = smooth(12.,10.9,abs(grown[:,:,0]))*smooth(-.41,1.4,height)
    # Continuous return behind the front welt. Ease the fabric round
    # the elbow so the inside crease opens without pinching shut.
    span = smooth(8.61,10.03,height)*smooth(14.18,12.04,height)*smooth(18.,22.,marks)*smooth(37.,29.,marks)
    grown[:,:,2] += span*(gaussian_filter1d(grown[:,:,2],1.906,axis=1)-grown[:,:,2])
    offset = smooth(.58,1.29,grown[:,:,2])
    tuck = smooth(.25,1.177,height)*smooth(15.49,9.24,height)*(.505+.044*np.cos(1.63*height+side*.63)+.172*bell((height-5.74)/1.24)+.14*bell((height-12.93)/.67)-.183*bell((height-10.25)/1.))
    axis = wall(np.maximum(height,0)) + .071*np.cos((marks-40)*pi/42)[None,:]**2
    axis -= offset*tuck
    axis -= (.382+.013*side)*smooth(1.75,3.06,height)*smooth(8.41,7.46,height)*smooth(.58,.953,grown[:,:,2])
    excess = axis-abs(grown[:,:,0])
    grown[:,:,0] += side*.5*(np.hypot(excess,.258)+excess)*gate
    # Model canvas-to-canvas contact along the fitted, rounded sides.
    # A small positive clearance leaves a soft shadow in the crease.
    for j in range(len(seat)):
        low = height[j,0]
        if low < 1.6 or low > 11.14:
            continue
        zc,xc = seat[j,::-1,2],side*seat[j,::-1,0]
        surf = curve(zc,xc)
        zs = grown[j,:,2]
        delta = np.clip(zs,zc[0],zc[-1])
        limit = surf(delta) - abs(zs-delta)
        limit += .044 - .004*bell((low-6.36)/1.41)
        d = limit-side*grown[j,:,0]
        grown[j,:,0] += smooth(11.79,10.72,abs(grown[j,:,0]))*side*.5*(d+np.hypot(d,.031))*smooth(1.6,2.88,low)*smooth(11.,8.,low)
    r = np.arange(39)
    half = np.minimum(r,38-r)[None,:]/19.
    line = height[:,:1]
    close = smooth(19.5,18.41,line)
    gap = (.145 + .035*smooth(18.1,14.5,line))*close
    seat[:,:,0] += side*gap
    seat[:,:,2] -= (.048+(.015+.053*smooth(18.6,15.4,line))*(1-half))*close*np.sign(seat[:,:,2]+.19)*(1.-half)
    # Measure along the tube, including the tucked excess under
    # the shoulder. Pin the crease endpoints and the outside outline.
    def press(distance):
        p = grown.copy()
        fold = seat.copy()
        fold[:,:,0] -= side*distance*close*smooth(14.,18.6,line)*smooth(.08,1.,half)
        alpha = smooth(9.,15.8,line)[:,:,None]
        inside = p[:,21:60]
        target = inside*(1-alpha)+fold*alpha
        target[:,:,1] = inside[:,:,1]
        for j,k in [(21,-1),(59,1)]:
            move = target[:,0 if k<0 else -1]-p[:,j]
            band = j+k*np.arange(1,12)
            t = smooth(11.,0.,np.arange(1,12))
            p[:,band] += move[:,None]*t[None,:,None]
            contact = smooth(9.8,14.15,line)*smooth(19.5,19.08,line)
            # Bring the sleeve around the root towards the bicep.
            a = p[:,j+8*k]
            b = target[:,0 if k<0 else -1]
            t = np.linspace(0.,1.,9)[None,1:-1]
            reach = t-.39*t*(1.-t)
            t1 = t*(1.-t)
            start = b[:,None,:]*(1.-reach[:,:,None])+a[:,None,:]*reach[:,:,None]
            turn = .77-.15*smooth(15.,17.78,line)
            q = smooth(19.21,18.33,line)*smooth(12.7,15.,line)
            start[:,:,2] -= k*turn*4*t1*(.23-q*.51)
            band = j+k*np.arange(1,8)
            p[:,band] += contact[:,:,None]*(start-p[:,band])
        p[:,21:60] = target
        return p
    def bicep_error(distance):
        ring = press(distance)[bicep_row]
        return np.linalg.norm(np.diff(ring,axis=0),axis=1).sum() - spec["BICEP, 1 IN BELOW ARMHOLE"]

    distance = brentq(bicep_error,-1.84,2.)
    grown = press(distance)
    assert np.allclose(grown[-1,21:60],seam[-1],atol=1.e-6)
    keep = np.where(np.remainder(marks,1)==0)[0]
    pos = grown[:,keep]
    length = arc(pos,0)
    # Put the cuff seam and the top of the outer arm seam at the measured
    # arclength. Keep constant cross sections around the underarm.
    tape = h+(length-h)*smooth(8,4,h) + cup
    tape += (length[-1,0]-h[-1,0])*smooth(bicep,join_y+2.44,h)*smooth(-.64,1,cos(theta))
    ao = 1-.09*smooth(.05,-.95,cos(theta))*smooth(-.6,3,h)*smooth(24,17,h)
    ao -= .18*bell((tape-cuff)/.11)*vent
    ao -= .016*bell((cos(theta)+.35)/.4)*bell((h-13)/7)
    ao -= .39*bell(np.linalg.norm(pos-pos[8,47],axis=-1)/.403)
    sleeves[side] = pos
    patch(grown,32,extend(ao),extend(vec(theta*2.2,tape)),flip=side>0,wrap=True)
    arm_normals = cloth[-1][1].reshape(grown.shape)
    corners=np.r_[19:24,57:62]
    arm_normals[:,corners]=turn_direction(grown,side>0,corners)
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
        # Keep the top edge tangent to the turned shoulder. The panel has
        # closely spaced marks at the fold. Treating those rows as uniform
        # sawed notches into both edges of the action pleat on the way up.
        station = arc(rim[:,None,:],0).reshape(-1)
        step_lo, step_hi = np.diff(station)[:-1], np.diff(station)[1:]
        t = (step_lo/(step_lo+step_hi))[:,None]
        cap_depth = cap[:,1:-1,2]
        for _ in range(5):
            estimate = (1.-t)*cap_depth[:-2]+t*cap_depth[2:]
            cap_depth[1:-1] += .56*(estimate-cap_depth[1:-1])
        # Settle the back of the shoulder against the underside of the
        # pleat. Measure its return on the actual rolled panel, leaving the
        # same space for three layers on both shoulders. Ease the excess
        # out over the sleeve and taper the contact into the upper turn.
        turn_band = turns[face,side]
        lip = np.interp(level[:,0],turn_band[:,12,1],side*turn_band[:,12,0])
        root_x = side*rim[:,0]
        width_out = np.maximum(0.,lip-root_x)
        cast = lip-.08*width_out
        underside = np.interp(level[:,0],turn_band[:,15,1],face*turn_band[:,15,2])
        sleeve_z = np.array([np.interp(mark,side*row[::-1,0],face*row[::-1,2])
                             for mark,row in zip(cast,cap)])
        space = .108 if face<0 else .163
        lift = gaussian_filter1d(np.maximum(0.,underside-sleeve_z-space),1.86)
        active = smooth(19.5,20.98,level)*smooth(25.41,24.57,level)
        active = active * smooth(.0,.22,width_out)[:,None]*smooth(.0,.32,s)*smooth(1.,.892,s)
        reach = .318+.402*width_out
        pressure = lift[:,None]*active*bell((side*cap[:,:,0]-lip[:,None]-.083)/reach[:,None])
        cap[:,:,2] += face*pressure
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
        normals[0] = arm_normals[-1,keep[pick]] = unit(normals[0]+arm_normals[-1,keep[pick]])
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
    for i,(edge,base,n) in enumerate([(ridge[0],seam[0],face[0]),(ridge[:,0],seam[:,0],face[:,0])]):
        patch(np.stack([edge,base-n*.036]),112,.19,flip=(side<0)==(i==0))

    lining=grown[:51].copy()
    lining[...,0]+=(extend(centre[:51])*side-lining[...,0])*.052
    lining[...,2]+=(lining[...,2].mean(1,keepdims=True)-lining[...,2])*.103
    patch(lining[19:],96,.27,flip=side<0,wrap=True)
    turn_hem(grown,lining,19,95,side<0,True)


# Sew the stand from the lining over the roll to the two collar points.
work_collar.build(neck_edges,bodies)


# Radiused hardware with separately modelled rims. The same parts sit in
# two orientations, along centre front and under the chest pocket lips.
def snap(centre,panel,scale=1.,seat=.193):
    # Fit a local seat to the rolled sleeve, tab or waist. The cuff
    # has both pitch and roll, so assuming a vertical axis slices the
    # top of the stud off where it meets the heavier turned fabric.
    diff = panel.reshape(-1,3)-centre
    reach = np.linalg.norm(diff,axis=1)
    frame = diff[reach < .71*scale]
    axis = np.linalg.svd(frame,full_matrices=False)[2][-1]
    axis *= -np.sign(axis[2])
    right = unit(np.cross(axis,[0,1,0]))
    up = unit(np.cross(right,axis))
    support = np.max(diff[reach<.53*scale]@axis)
    foot = centre+axis*(support+.017)
    # Pressed copper alloy cap. Roll the perimeter back under itself
    # and sink a narrower tang into the seam below.
    section = [[0,.138,.81],[.06,.137,.86],[.144,.131,.86],[.27,.113,.82],
               [.324,.091,.71],[.342,.071,.31],[.354,.063,.20],
               [.364,.095,.49],[.375,.107,.73],[.389,.111,.96],
               [.404,.109,.95],[.418,.097,.88],[.425,.082,.71],
               [.428,.062,.62],[.427,.039,.55],[.420,.022,.36],
               [.407,.015,.23],[.396,.012,.22],[.354,.009,.16],
               [.335,.001,.09],[.315,-.51*seat,.05],[.267,-seat,.06]]
    u,v = grid(len(section),59)
    r,h,shade = np.array(section).T[:,:,None]
    x,y,z = centre
    h = h+.005*sin(2*pi*u+x)*r+.00063*sin(21*2*pi*u)*r
    shade = shade*(.947+.03*cos(7*u*pi*2+x)+.023*sin(44*pi*u+y))
    span = right*(r*cos(2*pi*u))[...,None]+up*(r*sin(2*pi*u))[...,None]
    patch(foot+scale*(span+axis*h[...,None]),ao=shade,metal=True,wrap=True)
    normals = hardware[-1][1].reshape(*u.shape,3)
    normals[0] = axis


def slider(bx,by):
    x=bx-.37
    z=panel(x,by,1)+.104
    toe=panel(x-.551,by-.023,1)+.17
    slide(vec(x,by,z),(toe-z)/.594,size=.594,length=.917,slant=.058,
          horizontal=True,shape='loop')

# Seat the turned pockets on the final running mesh. Work in the same
# two triangles as the exported grid, so a wrinkle between adjacent rows
# cannot come out through a pocket corner or the edge of the tape.
# The upper zip follows the fitted chest through to the neckline.
tape_seat=bodies[1][0][join_row-1:,69:88].reshape(-1,3)
tape_depth=LinearNDInterpolator(tape_seat[:,:2],tape_seat[:,2])


def garment_surface(x,y):
    body = bodies[1][0]
    y0 = body[:join_row+1,78,1]
    ii = np.clip(np.searchsorted(y0,y)-1,0,join_row-1)
    yy = np.clip((y-y0[ii])/(y0[ii+1]-y0[ii]),0.,1.)
    # Locate the local angular segment, then compare with its diagonal.
    jj = np.clip(np.floor(78+np.arcsin(x/width(y))*156/pi).astype(int),1,154)
    for _ in range(3):
        lo = body[ii,jj,0]*(1.-yy)+body[ii+1,jj,0]*yy
        hi = body[ii,jj+1,0]*(1.-yy)+body[ii+1,jj+1,0]*yy
        jj = np.where(x<lo,jj-1,np.where(x>hi,jj+1,jj))
    a,b,c,d = body[ii,jj],body[ii,jj+1],body[ii+1,jj],body[ii+1,jj+1]
    cut = (1.-yy)*b[...,0]+yy*c[...,0]
    fc = (1.-yy)*b[...,2]+yy*c[...,2]
    slope0 = (b[...,2]-a[...,2])/(b[...,0]-a[...,0])
    slope1 = (d[...,2]-c[...,2])/(d[...,0]-c[...,0])
    fit = fc + (x-cut)*np.where(x<cut,slope0,slope1)
    free = panel(x,y,1)
    result = free + (fit-free)*smooth(join_y+1.,join_y,y)*.87
    top=(y>join_y-.05)&(abs(x)<1.02)
    if top.any():
        target=tape_depth(x[top],y[top])
        assert np.isfinite(target).all()
        result[top]+=smooth(join_y-.05,join_y+.41,y[top])*(target-result[top])
    return result


def pocket_curve(along,side):
    return .022*sin(1.74*along+side)+.006*cos(4*along)+.003*sin(9*along)


def welt(ax,ay,bx,by,w,side,chest):
    length = np.hypot(bx-ax,by-ay)
    dx,dy = (bx-ax)/length,(by-ay)/length
    u,v = grid(73,143)
    along = length*u
    # Slight compression and roll at a bartacked end. The opening sits
    # between independently curved edges, recessed under the outer cloth.
    end = length*np.minimum(u,1-u)
    waviness = .007*sin(4.1*along+side)+.002*sin(10*along+side)
    s = (v*2-1)*(w + waviness - .058*bell(end/.08))
    # The upper lip is stretched over the top of the opening.
    # Give each welt a different bias, with tacks locking both ends.
    ripple = sin(3.47*along+side*.6+.76*sin(3.2*v))
    bend_weight = .74 if chest else 1.18
    s += (.022*ripple + .012*cos(1.51*along+2.65*side))*bend_weight*smooth(0.,.63,end)
    along += (.018+.005*side)*sin(v*pi)*np.sign(2*u-1)*bell(end/.16)
    bend = pocket_curve(along,side)
    x = (ax+along*dx-s*dy)*side
    y = ay+along*dy+s*dx+bend
    q = (v*2-1)*(w+waviness-.058*bell(end/.08))
    border = np.minimum(end,(w+waviness-.058*bell(end/.08))-abs(q))
    d = abs(q)
    open_part = smooth(.127,.264,end)
    gap = (.072 if chest else .021+.024*sin(pi*u)**2+.009*cos(2.61*along+side))
    # Cut the welt from doubled canvas. Compress the edge onto
    # the shell. A slightly deeper lip casts on the one beneath.
    lay = .5+.5*np.tanh(q/.071)
    front = .11*sin(1.97*along+side)+.063*cos(3.28*along-side)
    curl = (.077+.033*lay+.02*ripple+.047*front)*bell((d-.083)/.138)
    lift = open_part*(curl+.045*bell((d-.195)/.212))
    height = .032+.013*smooth(.015,.124,border)
    height += lift*smooth(gap*.5,gap+.061,d)
    height += .022*bell((border-.052)/.038)+.011*bell((border-.236)/.087)
    height -= .014*bell((border-.112)/.03)+.015*bell((border-.178)/.026)
    height += .009*bell((d-.41)/.11)*cos(15.04*along+sin(along*3.11)+side)
    height += .006*sin(41.*along+.72*sin(along*3.7))*bell((border-.092)/.095)
    height += .011*sin(17.82*q+side)*bell((end-.21)/.16)
    height -= .013*bell(d/gap)*open_part
    ao = 1.-.15*bell((border-.015)/.017)-.095*bell((border-.161)/.031)
    ao -= .66*bell(d/(gap+.022))*open_part
    ao *= 1.-.18*bell((end-.049)/.031)
    ao -= .094*bell((end-.161)/.041)*(.5+.5*cos(q*97.))
    z = garment_surface(x,y)+height
    p = vec(x,y,z)
    return p,ao,along,border


def turned_edges(p,depth,flipped,shade):
    # The two short returns face in opposite directions, as do the
    # two long ones. Match the winding of each rolled edge to its welt.
    for i,edge in enumerate((p[0],p[-1],p[:,0],p[:,-1])):
        inner=edge+[0.,0.,depth]
        patch(np.stack([edge,inner]),112,shade,flip=flipped!=(i in (0,3)))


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
    turned_edges(p,-.077,side<0,.46)
    if chest:
        x = np.linspace(ax+.19,bx-.37,96)
        y = ay+(x-ax)*(by-ay)/(bx-ax)+pocket_curve(x-ax,side)
        teeth(x,y,panel(x,y,1)+.061,True)
        slider(bx,by+pocket_curve(bx-.37-ax,side))


def zipper_path(v):
    # Centre the stops. Both turned edges and all teeth share the run.
    bow = .032*sin(v*13)+.011*sin(v*28)+.035*sin(v*39)*bell(v/.19)
    return bow + .014*sin(v*81+sin(v*31))*sin(pi*v) + .023*sin(v*92)*bell(v/.23)


pocket(1,True)
for side in (-1,1):
    pocket(side)
    # Place the cuff stud along the return of the sleeve.
    snap(sleeves[side][8,47],sleeves[side],.81)
    # Centre tape. The lips meet above the teeth.
    u,v = grid(236,28)
    bow = zipper_path(v)
    # The two selvedges close over the chain, separating near each stop.
    opening = .035+.089*bell(v/.021)+.039*bell((v-.08)/.062)+.066*bell((v-.99)/.047)
    opening += .007*sin(v*39+side) + .009*cos(v*23.26-.1*side)
    x = side*(opening+.543*u+(.016*cos(v*62+side)+.006*cos(v*177+side))*(.18+.82*u))+bow
    y = .008+(23.02+.39*u)*v
    neck_cut=neck_edges[1][0]
    y+=smooth(.923,1.,v)*(np.interp(x[-1:],neck_cut[:,0],neck_cut[:,1])-.013-y[-1:])
    z = garment_surface(x,y)
    rim = .066+.088*smooth(0,.143,u)+.013*sin(u*3.1)-.103*smooth(.66,1,u)
    rim += .018*sin(y*5.77+side+sin(y*1.64))*bell((u-.49)/.4)
    rim += .017*sin(y*9+side+.43*sin(y*3.6))*bell((u-.84)/.24)*bell((y-2.1)/3.01)
    rim -= .035*bell((u-.48)/.051)+.035*bell((u-.92)/.052)
    ao = .99-.45*bell(u/.061)-.19*bell((u-.48)/.051)-.21*bell((u-.92)/.045)
    rim = .5*(rim+.037+np.hypot(rim-.037,.014))
    patch(vec(x,y,z+rim),144,ao,vec(y,u*.543),flip=side<0)
    tape_top=np.stack((vec(x,y,z+rim)[-1],vec(x,y,z-.019)[-1]))
    patch(tape_top,112,.61,flip=side<0)
    # Close off the bottom of the bias tape around the stop.
    # Keep its thickness visible under the front edge at grazing angles.
    outer=vec(x[0],y[0],z[0]+rim[0])
    under=vec(x[0],y[0],z[0]-.035)
    fall=np.linspace(0.,pi,9)[:,None,None]
    tip=.5*(outer+under)+.5*(outer-under)*cos(fall)
    tip[...,1]-=.039*sin(fall[...,0])
    turn_uv=vec(-arc(tip,0),u[0]*.543)
    patch(tip,144,.75,turn_uv,flip=side>0)
    # Return the rolled edges into the front panel.
    for i in (0,-1):
        patch(np.stack([vec(x,y,z+rim)[:,i],vec(x,y,z-.035)[:,i]]),112,.31,flip=(side<0)==(i==0))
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
    turned_edges(p,.2,side>0,.35)
    snap(vec(7.89*side,1.09,panel(7.89*side,1.09,-1)),bodies[-1][0],seat=.104)
    snap(p[11,17],p)

y = np.linspace(.09,23.099,329)
v = y/23.16
line=vec(zipper_path(v),y,garment_surface(zipper_path(v),y)+.078)
teeth(*line.T,width=1.127)
# Both turned lips of the opening support the pull when it drops.
tape=np.concatenate([p for p,_,_,data,_ in cloth if round(data[0,1]*255)==144])
mount_slide(tape,line,size=1.053,length=.994,slant=.02)
stop(line[0]+vec(0,.031,.028),width=.225,height=.144,tilt=.064)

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
    nbr = np.minimum(nbr,len(pts)-1)
    # Keep the outside of the shoulder fair across panel joins, but
    # do not blend across the two faces of the turned-back pleat.
    normals = np.vstack([n for _,n,*_ in patches])
    agree = np.einsum('ik,ijk->ij',normals[indices],normals[nbr])
    w *= smooth(.13,.69,agree)
    w /= w.sum(axis=1,keepdims=True)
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


export_model(args.dest, "work-jacket", bend)
