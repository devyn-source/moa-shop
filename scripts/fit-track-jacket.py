"""Drape the size M nylon jacket. The reference guides the pose only.
Run python3 scripts/fit-track-jacket.py --dest /tmp/track
then node scripts/studio-visibility.mjs /tmp/track/models track-jacket.
Requires numpy, scipy, gltf-transform and Blender.
"""
from pathlib import Path
import argparse
import json
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter1d
from scipy.interpolate import PchipInterpolator as curve, CubicSpline
from scipy.optimize import brentq
from studio_mesh import sin, cos, pi, cloth, hardware, vec, smooth, bell, unit, grid, patch, arc, oval, teeth, export_model

shop = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--dest", type=Path, required=True)
args = parser.parse_args()
chart = json.loads((shop / "lib/garment-specs.generated.json").read_text())["track-jacket"]["sizeChart"]
spec = {p["name"]: p["bySize"][chart["baseSize"]] for p in chart["poms"] if not p["_assumed"]}
length = spec["FRONT BODY LENGTH"]
chest = length - spec["ARMHOLE DROP"] - 1
sweep = spec["HEM FOLDED HEIGHT"] / 2
assert chart["baseSize"] == "M" and length == 26 and chest == 12.5


# One continuous shell from the hem to the collar. The meridians turn
# around at the sides. Width here is projected, not a flat measurement.
neck = spec["NECK WIDTH"]/2
stand = spec["CB COLLAR HEIGHT"]
armhole = chest+1
join = 18
half, cut, neck_col = 88, 60, 25
ang = np.linspace(-pi/2,pi/2,2*half+1)
width = curve([0,.18,1.5,3.7,8,12.5,18,26],[7.42,7.53,7.94,8.55,8.71,8.65,8.55,8.55])
slope = curve([neck,5.6,7,7.53],[26,24.98,24.19,23.83])


def hem_pose(y):
    return y+1.75*smooth(5,0,y)


def cross_section(a,y,r,face):
    x = width(y)*sin(a)
    # Relax broad folds through the middle. Pinch a handful of shorter
    # folds into each end of the elastic, backing off under the zip.
    ax = abs(x)
    front = face==1
    t = x+.14*y*sin(.52*x+face)+.23*sin(2*x+face)
    pucker = (.114*sin(3.52*t)+.092*sin(6.2*t+1.42)+.041*sin(10.4*t))
    tension = (pucker + .135*sin(1.52*t+.2*y))*np.exp(-y*.55)
    tension += .13*bell((ax-4.3-.83*y)/.61)*bell((y-1.36)/1.55)
    tension -= .1*bell((ax-4.67-.76*y)/.28)*bell((y-1.44)/1.8)
    tension += .17*bell((ax-.68*y-1.42)/.55)*bell((y-1.86)/1.77)
    tension += .066*sin(1.6*x+.49*sin(y*.79)+face)*bell((y-8.)/8.8)
    tension += .11*sin(.84*x-.174*y)*bell((y-12.)/8.8)
    if front:
        tension *= smooth(.35,1.3,ax)
        tension += .033*sin(4.38*y+.76*ax+sin(y*1.9))*bell((ax-.51)/.47)
    else:
        tension += .22*sin(1.07*x+.29*y)*bell((y-8)/8.7)
    z = (r*np.sqrt(1+.745*sin(a)**2)+tension*smooth(18,14,y))*cos(a)
    # Fold back the side panel under the arm. The return takes up
    # cloth instead of inflating the shell to fit the half chest.
    turn = smooth(1.06,1.5,abs(a))
    x *= 1-(.392+.069*smooth(4,0,y))*turn
    z *= 1+.35*turn
    by = np.copy(y)
    if not front:
        by = by + (length-spec["BACK NECK DROP"]-spec["BACK BODY LENGTH"])*smooth(1.7,.75,y)*cos(a)**2
    return vec(x,by,face*z)


def tape(p):
    return np.linalg.norm(np.diff(p,axis=0),axis=-1).sum()


def solve_depth(y,goal,face):
    def error(r):
        return tape(cross_section(ang,y,r,face))-goal
    return brentq(error,1,9)


shell = {}
for face in (1,-1):
    d1 = solve_depth(sweep,spec["SWEEP"],face)
    d2 = solve_depth(chest,spec["CHEST, 1 IN BELOW ARMHOLE"],face)
    depth = curve([0,sweep,4,chest,18,23],[d1-.17,d1,d2+.13,d2,d2-.24,d2-.24])
    drop = spec["FRONT NECK DROP" if face>0 else "BACK NECK DROP"]
    lower = np.unique(np.r_[np.linspace(0,sweep,10),np.linspace(.16,join,106),sweep,chest,armhole])
    a,y = np.meshgrid(ang,lower)
    low = cross_section(a,y,depth(y),face)
    # Turn in the last bit of the hem. The back length starts at CB.

    # Ease the very bottom underneath the inflated panel. Solve on
    # the posed centre line, including the turn but excluding the stand.
    hem_arc = smooth(sweep,0,y)*cos(a)
    raw_center = low[:,half].copy()
    raw_center[:,1] = hem_pose(raw_center[:,1])
    idx = np.arange(-cut,cut+1)
    phi = np.minimum(abs(idx)/neck_col,1)*pi/2
    fx = np.where(abs(idx)<=neck_col,neck*sin(phi),
                  neck+(7.53-neck)*(abs(idx)-neck_col)/(cut-neck_col))
    fy = np.where(fx<=neck,length-drop*cos(phi),slope(fx))

    # End in a tangent shared between back and front over the shoulder.
    _,t = np.meshgrid(idx,sin(np.linspace(0,pi/2,58)))
    root = low[-1,half-cut:half+cut+1]
    x = root[:,0]+smooth(.03,1,t)*(fx*np.sign(idx)-root[:,0])
    y = join+(fy-join)*t

    # Use a single shoulder roll under the neck opening. Cutting away
    # the stand after the roll prevents radial ridges below the collar.
    shoulder = np.where(abs(x)<neck,length,slope(abs(x)))
    q = np.clip((y-join)/(shoulder-join),0,1)
    z = root[:,2]*np.sqrt(np.maximum(0,1-q**2.53))
    z += face*.042*sin(1.62*x+.57*y)*sin(t*pi)**2
    z -= face*.16*bell((x/3.45))*q*q*(1-q)
    z -= face*.46*bell((x/3.63))*q*q*smooth(1,.77,q)
    z[-1,abs(idx)>=neck_col] = 0
    # Set the fold where the sleeve head rolls away from the chest.
    z -= face*.125*bell((abs(x)-7.36-.14*t)/.26)*sin(t*pi)**2
    high = vec(x,y,z)
    target = length-drop if face==1 else spec["BACK BODY LENGTH"]
    def error(turn):
        centre = raw_center.copy()
        centre[:,2] -= face*turn*hem_arc[:,half]
        return tape(centre)+tape(high[:,cut])-target
    return_depth = 0 if abs(error(0)) < .005 else brentq(error,0,3.5)
    low[:,:,2] -= face*return_depth*hem_arc
    print("CF below neck" if face==1 else "CB length",round(target+error(return_depth),3))
    rise = np.concatenate([low[:,half-cut:half+cut+1],high[1:]])
    run = arc(rise,1)
    run -= run[:,cut:cut+1]
    draped = rise.copy()
    draped[:,:,1] = hem_pose(draped[:,:,1])
    vertical = arc(draped,0)
    ref = np.argmin(abs(lower-armhole))
    uv = vec(face*run,length-armhole+vertical[ref]-vertical)
    lrun = arc(low,1)
    lrun -= lrun[:,half:half+1]
    luv = vec(face*lrun,length-hem_pose(low[:,:,1]))
    luv[:,half-cut:half+cut+1] = uv[:len(low)]
    if face==1:
        pocket_grid = low.copy()
        pocket_run = lrun.copy()
    patch(low,0,1,luv,face,flip=face<0)
    ln = cloth[-1][1].reshape(low.shape)
    patch(high,0,1,uv[len(low)-1:],face,flip=face<0)
    hn = cloth[-1][1].reshape(high.shape)
    shared = ln[-1,half-cut:half+cut+1]
    shared[:] = hn[0] = unit(shared+hn[0])
    shell[face] = (rise,high,hn,ln)
    print("front" if face>0 else "back","sweep / chest",*[round(tape(low[np.argmin(abs(lower-y))]),3) for y in (sweep,chest)])

for edge in (slice(0,cut-neck_col),slice(cut+neck_col+1,None)):
    nf,nb = [shell[f][2][-1,edge] for f in (1,-1)]
    nf[:] = nb[:] = unit(nf+nb)


# The outside seam is one continuous path from CB to the end of the
# sleeve. Solve where the wrist falls rather than scaling the body.
elbow = 6.8
cuff = spec["CUFF HEIGHT"]
# Keep a continuous shoulder slope and let the cuffs hang near the
# side folds. Re-solve length and circumference for this pose.
head = curve([join,20.84,22.3,23.12,23.83],[9.94,9.38,8.91,8.36,7.53])
tilt = .238
theta = np.linspace(0,2*pi,89)
pick = 26


def outline(bottom):
    return curve([bottom,bottom+.12,bottom+.5,bottom+1.12,elbow,chest,join],
                 [12.0,12.26,12.42,12.38,11.4,10.57,head(join)])


def path_length(bottom):
    cb = length-spec["BACK NECK DROP"]
    upper = vec([0,7.53],[cb,23.83],0)
    levels = shell[1][1][:,-1,1]
    crown = vec(head(levels),levels,0)
    h = np.linspace(bottom,join,271)
    outer = outline(bottom)(h)
    return tape(upper)+tape(crown)+tape(vec(outer,h+tilt*1.81*smooth(bottom+5,bottom,h),0))


bottom = brentq(lambda h:path_length(h)-spec["SLEEVE LENGTH, FROM CB"],-6,2)
print("outer tape from CB",round(path_length(bottom),3),"cuff datum",round(bottom,3))
outer = outline(bottom)
inner = curve([bottom,bottom+.12,bottom+.72,3.,elbow,chest,join],
              [8.54,8.25,8.04,7.44,7.06,6.16,5.31])


def ring(t,y,r,hand):
    h = y-bottom
    ca,sa = cos(t),sin(t)
    # Pull the fabric above the cuff in a few different directions.
    q = t+.074*h+.048*sin(5*t+hand+h*.52)
    tuck = (.18*sin(9*q+hand*2)+.087*sin(15*q)+.078*sin(20*q+hand))*np.exp(-h*.55)
    tuck += .14*sin(5*q+hand)*bell((h-2)/2.7)
    tuck += .16*sin(2*y+hand*1.6+2.4*ca)*bell((y-elbow)/2.3)*smooth(.54,-.71,ca)
    tuck += (.108*sin(6*t+.35*y)+.078*sin(4*t-.33*y))*smooth(3,10,y)
    tuck += .087*sin(3.2*y-2.74*ca+hand)*bell((y-1.43)/1.44)
    tuck *= .61+.39*smooth(.02,.53,h)
    x = .5*((1+ca)*outer(y)+(1-ca)*inner(y))+.42*tuck*sin(2*t)
    yy = y+tilt*1.81*ca*smooth(5,0,h)
    z = (r+tuck)*sa + 1.02*smooth(17,bottom,y)-.27*bell((y-elbow-1)/2.75)
    return vec(hand*x,yy,z)


for hand in (-1,1):
    def radius(y,goal):
        return brentq(lambda r:tape(ring(theta,y,r,hand)) - 2*goal,.05,6)
    dr = radius(bottom,spec["SLEEVE OPENING RELAX"])
    db = radius(chest,spec["BICEP"])
    rad = curve([bottom,bottom+.21,bottom+cuff,elbow,chest,join],[dr,dr+.42,dr+1.09,db-.83,db,3.95])
    levels = np.unique(np.r_[bottom,bottom+.058,bottom+cuff,np.linspace(bottom+.14,join,123),chest])
    t,y = np.meshgrid(theta,levels)
    sleeve = ring(t,y,rad(y),hand)
    print("bicep / cuff",*[round(tape(sleeve[np.argmin(abs(levels-v))])*.5,3) for v in (chest,bottom)])
    column = -1 if hand>0 else 0
    # Attach the arm at both opposing meridians. Lift the crown from
    # that ring to the shoulder without a second inset armhole.
    for face in (1,-1):
        edge = pick if face>0 else len(theta)-1-pick
        anchor = shell[face][1][0,column]
        pull = bell((np.arange(len(theta))-edge)/6.4)*smooth(13.5,join,y)
        sleeve += pull[:,:,None]*(anchor-sleeve[-1,edge])
    patch(sleeve,32,1,vec(t*2.2,y-bottom),flip=hand>0,wrap=True)
    sn = cloth[-1][1].reshape(sleeve.shape)
    caps = []
    for face in (1,-1):
        _,high,hn,ln = shell[face]
        rim = high[:,column]
        step = 1 if face==1 else -1
        start = sleeve[-1,::step][:pick+1]
        u = np.linspace(0,1,pick+1)[None,:]
        level = rim[:,1:2]
        dy = level-join
        apex = level[-1,0]
        w = head(level)
        roll = (1-cos(1.71*u))/(1-cos(1.71))
        cap = vec(hand*w*(1-roll)+rim[:,0:1]*roll,level,
                  rim[:,2:3]*sin(1.65*u)/sin(1.65))
        tangent = (start-sleeve[-3,::step][:pick+1])/(join-levels[-3])
        tangent[:,[0,2]] *= smooth(1,.54,u).T
        cap += (start+tangent*dy[:,:,None]-cap)*(1-smooth(0,3.56,dy))[:,:,None]
        cap[:,:,0] += (hand*w-cap[:,0:1,0])*(1-roll)
        cap[:,:,2] -= cap[:,0:1,2]*(1-sin(1.65*u)/sin(1.65))
        cap[:, -1] = rim
        cap[0] = start
        patch(cap,32,1,vec(2.2*u*theta[pick]*face,level-bottom),flip=hand*face>0)
        cn = cloth[-1][1].reshape(cap.shape)
        ns = sn[-1,::step][:pick+1]
        ns[:] = cn[0] = unit(ns+cn[0])
        # Round the upper part of the fold where the sleeve meets the
        # shoulder. Keep the underarm shadow, not a second sleeve seam.
        field = np.concatenate([cn,hn[:,::-hand][:,1:8]],axis=1)
        fair = unit(gaussian_filter1d(field,1.85,axis=1))
        blend = smooth(18.12,23.78,level)[:,:,None]*smooth(6,0,abs(np.arange(field.shape[1])-pick))[None,:,None]
        field = unit(fair*blend+field*(1-blend))
        cn[:] = field[:,:pick+1]
        hn[:,::-hand][:,:8] = field[:,pick:pick+8]
        caps.append(cn)
    caps[0][:,0] = caps[1][:,0] = unit(caps[0][:,0]+caps[1][:,0])
    # Roll fabric back under the elastic so there's depth up the sleeve.
    wrist = sleeve[0]
    center = wrist[:-1].mean(axis=0)
    turn = np.array([0,.034,.08,.096,.1])[:,None,None]
    inside = wrist-unit(wrist-center)*turn+vec(0,np.array([0,-.026,0,.09,.36])[:,None],0)
    patch(inside,33,np.linspace(1,.36,5)[:,None],flip=hand<0,wrap=True)


# A rolled stand with an inside facing. Use the last row of the actual
# shell as the neck seam. Continue the teeth right up to the top edge.
for face in (1,-1):
    base = shell[face][1][-1,cut-neck_col:cut+neck_col+1]
    angle = np.linspace(-pi/2,pi/2,len(base))
    # Subdivide across the collar for seam definition.
    a,v = np.meshgrid(np.linspace(-pi/2,pi/2,151),np.r_[np.linspace(0,1,24),1,1,np.linspace(1,0,20)])
    start = CubicSpline(angle,base)(a)
    radial = vec(sin(a),0,face*cos(a))
    turn = np.r_[np.zeros(24),.025,.077,np.ones(20)*.104][:,None]
    rise = np.r_[np.zeros(24),.036,.036,np.zeros(20)][:,None]
    ripple = .042*sin(v*10+cos(4*a+face*.56)*1.73)*sin(pi*v)*cos(a)**2
    # Roll the front rim just inside the rear stand at each side.
    taper = .54+.14*sin(a)**6+face*.42*cos(a)*sin(a)**2
    variation = -taper*v+.04*sin(4*a+v*2.6)*cos(a)*v+ripple-turn
    # The rim runs level at CB, then sweeps smoothly down to the slider.
    high = length-spec["BACK NECK DROP"]+stand-.84*sin(a)**6
    if face>0:
        high = length+stand-1.84-2.67*cos(a)**1.34
    high += .049*sin(3.82*a)*cos(a)
    height = v*(high-start[:,:,1])+rise
    collar = start+radial*variation[:,:,None]+vec(0,height,0)
    collar[:,:,2] += face*.124*cos(a)*sin(a)**2*v
    collar[:,:,1] = gaussian_filter1d(collar[:,:,1],3.4,axis=1,mode="nearest")*v+collar[:,:,1]*(1-v)
    # Keep the foot on the exact polygonal seam, even where the back
    # neckline turns abruptly over the opening at each side.
    seam = vec(*(np.interp(a[0],angle,c) for c in base.T))
    collar += (seam-start[0])*(1-smooth(.0,.6,v))[:,:,None]
    # The raised inner edge folds over the back lining.
    collar[-1] = seam
    # Blend the two stand ends into one continuous top edge.
    target = length+1.16*v+rise+face*(-.92)*(pi/2-abs(a))*v
    collar[:,:,1] += (target-collar[:,:,1])*smooth(1.09,pi/2,abs(a))*v
    collar[:,[0,-1],1] = target[:,[0,-1]]
    if face<0:
        # Turn the inner binding down onto the back. It follows the
        # shell through the entire opening on oblique close-ups.
        inside = shell[-1][1][-22:,cut-neck_col:cut+neck_col+1].copy()
        s = np.linspace(0,1,len(inside))[:,None]
        inner = collar[-2,::3]
        # Follow the neck edge without lifting the lining clear of
        # the shoulder at either end of the stand.
        inside[:,:,2] += .13+.38*smooth(.02,.65,s)
        inside += (inner-inside[-1])*smooth(.36,1,s)[:,:,None]
        patch(inside,72,.34)
    # Extend the inner stand down behind both shoulder allowances.
    # The inner side is continuous between front and back at either end.
    u0 = np.linspace(0,1,11)[:,None]
    facing = collar[-4][None,:,:] - vec(sin(a[0])*.11*u0,1.71*u0,face*cos(a[0])*.11*u0)
    patch(facing,72,.28,flip=face<0)
    assert np.max(abs(collar[0]-seam)) < 1e-6
    patch(collar,64,1-.35*smooth(.03,.1,turn),vec(a*neck,v*stand),flip=face<0)
    if face>0:
        ctr = shell[face][0][:,cut]
        zipline = np.vstack([ctr,collar[1:24,75]])
        zipz = CubicSpline(zipline[:,1],zipline[:,2])
        stop = zipline[-1,1]


def offset(y):
    return .044*sin(y*.71)*smooth(0,4,y)*smooth(22,17,y)


ys = np.arange(.53,stop-.15,.062)
teeth(offset(ys),ys,zipz(ys)+.045)
# Turned nylon lips run over the zip. Leave a little free play in the
# middle of the shell instead of two hard parallel rails.
for hand in (1,-1):
    u,v = grid(182,11)
    y = .45+v*(stop-.51)
    gap = .094-.036*bell((y-10)/9)*sin(1.83*y+.4*hand)
    x = offset(y)+hand*(gap+.288*u)
    z = zipz(y)+.033+.065*sin(pi*(u**.56))-.068*u**3
    z += .019*sin(4.38*y+.76*abs(x)+sin(y*1.9))
    patch(vec(x,y,z),96,.78+.2*sin(pi*u),vec(u,y),flip=hand<0)
    oval(hand*.072,.55,zipz(.55)+.062,.058,.136,.042,.42)
by = stop-.29
bz = zipz(by)
oval(0,by,bz+.102,.167,.226,.069,.37)
oval(0,by-.056,bz+.173,.064,.183,.073,.45)
for hand in (1,-1):
    oval(hand*.109,by-.499,bz+.244,.028,.464,.035,.43)
for cy,dy in ((.069,.042),(.46,.166),(.928,.042)):
    oval(0,by-cy,bz+.244,.12,dy,.032,.42)
# Trace each welt on the folded panel with a tape along its opening.
# Storing inches on the welt keeps the stitch pitch constant on turns.
pocket_grid[:,:,1] = hem_pose(pocket_grid[:,:,1])
for hand in (1,-1):
    columns = np.arange(pocket_run.shape[1])
    def trace(across,y):
        row = np.interp(y,lower,np.arange(len(lower)))
        run = 7.44-.167*(y-7.2)-.007*(y-7.2)**2+across
        # Interpolate meridians on consecutive levels.
        i = np.minimum(row.astype(int),len(lower)-2)
        def cols(k):
            return np.array([np.interp(r,pocket_run[n],columns) for r,n in zip(hand*run.ravel(),k.ravel())]).reshape(y.shape)
        col = cols(i)*(1+i-row)+cols(i+1)*(row-i)
        return vec(*(map_coordinates(q,[row,col],order=1) for q in pocket_grid.transpose(2,0,1)))
    centerline = trace(0,np.linspace(1.,12.,281))
    measure = arc(centerline[:,None],0)[:,0]
    measure -= measure[164]
    assert measure[0]<-spec["POCKET OPENING"]/2
    half_open = spec["POCKET OPENING"]/2
    def surface(d,t):
        return trace(d,np.interp(t,measure,np.linspace(1.,12.,281)))
    u,v = grid(88,19)
    along = (2*v-1)*half_open
    across = (2*u-1)*.243
    pos = surface(across,along)
    normal = hand*unit(np.cross(np.gradient(pos,axis=1),np.gradient(pos,axis=0)))
    rise = .061*bell((abs(across)-.104)/.097)+.011
    rise *= smooth(half_open,half_open-.081,abs(along))*smooth(.243,.194,abs(across))
    lip = pos+normal*(rise-.006)[:,:,None]
    patch(lip,112,1-.84*bell(across/.038),vec(across,along),flip=hand<0)
    print("pocket",round(tape(surface(np.zeros(88),along[:,0])),3))

# Draped pose. The shell falls forward over the hem, independently
# from the free-hanging sleeves. Print inches already include the turn.
for p,n,uv,c,f in cloth+hardware:
    if round(c[0,1]*255) in (32,33,112):
        continue
    y = p[:,1]
    n[:,1] /= (hem_pose(y+.001)-hem_pose(y-.001))/.002
    n[:] = unit(n)
    p[:,1] = hem_pose(y)
export_model(args.dest,"track-jacket")
