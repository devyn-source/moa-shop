"""TEE101 and TEE102, in inches. Python 3, numpy, scipy and gltf-transform on PATH.
python3 scripts/box-tee.py --dest /tmp/tee
python3 scripts/box-tee.py --dest /tmp/tee --style vintage-cut-tee
node scripts/studio-transfer.mjs bin/visibility /tmp/tee/models 2048 heavyweight-tee vintage-cut-tee

The silhouette and folds are a pose. All pattern measurements are from
the shop chart. Never grade or write back a specification from this mesh.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.optimize import brentq
from scipy.ndimage import gaussian_filter1d
from studio_drape import settle
from studio_mesh import arc, bell, cloth, cos, export_model, patch, pi, sin, smooth, unit, vec

parser = argparse.ArgumentParser()
parser.add_argument("--dest",type=Path,required=True)
parser.add_argument("--style",choices=["heavyweight-tee","vintage-cut-tee"],default="heavyweight-tee")
args = parser.parse_args() if __name__ == "__main__" else None

slug = args.style if args else "heavyweight-tee"
vintage = slug == "vintage-cut-tee"
chart = json.loads((Path(__file__).parents[1]/"lib/garment-specs.generated.json").read_text())[slug]["sizeChart"]
m = {r["name"]: r["bySize"]["M"] for r in chart["poms"] if not r.get("_assumed")}
length = m["BODY LENGTH"]
neck = m["NECK WIDTH"]/2
rib = m["COLLAR HEIGHT"]
drop = m["FRONT NECK DROP"]
chest = m["CHEST, 1 IN BELOW ARMHOLE"]
sweep = m["SWEEP"]
cap = length-(1.71 if vintage else 2.273)
# The straight run across the front turns around a soft corner on each side.
# The balance of the measured width sits in the side returns.
radius = 1.42 if vintage else 2.24
span = 8.271 if vintage else 10.123
tip = span-.375 if vintage else span-.39
shoulder = m["SHOULDER WIDTH"]/2
# Continue the shoulder over the turn onto the upper arm. Count the
# developed length to the shoulder join before measuring the sleeve.
def shoulder_line(f):
    y_top = length-.6-(length-.6-cap)*(.945*f+.055*f*f)
    return y_top-(.24 if vintage else .314)*np.maximum(f,0)**4


joint = np.linspace(0,1,70)
shoulder_run = np.hypot(np.diff(joint)*(tip-neck),np.diff(shoulder_line(joint))).sum()
overhang = shoulder-neck-shoulder_run
# The turned cuff relaxes to an oval. Chords differ because the
# vintage sleeve has 1.375 more inches of cloth per face. The solver
# below preserves the developed width on both halves of each sleeve.
opening_span = 6.739 if vintage else 5.885
# Share an edge tangent across the two faces of the sleeve. Measure
# its developed length and set the pitch so the underarm rests against
# the side return. Neither the cuff nor the shoulder is scaled to fit.
fall = np.linspace(0,1,79)
pitch = .395 if vintage else .356
depth_curve = pitch*smooth(0,.957,fall)
def sleeve_roll(sign):
    base = -.055*sin(pi*fall)*sin(4.1*fall+sign*.31)
    if vintage:
        return base+.43*sin(pi*fall**.78)+.046*sin(6.7*fall+sign)*sin(pi*fall)
    return base+.594*(1-np.exp(-fall/.133))*(1.-fall)**1.30


def sleeve_run(sign):
    target = m["SLEEVE LENGTH"]+overhang
    dyz = np.diff(sleeve_roll(sign))**2+np.diff(depth_curve)**2
    return brentq(lambda d: np.sqrt((d*np.diff(fall))**2+dyz).sum()-target,target-1,target)


def sleeve_angle(total):
    return brentq(lambda a: tip+total*cos(a)-opening_span*sin(a)-span-(.0073 if vintage else 0.041),.7,1.15)


pit = cap-overhang*sin(sleeve_angle(sleeve_run(1)))-m["ARMHOLE DROP"]
lower = np.linspace(0,pit,119)[:-1]
upper = np.linspace(0,1,97)
# Concentrate rings at the shoulder roll and inside the underarm.
upper = upper-.82*sin(2*pi*upper)/(2*pi)
levels = np.r_[lower, pit+(cap-pit)*upper][:,None]
a = np.linspace(-pi/2,pi/2,155)
# Refine at the two neck points, where depth grows as the square
# root of the angle. Avoid a long straight facet under the collar.
a = a + .427*sin(2*a)*sin(a)**8
edge = np.linspace(0,1,70)[1:]
grid = np.r_[-edge[::-1]-1,sin(a),1+edge][None,:]


def pressed_roll(p, width, depth):
    # The short side pulls in at the crease. Fabric spilling back out
    # has a wider radius and a shallower highlight.
    t = p/width
    return depth*(bell(t)-.67*bell((t-1.38)/1.34))


def box_folds(x,y,side):
    # Study the hanging bias on the front and the weight of the back
    # separately. These ridges have to continue under the turned hem.
    u = x if side>0 else -x
    v = y+(.36*sin(.39*x+.23*y)+.31*cos(x*.81+y*.39))*(1.-side)
    front = side>0
    left = -7.79+.36*sin(.35*v+.2)+.53*bell((v-16.6)/3)+.61*bell((v-8)/5)
    right = 7.72+.72*sin(.208*v-.7)+.18*cos(.49*v)+.34*bell((v-24.)/2.5)
    p = pressed_roll(left-u,.86+.26*bell((v-13)/6.4),.29)*bell((v-18)/9.)
    p += pressed_roll(u-right,.78,.25)*bell((v-18.5)/9.)
    # Tension from the underarm converges near each sleeve cap.
    dart = u+8.26-.11*(v-15.4)-.14*sin(.97*v)
    p += pressed_roll(dart,.51,.219)*bell((v-21.5)/5.65)
    dart = 8.6-u-.094*(v-19.9)+.31*cos(.53*v)
    p += pressed_roll(dart,.54,.194)*bell((v-22.65)/4.51)
    # The body rides a little higher on one side of the form.
    p += pressed_roll(v-11.56-.82*(u+9.4)+.079*(u+8.1)**2,.62,.121)*bell((u+9.36)/1.93)
    p += pressed_roll(v-6.52-.88*(u+9.7)+.19*sin(1.34*u),.74,.091)*bell((u+9.7)/2.8)
    p += pressed_roll(v-10.9+.95*(u-9.4)+.26*sin(.83*u),.56,-.131)*bell((u-9.6)/2.51)
    # Long diagonal fall. Leave the printable centre quiet.
    p += pressed_roll(u-4.57-.19*v-.19*sin(.54*v),.88,.293)*bell((v-4.24)/8.63)
    p += pressed_roll(u-8.05+.099*v-.07*cos(1.28*v),.69,.202)*bell((v-2.49)/4.86)
    p += pressed_roll(u+6.4+.23*v+.13*cos(.44*v),.91,-.186)*bell((v-1.95)/8.39)
    p += pressed_roll(u+3.6-.12*v+.047*cos(1.36*v),.92,.18)*bell((v-1.)/5.6)
    p += pressed_roll(u-.06*v+.13*cos(u-.8*v),.81,-.16)*bell((v+.24)/6.13)
    # Shallow bias and a little wash crinkle across the broad face.
    p += .088*sin(.61*x+.128*y+side)+.052*cos(.926*x-.21*y+1.7*side)
    p += .042*sin(1.55*x+.3*y+side)*sin(.44*y+.79*side)
    hem = .041*cos(3.3*x+.64*y)+.022*sin(x*1.27-y*.68)+.025*cos(x*5.12-y*1.21+side)
    p += hem*bell(y/1.32)
    p += pressed_roll(u+8.11-.33*(v-16.4)-.27*sin(.38*v),.68,.224)*bell((v-14.1)/5.81)
    p += pressed_roll(u+8.1+.27*(v-5.5)-.14*cos(.39*v),.72,-.234)*bell((v-5.6)/4.86)
    p += pressed_roll(u-7.18+.24*(v-9.7)+.35*cos(.23*v),.99,.204)*bell((v-9.5)/5.19)
    p += pressed_roll(u-6.13-.114*(v-20.2)+.1*cos(.69*v),.85,.207)*bell((v-20.3)/4.8)
    p += pressed_roll(u+5.6-.21*(v-22.)+.17*cos(.51*v),.71,.111)*bell((v-22.7)/4.1)
    p += pressed_roll(u+4.18+.013*v+.17*cos(.44*v),1.21,.141)*bell((v-1.6)/6.44)
    # Additional cloth hangs where the shoulder rolls over the
    # outside edge. Let this taper away before the underarm.
    p += pressed_roll(u-8.12+.106*(v-19.)+.085*sin(.85*v),.62,.25)*bell((v-20.)/5.3)
    p += pressed_roll(u+9.39-.167*(v-18.5)+.26*cos(.58*v),.47,(.248 if front else .214))*bell((v-19.)/4.2)
    p += pressed_roll(u+7.98+.137*(v-7.65)-.14*cos(.49*v),.68,.274)*bell((v-8.)/6.2)
    p += pressed_roll(v-9.26-.88*(u+8.4)-.38*cos(.95*u),.525,(-.138 if front else -.086))*bell((u+9.96)/2.18)
    p += pressed_roll(u+9.54-.152*(v-12.4)+.23*cos(.7*v),.48,(-.197 if front else -.141))*bell((v-12.9)/4.54)
    p += pressed_roll(u-9.34+.05*(v-12.25)+.32*sin(.44*v),.62,.189)*bell((v-12.)/6.17)
    p += pressed_roll(u-8.33-.162*(v-6.1)+.23*sin(v*.6),.72,-.146)*bell((v-6.25)/5.2)
    p += pressed_roll(u+8.26-.186*(v-6.03)+.25*cos(.7*v),.7,-.185)*bell((v-6.7)/5.4)
    p += pressed_roll(u-6.13-.191*(v-4.02)+.14*sin(.41*v),.87,-.193)*bell((v-8.8)/7.3)
    p += pressed_roll(u+2.83-.14*v+.09*sin(.53*v),1.19,.23)*bell((v-5.)/8.)
    # Ease the outermost swell under the sleeve. Most of the body
    # stays quiet between the two shoulder lines.
    return p*(1.14 if front else .847)*(1.-.189*smooth(16.,26.,v)*smooth(9.3,6.2,abs(x)))


def hem_line(x,side):
    # Track this same elastic curve from the rim to each row of thread.
    core = 1.-smooth(span-2.4,span-.91,abs(x))
    arc = .026*sin(.74*x+.41)+.019*cos(1.07*x)+.014*sin(2.46*x+.48*sin(.76*x))
    shift = (1.-side)*.47
    if vintage:
        opening = .041+.039*bell((x+4.3)/1.52)+.079*bell((x-1.6)/1.31)
        arc += -.098*bell((x-.7)/1.56)+.012*sin(3.28*x+.11)
        lap = .121*bell((x-3.98)/.59)+.099*bell((x+4.28)/.94)
    else:
        opening = .102+.046*cos(1.04*x+1.5)+.083*bell((x+5.6)/1.83)
        lap = .188*bell((x-4.19)/.93)+.07*bell((x+4.86)/1.3)+.083*bell((x+.16)/1.6)
        lap += .076*bell((x+7.84)/.42)-.072*bell((x-2.73)/.59)-.038*bell((x+1.68)/.49)
        arc += .015*sin(2.714*x+.1)+.006*cos(6.97*x)
    return arc+core*(lap*(1.-shift)-.036-shift*opening)


def drape(x,y,side):
    if not vintage:
        return box_folds(x,y,side)
    if vintage:
        # Classic straight body with narrow folds low at the hem,
        # with diagonal pull towards the underarm. Both faces use the
        # same pattern and rib construction, with independent folds.
        ax = abs(x)
        drift = .15*sin(.38*y+side*.8)+.095*cos(.54*y+.61*x)
        pleats = np.zeros_like(x)
        for centre,slope,high,width,amount in [
                (-6.83,-.09,6.5,.68,.15),(-3.9,.17,8.,.82,.10),
                (.42,-.022,11.,.69,.14),(3.98,-.14,7.,.77,.115),(6.64,.076,8.,.62,.13)]:
            q = (x-centre-y*slope+drift+.12*sin(y*.58+centre+side))/width
            pleats += amount*1.54*(.72*bell((q-1.44)/1.3)-bell(q))*bell((y-high*.29)/(high*.61))
        # The side return hangs from the shoulder. The front picks up
        # a little tension diagonally from each sleeve, at different heights.
        bias = .35*sin(.57*x+side)+.19*cos(.37*y+side*x*.18)
        line = ax-6.57+.38*sin(.28*y+.26*x+side)-.21*bias
        fall = (.122*bell((line+.49)/.58)-.154*bell((line-.24)/.48))
        dart = y-pit+1.14*(7.43-ax)+bias+.13*x*side
        pull = (.085*bell(dart/.84)-.06*bell((dart-.79)/.52))*bell((ax-6.6)/1.95)
        tuck = ax-6.36+.16*(y-21.)+.18*sin(.91*y+x*.53)
        roll = (.085*bell((tuck-.45)/.48)-.088*bell(tuck/.35))*bell((y-21.9)/3.3)
        hem = (.055*cos(x*3.03+y*.7)+.048*sin(x*1.35-.64*y+side))*bell(y/1.65)
        u=x if side>0 else -x
        v=y+.32*sin(.61*x+.24*y)*float(side<0)
        # One high shoulder. Let the right-hand wave run further down
        # the placket-free front before easing it into the side return.
        long = pressed_roll(u+6.38-.13*(v-17.3)-.16*cos(.39*v),.64,.27)*bell((v-17.)/7.4)
        long+=pressed_roll(u-5.94-.16*(v-16.)+.21*sin(.49*v),.73,-.192)*bell((v-15.)/8.7)
        long+=pressed_roll(u+4.21+.25*(v-9.2)+.16*cos(.61*v),.94,-.151)*bell((v-6.)/6.21)
        long+=pressed_roll(u-4.86-.15*(v-4.9)-.16*sin(.53*v),.74,.187)*bell((v-6.4)/6.)
        long+=pressed_roll(u-6.17-.15*(v-5.9)+.12*sin(.87*v),.57,.136)*bell((v-7.4)/5.33)
        long+=pressed_roll(u-1.12-.073*(v-3.5)-.18*cos(.52*v),1.24,.197)*bell((v-1.)/6.)
        long+=pressed_roll(v-13.5-.48*(u+7.4),.49,-.11)*bell((u+7.46)/1.58)
        return (.097*sin(.66*x+.15*y+side)+.056*cos(.86*x-.21*y+1.65*side)
                +.032*sin(1.53*x+.3*y+side)*cos(.46*y)+pleats+1.084*roll+1.47*pull+.83*hem+1.21*long
                +fall*(.09+.31*bell((y-16)/6.85)))


def side_roll(x,y,z):
    # In a dropped sleeve, the underseam nestles into the rounded side
    # seam. Turn both pattern pieces together around the same contour.
    if vintage:
        amount = 0.103*bell((z-.356)/.445)
        return -np.sign(x)*amount*smooth(pit-0.284,pit+0.098,y)*smooth(pit+2.7,pit+1.,y)*smooth(.57,.19,abs(x)-span)
    centre = .18+.11*smooth(pit+2.3,pit-1.3,y)
    inward = 0.085*bell((z-centre)/.384)+.031*bell((z+.16)/.54)
    inward *= smooth(pit-1.412,pit-0.735,y)*smooth(pit+5.,pit+1.31,y)
    inward += .034*bell((z-.134)/.168)*bell((y-pit-.534)/.674)
    inward += 0.024*bell((z-.399)/.191)*smooth(pit-1.62,pit-1.383,y)*smooth(pit-.72,pit-1.14,y)
    return -np.sign(x)*inward*smooth(.6,.21,abs(x)-span)


def panel(side):
    y = levels
    q = smooth(pit,cap,y)
    # Local top boundary runs down the crew neck, over the shoulder
    # point and out to the dropped sleeve head in a single grid.
    k = np.maximum(0,abs(grid)-1)
    d = (sweep+(chest-sweep)*smooth(0,pit-1,y))/2
    w = span+(.161 if vintage else .056)*(1-smooth(0,pit-1,y))+.12*q
    corner = w-radius
    # Half of a racetrack section. Use more vertices near the turn.
    t = k*(d-neck)
    flat = corner-neck
    theta = np.clip((t-flat)/radius,0,pi/2)
    xx = np.minimum(t,flat)+radius*sin(theta)
    # Expand the final two narrow neck columns below the join. This
    # avoids long slivers and gives the print area well-shaped triangles.
    centre = grid.clip(-1,1)
    a_grid = np.arcsin(centre)
    neck_x = neck*(centre+.31*(2*a_grid/pi-centre)*(1-smooth(cap-3.,cap,y)))
    x = neck_x+np.sign(grid)*xx
    z0 = d-corner-radius*(pi/2-1)
    run = np.maximum(0,t-flat-pi/2*radius)
    z = z0-radius*(1-cos(theta))-run
    if vintage:
        # The excess width is pinned inside both side seams on this
        # slimmer form. Finish the fold behind a single narrow break.
        depth = 2.857+.131*smooth(0,pit-1,y)
        f = np.clip(run/(z0-radius),0.,1.)
        # Leave clearance for the facing at the turned bottom edge.
        release = smooth(3.34,.83,y)
        mouth = .006+.004*release
        bend = .008+.058*release
        down = np.minimum(f/.41,1.)
        s = smooth(.45,1.,f)
        angle = np.clip((f-.41)/.145,0,1)*pi*.5
        press = smooth(pit-.11,pit-.95,y)
        z = depth-radius*(1-cos(theta))-(depth-radius-bend-mouth)*down-bend*sin(angle)
        x -= np.sign(grid)*bend*(1.-cos(angle))*press
        z -= mouth*(.15*s+.85*smooth(.942,1.,s))
        z0 = depth
        tuck = -np.sign(grid)*s
        seat = smooth(pit-.041,pit-.284,y)
        z = z*seat+(depth-radius*(1-cos(theta))-(depth-radius)*f)*(1.-seat)
    rise = np.clip((y-pit)/(cap-pit),0,1)
    top = shoulder_line(k)
    front = side>0
    down = drop if front else 1.74
    curve = np.sqrt(np.maximum(0,1-grid*grid))
    top -= (down-.6)*curve
    unroll = smooth(pit,cap,y)
    yp = y+(top-cap)*unroll
    # Open the armhole with a curved edge which is also the first row
    # of the sleeve. Ease back to a closed side seam below the arm.
    seam = (2.38 if vintage else 2.14)*sin(pi*rise)**.66
    blend = smooth(0,.88 if vintage else .804,rise)
    x = x*(1-blend)+(neck_x+np.sign(grid)*k*(tip-neck))*blend
    # The loose side returns follow the weight towards the hem.
    lateral = .044*sin(.46*y+.11*x)+.028*cos(.94*y-.28*x)+.018*sin(1.72*y+.68*x)
    lateral += (-.074 if vintage else -.304)*bell((y-4.8)/7.32)
    lateral += (.63 if vintage else .96)*np.sign(grid)*(
        .093*bell((y-8.11+.17*x)/1.64)-.062*bell((y-10.28+.17*x)/.81)
        -.067*bell((y-4.39-.21*x)/1.3)+.032*bell((y-2.68-.21*x)/.71))
    lateral -= (.032 if vintage else .086)*smooth(9.,.3,y)
    x = x+lateral*smooth(5.43,span-.1,abs(x))*(1.-smooth(pit-4.1,pit-1.84,y))
    xp = x-(.04 if vintage else .073)*np.sign(grid)*sin(pi*rise)**2*smooth(.59,1.,k)
    # Shoulder roll and inner neck return.
    # Let the depth of the body taper smoothly to the same support
    # inside the neck regardless of developed chest width.
    high = 2.43 if vintage else z0*.82
    zfull = z0+(high-z0)*smooth(pit-.3,cap-1.6,yp)
    zfull += (.54 if vintage else .46)*drape(xp,yp,side)
    # Evaluate the distance to the shoulder in *physical* coordinates.
    # Using lattice row here makes an unwanted dart at either neck point.
    reference = shoulder_line((np.sqrt(xp*xp+.25)-np.hypot(neck,.5))/(np.hypot(tip,.5)-np.hypot(neck,.5)))
    below = np.maximum(0,reference-yp)
    zfull *= np.sqrt(1-np.exp(-below*.74))
    zfull *= 1.-.028*bell((abs(xp)-9.39)/.51)*sin(pi*rise)**2
    if vintage:
        # Carry the round section into the armhole.
        turn = (1.-blend)*(1.-z/z0)+blend*smooth(.73,1.,k)
        z = zfull + (seam-zfull)*turn
    else:
        z = z/z0*zfull
        z = z*(1-blend)+blend*zfull
        z += (seam-blend*zfull)*smooth(.75,1.,k)
    # Tuck the body just under the folded sleeve head, retaining a
    # clean armhole line and a slightly compressed edge in the jersey.
    tucked = smooth(pit,pit+3.5,y) if vintage else 1.
    z += tucked*sin(pi*rise)**2*(.044*bell((k-.916)/.041)-.045*bell((k-.986)/.029))
    if not front:
        # Turn of the neck tape inside the back collar.
        line = length-down+.46*(xp/neck)**2-yp
        z -= (.065*bell((line-.195)/.17)+.019*bell((line-.43)/.059))*smooth(neck,neck-.83,abs(xp))
    if vintage:
        # Keep the short set-in sleeve clear of the body in profile.
        xp -= np.sign(grid)*(.321+.041*np.sign(grid))*smooth(.12,.609,k)*sin(pi*rise)**1.43*smooth(.018,.273,rise)
        z += (.221+.045*np.sign(grid))*sin(pi*rise)**1.3*smooth(.32,.755,k)
    else:
        # The front takes up more cloth than the back at the armhole.
        # Swing the seam forward into an eased curve.
        xp -= np.sign(grid)*(.39+.063*np.sign(grid))*smooth(.62,1.,k)*sin(pi*rise)**1.61
        z += (.166+.049*np.sign(grid))*sin(pi*rise)**1.4*smooth(.68,.94,k)
    # Ease the turned hem without opening the side seam.
    fold = .70 if vintage else .91
    z += (.021*bell((yp-fold)/.15)-.02*bell((yp-(fold+.08))/.06))*smooth(1,.92,k)
    z[:len(lower)+1,[0,-1]] = 0.
    z *= 1-.015*smooth(.12,0,yp)
    wave = hem_line(x,side)
    if vintage:
        wave += .012*cos(1.46*x)+.008*sin(x*3.11)+.015*bell((x-3)/3.)*sin(x*3.3)
        z += (.014*bell((yp-fold+.11)/.14)-.011*bell((yp-fold)/.072))*smooth(1,.92,k)
    edge_run = yp.copy()
    yp = yp + wave*(1.-smooth(1.17,3.24,yp))
    if front:
        # Let long undulations flow towards the hem, keeping the upper
        # seam on its shoulder line. Recover the measured width below.
        w=smooth(1.,.906,k)*smooth(0.,.637,below)*smooth(.398,1.057,yp)
        if vintage:
            w*=smooth(.838,.548,k)*smooth(.279,1.387,z)
        else:
            w*=.91+.09*smooth(5.75,7.6,abs(xp))
        q=settle("TEE102" if vintage else "TEE101",vec(xp,yp,z))
        z+=.47*w*(q[...,2]-z)
        # Ease out excess slack through the middle before fitting the
        # side turns. Artwork can follow shallow creases across the
        # chest without travelling around a pleat on the broad face.
        length_limit = .168 if vintage else .087
        for sign in (-1,1):
            centre = side*z[:,z.shape[1]//2,None]
            use = (xp*sign>0)&(xp*sign<6.06)
            run_x = np.diff(xp,axis=1)
            run_z = np.diff(z,axis=1)
            extra = ((np.hypot(run_x,run_z)-run_x)*(use[:,:-1]&use[:,1:])).sum(axis=1)
            ratio = (1+(extra/length_limit)**6)**(-1./12)
            tension = 1.-gaussian_filter1d(ratio,1.46,mode="nearest")[:,None]
            tension *= smooth(3.1,6.45,y)*smooth(22.,19.83,y)
            z += (centre-z)*tension*(1.-smooth(6.08,7.76,abs(xp)))*(xp*sign>0)
    # Fit a tape around the actual folds instead of making the
    # orthographic projection as wide as an unwrapped body panel.
    if vintage:
        # Carry both faces together along the same relaxed seam.
        bias = (.076*sin(y*.38+x*.21)+.086*cos(y*.61-x*.34))*smooth(.44,.0,f)
        z += side*bias*smooth(.53,.77,k)*(1.-smooth(pit,cap,y))
        # Recover the measured width on each row by varying the hidden
        # depth of the return. The visible side stays at the same width.
        lo, hi = np.zeros_like(y), np.full_like(y,2.3)
        # Raise the tuck on the inside of the turned edge a fraction
        # above the hem so it stays behind both visible faces.
        yp += .068*s*smooth(2.2,0.,yp)
        sweep_x = side_roll(xp,yp,side*z)
        for _ in range(17):
            amount = .5*(lo+hi)
            short = arc(vec(xp+amount*tuck+sweep_x,yp,z),1)[:,-1:] < 2*d
            lo,hi = np.where(short,amount,lo),np.where(short,hi,amount)
        amount[len(lower)+1:] = amount[len(lower)]
        xp += amount*tuck*press
    else:
        # The boxier heavyweight has a shallow side turn. Ease any
        # difference into its depth over complete rows below the arm.
        # A narrow fold consumes some developed width. Let that
        # change the side return locally, not the curvature of the
        # whole chest. The front picks up only the long-range bias.
        base = (2*d-arc(vec(xp,yp,z),1)[:,-1:])*.5
        base[len(lower)+1:] = base[len(lower)]
        bias = gaussian_filter1d(base,13,axis=0, mode="nearest")
        z += bias*smooth(1,.89,k)*smooth(cap,pit-1,yp)
        for _ in range(7):
            rolled = xp + side_roll(xp,yp,side*z)
            delta = (2*d-arc(vec(rolled,yp,z),1)[:,-1:])*.5
            delta[len(lower)+1:] = delta[len(lower)]
            z += delta*smooth(1,.89,k)*smooth(cap,pit-1,yp)*smooth(.214,.764,k)
    if vintage:
        # Allow the fine folds of the return to open over the bicep.
        # Filter only the section between the sleeve and the chest.
        spread = smooth(pit+.9,pit+3.5,y)*smooth(cap-.39,cap-3.9,y)
        blend = spread*smooth(.269,.552,k)*smooth(.982,.822,k)
        z += blend*(gaussian_filter1d(z,4.16,axis=1)-z)
        xp += .67*blend*(gaussian_filter1d(xp,3.94,axis=1)-xp)
    else:
        spread = smooth(.01,.037,rise)*smooth(.27,.14,rise)
        turn = smooth(.751,.879,k)*smooth(1.,.981,k)
        z += spread*turn*(gaussian_filter1d(z,3.6,axis=1,mode="nearest")-z)
    xp += side_roll(xp,yp,side*z)
    # Match the two halves exactly after fitting the chest and sweep.
    z[-1,abs(grid[0])>=1] = 0.
    p = vec(xp,yp,side*z)
    # Allow each layer to turn away from the neck point below
    # the seam. The rib and the top row retain their measured cut.
    band=p[-41:]
    j=abs(np.arange(band.shape[1])-band.shape[1]//2)-len(a)//2
    fall=.52*smooth(21.,4.,abs(j))*smooth(0.,26.,np.arange(len(band))[:,None])
    fall[-1]=0.
    for _ in range(68):
        avg=.5*(band[:,2:]+band[:,:-2])
        avg[1:-1]*=.817
        avg[1:-1]+=.0915*(band[2:,1:-1]+band[:-2,1:-1])
        band[:,1:-1]+=(avg-band[:,1:-1])*fall[:,1:-1,None]
    xp,yp=p[...,0],p[...,1]
    # Measure across each developed row. Keep vertical distances from
    # high point shoulder, independent of the curved neckline above.
    u = arc(p[:,:,[0,2]],1)
    u = u-u[:,u.shape[1]//2,None]
    u = u*(1-smooth(17.,22.,yp))+xp*smooth(17.,22.,yp)
    # The sleeve uses channel R for the armscye. On the body use
    # it for the rise of the hem. Keep vertical artwork inches intact.
    patch(p,ao=.5+yp-edge_run,uv=vec(side*u,length-yp),print_side=side,flip=not front)
    # Match tangents at the closed side seams, below the armhole.
    normals = cloth[-1][1].reshape(p.shape)
    for i in [0,-1]:
        normals[:len(lower),i] = vec(np.sign(xp[0,i]),0,0)
    normals[-1,abs(grid[0])>=1] = unit(vec(np.sign(xp[-1,abs(grid[0])>=1])*.27,1.,0.))
    return p, normals


def finish(edge, inward, up, kind, flip, facing, radius=.032, walk=None):
    # Anchor both radii of the turn to the edge tangent. The final
    # samples on the inside continue in the opposite direction.
    angle = np.linspace(0,pi,11)[:,None,None]
    n = inward[None,:,:]
    lip = edge+radius*(1-cos(angle))*n-radius*sin(angle)*up
    p = np.concatenate([lip,facing])
    if walk is None:
        uv=vec(arc(p,1),arc(p,0))
    else:
        uv=vec(walk,arc(p,0))
    patch(p,kind,.78,uv,flip=flip)
    normal = cloth[-1][1].reshape(p.shape)
    normal[0] = -inward


def return_band(panel,normals,depth,width,govern=None):
    # Cut the inside layer at a constant distance from the turned edge.
    # Keep the same grid as the shell in the tight folds. Press the
    # edge under the knife where the coverstitch catches both layers.
    d = arc(panel,0) if govern is None else govern
    step = .037 if govern is not None else .049
    distance=np.linspace(0.,width,int(np.ceil(width/step))+1)[1:,None]
    upper=(d[None,:,:]<distance[:,None,:]).sum(axis=1).clip(1,len(d)-1)
    lower=upper-1
    cols=np.arange(panel.shape[1])
    lo,hi=d[lower,cols],d[upper,cols]
    w = ((distance-lo)/np.maximum(1.e-8,hi-lo))[:,:,None]
    def sample(x):
        return x[lower,cols]*(1-w)+x[upper,cols]*w
    if govern is None:
        press = depth*(1.-.62*smooth(width-.139,width,distance))
    else:
        press = depth*(1.-.881*smooth(width-.144,width+.006,distance))
    return sample(panel)-unit(sample(normals))*press[:,:,None]


def collar(body,side):
    outer = body[-1,abs(grid[0])<=1]
    u = np.linspace(0,1,34)[:,None]
    lift = .6+.4*cos(a)
    x = (neck-rib*u+.019*sin(a*14+.22)*sin(pi*u))*sin(a)
    y = outer[:,1]+rib*lift*u
    z = outer[:,2]*(1-.13*u)
    z += side*cos(a)*(.056*sin(pi*u)**.6+.043*smooth(0,.18,u)+.012*sin(a*16+side)*sin(pi*u))
    ripple = .0044*sin(a*77.2+.36*side+u*2.9)+.0053*sin(a*38.4-.61*u)
    z += side*ripple*cos(a)**.39*sin(pi*u)**.82
    z[0] = outer[:,2]
    # The raised ends of the rib have a rounded continuous roll.
    # Hold a sliver of the shoulder under the lip on the front and back.
    t = cos(a)
    arc_end = bell(t/.168)
    rim = smooth(.18,.992,u)
    x += sin(a)*rim*(.086*bell(t/.186)-.014*bell(t/.11))
    y += (.051*sin(pi*u)-.057*u**3-.024*smooth(.81,1.,u))*arc_end
    x -= sin(a)*rim*.032*t/.067*bell(t/.157)
    y += ((drop-.6 if side>0 else 1.14)-.4*u)*u**1.85*t*bell(t/(.142 if side>0 else .217))
    y += (.012*cos(a*12+.82)+.008*sin(a*24.7-.21))*u*t**.61
    y += (.0031*sin(64.*a+.41*side)+.005*sin(39.*a+1.96))*u**3*smooth(.009,.182,t)
    p = vec(x,y,z)
    # The binding is a folded strip of rib. Measure at its neutral
    # line including depth around the neck and count full wales.
    walk = arc(p,1)[22]
    walk *= round(walk[-1]*11.16)/(walk[-1]*11.16)
    patch(p,64,.87,vec(np.broadcast_to(walk,y.shape),u*rib),flip=side<0)
    # Unite the folded lip over the two neck points.
    normal = cloth[-1][1].reshape(p.shape)
    for k in [0,-1]:
        edge = np.gradient(p[:,k,:],axis=0)
        normal[:,k] = unit(vec(edge[:,1],-edge[:,0],0))*np.sign(p[:,k,:1])
    facing = return_band(p[::-1],normal[::-1],.079,.995,
                        np.broadcast_to(u,p.shape[:2]))
    finish(p[-1],-normal[-1],unit(p[-2]-p[-1]),97,side<0,facing,.04,walk)


def neck_tape(body,normals):
    # Twill binding covers the seam allowance inside the back of the
    # neck. Walk a constant distance along the actual shoulder slope.
    visible = abs(grid[0])<=1
    inner = body[::-1,visible]
    normal = -normals[::-1,visible]
    w = np.linspace(0.,1.,19)[:,None]
    width = .49-.076*smooth(.56,.992,abs(sin(a)))
    h = w*width
    along = arc(inner,0)
    cols = np.arange(inner.shape[1])
    tape = np.zeros((*h.shape,3))
    end = smooth(1.,.954,abs(sin(a)))
    for i,d in enumerate(h):
        row = (along<d).sum(axis=0).clip(1,len(inner)-1)
        low = along[row-1,cols]
        t = ((d-low)/(along[row,cols]-low))[:,None]
        position = inner[row-1,cols]+t*(inner[row,cols]-inner[row-1,cols])
        into = unit(normal[row-1,cols]+t*(normal[row,cols]-normal[row-1,cols]))
        thick = .045+.024*bell((d-.088)/.048)-.021*bell((d-.174)/.033)
        thick += .006*sin(position[:,0]*12.7+1.07)*sin(pi*w[i])
        tape[i] = position+into*(end*thick*smooth(0,.124,w[i])*smooth(1.,.881,w[i]))[:,None]
        tape[i] += .0061*into+.0025*smooth(0.,.15,w[i])*vec(0,0,1)
    patch(tape[:,7:-7],88,.68,vec(arc(tape,1),h)[:,7:-7],flip=True)


def arm(body,torso_normal,sign,side):
    # The shoulder- and under-arm curves share nodes with the torso.
    start = body[len(lower):, -1 if sign>0 else 0].copy()
    start[:,0] -= side_roll(*start.T)
    t = upper[None,:]
    v = fall[:,None]
    sleeve_length = sleeve_run(sign)
    angle = sleeve_angle(sleeve_length)
    arm_axis = vec(sign*cos(angle),-sin(angle),0)
    across = vec(sign*sin(angle),cos(angle),0)
    end = start[-1]+sleeve_length*arm_axis
    # Make the cuff an open oval, measuring along the actual turned
    # edge instead of treating the screen width as half circumference.
    # In the hanging pose a little of the opening curls back along
    # the underarm, leaving the outer, pressed edge uninterrupted.
    crease = bell((t-.218-sign*.007-.011*side)/.112)
    pinch = 1.-(.092+.039*side if vintage else .029+.009*side)*crease
    def ring(height, girth):
        # Rotate the opening towards the viewer, as one rolled sleeve
        # with real thickness. The swelled front edge is a little higher
        # than the back and the inner corner has a much tighter radius.
        slope = (.098 if vintage else .114)*(.97-.05*sign)
        profile = sin(pi*t)*pinch
        bend = (.043*sin(2.98*pi*t+.32*sign)-.042*cos(5.1*pi*t+sign*.31)
                -.071*bell((t-.24)/.16))*profile
        bend += (.029 if vintage else .017)*sin(8.44*pi*t+side*.87)*profile
        bend += (-.046-.011*side)*bell((t-.647)/.112)*profile
        bend += .041*side*sign*sin(3.43*pi*t+.77)*profile
        def curve(depth):
            mid = height*.5*(-1-cos(pi*t))
            rim = depth*profile
            rest = (mid[...,None]*across + bend[...,None]*arm_axis)
            return rest+vec(0.,0.,side*rim*cos(slope))-(side*rim*sin(slope))[...,None]*arm_axis
        def rim_length(depth):
            final = end+curve(depth)
            final[:,:,2] += depth_curve[-1]
            final[:,:,0] += side_roll(*np.moveaxis(final,-1,0))
            return arc(final,1)[0,-1]
        depth = brentq(lambda z: rim_length(z)-girth,.01,3.)
        return curve(depth)

    opening = ring(opening_span,m["SLEEVE OPENING"])
    # Rest both sleeves behind the torso, with the same relaxed
    # shoulder as the other hanging garments. Keep the two cuts'
    # individual length, pitch, opening and shoulder width.
    p = start[None]*(1-v[...,None])+(end+opening)*v[...,None]
    p[:,:,2] += side*(.136 if vintage else .294)*sin(pi*v)*sin(pi*t)
    run = sleeve_length*v-overhang*(t**1.69)
    ease = -.03*bell(run/.106)+.024*bell((run-.17)/.14)
    p[:,:,2] += side*ease*sin(pi*t)**.51*smooth(0,.028,v)
    phase = (t-.52)*6.+v*1.7+sign*.63+side*cos(pi*v)
    p[:,:,2] += side*(.049*sin(phase)+.021*sin(phase*2.7))*sin(pi*t)*sin(pi*v)
    # Relax the perfectly straight top line near the seam.
    turn = sleeve_roll(sign)[:,None]*t**(3 if vintage else 3.42)
    turn += t**4.7*sin(pi*v)**1.17*(.069*cos(2.47*v+.96*sign)+.024*sin(17.83*v+sign))
    turn += t**3.11*sin(pi*v)*(.061*sin(6.35*v+.49*sign)-.024*sin(13.15*v+sign))
    p += turn[:,:,None]*across
    if not vintage:
        p[:,:,1] += .337*sin(pi*v)**1.37*(1-t)**2
        p[:,:,0] += sign*.005*sin(pi*v)**1.53*(1-t)**2
        slack = .079*cos(t*10.1-2.82*v+sign*.69)+.031*sin(21.*t+3.7*v)
        p[:,:,2] += side*.54*slack*sin(pi*t)*sin(pi*v)*bell((v-.25)/.49)
        p[:,:,2] -= side*.061*bell(run/.137)*sin(pi*t)*smooth(0,.041,v)
    if vintage:
        # The underarm seam tucks into the return of the shirt.
        # Keep the lip open and pitch it slightly towards the front.
        p[:,:,1] += .163*sin(pi*v)**1.32*(1-t)**2.25
        # Set-in sleeve, with shallow ripples travelling away from the join.
        grain = 13.*t-3.2*v+.53*side+.64*sign
        slack = .134*sin(grain)+.046*cos(1.81*grain+1.4*v)
        p[:,:,2] += side*.54*slack*sin(pi*t)*sin(pi*v)*bell((v-.3)/.43)
        p[:,:,2] -= side*.048*bell(run/.14)*sin(pi*t)*smooth(0,.04,v)
    # Dropping a sleeve on each side leaves the inner part of the
    # sleeve slack. The crease fans from the gusset into the turnover.
    r = t-.25-.12*v+.038*cos(3.3*v+.66*sign+.81*side)
    wrinkle = pressed_roll(r,.094,.261)+pressed_roll(t-.65+.23*v+.049*sign,.153,.112)
    wrinkle += pressed_roll(t-.796-.054*sin(4.95*v+sign),.062,-.13)*bell((v-.34)/.29)
    wrinkle += pressed_roll(t-.53-.13*v+.041*sign,.135,.191)*bell((v-.46)/.56)
    wrinkle += pressed_roll(t-.29+.163*v-.057*sign,.085,-.114)*bell((v-.61)/.37)
    wrinkle += pressed_roll(t-.758+.26*v-.042*sign,.089,.178)*bell((v-.41)/.47)
    wrinkle += pressed_roll(t-.48-.15*v+.017*cos(v*6.7),.105,.147)*bell((v-.31)/.316)
    wrinkle += pressed_roll(t-.735+.62*v-.039*cos(v*7.1),.088,-.126)*bell((v-.32)/.33)
    p[:,:,2] += .32*side*wrinkle*(sin(pi*v)**.89)*sin(pi*t)**.46
    # Fold back the underside where the sleeve falls against the torso.
    # Both faces share the same seam. The cuff is an open ring.
    gather = smooth(0,.245,v)*(1.-smooth(.245,.669 if vintage else .753,v))*(1.-t)**1.63
    p[:,:,1] += ((2.953-.162*sign) if vintage else (2.063-.202*sign))*gather
    p[:,:,1]+=(.381 if vintage else .206)*smooth(.03,.232,v)*smooth(.514,.29,v)*(1.-t)**1.79
    if not vintage:
        p[:,:,1]+=.05*smooth(.0,.02,v)*smooth(.139,.051,v)*smooth(.28,.134,t)
    # Around the turn the inner layer rises before the outer layer
    # falls. Offset the two legs so the near face stays outside.
    turn_in = smooth(.084,.397,v)*(1.-smooth(.403,.87,v))
    p[:,:,0] += sign*(0.099*turn_in*(1.-t)**1.63 if vintage else .163*gather)
    if not vintage:
        p[:,:,0] += sign*.008*smooth(.364,.68,v)*(1.-smooth(.66,.9,v))*bell(t/.131)
    if vintage:
        # Swing the underarm into the open armscye. Fade to zero at
        # the sewn edge and leave a little daylight at the cuff lip.
        lift = p[:,:,1]-pit
        sweep_in = .111*smooth(.246,1.065,lift)+.157*smooth(.39,3.94,lift)
        p[:,:,0] -= sign*sweep_in*bell(t/.082)*smooth(0,.078,v)
    else:
        # Open the fold where the inner sleeve turns down at the pit.
        p[:,:,0]+=sign*.02*smooth(.185,.268,v)*smooth(.47,.291,v)*bell(t/.171)
    # Hold both halves on one seam as the sleeve pitches forward.
    fold_z = (1.-v)*start[0,2]*bell(t/.11)
    if vintage:
        p[:,:,2] -= .148*sin(pi*v)**1.33*crease*(p[:,:,2]-fold_z)
    # Ease the piece over a rolled edge instead of letting the two
    # differentials meet sharply along the top of the shoulder.
    edge_roll = smooth(.068,.43,v)*smooth(.99,.69,v)
    gap = np.abs(p[:,:,2]-p[:, -1:,2])
    room = .152*sin(pi*v)**.61+.041*edge_roll
    p[:,:,2] += side*room*bell((gap-.379)/.416)*smooth(.0,.153,gap)*smooth(.7,.93,t)
    if vintage and side>0:
        # Pull the hanging sleeve back from the seam into a soft fold.
        p[:,:,2] -= (.081+.036*sign)*bell((v-.266+.4*(t-.369))/.19)*sin(pi*t)**1.24*smooth(0,.204,v)
        p[:,:,2] += .04*bell((v-.588+.28*(t-.53))/.197)*sin(pi*t)*sin(pi*v)
    if not vintage:
        soft = sin(pi*t)**.7*sin(pi*v)**.76
        p[:,:,2] += side*soft*.159*bell((t-.312-.13*v)/.164)*sin(v*pi*2.1+sign*.311)
        p[:,:,2] += side*(.068*bell((v-.292)/.17)-.077*bell((v-.627)/.206))*bell((t-.23)/.213)*soft
    if side>0:
        q=settle("TEE102" if vintage else "TEE101",p)
        # Take out the slack at each finished edge, across the bicep.
        w=smooth(.0,.093,v)*smooth(1.,.87,v)*smooth(.0,.169,t)*smooth(1.,.927,t)
        p[:,:,2]+=.32*w*(q[:,:,2]-p[:,:,2])
    # Fit the bicep where the sleeve has cleared the armhole. Vary
    # depth only, so the underarm stays straight and the cuff stays put.
    station = round(.615*(len(v)-1))
    window = sin(pi*v)**2*(p[:,:,2]-fold_z)
    def residual(scale):
        section = p[station].copy()
        section[:,2] += scale*window[station]+depth_curve[station]
        section[:,0] += side_roll(*section.T)
        return arc(section[None],1)[0,-1]-m["BICEP"]
    p[:,:,2] += brentq(residual,-.9,1.5)*window
    p[:,:,2] += depth_curve[:,None]
    p[:,:,0] += side_roll(p[:,:,0],p[:,:,1],p[:,:,2])
    along = arc(p,0)
    around = arc(p,1)
    # Walk down the seam from the shoulder, independent of the pitch
    # of each slice. Stop using this coordinate before the bicep.
    track = np.stack([np.interp(0.,a,b) for a,b in zip(run.T,around.T)])
    cut = np.array([[np.interp(0.,dist,col) for col in stripe.T]
                    for dist,stripe in zip(run.T,p.transpose(1,0,2))])
    walk = arc(cut[None],1)[0]
    phase = walk + (around-track[None,:])
    around += (phase-around)*smooth(.351,.12,abs(run))*smooth(0.,.09,t)
    uv = vec(around,along[-1:]-along)
    flip = sign==side
    # The sleeve reserves its red attribute for distance to the curved
    # armscye, in a one-inch band. Visibility is baked separately.
    shade = np.clip(.5+run,0.,1.)
    patch(p,32,shade,uv,flip=flip)
    normals = cloth[-1][1].reshape(p.shape)
    under=np.gradient(p[:,0],axis=0)
    turn=unit(vec(under[:,1]*sign,-under[:,0]*sign,0.))
    normals[:,0]=unit(turn-(turn+across)*smooth(.52,.82,v))
    outer = np.gradient(p[:,-1],axis=0)
    top = unit(vec(-outer[:,1]*sign,outer[:,0]*sign,0))
    rounding = smooth(.62,.0,gap)*smooth(.72,.99,t)*smooth(1.,.81,v)
    normals[:] = unit(normals+rounding[:,:,None]*(top[:,None]-normals)*.69)
    normals[:,-1] = top
    # This edge falls on the same panel on both sides of the armhole
    # stitch. Let the tangent run through it above the underarm fold.
    torso = torso_normal[len(lower):, -1 if sign>0 else 0]
    weight = smooth(.451,.651,upper)
    mean = unit(torso+normals[0])
    for edge_normal in (torso,normals[0]):
        edge_normal[:] = unit(edge_normal+(mean-edge_normal)*weight[:,None])
    # Follow the real sleeve back from the turned edge, including the
    # changing pitch at the underarm. A straight tube cuts through it.
    depth = .034+.027*smooth(.074,.214,t[0]) if vintage else np.full(t.size,.061)
    facing = return_band(p[::-1],normals[::-1],depth,.817 if vintage else 1.081)
    finish(p[-1],-normals[-1],unit(p[-2]-p[-1]),98,flip,facing,.5*depth[:,None],walk=around[-1])


def build():
    for side in (1,-1):
        body, hem = panel(side)
        collar(body,side)
        if side<0:
            neck_tape(body,hem)
        # Follow the actual turned hem so the inside does not poke through.
        # Compress the turn at the pressed sides. The innermost
        # layer follows the smaller radius of the finished edge.
        depth = (.024+.039*smooth(.192,.417,abs(body[0,:,2]))) if vintage else np.full(body.shape[1],.063)
        inner = return_band(body,hem,depth,.817 if vintage else 1.081)
        finish(body[0],-hem[0],unit(body[1]-body[0]),96,side>0,inner,.5*depth[:,None])
        for sign in (1,-1):
            arm(body,hem,sign,side)

    # The free edges are folded around continuous meridians. Use the
    # radial normal through the round and retain the ridges at the seam.
    for i,j in [(2,10),(3,12),(5,14),(7,16)]:
        left,right=(cloth[k][1].reshape(-1,int(cloth[k][4][0].max()),3) for k in (i,j))
        for col in [0,-1]:
            mean = unit(left[:,col]+right[:,col])
            amount = (1.-smooth(8.,16.,np.arange(len(mean))))[:,None]
            for normals in (left,right):
                normals[:,col]=unit(normals[:,col]*(1.-amount)+mean*amount)


if __name__ == "__main__":
    build()
    export_model(args.dest,slug)
