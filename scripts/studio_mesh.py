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


def teeth(x,y,z,horizontal=False):
    # A staggered pair of rows. Low poly bevels keep the zip light on phones.
    t = np.linspace(0,2*pi,9)
    a = np.sign(cos(t))*abs(cos(t))**.52
    b = np.sign(sin(t))*abs(sin(t))**.52
    p = []
    for i in range(len(y)):
        q = np.array([1,.93,.68])[:,None]
        if horizontal:
            w,l = a*q*.053+(-1)**i*.023,b*q*.031
        else:
            w,l = a*q*.066+(-1)**i*.025,b*q*.034
        dx,dy = (l,w) if horizontal else (w,l)
        dz = np.array([-.03,.008,.027])[:,None]
        p.append(vec(x[i]+dx,y[i]+dy,z[i]+dz))
    # Pack the disconnected teeth without triangles between them.
    for i,tooth in enumerate(p):
        tooth[-1] = tooth[-1].mean(0)
        shade = np.array([.12,.47,.78])[:,None]*(.88 + .11*sin(i*2.28))
        patch(tooth,ao=shade,metal=True,wrap=True,flip=horizontal)
        normal = hardware[-1][1].reshape(tooth.shape)
        normal[-1] = unit(normal[-2,:-1].mean(axis=0))


def export_model(dest, slug, bend=None):
    # One cloth draw call and one hardware draw call. UV is stored normalized
    # about .5 and decoded back to inches by GarmentStage.
    blob = bytearray()
    views, accessors, primitives = [], [], []


    def attribute(a, fmt, kind, normalized=False):
        assert np.isfinite(a).all()
        a = a.astype(fmt)
        entry = dict(bufferView=len(views),count=len(a),type=kind,
                     componentType={"<f4":5126,"<u4":5125,"u1":5121}[fmt])
        if normalized:
            entry.update(normalized=True)
        if kind=="VEC3":
            entry.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes))
        blob.extend(a.tobytes())
        blob.extend(bytes(-len(blob)%4))
        accessors.append(entry)
        return len(accessors)-1


    for i,batch in enumerate([cloth,hardware]):
        if not batch:
            continue
        p,n,uv,c,tri = zip(*batch)
        offsets = np.cumsum([0]+list(map(len,p)))
        indices = np.concatenate([f+offset for f,offset in zip(tri,offsets)]).ravel()
        attrs = dict(POSITION=attribute(np.vstack(p),"<f4","VEC3"),
                     NORMAL=attribute(np.vstack(n),"<f4","VEC3"),
                     TEXCOORD_0=attribute(.5+np.vstack(uv)/64,"<f4","VEC2"),
                     COLOR_0=attribute(np.rint(np.clip(np.vstack(c),0,1)*255),"u1","VEC4",True))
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
                        "--level","high","--quantize-position","15","--quantize-normal","10",
                        "--quantize-texcoord","15","--quantize-color","8"],check=True)
