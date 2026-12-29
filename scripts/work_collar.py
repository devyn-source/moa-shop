"""Corduroy spread collar, roll line, neck binding and hanger for JKT101."""
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator as pchip
from studio_mesh import arc, bell, cloth, cos, grid, patch, pi, sin, smooth, unit, vec


def neckline(p, side, bodies):
    # The neck point is shared by the back, the two fronts and the
    # stand. Keep its original position on the pressed shoulder.
    centre=p.shape[1]//2
    m=np.arange(p.shape[1])-centre
    span=21
    ix=abs(m)
    x,y,z=np.moveaxis(p,-1,0)
    flat=np.array([0,1,4,8,12,16,18,19,20,21])
    seam=(bodies[1][0] if side<0 else p)[-1]
    anchor=seam[centre+span].copy()
    # Both layers roll round the same edge at the top of the shoulder.
    if side>0:
        marks=[[0.,23.112,3.49],[.19,23.20,3.484],[.76,23.55,3.458],
               [1.515,23.935,3.346],[2.25,24.23,3.054],[2.975,25.06,2.366],
               [3.284,25.928,1.728],[3.442,26.522,1.239],[3.556,27.067,.695],anchor]
    else:
        marks=[[0.,27.518,-2.213],[.18,27.514,-2.213],[.734,27.496,-2.19],
               [1.453,27.475,-2.143],[2.141,27.454,-2.021],[2.807,27.429,-1.723],
               [3.184,27.385,-1.359],[3.391,27.353,-1.046],[3.538,27.327,-.641],
               anchor]
    cut=pchip(flat,marks)(np.minimum(ix,span))
    cut[:,0]*=np.sign(m)
    # The underside of the shoulder and the outer seam are co-sewn.
    # Roll the two over the same mandrel then taper the change into
    # the undisturbed part of the shoulder.
    inside=ix<=span+4
    cut[ix>=span]=seam[ix>=span]
    sheet=p[-42:]
    top=sheet[-1].copy()
    d=np.arange(len(sheet))[::-1,None]
    heat=smooth(39.,1.,d)
    sheet[:,inside]+=heat[...,None]*(cut[inside]-top[inside])
    # Spread the ease across the top of the shoulder. Keep the neck
    # curve fixed while the bias falls smoothly onto the chest.
    a=(.538*smooth(33.,11.,d)*smooth(28.,20.,ix)*smooth(6.,15.,ix))[:,:,None]
    a[-1]=0
    for _ in range(74):
        shift=.354*(sheet[1:-1,2:]+sheet[1:-1,:-2])+.146*(sheet[2:,1:-1]+sheet[:-2,1:-1])
        strip=sheet[1:-1,1:-1]
        strip+=(shift-strip)*a[1:-1,1:-1]
    # Carry the final rows over the turn into the shared shoulder.
    a=np.arange(len(sheet))[::-1,None]
    zone=smooth(19.,6.,a)*smooth(4.,10.,ix)*smooth(30.,24.,ix)
    shoulder=smooth(18.,21.9,ix) if side>0 else smooth(15.,21.,ix)
    xoff=.0031*a-.000076*a*a
    yoff=a*(.058-.045*shoulder)+a*a*(.0007+.00155*shoulder)
    zoff=a*(.019+.112*shoulder)/(1.+.026*a)
    q=sheet[-1]+vec(np.sign(m)*xoff,-yoff,zoff*side)
    sheet+=zone[:,:,None]*(q-sheet)
    return p


def facing(p, lining, side):
    # Preserve the thickness of the turned facing through to the
    # opening. On the shoulder the lining curves below the shell.
    x,y,z=np.moveaxis(p,-1,0)
    t=smooth(21.78,24.89,y)*smooth(7.14,4.58,abs(x))
    spread=smooth(1.67,3.63,abs(x))
    pad=vec(-.029*np.sign(x)*spread,-.154*spread*smooth(25.14,27.31,y),
            -.182*side*smooth(0.,1.3,abs(z)))
    lining+=t[...,None]*(p+pad-lining)
    n=p.shape[1]//2
    return (p[-1,n-21:n+22].copy(),lining[-1,n-21:n+22].copy(),lining[-23:,n-21:n+22].copy())


def seam(profile,u):
    return CubicSpline(np.linspace(0.,1.,len(profile)),profile,bc_type='natural')(u)


def cut_neck(cuts,hand,index):
    start=21
    # Use the actual edges from the top of the body, in halves from
    # centre front, across the shoulder onto the back. Carry the grain
    # of the stand over the entire return.
    cols=np.arange(0,22)*hand+start
    front=cuts[1][index][cols]
    rear=cuts[-1][index][cols]
    return np.vstack((front,rear[-2::-1]))*[hand,1.,1.]


def grade(p,sub):
    t=np.arange(len(p),dtype=float)
    return vec(*(np.interp(sub,t,c) for c in p.T))


def between(a,b,t):
    return a+(b-a)*t[...,None]


def hermite(a,b,tangent,t):
    return between(a,b,t)+(t*t*(1.-t))[...,None]*(b-a-tangent)


def half_collar(cuts,hand):
    # The attachment seam travels around the room left for a neck.
    # Use a dense sampling across the points and the turn behind them.
    sub=np.linspace(0.,42.,169)
    s=pchip([0,1,5,10,15,18,20,21,23,26,30,36,42],
            [0,.022,.104,.201,.289,.349,.416,.477,.573,.682,.779,.894,1.])(sub)
    base=cut_neck(cuts,hand,1)
    front=grade(base,sub)
    hidden=grade(cut_neck(cuts,hand,0),sub)
    # At centre front the stand opens just above the zip.
    crest=seam([[.084,23.446,3.87],[1.388,24.543,3.62],[2.132,26.307,2.871],
               [2.421,28.415,1.536],[2.424,29.586,-.349],[2.147,29.663,-1.483],
               [1.133,29.697,-1.834],[0.,29.697,-1.938]],s)
    edge=seam([[2.48,21.442,3.991],[3.539,24.095,3.687],[4.237,26.845,2.627],
               [4.359,27.70,.167],[4.075,27.358,-1.615],[3.116,27.227,-2.478],
               [1.675,27.294,-2.659],[0.,27.297,-2.692]],s)
    for curve in (crest,edge):
        curve[-1,0]=0
        curve[-2,1:]=.75*curve[-1,1:]+.25*curve[-3,1:]
    # A rolled upper edge instead of an infinitely thin blade. The
    # grain runs from the facing to the outer lip in one sweep.
    tangent=unit(np.gradient(crest,axis=0))
    tangent[-1]=[-1.,0.,0.]
    upright=unit(unit(crest-front)+unit(crest-edge))
    out=unit(np.cross(tangent,upright))
    up=unit(np.cross(out,tangent))
    r=(.097+.079*smooth(.002,.253,s)+.028*bell((s-.596)/.127))[:,None]
    axis=crest-up*r
    inner=axis-r*out
    outer=axis+r*out
    # The inside is nearly straight at the neck. It bows gently at
    # the nape, then curls over the ridge and down to the points.
    a=np.linspace(0.,1.,31)[:,None]
    tau=np.minimum(1.12,1.26*np.linalg.norm(inner-front,axis=1))[:,None]
    stand=hermite(front,inner,up*tau,a)
    stand[...,1]+=.089*sin(pi*a)*smooth(.161,.03,s)
    theta=pi*np.linspace(-.5,.5,21)[:,None,None]
    rim=axis+r*out*sin(theta)+r*up*cos(theta)
    v=np.linspace(0.,1.,49)[:,None]
    leaf=hermite(edge,outer,1.59*up,1.-v)
    s=s[None,:]
    lift=.12+.051*sin(10*s)
    lift+=.072*bell((s-.201)/.155)
    puff=lift*sin(v*pi)**1.63
    leaf+=puff[...,None]*out
    top=np.concatenate([stand,rim[1:-1],leaf],axis=0)
    top[:,-1,0]=0
    # Follow the drape through the point and onto the underside.
    n=-unit(np.cross(np.gradient(top,axis=1),np.gradient(top,axis=0)))
    n[:,-1,0]=0.
    n=unit(n)
    hem=.109-.035*smooth(.91,1.,s)
    hem*=.392+.608*smooth(.0,.19,s)
    back=top-hem[...,None]*n
    roll=back[:len(stand)]
    roll[:]=between(roll,hidden+(stand-front),smooth(.84,.0,a))
    back[0]=hidden
    back[:,-1,0]=0
    top[...,0]*=hand
    back[...,0]*=hand
    # Lay the cords perpendicular to the roll. The crest and the
    # two layers meet at the same phase on the back seam.
    col=unit(np.gradient(top,axis=0))
    run=np.diff(top,axis=1)
    cord=np.linalg.norm(np.cross(run,unit(col[:,1:]+col[:,:-1])),axis=2)
    back_run=cord[8:30].mean(axis=0)
    outer_run=cord[68:97].mean(axis=0)
    a=smooth(.26,.68,s[0,1:])
    segment=.079*cord[38:50].mean(axis=0)+(.914-.75*a)*outer_run+(.007+.75*a)*back_run
    run=np.r_[0.,np.cumsum(segment)]
    wales=11.43
    run *= (round(run[-1]*wales)+.5)/(run[-1]*wales)
    width=arc(top,0)
    uv=vec(run,3.-width[-1:]+width)
    patch(top,64,1.,uv,flip=hand==1)
    patch(back,64,.61,uv,flip=hand==-1)
    # Continue the upper surface around the compressed edge. The
    # leading and trailing turns share a softly rounded corner.
    corner=unit(.89*(top[-1,0]-top[-2,0])+.61*(top[-1,0]-top[-1,1]))
    for side in (False,True):
        upper,lower,marks=(g[:,0] if side else g[-1] for g in (top,back,uv))
        half=(upper-lower)*.5
        mid=(upper+lower)*.5
        ray=unit(np.cross(half,np.gradient(upper,axis=0)))
        aim=top[:,0]-top[:,1] if side else top[-1]-top[-2]
        ray*=np.sign((ray*aim).sum(axis=1,keepdims=True))
        ray[-1 if side else 0]=corner
        rounding=np.linalg.norm(half,axis=1,keepdims=True)
        if side:
            rounding*=smooth(0.,.032,np.arange(len(mid))[:,None]/len(mid))
        t=np.linspace(0.,pi,9)[:,None,None]
        edge=mid+half*cos(t)+.758*rounding*ray*sin(t)
        turn=np.broadcast_to(marks,(*edge.shape[:2],2)).copy()
        turn[...,int(not side)]+=np.squeeze(.758*rounding*sin(t),2)*(-1. if side else 1.)
        patch(edge,64,.85,turn,flip=bool(hand==1))
        faces=cloth[-1]
        expected=np.mean(np.sum(faces[1].reshape(edge.shape)[0]*half,axis=1))
        if expected<0.:
            faces[1][:]*=-1.
            faces[-1][:]=faces[-1][:,::-1]


def neck_tape(cuts):
    # Use the lengths down the inside of the actual back. The tape
    # turns under into the lining on the two short ends and the foot.
    wall=cuts[-1][2][::-1,3:-3]
    normal=unit(np.cross(np.gradient(wall,axis=0),np.gradient(wall,axis=1)))
    length=arc(wall,0)
    d=np.r_[0.,.01,.023,.041,.058,.086,.132,np.linspace(.172,.732,13),.781,.811,.833,.843,.847,.842,.831]
    roll=np.interp(d,[0.,.023,.041,.058,.086,.156,.51,.701,.781,.811,.833,.843,.847],
                   [0.,.032,.046,.052,.051,.056,.05,.047,.041,.046,.044,.036,.024])
    roll[-2:]=[.019,.013]
    out=[]
    for x in range(wall.shape[1]):
        t=np.interp(d,length[:,x],np.arange(len(wall)))
        k=grade(normal[:,x],t)
        turn=.58+.42*smooth(0.,2.38,min(x,wall.shape[1]-1-x))
        pad=roll*turn+.004*smooth(0.,.14,d)+.0038*sin(6*x/3.1+d)*sin(pi*d/.847)
        out.append(grade(wall[:,x],t)+pad[:,None]*k)
    strip=np.stack(out,axis=1)
    patch(strip,92,.75,vec(arc(strip,1),d[:,None]),flip=True)


def hanger(cuts):
    # One folded piece of canvas with both cut ends caught in the
    # stand seam. Curve the centre away from the neck so the inside
    # of the loop is visible, even from a shallow camera angle.
    anchors=cuts[-1][1]
    z=np.interp([-.239,.229],anchors[:,0],anchors[:,2])
    path=[[-.239,27.475,z[0]+.054],[-.24,27.379,-1.922],[-.237,27.113,-1.885],
          [-.244,26.811,-1.844],[-.254,26.484,-1.808],[-.23,26.308,-1.766],
          [-.146,26.215,-1.716],[-.012,26.183,-1.694],[.116,26.219,-1.72],
          [.21,26.306,-1.76],[.235,26.48,-1.809],[.218,26.836,-1.856],
          [.225,27.144,-1.916],[.23,27.365,-1.932],[.229,27.475,z[1]+.054]]
    lengths=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(path,axis=0),axis=1))]
    spine=CubicSpline(lengths,path,bc_type='natural')
    t=np.linspace(0.,lengths[-1],103)
    line=spine(t)
    run=unit(spine(t,1))
    across=unit(np.cross(np.array([0.,0.,1.]),run))
    normal=unit(np.cross(run,across))
    h=bell((t-.505*lengths[-1])/.367)
    f=smooth(.028,.51,np.minimum(t,lengths[-1]-t))
    tilt=1.464*bell((t-.508*lengths[-1])/.577) + .108*np.sin(5.*t)*f
    lift=sin(tilt)[:,None]*across+cos(tilt)[:,None]*normal
    span=unit(np.cross(lift,run))
    # The short return at the bottom compresses the inside selvedge.
    extent=(.195-.017*h+.009*sin(3.*t))[:,None]
    angle=np.linspace(0.,2.*pi,43)[None,:]
    def pressed(x):return np.sign(x)*abs(x)**.477
    x=extent*pressed(-cos(angle))
    thick=(.011+.008*smooth(0.,.188,np.minimum(t,lengths[-1]-t)))[:,None]
    y=thick*pressed(sin(angle))-.014*(x/extent)**2+.009*sin(x*22.+2.*t[:,None])
    y+=.006*bell((x/extent+.3)/.24)
    y=thick*pressed(sin(angle))+(y-thick*pressed(sin(angle)))*.93*f[:,None]+.008*(1.-f[:,None])
    hoop=line[:,None]+x[...,None]*span[:,None]+y[...,None]*lift[:,None]
    # Press the top edge into the seam before the tape springs out.
    for row in (0,-1):
        back=np.interp(hoop[row,:,0],anchors[:,0],anchors[:,2])
        hoop[row,:,2]=back+.047+.012*pressed(sin(angle))
        hoop[row,:,1]=np.interp(hoop[row,:,0],anchors[:,0],anchors[:,1])-.016
    edge=np.r_[1:5,-4:0]
    dx=hoop[edge,:,0]
    ramp=smooth(0.,.114,27.511-hoop[edge,:,1])
    min_z=np.interp(dx,anchors[:,0],anchors[:,2])+.056+.015*ramp
    overlap=min_z-hoop[edge,:,2]
    hoop[edge,:,2]+=.5*(np.hypot(.004,overlap)+overlap)
    patch(hoop,112,.78,vec(x/extent*.20,t[:,None]),wrap=True,flip=True)


def build(cuts,bodies):
    for hand in (-1,1):
        half_collar(cuts,hand)
    neck_tape(cuts)
    hanger(cuts)
