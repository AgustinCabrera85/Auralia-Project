const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const {NullEngine,Scene,TransformNode,Ray,Vector3}=require('@babylonjs/core');
const {WorldStudioSource}=require('../.test-build/world/geography/WorldStudioSource.js');
const {PlayableWorld}=require('../.test-build/world/geography/PlayableWorld.js');
const {TerrainStream}=require('../.test-build/world/TerrainStream.js');
const {terrainTileTopology,featureTerrainTopology,terrainInteriorSubdivisions,contourTerrainTopology}=require('../.test-build/world/terrainTileTopology.js');
const {nearTerrainHeightAt,nearTerrainSurfaceAt,TERRAIN_LOD_CONFIG}=require('../.test-build/world/terrainLod.js');
const {BRISALIA_PATHS,BRISALIA_SCALE}=require('../.test-build/world/brisaliaLayout.js');

function surveyBrisaliaPaths(world){
 const S=BRISALIA_SCALE,grades=[],crossfalls=[];
 const ground=(x,z)=>world.surface.heightAt(world.town.x+x,world.town.z+z);
 for(const road of BRISALIA_PATHS){
  const half=Math.min(road.width*.42,1.25*S);
  for(let i=1;i<road.points.length;i++){
   const [ax,az]=road.points[i-1],[bx,bz]=road.points[i];
   const length=Math.hypot(bx-ax,bz-az);
   if(!length)continue;
   const ux=(bx-ax)/length,uz=(bz-az)/length;
   for(let t=0;t<length;t+=.7*S){
    const x=ax+t*ux,z=az+t*uz;
    grades.push(Math.abs(ground(x+.5*S*ux,z+.5*S*uz)-ground(x-.5*S*ux,z-.5*S*uz))/S);
    crossfalls.push(Math.abs(ground(x-half*uz,z+half*ux)-ground(x+half*uz,z-half*ux))/(2*half));
   }
  }
 }
 grades.sort((a,b)=>a-b);crossfalls.sort((a,b)=>a-b);
 const crossfall95=crossfalls[Math.floor(.95*crossfalls.length)];
 assert.ok(grades.length>2000&&grades.at(-1)<.28,'market routes and door approaches have a walkable grade');
 assert.ok(crossfall95<.08&&crossfalls.at(-1)<.22,'the tread is benched across the hillside, including junctions');
 return {paths:BRISALIA_PATHS.length,samples:grades.length,maxGrade:grades.at(-1),crossfall95,maxCrossfall:crossfalls.at(-1)};
}
(async()=>{
 const [m,s,h]=await Promise.all(['manifest','splines','hidrologia_v3_6'].map(async n=>JSON.parse(await fs.readFile(`public/auralia-preview/data/${n}.json`))));
 const source=new WorldStudioSource(m,s,h,async u=>{const b=await fs.readFile('public'+u);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
 const world=await PlayableWorld.create(source,s,h);
 await world.prepareAround(world.town.x,world.town.z);
 const report={spacing:world.meshSpacing,brisalia:surveyBrisaliaPaths(world),errors:{},topology:[],rockBed:null};
 await world.prepareAround(-2399,-1630);
 const height=(x,z)=>world.heightAt(x,z);
 // Adjacent triangles must split their diagonal at exactly the same vertices.
 const base={size:6,offsets:[[0,0],[6,0],[0,6],[6,6]],indices:[0,1,2,1,3,2]};
 const cuts=contourTerrainTopology(base,(x,z)=>x*.82+z*.24+.16);
 let result;do{result=cuts.next();}while(!result.done);
 const {indices,offsets}=result.value;
 const links=new Map();
 let area=0;
 for(let i=0;i<indices.length;i+=3){
   const face=indices.slice(i,i+3),[a,b,c]=face.map(v=>offsets[v]);
   const twiceArea=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
   assert.ok(twiceArea>0);area+=twiceArea/2;
   for(let j=0;j<3;j++){
     const a=face[j],b=face[(j+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':');
     links.set(key,(links.get(key)||0)+1);
   }
 }
 assert.ok(offsets.length>base.offsets.length&&Math.abs(area-36)<1e-8);
 for(const [key,n] of links){
   const [a,b]=key.split(':').map(i=>offsets[i]);
   const border=[0,1].some(k=>a[k]===b[k]&&(a[k]===0||a[k]===6));
   assert.equal(n,border?1:2,'shared contour edges seal the cliff surface');
 }
 for(const step of [6,3]){
  const errors=[];
  for(let z=-1750.17;z<-1550;z+=1.71)for(let x=-2520.31;x<-2300;x+=1.73){
   const f=world.waterFieldAt(x,z);if(!f||Math.abs(height(x,z)-f.level)>3)continue;
   errors.push(Math.abs(nearTerrainHeightAt(x,z,height,step)-height(x,z)));
  }
  assert.ok(errors.length>100);errors.sort((a,b)=>a-b);
  report.errors[step]={samples:errors.length,mean:errors.reduce((a,b)=>a+b,0)/errors.length,p95:errors[Math.floor(errors.length*.95)],max:errors.at(-1)};
 }
 assert.ok(report.errors[3].p95<report.errors[6].p95*.6,'finer shore triangles reduce actual height error');
 for(const lod of ['near','mid','far'])for(const refined of [false,true]){
  const t=refined?featureTerrainTopology(lod,(x,z)=>Math.abs(x-z)<12,3):terrainTileTopology(lod,3);
  const edges=new Map();
  for(let i=0;i<t.indices.length;i+=3){
   const tri=t.indices.slice(i,i+3),[a,b,c]=tri.map(j=>t.offsets[j]);
   assert.ok((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0,'consistent non-degenerate winding');
   for(let j=0;j<3;j++){const a=tri[j],b=tri[(j+1)%3],k=[Math.min(a,b),Math.max(a,b)].join(':');edges.set(k,(edges.get(k)||0)+1);}
  }
  let border=0;
  for(const [k,n] of edges){assert.ok(n===1||n===2);if(n===2)continue;
   const [a,b]=k.split(':').map(i=>t.offsets[+i]);
   assert.ok(a[0]===b[0]&&(a[0]===0||a[0]===t.size)||a[1]===b[1]&&(a[1]===0||a[1]===t.size),'no open internal seams');
   assert.equal(Math.hypot(a[0]-b[0],a[1]-b[1]),3);border++;
  }
  assert.equal(border,t.size/3*4);
  if(lod!=='near')assert.ok(t.offsets.length<(t.size/3+1)**2*.6,'coarse interiors stay bounded');
  report.topology.push({lod,refined,vertices:t.offsets.length,triangles:t.indices.length/3});
 }
 const x=-2760,z=-1517,y=height(x,z),f=world.waterFieldAt(x,z),w=world.weightsAt(x,z,y,0);
 assert.ok(f&&f.level>y,'reported riverbed is submerged');assert.ok(w[2]>.8&&w[0]<.01,'rock replaces underwater grass');
 assert.ok(Math.abs(w.reduce((a,b)=>a+b,0)-1)<1e-6);report.rockBed={x,z,height:y,water:f.level,weights:w};
 await world.prepareAround(-2450,-807);
 const midStep=TERRAIN_LOD_CONFIG.midSize/TERRAIN_LOD_CONFIG.midSubdivisions;
 const farStep=TERRAIN_LOD_CONFIG.farSize/terrainInteriorSubdivisions('far',world.meshSpacing);
 assert.equal(farStep,midStep,'far and middle mountain interiors sample the same grid');
 for(let z=-1500;z<=-1300;z+=13)for(let x=-3300;x<=-3050;x+=13){
  const mid=nearTerrainHeightAt(x,z,height,midStep);
  const far=nearTerrainHeightAt(x,z,height,farStep);
  assert.ok(Math.abs(far-mid)<1e-7,'camera-prioritized far/mid swaps preserve mountain shape');
 }
 const mountain={x:-3228,z:-1380};
 const detailed=nearTerrainHeightAt(mountain.x,mountain.z,height,world.meshSpacing);
 const distant=nearTerrainHeightAt(mountain.x,mountain.z,height,farStep);
 assert.ok(Math.abs(distant-detailed)<12,'distant ridge no longer loses tens of metres');
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('mountain-lod',scene);
 const terrain=new TerrainStream(scene,root,{},world),rendered=[];
 for(const lod of ['near','mid','far']){
  const size=TERRAIN_LOD_CONFIG[`${lod}Size`];
  const mesh=terrain.createTile(lod,{cx:Math.floor(mountain.x/size),cz:Math.floor(mountain.z/size)});
  mesh.isPickable=true;mesh.computeWorldMatrix(true);
  const ray=new Ray(new Vector3(mountain.x,detailed+500,mountain.z),new Vector3(0,-1,0),900);
  const hit=scene.pickWithRay(ray,candidate=>candidate===mesh);
  assert.ok(hit?.hit,`${lod} mountain tile is renderable`);
  rendered.push({lod,height:hit.pickedPoint.y});mesh.dispose();
 }
 assert.ok(Math.abs(rendered[1].height-rendered[2].height)<.001,'rendered far and middle ridges keep one silhouette');
 assert.ok(Math.abs(rendered[0].height-rendered[2].height)<12,'distant rendered ridge follows the canonical mountain');
 terrain.dispose();scene.dispose();engine.dispose();
 // Count actual walk-mesh slopes across the crater, including sections that
 // fall between DEM samples. Both broad shelves and steep faces must survive.
 const {CRISOL_LAKE:crater}=require('../.test-build/world/CrisolCaldera.js');
 await world.prepareAround(crater.x,crater.z);
 const raw=(x,z)=>source.heightAt(x,z);
 const profiles=[raw,height].map(sample=>{
  let shelves=0,cliffs=0;
  for(let i=0;i<16;i++){
   const dx=Math.cos(i*Math.PI/8),dz=Math.sin(i*Math.PI/8);
   for(let r=122;r<255;r+=3){
    const x=crater.x+r*dx,z=crater.z+r*dz;
    if(raw(x,z)<crater.level+35)continue;
    const a=nearTerrainHeightAt(x,z,sample,3),b=nearTerrainHeightAt(x+dx*3,z+dz*3,sample,3);
    const grade=Math.abs(b-a)/3;
    if(grade<.30)shelves++;
    if(grade>2.75)cliffs++;
   }
  }
  return {shelves,cliffs};
 });
 assert.ok(profiles[1].shelves>profiles[0].shelves*2,'wide basalt ledges on the walk mesh');
 assert.ok(profiles[1].cliffs>profiles[0].cliffs*1.5,'distinct steep crater walls');
 for(let i=0;i<32;i++){
  const dx=Math.cos(i*Math.PI/16),dz=Math.sin(i*Math.PI/16);
  let lo=65,hi=200;
  for(let j=0;j<16;j++){const r=(lo+hi)/2;if(raw(crater.x+dx*r,crater.z+dz*r)<crater.level)lo=r;else hi=r;}
  const x=crater.x+dx*hi,z=crater.z+dz*hi;
  assert.equal(height(x,z),raw(x,z),'the original lava shoreline stays on its contour');
 }
 const {entrance}=require('../.test-build/world/volcanicCaveData.js').VOLCANIC_CAVE;
 const apronZ=entrance.z+36;
 assert.equal(height(entrance.x,apronZ),raw(entrance.x,apronZ),'trail joins the cave landing at the authored grade');
 assert.equal(height(crater.refuge.x,crater.refuge.z),raw(crater.refuge.x,crater.refuge.z),'dry lava recovery landing');
 const {crisolFootpath}=require('../.test-build/world/geography/CrisolFootpath.js');
 const walkCache=new Map();
 const walkHeight=(x,z)=>{
   const key=x+':'+z;
   if(!walkCache.has(key))walkCache.set(key,height(x,z));
   return walkCache.get(key);
 };
 let maxGrade=0,length=0;
 for(let i=1;i<crisolFootpath.length;i++){
   const a=crisolFootpath[i-1],b=crisolFootpath[i],dx=b.x-a.x,dz=b.z-a.z,run=Math.hypot(dx,dz);
   length+=run;
   for(let d=0;d<run;d+=2)for(const offset of [-2.2,0,2.2]){
     const x=a.x+(dx*d-dz*offset)/run,z=a.z+(dz*d+dx*offset)/run;
     const ground=nearTerrainSurfaceAt(x,z,walkHeight,world.meshSpacing);
     maxGrade=Math.max(maxGrade,Math.hypot(ground.slopeX,ground.slopeZ));
   }
 }
 assert.ok(length>3000&&crisolFootpath.at(-1).y-crisolFootpath[0].y>1000,'the path connects the lower flank to the rim');
 assert.ok(maxGrade<.84,'the full trail and its bends are within walking grade');
 // The saddle between two close traverses is steep. Across its bisector
 // it must have a continuous bank, even where the nearest trail changes.
 for(let i=0;i<50;i++){
   const z=-4054+i*.02;
   assert.ok(Math.abs(height(-263.5,z)-height(-263.5,z+.02))<.35,'no height discontinuity between trail shoulders');
 }
 await fs.mkdir('artifacts/geographic-source/water-review',{recursive:true});await fs.writeFile('artifacts/geographic-source/water-review/geometry.json',JSON.stringify(report,null,2));
 world.dispose();console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1});
