// Extract the unposed cut before fitting. Bake the light on the displayed
// geometry and attach the rest coordinates and oblique UVs after that bake.
import { readFileSync as read, writeFileSync as write } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { Vector3 } from "three";
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
import sharp from "sharp";
import {fileURLToPath} from "node:url";
const frames=JSON.parse(read(new URL("./studio-captures.json",import.meta.url)))
const [action,source,...styles]=process.argv.slice(2);
const u32=n=>{let b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const pad=(b,k=0)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,k)]);
await MeshoptEncoder.ready
for(const [slug,{code}] of Object.entries(frames)){
 if(!styles.includes(slug)) continue;
 if(action==="finish"){
   saveCut(slug,frames[slug])
   continue
 }
 const prefix="cache/"+code+"-",file=slug+".glb"
 const input=read(source+"/"+file),end=20+input.readUInt32LE(12)
 const js=JSON.parse(input.toString("utf8",20,end)), prim=js.meshes[0].primitives
 const {scene}=await loader.parseAsync(new Uint8Array(input).buffer,'')
 scene.updateMatrixWorld(true)
 const chunks=scene.getObjectsByProperty('isMesh',true)
 if(action==="read"){
   for(const name of [code,frames[slug].side].filter(Boolean)) {
     const fileURL=new URL("../public/studio3d/captures/"+name+".png",import.meta.url)
     const {data,info}=await sharp(fileURLToPath(fileURL)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
     write("cache/"+name, Buffer.concat([u32(info.width),u32(info.height),data]))
   }
   const coords=[],indices=[]
   let off=0;
   for(const m of chunks){
     const {position:p,color:c,normal:n,_photo:a}=m.geometry.attributes
     const xyz=new Float64Array(p.count*9), point=new Vector3()
     for(let i=0;i<p.count;i++){
       point.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).toArray(xyz,i*9)
       point.fromBufferAttribute(n,i).normalize().toArray(xyz,i*9+3)
       xyz[9*i+6]=a?Math.round(c.getY(i)*255):-1
       xyz[9*i+7]=a?a.getZ(i):0
       xyz[9*i+8]=a?a.getW(i):.5
     }
     coords.push(Buffer.from(xyz.buffer))
     indices.push(Buffer.from(Uint32Array.from(m.geometry.index.array,t=>t+off).buffer))
     off+=p.count
   }
   write(prefix+"p",Buffer.concat(coords));write(prefix+"f",Buffer.concat(indices))
   console.log(code,off)
   continue
 }
 const bytes=read(prefix+"out"),fld=new Float64Array(bytes.buffer,bytes.byteOffset,bytes.length/8);
 const origin=js.nodes[0].translation;
 let s=0
 for(let i=0;i<fld.length;i+=10)for(let j=0;j<3;j++)s=Math.max(s,Math.abs(fld[i+j]-origin[j]))
 s*=1.00001
 js.nodes[0].scale=[s,s,s];
 const updates=new Map()
 let off=0
 for(const part of prim){
   let attr=part.attributes
   const p=js.accessors[attr.POSITION], norm=js.accessors[attr.NORMAL]
   const v=new Float32Array(p.count*3),n=new Float32Array(p.count*4),photo=new Uint16Array(p.count*4)
   p.min=[32767,32767,32767];p.max=[-32767,-32767,-32767]
   for(let i=0;i<p.count;i++){
     const a=(off+i)*10
     for(let j=0;j<3;j++){
       const loc=Math.fround(Math.round((fld[a+j]-origin[j])*1048576/s)/1048576)
       if(!Number.isFinite(loc)||Math.abs(loc)>1)throw Error("bad position")
       v[3*i+j]=loc;n[4*i+j]=fld[a+j+3]
       p.min[j]=Math.min(p.min[j],loc);p.max[j]=Math.max(p.max[j],loc)
     }
     for(let j=0;j<4;j++)photo[4*i+j]=Math.max(0,Math.min(65535,Math.round(fld[a+6+j]*65535)))
   }
   const pack=(a,len)=>MeshoptEncoder.encodeGltfBuffer(new Uint8Array(a.buffer,a.byteOffset,a.byteLength),p.count,len,"ATTRIBUTES");
   p.componentType=5126;delete p.normalized;
   const b=js.bufferViews[p.bufferView],e=b.extensions.EXT_meshopt_compression
   b.byteStride=e.byteStride=12;b.byteLength=12*p.count;
   updates.set(p.bufferView,pack(v,12));
   updates.set(norm.bufferView,pack(MeshoptEncoder.encodeFilterOct(n,p.count,4,8),4))
   if(attr._PHOTO!==undefined)updates.set(js.accessors[attr._PHOTO].bufferView,pack(photo,8))
   off+=p.count
 }
 if(off*10!==fld.length)throw Error('vertex order')
 let unpacked=0;
 for(const v of js.bufferViews){v.byteOffset=unpacked;unpacked+=(v.byteLength+3)&~3}
 js.buffers[1].byteLength=unpacked;
 let pos=0;
 const binary=Buffer.concat(js.bufferViews.map((view,i)=>{
   const q=view.extensions.EXT_meshopt_compression
   const buf=updates.get(i)??input.subarray(end+8+q.byteOffset,end+8+q.byteOffset+q.byteLength)
   q.byteLength=buf.length;q.byteOffset=pos;
   const next=pad(buf);pos+=next.length;return next;
 }))
 js.buffers[0].byteLength=pos;
 const meta=pad(Buffer.from(JSON.stringify(js)),32)
 const result=Buffer.concat([input.subarray(0,8),u32(28+meta.length+pos),u32(meta.length),Buffer.from("JSON"),meta,u32(pos),Buffer.from("BIN\0"),binary])
 write(source+"/"+file,result)
 console.log(code,off,result.length)
}

function saveCut(slug,f){
 const dir=(f.preview?'development':'models'), file=dir+'/'+slug+'.glb'
 const base=read('public/studio3d/'+file)
 const end=20+base.readUInt32LE(12)
 const obj=JSON.parse(base.toString('utf8',20,end))
 const bin=base.subarray(end+8)
 const attr=obj.meshes[0].primitives[0].attributes
 const n=obj.accessors[attr.POSITION].count
 const p=read('cache/'+f.code+'-p')
 const raw=new Float64Array(p.buffer,p.byteOffset,p.length/8)
 const data=new Int16Array(n*4)
 for(let i=0;i<n;i++)for(let j=0;j<3;j++){
   const q=Math.round((raw[i*9+j]-(j===1?14:0))*1024)
   if(Math.abs(q)>32766||raw[i*9+6]<0)throw Error('out of bounds')
   data[i*4+j]=q
 }
 const packed=MeshoptEncoder.encodeGltfBuffer(new Uint8Array(data.buffer),n,8,"ATTRIBUTES")
 const extra={buffer:1,byteOffset:obj.buffers[1].byteLength,byteLength:n*8,byteStride:8,target:34962,extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:bin.length,byteLength:packed.length,byteStride:8,mode:'ATTRIBUTES',count:n}}}
 const accessor={bufferView:obj.bufferViews.length,componentType:5122,count:n,type:'VEC4',normalized:true}
 attr._CUT=obj.accessors.length
 obj.bufferViews.push(extra);obj.accessors.push(accessor)
 obj.buffers[1].byteLength+=8*n
 let binary=Buffer.concat([bin,pad(packed)])
 if (f.side) {
   const raw=read('cache/'+f.code+'-side')
   if(raw.length!==8*n)throw Error('missing profile vertices')
   const texels=MeshoptEncoder.encodeGltfBuffer(raw,n,8,'ATTRIBUTES')
   attr._ANGLE=obj.accessors.length
   obj.accessors.push({...accessor,bufferView:obj.bufferViews.length,componentType:5123})
   obj.bufferViews.push({...extra,byteOffset:obj.buffers[1].byteLength,
     extensions:{EXT_meshopt_compression:{...extra.extensions.EXT_meshopt_compression,byteOffset:binary.length,byteLength:texels.length}}})
   obj.buffers[1].byteLength+=8*n
   binary=Buffer.concat([binary,pad(texels)])
 }
 obj.buffers[0].byteLength=binary.length
 const meta=pad(Buffer.from(JSON.stringify(obj)),32)
 const out=Buffer.concat([base.subarray(0,8),u32(28+meta.length+binary.length),u32(meta.length),Buffer.from("JSON"),meta,u32(binary.length),Buffer.from("BIN\0"),binary])
 write('public/studio3d/'+file,out)
 console.log(f.code,n,out.length)
}
