"""Cut and hang the nylon shell at the approved Kaytranada silhouette.

python3 scripts/track-shell.py --dest /tmp/studio
node scripts/studio-transfer.mjs /tmp/moa-visibility /tmp/studio/models 3072 track-jacket

All pattern coordinates are in inches with Y up. The sleeve outline follows
sections through the prior fitted model. No projected detail maps are needed.
"""
import argparse
from studio_trim import sleeve_join
import json
from pathlib import Path
import numpy as np
from scipy.interpolate import PchipInterpolator, CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import brentq
from scipy.spatial import ConvexHull
from studio_zip import teeth, mount_slide, die, frame
from studio_mesh import (arc, bell, cloth, export_model, furrow, grid,
                         patch, pi, sin, cos, smooth, unit, vec)

shop=Path(__file__).resolve().parent.parent
chart=json.loads((shop/"lib/garment-specs.generated.json").read_text())["track-jacket"]["sizeChart"]
medium={r["name"]:r["bySize"]["M"] for r in chart["poms"] if not r.get("_assumed")}

hps=medium['FRONT BODY LENGTH']
neck=medium['NECK WIDTH']*.5-.09
band=medium['HEM FOLDED HEIGHT']
cut=8.51
peak=25.49
shoulder=23.19
pit=hps-medium['ARMHOLE DROP']
head, yoke, row=60,51,107
slope=.157
cosine=1/np.hypot(1,slope)
centre=(12.16,-3.65,.782)
armtop=-3.15
cufflen=medium['CUFF HEIGHT']
num_u=99


def rows(n,ease=.45):
    u=np.linspace(0.,1.,n)
    return u-ease*sin(2*pi*u)/(2*pi)


def through(t,levels):
    return PchipInterpolator(*zip(*sorted(levels)))(t)


def weld(a,b):
    a[:]=b[:]=unit(a+b)


def place(p):
    # A continuous deformation field keeps insertions and folded edges
    # touching the adjacent panel, including the last row of stitches.
    x,y,z=np.moveaxis(p,-1,0)
    d=abs(x)
    edge=smooth(.23,4.8,d)
    free=smooth(-2.83,1.,y)*smooth(28.71,26.89,y)
    elbow=bell((y-6.)/6.53)*smooth(8.4,11.1,d)
    hip=bell((y-2.3)/2.12)*smooth(9.18,8.01,d)
    taper=smooth(13.2,14.1,d)*smooth(3.82,1.76,y)
    crepe=sin(x*1.1+y*2.86+z*.61)+.78*cos(2.16*x-.67*y+.86*z)+.65*sin(x*.73+y*1.4-.95*z)
    dx=(.016*sin(y*1.49+x*.4)+.023*cos(y*.61-.32*z)+.007*crepe)
    dx+=edge*(.008*cos(3.15*y+.87*z)+.006*sin(y*6.73+.41*x))
    dx+=elbow*(.016*sin(y*2.82-.52*x+.18*crepe)+.012*sin(1.76*y+.46*x))
    # Turn the side seam in so the sleeve sits behind the chest.
    dx-=np.sign(x)*.36*smooth(7.,9.,d)*smooth(11.,9.4,d)*bell(z/1.83)*smooth(16.,13.22,y)*smooth(2.14,4.06,y)
    dy=edge*(.024*sin(x*1.73-.37*z)+.018*cos(2.12*x+.74*y))
    dy+=hip*(.025*sin(2.66*x+.71*z)+.012*cos(8.25*x+1.6*z))
    dy+=elbow*(.023*cos(2.24*x+.41*crepe)+.021*cos(.89*y+3.97*z))
    dz=.009*crepe+.006*cos(3.4*x+4.1*y+.54*crepe)
    dz+=(hip+elbow)*(.011*cos(4.67*x+1.42*y)+.015*sin(4.19*y-.81*z))
    dz+=edge*(.007*cos(2.1*y+4.95*x)+.006*sin(5.41*y-2.8*x+.44*crepe))
    # Round the shoulder through its tangent to the back, ending in the
    # fuller upper sleeve. Keep the neck and armhole returns stationary.
    left = x<0.
    drape = smooth(4.75,6.1,d)*smooth(11.76,11.16,d)*smooth(17.55,19.46,y)
    dy+=drape*(.03*bell((d-7.15)/1.1)-(.023+.021*left)*bell((d-8.86)/.487))
    dy+=drape*(.108-.034*left)*bell((d-9.024)/1.13)*smooth(20.15,22.38,y)
    roll = smooth(8.64,9.55,d)*smooth(11.71,10.82,d)
    dx-=.09*roll*(1.-left)*bell((y-21.21)/.84)
    dx-=.083*roll*left*bell((y-20.23)/1.16)
    dx+=.085*roll*(1.-left)*bell((y-18.77)/1.11)
    return p+vec(.74*dx*(1.-taper),.74*dy,.54*dz)*free[...,None]


def panel(p,kind,uv,side,shade=1.,printing=0):
    patch(place(p),kind,shade,uv,print_side=printing,flip=side>0)
    return cloth[-1][1].reshape(p.shape)


def breaks(x,y,runs):
    """Taper the hollows between stress points in the front elevation."""
    return sum(furrow(x,y,a,b,w*.835,d*.806,c,r) for a,b,w,d,c,r in runs)/34.27


def creases(x,y,face):
    # Pressed matte plain weave. Most of the excess cloth lies at the
    # side or in the elastic channel, leaving the torso clear for print.
    a=abs(x)
    k=a+.18*sin(.59*y+.133*x+.34*face)
    drift=.43*sin(.18*y+2.31*face)+.071*x
    dz=.062*sin(.68*x+drift)+.032*cos(1.51*x+.124*y+.21*face)
    dz+=.038*bell((k-6.5)/1.21)*smooth(9.,17.,y)
    flank=k-5.785-.323*cos(.277*y+1.721*face)-.06*y
    dz-=.102*bell((flank-.665)/.656)*bell((y-11.7)/7.65)
    dz+=.078*bell((flank+.07)/.728)*bell((y-12.2)/8.18)
    dz-=.128*bell((k-7.63)/.516)*smooth(18.22,21.04,y)
    dz-=.141*bell((x-5.71+.315*y)/1.64)*smooth(12.,3.,y)
    dz+=.098*bell((x+4.83-.259*y)/1.13)*smooth(13.,3.6,y)
    dz+=.16*bell((k-5.45-.183*y)/.66)*smooth(11.7,2.,y)
    dz+=.145*bell((k-7.06+.28*y)/.67)*smooth(8.22,1.37,y)
    # The return behind the arm absorbs more ease than the centre.
    # Fall in a single soft bias, with no stacked folds at the elbow.
    swing=k-.12*y+.09*cos(.421*y-.08*x)
    dz+=.074*bell((swing-4.99)/.78)*bell((y-10.)/6.12)
    dz-=.092*bell((swing-4.06)/.61)*bell((y-10.71)/7.96)
    dz-=.078*bell((a-6.81+.144*y)/.93)*bell((y-6.05)/3.91)
    # Store a shallow return at the armhole for the softbox edge.
    dz-=.21*bell((a-7.34+.108*(y-14.))/.5)*bell((y-13.)/7.54)
    dz+=.074*bell((a-6.48+.091*(y-14.))/.86)*bell((y-14.)/6.)
    # The slider tape, once topstitched, is stiffer than the shell.
    if face>0:
        dz*=smooth(.16,1.11,a)
        dz+=.011*sin(11.36*y+3*x+.77*sin(2.72*y))*bell((a-.49)/.38)
    # Short scallops under the elastic channel in the hem.
    h=y-band
    gather=bell(h/.833)
    pinch=bell(h/.447)
    go=smooth(.23,1.05,a) if face>0 else 1
    across=x+.1*sin(y*2.1+x*1.2+.57*face)+.05*h*sin(3.4*x+face)
    dz+=go*gather*(.125*sin(6.91*across+face)+.074*cos(9.62*across))
    dz+=go*gather*.079*sin(10.02*across-.711*y+1.12*sin(y+x*1.61))
    dz+=go*pinch*(.078*sin(15.41*across+.47*y)+.045*cos(26.1*across-.8*y))
    return dz


# One grid per face. Both the sleeve and the collar start on these edges.
bodies={}; shading={}; necklines={}; seams={}; cuffs={}; wrists={}; waist={}
def body(face):
    mid=np.linspace(-1.,1.,2*head+1)
    inside=neck*(.23*mid+.77*sin(mid*pi/2))
    wings=neck+(cut-neck)*rows(yoke+1,.77)[1:]
    nom=np.r_[-wings[::-1],inside,wings][None,:]
    a=abs(nom)
    extension=(a-neck)/(cut-neck)
    top=peak-(peak-shoulder)*np.maximum(0,extension)
    top-=.036*sin(pi*np.maximum(0,extension))
    top-=(2.83 if face>0 else .36)*np.maximum(0,1-(a/neck)**2)**(.798 if face>0 else .71)
    y=top+(pit-top)*rows(row+1,.8)[:,None]
    y=np.vstack([y,np.broadcast_to(pit+(band-pit)*rows(149,.64)[1:,None],(148,nom.size))])
    w=through(np.minimum(y,shoulder),[(shoulder,cut),(22.61,8.68),(21.41,8.73),
          (19.,8.91),(16.,9.10),(pit,9.19),(9.6,9.30),(7.,9.34),(5.52,9.28),
          (4.,9.06),(2.7,8.76),(1.99,8.49),(band,7.98)])
    x=nom+np.sign(nom)*(a/cut)**2*(w-cut)*smooth(0.,2.26,top-y)
    # Ease the shoulder as it rolls down onto the front and back.
    drop=peak-(peak-shoulder)*extension-y-.036*sin(pi*np.maximum(0,extension))
    lift=smooth(.63,3.19,drop)
    base=through(y,[(25.5,2.48),(23.2,2.65),(21.,3.39),(19.,4.084),
                       (17.16,4.428),(14.3,4.58),(10.,4.593),(6.,4.534),
                       (3.1,4.392),(band,4.13)])
    middle=-.36*smooth(17.,24.7,y)+.18*smooth(9.,2.,y)
    crinkles=creases(x,y,face)
    z=base+lift*crinkles
    z+=.058*bell((y-band-.128)/.102)-.079*bell((y-band)/.054)
    z+=.026*bell((drop-.066)/.042)-.024*bell((drop-.169)/.049)
    dist=(cut-a)*(1+2*(w/cut-1))
    radius=.575+.916*smooth(10.,1.64,y)+.541*smooth(14.52,19.54,y)
    turn=1.-np.sqrt(np.maximum(0,1.-np.clip(1.-dist/radius,0,1)**2))
    turn*=smooth(23.,21.4,y)*(.165+.835*smooth(20.6,pit,y))
    z*=np.sqrt(np.maximum(0,1.-np.exp(-drop/1.13)))*(1.-turn)
    z[0,:yoke+1]=0
    z[0,-1-yoke:]=0
    z[row:,[0,-1]]=0
    p=vec(x,y,middle+face*z)
    # The soft shell is hanging. Fit the relaxed sweep over the folds
    # and the chest on the fabric at one inch below the armhole.
    compression=bell((y-band)/.98)*(1.-turn)*lift
    draw=crinkles*compression
    def sweep(amount):
        band_line=place(p[-1:]-vec(0.,0.,amount*draw[-1:]*face))[0][:,::2]
        return np.linalg.norm(np.diff(band_line,axis=0),axis=1).sum()-medium["SWEEP"]
    p[...,2]-=draw*face*brentq(sweep,-.3,1.1)
    level=pit-1
    # Share the measured ease between the two side panels. A stiff
    # zip holds a continuous straight line clear of this adjustment.
    chest=(1.-turn)*smooth(20.73,14.3,y)*smooth(band,6.15,y)
    chest*=.73+.27*smooth(2.5,7.4,a)
    section=slice(row,row+40)
    def around(amount):
        line=place(p[section]+vec(0.,0.,amount*face*chest[section]))
        a=np.stack([[np.interp(level,b[::-1,1],b[::-1,j]) for b in line.transpose((1,0,2))]
                   for j in (0,2)])
        return np.linalg.norm(np.diff(a,axis=1),axis=0).sum()-medium["CHEST, 1 IN BELOW ARMHOLE"]
    p[...,2]+=face*chest*brentq(around,-1,2)
    bodies[face]=p
    necklines[face]=p[0,yoke:-yoke]
    # Unfold the artwork in inches from the shoulder. Keep the flip at
    # the shoulder seam outside the print area on the unprinted turn.
    shape=place(p)
    centre=head+yoke
    # Transport the print over the broad curvature without following
    # every crease at the shoulder. Keep the front aligned on the chain.
    lower=np.linspace(1.,22.1,194)
    zstrip=np.stack([np.interp(lower,b[::-1,1],b[::-1,2]) for b in shape.transpose(1,0,2)],1)
    path=gaussian_filter1d(zstrip,6.8,axis=0)
    length=arc(vec(0.,lower[:,None],path),0)
    slack=length-lower[:,None]
    extra=np.stack([np.interp(shape[:,j,1],lower,slack[:,j]) for j in range(nom.size)],axis=1)
    ref=np.stack([np.interp(20.1,lower,w) for w in slack.T])[None]
    add=(ref-extra)*smooth(21.,18.8,y)*smooth(2.,9.,y)
    if face>0:
        # Distribute the extra distance over the crown of the chest.
        add*=.98-.372*smooth(1.,5.8,shape[...,0])
    upright=shape[...,1]-add
    plumb=shape[...,0]-shape[...,0][:,centre,None]*.44
    # Allow for the convex roll over the chest in the horizontal
    # projection. Keep the print registered to the centre zip.
    if face>0:
        plumb*=1.+.0041*smooth(1.,4.,-plumb)*smooth(24.,18.,upright)
    uv=vec(plumb*face,hps-upright)
    if face<0:
        uv[0,:,0]=x[0]
    n=panel(p,0,uv,face,1.-.05*turn-.13*bell((y-band)/.08),face)
    # The columns bunch together at either end of the neckline.
    # Fit a local quadratic in inches, independent of grid skew, so
    # the sloping rows cannot draw a vertical line below the stand.
    from scipy.spatial import cKDTree
    contour = np.abs(shape[...,0])
    blend = smooth(.38,.11,np.abs(contour-neck))*smooth(19.65,21.36,y)*smooth(.26,.83,top-y)
    middle = np.flatnonzero(blend)
    cloud = shape.reshape(-1,3)
    dist,ix = cKDTree(cloud).query(cloud[middle], k=49)
    dx,dy,dz = (cloud[ix]-cloud[middle,None]).transpose(2,0,1)
    m = np.stack([np.ones_like(dx),dx,dy,dx*dx,dy*dy,dx*dy],axis=2)
    mt = np.swapaxes(m,1,2)*np.exp(-np.square(dist[:,None]/.141))
    fit = np.linalg.solve(mt@m,mt@dz[...,None])
    normal = face*unit(vec(-fit[:,1,0],-fit[:,2,0],1.))
    raw = n.reshape(-1,3)
    raw[middle]=unit(raw[middle]+(normal-raw[middle])*blend.ravel()[middle,None])
    shading[face]=n
    shade=cloth[-1][3].reshape((*p.shape[:2],4))
    shade[:3,:,2:]=0
    shade[:,:4,2:]=shade[:,-4:,2:]=0


def belt(face):
    start=bodies[face][-1:]
    x,y,z=np.moveaxis(start,-1,0)
    t=rows(28)[:,None]
    cx=x*(1.-.012*t)
    h=band*(1.-t)
    cy=h+.035*t
    q=arc(start,1)
    q=q-q[:,q.shape[1]//2,None]
    angle=(q+.024*sin(x*2.09+y+face)+.028*sin(6.1*q+face+h*2.))*24.2
    roll=.027*sin(angle)+.015*cos(1.46*angle-.4*h)+.018*cos(19.2*q+.69*h)
    roll+=.021*cos(31.73*q+h*.73*sin(q*4.)+.33*roll)
    go=smooth(.184,.51,abs(x)) if face>0 else 1.
    seat=.041*bell((h-.83)/.053)+.036*bell((h-1.19)/.036)+.034*bell((h-.079)/.046)
    rise=smooth(.00,.136,t)
    cz=z+(face*(go*roll-.087-.067*t-seat))*rise*smooth(0.,1.12,abs(z-.18))
    # Let cloth return below the first row of the elastic channel.
    cz+=face*go*(.022*cos(16.81*q+h*1.66)+.024*sin(7.12*q+h*2.34))*rise*smooth(0.,1.25,abs(z-.18))
    p=vec(cx,cy,cz)
    if face<0:
        p[:,[0,-1]]=waist[1][:,[0,-1]]
    waist[face]=p
    n=panel(p,12,vec(q,h),face,.98-.13*bell(t/.041))
    if face<0:
        for j in (0,-1):weld(belt.front[:,j],n[:,j])
    else:
        belt.front=n
    # Rolled inside edge and a short facing up into the shell.
    a=np.linspace(0.,pi,17)[:,None]
    end=p[-1:]
    corner=smooth(6.77,7.84,abs(end[...,0]))*pi/2
    normal=vec(np.sign(end[...,0])*sin(corner),0.,face*cos(corner))
    turn=end+.059*(cos(a)-1)[...,None]*normal-vec(0.,.052*sin(a),0.)
    # Bring the elastic casing back up inside the coat. Follow the
    # outer curve at the hip so the folded rim keeps its thickness.
    v=rows(23,.23)[1:,None]
    fold=end+(p[-20:-19]-end)*v[...,None]
    fold[...,1]=end[...,1]+.92*v
    fold-=(.118+.036*sin(pi*v))[...,None]*normal
    inner_edge=np.vstack((turn,fold))
    run=arc(inner_edge,0)
    inner=panel(inner_edge,13,vec(q,run),face,.55+.437*(1.-smooth(0.,.192,run)))
    weld(inner[0],n[-1])


# Outside radius sampled along the front projection of the earlier fit.
outline=[
    (shoulder,cut),(23.,8.81),(22.61,9.20),(22.,9.68),(21.5,10.02),
    (21.,10.24),(20.,10.62),(19.,10.97),(18.,11.26),(17.,11.52),
    (16.,11.75),(15.,11.98),(14.,12.21),(12.,12.68),(10.,13.10),
    (8.,13.48),(6.,13.76),(4.,14.02),(2.,14.22),(.62,14.32),
    (-1.,14.12),(-2.,14.02),(-2.61,14.06),(armtop,13.92)]
depths=[(shoulder,0),(22.51,.44),(21.4,1.11),(20.,1.54),(18.,2.22),
        (16.,2.4),(pit,2.244),(10.,2.412),(8.,2.467),(6.43,2.441),(4.5,2.358),
        (2.5,2.24),(.5,2.062),(-1.,1.781),(-2.,1.564),(-2.85,1.38),(armtop,1.21)]


def cuff_points(face,side):
    # Resolve orientation, perimeter and height in the plane of the
    # opening. Leave actual space inside the folded elastic binding.
    u=np.linspace(0.,1.,num_u)[None,:]
    a=-1.762*cos(u*pi)
    width=np.clip(sin(pi*u),0.,1.)
    v=rows(21)[:,None]
    h=cufflen*(.5-v)
    def perimeter(sign):
        theta=np.pi*(1.-u)*sign
        wave=1.+.0113*sin(theta*33+.53*cos(6.*theta)+.23*h+side)
        wave+=.007*cos(theta*54+.43*cos(9.*theta)-.52*h)
        wave-=.018*(bell((v-.013)/.037)+bell((v-.967)/.041))
        wave+=.008*sin(v*pi)
        return a*wave,width*sign*wave
    signed,z=perimeter(face)
    outer=np.vstack([vec(st.ravel(),de.ravel()) for st,de in (perimeter(1),perimeter(-1))])
    def objective(r):
        return ConvexHull(outer*[1.,r]).area*.5-medium['SLEEVE OPENING RELAX']
    depth=brentq(objective,.51,1.52)
    x0,y0,z0=centre
    p=vec(side*(x0+cosine*(signed-slope*h)),y0+cosine*(slope*signed+h),z0+z*depth)
    if face<0:
        p[:,[0,-1]]=cuffs[1,side][:,[0,-1]]
    cuffs[face,side]=p
    # One turn of the yarn around a tube, starting at the inseam.
    line=arc(p[:1],1)
    line=line*medium['SLEEVE OPENING RELAX']/line[:,-1:]
    n=panel(p,32,vec(line,v*cufflen),face*side,.99-.17*bell(v/.092))
    wrists[face,side]=n
    if face<0:
        for j in (0,-1):
            weld(wrists[1,side][:,j],n[:,j])
    tangent=vec(side*-slope*cosine,cosine,0.)
    outward=vec(-side*cosine*cos(pi*u),-cosine*slope*cos(pi*u),face*width)
    t=np.linspace(0.,pi,16)[:,None,None]
    turn=p[-1:]+.052*(cos(t)-1)*outward-.04*sin(t)*tangent
    ascent=rows(7)[1:,None,None]
    inside=turn[-1:]+tangent*ascent*1.38-.12*ascent*outward
    q=np.concatenate([turn,inside],axis=0)
    back=panel(q,33,vec(line,arc(q,0)),face*side,.46+.45*np.exp(-arc(q,0)*6.2))
    weld(n[-1],back[0])
    return p[:1]


def ease_sleeve(p,side,face):
    # The tape measures the cloth laid open. Drop the extra volume into
    # the soft inward fold under the arm where the sleeve rests on itself.
    shape=place(p)
    x,y,z=np.moveaxis(shape,-1,0)
    u=np.linspace(0.,1.,p.shape[1])[None,:]
    s=np.clip(sin(pi*u),0.,1.)
    biceps=smooth(15.7,12.81,y)*smooth(2.38,11.9,y)
    lift=1.12*smooth(20.34,13.7,y)*smooth(.73,13.71,y)
    z+=face*s**1.39*lift
    z+=face*.217*bell((u-.24)/.103)*smooth(.025,.24,u)*biceps
    x+=side*.071*smooth(.0,.078,u)*smooth(.261,.14,u)*biceps
    crease=side*smooth(0.,.098,u)*smooth(.225,.098,u)*biceps
    level=pit-1.
    crop=slice(row,row+54)
    def around(amt):
        slab=shape[crop]+vec(amt*crease[crop],0.,0.)
        sec=np.stack([[np.interp(level,b[::-1,1],b[::-1,j]) for b in slab.transpose((1,0,2))]
                   for j in (0,2)])
        return np.linalg.norm(np.diff(sec,axis=1),axis=0).sum()-medium['BICEP']
    # Ease the uncompressed ridges of the forearm. Keep the sharp turn
    # at the gathered edge and the stitching along each side intact.
    arm=smooth(18.5,7.4,y)*smooth(-2.65,-1.71,y)*s**.62
    falloff=gaussian_filter1d(gaussian_filter1d(z,2.1,axis=0),1.63,axis=1)
    z+=.53*arm*(falloff-z)
    # Preserve a rounded outside contour. Spread only the most
    # protruding tips, without rounding away the valley below each turn.
    radius=gaussian_filter1d(z,4.9,axis=0)
    proud=face*(z-radius)
    z-=face*.63*arm*np.maximum(0.,proud-.086)**1.04
    # The outside of the sleeve drapes over the wrist.
    edge=y[:,-1:]
    sweep=through(edge,[(shoulder,cut),(23.,8.79),(22.5,9.31),(22.,9.69),
        (21.,10.22),(19.5,10.83),(18.,11.27),(16.,11.815),(14.,12.34),
        (12.5,12.68),(10.,13.23),(8.,13.61),(6.,13.87),(3.8,14.10),
        (2.,14.28),(.51,14.36),(-.41,14.29),(-1.25,14.23),(-2.,14.16),
        (-2.8,14.10),(-3.3,13.88)])
    sweep-=side*.036*bell((edge-8.)/8.84)
    crown=smooth(21.25,18.62,edge)*smooth(-2.71,-1.76,edge)
    ease=smooth(.495,.94,u)*crown
    drift=side*sweep-x[:,-1:]
    x+=.862*drift*ease
    # Relax just the tips of deep return folds onto the same curve.
    # A continuous soft limit keeps the radius through the crown.
    lips=.765*.066*np.logaddexp(0.,(side*x-sweep-.009)/.066)
    x-=side*ease*lips
    # Release the peaks at the front/back turn and grade the last inch
    # or so into a rounded edge. Do this before closing the underarm.
    reach=smooth(.08,.41,u)*smooth(.99,.79,u)*crown
    kernel=np.exp(-.5*((edge-edge.T)/.498)**2)*np.abs(np.gradient(edge[:,0]))
    filt=kernel/np.maximum(1e-11,kernel.sum(axis=1,keepdims=True))
    lift=face*(z-filt@z)
    z-=face*reach*(.35*lift+.296*.089*np.logaddexp(0.,(lift-.044)/.089))
    q=sweep-.039*abs(z-z[:,-1:])**1.515
    clr=side*x-q
    x-=side*ease*(.902*.07*np.logaddexp(0.,(clr-.037)/.07))

    x+=brentq(around,.001,3.3)*crease
    return shape


def sleeve(face,side):
    base=bodies[face][:row+1,-1 if side>0 else 0]
    innerX,innerY,innerZ=np.moveaxis(base[:,None],-1,0)
    seam=bodies[face][row+1:,-1 if side>0 else 0]
    edge=cuff_points(face,side)
    lower=np.r_[seam[:,1],band+(armtop-band)*rows(80,.44)[1:]][:,None]
    align=np.interp(lower,seam[::-1,1],side*seam[::-1,0])
    inner=align+.012*smooth(pit,pit-.05,lower)+smooth(pit,pit-.82,lower)*(.046+.017*cos(lower))
    release=through(lower,[(pit,9.28),(8.,9.37),(4.6,8.87),(3.11,8.74),(1.65,8.94),
                             (0.,9.10),(-1.,9.33),(-1.91,9.57),(armtop,10.52)])
    inner+=np.maximum(0,release-inner)*smooth(4.77,3.28,lower)
    inner-=.036*bell((lower-4.)/.79)+.048*bell((lower-6.85)/2.12)*smooth(4.5,5.6,lower)
    y=np.vstack([innerY,lower])
    root=np.vstack([side*innerX,inner])
    axis=through(y,[(shoulder,-.36*smooth(17.,24.7,shoulder)),(22.,-.16),(20.,-.06),(18.,-.02),
                     (14.,-.06),(12.,-.16),(9.,-.185),(7.,-.149),(6.,-.052),(4.,.135),
                     (2.,.365),(.61,.52),(-1.,.637),(armtop,.782)])
    depth=np.vstack([innerZ,axis[row+1:]*smooth(pit,10.,lower)])
    outer=through(y,outline)
    outer+=.065*side*bell((y-16.)/6.1)*smooth(shoulder,21.34,y)
    outer+=smooth(10.,5.37,y)*smooth(armtop,-2.,y)*(
        .021*sin(y*2.41+side*.93)+.009*cos(y*4.37+side*.64))
    u=np.linspace(0.,1.,num_u)[None,:]
    s=sin(pi*u)
    m=.5*(1.-cos(pi*u))
    over=smooth(20.4,shoulder,y)
    fraction=m+.33*s*(1.-u)**2*over
    x=root+(outer-root)*fraction
    x+=.058*s**.64*bell((y-pit)/1.94)
    cy=y+smooth(.43,armtop,y)*slope*(x-centre[0])
    angle=(depth-axis)*np.maximum(0,1.-fraction)**.83
    amp=through(y,depths)
    z=axis+angle+face*amp*s**.936
    tuck=smooth(22.43,20.7,y)*smooth(3.62,7.12,y)*bell((x-root-.28)/.32)
    z-=face*.196*tuck*s**.54
    # An unbent sleeve hangs almost straight. Small pulls at the
    # dropped seam and above the cuff are the two tension points.
    wave=.104*cos(1.59*x+.113*y+.46*face)+.054*sin(2.09*x-.218*y)
    wave-=.178*bell((x-9.33-.139*(17.-y))/.37)*bell((y-17.)/4.19)
    wave+=.056*bell((y-4.1+.73*(x-11.6)-side)/.91)*smooth(12.,9.1,x)
    wave+=.08*bell((x-10.76-.189*y)/.53)*bell((y-.13)/4.9)
    wave-=.072*bell((x-10.03-.22*y)/.45)*bell((y-.171)/4.91)
    wave-=.049*bell((x-12.57+.061*(y-4.6))/.387)*bell((y-4.)/3.43)
    gather=bell((y-armtop)/.896)
    wave+=gather*(.19*sin(6.67*x+y*.8+.52*sin(x*4.31+y*1.5))+.081*cos(10.7*x-2.*y))
    wave+=.076*sin(18.*x+.79*y)*bell((y-armtop)/.51)
    z+=face*s**.73*wave*smooth(23.,21.62,y)
    zi=21.35-3.46*(1.-m)**2
    dist=(y-zi)*.826
    z+=face*s**.65*(-.082*bell(dist/.083)+.061*bell((dist+.17)/.17))
    z+=face*s**.45*bell(dist/.51)*(.022*sin(fraction*29.+y*7)+.012*cos(fraction*31.-y*9.))
    p=vec(side*x,cy,z)
    # Gather the lower arm onto the exact tilted oval of the rib.
    q=smooth(armtop+.91,armtop,y)[...,None]
    h=y-armtop
    # Feed the surplus length into the topstitched cuff. Use one
    # continuous edge along the tilted rim, with a small roll above it.
    target=edge+vec(0.,h,face*.096*s*bell((h-.156)/.136))
    p+=q*(target-p)
    p[...,2]+=face*.052*s*bell((h-.101)/.073)
    p[...,2]-=face*.022*s*bell(h/.041)
    p[-1]=edge
    p[0]=base[0]
    p[:row+1,0]=base
    # Keep the two sides sewn around the outer and inner edges.
    if face<0:
        p[:,-1]=seams[1,side][:,-1]
        p[row:,0]=seams[1,side][row:,0]
    seams[face,side]=p
    shade=1.-.136*bell(dist/.071)-.19*bell((y-armtop)/.117)-.11*tuck
    reach=arc(p,1)
    course=reach+(np.pi*u*1.76-reach)*smooth(11.91,7.74,y)
    uv=vec(course,dist)
    patch(ease_sleeve(p,side,face),8,shade,uv,flip=face*side>0)
    sleeve_join(cloth[-1])
    n=cloth[-1][1].reshape(p.shape)
    n[0]=n[1]
    if face<0:
        weld(n[:,-1],seams['N',side][:,-1])
        weld(n[row:,0],seams['N',side][row:,0])
    else:
        seams['N',side]=n
    torso=shading[face][:row+1,-1 if side>0 else 0]
    mix=smooth(20.41,23.02,innerY)
    average=unit(torso+n[:row+1,0])
    torso[:]=unit(torso+(average-torso)*mix)
    n[:row+1,0]=unit(n[:row+1,0]+(average-n[:row+1,0])*mix)


collar={}


def stand():
    # Both unfolded pieces turn over a narrow rounded edge. The lining
    # continues down the throat so glancing views see no open shell.
    normals={}
    t=rows(43,.62)[:,None]
    v=rows(42,.64)[:,None]
    theta=np.linspace(0.,pi,12)[:,None,None]
    for face in (1,-1):
        start=necklines[face][None]
        q=start[...,0]/neck
        span=np.sqrt(np.maximum(0.,1.-q*q))
        x=q*3.08+.128*q*span**1.97+.034*sin(7.*q)*span
        y=28.23+.013*q+.008*cos(11*q)
        if face>0:
            y-=1.91*(1.-abs(q)**2.48)**.823
        else:
            y+=.52*span**1.79
        z=-.19+face*(2.52 if face>0 else 2.37)*span
        end=vec(x,y,z)
        p=start+t[...,None]*(end-start)
        normal=vec(q,0.,face*span)
        fall=sin(t*pi)
        roll=.041*bell((t-.962)/.044)-.031*bell((t-.055)/.029)
        roll+=.027*bell((t-.103)/.048)-.048*bell(t/.026)
        roll=roll+.014*sin(62*q+3.7*t)*bell((t-.054)/.108)*span
        roll+=.022*cos(28*q+.98*sin(9*t))*bell((t-.949)/.068)*span
        press=fall*(.084+.016*sin(17*q+6*t)+.026*sin(13*q-4*t)+.015*cos(4.*q+12.*t))
        if face>0:
            u=610+p[...,0]*34.27
            h=1056-p[...,1]*34.27
            press+=.188*fall*span*smooth(.03,.23,abs(q))*breaks(u,h,[
              ((499,129),(556,241),9,7,-10,-.14),((525,139),(554,245),-7,8,6,.12),
              ((541,246),(596,153),13,9,-6,-.1),((535,195),(601,236),-10,5,7,-.27),
              ((690,238),(626,162),10,6,-4,.18),((636,153),(685,215),-16,5,-7,-.02)])
        p+=normal*(roll+press)[...,None]
        p[...,1]+=fall*.024*cos(15.*q+3.*t)*span
        p[...,1]-=.19*q**12*bell((t-1.)/.178)
        p[...,0]-=.072*q**11*bell((t-1.)/.082)
        p[0]=start[0]
        if face<0:
            p[:,[0,-1]]=collar[1][:,[0,-1]]
        collar[face]=p
        base=arc(p,0)
        shell=panel(p,52,vec(arc(p,1),base),-face,1.-.13*bell((t-.023)/.038))
        inner=p[::-1]-.129*normal
        throat=inner[-1:]
        y=throat[...,1]+v*(13.-throat[...,1])
        run=throat[...,1]-y
        x=throat[...,0]+q*run*(.23-.073*span)
        z=throat[...,2]+(face*span*3.-throat[...,2])*smooth(0.,4.01,run)
        z-=face*span*(.061*bell((run-.26)/.119)+.092*bell((run-.51)/.14))
        z+=face*span*.057*sin(1.42*y+3.3*q)*smooth(0.,2.,run)
        inset=vec(x,y,z)
        inset[0]=throat[0]
        lining=np.vstack([inner,inset[1:]])
        drop=arc(lining,0)-arc(inner,0)[-1:]
        backing=panel(lining,53,vec(arc(lining,1),drop),-face,.98-.26*bell(drop/.147)-.48*smooth(.56,9.,drop))
        lip=p[-1:]+(inner[:1]-p[-1:])*(.5-.5*cos(theta))+vec(0.,.055,0.)*sin(theta)
        top=panel(lip,54,vec(arc(lip,1),arc(lip,0)),-face)
        weld(shell[-1],top[0])
        weld(top[-1],backing[0])
        normals[face]=shell,top,backing
    for j in (0,-1):
        for a,b in zip(normals[1],normals[-1]):
            weld(a[:,j],b[:,j])


def fastening():
    # A narrow tape follows the entire centre front across the three
    # panels. Conform the outer welts to the seam, keep the teeth level.
    latch=np.vstack([waist[1][:0:-1,yoke:-yoke],bodies[1][:0:-1,yoke:-yoke],collar[1]])
    line=latch[:,head]
    height=line[:,1]
    top=height[-1]
    depth=PchipInterpolator(height,line[:,2])
    def chain(y):
        return place(vec(0.,y,depth(y)))
    # Feed the outside selvedge onto the same stitches as the shell.
    # Subdivide only the visible tape to round its lip and add piping.
    u=np.linspace(-1.,1.,25)[None,:]
    offset=4*(1.+u)
    left=np.minimum(7,np.floor(offset).astype(int))
    dx=offset-left
    under=latch[:,head-4:head+5]
    placket=under[:,left[0]]*(1.-dx[...,None])+under[:,left[0]+1]*dx[...,None]
    x,y,z=np.moveaxis(placket,-1,0)
    a=abs(x)
    z+=(depth(y.clip(height[0],height[-1]))-z)*smooth(.26,.12,a)
    lift=.04+.044*bell((a-.158)/.046)-.014*bell((a-.287)/.028)
    lift+=.011*sin(15.*y+3.*x)*smooth(.21,.35,a)
    z+=lift*smooth(1.,.829,abs(u))
    panel(placket,96,vec(x,y),-1,.96-.28*bell(x/.118))
    tape=cloth[-1][0]
    y=np.arange(.166,top-.095,.064)
    tx,ty,tz=chain(y).T
    line=vec(tx,ty,tz+.061)
    teeth(*line.T,width=1.091)
    mount_slide(tape,line,size=.979,length=1.047,slant=-.046)
    mount_slide(tape,line,size=.979,length=1.047,slant=.053,reverse=True)


def toggles():
    # A continuous shock cord passes through two bored channels in
    # a spring stop. Only a short bend projects below the housing.
    for side in (-1,1):
        anchor=side*7.48
        bottom=-4.72 if side>0 else -4.18
        phi=.31 if side>0 else -.21
        horizontal=vec(cos(phi),0,sin(phi))
        ahead=vec(-sin(phi),0,cos(phi))
        tip=.07 if side>0 else -.094
        vertical=vec(0.,1.,0.)
        right=horizontal*cos(tip)+vertical*sin(tip)
        axis=vertical*cos(tip)-horizontal*sin(tip)
        centre=vec(anchor+side*.122,bottom+.095,1.272)
        radius=.103
        bore=[(.052,-.052,.052,.052,d*radius) for d in [-1,1]]
        # Blackened lower casting with a brighter turned outer shell.
        def casting(lift,height,w,h,v,finish,rounding):
            die(frame(centre+lift*axis,right,-ahead),(w,-h,h,v),height,rounding,bore,tint=finish)
        casting(-.051,.116,.248,.122,.101,.54,.022)
        casting(.024,.031,.241,.113,.096,.215,.008)
        casting(.077,.071,.248,.122,.101,.69,.017)
        # The outboard spring head seats inside a recessed collar.
        towards=side*right
        up=side*axis
        def button(x,r,d,finish):
            die(frame(centre+towards*x,up,ahead),(r,-r,r,r),d,.009,tint=finish)
        button(.264,.075,.032,.28)
        button(.2902,.062,.020,.21)
        button(.3264,.088,.052,.72)
        # Control the tangent through both holes, then raise each branch
        # gently into the seam inside the returned elastic tape.
        limit=.179
        def leg(sign):
            seat=centre+right*sign*radius
            t=np.linspace(0,1.,67)[:,None]
            start=seat+limit*axis
            end=vec(side*7.573,.73,1.229+sign*.152)
            span=(end[1]-start[1])*t
            line=start+vertical*span
            line+=smooth(0.,.98,t)*(end-start-vertical*(end[1]-start[1]))
            line+=span*(1.-smooth(0.,.321,t))*(axis/axis[1]-vertical)
            line+=sin(pi*t)*vec(.041*sin(t[:,0]*4.7+side),0.,.031+.028*cos(t[:,0]*4.))
            line+=smooth(.948,1.,t)*vec(.185*side,0.,0.)
            along=seat+np.linspace(-limit,limit,16)[:,None]*axis
            return np.vstack((along,line[1:]))
        q=np.linspace(0,pi,29)[1:-1,None]
        turn=centre+radius*cos(q)*right-(limit+radius*sin(q))*axis
        path=np.vstack((leg(1)[::-1],turn,leg(-1)))[:,None,:]
        tangent=unit(np.gradient(path,axis=0))
        right=unit(np.cross(tangent,ahead))
        out=np.cross(tangent,right)
        angle=np.linspace(0.,2.*pi,25)[None,:]
        s=arc(path,0)
        gauge=.041+.0012*sin(8.*angle+.4*sin(3.*s)+2.*s)
        tube=path+gauge[...,None]*(right*cos(angle)[...,None]+out*sin(angle)[...,None])
        patch(tube,80,.94,vec(.041*angle,s),wrap=True)


def build():
    for face in (1,-1):
        body(face)
        belt(face)
        for side in (-1,1):
            sleeve(face,side)
    for section in (slice(None,yoke+1),slice(-1-yoke,None)):
        weld(shading[1][0,section],shading[-1][0,section])
    for j in (0,-1):
        weld(shading[1][row:,j],shading[-1][row:,j])
    # Bring all six edges of the saddle onto one continuous surface
    # before finishing the topstitch around the dropped seam.
    from studio_drape import relax_yoke
    relax_yoke((0,5,8,9,14,17),.049,shape=(19.03,21.31,6.56,8.35),
               normals=(20.17,21.52,6.43,7.61))
    stand()
    fastening()
    toggles()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--dest",type=Path,required=True)
    args=parser.parse_args()
    build()
    export_model(args.dest,"track-jacket")
