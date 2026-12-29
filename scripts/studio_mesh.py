"""Inch-space pattern grids and meshopt export for the studio garments."""
import json
import struct
import subprocess
import tempfile
from pathlib import Path
import numpy as np

sin, cos, pi = np.sin, np.cos, np.pi
cloth, hardware = [], []


def vec(*args):
    return np.stack(np.broadcast_arrays(*args), -1)


def smooth(a, b, t):
    q = np.clip((t-a)/(b-a), 0, 1)
    return q*q*(3-2*q)


def bell(q):
    return np.exp(-q*q)


def furrow(x,y,start,stop,width,depth,curve=0,bias=0):
    """An eased tuck with a pressed edge, curving between two stress points.

    Width grows in the slack cloth between the endpoints. The adjacent
    outward roll is on the opposite side for a negative width.
    """
    dx,dy=stop[0]-start[0],stop[1]-start[1]
    length=np.hypot(dx,dy)
    s,t=x-start[0],y-start[1]
    r=np.clip((dx*s+dy*t)/(length*length),0.,1.)
    envelope=4*r*(1-r)
    d=(dy*s-dx*t)/length-curve*envelope
    r0=d/(width*(.47+.53*envelope))
    # The leading edge of a crease turns faster than its soft trailing
    # edge and changes radius where the cloth is pinched.
    radius=1.02+.21*np.tanh(r0*.9)-.14*envelope
    lip=.61*bell((r0-1.21)/1.61)
    hollow=.93*bell(r0/radius)
    return depth*envelope**1.49*(1.+bias*(2*r-1))*(lip-hollow)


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
    if metal:
        # Bake the occlusion inside the rolled rim and between teeth
        # into linear colour. The renderer supplies the brass finish.
        col[:, :, 1:3] = col[:, :, :1]
        col[:, :, 3] = 1
    batch = hardware if metal else cloth
    batch.append((p.reshape(-1,3),normal.reshape(-1,3),uv.reshape(-1,2),col.reshape(-1,4),faces))


def arc(q, axis):
    ds = np.linalg.norm(np.diff(q,axis=axis),axis=-1)
    return np.cumsum(np.pad(ds, ((1,0),(0,0)) if axis==0 else ((0,0),(1,0))),axis=axis)


def oval(x,y,z,rx,ry,rz,power=1,segments=17):
    u,v = grid(9,segments)
    a,b = 2*pi*u,(v-.5)*pi
    def sp(t):
        return np.sign(t)*abs(t)**power
    p = vec(x+rx*sp(cos(a)*cos(b)),y+ry*sp(sin(a)*cos(b)),z+rz*sp(sin(b)))
    patch(p,metal=True,wrap=True)


def pack_faces(panels, metallic):
    """Use the final vertex precision for the topology and lighting pass."""
    from scipy.spatial import cKDTree
    # Signed, normalized, 16-bit mesh position. Use the same uniform volume
    # for every component of a style so a welded seam stays welded. Leave
    # half a unit of round-off clearance when the encoder sets the bounds.
    p=np.concatenate([piece[0] for piece in panels+metallic]).astype('f').astype(float)
    lo,hi=p.min(0),p.max(0)
    centre=.5*(hi+lo)
    pitch=(hi-lo).max()/65534.
    q=np.rint((p-centre)/pitch)
    joints=[0]+list(np.cumsum([len(a[0]) for a in panels+metallic]))
    n=np.concatenate([m[1] for m in panels+metallic])
    t=np.concatenate([m[-1]+i for i,m in zip(joints,panels+metallic)])
    signs=n[t].mean(1)
    def wrong_faces():
        tri=q[t]
        a,b=tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]
        active=(a!=0).any(1)&(b!=0).any(1)&(a!=b).any(1)
        cross=np.cross(a,b)
        slack=(cross*signs).sum(1)-.0004*np.linalg.norm(cross,axis=1)
        return np.flatnonzero((slack<.01)&active)
    def adjust_lattice(bad):
        # A long triangle with a narrow base can invert when a component
        # rounds in the wrong direction. Test its immediately adjacent
        # grid points, moving all copies of the vertex as one. Admit
        # only corrections that also preserve every neighbouring face.
        unique=np.unique(t[bad])
        tree=cKDTree(q)
        groups=tree.query_ball_point(q[unique],.1)
        around={}
        local=np.zeros(len(p),bool)
        for a,members in zip(unique,groups):
            local[members]=True
            around[a]=members
        cand=np.nonzero(local[t].any(axis=1))[0]
        offsets=np.indices((3,3,3)).reshape(3,-1).T-1
        lo=q.min(0)
        hi=q.max(0)
        for k in bad:
            best=None
            for a in t[k]:
                ids=around[a]
                patch=t[cand]
                selected=np.isin(patch,ids)
                idx=selected.any(axis=1)
                tri=q[patch[idx]]
                chosen=tri[:,1]-tri[:,0]
                other=tri[:,2]-tri[:,0]
                pick=selected[idx].astype(float)
                da=(pick[:,1]-pick[:,0])[:,None]
                db=(pick[:,2]-pick[:,0])[:,None]
                d=chosen[None]+da[None]*offsets[:,None]
                e=other[None]+db[None]*offsets[:,None]
                active=(chosen!=0).any(1)&(other!=0).any(1)&(chosen!=other).any(1)
                cr=np.cross(d,e)
                area=np.linalg.norm(cr,axis=2)
                light=(cr*signs[cand[idx]][None]).sum(2)
                ok=np.all((light>.0101+.0004*area)|~active,axis=1)
                test=q[a]+offsets
                # Keep extremes invariant so the encoder uses this grid.
                ok&=np.all(((lo<test)&(test<hi))|(offsets==0),axis=1)
                if not np.any(ok):continue
                shift=test[ok]
                error=np.linalg.norm(shift[:,None]-(p[ids]-centre)/pitch,axis=-1).max(axis=1)
                choice=np.argmin(error)
                if best is None or error[choice]<best[0]:
                    best=(error[choice],ids,shift[choice])
            if best is not None and best[0]<=2.1:
                q[best[1]]=best[2]
    early=wrong_faces()
    if len(early):adjust_lattice(early)
    # A cap or a tightly pressed seam can put many columns through a
    # single cell. Coalesce the shortest collapsed edges at a sliver,
    # moving every copy of a sewn vertex together, including UV splits.
    for _ in range(12):
        bad=wrong_faces()
        if not bad.size:
            break
        incident={}
        edges=t[bad]
        for a,b,c in edges:
            pair=min(((a,b),(b,c),(a,c)),key=lambda e:np.linalg.norm(p[e[0]]-p[e[1]]))
            dst,src=sorted(pair)
            if np.linalg.norm(q[src]-q[dst])>11.:
                raise ValueError("Inverted cloth panel before export")
            incident[src]=dst
        keys=list(incident)
        groups=cKDTree(q).query_ball_point(q[keys],.1)
        before=q.copy()
        for k,ids in zip(keys,groups):
            q[ids]=before[incident[k]]
    else:
        raise ValueError("Reversed triangles after vertex packing")
    pos=q*pitch+centre
    deviation=np.linalg.norm(pos-p,axis=1)
    if deviation.max()>.004:
        raise ValueError("Face repair exceeds .004 inch")
    out=[]
    for j,(_,n,uv,c,t) in enumerate(panels+metallic):
        g=q[joints[j]:joints[j+1]]
        d=np.cross(g[t[:,1]]-g[t[:,0]],g[t[:,2]]-g[t[:,0]])
        f=t[(d!=0.).any(1)]
        out.append((pos[joints[j]:joints[j+1]],n,uv,c,f))
    return out[:len(panels)],out[len(panels):]

def export_model(dest, slug, bend=None, rib=None, grain=None):
    # One cloth draw call and one hardware draw call. UV is stored normalized
    # about .5 and decoded back to inches by GarmentStage.
    if grain is None and slug in {
        "heavyweight-hoodie", "heavyweight-tee", "vintage-cut-tee",
        "quarter-zip", "track-jacket", "hooded-petrol-jacket", "work-jacket",
        "standard-tote",
    }:
        from studio_grain import material_grain
        grain=material_grain(slug,cloth)
    blob = bytearray()
    views, accessors, primitives = [], [], []


    def attribute(a, fmt, kind, normalized=False):
        assert np.isfinite(a).all()
        a = a.astype(fmt)
        entry = dict(bufferView=len(views),count=len(a),type=kind,
                     componentType={"<f4":5126,"<u4":5125,"<u2":5123,"u1":5121}[fmt])
        if normalized:
            entry.update(normalized=True)
        if kind=="VEC3":
            entry.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes))
        blob.extend(a.tobytes())
        blob.extend(bytes(-len(blob)%4))
        accessors.append(entry)
        return len(accessors)-1


    for i,batch in enumerate(pack_faces(cloth,hardware)):
        if not batch:
            continue
        p,n,uv,c,tri = zip(*batch)
        offsets = np.cumsum([0]+list(map(len,p)))
        indices = np.concatenate([f+offset for f,offset in zip(tri,offsets)]).ravel()
        attrs = dict(POSITION=attribute(np.vstack(p),"<f4","VEC3"),
                     NORMAL=attribute(np.vstack(n),"<f4","VEC3"),
                     TEXCOORD_0=attribute(.5+np.vstack(uv)/64,"<f4","VEC2"),
                     COLOR_0=attribute(np.rint(np.clip(np.vstack(c),0,1)*255),"u1","VEC4",True))
        if i==0 and rib is not None:
            if rib.shape != (int(offsets[-1]), 2) or rib.min()<0 or rib.max()>1:
                raise ValueError("Knit coordinates must cover every vertex in [0,1]")
            attrs["_RIB"] = attribute(np.rint(rib*65535),"<u2","VEC2",True)
        if i==0 and grain is not None:
            # Separate from the garment print and sewing coordinates.
            # Unwrapped warp and weft in inches at 1/1024 inch precision.
            if grain.shape != (int(offsets[-1]),2) or not np.isfinite(grain).all() or np.max(np.abs(grain))>=32:
                raise ValueError("Unrolled pattern must fit the 64 inch grain atlas")
            attrs["_GRAIN"] = attribute(np.rint((.5+grain/64.)*65535),"<u2","VEC2",True)
        if i==0 and bend is not None:
            # Pack the three signed moments in one four-byte GPU attribute.
            # Quantize before meshopt to keep zeroes outside creases cheap.
            bent = np.clip(np.rint(bend*240),-64,63)*2+128
            attrs["_BEND"] = attribute(np.column_stack([bent,np.zeros(len(bent))]),"u1","VEC4",True)
        primitives.append(dict(attributes=attrs,indices=attribute(indices,"<u4","SCALAR"),material=i))
    doc = dict(asset=dict(version="2.0"),buffers=[dict(byteLength=len(blob))],bufferViews=views,
               accessors=accessors,materials=[dict(name="fabric"),dict(name="metal")],
               meshes=[dict(primitives=primitives)],nodes=[dict(mesh=0)],scenes=[dict(nodes=[0])],scene=0)
    raw = json.dumps(doc,separators=(",", ":")).encode()
    raw += b" " * (-len(raw) % 4)
    model = (struct.pack("<4sIIII",b"glTF",2,28+len(raw)+len(blob),len(raw),0x4E4F534A)
             + raw + struct.pack("<II",len(blob),0x004E4942) + blob)
    with tempfile.TemporaryDirectory() as tmp:
        raw_path = Path(tmp) / f"{slug}.raw.glb"
        raw_path.write_bytes(model)
        dest = dest / "models"
        dest.mkdir(exist_ok=True,parents=True)
        subprocess.run(["gltf-transform","meshopt",str(raw_path),str(dest/f"{slug}.glb"),
                        "--level","high","--quantize-position","16","--quantize-normal","10",
                        "--quantize-texcoord","15","--quantize-color","8"],check=True)
