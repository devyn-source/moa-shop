"""Cut the development fleece and hooded duck jacket for the 3D review.

Run studio-outerwear.py {quarter-zip,hooded-petrol-jacket} <destination>.
Then node scripts/studio-transfer.mjs bin/visibility <destination>/models 2048 <style>.
Draft in a front elevation with positive Y down. Convert to Y-up in inches
at the mesh boundary. Landmarks describe the presentation sample only.
The front, back, neck and sleeves reuse the actual cut edges of the shell.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from studio_hood import close_crown, ease_neck, drawcord, hood_seams, punch, set_eyelet
from studio_zip import teeth, mount_slide, stop
from studio_mesh import (arc, bell, cloth, cos, export_model, furrow, grid, hardware,
                         patch, pi, sin, smooth, unit, vec)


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
            # The quarter zip borrows the fleece block, pose and
            # high-point datum from the heavyweight hoodie.
            self.scale, self.hem = 46.,1666.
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
            dy+=casing*(.47*sin(x/4.+z/71.)+.54*cos(x/3.64)+1.1*cos(x/13.))
            dz=.32*sin(x/17.+y/13.+fall)+.43*cos(y/21.-x/32.+fall)
            dz+=edge*(.26*sin(x/8.+y/23.+fall)+.32*sin(y/11.-x/12.+.6*cos(x/29.)))
            dz+=edge*(wrist+hem)*(3.1*sin(x/6.3+.63*sin(y/11.))+1.9*cos(x/8.-y/14.))
            dz+=casing*(2.21*cos(x/6.7+y/31.)+1.4*sin(x/4.5+y/26.))
            # The lining and hood hold their shape. Press the main panels
            # and leave a little ease only where the rib draws in.
            weight=.34+.66*smooth(970.,694.,y)
            dx*=weight
            dy*=weight
            dz*=weight
            # The weight of the canvas pulls the wrists forward of the
            # side seam. Ease out the back above the waistband.
            dz+=z*.073*bell((y-1230.)/288.)+7.1*sin((y-980.)/122.)*smooth(782.,1126.,y)
            dz+=smooth(339.,493.,a)*(26.*smooth(1478.,1775.,y)-9.*bell((y-1440.)/189.))
            # Bring the two cut edges inwards at the depth of the
            takeup=smooth(268.,388.,a)*smooth(508.,393.,a)
            dx-=np.sign(x)*24.8*takeup*bell((z-6.)/74.)*smooth(1158.,1351.,y)*smooth(1777.,1645.,y)
            # Let the lining hold the hood just clear of the cheek.
            dx+=.049*x*bell((y-768.)/142.)*smooth(15.,127.,a)
            dy+=3.6*bell((y-638.)/154.)*cos(x/117.)
            # Length through the lower patch and rib without lowering
            # the chest. Leave the sleeve heads at the shoulder.
            dy+=13.7*smooth(1425.,1784.,y)*(1.-smooth(359.,440.,a))
            dy+=8.8*smooth(1520.,1805.,y)*smooth(359.,440.,a)
            p=p+vec(dx,dy,dz)
        p=(p-vec(0,self.hem,0))*vec(1,-1,1)/self.scale
        return p

    def panel(self,p,kind=0,ao=1,uv=None,side=1,metal=False,wrap=False,printing=0):
        if uv is None:
            uv=vec(p[...,0],p[...,1]-self.hem)
        posed=self.world(p)
        if kind==12 and self.duck and p.shape[1]>120:
            # The waistband absorbs gathers at the attachment and
            # spreads them over the depth of the rib. Work by distance
            # to avoid compressing the rows beside the facing.
            q=posed
            for k in range(1,len(q)):
                x,_,z=q[k].T
                u=np.linspace(x.min(),x.max(),620)
                order=x.argsort()
                depth=gaussian_filter1d(np.interp(u,x[order],z[order]),18.4)
                fade=smooth(.013,.337,k/(len(q)-1))
                mask=smooth(2.38,3.51,abs(x))*smooth(9.47,8.31,abs(x))
                mask[[0,-1]]=0.
                z+=.614*fade*mask*(np.interp(x,u,depth)-z)
        patch(posed,kind,ao,uv/self.scale,print_side=printing,
              flip=side>0,metal=metal,wrap=wrap)
        return (hardware if metal else cloth)[-1][1].reshape(p.shape)

    def ease_hem(self,x,f):
        a=abs(x)
        return .59*(2.67*sin(x/86+.7*f*smooth(330.,288.,a))+.77*cos(x/29)+1.1*sin(x/16+.4*f*smooth(328,290,a))
                -2.4*bell((x+158)/30)+3*bell((a-336)/22))

    def surface(self,x,y,f):
        """Depth of the shell, inboard of the small armhole roll."""
        a=abs(x)
        # Thick washed canvas breaks in broad planes. Ease up the
        # straight grain into the shoulder, pocket and hem seams.
        z=151+10*cos(x/182.+.46*f)+4.7*sin(y/146.)
        z+=1.82*cos(x/78.-y/237.)+.72*sin(x/47.+y/91.+f)
        # A soft break along the selvage, coming out of the armhole.
        g=a+.068*(y-1310)+5.3*sin(y/95.+f)
        z+=(5.92*fold(g-286,32.)-3.66*fold(g-333,24.))*bell((y-1327)/334.)
        z+=1.28*bell((y-1433.)/12.7)*smooth(244.,82.,a)*smooth(12.,63.,a)*(f>0)
        # Short uneven darts gather the shell into the rib.
        for c,lean,amp,w,h in [(-338,-.32,13,9,63),(-292,.48,13,12,46),
                               (-238,-.64,11,13,52),(-202,.23,10,13,28),
                               (-146,.47,8,13,31),(-85,-.61,12,10,33),
                               (89,-.41,7,10,33),(167,.48,11,16,40),
                               (221,-.55,5,9,49),(267,.21,6,12,42),
                               (317,.61,11,9,54),(369,-.31,9,14,56)]:
            z-=.29*amp*fold(x-c+lean*(y-1715)+3*sin(y/12.+c),w)*bell((y-1715)/h)
        z+=.40*bell((y-1711)/33.)*(2.6*sin(x/11.+.65*sin(y/20.+f))+1.58*cos(x/6.3+.024*y))
        z+=2.8*bell((y-1706.)/7.)-2.1*bell((y-1713.)/4.)
        # Ease the flat shell over the apex of the shoulder.
        over = self.nape+(self.shoulder-self.nape)*(a-self.neck)/(self.high-self.neck)
        drop = np.maximum(0,y-over)
        return z*np.sqrt(np.maximum(0,1.-np.exp(-drop/43)))

    def body(self,f):
        c=self.yoke
        # Neck line and eased shoulder extension share their edge loops.
        q=np.linspace(-1,1,self.N+1)
        middle=self.neck*(.09*q+.91*sin(q*pi/2))
        end=self.neck+(self.high-self.neck)*samples(c+1,.962 if self.duck else .84)[1:]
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
        x+=.24*smooth(0,170,y-top)*((a/self.high)**2)*(3.7*sin(y/91.)+6*cos(y/152.)+.9*sin(y/19.))
        y=y+smooth(self.join-124,self.join,y)*self.ease_hem(x,f)
        shoulder=(self.nape+(self.shoulder-self.nape)*(a-self.neck)/(self.high-self.neck)
                  -1.9*sin(reach*pi))
        y0=y-np.broadcast_to(shoulder,y.shape)
        # The roll starts at the shoulder and closes below the armhole.
        radius=32 if self.duck else 27.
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
        # Instead of bursting from a pinched armhole, the dropped
        # shoulder lies over the sleeve until the armpit breaks.
        onset=np.where(x*f<0,1006.,986.)
        turn*=.32+.68*smooth(onset,self.pit,y)
        z*=1-turn
        z[0,:c+1]=0
        z[0,-c-1:]=0
        z[self.pit_row:,[0,-1]]=0
        p=vec(x,y,z)
        ease_neck(p,self.N//2)
        self.torso[f]=p
        # On the roll of a shoulder a small vertical drop can cover half
        # the sleeve depth. Stitch distances follow the cloth itself.
        uv=vec(x,arc(p,0))
        ao=1.-.045*turn-.09*bell((y-self.join)/5)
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
            cx-=np.sign(x)*5.32*t*bell((abs(x)-111.)/39.)
            # The two front facing ends pull upwards at the bottom stop.
            cy-=(10.43 if f>0 else 3.2)*bell(x/8.81)*smooth(.62,1.,t)
            cz+=f*bell(x/132.)*(6.8*fold(x+57-33*t,9.)+5.4*fold(x-82+54*t,14.))*sin(pi*t)
            cz-=f*bell(x/31.)*(8.4*smooth(.65,1.,t))
            cz+=f*bell(x/127.)*sin(t*pi)*(2.5*sin(x*.125+4.*t)+3.4*cos(.19*x-3.1*t))
            cz+=smooth(0,45,abs(z))*t*(3.2*sin(x/36-y/48.+1.2*t)+2.7*bell(x/114)*sin(.22*x-3*t))
        else:
            cy+=t*(1.15*sin(x/92+f*smooth(372,318,abs(x)))+.61*cos(x/42))
            cz-=f*smooth(0,42,abs(z))*(1.-np.exp(-t*15.))*(4.9*sin(t*pi)+1.5*sin(x/26.+t))
            cy+=1.72*sin(x/59.-.47)*sin(pi*t)
            # Round the two last corners where the side seam turns in.
            border=np.minimum(x-x[:,:1],x[:,-1:]-x)
            rounding=bell(border/11.4)*bell((t-1.)/.087)
            cy-=3.7*rounding
            cx-=np.sign(x)*3.19*rounding
        cz-=f*2.5*smooth(.946,1,t)*smooth(0,70,abs(z))
        p=vec(cx,cy,cz)
        # One side seam from body to hem. The two faces have independent
        # gathering inboard, but the cut edges must meet at every row.
        if f<0:
            p[:,[0,-1]]=self.waist[1][:,[0,-1]]
        self.waist[f]=p
        u=arc(p,1)
        if rib:
            # The number of ribs stays constant. Carry the wale around
            # the full turn onto the side instead of projecting along X.
            lengths=np.linalg.norm(np.diff(p,axis=1),axis=-1)
            pitch=np.mean(lengths,axis=0)
            pitch=gaussian_filter1d(pitch,1.12)
            pitch=.94*pitch+.06*np.mean(lengths,axis=0)
            stitch=np.r_[0.,np.cumsum(pitch)]
            u=np.broadcast_to(stitch,u.shape)
        self.panel(p,12,.99-.17*bell(t/.051),vec(u-u[:,u.shape[1]//2,None],cy-y),f)
        self.ribs.append(cloth[-1])
        if not self.duck:
            self.binding(self.torso[f],f)

    def binding(self, panel, sign):
        """Rolled cover seam at the last course before the rib."""
        q=panel[::-1][:18]
        depth=arc(q,0)
        # Sample along adjacent cut lines so a dart ends in this row.
        s=np.linspace(0,1,13)[:,None]
        d=s*9.75
        i=np.clip((depth[None,:,:]<d[:,None,:]).sum(axis=1)-1,0,len(q)-2)
        j=np.arange(q.shape[1])[None,:]
        t=np.minimum(1.,(d-depth[i,j])/np.maximum(.001,depth[i+1,j]-depth[i,j]))
        p=(1.-t[...,None])*q[i,j]+t[...,None]*q[i+1,j]
        right=unit(np.gradient(p,axis=1))
        up=unit(np.gradient(p,axis=0))
        # Offset along the surface normal, rolling the edge under by
        # a fraction of a stitch at the start and end of the turn.
        n=sign*unit(np.cross(up,right))
        ns=unit(gaussian_filter(n,[1.55,1.38,0.]))
        roll=1.79*sin(s*pi)**.71-.34+.15*cos(arc(p,1)*.62)
        p+=ns*roll[...,None]
        shade=.86+.12*sin(s*pi)
        self.panel(p,14,shade,vec(arc(p,1),d),-sign)

    def sleeve(self,f,side):
        # The grid starts on the garment, turns outwards over the sleeve
        # head and continues all the way to the wrist with no buried tube.
        pit=self.pit_row
        base=self.torso[f][:pit+1,-1 if side>0 else 0]
        innerX, innerY, innerZ = np.moveaxis(base[:,None],-1,0)
        end=1795
        # Slightly different pitch at each wrist.
        # Let the elbow brush past the rib, without burying the
        # inner sleeve in the side panel. Follow its actual cut.
        seam=self.torso[f][pit:,-1 if side>0 else 0]
        line_y=seam[:,1]
        lower=np.concatenate([line_y[1:],np.linspace(line_y[-1],end,25)[1:]])[:,None]
        edge_x=np.interp(lower,line_y,side*seam[:,0])
        ease=.77*smooth(self.pit,self.pit+41.,lower)+.23*smooth(self.pit,self.pit+2.,lower)
        inner=edge_x+ease*(2.49+.28*sin(lower/71.))
        # The forearm leaves the body above the band. Bridge the
        # narrowing waistband instead of copying its corner to the wrist.
        release=CubicSpline([1510.,1631.,1680.,1737.,end],
            [393.,397.,405.,422.,434.+side*1.15],bc_type='natural')
        inner+=(release(lower)-inner)*smooth(1510.,1631.,lower)
        tilt=35
        y=np.vstack([innerY,lower])
        root=np.vstack([innerX*side,inner])
        depth=np.vstack([innerZ,lower*0])
        u=samples(84,.12)[None,:]
        s=sin(pi*u)
        m=(1.-cos(pi*u))*.5
        near=1.-smooth(self.shoulder,self.shoulder+132,y)
        fraction=m+.425*s*(1-u)**2*near
        outer=line(y,self.outer)
        outer+=smooth(self.shoulder,self.shoulder+95,y)*(
            (10.-1.4*side)*bell((y-1292.)/251.)+.74*sin(y/67.+side)+.56*cos(y/31.))
        x=root+(outer-root)*fraction
        cy=y+tilt*(1.-fraction)*smooth(end-217,end,y)
        cy+=smooth(1660,end,y)*(1.64*sin(x/31.)+.46*cos(x/12.))
        setback=smooth(self.pit,1471.,y)*smooth(end,1621.,y)
        x+=2.1*s**.64*bell((y-self.pit)/76)
        amp=line(y,[(934,0),(952,11),(990,31),(1038,48),(1080,62),
                    (1156,71),(1280,89),(1405,95),(1530,104),(1670,93),
                    (1735,88),(1770,82),(1795,77)])
        z=depth*np.sqrt(np.maximum(0,1-fraction))+f*amp*s**.82
        ease=.29*(1.-smooth(1057 if side*f>0 else 1108,self.pit,y))
        z+=(depth*(np.maximum(0,1-fraction)**.34)+f*amp*s**1.32*.18-z)*ease
        # Compact the underarm roll to carry a continuous shadow
        # from below the dropped shoulder to the waistband.
        z-=f*4.6*bell((x-root-8)/13.)*s**.44*smooth(self.shoulder+27,self.shoulder+140,y)
        # A short valley beneath the extension before the set-in seam.
        z+=f*(-5*fold(x-root-12-smooth(960,1180,y)*9,20)*s**.45*bell((y-1110)/225))
        # Rest the canvas over the arm with the outside face brushed
        # flat. A short fan of soft gathers feeds the ribbed cuff.
        wave=3.35*sin(x/31.+.0032*y+f)+1.61*cos(y/82.-x/23.+side)
        wave+=2.58*fold(y-1571.+.68*(x-483.)+23*side*f,31.)*bell((x-490.)/81.)
        for xp,pitch,length in [(461,.34,39),(496,-.19,58),(538,.22,38),(579,-.18,62)]:
            wave-=4.1*fold(x-xp-pitch*(y-end)+1.4*sin(y/14.+xp),11.8)*bell((y-end)/length)
        wave+=3.4*bell((y-end+6.)/5.4)-3.1*bell((y-end)/3.6)
        z+=f*wave*s**.73*smooth(951,1031,y)
        z-=22.*setback*(1.-.72*m)
        # The seam runs across the upper arm, below the turn of the
        # shoulder. Carry distance along it separately from stitch margin.
        seam=1048+85*(1.-m)
        d=(cy-seam)*.81
        z+=f*s**.65*(-2.2*bell(d/3.8)+1.3*bell((d+6)/5.))
        p=vec(side*x,cy,z)
        # Ease the underarm turn across a few rows. A step in the
        # derivative here appears as a horizontal cut in grazing light.
        from scipy.ndimage import gaussian_filter1d
        band = slice(pit-13,pit+14)
        weight = bell((np.arange(-13,14)[:,None])/6.5)[...,None]
        p[band] += (gaussian_filter1d(p[band],2.5,axis=0)-p[band])*weight
        p[:pit+1,0]=base
        p[pit+1:,0,0]=side*inner[:,0]
        p[pit+1:,0,2]=-22.*setback[pit+1:,0]
        p[0]=base[0]
        ao=(1.-.10*bell(d/3.2)-.081*bell((y-end)/6.))
        ao=ao*(1-.27*bell((x-root)/24.)
                *smooth(self.shoulder+31,self.shoulder+133,y)
                *(1.-smooth(end-148,end-26,y)))
        ao=1.-.63*(1.-ao)
        distance=arc(p,1)
        # Follow the shoulder seam to the dropped armhole, including
        # the small cap extension past the outer edge of the yoke.
        distance=distance[:,-1:]-distance
        if f>0:
            # Continue the eased shoulder line across the sleeve cap.
            room=arc(self.torso[f][:pit+1,-1 if side>0 else 0,None,:],0)
            gap=room-distance[:pit+1,:1]
            distance[:pit+1]+=gap*(1.-m)**3*smooth(1019.,977.,y[:pit+1])
        n=self.panel(p,32,ao,vec(distance,d),f*side)
        from studio_trim import sleeve_join
        sleeve_join(cloth[-1])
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
        blend=(1-smooth(self.shoulder+18,self.shoulder+137,innerY[:pit+1]))
        mean=unit(body+n[:pit+1,0])
        body[:]=unit(body+(mean-body)*blend)
        n[:pit+1,0]=unit(n[:pit+1,0]+(mean-n[:pit+1,0])*blend)
        self.cuff(p[-1],f,side,m,s)

    def cuff(self,end,f,side,m,s):
        t=samples(25,.52)[:,None]
        x,y,z=np.moveaxis(end[None],-1,0)
        ex,ey = 461+127*m+side*3.,1906-33*m+1.79*sin(m*pi+side*.7)
        ez=54*f
        cx=x+(side*ex-x)*t+side*(1.-2*m)*8*smooth(0,.11,t)*(1.-t)
        cy=y+(ey-y)*t
        cz=z+(s**.85*ez-z)*t-7*f*smooth(0,.11,t)*(1-t)*s**.76
        rounding=bell(s/.49)*bell((t-1.)/.093)
        cy-=3.4*rounding
        cx+=side*(1.-2*m)*3.28*rounding
        cy+=1.35*sin(m*pi)*t*cos(pi*m-.3*side)
        cz+=f*s**.88*t*(1.8*sin(x/19.)+.96*sin(x/8.+2*t))
        p=vec(cx,cy,cz)
        across=arc(p,1)
        # Preserve the same number of wales around the opening.
        across=(.14*across/across[:,-1:]+.86*np.arccos(1.-2*m)/pi)*186.
        self.panel(p,12,.995-.19*bell(t/.078),vec(across,arc(p,0)),f*side)
        self.ribs.append(cloth[-1])

    def pullover(self):
        from hoodie import fleece_block, neck
        body=fleece_block(False)
        # The hood and the stand start from the same opening. Use
        # the finished seam as the lower row to avoid offsets or gaps.
        def draft(p):
            return p*vec(1.,-1.,1.)*self.scale+vec(0,self.hem,0)
        self.neck=neck*self.scale
        for f,(panel,waist,n) in body.items():
            self.torso[f]=draft(panel[::-1])
            self.waist[f]=draft(waist[::-1])
            self.blades[f]=self.torso[f][0,n]

    def shell(self):
        from studio_trim import rib_pair
        self.ribs=[]
        for f in (1,-1):
            self.body(f)
            self.waistband(f)
            for side in [-1,1]:
                self.sleeve(f,side)
        for outer,inner in zip(self.ribs[:3],self.ribs[3:]):
            rib_pair(outer,inner,8.64 if self.duck else 9.72,radius=.079 if self.duck else .073)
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

    def stand(self):
        # Cut a continuous stand around the two shoulder points. The
        # visible rim, thermal lining and shell share both side edges.
        t=samples(64,.54)[:,None]
        v=samples(67,.44)[:,None]
        rim=samples(13,.35)[:,None,None]
        norm={}
        for f in (1,-1):
            bottom=self.blades[f][None]
            q=np.clip(bottom[...,0]/self.neck,-1.,1.)
            span=np.sqrt(np.maximum(0.,1.-q*q))
            # Roll over the ears, with more room for the fold at the
            # zipper. Ease the two halves independently between joins.
            x=119.44*q+.92*sin(4.1*q)*span+1.9*sin(4.3*q)*bell((q+.49)/.37)*span
            z=f*(115.7 if f>0 else 109.)*span
            x+=1.02*span*sin(.061*z+1.67*q)
            x+=13.31*q*span**1.33
            y=345.23+.84*q+.31*cos(6.25*q)
            if f>0:
                y+=182.37*(1.-abs(q)**2.43)**.971
                y+=span*(2.7*bell((q+.269)/.16)-2.8*bell((q-.471)/.163))
                z+=span*(6.71*bell(q/.55)-4.7*bell((q+.615)/.19))
            else:
                y+=13.5*span**2+.87*cos(q*6.3)*span
            end=vec(x,y,z)
            p=end+(bottom-end)*t[...,None]
            lift=1.-abs(q)**3.1
            p[...,0]+=.72*q*sin(t*pi)-1.62*sin(3.48*q+3.4*t)*sin(pi*t)
            p[...,0]+=q*bell((abs(q)-.93)/.212)*(.75*bell((t-.105)/.139)-1.16*bell((t-.337)/.191))
            p[...,1]+=2.1*sin(t*pi)*cos(3*q)-1.75*abs(q)**6*bell((t-.111)/.092)
            # Round the top of the fold where the edge curls back.
            p[...,0]-=q*(.91*bell(t/.093)+.67*bell(t/.057))
            p[...,1]+=7.51*q**6*bell(t/.15)
            p[...,1]+=.48*abs(q)**8*bell((t-.054)/.081)
            p[...,1]-=1.9*abs(q)**8*bell((t-.147)/.11)
            push=6.6*sin(t*pi)-3.14*bell((t-.954)/.034)+2.13*bell((t-.886)/.051)+2.2*bell((t-.078)/.048)
            if f>0:
                push=push-24.5*bell((q+.94-.49*t)/.178)*bell((t-.711)/.38)
                push+=9.*bell((q+.86-.34*t)/.159)*bell((t-.54)/.37)
                push+=5.*bell((q+.56-.42*t)/.216)*bell((t-.389)/.245)
                push-=3.1*bell((q-.54-.1*t)/.21)*bell((t-.45)/.29)
                push-=3.66*bell((t-.149)/.057)*smooth(.071,.38,abs(q))
                push+=1.5*bell((t-.882)/.045)*sin(17.*q)
                push+=2.47*bell((t-.21)/.148)*cos(18*q+.56*sin(t*7.))
                push-=5.5*bell((q-.71-.04*t)/.12)*bell((t-.66)/.26)
                push+=6.17*bell((q-.76+.03*t)/.174)*bell((t-.351)/.343)
                push-=7.34*bell((q+.732-.19*t)/.194)*bell((t-.367)/.252)
                push+=5.2*bell((q+.39-.189*t)/.128)*bell((t-.291)/.222)
            p[...,2]+=.53*f*push*lift
            p[-1]=bottom[0]
            ds=arc(p,0)
            ao=1.-.47*bell((1-t)/.026)-.12*bell((t-.069)/.023)
            if f==1:
                ao=ao*(1.-.32*bell((q+.943-.49*t)/.153)*bell((t-.702)/.34))
                ao*=1.-.51*bell((abs(p[...,0])-16.6)/2.5)
            shell=self.panel(p,52,ao,vec(arc(p,1),ds[-1:]-ds),f)
            self.collars[f]=p
            # Cut grain around the neck rather than projecting through a
            # flat rectangle behind it. The lining continues into the
            # shoulders past every sight line through the neck opening.
            thick=9.06+1.12*sin(t*pi)+1.42*bell(t/.121)
            # The thermal is held into the outside of the fold at
            # the throat. Bias its return inward at the left-hand crease.
            ease=bell((q+.648-.218*(t-.578))/.216)*bell((t-.619)/.37)
            ease*=float(f>0)*smooth(0.,.167,t)
            inside=p-vec(q*thick*(1.-.84*ease),-1.66*span,f*thick*span*(1.+.52*ease))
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
            edge=p[:1]+(inside[:1]-p[:1])*(.5-.5*cos(rim*pi))-vec(0,7.23,0)*sin(pi*rim)
            edge-=vec(1.77*q,0,3.23*f*span)*sin(pi*rim)
            # Each wale goes continuously from face to backing.
            arc0=arc(self.world(edge),1)
            centre=np.mean(arc0,axis=0)
            counts=round(centre[-1]*12.97)
            walk=centre*(counts/12.97)*self.scale/centre[-1]
            rolled=self.panel(edge,71,.98,vec(walk,arc(edge,0)),-f)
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
            self.centre_line=(band,gaussian_filter1d(z,1.25))
        return np.interp(y,*self.centre_line)

    def facing_edge(self,p,xy,n):
        # Roll one piece around all four edges. The top corners
        # turn into the collar with no open ends. The outer angles
        # have a little more fabric than the corners under the chin.
        h=self.duck
        rows,cols=p.shape[:2]
        ii=np.arange(rows*cols).reshape(rows,cols)
        path=np.concatenate((ii[0,:-1],ii[:-1,-1],ii[-1,:0:-1],ii[:0:-1,0]))
        lip=p.reshape(-1,3)[path]
        uv=xy.reshape(-1,2)[path]
        # Develop the folded edge in its own arc coordinate. Use the
        # smoothed outward bisector at each of the four mitres.
        delta=unit(np.roll(uv,-1,axis=0)-uv)
        tau=unit(gaussian_filter1d(delta+np.roll(delta,1,axis=0),1.07,axis=0,mode='wrap'))
        out=vec(tau[:,1],-tau[:,0])
        radius=(1.39 if h else 1.26)+.072*sin(lip[:,1]/8.)
        angle=np.linspace(0,pi*.578,11)[:,None]
        roll_y=radius*(1.-cos(angle))
        roll_x=radius*sin(angle)
        # The seam allowance ends inside the body panel. The same
        # thread continues around the edge instead of stretching down
        # an extruded side wall.
        v=np.linspace(0.,1.,9)[1:,None]
        below=np.minimum(self.z_at(lip[:,0],lip[:,1])-2.38,lip[:,2]-4.8)
        depth=np.maximum(lip[:,2]-below,5.81)
        ext=roll_y[-1]+(depth-roll_y[-1])*v
        inward=roll_x[-1]*(1.-.271*v)
        height=np.concatenate([roll_y,ext])
        across=np.concatenate([roll_x,inward])
        rim=lip+vec(across*out[:,0],across*out[:,1],-height)
        coords=uv+arc(rim,0)[...,None]*out
        ao=.98-.46*smooth(.75,4.37,height)
        def loop(frame):
            return np.concatenate((frame,frame[:,:1]),axis=1)
        turn=self.panel(loop(rim),56,loop(ao),loop(coords),side=-1,wrap=True)
        nn=n.reshape(-1,3)
        turn[0,:-1]=nn[path]=unit(turn[0,:-1]+nn[path])
        turn[0,-1]=turn[0,0]

    def zip(self):
        h=self.duck
        y0,y1,outer,margin=(980.,1794.,23.,4.) if h else (530.,857.,16.1,4.3)
        u,v=grid(273 if h else 183,48)
        v=np.broadcast_to(samples(len(v),.61 if h else .26)[:,None],v.shape)
        mid=v*(y1-y0)+y0
        dx=.99*sin(mid/77.-.3)+.48*sin(mid/28.) if h else .28*sin(mid/34.)
        x=(2*u-1)*outer
        y=mid
        if h:
            hem=self.waist[1][-1]
            hem_y=np.interp(x[-1]+dx[-1],hem[:,0],hem[:,1])
            y=y+(hem_y-y1)*smooth(.94,1.,v)
            y+=1.17*smooth(.87,1.,v)-.275*cos(.5*x)*(1.-v)**46
            y+=.37*bell((x+17.)/7.)*(1.-v)**12
        else:
            # Square the bottom welt around the zipper stop, with
            # a short turn at both corners and a folded lip across it.
            excess=np.maximum(0.,abs(x)-12.)
            y=y-(4.1-np.sqrt(np.maximum(0.,4.1**2-excess**2)))*v**7
            y=y-(1.93*(2*u-1)**2+1.02)*(1-v)**8
        z=self.trim_z(x,y)
        roll=3.7*bell((abs(x)-margin-1)/3.6)+1.45*bell((abs(x)-outer+3)/2.)
        z+=2.75+roll-1.76*bell(x/2.97)
        if h:
            # The outer edges of the welts are sewn down through
            # the pouch allowance. Leave a narrow channel for the slider.
            shell=self.z_at(x+dx,y)
            opening=3.71+3.37*smooth(1398.,1426.,y)*smooth(1721.,1684.,y)
            support=shell+opening+roll*.74+.41*sin(y/11.8+.21*x)
            support-=1.39*bell(x/3.3)
            tension=smooth(2.,21.,abs(x))
            z+=(support-z)*tension
            z+=(opening-2.48)*(1.-tension)
            z+=1.3*bell((x+11.)/3.8)*bell((y-1072.)/119.)
            z+=1.2*sin(y/10.77+.19*x)*bell((y-1749.)/53.)
            z-=smooth(16.,23.,abs(x))*(1.01+1.34*smooth(1404.,1427.,y)*smooth(1721.,1684.,y))
            z+=(support-z)*smooth(1678,1735,y)
            # Follow the angled hem under each column of the facing.
            # Including the last two closely spaced courses avoids a
            # hard step where the facing wraps below the rolled band.
            rows=self.waist[1]
            sx=x+dx
            near=smooth(1711.,1744.,y)
            above=np.zeros_like(z)
            for i,row in enumerate(rows):
                height=np.interp(sx,row[:,0],row[:,1])
                depth=np.interp(sx,row[:,0],row[:,2])
                if i==0:
                    above=depth.copy()
                else:
                    q=np.clip((y-last_y)/(height-last_y),0.,1.)
                    above+=q*(depth-last_z)
                last_y,last_z=height,depth
            guard=above+3.54+.593*roll-1.32*bell(x/2.89)+.34*sin(y/4.59+x/7.98)
            # Relax the last few gathers without flattening the tab
            # meeting at the centre. Keep the outer ply clear of the
            # corner even where it is drawn back around the seam.
            smooth_guard=gaussian_filter(guard,(1.72,1.65))
            guard=.39*guard+.61*smooth_guard
            guard+=.82*bell(x/4.81)*smooth(1775.,1792.,y)
            z+=near*(guard-z)
            z-=1.27*smooth(.994,1.,v)
            z-=.86*smooth(.009,.0,v)
        else:
            across=np.abs(x)-12.
            height=y-(y1-4.1)
            return_edge=12.+np.minimum(np.maximum(across,height),0.)+np.hypot(np.maximum(across,0),np.maximum(height,0))
            z+=1.76*bell((return_edge-13.5)/2.6)+1.42*bell((return_edge-6.4)/2.8)
            # Round the narrow welt through the U-shaped end of the zip.
            z-=.48*bell((return_edge-9.5)/2.6)
            z+=.98*smooth(838.,852.,y)+.21*sin(y*1.06+x/11.)
            z-=1.76*smooth(841.,857.,y)
            # Bring both edges down into the stand before the lip
            # turns over. Keep a channel clear of the chain.
            under=gaussian_filter(self.z_at(x+dx,y),(.89,1.06))
            allowance=2.41+1.38*bell((abs(x)-12.9)/2.89)
            allowance+=.23*sin(.46*x+y*.43)
            tuck=smooth(8.84,16.,return_edge)
            z+=tuck*(under+allowance-z)
            # The stand leans forward at the throat. Pinch the welt
            # below the top stop, then fold the rounded edge back.
            z-=.49*bell((y-528.)/3.86)
            z-=1.27*bell((y-529.)/7.06)*bell(x/10.73)
        # Tape enclosed by self-fabric welts with a rounded return.
        p=vec(x+dx,y,z)
        self.panel(p,56,1.-(.172 if h else .51)*bell(x/(1.8 if h else 4.35))-.14*bell((abs(x)-outer)/1.6),
                   vec(x,y-y0))
        tape=cloth[-1][0]
        tape_n=cloth[-1][1].reshape(p.shape)
        self.facing_edge(p,vec(x,y-y0),tape_n)
        # Cast teeth alternating down the two tapes.
        cy=np.arange(y0+3,y1-(21 if h else 15),3.12 if h else 2.69)
        cx=.99*sin(cy/77.-.3)+.48*sin(cy/28.) if h else .28*sin(cy/34.)
        cz=self.trim_z(cx,cy)+(3.45+2.37*smooth(1395,1436,cy) if h else 3.85)
        if h:
            centerZ=(z[:,23]+z[:,24])*.5
            cz=np.interp(cy,mid[:,0],centerZ)-.48-1.13*smooth(987.,1023.,cy)
            cz+=.8*bell((cy-982.)/19.)
        xyz=self.world(vec(cx,cy,cz))
        if h:
            # The duck facing closes over the chain from the underside
            # of the slider down to the hem. Keep the box inside the fold.
            mount_slide(tape,xyz,size=1.157,length=1.064,slant=.069,shape='plain',cover=True)
        else:
            teeth(*xyz.T,width=1.035)
            mount_slide(tape,xyz,size=.921,length=.913,slant=.031,shape='window')
            stop(xyz[-1]+vec(.0,-.071,.019),width=.214,height=.094,tilt=-.101)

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
        # Limit the tangents at the pole. With so little space at
        # the crown the final longitudinal arc must stay monotone.
        from scipy.interpolate import CubicHermiteSpline
        slopes=PchipInterpolator(cuts,rings[...,2],axis=1).derivative()(cuts)
        slopes[:,-1]=np.minimum(slopes[:,-1],-71.)
        cap=CubicHermiteSpline(cuts,rings[...,2],slopes,axis=1)(u)
        loft[...,2]+=smooth(.855,.983,v[:,None])*smooth(.776,.932,u[None,:])*(cap-loft[...,2])
        surf={}
        rolls={}
        interior={}
        cut_back={}
        self.cheeks={}
        self.eyelets={}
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
            # Let the blanket support a smooth upper shell, with a
            # few short creases pinched at the crown seams and at the neck.
            wave=.33*sin((y-x)/9.+z/15.)+.21*cos((y-z)/27.+x/16.)
            r=.91*sin(.077*y+.079*x+.055*z+wave)+.39*sin(.152*y+.037*z-.02*x+wave)
            r+=2.48*cos(y/29.+x/36.+wave*.41)+1.41*sin(z/23.+x/34.+.7)
            r*=.59+.47*smooth(91,181,z)
            r-=5.1*fold(y-609.-.36*x+.21*z,11.2)*bell((x-67.)/63.)
            r+=4.74*fold(y-607.+.38*x+.16*z,14.7)*bell((x-97.)/74.)
            r-=6*fold(.077*z-.031*y+15.1-.008*x,1.12)*bell((y-815)/98)
            r-=5*fold(z-69+.51*(y-870),17)*bell((y-844)/92)
            r+=4.1*fold(y-610-.36*x+.41*(z-115),13)*bell((y-583)/48)
            edge_waves=.71*sin(1.4*x+.33*y)+.80*cos(.49*x+.17*y)+1.11*cos(x/6.-y/10.)
            r+=at_edge*(.63*edge_waves+.48*cos(y/4.3+x/4.6))
            r+=2.54*sin(x/8.3+y/21.+.64*cos(x/8.1))*bell((y-657.)/27.)
            r-=4.1*fold(y-590.+.28*x,9.)*bell((x-71.)/75.)
            r+=2.6*fold(y-625-.12*x,12)*bell((x-88)/73)
            # The hood is steamed over the same form as the shell.
            # Keep short gathers by the casing and along the neck.
            r*=.24+.48*smooth(80.,178.,z)
            above=smooth(744,631,y)
            p[...,0]+=(side*r*(1.-above*.74)+side*3.6*sin(y/44.)+5.5)*spread
            p[...,0]+=side*6.*spread*bell((y-728.)/94.)
            p[...,0]+=side*4.3*at_edge*bell((y-973.)/24.)*smooth(0,.031,mu)
            p[...,0]+=side*2.02*fold(y-798.+side*.032*x,11.)*spread*bell((z-61.)/105.)
            # Where the drawcord takes up slack, turn the pressure
            # obliquely down the side of the hood.
            temple = smooth(.044,.172,mu)*bell((z-23.)/84.)*bell((y-730.)/117.)
            diagonal = (y-793.+.219*z+12.3*cos(z/89.))
            p[...,0]+=side*.42*temple*(4.72*fold(diagonal+27.-.043*z,21.)
                -6.21*fold(diagonal,14.2)+3.43*fold(diagonal+81.+.31*z,17.1))
            p[...,0]+=side*4.5*at_edge*bell((y-723.)/29.)
            if side>0:
                p[...,0]-=6*at_edge*bell((y-879.)/23.)
                p[...,2]-=12.*fold(x-98+.89*(y-855.),6.)*spread*bell((y-855.)/86.)
            p[...,1]+=(r*.93+3.3*sin(x/83.+.3))*(.27+.73*above)*free
            p[...,2]+=r*spread*.63
            p[...,2]+=(-9.*bell((a-58.-.62*(945-y))/17.)+7.*sin((z-2*y)/30.))*spread*bell((y-879.)/87.)
            # Thread channels stamped into the shell on both sides.
            d=abs(x-6.-4.2*sin((z-130.)/62.))-64.
            casing=arc(p,1)
            lower=arc(p,0)
            p[...,1]+=(1.83*bell(d/3.)-1.19*bell((d-5)/3.))*above
            # The drawstring channel has short, diagonal compressions,
            # strongest at the folded edge of the hood.
            striae=.89*cos(x/4.21-.102*y)+1.22*sin(x/7.4+.11*y+.36*sin(x/9.))
            raised=free*bell(casing/61.)*smooth(756.,671.,y)
            p[...,1]+=.97*striae*raised
            p[...,2]+=1.89*striae*raised
            p[...,1]-=2.15*bell((casing-52.)/13.)*above
            p[...,1]+=2.01*bell((casing-42.)/4.5)*above
            p[...,2]-=1.2*bell((casing-42)/3.5)*spread
            back_panel=smooth(-89.,-163.,z)*smooth(.026,.147,mu)
            nape=(y-813.+.06*x+.21*(z+157))
            p[...,2]+=.43*back_panel*(5.2*fold(nape-.36*x,20.)*bell((x-39.)/67.)
                -8.2*fold(nape+.49*x-16.,16.)*bell((x+62.)/82.)
                +4.3*fold(nape+.76*x+19.,11.)*bell((x-37.)/114.))
            p[...,2]-=smooth(-75,-140,z)*.55*bell((y-873.)/25.)
            p[...,2]-=8*fold(x-side*(81+.65*(855-y)),11.4)*spread*bell((y-866)/90.)
            p[...,2]-=4.2*fold(x-side*(92.+.77*(890-y)),9.1)*spread*bell((y-886)/86.)
            p[...,2]+=3.8*fold(x-side*(63+.52*(877-y)),13.4)*spread*bell((y-866)/90.)
            # The outside of the back neck rolls back over its seam.
            back=smooth(.56,.87,t)
            p[...,2]-=back*smooth(0,.067,mu)*bell((mu-.085)/.125)*17.
            # Close the centre join at both ends of the hood, including
            # the corner where the drawcord casing turns inside.
            # Reduce puckering where the two boundary curves meet.
            corner=smooth(.88,.981,mu)*smooth(.85,.951,t)
            p+=(loft*vec(side,1,1)-p)*corner[...,None]
            p[-1,:,0]=0
            p[:,-1,0]=0
            if side>0:
                p[-1]=self.cheeks[-1][-1]
                p[:,-1]=self.cheeks[-1][:,-1]
            # Press out the excess under the cheek where the standing
            # collar meets the shoulder. Leave the shared cut line fixed.
            tuck = smooth(0.,.043,mu)*smooth(.217,.079,mu)*bell((t-.41)/.101)*smooth(.75,.52,t)*smooth(.08,.24,t)
            p+=(gaussian_filter(p,[4.3,4.48,0.])-p)*tuck[...,None]
            p[0]=edge
            # Wearing ease in the drawcord casing. Press out any
            # creases shorter than the channel allowance, preserving
            # the exact cut edge at the start and centre join.
            stretch=t*0.+smooth(.0,.051,mu)*(1.-smooth(.929,1.,mu))
            seam=(1.-smooth(.014,.12,t))*stretch*(1.-.39*above)
            p+=.671*seam[...,None]*(gaussian_filter1d(p,1.48,axis=0)-p)
            self.cheeks[side]=p
            # First UV component is distance from the hood opening,
            # second is the twin-needle line along the centre strip.
            hood_ao=.995-.114*bell((casing-43.)/3.)-.21*bell(lower/4.6)
            hood_ao*=1.-.49*bell((casing-17.)/5.7)*bell((y-877.)/67.)*(1. if side>0 else .15)
            hood_ao*=1.-.77*bell((x-side*36.)/12.1)*bell((y-944.)/13.5)*smooth(112,158,z)
            hood_ao-=.29*bell((x-side*(82+.69*(870-y)))/8.1)*spread*bell((y-867)/95.)
            surface=self.world(p)
            # Place the hardware on the finished drape. Keep the die
            # normal to the duck, even where the casing curves forward.
            mark=np.argmin((x-side*37)**2+(y-944)**2+.1*(z-173)**2)
            keep,self.eyelets[side]=punch(surface,mark)
            seams=hood_seams(surface)
            patch(surface,64,hood_ao,seams,flip=side<0)
            pts,nn,uv,shade,f=cloth[-1]
            cloth[-1]=pts,nn,uv,shade,f.reshape(len(v)-1,self.N,2,3)[keep].reshape(-1,3)
            close_crown(p.shape[1])
            surf[side]=nn.reshape(p.shape)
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
            cut_back[side]=lining[0,m:]
            interior[side]=self.panel(lining,72,.98,vec(along,drop-754),side)
            close_crown(p.shape[1])
            a=np.linspace(0.,1.,18)[None,:,None]
            # Sweep a padded return round the opening. The tangent
            # to the shell flows over the cord and back to the blanket.
            lip,inside=p[:,0],lining[:,0]
            run=unit(gaussian_filter1d(np.gradient(lip+inside,axis=0),1.4,axis=0))
            gap=inside-lip
            out=unit(np.cross(run,gap))*(-side)
            def edge_axis(strip):
                seam=strip[:,0]-strip[:,3]
                seam=unit(seam-run*np.sum(seam*run,axis=-1,keepdims=True))
                seam=unit(.44*out+.56*seam)
                return unit(gaussian_filter1d(seam,.94,axis=0))
            A=edge_axis(p)
            B=edge_axis(lining)
            R=unit(.57*out[:,None]+.43*((1-a)*A[:,None]+a*B[:,None]))
            middle=unit(out[:,None]*(1.-sin(pi*a)) + R*sin(pi*a))
            stem=smooth(0.,.149,mu)[:,0]
            cast=stem*(8.87+1.13*sin(v*177+.94*sin(v*39.))+1.1*cos(v*58))
            slot=sin(pi*a)
            roll=(1-cos(pi*a))*.5
            rim=lip[:,None]+roll*gap[:,None]
            # The first and last rows meet on the folded seam.
            rim+=(.7*((1.-a)*A[:,None]+a*B[:,None])+.3*middle)*slot*cast[:,None,None]
            relax=smooth(.003,.052,mu)*(1.-smooth(.955,.997,mu))
            rim+=(gaussian_filter1d(rim,1.31,axis=0)-rim)*slot*.875*relax[...,None]
            if side<0:
                left_rim=rim
            else:
                rim[-1]=left_rim[-1]
                rim[0]=left_rim[0]
            rim[:,0]=p[:,0]
            rim[:,-1]=lining[:,0]
            # Carry the seam allowance over the padded turn. Keep
            # needle spacing at the very edge continuous with the hood.
            trail=arc(self.world(rim),1)
            across=seams[:,0:1,1]-.11*trail
            stitch=seams[:,0:1,0]-trail
            rolls[side]=self.panel(rim,68,.98-.29*roll[...,0],self.scale*vec(stitch,across),side)
            join(surf[side][:,0],rolls[side][:,0])
            join(interior[side][:,0],rolls[side][:,-1])
            self.panel(np.stack((p[0],lining[0])),68,.76,np.full((2,len(p[0]),2),73.),side=side)
        join(rolls[1][-1],rolls[-1][-1])
        for data in (surf,interior):
            join(data[-1][-1],data[1][-1])
            join(data[-1][:,-1],data[1][:,-1])
        neck=np.concatenate((cut_back[-1],cut_back[1][-2::-1]))
        self.back_facing(neck)
        self.cords()

    def back_facing(self,neck):
        # Carry the blanket lining into a dark cotton facing at the
        # exact rear neck cut. Shape a stitched turn over that seam.
        xx,yy,zz=neck.T
        v=samples(77,.69)[:,None]
        x=xx*(1.-.064*v)
        y=yy+267.*v
        z=zz+3.15*smooth(.0,.085,v)+13.*sin(v*1.407)
        z+=1.31*cos(x/14.+.057*y)*smooth(.0,.11,v)
        lift=2.18*bell((y-yy-5.38)/4.02)-.71*bell((y-yy-11.3)/2.4)
        front=vec(x,y,z+lift)
        front[0]=neck
        self.panel(front,74,.889,vec(arc(front,1),arc(front,0)))
        # The hanging loop is a strip of doubled over cotton tape.
        # Its last turns pass behind the binding. Keep a small space
        # between the bridge and the facing on the way back down.
        t=np.linspace(-1.,1.,77)[None,:]
        ang=pi*t*.5
        band=np.linspace(0.,2.*pi,29)[:,None]
        # A superellipse keeps the tape flat across the warp, but
        # puts a soft rounded selvedge along each side.
        s=sp(cos(band),.59)
        height=sp(sin(band),.68)
        cy=yy[len(yy)//2]
        cz=zz[len(zz)//2]
        xx=(13.1+s*4.48)*sin(ang)+1.07*cos(ang)**2
        yy=cy+4.67+(20.12+4.95*s)*cos(ang)+1.12*sin(ang*2.)
        zz=cz-.716+17.68*cos(ang)**.73+1.52*height
        zz+=1.71*s*t+.83*sin(ang*4.3)*cos(ang)
        tape=vec(xx,yy,zz)
        self.panel(tape,76,.872-.188*s*s,vec(arc(tape,1),arc(tape,0)),1)

    def cords(self):
        for side in (-1,1):
            frame=self.eyelets[side]
            set_eyelet(frame)
            end=1212 if side>0 else 1211
            # Preserve the different free lengths of the two ends.
            path=np.array([[side*47.,993.,201.],[side*54.,1043.,195.],
                           [side*59.,1118.,188.],[side*64.,end,185.]])
            path[:,2]=np.maximum(path[:,2],self.z_at(path[:,0],path[:,1])+11.)
            drawcord(frame,self.world(path))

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
            lining=gaussian_filter(lining,.79)
            lip=smooth(1437,1512,y)*(1.-smooth(1590,1629,y))
            z=lining+3.54+2.31*bell((distance-6.)/6.)
            z+=lip*bell(distance/33.)*(9.2+3.3*cos(y/27.+side))
            z+=1.68*bell((dy-6.)/3.86)+1.06*sin(y/17.+x/28.)
            z-=2.*smooth(1694,1714,y)
            z+=3.3*bell((dy-5.)/5.3)*bell((x+94)/79)
            z+=1.6*bell(distance/22)*cos(.082*y+.027*x)
            lift=smooth(10.,29.,abs(x))*(1.-smooth(1677.,1714.,y))
            z+=lift*(3.4+1.4*sin(x/34.-y/29.)+.92*cos(x/18.+y/24.))
            z+=4.6*bell(distance/14.)*bell((y-1519)/65.)
            # Preserve clearance over every compression fold in the shell.
            # A short soft maximum lets deeper creases lift the pocket.
            seat=support(x,y)
            seat=np.where(np.isfinite(seat),seat,lining)+2.14
            z=.5*(z+seat+np.sqrt((z-seat)**2+3.2))
            # Do not cover the centre placket with either pocket.
            z+=(seat-.31-z)*(1.-smooth(19.,46.,abs(x)))
            z+=(seat+.42+12.*lip-z)*(1.-smooth(.0,5.,distance))
            z+=(seat+.72-z)*(1.-smooth(.0,4.,dy))
            # Ease the lower outside corner over the last gather
            # directly above the cuff at the pouch attachment.
            z+=1.05*bell((x+212.)/19.)*smooth(1696.,1713.,y)
            p=vec(x,y,z)
            shade=.99-.072*bell(distance/3.6)
            shade*=1.-.13*bell((distance-11.8)/3.3)*lip
            self.panel(p,48,shade,vec(distance,dy),side)
            # Only the two short ends are tacked down. Roll the folded
            # opening into the pouch, leaving room for a hand inside.
            outside=p[:, -1]
            a=np.linspace(0,1,11)[None,:]
            gap=lip[:,0:1]
            vec2=unit(np.gradient(outside[:,:2],axis=0))
            out_x=side*vec2[:,1:2]
            out_y=-side*vec2[:,0:1]
            edge_z=outside[:,2:3]
            extension=1.43*sin(pi*a)-gap*14.8*a*a
            uz=edge_z-(6.11-.81*gap)*a
            foldback=vec(outside[:,0:1]+out_x*extension,outside[:,1:2]+out_y*extension,uz)
            # Follow the body under the edge to avoid a straight return
            # poking through a fold when it turns away from the viewer.
            subj=self.z_at(foldback[...,0],foldback[...,1])
            target=(edge_z-5.)*(1.-gap)+(subj+2.25)*gap
            foldback[...,2]+=(target-uz)*a*a
            self.panel(foldback,49,.96-.5*a,vec(arc(foldback,1),arc(foldback,0)),side)
            for edge0,orientation in [(p[0],-side),(p[-1],side)]:
                under=edge0.copy()
                under[:,2]-=9.
                self.panel(np.stack([edge0,under]),49,.69,side=orientation)


    def build(self,dest):
        if self.duck:
            self.shell()
            self.hood()
            self.pockets()
        else:
            self.pullover()
            self.stand()
        self.zip()
        export_model(Path(dest),self.style)


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('quarter-zip', 'hooded-petrol-jacket'):
        sys.exit('Usage: studio-outerwear.py {quarter-zip,hooded-petrol-jacket} <destination>')
    Coat(sys.argv[1]).build(sys.argv[2])
