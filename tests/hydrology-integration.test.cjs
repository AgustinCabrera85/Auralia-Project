const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const {NullEngine,Scene,TransformNode,Effect}=require('@babylonjs/core');
const {WorldStudioSource}=require('../.test-build/world/geography/WorldStudioSource.js');
const {PlayableWorld,regionLocal,regionPoint,MIGRATED_WATERSHED_RIVERS,RIVER_FEATURE_OVERLAYS}=require('../.test-build/world/geography/PlayableWorld.js');
const {mountainTerraceHeight}=require('../.test-build/world/geography/MountainTerraces.js');
const {inLagoonRegion,LAGOON_CHANNELS}=require('../.test-build/world/lagoonData.js');
const {brisaliaPlatformWeight}=require('../.test-build/world/brisaliaLayout.js');
const {palaceSiteHeight,PALACE_RIVER_CROSSING,PALACE_PAVED_APPROACHES}=require('../.test-build/world/palace/PalaceSite.js');
const {createBridgeRoutes,bridgeSurfaceAt}=require('../.test-build/world/mountainRoutes.js');
const {HEADWATER_LAKE}=require('../.test-build/world/watershedHeadwaters.js');
const {CASCADE_LAGOON}=require('../.test-build/world/lagoonData.js');
const {setActiveGeography}=require('../.test-build/world/geography/ActiveGeography.js');
const {GeographyStream}=require('../.test-build/world/GeographyStream.js');
const {OceanWater}=require('../.test-build/world/water/OceanWater.js');
(async()=>{
 const [manifest,splines,hydrology]=await Promise.all(['manifest','splines','hidrologia_v3_6'].map(async n=>JSON.parse(await fs.readFile(`public/auralia-preview/data/${n}.json`))));
 const source=new WorldStudioSource(manifest,splines,hydrology,async url=>{const b=await fs.readFile('public'+url);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
 const world=await PlayableWorld.create(source,splines,hydrology);setActiveGeography(world);
 const atGround=(x,z)=>world.surface.heightAt(x,z);
 const [crossing]=createBridgeRoutes(atGround,[PALACE_RIVER_CROSSING]);
 for(const p of [crossing.points[0],crossing.points.at(-1)])assert.ok(Math.abs(p.y-atGround(p.x,p.z))<.3,'palace bridge must meet both banks');
 const middle=crossing.points[Math.floor(crossing.points.length/2)],river=world.waterAt(middle.x,middle.z);
 assert.ok(river&&bridgeSurfaceAt([crossing],middle.x,middle.z).height>river.level+2,'palace road stays walkable above the restored river');
 for(const p of crossing.points)if(p.x>PALACE_RIVER_CROSSING.a.x+3&&p.x<PALACE_RIVER_CROSSING.b.x-3)
   assert.ok(Math.abs(p.y-middle.y)<.01,'the span stays level over its supporting arches');
 const begin=crossing.points[0],end=crossing.points.at(-1),length=Math.hypot(end.x-begin.x,end.z-begin.z);
 const dx=(end.x-begin.x)/length,dz=(end.z-begin.z)/length;
 for(const [endPoint,road,wind] of [[begin,PALACE_PAVED_APPROACHES[0],-1],[end,PALACE_PAVED_APPROACHES[1],1]]){
   const a=wind<0?road.points.at(-2):road.points[0],b=wind<0?road.points.at(-1):road.points[1];
   assert.ok(Math.abs((endPoint.x-a.x)*dz-(endPoint.z-a.z)*dx)<.01);
   assert.ok(Math.abs((b.x-a.x)*dz-(b.z-a.z)*dx)<.01,'stone road enters on the axis of the deck');
   for(const lateral of [-3,0,3]){
     const x=endPoint.x-lateral*dz,z=endPoint.z+lateral*dx;
     assert.ok(Math.abs(bridgeSurfaceAt([crossing],x,z).height-atGround(x,z))<.25,'paved approaches fit the crossfall of the road');
   }
   assert.ok(!bridgeSurfaceAt([crossing],endPoint.x+dx*wind*.1,endPoint.z+dz*wind*.1));
 }
 for(let d=0;d<=length;d+=.5){
   const ground=atGround(begin.x+d*dx,begin.z+d*dz);
   assert.ok(middle.y>ground-.15,'the level deck clears the two bank crests');
 }
 for(const x of [-698,-574]){
   const z=begin.z+(x-begin.x)*dz/dx;
   assert.ok(Math.abs(middle.y-atGround(x,z))<2.5,'the crossing is at the surveyed bank height');
 }
 const report={routes:[],migratedRoutes:MIGRATED_WATERSHED_RIVERS,featureOverlays:RIVER_FEATURE_OVERLAYS,nativeRoutes:[],regressions:[],issues:[],minDepth:Infinity,maxLevelJump:0,axisSamples:0,excavationSamples:0,maskBytes:world.oceanExclusion.data.byteLength};
 assert.equal(world.runtimeSplines.length+MIGRATED_WATERSHED_RIVERS.length+Object.keys(RIVER_FEATURE_OVERLAYS).length,splines.filter(s=>s.type==='river').length,'every authored water record has an explicit owner');
 for(const route of world.runtimeSplines){
  const row={id:route.id,samples:0,watershed:0,lake:0,platform:0,minDepth:Infinity,maxDepth:0,maxLevelJump:0};
  for(let i=1;i<route.controlPoints.length;i++){
   const a=route.controlPoints[i-1],b=route.controlPoints[i],len=Math.hypot(b.x-a.x,b.z-a.z),steps=Math.ceil(len/20);
   for(let j=0;j<steps;j++){
    const t=(j+.5)/steps,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;
    if(!world.isReady([x-70,z-70,x+70,z+70]))await world.prepareAround(x,z);
    row.samples++;report.axisSamples++;
    const local=regionLocal(world.lagoon,x,z);if(world.ownsLagoon(x,z)){row.watershed++;continue;}
    assert.ok(Math.hypot((x-world.town.x)/1.2,z-world.town.z+20)>=155,'river must bypass the protected construction platform');
    const field=world.waterFieldAt(x,z);if(field?.kind==='lake'){row.lake++;continue;}
    const r=world.rivers.at(x,z),depth=r.level-world.surface.heightAt(x,z);
    row.minDepth=Math.min(row.minDepth,depth);row.maxDepth=Math.max(row.maxDepth,depth);report.minDepth=Math.min(report.minDepth,depth);
    const seaHandoff=r.level===world.seaLevel&&depth>0&&world.oceanExclusion.valueAt(x,z)<=.5;
    if(!field&&!seaHandoff||depth<2)report.issues.push({id:route.id,x,z,depth,reason:!field?'missing water field':'shallow axis'});
    for(const [dx,dz] of [[1,0],[0,1]]){
     const next=world.rivers.at(x+dx,z+dz);if(next){const jump=Math.abs(r.level-next.level);row.maxLevelJump=Math.max(row.maxLevelJump,jump);report.maxLevelJump=Math.max(report.maxLevelJump,jump);}
    }
    // Check original-height upper bound on grid vertices (not interpolated
    // collider versus bilinear R16, which are different representations).
    for(const d of [-48,-24,0,24,48]){
     const gx=Math.round((x+(b.z-a.z)/len*d)/6)*6,gz=Math.round((z-(b.x-a.x)/len*d)/6)*6;
     const p=regionLocal(world.lagoon,gx,gz);if(inLagoonRegion(p.x,p.z)||world.lakeAt(gx,gz)||Math.hypot((gx-world.town.x)/1.2,gz-world.town.z+20)<155||brisaliaPlatformWeight(gx-world.town.x,gz-world.town.z)>0)continue;
     const original=palaceSiteHeight(gx,gz,source.heightAt(gx,gz,mountainTerraceHeight),world.brisaliaPalace.groundHeight);
     assert.ok(world.heightAt(gx,gz)<=original+1e-6,'river excavation must not raise terrain');report.excavationSamples++;
    }
   }
  }report.routes.push(row);
 }
 for(const [n,route] of LAGOON_CHANNELS.entries()){
  const row={route:n,samples:0,minDepth:Infinity,maxLevelJump:0};let along=0,previous=null;
  for(let i=1;i<route.length;i++){
   const a=route[i-1],b=route[i],length=Math.hypot(b.x-a.x,b.z-a.z),steps=Math.ceil(length*world.lagoon.scale/6);
   for(let j=1;j<=steps;j++){
    const t=j/steps;if(n>=4&&along+length*t<24)continue;
    const p=regionPoint(world.lagoon,a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t);
    if(!world.isReady([p.x-12,p.z-12,p.x+12,p.z+12]))await world.prepareAround(p.x,p.z);
    const water=world.waterAt(p.x,p.z),ground=world.surface.heightAt(p.x,p.z);row.samples++;
    if(!water)report.issues.push({id:'native-'+n,...p,reason:'dry native axis'});
    else{row.minDepth=Math.min(row.minDepth,water.level-ground);if(previous!==null)assert.ok(water.level<=previous+.01,'native downstream cannot rise');previous=water.level;assert.ok(water.level>=world.seaLevel);}
   }along+=length;
  }report.nativeRoutes.push(row);
 }
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('water-integration',scene),water=new GeographyStream(scene,root),ocean=new OceanWater(scene);
 assert.equal(ocean.far.getTotalIndices(),6,'far ocean excludes inland water per fragment, not giant missing triangles');
 assert.equal(ocean.nearMaterial._textures.uInlandMask,ocean.farMaterial._textures.uInlandMask,'one mask for both ocean LODs');
 assert.equal(ocean.inlandMask.getInternalTexture().type,0,'byte mask must not be uploaded as FLOAT');
 assert.match(Effect.ShadersStore[ocean.nearMaterial.shaderPath.fragment+'FragmentShader'],/texture2D\(uInlandMask/);
 // Sample the present-day routes. The old Prado axis now runs through dry town land.
 const sites=world.runtimeSplines.map(route=>route.controlPoints[Math.floor(route.controlPoints.length/2)]);
 for(const route of LAGOON_CHANNELS){const p=route[Math.floor(route.length/2)];sites.push(regionPoint(world.lagoon,p.x,p.z));}
 sites.push(...[CASCADE_LAGOON,HEADWATER_LAKE].map(p=>regionPoint(world.lagoon,p.x,p.z)));
 for(const lake of world.lakes.filter(l=>l.domain)){
   const [x0,z0,x1,z1]=lake.bounds;sites.push({x:(x0+x1)/2,z:(z0+z1)/2});
 }
 sites.push({x:-2308,z:100},{x:-2130,z:115},{x:1764,z:-1464},{x:-2351,z:1817});
 for(const {x,z} of sites){
  await world.prepareAround(x,z);const cx=Math.floor(x/72),cz=Math.floor(z/72),meshes=[];
  for(const lod of ['near','far']){
   const build=water.createWater(cx,cz,lod==='near'?3:12,lod);let next;do{next=build.next()}while(!next.done);
   const mesh=next.value;assert.ok(mesh,`missing ${lod} water at ${x},${z}`);mesh.computeWorldMatrix(true);meshes.push(mesh);
   assert.equal(mesh.material,water.poolMaterial,'lake and river tiles must draw the same interface');
   const pos=mesh.getVerticesData('position'),idx=mesh.getIndices();let maxWarp=0;
   const colors=mesh.getVerticesData('color');
   for(let i=0;i<pos.length;i+=3){
     const f=world.waterFieldAt(pos[i],pos[i+2]);assert.ok(f,'all emitted vertices have one water owner');maxWarp=Math.max(maxWarp,Math.abs(pos[i+1]-f.level-.035));
     if(pos[i]%3===0&&pos[i+2]%3===0)assert.ok(Math.abs(colors[i/3*4+3]*5-(f.level-world.heightAt(pos[i],pos[i+2])))<.002,'water carries the full bed depth in both LODs');
   }
   assert.ok(maxWarp<.002,'water vertices stay on the canonical waterline');
   // Every XZ sample intersects at most one non-degenerate water triangle.
   let samples=0;for(let sz=cz*72+.37;sz<(cz+1)*72;sz+=2.17)for(let sx=cx*72+.29;sx<(cx+1)*72;sx+=2.13){
    let count=0;for(let i=0;i<idx.length;i+=3){const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
     const den=(pos[b+2]-pos[c+2])*(pos[a]-pos[c])+(pos[c]-pos[b])*(pos[a+2]-pos[c+2]);if(Math.abs(den)<1e-9)continue;
     const u=((pos[b+2]-pos[c+2])*(sx-pos[c])+(pos[c]-pos[b])*(sz-pos[c+2]))/den,v=((pos[c+2]-pos[a+2])*(sx-pos[c])+(pos[a]-pos[c])*(sz-pos[c+2]))/den;
     if(u>1e-6&&v>1e-6&&u+v<1-1e-6)count++;
    }assert.ok(count<=1,'no overlapping river ribbons');samples++;
   }
   report.regressions.push({x,z,lod,triangles:idx.length/3,vertices:pos.length/3,maxWarp,overlapChecks:samples});
  }
  if(world.preserveDetail([cx*72,cz*72,(cx+1)*72,(cz+1)*72]))
    assert.deepEqual(Array.from(meshes[0].getVerticesData('position')),Array.from(meshes[1].getVerticesData('position')),'river LOD keeps the same bed/shore contour');
  for(const m of meshes)m.dispose();
 }
 report.resident=world.stats;await fs.mkdir('artifacts/geographic-source/water-union',{recursive:true});await fs.writeFile('artifacts/geographic-source/water-union/network.json',JSON.stringify(report,null,2));
 ocean.dispose();water.dispose();scene.dispose();engine.dispose();world.dispose();setActiveGeography(null);
 console.log(JSON.stringify({...report,regressions:report.regressions.length,routes:report.routes.length,issues:report.issues.slice(0,12)}));
 assert.equal(report.issues.length,0,`network issues: ${report.issues.length}; inspect network.json`);
})().catch(e=>{console.error(e);process.exitCode=1});
