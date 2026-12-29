"""Develop the cloth in its own coordinates, independently of artwork.

Each face starts with the lengths measured on the final drape. Work in
an orthonormal tangent frame on each triangle. Alternate fitting the
in-plane rotations and integrating their gradients on the pattern. This
lets the grain follow a rolling sleeve or a turned collar all the way
around, without a change of projection near a silhouette.
"""
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu


def layout(grid):
    """Map a row and column grid to the two triangles of each quad."""
    rows,cols,_=grid.shape
    i=np.arange(rows*cols).reshape(rows,cols)
    x=i[:-1,:-1].ravel()
    tris=np.vstack([np.array([x,x+1,x+cols]).T,
                    np.array([x+1+cols,x+cols,x+1]).T])
    direction=np.ones(len(tris))
    direction[len(x):]=-1.
    # A collapsed end of a dart has one position. On closed cuffs
    # the cloth coordinates either side of the seam remain separate.
    for axis in [0,1]:
        zero=np.linalg.norm(np.diff(grid,axis=axis),axis=-1)<1.e-7
        if np.any(zero):
            g=np.moveaxis(i,axis,0)
            for row,tied in enumerate(np.moveaxis(zero,axis,0)):
                g[row+1,tied]=g[row,tied]
    return i.ravel(),tris,direction


def develop(grid, steps=18, report=None):
    # Multiple charts can be stitched into one continuous grain plane.
    if isinstance(grid,list):
        nodes=[g.reshape(-1,3) for g in grid]
        offsets=np.cumsum([0]+list(map(len,nodes)))
        groups=[layout(g) for g in grid]
        pts=np.vstack(nodes)
        tris=np.vstack([tri+b for (_,tri,_),b in zip(groups,offsets)])
        direction=np.concatenate([d for _,_,d in groups])
        _,valid,walk=np.unique(pts.round(7),axis=0,return_index=True,return_inverse=True)
        walk=walk.ravel()
        centre=offsets[1]//2
    else:
        rows,cols,_=grid.shape
        pts=grid.reshape(-1,3)
        ids,tris,direction=layout(grid)
        valid,walk=np.unique(ids,return_inverse=True)
        centre=(rows//2)*cols+cols//2
    ref=pts[valid]
    a,b,c=walk[tris].T
    u,v=ref[b]-ref[a],ref[c]-ref[a]
    area=.5*np.linalg.norm(np.cross(u,v),axis=1)
    keep=area>1.e-11
    a,b,c,area,u,v,direction=(z[keep] for z in [a,b,c,area,u,v,direction])
    # e1 parallel to u, e2 perpendicular, chosen so that v.e2>0.
    width=np.linalg.norm(u,axis=1)
    shift=(u*v).sum(axis=1)/width
    height=2*area/width
    scale=np.sqrt(area)

    def operator(i,j,weight):
        row=np.arange(len(i))
        return coo_matrix((np.r_[-weight,weight],
                       (np.r_[row,row],np.r_[i,j])),shape=(len(i),len(ref))).tocsr()
    dx=operator(a,b,scale/width)
    dy=operator(a,c,scale/height)-diags(shift/height)@dx
    # A tiny diagonal protects disconnected, zero-area edge points.
    # The middle vertex fixes translation for the whole pattern.
    pin=np.full(len(ref),1.e-10)
    pin[walk[centre]]=1.
    factor=splu((dx.T@dx+dy.T@dy+diags(pin)).tocsc(),permc_spec='MMD_AT_PLUS_A')
    # Split the initial shear between the warp and the weft.
    theta=direction*(1+height/np.hypot(shift,height)+1j*shift/np.hypot(shift,height))
    for _ in range(steps):
        rot=scale*theta/np.maximum(abs(theta),1.e-15)
        rhs=dx.T@rot+1j*(dy.T@rot)
        g=factor.solve(np.column_stack((rhs.real,rhs.imag)))
        z=g[:,0]+1j*g[:,1]
        theta=dx@z-1j*(dy@z)
    # The mean row tangent is the cloth width direction. Use the
    # rotation of the whole pattern so one tight tuck cannot bias it.
    axis=(theta*direction*scale).sum()
    z*=axis.conjugate()/max(1.e-12,abs(axis))
    z-=.5*(z.real.min()+z.real.max()+1j*(z.imag.min()+z.imag.max()))
    if report is not None:
        report(dx,dy,z,area,scale,walk)
    return np.stack([z.real,z.imag],axis=1)[walk]


def material_grain(slug,cloth):
    # The forearm rolls from the front half onto the back half, with
    # the seam hidden under the arm. Make one cut per sleeve. The work
    # jacket is already a full sleeve opened along a meridian.
    def kind(batch):
        return int(round(batch[3][0,1]*255))

    def grid(batch):
        positions,_,_,_,faces=batch
        cols=faces[0].max()
        return positions.reshape(-1,cols,3)
    fields=[None]*len(cloth)
    if slug=='work-jacket':
        # The action pleat splits the torso into five joined regions.
        roots=[i for i,batch in enumerate(cloth)
               if kind(batch)==0 and (i==0 or kind(cloth[i-1])!=0)]
        if len(roots)!=2:
            raise ValueError('Expected both sides of the canvas jacket')
        for front in roots:
            panels=cloth[front:front+5]
            if any(kind(panel)!=0 for panel in panels):
                raise ValueError('Work jacket torso should surround the pleat')
            coords=develop([grid(panel) for panel in panels])
            offset=np.cumsum([len(panel[0]) for panel in panels])
            fields[front:front+5]=np.split(coords,offset[:-1])
    elif slug!='standard-tote':
        arm=8 if slug=='track-jacket' else 32
        a,b,c,d=[i for i,batch in enumerate(cloth) if kind(batch)==arm]
        pairs=[(a,b),(c,d)] if slug in ('heavyweight-hoodie','quarter-zip') else [(a,c),(b,d)]
        for i,j in pairs:
            left,right=grid(cloth[i]),grid(cloth[j])
            if not np.allclose(left[:,-1],right[:,-1],atol=.00002):
                raise ValueError('The outer edges of the sleeve must match')
            both=np.concatenate((left,right[:,-2::-1]),axis=1)
            pattern=develop(both).reshape(*both.shape[:2],2)
            fields[i]=pattern[:,:left.shape[1]].reshape(-1,2)
            fields[j]=pattern[:,-1:left.shape[1]-2:-1].reshape(-1,2)

    for j,(p,n,uv,c,f) in enumerate(cloth):
        if fields[j] is not None:
            continue
        num=kind(cloth[j])
        sheet=grid(cloth[j])
        if slug=='standard-tote' and num==64:
            # The webbing already has developed lengths, including the
            # turn at the top of each handle. Keep its sewing coordinates.
            pattern=uv.copy()
        elif np.prod(sheet.shape[:2])<48 or min(sheet.shape[:2])<3:
            pattern=uv.copy()
        else:
            pattern=develop(sheet)
        fields[j]=pattern-.5*(pattern.max(axis=0)+pattern.min(axis=0))
    grain=np.vstack(fields)
    if not np.isfinite(grain).all() or abs(grain).max()>=32.:
        raise ValueError(f'Invalid fabric grain for {slug}')
    return grain
