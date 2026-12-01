import {BoundingInfo,Mesh,Vector3,VertexData} from '@babylonjs/core';

type Vertex={p:Vector3;n:Vector3;t:Vector3;u:number;v:number};
const smooth=(x:number)=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};

/** Round the imported curtains into closed, finely sampled streams. This runs
 * once before streaming/collider registration; only the lava meshes are changed. */
export function shapeLavaFalls(meshes:readonly Mesh[]):number{
 let count=0;
 for(const mesh of meshes){
  const name=mesh.material?.name??'';
  if(!name.includes('Lava rocosa')||name.includes('Pool')||mesh.metadata?.lavaFallVolume)continue;
  const positions=mesh.getVerticesData('position'),normals=mesh.getVerticesData('normal'),uv=mesh.getVerticesData('uv');
  const source=mesh.getIndices();
  if(!positions||!normals||!uv||!source)continue;
  const vertices:Vertex[]=[],weld=new Map<string,number>(),remap:number[]=[];
  for(let i=0;i<positions.length/3;i++){
   const p=Vector3.FromArray(positions,i*3),u=uv[i*2],v=uv[i*2+1];
   const key=[p.x,p.y,p.z,u,v].map(n=>Math.round(n*10000)).join(':');
   let index=weld.get(key);
   if(index===undefined){index=vertices.length;weld.set(key,index);vertices.push({p,n:Vector3.Zero(),t:Vector3.Zero(),u,v});}
   vertices[index].n.addInPlace(Vector3.FromArray(normals,i*3));remap.push(index);
  }
  let indices=Array.from(source,id=>remap[id]);
  // The vertical UV is clamped on several authored falls. Derive the across-
  // stream direction from the 3D triangle instead of relying on that coordinate.
  for(let i=0;i<indices.length;i+=3){
   const [a,b,c]=indices.slice(i,i+3).map(id=>vertices[id]);
   const e=b.p.subtract(a.p),f=c.p.subtract(a.p),ee=e.lengthSquared(),ff=f.lengthSquared(),ef=Vector3.Dot(e,f);
   const det=ee*ff-ef*ef;if(det<1e-12)continue;
   const tangent=e.scale(((b.u-a.u)*ff-(c.u-a.u)*ef)/det)
    .addInPlace(f.scale(((c.u-a.u)*ee-(b.u-a.u)*ef)/det));
   tangent.y=0;if(tangent.lengthSquared()>1e-10)tangent.normalize();
   for(const v of [a,b,c])v.t.addInPlace(tangent);
  }
  for(const v of vertices){v.n.normalize();v.t.normalize();}
  // Split the same shared edges on both incident faces, including the very long
  // two-triangle falls. No cracks or separate overlapping ribbons are added.
  for(let pass=0;pass<10;pass++){
   const mids=new Map<string,number>(),next:number[]=[];let changed=false;
   const midpoint=(a:number,b:number)=>{
    if(Vector3.DistanceSquared(vertices[a].p,vertices[b].p)<=.65*.65)return -1;
    const key=Math.min(a,b)+':'+Math.max(a,b),found=mids.get(key);if(found!==undefined)return found;
    const x=vertices[a],y=vertices[b],id=vertices.length;
    vertices.push({p:Vector3.Lerp(x.p,y.p,.5),n:Vector3.Lerp(x.n,y.n,.5).normalize(),
     t:Vector3.Lerp(x.t,y.t,.5).normalize(),u:(x.u+y.u)/2,v:(x.v+y.v)/2});mids.set(key,id);return id;
   };
   for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3),ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
    const mask=Number(ab>=0)+2*Number(bc>=0)+4*Number(ca>=0);changed ||= mask!==0;
    const faces=[[[a,b,c]],[[a,ab,c],[ab,b,c]],[[a,b,bc],[a,bc,c]],
     [[b,bc,ab],[a,ab,c],[ab,bc,c]],[[a,b,ca],[ca,b,c]],
     [[a,ab,ca],[ab,b,c],[ca,ab,c]],[[c,ca,bc],[a,b,ca],[ca,b,bc]],
     [[a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]]][mask];
    for(const face of faces)next.push(...face);
   }
   indices=next;if(!changed)break;
  }
  // Some clipped GLB patches meet only at a vertex. Give each independent fan
  // its own corner so closing the back cannot create a pinched four-sided seam.
  const incident=vertices.map(()=>[] as number[]);
  for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++)incident[indices[i+j]].push(i);
  for(let id=0;id<incident.length;id++){
   const faces=incident[id];if(faces.length<2)continue;
   const parent=new Map(faces.map(i=>[i,i])),neighbours=new Map<number,number>();
   const root=(i:number):number=>{let p=parent.get(i)!;while(p!==parent.get(p))p=parent.get(p)!;return p;};
   for(const face of faces)for(let k=0;k<3;k++){
    const other=indices[face+k];if(other===id)continue;
    const first=neighbours.get(other);if(first===undefined)neighbours.set(other,face);else parent.set(root(face),root(first));
   }
   const groups=new Map<number,number[]>();
   for(const face of faces){const key=root(face),group=groups.get(key)??[];group.push(face);groups.set(key,group);}
   for(const group of [...groups.values()].slice(1)){
    const v=vertices[id],copy=vertices.length;vertices.push({...v,p:v.p.clone(),n:v.n.clone(),t:v.t.clone()});
    for(const face of group)for(let k=0;k<3;k++)if(indices[face+k]===id)indices[face+k]=copy;
   }
  }
  const width=name.includes('estrechas')?4:12;
  for(const v of vertices){
   const u=Math.max(0,Math.min(1,v.u)),y=v.p.y,crown=Math.sin(Math.PI*u)**2;
   const centre=.035*Math.sin(y*.39)+.018*Math.sin(y*1.17);
   const span=.82+.06*Math.sin(y*.63)+.035*Math.sin(y*1.43);
   const across=width*(centre+(u-.5)*(span-1));
   const bulge=.10+.34*crown+.055*Math.sin(y*1.7+u*11)*smooth(crown*3);
   v.p.addInPlace(v.t.scale(across)).addInPlace(v.n.scale(bulge));
  }
  const edges=new Map<string,{a:number;b:number;count:number}>();
  for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
   const a=indices[i+k],b=indices[i+(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b),edge=edges.get(key);
   if(edge)edge.count++;else edges.set(key,{a,b,count:1});
  }
  const boundary=[...edges.values()].filter(e=>e.count===1),front=vertices.length;
  if(boundary.length){
   for(let i=0;i<front;i++){
    const v=vertices[i];vertices.push({...v,p:v.p.subtract(v.n.scale(.18+.10*Math.sin(v.u*Math.PI)**2))});
   }
   const faceCount=indices.length;
   for(let i=0;i<faceCount;i+=3)indices.push(indices[i]+front,indices[i+2]+front,indices[i+1]+front);
   for(const {a,b} of boundary)indices.push(a,b+front,b,a,a+front,b+front);
  }
  const data=new VertexData();data.positions=vertices.flatMap(v=>v.p.asArray());
  data.uvs=vertices.flatMap(v=>[v.u,v.v]);data.indices=indices;
  // glTF keeps right-handed winding under the reflected Babylon import root.
  const shaded:number[]=[];VertexData.ComputeNormals(data.positions,indices,shaded,{useRightHandedSystem:true});data.normals=shaded;
  mesh.makeGeometryUnique();data.applyToMesh(mesh);mesh.refreshBoundingInfo();
  const bounds=mesh.getBoundingInfo().boundingBox,margin=new Vector3(.7,.7,.7);
  mesh.setBoundingInfo(new BoundingInfo(bounds.minimum.subtract(margin),bounds.maximum.add(margin)));
  mesh.metadata={...mesh.metadata,lavaFallVolume:{sourceTriangles:source.length/3,triangles:indices.length/3,closed:true}};
  count++;
 }
 return count;
}
