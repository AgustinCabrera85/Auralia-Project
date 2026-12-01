const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {PlayableWorld}=require('../.test-build/world/geography/PlayableWorld.js');
const {WorldStudioSource}=require('../.test-build/world/geography/WorldStudioSource.js');
const {BRISALIA_BUILDINGS,BRISALIA_PATHS,BRISALIA_SCALE:S,brisaliaRoadEdge}=require('../.test-build/world/brisaliaLayout.js');
const {PALACE_PAVED_APPROACHES,PALACE_RIVER_CROSSING}=require('../.test-build/world/palace/PalaceSite.js');
const {createBridgeRoutes,bridgeSurfaceAt}=require('../.test-build/world/mountainRoutes.js');
const {brisaliaCherryTrees}=require('../.test-build/world/BrisaliaCherryTrees.js');
const {CharacterTraversalController}=require('../.test-build/game/CharacterTraversalController.js');
const {geographicTraversal}=require('../.test-build/world/geography/GeographicTraversal.js');

(async()=>{
 const [m,s,h]=await Promise.all(['manifest','splines','hidrologia_v3_6'].map(async n=>JSON.parse(await fs.readFile(`public/auralia-preview/data/${n}.json`))));
 const source=new WorldStudioSource(m,s,h,async url=>{
  const b=await fs.readFile('public'+url);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
 });
 const world=await PlayableWorld.create(source,s,h),o=world.town;
 await world.prepare([o.x-500,o.z-600,0,o.z+300]);
 const height=(x,z)=>world.surface.heightAt(x,z);
 const audit=(roads)=>{
  let maxSlope=0,worst=null,samples=0;
  for(const [r,road] of roads.entries())for(let i=1;i<road.points.length;i++){
   const a=road.points[i-1],b=road.points[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
   for(let d=0;d<=length;d+=1.5)for(const side of [-.35,0,.35]){
    const x=a.x+dx*d/length-side*road.width*dz/length,z=a.z+dz*d/length+side*road.width*dx/length;
    const p=world.surface.surfaceAt(x,z),slope=Math.hypot(p.slopeX,p.slopeZ);samples++;
    if(slope>maxSlope){maxSlope=slope;worst={r,x,z,side};}
   }
  }
  return {maxSlope,worst,samples};
 };
 const town=audit(BRISALIA_PATHS.slice(0,-1).map(r=>({width:r.width,points:r.points.map(([x,z])=>({x:o.x+x,z:o.z+z}))})));
 const palace=audit(PALACE_PAVED_APPROACHES);
 const bridge=createBridgeRoutes(height,[PALACE_RIVER_CROSSING])[0];
 let bridgeSlope=0,bridgeCrossSlope=0;
 for(let i=1;i<bridge.points.length;i++){
  const a=bridge.points[i-1],b=bridge.points[i],length=Math.hypot(b.x-a.x,b.z-a.z);
  for(const side of [0,1,2]){
   const y=p=>p.y+(side===0?p.edgeRise?.[0]??0:side===2?p.edgeRise?.[1]??0:0);
   bridgeSlope=Math.max(bridgeSlope,Math.abs(y(b)-y(a))/length);
  }
  bridgeCrossSlope=Math.max(bridgeCrossSlope,...(b.edgeRise??[0,0]).map(y=>Math.abs(y)/(bridge.width/2)));
 }
 const trees=brisaliaCherryTrees(world),avenues=trees.filter(p=>p.id.includes('avenue:'));
 const pairs=new Map();
 for(const tree of avenues){const key=tree.id.slice(0,tree.id.lastIndexOf(':'));pairs.set(key,(pairs.get(key)??0)+1);}
 const paired=[...pairs.values()].filter(n=>n===2).length;
 const upper=BRISALIA_BUILDINGS.filter(b=>b.z<-95*S).map(b=>height(o.x+b.x,o.z+b.z));
 const rise=(Math.max(...upper)-height(o.x+S,o.z+10*S))/S;
 console.log(JSON.stringify({town,palace,bridgeSlope,bridgeCrossSlope,trees:trees.length,avenues:avenues.length,paired,upperTownRiseMetres:rise},null,2));
 assert(town.maxSlope<.42,'the full width of every town road is walkable with a comfortable grade');
 assert(palace.maxSlope<.26,'both paved palace approaches have a gentle longitudinal and transverse grade');
 assert(bridgeSlope<.26&&bridgeCrossSlope<.08,'bridge aprons meet a level cross section on both banks');
 const dx=bridge.points[1].x-bridge.points[0].x,dz=bridge.points[1].z-bridge.points[0].z,len=Math.hypot(dx,dz);
 for(const [p,end] of [[bridge.points[0],-1],[bridge.points.at(-1),1]])for(const side of [-.85,0,.85]){
  const x=p.x-dz/len*side*bridge.width/2,z=p.z+dx/len*side*bridge.width/2;
  const deck=bridgeSurfaceAt([bridge],x-end*.001*dx/len,z-end*.001*dz/len);
  assert(deck&&Math.abs(deck.height-height(x,z))<.065,'no lip across the bridge toe, including its outer wheel tracks');
  assert(Math.abs(height(x+end*.3*dx/len,z+end*.3*dz/len)-height(x,z))<.08,'the road stays level immediately outside each toe');
 }
 for(const b of BRISALIA_BUILDINGS){
  const centre=height(o.x+b.x,o.z+b.z),c=Math.cos(b.yaw*Math.PI/180),s=Math.sin(b.yaw*Math.PI/180);
  for(const u of [-b.width/2,b.width/2])for(const v of [-b.depth/2,b.depth/2])
   assert(Math.abs(height(o.x+b.x+u*c+v*s,o.z+b.z-u*s+v*c)-centre)<.05,b.id+' foundation remains flat');
 }
 assert(rise>25,'the upper town reads as a distinct elevated district');
 assert(avenues.length>=100&&paired>=20,'flowering corridors occupy both sides of the road network');
 for(const tree of avenues)assert(brisaliaRoadEdge(tree.x-o.x,tree.z-o.z)>=3,'avenue trunks stay outside the road');
 assert.deepEqual(brisaliaCherryTrees(world),trees,'planting remains deterministic across reloads');
 const surface={heightAt:(x,z)=>bridgeSurfaceAt([bridge],x,z)?.height??height(x,z),surfaceAt:(x,z)=>{
  const deck=bridgeSurfaceAt([bridge],x,z);
  return deck?{height:deck.height,slopeX:Math.sqrt(1/(deck.normalY*deck.normalY)-1),slopeZ:0}:world.surface.surfaceAt(x,z);
 }};
 const physics=geographicTraversal(surface,()=>true);
 const walk=(points,label)=>{
  const walker=new CharacterTraversalController(),a=points[0];walker.teleport(a.x,surface.heightAt(a.x,a.z),a.z);
  for(const target of points.slice(1)){
   let reached=false;
   for(let frame=0;frame<2500;frame++){
    const p=walker.position,dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
    if(d<.35){reached=true;break;}
    walker.step(1/30,{moveX:dx/d,moveZ:dz/d,forwardX:dx/d,forwardZ:dz/d,horizontal:0,vertical:1,
      run:false,sprint:false,jumpPressed:false},physics);
    assert.equal(walker.mode,'grounded',label+' stays walkable without jumping or climbing');
   }
   assert(reached,label+' reaches every bend');
  }
 };
 for(const [i,road] of BRISALIA_PATHS.slice(0,-1).entries())
  walk(road.points.map(([x,z])=>({x:o.x+x,z:o.z+z})),'town road '+i);
 const crossing=[...PALACE_PAVED_APPROACHES[0].points.slice(0,-1),...bridge.points,...PALACE_PAVED_APPROACHES[1].points.slice(1)];
 walk(crossing,'town to palace');walk([...crossing].reverse(),'palace to town');
 console.log('Brisalia grading, bridge joints, foundations, cherry avenues and walking routes passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
