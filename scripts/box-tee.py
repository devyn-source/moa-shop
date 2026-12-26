"""TEE101 and TEE102, in inches. Python 3, numpy, scipy and gltf-transform on PATH.
python3 scripts/box-tee.py --dest /tmp/tee
python3 scripts/box-tee.py --dest /tmp/tee --style vintage-cut-tee
node scripts/studio-visibility.mjs /tmp/tee/models heavyweight-tee vintage-cut-tee

The silhouette and folds are a pose. All pattern measurements are from
the shop chart. Never grade or write back a specification from this mesh.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.optimize import brentq
from studio_mesh import arc, bell, cloth, cos, export_model, patch, pi, sin, smooth, unit, vec

parser = argparse.ArgumentParser()
parser.add_argument("--dest",type=Path,required=True)
parser.add_argument("--style",choices=["heavyweight-tee","vintage-cut-tee"],default="heavyweight-tee")
args = parser.parse_args() if __name__ == "__main__" else None
slug = args.style if args else "heavyweight-tee"
vintage = slug == "vintage-cut-tee"
chart = json.loads((Path(__file__).parents[1]/"lib/garment-specs.generated.json").read_text())[slug]["sizeChart"]
m = {r["name"]: r["bySize"]["M"] for r in chart["poms"] if not r.get("_assumed")}
length = m["BODY LENGTH"]
neck = m["NECK WIDTH"]/2
rib = m["COLLAR HEIGHT"]
drop = m["FRONT NECK DROP"]
chest = m["CHEST, 1 IN BELOW ARMHOLE"]
sweep = m["SWEEP"]
cap = length-(1.48 if vintage else 2.38)
# The straight run across the front turns around a soft corner on each side.
# The balance of the measured width sits in the side returns.
radius = 1.35 if vintage else 1.43
span = 7.96 if vintage else 10.02
tip = 7.54 if vintage else span+.12
shoulder = m["SHOULDER WIDTH"]/2
# Continue the shoulder over the turn onto the upper arm. Count the
# developed length to the shoulder join before measuring the sleeve.
angle = 1.001 if vintage else .659
shoulder_run = np.hypot(tip-neck, length-.6-cap)
overhang = shoulder-neck-shoulder_run
pit = cap-overhang*sin(angle)-m["ARMHOLE DROP"]
lower = np.linspace(0,pit,119)[:-1]
upper = np.linspace(0,1,83)
levels = np.r_[lower, pit+(cap-pit)*upper][:,None]
a = np.linspace(-pi/2,pi/2,95)
edge = np.linspace(0,1,70)[1:]
grid = np.r_[-edge[::-1]-1,sin(a),1+edge][None,:]


def drape(x,y,side):
    if vintage:
        # Classic straight body with narrow folds low at the hem,
        # with diagonal pull towards the underarm. Both faces use the
        # same pattern and rib construction, with independent folds.
        ax = abs(x)
        drift = .15*sin(.38*y+side*.8)+.095*cos(.54*y+.61*x)
        pleats = np.zeros_like(x)
        for centre,slope,high,width,amount in [
                (-6.83,-.09,6.5,.68,.15),(-3.9,.17,8.,.82,.10),
                (.42,-.022,11.,.69,.14),(3.98,-.14,7.,.77,.115),(6.64,.076,8.,.62,.13)]:
            q = (x-centre-y*slope+drift+.12*sin(y*.58+centre+side))/width
            pleats += amount*(.72*bell((q-1.44)/1.3)-bell(q))*bell((y-high*.29)/(high*.61))
        # The side return hangs from the shoulder. The front picks up
        # a little tension diagonally from each sleeve, at different heights.
        bias = .35*sin(.57*x+side)+.19*cos(.37*y+side*x*.18)
        line = ax-6.57+.38*sin(.28*y+.26*x+side)-.21*bias
        fall = (.122*bell((line+.49)/.58)-.154*bell((line-.24)/.48))
        dart = y-pit+1.14*(7.43-ax)+bias+.13*x*side
        pull = (.085*bell(dart/.84)-.06*bell((dart-.79)/.52))*bell((ax-6.6)/1.95)
        tuck = ax-6.36+.16*(y-21.)+.18*sin(.91*y+x*.53)
        roll = (.085*bell((tuck-.45)/.48)-.088*bell(tuck/.35))*bell((y-21.9)/3.3)
        hem = (.055*cos(x*3.03+y*.7)+.048*sin(x*1.35-.64*y+side))*bell(y/1.65)
        return (.078*sin(.66*x+.15*y+side)+.052*cos(.86*x-.21*y+1.65*side)
                +.025*sin(1.53*x+.3*y+side)*cos(.46*y)+pleats+roll+pull+hem
                +fall*(.16+.55*bell((y-16)/6.85)))
    # Broad slack along the side seams, shallow diagonal tension off
    # the underarm, and easing at the two layers of the turned hem.
    ax = abs(x)
    bias = .26*sin(x*.58+side)+.12*sin(y*.37+side)
    crease = ax-8.35-.49*sin(y*.22+.3*x)-.18*bias
    flank = (.14*bell((crease+.31)/.5)-.18*bell((crease-.35)/.48))
    pull = y-pit+1.19*(9.3-ax)+bias
    hem = (.061*cos(3.3*x+.89*y)+.046*sin(x*1.27-y*.68))*bell(y/1.5)
    return (.083*sin(.69*x+.19*y+side)+.054*cos(.8*x-.24*y+1.7*side)
            +.025*sin(1.5*x+.31*y+side)*sin(.51*y)
            +flank*(.21+.44*bell((y-16)/7)) + hem
            +.054*bell((ax-8.)/2.1)*(bell(pull/.72)-bell((pull-.72)/.5)))


def panel(side):
    y = levels
    q = smooth(pit,cap,y)
    # Local top boundary runs down the crew neck, over the shoulder
    # point and out to the dropped sleeve head in a single grid.
    k = np.maximum(0,abs(grid)-1)
    d = (sweep+(chest-sweep)*smooth(0,pit-1,y))/2
    w = span-(-.54 if vintage else .085)*(1-smooth(0,pit-1,y))+.12*q
    corner = w-radius
    # Half of a racetrack section. Use more vertices near the turn.
    t = k*(d-neck)
    flat = corner-neck
    theta = np.clip((t-flat)/radius,0,pi/2)
    xx = np.minimum(t,flat)+radius*sin(theta)
    # Expand the final two narrow neck columns below the join. This
    # avoids long slivers and gives the print area well-shaped triangles.
    centre = grid.clip(-1,1)
    a_grid = np.arcsin(centre)
    neck_x = neck*(centre+.31*(2*a_grid/pi-centre)*(1-smooth(cap-3.,cap,y)))
    x = neck_x+np.sign(grid)*xx
    z0 = d-corner-radius*(pi/2-1)
    z = z0-radius*(1-cos(theta))-np.maximum(0,t-flat-pi/2*radius)
    rise = np.clip((y-pit)/(cap-pit),0,1)
    def shoulder_line(f):
        y_top = length-.6-(length-.6-cap)*(.83*f+.17*f*f)
        if vintage:
            y_top -= .24*np.maximum(f,0)**4
        return y_top
    top = shoulder_line(k)
    front = side>0
    down = drop if front else 1.74
    curve = np.sqrt(np.maximum(0,1-grid*grid))
    top -= (down-.6)*curve
    unroll = smooth(pit,cap,y)
    yp = y+(top-cap)*unroll
    # Open the armhole with a curved edge which is also the first row
    # of the sleeve. Ease back to a closed side seam below the arm.
    seam = (2.93 if vintage else 1.86)*sin(pi*rise)**.66
    blend = smooth(0,.88 if vintage else .48,rise)
    x = x*(1-blend)+(neck_x+np.sign(grid)*k*(tip-neck))*blend
    xp = x-(.04 if vintage else .18)*np.sign(grid)*sin(pi*rise)**2*smooth(.59,1.,k)
    # Shoulder roll and inner neck return.
    zfull = z0*(1-.18*smooth(pit,cap,yp))
    zfull = zfull + drape(xp,yp,side)
    # Evaluate the distance to the shoulder in *physical* coordinates.
    # Using lattice row here makes an unwanted dart at either neck point.
    reference = shoulder_line((np.sqrt(xp*xp+.25)-np.hypot(neck,.5))/(np.hypot(tip,.5)-np.hypot(neck,.5)))
    below = np.maximum(0,reference-yp)
    zfull *= np.sqrt(1-np.exp(-below*.74))
    zfull *= 1.-.028*bell((abs(xp)-9.39)/.51)*sin(pi*rise)**2
    z = z/z0*zfull
    z = z*(1-blend)+blend*zfull
    z += (seam-blend*zfull)*smooth(.75,1.,k)
    z[-1,abs(grid[0])>=1] = 0.
    # Tuck the body just under the folded sleeve head, retaining a
    # clean armhole line and a slightly compressed edge in the jersey.
    z += sin(pi*rise)**2*(.044*bell((k-.916)/.041)-.045*bell((k-.986)/.029))
    if not front:
        # Turn of the neck tape inside the back collar.
        line = length-down+.46*(xp/neck)**2-yp
        z -= (.065*bell((line-.195)/.17)+.019*bell((line-.43)/.059))*smooth(neck,neck-.83,abs(xp))
    # Ease the turned hem without opening the side seam.
    fold = .70 if vintage else .91
    z += (.021*bell((yp-fold)/.15)-.02*bell((yp-(fold+.08))/.06))*smooth(1,.92,k)
    z[:len(lower)+1,[0,-1]] = 0.
    z *= 1-.025*smooth(.12,0,yp)
    wave = .042*sin(x*.85)+.016*cos(2.15*x+.09)
    if vintage:
        wave += .03*cos(1.46*x)+.012*sin(x*3.11)+.032*bell((x-3)/3.)*sin(x*3.3)
        z += (.014*bell((yp-fold+.11)/.14)-.011*bell((yp-fold)/.072))*smooth(1,.92,k)
    yp = yp + wave*bell(yp/1.5)
    # Fit a tape around the actual folds instead of making the
    # orthographic projection as wide as an unwrapped body panel.
    for _ in range(3):
        run = arc(vec(xp,yp,z),1)[:,-1:]
        # Measure on complete horizontal rows only. Through the
        # armhole the section is open and cannot be fitted as a loop.
        sample = np.argmin(abs(levels[:,0]-(pit-1)))
        delta = (2*d-run)*.5
        adjust = delta[0]+(delta[sample]-delta[0])*smooth(0,pit-1,y)
        z += adjust*smooth(1,.89,k)*smooth(cap,pit-1,yp)
    p = vec(xp,yp,side*z)
    # Measure across each developed row. Keep vertical distances from
    # high point shoulder, independent of the curved neckline above.
    u = arc(p[:,:,[0,2]],1)
    u = u-u[:,u.shape[1]//2,None]
    u = u*(1-smooth(17.,22.,yp))+xp*smooth(17.,22.,yp)
    patch(p,uv=vec(side*u,length-yp),print_side=side,flip=not front)
    # Match normals at the closed edges so the back doesn't look folded
    # from cardboard. Leave an edge at the sewn armhole.
    normals = cloth[-1][1].reshape(p.shape)
    for i in [0,-1]:
        normals[:len(lower),i] = vec(np.sign(xp[0,i]),0,0)
    normals[-1,abs(grid[0])>=1] = unit(vec(np.sign(xp[-1,abs(grid[0])>=1])*.27,1.,0.))
    return p, normals[0]


def finish(edge, inward, up, kind, flip):
    # Continue all the way around the cut edge and a short way inside.
    angle = np.linspace(0,pi,7)[:,None,None]
    n = inward[None,:,:]
    lip = edge+.034*(1-cos(angle))*n-.034*sin(angle)*up
    p = np.concatenate([lip,lip[-1:]+.13*up,lip[-1:]+.27*up])
    patch(p,kind,.78,vec(arc(p,1),arc(p,0)),flip=flip)


def collar(body,side):
    outer = body[-1,abs(grid[0])<=1]
    u = np.linspace(0,1,22)[:,None]
    lift = .6+.4*cos(a)
    x = (neck-rib*u)*sin(a)
    y = outer[:,1]+rib*lift*u
    z = outer[:,2]*(1-.13*u)
    z += side*cos(a)*(.056*sin(pi*u)**.6+.043*smooth(0,.18,u)+.012*sin(a*16+side)*sin(pi*u))
    z[0] = outer[:,2]
    p = vec(x,y,z)
    # Ribs follow the arc on the face of the collar, without the
    # extra distance around the back of the wearer's neck.
    walk = arc(p[:,:,[0,1]],1)[0]
    patch(p,64,.87,vec(np.broadcast_to(walk,y.shape),u*rib),flip=side<0)
    # Unite the folded lip over the two neck points.
    normal = cloth[-1][1].reshape(p.shape)
    normal[:,0] = unit(vec(-.6,1,0))
    normal[:,-1] = unit(vec(.6,1,0))
    finish(p[-1],-normal[-1],unit(p[-2]-p[-1]),96,side<0)


def arm(body,sign,side):
    # The shoulder- and under-arm curves share nodes with the torso.
    start = body[len(lower):, -1 if sign>0 else 0]
    t = upper[None,:]
    v = np.linspace(0,1,79)[:,None]
    sleeve_length = m["SLEEVE LENGTH"]+overhang
    arm_axis = vec(sign*cos(angle),-sin(angle),0)
    across = vec(sign*sin(angle),cos(angle),0)
    end = start[-1]+sleeve_length*arm_axis
    # Make the cuff an open oval, measuring along the actual turned
    # edge instead of treating the screen width as half circumference.
    def ring(height, girth):
        def curve(depth):
            return (height*.5*(-1-cos(pi*t))[...,None]*across+
                    vec(0.,0.,side*depth*sin(pi*t)))
        depth = brentq(lambda z: arc(curve(z),1)[0,-1]-girth,.01,3)
        return curve(depth)

    opening = ring(6.52 if vintage else 6.91,m["SLEEVE OPENING"])
    bicep = ring(6.99 if vintage else 7.57,m["BICEP"])
    shape = bicep+(opening-bicep)*smooth(.49,1,v[:,:,None])
    middle = start[-1]+sleeve_length*arm_axis*v[:,:,None]+shape
    # Keep the top edge on the measured tape and draw the underarm
    # straight into the corner without an extra notch at the join.
    s = smooth(0,.46,v)
    root = start[None]-middle[0]
    p = middle + root*(1-s[:,:,None])
    if vintage:
        # Short underarm run. Interpolate each course directly to the
        # oval opening so the inner sleeve can't fold through the torso.
        p[:,:,:2] = (start[None,:,:2]*(1-v[...,None])+
                     (end+opening)[:,:,:2]*v[...,None])
        p[:,:,2] = (start[None,:,2]*(1-v)+(end+opening)[:,:,2]*v
                    +side*.58*sin(pi*v)*sin(pi*t))
    else:
        dp = start[0]+v*(end+opening[0,0]-start[0])-p[:,0]
        p += dp[:,None]*bell(t/.33)[:,:,None]
    # The sleeve head carries the seam out from the side return.
    run = sleeve_length*v - overhang + 1.08*(1-t)
    if vintage:
        run = sleeve_length*v-overhang*(t**1.69)
    ease = -.03*bell(run/.106)+.024*bell((run-.17)/.14)
    p[:,:,2] += side*ease*sin(pi*t)**.51*smooth(0,.028,v)
    phase = (t-.52)*6.+v*1.7+sign*.63+side*cos(pi*v)
    p[:,:,2] += side*(.087*sin(phase)+.044*sin(phase*2.7))*sin(pi*t)*sin(pi*v)
    # Relax the perfectly straight top line near the seam.
    p += (.055*sin(pi*v)*cos(pi*t)*sin(4.1*v+sign*.31))[:,:,None]*across
    if vintage:
        # Ease from the shoulder slope onto the sleeve, then fall
        # almost vertically. Anchor both ends of the underarm.
        p += (.43*sin(pi*v**.78)*t**3)[:,:,None]*across
    if vintage:
        # The underarm seam tucks into the return of the shirt.
        # Keep the lip open and pitch it slightly towards the front.
        p[:,:,1] += 1.85*sin(pi*v)**1.3*(1-t)**2.25
        # Set-in sleeve, with shallow ripples travelling away from the join.
        grain = 13.*t-3.2*v+.53*side+.64*sign
        slack = .134*sin(grain)+.046*cos(1.81*grain+1.4*v)
        p[:,:,2] += side*slack*sin(pi*t)*sin(pi*v)*bell((v-.3)/.43)
        p[:,:,2] -= side*.048*bell(run/.14)*sin(pi*t)*smooth(0,.04,v)
        p += (.046*sin(6.7*v+sign)*sin(pi*v)*t**3)[:,:,None]*across
    # Fit the bicep where the sleeve has cleared the armhole. Vary
    # depth only, so the underarm stays straight and the cuff stays put.
    station = round(.615*(len(v)-1))
    window = sin(pi*v)**2*p[:,:,2]
    def residual(scale):
        section = p[station].copy()
        section[:,2] += scale*window[station]
        return arc(section[None],1)[0,-1]-m["BICEP"]
    p[:,:,2] += brentq(residual,-.9,1.5 if vintage else 1.)*window
    if vintage:
        p[:,:,2] += .76*v**1.6
        # Ease the underarm into the side return before the turned edge.
        p[:,:,0] -= sign*.23*sin(pi*v)*(1-t)**2
    along = arc(p,0)
    around = arc(p,1)
    uv = vec(around,along[-1:]-along)
    flip = sign==side
    # The sleeve reserves its red attribute for distance to the curved
    # armscye, in a one-inch band. Visibility is baked separately.
    shade = np.clip(.5+run,0.,1.) if vintage else 1.
    patch(p,32,shade,uv,flip=flip)
    normals = cloth[-1][1].reshape(p.shape)
    normals[:,0] = -across
    normals[:,-1] = across
    finish(p[-1],-normals[-1],np.broadcast_to(-arm_axis,normals[-1].shape),96,flip)


def build():
    for side in (1,-1):
        body, hem = panel(side)
        collar(body,side)
        finish(body[0],-hem,vec(0.,1.,0.),96,side>0)
        for sign in (1,-1):
            arm(body,sign,side)


if __name__ == "__main__":
    build()
    export_model(args.dest,slug)
