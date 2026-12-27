"""Cut the development fleece and hooded duck jacket for the 3D review.

Run studio-outerwear.py {quarter-zip,hooded-petrol-jacket} <destination>.
Then RAYS=160 node scripts/studio-visibility.mjs <destination>/models <style>.
Draft in a front elevation with positive Y down. Convert to Y-up in inches
at the mesh boundary. Landmarks describe the presentation sample only.
The front, back, neck and sleeves reuse the actual cut edges of the shell.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from studio_mesh import (arc, bell, cloth, cos, export_model, grid, hardware, oval,
                         patch, pi, sin, smooth, teeth, unit, vec)


def line(t, stops):
    return PchipInterpolator(*zip(*stops))(t)


def join(a,b):
    """Weld lighting along a shared, rolled edge, preserving panel UVs."""
    a[:] = b[:] = unit(a+b)


def samples(n, ease=0):
    q = np.linspace(0,1,n)
    return q-ease*sin(2*pi*q)/(2*pi)


def fold(d,r):
    # Roll one edge of a fold towards the seam, the other into the cloth.
    return bell(d/r)-.65*bell((d-1.45*r)/(r*1.32))


def sp(t,p):
    return np.sign(t)*abs(t)**p


class Coat:
    def __init__(self, style):
        self.style = style
        self.duck = style == 'hooded-petrol-jacket'
        if self.duck:
            self.scale, self.hem = 36.,1790
            self.neck, self.nape, self.throat = 174.,856.,982.
            # The same hanging position as the work jacket. Carry the
            # shoulder out to the upper arm before turning onto the
            # sleeve. Leave the sleeve behind the chest at the axilla.
            self.high, self.shoulder, self.pit, self.join = 353.,934.,1321.,1714.
            self.edge = [(934,353),(969,361),(1040,366),(1140,375),(1260,383),
                         (1350,390),(1430,393),(1520,393),(1640,389),(1688,383),(1715,364)]
            self.outer = [(934,353),(948,377),(973,402),(1002,419),(1044,435),
                          (1150,469),(1280,506),(1430,549),(1570,582),(1695,604),
                          (1752,611),(1795,605),(1825,600)]
        else:
            self.scale, self.hem = 46.,1666
            self.neck, self.nape, self.throat = 150.,449.,613.
            self.high, self.shoulder, self.pit, self.join = 350.,555.,1040.,1561.
            self.edge = [(555,350),(620,358),(720,357),(900,361),(1050,369),
                         (1290,378),(1430,383),(1520,383),(1561,380)]
            self.outer = [(555,350),(560,357),(580,376),(600,387),(620,394),
                          (660,407),(700,420),(740,433),(800,452),(900,481),
                          (1000,507),(1100,533),(1200,555),(1300,575),
                          (1400,593),(1500,606),(1550,611),(1623,614),(1690,616)]
        self.yoke = 56
        self.blades = {}
        self.normals = {}
        self.arms = {}
        self.torso = {}
        self.collars = {}
        self.pit_row = 114
        self.waist = {}
        self.N = 136

    def world(self,p):
        if self.duck:
            # Local take-up from sewing the long edges into shorter rib.
            # One continuous displacement field for all mating cut edges.
            x,y,z=np.moveaxis(p,-1,0)
            a=abs(x)
            fall=.24*sin(z/48.)+.4*sin(y/69.)
            wrist=bell((y-1803.)/45.)*smooth(389,434,a)
            hem=bell((y-1708.)/56.)*(1.-smooth(349,404,a))
            casing=bell((y-665.)/78.)*(1.-smooth(213,248,a))
            crown=bell((y-587.)/123.)
            edge=smooth(24.,127.,a)
            dx=1.53*sin(y/66.+z/240.)-.43*cos(y/23.-z/43.)
            dx+=edge*(1.12*cos(.044*y+.3*fall)+.66*sin(.082*y+.36*fall))
            dx+=(wrist+hem)*1.23*cos(x/12.+z/27.)
            dx+=.91*crown*cos(x/16.+z/38.)-.14*sin(y/4.)
            dy=-7*bell((x-303)/207.)*smooth(1550.,1705.,y)
            dy+=edge*(.57*sin(x/26.+z/66.)+.4*sin(y/77.+x/16.+fall))
            dy+=wrist*(2.3*sin(x/6.93+fall)+3.1*cos(x/14.+z/44.))
            dy+=hem*(.71*cos(x/8.+fall)+1.36*cos(x/11.+z/32.))
            dy-=2.7*smooth(1610.,1787.,y)*smooth(77.,-91.,z)*(1.-smooth(303.,385.,a))
            dy+=casing*(.84*sin(x/4.+z/71.)+.61*cos(x/3.64)+.8*cos(x/13.))
            dz=.32*sin(x/17.+y/13.+fall)+.43*cos(y/21.-x/32.+fall)
            dz+=edge*(.26*sin(x/8.+y/23.+fall)+.32*sin(y/11.-x/12.+.6*cos(x/29.)))
            dz+=edge*(wrist+hem)*(3.1*sin(x/6.3+.63*sin(y/11.))+1.9*cos(x/8.-y/14.))
            dz+=casing*(2.21*cos(x/6.7+y/31.)+1.4*sin(x/4.5+y/26.))
            # The broad chest remains taut while short compression
            # creases form on the side panels and around the hood.
            dz*=.64+.49*smooth(116.,358.,a)+.55*bell((y-779)/169.)
            # The weight of the canvas pulls the wrists forward of the
            # side seam. Ease out the back above the waistband.
            dz+=z*.073*bell((y-1230.)/288.)+7.1*sin((y-980.)/122.)*smooth(782.,1126.,y)
            dz+=smooth(339.,493.,a)*(26.*smooth(1478.,1775.,y)-9.*bell((y-1440.)/189.))
            p=p+vec(dx,dy,dz)
        else:
            # Gentle sweep through the sternum, elbow and the lower
            # back. Apply it to joined pieces and the hardware alike.
            x,y,z=np.moveaxis(p,-1,0)
            arm=smooth(328.,457.,abs(x))
            chest=bell((y-831.)/319.)
            scale=1.+.099*chest+.137*bell((y-1124.)/317.)
            scale+=.069*arm*bell((y-1003.)/312.)
            shift=-17.*bell((y-512.)/171.)-11.8*bell((y-1190.)/331.)+5.*sin(y/101.)
            shift+=arm*(40.*smooth(1260.,1762.,y)-12.*bell((y-1132.)/203.))
            shift+=3.*arm*sin(y/68.+.003*x)
            p=vec(x,y,z*scale+shift)
        return (p-vec(0,self.hem,0))*vec(1,-1,1)/self.scale

    def panel(self,p,kind=0,ao=1,uv=None,side=1,metal=False,wrap=False,printing=0):
        if uv is None:
            uv=vec(p[...,0],p[...,1]-self.hem)
        patch(self.world(p),kind,ao,uv/self.scale,print_side=printing,
              flip=side>0,metal=metal,wrap=wrap)
        return (hardware if metal else cloth)[-1][1].reshape(p.shape)

    def ease_hem(self,x,f):
        a=abs(x)
        if not self.duck:
            return .89*sin(x/90+.5*f*(1.-smooth(310,374,a)))+.78*cos(x/46)
        return (2.67*sin(x/86+.7*f*smooth(381.,322.,a))+.77*cos(x/29)+1.1*sin(x/16+.4*f)
                -8.2*bell((x+158)/30)+3*bell((a-336)/22))

    def surface(self,x,y,f):
        """Depth of the shell, inboard of the small armhole roll."""
        a=abs(x)
        if self.duck:
            z=150+9*cos(x/158.+.54*f)+3.3*sin(y/159.)
            z+=3.2*cos(x/81.-y/248) + 1.3*sin(x/42.+y/43.+f)
            z+=.78*cos(x/27.-y/47.) + .51*cos(y/18.+x/34.)
            if f>0:
                z-=6.3*fold(y-971-.91*(x-115)-.0011*(x-140)**2,12)*bell((x-181)/86)
                z-=8.1*fold(y-997+1.64*(x+150)+.0037*(x+178)**2,21)*bell((x+164)/56)
                z-=4.8*fold(x+115+.38*(y-1046.),15.7)*bell((y-1014.)/70)
                z+=3.68*fold(y-1020-.73*(x+168),18.1)*bell((x+197)/44)
                z-=4.89*fold(y-1040-1.05*(x-168),10.7)*bell((x-172.)/92)
                z-=4.7*fold(x+173-.2*(y-1341.),29.)*bell((y-1334)/88)
                z+=5.6*fold(x+116-.07*(y-1375),19.)*bell((y-1351)/121)
                z-=5.27*fold(x-288+.31*(y-1099),28.)*bell((y-1084)/86)
                z+=3.6*fold(x-227+.13*(y-1020),23)*bell((y-1041)/96)
                z-=7.2*fold(a-337+.096*(y-1060),15)*bell((y-1090)/147.)
                z+=4.4*fold(a-307-.068*(y-1220),38)*bell((y-1217)/195.)
                z-=5*fold(x+119-.18*(y-1160),21)*bell((y-1012)/84)
                z+=8*bell((x+144+.3*(y-1250))/39)*bell((y-1240)/193)
                z-=7*fold(x+100-.28*(y-1320),22)*bell((y-1320)/82)
                z-=9*fold(x-339+.107*(y-1590),15)*bell((y-1610)/85)
                z-=15*fold(y-1640-.90*(x+143),13)*bell((x+146)/54)
                z-=9*fold(y-1680-1.1*(x+175),10)*bell((x+182)/36)
                z+=15*fold(x+196-.44*(y-1591),20)*bell((y-1601)/81)
                z-=7*fold(x+236+.17*(y-1570),19)*bell((y-1580)/75)
                z-=6*fold(x+296-.26*(y-1544),24)*bell((y-1530)/98)

                z+=4.6*sin(y/61+.2)*bell(x/60)+2.1*sin(y/22+x/18)*bell(x/39)
            else:
                z-=7*fold(y-1102-.98*(a-200),26)*bell((a-259)/98)
                z+=9*fold(a-294-.2*(y-1340),32)*bell((y-1318)/266)
                z+=5*sin(x/40.+.34*sin(y/42.+f))*bell((y-1600)/165)
            # Isolated gathers under tension at the side rib only.
            for c,lean,amp,w,h in [(-348,-.32,12,12,106),(-297,.06,6,13,53),
                                   (-250,-.64,7,14,62),(-177,.37,13,10,42),
                                   (-142,-.28,10,12,31),(-85,.5,5,8,37),
                                   (89,-.41,9,10,69),(148,.68,6,13,43),
                                   (262,.21,4,12,62),(318,.31,13,9,54),(369,-.31,10,14,86)]:
                z-=amp*fold(x-c+lean*(y-1715)+3*sin(y/13.+c),w)*bell((y-1715)/h)
            z+=3.4*cos(x/12.+.65*sin(y/23.+f))*bell((y-1715)/59)
            z-=12*fold(y-1656-.81*(x+125)-.002*(x+133)**2,8)*bell((x+125)/46)
            z-=10*fold(x+265-.74*(y-1537)+.003*(y-1537)**2,14)*bell((y-1537)/56)
            z-=13*fold(x-330-.16*(y-1590)+.003*(y-1590)**2,10)*bell((y-1606)/81)
            z+=3.3*sin(x/9.+.56*cos(y/9.))*bell((y-1713.)/28.)
            z+=1.5*cos(x/5.3+.73*sin(y/6.))*bell((y-1713.)/17.)
        else:
            z=114+8*cos(x/210.+.6*f)+2.35*cos((x+.1*y)/88.)
            z+=2.25*sin(x/47.+sin(y/357.))+.84*cos((x-.12*y)/34.-f)
            z+=2.1*sin(y/181.+x/376.)+.37*cos(x/18.+y/85.)
            z+=4.6*fold(a-297-.015*(y-841),36)*bell((y-820)/284)
            z-=2.8*bell((a-353)/27)*bell((y-1317)/217)
            z+=1.7*bell((a-311-.16*(y-1505))/22)*bell((y-1490)/131)
            z+=1.7*sin(x/25.+.38*cos(y/74))*bell((y-1520)/79)
            z-=4.65*fold(a-334+.116*(y-610),12.5)*bell((y-614)/68.)
            z+=1.9*bell((y-617.)/99.)*sin(.058*x+.021*y)
            z-=2.3*bell((y-1561)/8)
        # Ease the flat shell over the apex of the shoulder.
        over = self.nape+(self.shoulder-self.nape)*(a-self.neck)/(self.high-self.neck)
        drop = np.maximum(0,y-over)
        return z*np.sqrt(np.maximum(0,1.-np.exp(-drop/43)))

    def body(self,f):
        c=self.yoke
        # Neck line and eased shoulder extension share their edge loops.
        q=np.linspace(-1,1,self.N+1)
        middle=self.neck*(.09*q+.91*sin(q*pi/2))
        end=self.neck+(self.high-self.neck)*samples(c+1,.84)[1:]
        nom=np.r_[-end[::-1],middle,end][None,:]
        a=abs(nom)
        reach=np.maximum(0,(a-self.neck)/(self.high-self.neck))
        top=self.nape+(self.shoulder-self.nape)*reach-1.9*sin(reach*pi)
        rise=(self.throat-self.nape) if f>0 else (28 if self.duck else 24)
        top+=rise*np.maximum(0,1.-(a/self.neck)**2)**.56
        y=self.pit-(self.pit-top)*(1-samples(self.pit_row+1,.83)[:,None])
        low=self.pit+(self.join-self.pit)*samples(117,.68)[1:,None]
        y=np.vstack([y,np.broadcast_to(low,(len(low),nom.size))])
        width=line(np.maximum(y,self.shoulder),self.edge)
        x=nom+np.sign(nom)*(a/self.high)**1.76*(width-self.high)*smooth(0,63,y-top)
        if self.duck:
            x+=smooth(0,170,y-top)*((a/self.high)**2)*(3.7*sin(y/91.)+6*cos(y/152.)+.9*sin(y/19.))
        else:
            x+=(a/self.high)**2*smooth(0,250,y-top)*(1.6*sin(y/136.)-1.1*cos(y/97.))
        y=y+smooth(self.join-124,self.join,y)*self.ease_hem(x,f)
        shoulder=(self.nape+(self.shoulder-self.nape)*(a-self.neck)/(self.high-self.neck)
                  -1.9*sin(reach*pi))
        y0=y-np.broadcast_to(shoulder,y.shape)
        # The roll starts at the shoulder and closes below the armhole.
        radius=32 if self.duck else 13.5
        distance=(self.high-a)*(1+1.76*(width/self.high-1))
        turn=1.-np.sqrt(1.-np.clip(1.-distance/radius,0,1)**2)
        turn*=smooth(self.shoulder,self.shoulder+75,y)*(.52+.48*smooth(self.shoulder+89,self.pit,y))
        z=f*self.surface(x,y,f)
        # Use the pattern line in the shoulder region to avoid a flat
        # run of zero-depth vertices when the neck curves inward.
        taper=np.sqrt(np.maximum(0,1-np.exp(-y0/33)))
        front=f*(156 if self.duck else 121)*taper
        z=front+(z-front)*smooth(12,144,y0)
        # A narrow flat-felled return at the top edge.
        z+=f*(.63*bell((y0-2.9)/1.73)-.38*bell((y0-6.)/2.1))*smooth(self.neck,self.high,a)
        if self.duck:
            # Instead of bursting from a pinched armhole, the dropped
            # shoulder lies over the sleeve until the armpit breaks.
            onset=np.where(x*f<0,1006.,986.)
            turn*=.32+.68*smooth(onset,self.pit,y)
        z*=1-turn
        z[0,:c+1]=0
        z[0,-c-1:]=0
        z[self.pit_row:,[0,-1]]=0
        p=vec(x,y,z)
        self.torso[f]=p
        # On the roll of a shoulder a small vertical drop can cover half
        # the sleeve depth. Stitch distances follow the cloth itself.
        uv=vec(x,arc(p,0))
        ao=1.-.045*turn-.09*bell((y-self.join)/5)
        if self.duck and f>0:
            tuck=y-971.-.91*(x-115)-.0011*(x-140)**2
            ao*=1.-.14*bell((tuck+1.)/6.84)*bell((x-184)/89)
            ao*=1.-.12*bell((y-998.+1.46*(x+150.))/11.)*bell((x+168)/52)
            ao*=1.-.12*bell((x-335.+.15*(y-1628))/9)*bell((y-1622.)/62)
        if not self.duck:
            ax=abs(x)
            ao*=1.-.43*bell((distance-1.5)/6.6)*smooth(590,650,y)*(1.-smooth(1495,1561,y))
            # The lower U of the zip facing has a narrow lockstitch shadow.
            if f==1:
                end=np.hypot(x,np.maximum(0,y-842.))
                ao*=1.-.58*bell((end-16.4)/2.1)*smooth(534,575,y)
        self.normals[f]=self.panel(p,0,ao,uv,f,printing=f)
        self.blades[f]=p[0,c:-c]

    def waistband(self,f):
        bottom=self.torso[f][-1:]
        x,y,z=np.moveaxis(bottom,-1,0)
        t=samples(26,.59)[:,None]
        rib=self.duck
        ease=1-(.055 if rib else .036)*t
        cx=x*ease
        cy=y+(self.hem-y)*t
        cz=z*(1.-.052*t)-f*6.2*smooth(0,.096,t)*(1.-.57*t)*smooth(0,70,abs(z))
        if rib:
            cy+=t*(2.1*sin(x/65+.2*f)+2.1*sin(x/28.+f)+5.6*bell(x/117))
            cy+=t*.49*cos(x/10.+.5*f)
            cx+=.66*sin(x/14.+t*2.)*sin(pi*t)
            cx-=np.sign(x)*12.*t*bell((abs(x)-111.)/39.)
            # The two front facing ends pull upwards at the bottom stop.
            cy-=(11.7 if f>0 else 8.)*bell(x/8.)*smooth(.62,1.,t)
            cz+=f*bell(x/132.)*(6.8*fold(x+57-33*t,9.)+5.4*fold(x-82+54*t,14.))*sin(pi*t)
            cz-=f*bell(x/31.)*(8.4*smooth(.65,1.,t))
            cz+=f*bell(x/127.)*sin(t*pi)*(2.5*sin(x*.125+4.*t)+3.4*cos(.19*x-3.1*t))
            cz+=smooth(0,45,abs(z))*t*(3.2*sin(x/36-y/48.+1.2*t)+2.7*bell(x/114)*sin(.22*x-3*t))
        else:
            cy+=t*(1.15*sin(x/92+f*smooth(372,318,abs(x)))+.61*cos(x/42))
        cz-=f*2.5*smooth(.946,1,t)*smooth(0,70,abs(z))
        p=vec(cx,cy,cz)
        # One side seam from body to hem. The two faces have independent
        # gathering inboard, but the cut edges must meet at every row.
        if f<0:
            p[:,[0,-1]]=self.waist[1][:,[0,-1]]
        self.waist[f]=p
        u=arc(p,1)
        if rib:
            u=.034*u+.966*(cx-cx[:,:1])
        self.panel(p,12,.99-.17*bell(t/.051),vec(u-u[:,u.shape[1]//2,None],cy-y),f)
        self.turn_in(p[-1],f,7,9)

    def turn_in(self,end,f,dz,h):
        b=end[None]
        a=np.linspace(0,pi,12)[:,None]
        taper=smooth(0,50,abs(b[...,2]))
        p=b+vec(0,h*.46*sin(a),f*dz*(cos(a)-1)*taper)
        self.panel(p,88,.61+.32*cos(a),side=f)

    def sleeve(self,f,side):
        # The grid starts on the garment, turns outwards over the sleeve
        # head and continues all the way to the wrist with no buried tube.
        h=self.duck
        pit=self.pit_row
        base=self.torso[f][:pit+1,-1 if side>0 else 0]
        innerX, innerY, innerZ = np.moveaxis(base[:,None],-1,0)
        end=1795 if h else 1623
        lower=self.pit+(end-self.pit)*samples(109,.62)[1:,None]
        if h:
            # Slightly different pitch at each wrist.
            inner=line(lower,[(1321,389),(1392,369),(1500,367),(1604,369),
                               (1683,378),(1747,406),(1795,444)])
            inner+=side*3*smooth(1487,1795,lower)
            tilt=43 if side>0 else 37
        else:
            inner=line(lower,[(1040,369),(1090,351),(1220,357),(1440,364),
                              (1490,371),(1530,382),(1580,411),(1623,450)])
            tilt=57
        y=np.vstack([innerY,lower])
        root=np.vstack([innerX*side,inner])
        depth=np.vstack([innerZ,lower*0])
        u=samples(84,.12)[None,:]
        s=sin(pi*u)
        m=(1.-cos(pi*u))*.5
        near=1.-smooth(self.shoulder,self.shoulder+132,y)
        fraction=m+.425*s*(1-u)**2*near
        outer=line(y,self.outer)
        if h:
            outer+=smooth(self.shoulder,self.shoulder+95,y)*(
                side*4+2*sin(y/28.+side)+1.1*cos(y/17.)+1.2*sin(y/42.)
                -3*bell((y-1708)/24))
        else:
            outer+=smooth(self.shoulder,self.shoulder+140,y)*(1.6*sin(y/170.-side)+.5*cos(y/98.))
        x=root+(outer-root)*fraction
        cy=y+tilt*(1.-fraction)*smooth(end-217,end,y)
        if h:
            cy+=smooth(1660,end,y)*((5 if side<0 else 0)+2.85*sin(x/21.)+1.52*cos(x/9.))
        else:
            cy+=smooth(1440,end,y)*(2.3*sin(x/69.)+1.4*side)
        if h:
            amp=line(y,[(934,0),(952,11),(990,31),(1038,48),(1080,62),
                        (1156,71),(1280,89),(1405,95),(1530,104),(1670,93),
                        (1735,88),(1770,82),(1795,77)])
        else:
            amp=line(y,[(555,0),(576,9),(600,23),(635,39),(735,55),
                        (825,64),(1000,77),(1120,87),(1320,97),(1540,98),(1623,72)])
        z=depth*np.sqrt(np.maximum(0,1-fraction))+f*amp*s**.82
        if h:
            ease=.29*(1.-smooth(1057 if side*f>0 else 1108,self.pit,y))
            z+=(depth*(np.maximum(0,1-fraction)**.34)+f*amp*s**1.32*.18-z)*ease
        # Compact the underarm roll to carry a continuous shadow
        # from below the dropped shoulder to the waistband.
        z-=f*(4.6 if h else 8)*bell((x-root-8)/13.)*s**.44*smooth(self.shoulder+27,self.shoulder+140,y)
        # A short valley beneath the extension before the set-in seam.
        if h:
            z+=f*(-5*fold(x-root-12-smooth(960,1180,y)*9,20)*s**.45*bell((y-1110)/225))
            wave=.98*sin(x/31.+cy/68.+side*.8)+1.53*sin(y/36.-x/61.+f)
            if side>0:
                wave-=21*fold(y-1433+1.06*(x-435),9+.086*abs(x-448))*bell((x-479)/77)
                wave+=4.6*fold(y-1628+.79*(x-520),34)*bell((x-526)/104)
                wave-=6.4*fold(x-530-.44*(cy-1570),28)*bell((cy-1605)/185)
                wave-=7*fold(x-476+.28*(cy-1630),13)*bell((cy-1650)/102)
                wave+=12*fold(x-426+.14*(cy-1690),17)*bell((cy-1720)/111)
                wave-=11.4*fold(x-365-.59*(y-1060),13)*bell((y-1079)/68)
                wave-=6.74*fold(x-354+.13*(y-1125),15)*bell((y-1138)/52)
                wave-=5.2*fold(y-1109+.81*(x-436),14)*bell((x-413)/63)
                wave+=3.6*fold(y-1375+.62*(x-542),33)*bell((x-566)/85)
                wave-=4.82*fold(y-1675-.76*(x-510),27)*bell((x-501)/67)
            else:
                wave-=21*fold(y-1682+1.07*(x-502)+.005*(x-506)**2,15.2)*bell((x-504)/85)
                wave+=7*fold(y-1709+.85*(x-457),15)*bell((x-465)/74)
                wave-=15*fold(x-424+.21*(y-1441),17)*bell((y-1465)/91)
                wave+=6*fold(y-1214+.72*(x-438),38)*bell((x-485)/77)
                wave-=12*fold(y-1597+.84*(x-392),21)*bell((x-413)/91)
                wave+=9*fold(y-1776-.51*(x-493),20)*bell((x-500)/110)
                wave+=11.*fold(y-1146-.932*(x-383),33.)*bell((x-400)/82.)
                wave-=6.78*fold(x-491-.238*(y-1270.),25)*bell((y-1210)/75)
                wave+=7.*fold(x-470-.328*(y-1380),33.)*bell((y-1370)/129.)
                wave-=7.*fold(x-482+.183*(y-1530),47)*bell((y-1517)/116.)
            wave+=(5*sin(x/10.2+.11*side+.034*y)+2.3*cos(x/5.1-.063*y))*bell((y-end)/27)
            wave+=6.8*sin(x/25.+1.2*f+side+.3*sin(y/26.))*bell((y-end)/88)
            # Canvas folds compress at the wrist where the rib draws in.
            for xp, pitch, length in [(434,.12,59),(462,-.48,27),(493,.74,41),
                                      (512,-.24,34),(537,.35,19),(571,-.14,55)]:
                wave -= 11*fold(x-xp-pitch*(y-end)+3*sin(y/9.+xp),7.)*bell((y-end)/length)
            wave += 1.15*cos(x/17.-y/33.)+1.45*cos(x/53.+y/17.)+.88*cos(x/10.+y/13.)
            z+=f*wave*s**.66*smooth(951,1037,y)
            z-=f*11.1*bell((x-root-12.)/10.)*s**.58*bell((y-1136.)/153.)
            z+=f*8.11*fold(x-406-.097*(y-1140.),18.)*s**.55*bell((y-1207)/158)
        else:
            swell=2.3*sin((.179*y-x)/42.+.2*side)*bell((y-1050)/371)
            swell+=1.2*sin((.091*y-x)/17.+.1*side)*bell((y-1340)/275)
            swell-=9.2*bell((x-root-10)/13.)*bell((y-712)/147.)
            swell+=2.8*fold(y-1578+.89*(x-511),35)*bell((x-524)/76)
            swell-=3.7*fold(y-1640+.35*(x-540),9.4)*bell((x-514)/57)
            swell+=2.8*fold(x-479-.145*(cy-1430),23.)*bell((cy-1430.)/129.)
            z+=f*swell*s**.72*smooth(578,638,y)
        # The seam runs across the upper arm, below the turn of the
        # shoulder. Carry distance along it separately from stitch margin.
        seam=(1048+85*(1.-m) if h else 736+59*(1.-m))
        d=(cy-seam)*(.81 if h else .95)
        z+=f*s**.65*(-2.2*bell(d/3.8)+1.3*bell((d+6)/5.))
        p=vec(side*x,cy,z)
        # Ease the underarm turn across a few rows. A step in the
        # derivative here appears as a horizontal cut in grazing light.
        from scipy.ndimage import gaussian_filter1d
        band = slice(pit-13,pit+14)
        weight = bell((np.arange(-13,14)[:,None])/6.5)[...,None]
        p[band] += (gaussian_filter1d(p[band],2.5,axis=0)-p[band])*weight
        p[:pit+1,0]=base
        p[0]=base[0]
        ao=(1.-.10*bell(d/3.2)-.081*bell((y-end)/6.))
        ao=ao*(1-(.27 if h else .98)*bell((x-root)/(24. if h else 15.6))
                *smooth(self.shoulder+31,self.shoulder+133,y)
                *(1.-smooth(end-148,end-26,y)))
        if h:
            ao=1.-.62*(1.-ao)
            if f>0 and side>0:
                ao*=1.-.40*bell((y-1433+1.06*(x-435))/(5.+.098*abs(x-448)))*bell((x-476)/82)
            if f>0 and side<0:
                ao*=1.-.22*bell((y-1682+1.07*(x-502)+.005*(x-506)**2)/12.)*bell((x-504)/65)
            if f*side>0:
                # Narrow the cast shadow to the actual lap at the side.
                shade=np.maximum(0, x-root-17.*smooth(1250,1395,y))
                ao*=(1.-.74*bell(shade/(8.+.016*(y-955)))*smooth(1098,1183,y)*(1.-smooth(1631,1747,y)))
                ao*=(1.-.112*bell((x-325-.47*(y-1116))/11.)*bell((y-1135.)/62.))
            else:
                ao=1.-.71*(1.-ao)
                ao*=1.-.26*bell((x-424+.21*(y-1441))/13.)*bell((y-1441)/69.)
            ao*=1.-.62*bell((x-root)/17.)*smooth(980,1120,y)*(1.-smooth(1518,1691,y))
        n=self.panel(p,32,ao,vec(arc(p,1),d),f*side)
        n[0]=n[1]
        self.arms[f,side]=n
        # Continue the outside edge around the back of the sleeve.
        if f<0:
            other=self.arms[1,side]
            join(other[:,-1],n[:,-1])
            join(other[pit:,0],n[pit:,0])
        # Blend the pressed shoulder. Retain the fold where it turns
        # inwards to the underarm instead of smoothing across the pleat.
        body=self.normals[f][:pit+1,-1 if side>0 else 0]
        blend=(1-smooth(self.shoulder+18,self.shoulder+(137 if h else 111),innerY[:pit+1]))
        mean=unit(body+n[:pit+1,0])
        body[:]=unit(body+(mean-body)*blend)
        n[:pit+1,0]=unit(n[:pit+1,0]+(mean-n[:pit+1,0])*blend)
        self.cuff(p[-1],f,side,m,s)

    def cuff(self,end,f,side,m,s):
        t=samples(25,.52)[:,None]
        x,y,z=np.moveaxis(end[None],-1,0)
        if self.duck:
            ex,ey = 478+116*m+side*3.,1908-35*m+1.79*sin(m*pi+side*.7)
            ez=54*f
        else:
            ex,ey=493+127*m,1753-44*m+1.4*side+1.8*sin(m*pi)
            ez=52*f
        cx=x+(side*ex-x)*t+side*(1.-2*m)*8*smooth(0,.11,t)*(1.-t)
        cy=y+(ey-y)*t
        cz=z+(s**.85*ez-z)*t-7*f*smooth(0,.11,t)*(1-t)*s**.76
        if not self.duck:
            cx-=side*1.81*sin(t*pi)*m
            cy+=2.44*(sin(m*pi)**1.04)*t*cos(pi*m-.3*side)
            cz+=f*s**.88*t*(1.5*sin(x/11.)+.67*sin(x/7.+3*t))
        p=vec(cx,cy,cz)
        self.panel(p,12,.995-.19*bell(t/.078),vec(arc(p,1),arc(p,0)),f*side)
        self.turn_in(p[-1],f,5,6)

    def shell(self):
        for f in (1,-1):
            self.body(f)
            self.waistband(f)
            for side in [-1,1]:
                self.sleeve(f,side)
        c=self.yoke
        right,left=self.normals[1],self.normals[-1]
        for cols in [slice(0,c+1),slice(-c-1,None)]:
            join(right[0,cols],left[0,cols])
        for j in (0,-1):
            join(right[self.pit_row:,j],left[self.pit_row:,j])

    def z_at(self,x,y,f=1):
        """Sample shell depth along a trim line using the actual panel grids."""
        from scipy.spatial import cKDTree
        if not hasattr(self,'trees'):
            self.trees={}
        if f not in self.trees:
            parts=[self.torso[f],self.waist[f]]
            if f in self.collars:
                parts.append(self.collars[f])
            p=np.concatenate([q.reshape(-1,3) for q in parts])
            self.trees[f]=(cKDTree(p[:,:2]),p[:,2])
        tree,z=self.trees[f]
        distance,index=tree.query(vec(x,y),k=9)
        weights=1./(1.4+distance**2)
        return (z[index]*weights).sum(-1)/weights.sum(-1)

    def pipe(self,path,radius,kind=44,metal=False,up=(0,0,1),segments=12,shade=1.):
        path=self.world(path)
        tang=unit(np.gradient(path,axis=0))
        n=unit(np.cross(tang,up))
        b=np.cross(tang,n)
        a=np.linspace(0,2*pi,segments+1)
        p=path[:,None]+radius/self.scale*(n[:,None]*cos(a)[:,None]+b[:,None]*sin(a)[:,None])
        patch(p,kind,shade,vec(arc(p,1),arc(p,0)),wrap=True,metal=metal)
        return p

    def stand(self):
        # Cut a continuous stand around the two shoulder points. The
        # visible rim, thermal lining and shell share both side edges.
        t=samples(64,.54)[:,None]
        v=samples(67,.44)[:,None]
        rim=samples(13,.35)[:,None,None]
        norm={}
        for f in (1,-1):
            bottom=self.blades[f][None]
            q=bottom[...,0]/self.neck
            span=np.sqrt(np.maximum(0.,1.-q*q))
            # Roll over the ears, with more room for the fold at the
            # zipper. Ease the two halves independently between joins.
            x=85.7*q+.92*sin(4.1*q)*span+1.9*sin(4.3*q)*bell((q+.49)/.37)*span
            z=f*(107.7 if f>0 else 97.)*span
            x+=1.35*span*sin(.061*z+1.67*q)
            x+=6.91*q*span**1.33
            y=361.9+2.3*q+1.03*cos(6.25*q)
            if f>0:
                y+=168.3*(1.-abs(q)**2.59)**.923
                y+=span*(2.7*bell((q+.269)/.16)-2.8*bell((q-.471)/.163))
                z+=span*(5.8*bell(q/.55)-4.6*bell((q+.615)/.19))
            else:
                y+=12.47*span**2+1.31*cos(q*9.4)*span
            end=vec(x,y,z)
            p=end+(bottom-end)*t[...,None]
            lift=1.-abs(q)**3.1
            p[...,0]+=8.85*q*sin(t*pi)-1.62*sin(3.48*q+3.4*t)*sin(pi*t)
            p[...,0]+=q*bell((abs(q)-.93)/.212)*(2.58*bell((t-.105)/.105)-1.85*bell((t-.337)/.162))
            p[...,1]+=2.1*sin(t*pi)*cos(3*q)-1.75*abs(q)**6*bell((t-.111)/.092)
            # Round the top of the fold where the edge curls back.
            p[...,0]-=q*3.71*bell(t/.071)
            p[...,1]+=3.2*q**6*bell(t/.075)
            push=6.6*sin(t*pi)-3.14*bell((t-.954)/.034)+2.13*bell((t-.886)/.051)+2.2*bell((t-.078)/.048)
            if f>0:
                push=push-31.5*bell((q+.94-.49*t)/.178)*bell((t-.711)/.38)
                push+=9.*bell((q+.86-.34*t)/.159)*bell((t-.54)/.37)
                push+=5.*bell((q+.56-.42*t)/.216)*bell((t-.389)/.245)
                push-=3.1*bell((q-.54-.1*t)/.21)*bell((t-.45)/.29)
                push-=3.66*bell((t-.149)/.057)*smooth(.071,.38,abs(q))
                push+=1.5*bell((t-.882)/.045)*sin(17.*q)
                push-=4.5*bell((q-.71-.04*t)/.12)*bell((t-.66)/.26)
            p[...,2]+=f*push*lift
            p[-1]=bottom[0]
            ds=arc(p,0)
            ao=1.-.47*bell((1-t)/.026)-.12*bell((t-.069)/.023)
            if f==1:
                ao=ao*(1.-.89*bell((q+.943-.49*t)/.153)*bell((t-.702)/.34))
                ao*=1.-.51*bell((abs(p[...,0])-16.6)/2.5)
            shell=self.panel(p,52,ao,vec(arc(p,1),ds[-1:]-ds),f)
            self.collars[f]=p
            # Cut grain around the neck rather than projecting through a
            # flat rectangle behind it. The lining continues into the
            # shoulders past every sight line through the neck opening.
            thick=7.81+1.12*sin(t*pi)
            inside=p-vec(q*thick,-1.66*span,f*thick*span)
            inside[...,1]+=.84+1.26*(1.-t)*span
            inside[...,2]+=f*span*(1.6*bell((t-.95)/.036)-2.56*bell((t-.89)/.071))
            throat=inside[-1:]
            # The front and back lining meet at each shoulder. Their
            # common sides flare outward behind the dropped armholes.
            y=throat[...,1]+v*(887.-throat[...,1])
            run=y-throat[...,1]
            x=throat[...,0]+q*run*(.353-.089*span)
            z=throat[...,2]+(f*span*(88.+10.*bell((q+.47)/.21))-throat[...,2])*smooth(0,112.,run)
            z-=f*span*(2.98*bell((run-4.)/3.4)+1.76*bell((run-15.)/6.6))
            z+=f*span*(1.77*sin(.032*y+2.3*q)-.83*cos(.035*y-4.*q))*smooth(0,62.,run)
            inset=vec(x,y,z)
            inset[0]=throat[0]
            heat=np.vstack([inside,inset[1:]])
            fall=arc(heat,0)-arc(inside,0)[-1:]
            dye=.945-.235*bell(fall/3.4)-.106*bell((fall-13)/2.3)-.56*smooth(32.,330.,fall)
            backing=self.panel(heat,70,dye,vec(arc(heat,1),fall),-f)
            # A self-fabric fold turns over the inner facing. Both ends
            # of the arc use the exact edge loop, including the zipper.
            edge=(1.-rim)*p[:1]+rim*inside[:1]-vec(0,3.6,0)*sin(pi*rim)
            rolled=self.panel(edge,71,.98,vec(arc(edge,1),arc(edge,0)),-f)
            join(rolled[0],shell[0])
            join(rolled[-1],backing[0])
            norm[f]=(shell,backing,rolled)
        for j in (0,-1):
            for front,back in zip(norm[1],norm[-1]):
                join(front[:,j],back[:,j])


    def trim_z(self,x,y):
        # A narrow placket follows the depth of the highest shell point
        # under it, with a small allowance for the rolled seam.
        width=27 if self.duck else 16
        if not hasattr(self,'centre_line'):
            p=np.concatenate([r.reshape(-1,3) for r in
                              [self.collars.get(1,self.torso[1]),self.torso[1],self.waist[1]]])
            p=p[abs(p[:,0])<width+4]
            band=np.arange(np.floor(p[:,1].min()),np.ceil(p[:,1].max())+1,3)
            z=[np.max(p[abs(p[:,1]-y0)<9,2],initial=-1.) for y0 in band]
            from scipy.ndimage import gaussian_filter1d
            self.centre_line=(band,gaussian_filter1d(z,1.25))
        return np.interp(y,*self.centre_line)

    def zip(self):
        h=self.duck
        y0,y1,outer,margin=(980.,1794.,23.,4.) if h else (530.,857.,16.1,4.3)
        u,v=grid(217 if h else 137,42)
        mid=v*(y1-y0)+y0
        dx=1.45*sin(mid/77.-.3)+.64*sin(mid/28.) if h else .28*sin(mid/34.)
        x=(2*u-1)*outer
        y=mid if h else mid-15.45*(1-np.sqrt(np.maximum(0,1.-(2*u-1)**2)))*v**7
        if h:
            hem=self.waist[1][-1]
            hem_y=np.interp(x[-1]+dx[-1],hem[:,0],hem[:,1])
            y=y+(hem_y-y1)*smooth(.969,1.,v)
        else:
            y=y-.83*(2*u-1)**2*(1-v)**8
        z=self.trim_z(x,y)
        roll=3.7*bell((abs(x)-margin-1)/3.6)+1.45*bell((abs(x)-outer+3)/2.)
        z+=2.75+roll-1.76*bell(x/2.97)
        if h:
            z+=2.37*smooth(1395,1436,y)+1.35*bell((y-1140.)/53.)
            z+=1.67*bell((y-1752.)/74.)
            z+=1.2*bell((y-1100)/46.)
            z+=2.25*smooth(984.,1011.,y)*(1.-smooth(1770.,1794.,y))
            z+=1.2*sin(y/19.+x/20.)*bell((x+14)/18.)
            z+=.58*bell((x+8)/3.1)+1.8*bell(x/4)*smooth(1005,1045,y)
            z+=1.55*sin(y/9.45+.28*x)*bell((y-1749.)/49.)-3.2*bell(x/4.)*smooth(1718.,1785.,y)
            # Lose the pocket allowance at the waist. Follow the face
            # of the gathered centre insert all the way to the hem.
            shell=self.z_at(x+dx,y)
            allowance=5.1-2.2*smooth(1685.,1718.,y)
            z+=(shell+allowance+roll*.41-z)*smooth(1637.,1698.,y)*smooth(7.,22.,abs(x))
            zband=shell+3.1+roll*.64-1.35*bell(x/2.97)
            z+=(zband-z)*smooth(1695,1731,y)
            z+=(np.interp(x[-1]+dx[-1],hem[:,0],hem[:,2])+1.26-z)*smooth(.982,1.,v)
        else:
            return_edge=np.hypot(x,np.maximum(0,y-(y1-15.45)))
            z+=1.76*bell((return_edge-13.5)/2.6)+1.42*bell((return_edge-6.4)/2.8)
            # Round the narrow welt through the U-shaped end of the zip.
            z-=.48*bell((return_edge-9.5)/2.6)
            z+=.98*smooth(838.,852.,y)+.21*sin(y*1.06+x/11.)
            z-=1.76*smooth(841.,857.,y)
        # Tape enclosed by self-fabric welts with a rounded return.
        p=vec(x+dx,y,z)
        self.panel(p,56,1.-(.172 if h else .51)*bell(x/(1.8 if h else 4.35))-.14*bell((abs(x)-outer)/1.6),
                   vec(x,y-y0))
        for j in (0,-1):
            edge=p[:,j]
            # The facing is sewn into the front. Its folded return
            # reaches the actual shell even at the deepest gathers.
            inner=edge.copy()
            inner[:,2]=np.minimum(edge[:,2]-5.4,self.z_at(edge[:,0],edge[:,1])-4.7)
            self.panel(np.stack([edge,inner],axis=1),56,.67,side=1 if j==0 else -1)
        if not h:
            inner=p[-1].copy()
            inner[:,2]=self.z_at(inner[:,0],inner[:,1])-4.
            self.panel(np.stack([p[-1],inner]),56,.6)
            trim=np.concatenate([p[:-1,0],p[-1],p[-2::-1,-1]])
            self.pipe(trim+vec(0,0,.58),1.21,58,shade=.69)
        # Cast teeth alternating down the two tapes.
        cy=np.arange(y0+3,y1-(21 if h else 15),3.12 if h else 2.90)
        cx=1.45*sin(cy/77.-.3)+.64*sin(cy/28.) if h else .28*sin(cy/34.)
        cz=self.trim_z(cx,cy)+(3.45+2.37*smooth(1395,1436,cy) if h else 2.38)
        if h:
            cz+=(self.z_at(cx,cy)-.56-cz)*smooth(1695.,1731.,cy)
        xyz=self.world(vec(cx,cy,cz))
        teeth(*xyz.T)
        # Rounded slider body, bridge and hollow nickel / brass pull.
        def block(x,y,z,l,w,r,p=.56):
            oval(*self.world(vec(x,y,z)),l/self.scale,w/self.scale,r/self.scale,p)
        x0=cx[0];radius=5.13 if not h else 8.35
        z0=cz[0]+4.6
        block(x0,y0+6,z0,radius,6.8,3.5)
        block(x0,y0+12,z0+3,2.7,7.1,2.6)
        a=np.linspace(0,2*pi,43)
        u=np.array([0,.08,.19,.81,.92,1])[:,None]
        pull=51 if h else 38
        w=radius*(1-.47*u)
        height=(pull*.435)*(1-.32*u)
        lx=w*sp(cos(a),.29)
        ly=height*sp(sin(a),.31)
        zz=z0+7.3+1.5*sin(pi*u)+1.3*cos(a)+ly*.20
        xx=x0+lx+.106*(ly+height)
        yy=y0+9+pull*.39+ly
        ring=vec(xx,yy,zz)
        self.panel(ring,metal=True)
        self.panel(np.stack((ring[-1],ring[-1]-vec(0,0,2.1))),metal=True)
        self.panel(np.stack((ring[0],ring[0]-vec(0,0,2.1))),metal=True,side=-1)
        block(x0+2.6,y0+pull*.83,z0+10.2,radius*.84,pull*.188,1.22)
        if h:
            block(cx[-1],y1-22,cz[-1],3.65,5.21,1.84)
        else:
            block(cx[-1],y1-16,cz[-1],2.06,1.56,1.8)

    def hood(self):
        # Sweep from the front edge over the temple to centre back.
        # Each cross section below is (x, y, z) from the mouth to the
        # nape. The first row is sewn to the exact neck cut on the body.
        rail=np.array([0,.08,.17,.265,.365,.448,.53,.61,.72,.84,1.])
        profiles=np.array([
          [[0,982,154],[58,975,141],[116,948,109],[174,856,0],[121,876,-131],[66,883,-147],[0,884,-153]],
          [[12,946,177],[54,939,165],[120,908,119],[162,829,0],[136,848,-113],[77,858,-143],[0,864,-145]],
          [[33,901,177],[74,895,167],[128,868,139],[162,802,0],[149,818,-124],[88,826,-159],[0,829,-165]],
          [[80,857,183],[108,847,168],[138,835,145],[173,763,8],[155,775,-128],[94,781,-164],[0,788,-177]],
          [[146,807,184],[158,800,171],[165,787,150],[193,725,9],[160,734,-135],[93,744,-170],[0,748,-191]],
          [[178,772,184],[191,766,168],[192,755,151],[202,693,8],[163,699,-131],[95,704,-171],[0,710,-188]],
          [[196,728,188],[202,724,167],[204,704,149],[195,651,7],[157,663,-125],[94,668,-166],[0,669,-184]],
          [[197,691,194],[201,685,171],[198,675,148],[181,617,7],[142,625,-118],[87,629,-161],[0,635,-176]],
          [[165,669,197],[169,650,175],[165,631,152],[142,575,6],[119,584,-103],[76,592,-136],[0,596,-156]],
          [[98,657,205],[98,625,186],[98,601,157],[87,540,4],[73,548,-80],[48,552,-116],[0,559,-128]],
          [[0,655,215],[0,620,190],[0,589,163],[0,533,2],[0,536,-54],[0,541,-81],[0,544,-91]]
        ],dtype=float)
        v=samples(167,.22)
        m=self.N//2
        u=np.linspace(0.,1.,self.N+1)
        cuts=[0.,.094,.195,.5,.722,.855,1.]
        rings=CubicSpline(rail,profiles,axis=0)(v)
        loft=CubicSpline(cuts,rings,axis=1)(u)
        surf={}
        interior={}
        self.cheeks={}
        for side in [-1,1]:
            front=self.blades[1][m::side]
            back=self.blades[-1][m::side][::-1]
            edge=np.concatenate((front,back[1:]),axis=0)
            p=loft.copy()
            p[...,0]*=side
            mu=v[:,None];t=u[None,:]
            p+=(edge[None]-p[:1])*(1-smooth(0.,.167,mu))[...,None]
            x,y,z=np.moveaxis(p,-1,0)
            a=x*side
            at_edge=1.-smooth(0,.116,t)
            free=smooth(0,.075,mu)
            spread=free*smooth(0,.18,1-t)*smooth(.99,.83,mu)
            # Lay folds under the cheeks and hand-set the curved crown.
            r=1.34*sin(.08*y+.078*x+.047*z)+1.22*sin(.163*y+.027*z-.02*x)
            r+=2.32*cos(y/29.+x/36.)+1.24*sin(z/23.+x/34.+.7)
            r-=6*fold(.077*z-.031*y+15.1-.008*x,1.12)*bell((y-815)/98)
            r-=5*fold(z-69+.51*(y-870),17)*bell((y-844)/92)
            r+=4.1*fold(y-610-.36*x+.41*(z-115),13)*bell((y-583)/48)
            edge_waves=.71*sin(1.4*x+.33*y)+.80*cos(.49*x+.17*y)+1.11*cos(x/6.-y/10.)
            r+=at_edge*(.63*edge_waves+.48*cos(y/4.3+x/4.6))
            r+=2.54*sin(x/8.3+y/21.+.64*cos(x/8.1))*bell((y-657.)/27.)
            r-=4.1*fold(y-590.+.28*x,9.)*bell((x-71.)/75.)
            r+=2.6*fold(y-625-.12*x,12)*bell((x-88)/73)
            above=smooth(744,631,y)
            p[...,0]+=(side*r*(1.-above*.74)+side*3.6*sin(y/44.)+5.5)*spread
            p[...,0]+=side*6.*spread*bell((y-728.)/94.)
            p[...,0]+=side*8.8*at_edge*bell((y-973.)/23.)*smooth(0,.024,mu)
            p[...,0]+=side*4.85*fold(y-798.+side*.032*x,11.)*spread*bell((z-61.)/105.)
            p[...,0]+=side*4.5*at_edge*bell((y-723.)/29.)
            if side>0:
                p[...,0]-=6*at_edge*bell((y-879.)/23.)
                p[...,2]-=12.*fold(x-98+.89*(y-855.),6.)*spread*bell((y-855.)/86.)
            p[...,1]+=(r*.93+3.3*sin(x/83.+.3))*(.27+.73*above)*free
            p[...,2]+=r*spread*.84
            p[...,2]+=(-9.*bell((a-58.-.62*(945-y))/17.)+7.*sin((z-2*y)/30.))*spread*bell((y-879.)/87.)
            # Thread channels stamped into the shell on both sides.
            d=abs(x-6.-4.2*sin((z-130.)/62.))-64.
            casing=arc(p,1)
            lower=arc(p,0)
            p[...,1]+=(1.2*bell(d/3.)-.85*bell((d-5)/3.))*above
            p[...,2]-=1.2*bell((casing-42)/3.5)*spread
            p[...,2]-=smooth(-75,-140,z)*.55*bell((y-873.)/25.)
            p[...,2]-=17*fold(x-side*(81+.65*(855-y)),11.4)*spread*bell((y-866)/90.)
            p[...,2]-=13.*fold(x-side*(92.+.77*(890-y)),9.1)*spread*bell((y-886)/86.)
            p[...,2]+=6*fold(x-side*(63+.52*(877-y)),13.4)*spread*bell((y-866)/90.)
            # The outside of the back neck rolls back over its seam.
            back=smooth(.56,.87,t)
            p[...,2]-=back*smooth(0,.067,mu)*bell((mu-.085)/.125)*17.
            # Close the centre join at both ends of the hood, including
            # the corner where the drawcord casing turns inside.
            p[-1,:,0]=0
            p[:,-1,0]=0
            if side>0:
                p[-1]=self.cheeks[-1][-1]
                p[:,-1]=self.cheeks[-1][:,-1]
            p[0]=edge
            self.cheeks[side]=p
            # First UV component is distance from the hood opening,
            # second is the twin-needle line along the centre strip.
            hood_ao=.995-.114*bell((casing-43.)/3.)-.21*bell(lower/4.6)
            hood_ao*=1.-.49*bell((casing-17.)/5.7)*bell((y-877.)/67.)*(1. if side>0 else .15)
            hood_ao*=1.-.77*bell((x-side*36.)/12.1)*bell((y-944.)/13.5)*smooth(112,158,z)
            hood_ao-=.29*bell((x-side*(82+.69*(870-y)))/8.1)*spread*bell((y-867)/95.)
            surf[side]=self.panel(p,64,hood_ao,
                                  vec(casing,d),-side)
            # Plush blanket follows the inner volume. Cut to each side
            # of centre back, with a natural break in the check repeat.
            center=vec(0,748.,-3)
            lining=center+(p-center)*vec(.951,.954,.886)
            front=smooth(77.,144.,z)*smooth(888.,953.,y)
            lining[...,1]+=front*10.5
            lining[...,2]-=2.3
            lining[...,0]*=1.-.041*bell((y-767)/48)*smooth(-90.,118.,z)
            lining[...,0]*=1-.031*bell((y-832.)/88)
            lining[...,2]+=5.3*sin((x-36)/23.)*bell((y-789.)/159.)*smooth(-13,-97,z)
            lining[...,0]-=side*23*bell((z-53+.61*(y-854))/47)*spread
            # Two soft returns on the inside of the hood, out of phase
            # with the shell. Fold the warp around the curved opening.
            ix,iy,iz=np.moveaxis(lining,-1,0)
            lining[...,2]+=50*bell((abs(ix)+.25*(iy-704)-126.)/20.)*smooth(72,-67,iz)*bell((iy-738.)/116.)
            lining[...,2]+=8*sin(ix/28.+.04*iy)*smooth(98,-24,iz)*bell((iy-705.)/91.)
            # Bias the plaid slightly as the fold falls into the hood.
            along=x+5.+.083*(y-772.)+2.5*sin(y/26.)+4.6*sin(x/59.)+.68*side*smooth(-138,79,z)*abs(z+141)
            along+=side*10*bell((abs(x)-118+.22*(y-718))/18.)*smooth(-20,-106,z)
            drop=lining[...,1]+.046*lining[...,2]+3.*cos(x/57.)+.3*abs(x)*smooth(-90,150,z)+33.
            if side<0:
                left_lining=lining
            else:
                lining[-1]=left_lining[-1]
                lining[:,-1]=left_lining[:,-1]
            interior[side]=self.panel(lining,72,.98,vec(along,drop-754),side)
            a=np.linspace(0.,1.,18)[None,:,None]
            tangent=unit(p[:,1]-p[:,0])
            # The gathered fold is a padded return, not a flat cut edge.
            rim=p[:,0:1]*(1-a)+a*lining[:,0:1]-tangent[:,None]*sin(pi*a)*7.4
            rim[...,0]+=side*(1.12*sin(v*149)+1.6*cos(v*55))[:,None]*sin(pi*a[...,0])*spread[:,:1]
            # Smoothly return the casing from the crown to the lining.
            from scipy.ndimage import gaussian_filter1d
            slot=sin(pi*a)
            rim+=(gaussian_filter1d(rim,1.4,axis=0)-rim)*slot
            if side<0:
                left_rim=rim
            else:
                rim[-1]=left_rim[-1]
            rim[:,0]=p[:,0]
            rim[:,-1]=lining[:,0]
            self.panel(rim,68,1.-.23*a[...,0],vec(arc(rim,1),arc(rim,0)),side)
            self.panel(np.stack((p[0],lining[0])),68,.76,side=side)
        for data in (surf,interior):
            join(data[-1][-1],data[1][-1])
            join(data[-1][:,-1],data[1][:,-1])
        # Continue the facing into the back neck exactly on the cut.
        # The band follows the back panel instead of bridging the throat.
        neck=self.blades[-1][None,:,:]
        v=np.linspace(0,1,32)[:,None]
        x,y,z=np.moveaxis(neck,-1,0)
        p=vec(x*(.945-.09*v),y-6+153*v,z*.875+6+8*v+4*cos(x/47))
        self.panel(p,74,.72)
        # The canvas hanger loop is caught into the inside back seam.
        u=np.linspace(-1.,1.,53)
        a=np.linspace(-1.,1.,13)[:,None]
        depth=1.-u*u
        # Both ends disappear beneath the neck facing. Its rolled centre
        # sits proud of the facing so it catches a narrow strip of light.
        loop=vec((12.7+a*4.15)*u,868.3+27.*depth**.68+a*5.6*depth**1.38,
                 -133.2+35.3*depth**.74-1.21*a*a)
        self.panel(loop,76,.68-.19*a*a,vec(arc(loop,1),arc(loop,0)),1)
        self.cords()
    def cords(self):
        for side in (-1,1):
            p=self.cheeks[side]
            loc=p.reshape(-1,3)
            idx=np.argmin(((loc[:,0]-side*37)**2+(loc[:,1]-944)**2)+.10*(loc[:,2]-173)**2)
            x,y,z=loc[idx]
            z+=3.4
            # Washer, rolled brass eyelet and the mouth of the hole.
            u,v=grid(17,49)
            a=2*pi*u
            radius=7.45+2.55*cos(v*2*pi)
            eye=vec(x+radius*cos(a),y+radius*sin(a),z+2.75*sin(v*2*pi))
            self.panel(eye,metal=True,side=-1,wrap=True)
            self.panel(vec(x+5.56*cos(a)*(1-v),y+5.56*sin(a)*(1-v),z+.9),88,.19,side=1,wrap=True)
            end=1202 if side>0 else 1190
            anchors=[[x,y,z+2.1],[x,y-2.2,z+9],[x+side*3.6,y+4,z+15],
                     [x+side*8,975,z+18],[side*53.,1026.,194.],[side*58.,1128.,182.],
                     [side*64.,end,169.]]
            chord=np.cumsum(np.r_[0,np.linalg.norm(np.diff(anchors,axis=0),axis=1)])
            path=CubicSpline(chord,anchors)(np.linspace(0,chord[-1],96))
            self.pipe(path,5.36,44,segments=19,shade=.87)
            # The tips are crimped onto two independent free ends.
            a=np.linspace(0,1,7)
            tail=path[-1]+a[:,None]*vec(1.4*side,26.,-3.6)
            self.pipe(tail,4.44,metal=True)
            self.pipe(tail[:2],4.86,metal=True)
            oval(*self.world(tail[-1]),.122,.038,.122,.72)

    def pockets(self):
        # Split pouch with a swept hand opening and a double-needle return.
        # Cut the patch on the same grain as the body and float its mouth.
        t=samples(117,.59)[:,None]
        u=samples(98,.55)[None,:]
        from scipy.interpolate import LinearNDInterpolator
        # Build the support from the actual shell triangles at the pouch.
        patch=self.torso[1]
        strip=patch[(patch[...,1]>=1381)&(np.abs(patch[...,0])<330)]
        support=LinearNDInterpolator(strip[:,:2],strip[:,2])
        for side in [-1,1]:
            top=1429+(2.6 if side>0 else 0)
            y=top+(self.join-top)*t
            edge=line(y,[(1429,181),(1445,186),(1496,197),(1546,216),
                         (1581,244),(1601,269),(1619,299),(1622,301),(1656,299),(1714,291)])
            x=(11+(edge-11)*u)*side
            y=y+t*self.ease_hem(x,1)+1.15*sin(x/36.+t*.7)+2.3*cos(x/86.+1.3)*bell(t/.1)
            dy=y-top
            distance=(edge-abs(x))/np.hypot(np.gradient(edge,axis=0)/np.gradient(y,axis=0),1.)
            lining=self.z_at(x,y)
            from scipy.ndimage import gaussian_filter
            lining=gaussian_filter(lining,.79)
            lip=smooth(1437,1512,y)*(1.-smooth(1590,1629,y))
            z=lining+4.3+2.31*bell((distance-6.)/6.)
            z+=lip*bell(distance/38.)*(9.+3.3*cos(y/27.+side))
            z+=1.68*bell((dy-6.)/3.86)+1.06*sin(y/17.+x/28.)
            z-=2.*smooth(1694,1714,y)
            z+=3.3*bell((dy-5.)/5.3)*bell((x+94)/79)
            z+=1.6*bell(distance/22)*cos(.082*y+.027*x)
            z-=6.6*fold(x+188.-.53*(y-1605.),12.5)*bell((y-1605.)/76.)
            z+=4.96*fold(x+174.-.44*(y-1604.),10.7)*bell((y-1604.)/79.)
            z-=11.6*fold(x+118.-.60*(y-1683),8.7)*bell((y-1683)/26.)
            z-=5.8*fold(y-1654-.88*(x+137),10.)*bell((x+141)/50.)
            z-=9*fold(x-88-.47*(y-1699),9.)*bell((y-1699)/31.)
            z-=7.6*fold(x+29.+.18*(y-1570),7.)*bell((y-1570)/79.)
            z+=5.2*bell(distance/14.)*bell((y-1519)/65.)
            # Preserve clearance over every compression fold in the shell.
            # A short soft maximum lets deeper creases lift the pocket.
            seat=support(x,y)
            seat=np.where(np.isfinite(seat),seat,lining)+2.14
            z=.5*(z+seat+np.sqrt((z-seat)**2+3.2))
            # Do not cover the centre placket with either pocket.
            z-=(1.-smooth(11.,24.,abs(x)))*6.
            p=vec(x,y,z)
            shade=.99-.072*bell(distance/3.6)
            if side<0:
                shade-=.47*bell((y-1655-.84*(x+135))/6.)*bell((x+133)/53)
                shade-=.28*bell((x+177.-.27*(y-1694))/5.)*bell((y-1694)/28)
                shade-=.36*bell((x+189.-.39*(y-1605.))/9.)*bell((y-1603.)/77.)
            shade*=1.-.13*bell((distance-11.8)/3.3)*lip
            shade*=1.-.51*bell((x-88.-.47*(y-1699))/6.1)*bell((y-1699)/33.)
            shade*=1.-.31*bell((x+29.+.18*(y-1570))/4.86)*bell((y-1570)/72.)
            shade*=1.-.45*bell((x+118.-.60*(y-1683))/4.4)*bell((y-1683)/26.)
            self.panel(p,48,shade,vec(distance,dy),side)
            for edge0 in [p[:,-1],p[0],p[-1]]:
                under=edge0.copy()
                under[:,2]-=23.
                self.panel(np.stack([edge0,under]),48,.59,side=side)


    def build(self,dest):
        self.shell()
        if self.duck:
            self.hood()
            self.pockets()
        else:
            self.stand()
        self.zip()
        export_model(Path(dest),self.style)


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('quarter-zip', 'hooded-petrol-jacket'):
        sys.exit('Usage: studio-outerwear.py {quarter-zip,hooded-petrol-jacket} <destination>')
    Coat(sys.argv[1]).build(sys.argv[2])
