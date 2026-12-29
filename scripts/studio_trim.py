"""Form the rib of a cuff or waistband from its two cut pieces."""
import numpy as np
from scipy.ndimage import gaussian_filter1d
from studio_mesh import arc, cloth, patch, pi, unit, vec


def _grid(panel):
    w=int(panel[4][0].max())
    return [data.reshape(-1,w,data.shape[-1]) for data in panel[:3]]


def _wales(sheet, count):
    # The loaded courses can be up to 50% wider than the wrist opening.
    # Transfer one count around the entire fold. A wale can curve with
    # the gathers, but never jump from one stitch to the next.
    step=np.linalg.norm(np.diff(sheet,axis=1),axis=-1)
    lengths=step.sum(axis=1)
    pitch=step/lengths[:,None]
    centre=np.sin(np.linspace(0.,pi,len(sheet)))**2
    relaxed=np.average(pitch,axis=0,weights=centre)
    pitch=.84*relaxed+.16*gaussian_filter1d(pitch,1.84,axis=0,mode='nearest')
    pitch=gaussian_filter1d(pitch,.67,axis=1)
    return np.cumsum(np.pad(pitch,((0,0),(1,0))),axis=1)*count


def rib_pair(front,back,gauge,*,bottom=-1,radius=.072):
    """Closed rib. Both edges share positions, normals and stitch phase.

    'bottom' is the free row, not the sewn edge. Work in world inches
    so the cloth does not thin on the back of a posed sleeve.
    """
    grids=[_grid(panel) for panel in (front,back)]
    ends=[(p[bottom],n[bottom]) for p,n,_ in grids]
    steps=np.array([np.linalg.norm(np.diff(p,axis=1),axis=-1).sum(axis=1)
                    for p,n,uv in grids])
    length=np.median(steps)
    arm=length<10.
    # Match a pair of needles on each side of the centre front.
    count=2*round(.5*length*gauge)
    for p,n,uv in grids:
        uv[...,0]=(_wales(p,count)-count/2.)/gauge

    for k in [0,-1]:
        a,b=[n[:,k] for p,n,uv in grids]
        a[:]=b[:]=unit(a+b)
    # Fit the edge in a single pass over both faces. A near-zero radius
    # on one side of the seam used to collapse the last course to a point.
    loop=np.concatenate((ends[0][0],ends[1][0][-2:0:-1]))
    normal=np.concatenate((ends[0][1],ends[1][1][-2:0:-1]))
    def relax(v,amount):
        even=np.stack([np.interp(uniform,d,x,period=total) for x in v.T],axis=1)
        z=gaussian_filter1d(even,amount*len(uniform)/total,axis=0,mode='wrap')
        return np.stack([np.interp(d,uniform,x,period=total) for x in z.T],axis=1)
    steps=np.linalg.norm(np.roll(loop,-1,axis=0)-loop,axis=1)
    total=steps.sum()
    d=np.r_[0.,np.cumsum(steps[:-1])]
    uniform=np.linspace(0.,total,int(96*total),endpoint=False)
    # Work in distance travelled, including the small cluster of
    # points where the zip guard meets the rib on the duck jacket.
    ahead=(np.roll(loop,-1,axis=0)-loop)/np.maximum(steps,1.e-9)[:,None]
    tangent=unit(relax(ahead+np.roll(ahead,1,axis=0),.106))
    normal=unit(relax(normal,.107))
    outward=unit(np.cross(tangent,normal))
    outward*=(-1 if np.mean(outward[:,1])>0 else 1)
    n=unit(normal-outward*np.sum(normal*outward,axis=-1,keepdims=True))
    angle=np.linspace(0,pi,14)[:,None,None]
    hem=loop-radius*(1.-np.cos(angle))*n+radius*np.sin(angle)*outward
    # Continue along the inside. Cotton is compressed at the very edge,
    # then relaxes as it turns up into the darker interior.
    d=np.linspace(.036,.486 if arm else .322,9)[:,None,None]
    foot=hem[-1:]-d*outward-.029*np.sin(d*5.04)*n
    roll=np.concatenate([hem,foot])
    cols=len(ends[0][0])
    for i,(panel,grid) in enumerate(zip((front,back),grids)):
        p,norm,uv=grid
        ids=np.arange(cols) if i==0 else np.arange(0,-cols,-1)
        q=roll[:,ids]
        x=uv[bottom,:,0]
        turn=arc(q,0)
        # Positive distances around the rolled section are measured
        # from its visible edge. The darkening is confined to the inside.
        amount=.61+.36*np.exp(-((turn-.026)/.162)**2)
        flip=panel[4][0,0]!=0
        patch(q,13,amount,vec(x,turn),flip=flip if bottom==-1 else not flip)
        heading=_grid(cloth[-1])[1]
        norm[bottom]=heading[0]=unit(norm[bottom]+heading[0])
    front_n,back_n=[_grid(m)[1] for m in cloth[-2:]]
    for k in [0,-1]:
        front_n[:,k]=back_n[:,k]=unit(front_n[:,k]+back_n[:,k])


def sleeve_join(panel):
    """Measure from the joined line on the posed upper sleeve.

    Distance travelled in successive rows changes quickly as the sleeve
    turns. Locate the sewing line on the surface once. Project the narrow
    allowance to it so stitch length and seam width follow the same curve.
    """
    p,_,uv=_grid(panel)
    if uv[0,0,1]>uv[-1,0,1]:
        p,uv=p[::-1],uv[::-1]
    d=uv[...,1]
    i=(d<0).sum(axis=0)
    j=np.arange(len(i))
    a,b=p[i-1,j],p[i,j]
    t=d[i,j]/(d[i,j]-d[i-1,j])
    path=(a-b)*t[:,None]+b
    path=path[::-1]
    run=arc(path[None],1)[0]
    ds=np.diff(run)
    tangent=np.diff(path,axis=0)/np.maximum(1.e-8,ds[:,None])
    # Blend tangents from neighbouring segments so nearest-point
    # projection stays continuous over the rounded sleeve head.
    direction=unit(gaussian_filter1d(tangent,1.35,axis=0,mode='nearest'))
    centre=.5*(path[1:]+path[:-1])
    band=abs(d)<1.02
    offset=p[band,None,:]-centre
    along=np.sum(offset*direction,axis=-1)
    nearest=np.clip(along,-.5*ds,.5*ds)
    r=offset-nearest[...,None]*direction
    dist=np.sum(r*r,axis=-1)
    pick=dist.argmin(axis=-1)
    k=np.arange(len(pick))
    delta=offset[k,pick]
    advance=along[k,pick]
    across=np.linalg.norm(delta-advance[:,None]*direction[pick],axis=-1)
    u=run[pick]+.5*ds[pick]+advance
    v=across*np.sign(d[band])
    # Beyond the seam allowance keep the earlier registration for the
    # yoke, which is continued from the body on the canvas style.
    fade=np.clip((abs(d[band])-.44)/.58,0.,1.)
    weight=1.-fade**2*(3.-2.*fade)
    uv[band]+=(np.stack((u,v),axis=1)-uv[band])*weight[:,None]
