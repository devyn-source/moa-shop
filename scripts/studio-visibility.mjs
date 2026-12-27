// Bake directional occlusion into already fitted meshes. Keep the exact original
// meshopt streams for garment dimensions, normals, UVs and printable regions.
// node scripts/studio-visibility.mjs /path/to/unbaked-models
// For the beanie keep prep.py's .knit.npz next to the unbaked GLB.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3, Matrix3 } from 'three';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const input = process.argv[2];
// studio-cap.py and studio-outerwear.py emit the same meshopt streams
// as the regular styles. Only the destination changes for these samples.
const development = new Set(['five-panel-snapback','quarter-zip','hooded-petrol-jacket']);
if (!input) throw Error('Specify the folder containing the original unbaked GLBs');
const defaultStyles = ['heavyweight-hoodie','heavyweight-tee','vintage-cut-tee','track-jacket','dad-hat','standard-tote','rib-knit-beanie'];
const blender = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
await MeshoptEncoder.ready;
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const pad = (b,fill=0) => Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,fill)]);

for(const style of process.argv.length>3 ? process.argv.slice(3) : defaultStyles){
  const output = development.has(style) ? 'public/studio3d/development' : 'public/studio3d/models';
  const original = readFileSync(join(input,style+'.glb'));
  const end = 20+original.readUInt32LE(12);
  const json = JSON.parse(original.toString('utf8',20,end));
  const attrs = json.meshes.flatMap(m=>m.primitives).find(p=>json.materials[p.material].name==='fabric').attributes;
  if('_BEND' in attrs || json.buffers.length!==2) throw Error('Expected an unbaked meshopt asset');
  const {scene} = await loader.parseAsync(new Uint8Array(original).buffer,'');
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectsByProperty('isMesh',true).find(o=>o.material.name==='fabric');
  const {position,normal}=mesh.geometry.attributes;
  const count=position.count, xyz=new Float32Array(count*6), v=new Vector3(), nm=new Matrix3().getNormalMatrix(mesh.matrixWorld);
  for(let i=0;i<count;i++){
    v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).toArray(xyz,6*i);
    v.fromBufferAttribute(normal,i).applyMatrix3(nm).normalize().toArray(xyz,6*i+3);
  }
  const folder=mkdtempSync(join(tmpdir(),'moa-light-'));
  let packed, rib;
  try {
    writeFileSync(join(folder,'mesh'),Buffer.from(xyz.buffer));
    writeFileSync(join(folder,'faces'),Buffer.from(new Uint32Array(mesh.geometry.index.array).buffer));
    execFileSync(blender,['--background','--factory-startup','--python-exit-code','1','--python',resolve('scripts/jacket-occlusion.py'),'--',folder,join(folder,'visibility'),process.env.RAYS||'80'],{stdio:'inherit'});
    packed=readFileSync(join(folder,'visibility'));
    if (style==='rib-knit-beanie') {
      execFileSync('python3',[resolve('scripts/rib-knit.py'),join(input,style+'.knit.npz'),folder],{stdio:'inherit'});
      rib=readFileSync(join(folder,'rib'));
    }
  } finally { rmSync(folder,{recursive:true,force:true}); }
  let binary=pad(original.subarray(end+8,end+8+json.buffers[0].byteLength));
  function attribute(key, bytes, type, componentType) {
    if (bytes.length!==4*count) throw Error(key+' vertex count changed');
    const compressed=MeshoptEncoder.encodeGltfBuffer(bytes,count,4,'ATTRIBUTES');
    const view=json.bufferViews.push({buffer:1,byteOffset:json.buffers[1].byteLength,byteLength:bytes.length,target:34962,byteStride:4,
      extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:binary.length,byteLength:compressed.length,mode:'ATTRIBUTES',byteStride:4,count}}})-1;
    attrs[key]=json.accessors.push({bufferView:view,type,componentType,count,normalized:true,byteOffset:0})-1;
    binary=pad(Buffer.concat([binary,compressed]));
    json.buffers[1].byteLength+=bytes.length;
  }
  attribute('_BEND',packed,'VEC4',5121);
  if (rib) attribute('_RIB',rib,'VEC2',5123);
  json.buffers[0].byteLength=binary.length;
  const meta=pad(Buffer.from(JSON.stringify(json)),32);
  writeFileSync(join(output,style+'.glb'),Buffer.concat([original.subarray(0,8),u32(28+meta.length+binary.length),u32(meta.length),Buffer.from('JSON'),meta,u32(binary.length),Buffer.from('BIN\0'),binary]));
  console.log(style,count,binary.length);
}
