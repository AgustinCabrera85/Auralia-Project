import {Engine,Scene,FreeCamera,Vector3,Color4,ImageProcessingConfiguration} from '@babylonjs/core';
import {IgneousRealm} from '../src/world/IgneousRealm.ts';
import {RockColliderSystem} from '../src/world/RockColliderSystem.ts';

const status=document.querySelector('#status'),canvas=document.querySelector('canvas');
const fail=error=>{status.textContent='ERROR: '+String(error);document.body.dataset.ready='false';};
window.addEventListener('error',e=>fail(e.message));window.addEventListener('unhandledrejection',e=>fail(e.reason));
const engine=new Engine(canvas,true,{preserveDrawingBuffer:true}),scene=new Scene(engine);
scene.clearColor=new Color4(.025,.018,.014,1);
scene.imageProcessingConfiguration.toneMappingEnabled=true;
scene.imageProcessingConfiguration.toneMappingType=ImageProcessingConfiguration.TONEMAPPING_ACES;
const camera=new FreeCamera('lava-review',new Vector3(0,-600,0),scene);camera.minZ=.05;camera.maxZ=2000;
camera.fov=.8;camera.attachControl(canvas,true);
const realm=new IgneousRealm(scene,new RockColliderSystem(()=>undefined));
engine.runRenderLoop(()=>scene.render());
try{
 await realm.load();realm.setActive(true);
 for(const material of new Set(realm.meshes.map(m=>m.material)))if(material)material.onError=(_effect,error)=>fail(error);
 const views={near:[[48,4,-.2],[53.5,5,-6]],side:[[50,4,3],[53.5,4,-6]],
  wide:[[37,-2,9],[53,-8,-6]],narrow:[[13,-5,105],[8,-5,101]]};
 const view=id=>{const [eye,target]=views[id]??views.near;camera.position.copyFrom(realm.point(eye));camera.setTarget(realm.point(target));};
 view(new URLSearchParams(location.search).get('view')??'near');
 for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>view(button.dataset.view);
 await scene.whenReadyAsync();
 const falls=realm.meshes.filter(m=>m.metadata?.lavaFallVolume);
 status.textContent=`Lava · ${falls.length} tramos con volumen · ${falls.reduce((s,m)=>s+m.getTotalIndices()/3,0)} triángulos`;
 document.body.dataset.ready='true';window.lavaReview={realm,scene,engine,camera,view};
}catch(error){fail(error);}
