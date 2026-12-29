"""Shared HDY101 and QZP101 fleece block and crossover hood. Run python3 scripts/hoodie.py /tmp/studio.
All dimensions in inches. This is a presentation of the M pattern in
the studio pose. No specification is derived from the shaded model.
"""
import json
import sys
from pathlib import Path
import numpy as np
from scipy.interpolate import PchipInterpolator, CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import brentq
from studio_mesh import (arc, bell, cloth, cos, export_model, furrow, patch,
                         pi, sin, smooth, unit, vec)

from studio_trim import rib_pair

slug = 'heavyweight-hoodie'
chart = json.loads((Path(__file__).parents[1]/'lib/garment-specs.generated.json').read_text())[slug]['sizeChart']
m = {r['name']:r['bySize']['M'] for r in chart['poms'] if not r.get('_assumed')}
length = m['FRONT BODY LENGTH']
shoulder = m['SHOULDER WIDTH']/2
neck = m['NECK WIDTH']/2
cap = length-m['SHOULDER SLOPE']
pit = cap-m['ARMHOLE DROP']
hem = m['HEM RIB HEIGHT']
wrist = m['CUFF HEIGHT']


def ease(n, amount=0.):
    r = np.linspace(0,1,n)
    return r-amount*sin(r*2*pi)/(2*pi)


def profile(x, knots):
    return PchipInterpolator(*zip(*knots))(x)


def blend(a,b,t):
    return a+(b-a)*t


def sew(a,b):
    a[:] = b[:] = unit(a+b)


def hanging(p):
    # Ease the side seam around the back of the sleeve. The two cut
    # edges share the same turn through the underarm.
    x,y,z = np.moveaxis(p,-1,0)
    side = smooth(8.11,9.,abs(x))*smooth(12.7,10.07,abs(x))
    side *= smooth(pit+1.05,pit-1.1,y)*smooth(.8,3.42,y)
    bias = z-body_drift(x,y)
    q=p.copy()
    q[...,0]+=np.sign(x)*side*(.337*np.tanh(bias/.73)-.104*bell(bias/.363))
    return q


def surface(p,kind=0,ao=1.,uv=None,flip=False,print_side=0):
    if uv is None:
        uv = vec(arc(p,1),arc(p,0))
    patch(hanging(p),kind,ao,uv,print_side=print_side,flip=flip)
    return cloth[-1][1].reshape(p.shape)


def distance(p):
    return np.linalg.norm(np.diff(p,axis=0),axis=1).sum()


def fall(x,y,f):
    # The centre is supported on a broad form. Let the weight hang
    # straight through the chest. Local take-up lives at the two seams.
    r=f*x
    h=y+(1.-f)*.13*cos(.34*y+.61*x)
    z = .036*sin(.65*r+.081*h+f)+.021*cos(.88*r-.166*h+1.13*f)
    z += .011*sin(1.17*x-.3*y+f)*sin(.61*y+f)
    z += furrow(r,h,(-8.61,22.9),(-6.96,7.21),-.92,.139,.29,.21)
    z += furrow(r,h,(8.81,22.83),(7.46,7.44),.79,.116,-.238,.21)
    z += furrow(r,h,(-7.89,22.97),(-8.29,15.4),.66,.076,-.22)
    z += furrow(r,h,(7.11,20.74),(6.59,13.61),.79,.064,.21)
    z += furrow(r,h,(-9.13,7.87),(-6.24,12.21),-.92,.071,.42)
    z += furrow(r,h,(7.27,11.03),(9.18,7.42),.71,.071,-.37)
    # A little compression where rib joins fleece, easing out above it.
    t=y-hem
    q=r+.14*f*sin(r*1.4)+.09*sin(r*2.1+h*.26)
    pinch=.031*sin(4.76*q-.9*t)+.017*sin(7.42*r+.72*t-.4)
    pinch+=.019*cos(2.61*q-.57*t)+.009*sin(10.1*r-.21*t+f)
    z += pinch*(.54+.187*sin(.811*x+.529*h)+.19*cos(2.433*x))*bell((t-.392)/.538)*smooth(.0,.18,t)
    z += furrow(r,h,(-7.3,2.26),(-5.81,3.48),.388,.065,.14)
    z += furrow(r,h,(5.53,2.31),(4.56,4.19),-.372,.049,-.12)
    z += .029*bell((t-.18)/.136)-.042*bell((t-.076)/.054)
    return z


def top(x,f):
    q = (abs(x)-neck)/(shoulder-neck)
    above = length-m['SHOULDER SLOPE']*(.83*q+.17*q*q)
    return np.where(q>0,above,
        length-m['FRONT NECK DROP' if f==1 else 'BACK NECK DROP']*np.sqrt(np.maximum(0.,1.-(x/neck)**2)))


def waviness(x,z):
    return .024*sin(.753*x+.46*z)+.016*cos(1.66*x+.61*z)+.005*sin(3.21*x-.46*z)


def body_edge(y,sg):
    # Arc inwards under a slightly dropped sleeve, release again
    # below the armhole and let the rib pull in the hem.
    w = profile(y,[(hem,9.18),(2.66,9.22),(3.46,9.235),(5.2,9.225),
        (8.21,9.172),(10.75,9.112),(13.17,9.09),(15.5,9.08),(17.55,9.061),
        (19.37,9.088),(21.14,9.46),(22.43,10.24),(cap,shoulder)])
    return w+.249*(.059*sin(y*.96+sg*.49)+.062*cos(y*.553+sg)+.032*sin(y*2.1+sg*.74))*smooth(cap,21.,y)


def neck_station(c,f):
    # Neighbouring x columns are a poor way to measure the vertical
    # return at the high point. Sample the curve in the cloth instead.
    r=np.linspace(0.,1.,1801)
    x=neck*(1.-(1.-r)**4)
    y=top(x,f)
    q=(np.sqrt(x*x+.16)-np.hypot(neck,.4))/(shoulder-neck)
    limit=length-m['SHOULDER SLOPE']*(.83*q+.17*q*q)
    z=2.71*np.sqrt(np.maximum(0.,1.-np.exp(-.92*(limit-y))))
    track=arc(vec(x,y,z)[:,None],0)[:,0]
    start=neck*16/60
    offset=np.interp(start,x,track)
    u=abs(c)
    to_end=(u-start/neck)/(1.-start/neck)
    step=offset+(track[-1]-offset)*to_end
    return np.sign(c)*blend(u*neck,np.interp(step,track,x),smooth(.267,.521,u))


def make_body(f):
    # Centre band, two outer sections. A full armhole on each side
    # runs from the slope of the shoulder to the closed side seam.
    half = ease(86,.52)[1:]
    middle = np.linspace(-1,1,121)
    grid = np.r_[-1.-half[::-1], middle,1.+half][None,:]
    sg = np.sign(grid)
    c = grid.clip(-1,1)
    arm = np.maximum(0.,abs(grid)-1.)
    highx = c*neck+sg*arm*(shoulder-neck)
    highy = top(highx,f)
    lower = np.unique(np.r_[hem+(pit-hem)*ease(107,.51)[:-1],pit-1.])
    upper = ease(143,.712)
    s = np.r_[lower,pit+(cap-pit)*upper][:,None]
    side = body_edge(s,sg)
    taper = smooth(pit+.21,cap,s)
    theta = arm*pi/2
    # Relaxed rounded corners below the sleeve. The centre is broad
    # and unobstructed, with extra width tucked at the side.
    along = .378*arm+.622*sin(theta)
    along = blend(along,sin(theta),smooth(.49,1.,arm))
    x0 = neck*c+sg*(side-neck)*along
    x = blend(x0,highx,taper)
    # Make the edge itself follow the full inward turn above the pit.
    x += sg*(side-shoulder)*arm**1.76*taper
    t = np.clip((s-pit)/(cap-pit),0.,1.)
    # Approach the curved neck seam with even row spacing. A single
    # stepped column here would also kink the surface normals.
    yoke=gaussian_filter1d(highy,10.,axis=1)
    x+=(neck_station(c,f)-neck*c)*smooth(.417,.981,t)
    highy=np.where(arm==0.,top(x,f),highy)
    level=blend(yoke,highy,smooth(.849,1.,t))
    level=blend(level,highy,smooth(.5,.92,arm))
    y=s+(level-cap)*(.43*t*t+.57*t**3)
    # Spread the rows over the curve, in (x, radius from the crest).
    def limit_at(xx):
        k=(np.sqrt(xx*xx+.16)-np.hypot(neck,.4))/(shoulder-neck)
        return length-m['SHOULDER SLOPE']*(.83*k+.17*k*k)
    crest_gap=np.sqrt(np.maximum(.0,1.-t))
    openness=.64*sin(pi*crest_gap)*smooth(.38,.9,t)
    index=np.arange(len(grid[0]))
    weigh=bell(((abs(index-145)-60)/16.5))[None,:]
    xp=x+sg*weigh*openness
    y+=limit_at(xp)-limit_at(x)
    x=xp
    # At the endpoints of the neck keep the front and the back together.
    # Continue the shoulder arc over the nape so there is no vertical
    # dart extending from the two endpoints of the neckline.
    q=(np.sqrt(x*x+.16)-np.hypot(neck,.4))/(shoulder-neck)
    limit=length-m['SHOULDER SLOPE']*(.83*q+.17*q*q)
    rad=np.sqrt(np.maximum(0.,limit-y))
    crest = np.sqrt(np.maximum(0.,1.-np.exp(-.92*rad**2)))
    opening = sin(pi*t)**.732
    half_round = np.sqrt(1.-np.minimum(1.,np.maximum(0.,(abs(x)-5.49)/(side-5.49)))**3.47)
    seam = 2.244*opening
    # The upper edge is a rounded saddle under the double hood. The
    # arm and front shell share this contour right up to the shoulder.
    ring=2.581*np.sqrt(np.maximum(0.,1.-np.exp(-1.13*(cap-s))))
    seam=blend(seam,ring,smooth(16.98,21.85,s))
    seam+=.052*bell((s-20.29)/1.81)
    depth = (3.22-.51*smooth(12.,22.4,y)-.263*bell((s-hem)/.892))
    fringe = (1.-smooth(.64,1.,arm))
    # At the armhole, let the cloth turn under the sleeve in a
    # shallow S. Both panels use this exact edge for the join.
    plain = (depth+fall(x,y,f))*crest
    if f<0:
        # The bound seam below the nape carries the weight of the hood.
        plain+=.139*bell((y-23.93)/.56)*bell((x-1.28)/1.54)
    z = half_round*plain
    z = blend(z,plain,smooth(pit,cap,y))
    z = blend(z,seam,smooth(.53,1.,arm)*smooth(.0,.23,t))
    z += .129*bell((arm-.782)/.102)*opening
    z -= .082*bell((arm-.983)/.052)*opening*smooth(.0,.23,t)
    z[:len(lower)+1,[0,-1]]=0.
    z[-1,abs(grid[0])>=1] = 0.
    # Fit one inch below the pit along the developed, curved section.
    check = int(np.argmin(abs(s[:,0]-(pit-1.))))
    def width(a):
        checkrow = vec(x[check],y[check],f*z[check]*a+body_drift(x[check],y[check])*(1.-.21*fringe[0]))
        return distance(hanging(checkrow))-m['CHEST, 1 IN BELOW ARMHOLE']
    factor=brentq(width,.5,1.7)
    z *= 1.+(factor-1.)*smooth(2.2,7.9,s)*smooth(17.,11.6,s)
    drift = body_drift(x,y)
    z = f*z+drift*(1.-.21*fringe)
    y += waviness(x,z)*smooth(5.,hem,y)
    panel = vec(x,y,z)
    # Print in measured inches, from the centre and high point shoulder.
    walk = arc(panel[:,:,[0,2]],1)
    walk -= walk[:,walk.shape[1]//2,None].copy()
    uv = vec(f*walk,length-y)
    n = surface(panel,0,highy-y,uv,flip=f==-1,print_side=f)
    edge_ids = np.flatnonzero(abs(grid[0])>=1.)
    neck_ids = np.flatnonzero(abs(grid[0])<=1.)
    return panel,n,uv,len(lower),edge_ids,neck_ids


def waistband(face,f):
    p,n=face[:2]
    top_edge = p[0]
    u = np.linspace(0,1,39)[:,None]
    x0,_,z0 = top_edge.T
    # Rib stretches on the form. Bring the lower edge back in a little.
    x = x0*(.971+.029*u-.005*bell((u-.62)/.294))
    x += .032*sin(.79*x0-.25*z0+.87*u)*(1-u)
    softened=gaussian_filter1d(z0,5.)
    z = blend(z0,softened,.81*(1.-u)*smooth(.24,2.,abs(z0)))*(.88+.111*u+.032*sin(pi*u))
    z += f*(.026*cos(x0*1.86-.63*u)+.027*bell((u-.87)/.068))*smooth(.43,.92,f*z0)
    y = top_edge[:,1]-(1.-u)*hem
    y += (.034*sin(.518*x0+.43*z0)-.024*cos(1.65*x0-.19*z0))*(1.-u)
    band = vec(x,y,z)
    band[-1] = top_edge
    normal=surface(band,12,.94,vec(arc(band,1),u*hem),flip=f<0)
    sew(normal[-1],n[0])
    return band,normal


def sleeve(face,other,f,sg):
    col=0 if sg<0 else -1
    p,n,_,cut=face[:4]
    K=p[cut:,col]
    C=.5*(K+other[0][cut:,col])
    socket=f*(K[:,2]-C[:,2])
    s0=1.053+.019*sg
    below=np.unique(np.r_[s0+(pit-1.-s0)*ease(121,.4)[:-1],
                              p[:cut,col,1][p[:cut,col,1]>=pit-1.]])
    start=len(below)
    h=np.r_[below,K[:,1]][:,None]
    root=h-s0
    t=np.linspace(0,1,97)[None,:]
    q=.5-.5*cos(pi*t)
    high=smooth(pit,cap,h)
    # Free underarm with a gradual turn away from the body as the
    # sleeve travels down. Sew above the pit to the exact armhole.
    space=profile(h,[(s0,2.244),(2.24,1.512),(3.43,.81),(5.32,.212),(6.82,.058),
        (7.87,.031),(9.21,.018),(10.44,.012),(pit,0),(cap,0)])
    # Below the waist the sleeve is free. End the body spline at
    # the rib rather than extrapolating the hip into the wrist.
    hip=blend(9.221,body_edge(np.maximum(h,hem),sg),smooth(hem,3.86,h))
    inner=hip+space*(.79+.21*smooth(pit-.99,pit-1.8,h))
    inner+= (.008*cos(4.08*h+sg)+.013*sin(2.06*h+sg))*smooth(5.61,3.41,h)
    inner[start:,0] = sg*K[:,0]
    outer=profile(h,[(s0,15.012),(2.44,15.074),(3.84,15.012),
        (5.56,14.86),(8.41,14.415),(10.38,14.03),(14.31,13.122),(18.99,11.886),
        (21.68,11.046),(cap,shoulder)])

    outer+=.213*(.049*cos(.95*h+sg)+.027*sin(2.714*h+sg*.88))*smooth(cap,18.3,h)
    outer+=.009*cos(4.71*h+.94*sg)*smooth(8.,2.,h)
    a=np.maximum(0.,sin(pi*t))
    x=inner+(outer-inner)*q
    y=h+(q-.5)*(1.029+.023*sg)*smooth(6.74,s0,h)
    y+=.029*cos(1.58*x-.51*h+.89*sg)*smooth(4.18,s0,h)*a
    y+=.014*sin(2.63*x+.43*h)*a*smooth(3.21,s0,h)
    rearward= .406*smooth(8.9,s0,h)-.231*smooth(18.,12.,h)
    neutral=(.099*sin(.58*h+sg)+.106*cos(h*.97))*smooth(cap,19.,h)+rearward
    anchor=np.r_[body_drift(sg*inner[:start,0],h[:start,0]),C[:,2]][:,None]
    neutral=blend(anchor,neutral,blend(smooth(.0,.62,q),1.,smooth(4.14,s0,h))*(.41+.59*smooth(pit,6.,h)))
    # Let the sleeve fall behind the side seam. The upper break sits
    # against the chest while the lower opening is free to swing.
    settle=smooth(3.57,5.03,h)*smooth(pit,8.98,h)
    neutral-=.325*settle*(1.-smooth(0.,.612,q))
    x-=.016*settle**3.1*(1.-q)
    depth=profile(h,[(s0,1.073),(2.71,1.525),(5.11,1.989),(7.97,2.44),
        (10.65,2.57),(14.44,2.44),(18.55,1.97),(21.12,1.38),(cap,0)])
    depth+=.107*bell((h-22.44)/.42)*smooth(cap,22.61,h)
    a0=np.r_[np.zeros(start),socket][:,None]
    power=blend(1.,.735,high)
    rad0=(1.-q)**1.45*a0
    rad1=depth*a**power
    mass=np.hypot(rad0,rad1)
    # Let the sleeve return to the tangent of the yoke. Transfer the
    # width of each armhole across the high part of the sleeve cap.
    turn=np.sqrt(np.maximum(0.,1.-q**2.18))
    dome=a0*turn+.085*sin(pi*q)*smooth(cap,21.3,h)
    mass=blend(mass,dome,smooth(17.84,21.54,h))
    spread=smooth(15.76,19.79,h)*smooth(cap,22.4,h)
    mass=blend(mass,.65*mass+.35*(a0*.212+2.35)*turn,spread*smooth(0.,.24,q))
    # On a dressed sleeve the load pulls straight from the shoulder.
    # A shallow break sits over the inner elbow and a softer one
    # above the cuff. Keep the outer edge under gentle tension.
    r=x+sg*.08
    w=y+.23*sg*f
    fold = furrow(r,w,(14.42,12.87),(10.09,7.59),-.96,.094,-.904)
    fold += furrow(r,w,(13.14,10.42),(15.87,4.42),.91,.067,-.314)
    fold += furrow(r,w,(12.05,10.21),(9.4,7.214),.61,.083,.284)
    fold += furrow(r,w,(11.07,6.91),(14.41,5.59),-.84,.085,-.273)
    fold += furrow(r,w,(14.93,2.05),(13.32,4.32),-.61,.085,.256)
    fold += furrow(r,w,(11.32,19.27),(11.284,11.806),-.81,.061,-.13)
    fold += (.017*sin(.76*r+.29*y)+.024*cos(1.65*r-.22*y))*smooth(1.6,4.,y)
    fold += furrow(r,w,(10.36,17.46),(11.81,5.21),-.81,.119,-.42)
    fold += furrow(r,w,(13.74,10.2),(13.9,2.41),.72,.107,.31)
    fold *= smooth(cap-.02,20.91,h)*a
    # A ring of seam gathering rolls back onto the flatter cuff.
    press=.025*sin(7.16*x-.74*y)+.033*sin(4.271*x+.446*h)
    fold+=a*(.041+press)*bell((root-.315+.084*sin(1.46*x+sg))/.209)
    fold-=a*.049*bell((root-.115)/.069)
    fold+=a*.023*cos(6.431*h)*bell((x-inner-.226)/.318)*smooth(13.,17.,h)
    fold+=.04*bell((x-inner-.139)/.13)*smooth(14.7,18.7,h)*smooth(cap,22.14,h)*a
    # The relaxed wrist is smaller than the untrimmed sleeve. Roll
    # the extra material forward above the join, with uneven easing
    # between the outer crease, the inner seam and the centre.
    grain = t*8.57+.46*f*a+.97*sg
    draw = (.053*sin(4.871*grain+.58*root)+.072*cos(3.152*grain-.49*root)
            +.038*cos(9.27*grain-.67*root))
    cross = root-.269-.051*sin(1.821*grain+.716*sg)-.019*draw
    drop = bell(cross/.247)
    edge = bell((root-.046)/.121)
    band = (1.-.42*smooth(.0,.59,a))
    gather = smooth(.0,.157,root)*bell((root-.387)/.612)
    shift = .047*band*drop-.03*edge+.019*draw*gather
    x -= cos(pi*t)*shift
    fold += a*(.079*drop-.038*edge+.329*gather*draw)
    y -= (.051*drop+.025*draw*gather)*a*(.813+.187*sg)
    # Keep the developed width at the pattern's one-inch bicep mark.
    j=int(np.argmin(abs(h[:,0]-(pit-1.))))
    def xp(scale):
        return vec(sg*x,y,neutral+f*(mass*scale+fold))
    k=brentq(lambda v: distance(hanging(xp(v)[j]))-m['BICEP'],.54,1.92)
    # Preserve the joined edge while fitting the cut at the bicep.
    depth_scale=1.+(k-1.)*smooth(s0,9.7,h)*smooth(17.4,10.4,h)*(1.-smooth(pit,14.,h)*(1.-smooth(0.,.43,t)))
    arm=xp(depth_scale)
    arm[start:,0]=K
    arm[-1]=K[-1]
    # Distance to cap seam, and relaxed height from the wristband.
    u=arc(arm,1)
    uv=vec(u,root)
    eased=hanging(arm)
    # Keep the sleeve allowance outside the turned-back side seam.
    # The depth correction below must not close the last few mm of
    # clearance where all four panels meet at the armpit.
    eased[...,0]+=sg*.021*bell((h-pit)/.517)*smooth(0.,.044,t)*smooth(.24,.079,t)
    # Hold the bicep and ease cloth towards the shoulder and wrist.
    shift=a**1.13*smooth(3.76,8.49,h)*smooth(pit+2.71,pit-.35,h)
    travel=brentq(lambda v:distance(eased[j]+vec(0.,0.,f*v*shift[j]))-m['BICEP'],-1.24,1.36)
    eased[...,2]+=f*travel*shift
    patch(eased,32,1.,uv,flip=sg!=f)
    norm=cloth[-1][1].reshape(arm.shape)
    norm[-1]=unit(np.array([sg*.727,.73,.0]))
    sew(norm[start:,0],n[cut:,col])
    return arm,norm,start


def body_drift(x,y):
    return (.059*sin(x*.284+.39*y)+.047*cos(.7*y-x*.29))*smooth(cap,21.,y)


def cuff(arm,normal,f,sg):
    high=arm[0]
    u=np.linspace(0,1,38)[:,None]
    t=np.linspace(0,pi,len(high))[None,:]
    cx=sg*(13.822+.012*sg-u*.599)
    cz=.286+.029*sg
    r=m['SLEEVE OPENING RELAX']/pi
    # Let the opening flatten where the rib tips meet. Measure the
    # relaxed width along the centre plane of the folded edge.
    ct,st=cos(t),sin(t)
    def profile(scale):
        h=(-.453-.008*sg)*ct+.059*f*st+.013*cos(5.*t+sg*.42)
        h+=.034*sin(3.*t)*f-.019*ct*sg
        z=cz+f*r*scale*st*(1.-.064*cos(2.*t)+.061*sg*ct)
        return vec(cx-sg*1.593*ct,1.087-wrist*(1.-u)+h+.029*sg,z)
    target=m['SLEEVE OPENING RELAX']+pi*.072
    axis=brentq(lambda v:distance(profile(v)[0])-target,.11,1.46)
    p=profile(axis)
    # Rib contracts quickly past the seam. Maintain a rounded hollow
    # opening rather than filling the underside of the cuff.
    c=.493*u+.507*u**2.34
    k=high-[0.,wrist,0.]
    # The rib contracts transversely. Do not carry the puckering of
    # the sleeve itself down the length of the wale.
    upper=vec(k[:,0],k[:,1]+wrist*u,k[:,2])
    clean=gaussian_filter1d(k[:,2],8.72)
    upper[:,:,2]=blend(clean,k[:,2],1.-np.maximum(0.,sin(t))**.54*(1.-u**12.5))
    p=blend(p,upper,c[:,:,None])
    p[:,:,2]+=f*.021*sin(t)*sin(4.71*t+.99*u)*sin(pi*u)
    p[:,:,0]+=sg*.017*sin(2.*pi*u)
    p[:,:,0]+=sg*ct*.08*bell((u-.868)/.107)*sin(pi*u)
    p[:,:,2]+=f*.053*st*cos(8.36*t+.36*sg-.19*u)*bell((u-.783)/.223)*sin(pi*u)
    p[:,:,2]-=f*.049*st*bell((u-.865)/.068)*sin(pi*u)
    n=surface(p,12,.97,vec(arc(p,1),wrist*u),flip=f!=sg)
    sew(n[-1],normal[0])
    return p,n


def pouch(face):
    shell,_,uv,stop=face[:4]
    rows=shell[:stop+1]
    # The patch follows the actual drape of the chest. Map the pocket
    # corners into developed inches for a continuous print over its face.
    high=m['POCKET HEIGHT']
    top_width=m['TOP POCKET WIDTH']/2
    bottom_width=m['POCKET BOTTOM LENGTH']/2
    corner=m['POCKET SIDE LENGTH']-.18
    h0=np.unique(np.r_[corner*ease(42,.59)[:-1],corner+(high-corner)*ease(83,.72)])
    h=h0[:,None]
    q=ease(169,.613)[None,:]*2.-1.
    at=np.clip((h-corner)/(high-corner),0.,1.)
    half=blend(bottom_width,8.13,np.minimum(1.,h/corner))+(top_width-8.13)*at-.58*sin(pi*at)
    half+=.026*sin(1.751*h)*sin(pi*h/high)
    half-=.073*bell((h-corner)/.084)+.078*bell((h-high)/.069)+.054*bell(h/.06)
    x=q*half
    y=hem+h+.049*sin(.583*x+.39*h)+.017*sin(1.851*x-.741*h)
    y+=.039*bell((h-corner)/.632)*cos(1.395*x+.061*h)*bell((half-abs(x))/.447)
    y+=waviness(x,3.1)*smooth(5.25,hem,h+hem)
    # Gather under the cover seam, leaving the usable print area flat.
    y+=bell((h-high)/.51)*(.012*cos(4.28*x+.49)+.015*sin(2.83*x-.711*h))
    y+=.078*bell((h-high+.34)/.681)*bell((abs(x)-4.33)/.582)
    # Interpolate x within the neighbouring cut lines, then y.
    z=np.empty_like(y)
    u=np.empty_like(y)
    for i,row in enumerate(x):
        j=np.searchsorted(rows[:,rows.shape[1]//2,1],hem+h0[i])
        band=rows[max(0,j-6):j+7]
        uy=uv[max(0,j-6):j+7,:,0]
        def sample(r):
            return np.stack([np.interp(row,source[:,0],data) for source,data in zip(band,r)])
        yy,zz,uu=sample(band[:,:,1]),sample(band[:,:,2]),sample(uy)
        for k,pos in enumerate(y[i]):
            z[i,k]=np.interp(pos,yy[:,k],zz[:,k])
            u[i,k]=np.interp(pos,yy[:,k],uu[:,k])
    # The turned entry stands slightly proud. The tacks at both
    # ends draw it tight to the body again.
    d=half-abs(x)
    reach=1./np.hypot(1.,np.gradient(half[:,0],h0)[:,None])
    inset=d*reach
    lip=sin(pi*at)**1.05
    edge=np.minimum(np.minimum(h,high-h),inset)
    press=.143*lip*bell((inset-.21)/.78)
    fill=np.sin(pi*h/high)**1.3*cos(pi*q*.5)
    sag=.108*fill+.047*sin(1.73*x+.53*h)*fill
    sag+=furrow(x,h,(-7.65,2.26),(-3.77,2.91),-.48,.097,.183)
    sag+=furrow(x,h,(7.05,3.18),(4.62,1.02),.44,.112,-.16)
    sag+=furrow(x,h,(3.51,2.63),(2.51,6.29),.62,.078,.21)
    sag+=furrow(x,h,(-3.28,.12),(-2.055,4.16),-.629,.138,.39)
    # Bend the bound edges into the fleece, under tension at the
    # bar tacks. Let the top fold relax away from the upper seam.
    z+=.129+press+.069*np.logaddexp(-.86,sag/.135)*smooth(.0,.77,edge)
    z+=.024*bell((inset-.512)/.163)*lip
    z-=.029*bell((inset-.719)/.061)*smooth(corner,corner+.13,h)
    z-=.021*bell((h-high+.303)/.059)+.016*bell((h-.19)/.045)
    z+=.045*bell((h-high+.157)/.086)
    z+=.037*bell((h-1.04)/.766)*sin(.873*x+.986*h)**2*cos(.367*x)*smooth(.11,1.86,edge)
    z+=.027*cos(.715*x+1.53*h)*sin(h*pi/high)*cos(q*pi/2.)
    # Roll around the opening into a second layer. The upper and
    # lower edges return inside the torso to close the attachment.
    z+=.032*bell((inset-.101)/.081)-.064*bell(inset/.042)
    y-=.032*bell(inset/.051)*sin(pi*at)
    z-=.046*bell((h-high)/.037)+.043*bell(h/.046)
    turned=.011*cos(4.73*x-.419*h)+.008*cos(7.26*x-1.86*h)
    z+=turned*bell((h-high+.297)/.281)
    z+=lip*bell((inset-.41)/.529)*(.019*sin(5.11*h-.72*x)+.011*sin(9.92*h+1.44*x))
    p=vec(x,y,z)
    normal=surface(p,48,inset,vec(u,length-y),print_side=1)
    for k,sg in [(0,-1),(-1,1)]:
        e=p[:,k]
        w=np.linspace(0,1,9)[:,None]
        l=lip[:,0]
        wall=vec(e[:,0]-sg*w*w*(.026+.411*l),e[:,1]+.043*w*l,
                 e[:,2]-.113*w-.083*w*l)
        rn=surface(wall,49,.71,flip=sg>0)
        sew(rn[0],normal[:,k])
    for j in [0,-1]:
        edge=p[j]
        w=np.linspace(0,1,4)[:,None]
        wall=vec(edge[:,0],edge[:,1],edge[:,2]-.176*w)
        surface(wall,49,.68,flip=j==0)
    return p


def sew_body(front,back,with_pouch):
    p,fn,_,cut,along,_=front
    bn=back[1]
    for k in (0,-1):
        sew(fn[:cut,k],bn[:cut,k])
    fn[-1,along]=bn[-1,along]=unit(fn[-1,along]+bn[-1,along])
    waistband(front,1)
    waistband(back,-1)
    rib_pair(*cloth[-2:],8.871,bottom=0)
    if with_pouch:
        pouch(front)
    sleeves=[]
    for sg in (-1,1):
        sleeves.append((len(cloth),len(cloth)+1))
        a,an,at=sleeve(front,back,1,sg)
        b,bn,_=sleeve(back,front,-1,sg)
        sew(an[:at+1,0],bn[:at+1,0])
        sew(an[:,-1],bn[:,-1])
        cuff(a,an,1,sg)
        cuff(b,bn,-1,sg)
        rib_pair(*cloth[-2:],8.871,bottom=0)
    return sleeves


def hood(front,back,sg):
    # Loft each half from the actual neckline, over the back fold
    # and around the rolled face opening. The second half crosses
    # under the first and returns to the same neck seam.
    F=front[0][-1,front[5]][::sg]
    B=back[0][-1,back[5]][::sg]
    join=np.vstack([F[44:],B[-2:59:-1]])
    walk=arc(join[:,None],0)[:,0]
    stops=[0.,1.38,2.93,4.45,5.86,7.26,walk[76],walk[76]+1.66,
           walk[76]+2.92,walk[76]+4.7,walk[-1]]
    t=PchipInterpolator(stops,np.arange(len(stops)))(walk)
    # Sections indexed from the crossover at centre front around
    # to centre back. Keep the heavy doubled edge round in profile.
    rim=np.array([
      [-1.47,22.538,2.739],[-.174,23.736,3.282],[1.412,25.061,3.22],
      [2.965,26.26,2.832],[4.398,27.35,2.162],[5.492,28.336,1.128],
      [5.896,29.064,-.121],[5.66,29.77,-1.58],[4.631,30.02,-3.35],
      [2.731,30.226,-4.56],[0.,30.267,-4.88]])
    turn=np.array([
      [-1.344,22.42,2.78],[.16,23.16,3.36],[1.814,24.448,3.49],
      [3.474,25.61,3.263],[4.93,26.61,2.764],[5.99,27.594,1.772],
      [6.347,28.437,.32],[6.19,29.201,-1.696],[4.954,29.56,-3.714],
      [2.83,29.63,-5.11],[0.,29.697,-5.529]])
    outside=np.array([
      [-1.28,22.385,2.744],[.45,22.769,3.28],[2.563,23.437,3.59],
      [4.271,24.242,3.545],[5.727,24.975,3.242],[6.551,25.603,2.597],
      [6.939,26.29,1.187],[6.925,26.77,-1.811],[5.581,26.799,-4.58],
      [3.18,26.121,-5.75],[0.,25.21,-6.024]])
    bottom=np.array([
      [-1.284,22.366,2.649],[.32,22.377,2.878],[2.63,23.083,3.112],
      [4.6,24.242,2.943],[5.931,24.799,2.684],[6.685,25.067,2.141],
      [6.78,25.215,.811],[6.513,24.72,-1.705],[5.524,23.148,-4.029],
      [3.36,21.42,-4.93],[0.,20.077,-5.136]])
    lining=np.array([
      [-1.35,22.523,2.51],[-.121,23.56,2.85],[1.22,24.71,2.934],
      [2.66,25.773,2.52],[4.279,26.99,1.74],[5.23,27.933,.758],
      [5.498,28.414,-.568],[5.168,28.83,-1.804],[4.186,29.02,-3.054],
      [2.543,29.204,-4.117],[0.,29.199,-4.33]])
    fold=np.array([
      [-1.29,22.411,2.369],[-.19,23.13,2.36],[1.348,24.13,2.5],
      [2.653,25.474,2.112],[3.672,26.11,1.447],[4.421,26.71,.331],
      [4.782,27.524,-.89],[4.632,27.97,-1.964],[4.055,28.395,-2.432],
      [2.596,28.526,-2.56],[0.,28.421,-2.581]])
    # Interpolate across the centre seam with mirrored tangents.
    def span(section):
        mirror=section[-2].copy()
        mirror[0]=-mirror[0]
        s=np.vstack([section,mirror])
        q=CubicSpline(np.arange(len(s)),s,bc_type='natural')(t)
        q[:,0]*=sg
        return q
    outer,base,edge,lip,inside,crease=map(span,[outside,bottom,turn,rim,lining,fold])
    distance=(t[:,None]-6.56)
    rear=smooth(-.61,1.51,distance)
    lip[:,1]+=.058*sin(.94*lip[:,0])+.027*sin(.857*lip[:,2]+lip[:,0]*1.86)
    crest=blend(edge,lip,.746)
    crest+=.176*unit((lip-edge)+.786*(lip-inside))
    apex=blend(lip,inside,.084)
    inner=blend(lip,inside,.28)
    opening=unit(edge-inside)
    crest+=.067*opening
    inner-=.117*opening
    # Shorten one end into the underlap. The right hand facing
    # continues across the centre and lies on top of it.
    under=(sg<0)*smooth(3.01,1.32,t)[:,None]
    for a in (outer,base,edge,lip,inside,crease,crest,inner,apex):
        a+=under*vec(.148,-.015,-.758)
    hang=blend(join,base,.566)
    hang[:,2]-=rear[:,0]*.576
    lower=blend(base,outer,.119)
    lower[:,2]-=.461*rear[:,0]
    lower[:,1]-=.33*rear[:,0]
    lower[:,0]+=.164*sg*smooth(2.7,5.59,t)*smooth(8.,6.92,t)
    mid=blend(edge,outer,.474)
    mid[:,2]+=.143*sin(t*.429+.081)*smooth(0.,1.6,t)
    front=blend(inside,crease,.637)
    front[:,1]-=.581*rear[:,0]
    up=blend(crease,join,.12)
    up[:,2]+=.222*rear[:,0]
    root=blend(crease,join,.753)
    root[:,2]+=.194*rear[:,0]
    anchors=[join,hang,base,lower,outer,mid,edge,crest,lip,apex,inner,inside,front,crease,up,root,join]
    knots=[0,.087,.134,.164,.286,.409,.519,.567,.579,.586,.601,.648,.713,.769,.824,.947,1.]
    # Include each shaping line once. Near-coincident rows would
    # pinch the material on the turn of the lower hood.
    steps=np.linspace(0.,1.,147)
    separate=np.min(np.abs(steps[:,None]-knots),axis=1)>.002
    v=np.sort(np.r_[steps[separate],knots])
    p=CubicSpline(knots,np.stack(anchors),bc_type='natural')(v)
    x,y,z=p.transpose(2,0,1)
    a=v[:,None]
    flex=sin(a*pi)*smooth(0.,1.,t)*smooth(10.,9.,t)
    sway=.067*sin(1.49*x+.42*y-.66*z)+.046*cos(.39*y+2.13*z+.784*x)
    y+=sway*.68*flex
    x+=flex*.065*cos(x*.64-1.67*y+.817*z)
    z+=flex*.068*sin(x*1.65+.791*y)*cos(.719*y-1.127*x)
    z-=.152*bell((y-24.847-.021*x*x)/.758)*rear[:,0]*sin(v*pi*2.)[:,None]
    z+=.056*bell(x/.13)*rear[:,0]*sin(v*pi)[:,None]
    # A continuous easing into the crossover, without a floating
    # point on either face. The lower flap folds under the front.
    tuck=smooth(3.72,1.64,t)
    slide=profile(a,[(0.,0.),(.103,.036),(.262,.206),(.482,.702),(.528,.928),
        (.579,1.),(.622,.921),(.716,.691),(.841,.388),(1.,0.)])
    roll=profile(a,[(0.,0.),(.131,.382),(.29,.894),(.48,.962),(.523,.914),
        (.579,.691),(.623,.462),(.722,.263),(.867,.151),(1.,0.)])
    off=profile(a,[(0.,0.),(.177,.714),(.324,1.),(.515,.116),(.579,0.),
        (.682,-.29),(.785,-.317),(1.,0.)])
    way=smooth(0.,1.76,t)
    ax=join[:,0]+sg*way*(.39*off-.032*slide)
    ay=join[:,1]+slide*(1.521*t-.127*t*t)
    width=smooth(.0,.64,t)**.56
    az=join[:,2]+roll*(.93+.098*way)*width
    if sg<0:
        between=smooth(3.18,1.96,t)
        offset=roll*(.93+.098*way)*width
        ax=blend(ax,join[:,0],between)
        az-=between*(offset+.68*slide*np.minimum(t,1.)+.39*sin(pi*np.clip((a-.579)/.421,.0,1.))*smooth(0.,.61,t)**.5)
    if sg>0:
        ax+=.097*way*off
        ay+=slide*.015+.039*roll*smooth(0.,1.,t)*smooth(3.8,1.45,t)
        az-=.224*roll*smooth(.0,.67,t)*smooth(3.21,1.45,t)*smooth(.62,.29,a)
        ax+=.23*smooth(.0,.9,t)*smooth(2.61,1.11,t)*bell((a-.214)/.16)*smooth(.0,.13,a)
    p[:]=blend(p,vec(ax,ay,az),tuck[None,:,None])
    # Set the hood down onto the shoulder rolls instead of
    # balancing it over the neck. Tuck the seam allowance inside.
    side=smooth(2.7,5.1,t)*smooth(7.74,6.08,t)
    y-=.405*side*bell((a-.213)/.113)*smooth(.0,.13,a)
    y+=.197*bell((a-.05)/.077)*smooth(.0,.006,a)*bell((t-6.)/1.27)
    # Wrinkle where the crown folds into the back. The cloth
    # stacks in soft channels rather than one spherical cap.
    deep=bell((a-.739)/.139)*rear[:,0]
    y-=deep*(.096*cos(.99*x)+.056*sin(x*1.327))
    z+=.483*deep*bell((abs(x)-4.049)/.497)
    z+=deep*.183*bell((x+.78)/1.618)
    z+=rear[:,0]*bell((a-.296)/.241)*(.091*bell((x+1.027)/.63)-.047*cos(x*1.82))
    z+=.078*bell((x-.195)/.443)*sin(.761*y)*rear[:,0]*sin(pi*a)
    droop=bell((a-.308)/.234)*smooth(.073,.27,a)*smooth(1.04,4.17,t)*smooth(7.41,6.2,t)
    y-=.157*droop
    y+=.065*droop*smooth(5.15,3.97,t)*sin(1.27*x+.71*y)
    x+=.036*droop*smooth(5.16,3.97,t)*cos(1.193*z+.896*y)
    # Slipped casing along the roll of the hood.
    cord=bell((a-.479)/.047)
    z+=cord*(.052*cos(.716*x+.814*y)+.029*cos(2.84*y-.91*x))*smooth(1.,3.71,t)*smooth(6.,5.,t)
    z+=.168*droop*sg*sin(.824*x-1.48*y)
    y-=.076*flex*bell((a-.574)/.119)*sin(x*.749-1.172*z)
    z+=.097*flex*bell((a-.52)/.129)*sin(x*.933-1.57*y)
    knee=smooth(1.12,2.36,t)*smooth(6.41,4.27,t)*bell((a-.291)/.127)
    z-=knee*.179*bell((x+1.986)/1.088)
    z+=knee*.126*bell((x-2.329)/.829)
    # Cinch the edge of the facing into the neck. Draw a shallow
    # fold across the doubled layer where it rests on the shoulder.
    along=smooth(2.57,4.69,t)*smooth(6.57,5.46,t)
    ease_in=bell((a-.362)/.147)*smooth(.0,.174,a)
    x+=sg*.113*along*ease_in
    z+=along*ease_in*(.186*cos(x*.72+.76*y)-.065*sin(2.52*x+.944*y))
    y-=.146*along*ease_in*bell((abs(x)-5.13)/.95)
    settle_back=smooth(6.4,9.51,t)*bell((a-.869)/.167)*smooth(1.,.954,a)
    z-=.124*settle_back*bell(x/2.16)
    z+=.088*settle_back*cos(1.48*x-.861*y)
    y+=.069*flex*smooth(2.48,3.5,t)*bell((a-.452)/.116)*cos(x*2.08+.829*y)
    # Light puckering where the two lines of coverstitch
    # compress the heavy doubled edge into the curved roll.
    across=smooth(1.88,2.91,t)*smooth(10.,8.17,t)*smooth(.0,.096,a)*smooth(1.,.814,a)
    y+=across*(.041*cos(x*4.42-.412*y)+.019*sin(x*3.52+2.17*y))*bell((a-.52)/.153)
    z+=across*(.036*sin(x*4.82+.616*y)+.011*cos(x*3.73+1.76*y))*bell((a-.48)/.15)
    # Release the weight of the rear flap down the back. Use the
    # actual draped back as the support and leave space between the
    # inner fleece and its turned outer face.
    rest=smooth(7.18,8.77,t)*smooth(0.,.099,a)
    sag=rest*bell((a-.159)/.169)*(1.634+.497*bell((abs(x)-4.12)/1.39))
    x+=sag*.097*sin(x*.692)
    y-=sag
    backpanel=back[0]
    # Sample density is greatest near the nape. Move only the
    # underside so the hood continues to have a rounded upper edge.
    rear_area=backpanel[-175:,back[5][0]-63:back[5][-1]+64]
    from scipy.interpolate import LinearNDInterpolator
    samples=rear_area.reshape(-1,3)
    # The nape forms a concave source edge. Exclude the interpolation
    # across the open neck itself.
    ceiling=np.interp(x,rear_area[-1,:,0],rear_area[-1,:,1])
    support=LinearNDInterpolator(samples[:,:2],samples[:,2])
    projected=support(x,np.minimum(ceiling-.011,y))
    projected=np.where(np.isfinite(projected),projected,z)
    origin=z.copy()
    settle=smooth(7.13,8.44,t)*smooth(.0,.044,a)*smooth(.367,.104,a)
    pad=.034+.008*cos(1.58*x-.415*y)+.011*sin(2.97*x+.816*y)
    pad+=.363*smooth(.115,.193,a)
    z+=settle*np.maximum(0.,projected-z-pad)
    relief=rest*bell((a-.292)/.129)*smooth(.119,.247,a)
    z+=relief*(.149*sin(x*1.129+.292*y)+.09*cos(x*2.05-.73*y))
    z+=.196*relief*bell((abs(x)-2.132-.57*(y-20.271))/.58)
    z+=rear[:,0]*bell((a-.37)/.156)*(.093*cos(.891*x+.337*y)+.142*sin(.892*x-.59*y))
    inner=smooth(7.013,7.619,t)*smooth(0.,.018,a)*smooth(.226,.154,a)
    z-=inner*np.maximum(0.,z-projected+.019)
    from scipy.ndimage import gaussian_filter
    movement=gaussian_filter(z-origin,(1.32,1.66))
    z[:]=blend(z,origin+movement,smooth(7.02,7.71,t)*smooth(.0,.092,a)*smooth(.364,.254,a))
    # A rounded crown rolls forward inside the hood. Ease this
    # return in arc length, where the fabric doubles back on itself.
    rear_pair=smooth(6.18,8.058,t)*smooth(.634,.719,a)*smooth(.954,.839,a)
    z+=.172*rear_pair*bell((a-.814)/.072)
    y+=.162*rear_pair*bell((a-.771)/.091)
    size=arc(p,0)
    mid=np.flatnonzero((v>.616)&(v<.956))
    d=size[mid,None,:]-size[None,mid,:]
    profile_weight=np.exp(-.5*(d/.219)**2)*np.gradient(size[mid],axis=0)[None,:,:]
    profile_weight/=np.maximum(profile_weight.sum(axis=1,keepdims=True),1.e-8)
    stand=np.einsum('abi,bik->aik',profile_weight,p[mid])
    p[mid]=blend(p[mid],stand,.987*rear_pair[mid,:,None])
    # Compression of the turned fleece at the side of the nape.
    z+=rear_pair*bell((a-.839)/.118)*(.123*sin(2.75*x+.283*y)
         +.208*bell((x-2.114+.413*(y-26.7))/.67)-.124*bell((x+.63-.348*(y-26.67))/.71))
    y-=rear_pair*.223*bell((x+1.38)/.93)*bell((a-.759)/.077)
    y+=.119*rear_pair*cos(1.62*x-.6*y)*bell((a-.839)/.141)
    # Give the soft hood a break as the front edge rests on the
    # shoulder, through to the fold that curves across the back.
    rim_area=smooth(3.13,4.75,t)*smooth(9.83,8.06,t)*smooth(.167,.313,a)*smooth(.593,.482,a)
    gy=y+.141*sg*cos(x*1.276+z*.56)
    x+=sg*rim_area*(furrow(z,gy,(1.928,28.241),(-2.826,24.733),-.438,.149,.516)
         +furrow(z,gy,(-3.76,27.669),(.685,26.633),.57,.13,.398))
    z+=rim_area*(furrow(x*sg,y,(2.57,26.1),(5.313,28.684),.473,.212,-.71)
         +furrow(x*sg,y,(1.083,23.79),(6.429,27.985),.611,-.173,.26))
    # The padded roll is supported by the shoulder. The front of
    # the opening drops a little further than the sewn centre back.
    weight=smooth(.0,.113,a)*bell((a-.176)/.181)
    hang=smooth(3.28,5.04,t)*smooth(7.87,6.84,t)
    reach=.247+.342*smooth(6.52,5.42,t)+.028*sg
    y-=weight*hang*reach
    z-=weight*.134*smooth(2.62,4.,t)*smooth(5.6,4.6,t)
    z+=.286*weight*smooth(6.67,7.59,t)*smooth(8.29,7.82,t)
    # A double layer flattens under the fold and springs out just
    # beyond the contact patch. Ease it into the lip over the chest.
    crease=smooth(.12,.248,a)*smooth(.431,.29,a)*hang
    x+=sg*(.069+.139*reach)*crease
    y-=.05*crease
    z-=.166*crease*smooth(6.3,4.3,t)
    # The rolled edge settles into the shoulder below it. Use the
    # upper shell as a stop so no part of the hood can pass through.
    cap_points=np.vstack([face[0][-65:].reshape(-1,3) for face in [front,back]])
    xx,yy,zz=cap_points.T
    cap_points=cap_points[(xx*sg>5.17)&(xx*sg<8.6)&(yy>23.61)&(abs(zz)<2.18)]
    high=LinearNDInterpolator(cap_points[:,[0,2]],cap_points[:,1])(x,z)
    clearance=np.where(np.isfinite(high),y-high,0.)
    yield_to=smooth(.0,.092,a)*smooth(.325,.197,a)*smooth(3.84,5.55,t)*smooth(7.54,6.638,t)
    zone=smooth(2.135,1.28,abs(z))*smooth(5.27,5.77,x*sg)*smooth(24.01,24.44,y)
    shift=np.minimum(.234,np.maximum(0.,clearance-.012))*yield_to*zone
    y-=np.minimum(1.10*gaussian_filter(shift,(1.02,1.1)),np.maximum(0.,clearance-.011))*smooth(0.,.029,a)
    # Compression along the face seam tucks both sides of the roll
    # under the exposed folded edge. Width and height are measured
    # normal to the two needle rows on the actual curved opening.
    index=np.argmin(abs(v-.579))
    run=arc(p,1)
    signed=arc(p,0)
    signed-=signed[index].copy()
    H=abs(signed)
    turn=unit(np.cross(np.gradient(p,axis=1),np.gradient(p,axis=0)))*sg
    side=smooth(.46,2.24,t)*smooth(10.,9.38,t)*smooth(.318,.466,a)*smooth(.82,.664,a)
    d=run-run[:,[-1]]
    puckers=(.012*cos(4.271*d+.813*H)+.009*sin(7.36*d-1.31*H)
             +.005*cos(11.37*d-.81*H))
    roll=.029*bell((H-.279)/.211)-.028*bell((H-.554)/.062)
    roll+=.018*bell((H-.65)/.06)-.019*bell((H-.751)/.063)
    roll+=puckers*bell((H-.64)/.429)
    p+=turn*(roll*side)[...,None]
    p[:,0]=join[0]
    p[0]=p[-1]=join
    return p,index


def fold_hood(p,index,sg):
    # A continuous stitching distance from the rolled seam.
    walk=arc(p,0)
    walk-=walk[index].copy()
    across=arc(p,1)
    across-=across[:,[-1]].copy()
    uv=vec(across,abs(walk))
    n=surface(p[:index+1],64,1.,uv[:index+1],flip=sg<0)
    inner=surface(p[index:],70,1.,uv[index:],flip=sg<0)
    sew(n[-1],inner[0])
    return p,n,inner


def neck_tape(back):
    # Fold back the binding over the raw edges inside the neck. Each
    # column follows the back from the sewing line, on the bias near
    # the ends, with the stitch line just inside the lower edge.
    area=back[0][::-1,back[5][6:-6]].copy()
    rise=arc(area,0)
    u=ease(22,.52)[:,None]
    spread=smooth(4.6,4.,abs(area[0,:,0]))
    v=u*.487*spread+.021*(1.-spread)*u
    band=np.empty((len(u),area.shape[1],3))
    for i in range(area.shape[1]):
        for k in range(3):
            band[:,i,k]=np.interp(v[:,i],rise[:,i],area[:,i,k])
    x,y,z=np.moveaxis(band,-1,0)
    height=(.058+.013*bell((u-.89)/.131)-.012*bell((u-.68)/.076)
            +.012*bell((u-.17)/.139)-.014*bell((u-.31)/.087))
    z+=.003*smooth(.0,.19,u)+height*spread*smooth(0.,.12,u)**.44*smooth(1.,.94,u)**.41
    surface(band,77,1.,vec(arc(band,1),v),flip=True)


def fair_shoulder(p,n):
    # Parametrise the narrow saddle at the top of the armhole in an
    # oblique frame. Both halves and both sides use one crest and tangent.
    hand=np.sign(p[:,0]); q=np.sqrt(.5)
    x=abs(p[:,0])-shoulder
    y=p[:,1]-cap+.287
    u,z,w=(x-y)*q,p[:,2],(x+y)*q
    mask=(abs(u)<3.81)&(abs(z)<2.42)&(w> -2.7)
    a,b,c=u[mask],z[mask],w[mask]
    side=hand[mask]
    def contour(t,r,k):
        crest=-.096-.497*(np.hypot(t+.347,.9)-.9)-.053*t
        drop=.119*r*r+.014*r**4
        goal=crest-drop
        wgt=.966*smooth(3.75,2.71,abs(t))*smooth(2.38,1.6,abs(r))*smooth(-2.7,-1.77,k)
        return k+(goal-k)*wgt
    height=contour(a,b,c)
    delta=(height-c)*q
    p[mask,0]+=side*delta
    p[mask,1]+=delta
    # Inverse transpose of that bend rotates the tangent over the top
    # without a lighting seam at the point where the panel topology fans out.
    eps=.0002
    du=(contour(a+eps,b,c)-height)/eps
    dz=(contour(a,b+eps,c)-height)/eps
    dw=(contour(a,b,c+eps)-height)/eps
    nx,ny,nz=n[mask].T
    start=(side*nx+ny)*q
    nu=(side*nx-ny)*q*dw-du*start
    n[mask]=unit(vec(side*(start+nu)*q,(start-nu)*q,nz*dw-dz*start))


def sleeve_seam(p,n,uv):
    # Unroll a narrow strip along the actual armhole. The seam turns
    # over the crest of the arm, then runs down inside the front fold.
    # Encode the path in inches on the non-printing sleeve panels.
    from scipy.spatial import cKDTree
    grid=p.reshape(-1,97,3)
    x,y,z=np.moveaxis(grid,-1,0)
    run=arc(grid,1)-.063
    rise=.886*(abs(x)-shoulder)-.426*(y-cap+.34)+.053*z*z
    field=np.minimum(run,rise)-.273*np.maximum(0.,1.-abs(run-rise)/1.092)**2
    # Crossings of both row and column edges, ordered from the shoulder
    # down. Interpolate along the cut even as it turns parallel to a row.
    crossings=[]
    for axis in [0,1]:
        a,b=np.moveaxis(grid,axis,0),np.moveaxis(field,axis,0)
        i,j=np.nonzero((b[:-1]>0)!=(b[1:]>0))
        f=b[i,j]/(b[i,j]-b[i+1,j])
        points=a[i,j]+f[:,None]*(a[i+1,j]-a[i,j])
        key=i+f+j*.021 if axis==0 else j+(i+f)*.021
        crossings.append(np.column_stack([key,points]))
    all_edges=np.concatenate(crossings)
    line=all_edges[all_edges[:,0].argsort()[::-1],1:]
    line=line[line[:,1]>9.4]
    s=arc(line[None,:,:],1)[0]
    steps=np.linspace(0,s[-1],round(s[-1]*160))
    path=gaussian_filter1d(CubicSpline(s,line)(steps),10.,axis=0,mode='nearest')
    mask=p[:,1]>10.
    index=cKDTree(path)
    distance,at=index.query(p[mask])
    offset=np.sign(field.ravel()[mask])*distance
    uv[mask,0]=offset
    uv[mask,1]=steps[at]
    # Gently press where the double row brings the seam allowance
    # down against the sleeve. Leave the shared edge fixed.
    t=smooth(.002,.355,run.ravel()[mask]+.063)*smooth(13.1,16.4,p[mask,1])
    shape=-.039*bell(offset/.11)+.029*bell((offset-.219)/.197)
    w=t*shape
    p[mask]+=n[mask]*w[:,None]


def fleece_block(with_hood):
    """Both styles are dressed on this same body with the same sleeves.

    Return the cut edges in finished coordinates for attaching the stand.
    No rescaling of the garment between the two styles.
    """
    front=make_body(1)
    back=make_body(-1)
    sleeves=sew_body(front,back,with_hood)
    if with_hood:
        a,i=hood(front,back,1)
        b,j=hood(front,back,-1)
        # Join after the sections have settled onto their respective
        # shoulders. Carry the allowance to the centre of the back roll.
        centre=.5*(a[:,-1]+b[:,-1])
        a[:,-1]=b[:,-1]=centre
        right=fold_hood(a,i,1)
        left=fold_hood(b,j,-1)
        sew(right[1][:,-1],left[1][:,-1])
        sew(right[2][:,-1],left[2][:,-1])
        neck_tape(back)
    # Ease over the droop of the shoulder at the head of the sleeve.
    # Carry the surface normals through the same deformation.
    for p,n,uv,c,t in cloth:
        x,y,z=p.T
        dx=(abs(x)-shoulder)
        dy=y-cap
        width=np.sqrt(dx*dx+.024*z*z+.0033*dy*dy+.000054)
        h=-.288*np.exp(.764*dx-2.423*width-.86*dy*dy-.374*z*z)
        n[:,1]/=1.+h*(-.007996*dy/width-1.72*dy)
        n[:,0]-=n[:,1]*h*(.764-2.423*dx/width)*np.sign(x)
        n[:,2]-=n[:,1]*h*(-.05815*z/width-.748*z)
        n[:]=unit(n)
        y+=h
    arms = [j for pair in sleeves for j in pair]
    yoke = [0,1,*arms]
    for j in yoke:
        fair_shoulder(*cloth[j][:2])
    from studio_drape import relax_yoke
    relax_yoke(yoke)
    for j in arms:
        sleeve_seam(*cloth[j][:3])
    for i,j in sleeves:
        # The seam allowances meet at the sleeve meridian.
        for k in (0,1):
            a,b=[cloth[m][k].reshape(-1,97,3)[:,-1] for m in (i,j)]
            seam=.5*(a+b)
            a[:]=b[:]=seam if k==0 else unit(seam)
    return {f:(cloth[i][0].reshape(face[0].shape),
               cloth[2+i][0].reshape(-1,face[0].shape[1],3),
               face[5])
            for i,(face,f) in enumerate(((front,1),(back,-1)))}


def build():
    fleece_block(True)
    export_model(Path(sys.argv[1]),slug)


if __name__=='__main__':
    build()
