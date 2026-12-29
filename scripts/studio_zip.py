"""Pressed metal fittings in inches. Plate, pull and bridge are separate solids.

The slider sits on a pitched pair of tapes. The pull turns around a pin
under the bridge. Only the bend of the ridge changes the face of the die.
"""
import numpy as np
from scipy.spatial import Delaunay

from studio_mesh import vec, unit, hardware, pi, sin, cos


def append(p,n,tri,occlusion):
    points=p.reshape(-1,3)
    light=np.broadcast_to(occlusion,p.shape[:-1]).reshape(-1)
    rgba=vec(light,light,light,1.)
    hardware.append((points,unit(n.reshape(-1,3)),np.zeros((len(points),2)),rgba,
                     np.asarray(tri,dtype=int).reshape(-1,3)))


def connect(grid):
    a,b=grid[:-1],grid[1:]
    one,two=np.roll(a,-1,axis=1),np.roll(b,-1,axis=1)
    return np.stack([a,one,b,one,two,b],axis=-1).reshape(-1,3)


def teeth(x,y,z,horizontal=False,width=1.):
    """Interleaved heads on the two sides of a metal chain.

    The stations describe the coined nose, the flat stem and the two
    shoulders that grip the tape. The pitch follows the measured length
    of this part of the opening. Pack all elements in one indexed grid.
    """
    centres=vec(x,y,z)
    tangent=unit(np.gradient(centres,axis=0))
    pitch=np.linalg.norm(np.gradient(centres,axis=0),axis=1)
    side=unit(np.cross(tangent,[0,0,1]))
    normal=unit(np.cross(side,tangent))
    length=(.081 if horizontal else .102)*width
    stations=np.array([
        [-.304,.232,.011,.78],[-.224,.429,.024,.92],
        [ .016,.456,.029,.87],[.339,.427,.026,.71],
        [ .442,.642,.033,.88],[.831,.744,.030,.67],
        [ .975,.653,.022,.43],[1.,.548,.008,.21]
    ])
    reach,extent,top,light=stations.T[:,:,None]
    # The reverse of the element sits in the tape. Keep the undercut
    # and the narrow bevel that returns the reflected strip of light.
    cross=np.array([[-.86,-.024,.18],[-1.,.042,.32],[-.86,.693,.69],[-.57,.97,.98],
                    [.46,1.,1.],[.87,.762,.78],[1.,.102,.43],[.85,-.024,.18]])
    v,h,value=cross.T
    r=np.where(h<0,h,h*top-.004)*(width**.34)
    i=np.arange(len(x))
    a=(1.-2.*(i%2))[:,None,None]
    tweak=(1.+.022*sin(i*3.68))[:,None,None]
    across=length*reach*a*tweak
    along=extent*v*pitch[:,None,None]
    through=r+.0017*np.sin(1.456*i)[:,None,None]
    p=(centres[:,None,None,:]+side[:,None,None,:]*across[...,None]+
       tangent[:,None,None,:]*along[...,None]+normal[:,None,None,:]*through[...,None])
    ring=np.roll(p,-1,axis=2)-np.roll(p,1,axis=2)
    course=np.gradient(p,axis=1)
    # Split the closing edges at the tip so they do not smooth into
    # the top facets of the tooth.
    n=unit(np.cross(course,ring))*a[...,None]
    n[:,0]=unit(n[:,0]-.62*side[:,None]*a[:,0,:,None])
    n[:,-1]=unit(n[:,-1]+.69*side[:,None]*a[:,0,:,None])
    shade=light*value*(.929+.054*sin(i[:,None,None]*1.413))
    base=np.arange(len(stations)*len(v)).reshape(len(stations),-1)
    faces=connect(base)[:,::-1]
    for strip in [base[0],base[-1,::-1]]:
        caps=np.column_stack((np.full(len(v)-2,strip[0]),strip[1:-1],strip[2:]))
        faces=np.vstack([faces,caps])
    indices=faces[None,:,:]+(base.size*i)[:,None,None]
    indices[1::2]=indices[1::2,:,::-1]
    append(p,n,indices,shade)


def rounded(rx,ry,corner,steps=7):
    # Circular corners and straight sides. Seed a few points along the
    # long straight edges to carry a gentle roll across the stamped pull.
    paths=[]
    for i in range(4):
        a=np.linspace(i*pi/2.,(i+1)*pi/2.,steps)
        uv=vec(cos(a),sin(a))
        centre=np.array([rx-corner,ry-corner])*np.sign(uv[len(a)//2])
        paths.append((centre,uv))
    pos=[];edge=[]
    for i,(c,uv) in enumerate(paths):
        pos.append(c+corner*uv)
        edge.append(uv)
        other=paths[(i+1)%4][0]
        if np.linalg.norm(other-c)<.001: continue
        k=np.linspace(0.,1.,max(3,round(np.linalg.norm(other-c)*16)+1))[1:-1,None]
        pos.append(c+(other-c)*k+corner*uv[-1])
        edge.append(np.broadcast_to(uv[-1],k.shape[:1]+(2,)))
    return np.concatenate(pos),np.concatenate(edge)


def die(place, outer, gauge, bevel, holes=(), tint=1., crown=.0, waist=None):
    """Loft rolled edges around a stamped blank and its punched slots.

    Contours are (half-width, low y, high y, radius). Use the same
    vertex indices on the lips, punched walls and the flat of the tab.
    """
    pieces=[]; shades=[]; directions=[]; faces=[]
    loops=[]; offset=0
    for j,shape in enumerate((outer,*holes)):
        width,low,high,radius=shape[:4]
        roll=bevel if not j else bevel*.78
        xy,n=rounded(width,(high-low)*.5,radius)
        xy[:,1]+=(high+low)*.5
        if len(shape)>4: xy[:,0]+=shape[4]
        if j: xy=xy[::-1]; n=-n[::-1]
        angle=np.deg2rad([-90,-60,-30,-12,0,0,12,30,60,90])[:,None]
        z=(gauge*.5-roll)*np.where(angle<0,-1.,1.) + roll*sin(angle)
        z[4]=-gauge*.5+roll
        rim=xy[None,:,:]+(cos(angle)-1.)[...,None]*n*roll
        head=np.stack(np.broadcast_arrays(rim[...,0],rim[...,1],z),axis=2)
        direct=np.stack(np.broadcast_arrays(cos(angle)*n[:,0],cos(angle)*n[:,1],sin(angle)),axis=2)
        weight=np.array([.24,.33,.42,.49,.54,.64,.79,.92,.993,.974])[:,None]
        if j:weight=weight**1.75
        light=weight*(.986+.014*sin(47.*rim[...,1]+.66*cos(51.*rim[...,0])))
        ids=np.arange(len(xy)*len(angle)).reshape(-1,len(xy))+offset
        faces.append(connect(ids))
        pieces.append(head.reshape(-1,3))
        directions.append(direct.reshape(-1,3))
        shades.append(light.reshape(-1))
        loops.append(ids[[0,-1]])
        offset+=ids.size
    p=np.concatenate(pieces)
    n=np.concatenate(directions)
    for k in [0,1]:
        ring=np.concatenate([loop[k] for loop in loops])
        part=np.concatenate([np.full(loop.shape[1],i) for i,loop in enumerate(loops)])
        tri=Delaunay(p[ring,:2]).simplices
        groups=part[tri]
        face=ring[tri[(groups[:,0]==0)|(np.ptp(groups,axis=1)>0)]]
        faces.append(face if k==1 else face[:,::-1])
    if waist:
        # Subtle taper above the pull opening, cut into the die itself.
        start,amount=waist
        scale=1.+amount*(p[:,1]-start)
        n[:,0]/=scale
        n[:,1]-=n[:,0]*p[:,0]*amount
        p[:,0]*=scale
    if crown:
        p[:,2]+=crown*(1.-(p[:,0]/outer[0])**2)
        n[:,0]+=2*crown*p[:,0]*n[:,2]/outer[0]**2
    points,direction=place(p,n)
    append(points,direction,np.concatenate(faces),np.concatenate(shades)*tint)


def frame(origin,side=(1.,0.,0.),up=(0.,1.,0.),scale=1.):
    right=unit(np.array(side,dtype=float))
    forward=unit(np.cross(right,up))
    along=unit(np.cross(forward,right))
    matrix=np.stack((right,along,forward))
    def pose(p,n):
        return (origin+scale*(p@matrix),n@matrix)
    return pose


def slide(centre,drop,*,size=1.,length=1.,slant=.026,
          pitch=.0,reverse=False,horizontal=False,shape='window'):
    """One fixed casting, a sprung bridge over its eye, and a free tab.

    'centre' is the top of the tooth bed. Set the tab angle independently
    of the shoe so the lower end comes to rest on the fabric.
    """
    rotation=-pi/2 if horizontal else 0.
    def axis(angle=0.):
        return vec(cos(rotation+angle),sin(rotation+angle),0.)
    # Coordinates of the die are relative to the pitched seat. The
    # hinge, housing and bridge keep their clearances on steep collars.
    up=axis(pi/2)
    lift=np.array([.0,.0,1.])
    seat_y=up*cos(pitch)+lift*sin(pitch)
    seat_z=lift*cos(pitch)-up*sin(pitch)
    def place(local,angle=0.,tilt=pitch):
        x=axis(angle)
        y=axis(angle+pi/2)*cos(tilt)+lift*sin(tilt*(-1 if angle==pi else 1))
        base=centre+size*(local[0]*axis()+local[1]*seat_y+local[2]*seat_z)
        return frame(base,x,y,size)
    beta=pi if reverse else 0.
    # A waist and a pair of side flanges where the two chains converge.
    die(place([0,0,.048],beta),(.176,-.209,.211,.061),.109,.025,
        tint=.778,crown=.011,waist=(-.044,.608))
    die(place([0,0,.108],beta),(.153,-.195,.193,.049),.034,.011,
        tint=.88,crown=.006,waist=(-.028,.68))
    # A low bridge leaves a clear opening across the crown for the pin.
    # Work normal to the slide, bevel the die-cut sides of its arch.
    mid=place([0,0,.13],beta)
    def arch(p,n):
        # map x->local y, y->z, z->x
        return mid(p[:,[2,0,1]],n[:,[2,0,1]])
    die(arch,(.159,-.026,.163,.032),.117,.014,holes=[(.081,.019,.101,.021)],
        tint=.853,crown=.001)
    die(place([0,0,.293],beta),(.043,-.088,.088,.022),.016,.006,
        tint=.72,crown=.002)
    # The pull is a single piece with slots cut through both faces.
    # It pivots inside the bridge with just enough lateral clearance.
    h=length
    tilt=np.arctan2(.19*cos(pitch)-drop,h-.19*sin(pitch))
    # Allow the tip to hang slightly forward when the tab is held
    # by the wide edge of the foot rather than resting on the cloth.
    tilt=min(tilt,pitch+.129)
    tab=place([0,0,.192],slant,tilt)
    shape_top=(.085,-.41*h,-.034,.032)
    slots=[shape_top]
    if shape=='window':
        slots.append((.081,-h+.065,-h+.221,.031))
    if shape=='loop':
        slots=[(.078,-h+.074,-.034,.035)]
    die(tab,(.142,-h,.029,.049),.054,.011,holes=slots,tint=.912,
        crown=.0026,waist=(-.41,-.068))
    if shape!='loop':
        # A shallow pressed border on the grip. The metal stays blank.
        y0=(-h+.278 if shape=='window' else -h+.059)
        y1=-h*.411-.062
        def step(p,n):
            return tab(p+np.array([.0,.0,.026]),n)
        if y1-y0>.064:
            die(step,(.111,y0,y1,.021),.017,.0068,tint=.869,crown=.0013)


def stop(centre,width=.237,height=.107,tilt=.0):
    """Folded stop bridging both tapes, with two crimp marks."""
    up=vec(0.,cos(tilt),sin(tilt))
    seat=frame(centre,up=up)
    die(seat,(width/2,-height/2,height/2,.021),.064,.014,tint=.87,crown=.006)
    for side in (-1,1):
        def pad(p,n):
            return seat(p+np.array([side*width*.31,0.,.028]),n)
        die(pad,(.022,-.031,.031,.012),.024,.007,tint=.71)


def mount_slide(tape, line, *, size=1., length=1., slant=.01, reverse=False,
         shape='window', cover=False):
    """Clear both rolled lips along the opening, even with a sloping stand.

    Fit a plane to the slider seat. The pull is free to settle onto the
    tape at a different angle to the shoe. The bottom slider can drop
    below the band, in which case it simply hangs from its hinge.
    """
    line=np.asarray(line)
    p=tape.reshape(-1,3)
    order=np.argsort(line[:,1])
    cx,cy,cz=line[order].T
    y=(cy[0]+.129*size if reverse else cy[-1]-.144*size)
    x=np.interp(y,cy,cx)
    v=p[np.abs(p[:,0]-x)<.174*size]
    seat=v[(np.abs(v[:,1]-y)<.21*size)]
    slope=np.polyfit(seat[:,1]-y,seat[:,2],1)[0]
    slope=np.clip(slope,-.48,.48)
    z=np.max(seat[:,2]-slope*(seat[:,1]-y))-.017*size
    clearance=.022 if cover else .019
    z=max(z,np.interp(y,cy,cz)+clearance*size)
    # The tip must remain clear of the teeth and both strips of tape.
    ground=np.vstack((v,line+np.array([0,0,.031*size])))
    u=(y-ground[:,1])/size
    reach=(u>length*.23)&(u<1.026*length)
    if reverse:
        drop=.121
    else:
        fall=(ground[reach,2]-z)/size+.054
        drop=max(.061,np.max(.192+(fall-.192)*length/u[reach]))
    slide(vec(x,y,z),drop,size=size,length=length,slant=slant,
          pitch=np.arctan(slope),reverse=reverse,shape=shape)
