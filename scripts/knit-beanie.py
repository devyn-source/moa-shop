"""A folded 52-rib tube, 9 in high, in the existing BNI101 artwork frame.

python3 scripts/knit-beanie.py --dest /tmp/unlit
node scripts/studio-transfer.mjs /tmp/moa-visibility /tmp/unlit 2048 rib-knit-beanie

The loop texture uses a second coordinate pair. It follows the yarn around
both rolled edges. Print UVs follow the face before knitting, in inches.
"""
import argparse
from pathlib import Path
import numpy as np
from scipy.interpolate import CubicHermiteSpline
from scipy.ndimage import gaussian_filter
from studio_mesh import vec, sin, cos, pi, smooth, bell, unit, patch, cloth, export_model

RIBS = 52
STEPS = 10
N = RIBS*STEPS
TAU = pi*2


def profile():
    # Centre of the yarn along the return, cuff, hidden welt and crown.
    # End the section exactly flat, then draw the points into a rosette.
    points = np.array([
        [4.18,2.36,1.75], [4.20,2.38,.78], [4.225,2.39,.34],
        [4.269,2.415,.172], [4.362,2.47,.098], [4.487,2.538,.094],
        [4.592,2.599,.153], [4.639,2.629,.264], [4.667,2.649,.55],
        [4.688,2.666,1.39], [4.70,2.677,2.23], [4.698,2.675,2.57],
        [4.655,2.638,2.738], [4.57,2.581,2.823], [4.49,2.528,2.846],
        [4.416,2.477,2.80], [4.388,2.443,2.7], [4.366,2.423,2.567],
        [4.32,2.397,2.537], [4.298,2.346,2.63], [4.298,2.337,2.868],
        [4.283,2.326,3.24], [4.247,2.33,3.97], [4.154,2.334,4.81],
        [3.988,2.255,5.52], [3.746,2.121,6.21], [3.422,1.948,6.82],
        [3.016,1.749,7.38], [2.539,1.468,7.867], [2.015,1.147,8.264],
        [1.518,.871,8.546], [1.126,.644,8.723], [.64,.37,8.855],
        [.353,.203,8.954], [.173,.10,8.988], [0.,0.,9.]
    ])
    ticks = np.linalg.norm(np.diff(points,axis=0)*[.76,.75,1.],axis=1)
    length = np.r_[0,ticks.cumsum()]
    slopes = np.gradient(points,length,axis=0)
    slopes[-1,2] = 0
    spline = CubicHermiteSpline(length,points,slopes)
    count = np.ceil(ticks / np.r_[[.13]*2,[.034]*6,[.061]*3,[.026]*9,
                                 [.064]*9,[.042]*6]).astype(int)
    s = np.concatenate([np.linspace(a,b,c+1)[:-1] for a,b,c in zip(length,length[1:],count)]+[length[-1:]])
    return s[:,None], length, spline(s)


def fit():
    s, station, curve = profile()
    rx, rz, h = np.split(curve,3,axis=1)
    u = np.linspace(0,TAU,N+1)[None,:]
    side = smooth(station[16],station[20],s)
    body = smooth(station[19],station[21],s)
    top = smooth(5.81,9.,h)
    root = smooth(.14,1.41,rx)
    turn = smooth(station[1],station[5],s)*(1-smooth(station[15],station[17],s))
    free = np.maximum(turn,body)
    # Relax the mill tension at a few needles and let the wales drift
    # as the tube narrows. The cuff folds back at a slight angle.
    wave = (.0032*sin(7*u+h*2.17)+.002*sin(14*u-h*1.6)+.0017*sin(27*u+h*3.66)
            + .008*sin(2*u+h*.86)+side*.017*sin(4*u-.26))
    th = u + (.040*side+wave)*root
    around = vec(sin(th),0.,cos(th))
    drift = .039*sin(.64*h+3*u)+.036*sin(1.88*h-5*u)+.016*sin(11*u-1.53*h)
    # Eight slightly uneven reductions near the top.
    sector = 4*th+.083*sin(h*2.49+3*u)+.174*sin(u-1.11)+.29
    gather = np.abs(cos(sector))**10 * (.73+.14*sin(u+2*h)+.19*cos(5*u-.3*h))
    puckers = (.251*gather+.041*cos(2*sector-.83)+.012*sin(22*th+h*2.16))*top*smooth(.06,.59,rx)
    dr = drift*(.306+.196*side)*root*free
    tilt = (.019*cos(2*u-.4)+.013*sin(4*u+1.14)+.012*sin(9*u+.2*h))
    p = vec(rx*sin(th),h+tilt*(.75+.25*side)*root,rz*cos(th))+dr[:,:,None]*around
    p[:,:,0] -= .074*smooth(4.52,9.,h)
    p[:,:,2] += .11*top
    # The cuff and crown touch only at the pleat. Fold the ribs over
    # the roll normal instead of cutting them off at the two corners.
    along = unit(np.gradient(p,axis=0))
    around_deriv = np.gradient(p,axis=1)
    around_deriv[:,[0,-1]] = (p[:,1:2]-p[:,-2:-1])*.5
    nr = unit(np.cross(around_deriv,along))
    nr[-1] = [0.,1.,0.]
    drape = unit(nr*(1.-top[:,:,None])+vec(0.,top,0.))
    smooth_form = p - drape*puckers[:,:,None]
    smooth_form[:,:,1] -= .094*bell(rx/.22)
    rng = np.random.default_rng(32215)
    def undulation(sy,sx):
        r = gaussian_filter(rng.standard_normal((len(s),N)),(sy,sx),mode=('reflect','wrap'))
        return np.c_[r,r[:,0]]/r.std()

    low = undulation(3.6,4.8)
    high = undulation(.86,1.69)
    phase = RIBS*u + .139*low+.039*high
    high_point = np.tanh(1.17*cos(phase))/.824
    rib_height = (.056+.0055*sin(u*9+2*h)+.0026*low)*np.minimum(1.,rx/2.57)
    # Shorter yarn loops are drawn tightly around the two turns,
    # where the radius of the knitting is smaller than a rib.
    toe = smooth(station[6],station[8],s)
    rim = 1.-smooth(station[10],station[12],s)
    room = .27 + .73*toe*np.maximum(rim,body)
    room *= 1.-.76*np.maximum(bell((s-station[17])/.231),bell((s-station[19])/.18))
    relief = (rib_height*high_point + (.009*low+.008*high)*root)*room*free
    relief += (1.-free)*.010*high_point*room
    p = smooth_form+drape*relief[:,:,None]
    p[-1,:] = p[-1].mean(axis=0)
    p[:,-1] = p[:,0]
    # Preserve the original full width and height in the catalogue.
    p[:,:,0] *= 9.523/np.ptp(p[:,:,0])
    p[:,:,1] = (p[:,:,1]-p[:,:,1].min())*(9./np.ptp(p[:,:,1]))
    p[:,:,2] *= 5.43/np.ptp(p[:,:,2])

    # Pressed cuff artwork uses the broad form. Do not pull an inch of
    # embroidery into each narrow gap between needles.
    x = smooth_form[:,:,0]
    uprint = np.sign(cos(th)) * x*(1.+.073*(x/4.66)**4)
    uv = vec(uprint,9.10-p[:,:,1])
    # Soft contact where the folded knit meets the crown.
    padding = 1.-.18*body*bell((h-2.79)/.298)
    patch(p,kind=255,wrap=True,uv=uv,ao=padding)
    pos,norm,_,col,faces = cloth[-1]
    norm[-N-1:] = (0.,1.,0.)
    # Blend back into the shaped crown at the last few rows.
    norm[:] = unit(norm*.814 + nr.reshape(-1,3)*.186)
    for i,sg in enumerate([1,-1]):
        active = (cos(th)*sg>.147)&((turn>.5)|(body>.62))
        col[:,2+i] = active.ravel()
    # Weld the single point where all wales terminate.
    cap = len(pos)-N-1
    faces = np.minimum(faces,cap)
    faces = faces[np.sum(faces==cap,axis=1)<2]
    cloth[-1] = (pos[:cap+1],norm[:cap+1],uv.reshape(-1,2)[:cap+1],col[:cap+1],faces)
    # Follow the knitted course, not just the silhouette. Ease the
    # difference between the shorter side and longer face of the crown.
    section = np.linalg.norm(np.diff(smooth_form,axis=0),axis=2)
    travel = np.vstack((np.zeros(N+1),np.cumsum(section,axis=0)))
    average = travel[:,:-1].mean(axis=1,keepdims=True)
    travel = average + .366*(travel-average)
    rib = vec((u*RIBS/TAU/4.)%1.,travel/16.)
    return rib.reshape(-1,2)[:cap+1]


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--dest',type=Path,required=True)
    args = cli.parse_args()
    export_model(args.dest,'rib-knit-beanie',rib=fit())
