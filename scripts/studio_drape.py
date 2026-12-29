"""Smooth three-dimensional drape adjustments, stored in garment inches."""
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates, spline_filter


@lru_cache(maxsize=None)
def controls(name):
    with np.load(Path(__file__).parent/'drape'/(name+'.npz'),allow_pickle=False) as spec:
        return spec['grid'], spline_filter(spec['z']/2048.,mode='constant')


def settle(name,p,low=.28,span=1.43):
    # Shared spatial displacement of the facing, seams, fold and shell.
    # At the underarm roll the return falls away towards the side seam.
    (left,top,pitch), field = controls(name)
    x,y,z = np.moveaxis(p,-1,0)
    step = np.clip((z-low)/span,0,1)
    uv = np.stack([(top-y)/pitch,(x-left)/pitch]).reshape(2,-1)
    depth = map_coordinates(field,uv,order=3,prefilter=False).reshape(z.shape)
    q = p.copy()
    q[...,2] += depth*(step*step*(3.-2.*step))
    return q


def relax_yoke(segments,step=.054,*,shape=(17.864,21.18,6.94,9.03),
               normals=(17.412,19.71,6.39,7.81)):
    from studio_mesh import cloth,smooth,unit
    # Relax across the edges shared by the yoke and the four sleeve
    # halves with an implicit surface diffusion in inch space.
    from scipy.sparse import coo_matrix,diags
    from scipy.sparse.linalg import spsolve
    pieces=[cloth[j] for j in segments]
    starts=np.cumsum([0]+[len(q[0]) for q in pieces])
    pts=np.vstack([b[0] for b in pieces])
    tri=np.vstack([b[-1]+start for b,start in zip(pieces,starts)])
    sub=(pts[:,1]>16.)&(abs(pts[:,0])>5.7)
    tri=tri[sub[tri].all(axis=1)]
    used,idx=np.unique(tri,return_inverse=True)
    ids,ref,walk=np.unique(pts[used].round(6),axis=0,return_index=True,return_inverse=True)
    p=pts[used][ref].copy()
    f=walk[idx].reshape(-1,3)
    v=p[f]
    dv=v[:,1:]-v[:,:1]
    area=np.linalg.norm(np.cross(dv[:,0],dv[:,1]),axis=1)
    ok=area>1.e-9
    f=f[ok]
    area=area[ok]
    def weight(i,j,k):
        return np.sum((p[i]-p[k])*(p[j]-p[k]),axis=1)*.5/area
    lap=0
    mass=np.zeros(len(p))
    for corner in range(3):
        i,j,k=np.roll(f,corner,axis=1).T
        a=weight(i,j,k)
        lap+=coo_matrix((a,(i,j)),shape=(len(p),)*2).tocsr()
        mass+=np.bincount(i,weights=area/6.,minlength=len(p))
    lap+=lap.T
    lap=diags(lap@np.ones(len(p)))-lap
    M=diags(np.maximum(1.e-8,mass))
    A=M+step*lap
    q=p
    for _ in range(2):
        q=spsolve(A,M@q)
    # Guard the narrow attachment rail and the measured cross-section.
    x,y,z=p.T
    soft=smooth(*shape[:2],y)*smooth(*shape[2:],abs(x))
    out=p+(q-p)*soft[:,None]
    u=out[f]
    flat=np.cross(u[:,1]-u[:,0],u[:,2]-u[:,0])
    def mean(a,b):
        return np.bincount(a,weights=b,minlength=len(p))
    n=unit(np.column_stack([sum(mean(i,comp) for i in f.T) for comp in flat.T]))
    norm=np.vstack([b[1] for b in pieces])
    k=used
    pts[k]=out[walk]
    fade=smooth(*normals[:2],y)*smooth(*normals[2:],abs(x))
    norm[k]=unit(norm[k]+(n[walk]-norm[k])*fade[walk,None])
    for b,start,end in zip(pieces,starts,starts[1:]):
        b[0][:]=pts[start:end]
        b[1][:]=norm[start:end]
