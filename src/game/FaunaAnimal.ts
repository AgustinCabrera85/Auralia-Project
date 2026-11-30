import { AnimationGroup, type AssetContainer, type InstantiatedEntries, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader.js';
import { loadGpuAssetContainerAsync } from '../world/GpuAssets';
import type { CharacterShadows } from './CharacterShadows';
import { createHorseJumpClip } from './HorseJumpAnimation';
import { HorseMotion, horseWalkCycle } from './HorseMotion';
import type { TraversalWorld } from './CharacterTraversalController';

export type Species='Caballo_marron'|'Oveja'|'Lagartija'|'Aguila'|'Mariposa';
export const ease=(n:number)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};
export type Point={x:number;y:number;z:number};
export const distanceXZ=(a:{x:number;z:number},b:{x:number;z:number})=>Math.hypot(a.x-b.x,a.z-b.z);

/** Geometry and textures are shared; each animal gets its own skeleton, morphs and clock. */
export class FaunaModels {
  private readonly sources=new Map<Species,Promise<AssetContainer>>();
  constructor(readonly scene:Scene,readonly shadows:CharacterShadows){}
  source(species:Species){
    let model=this.sources.get(species);
    if(!model){
      model=loadGpuAssetContainerAsync('/assets/wildlife/fauna/'+species+'.glb',this.scene,{
        pluginOptions:{gltf:{animationStartMode:GLTFLoaderAnimationStartMode.NONE}}
      });
      this.sources.set(species,model);
      void model.catch(()=>this.sources.delete(species));
    }
    return model;
  }
  dispose(){for(const model of this.sources.values())void model.then(m=>m.dispose(),()=>{});this.sources.clear();}
}

export class Animal {
  readonly root:TransformNode;
  readonly home:Vector3;
  asset?:InstantiatedEntries;
  seat?:TransformNode;
  talon?:TransformNode;
  private groups=new Map<string,AnimationGroup>();
  private current?:AnimationGroup;
  private horseMotion?:HorseMotion;
  private clock=0;
  private loading=false;
  private retryAt=0;
  wanted=false;
  placed=false;
  nextPlacement=0;
  time:number;
  constructor(readonly species:Species,readonly scale:number,x:number,z:number,
    private readonly models:FaunaModels,readonly index=0){
    this.time=index*1.73;
    this.home=new Vector3(x,0,z);
    this.root=new TransformNode('fauna-'+species+'-'+index,models.scene);
    this.root.position.copyFrom(this.home);this.root.setEnabled(false);
  }
  private async load(){
    this.loading=true;
    let instance:InstantiatedEntries|undefined;
    try{
      const source=await this.models.source(this.species);
      if(this.root.isDisposed()||!this.wanted)return;
      instance=source.instantiateModelsToScene(n=>n,false,{doNotInstantiate:true});
      const sceneRoot=instance.rootNodes[0] as TransformNode;
      const nodes=sceneRoot.getChildTransformNodes();
      const joint=(name:string)=>nodes.find(n=>n.name===name);
      this.seat=joint('Anclaje_Jinete');
      this.talon=joint('Garra_Der');
      const torso=this.seat??joint('Pecho')??joint('Torax')??joint('Cola')!;
      const front=joint('Cabeza')!.computeWorldMatrix(true).getTranslation().subtract(torso.computeWorldMatrix(true).getTranslation());
      const facing=new TransformNode('orientacion-'+this.species,this.models.scene);
      facing.rotation.y=-Math.atan2(front.x,front.z);facing.scaling.setAll(this.scale);
      facing.parent=this.root;sceneRoot.parent=facing;
      for(const mesh of sceneRoot.getChildMeshes()){mesh.isPickable=false;mesh.receiveShadows=true;}
      for(const group of instance.animationGroups){group.stop();this.groups.set(group.name,group);}
      const mountedIdle=this.groups.get('Reposo_montado');
      if(this.species==='Caballo_marron'&&mountedIdle){
        this.horseMotion=new HorseMotion(this.root,nodes);
        for(const name of ['Paso','Trote','Galope']){
          const gait=this.groups.get(name);if(gait)this.horseMotion.shapeStride(gait);
        }
        const jump=createHorseJumpClip(mountedIdle,this.root);
        instance.animationGroups.push(jump);this.groups.set(jump.name,jump);
      }
      this.asset=instance;
      if(this.species==='Caballo_marron'||this.species==='Oveja')this.models.shadows.add(this.root);
      this.root.setEnabled(this.wanted&&this.placed);
    }catch(error){
      instance?.dispose();this.retryAt=performance.now()+15000;
      if(!this.root.isDisposed())console.warn('Fauna de Brisalia',this.species,error);
    }finally{this.loading=false;}
  }
  show(wanted:boolean){
    this.wanted=wanted;
    if(wanted&&this.placed&&!this.asset&&!this.loading&&performance.now()>=this.retryAt)void this.load();
    const visible=!!this.asset&&wanted&&this.placed;
    if(this.root.isEnabled()!==visible)this.root.setEnabled(visible);
    return visible;
  }
  get clipProgress(){return this.current?Math.min(1,this.clock/this.current.getLength()):0;}
  get stridePhase(){return this.current?(this.clock/this.current.getLength())%1:0;}
  rest(dt:number,world:TraversalWorld,mounted=false){
    this.animate(mounted?'Reposo_montado':'Reposo',dt);
    this.horseMotion?.stand(world);
  }
  graze(dt:number,world:TraversalWorld){
    this.time+=dt;
    const t=this.time%22;
    if(t>=8){this.rest(dt,world);return;}
    // Give the horse time for several bites or sips between lowering and raising its head.
    const lowered=ease(t/1.65)*ease((8-t)/1.65);
    const progress=lowered*(.36+.045*ease((t-1.65)/4.7));
    this.animate('Pastar',0,false,progress);
    this.horseMotion?.feed(t,world);
  }
  animate(name:string,dt:number,loop=true,progress?:number){
    this.horseMotion?.restore();
    const group=this.groups.get(name);
    if(!group)return false;
    if(this.current!==group){
      this.current?.stop();group.start(loop);group.pause();this.clock=loop?this.index*.13:0;this.current=group;
    }
    const length=group.getLength();
    const advance=this.horseMotion&&name==='Paso'?dt*length/horseWalkCycle:dt;
    this.clock=progress===undefined?this.clock+advance:progress*length;
    const elapsed=this.clock;
    const fraction=loop?(elapsed%length)/length:Math.min(elapsed/length,1);
    group.goToFrame(group.from+(group.to-group.from)*fraction);
    if(name==='Paso'||name==='Trote')this.horseMotion?.stride(name==='Trote',fraction);
    if(name==='Galope')this.horseMotion?.gallop();
    return elapsed>=length;
  }
  dispose(){this.asset?.dispose();this.root.dispose();}
}
