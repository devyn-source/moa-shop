#include <cmath>
#include <algorithm>
using namespace std;
extern "C" void render(float *image, int w, int h, double *p, const unsigned *f, int n){
    for(int i=0;i<n;i+=3){
        auto a=p+3*f[i], b=p+3*f[i+1], c=p+3*f[i+2];
        double x=a[0],y=a[1],z=a[2],d=b[0]-x,e=b[1]-y,l=b[2]-z,g=c[0]-x,k=c[1]-y,r=c[2]-z;
        double det=d*k-e*g;
        if(abs(det)<1.e-10) continue;
        int left=max(0,(int)ceil(min({x,b[0],c[0]}))), right=min(w-1,(int)max({x,b[0],c[0]}));
        int lo=max(0,(int)ceil(min({y,b[1],c[1]}))), hi=min(h-1,(int)max({y,b[1],c[1]}));
        for(int u=lo;u<=hi;u++)for(int v=left;v<=right;v++){
            double i1=((v-x)*k-(u-y)*g)/det, i2=((u-y)*d-(v-x)*e)/det;
            if(i1>=0 && i2>=0 && i1+i2<=1) image[u*w+v]=max(image[u*w+v],(float)(z+i1*l+i2*r));
        }
    }
}
