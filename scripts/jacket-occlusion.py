"""Bake crevice shadows into the work jacket vertices with Blender's BVH.
Run by finish-work-jacket.py. No textures or extra GPU passes on the phone.
"""
import sys
import numpy as np
from mathutils.bvhtree import BVHTree

files = sys.argv[sys.argv.index("--")+1:]
data = np.load(files[0])
p, n = data["points"],data["normals"]
tree = BVHTree.FromPolygons(p.tolist(),data["faces"].tolist(),all_triangles=True)
n = n[data["visible"]]
a = np.cross(n,np.eye(3)[np.argmin(abs(n),axis=1)])
a /= np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-9)
b = np.cross(n,a)
start = (p[data["visible"]]+n*.018).tolist()
# Project visibility into the tangent plane. This first angular moment
# distinguishes a fold shaded from camera-left from one shaded from above.
# Retain occluded directions only, so a flat surface has exactly zero bend.
shade = np.zeros((len(start),4))
samples = int(files[2])
for i in range(samples):
    # Cosine-weighted golden angle sampling over the outward hemisphere.
    angle = i*2.399963229728653
    r = np.sqrt((i+.5)/samples)
    direction = r*(np.cos(angle)*a+np.sin(angle)*b)+np.sqrt(1-r*r)*n
    hits = (tree.ray_cast(x,d,10.)[3] for x,d in zip(start,direction.tolist()))
    distance = np.fromiter((s if s is not None else 99 for s in hits),float)
    shade[:,0] += np.exp(-distance/2.95)
    tangent = direction - np.sqrt(1-r*r)*n
    shade[:,1:] -= tangent * np.exp(-distance[:,None]/6.5)
np.save(files[1],shade/samples)
