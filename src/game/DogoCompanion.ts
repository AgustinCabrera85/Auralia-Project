import { loadGpuAssetContainerAsync as LoadAssetContainerAsync } from '../world/GpuAssets';
import { AnimationGroup, AssetContainer, Scene, TransformNode, Vector3, type Observer } from '@babylonjs/core';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader.js';
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { DOGO, DOGO_CLIPS, DOGO_FOOT_CHAINS, type DogoActionName } from './DogoCatalog';
import { dogoSwimAnimations } from './DogoSwimAnimations';
import { DogoRunMotion } from './DogoRunMotion';
import { DogoPlayController } from './DogoPlayController';
import { DogoPlayMotion } from './DogoPlayMotion';
import { DogoFollowController, type DogoTarget } from './DogoFollowController';
import { GroundFootPlacement } from './GroundFootPlacement';
import type { TraversalWorld } from './CharacterTraversalController';
import {DogoGait,isDogGait} from './DogoGait';
import {DogoDiscovery,type DogoNose} from './DogoDiscovery';

/** Refined rig; native gait/sniff clips, with compatible swimming cycles. */
export class DogoCompanion {
  readonly follow=new DogoFollowController();
  readonly play=new DogoPlayController();
  readonly actions=new Map<DogoActionName,AnimationGroup>();
  readonly root:TransformNode;
  private back?:TransformNode;
  private backPoint=Vector3.Zero();
  get butterflyPerch():Vector3|null{
    const f=this.follow;
    if(!this.back||!f.visible||f.speed>1.1||f.jumping||f.climb||f.locomotion.startsWith('swim')||this.play.mode!=='none')return null;
    this.back.computeWorldMatrix(true).getTranslationToRef(this.backPoint);
    this.backPoint.y+=.15;return this.backPoint;
  }
  isReady=false;
  failure:string|null=null;
  private asset:AssetContainer|null=null;
  private feet:GroundFootPlacement|null=null;
  private runMotion:DogoRunMotion|null=null;
  private playMotion:DogoPlayMotion|null=null;
  private contactRoot:TransformNode|null=null;
  private disposed=false;
  private active:DogoActionName='Idle';
  private weights=new Map<DogoActionName,number>();
  readonly discovery=new DogoDiscovery();
  private readonly gait=new DogoGait();
  private sampler:Observer<Scene>|null=null;
  private jumpFrame=0;
  barkCount=0;
  barkTime=0;
  private barkCooldown=0;
  private wasGreeting=false;
  private barkContext='';

  constructor(private readonly scene:Scene){
    this.root=new TransformNode('dogo-companion',scene);
    this.root.setEnabled(false);
  }

  async load(url:string=DOGO.model):Promise<void>{
    const asset=await LoadAssetContainerAsync(url,this.scene,{
      pluginOptions:{gltf:{animationStartMode:GLTFLoaderAnimationStartMode.NONE}}
    });
    if(this.disposed){asset.dispose();return;}
    this.asset=asset;
    try{
      for(const group of asset.animationGroups)group.stop();
      for(const [name,clip] of Object.entries(DOGO_CLIPS)){
        // The export includes two bare action duplicates. Prefer each NLA
        // once, so duplicate tracks never fight over the same bones.
        const group=asset.animationGroups.find(g=>g.name===`[RA] A_metarig_${clip}`)??
          asset.animationGroups.find(g=>g.name===`A_metarig_${clip}`);
        if(group)this.actions.set(name as DogoActionName,group);
      }
      const missing=Object.keys(DOGO_CLIPS).filter(name=>!this.actions.has(name as DogoActionName));
      if(missing.length)throw new Error(`Dogo: faltan NLA ${missing.join(', ')}`);
      const model=asset.meshes.find(mesh=>mesh.name==='__root__');
      const body=asset.meshes.find(mesh=>mesh.skeleton&&mesh.getTotalVertices()>0);
      if(!model||!body)throw new Error('Dogo: falta la malla deformable');
      body.computeWorldMatrix(true);
      const bounds=body.getBoundingInfo().boundingBox;
      const height=bounds.maximumWorld.y-bounds.minimumWorld.y;
      // Preserve the loader's handedness conversion and all authored NLA tracks.
      model.scaling.scaleInPlace(DOGO.height/height);
      // The new metarig has 190 bones, beyond smaller uniform palettes.
      for(const skeleton of asset.skeletons)skeleton.useTextureToStoreBoneMatrices=true;
      for(const mesh of asset.meshes){mesh.isPickable=false;mesh.checkCollisions=false;}
      asset.addAllToScene();
      this.contactRoot=new TransformNode('dogo-foot-support',this.scene);
      this.contactRoot.parent=this.root;model.parent=this.contactRoot;
      this.back=asset.transformNodes.find(n=>n.name==='spine.007');
      const missingBones=DOGO_FOOT_CHAINS.flat().filter(name=>!asset.transformNodes.some(n=>n.name===name));
      if(missingBones.length)throw new Error(`Dogo: faltan apoyos ${missingBones.join(', ')}`);
      this.feet=new GroundFootPlacement(this.scene,this.root,this.contactRoot,asset.transformNodes,DOGO_FOOT_CHAINS,.32,
        {plantRadius:.22,stride:index=>this.gait.paw(index)});
      this.runMotion=new DogoRunMotion(this.scene,asset.transformNodes,this.actions.get('Run')!);
      this.playMotion=new DogoPlayMotion(this.scene,this.root,asset.transformNodes,this.actions.get('Tail_Wag')!,this.actions.get('Howl')!);
      // Sample after procedural overrides have been restored and before Babylon
      // mixes the weighted poses. Rendering twice must not advance a footstep.
      this.sampler=this.scene.onBeforeAnimationsObservable.add(()=>{
        for(const [name] of this.weights){
          if(!isDogGait(name)&&name!=='Jump_In_Place')continue;
          const clip=this.actions.get(name)!,phase=isDogGait(name)?this.gait.frame(name):this.jumpFrame;
          clip.goToFrame(clip.from+phase*(clip.to-clip.from),true);
        }
      });
      for(const group of dogoSwimAnimations(this.scene,this.actions.get('Idle')!,this.actions.get('Dig')!)){
        this.actions.set(group.name as DogoActionName,group);asset.animationGroups.push(group);
      }
      this.isReady=true;
      this.animate(0,{Idle:1},1);
    }catch(error){this.failure=String(error);this.dispose();throw error;}
  }

  update(dt:number,target:DogoTarget,world:TraversalWorld,offset:{x:number;z:number},nose?:DogoNose,ownerRoute:TraversalWorld=world):void{
    if(!this.isReady)return;
    const lastRecovery=this.follow.recoveries;
    if(!this.play.update(dt,this.follow,target,world))this.follow.step(dt,target,world,ownerRoute);
    const state=this.follow;
    this.root.setEnabled(state.visible);
    this.root.position.set(state.position.x+offset.x,state.position.y,state.position.z+offset.z);
    this.root.rotation.set(state.pitch,state.heading,state.roll);
    // Shorter stride at this scale: cadence follows actual travel, not the
    // player's input. The original NLA supplies the joint flexion and paw lift.
    const turning=Math.min(.85,state.angularSpeed/1.8);
    const wet=state.locomotion==='swim'||state.locomotion==='swimIdle';
    const greeting=this.play.mode==='greet';
    const previousFind=this.discovery.current;
    const found=this.discovery.update(Math.min(dt,.1),target.context,state.position,
      state.visible&&!state.searching&&!state.jumping&&!state.climb&&!wet&&this.play.mode==='none'?nose:undefined);
    if(previousFind&&!this.discovery.current)this.barkTime=0;
    if(this.barkContext!==target.context||!state.visible){
      this.barkContext=target.context;this.barkTime=0;this.barkCooldown=1;this.wasGreeting=false;
    }
    this.barkTime=Math.max(0,this.barkTime-dt);this.barkCooldown=Math.max(0,this.barkCooldown-dt);
    if(found||state.visible&&!state.climb&&!state.jumping&&this.barkCooldown===0&&(state.searching||greeting&&!this.wasGreeting)){
      this.barkCount++;this.barkTime=2.8;this.barkCooldown=8;
    }
    this.wasGreeting=greeting;
    this.playMotion?.update(dt,this.play,target,world,offset,state,this.barkTime);
    this.feet?.update(dt,state.visible&&!wet&&!state.jumping&&!state.climb&&!this.playMotion?.rearing,world,offset);
    const desired:Partial<Record<DogoActionName,number>>={};
    if(state.jumping)desired.Jump_In_Place=1;
    else if(state.climb)desired.Idle=1;
    else if(wet)desired[state.locomotion==='swim'?'Swim_Forward':'Swim_Idle']=1;
    else if(this.playMotion?.rearing)desired.Idle=1;
    else if(this.play.mode==='chaseTail')desired.Trot=1;
    else if(this.play.mode==='retreat')desired.Walk_Back=1;
    else if(this.discovery.current&&state.speed<.1&&turning<.1)desired.Alert=1;
    else if(state.sniffing)desired.Sniff=1;
    else{
      const walk=Math.max(Math.min(1,state.speed/2),turning);
      const trot=Math.max(0,Math.min(1,(state.speed-3)/3));
      const run=Math.max(0,Math.min(1,(state.speed-8)/5));
      desired.Idle=1-walk;desired.Walk=walk*(1-trot);
      desired.Trot=walk*trot*(1-run);desired.Run=walk*trot*run;
    }
    // Even with no forward travel, a turn advances Walk underneath Idle so
    // planted paws take short steps instead of rotating as a rigid sculpture.
    const cadence=Math.max(state.gaitSpeed,Math.min(3,state.angularSpeed)*.57);
    if(state.recoveries!==lastRecovery){this.gait.phase=0;this.feet?.clearSupport();}
    this.animate(state.recoveries===lastRecovery?dt:0,desired,cadence);
    this.gait.update(Math.min(dt,.1),cadence,this.weights);
    if(state.jumping)this.jumpFrame=state.jumpPhase;
    this.runMotion?.update(dt,state.visible&&!wet&&!state.sniffing?(this.weights.get('Run')??0):0);
  }

  private animate(dt:number,desired:Partial<Record<DogoActionName,number>>,cadence:number):void{
    const blend=dt===0?1:1-Math.exp(-dt*12);
    let largest=-1;
    for(const name of new Set([...this.weights.keys(),...Object.keys(desired) as DogoActionName[]])){
      const group=this.actions.get(name)!;
      const previous=this.weights.get(name)??0;
      const weight=previous+((desired[name]??0)-previous)*blend;
      if(weight<.004){group.stop();this.weights.delete(name);continue;}
      // A swimming dog keeps paddling briskly even while moving slowly.
      const pace=name==='Swim_Forward'?1+Math.min(.3,cadence/45):1;
      const speed=Math.max(.4,Math.min(2.6,pace));
      if(isDogGait(name)||name==='Jump_In_Place'){
        if(!group.isStarted){group.start(true,1);group.pause();}
        group.setWeightForAllAnimatables(weight);this.weights.set(name,weight);
        if(weight>largest){largest=weight;this.active=name;}
        continue;
      }
      if(!group.isStarted)group.start(true,speed);
      group.speedRatio+=(speed-group.speedRatio)*(1-Math.exp(-dt*10));
      group.setWeightForAllAnimatables(weight);this.weights.set(name,weight);
      if(weight>largest){largest=weight;this.active=name;}
    }
  }

  get status(){return {...this.follow.status,ready:this.isReady,failure:this.failure,
    behavior:this.play.mode==='none'?this.follow.status.behavior:this.play.mode,play:this.play.status,playPose:this.playMotion?.status,
    action:this.active,barkCount:this.barkCount,barkTime:this.barkTime,footContact:this.feet?.status,animationWeights:Object.fromEntries(this.weights),sniffWeight:this.weights.get('Sniff')??0,
    registeredActions:[...this.actions.keys()],
    activeClips:[...this.actions.entries()].filter(([,a])=>a.isStarted).map(([name])=>name)};}

  dispose():void{
    this.disposed=true;this.isReady=false;
    if(this.sampler)this.scene.onBeforeAnimationsObservable.remove(this.sampler);
    this.feet?.dispose();this.feet=null;
    this.playMotion?.dispose();this.playMotion=null;
    this.runMotion?.dispose();this.runMotion=null;
    this.asset?.dispose();this.asset=null;this.actions.clear();
    this.root.dispose();this.weights.clear();
  }
}
