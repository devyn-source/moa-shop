// Light the final, compressed mesh, including trim that casts onto cloth.
// c++ -O3 -std=c++17 -pthread scripts/studio-transfer.cpp -o /tmp/moa-visibility
// node scripts/studio-transfer.mjs /tmp/moa-visibility /path/to/inputs 1536 style [...]
// Inputs may be unlit solids or historical assets with their own _BEND / _RIB.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3, Matrix3 } from 'three';
import sharp from 'sharp';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [program,input,n,...styles]=process.argv.slice(2);
if(!styles.length||!Number.isInteger(+n))throw Error("Need executable, input directory, ray count and styles");
const preview=new Set(['quarter-zip','hooded-petrol-jacket']);
const ground = new Map([
  ['rib-knit-beanie',[512,416]],
  ['standard-tote',[608,384]],
]);
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
await MeshoptEncoder.ready;
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const pad = (bytes,fill=0) => Buffer.concat([bytes,Buffer.alloc((4-bytes.length%4)%4,fill)]);

for(const style of styles){
  const start=Date.now();
  const original=readFileSync(join(input,style+'.glb'));
  const end=20+original.readUInt32LE(12);
  const json=JSON.parse(original.toString('utf8',20,end));
  const parts=json.meshes.flatMap(m=>m.primitives);
  const attributesFor=name=>parts.find(p=>json.materials[p.material].name===name)?.attributes;
  const attrs=attributesFor('fabric'), fittings=attributesFor('metal');
  if('_KEY0' in attrs || json.buffers.length!==2) throw Error('Expected a meshopt garment without lamp data');
  if(style==='rib-knit-beanie'&&!attrs._RIB)throw Error('Need the fitted beanie with a continuous rib coordinate');
  const {scene}=await loader.parseAsync(new Uint8Array(original).buffer,'');
  scene.updateMatrixWorld(true);
  const all=scene.getObjectsByProperty('isMesh',true);
  const cloth=all.find(o=>o.material.name==='fabric');
  const count=cloth.geometry.attributes.position.count;
  const vertices=all.reduce((s,m)=>s+m.geometry.attributes.position.count,0);
  const indices=all.reduce((s,m)=>s+m.geometry.index.count,0);
  const xyz=new Float32Array(vertices*6), triangles=new Uint32Array(indices), v=new Vector3();
  let offset=0,at=0;
  for(const m of [cloth,...all.filter(o=>o!==cloth)]){
    const {position,normal}=m.geometry.attributes;
    const nm=new Matrix3().getNormalMatrix(m.matrixWorld);
    for(let i=0;i<position.count;i++){
      v.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld).toArray(xyz,(i+offset)*6);
      v.fromBufferAttribute(normal,i).applyMatrix3(nm).normalize().toArray(xyz,(i+offset)*6+3);
    }
    for(const ix of m.geometry.index.array)triangles[at++]=offset+ix;
    offset+=position.count;
  }
  const temp=mkdtempSync(join(tmpdir(),'moa-studio-'));
  let packed;
  try {
    const mesh=join(temp,'mesh'),faces=join(temp,'faces'),bake=join(temp,'bake');
    writeFileSync(mesh,Buffer.from(xyz.buffer));
    writeFileSync(faces,Buffer.from(triangles.buffer));
    const floor=join(temp,'ground');
    const resolution=ground.get(style);
    const args=[mesh,faces,bake,String(vertices),n];
    if(resolution)args.push(floor,...resolution.map(String),"0");
    execFileSync(program,args,{stdio:'inherit'});
    if(resolution){
      const [width,height]=resolution, data=readFileSync(floor);
      await sharp(data,{raw:{width,height,channels:4}}).webp({lossless:true,effort:6})
        .toFile(join('public/studio3d','contact-'+style+'.webp'));
    }
    packed=readFileSync(bake);
    if(packed.length!==vertices*16)throw Error('Incomplete lamp data');
  } finally {rmSync(temp,{recursive:true,force:true})}
  let binary=pad(original.subarray(end+8,end+8+json.buffers[0].byteLength));
  function attribute(target,key,first,count,k){
    if(key in target)return;
    const bytes=new Uint8Array(count*4);
    for(let i=0;i<count;i++)for(let c=0;c<4;c++)bytes[i*4+c]=packed[(first+i)*16+k+c];
    const compressed=MeshoptEncoder.encodeGltfBuffer(bytes,count,4,'ATTRIBUTES');
    const view=json.bufferViews.push({buffer:1,byteOffset:json.buffers[1].byteLength,byteLength:bytes.length,target:34962,byteStride:4,
      extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:binary.length,byteLength:compressed.length,mode:'ATTRIBUTES',byteStride:4,count}}})-1;
    target[key]=json.accessors.push({bufferView:view,type:'VEC4',componentType:5121,count,normalized:true,byteOffset:0})-1;
    binary=pad(Buffer.concat([binary,compressed]));
    json.buffers[1].byteLength+=bytes.length;
  }
  attribute(attrs,'_BEND',0,count,0);
  attribute(attrs,'_KEY0',0,count,4);
  attribute(attrs,'_KEY1',0,count,8);
  attribute(attrs,'_SCATTER',0,count,12);
  // Light reaching the metal between the teeth and under the pull.
  // The reflected studio moves in the shader, so only ambient
  // occlusion and its direction are needed on these small surfaces.
  if(fittings){
    if(vertices-count!==json.accessors[fittings.POSITION].count)throw Error('Unexpected hardware layout');
    attribute(fittings,'_BEND',count,vertices-count,0);
  }
  json.buffers[0].byteLength=binary.length;
  const meta=pad(Buffer.from(JSON.stringify(json)),32);
  const result=Buffer.concat([original.subarray(0,8),u32(28+meta.length+binary.length),u32(meta.length),Buffer.from('JSON'),meta,u32(binary.length),Buffer.from('BIN\0'),binary]);
  const out=preview.has(style)?'development':'models';
  writeFileSync(join('public/studio3d',out,style+'.glb'),result);
  console.log(style,count,result.length,((Date.now()-start)/1000).toFixed(2)+' s');
}
