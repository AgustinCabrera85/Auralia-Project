import {Color3,Color4,Engine,FreeCamera,Mesh,MeshBuilder,RawTexture,Scene,StandardMaterial,Vector3,VertexData} from '@babylonjs/core';
import {SpeedMotionBlur} from '../src/game/SpeedMotionBlur.ts';
import {createCascadeGeometry,createCascadeBedGeometry} from '../src/world/water/CascadeGeometry.ts';
import {createWorldWaterMaterial,updateWorldWaterMaterial} from '../src/world/editor/LiveWaterProfiles.ts';

/** A descending river crosses the camera's height while its whole visible face
 * remains the underside. This used to switch shaders halfway across the view. */
export async function verifySlopingWater(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true}),scene=new Scene(engine);
  scene.clearColor=new Color4(.6,.5,.4,1);
  const camera=new FreeCamera('sloping-water-probe',new Vector3(0,1,0),scene);
  camera.setTarget(new Vector3(0,1,20));camera.minZ=.1;camera.maxZ=100;
  const mask=RawTexture.CreateRGBATexture(new Uint8Array([0,0,0,255]),1,1,scene,false);
  const mat=createWorldWaterMaterial(scene,'river',{caustics:mask,waterfall:mask},
    {uClearWater:1,uWaveAmp:0,uFoamIntensity:0,uCaustics:0,uSpecular:0,uRockEnabled:0});
  const mesh=new Mesh('descending-surface',scene),data=new VertexData();
  data.positions=[-50,1.875,.5,50,1.875,.5,-50,-8,40,50,-8,40];
  data.indices=[0,2,1,1,2,3];data.uvs=[0,0,1,0,0,1,1,1];
  data.uvs2=[0,1,0,1,0,1,0,1];data.colors=Array(4).fill([0,0,0,1]).flat();
  data.applyToMesh(mesh);mesh.material=mat;
  try{
    // Parallel shader compilation can outlast 300 ms while the game streams.
    // Await readiness rather than interpreting a pending compile as failure.
    for(let i=0;i<1000;i++){
      updateWorldWaterMaterial(mat,'river',scene,0);scene.render();
      await new Promise(r=>setTimeout(r,10));
      if(i>=2&&mat.isReady(mesh,false,mesh.subMeshes[0]))break;
    }
    if(!mat.isReady(mesh,false,mesh.subMeshes[0]))throw Error('sloping water shader did not compile');
    // Read the completed shader's draw, not the clear frame preceding readiness.
    scene.render();scene.render();
    const gl=engine._gl,pixel=y=>{
      const p=new Uint8Array(4);gl.readPixels(128,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p].slice(0,3);
    };
    const upper=pixel(134),lower=pixel(122);
    if(upper.every((v,i)=>Math.abs(v-[153,128,102][i])<=1))throw Error('sloping surface was not drawn');
    if(upper.some((v,i)=>Math.abs(v-lower[i])>6))throw Error(`false horizontal waterline: ${upper} / ${lower}`);
    if(upper[0]<130||lower[0]<130)throw Error('underside became an opaque ceiling');
    return {upper,lower};
  }finally{scene.dispose();engine.dispose();}
}

/** A wide lake and its local tangent must agree even where the near plane
 * clips the surface out of the depth texture during a dive. */
export async function verifyClippedWaterline(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true}),scene=new Scene(engine);
  const camera=new FreeCamera('waterline',Vector3.Zero(),scene);
  camera.minZ=.15;camera.maxZ=100;
  const background=MeshBuilder.CreatePlane('bank',{size:50},scene);
  background.position.z=16;
  const sand=new StandardMaterial('sand',scene);sand.disableLighting=true;sand.emissiveColor=new Color3(.7,.5,.3);
  background.material=sand;
  const lake=MeshBuilder.CreateGround('lake',{width:80,height:80},scene);
  const clear=new StandardMaterial('clear',scene);clear.alpha=0;clear.backFaceCulling=false;
  lake.material=clear;lake.metadata={inlandWater:true};
  const effect=new SpeedMotionBlur(camera,engine);
  const sample=async(finite)=>{
    for(let i=0;i<200;i++){
      camera.getViewMatrix(true);effect.updateWaterSurface(.02,0,0,0,0,0,finite);
      scene.render();await new Promise(r=>setTimeout(r,10));
      if(i>=5&&effect.optics.ready&&(!finite||effect.optics.surfaceReady)&&effect.postProcess.isReady())break;
    }
    scene.render();
    const gl=engine._gl;
    return [18,57,71,110].map(y=>{
      const pixel=new Uint8Array(4);gl.readPixels(64,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      return [...pixel].slice(0,3);
    });
  };
  try{
    const results=[];
    for(const eyeY of [-.015,.015]){
      camera.position.y=eyeY;camera.setTarget(new Vector3(0,eyeY,16));
      const expected=await sample(false),actual=await sample(true);
      if(expected[3][0]-expected[0][0]<45)throw Error('air/water reference lost its waterline');
      if(actual.some((p,i)=>p.some((v,c)=>Math.abs(v-expected[i][c])>4)))
        throw Error('clipped waterline '+JSON.stringify({eyeY,actual,expected}));
      results.push({eyeY,actual});
    }
    return results;
  }finally{effect.dispose();scene.dispose();engine.dispose();}
}

/** The real colour sheet and the volume must meet at the near clip plane,
 * even if the opaque bed is beyond the depth pass's 100 m range. */
export async function verifyNearInterface(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true}),scene=new Scene(engine);
  const camera=new FreeCamera('near-interface',Vector3.Zero(),scene);
  camera.minZ=.15;camera.maxZ=400;
  const wall=MeshBuilder.CreatePlane('warm-bed',{size:220},scene);
  const bed=new StandardMaterial('bed',scene);bed.disableLighting=true;bed.emissiveColor=new Color3(.8,.45,.15);wall.material=bed;
  const sheet=MeshBuilder.CreateGround('streamed-water',{width:380,height:380},scene);
  const mask=RawTexture.CreateRGBATexture(new Uint8Array([127,127,127,255]),1,1,scene,false);
  sheet.material=createWorldWaterMaterial(scene,'pool',{caustics:mask,waterfall:mask},{uClearWater:1,uFlowField:1,uCaustics:0});
  sheet.setVerticesData('color',Array(4).fill([0,.35,.1,10]).flat());
  sheet.setVerticesData('uv2',Array(4).fill([0,1]).flat());sheet.metadata={inlandWater:true};
  const optics=new SpeedMotionBlur(camera,engine),results=[];
  try{
    for(const distance of [16,140])for(const tilt of [-.04,.04])for(const eye of [-.022,.022]){
      wall.position.z=distance;camera.position.y=eye;camera.setTarget(new Vector3(0,eye+tilt*10,10));
      for(let i=0;i<200;i++){
        camera.getViewMatrix(true);updateWorldWaterMaterial(sheet.material,'pool',scene,0);
        optics.updateWaterSurface(.02,0,0,0,0,0,true);scene.render();await new Promise(r=>setTimeout(r,8));
        if(i>=5&&optics.optics.ready&&optics.optics.surfaceReady&&optics.postProcess.isReady()&&sheet.isReady(true))break;
      }
      const pixels=await engine.readPixels(64,4,1,120),rgb=y=>pixels.slice((y-4)*4,(y-4)*4+3);
      let maxJump=0;
      for(let y=9;y<48;y++)for(let c=0;c<3;c++)maxJump=Math.max(maxJump,Math.abs(rgb(y)[c]-rgb(y-1)[c]));
      if(maxJump>8||rgb(112)[0]-rgb(16)[0]<65){
        const depths=await Promise.all([optics.optics.depth,optics.optics.surfaceDepth].map(async r=>{const d=await r.getDepthMap().readPixels();return [16,34,36,38,45,48,52,60].map(y=>d[(y*128+64)*4]);}));
        throw Error('water seam '+JSON.stringify({distance,eye,tilt,maxJump,depths,top:[...rgb(112)],bottom:[...rgb(16)]}));
      }
      results.push({distance,eye,tilt,maxJump});
    }
    return results;
  }finally{optics.dispose();scene.dispose();engine.dispose();}
}

export async function verifyWaterBoundary(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true});
  const scene=new Scene(engine),camera=new FreeCamera('split-water-probe',new Vector3(0,0,-10),scene);
  camera.minZ=.1;camera.maxZ=200;camera.setTarget(Vector3.Zero());
  const plane=MeshBuilder.CreatePlane('partly-submerged-model',{width:30,height:30},scene);
  const mat=new StandardMaterial('warm-reference',scene);
  mat.disableLighting=true;mat.emissiveColor=new Color3(.72,.5,.32);plane.material=mat;
  const effect=new SpeedMotionBlur(camera,engine),gl=engine._gl;
  const check=(v,m)=>{if(!v)throw Error(m);};
  const pixel=y=>{const p=new Uint8Array(4);gl.readPixels(128,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return Array.from(p).slice(0,3);};
  const sample=async (level,eyeY=0)=>{
    camera.position.y=eyeY;camera.setTarget(new Vector3(0,eyeY,0));camera.getViewMatrix(true);
    for(let i=0;i<20;i++){
      effect.update(.1,false);effect.updateWaterSurface(.1,level);
      scene.render();await new Promise(r=>setTimeout(r,10));
    }
    scene.render();scene.render();
    check(gl.getError()===gl.NO_ERROR,'water optics renders without WebGL errors');
    const colours={above:pixel(212),below:pixel(44)};
    if(level!==null){
      const map=effect.optics.depth.getDepthMap(),data=await map.readPixels();
      colours.depthProbe=data[(44*256+128)*4];
      check(colours.depthProbe>.98&&colours.depthProbe<.995,'depth pass contains the nearby model');
    }
    return colours;
  };
  try{
    const air=await sample(null),split=await sample(0),submerged=await sample(0,-2);
    check(split.above.every((v,i)=>Math.abs(v-air.above[i])<2),'dry pixels retain their colour at the waterline');
    check(split.below[0]<split.above[0]*.65,'underwater pixels receive absorption in the same frame');
    check(split.below[0]>55,'nearby models retain contrast and their actual depth');
    check(split.below[2]>air.below[2]*.7,'nearby swimmer remains readable');
    check(submerged.above[0]<air.above[0]&&submerged.above[0]>submerged.below[0],
      'looking out from underwater filters only the shorter submerged path');
    const counts=()=>[scene.textures.length,scene.postProcesses.length];
    const before=counts();
    for(let i=0;i<4;i++){await sample(null);await sample(0);}
    check(JSON.stringify(counts())===JSON.stringify(before),'crossings reuse the depth target');
    const recovered=await sample(null);
    check(!effect.active&&scene.customRenderTargets.length===0,'no water rendering pass on dry land');
    check(recovered.above.every((v,i)=>Math.abs(v-air.above[i])<=1),'colours recover after leaving water');
    return {air,split,submerged,recovered,resourcesStable:true};
  }finally{effect.dispose();scene.dispose();engine.dispose();}
}

/** Dry banks below a high spring's infinite tangent plane must stay dry. */
export async function verifyFiniteWater(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true}),scene=new Scene(engine);
  const camera=new FreeCamera('finite-water-probe',new Vector3(0,2,-10),scene);
  camera.minZ=.1;camera.maxZ=200;camera.setTarget(new Vector3(0,2,0));
  const land=MeshBuilder.CreatePlane('bank',{width:30,height:30},scene),mat=new StandardMaterial('warm-bank',scene);
  mat.disableLighting=true;mat.emissiveColor=new Color3(.72,.5,.32);land.material=mat;
  const water=MeshBuilder.CreateGround('finite-river',{width:4,height:14},scene),clear=new StandardMaterial('invisible-colour-water',scene);
  clear.alpha=0;clear.backFaceCulling=false;water.material=clear;water.metadata={inlandWater:true};
  const effect=new SpeedMotionBlur(camera,engine),gl=engine._gl;
  const pixel=(x,y)=>{const p=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p].slice(0,3);};
  try{
    for(let i=0;i<1000;i++){
      effect.update(.02,false);effect.updateWaterSurface(.02,0,0,0,0,0,true);scene.render();await new Promise(r=>setTimeout(r,10));
      if(i>20&&effect.optics.surfaceReady&&effect.optics.ready&&effect.postProcess.isReady())break;
    }
    scene.render();scene.render();
    const wet=pixel(128,44),dry=pixel(30,44);
    if(dry[0]<175||wet[0]>=dry[0]-15){
      const samples=await effect.optics.surfaceDepth.getDepthMap().readPixels();
      throw Error('finite water floods dry bank or misses river: '+JSON.stringify({wet,dry,surfaceReady:effect.optics.surfaceReady,wetDepth:samples[(44*256+128)*4],dryDepth:samples[(44*256+30)*4]}));
    }
    const count=scene.textures.length;
    effect.updateWaterSurface(.1,null);scene.render();
    if(scene.customRenderTargets.length)throw Error('interface pass remains active on dry land');
    effect.updateWaterSurface(.1,0,0,0,0,0,true);scene.render();
    if(scene.textures.length!==count)throw Error('interface target recreated on reentry');
    return {wet,dry,resourcesStable:true};
  }finally{effect.dispose();scene.dispose();engine.dispose();}
}

/** The local depth pass deliberately omits distant opaque geometry. A distant
 * river/waterfall must not interpret that missing depth as a deep blue column. */
export async function verifyDistantWater(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const engine=new Engine(canvas,false,{preserveDrawingBuffer:true}),scene=new Scene(engine);
  scene.clearColor=new Color4(.6,.5,.4,1);
  const camera=new FreeCamera('distant-water-probe',new Vector3(0,2,0),scene);
  camera.minZ=.1;camera.maxZ=800;camera.setTarget(new Vector3(0,2,10));
  const land=MeshBuilder.CreatePlane('opaque-bed',{size:20},scene),mat=new StandardMaterial('warm-distant-bed',scene);
  mat.disableLighting=true;mat.emissiveColor=new Color3(.72,.5,.32);land.material=mat;land.position.y=2;
  const water=MeshBuilder.CreatePlane('finite-waterfall',{size:20},scene),clear=new StandardMaterial('transparent-interface',scene);
  clear.alpha=0;clear.backFaceCulling=false;water.material=clear;water.metadata={inlandWater:true};water.position.y=2;
  const effect=new SpeedMotionBlur(camera,engine),gl=engine._gl;
  const sample=async level=>{
    for(let i=0;i<1000;i++){
      effect.update(.02,false);effect.updateWaterSurface(.02,level,0,0,0,0,true);scene.render();
      await new Promise(r=>setTimeout(r,10));
      if(i>6&&(level===null||effect.optics.surfaceReady&&effect.optics.ready&&effect.postProcess.isReady()))break;
      if(i===999)throw Error('distant water shader did not become ready');
    }
    scene.render();scene.render();const p=new Uint8Array(4);gl.readPixels(128,128,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error in distant water regression');
    return [...p].slice(0,3);
  };
  try{
    const results=[];
    for(const distance of [200,110,95,80,60,12]){
      land.position.z=distance;water.position.z=distance-3;
      results.push({distance,air:await sample(null),optics:await sample(0)});
    }
    const failures=results.filter(r=>r.distance>=90&&r.optics.some((v,i)=>Math.abs(v-r.air[i])>1));
    if(failures.length)throw Error('Distant water changes when local optics activates: '+JSON.stringify(results));
    const near=results.at(-1);
    if(near.optics[0]>=near.air[0]-10)throw Error('Near-water absorption was lost: '+JSON.stringify(near));
    const counts=()=>[scene.textures.length,scene.postProcesses.length],resources=counts();
    for(let i=0;i<4;i++){await sample(null);await sample(0);}
    if(JSON.stringify(resources)!==JSON.stringify(counts()))throw Error('Reentry leaks optical resources');
    const recovered=await sample(null);
    if(recovered.some((v,i)=>Math.abs(v-near.air[i])>1)||scene.customRenderTargets.length)
      throw Error('Leaving water does not restore the dry render');
    return {results,recovered,resourcesStable:true};
  }finally{effect.dispose();scene.dispose();engine.dispose();}
}

export function verifyGenericCascades(){
  const results=[];
  for(const heading of [0,.7,Math.PI/2,Math.PI])for(const height of [3,10,45]){
    const f={x:310,z:-77,top:height+6,bottom:6,width:14,run:12,heading};
    const g=createCascadeGeometry(f),p=g.positions;
    for(let i=0;i<25;i++){
      const x=(i/24-.5)*f.width;
      if(Math.hypot(p[i*3]-f.x-x*Math.cos(heading),p[i*3+2]-f.z+x*Math.sin(heading))>1e-5)
        throw Error('inlet seam shifted when rotating/reusing a cascade');
      if(Math.abs(p[i*3+1]-f.top-.045)>1e-5)throw Error('inlet water datum mismatch');
    }
    for(let k=(g.curtainVertices-25)*3+1;k<g.curtainVertices*3;k+=3)
      if(p[k]>=f.bottom)throw Error('curtain must enter the receiving pool');
    if(!p.every(Number.isFinite)||g.indices.some(i=>i<0||i>=p.length/3))throw Error('invalid geometry');
    const bed=createCascadeBedGeometry(f),edges=new Map();
    for(let k=0;k<bed.indices.length;k+=3)for(let e=0;e<3;e++){
      const a=bed.indices[k+e],b=bed.indices[k+(e+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':');
      edges.set(key,(edges.get(key)??0)+1);
    }
    if([...edges.values()].some(n=>n!==2))throw Error('open spillway exposes sky below the inlet');
    if(!bed.positions.every(Number.isFinite))throw Error('invalid spillway geometry');
    results.push({height,heading,vertices:p.length/3});
  }
  return results;
}
