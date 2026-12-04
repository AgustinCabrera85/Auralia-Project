import {createTerrainMaterial as legacyTerrain} from '../src/world/materials/TerrainMaterialV2.ts';
import {Color4,FreeCamera,Matrix,Mesh,RenderTargetTexture,Vector3,Vector4} from '@babylonjs/core';
import {TREE_SPRITES} from '../src/world/treeSpriteData.ts';
import {treeSpriteView} from '../src/world/TreeSprite.ts';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(ok,message)=>{if(!ok)throw Error(message);};
const channelDelta=(a,b,i)=>Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));

export async function checkDistantFacadeDetails(w){
  const {scene,engine}=w,camera=scene.activeCamera;
  const hidden=scene.meshes.filter(m=>m.metadata?.buildingId&&m.getLODLevels?.().length&&
    m.isInFrustum(scene.frustumPlanes)&&m.getLOD(camera)===null);
  check(hidden.length>0,'No distant detail batches in the street view');
  const loops=[...engine._activeRenderLoops],animate=scene.animationsEnabled;
  engine.stopRenderLoop();
  const originals=hidden.map(m=>m.getLOD);
  const restore=()=>hidden.forEach((m,i)=>{m.getLOD=originals[i];});
  try{
    scene.animationsEnabled=false;
    const width=engine.getRenderWidth(),height=engine.getRenderHeight();
    const capture=()=>{scene.render();return engine.readPixels(0,0,width,height);};
    const normal=await capture();hidden.forEach(m=>{m.getLOD=()=>m;});
    const detailed=await capture();restore();const repeated=await capture();
    let pixels=0;
    for(let i=0;i<normal.length;i+=4){
      if(channelDelta(normal,repeated,i)>1)continue;
      if(channelDelta(normal,detailed,i)>8)pixels++;
    }
    return {hiddenBatches:hidden.length,pixels,totalPixels:width*height};
  }finally{restore();scene.animationsEnabled=animate;for(const loop of loops)engine.runRenderLoop(loop);}
}

/** Measure final ground pixels at the gameplay camera; depth-map writes alone
 * cannot establish that either receiver actually shows the cast silhouette. */
export async function checkGroundReceivers(w){
  const scene=w.scene,engine=w.engine,loops=[...engine._activeRenderLoops];
  const sun=w.characterShadows.generator.getLight(),mats=[w.mainland.material,w.village.roads.material];
  engine.stopRenderLoop();
  let hide;const animate=scene.animationsEnabled;
  try{
    scene.animationsEnabled=false;
    scene.render();
    const width=engine.getRenderWidth(),height=engine.getRenderHeight();
    const actual=await engine.readPixels(0,0,width,height);
    hide=scene.onBeforeRenderObservable.add(()=>{
      for(const mat of mats)mat.setVector4('characterShadowParams',new Vector4(0,0,0,1));
    });
    scene.render();const clear=await engine.readPixels(0,0,width,height);
    scene.onBeforeRenderObservable.remove(hide);hide=undefined;
    scene.render();const restored=await engine.readPixels(0,0,width,height);
    let pixels=0,peak=0;const bounds=[width,height,0,0];
    for(let i=0;i<actual.length;i+=4){
      if(channelDelta(actual,restored,i)>1)continue;
      const delta=(clear[i]-actual[i])*.25+(clear[i+1]-actual[i+1])*.6+(clear[i+2]-actual[i+2])*.15;
      if(delta<8)continue;
      const x=(i/4)%width,y=height-1-Math.floor(i/4/width);
      bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
      bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
      pixels++;peak=Math.max(peak,delta);
    }
    check(pixels>200,'No visible sunlight silhouette on ground receivers');
    const mask=scene.getTextureByName('Brisalia: cobertura de copas');
    check(mask,'Missing canopy cover texture');
    const rgba=await mask.readPixels();let crownPixels=0;
    for(let i=0;i<rgba.length;i+=4)if(rgba[i]>127)crownPixels++;
    check(crownPixels>100,'No actual planted crowns in the GPU cover map');
    return {pixels,peak,bounds,crownPixels,sun:sun.direction.asArray(),intensity:sun.intensity,enabled:sun.shadowEnabled};
  }finally{scene.animationsEnabled=animate;if(hide)scene.onBeforeRenderObservable.remove(hide);for(const loop of loops)engine.runRenderLoop(loop);}
}

/** Compare the actual local depth texture with and without the scenery at
 * fixed simulation time. The ordinary character and palace passes keep running. */
export async function checkShadowMap(w){
  const map=w.characterShadows.generator.getShadowMap();
  const shells=map.renderList.filter(m=>m.name.endsWith(':shadow-shell')||m.name==='near-tree-shadow');
  check(shells.length>0,'No nearby scenery in the sun map');
  const loops=[...w.engine._activeRenderLoops];
  w.engine.stopRenderLoop();
  try{
    w.scene.render();const withScenery=await map.readPixels();
    for(const mesh of shells)mesh.isVisible=false;
    w.scene.render();const without=await map.readPixels();
    check(withScenery&&without,'Shadow map readback unavailable');
    let nearerPixels=0;
    for(let i=0;i<without.length;i+=4)if(withScenery[i]+.0001<without[i])nearerPixels++;
    check(nearerPixels>20,'Scenery failed to write a distinct depth silhouette');
    return {nearerPixels,mapWidth:map.getSize().width,casters:shells.map(m=>m.name)};
  }finally{
    for(const mesh of shells)mesh.isVisible=true;
    for(const loop of loops)w.engine.runRenderLoop(loop);
  }
}

export async function checkTerrainAndGrass(w){
  const terrain=w.scene.meshes.find(m=>m.metadata?.terrainLod==='near');
  const fallback=legacyTerrain(w.scene,w.mainland.materialConfig,true);
  const original=terrain.material;
  try{
    terrain.material=fallback.material;
    await fallback.material.forceCompilationAsync(terrain);
    check(fallback.material.isReady(terrain),'Compatibility shader failed');
  }finally{terrain.material=original;fallback.dispose();}
  const stream=w.grass.geographic,points=[],origin=w.player.position.clone();
  for(const dx of [0,18,36,54]){
    const x=origin.x+dx,z=origin.z,y=w.walkHeightAt(x,z);
    w.traversal.teleport(x,y,z);w.player.position.set(x,y,z);
    // Cross the same 24-unit patch boundaries as walking in the live game.
    await wait(1200);
    const {near,sprites,residentPatches}=stream.metrics;
    check(near>0&&sprites>0,'Grass LOD lost coverage');
    points.push({x,z,near,sprites,residentPatches,contact:{...stream.focus}});
  }
  return {fallback:fallback.material.name,points};
}

/** Same tree position, climate, view angle and fog at the medium/atlas boundary. */
export async function compareTreeLods(w){
  const size=192,kind='arbolito1',atlas=TREE_SPRITES[kind],scene=w.scene;
  const at=w.player.position.clone(),eye=at.add(new Vector3(0,atlas.centerY,420));
  const camera=new FreeCamera('lod-review',eye,scene);
  camera.setTarget(at.add(new Vector3(0,atlas.centerY,0)));camera.fov=atlas.size*1.1/420;
  camera.minZ=.1;camera.maxZ=1000;
  const target=new RenderTargetTexture('lod-review',size,scene,false);
  target.activeCamera=camera;target.clearColor=new Color4(0,0,0,0);
  const sheet=document.createElement('canvas');sheet.width=size*3;sheet.height=size+27;
  const ctx=sheet.getContext('2d'),tile=document.createElement('canvas');
  tile.width=tile.height=size;const paint=tile.getContext('2d');
  ctx.fillStyle='#27322e';ctx.fillRect(0,0,sheet.width,sheet.height);
  const samples=[];
  try{
    const sources=[w.vegetation.sources,w.vegetation.farSources,w.vegetation.canopySources];
    for(const [index,collection] of sources.entries()){
      const source=collection.get(kind);
      check(source?.geometry,'Missing LOD '+index);
      const copy=new Mesh('tree-lod-inspection',scene);
      try{
        source.geometry.applyToMesh(copy);copy.releaseSubMeshes();
        for(const sub of source.subMeshes)sub.clone(copy);
        copy.material=source.material;copy.hasVertexAlpha=source.hasVertexAlpha;
        const matrix=Matrix.RotationY(index===2?Math.PI:0);matrix.setTranslation(at);
        copy.thinInstanceSetBuffer('matrix',Float32Array.from(matrix.m),16);
        copy.thinInstanceRefreshBoundingInfo(true);copy.alwaysSelectAsActiveMesh=true;
        if(index===2)copy.thinInstanceSetBuffer('treeView',new Float32Array([treeSpriteView(0,0,1)]),1);
        target.renderList=[copy];
        await copy.material.forceCompilationAsync(copy,{useInstances:true});
        const start=performance.now();
        while(!target.isReadyForRendering()){
          check(performance.now()-start<15000,'Tree render target did not compile LOD '+index);
          await wait(50);
        }
        target.render();
        const pixels=await target.readPixels(),image=paint.createImageData(size,size);
        let count=0;const sums=[0,0,0];
        for(let y=0;y<size;y++)for(let x=0;x<size;x++){
          const a=(y*size+x)*4,b=((size-1-y)*size+x)*4;
          for(let k=0;k<4;k++)image.data[b+k]=pixels[a+k];
          if(pixels[a+3]<192)continue;
          count++;for(let k=0;k<3;k++)sums[k]+=pixels[a+k];
        }
        check(count>250,'Empty tree LOD '+index);
        paint.putImageData(image,0,0);ctx.drawImage(tile,index*size,27);
        ctx.fillStyle='white';ctx.font='16px sans-serif';ctx.fillText(['Cercano','Intermedio','Impostor'][index],index*size+8,19);
        samples.push({pixels:count,meanRGB:sums.map(sum=>Math.round(sum/count))});
      }finally{copy.dispose(false,false);}
    }
    return {distance:420,season:w.climate.frame.season,samples,png:sheet.toDataURL('image/png').split(',')[1]};
  }finally{target.dispose();camera.dispose();}
}
