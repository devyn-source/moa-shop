// Project a piece of spun cotton ribbing onto its own material plane.
// No lighting is baked into the yarn normals. Two fields, depth and spun
// cotton density, are resolved at high resolution for knit-swatch.py.
#include "fibre-plane.hpp"

namespace {
using namespace spun;
#ifdef SINGLE_RIB
constexpr bool single=true;
constexpr int ribs=8, courses=21;
#else
constexpr bool single=false;
constexpr int ribs=4, courses=13;
#endif
constexpr float pitch=float(ribs)/courses;
// A strand emerges between two heads of the preceding course and
// rolls behind the next one. Recessed reverse loops face inwards.
void stitch(Plane &plane,float x,float y,bool reverse,int hand){
    constexpr int n=144, divisions=14;
    V knots[divisions+1] = {
        {-.161f,-.80f,-.123f},{-.073f,-.732f,-.056f},{-.033f,-.59f,.024f},
        {-.043f,-.34f,.067f},{-.072f,-.03f,.087f},{-.115f,.373f,-.017f},
        {-.108f,.675f,-.104f},{0.f,.812f,-.143f},{.108f,.675f,-.104f},
        {.115f,.373f,-.017f},{.072f,-.03f,.087f},{.043f,-.34f,.067f},
        {.033f,-.59f,.024f},{.073f,-.732f,-.056f},{.161f,-.80f,-.123f}};
    float lift=.009f*randomSigned(),slant=.012f*randomSigned(),spread=.069f*randomSigned();
    for(V& p:knots) {
        p.x=p.x*(1+spread)+slant*p.y+.004f*randomSigned();
        p.z+=lift+.008f*randomSigned()-.066f*p.x*hand;
        if(reverse){
            p.z=-.225f-.64f*p.z;
            p.x*=.865f;
        }
        // One visible knit wale and one reverse loop per repeat on
        // bindings. The two-by-two cuff has a tighter pair of legs.
        if(single) {
            p.x *= 2.61f;
            p.z *= 1.46f;
        }
        p={p.x+x,pitch*p.y+y,p.z};
    }
    Frame f[n+1];
    for(int i=0;i<=n;i++){
        float s=float(i)*divisions/n;
        int a=std::min(divisions-1,int(s));
        float t=s-a;
        V p=knots[a],q=knots[a+1];
        V u=(q-knots[std::max(0,a-1)])*.5f;
        V v=(knots[std::min(divisions,a+2)]-p)*.5f;
        f[i].centre=p+(q-p)*(t*t*(3.f-2.f*t))+u*(t*(1-t)*(1-t))-v*(t*t*(1-t));
        V tangent=((q-p)*(6*t*(1-t))+u*((3*t-1)*(t-1))+v*(t*(3*t-2))).unit();
        V last=i?f[i-1].up:V{0,0,1};
        f[i].side=tangent.cross(last).unit();
        f[i].up=f[i].side.cross(tangent);
        f[i].distance=i?f[i-1].distance+(f[i].centre-f[i-1].centre).length():0.f;
    }
    // Three plies of spun short-staple cotton, each made of slightly
    // different shades of grey. Track a twist-minimising frame around
    // the head of the loop so the plies never swap sides.
    float radius=1.f+randomSigned()*.062f;
    float spin=12.63f+3.13f*randomSigned(),phase=tau*random01();
    if(single) {
        radius*=1.83f;
        spin*=.61f;
    }
    float dye=.473f+.062f*randomSigned();
    for(int i=1;i<=n;i++){
        plane.fibre(f[i-1].centre,f[i].centre,.061f*radius,.061f*radius,dye-.065f,dye-.065f);
    }
    for(int ply=0;ply<3;ply++){
        float theta=phase+tau*ply/3;
        float tint=dye+.119f*randomSigned();
        V yarn[n+1],normal[n+1];
        float shade[n+1];
        for(int i=0;i<=n;i++){
            float d=f[i].distance;
            normal[i]=f[i].around(theta+spin*d);
            yarn[i]=f[i].centre+normal[i]*(.029f*radius);
            shade[i]=tint+.043f*sin(49*d+theta)+.045f*sin(83*d+phase);
            if(i)plane.fibre(yarn[i-1],yarn[i],.047f*radius,.047f*radius,shade[i-1],shade[i]);
        }
        // Short fibres bow clear of the ply. Most ends are embedded
        // back into the yarn, leaving an occasional fine loose end.
        for(int j=0;j<(reverse?120:218);j++){
            int count=5+int(42*random01());
            int k=int((n-count)*random01());
            float angle=(random01()-.5f)*4.83f;
            float curl=2.27f*randomSigned(),height=.003f+.033f*std::pow(random01(),3.f);
            float strand=.00099f+.00181f*random01(), pigment=tint+.296f*randomSigned()+.069f;
            float twist=-19.f+18.7f*randomSigned();
            V prev{};
            for(int i=k;i<=k+count;i++){
                float v=float(i-k)/count,d=f[i].distance;
                float rise=sin(v*tau*.5f);
                float phi=angle+theta+spin*d+twist*(d-f[k].distance)+curl*rise;
                V pos=yarn[i]+f[i].around(phi)*(.046f*radius+height*rise-.006f*(1.f-rise));
                if(i!=k)plane.fibre(prev,pos,strand,strand,pigment,pigment);
                prev=pos;
            }
        }
    }
}
}
int main(int argc,char** argv){
    if(argc!=3)return 1;
    int size=std::atoi(argv[1]);
    spun::Plane plane(size,ribs);
    for(int i=0;i<ribs;i++)for(int j=0;j<courses;j++){
        if(single) {
            stitch(plane,i+.50f,(j+.77f)*pitch,true,0);
            stitch(plane,float(i),(j+.27f)*pitch,false,0);
        }else for(int hand:{-1,1}){
            stitch(plane,i+.5f+hand*.345f,(j+.78f)*pitch,true,hand);
            stitch(plane,i+.5f+hand*.13f,(j+.28f)*pitch,false,hand);
        }
    }
    return plane.save(argv[2]);
}
