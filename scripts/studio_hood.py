"""Sew the canvas hood and set its drawcord in the posed garment."""
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.spatial import cKDTree

from studio_mesh import arc, cloth, hardware, patch, pi, vec, unit, sin, cos, smooth, bell


def ease_neck(panel, half):
    # Spread the rows approaching the near vertical neck cut over
    # the adjacent shoulder. Keep the two shared corners in place.
    count=panel.shape[1]
    j=np.arange(count)-count//2
    boundary=abs(j)-half
    fall=.41*smooth(17.,0.,abs(boundary))*smooth(61,27,np.arange(len(panel))[:,None])
    fall[:,boundary==0]=0.
    piece=panel[:62]
    for _ in range(46):
        avg=.5*(piece[:,2:]+piece[:,:-2])
        piece[:,1:-1]+=(avg-piece[:,1:-1])*fall[:62,1:-1,None]


def close_crown(w):
    # The last quad spans two legs of the same meridian. Use the
    # other diagonal so neither triangle lies on the sagittal plane.
    f=cloth[-1][-1]
    i=len(cloth[-1][0])-w-2
    flipped=f[0,0]!=0
    q=np.array([[i,i+1,i+w+1],[i,i+w+1,i+w]])
    f[-2:]=q[:,::-1] if flipped else q


def hood_seams(panel):
    """Measure the centre strip along the crown, then down the nape.

    The adjacent cheeks can have the same X coordinate as the seam.
    Work from the actual line of the join, including both end tangents.
    """
    centre=np.concatenate((panel[-1],panel[-2::-1,-1]))
    t=arc(centre[None],1)[0]
    even=np.linspace(0,t[-1],451)
    guide=gaussian_filter1d(CubicSpline(t,centre)(even),4.85,axis=0,mode="nearest")
    tangent=unit(np.gradient(guide,axis=0))
    closest=cKDTree(guide).query(panel)[1]
    dim=tangent[closest]
    q=panel-guide[closest]
    foot=np.einsum('ijk,ijk->ij',dim,q)
    near=np.linalg.norm(q-dim*foot[...,None],axis=-1)
    end=np.linalg.norm(q,axis=-1)
    # The cut tapers just slightly towards the back of the neck.
    run=even[closest]+foot
    width=1.776+.164*bell((run-1.03)/3.11)-.304*smooth(7.71,15.06,run)
    cross=near-width
    mouth=arc(panel,1)
    bias=smooth(.63,1.34,end-near)
    cross+=bias*(end-near)
    # Transfer the needle path onto the cloth before drawing the
    # three rows. The channel sits just behind the turned edge.
    d=gaussian_filter(cross,(1.02,1.12),mode='nearest')
    channel=.84*gaussian_filter(mouth,(3.91,1.3),mode='nearest')+.16*mouth
    y=arc(panel[:,9:10],0)[:,0]
    # Walk down the centre strip, measuring distance along its
    # tangent. Use the mouth distance again over the hem casing.
    bearing=gaussian_filter(run,(3.13,3.66),mode='nearest')
    sweep=gaussian_filter(mouth,(1.04,1.05),mode='nearest')
    channel+=smooth(1.29,2.48,sweep)*(bearing-channel)*(1.-smooth(.56,1.53,d))
    x=1.-smooth(.36,.74,d)
    # Store arc length out along the cheeks beyond the crown,
    # where only the channel line uses the second coordinate.
    across=d*x+(1.-x)*np.maximum(.48,y[-1]-y[:,None]-1.93)
    return vec(channel,across)


def punch(panel,mark):
    """Flat area under the press die. Relocate the cut boundary to a
    circle covered by the washer. Remove the inside quads after sewing.
    """
    rows,cols,_=panel.shape
    i,j=np.unravel_index(mark,(rows,cols))
    origin=panel[i,j].copy()
    q=panel-origin
    sample=q[np.linalg.norm(q,axis=-1)<.409]
    axis=np.linalg.svd(sample-sample.mean(axis=0),full_matrices=False)[2][-1]
    axis*=np.sign(axis[2])
    origin+=axis*(sample@axis).mean()*.69
    x=unit(np.cross([0.,1.,0.],axis))
    y=np.cross(axis,x)
    # Solve the small annulus between the die and the roll of the
    # channel. The compressed warp and weft should not cross along
    # the inner edge, even on the tighter right-hand fold.
    ia,ib=i-10,i+11
    ja,jb=max(0,j-7),j+8
    local=panel[ia:ib,ja:jb]
    a,b=np.indices(local.shape[:2])
    u=(a+ia-i)/3.
    v=(b+ja-j)/2.
    r=np.maximum(abs(u),abs(v))
    edge=r==1.
    opt=local-origin
    angle=np.arctan2(opt@y,opt@x)
    # Choose a phase under the press so that the circle lies as
    # close as possible to the undisturbed yarns of the shell.
    s=np.sign((local[i-ia,j+1-ja]-origin)@x)
    phi=np.arctan2(u,s*v)
    phase=np.angle(np.mean(np.exp(1j*(angle-phi)[edge])))
    turn=phi+phase+.18*sin(angle-phi-phase)
    fixed=(r[...,None]*.202)*(cos(turn)[...,None]*x+sin(turn)[...,None]*y)
    dst=opt.copy()
    lock=(a==0)|(a==a.max())|(b==0)|(b==b.max())
    dst[r<=1.]=fixed[r<=1.]
    off=(~lock)&(r>1.)
    for _ in range(132):
        lap=.31*(np.roll(dst,1,0)+np.roll(dst,-1,0))
        lap+=.19*(np.roll(dst,1,1)+np.roll(dst,-1,1))
        weight=.065*smooth(1.,2.12,r)
        dst[off]=(lap+(opt-lap)*weight[...,None])[off]
    height=dst@axis
    planar=dst-height[...,None]*axis
    radius=np.linalg.norm(planar,axis=-1)
    depth=height*smooth(.359,.564,radius)
    lip=-.0128*smooth(.382,.277,radius)+.006*bell((radius-.384)/.064)
    dst=planar+(depth+lip)[...,None]*axis
    blend=1.-smooth(2.19,3.26,r)
    local[:]=origin+opt+blend[...,None]*(dst-opt)
    keep=np.ones((rows-1,cols-1),bool)
    keep[i-3:i+3,j-2:j+2]=False
    return keep, (origin,axis,x,y)


def set_eyelet(frame):
    origin,n,x,y=frame
    phi=np.linspace(0.,2*pi,65)
    # A continuous turned section. Top lip, rounded inner barrel,
    # rear roll and return under the washer. Dimensions in inches.
    section=np.array([
        [.256,-.0035],[.267,-.002],[.275,.0005],[.276,.015],[.273,.032],
        [.261,.049],[.244,.059],[.223,.063],[.201,.061],[.183,.054],
        [.165,.042],[.155,.027],[.151,.014],[.151,-.056],[.154,-.067],
        [.166,-.079],[.193,-.079],[.228,-.077],[.24,-.066],[.24,-.046],
        [.217,-.038],[.183,-.034],[.18,-.006],[.225,-.0035],[.256,-.0035]
    ])
    radius,h=section.T[:,:,None,None]
    v=origin+h*n+radius*(cos(phi)[:,None]*x+sin(phi)[:,None]*y)
    patch(v,metal=True,wrap=True)
    normals=hardware[-1][1].reshape(v.shape)
    normals[-1]=normals[0]=unit(normals[-1]+normals[0])


def drawcord(frame,anchors):
    """Pull the compressed braid through the barrel. The cord relaxes
    over the outside edge and tapers into a crimp at its free end."""
    origin,n,x,y=frame
    near=origin+np.array([-.124,-.047,.038,.139,.257])[:,None]*n
    bridge=origin+.426*n-.053*y
    crest=origin+.533*n-.211*y
    bend=origin+.546*n-.43*y
    control=np.concatenate([near,[bridge,crest,bend],anchors])
    d=arc(control[None],1)[0]
    t=np.r_[np.linspace(0,d[7],47,endpoint=False),np.linspace(d[7],d[-1],129)]
    path=CubicSpline(d,control)(t)
    forward=unit(np.gradient(path,axis=0))
    A=unit(np.cross(forward,[1.,0.,0.]))
    B=np.cross(forward,A)
    phi=np.linspace(0.,2*pi,33)
    angle=phi[None,:]+.275*t[:,None]+.09*sin(t[:,None]*1.61)
    radial=A[:,None]*cos(angle)[...,None]+B[:,None]*sin(angle)[...,None]
    radius=.139+.007*smooth(.228,.541,t)-.046*smooth(d[-1]-.235,d[-1]-.096,t)
    tube=path[:,None]+radius[:,None,None]*radial
    u=phi[None,:]/(2.*pi)
    shadow=.909-.613*(1.-smooth(.053,.33,t))
    patch(tube,44,shadow[:,None],vec(u,t[:,None]),wrap=True)
    # Brass aglet. A seat with a circular crimp ends in a domed cap.
    tip=np.array([
        [.111,-.089],[.118,-.103],[.13,-.107],[.137,-.103],
        [.14,-.092],[.14,-.062],[.131,-.052],[.129,-.045],[.137,-.037],
        [.14,-.021],[.14,.006],[.135,.022],[.124,.046],[.121,.538],
        [.122,.56],[.12,.58],[.115,.592],[.103,.604],[.086,.608],[.043,.61],[.001,.611]
    ])
    r,h=tip.T[:,:,None,None]
    cap=path[-1]+h*forward[-1]+r*radial[-1]
    patch(cap,metal=True,wrap=True)
