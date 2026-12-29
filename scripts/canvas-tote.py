"""TOT101 in inches. Build with numpy, scipy and gltf-transform.
python3 scripts/canvas-tote.py --dest /tmp/tote
node scripts/studio-transfer.mjs /tmp/moa-visibility /tmp/tote/models 2048 standard-tote

Width, height and boxed depth come from the one-size chart. Handle drop,
pocket position and gusset fold are the pose of this sample only.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.interpolate import CubicSpline
from studio_mesh import furrow, bell, cloth, cos, export_model, patch, pi, sin, smooth, unit, vec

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
    w += (.03*sin(1.52*y+.41*x)+.022*cos(2.61*y-x*.3))*smooth(0,2,y)*(.6+.4*edge)
    # Relax the sides just above the reinforcement and pinch one corner.
    # Do this in the shared part of the outline so the gussets stay shut.
    w += .045*bell((y-3.3)/.61)-.092*bell((y-5.97-.18*x)/.509)
    w -= .061*bell((y-13.28)/.65)+.037*bell((y-14.7)/.36)
    w += .021*sin(6.32*y+1.4*side)*s*(1-s)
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
    # Pull from the two load points into the corners of the bottom.
    span = (1.-smooth(W+.75,W+D,ax))
    outside = span*smooth(4.81,5.43,ax)
    Xp = x*side
    fluting = furrow(Xp,y,(-5.57,15.48),(-6.47,12.14),.274,.066,.085)
    fluting += furrow(Xp,y,(5.33,15.61),(6.73,13.64),-.193,.084,-.17)
    fluting += furrow(Xp,y,(7.84,15.78),(8.47,13.1),-.246,.102,.051)
    fluting += furrow(Xp,y,(8.866,5.84),(7.24,3.97),.197,.087,.089)
    fluting += furrow(Xp,y,(-9.05,11.24),(-6.36,8.46),-.237,.14,-.151)
    fluting += furrow(Xp,y,(-7.43,10.17),(-5.69,9.25),.119,.041,-.081)
    z += outside*fluting
    # The doubled base sits flat in the centre. The outer fold and
    # seam of each corner carry the compression of the body above.
    foot_crease = furrow(ax,y,(8.89,.46),(6.36,2.44),-.202,.078,-.093)
    foot_crease += furrow(ax,y,(8.88,.197),(5.55,.88),.273,.057,.116)
    foot_crease += furrow(Xp,y,(-6.93,.12),(-8.92,1.84),.251,.043,-.178)
    foot_crease += .039*cos(2.21*x+.196*y+side)*bell((y-.41)/.391)
    z += span*foot_crease*smooth(0,.45,y)
    # Tension at the handle base and in the upper pocket binding.
    z += .069*sin(2.*x+.13*y+.26*side)*bell((y-14.3)/1.62)
    z += .029*sin(2.47*x-.21*y-.86*side)*bell((y-8.5)/3.2)
    z += .022*sin(7.21*x+.49*y)*bell((y-H+1.31)/.353)
    # Soften the outside corners and return the ends along the side seam.
    z -= .086*bell((ax-5.68+.265*(y-8.14))/.57)*bell((y-8.72)/2.48)
    z += .093*bell((ax-6.12+.265*(y-8.14))/.592)*bell((y-8.72)/2.41)
    z *= cos(k)
    z -= (.23*bell((u-.66)/.21)*smooth(.5,3,y)*smooth(17,12,y))*sin(pi*u)
    dart = ax - (8.227+.088*y)
    z -= .086*bell(dart/.081)*bell((y-1.12)/1.85)*cos(k)
    selvedge = W+D-ax
    X += np.sign(x)*(-.041*bell(selvedge/.068)+.045*bell((selvedge-.141)/.112))
    X += np.sign(x)*lift*sin(k)
    z += lift*cos(k)
    return vec(X,Y,side*z)


def body(side):
    # Tighten sampling at the boxed corner and pressed side seam.
    x = np.r_[np.linspace(0,8.84,119,endpoint=False),np.linspace(8.84,W+D,37)]
    x = np.r_[-x[:0:-1],x][None,:]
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

    y = np.linspace(0,1,47)[:,None]*level
    gap = level-y
    raise_band = .133-.017*bell((gap-.136)/.048)+.019*bell((gap-.055)/.04)-.14*bell(y/.098)
    foot = strip(y,raise_band,BAND)
    # Turn the upper edge of the reinforcing canvas back against the bag.
    roll = np.linspace(0,pi/2,6)[:,None]
    strip(level+.057*sin(roll),raise_band[-1]*cos(roll),BAND)
    inner = lip-1.12
    y = level+.057+np.linspace(0,1,144)[:,None]*(inner-level-.057)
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
    x = np.linspace(-3.56,3.56,105)[None,:]
    top = pocket+.048*sin(.89*x+.57*side)-.027*cos(.55*x)
    low = band_height(x,side)
    y = low+np.linspace(0,1,90)[:,None]*(top-low)
    sag = smooth(3.54,1.85,abs(x))
    distance = top-y
    lift = .035+sag*(.036+.214*smooth(6.,12.32,y)+.032*sin(x*1.32+side*.7+y*.6))*smooth(0,1.7,y-low)
    lift += .019*bell((distance-.18)/.19)-.016*bell((distance-.345)/.048)
    lift += sag*.081*bell((x+side*1.54)/1.68)*bell((y-7.57)/2.79)
    lift += sag*.03*bell((distance-.06)/.075)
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
    edge = np.clip((abs(u)-.87)/(web_half-.87),0,1)
    h = .038*np.sqrt(1-edge*edge)
    h[:,[0,-1]] = 0.
    f = p+normal*h[...,None]
    b = p-normal*h[...,None]
    tex = vec(u,along)
    patch(f,STRAP,1.,tex,flip=side>0)
    patch(b,STRAP,.96,tex,flip=side<0)
    # Weld the two turned edges and align the surface tangents where
    # the visible face rolls round onto the inside face of the webbing.
    a = cloth[-2][1].reshape(p.shape)
    b = cloth[-1][1].reshape(p.shape)
    for j in [0,-1]:
        a[:,j] = b[:,j] = unit(a[:,j]+b[:,j])


def relax_grip(arch, u):
    """Press the two turned webbing edges into the grip at the same length.

    Alternate in-plane rotations with a global sparse solve, using arc
    lengths in inches. Pin the ends to the band and constrain the folded
    section so the two halves keep their original rolling radius.
    """
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.linalg import splu
    from scipy.ndimage import gaussian_filter1d
    h,w = arch.shape[:2]
    n = int(h*w)
    ids = np.arange(n).reshape(h,w)
    base = arch.reshape(n,3)
    t = np.linspace(-1.,1.,h)[:,None]
    # Distribute a little more of the length over the two rolled parts
    # of the free loops. The assembled part stays in register at the rim.
    run = np.linalg.norm(np.diff(arch,axis=0),axis=2)
    dy = gaussian_filter1d(np.mean(run,axis=1),1.87)[:,None]
    dx = np.diff(u)
    # Centred frame for each cell. Penalise strain in both directions.
    points = np.stack([ids[:-1,:-1],ids[:-1,1:],ids[1:,:-1],ids[1:,1:]],axis=2).reshape(-1,4)
    area = (dy*dx)**.5
    def average(stencil, length):
        a = np.reshape(np.broadcast_to(.5*area/length,area.shape),(-1,1))
        mat = a*np.array(stencil)[None,:]
        rows = np.repeat(np.arange(len(points)),4)
        return coo_matrix((mat.ravel(),(rows,points.ravel())),shape=(len(points),n)).tocsc()
    du = average([-1,1,-1,1],dx)
    ds = average([-1,-1,1,1],dy)
    def bends(start,mid,end):
        cols = np.stack([start,mid,end],axis=2).reshape(-1,3)
        indices = np.repeat(np.arange(len(cols)),3)
        terms = np.tile([1.,-2.,1.],len(cols))
        return coo_matrix((terms,(indices,cols.ravel())),shape=(len(cols),n)).tocsc()
    by = bends(ids[:-2],ids[1:-1],ids[2:])
    bx = bends(ids[:,:-2],ids[:,1:-1],ids[:,2:])
    # The grip is stitched closed. Maintain curvature in the doubled
    # part of the tape. Permit shear only in the short unstitched length.
    hold = 26.*smooth(.872,.97,abs(t)) + .00024
    hold = hold + 0.012*smooth(.429,.23,abs(t))+0.037*bell(u/.071)*(1.-smooth(.31,.47,abs(t)))
    hold[[0,-1]] = 1e6
    anchor = diags(hold.ravel())+1.47*(by.T@by)+1.54*(bx.T@bx)
    lhs = splu((du.T@du+ds.T@ds+anchor).tocsc())
    fixed = anchor @ base
    p = base.copy()
    # Polar decomposition of a 3 by 2 matrix. The target is its
    # closest orthogonal pair, carrying the area of the reference cell.
    scale = area.reshape(-1,1)
    for _ in range(112):
        a,b = du @ p, ds @ p
        xx = (a*a).sum(axis=1,keepdims=True)
        yy = (b*b).sum(axis=1,keepdims=True)
        xy = (a*b).sum(axis=1,keepdims=True)
        det = np.sqrt(np.maximum(xx*yy-xy*xy,1.e-18))
        norm = scale/(det*np.sqrt(xx+yy+2*det))
        ra = ((yy+det)*a-xy*b)*norm
        rb = ((xx+det)*b-xy*a)*norm
        p = lhs.solve(fixed+du.T@ra+ds.T@rb)
    p = p.reshape(h,w,3)
    p[[0,-1]] = arch[[0,-1]]
    return p


def develop_grip(p,u):
    """Unroll the relaxed handle. Fit the warp to the spatial length
    along each edge. Match the weft to the projected cross section at
    the twist so the rows stay on grain where the tape doubles over."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    h,w = p.shape[:2]
    idx = np.arange(h*w).reshape(h,w)
    chords = np.diff(p,axis=0)
    runs = np.linalg.norm(chords,axis=2)
    dy = np.mean(runs,axis=1,keepdims=True)
    dx = np.diff(u)
    q = unit(np.gradient(p,axis=0))
    shear = np.sum(np.diff(p,axis=1)*(q[:,1:]+q[:,:-1])*.5,axis=2)
    def edges(a,b,weights):
        row = np.arange(a.size)
        return coo_matrix((np.r_[-weights.ravel(),weights.ravel()],
            (np.r_[row,row], np.r_[a.ravel(),b.ravel()])), shape=(a.size,h*w)).tocsc()
    left = np.pad(dx,((0,0),(1,0)),mode='constant')
    across = np.pad(dy,((1,0),(0,0)),mode='constant')
    wy = np.sqrt((left+np.roll(left,-1,axis=1))*.5/dy)
    wx = .31*np.sqrt((across+np.roll(across,-1,axis=0))*.5/dx)
    Dv = edges(idx[:-1],idx[1:],wy)
    Du = edges(idx[:,:-1],idx[:,1:],wx)
    ref = np.r_[0,np.cumsum(dy)][:,None]+np.zeros((1,w))
    # Solve for the small correction with both selvedges free to
    # gather slightly. Pin one corner to remove the constant solution.
    lhs = Dv.T@Dv + Du.T@Du
    rhs = Dv.T@((runs-dy)*wy).ravel() + Du.T@(shear*wx).ravel()
    delta = np.r_[0.,spsolve(lhs[1:,1:],rhs[1:])].reshape(h,w)
    return ref+delta


def handles(side):
    u = np.r_[np.linspace(-web_half,-.28,13,endpoint=False),
              np.linspace(-.28,.04,16,endpoint=False),np.linspace(.04,web_half,19)]
    u = np.sort(np.r_[u, -.915, -.894, .894, .915])[None,:]
    def anchor(sign):
        x = sign*(web_centre+u)
        low = band_height(x,side)
        v = np.linspace(0,1,117)[:,None]
        y = low+v*(rim(x,side)-low)
        z = .093+.083*smooth(H-1.64,H-1.2,y)
        z += .026*bell((y-12.19)/.42)*smooth(.33,.88,-u)
        z += .032*bell((abs(u)-.84)/.08)+.014*cos(u*4)*sin(1.59*y+side)
        return point(x,y,side,z)
    left, right = anchor(-1),anchor(1)
    # Pinch each handle over the grip. Rotate one half of the webbing
    # about the centre fold and round the crease at a fixed radius.
    t = np.linspace(-1,1,215)[:,None]
    a = abs(t)
    knots = [0,.14,.27,.43,.59,.77,1.]
    def path(values, odd=False):
        y = np.array(values)
        return CubicSpline(np.r_[-np.array(knots)[:0:-1],knots],
                           np.r_[(-1 if odd else 1)*y[:0:-1],y])(t)
    x = path([0,1.22,2.15,2.97,3.39,3.97,web_centre],True)
    x -= .078*np.sign(t)*bell((a-.293)/.231)*smooth(.06,.225,a)
    y = path([23.65,23.24,22.19,20.92,19.64,18.35,H])
    z = path([.26,.344,.52,.76,1.13,1.21,1.25])
    x += side*.072*sin(5.1*t+.8)
    y += .023*side+.042*sin(3.8*t+side)
    # The cloth from the far loop leans inwards before meeting the
    # folded grip. Give the two handles independent tension and depth.
    x -= (0.94 if side<0 else -0.21)*bell((t-.798)/.396)*smooth(1.116,0.72,a)*smooth(.12,.39,a)
    x += (.119 if side<0 else .226)*bell((t+.735)/.286)*smooth(1.,.8,a)*smooth(.12,.39,a)
    z += .111*bell((a-.44)/.21)*smooth(.1,.24,a)
    # Let the tape shear towards the bar tack as its free section
    # angles in. A full perpendicular offset folds the far handle
    # through itself just above the binding on the right.
    shear = 1.-smooth(.65,.861,a)
    tangent = unit(vec(shear*np.gradient(x,axis=0),np.gradient(y,axis=0),0))
    out = vec(-tangent[...,1],tangent[...,0],0)
    fold = smooth(0.784,.417,a+.014*sin(t*9+side))
    radius = .074
    angle = 2.97*fold
    theta = np.minimum(angle,np.maximum(0,-u/radius))
    tail = np.maximum(0.,-u-radius*angle)
    width = np.maximum(u,0.)-radius*sin(theta)-tail*cos(angle)
    depth = -radius*(1-cos(theta))-tail*sin(angle)
    tilt = .104*sin(6*t+side)*smooth(1,.66,a)+.38*fold
    tilt += (0.728+.058*sin(t*7.+side))*bell((a-.333)/.267)*smooth(.07,.238,a)*smooth(.632,.423,a)
    across = width*cos(tilt)-depth*sin(tilt)
    lift = width*sin(tilt)+depth*cos(tilt)
    across += (.79-across)*0.151*bell(a/.179)*smooth(.791,.48,u)
    arch = vec(x,y,side*(z+lift))+out*across[...,None]
    arch += ((left[-1]-arch[0])*smooth(-.72,-1,t)[...,None]
             +(right[-1]-arch[-1])*smooth(.72,1,t)[...,None])
    arch = relax_grip(arch,u)
    p = np.vstack([left[:-1],arch,right[-2::-1]])
    # Retain the physical run on the verticals, including the slight
    # skew of the tape at the pinch. Centre UVs in the 64-inch atlas.
    along = develop_grip(p,u)
    webbing(p,side,u,along-along[len(along)//2,np.argmin(abs(u))])


def base_panel(front,back):
    # Join each narrow gusset around its own corner rather than
    # collapsing a full row of vertices at the centre of a dart.
    # The four boundary curves are the edges of the existing panels.
    span=15
    v=np.linspace(0,1,2*span+1)[:,None,None]
    mid=slice(span,-span)
    panel=front[mid]*(1.-v)+back[mid]*v
    distance=np.arange(panel.shape[1])
    for end,sign in [(0,1),(-1,-1)]:
        ids=end+sign*np.arange(span+1)
        side=np.concatenate((front[ids[::-1]],back[ids[1:]]))
        pressure=bell(((distance if end==0 else distance[::-1])/24.8)**1.13)
        panel+=(side-panel[:,end])[:,None]*pressure[None,:,None]
    # A little slack toward the underside settles onto the table.
    # Support the weight on a broad flat area inside the turned edge.
    x,y,z=np.moveaxis(panel,-1,0)
    free=smooth(0.,.35,np.minimum(v[:,:,0],1.-v[:,:,0]))
    foot=free*smooth(8.92,7.16,abs(x))
    on_table=-.021+.004*bell((x+.55*z-3.17)/1.6)+.003*bell((x-.54*z+5.)/1.6)
    y+=foot*(on_table-y)
    return panel


def build():
    front, back = body(1),body(-1)
    floor = base_panel(front,back)
    patch(floor,FLOOR,.83,vec(floor[:,:,0],floor[:,:,2]),flip=True)
    for side in [1,-1]:
        slip(side)
        handles(side)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dest",type=Path,required=True)
    build()
    export_model(parser.parse_args().dest,slug)
