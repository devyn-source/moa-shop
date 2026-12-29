// Precompute the fraction of a large photographic source visible at every
// point on a garment. This runs locally, without a native runtime on the web.
// c++ -O3 -std=c++17 -pthread scripts/studio-transfer.cpp -o /tmp/moa-visibility
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <thread>
#include <vector>

namespace {
using std::min;
using std::max;
struct V {
    float x, y, z;
    float at(int axis) const { return axis == 0 ? x : axis == 1 ? y : z; }
    V operator+(V b) const { return {x+b.x,y+b.y,z+b.z}; }
    V operator-(V b) const { return {x-b.x,y-b.y,z-b.z}; }
    V operator*(float s) const { return {x*s,y*s,z*s}; }
    V inverse() const { return {1/x,1/y,1/z}; }
    float dot(V b) const { return x*b.x+y*b.y+z*b.z; }
    V cross(V b) const { return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x}; }
};
struct Ray { V start, direction, inv; };
struct Box {
    V lo{1000,1000,1000},hi{-1000,-1000,-1000};
    void add(V p){
        lo = {min(lo.x,p.x),min(lo.y,p.y),min(lo.z,p.z)};
        hi = {max(hi.x,p.x),max(hi.y,p.y),max(hi.z,p.z)};
    }
    bool intersects(const Ray& r, float limit) const {
        const V a = lo-r.start,b = hi-r.start, w=r.inv;
        float near= max(max(min(a.x*w.x,b.x*w.x),min(a.y*w.y,b.y*w.y)), min(a.z*w.z,b.z*w.z));
        float far = min(min(max(a.x*w.x,b.x*w.x),max(a.y*w.y,b.y*w.y)), max(a.z*w.z,b.z*w.z));
        return far>=max(0.f,near) && near<limit;
    }
};
struct Vertex { V p,n; };
struct Indices { uint32_t a,b,c; };
struct Face {
    V origin, u, v, cross;
    Indices vertices;
    V centre() const {return origin+(u+v)*(1.f/3.f);}
    void hit(const Ray& r,float& best,uint32_t* surface) const {
        const V delta=origin-r.start;
        const float dn=cross.dot(r.direction);
        if (std::abs(dn)<1e-11f) return;
        const float inv=1/dn, d=cross.dot(delta)*inv;
        if(d<=.00023f||d>=best) return;
        const V q=delta.cross(r.direction);
        const float s=v.dot(q)*inv, t=-u.dot(q)*inv;
        if(s>=0 && t>=0 && s+t<=1) {
            best=d;
            if(surface){
                const float h=1-s-t;
                const auto id=h>max(s,t)?vertices.a:(s>t?vertices.b:vertices.c);
                *surface=2*id+uint32_t(dn>0.f);
            }
        }
    }
};

struct Node { Box bounds; int start,end,left,right,axis; };
struct Tree {
    std::vector<Face> faces;
    std::vector<Node> nodes;
    int build(int first,int last){
        Box box,centres;
        for(int i=first;i<last;++i){
            const auto& f=faces[i];
            box.add(f.origin); box.add(f.origin+f.u); box.add(f.origin+f.v);
            centres.add(f.centre());
        }
        int index=(int)nodes.size();
        nodes.push_back({box,first,last,-1,-1,0});
        if(last-first>8){
            V span=centres.hi-centres.lo;
            int axis = (span.x>span.y?0:1);
            if(span.z>span.at(axis))axis=2;
            int mid=first+(last-first)/2;
            std::nth_element(faces.begin()+first,faces.begin()+mid,faces.begin()+last,
              [axis](const Face& a,const Face& b){return a.centre().at(axis)<b.centre().at(axis);});
            int l=build(first,mid),r=build(mid,last);
            nodes[index]={box,first,last,l,r,axis};
        }
        return index;
    }
    float trace(Ray ray,uint32_t* surface=nullptr) const {
        int stack[48],n=0;
        stack[n++]=0;
        float best=36;
        while(n) {
            const Node& node=nodes[stack[--n]];
            if(!node.bounds.intersects(ray,best))continue;
            if(node.left<0) {
                for(int i=node.start;i<node.end;++i)faces[i].hit(ray,best,surface);
            }else{
                bool fwd=ray.direction.at(node.axis)>0;
                stack[n++]=fwd?node.right:node.left;
                stack[n++]=fwd?node.left:node.right;
            }
        }
        return best;
    }
};

constexpr double tau=6.283185307179586;
constexpr int directions=8;
using Lobes = std::array<float,directions>;
struct Sky {
    V d,inv;
    Lobes w;
    // One shared equal-area sphere. Rays are identical on both sides
    // of a seam, avoiding noisy steps between adjacent pattern pieces.
    Sky(int k,int count){
        const double y=2*(k+.5)/count-1.;
        const double r=std::sqrt(1.-y*y),phi=2.399963229728653*k+.1487;
        d={float(r*std::sin(phi)),float(y),float(r*std::cos(phi))};
        inv=d.inverse();
        for(int i=0;i<directions;++i){
            double l=i*tau/directions;
            double c=.451*y+.89252*r*std::cos(l-phi);
            // Diffusion scrim with a broad centre and rolled-off sides.
            w[i]=float(std::exp((c-1.)*8.6));
        }
    }
};

// Cosine-weighted diffuse exchange across both sides of the cut pieces.
// _SCATTER.xy is direct illumination and diffuse return on the outside,
// zw on the inside. In particular, a neck opening, turnback or cuff can
// show the unlit reverse of a surface sitting in full light on the front.
constexpr int fields = 8+directions;
using Shading=std::array<float,fields>;

template<typename F> void parallel(size_t size, F work) {
    std::atomic<size_t> cursor{0};
    std::vector<std::thread> threads;
    const auto workers=std::clamp(std::thread::hardware_concurrency(),1u,7u);
    for(unsigned w=0;w<workers;w++)threads.emplace_back([&](){
        while(true){
            size_t start=cursor.fetch_add(128);
            if(start>=size)return;
            for(size_t i=start;i<min(size,start+128);i++)work(i);
        }
    });
    for(auto& thread:threads)thread.join();
}

void diffuseExchange(const std::vector<Vertex>& mesh,const Tree& tree,
                     std::vector<Shading>& result, int rays){
    // Cache nearest barycentric sites for only the covered portion of
    // the hemisphere. Apply the same transfer at each scattering event.
    const size_t n=result.size()*2;
    const auto stride=size_t(rays);
    std::vector<uint32_t> hits(n*stride);
    std::vector<unsigned> covered(n);
    std::vector<float> open(n),last(n),next(n);
    std::vector<V> ring;
    for(int i=0;i<rays;i++){
        double q=(i+.5)/rays,f=i*2.399963229728653;
        ring.push_back({float(std::sqrt(q)*std::cos(f)),float(std::sqrt(q)*std::sin(f)),float(std::sqrt(1.-q))});
    }
    parallel(n,[&](size_t i){
        const Vertex& sample=mesh[i/2];
        const V normal=sample.n*(i&1?-1.f:1.f);
        // A different rotation at adjacent vertices avoids banding near
        // a thin opening. Use the projected area as the sampling PDF.
        const float s=std::copysign(1.f,normal.z),a=-1.f/(s+normal.z);
        const float x=normal.x,y=normal.y,b=x*y*a;
        const V u={1.f+s*x*x*a,s*b,-s*x},v={b,s+y*y*a,-y};
        double roll=double(uint32_t(i*2654435769u))*(tau/4294967296.);
        const V l=u*float(std::cos(roll))+v*float(std::sin(roll)),h=normal.cross(l);
        const V from=sample.p+normal*.0016f;
        unsigned used=0;
        float sky=0;
        for(auto q:ring){
            const V dir=l*q.x+h*q.y+normal*q.z;
            uint32_t id=0;
            if(tree.trace({from,dir,dir.inverse()},&id)<36.f) {
                hits[i*stride+used++]=id;
            } else {
                // White studio floor reflects less than the illuminated
                // cove above the product. A vertical face has unit flux.
                sky+=1.f+.43f*dir.y;
            }
        }
        covered[i]=used;
        last[i]=open[i]=sky/rays;
    });
    // Reference diffuse reflectance .50. Re-tint the returned light at
    // runtime as the fabric changes. Contributions decay geometrically.
    for(int pass=0;pass<5;pass++){
        parallel(n,[&](size_t i){
            float val=0;
            const auto* k=hits.data()+i*stride;
            for(unsigned j=0;j<covered[i];j++)val+=last[k[j]];
            next[i]=open[i]+(.5f/rays)*val;
        });
        last.swap(next);
    }
    for(size_t i=0;i<n;i++){
        auto& sh=result[i/2];
        const int at=4+directions+2*int(i&1);
        sh[at]=open[i];
        sh[at+1]=max(0.f,last[i]-open[i]);
    }
}

Shading illuminate(Vertex v,const Tree& tree,const std::vector<Sky>& sky) {
    Lobes total{},blocked{};
    V moment{};
    float occlusion=0, weight=0;
    const V start=v.p+v.n*.0016f;
    for(const Sky& s:sky) {
        float c=v.n.dot(s.d);
        if(c<=0)continue;
        weight+=c;
        for(int i=0;i<directions;++i)total[i]+=s.w[i]*c;
        float dist=tree.trace({start,s.d,s.inv});
        if(dist>=36)continue;
        // Near folds leave less room for light scattered by the fabric.
        // A remote sleeve can still cast a broad penumbra across the front.
        occlusion+=c*std::exp(-dist/2.95f);
        moment=moment-(s.d-v.n*c)*(c*std::exp(-dist/6.5f));
        float shadow=c*(.48f+.52f*std::exp(-dist/13.2f));
        for(int i=0;i<directions;++i)blocked[i]+=s.w[i]*shadow;
    }
    weight=max(.0001f,weight);
    Shading out={moment.x/weight,moment.y/weight,moment.z/weight,1-occlusion/weight};
    for(int i=0;i<directions;++i){
        // Directions on the far side of a panel have negligible flux.
        // Regularising by solid angle keeps grazing views continuous.
        out[i+4] = 1-blocked[i]/(total[i]+.0011f*weight);
    }
    return out;
}

// Ground illumination of a standing accessory. The first moment of the
// blocked light follows the orbit. Short and long distances separate the
// contact of a rib or a corner from the softer shade under the crown.
void ground(const Tree& tree,const std::vector<Vertex>& mesh,const std::vector<Sky>& sky,
            const char* file,unsigned width,unsigned height,bool open) {
    Box bounds;
    for(const auto& v:mesh)bounds.add(v.p);
    const auto centre=(bounds.hi+bounds.lo)*.5f;
    const auto size=bounds.hi-bounds.lo;
    const float margin=size.x*.386f;
    const float reach=std::clamp(size.x*.276f,1.5f,3.1f);
    const size_t count=size_t(width)*height;
    using Pixel = std::array<uint8_t,4>;
    std::vector<Pixel> texels(count);
    std::atomic<size_t> cursor{0};
    std::vector<std::thread> pool;
    for(unsigned w=0;w<std::clamp(std::thread::hardware_concurrency(),1u,7u);w++)
        pool.emplace_back([&](){
            while(true){
                const size_t first=cursor.fetch_add(128);
                if(first>=count)return;
                for(size_t i=first;i<min(count,first+128);++i){
                    const float x=(float(i%width)+.5f)/width-.5f;
                    const float z=(float(i/width)+.5f)/height-.5f;
                    V start{centre.x+x*(size.x+2*margin),bounds.lo.y-.006f,centre.z+z*(size.z+2*margin)};
                    float total=0,blocked=0,local=0,mx=0,mz=0;
                    // Rotate the whole ray set per texel to break up the
                    // spoke pattern inside a dark snapback at grazing angles.
                    const float phi=open?float(tau*std::fmod(.7548776662466927*(i%width)+.5698402909980533*(i/width),1.)):0.f;
                    const float a=std::cos(phi),b=std::sin(phi);
                    for(const auto& s:sky) {
                        if(s.d.y<=0)continue;
                        total+=s.d.y;
                        const V d{a*s.d.x-b*s.d.z,s.d.y,b*s.d.x+a*s.d.z};
                        float dist=tree.trace({start,d,open?d.inverse():s.inv});
                        if(dist>=36)continue;
                        // A hollow cap casts onto the visible table inside its
                        // opening. The whole dome blocks light there, including
                        // distant panels, even between the contact points.
                        const float amount=open?s.d.y:s.d.y*std::exp(-dist/reach);
                        blocked+=amount;
                        local+=s.d.y*std::exp(-dist/.43f);
                        mx+=d.x*amount;
                        mz+=d.z*amount;
                    }
                    auto norm=[](float f){
                        return uint8_t(std::clamp(int(std::lround(f*255.f)),0,255));
                    };
                    texels[i]={norm(blocked/total),norm(.502f+mx*1.95f/total),
                               norm(.502f+mz*1.95f/total),uint8_t(1+norm(.996f*(1-local/total)))};
                }
            }
        });
    for(auto& w:pool)w.join();
    std::ofstream dst(file,std::ios::binary);
    if(!dst.write(reinterpret_cast<const char*>(texels.data()),texels.size()*4))
        throw std::runtime_error("Could not write ground illumination");
}

template<typename T> std::vector<T> load(const char* name){
    std::ifstream file(name,std::ios::binary|std::ios::ate);
    if(!file||file.tellg()<=0||size_t(file.tellg())%sizeof(T))throw std::runtime_error("Invalid input stream");
    size_t bytes=size_t(file.tellg());
    file.seekg(0);
    std::vector<T> values(bytes/sizeof(T));
    if(!file.read(reinterpret_cast<char*>(values.data()),bytes))throw std::runtime_error("Incomplete input");
    return values;
}
}

int main(int argc,char** argv) {
    try {
        if(argc!=6&&argc!=10)throw std::runtime_error("usage: studio-transfer VERTICES FACES OUT COUNT RAYS [GROUND WIDTH HEIGHT OPEN]");
        auto vertices=load<Vertex>(argv[1]);
        auto triangles=load<Indices>(argv[2]);
        size_t count=std::stoul(argv[4]);
        int samples=std::stoi(argv[5]);
        if(!count||count!=vertices.size()||samples<32||samples>65536)throw std::runtime_error("Invalid bake size");
        Tree tree;
        tree.faces.reserve(triangles.size());
        for(auto f:triangles){
            V origin=vertices.at(f.a).p,u=vertices.at(f.b).p-origin,v=vertices.at(f.c).p-origin;
            tree.faces.push_back({origin,u,v,u.cross(v),f});
        }
        tree.build(0,int(tree.faces.size()));
        std::vector<Sky> sky;
        for(int i=0;i<samples;++i)sky.emplace_back(i,samples);
        if(argc==10){
            const auto w=std::stoul(argv[7]),h=std::stoul(argv[8]);
            if(!w||!h||w*h>2048*2048)throw std::runtime_error("Invalid contact map size");
            ground(tree,vertices,sky,argv[6],w,h,std::stoi(argv[9])!=0);
        }
        std::vector<Shading> output(count);
        parallel(count,[&](size_t i){output[i]=illuminate(vertices[i],tree,sky);});
        diffuseExchange(vertices,tree,output,std::clamp(samples/7,40,512));
        // Smooth within a connected piece, never across layers of the cuff.
        std::vector<Shading> sum(count);
        std::vector<int> n(count);
        for(int pass=0;pass<2;++pass) {
            std::fill(sum.begin(),sum.end(),Shading{});
            std::fill(n.begin(),n.end(),0);
            for (auto f:triangles) {
                if(max({f.a,f.b,f.c})>=count)continue;
                for (auto k:{f.a,f.b,f.c}){
                    ++n[k];
                    for(int j=0;j<fields;++j)
                        sum[k][j]+=output[f.a][j]+output[f.b][j]+output[f.c][j];
                }
            }
            for(size_t i=0;i<count;++i)if(n[i]){
                for(int j=0;j<fields;++j)
                    output[i][j]=output[i][j]*.47f+.53f*sum[i][j]/(3*n[i]);
            }
        }
        std::ofstream dst(argv[3],std::ios::binary);
        for(const auto& v:output) {
            uint8_t bytes[fields];
            for(int j=0;j<3;++j)bytes[j]=uint8_t(128+3*std::clamp(int(std::lround(v[j]*160)),-42,42));
            bytes[3]=uint8_t(4*std::clamp(int(std::lround(v[3]*63)),0,63));
            for(int j=4;j<4+directions;++j)bytes[j]=uint8_t(5*std::clamp(int(std::lround(v[j]*51)),0,51));
            // Square root concentrates precision in the dark cavity.
            for(int j=4+directions;j<fields;j++){
                float value=std::sqrt(v[j]*(j&1?1.6f:.75f));
                bytes[j]=uint8_t(3*std::clamp(int(std::lround(value*85)),0,85));
            }
            dst.write(reinterpret_cast<char*>(bytes),sizeof(bytes));
        }
        if(!dst)throw std::runtime_error("Could not write light transport");
    } catch(const std::exception& e){
        std::fprintf(stderr,"%s\n",e.what());return 1;
    }
    return 0;
}
