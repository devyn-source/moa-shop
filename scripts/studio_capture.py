"""Fit study coordinates to the finished, registered 3D garment.

Use depth-tested views, with independent coordinates for the side of
each sleeve. The source files are sampled in place and never resaved.
"""
import json
from pathlib import Path
import sys

import numpy as np
from scipy.interpolate import RBFInterpolator, PchipInterpolator
from scipy.ndimage import map_coordinates, gaussian_filter1d, gaussian_filter
from studio_landmarks import front, profiles


def ramp(a, b, x):
    t = np.clip((x-a)/(b-a), 0., 1.)
    return t*t*(3.-2.*t)


def pin(key, x, y):
    marks = np.array(front[key], dtype=np.float64)
    rbf = RBFInterpolator(marks[:, :2], marks[:, 2:], smoothing=12.)
    knots = np.linspace(0., 1000., 201)
    grid = rbf(np.stack(np.meshgrid(knots, knots), -1).reshape(-1,2))
    return [map_coordinates(q.reshape(201,201), (y*.2,x*.2), order=3)
            for q in grid.T]


def study(file):
    with file.open('rb') as f:
        w,h = np.fromfile(f, '<u4', count=2)
        return np.fromfile(f, 'u1').reshape(h,w,4)


def tone(source, x, y):
    # Read only the observations requested at the mesh vertices.
    h,w,_ = source.shape
    q = source[np.clip(np.rint(y).astype(int),0,h-1), np.clip(np.rint(x).astype(int),0,w-1)]
    return .26*q[:,0]+.63*q[:,1]+.11*q[:,2], q[:,3]


def relief(src, u, v, lum, light):
    # A fold has a lit face and a dark return. Sample opposing points
    # around the yarn at three scales to estimate the ridge at each vertex.
    # The result is a signed depth in inches, independent of the camera.
    height = np.zeros(len(u))
    for d, gain in ((7,.021),(16,.047),(31,.066)):
        a,aa = tone(src,u-.42*d,v-d)
        b,bb = tone(src,u+.42*d,v+d)
        ok = (aa>246)&(bb>246)
        if not light: ok &= (a<144)&(b<144)
        height += gain*np.clip((a-b)/lum,-1.,1.)*ok
    return height


def depth(root, code, src, prof, p):
    """Sample signed crease depths on a regular grid in garment inches.
    Evaluate the same field on both sides of a stitch, including pockets.
    Leave the measured openings, fasteners and print datum alone.
    """
    if code=='BNI101':
        return np.zeros(len(p)), None
    x,y,z=p.T
    fleece=code in ('HDY101','QZP101')
    if code=='HDY101':
        # Both pullovers use the same measured fleece body and sleeves.
        src,prof=study(root/'QZP101'),study(root/'QZPprofile')
        code='QZP101'
    pale=code in ('HJK101','TEE101')
    mid=95 if pale else (51 if code=='JKT101' else 46)
    # Model projection in the registration frame. The two pullovers use
    # the very same world coordinates, independent of their neck height.
    cx,cy,s=(.01206,13.5135,28.955) if fleece else (
        (x.min()+x.max())*.5,(y.min()+y.max())*.5,1000./(1.12*max(np.ptp(x),np.ptp(y))))
    ax=np.abs(x)
    def surface(where, span, top, evaluate):
        step=.095
        grid=np.meshgrid(np.arange(-span,span+step,step),np.arange(-5.,top,step))
        depths=evaluate(*(a.ravel() for a in grid)).reshape(grid[0].shape)
        soft=gaussian_filter(depths,1.85)
        return map_coordinates(soft,((y+5)/step,(where+span)/step),order=3,mode='nearest')
    def front_field(a,b):
        X=500.+s*(a-cx)
        Y=500.-s*(b-cy)
        u,v=pin(code,X,Y)
        return relief(src,u,v,mid,pale)
    dz=surface(x,19.,38.,front_field)
    strength={'TEE101':.61,'TEE102':.66,'QZP101':1.36,
              'JKT101':.95,'HJK101':1.13,'TKJ101':.55}[code]
    dz*=strength*ramp(1.7,3.8,y)*ramp(22.8,17.,y)*ramp(.4,2.,z)
    if code.startswith('TEE'):
        # The chest row defines the fit. Hang the extra folds below
        # it where the jersey is free instead of extending the knit.
        drop=14.7 if code=='TEE101' else 11.8
        return dz*ramp(9.2,6.8,ax)*ramp(drop,drop-3.,y),None
    if code=='JKT101':
        # Keep the upper arm, gusset, and outside sleeve seam at
        # their original sewn length. Relief is inside the forearm.
        dz*=ramp(10.25,12.1,ax)*ramp(13.,10.,y)*ramp(1.1,2.,z)
    else:
        dz*=ramp(2.8,5.5,ax)
    def arm_field(a,b):
        row,sv,left,right=np.asarray(profiles[code]).T
        Y=np.clip(500.-s*(b-cy),row[0],row[-1])
        v,lo,hi=[PchipInterpolator(row,q)(Y) for q in (sv,left,right)]
        u=lo+(hi-lo)*np.clip(.5+.126*a,.12,.89)
        return relief(prof,u,v,mid,pale)
    dx=surface(z,7.,38.,arm_field)
    shell={'QZP101':(9.,1.87),'JKT101':(10.,1.46),'HJK101':(10.45,1.72),'TKJ101':(9.3,.97)}
    start,gain=shell[code]
    dx*=gain*np.sign(x)*ramp(start,start+3,ax)*ramp(1.6,3.4,y)*ramp(19.,12.,y)
    dx*=ramp(3.43,1.76,np.abs(z))
    if code=='JKT101':
        dx*=ramp(13.,9.,y)*ramp(1.15,2.1,np.abs(z))
    if code=='TKJ101':
        dx*=ramp(14.,13.5,ax)
    return dz,dx


def encode(path, img, u, v, weight, dz):
    h,w,_=img.shape
    data=np.column_stack(((u+.5)/w, 1.-(v+.5)/h, weight, .5+dz))
    if not np.all(np.isfinite(data)):
        raise ValueError("Non-finite study coordinates")
    # Fade out before discontinuities in the UVs. Preserve coordinates
    # through every triangle, including the unlit side of a boundary.
    np.rint(np.clip(data,0.,1.)*65535).astype('<u2').tofile(path)


def fit(root, conf):
    code=conf['code']
    src=study(root/code)
    pos=np.fromfile(root/'position','<f4').reshape(-1,9)
    p=pos[:,:3].astype(np.float64)
    centre=(p.max(0)+p.min(0))*.5
    x,y,z=(p-centre).T
    nx,ny,nz=pos[:,3:6].T
    part=pos[:,6].astype(int)
    e=np.deg2rad(conf.get('tilt',0))
    ca,sa=np.cos(e),np.sin(e)
    s=1000./(1.12*max(x.max()*2.,y.max()*2.*ca+z.max()*2.*sa))
    X=500.+s*x
    Y=500.-s*(ca*y-sa*z)
    gap=lambda a:np.fromfile(root/('d'+str(a)),'<f4')
    dist=gap(0)
    incidence=nz*ca+ny*sa
    face=ramp(.15,.65,incidence)*ramp(.19,.03,dist)
    rev=ramp(.21,.78,ny*sa-nz*ca)*ramp(.18,.03,gap(180))
    u,v=pin(code,X,Y)
    ax=np.abs(X-500)
    arm=part==(8 if code=='TKJ101' else 32)
    # Reuse unbroken areas of the same cloth on the corresponding back
    # panels. Keep any front-only hardware, pockets and rib out of the fit.
    body=part==0
    if code.startswith('TEE'):
        # Ramp out over the turn below the underarm before the front
        # projection collapses to a line. Use the underlying jersey there.
        side=ramp(397,502,Y)*ramp(3.,1.5,np.abs(z))*body
        face*=1.-side
        rev*=1.-side
        allowed=arm | body | (part==96)
        face*=np.where(part==64,.57,np.where(allowed,1.,.04))
        back=(arm | body)*ramp(222,320,Y)*ramp(927,857,Y)*.56
        face*=np.where(arm,ramp(2.,32.,(408 if code=='TEE101' else 410)-Y+.59*(446-ax))*.72+.28,1.)
    elif code=='BNI101':
        back=.43+np.zeros_like(X)
        u,v=pin(code,X,500.-s*(ca*y-sa*np.abs(z)))
    elif code=='HDY101':
        back=.53*arm+body*.41*ramp(368,445,Y)*ramp(623,535,Y)
        # Keep the neck tape and inner surface in shadow. Crossovers
        # stay with the outer hood when it swings past the camera.
        face*=np.where(part==12,.54,np.where(part==13,0.,1.))
        face*=np.where(part==70,ramp(228,163,Y)*.25,np.where(part==77,0.,1.))
        # The physical pocket lip supplies the relief on the return.
        face*=1.-.74*ramp(19,4,np.abs(Y-621))*ramp(154,136,ax)
    elif code=='QZP101':
        back=.55*arm+body*.55*ramp(222,310,Y)*ramp(396,466,Y)*ramp(842,786,Y)
        face*=np.where(body,1.-ramp(21,11,ax)*ramp(401,379,Y),1.)
        face*=np.where(part==12,.54,np.where((part==56)|(part==13),0.,1.))
        # The sleeve joins higher on our shared block. Let its actual
        # armhole stitching show through instead of a second sleeve seam.
        face*=1.-arm*ramp(255,311,Y)*ramp(437,380,Y)
        face*=np.where(part==70,.05,np.where(part==71,.16,1.))
    elif code=='JKT101':
        back=.46*arm
        # The actual zips stay specular in every view.
        face*=1.-ramp(12.,4.,ax)*ramp(238,260,Y)
        face*=1.-ramp(17.,7.,np.abs(Y-388))*ramp(552,565,X)*ramp(710,700,X)
        face*=np.where(np.isin(part,[94,95,96,112,144,160]),.05,1.)
        face*=np.where(part==64,ramp(-.3,2.,p[:,2])*.52,1.)
        # The paired welt faces have their own turned edges. Leave
        # space for them in the image of the underlying canvas.
        welt=ramp(37,17,np.abs(Y-568.-.93*(ax-114)))*ramp(78,110,ax)*ramp(257,228,ax)
        face*=1.-.94*welt
    elif code=='HJK101':
        back=.41*arm
        face*=np.where(np.isin(part,[12,13,44,56,72,74,76]),0.,1.)
        face*=1.-ramp(20,12,ax)*ramp(330,362,Y)
        cordX=np.interp(Y,[321,370,425,495,505],[24,32,36,41,42])
        face*=1.-ramp(17,6,np.abs(ax-cordX))*ramp(299,317,Y)*ramp(526,507,Y)
    elif code=='TKJ101':
        back=.5*arm
        face*=1.-ramp(20.,9.,ax)*ramp(109,122,Y)
        face*=np.where(np.isin(part,[12,13,32,33,80,96]),0.,1.)
    vis=face+back*rev
    lum,alpha=tone(src,u,v)
    light=code in ('TEE101','HJK101','BNI101')
    vis*=ramp(230,254,alpha)
    if not light:vis*=ramp(148.,108.,lum)
    prof=study(root/conf['side']) if 'side' in conf else None
    dz,dx=depth(root,code,src,prof,p)
    encode(root/'front',src,u,v,vis,dz)
    if 'side' not in conf:return
    # Follow both sleeve tubes using the actual half depth of each section.
    # The oblique view supplies outer cloth only. No torso or hardware
    # can bleed across to the far sleeve when the garment turns.
    y0,sv,left,right=np.asarray(profiles[code]).T
    row=np.clip(Y,y0[0],y0[-1])
    v,lo,hi=[PchipInterpolator(y0,q)(row) for q in (sv,left,right)]
    ys=np.arange(y0[0],y0[-1],5)
    low,high=np.array([np.percentile(z[arm & (np.abs(Y-yy)<12)],[1,99]) for yy in ys]).T
    b,t=[np.interp(Y,ys,gaussian_filter1d(q,2.2)) for q in (low,high)]
    a=(z-b)/(t-b)
    u=lo+(hi-lo)*(.119+.772*a)
    vis=ramp(.22,.87,nx*np.sign(x))*ramp(.27,.04,np.where(x<0,gap(70),gap(-70)))
    # Avoid adding a second seam where the shoulder is already sewn.
    start={'QZP101':394,'HDY101':354,'HJK101':416,'TKJ101':282,'JKT101':312}[code]
    vis*=arm*ramp(start,start+88,Y)*ramp(y0[-1],y0[-1]-61,Y)
    vis*=ramp(-.11,.17,a)*ramp(1.13,.77,a)
    encode(root/'side',prof,u,v,vis,dx)


if __name__=='__main__':
    conf=json.loads(Path(__file__).with_name('studio-captures.json').read_text())
    fit(Path(sys.argv[1]),conf[sys.argv[2]])
