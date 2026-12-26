"""Five-piece cotton snapback, in inches.
python3 scripts/studio-cap.py /tmp/cap
RAYS=160 node scripts/studio-visibility.mjs /tmp/cap/models five-panel-snapback

The front gore is cut as a single piece. The two side and two back
gores stop at the bound opening. Distances in UV describe the nearest
panel seam or visor edge and the direction along it, in inches.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from studio_mesh import arc, bell, cloth, cos, export_model, grid, patch, pi, sin, smooth, unit, vec


def curve(t, values):
    return PchipInterpolator(*zip(*values))(t)


def tube(path, radius, kind=44, axis=(0, 1, 0), shade=1, sides=12):
    tang = unit(np.gradient(path, axis=0))
    n = unit(np.cross(tang, axis))
    b = np.cross(tang, n)
    a = np.linspace(0, 2*pi, sides+1)
    p = path[:, None] + radius*(n[:,None]*cos(a)[:,None]+b[:,None]*sin(a)[:,None])
    patch(p, kind, shade, vec(arc(p,1),arc(p,0)), wrap=True)


def block(x, y, z, bill=False):
    # Fit the forehead, the line at the ear and the seat of the crown
    # together. A shorter bill rolls into a deeper, rounded back.
    front = smooth(.5,3.05,z)
    rear = smooth(-.1,-3.12,z)
    upper = smooth(.24,3.65,y)
    side = bell(z/2.4)*smooth(1,3.21,abs(x))
    edge = smooth(3.065,6.58,z) if bill else 0
    xx = x*(1.008+.005*front*bell((y-1.033)/.8)-.014*bell((y-2.09)/1.18))
    zz = .927*z-.012*rear*bell((y-2.2)/.95)+.11*front*upper
    yy = 1.019*y-(.215*rear+.18*side+.11*front)*(1-upper)
    yy += .237*rear*bell((y-2.95)/1.2)-.152*side*bell((y-2.8)/1.37)
    if bill:
        xx -= .008*x*smooth(1.9,4.8,z)
        zz -= .19*edge
        yy += edge*(-.098+.131*(x/3.41)**2+.051*bell(x/1.65)+.051*bell((abs(x)-2.96)/.6))
    else:
        zz += .033*front*bell((y-1.1)/.64)
        yy -= .125*front**2*bell((y-3.43)/.39)
        yy -= .044*rear*bell((y-3.45)/.51)
        zz -= .084*rear*bell((y-2.96)/.79)
        yy -= .074*bell((z-2.13)/.92)*bell((y-3.61)/.37)
        zz += .052*front*bell((y-2.68)/.81)
    # Rest the cotton band on the same plane as the leading edge.
    return vec(xx, yy+.041*zz, zz-.041*(yy-1.75))


def crown():
    # t follows the shell from the sweatband to the covered button.
    # A broad flat forehead rolls over a tighter corner than the back.
    # Explicitly sample the inflections of all five darts.
    u, t = grid(121,409)
    a = 2*pi*(u-.5)
    front = np.maximum(0,cos(a))
    back = np.maximum(0,-cos(a))
    side = abs(sin(a))
    w = curve(t, [(0,3.68),(.11,3.63),(.32,3.51),(.5,3.28),
                  (.61,3.095),(.71,2.81),(.80,2.34),(.88,1.60),(1,.04)])
    df = curve(t, [(0,3.97),(.22,3.785),(.53,3.48),(.655,3.29),
                   (.716,3.095),(.78,2.65),(.92,1.22),(1,.04)])
    db = curve(t, [(0,3.83),(.24,3.76),(.46,3.57),(.59,3.33),
                   (.71,2.68),(.83,1.83),(1,.04)])
    waist = .56*front**3-.173*side**3-.023*back
    top = curve(t, [(0,0),(.15,.77),(.32,1.78),(.51,2.77),(.63,3.36),
                    (.71,3.66),(.83,3.86),(.96,3.94),(1,3.94)])
    y = top + waist*(1-t)**1.35 + front**2*.19*sin(t*pi)
    # Elliptical cut-out, rolled over a cotton binding.
    opening = np.maximum(0,1-((pi-abs(a))/.42)**2)**.51
    y += 1.59*opening*(1-smooth(0,.672,t))
    # Widen the front. A seam that runs across the face narrows it by
    # nearly a third. Let the side panels turn at the actual temple.
    end = 1.033+.024*sin(t*pi)+.035*t
    dart = np.minimum(abs(abs(a)-end),np.minimum(abs(abs(a)-2.108-.035*sin(t*4)),pi-abs(a)))
    d = dart*w
    tension = (1-smooth(.90,1,t))
    hollow = -.007*bell(d/.054) + .006*bell((d-.09)/.084)
    # Local buckling around the seam allowance, front dent and snap.
    # The top is deliberately slightly off-centre, as on a soft crown.
    dent = -.164*bell((a-.70+.19*(y-2.15))/.095)*bell((y-2.25)/.78)
    dent += .048*bell((a-.56+.13*(y-2.15))/.16)*bell((y-2.2)/.8)
    dent -= .107*bell((y-2.02+.52*(a+.97))/.37)*bell((a+.82)/.32)
    dent -= .039*bell((y-.85-.49*a-.17*a*a)/.145)*bell((a+.56)/.46)
    dent -= .052*bell((y-.42-.19*a)/.17)*bell((a-.66)/.4)
    dent += .056*bell((y-1.3+.19*a)/.3)*bell((a+.95)/.32)
    dent += (.024*sin(7.0*a+2.7*y)+.017*cos(y*6.1-3*a))*side**4
    dent += .046*bell((y-.6-.14*sin(6*a))/.24)*back
    dent -= .017*bell((y-1.05+.19*cos(5*a))/.2)*back
    dent += .013*cos(19*a+.84*y)*bell((y-2.23)/1.59)*side**2
    dent += .017*sin(5.9*y+2.2*a+.6*sin(5*a))*cos(3.5*a+.41*y)
    dent += (.028*cos(6*a-.6)-.028*sin(4.8*a-.3))*bell((t-.719)/.13)
    dent -= .057*bell((y-.97-.70*a)/.14)*bell((a+.41)/.47)
    dent += .046*bell((y-1-.72*a)/.27)*bell((a+.45)/.52)
    dent -= .056*bell((y-1.43+.34*a)/.19)*bell((a-.84)/.47)
    dent *= 1-.44*side**12
    dent -= .065*bell((y-1.77+.72*(a-1.51))/.32)*bell((a-1.53)/.34)
    dent += .027*bell((y-2.06+.72*(a-1.51))/.34)*bell((a-1.53)/.29)
    dent -= .29*bell((y-.67-2.29*(a-2.35))/.298)*bell((a-2.61)/.34)
    dent -= .107*bell((y-1.06-1.39*(a-2.06))/.239)*bell((a-1.94)/.32)
    dent -= .137*bell((y-.64+.51*(a-1.66))/.21)*bell((a-1.74)/.38)
    dent += .058*bell((y-1.91-1.77*(a-1.93))/.191)*bell((a-2.24)/.24)
    dent -= .062*bell((y-1.96-1.22*(a-1.67))/.24)*bell((a-1.38)/.33)
    dent += .096*bell((y-.44-1.37*(a-2.25))/.29)*bell((a-2.51)/.39)
    dent -= .126*bell((y-1.09+1.60*(a-1.5))/.28)*bell((a-1.29)/.32)
    dent -= .153*bell((y-2.51-2.1*(a-1.68))/.36)*bell((a-1.83)/.24)
    dent += .058*bell((y-1.41-2.15*(a-2.16))/.34)*bell((a-2.37)/.29)
    r = (dent*(1.-.43*side**18)+hollow-.027*bell((y-waist-.058)/.034))*tension
    r += .012*bell((t-.015)/.011)
    # Flatten the face over the visor before rounding towards the side.
    broad = 1+.195*front**2*(1-smooth(.65,.95,t))
    x = sin(a)*(w+r)*broad+.04*sin(3*t)*t
    z = cos(a)*(np.where(cos(a)>0,df,db)+r)*(1+.22*side**2*front)-.17*t**2
    y += (.044*sin(3*a+.64)+.023*cos(8*a-.15))*tension
    y += (.047*cos(a*5.1+.4)+.032*sin(12*a+.74+t*5.9)+hollow)*smooth(.54,.79,t)*tension
    y -= .062*bell((a-.53)/.23)*bell((t-.798)/.107)
    y += .233*(1.-smooth(0,.67,t))*(1-.86*back**3)-.027*side**2*bell(t/.15)
    y -= .337*top/3.94
    y -= (.318*back+.038*side**2-.106*front**3)*sin(pi*t)**.76*smooth(.27,.72,t)
    y -= .12*bell((t-.84)/.128)*back**2
    y += .12*smooth(.64,.98,t)+.045*bell((t-.83)/.066)*sin(a*6+.5)
    # Leave a little ease either side of the bound strap opening.
    z -= .175*bell((pi-abs(a)-.433)/.21)*bell(t/.31)
    z -= .068*front**2*smooth(.67,.85,t)
    z += .077*front**2*bell((t-.385)/.19)*bell((a+.45)/.58)
    x -= .072*bell((t-.78)/.12)*bell((a+1.12)/.38)
    p = block(x,y,z)
    p[:,-1] = p[:,0]
    ds = arc(p,0)
    center_cut = (abs(a) > 2.71) & (t < .1)
    patch(p,0,(1-.082*bell(d/.055))*(.97-.2*center_cut),vec(d,ds),wrap=True,print_side=1)
    # Inset sweatband, upper edge, turned rim, and enclosed crown underside.
    normal = cloth[-1][1].reshape(p.shape).copy()
    inner = p-normal*.047
    patch(inner, 88, .33,vec(d,ds),wrap=True,flip=True)
    roll = p[:1]-.023*normal[:1]
    s = np.linspace(0,pi,9)[:,None,None]
    lip = roll+.023*cos(s)*normal[:1]-vec(0,.024,0)*sin(s)
    patch(lip, 44,.77,flip=True,wrap=True)
    band = inner[:22]-.036*normal[:22]
    patch(band, 88,.39,vec(arc(band,1),arc(band,0)),flip=True,wrap=True)
    tube(band[-1],.026,88,shade=.48)
    bounds = abs(a[0])>pi-.449
    bnd = np.concatenate([roll[0,bounds & (a[0]>0)][:-1],roll[0,bounds & (a[0]<0)]])
    tube(bnd,.045,44,axis=(0,0,1),shade=.85)
    # Soft, covered button with a shallow stitched shoulder.
    u, v = grid(17,57)
    r = curve(v,[(0,.18),(.2,.264),(.44,.268),(.65,.226),(.85,.142),(1,0)])
    h = 3.681+.237*v
    patch(block(.01+r*sin(2*pi*u),h-.095*r*sin(2*pi*u),-.13+r*cos(2*pi*u)),35,.93,wrap=True)
    # Thread-bound vents sit behind the two front side seams.
    for az in [-2.592,2.592]:
        i,j = 56, np.argmin(abs(a[0]-az))
        pos, up = p[i,j], normal[i,j]
        right = unit(np.cross([0,1,0],up))
        along = np.cross(up,right)
        u,v = grid(13,41)
        radius = .128*(1-v)
        lift = .011+.032*bell((v-.38)/.205)-.007*bell(v/.1)
        lift += .003*sin(2*pi*18*u)
        eye = pos + lift[...,None]*up+(radius*cos(u*2*pi))[...,None]*right+(radius*sin(u*2*pi))[...,None]*along
        patch(eye,44,.12+.88*smooth(.53,.42,v),wrap=True)


def peak():
    # Rigid insert. The edge is a continuous curve through the tip
    # and the two rounded outside corners. Parallel rows are cut from
    # the distance to its perimeter rather than an ellipse.
    u,v = grid(81,221)
    a = 2*u-1
    root = CubicSpline([0,.2,.4,.6,.8,1],[[0,3.72],[.86,3.66],[1.64,3.58],[2.30,3.27],[2.85,2.84],[3.22,2.19]])(abs(a))
    edge = CubicSpline([0,.19,.4,.6,.72,.80,.86,.915,.965,1],
                       [[0,6.94],[1.03,6.87],[2.0,6.68],[2.64,6.46],[3.06,6.19],
                        [3.29,5.83],[3.55,5.23],[3.61,4.29],[3.41,3.16],[3.22,2.19]])(abs(a))
    x,z = np.moveaxis((1-v[...,None])*root+v[...,None]*edge,-1,0)
    x *= np.sign(a)
    y = .685-.039*x*x-.239*(z-3.86+.091*x*x)+.061*bell(x/1.52)
    y += .0003*x+.009*sin(z*2.4+x)
    p=block(x,y,z,bill=True)
    # Project a foot per vertex to the shaped edge for the lockstitch.
    from scipy.spatial import cKDTree
    dist, idx = cKDTree(p[-1]).query(p.reshape(-1,3))
    along = arc(p,1)[-1,idx].reshape(v.shape)
    dist = dist.reshape(v.shape)
    patch(p,24,.94-.36*bell(v/.14),vec(dist,along),flip=True)
    n = cloth[-1][1].reshape(p.shape)
    n[:,0]=n[:,1]; n[:,-1]=n[:,-2]
    lower = p - n*.158
    patch(lower,28,.59,vec(dist,along))
    a = np.linspace(0,pi,15)[:,None,None]
    out = unit(np.cross(np.gradient(p[-1],axis=0),n[-1]))
    cover = p[-1:] + .079*(cos(a)-1)*n[-1:] + .068*sin(a)*out
    patch(cover,44,.85,vec(arc(cover,1),arc(cover,0)),flip=True)
    pipe = p[-1]-.022*n[-1]+.022*out
    tube(pipe,.012,44,shade=.96)
    # Hide the hard insert behind a turned binding at the sweatband.
    patch(np.stack([p[0],lower[0]]),88,.5)
    tube(p[0]+vec(0,.025,.045),.062,44,shade=.72)


def snap():
    # Slightly bowed matte moulded straps. Each punched receiver is
    # formed with a bevel and a recessed centre. No metal buckle.
    def surface(x,y,depth):
        return block(x,y,-3.77+.135*x*x-.038*y-depth)
    for layer,(lo,hi) in enumerate([(-1.75,.97),(-1.11,1.74)]):
        u,v=grid(23,101)
        x=lo+(hi-lo)*u
        y=.045+.585*v+.021*cos(2*x)
        x += (1-2*u)*.093*abs(2*v-1)**5*(bell(u/.065)+bell((1-u)/.065))
        near = surface(x,y,.076*layer)
        far = near+vec(0,0,.092)
        patch(near,62,.87,vec(x,y),flip=True)
        patch(far,62,.61,vec(x,y))
        for arr in [near[0],near[-1],near[:,0],near[:,-1]]:
            patch(np.stack([arr,arr+vec(0,0,.092)]),62,.66)
    for k in range(7):
        u,v=grid(12,33)
        radius=.124*(1-v)
        x=(k-3)*.345+radius*cos(2*pi*u)
        y=.314+radius*sin(2*pi*u)
        depth=.078+.02*bell((v-.25)/.165)+.012*smooth(.35,.54,v)
        patch(surface(x,y,depth),62,1-.81*smooth(.32,.59,v),flip=True,wrap=True)


if __name__ == '__main__':
    crown()
    peak()
    snap()
    export_model(Path(sys.argv[1]), 'five-panel-snapback')
