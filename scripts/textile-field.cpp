// Sample the outside face of knitted or woven cloth in yarn space.
// Each thread is spun around a rotation-minimising frame and is part
// of the depth test. The continuous filament yarns carry no loose lint.
#include <array>
#include <string>
#include "fibre-plane.hpp"

namespace {
using namespace spun;

enum Structure { Jersey, Fleece, Drill, Canvas, Duck, Nylon, Thermal, Blanket, Cord };
struct Cloth {
    Structure construction;
    int ends, picks;
    float staple, loft, slub, twist;
    float pitch() const {return float(ends)/picks;}
};

// Sweep around a short section. Consecutive splines share the same end
// and tangent. A strand can briefly break free between two binding points.
template<size_t N>
void spin(Plane& plane, const Cloth& cloth, const std::array<Frame,N>& f,
          float width, float phase, float twist, float dye, int knots) {
    float bulk=1.f+.043f*randomSigned();
    float highSpot=cloth.slub*std::pow(random01(),5.f);
    int plies=cloth.construction==Nylon?7:3;
    float wrap=cloth.construction==Nylon?.692f:.375f;
    float round=cloth.construction==Nylon?.341f:.656f;
    std::array<float,N> r;
    for(size_t i=0;i<N;i++){
        float t=float(i)/(N-1);
        r[i]=width*(1.f+(bulk-1.f+highSpot)*4*t*(1-t));
        if(i)plane.fibre(f[i-1].centre,f[i].centre,.763f*r[i-1],.763f*r[i],dye-.041f,dye-.041f);
    }
    for(int ply=0;ply<plies;ply++) {
        float angle=phase+tau*ply/plies;
        float fibreDye=dye+randomSigned()*(cloth.construction==Nylon?.043f:.111f);
        float tintPhase=tau*random01();
        std::array<V,N> core;
        std::array<float,N> shade,theta;
        for(size_t i=0;i<N;i++) {
            float t=float(i)/(N-1);
            float along=f[i].distance;
            theta[i]=angle+twist*along;
            core[i]=f[i].centre+f[i].around(theta[i])*(wrap*r[i]);
            shade[i]=fibreDye+.061f*sin(tintPhase+14.f*along)+.039f*sin(29.f*t+phase);
            if(i)plane.fibre(core[i-1],core[i],round*r[i-1],round*r[i],shade[i-1],shade[i]);
        }
        // Narrow continuous ridges on the strand, with a second, offset
        // rate of twist. On the shell they run nearly parallel to the yarn.
        int strandCount=cloth.construction==Nylon?3:9;
        for(int j=0;j<strandCount;j++){
            float start=angle+(j+.02f*randomSigned())*tau/strandCount;
            float spin=twist*(-.416f+.18f*randomSigned());
            float pigment=fibreDye+.197f*randomSigned();
            V last{};
            float spot=.038f+.026f*random01();
            for(size_t i=0;i<N;i++) {
                V pt=core[i]+f[i].around(start+spin*f[i].distance)*((round-.018f)*r[i]);
                if(i)plane.fibre(last,pt,spot*r[i-1],spot*r[i],pigment,pigment);
                last=pt;
            }
        }
        if(cloth.construction==Nylon)continue;
        for(int j=0;j<knots;j++) {
            int count=std::max(3,int((.042f+.4f*random01())*N));
            int begin=int((N-count-1)*random01());
            float drift=1.9f*randomSigned(),bow=2.1f*randomSigned();
            float lift=cloth.loft*(.17f+.93f*std::pow(random01(),4.f));
            float radius=cloth.staple*(.62f+.73f*random01());
            float pigment=fibreDye+.302f*randomSigned()+.045f;
            float curl=theta[begin]+randomSigned()*1.94f;
            V last{};
            for(int i=begin;i<=begin+count;i++){
                float t=float(i-begin)/count;
                float hop=sin(3.14159265f*t);
                float phi=curl+drift*t+bow*hop;
                V pos=core[i]+f[i].around(phi)*(r[i]*(round-.05f)+hop*lift);
                if(i>begin)plane.fibre(last,pos,radius,radius,pigment,pigment);
                last=pos;
            }
        }
    }
}

// Loose cotton webs sit over the loop face. The attachment sites are
// points on the actual surface. Most of these are short broken ends.
void nap(Plane& plane,const Cloth& cloth){
    bool brush=cloth.construction==Blanket;
    int count=cloth.ends*cloth.picks*(brush?128:(cloth.construction==Fleece?17:4));
    int n=plane.size;
    for(int i=0;i<count;i++){
        int a=rng()%n, b=rng()%n;
        Sample start=plane.pixels[b*n+a];
        if(start.height<-.18f && !brush)continue;
        float theta=tau*random01(),length=(.15f+.88f*random01())*(brush?2.16f:1.f);
        float rise=(.16f+random01()*.72f)*cloth.loft;
        float ease=randomSigned()*(brush?.83f:.36f);
        V base{float(a+.5f)/plane.scale,float(b+.5f)/plane.scale,start.height-.035f};
        V tangent{cos(theta),sin(theta),-.049f};
        V side{tangent.y,-tangent.x,0};
        float radius=cloth.staple*(.91f+.51f*random01());
        float pigment=.621f+.281f*randomSigned();
        if(brush) {
            pigment=.22f*start.dye+.78f*(.495f+.424f*randomSigned());
            base.z=std::min(start.height,.754f)-.023f;
        }
        V last=base;
        for(int j=1;j<=9;j++){
            float t=j/9.f, w=4*t*(1-t);
            V p=base+tangent*(length*t)+side*(ease*w)+V{0,0,rise*w};
            plane.fibre(last,p,radius*(1-.56f*t),radius*(1-.56f*t),pigment,pigment);
            last=p;
        }
    }
}

Frame frame(V point,V derivative,const Frame* previous) {
    V tangent=derivative.unit();
    V side=tangent.cross(previous?previous->up:V{0,0,1}).unit();
    return {point,side,side.cross(tangent),previous?
        previous->distance+(point-previous->centre).length():0.f};
}

// Each head hooks behind the legs of the next course. The bottom
// transfer joins the adjacent stitch behind the visible face.
void jersey(Plane& plane, const Cloth& cloth) {
    const float pitch=cloth.pitch();
    constexpr size_t segments=18,resolution=segments*4;
    std::vector<float> roll(cloth.ends);
    for(auto& a:roll)a=.032f*randomSigned();
    for(int row=0;row<cloth.picks;row++) {
        float heel=.033f*randomSigned();
        float spinRate=cloth.twist*(1.f+.1f*randomSigned());
        float phase=tau*random01();
        float dye=.509f+.028f*randomSigned();
        float weight=.247f*(1+.037f*randomSigned());
        for(int col=0;col<cloth.ends;col++) {
            V knots[segments+1]={
              {-.5f,-.798f,-.345f},{-.303f,-.764f,-.203f},{-.148f,-.601f,.026f},
              {-.129f,-.419f,.265f},{-.188f,-.167f,.31f},{-.271f,.128f,.287f},
              {-.325f,.36f,.161f},{-.329f,.526f,-.118f},{-.213f,.693f,-.35f},
              {0,.757f,-.387f},
              {.213f,.693f,-.35f},{.329f,.526f,-.118f},{.325f,.36f,.161f},
              {.271f,.128f,.287f},{.188f,-.167f,.31f},{.129f,-.419f,.265f},
              {.148f,-.601f,.026f},{.303f,-.764f,-.203f},{.5f,-.798f,-.345f}};
            float lean=.029f*randomSigned(),bend=.074f*randomSigned();
            float tweak=.038f*randomSigned(),vacancy=.031f*randomSigned();
            for(size_t i=0;i<=segments;i++){
                V& p=knots[i];
                if(i!=0 && i!=segments) {
                    p.x+=p.x*bend+lean*p.y+roll[col]+.009f*randomSigned();
                    p.y+=tweak+.012f*randomSigned();
                    p.z+=vacancy+.012f*randomSigned();
                }
                if(cloth.construction==Thermal){
                    // Alternate held stitches and face loops at the
                    // sides of the thermal cell. Pull the central two
                    // wales inward, leaving a raised ridge on all four
                    // edges. Six courses for each four-needle repeat.
                    float strand=p.x+col+.5f, rise=p.y+row+.5f+heel;
                    float h=.5f+.5f*cos((rise-.17f)*tau/6.f);
                    float v=.5f+.5f*cos(strand*tau/4.f);
                    float tuck=v*v*(.3f+.7f*h*h);
                    p.x+=.104f*sin(strand*tau/4.f)*(.22f+.78f*(1.f-h));
                    p.y+=.088f*sin((rise-.17f)*tau/6.f);
                    p.y+=.091f*tuck*sin((p.y+.261f)*tau/2.f);
                    float pocket=(1.f-v)*(1.f-h);
                    p.z+=.16f+.22f*tuck-.735f*pocket+.083f*h;
                }
                p={p.x+col+.5f,(p.y+row+.5f+heel)*pitch,p.z};
            }
            std::array<Frame,resolution+1> path;
            for(size_t i=0;i<=resolution;i++){
                float s=float(i)*segments/resolution;
                int a=std::min(int(s),int(segments)-1);
                float t=s-a;
                V p=knots[a],q=knots[a+1];
                V u=a==0?V{.22f,0,0}:(q-knots[a-1])*.5f;
                V v=a+1==int(segments)?V{.22f,0,0}:(knots[a+2]-p)*.5f;
                V pos=p+(q-p)*(t*t*(3.f-2.f*t))+u*(t*(1-t)*(1-t))-v*(t*t*(1-t));
                V vel=(q-p)*(6*t*(1-t))+u*((3*t-1)*(t-1))+v*(t*(3*t-2));
                path[i]=frame(pos,vel,i?&path[i-1]:nullptr);
            }
            spin(plane,cloth,path,weight,phase,spinRate,dye,cloth.construction==Fleece?54:34);
            phase=std::fmod(phase+spinRate*path.back().distance,tau);
        }
    }
    nap(plane,cloth);
}

// Switch the order of the yarns at each crossing. For twill the
// crossing travels by one end on each pass. This produces long floats
// on the cap. On the work jacket, warp ends are arranged in pairs.
float shed(Structure mode,int x,int y) {
    if(mode==Blanket)return (x-y+400)%4<2 ? -1.f : 1.f;
    if(mode==Drill)return ((x-y+300)%3==0)?-1.f:1.f;
    if(mode==Duck)x=(x+256)/2;
    return ((x+y)&1)?-1.f:1.f;
}

void weave(Plane& plane,const Cloth& cloth,bool warp){
    constexpr size_t N=16;
    bool nylon=cloth.construction==Nylon;
    // One heavy pick passes over each pair of warp ends. Its crest is
    // level with the warp. The two ends are not twisted round each other.
    bool duck=cloth.construction==Duck;
    float width=warp?1.f:cloth.pitch();
    float period=warp?cloth.pitch():1.f;
    int lanes=warp?cloth.ends:cloth.picks;
    int steps=warp?cloth.picks:cloth.ends;
    for(int lane=0;lane<lanes;lane++){
        float size=(duck&&!warp)?.389f:.499f;
        float yarnWidth=width*size*(1.f+(.013f+(nylon?.008f:.027f))*randomSigned());
        float hue=.495f+(nylon?.013f:.038f)*randomSigned();
        float phase=tau*random01();
        float spinRate=cloth.twist*(1.f+.119f*randomSigned());
        float wave=tau*random01(),off=(nylon?.008f:.032f)*randomSigned();
        float slow=tau*random01(),shorter=tau*random01();
        float level=size*width-.502f;
        float arch=duck?(warp?.463f:.368f):.388f;
        Frame last{};
        auto packed=[&](int step){return warp?shed(cloth.construction,lane,step):
                                      -shed(cloth.construction,step,lane);};
        for(int step=0;step<steps;step++){
            float a=packed(step),b=packed(step+1);
            std::array<Frame,N+1> path;
            for(size_t i=0;i<=N;i++) {
                float t=float(i)/N,u=.5f-.5f*cos(t*tau*.5f);
                float d=step+.5f+t;
                float drift=off+.021f*sin(wave+tau*3*d/steps)+.017f*sin(shorter+tau*5*d/steps);
                float depth=.031f*sin(slow+tau*7*d/steps)+.009f*cos(wave+tau*13*d/steps);
                float line=(lane+.5f+drift)*width;
                float y=d*period,z=(a+(b-a)*u)*arch+depth-level;
                float slope=(b-a)*arch*.25f*tau*sin(t*tau*.5f);
                V pos=warp?V{line,y,z}:V{y,line,z};
                V vel=warp?V{0,period,slope}:V{period,0,slope};
                path[i]=frame(pos,vel,i?&path[i-1]:(step?&last:nullptr));
            }
            // Track orientation along the entire lane.
            float hueChange=.025f*sin(tau*4*step/steps+wave)+.031f*randomSigned();
            spin(plane,cloth,path,yarnWidth,phase,spinRate,hue+hueChange,nylon?0:23);
            last=path.back();
        }
    }
}

// The pile warp in corduroy is cut along the channels. The two rows
// of free ends on each cord flare away from their binding pick. Lean
// them together with a brushing pass along the length of the roll.
void corduroy(Plane& plane, const Cloth& cloth) {
    int cords=cloth.ends;
    for(int i=0;i<cords;i++) {
        float x=i+.5f;
        float lean=.071f*randomSigned();
        float arc=tau*random01();
        float rootDye=.447f+.023f*randomSigned();
        for(int j=0;j<cloth.picks;j++) {
            float s=j*cloth.pitch();
            float shift=.022f*sin(s*1.257f+arc)+.006f*sin(s*13.823f+arc);
            float bias=lean-.116f*cos(arc+1.884956f*s);
            float crown=.381f+.021f*randomSigned()+.024f*sin(arc+3.141593f*s);
            float hue=rootDye+.034f*randomSigned();
            for(int k=0;k<225;k++) {
                float sign=(k&1)?-1.f:1.f;
                float across=sign*random01();
                float fan=.458f*across;
                float curl=.037f*randomSigned();
                float heel=(.039f+.086f*random01())*sign;
                V start{x+shift+heel,s+random01()*cloth.pitch(),-.083f};
                float depth=crown*std::sqrt(std::max(.04f,1.f-.93f*across*across));
                float stray=std::pow(random01(),17.f);
                V reach{fan-heel+.021f*randomSigned()+.066f*bias,
                        bias-.088f+.102f*randomSigned()-.18f*stray,
                        depth+.08f+.115f*stray+.042f*randomSigned()};
                float dye=hue+.201f*randomSigned()+.121f*stray;
                float r=cloth.staple*(.77f+.87f*random01());
                V last=start;
                for(int m=1;m<=7;m++) {
                    float t=m/7.f, v=4*t*(1-t);
                    V p=start+reach*t+V{v*(curl-.139f*reach.x),.028f*v,v*.044f};
                    plane.fibre(last,p,r,.79f*r,dye-.046f*(1-t),dye);
                    last=p;
                }
            }
        }
    }
}

int produce(const Cloth& cloth, int resolution, const char* output) {
    Plane p(resolution,cloth.ends);
    if(cloth.construction==Cord)corduroy(p,cloth);
    else if(cloth.construction==Jersey || cloth.construction==Fleece || cloth.construction==Thermal)jersey(p,cloth);
    else {
        weave(p,cloth,true);
        weave(p,cloth,false);
        if(cloth.construction!=Nylon)nap(p,cloth);
    }
    return p.save(output);
}
}

int main(int argc,char** argv){
    if(argc!=4)return 1;
    int n=std::atoi(argv[2]);
    if(n<128||n>8192||n%2)return 1;
    std::string name=argv[1];
    if(name=="corduroy")return produce({Cord,10,104,.0079f,.35f,.14f,2.f},n,argv[3]);
    if(name=="thermal")return produce({Thermal,20,30,.0141f,.184f,.173f,4.79f},n,argv[3]);
    if(name=="blanket")return produce({Blanket,28,28,.0158f,.52f,.142f,2.28f},n,argv[3]);
    if(name=="jersey")return produce({Jersey,32,44,.0091f,.104f,.102f,5.27f},n,argv[3]);
    if(name=="fleece")return produce({Fleece,28,36,.011f,.171f,.135f,4.59f},n,argv[3]);
    if(name=="twill")return produce({Drill,57,48,.018f,.121f,.091f,2.55f},n,argv[3]);
    if(name=="jacket-canvas")return produce({Duck,80,40,.020f,.119f,.106f,2.27f},n,argv[3]);
    if(name=="canvas")return produce({Canvas,46,42,.019f,.123f,.075f,2.64f},n,argv[3]);
    if(name=="nylon")return produce({Nylon,108,104,.012f,.008f,.021f,.633f},n,argv[3]);
    return 1;
}
