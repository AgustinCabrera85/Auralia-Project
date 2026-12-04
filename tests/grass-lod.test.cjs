const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const {createHash}=require('node:crypto');
const matrixDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const {NullEngine,Scene,Mesh,VertexData,PBRMaterial,TransformNode}=require('@babylonjs/core');
const {generateGrassPatch,generateGrassPatchSteps,grassPatchDensity,GRASS_PATCH,GRASS_HEIGHT}=require('../.test-build/world/grass/GrassPatchData.js');
const {TRAVERSAL}=require('../.test-build/game/traversalRules.js');
const {grassHabitatSampler}=require('../.test-build/world/grass/GrassHabitat.js');
const {GrassPatchCache}=require('../.test-build/world/grass/GrassPatchCache.js');
const {makeGrassClump}=require('../.test-build/world/grass/GrassClumpGeometry.js');
const {VegetationCorridors}=require('../.test-build/world/geography/VegetationCorridors.js');
const {GrassSectorSystem}=require('../.test-build/world/grass/GrassSectorSystem.js');
const {setActiveGeography}=require('../.test-build/world/geography/ActiveGeography.js');
const {WorldStudioSource}=require('../.test-build/world/geography/WorldStudioSource.js');
const {PlayableWorld}=require('../.test-build/world/geography/PlayableWorld.js');
const {BRISALIA_BENCHES,BRISALIA_BUILDINGS,BRISALIA_CARPENTRY,BRISALIA_PATHS,BRISALIA_SCALE,brisaliaRoadEdge,inBrisaliaFootprint}=require('../.test-build/world/brisaliaLayout.js');
function loader(scene){const material=new PBRMaterial('test-grass',scene);return Promise.resolve(['short','medium','tall','flower'].map(name=>{
 const mesh=new Mesh('grass_'+name,scene),d=new VertexData();d.positions=[-.1,0,0,.1,0,0,0,1,0];d.normals=[0,0,1,0,0,1,0,0,1];d.indices=[0,1,2];d.colors=[.08,.28,.045,1,.08,.28,.045,1,.29,.61,.14,1];d.applyToMesh(mesh);mesh.material=material;return mesh;
}));}
(async()=>{
 let ready=true,extraLoads=0;
 const world={source:{id:'flat-test',seaLevel:0,bounds:[-7000,-7000,7000,7000],streamed:true,
  heightAt:(x,z)=>12+x*.02+z*.01,weightsAt:()=>[.85,.15,0,0,0,0],isReady:()=>ready,prepare:async()=>extraLoads++},
  biomeWeights:()=>({valle:1,ecos:0,sierras:0,nacar:0,costa:0,cumbres:0}),waterAt:()=>null,
  masks:()=>({lake:0,river:0,road:0,existingRoadClearance:1000})};
 const a=generateGrassPatch(0,0,world);assert.deepEqual(a,generateGrassPatch(0,0,world));assert.ok(a.length>0);
 const cache=new GrassPatchCache(2,3),entry=a.slice(0,2);
 cache.put('empty',[],true);cache.put('a',entry,true);
 assert.deepEqual(cache.take('empty'),{placements:[],detail:true},'empty terrain sectors are cached too');
 cache.put('empty',[],true);cache.put('b',entry,false);
 assert.equal(cache.take('a'),undefined,'placement budget evicts the least recent sector');
 assert.equal(cache.take('b').placements,entry,'reuse the original matrices without cloning');
 cache.put('c',[],true);cache.put('d',[],true);assert.equal(cache.size,2,'empty sectors obey the key budget');
 cache.clear();assert.equal(cache.size,0);assert.equal(cache.placementCount,0);
 const routes=new VegetationCorridors();routes.add([{width:3,points:[{x:12,z:-100},{x:12,z:100}]}]);
 const routed={...world,vegetationClearanceAt:(x,z)=>routes.clearanceAt(x,z)};
 for(const p of generateGrassPatch(0,0,routed))assert.ok(routes.clearanceAt(p.x,p.z)>=1.27,'grass footprint clears the road/bridge');
 assert.equal(generateGrassPatch(0,0,{...world,vegetationAt:()=>({trees:1,grass:0})}).length,0,'barren regions skip grass');
 // A root can be on land while its wide clump crosses a narrow stream.
 const river={...world,waterAt:(x,z)=>Math.abs(x-a[0].x-1)<.35?{level:12}:null};
 assert.ok(!generateGrassPatch(0,0,river).some(p=>p.x===a[0].x&&p.z===a[0].z));
 const sparseSteps=generateGrassPatchSteps(0,0,world,false);let sparse=sparseSteps.next();while(!sparse.done)sparse=sparseSteps.next();
 assert.deepEqual(sparse.value,a.filter(p=>p.distant),'coarse background uses the same roots as the detailed grass');
 function checkHeight(p){
  const [lo,hi]=GRASS_HEIGHT[p.variant],h=p.matrix[5]/TRAVERSAL.playerHeight;
  assert.ok(h>=lo-.000001&&h<=hi+.000001,p.variant+' height');
 }
 for(const p of a){assert.ok(Math.abs(p.matrix[13]-(12+p.x*.02+p.z*.01)+.018)<.00001);checkHeight(p);}
 const densities=[];for(let x=-500;x<500;x+=30)densities.push(grassPatchDensity(x,40));
 assert.ok(Math.max(...densities)-Math.min(...densities)>.55,'dense runs and clearings');
 for(const weights of [[0,0,0,1,0,0],[0,0,1,0,0,0],[.5,0,.1,.4,0,0]]){
  const bad={...world,source:{...world.source,weightsAt:()=>weights}};assert.equal(generateGrassPatch(0,0,bad).length,0,'no grass on sand/rock/mixed banks');
 }
 assert.equal(generateGrassPatch(0,0,{...world,waterAt:()=>({level:15})}).length,0);
 assert.equal(generateGrassPatch(0,0,{...world,masks:()=>({road:1,existingRoadClearance:0})}).length,0);
 assert.equal(generateGrassPatch(0,0,{...world,source:{...world.source,heightAt:x=>12+x*2}}).length,0);
 setActiveGeography(world);const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('grass',scene);let exclusions=[];
 // The GLB importer can flip triangle winding while baking node transforms.
 // Both windings must identify the same strip and preserve the authored UVs.
 for(const reversed of [false,true]){
  const strip=new Mesh('strip',scene),data=new VertexData();
  data.positions=[-.1,0,0,.1,0,0,-.06,.6,.1,-.06,.6,.1,.06,.6,.1,.06,.6,.1,0,1,.2];
  const faces=[[0,1,3],[1,5,3],[2,4,6]];
  data.indices=faces.flatMap(face=>reversed?face.reverse():face);
  data.uvs=[0,0,1,0,0,.6,0,.6,1,.6,1,.6,.5,1];
  data.applyToMesh(strip);strip.material=new PBRMaterial('strip',scene);
  makeGrassClump(strip);
  const coords=Array.from(strip.getVerticesData('grassBlade'));
  assert.equal(coords.length,5*7*2);
  assert.ok(Math.abs(Math.abs(coords[0])-.5)<.001 && coords[1]===0 && coords[13]===1);
  assert.deepEqual(Float32Array.from(strip.getVerticesData('uv').slice(0,14)),Float32Array.from(data.uvs));
  assert.equal(strip.getTotalIndices(),5*9);
  strip.dispose(false,true);
 }
 const system=new GrassSectorSystem(scene,root,()=>exclusions,loader);await system.whenReady;
 for(const mesh of scene.meshes.filter(m=>m.metadata?.grassSource)){
  const y=Array.from(mesh.getVerticesData('position')).filter((_,i)=>i%3===1);
  assert.equal(Math.min(...y),0);assert.equal(Math.max(...y),1,'every source variant has unit height');
 }
 system.setFocus(0,0);ready=false;system.update();assert.ok(system.pendingCount);assert.equal(system.instanceCount,0);
 const settle=()=>{for(let i=0;i<4000&&system.pendingCount;i++)system.update();system.update();assert.equal(system.pendingCount,0);};
 ready=true;settle();assert.equal(extraLoads,0);assert.ok(system.metrics.near>100&&system.metrics.sprites>100);
 assert.ok(system.metrics.near<=GRASS_PATCH.maxNear&&system.metrics.sprites<=GRASS_PATCH.maxSprites);
 const maxPatches=(2*Math.ceil((GRASS_PATCH.farEnd+GRASS_PATCH.prefetch)/GRASS_PATCH.size)+3)**2;
 assert.ok(system.drawCallsEstimate<=8&&system.activeSectorCount<=maxPatches);
 // Read the uploaded range: Babylon's convenience Matrix[] accessor retains
 // its first snapshot when an existing dynamic instance buffer is updated.
 const matrices=()=>Object.fromEntries(scene.meshes.filter(m=>m.metadata?.grassSource||m.metadata?.grassSprite).map(m=>
  [m.name,Array.from({length:m.thinInstanceCount},(_,i)=>Array.from(m._thinInstanceDataStorage.matrixData.slice(i*16,i*16+16)))]));
 const initial=matrices(),generated=system.metrics.generatedPatches;
 const far=Object.entries(initial).filter(([name])=>name.startsWith('grass-sprite-')).flatMap(([,m])=>m);
 assert.ok(far.some(m=>Math.hypot(m[12],m[14])>GRASS_PATCH.farEnd*.85),'grass already covers the distant background');
 assert.ok(system.metrics.residentPatches>Math.PI*(GRASS_PATCH.farEnd/GRASS_PATCH.size)**2,'resident ring extends beyond the visible range');
 system.setFocus(.1,0);system.update();assert.equal(matrixDigest(matrices()),matrixDigest(initial),'sub-cell movement only updates shader focus');
 assert.equal(system.metrics.generatedPatches,generated);
 const sample=Object.values(initial).flat()[0],x=sample[12],z=sample[14];
 exclusions=[{x,z,radius:5}];system.refreshExclusions();settle();
 for(const m of Object.values(matrices()).flat())assert.ok(Math.hypot(m[12]-x,m[14]-z)>=5.49);
 exclusions=[];system.refreshExclusions();system.setFocus(0,0);system.update();
 system.setFocus(600,600);settle();assert.ok(system.activeSectorCount<=maxPatches);
 const beforeReturn=system.metrics.generatedPatches;
 ready=false;exclusions=[{x,z,radius:5}];system.refreshExclusions();
 system.setFocus(0,0);settle();
 for(const m of Object.values(matrices()).flat())assert.ok(Math.hypot(m[12]-x,m[14]-z)>=5.49,'cached grass respects newly built obstacles');
 exclusions=[];system.refreshExclusions();settle();ready=true;
 assert.equal(matrixDigest(matrices()),matrixDigest(initial),'revisiting restores stable placement and LOD even before terrain reload');
 assert.equal(system.metrics.generatedPatches,beforeReturn,'returning uses cached matrices without terrain regeneration');
 assert.ok(system.metrics.cacheHits>0&&system.metrics.cachedPatches>0);
 system.deactivate();assert.equal(system.instanceCount,0);assert.equal(system.pendingCount,0);assert.equal(system.activeSectorCount,0);
 system.setFocus(0,0);settle();assert.equal(system.metrics.generatedPatches,beforeReturn,'zone switches retain grass');
 system.setEnabled(false);assert.equal(system.instanceCount,0);system.setEnabled(true);system.setFocus(0,0);settle();assert.ok(system.instanceCount>0);
 system.refreshBakedGrass();assert.equal(system.metrics.cachedPatches,0,'terrain edits invalidate active and cached sectors');
 settle();assert.ok(system.metrics.generatedPatches>beforeReturn);
 const mat=scene.getMaterialByName('grass-sprite-cutout');assert.ok(mat instanceof PBRMaterial,'same linear lighting as near grass');assert.equal(mat.needAlphaTesting(),true);assert.equal(mat.needAlphaBlending(),false);
 const plugin=mat.pluginManager.getPlugin('AuraliaGrassDistance'),code=plugin.getCustomCode('vertex').CUSTOM_VERTEX_UPDATE_WORLDPOS;
 const uniforms={};plugin.hardBindForSubMesh(null,null,null,{effect:{setFloat2:(name,a,b)=>uniforms[name]=[a,b],setFloat3:(name,a,b,c)=>uniforms[name]=[a,b,c]}});assert.deepEqual(uniforms.grassFocus,[0,0]);
 assert.deepEqual(uniforms.grassCompanion,[0,0,0]);
 system.setCompanionContact(3,4,true);plugin.hardBindForSubMesh(null,null,null,{effect:{setFloat2:()=>{},setFloat3:(name,a,b,c)=>uniforms[name]=[a,b,c]}});
 assert.deepEqual(uniforms.grassCompanion,[3,4,1.5]);
 system.setCompanionContact(3,4,false);plugin.hardBindForSubMesh(null,null,null,{effect:{setFloat2:()=>{},setFloat3:(name,a,b,c)=>uniforms[name]=[a,b,c]}});
 assert.equal(uniforms.grassCompanion[2],0,'inactive companion leaves grass untouched');
 assert.match(code,/grassContact/);assert.match(code,/grassTip \*= grassTip/);assert.doesNotMatch(plugin.getCustomCode('fragment').CUSTOM_FRAGMENT_MAIN_BEGIN,/gl_FragCoord/);
 system.dispose();scene.dispose();engine.dispose();setActiveGeography(null);
 const [manifest,splines,hydrology]=await Promise.all(['manifest','splines','hidrologia_v3_6'].map(async n=>JSON.parse(await fs.readFile(`public/auralia-preview/data/${n}.json`))));
 const source=new WorldStudioSource(manifest,splines,hydrology,async url=>{const b=await fs.readFile('public'+url);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);});
 const real=await PlayableWorld.create(source,splines,hydrology);await real.prepareAround(-3024,-1153);
 let total=0;
 for(let dz=-3;dz<=3;dz++)for(let dx=-3;dx<=3;dx++){
  const patch=generateGrassPatch(Math.floor(-3024/24)+dx,Math.floor(-1153/24)+dz,real),green=grassHabitatSampler(real);
  for(const p of patch){assert.equal(green(p.x,p.z),true);assert.ok(real.surface.surfaceAt(p.x,p.z).height-p.matrix[13]<.2);total++;}
 }
 assert.ok(total>100,'lagoon grass still has viable green slopes');
 // Test the actual settlement, including the old broad town road mask. Every
 // doorway, courtyard and street must remain clear as the verge thins out.
 await real.prepareAround(real.town.x,real.town.z);
 const townGrass=[];
 for(let pz=Math.floor((real.town.z-125*BRISALIA_SCALE)/24);pz<=Math.floor(real.town.z/24);pz++)
  for(let px=Math.floor((real.town.x-118*BRISALIA_SCALE)/24);px<=Math.floor((real.town.x+170*BRISALIA_SCALE)/24);px++){
   const patch=generateGrassPatch(px,pz,real);
   for(const p of patch){
    const x=p.x-real.town.x,z=p.z-real.town.z;
    assert.equal(inBrisaliaFootprint(x,z,.89),false,'no plants in buildings or castle courtyard');
    assert.ok(brisaliaRoadEdge(x,z)>=1.1,'clear streets, plaza and door approaches');
    const mx=x/BRISALIA_SCALE,mz=z/BRISALIA_SCALE;
    assert.ok(!BRISALIA_BENCHES.some(b=>Math.abs(mx-b.x)<3.2&&Math.abs(mz-b.z)<1.6),'clear benches and pots');
    assert.ok(Math.abs(mx-BRISALIA_CARPENTRY.x)>=3.1||Math.abs(mz-BRISALIA_CARPENTRY.z)>=2.3,'clear workshop');
    checkHeight(p);
    townGrass.push(p);
   }
  }
 assert.ok(townGrass.length>3000,'settlement verges are planted');
 assert.ok(townGrass.filter(p=>p.variant==='tall').length<townGrass.length*.15);
 assert.ok(townGrass.filter(p=>p.variant==='flower').length>townGrass.length*.03,'flower patches among the grass');
 assert.ok(townGrass.some(p=>Math.hypot(p.x-real.town.x,p.z-real.town.z)<145),'old town-wide mask no longer erases verges');
 for(const path of BRISALIA_PATHS)for(const [x,z] of path.points)
  assert.ok(brisaliaRoadEdge(x,z)<0,'all entry connections share the street mask');
 assert.equal(BRISALIA_BUILDINGS.length,27,'the Nácar castle occupies a separate site');
 // Inspect the shipped PNG bytes: Canvas serialization used to erase transparent RGB,
 // which brought black outlines back in the GPU's filtered mip levels.
 const png=await fs.readFile('public/assets/grass/grass-sprites.png'),idat=[];
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
 assert.deepEqual([width,height],[1024,256]);
 for(let i=8;i<png.length;){const n=png.readUInt32BE(i);if(png.toString('ascii',i+4,i+8)==='IDAT')idat.push(png.subarray(i+8,i+8+n));i+=n+12;}
 const pixels=require('node:zlib').inflateSync(Buffer.concat(idat));let clear=0,solid=0;
 for(let y=0;y<height;y++){
  assert.equal(pixels[y*(width*4+1)],0);
  for(let x=0;x<width;x++){const i=y*(width*4+1)+1+x*4;if(pixels[i+3]===0){clear++;assert.ok(pixels[i]+pixels[i+1]+pixels[i+2]>0,'colored transparent texels prevent black fringes');}if(pixels[i+3]===255)solid++;}
 }
 assert.ok(clear>width*height*.3&&solid>width*height*.1,'visible blades and transparent gaps');
 await fs.mkdir('artifacts/geographic-source/grass',{recursive:true});await fs.writeFile('artifacts/geographic-source/grass/validation.json',JSON.stringify({lagoonGreenPlacements:total,noExtraR16Loads:extraLoads,height:GRASS_HEIGHT,santiHeight:TRAVERSAL.playerHeight,limits:GRASS_PATCH,checks:['determinism','green material only','sand/rock/water/cliff/path exclusion','root height','variant-specific fractions of Santi height, low and medium majority','budgeted queue','unready sectors retry','obstacles','LOD caps','revisit','deactivate','shader focus/contact','alpha test, no blend, no stipple']},null,2)+'\n');
 console.log('Grass LOD, habitats, streaming and player bending validated:',total,'lagoon placements;',townGrass.length,'village placements');
})().catch(e=>{console.error(e);process.exitCode=1});
