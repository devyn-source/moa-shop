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
from scipy.ndimage import gaussian_filter1d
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
    batch = hardware if metal else cloth
    batch.append((p.reshape(-1,3),normal.reshape(-1,3),uv.reshape(-1,2),col.reshape(-1,4),faces))


# The front and back turn into the side seam. Solve panel depth from
# the chart at each tape station, independently of the front outline.
width = curve([-1,0,2,8,14,19,23,25.2,26,27.5],
              [9.92,9.97,10.06,10.1,9.98,9.79,9.51,9.375,9.1,8.85])
hem = spec["HEM HEIGHT"]
chest = hps-spec["ARMHOLE"]-1
waist = chest-6


def turn(x):
    return np.sqrt(np.maximum(0,1-abs(x)**5))


neck = spec["COLLAR WIDTH"]/2


def top(x, side):
    a = abs(x)
    opening = spec["FRONT NECK DROP" if side==1 else "BACK NECK DROP"]
    return hps - opening*np.sqrt(np.maximum(0,1-(a/neck)**2)) - .232*np.maximum(0,a-neck) - .119*np.maximum(0,a-6.18)**2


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
    # Long shallow tension over the panels and localized compression.
    d = .052*sin(x*1.64+y*.29+side) + .049*sin(x*.74-y*.35+1.14*side)
    d += .115*sin(1.85*x+.47*sin(y*.62))*bell((a-7.4)/2.8)*bell((y-16)/9)
    d -= .145*bell((a-8.1+.11*(y-17)+.11*sin(y*.43))/.49)*bell((y-18)/6)
    d += .037*sin(x*2.13-y*1.69)*bell((a-6.6)/2.38)*bell((y-7.)/4.22)
    d += .036*sin(x*1.81+sin(3.1*x+y*.75)+.55*y)*bell((y-2.99)/1.86)
    d += .11*crimp(a,y,(6,23),1.18,3,.38)
    d -= .12*crimp(a,y,(5.47,23),1.27,3.4,.42)
    d -= .093*crimp(a,y,(4.48,6.5),1.91,5,.53)
    d += .142*crimp(a,y,(5.14,5+np.sign(x)*.37),2.27+np.sign(x)*.09,3,.85)
    d += .08*crimp(a,y,(7.25,4.3+.68*np.sign(x)),2.84,3,.52)
    d -= .049*crimp(a,y,(6.84,3.53+.68*np.sign(x)),2.85,3,.29)
    d += .022*sin(4.07*x+1.77*y+sin(2*x))*(bell((y-1.47)/1.43)+.46*bell((y-24)/1.38))
    d += .008*sin(x*1.4+10.6*y)*bell((y-1)/1.7)
    d -= .05*bell((y-hem)/.09)+.058*bell(y/.072)
    d *= smooth(0,.95,fall+1-rise)*smooth(1,.94,a/width(y))
    if side==1:
        d *= .15+.85*smooth(.48,2,a)
    # Local pull where the fabric is restrained by the pocket ends.
    if side==1:
        d += .043*crimp(x,y,(2.34,17.31),2.16,1.1,.18)
        d -= .038*crimp(x,y,(8.21,17.57),1.12,1.13,.25)
        d += .033*crimp(x,y,(7.9,18.13),.26,1.34,.29)
        d += .062*crimp(a,y,(4.79,9.94),1.57,2.1,.32)
        d -= .059*crimp(a,y,(5.12,9.93),1.42,2.19,.28)
        d += .042*sin(x*4.31+.3*sin(2*x+.75*y))*bell((a-1.62)/.95)*bell((y-4.7)/5)
    d += .024*sin(4.6*x+1.5*sin(.8*y+x))*bell((a-7.4)/1.8)*bell((y-20.5)/4)
    return side*(z+d*smooth(0,.055,fall+1-rise))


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
depth = curve([-1,0,2.25,waist,chest,20,24,27.5,30],
              [radii[0],radii[0],radii[0]+.35,radii[1],radii[2],3.22,2.86,2.04,1.8])


def arc(q, axis):
    ds = np.linalg.norm(np.diff(q,axis=axis),axis=-1)
    return np.cumsum(np.pad(ds, ((1,0),(0,0)) if axis==0 else ((0,0),(1,0))),axis=axis)


for side in (1,-1):
    u,v = grid(135,157)
    for station in (waist,chest):
        v[np.argmin(abs(v[:,0]*28-station))] = station/28
    # Tighten the last rows around the shoulder roll so the front and back
    # meet tangentially under the dropped sleeve, even in profile.
    extra = 1 - np.array([.045,.14,.30,.55,.80,1.5,2.5,3.5,4.5])/134
    u,v = np.meshgrid(u[0],np.sort(np.r_[v[:,0],extra]))
    ux = sin((u-.5)*pi)
    hi = top(ux*9.375,side)
    for j in range(7):
        hi = top(ux*width(hi),side)
    # Below the collar the rows are horizontal for the artwork datum.
    y = v*28 - smooth(18,28,28*v)*(28-hi)
    x = width(y)*ux
    z = panel(x,y,side)
    # Turn up under the collar without an overlapping rectangular facing.
    if side == 1:
        y += (.64+.46*abs(x))*smooth(2.65,.93,abs(x))*smooth(21.34,22.75,y)
    else:
        # Keep the turned neck edge behind the stand at each shoulder.
        turnback = smooth(2.15,2.63,abs(x))*smooth(3.44,2.75,abs(x))
        z -= .49*turnback*smooth(25.84,26.63,y)
    pos = vec(x,y,z)
    # Across-panel tape lengths. Vertical print inches count down from
    # HPS on the smooth drape. Preserve the existing centre-back reversal.
    run = arc(pos,1)
    run -= run[:,78:79]
    rise = arc(pos,0)
    at = np.argmin(abs(y[:,78]-(hps-10)))
    down = hps-y[at:at+1] + rise[at:at+1]-rise
    ao = .99 - .27*bell((abs(x)-9.35)/.71)*bell((y-17)/6)
    ao -= .38*bell((x/3.8))*bell((y-24)/2.3)
    ao -= .10*bell((y-hem)/.16)
    patch(pos,0,ao,vec(side*run,down),side,flip=side<0)
    # Dark turned hem edge and reverse. No art on the lining.
    lin = pos.copy()
    lin[:,:,2] *= .952 - .27*smooth(24.62,26.28,y)*smooth(2.52,3.21,abs(x))
    lin[:,:,0] *= .988
    patch(lin[:117:2,::2],96,.46,flip=side>0)
    patch(lin[116:],96,.46,flip=side>0)
    patch(np.stack([pos[0],lin[0]]),96,.54,flip=side<0)
    patch(np.stack([pos[-1],lin[-1]]),96,.60,flip=side>0)

# The sleeve is a tapered, pitched tube, supported over the upper arm.
# The shoulder contours were measured from the supplied front view.
outline = curve([-4,-1.7,.1,3.4,7.36,10,13.3,16.6,19.9,21.88,23.2,24.19,25.18,25.84,26.5],
                [18.3,17.82,17.45,16.7,15.58,14.88,13.98,13.05,12.08,11.46,10.81,10.11,9.09,8.38,7.29])
inset = curve([-4,-3.1,0,2.4,5,8,14,19,23,25,26.5],[12.86,12.45,10.84,9.77,8.82,8.04,6.84,6.61,6.98,7.24,7.29])
cuff = spec["SLEEVE CUFF HEIGHT"]
sleeves = {}
for side in (-1,1):
    u,v = grid(121,77)
    theta = 2*pi*u
    h = 28.94*v
    y = h-2.44 + (.78*cos(theta)+.04*sin(3*theta))*smooth(8,0,h)
    a,b = outline(y), inset(y)
    centre = (a+b)*.5
    w = (a-b)*.5
    tube = (1.37 + .85*smooth(0,10,h) + .31*smooth(12,22,h))*smooth(26.54,23.56,y)**.55
    t = sin(theta)
    pull = .11*bell((h-6.2-.85*cos(theta))/1.1) - .068*bell((h-7.4-1.3*cos(theta))/.55)
    pull += .084*bell((h-10+cos(theta)*2)/1.2) - .053*bell((h-8.9+2.4*cos(theta))/.68)
    pull += .062*sin(7*theta+.22*h+.5*side)*bell((h-17)/8)
    pull += .04*sin(9*theta+.44*h)*bell((h-4)/3)
    pull += .026*sin(h*5.3+2.1*cos(theta)+side)*bell((h-2.9)/2.1)
    pull += .123*bell((h-4.72-.86*cos(theta)-.32*sin(3*theta)+side*.29)/.56)
    pull -= .04*bell((h-5.84+.22*side-1.32*cos(theta)+.21*sin(2*theta))/.37)
    pull += .055*bell((h-6.69+.62*side-1.47*cos(theta)+.21*sin(2*theta))/.66)
    pull -= .099*bell((h-4.03-.85*cos(theta)-.23*sin(3*theta))/.33)
    pull += .062*sin(6*theta+1.48*h+side)*bell((h-3.29)/1.87)
    pull += .044*sin(12*theta+.57*h+side)*bell((h-22.8)/2.72)
    pull -= .047*bell((h-cuff)/.096)+.065*bell(h/.115)
    pull *= smooth(25.3,22,y)
    joint = h-23.75-1.37*cos(theta)
    pull += .049*bell((joint-.22)/.25)-.052*bell(joint/.107)
    pull += .027*sin(theta*18+sin(h*1.75)) * bell((joint+.83)/1.32)
    x = side*(centre+(w+pull)*cos(theta))
    z = (tube+pull)*np.sign(t)*abs(t)**.79 + (-.35+.39*sin((h+1)*.22)+.078*side)*smooth(26.5,22,y)
    # Let the sleeve cap finish underneath the shoulder seam.
    y -= .51*smooth(24.02,26.52,y)
    y += .135*bell((abs(x)-8.49)/.98)*bell(z/.64)*smooth(24.4,25.2,y)
    y += .025*sin(3*theta+h*1.14)*bell((h-2)/3)
    x += .028*side*sin(h*.86+3*theta+.2*side)*smooth(24.3,20.5,y)
    ao = 1-.47*smooth(.1,-1,cos(theta))*smooth(-.6,3,h)*smooth(27,20,h)
    ao -= .18*bell((h-cuff)/.11)
    ao -= .17*bell(joint/.121)
    pos = vec(x,y,z)
    sleeves[side] = pos
    patch(pos,32,ao,vec(theta*2.2,h),flip=side>0,wrap=True)
    lining = pos[:27].copy()
    lining[:,:,0] += side*(centre[:27]-side*x[:27])*.055
    lining[:,:,2] *= .91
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
    fold = path([[.095,23.45,3.45],[1.37,24.48,3.48],[2.19,26.19,2.68],
                 [2.46,28.17,1.18],[2.49,29.55,-.69],[2.15,29.7,-1.69],
                 [1.2,29.71,-1.99],[0,29.72,-2.09]],u)
    edge = path([[2.39,21.83,3.31],[3.53,24.18,3.30],[4.18,26.73,2.17],
                 [4.30,27.34,.13],[3.81,27.05,-1.45],[3.32,26.66,-2.30],
                 [1.78,26.41,-2.48],[0,26.35,-2.55]],u)
    grad = np.cross(np.gradient(fold,axis=1), edge-fold)
    normal = -unit(grad)
    loft = (.215+.10*sin(8*u))*sin(v*pi)**.72
    loft += .039*sin(19*u+v*2)*sin(pi*v)+.009*sin(31*u+side*1.3)*sin(pi*v)-.028*bell((v-.945)/.018)
    loft -= .047*bell((1-v)/.022)+.034*bell(u/.012)+.03*bell(v/.04)
    pos = (fold+(edge-fold)*v[...,None]+normal*loft[...,None])*[side,1,1]
    pos[:,:,1] -= .123*bell((u-.57)/.077)*bell(v/.19)
    pos[:,:,1] += .103*bell((v-1)/.046)*bell(u/.013)
    pos[:,:,0] -= side*.058*bell((v-1)/.05)*bell(u/.012)
    inside = pos - .108*normal*[side,1,1]
    uv = vec(arc(pos,1)[16:17,:],v*3)
    patch(pos,64,.98-.23*bell((v-.945)/.023)-.14*bell(u/.013),uv,flip=side>0)
    patch(inside,64,.55,uv,flip=side<0)
    turn_edge(pos,inside,64,uv,.65)
    # Set the stand into the neckline beneath the fold.
    u,v = grid(24,93)
    base = path([[.05,22.52,2.59],[1.31,23.0,2.08],[2.60,24.10,2.10],
                 [3.12,25.54,1.48],[2.73,26.42,-.55],[2.48,26.23,-1.44],
                 [1.64,26.36,-1.92],[0,26.34,-1.99]],u)
    stand = (fold[:1]+(base-fold[:1])*v[...,None])*[side,1,1]
    patch(stand,64,.57-.17*smooth(.4,.97,v),vec(uv[:1,:,0]+0*v,3*v),flip=side<0)
    # Close the seam between the stand and the lining at the upper back.
    u,v = grid(13,35)
    arc_x = fold[0,-35:,0]
    join = vec(arc_x,top(arc_x,-1)-.19,panel(arc_x,top(arc_x,-1)-.19,-1)*.94)*[side,1,1]
    gusset = stand[-1,-35:][None,:]*(1-v[...,None])+join[None,:]*v[...,None]
    patch(gusset,96,.39)
    # Neck facing over the inside seam.
    u,v = grid(16,59)
    x = 2.68*u
    y = 23.9+2.49*v
    z = -1.72+.50*u*u-.47*(1-v)
    patch(vec(side*x,y,z),96,.39-.13*v,flip=side<0)
    # Bias binding along the inside neckline, beneath the roll.
    u,v = grid(9,93)
    inside_neck = stand[-1:]+vec(-side*.04,-v*.44,.048)
    patch(inside_neck,96,.32-.11*bell((v-.8)/.15))

# Narrow folded locker loop.
u,v = grid(11,49)
loop = path([[-.22,26.79,-1.91],[-.22,26.47,-1.58],[-.19,26.10,-1.50],
             [0,25.94,-1.44],[.19,26.10,-1.50],[.22,26.47,-1.58],[.22,26.79,-1.91]],u)
dx,dy,_ = np.moveaxis(np.gradient(loop,axis=1),-1,0)
patch(loop+unit(vec(-dy,dx,0))*(.33*(v-.5))[...,None]+vec(0,0,.055*sin(v*pi)),112,.51)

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
    r,h = np.array([[0,.09],[.19,.09],[.23,.074],[.26,.085],[.28,.11],[.32,.11],
                     [.35,.07],[.36,.035],[.38,.03],[.41,.061],[.43,.025],[.43,-.14]]).T
    dx = r[:,None]*cos(2*pi*u)*scale
    patch(vec(x+dx*cos(tilt)-h[:,None]*sin(tilt),y+r[:,None]*sin(2*pi*u)*scale,
              z-dx*sin(tilt)-h[:,None]*cos(tilt)),metal=True,wrap=True)


def teeth(x,y,z,horizontal=False):
    # A staggered pair of rows. Low poly bevels keep the zip light on phones.
    t = np.linspace(0,2*pi,9)
    a = np.sign(cos(t))*abs(cos(t))**.52
    b = np.sign(sin(t))*abs(sin(t))**.52
    p = []
    for i in range(len(y)):
        q = np.array([1,.93,.68])[:,None]
        w,l = a*q*.066+(-1)**i*.025,b*q*.034
        dx,dy = (l,w) if horizontal else (w,l)
        dz = np.array([-.03,.008,.027])[:,None]
        p.append(vec(x[i]+dx,y[i]+dy,z[i]+dz))
    # Pack the disconnected teeth without triangles between them.
    for tooth in p:
        tooth[-1] = tooth[-1].mean(0)
        patch(tooth,metal=True,wrap=True,flip=horizontal)


def pocket(side,chest=False):
    # Double welts with two turned edges, a narrow opening and stitched ends.
    if chest:
        ax,ay,bx,by,w = 2.32,17.68,8.12,17.66,.605
    else:
        ax,ay,bx,by,w = 4.73,10.12,9.60,6.04,.52
    length = np.hypot(bx-ax,by-ay)
    dx,dy = (bx-ax)/length,(by-ay)/length
    u,v = grid(45,93)
    along = length*u
    s = (v*2-1)*w
    x = (ax+along*dx-s*dy)*side
    y = ay+along*dy+s*dx+.014*sin(1.96*along+side)+.006*cos(6*along)
    end = length*np.minimum(u,1-u)
    border = np.minimum(end,w-abs(s))
    d = abs(s)
    height = .012+.058*smooth(.0,.065,border)+.039*bell((border-.12)/.081)
    height += .051*bell((d-.19)/.117)*smooth(.04,.27,end)
    height -= .034*bell((border-.21)/.034)+.050*bell(d/(.071 if chest else .05))*smooth(.05,.21,end)
    ao = .94-.41*bell((border-.026)/.041)-.32*bell((border-.215)/.04)
    ao -= .74*bell(d/(.085 if chest else .056))*smooth(.05,.21,end)
    ao += .056*sin(53*along)*bell((border-.104)/.026)
    height += .008*sin(9.16*along+.35*cos(4*along))*bell((d-.28)/.19)
    height = height*smooth(0,.109,end)+.054*bell((end-.142)/.067)+.016
    ao *= 1-.71*bell((end-.072)/.043)
    z = panel(x,y,1)+height
    p = vec(x,y,z)
    patch(p,128,np.clip(ao,.07,1),vec(along,border),flip=side<0)
    for edge in (p[0],p[-1],p[:,0],p[:,-1]):
        patch(np.stack([edge,edge-[0,0,.105]]),112,.37)
    if chest:
        x = np.linspace(ax+.19,bx-.19,88)
        y = ay+(x-ax)*dy/dx
        teeth(x,y,panel(x,y,1)+.039,True)
        z = panel(bx-.31,by,1)+.122
        oval(bx-.34,by,z,.17,.084,.043,.53)
        oval(bx-.61,by,z+.05,.205,.047,.022,.52)


pocket(1,True)
for side in (-1,1):
    pocket(side)
    # Place the cuff stud along the return of the sleeve.
    sx,sy,sz = sleeves[side][4,48]
    snap(sx,sy,sz-.035,.81,side*.45)
    # Centre tape. The lips meet above the teeth.
    u,v = grid(155,28)
    x = side*(.014+.58*u)+.009*sin(v*8)
    y = .008+(23.32+.37*u)*v
    z = panel(x,y,1)+.046*smooth(22.6,23.3,y)
    rim = .045+.115*smooth(0,.08,u)+.040*sin(u*3.1)-.07*smooth(.69,1,u)
    rim += .012*sin(y*5.77+side)*bell((u-.49)/.4)
    rim -= .035*bell((u-.48)/.051)+.035*bell((u-.92)/.052)
    ao = .97-.66*bell(u/.072)-.32*bell((u-.48)/.057)-.42*bell((u-.92)/.055)
    patch(vec(x,y,z+rim),144,ao,flip=side<0)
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

y = np.linspace(.09,23.17,326)
teeth(y*0,y,panel(y*0,y,1)+.055)
z = panel(0,23.18,1)+.232
oval(0,23.18,z,.19,.255,.097,.6)
oval(0,23.14,z+.09,.063,.245,.083,.73)
# Open pull with a solid centre bridge and rolled sides.
for x in (-.136,.136):
    oval(x,22.81,z+.174,.031,.574,.04,.46)
for y in (22.26,23.35,22.92):
    oval(0,y,z+.174,.155,.033,.04,.58)
oval(0,22.73,z+.174,.14,.195,.039,.46)
oval(0,.12,panel(0,.12,1)+.12,.097,.09,.035,.53)

def bake():
    # Cast against both the textile and the hardware. Smooth in pattern
    # space only, so the zip shadow never leaks onto the raised tape.
    p,n,uv,c,tri = zip(*(cloth+hardware))
    offsets = np.cumsum([0]+list(map(len,p)))
    indices = np.concatenate([f+offset for f,offset in zip(tri,offsets)])
    marker = np.rint(np.vstack(c)[:,1]*255)
    valid = np.isin(marker,[0,32,64,112]) & (np.arange(len(marker))<offsets[len(cloth)])
    valid &= np.vstack(c)[:,0]>.57
    with tempfile.TemporaryDirectory() as folder:
        scene = Path(folder)/"shadow.npz"
        result = Path(folder)/"shade.npy"
        np.savez(scene,points=np.vstack(p),normals=np.vstack(n),faces=indices,visible=valid)
        subprocess.run([args.blender,"--background","--factory-startup","--python-exit-code","1",
                        "--python",str(shop/"scripts/jacket-occlusion.py"),"--",
                        str(scene),str(result),str(args.samples)],check=True)
        shade = np.zeros(len(marker))
        shade[valid] = np.load(result)
    for i,(_,_,_,color,faces) in enumerate(cloth):
        a = shade[offsets[i]:offsets[i+1]]
        for _ in range(2):
            b = np.repeat(a[faces].mean(1),3)
            a = .42*a+.58*np.bincount(faces.ravel(),weights=b)/np.maximum(1,np.bincount(faces.ravel()))
        color[:,0] *= 1-.79*a


if args.samples:
    bake()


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


# Inch-space sewing map. Separate back and front maps prevent the outlines
# of the placket and welts from appearing through the back.
X,lo,hi,P = 19,-4,31,53
width,height = 2*X*P, (hi-lo)*P


def paint(front):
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
            h += 0.017 * stitch - 0.011 * np.exp(-((d / 0.054) ** 2))
            value += 0.34 * stitch - 0.169 * np.exp(-((d / 0.043) ** 2))
        rng = np.random.default_rng(len(points) + int(abs(x0 * 127)))
        pull = gaussian_filter1d(rng.normal(size=len(u)), 12) * 6
        h += tension * pull[k] * np.exp(-((e / 0.21) ** 2))
        relief[roi] += h * fade
        dye[roi] += value * fade

    for side in (-1,1):
        def seam(knots,rows,groove=.016):
            pts = path(knots,np.linspace(0,1,140))*[side,1]
            stroke(pts,tuple(q*side for q in rows),groove)
        if front:
            seam([[3.77,27.04],[5.88,26.21],[7.84,25.26],[9.03,24.14],[10.51,22.13]],
                 [-.093,-.238,-.389],.027)
            seam([[.335,.02],[.335,23.15]],[0],.008)
            seam([[.548,.02],[.548,23.15]],[0],.01)
        else:
            seam([[9.22,18.92],[9.64,17.20],[10.33,14.64],[11.24,11.73],[13.11,5.04],[15.54,-2.37]],
                 [.115,.26,.41],.024)
    for y0 in [hem,.104]:
        stroke([[-10.14,y0],[10.14,y0]],(.083,),.02 if y0==hem else .013)
    dy,dx = np.gradient(relief*P)
    return np.stack([dx*.5,-dy*.5,dye],axis=-1)


data = np.concatenate([paint(True),paint(False)],axis=1)
encoded = (128+np.rint(data*50)*5).clip(0,255).astype(np.uint8)
(args.dest/"detail").mkdir(exist_ok=True,parents=True)
Image.fromarray(encoded).save(args.dest/"detail/work-jacket.webp",lossless=True,method=5)
