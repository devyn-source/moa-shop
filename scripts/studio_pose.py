"""Fit the display surface to the approved views in a temporary build.
The original fabric positions are retained separately for inch-based artwork.
"""
from scipy.interpolate import PchipInterpolator
from pathlib import Path
import sys,ctypes as ct

import numpy as np
from studio_capture import study,ramp
from studio_landmarks import front,both
from scipy.ndimage import (label,binary_fill_holes,gaussian_filter, map_coordinates, maximum_filter1d,
                           binary_erosion, distance_transform_edt, gaussian_filter1d)
from scipy.spatial import cKDTree
from scipy.interpolate import RBFInterpolator
from time import time
import json
root=Path('cache')
render = ct.CDLL('./field.so').render
ptr=ct.c_void_p
render.argtypes=[ptr,ct.c_int,ct.c_int,ptr,ptr,ct.c_int]
render.restype=None
def cast(xyz,faces,w,h,factor=1):
    z=np.full((h*factor,w*factor),-1000,dtype=np.float32)
    p=np.ascontiguousarray(xyz,np.float64)
    if factor!=1:
        p=p.copy()
        p[:,:2]*=factor
    render(z.ctypes.data,w*factor,h*factor,p.ctypes.data,faces.ctypes.data,len(faces))
    return z
def prep(k):
    p=np.fromfile(root/(k+'-p'),'<f8').reshape(-1,9)
    faces=np.fromfile(root/(k+'-f'),'<u4')
    img=study(root/k)
    mask=img[:,:,3]>126 if k!='QZP101' else img[:,:,0]<142
    lab,num=label(mask)
    if num>1:
        sizes=np.bincount(lab.ravel());sizes[0]=0;mask=sizes[lab]>=80
    xyz=p[:,:3];orig=xyz[p[:,6]>=0]
    center=.5*(orig.max(0)+orig.min(0))
    e=np.deg2rad(6. if k=='BNI101' else 0.)
    c=np.cos(e);s=np.sin(e)
    rot=np.array([[1,0,0],[0,-c,s],[0,s,c]])
    scale=1000/(1.12*max(np.ptp(orig[:,0]),np.ptp(orig[:,1])*c+np.ptp(orig[:,2])*s))
    proj=(xyz-center)@rot*scale+np.array([500.,500.,0.])
    return p,faces,mask,proj,rot,center,scale
def outline(mask):
    # Sample the pixel interfaces, not the inside row of the silhouette.
    r,c=np.nonzero(mask[1:]!=mask[:-1]); a=np.c_[c,r+.5]
    r,c=np.nonzero(mask[:,1:]!=mask[:,:-1]);return np.vstack([a,np.c_[c+.5,r]])
def samplegrid(g,x,y,step):
    return np.stack([map_coordinates(q,(y/step,x/step),order=3,mode="nearest") for q in g],1)

def guide(k,p,q):
    points=np.array(front[k],float)
    if k=='QZP101':
        points=np.array(front[k]+both(609,[
            (352,159,480,144),(359,181,492,186),(402,229,524,243),
            (422,107,534,132),(444,137,552,176),(490,179,599,211),
            (500,255,611,286),(500,365,611,462),(500,383,611,482),
            (192,237,306,247),(211,272,319,298),(232,370,330,442),
            (239,553,311,690),(223,737,277,966)]),float)
    # Keep the centre front straight through the placket and pull.
    rbf=RBFInterpolator(points[:,:2],points[:,2:],smoothing=365.)
    grid=np.stack(np.meshgrid(*[np.linspace(0,1000,251)]*2),-1)
    a=rbf(grid.reshape(-1,2)).T.reshape(2,251,251)
    u,v=samplegrid(a,q[:,0],q[:,1],4.).T
    left=q[:,0]<500
    side=np.where(left,1.,-1.)
    x=abs(q[:,0]-500)
    arm=p[:,6]==(8 if k=='TKJ101' else 32)
    if k in ('QZP101','HDY101','HJK101'):
        # Work the inside of each sleeve towards the hip in three dimensions.
        # The forearm travels behind the bottom rib and clears its edge at the cuff.
        a=arm|(np.isin(p[:,6],[12,13]) & (x>(301 if k=='QZP101' else 252)))
        if k=='QZP101':
            arc=PchipInterpolator([820,930,990,1041,1060,1102,1140,1170,1220],[0,7,14,23,26,20,10,0,-3])
            pull=arc(np.clip(v,820,1220))*np.where(left,1.,1.34)
            u+=a*side*pull*ramp(486,322,abs(u-610))
            u-=7.9*(~a)*(~left)*ramp(835,980,v)*ramp(60,270,x)
            u+=ramp(46,11,x)*(611-u+(q[:,0]-500)*1.18)*ramp(500,377,v)
        if k=='HJK101':
            pull=PchipInterpolator([882,1012,1058,1090,1138,1190,1230],[0,0,4,11,17,12,8])
            u+=a*side*pull(np.clip(v,882,1230))*np.where(left,.92,1.67)*ramp(488,323,abs(u-610))
            u-=14.5*(~a)*(~left)*ramp(878,1114,v)*ramp(124,255,x)
    if k=='TKJ101':
        u+=arm*side*ramp(448,316,abs(u-610))*ramp(806,995,v)*ramp(1165,1045,v)*np.where(left,5,13)
    if k=='TEE101':
        u+=ramp(526,711,v)*ramp(932,740,v)*ramp(530,350,u)*ramp(150,294,u)*7
    return np.c_[u,v]

def vectors(a,b):
    # Both directions matter. A shoulder without support in the original
    # surface must be pulled out as well as excess material brought in.
    d,ix=cKDTree(b).query(a)
    return b[ix]-a
def register(first,f,mask):
    h,w=mask.shape
    target=outline(mask)
    uv=first[:,:2].copy()
    spacing=2.
    yy,xx=np.mgrid[0:h+4:spacing,0:w+4:spacing]
    delta=np.zeros((2,*yy.shape))
    def apply(UV):
        return UV+samplegrid(delta,*UV.T,spacing)
    # Trace the actual mesh boundary between successive collar, shoulder,
    # cuff and body fits. Extend normal movement smoothly across the panels.
    projection=first.copy()
    for i,radius in enumerate([47,32,24,18,13,9,7,5.5,4.1,3.4,2.7]):
        if i in (0,3,6,8,10):
            if i:
                for j in range(2):
                    projection[:,j]=uv[:,j]+map_coordinates(delta[j],(uv[:,1]/spacing,uv[:,0]/spacing),order=1)
            factor=2 if i>=6 else 1
            surface=cast(projection,f,w,h,factor)
            border=outline(surface>-999)/factor
            # Coordinates at the beginning of this step.
            seed=border.copy()
            for t in range(5):
                seed+=border-apply(seed)
        border=apply(seed)
        a=vectors(border,target)
        b=vectors(target,border)
        loc=np.vstack([border,target+b])
        diff=np.vstack([a,-b])
        size=np.linalg.norm(diff,axis=1)
        # Limit per-step strain and ignore shadows shorter than one mesh edge.
        gain=np.minimum(1.,radius*.43/np.maximum(size,1.e-5))
        diff*=gain[:,None]
        weight=np.minimum(1.,(radius*1.2/(size+.01))**2)
        step=max(1.,radius*.36)
        ht=int(h/step)+6
        wd=int(w/step)+6
        x0,y0=(loc/step).T
        a=np.floor(x0).astype(int);b=np.floor(y0).astype(int)
        u=x0-a;v=y0-b
        grid0=np.zeros((3,ht*wd))
        for dx,dy,factor in [(0,0,(1-u)*(1-v)),(1,0,u*(1-v)),(0,1,(1-u)*v),(1,1,u*v)]:
            ix=wd*(b+dy)+a+dx
            for j,wgt in enumerate([diff[:,0],diff[:,1],np.ones_like(u)]):
                grid0[j]+=np.bincount(ix,weights=weight*wgt*factor,minlength=ht*wd)
        filtered=gaussian_filter(grid0.reshape(3,ht,wd),(0,radius/step,radius/step))
        shift=filtered[:2]/(filtered[2:]+.025*step)
        # Compose the small displacements in their local coordinate frames.
        pts=((yy+delta[1])/step,(xx+delta[0])/step)
        for j in range(2):
            delta[j]+=.963*map_coordinates(shift[j],pts,order=3)
    return apply(uv)

def normals(xyz,f,base,q):
    # Rotate the authored split normals with each piece, preserving the
    # separate crease at the lip of a pocket and its interior face.
    tri=f.reshape(-1,3)
    def frame(p):
        a,b,c=(p[tri[:,j]] for j in range(3))
        n=np.cross(b-a,c-a)
        vert=np.stack([np.bincount(f,np.repeat(r,3),minlength=len(p)) for r in n.T],axis=1)
        return unit(vert)
    def unit(a):return a/np.maximum(1.e-12,np.linalg.norm(a,axis=1)[:,None])
    before=frame(xyz)
    after=frame(q)
    axis=np.cross(before,after)
    cos=np.sum(before*after,axis=1)
    axis[cos<0]=0
    d=np.cross(axis,base)
    return unit(base+d+np.cross(axis,d)/np.maximum(.025,1.+cos[:,None]))

def pose(k):
    t=time()
    p,f,mask,q,rot,center,s=prep(k)
    mask=binary_fill_holes(mask)
    h,w=mask.shape
    u,v=guide(k,p,q).T
    first=np.c_[u,v,q[:,2]]
    u,v=register(first,f,mask).T
    y,x=np.where(mask)
    # Keep the same size-M garment block under the two fleece presentations.
    # The camera in the source pictures has a different magnification.
    magnification={'QZP101':34.5,'HDY101':35.45}.get(k,(y.max()-y.min()+1)/np.ptp(q[:,1])*s)
    display=np.c_[u,v,q[:,2]]
    # Forearm and stand depth follow the new three-dimensional shoulder pitch.
    # Use a connected deformation through the full thickness of the fabric.
    z=q[:,2]/s
    xlen=np.abs(q[:,0]-500.)
    wrist=ramp(435,778,q[:,1])*ramp(208,319,xlen)
    if k=='QZP101':
        z=z*(1.-.125*ramp(228,88,q[:,1])-.061*wrist)
        z-=.273*wrist
        z+=.043*np.exp(-((v-382-.59*(np.minimum(u,1218-u)-246))/5.1)**2)*ramp(345,268,np.minimum(u,1218-u))*ramp(.12,1.6,z)
    elif k=='HDY101':
        z=z*(1.+.065*wrist)-.145*wrist
    elif k=='HJK101':
        z-=.218*wrist
    elif k=='TEE102':
        z*=1.-.064*ramp(247,401,xlen)
    # A new reference centre is more useful than reusing a centre shifted
    # by the unequal fall of a left or right cuff.
    mx=(u.min()+u.max())*.5;my=(v.min()+v.max())*.5
    offset=np.c_[(u-mx)/magnification,(v-my)/magnification,z]
    xyz=offset@rot+center
    normal=normals(p[:,:3],f,p[:,3:6],xyz)
    display[:,2]=z
    depth=cast(display,f,w,h,2)
    a,b=2*u,2*v
    near=np.minimum.reduce([depth[np.asarray(b,int)+dy,np.asarray(a,int)+dx] for dx in (0,1) for dy in (0,1)])
    # Occlusion separates overlapping fronts and restrains transfer at
    # the turned edge. Each visible texel stays on its physical face.
    incidence=(normal@rot)[:,2]
    vis=ramp(.135,.024,near-z)*ramp(.04,.52,np.abs(incidence))
    backing=ramp(.59,.17,vis)*p[:,7]*ramp(.14,-.28,incidence)
    blend=np.maximum(vis,backing)
    atlas=np.c_[(u+.5)/w,1.-(v+.5)/h,blend,p[:,8]]
    out=np.c_[xyz,normal,atlas]
    assert np.all(np.isfinite(out))
    out.astype('<f8').tofile(root/(k+'-out'))
    m=cast(display,f,w,h)>-999
    d=cKDTree(outline(mask)).query(outline(m))[0]
    err=100*(m!=mask).sum()/(m|mask).sum()
    print(k,'shape overlap %.3f%%'%(100-err),'contour err',np.round(np.percentile(d,[50,90,99,100]),1),'time %.1fs'%(time()-t),flush=True)

def untuck(k):
    p,f,m,q,*_=prep(k)
    path=root/(k+'-out')
    data=np.fromfile(path,'<f8').reshape(-1,10)
    t=f.reshape(-1,3)
    normals=data[:,3:6]
    def unit(n): return n/np.maximum(1.e-16,np.linalg.norm(n,axis=1)[:,None])
    norm=unit(normals[t].sum(1))
    xyz=data[:,:3]
    base=xyz.copy()
    # Enforce a non-negative signed area at the near-degenerate sleeve
    # cap triangles. Move the few affected stitches as little as possible.
    for i in range(84):
        pts=xyz[t];u=pts[:,1]-pts[:,0];v=pts[:,2]-pts[:,0]
        vec=np.cross(u,v)
        area=np.linalg.norm(vec,axis=1)
        dot=(vec*norm).sum(1)
        diff=.121*area-dot
        bad=diff>0
        if not i:
            print(k,'bad',np.sum(dot<0),'shallow',np.sum(bad),end=' ')
            keys,inv=np.unique(p[:,:3],axis=0,return_inverse=True)
            inv=inv.ravel()
        if not np.any(bad):break
        if i==0:
            watch=np.isin(inv[t],inv[t[bad]]).any(1)
            t=t[watch];norm=norm[watch];continue
        a=pts[bad]
        correction=np.cross(a[:,[1,2,0]]-a[:,[2,0,1]],norm[bad,None])
        correction*=(1.25*diff[bad]/np.maximum(1.e-14,(correction**2).sum((1,2))))[:,None,None]
        ids=inv[t[bad]].ravel()
        ii=np.unique(ids)
        change=np.zeros_like(keys)
        np.add.at(change,ids,correction.reshape(-1,3))
        change[ii]/=np.bincount(ids)[ii,None]
        xyz+=change[inv]
    print('after',np.sum(dot<0),'max shift',np.linalg.norm(xyz-base,axis=1).max().round(5))
    data.tofile(path)

def profile(k):
 im=study(root/(k[:3]+'profile'))
 mask=im[:,:,3]>126
 if k=='HJK101':
  mask&=(im[:,:,2]<182)|((im[:,:,0].astype(float)-im[:,:,2])>19)
 lab,n=label(mask);mask=lab==(np.bincount(lab.ravel())[1:].argmax()+1)
 y,x=np.where(mask)
 return mask, (y.min(),y.max())

views={'QZP101':(69.2,.49372),'HDY101':(72.2,.482427),'TKJ101':(68.6,.49887),'JKT101':(68.6,.493733),'HJK101':(67.7,.497734)}
def offset(k,xyz,part):
    mask,(top,bottom)=profile(k)
    h,w=mask.shape
    angle,origin=views[k]
    a=np.deg2rad(angle)
    c,s=np.cos(a),np.sin(a)
    b=xyz[part>=0]
    x,y,z=(xyz-.5*(b.max(0)+b.min(0))).T
    px=(bottom-top)/np.ptp(y)
    return np.c_[(x*c+z*s)*px+(origin*w-.5),top+(max(y)-y)*px,z*c-x*s],px,c,s,mask
def box(x):
    return x.min(0),x.max(0)
def outline_rows(mask):
    lo,hi=box(np.nonzero(mask)[0])
    return np.c_[mask.argmax(1),mask.shape[1]-1-mask[:,::-1].argmax(1)].astype(float),lo,hi
def depth(k):
    p,f,_,*_=prep(k)
    part=p[:,6]
    data=np.fromfile('cache/'+k+'-out','<f8').reshape(-1,10)
    orig=data[:,:3].copy()
    xyz=data[:,:3]
    near=xyz[:,0]<0
    arm=part==(8 if k=='TKJ101' else 32)
    pr,px,c,s,m=offset(k,xyz,part)
    h,w=m.shape
    tgt,lo,hi=outline_rows(m)
    height=np.clip((pr[:,1]-lo)/(hi-lo),0,1)
    # Press the bulky mid-sleeve back, and ease open the rib at the end.
    x,y,z=xyz.T
    idle=ramp(.86,.964,height)
    wide=ramp(7.7,11.6,abs(x))
    if k in ('QZP101','HDY101'):
        z+=wide*idle*(z*.49+.27)
        z-=wide*ramp(.3,.59,height)*ramp(.82,.59,height)*.36
    elif k=='JKT101':
        z+=wide*idle*(z*.28)
    elif k=='TKJ101':
        z+=wide*ramp(.69,.936,height)*.56
    start=xyz.copy()
    new=xyz.copy()
    for it,r in enumerate([39,22,14,10,8]):
        pr,px,c,s,m=offset(k,new,part)
        model=cast(pr,f,w,h)>-900
        bounds,aa,bb=outline_rows(model)
        # Register the outside of the sleeve, body and collar using
        # depth alone. Protect loose cords and rows with no cloth.
        dist=np.where((m.any(1)&model.any(1))[:,None],tgt-bounds,0.)
        v=np.arange(h)
        gate=ramp(lo,lo+17,v)*ramp(hi,hi-13,v)
        gate*=ramp(70,183,np.ptp(tgt,axis=1))
        if k=='TKJ101':gate*=ramp(hi-9,hi-119,v)
        if k=='JKT101':gate*=ramp(hi-7,hi-97,v)
        delta=np.clip(dist,-r*.89,r*.89)
        delta=gaussian_filter1d(delta*gate[:,None],r,axis=0)
        # Displace every layer by one continuous field with a wide falloff.
        u=pr[:,0]
        rows=pr[:,1]
        du=0
        for j in range(2):
            keep=np.where((bounds[:,1]-bounds[:,0]>180.)&(v>lo+17)&(v<hi-20))[0]
            path=np.interp(v,keep,bounds[keep,j])
            lim=np.interp(rows,v,gaussian_filter1d(path,max(20,r)))
            dx=np.interp(rows,v,gaussian_filter1d(delta[:,j],18))
            du+=dx*np.exp(-((u-lim)/(r*1.67+51.))**2)
        delta0=du/(s*px)*.784
        new[:,2]=start[:,2]+np.clip(new[:,2]+delta0-start[:,2],-1.13,1.13)
    new[:,2]=orig[:,2]+1.7*np.tanh((new[:,2]-orig[:,2])/1.7)
    data[:,3:6]=normals(orig,f,data[:,3:6],new)
    data[:,:3]=new
    print(k,'depth change (in)',np.round(np.percentile(new[:,2]-orig[:,2],[0,5,50,95,100]),2))
    data.tofile('cache/'+k+'-out')

def ease_canvas_back(k):
    """Keep the front pocket shaping and zip turn-out off the back of the jacket."""
    p=np.fromfile(root/(k+'-p'),'<f8').reshape(-1,9)
    f=np.fromfile(root/(k+'-f'),'<u4')
    data=np.fromfile(root/(k+'-out'),'<f8').reshape(-1,10)
    orig=data[:,:3].copy()
    new=orig.copy()
    x,y,z=orig.T
    part=p[:,6]

    # Read the two back side seams in horizontal slices below the armholes.
    # Match their general sweep without mirroring either panel's folds. Move
    # the inside of the sleeve with the seam, fading out before the elbow.
    def envelope(height,width,mask,lo,hi,step,sigma,radius):
        grid=np.arange(lo,hi+step*.5,step)
        rows=np.rint((height[mask]-lo)/step).astype(int)
        keep=(rows>=0)&(rows<len(grid))
        ext=np.full_like(grid,-np.inf)
        np.maximum.at(ext,rows[keep],width[mask][keep])
        # Some sections of the fold have a coarser pitch than the body.
        # Sample across adjacent columns so they do not imprint a sawtooth.
        ext=maximum_filter1d(ext,2*round(radius/step)+1)
        ok=np.isfinite(ext)
        return grid,gaussian_filter1d(np.interp(grid,grid[ok],ext[ok]),sigma/step)
    back=(part==0)&(z< -1.8)
    h,right=envelope(y,-x,back,2.,21.,.06,.72,.12)
    _,left=envelope(y,x,back,2.,21.,.06,.16,.12)
    ease=np.interp(y,h,right-left)*ramp(21.,16.,y)
    new[:,0]+=ease*ramp(5.,9.45,x)*ramp(14.,10.65,x)*ramp(.1,-2.85,z)

    # Continuous turned rib at the back. Keep the turned edge and its
    # underside together, easing up to the seam at the bottom of the body.
    rib=np.isin(part,[12,13])&(z<-1.8)&(abs(x)<10)
    u,hem=envelope(x,-y,rib,-9.5,9.5,.04,.095,.16)
    line=-.535+.021*np.sin(.96*u+1.)+.015*np.sin(2.6*u)+.037*(u/9.5)**2
    rear=ramp(-.12,-2.72,z)*ramp(10.48,9.18,abs(x))
    # The zip facing compresses the front rib courses. Let the rear band
    # recover its original stitch spacing and blend into the lower back.
    new[:,0]+=(p[:,0]-x)*rear*ramp(8.7,6.1,abs(x))*ramp(6.8,2.,y)
    new[:,1]+=rear*(np.interp(x,u,line+hem)*ramp(1.62,-.12,y)
                    -.17*np.exp(-(x/6.3)**2)*ramp(.2,1.56,y)*ramp(4.,2.,y))

    # Reduce the pull of the stop on the central rib. Preserve the folded
    # edge by applying the same offset to the underside along each wale.
    band=rib&(part==12)&(abs(x)<7.5)
    i=np.rint((x[band]+7.5)*12).astype(int)
    j=np.rint((y[band]+.6)*12).astype(int)
    weights=np.zeros((35,181))
    depthsum=np.zeros_like(weights)
    np.add.at(weights,(j,i),1.)
    np.add.at(depthsum,(j,i),z[band])
    def surface(sigma):
        return gaussian_filter(depthsum,sigma)/np.maximum(1e-9,gaussian_filter(weights,sigma))
    press=surface((1.2,9.))-surface((1.2,1.))
    delta=map_coordinates(press,[(np.maximum(y,-.13)+.6)*12,(x+7.5)*12],order=1,mode='nearest')
    new[:,2]+=.89*delta*rear*ramp(5.7,2.1,abs(x))*ramp(1.95,1.43,y)
    data[:,3:6]=normals(orig,f,data[:,3:6],new)
    data[:,:3]=new
    data.tofile(root/(k+'-out'))

def register_angle(k):
    p,f,_,*_=prep(k)
    part=p[:,6]
    data=np.fromfile('cache/'+k+'-out','<f8').reshape(-1,10)
    pr,px,c,s,m=offset(k,data[:,:3],part)
    h,w=m.shape
    screen=cast(pr,f,w,h,2)
    visible=screen[::2,::2]>-999
    u,v,z=pr.T
    a,b=np.floor(2*u).astype(int),np.floor(2*v).astype(int)
    depth=np.minimum.reduce([screen[b+dy,a+dx] for dx in (0,1) for dy in (0,1)])
    coverage=ramp(.23,.028,depth-z)
    face=data[:,3:6]@np.array([-s,0,c])
    coverage*=ramp(.01,.41,abs(face))
    error=100*(visible!=m).sum()/(visible|m).sum()
    # Keep the bounds on the same folded edge when the two exposures
    # differ slightly in posture. This is a material coordinate, not a
    # change in the rendered silhouette.
    src,lo,hi=outline_rows(m);dst,_,_=outline_rows(visible)
    row=np.arange(h)
    delta=np.clip(src-dst,-24,24)
    delta=gaussian_filter1d(delta,10,axis=0)
    low,high=[np.interp(v,row,dst[:,i]) for i in range(2)]
    t=np.clip((u-low)/np.maximum(1.,high-low),0.,1.)
    run=u+np.interp(v,row,delta[:,0])*(1.-t)+np.interp(v,row,delta[:,1])*t
    # The posed zipper lives on a raised metal component. Pin the narrow
    # placket around its teeth so that a second zip cannot appear beside it.
    fasteners={
      'QZP101':[(286,627),(320,635),(352,642),(380,639),(432,644),(470,648),(524,653),(576,654)],
      'JKT101':[(449,645),(516,649),(570,655),(627,658),(705,655),(770,651),(899,648),(963,647),(1065,640),(1118,639)],
      'TKJ101':[(262,630),(326,623),(387,631),(448,654),(509,669),(570,680),(631,689),(693,695),(752,693),(811,689),(911,686),(1003,688),(1119,683)]}
    if k in fasteners:
        marks=np.array(fasteners[k],float)
        rows=marks[:,0]
        metal=(part<0)&(np.abs(p[:,0])<.56)
        fitted=np.array([np.median(run[metal&(abs(v-i)<=13)]) if (metal&(abs(v-i)<=13)).any() else np.nan for i in rows])
        valid=np.isfinite(fitted)
        dx=(marks[:,1]-fitted)[valid]
        centre=np.interp(v,rows[valid],fitted[valid])
        correction=PchipInterpolator(rows[valid],dx)(np.clip(v,rows[valid][0],rows[valid][-1]))
        across=np.exp(-((run-centre)/53.)**2)
        run+=correction*across*ramp(rows[0]-37,rows[0]+12,v)*ramp(rows[-1]+43,rows[-1]-13,v)
    # Small offsets at the bottom of a sleeve can put a sample outside
    # of the cloth. Dilate by sampling the nearest interior stitch.
    d,ix=distance_transform_edt(~binary_erosion(m,iterations=2),return_indices=True)
    y=v.round().astype(int); x=run.round().astype(int)
    v=np.where(d[y,x]>0,ix[0,y,x],v)
    run=np.where(d[y,x]>0,ix[1,y,x],run)
    coverage*=ramp(24,10,d[y,x])
    uv=np.c_[(run+.5)/w,1.-(v+.5)/h,coverage,np.full(len(v),c)]
    np.clip(np.round(uv[part>=0]*65535.),0,65535).astype('<u2').tofile(root/(k+'-side'))
    print(k,'angle overlap %.2f%%'%(100-error),'outside edge',round(float(np.max(d[y,x])),2))


if __name__ == '__main__':
    frames = json.loads(Path(__file__).with_name('studio-captures.json').read_text())
    for slug in sys.argv[1:]:
        if slug not in frames:
            continue
        code = frames[slug]['code']
        pose(code)
        if code in ('QZP101', 'HDY101', 'JKT101', 'TEE102'):
            untuck(code)
        if code == 'HDY101':
            untuck(code)
        if code in views:
            depth(code)
            if code == 'HJK101':
                ease_canvas_back(code)
            if code == 'HDY101':
                untuck(code)
            register_angle(code)
