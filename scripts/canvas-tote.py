"""TOT101 in inches. Build with numpy, scipy and gltf-transform.
python3 scripts/canvas-tote.py --dest /tmp/tote
node scripts/studio-visibility.mjs /tmp/tote/models standard-tote

Width, height and boxed depth come from the one-size chart. Handle drop,
pocket position and gusset fold are the pose of this sample only.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.interpolate import CubicSpline
from studio_mesh import arc, bell, cloth, cos, export_model, patch, pi, sin, smooth, unit, vec

slug = "standard-tote"
chart = json.loads((Path(__file__).parents[1]/"lib/garment-specs.generated.json").read_text())[slug]["sizeChart"]
measure = {p["name"]: p["bySize"]["ONE"] for p in chart["poms"] if not p["_assumed"]}
H = measure["BODY HEIGHT"]
W = measure["BODY WIDTH"]/2
D = measure["GUSSET DEPTH"]/2
web_centre, web_half = 4.30, .92
pocket = 12.32
base = 2.56
# Vertex panel codes used by CANVAS_BAG in material.ts
BODY, BAND, RIM, SLIP, STRAP, EDGE, FLOOR = 0, 16, 32, 48, 64, 80, 96


def band_height(x, side):
    return base + .035*sin(x*.81+side)+.93*(abs(x)/(W+D))**5


def rim(x, side):
    return H+.063*sin(.44*x+side*.9)+.041*cos(x*.85-.46*side)-.017*x


def point(x, y, side, lift=0.):
    # Let the gusset lie open above the boxed bottom. The two short
    # returns meet along the pressed side seam, including in the lining.
    ax = abs(x)
    s = smooth(W,W+D,ax)
    u = np.clip((ax-W)/D,0,1)
    k = u*pi/2
    foot = bell(y/2.55)
    edge = smooth(5.4,W+D,ax)
    w = 2.07+.26*smooth(1.,12.,y)-.36*foot
    w += (.033*sin(1.52*y+.41*x)+.026*cos(2.61*y-x*.3))*smooth(0,2,y)*(.6+.4*edge)
    w -= .093*bell((y-5.78-.4*x)/1.13)
    X = np.sign(x)*(np.minimum(W,ax)+w*sin(k))
    Y = y + (.05+.032*s+.034*cos(1.3*x)-.048*bell((ax-6)/1.6))*bell(y/.87)
    # A little slack at the handle attachments and diagonal folds
    # emanating from the corner darts.
    bias = x*.3+side*1.82
    d = D-(D-1.08)*smooth(0,H,y)
    valley = ax-5.26-.12*sin(.61*y+side)
    tension = (.102*bell((valley-.32)/.46)-.089*bell(valley/.27))*smooth(12,16,y)
    crease = y-2.3-(8.62-ax)*.86+.12*sin(x*1.45)
    fold = (.139*bell(crease/.57)-.105*bell((crease-.72)/.51))*bell((y-4.1)/2.64)
    flank = .071*sin(x*.9+side+.61*sin(y*.57))+.042*cos(1.3*x+.7*y)
    soft = .062*cos(.57*x+.48*y+side)+.032*sin(x*1.31+.45*y+side)
    ripple = .033*sin(2.53*x+.41*y+side)*bell(y/2.8)+.026*cos(3.71*x+.73*y)*bell((y-H)/1.9)
    z = d + (soft+edge*(fold+flank)+tension)*smooth(0,1.3,y)+ripple
    z += edge*(.038*sin(1.12*y-bias)+.027*cos(1.62*y+bias))*bell((y-8)/6)
    z -= .04*bell((ax-web_centre)/.97)*smooth(1.5,3.,y)
    # The rim is held up by the straps. Below each bar tack the slack
    # falls on the bias, especially in the span above the open pocket.
    pull = x - side*.22*(H-y)
    z += (.303*bell((pull+2.19)/.914) - .196*bell((pull+.91)/1.08)
          + .098*bell((pull-1.42)/.98))*bell((y-H+2.75)/2.29)
    z += (.145*bell((ax-5.74-.18*(H-y))/.61)
          - .097*bell((ax-6.44-.27*(H-y))/.47))*bell((y-H+1.54)/2.68)
    z += .158*bell((ax-6.47)/1.56)*sin(.75*y+.68*x+.6*side)*bell((y-8.2)/5.3)
    z += .024*bell((y-1.03-.18*x*side)/.81)*sin(1.5*x+.61*y)
    # Light diagonal buckling in the free panel between the webbing.
    pocket_fold = y-9.28+.168*x*side-.12*sin(.82*x)
    z += (.095*bell(pocket_fold/.47) - .045*bell((pocket_fold-.71)/.48))*bell((x+1.78*side)/2.1)
    side_fold = y - 8.28+.72*(x*side+6.03)
    z += (.152*bell(side_fold/.77)-.043*bell((side_fold-.66)/.45))*bell((x*side+6.73)/1.61)
    # The bottom panel is doubled. Only the lower outside corners
    # collapse against the base seam.
    z += .106*bell((y-1.06-.34*(ax-7.))*1.96)*bell((ax-7.31)/1.67)
    z -= .157*bell((ax-8.12)/1.18)*bell((y-1.18+.4*side*x/8.)/.7)
    # Ease into the sides and turn the base under.
    z *= cos(k)
    z -= (.23*bell((u-.66)/.21)*smooth(.5,3,y)*smooth(17,12,y))*sin(pi*u)
    z -= .074*bell((ax-8.35)/.15)*bell((y-1.12)/1.85)
    X += np.sign(x)*lift*sin(k)
    z += lift*cos(k)
    return vec(X,Y,side*z)


def body(side):
    x = np.linspace(-W-D,W+D,213)[None,:]
    level = band_height(x,side)
    lip = rim(x,side)
    # Both faces share their side boundary, including the rim and base.
    fade = smooth(W+D,W,abs(x))
    level = level*fade + band_height(x,0)*(1-fade)
    lip = lip*fade + rim(x,0)*(1-fade)
    def strip(y, extra, code, shade=1):
        p = point(x,y,side,extra)
        if code == BODY:
            tex = vec(x*side,H-y)
        else:
            tex = vec(x*side,level-y if code == BAND else lip-y)
        patch(p,code,shade,tex,print_side=side if code==BODY else 0,flip=side<0)
        return p

    y = np.linspace(0,1,39)[:,None]*level
    gap = level-y
    raise_band = .133-.017*bell((gap-.136)/.048)+.019*bell((gap-.055)/.04)-.14*bell(y/.098)
    foot = strip(y,raise_band,BAND)
    # Turn the upper edge of the reinforcing canvas back against the bag.
    roll = np.linspace(0,pi/2,6)[:,None]
    strip(level+.057*sin(roll),raise_band[-1]*cos(roll),BAND)
    inner = lip-1.12
    y = level+.057+np.linspace(0,1,117)[:,None]*(inner-level-.057)
    strip(y,0.,BODY)
    strip(inner-.028*sin(2*roll),.078*sin(roll),RIM)
    y = inner+np.linspace(0,1,17)[:,None]*(lip-inner)
    strip(y,.078-.014*bell((y-inner-.109)/.052),RIM)
    roll = np.linspace(0,pi,11)[:,None]
    strip(lip+.078*sin(roll),.078*cos(roll),RIM)
    strip(lip-np.linspace(0,1.17,10)[:,None],-.078,RIM,.79)
    return foot[0]


def slip(side):
    # Open slip pocket. The margins sit under the two sewn-down straps.
    x = np.linspace(-3.56,3.56,88)[None,:]
    top = pocket+.048*sin(.89*x+.57*side)-.027*cos(.55*x)
    low = band_height(x,side)
    y = low+np.linspace(0,1,90)[:,None]*(top-low)
    sag = smooth(3.54,1.85,abs(x))
    distance = top-y
    lift = .038+sag*(.036+.214*smooth(6.,12.32,y)+.032*sin(x*1.32+side*.7+y*.6))*smooth(0,1.7,y-low)
    lift += .019*bell((distance-.18)/.19)-.016*bell((distance-.345)/.048)
    p = point(x,y,side,lift)
    patch(p,SLIP,1.,vec(x*side,H-y),print_side=side,flip=side<0)
    roll = np.linspace(0,pi,9)[:,None]
    y = np.vstack([top+.031*sin(roll),top-.15,top-.38])
    extra = np.vstack([lift[-1:]-.031*(1-cos(roll)),lift[-1:]-.065,lift[-1:]-.072])
    patch(point(x,y,side,extra),EDGE,.88,vec(x,y),flip=side<0)


def webbing(p, side, u, along):
    # Real thickness, rounded selvedges and developed texture coordinates
    # carried through the doubled grip. The strip goes up the left side
    # and returns down the right.
    normal = unit(np.cross(np.gradient(p,axis=1),np.gradient(p,axis=0)))*(-side)
    edge = np.clip((abs(u)-.868)/.052,0,1)
    h = .036*np.sqrt(1-edge*edge)+.002
    f = p+normal*h[...,None]
    b = p-normal*h[...,None]
    tex = vec(u,along)
    patch(f,STRAP,1.,tex,flip=side>0)
    patch(b,STRAP,.96,tex,flip=side<0)
    for j in [0,-1]:
        patch(np.stack([f[:,j],b[:,j]]),EDGE,.83,
              np.stack([tex[:,j],tex[:,j]]),flip=(j==0)==(side<0))


def handles(side):
    u = np.linspace(-web_half,web_half,37)[None,:]
    def anchor(sign):
        x = sign*(web_centre+u)
        low = band_height(x,side)
        v = np.linspace(0,1,117)[:,None]
        y = low+v*(rim(x,side)-low)
        z = .083+.084*smooth(H-1.45,H-.95,y)
        z += .032*bell((abs(u)-.84)/.08)+.014*cos(u*4)*sin(1.59*y+side)
        return point(x,y,side,z)
    left, right = anchor(-1),anchor(1)
    # Pinch each handle over the grip. Rotate one half of the webbing
    # about the centre fold and round the crease at a fixed radius.
    t = np.linspace(-1,1,175)[:,None]
    a = abs(t)
    knots = [0,.14,.27,.43,.59,.77,1.]
    def path(values, odd=False):
        y = np.array(values)
        return CubicSpline(np.r_[-np.array(knots)[:0:-1],knots],
                           np.r_[(-1 if odd else 1)*y[:0:-1],y])(t)
    x = path([0,1.22,2.15,2.97,3.39,3.97,web_centre],True)
    x -= .078*np.sign(t)*bell((a-.293)/.231)*smooth(.06,.225,a)
    y = path([23.65,23.24,22.19,20.92,19.64,18.35,H])
    z = path([.22,.31,.52,.76,1.13,1.21,1.25])
    x += side*.072*sin(5.1*t+.8)
    y += .023*side+.042*sin(3.8*t+side)
    # The cloth from the far loop leans inwards before meeting the
    # folded grip. Give the two handles independent tension and depth.
    x -= (.755 if side<0 else .090)*bell((t-.855)/.336)*smooth(1.,.922,a)*smooth(.12,.39,a)
    x += (.119 if side<0 else .226)*bell((t+.735)/.286)*smooth(1.,.8,a)*smooth(.12,.39,a)
    z += .111*bell((a-.44)/.21)*smooth(.1,.24,a)
    tangent = unit(vec(np.gradient(x,axis=0),np.gradient(y,axis=0),0))
    out = vec(-tangent[...,1],tangent[...,0],0)
    fold = smooth(.637,.443,a+.017*sin(t*9+side))
    radius = .071
    angle = 2.97*fold
    theta = np.minimum(angle,np.maximum(0,-u/radius))
    tail = np.maximum(0.,-u-radius*angle)
    width = np.maximum(u,0.)-radius*sin(theta)-tail*cos(angle)
    depth = -radius*(1-cos(theta))-tail*sin(angle)
    tilt = .13*sin(6*t+side)*smooth(1,.66,a)+.38*fold
    tilt += (.962+.058*sin(t*7.+side))*bell((a-.333)/.267)*smooth(.07,.238,a)*smooth(.632,.423,a)
    across = width*cos(tilt)-depth*sin(tilt)
    lift = width*sin(tilt)+depth*cos(tilt)
    across += (.79-across)*.198*bell(a/.179)*smooth(.791,.48,u)
    arch = vec(x,y,side*(z+lift))+out*across[...,None]
    arch += ((left[-1]-arch[0])*smooth(-.72,-1,t)[...,None]
             +(right[-1]-arch[-1])*smooth(.72,1,t)[...,None])
    p = np.vstack([left[:-1],arch,right[-2::-1]])
    # Use the physical run on the verticals and continuous grain over the arch.
    along = arc(p,0)[:,u.size//2,None]
    webbing(p,side,u,along-along[len(along)//2])


def build():
    front, back = body(1),body(-1)
    v = np.linspace(0,1,31)[:,None,None]
    floor = front*(1-v)+back*v
    floor[:,:,1] -= .04*sin(pi*v[:,:,0])
    patch(floor,FLOOR,.83,vec(floor[:,:,0],floor[:,:,2]),flip=True)
    for side in [1,-1]:
        slip(side)
        handles(side)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dest",type=Path,required=True)
    build()
    export_model(parser.parse_args().dest,slug)
