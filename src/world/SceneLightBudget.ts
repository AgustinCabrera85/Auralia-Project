import { PBRMaterial, StandardMaterial, type Light, type Material, type Scene } from '@babylonjs/core';
import { registerGLTFExtension } from '@babylonjs/loaders/glTF/2.0/glTFLoaderExtensionRegistry.js';
import { shareTextureSourceBuffers } from './SharedTextureBuffers';

const scenes=new WeakSet<Scene>();
const budgets=new WeakMap<Material,number>();
const guarded=new WeakSet<Material>();
const imports=new WeakMap<Scene,number>();
type LitMaterial=PBRMaterial|StandardMaterial;
const lit=(material:Material):material is LitMaterial=>
  material instanceof PBRMaterial||material instanceof StandardMaterial;

/** Babylon Light.setEnabled rescans scene meshes even for an unchanged value.
 * Compare the local flag; parent changes already resync inherited light state. */
export function setLightEnabled(light:Light,enabled:boolean):void {
  if(light.isEnabled(false)!==enabled)light.setEnabled(enabled);
}

/** Declare the lights a surface can receive, independently of total scene lights. */
export function setMaterialLightBudget(material:Material,lights:number):void {
  if(!lit(material))return;
  const budget=Math.max(1,Math.floor(lights));
  budgets.set(material,budget);
  if(material.maxSimultaneousLights!==budget)material.maxSimultaneousLights=budget;
}

// Babylon 9.32 assigns max(current, scene.lights.length) to every scene
// material at the end of each glTF import. Each changed setter scans every
// submesh, even if the next callback immediately restores the original limit.
// Filter that automatic promotion on our own materials, keeping Babylon's
// original accessors for real changes, including explicitly requested budgets.
function guardImportLightBudget(material:Material):void {
  if(!lit(material)||guarded.has(material))return;
  let owner:object|null=Object.getPrototypeOf(material);
  while(owner&&!Object.hasOwn(owner,'maxSimultaneousLights'))owner=Object.getPrototypeOf(owner);
  const accessor=owner&&Object.getOwnPropertyDescriptor(owner,'maxSimultaneousLights');
  if(!accessor?.get||!accessor.set)return;
  const read=accessor.get,write=accessor.set;
  Object.defineProperty(material,'maxSimultaneousLights',{
    configurable:true,enumerable:accessor.enumerable,get:read,
    set(this:LitMaterial,value:number){
      const scene=this.getScene();
      if(imports.has(scene)&&value===scene.lights.length&&value>read.call(this)&&value!==(budgets.get(this)??4))return;
      write.call(this,value);
    }
  });
  guarded.add(material);
}

registerGLTFExtension('AURALIA_scene_light_budget',false,loader=>{
  let activeScene:Scene|null=null;
  const finish=()=>{
    if(!activeScene)return;
    const count=imports.get(activeScene)!-1;
    if(count)imports.set(activeScene,count);else imports.delete(activeScene);
    activeScene=null;
  };
  return {name:'AURALIA_scene_light_budget',enabled:true,
    onLoading(){
      const scene=loader.babylonScene;
      if(!scenes.has(scene))return;
      activeScene=scene;imports.set(scene,(imports.get(scene)??0)+1);
      for(const material of scene.materials)guardImportLightBudget(material);
    },
    onReady(){
      if(!activeScene)return;
      try{
        shareTextureSourceBuffers(activeScene.textures);
        for(const material of activeScene.materials)if(lit(material)){
          const budget=budgets.get(material)??4;
          if(material.maxSimultaneousLights!==budget)material.maxSimultaneousLights=budget;
        }
      }finally{finish();}
    },
    dispose:finish
  };
});

export function installSceneLightBudget(scene:Scene):void {
  if(scenes.has(scene))return;
  scenes.add(scene);
  scene.onNewMaterialAddedObservable.add(guardImportLightBudget);
  scene.onDisposeObservable.addOnce(()=>scenes.delete(scene));
}
