#pragma once
// Rasterise twisted fibres into an orthographic, periodic material tile.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <vector>

namespace spun {
using std::sin;
using std::cos;
constexpr float tau=6.28318530718f;
std::mt19937 rng(423176);
float random01() {return rng()/4294967296.f;}
float randomSigned() {return 2.f*random01()-1.f;}
struct V {
    float x,y,z;
    V operator+(const V& v) const{return {x+v.x,y+v.y,z+v.z};}
    V operator-(const V& v) const{return {x-v.x,y-v.y,z-v.z};}
    V operator*(float f) const{return {x*f,y*f,z*f};}
    float dot(const V& v) const{return x*v.x+y*v.y+z*v.z;}
    V cross(const V& v) const{return {y*v.z-z*v.y,z*v.x-x*v.z,x*v.y-y*v.x};}
    float length() const{return std::sqrt(dot(*this));}
    V unit() const{return *this*(1.f/std::max(length(),1.e-8f));}
};
struct Sample { float height=-.248f, dye=.18f; };
struct Plane {
    int size;
    float scale;
    std::vector<Sample> pixels;
    Plane(int n,int repeats):size(n),scale(float(n)/repeats),pixels(n*n){}
    int save(const char* path) {
        FILE *out=std::fopen(path,"wb");
        if(!out)return 1;
        auto n=std::fwrite(pixels.data(),sizeof(Sample),pixels.size(),out);
        std::fclose(out);
        return n==pixels.size()?0:1;
    }
    void fibre(V start,V end,float r1,float r2,float d1,float d2) {
        // Orthographic union of swept, slightly tapered capsules.
        V d=end-start;
        float r=std::max(r1,r2), inv=1.f/std::max(d.x*d.x+d.y*d.y,1.e-10f);
        int left=int(std::floor((std::min(start.x,end.x)-r)*scale));
        int right=int(std::ceil((std::max(start.x,end.x)+r)*scale));
        int bottom=int(std::floor((std::min(start.y,end.y)-r)*scale));
        int top=int(std::ceil((std::max(start.y,end.y)+r)*scale));
        for(int j=bottom;j<top;j++){
            float y=(j+.5f)/scale-start.y;
            int row=((j+size)%size)*size;
            for(int i=left;i<right;i++){
                auto& p=pixels[row+(i+size)%size];
                if(p.height>std::max(start.z,end.z)+r)continue;
                float x=(i+.5f)/scale-start.x;
                float t=std::clamp((x*d.x+y*d.y)*inv,0.f,1.f);
                float dx=x-d.x*t,dy=y-d.y*t,R=r1+t*(r2-r1);
                float zz=R*R-dx*dx-dy*dy;
                if(zz<=0)continue;
                float z=start.z+t*d.z+std::sqrt(zz);
                if(z>p.height)p={z,d1+t*(d2-d1)};
            }
        }
    }
};

struct Frame {
    V centre,side,up;
    float distance;
    V around(float angle) const{return side*cos(angle)+up*sin(angle);}
};
}
