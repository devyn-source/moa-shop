// Fit the original generated views to the 3D cloth after Meshopt has reordered
// vertices. Print coordinates, lights and hardware keep their original buffers.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import {Vector3,Matrix3} from 'three';
import sharp from 'sharp';

const root=dirname(fileURLToPath(import.meta.url));
const frames=JSON.parse(readFileSync(join(root,'studio-captures.json'),'utf8'));
const [source,out,...styles]=process.argv.slice(2);
if(!source||!out)throw Error('Specify the input and output directories for the unlit models');
const textures=join(root,'..','public','studio3d','captures');
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
await MeshoptEncoder.ready;
const u32=n=>{const b=Buffer.alloc(4); b.writeUInt32LE(n);return b};
const pad=(b,fill=0)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,fill)]);

// Trace each view in object space. Points hidden behind another panel (for
// instance the chest under a drawcord) never get that panel's photograph.
function coverage(faces,pos,cloth,angle,elevation) {
  const a=angle*Math.PI/180, e=elevation*Math.PI/180, u=Math.cos(a), v=Math.sin(a);
  const scale=60, n=2600, plane=new Float32Array(n*n).fill(-1000);
  const screen=new Float32Array(pos.length/3);
  for(let i=0,j=0;i<pos.length;i+=9,j+=3) {
    const x=pos[i],y=pos[i+1],z=pos[i+2],t=-v*x+u*z;
    screen[j]=n/2+scale*(u*x+v*z);
    screen[j+1]=n/2+scale*(y*Math.cos(e)-t*Math.sin(e)-14);
    screen[j+2]=y*Math.sin(e)+t*Math.cos(e);
  }
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3;
    const x=screen[a],y=screen[a+1],z=screen[a+2];
    const dx=screen[b]-x,dy=screen[b+1]-y,dz=screen[b+2]-z;
    const ex=screen[c]-x,ey=screen[c+1]-y,ez=screen[c+2]-z;
    const det=dx*ey-ex*dy;if(Math.abs(det)<1e-7)continue;
    const x1=Math.max(0,Math.ceil(Math.min(x,x+dx,x+ex))),x2=Math.min(n-1,Math.floor(Math.max(x,x+dx,x+ex)));
    const y1=Math.max(0,Math.ceil(Math.min(y,y+dy,y+ey))),y2=Math.min(n-1,Math.floor(Math.max(y,y+dy,y+ey)));
    for(let j=y1;j<=y2;j++)for(let k=x1;k<=x2;k++){
      const w=((k-x)*ey-(j-y)*ex)/det,f=(dx*(j-y)-dy*(k-x))/det;
      if(w>=0&&f>=0&&w+f<=1)plane[j*n+k]=Math.max(plane[j*n+k],z+w*dz+f*ez);
    }
  }
  const gaps=new Float32Array(cloth);
  for(let i=0;i<cloth;i++){
    const x=Math.floor(screen[3*i]),y=Math.floor(screen[3*i+1]);
    const ix=y*n+x;
    const d=Math.min(plane[ix],plane[ix+1],plane[ix+n],plane[ix+n+1]);
    gaps[i]=Math.max(0,d-screen[3*i+2]);
  }
  return gaps;
}
// Move the cloth itself before lighting. Preserve the artist's split normals
// at a seam by adding only the change in the adjacent area-weighted normals.
function form(cloth, json, attrs, input, front, side) {
  const geo=cloth.geometry, {position,normal}=geo.attributes;
  const count=position.count, {x,y,z}=new Vector3().setFromMatrixScale(cloth.matrixWorld);
  if(x!==y || y!==z || cloth.matrixWorld.elements[0]!==x || cloth.matrixWorld.elements[5]!==y || cloth.matrixWorld.elements[10]!==z)
    throw Error('Expected uniform scale and an unrotated garment');
  const pos=json.accessors[attrs.POSITION], nor=json.accessors[attrs.NORMAL];
  const ext=a=>json.bufferViews[a.bufferView].extensions.EXT_meshopt_compression;
  if(pos.componentType!==5122 || !pos.normalized || ext(pos).byteStride!==8 ||
     nor.componentType!==5120 || ext(nor).filter!=='OCTAHEDRAL' || ext(nor).byteStride!==4)
    throw Error('Unexpected studio packing');
  const before=new Float32Array(3*count), after=new Float32Array(3*count);
  const vertex=new Int16Array(count*4);
  const min=[32767,32767,32767], max=[-32767,-32767,-32767];
  // UV, coverage and signed fold height occupy four normalized shorts.
  // The last channel records the same depth used to form the final mesh.
  const signed=(b,i)=>b?(b.readUInt16LE(i*8+6)-32768)/65534:0;
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  for(let i=0;i<count;i++){
    a.fromBufferAttribute(position,i).toArray(before,3*i);
    for(let j=0;j<3;j++){
      const offset=j===2?signed(front,i):j===0?signed(side,i):0;
      const p=Math.round((before[3*i+j]+offset/x)*32767);
      if(Math.abs(p)>32767)throw Error(['Offset outside garment bounds',i,j,p,offset,before[3*i+j],x].join(' '));
      min[j]=Math.min(min[j],p);
      max[j]=Math.max(max[j],p);
      vertex[4*i+j]=p;
      after[3*i+j]=p/32767;
    }
  }
  pos.min=min;pos.max=max;
  const indices=geo.index.array;
  function accumulated(p) {
    const out=new Float32Array(p.length);
    for(let t=0;t<indices.length;t+=3) {
      const i=indices[t]*3,j=indices[t+1]*3,k=indices[t+2]*3;
      a.fromArray(p,i);b.fromArray(p,j).sub(a);c.fromArray(p,k).sub(a);
      b.cross(c);
      for(let r=t;r<t+3;r++) {
        const id=indices[r]*3;
        out[id]+=b.x;out[id+1]+=b.y;out[id+2]+=b.z;
      }
    }
    return out;
  }
  const from=accumulated(before), to=accumulated(after);
  const smooth=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    a.fromArray(from,i*3).normalize();b.fromArray(to,i*3).normalize();
    c.fromBufferAttribute(normal,i).normalize();
    c.addScaledVector(b.sub(a),.75).normalize().toArray(smooth,4*i);
  }
  const normals=MeshoptEncoder.encodeFilterOct(smooth,count,4,8);
  // Keep untouched normals byte-exact, especially at the collar and hems.
  const old=new Uint8Array(count*4), e=ext(nor);
  MeshoptDecoder.decodeGltfBuffer(old,count,4,input.subarray(e.byteOffset,e.byteOffset+e.byteLength),'ATTRIBUTES');
  for(let i=0;i<count;i++){
    const j=i*3;
    if(from[j]===to[j] && from[j+1]===to[j+1] && from[j+2]===to[j+2])
      normals.set(old.subarray(i*4,i*4+4),i*4);
  }
  const changes=new Map([
    [pos.bufferView,MeshoptEncoder.encodeGltfBuffer(new Uint8Array(vertex.buffer),count,8,'ATTRIBUTES')],
    [nor.bufferView,MeshoptEncoder.encodeGltfBuffer(normals,count,4,'ATTRIBUTES')]
  ]);
  let at=0;
  return Buffer.concat(json.bufferViews.map((view,i)=>{
    const rec=view.extensions.EXT_meshopt_compression;
    const bytes=changes.get(i)??input.subarray(rec.byteOffset,rec.byteOffset+rec.byteLength);
    rec.byteOffset=at;rec.byteLength=bytes.length;
    const aligned=pad(bytes);at+=aligned.length;
    return aligned;
  }));
}

for(const slug of styles.length?styles:Object.keys(frames)){
  const meta=frames[slug];if(!meta)continue;
  const {code,side}=meta;
  const rel=slug+'.glb';
  const input=readFileSync(join(source,rel)),end=20+input.readUInt32LE(12);
  const json=JSON.parse(input.toString('utf8',20,end));
  const attrs=json.meshes.flatMap(m=>m.primitives).find(p=>json.materials[p.material].name==='fabric').attributes;
  if('_PHOTO' in attrs || '_KEY0' in attrs) throw Error('Start with the unlit studio model');
  const gltf=await loader.parseAsync(new Uint8Array(input).buffer,'');
  gltf.scene.updateMatrixWorld(true);
  const meshes=gltf.scene.getObjectsByProperty('isMesh',true);
  const cloth=meshes.find(m=>m.material.name==='fabric');
  const count=cloth.geometry.attributes.position.count;
  const pos=new Float32Array(9*meshes.reduce((s,m)=>s+m.geometry.attributes.position.count,0));
  const faces=new Uint32Array(meshes.reduce((s,m)=>s+m.geometry.index.count,0));
  let ix=0,at=0;
  const p=new Vector3();
  for(const m of [cloth,...meshes.filter(x=>x!==cloth)]){
    const {position,normal,color,uv}=m.geometry.attributes;
    const nm=new Matrix3().getNormalMatrix(m.matrixWorld);
    for(let i=0;i<position.count;i++){
      const j=(i+ix)*9;
      p.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld).toArray(pos,j);
      p.fromBufferAttribute(normal,i).applyMatrix3(nm).normalize().toArray(pos,j+3);
      pos[j+6]=Math.round(255*color.getY(i));pos[j+7]=uv.getX(i);pos[j+8]=uv.getY(i);
    }
    for(const k of m.geometry.index.array)faces[at++]=ix+k;
    ix+=position.count;
  }
  const tmp=mkdtempSync(join(tmpdir(),'studio-uv-'));
  let binary=pad(input.subarray(end+8,end+8+json.buffers[0].byteLength));
  function add(name,bytes) {
    if(bytes.length!==count*8)throw Error(name+' has the wrong vertex count');
    const compressed=MeshoptEncoder.encodeGltfBuffer(bytes,count,8,'ATTRIBUTES');
    const view=json.bufferViews.push({buffer:1,byteOffset:json.buffers[1].byteLength,byteLength:bytes.length,target:34962,byteStride:8,
      extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:binary.length,byteLength:compressed.length,mode:'ATTRIBUTES',byteStride:8,count}}})-1;
    attrs[name]=json.accessors.push({bufferView:view,type:'VEC4',componentType:5123,count,normalized:true,byteOffset:0})-1;
    binary=pad(Buffer.concat([binary,compressed]));
    json.buffers[1].byteLength+=bytes.length;
  }
  try{
    writeFileSync(join(tmp,'position'),Buffer.from(pos.buffer,0,count*36));
    const elevated=meta.tilt||0;
    for(const angle of [0,180,...(side?[70,-70]:[])]){
      const data=coverage(faces,pos,count,angle,elevated);
      writeFileSync(join(tmp,'d'+angle),Buffer.from(data.buffer));
    }
    const images=[code,...(side?[side]:[])];
    // One physical drape for both fleece bodies. The quarter zip provides
    // an uninterrupted fabric surface below the chest.
    if(code==='HDY101') images.push('QZP101','QZPprofile');
    for(const id of images){
      const {data,info}=await sharp(join(textures,id+'.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
      writeFileSync(join(tmp,id),Buffer.concat([u32(info.width),u32(info.height),data]));
    }
    execFileSync(process.env.PYTHON||'python3',[join(root,'studio_capture.py'),tmp,slug],{stdio:'inherit'});
    const front=readFileSync(join(tmp,'front'));
    const profile=side?readFileSync(join(tmp,'side')):null;
    if(code!=='BNI101')binary=form(cloth,json,attrs,binary,front,profile);
    add('_PHOTO',front);
    if(side)add('_PROFILE',profile);
    json.buffers[0].byteLength=binary.length;
    const j=pad(Buffer.from(JSON.stringify(json)),32);
    const result=Buffer.concat([input.subarray(0,8),u32(28+j.length+binary.length),u32(j.length),Buffer.from('JSON'),j,u32(binary.length),Buffer.from('BIN\0'),binary]);
    writeFileSync(join(out,rel),result);
    console.log(code,count,result.length);
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
