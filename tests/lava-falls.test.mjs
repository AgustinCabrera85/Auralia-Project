import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {NullEngine,Scene,Mesh,PBRMaterial,VertexData} from '@babylonjs/core';

const dir=resolve('.test-build/lava-falls');mkdirSync(dir,{recursive:true});
writeFileSync(resolve(dir,'LavaFallGeometry.mjs'),ts.transpileModule(readFileSync('src/world/LavaFallGeometry.ts','utf8'),
 {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
const {shapeLavaFalls}=await import(pathToFileURL(resolve(dir,'LavaFallGeometry.mjs')));
const glb=readFileSync('public/assets/reino-igneo/Reino_Igneo.glb'),length=glb.readUInt32LE(12);
const gltf=JSON.parse(glb.subarray(20,20+length)),binary=28+length;
const read=id=>{
 const a=gltf.accessors[id],view=gltf.bufferViews[a.bufferView],size={SCALAR:1,VEC2:2,VEC3:3}[a.type];
 const bytes=a.componentType===5123?2:4,base=binary+(view.byteOffset??0)+(a.byteOffset??0);
 return Array.from({length:a.count*size},(_,i)=>{
  const at=base+Math.floor(i/size)*(view.byteStride??size*bytes)+(i%size)*bytes;
  return a.componentType===5126?glb.readFloatLE(at):bytes===2?glb.readUInt16LE(at):glb.readUInt32LE(at);
 });
};
const engine=new NullEngine(),scene=new Scene(engine),meshes=[],originals=new Map(),outward=new Map();
for(const source of gltf.meshes)for(const p of source.primitives){
 const name=gltf.materials[p.material].name;if(!name.includes('Lava rocosa'))continue;
 const mesh=new Mesh(source.name,scene),data=new VertexData();
 data.positions=read(p.attributes.POSITION);data.normals=read(p.attributes.NORMAL);data.uvs=read(p.attributes.TEXCOORD_0);data.indices=read(p.indices);
 data.applyToMesh(mesh);mesh.material=new PBRMaterial(name,scene);meshes.push(mesh);
 mesh.metadata={gltf:{extras:{auralia_collision:false,auralia_kind:'lava'}}};
 originals.set(mesh,Array.from(data.positions));
 outward.set(mesh,Array.from(data.normals).slice(0,3));
}
const count=shapeLavaFalls(meshes),report=[];
assert.equal(count,6,'all six imported fall segments receive volume');
for(const mesh of meshes){
 const p=mesh.getVerticesData('position'),n=mesh.getVerticesData('normal'),indices=mesh.getIndices();
 if(mesh.material.name.includes('Pool')){assert.deepEqual(Array.from(p),originals.get(mesh),'horizontal pools stay unchanged');continue;}
 assert(p.every(Number.isFinite)&&n.every(Number.isFinite),'valid geometry and normals');
 assert(outward.get(mesh).reduce((dot,v,i)=>dot+v*n[i],0)>0,'glTF import winding keeps the front normals facing outwards');
 assert(mesh.getTotalVertices()<65000,'bounded geometry per fall');
 assert(indices.every(i=>i>=0&&i<p.length/3),'all faces reference valid vertices');
 const edges=new Map();
 for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
  const a=indices[i+j],b=indices[i+(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);edges.set(key,(edges.get(key)??0)+1);
 }
 const edgeCounts=[...edges.values()];
 assert(edgeCounts.every(n=>n===2),mesh.name+' is closed: '+JSON.stringify(edgeCounts.reduce((h,n)=>(h[n]=(h[n]??0)+1,h),{})));
 for(let i=0;i<n.length;i+=3)assert(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<.001,'unit surface normals');
 assert.equal(mesh.metadata.gltf.extras.auralia_collision,false,'lava stays out of the walkable floor');
 report.push({name:mesh.name,vertices:p.length/3,...mesh.metadata.lavaFallVolume});
}
assert.equal(shapeLavaFalls(meshes),0,'repeated loading cannot duplicate the shells');
console.log(JSON.stringify({falls:count,triangles:report.reduce((sum,r)=>sum+r.triangles,0),meshes:report},null,2));
scene.dispose();engine.dispose();
console.log('Real imported lava falls: closed volumes, bounded geometry, stable reloads and unchanged pools passed.');
