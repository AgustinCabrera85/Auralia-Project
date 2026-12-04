import { importGpuMeshAsync as ImportMeshAsync } from '../world/GpuAssets';
import {
  AnimationGroup, Matrix, Mesh, MorphTarget, Quaternion, Scene, TransformNode, Vector3,
  type MorphTargetManager, type Observer, type AssetContainer
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader.js';
import { TRAVERSAL, type LocomotionMode } from './traversalRules';
import { GroundFootPlacement } from './GroundFootPlacement';
import { SantiRiderPose } from './SantiRiderPose';
import { SantiFlamePose } from './SantiFlamePose';
import {CarriedLantern} from './CarriedLantern';
import type { TraversalWorld } from './CharacterTraversalController';
import type { EquipmentId } from '../domain/types';
import type { SwordLevel } from '../domain/brisaliaSword';
import { BrisaliaSwordVisual, BRISALIA_SWORD_DEFAULT_POSITION_CM,
  BRISALIA_SWORD_DEFAULT_ROTATION_DEG } from './BrisaliaSwordVisual';
import type { AssetPlacementDebug } from './AssetPlacementDebug';
import type { AbilityAnimation } from '../domain/abilities/types';
import {
  SANTI_COMBAT, SANTI_EXPRESSIONS, SANTI_LOCOMOTION, SANTI_NLA_ACTIONS,
  combatCombo, type SantiActionName, type SantiExpressionName
} from './SantiCatalog';

const MODEL_PATH='/assets/characters/santi/Santi_NLA_SK_Opt.glb';
const BLEND_SECONDS=.18;
const COMBAT_BLEND_SECONDS=.09;
const LEVEL_DROP_FOR_FALL=1.5;
const LEVEL_JUMP_APEX_SECONDS=TRAVERSAL.initialJumpSpeed/TRAVERSAL.gravity;
const LANDING_RECOVERY_SECONDS=.7;
const LANDING_APPROACH_METERS=1.3;
const HARD_LANDING_APPROACH=37/152;
const HARD_LANDING_CONTACT=45/152;
const FALL_ROLL_APPROACH=3/55;
const BLINK_KEYS=['SF_AU45_Blink_L','SF_AU45_Blink_R'] as const;
// Keep the eyelid targets in the shader from the first frame. A zero influence
// removes them from Babylon's active set and recompiles the whole body material.
const BLINK_IDLE_INFLUENCE=1e-6;
const SLOPE_SLIDE_START=.22;
const SLOPE_SLIDE_HOLD=.45;
const SLOPE_SLIDE_SECONDS=.7;
const SLOPE_SLIDE_GRACE=.12;
const MAX_SLIDE_PITCH=75*Math.PI/180;
const MAX_GROUND_PITCH=65*Math.PI/180;
const SWORD_RUN_FOREARM_TWIST=60*Math.PI/180;
// The source Jumping clip crouches for frames 1-12; frame 25 is airborne.
const STANDING_JUMP_TAKEOFF=13/54;
const STANDING_JUMP_HOVER=25/54;
// Only the airborne kick: omit its ground wind-up and its ground recovery.
const SPIN_JUMP_FROM=.4;
const SPIN_JUMP_TO=.65;
const SPIN_JUMP_IMPACT=.54;
// At the raised kick's impact the source foot points 66 degrees left. Continue
// the source's negative yaw by 294 degrees, then complete that same full turn.
const SPIN_IMPACT_TURN=(66-360)*Math.PI/180;
const SPIN_FULL_TURN=-Math.PI*2;
const HIGH_FALL_ROLL_DROP=8;
const FALL_ROLL_CONTACT=9/55;
const IN_PLACE_ACTIONS=new Set<SantiActionName>([
  SANTI_LOCOMOTION.jump,SANTI_LOCOMOTION.runningJump,SANTI_LOCOMOTION.landing,
  ...SANTI_COMBAT.attacks,SANTI_COMBAT.sweep,SANTI_COMBAT.roll,
  SANTI_COMBAT.highFallRoll,
  'Sword And Shield Casting','Sword And Shield Power Up'
]);
const LOCKED_ACTIONS=new Set<SantiActionName>([
  ...SANTI_COMBAT.attacks,SANTI_COMBAT.sweep,SANTI_COMBAT.roll,SANTI_COMBAT.highFallRoll
]);
const TRAVERSAL_LOOPS=new Set<SantiActionName>([
  SANTI_LOCOMOTION.swim,
  SANTI_LOCOMOTION.uphillWalk,SANTI_LOCOMOTION.uphillRun,SANTI_LOCOMOTION.climb,
  SANTI_LOCOMOTION.hanging,SANTI_LOCOMOTION.shimmyLeft,SANTI_LOCOMOTION.shimmyRight,
  SANTI_LOCOMOTION.mantle,'Climbing','Climbing To Top'
]);
const WALL_ACTIONS=new Set<SantiActionName>([
  SANTI_LOCOMOTION.climb,SANTI_LOCOMOTION.hanging,SANTI_LOCOMOTION.shimmyLeft,
  SANTI_LOCOMOTION.shimmyRight,SANTI_LOCOMOTION.mantle,'Climbing','Climbing To Top'
]);
type ClimbContact={pointX:number;pointY:number;pointZ:number;
  normalX:number;normalY:number;normalZ:number};

export type SantiMotion={
  mode:LocomotionMode;
  moving:boolean;
  movementIntent?:boolean;
  run:boolean;
  sprint:boolean;
  backward:boolean;
  groundGrade?:number;
  swimPitch?:number;
  sliding?:boolean;
  slideGrade?:number;
  onStairs?:boolean;
  descending?:boolean;
  groundDistance?:number|null;
  climbVertical?:number;
  climbSide?:number;
  mantleProgress?:number;
  climbContact?:ClimbContact|null;
  feetY:number;
  takeoffY?:number;
  jumpStarted:boolean;
  doubleJumpStarted:boolean;
  airKickStarted?:boolean;
};
export type SantiLanding={kind:'standing'|'highFallRoll';duration:number};

/** Visual character only. WorldView keeps ownership of movement and collisions. */
export class SantiCharacter {
  private special:AnimationGroup|null=null;
  private readonly abilityClips=new Map<string,AnimationGroup>();
  readonly actions=new Map<SantiActionName,AnimationGroup>();
  readonly shapeKeys=new Map<string,MorphTarget[]>();
  private readonly morphBudgets=new Map<MorphTargetManager,number>();
  private loaded:Awaited<ReturnType<typeof ImportMeshAsync>>|null=null;
  private active:AnimationGroup|null=null;
  private fading:AnimationGroup|null=null;
  private blend=1;
  private blendSeconds=BLEND_SECONDS;
  private combat:{equipment:EquipmentId;step:number;elapsed:number;
    duration:number;queued:boolean;serial:number}|null=null;
  private combatSerial=0;
  private airborneStartY=0;
  private airbornePeakY=0;
  private jumpInProgress=false;
  private jumpWasRunning=false;
  private jumpWasSprinting=false;
  private jumpElapsed=0;
  private airKickInProgress=false;
  private airKickAnimation:AnimationGroup|null=null;
  private visualOrientation:TransformNode|null=null;
  private slopeOrientation:TransformNode|null=null;
  private riderPose?:SantiRiderPose;
  private slideGrace=0;
  private slideGrade=0;
  private slideSeconds=0;
  private slidingVisual=false;
  private slideWorld:TraversalWorld|null=null;
  private slideOffset={x:0,z:0};
  private slideContactDt=0;
  private slideFeet:TransformNode[]=[];
  private feet:GroundFootPlacement|null=null;
  private idleFeet:{foot:TransformNode;toe:TransformNode;side:number}[]=[];
  private idleShoulders:TransformNode[]=[];
  private contactRoot:TransformNode|null=null;
  private landingApproach:'normal'|'highFall'|null=null;
  private climbContact:ClimbContact|null=null;
  private hangingContact=false;
  private contactObserver:Observer<Scene>|null=null;
  private contactHands:TransformNode[]=[];
  private flamePose:SantiFlamePose|null=null;
  private swordVisual:BrisaliaSwordVisual|null=null;
  private swordHand:TransformNode|null=null;
  private lantern:CarriedLantern|null=null;
  private swordRunWristWeight=0;
  private lastSwordWristBase:Quaternion|null=null;
  private lastSwordWristApplied:Quaternion|null=null;
  private desiredSwordLevel:SwordLevel=0;
  private samplingSpin=false;
  private previousMode:LocomotionMode='grounded';
  private landingRecoverySeconds=0;
  private overrideSeconds=0;
  private actionLockSeconds=0;
  private debugPanel:HTMLDivElement|null=null;
  private unregisterSwordPlacement:(()=>void)|null=null;
  private disposed=false;
  private blinkTime=-(2.6+Math.random()*3.6);
  private blinkWeight=0;
  private repeatBlink=false;
  private readonly eyelidBase=new Map<string,number>();
  isReady=false;
  /** Sample after the rig and grip have evaluated, before this frame is drawn. */
  onAbilityPose:(()=>void)|null=null;

  constructor(private readonly scene:Scene,private readonly parent:TransformNode,
    private readonly modelPath=MODEL_PATH,
    private readonly assetPlacement:AssetPlacementDebug|null=null){}

  async load():Promise<boolean>{
    const result=await ImportMeshAsync(this.modelPath,this.scene,{
      pluginOptions:{gltf:{
        // Keep every facial target available, but only process nonzero weights.
        // The loader default pins all 52 targets into every character shader.
        useMaxMorphTargetInfluencers:false,
        animationStartMode:GLTFLoaderAnimationStartMode.NONE,
        onMeshLoaded:mesh=>{
          // Configure before the loader fills/unfreezes the targets, avoiding
          // a full atlas allocation even temporarily during initial loading.
          if(mesh.morphTargetManager)mesh.morphTargetManager.useTextureToStoreTargets=false;
        }
      }}
    });
    if(this.disposed){this.disposeResult(result);return false;}
    const root=result.meshes.find(mesh=>mesh.name==='__root__');
    const body=result.meshes.find(mesh=>mesh.name==='Santi_Mesh_primitive0');
    if(!root||!body){this.disposeResult(result);throw new Error('Santi GLB: root or body mesh missing');}
    body.computeWorldMatrix(true);
    const bounds=body.getBoundingInfo().boundingBox;
    const height=bounds.maximumWorld.y-bounds.minimumWorld.y;
    if(!Number.isFinite(height)||height<=0){
      this.disposeResult(result);throw new Error('Santi GLB: invalid visual height');
    }
    root.parent=this.parent;
    // Keep Babylon's handedness conversion (negative Z on __root__).
    root.scaling.scaleInPlace(TRAVERSAL.playerHeight/height);
    for(const mesh of result.meshes){
      mesh.isPickable=false;
      mesh.checkCollisions=false;
      // Skinned poses move beyond the bind-pose bounds (especially shirt/face).
      // The followed player is a handful of meshes; keep their render selection
      // stable instead of skinning every vertex on the CPU to rebuild bounds.
      if(mesh.getTotalVertices()>0)mesh.alwaysSelectAsActiveMesh=true;
      const manager=mesh.morphTargetManager;
      if(!manager||!(mesh instanceof Mesh))continue;
      const channels=Number(manager.hasPositions)+Number(manager.hasNormals)+
        Number(manager.hasTangents)+Number(manager.hasUVs)+Number(manager.hasUV2s)+Number(manager.hasColors);
      const available=this.scene.getEngine().getCaps().maxVertexAttribs-mesh.getVerticesDataKinds().length;
      const budget=Math.max(0,Math.min(4,Math.floor(available/Math.max(1,channels))));
      this.morphBudgets.set(manager,Math.min(this.morphBudgets.get(manager)??budget,budget));
      for(let i=0;i<manager.numTargets;i++){
        const target=manager.getTarget(i);
        const list=this.shapeKeys.get(target.name)??[];
        list.push(target);this.shapeKeys.set(target.name,list);
      }
    }
    for(const name of BLINK_KEYS)for(const target of this.shapeKeys.get(name)??[])
      target.influence=BLINK_IDLE_INFLUENCE;
    this.syncMorphStorage();
    const groups=new Map(result.animationGroups.map(group=>[group.name,group]));
    const restHips=groups.get(SANTI_LOCOMOTION.idle)?.targetedAnimations.find(track=>
      track.target.name==='mixamorig:Hips'&&track.animation.targetProperty==='position')
      ?.animation.getKeys()[0]?.value as Vector3|undefined;
    // The glTF loader may auto-start its first group before returning it.
    for(const group of result.animationGroups)group.stop();
    for(const name of SANTI_NLA_ACTIONS){
      const group=groups.get(name);
      if(!group){this.disposeResult(result);throw new Error(`Santi GLB: missing NLA action ${name}`);}
      // Keep facial expressions independent of skeletal actions if a future
      // export includes morph-weight tracks.
      for(const track of [...group.targetedAnimations])
        if(track.target instanceof MorphTarget)
          group.removeTargetedAnimation(track.animation);
      if(IN_PLACE_ACTIONS.has(name)){
        // Physics owns jump and slide travel. The slide's root translation is
        // removed; other attacks and rolls retain their authored crouch.
        const isJump=name===SANTI_LOCOMOTION.jump||
          name===SANTI_LOCOMOTION.runningJump;
        for(const track of group.targetedAnimations){
          if(track.target.name!=='mixamorig:Hips'||
            track.animation.targetProperty!=='position')continue;
          const keys=track.animation.getKeys();
          if(!keys.length)continue;
          const origin=keys[0].value as Vector3;
          const anchor=name===SANTI_LOCOMOTION.landing?restHips??origin:origin;
          track.animation.setKeys(keys.map(key=>{
            const value=key.value as Vector3;
            return {...key,value:isJump||name===SANTI_COMBAT.sweep?origin.clone():
              new Vector3(anchor.x,anchor.y,value.z)};
          }));
        }
      }
      if(TRAVERSAL_LOOPS.has(name)){
        for(const track of group.targetedAnimations){
          if(track.target.name!=='mixamorig:Hips'||track.animation.targetProperty!=='position')continue;
          const keys=track.animation.getKeys();
          if(keys.length<2)continue;
          const first=keys[0],last=keys[keys.length-1];
          const start=first.value as Vector3,end=last.value as Vector3;
          // Remove authored travel, retaining cyclic weight shifts. Physics
          // supplies ascent and shimmy, so NLA loops cannot drift or climb twice.
          track.animation.setKeys(keys.map(key=>{
            // These clips have non-linear root travel as well as net travel.
            // Lock the pelvis to one shared anchor: physics supplies the ascent,
            // while the skeletal poses supply all hand/leg movement.
            if(WALL_ACTIONS.has(name))return {...key,value:(restHips??start).clone()};
            const t=(key.frame-first.frame)/Math.max(.001,last.frame-first.frame);
            const value=(key.value as Vector3).subtract(end.subtract(start).scale(t));
            return {...key,value};
          }));
        }
      }
      if(name===SANTI_LOCOMOTION.climb){
        // This NLA was authored facing the opposite way. Correct its pelvis
        // yaw in source Z-up space so blends to hanging/shimmy face the wall.
        const turn=Quaternion.RotationAxis(new Vector3(0,0,1),Math.PI);
        for(const track of group.targetedAnimations){
          if(track.target.name==='mixamorig:Hips'&&track.animation.targetProperty==='rotationQuaternion')
            track.animation.setKeys(track.animation.getKeys().map(key=>
              ({...key,value:turn.multiply(key.value as Quaternion)})));
        }
      }
      this.actions.set(name,group);
    }
    // A separate clip keeps the ground attack's vertical crouch intact while
    // the airborne version leaves all displacement to the traversal physics.
    this.airKickAnimation=this.actions.get(SANTI_COMBAT.airKick)!
      .clone('Santi Air Kick',undefined,true,true);
    for(const track of this.airKickAnimation.targetedAnimations){
      if(track.target.name!=='mixamorig:Hips'||
        track.animation.targetProperty!=='position')continue;
      const keys=track.animation.getKeys();
      if(keys.length){
        const origin=keys[0].value as Vector3;
        track.animation.setKeys(keys.map(key=>({...key,value:origin.clone()})));
      }
    }
    this.visualOrientation=new TransformNode('santi-spin-orientation',this.scene);
    this.slopeOrientation=new TransformNode('santi-slope-orientation',this.scene);
    this.riderPose=new SantiRiderPose(this.scene,this.parent,result.transformNodes);
    this.slopeOrientation.parent=this.riderPose.pivot;
    this.visualOrientation.parent=this.slopeOrientation;
    this.contactRoot=new TransformNode('santi-foot-support',this.scene);
    this.contactRoot.parent=this.visualOrientation;root.parent=this.contactRoot;
    this.feet=new GroundFootPlacement(this.scene,this.parent,this.contactRoot,result.transformNodes,
      [['mixamorig:LeftUpLeg','mixamorig:LeftLeg','mixamorig:LeftFoot',-1],
       ['mixamorig:RightUpLeg','mixamorig:RightLeg','mixamorig:RightFoot',1]],.55);
    this.contactHands=result.transformNodes.filter(node=>
      node.name==='mixamorig:LeftHand'||node.name==='mixamorig:RightHand');
    this.flamePose=new SantiFlamePose(this.scene,this.parent,result.transformNodes);
    const swordHand=this.contactHands.find(node=>node.name==='mixamorig:RightHand');
    this.swordHand=swordHand??null;
    if(swordHand){
      this.swordVisual=new BrisaliaSwordVisual(this.scene,swordHand);
      const sword=this.swordVisual;
      if(this.assetPlacement)this.unregisterSwordPlacement=this.assetPlacement.register({
        id:'santi.brisaliaSword',label:'Espada del Bosque Encantado',
        axesLabel:'ejes locales de la mano',positionRangeCm:30,
        defaults:{positionCm:[...BRISALIA_SWORD_DEFAULT_POSITION_CM],
          rotationDeg:[...BRISALIA_SWORD_DEFAULT_ROTATION_DEG]},
        read:()=>{
          const offset=sword.offsetMeters,rotation=sword.rotationDegrees;
          return {positionCm:[offset.x*100,offset.y*100,offset.z*100],
            rotationDeg:[rotation.x,rotation.y,rotation.z]};
        },
        apply:pose=>{
          sword.setOffsetMeters(...pose.positionCm.map(value=>value/100) as [number,number,number]);
          sword.setRotationDegrees(...pose.rotationDeg);
        }
      });
      this.swordVisual.setLevel(this.desiredSwordLevel);
    }
    this.slideFeet=result.transformNodes.filter(node=>
      node.name==='mixamorig:LeftFoot'||node.name==='mixamorig:RightFoot');
    this.idleFeet=['Left','Right'].flatMap((side,i)=>{
      const foot=result.transformNodes.find(n=>n.name===`mixamorig:${side}Foot`);
      const toe=result.transformNodes.find(n=>n.name===`mixamorig:${side}ToeBase`);
      return foot&&toe?[{foot,toe,side:i===0?-1:1}]:[];
    });
    this.idleShoulders=['Left','Right'].flatMap(side=>{
      const node=result.transformNodes.find(n=>n.name===`mixamorig:${side}Shoulder`);return node?[node]:[];
    });
    this.contactObserver=this.scene.onAfterAnimationsObservable.add(()=>{
      if(this.riderPose?.seat){this.riderPose.apply();return;}
      this.alignClimbContact();this.alignSlideContact();
      this.alignIdleAnkle();
      this.alignSwordRunWrist();
      this.swordVisual?.applyGrip();
      this.flamePose?.apply();
      this.onAbilityPose?.();
    });
    this.loaded=result;
    this.isReady=true;
    this.setExpression('SF_01_FELIZ_SonrisaNatural',.22);
    this.transition(SANTI_LOCOMOTION.idle,true);
    if(new URLSearchParams(window.location.search).has('santiDebug'))this.createDebugPanel();
    return true;
  }

  updateGroundContact(dt:number,grounded:boolean,world:TraversalWorld,offset:{x:number;z:number}):void{
    this.feet?.update(dt,grounded&&!this.special&&!this.combat&&this.overrideSeconds<=0&&
      (this.actionLockSeconds<=0||this.landingRecoverySeconds>0),world,offset);
    this.slideWorld=this.slidingVisual?world:null;
    this.slideOffset=offset;
    this.slideContactDt=Math.max(0,Math.min(dt,.1));
  }
  setRiderSeat(seat:TransformNode|undefined,weight:number,side=-1,jumpWeight=0,footing?:Vector3,gait?:{bounce:number;lean:number}):void{
    if(!this.riderPose)return;
    this.riderPose.seat=seat;this.riderPose.weight=weight;this.riderPose.side=side;
    this.riderPose.jumpWeight=jumpWeight;this.riderPose.footing=footing;
    this.riderPose.gait=gait;
  }
  get footContact(){return this.feet?.status;}
  get renderMeshes(){return this.loaded?.meshes;}

  /** The idle clip turns its leading shoe inward. Correct only that ankle,
   * following the visible torso heading and the idle blend, before ground IK. */
  private alignIdleAnkle():void{
    if(this.previousMode!=='grounded'||this.special||this.combat||this.overrideSeconds>0)return;
    const idle=this.actions.get(SANTI_LOCOMOTION.idle);
    const weight=this.active===idle?this.blend:this.fading===idle?1-this.blend:0;
    if(weight<=0||this.idleFeet.length!==2||this.idleShoulders.length!==2)return;
    for(const node of [...this.idleShoulders,...this.idleFeet.map(f=>f.foot)])node.computeWorldMatrix(true);
    const right=this.idleShoulders[1].absolutePosition.subtract(this.idleShoulders[0].absolutePosition);
    const forward=new Vector3(-right.z,0,right.x).normalize();
    if(forward.lengthSquared()<.5)return;
    for(let i=0;i<2;i++){
      const {foot,toe,side}=this.idleFeet[i],other=this.idleFeet[1-i].foot;
      const lead=Vector3.Dot(foot.absolutePosition.subtract(other.absolutePosition),forward);
      if(lead<=0)continue;
      toe.computeWorldMatrix(true);
      const heading=toe.absolutePosition.subtract(foot.absolutePosition);heading.y=0;
      if(heading.lengthSquared()<1e-8)continue;heading.normalize();
      const angle=Math.atan2(forward.z*heading.x-forward.x*heading.z,Vector3.Dot(forward,heading));
      if(-side*angle<=0)continue; // retain a natural outward stance
      const turn=-angle*weight*Math.min(1,lead/.25);
      const desired=Vector3.TransformCoordinates(heading,Matrix.RotationY(turn));
      const inverse=Matrix.Invert(foot.getWorldMatrix()),a=Vector3.TransformNormal(heading,inverse).normalize(),b=Vector3.TransformNormal(desired,inverse).normalize();
      const axis=Vector3.Cross(a,b);if(axis.lengthSquared()<1e-10)continue;
      foot.rotationQuaternion!.multiplyInPlace(Quaternion.RotationAxis(axis.normalize(),Math.acos(Math.max(-1,Math.min(1,Vector3.Dot(a,b))))));
      foot.computeWorldMatrix(true);
    }
  }

  prepareSword(level:Exclude<SwordLevel,0>):void{
    void this.swordVisual?.preload(level);
  }

  get carriedLight(){return this.lantern?.light.isEnabled()?this.lantern.light:null;}
  get carriedPalaceLight(){return this.lantern?.palaceLight.isEnabled()?this.lantern.palaceLight:null;}
  setLanternEquipped(equipped:boolean):void{
    if(equipped&&this.swordHand&&!this.lantern){
      this.lantern=new CarriedLantern(this.scene,this.swordHand,this.parent,()=>
        (this.previousMode==='grounded'||this.previousMode==='airborne')&&
        !this.riderPose?.seat&&!this.special&&!this.combat&&!this.airKickInProgress&&
        !this.slidingVisual&&this.overrideSeconds<=0);
    }
    this.lantern?.equip(equipped&&this.parent.isEnabled());
  }

  setSwordLevel(level:SwordLevel):void{
    if(level===this.desiredSwordLevel)return;
    this.desiredSwordLevel=level;
    if(level===0)this.swordRunWristWeight=0;
    this.swordVisual?.setLevel(level);
  }

  /** Twist around the forearm so the blade clears the body without bending the wrist. */
  private alignSwordRunWrist():void{
    const wrist=this.swordHand?.rotationQuaternion;
    if(!wrist)return;
    const stillApplied=this.lastSwordWristApplied&&this.lastSwordWristBase&&
      Math.abs(Quaternion.Dot(wrist,this.lastSwordWristApplied))>.999999;
    const base=stillApplied?this.lastSwordWristBase!.clone():wrist.clone();
    if(this.swordRunWristWeight<1e-4){
      if(stillApplied){wrist.copyFrom(base);this.swordHand!.markAsDirty('rotationQuaternion');}
      this.lastSwordWristBase=null;this.lastSwordWristApplied=null;
      return;
    }
    // The hand offset is the elbow-to-wrist axis in the forearm's local space.
    // Apply the turn before the animated wrist pose to preserve its bend.
    const axis=this.swordHand!.position.clone().normalize();
    const turn=Quaternion.RotationAxis(axis,
      SWORD_RUN_FOREARM_TWIST*this.swordRunWristWeight);
    wrist.copyFrom(turn.multiply(base));
    this.swordHand!.markAsDirty('rotationQuaternion');
    this.lastSwordWristBase=base;
    this.lastSwordWristApplied=wrist.clone();
  }

  get actionNames():readonly SantiActionName[]{return SANTI_NLA_ACTIONS;}
  get expressionNames():readonly SantiExpressionName[]{return SANTI_EXPRESSIONS;}

  /** Align the supporting hand after animation sampling, without moving the
   * collider or allocating another skeleton/IK solver. The inward hand stays
   * just outside the wall while the other hand is free to reach. */
  private alignClimbContact():void{
    const node=this.slopeOrientation,wall=this.climbContact;
    if(!node||!wall||this.contactHands.length!==2)return;
    let distance=Infinity,handY=0;
    for(const hand of this.contactHands){
      hand.computeWorldMatrix(true);
      const p=hand.getAbsolutePosition();
      handY+=p.y/this.contactHands.length;
      distance=Math.min(distance,(p.x-wall.pointX)*wall.normalX+
        (p.y-wall.pointY)*wall.normalY+(p.z-wall.pointZ)*wall.normalZ);
    }
    const horizontal=Math.hypot(wall.normalX,wall.normalZ);
    if(horizontal>.5&&Number.isFinite(distance))
      node.position.z=Math.max(-1.3,Math.min(1.3,node.position.z+(distance-.12)/horizontal));
    if(this.hangingContact)node.position.y=Math.max(-1,Math.min(1,node.position.y+wall.pointY+.04-handY));
  }

  private alignSlideContact():void{
    const node=this.slopeOrientation,world=this.slideWorld;
    if(!node||!world||this.slideFeet.length!==2)return;
    let gap=Infinity;
    for(const foot of this.slideFeet){
      foot.computeWorldMatrix(true);
      const p=foot.absolutePosition;
      const terrain=world.fallbackHeight(p.x-this.slideOffset.x,p.z-this.slideOffset.z);
      if(Number.isFinite(terrain))gap=Math.min(gap,p.y-terrain);
    }
    if(!Number.isFinite(gap))return;
    // The slide NLA raises the ankles far above its root. Support the lower
    // foot on the actual slope while leaving traversal ownership of position.
    const desired=Math.max(-TRAVERSAL.playerHeight,Math.min(.25,
      node.position.y+.09-gap));
    node.position.y+=(desired-node.position.y)*
      (1-Math.exp(-this.slideContactDt*25));
    node.computeWorldMatrix(true);
  }

  setShapeKey(name:string,influence:number):boolean{
    const targets=this.shapeKeys.get(name);
    if(!targets)return false;
    let value=Math.max(0,Math.min(1,influence));
    if(BLINK_KEYS.includes(name as typeof BLINK_KEYS[number])){
      this.eyelidBase.set(name,value);
      value=Math.max(value,this.blinkWeight,BLINK_IDLE_INFLUENCE);
    }
    for(const target of targets)target.influence=value;
    this.syncMorphStorage();
    return true;
  }

  /** Facial overlay: NLA groups keep sole ownership of skeletal movement. */
  private updateBlink(dt:number):void{
    // A suspended tab must not replay a queue of missed blinks on return.
    this.blinkTime+=Math.max(0,Math.min(dt,.1));
    if(this.blinkTime>=.24){
      const repeat=!this.repeatBlink&&Math.random()<.12;
      this.repeatBlink=repeat;
      this.blinkTime=repeat?-.16:-(2.6+Math.random()*3.6);
    }
    const t=this.blinkTime;
    const ramp=t<0?0:t<.075?t/.075:t<.105?1:1-(t-.105)/.135;
    const v=Math.max(0,Math.min(1,ramp)),weight=v*v*(3-2*v);
    if(weight===this.blinkWeight)return;
    this.blinkWeight=weight;
    for(const name of BLINK_KEYS)for(const target of this.shapeKeys.get(name)??[])
      target.influence=Math.max(this.eyelidBase.get(name)??0,weight,BLINK_IDLE_INFLUENCE);
    this.syncMorphStorage();
  }

  private syncMorphStorage():void{
    for(const [manager,budget] of this.morphBudgets){
      let active=0;
      for(let i=0;i<manager.numTargets;i++)
        if(manager.getTarget(i).influence!==0)active++;
      // The eyelids stay active so blinking never changes the storage mode.
      // Allocate the full floating-point target atlas only for complex blends
      // that exceed the available attributes; all authored shapes stay usable.
      manager.useTextureToStoreTargets=active>budget;
    }
  }

  setExpression(name:SantiExpressionName|null,influence=1):boolean{
    if(name&&!this.shapeKeys.has(name))return false;
    for(const expression of SANTI_EXPRESSIONS)this.setShapeKey(expression,0);
    if(name)this.setShapeKey(name,influence);
    return true;
  }

  /** Play any registered NLA action once; locomotion resumes when it ends. */
  playAction(name:SantiActionName,startFraction=0,force=false):boolean{
    if(this.special)return false;
    if(this.actionLockSeconds>0&&!force)return false;
    if(!this.actions.has(name))return false;
    this.combat=null;
    return this.startAction(name,startFraction);
  }

  private startAction(name:SantiActionName,startFraction=0,endFraction=1,
    speed=1,blendSeconds=BLEND_SECONDS):boolean{
    const group=this.actions.get(name);
    if(!group)return false;
    const from=group.from+(group.to-group.from)*Math.max(0,Math.min(1,startFraction));
    const to=group.from+(group.to-group.from)*endFraction;
    this.overrideSeconds=group.getLength(from,to)/speed;
    this.actionLockSeconds=LOCKED_ACTIONS.has(name)?this.overrideSeconds:0;
    this.landingRecoverySeconds=0;
    if(this.active===group){group.stop();this.active=null;}
    this.transition(name,false,speed,from,to,blendSeconds);
    return true;
  }

  /** One deliberate press queues at most one following strike, never a whole chain. */
  requestAttack(equipment:EquipmentId):boolean{
    if(this.special)return false;
    this.prepareCombat(equipment,true);
    if(this.combat){
      if(this.combat.queued)return false;
      this.combat.queued=true;
      return true;
    }
    if(this.actionLockSeconds>0||this.overrideSeconds>0||!this.isReady)return false;
    return this.startComboStep(equipment,0);
  }

  get combatState():{serial:number;remainingSeconds:number;progress:number}|null{
    return this.combat?{serial:this.combat.serial,
      progress:this.combat.elapsed/this.combat.duration,
      remainingSeconds:Math.max(0,this.combat.duration-this.combat.elapsed)}:null;
  }

  sampleAbilityBlade(out:Vector3[]):boolean{
    return !!this.special&&!!this.swordVisual?.bladeWorldToRef(out);
  }
  /** The animated palm is the single world-space source for both FX and damage. */
  sampleFlameEmitter(origin:Vector3,direction:Vector3):boolean{
    return this.isReady&&!!this.flamePose?.sampleEmitter(origin,direction);
  }

  /** Equipment changes invalidate both the current weapon action and its queued hit. */
  prepareCombat(equipment:EquipmentId,enabled:boolean):void{
    if(this.combat&&this.combat.equipment!==equipment)this.cancelCombat();
    if(this.combat&&!enabled)this.combat.queued=false;
  }

  private cancelCombat():void{
    if(!this.combat)return;
    this.combat=null;
    this.overrideSeconds=0;
    this.actionLockSeconds=0;
  }

  private startComboStep(equipment:EquipmentId,step:number):boolean{
    const profile=combatCombo(equipment)[step];
    if(!profile||!this.startAction(profile.action,profile.from,profile.to,
      profile.speed,COMBAT_BLEND_SECONDS))return false;
    this.combat={equipment,step,elapsed:0,duration:this.overrideSeconds,
      queued:false,serial:++this.combatSerial};
    return true;
  }

  private advanceCombat(dt:number):void{
    const combat=this.combat;
    if(!combat)return;
    combat.elapsed+=dt;
    const steps=combatCombo(combat.equipment);
    const profile=steps[combat.step];
    if(combat.queued&&combat.elapsed>=combat.duration*profile.linkAt){
      // The last hit keeps its full recovery before a new combo can begin.
      this.startComboStep(combat.equipment,(combat.step+1)%steps.length);
    }else if(combat.elapsed>=combat.duration)this.cancelCombat();
  }

  actionDuration(name:SantiActionName,startFraction=0):number{
    const group=this.actions.get(name);
    if(!group)return 0;
    const from=group.from+(group.to-group.from)*Math.max(0,Math.min(1,startFraction));
    return group.getLength(from,group.to);
  }

  get actionBusy():boolean{return !!this.special||!!this.combat||this.overrideSeconds>0||this.actionLockSeconds>0;}
  private abilityClip(binding:AbilityAnimation):AnimationGroup|undefined{
    return binding.file==='santi'?this.actions.get(binding.clip as SantiActionName):
      this.abilityClips.get(`${binding.file}#${binding.clip}`);
  }
  hasAbilityAnimation(binding:AbilityAnimation):boolean{return this.isReady&&!!this.abilityClip(binding)&&(!binding.handCast||!!this.flamePose?.ready);}
  /** Strict matching-rig import. Incompatible clips fail closed; no arbitrary substitution. */
  installAbilityAnimation(container:AssetContainer,binding:AbilityAnimation):boolean{
    const source=container.animationGroups.find(g=>g.name===binding.clip);
    if(!this.loaded||!source||this.abilityClips.size>=8)return false;
    const sourceRig=container.skeletons[0],targetRig=this.loaded.skeletons[0];
    if(!sourceRig||!targetRig||sourceRig.bones.length!==targetRig.bones.length)return false;
    const bones=new Map(targetRig.bones.map(b=>[b.name,b]));
    for(const bone of sourceRig.bones){
      const target=bones.get(bone.name);
      if(!target||bone.getParent()?.name!==target.getParent()?.name||
        !bone.getRestMatrix().equalsWithEpsilon(target.getRestMatrix(),.001))return false;
    }
    const nodes=new Map(this.loaded.transformNodes.map(n=>[n.name,n]));
    const tracks=source.targetedAnimations.filter(t=>t.target instanceof TransformNode);
    if(tracks.length!==source.targetedAnimations.length||!tracks.length)return false;
    for(const track of tracks){
      const old=track.target as TransformNode,next=nodes.get(old.name);
      if(!next||old.parent?.name!==next.parent?.name||
        Vector3.Distance(old.scaling,next.scaling)>.01)return false;
    }
    const key=`${binding.file}#${binding.clip}`;
    const clone=source.clone(key,target=>nodes.get(target.name)!,true,true);
    if(!clone)return false;
    // Source is Z-up inside Santi's conversion root. Strip planar root travel.
    for(const track of clone.targetedAnimations){
      if(track.target.name!=='mixamorig:Hips'||track.animation.targetProperty!=='position')continue;
      const keys=track.animation.getKeys(),anchor=keys[0]?.value as Vector3|undefined;
      if(anchor)track.animation.setKeys(keys.map(k=>({...k,value:new Vector3(anchor.x,anchor.y,(k.value as Vector3).z)})));
    }
    this.abilityClips.get(key)?.dispose();this.abilityClips.set(key,clone);return true;
  }
  startAbilityAnimation(binding:AbilityAnimation):boolean{
    const group=this.abilityClip(binding);
    if(!group||this.actionBusy||!this.isReady)return false;
    this.flamePose?.reset();this.special=group;this.swordRunWristWeight=0;
    this.transitionGroup(group,false,binding.speed,group.from,group.to,binding.blendSeconds);
    group.pause();return true;
  }
  sampleAbilityAnimation(binding:AbilityAnimation,elapsed:number):void{
    const group=this.special;if(!group)return;
    this.flamePose?.restore();this.flamePose?.setTime(binding.handCast,elapsed);
    const progress=elapsed*binding.speed/group.getLength();
    const t=binding.loop?progress%1:Math.min(1,progress);
    group.goToFrame(group.from+(group.to-group.from)*t,true);group.pause();
  }
  endAbilityAnimation():void{
    this.flamePose?.reset();if(!this.special)return;this.special=null;
    this.overrideSeconds=0;this.actionLockSeconds=0;
    this.transition(SANTI_LOCOMOTION.idle,true,1);
  }

  update(dt:number,motion:SantiMotion):SantiLanding|null{
    if(!this.isReady)return null;
    this.updateBlink(dt);
    if(this.special){
      if(this.fading){
        this.blend=Math.min(1,this.blend+dt/Math.max(.001,this.blendSeconds));
        this.special.setWeightForAllAnimatables(this.blend);this.fading.setWeightForAllAnimatables(1-this.blend);
        if(this.blend===1){this.fading.stop();this.fading=null;}
      }
      return null;
    }
    this.slideGrace=motion.sliding?SLOPE_SLIDE_GRACE:
      Math.max(0,this.slideGrace-dt);
    if(motion.mode!=='airborne')this.slideGrace=0;
    if(motion.sliding){
      const grade=motion.slideGrade??0;
      this.slideGrade=Number.isFinite(grade)?Math.max(0,grade):0;
    }else if(this.slideGrace===0)this.slideGrade=0;
    const sliding=this.slideGrace>0;
    this.samplingSpin=false;
    const rawGrade=motion.groundGrade??0;
    const grade=motion.mode==='grounded'&&motion.moving&&Number.isFinite(rawGrade)?rawGrade:0;
    const groundPitch=Math.atan(grade);
    const swimming=motion.mode==='swimming';
    const swimPitch=Number.isFinite(motion.swimPitch)?motion.swimPitch!:0;
    this.climbContact=motion.mode==='climbing'||motion.mode==='hanging'?motion.climbContact??null:null;
    this.hangingContact=motion.mode==='hanging';
    const lean=sliding?Math.min(MAX_SLIDE_PITCH,Math.atan(this.slideGrade)):
      swimming?Math.max(-Math.PI*4/9,Math.min(Math.PI*4/9,swimPitch)):
      this.climbContact?Math.asin(Math.max(-.3,Math.min(.6,this.climbContact.normalY)))+.15:
      motion.mode==='grounded'&&motion.moving&&this.overrideSeconds===0?
        -Math.max(-MAX_GROUND_PITCH,Math.min(MAX_GROUND_PITCH,groundPitch)):0;
    if(this.slopeOrientation)this.slopeOrientation.rotation.x+=
      (lean-this.slopeOrientation.rotation.x)*(1-Math.exp(-dt*(swimming?8:18)));
    if(this.slopeOrientation){
      if(swimming){
        // Tilt around the torso instead of swinging the swimmer around the feet.
        const pitch=this.slopeOrientation.rotation.x,pivot=1.25;
        this.slopeOrientation.position.y=pivot*(1-Math.cos(pitch));
        this.slopeOrientation.position.z=-pivot*Math.sin(pitch);
      }else{
        if(!sliding)this.slopeOrientation.position.y*=Math.exp(-dt*10);
        if(!this.climbContact)this.slopeOrientation.position.z*=Math.exp(-dt*18);
      }
    }
    if(motion.mode!=='grounded')this.cancelCombat();
    if(motion.mode==='swimming'||motion.mode==='hanging'){
      this.overrideSeconds=0;this.actionLockSeconds=0;this.landingRecoverySeconds=0;
    }
    let landing:SantiLanding|null=null;
    const landed=this.previousMode==='airborne'&&motion.mode==='grounded';
    const highFallLanding=landed&&
      this.airbornePeakY-motion.feetY>=HIGH_FALL_ROLL_DROP;
    const landedJump=landed&&this.jumpInProgress;
    if(motion.mode==='airborne'){
      if(this.previousMode!=='airborne'){
        this.airborneStartY=motion.takeoffY??motion.feetY;
        this.airbornePeakY=Math.max(this.airborneStartY,motion.feetY);
        this.jumpInProgress=motion.jumpStarted;
        this.jumpWasRunning=motion.run;
        this.jumpWasSprinting=motion.sprint;
        this.jumpElapsed=0;
        this.airKickInProgress=false;
        this.landingRecoverySeconds=0;
        this.landingApproach=null;
      }
      if(motion.doubleJumpStarted){
        this.jumpInProgress=true;
        this.jumpWasRunning=false;
        this.jumpElapsed=0;
        // Only airborne Q selects the kick. A second Space uses Jumping even
        // without directional input; physics independently controls its impulse.
        this.airKickInProgress=motion.airKickStarted===true;
        this.landingApproach=null;
        this.airborneStartY=Math.min(this.airborneStartY,motion.feetY);
      }
      this.airbornePeakY=Math.max(this.airbornePeakY,motion.feetY);
      if(this.jumpInProgress&&!this.jumpWasRunning)this.jumpElapsed+=dt;
      if(!sliding)this.seekLandingApproach(motion);
    }else{
      this.jumpInProgress=false;
      this.airKickInProgress=false;
      this.landingApproach=null;
      if(motion.mode!=='grounded')this.landingRecoverySeconds=0;
    }
    if(sliding){
      // Travel along the slope is support, not accumulated free-fall height.
      this.jumpInProgress=false;this.airKickInProgress=false;
      this.airborneStartY=motion.feetY;this.airbornePeakY=motion.feetY;
      this.landingApproach=null;
    }
    this.previousMode=motion.mode;
    if(highFallLanding){
      if(this.playAction(SANTI_COMBAT.highFallRoll,FALL_ROLL_CONTACT,true))
        landing={kind:'highFallRoll',duration:this.actionDuration(SANTI_COMBAT.highFallRoll,FALL_ROLL_CONTACT)};
    }else if(landedJump){
      if(!motion.movementIntent){
        this.startStandingLanding();
        landing={kind:'standing',duration:LANDING_RECOVERY_SECONDS};
      }
    }
    this.landingRecoverySeconds=Math.max(0,this.landingRecoverySeconds-dt);
    this.overrideSeconds=Math.max(0,this.overrideSeconds-dt);
    this.actionLockSeconds=Math.max(0,this.actionLockSeconds-dt);
    this.advanceCombat(dt);
    if(sliding){
      this.overrideSeconds=0;this.actionLockSeconds=0;this.landingRecoverySeconds=0;
      this.seekSlopeSlide(dt);
    }else if(this.overrideSeconds===0&&this.landingRecoverySeconds===0&&
      !(motion.mode==='airborne'&&this.landingApproach)){
      if(motion.mode==='mantling'){
        const group=this.actions.get(SANTI_LOCOMOTION.mantle)!;
        if(this.active!==group)this.transition(SANTI_LOCOMOTION.mantle,false);
        group.goToFrame(group.from+(group.to-group.from)*Math.max(0,Math.min(1,motion.mantleProgress??0)),true);
        group.pause();
      }else if(motion.mode==='airborne'&&this.jumpInProgress&&!this.jumpWasRunning&&
        motion.feetY>=this.airborneStartY-LEVEL_DROP_FOR_FALL){
        if(!this.airKickInProgress||!this.seekAirKick())this.seekStandingJump();
      }else{
        let name:SantiActionName;
        let loop=true;
        let speed=1;
        if(motion.mode==='swimming'){
          name=SANTI_LOCOMOTION.swim;speed=motion.movementIntent?(motion.run?1.25:1):.45;
        }else if(motion.mode==='hanging'){
          name=SANTI_LOCOMOTION.hanging;
        }else if(motion.mode==='climbing'){
          const up=motion.climbVertical??(motion.moving?1:0),side=motion.climbSide??0;
          name=Math.abs(up)>.08?SANTI_LOCOMOTION.climb:
            side<-.08?SANTI_LOCOMOTION.shimmyLeft:
            side>.08?SANTI_LOCOMOTION.shimmyRight:SANTI_LOCOMOTION.hanging;
          if(name===SANTI_LOCOMOTION.climb)speed=up<0?-1:1;
        }else if(motion.mode==='airborne'){
          if(motion.feetY<this.airborneStartY-LEVEL_DROP_FOR_FALL){
            name=SANTI_LOCOMOTION.fall;
          }else if(this.jumpInProgress){
            name=SANTI_LOCOMOTION.runningJump;loop=false;
            const launchSpeed=this.jumpWasSprinting?TRAVERSAL.sprintJumpSpeed:
              this.jumpWasRunning?TRAVERSAL.runningJumpSpeed:TRAVERSAL.initialJumpSpeed;
            speed=this.actions.get(name)!.getLength()/
              (2*launchSpeed/TRAVERSAL.gravity);
          }else{
            // A shallow step off an edge should retain locomotion until landing.
            name=this.active?this.active.name as SantiActionName:SANTI_LOCOMOTION.idle;
          }
        }else if(motion.moving||landedJump&&motion.movementIntent){
          name=motion.onStairs?(motion.run?SANTI_LOCOMOTION.uphillRun:SANTI_LOCOMOTION.uphillWalk):
            motion.backward?SANTI_LOCOMOTION.backward:
              motion.run?SANTI_LOCOMOTION.run:SANTI_LOCOMOTION.walk;
          if(motion.run&&motion.sprint)speed=2;
        }else name=SANTI_LOCOMOTION.idle;
        this.transition(name,loop,speed);
      }
    }
    if(!sliding){this.slidingVisual=false;this.slideSeconds=0;}
    const runningWithSword=this.desiredSwordLevel>0&&motion.mode==='grounded'&&
      motion.moving&&motion.run&&!motion.backward&&!sliding&&
      !this.combat&&this.overrideSeconds<=0&&this.actionLockSeconds<=0&&
      (this.active?.name===SANTI_LOCOMOTION.run||
        this.active?.name===SANTI_LOCOMOTION.uphillRun);
    const wristTarget=runningWithSword?1:0;
    this.swordRunWristWeight+=(wristTarget-this.swordRunWristWeight)*
      (1-Math.exp(-dt*30));
    if(this.combat||this.overrideSeconds>0)this.swordRunWristWeight=0;
    if(this.fading&&this.active){
      this.blend=Math.min(1,this.blend+dt/this.blendSeconds);
      this.active.setWeightForAllAnimatables(this.blend);
      this.fading.setWeightForAllAnimatables(1-this.blend);
      if(this.blend===1){this.fading.stop();this.fading=null;}
    }
    if(!this.samplingSpin&&this.visualOrientation){
      // An early touchdown also finishes in the authored turn direction. Zero
      // and -2π are the same orientation; never interpolate backward to zero.
      const yaw=this.visualOrientation.rotation.y;
      if(yaw!==0){
        const next=Math.max(SPIN_FULL_TURN,yaw-dt*Math.PI*2/.12);
        this.visualOrientation.rotation.y=next<=SPIN_FULL_TURN?0:next;
      }
    }
    return landing;
  }

  private seekLandingApproach(motion:SantiMotion):void{
    const distance=motion.groundDistance;
    if(!motion.descending||distance==null||!Number.isFinite(distance)||
      distance>LANDING_APPROACH_METERS||distance<0){
      this.landingApproach=null;
      return;
    }
    const drop=this.airbornePeakY-(motion.feetY-distance);
    if(!this.jumpInProgress&&drop<LEVEL_DROP_FOR_FALL)return;
    const kind=drop>=HIGH_FALL_ROLL_DROP?'highFall':'normal';
    const group=this.actions.get(kind==='highFall'?SANTI_COMBAT.highFallRoll:SANTI_LOCOMOTION.landing)!;
    const from=group.from+(group.to-group.from)*
      (kind==='highFall'?FALL_ROLL_APPROACH:HARD_LANDING_APPROACH);
    const contact=group.from+(group.to-group.from)*
      (kind==='highFall'?FALL_ROLL_CONTACT:HARD_LANDING_CONTACT);
    if(this.landingApproach!==kind)
      this.transitionGroup(group,false,1,from,contact,.12);
    this.landingApproach=kind;
    const progress=1-distance/LANDING_APPROACH_METERS;
    group.goToFrame(from+(contact-from)*progress,true);
    group.pause();
  }

  private seekSlopeSlide(dt:number):void{
    const group=this.actions.get(SANTI_COMBAT.sweep)!;
    const from=group.from+(group.to-group.from)*SLOPE_SLIDE_START;
    const hold=group.from+(group.to-group.from)*SLOPE_SLIDE_HOLD;
    if(!this.slidingVisual){
      this.slideSeconds=0;
      if(this.active===group){group.stop();this.active=null;}
      this.transitionGroup(group,false,1,from,hold,.12);
      this.slidingVisual=true;
    }
    this.slideSeconds=Math.min(SLOPE_SLIDE_SECONDS,this.slideSeconds+dt);
    group.goToFrame(from+(hold-from)*this.slideSeconds/SLOPE_SLIDE_SECONDS,true);
    group.pause();
  }

  private seekStandingJump():void{
    const group=this.actions.get(SANTI_LOCOMOTION.jump)!;
    const from=group.from+(group.to-group.from)*STANDING_JUMP_TAKEOFF;
    const hover=group.from+(group.to-group.from)*STANDING_JUMP_HOVER;
    if(this.active!==group)this.transition(SANTI_LOCOMOTION.jump,false,1,from,hover);
    else if(!group.isStarted)group.start(false,1,from,hover);
    const progress=Math.min(1,this.jumpElapsed/LEVEL_JUMP_APEX_SECONDS);
    group.goToFrame(from+(hover-from)*progress,true);
    group.pause();
  }

  private seekAirKick():boolean{
    const group=this.airKickAnimation!;
    const from=group.from+(group.to-group.from)*SPIN_JUMP_FROM;
    const to=group.from+(group.to-group.from)*SPIN_JUMP_TO;
    const duration=TRAVERSAL.airKickSeconds;
    if(this.jumpElapsed>=duration)return false;
    this.samplingSpin=true;
    const progress=this.jumpElapsed/duration;
    const impact=(SPIN_JUMP_IMPACT-SPIN_JUMP_FROM)/(SPIN_JUMP_TO-SPIN_JUMP_FROM);
    const beforeImpact=progress<=impact;
    const t=beforeImpact?progress/impact:(progress-impact)/(1-impact);
    const eased=t*t*(3-2*t);
    this.visualOrientation!.rotation.y=beforeImpact?SPIN_IMPACT_TURN*eased:
      SPIN_IMPACT_TURN+(SPIN_FULL_TURN-SPIN_IMPACT_TURN)*eased;
    if(this.active!==group)this.transitionGroup(group,false,1,from,to,COMBAT_BLEND_SECONDS);
    else if(!group.isStarted)group.start(false,1,from,to);
    group.goToFrame(from+(to-from)*this.jumpElapsed/duration,true);
    group.pause();
    return true;
  }

  private startStandingLanding():void{
    const group=this.actions.get(SANTI_LOCOMOTION.landing)!;
    const from=group.from+(group.to-group.from)*HARD_LANDING_CONTACT;
    this.fading?.stop();this.fading=null;
    this.active?.stop();this.active=null;
    this.transition(SANTI_LOCOMOTION.landing,false,
      group.getLength(from,group.to)/LANDING_RECOVERY_SECONDS,from,group.to);
    group.goToFrame(from,true);
    this.landingRecoverySeconds=LANDING_RECOVERY_SECONDS;
    this.actionLockSeconds=LANDING_RECOVERY_SECONDS;
  }

  private transition(name:SantiActionName,loop:boolean,speed=1,
    from?:number,to?:number,blendSeconds=BLEND_SECONDS):void{
    const next=this.actions.get(name);
    if(!next)return;
    this.transitionGroup(next,loop,speed,from,to,blendSeconds);
  }

  private transitionGroup(next:AnimationGroup,loop:boolean,speed=1,
    from?:number,to?:number,blendSeconds=BLEND_SECONDS):void{
    if(this.active===next){
      next.speedRatio=speed;
      if(loop&&!next.isPlaying)next.start(true,speed);
      return;
    }
    this.fading?.stop();
    this.fading=this.active;
    this.active=next;
    this.blendSeconds=blendSeconds;
    next.start(loop,speed,from,to);
    if(this.fading){
      this.blend=0;
      next.setWeightForAllAnimatables(0);
      this.fading.setWeightForAllAnimatables(1);
    }else{
      this.blend=1;
      next.setWeightForAllAnimatables(1);
    }
  }

  private createDebugPanel():void{
    const panel=document.createElement('div');
    panel.style.cssText='position:fixed;right:12px;bottom:70px;z-index:1200;'+
      'background:#102334ed;color:#eef4ff;padding:10px;border-radius:8px;'+
      'font:12px system-ui;max-width:260px';
    const title=document.createElement('strong');
    title.textContent=`Santi · ${this.actions.size} NLA · ${this.shapeKeys.size} shape keys`;
    panel.append(title);
    const action=document.createElement('select');
    for(const name of SANTI_NLA_ACTIONS)action.add(new Option(name,name));
    action.style.cssText='display:block;width:100%;margin:8px 0 4px';
    panel.append(action);
    const play=document.createElement('button');
    play.textContent='Reproducir acción';
    play.onclick=()=>this.playAction(action.value as SantiActionName);
    panel.append(play);
    const expression=document.createElement('select');
    expression.add(new Option('Neutral',''));
    for(const name of SANTI_EXPRESSIONS)expression.add(new Option(name,name));
    expression.style.cssText='display:block;width:100%;margin:8px 0 4px';
    expression.value='SF_01_FELIZ_SonrisaNatural';
    expression.onchange=()=>this.setExpression(
      expression.value?expression.value as SantiExpressionName:null);
    panel.append(expression);
    document.body.append(panel);
    this.debugPanel=panel;
  }

  private disposeResult(result:Awaited<ReturnType<typeof ImportMeshAsync>>):void{
    const morphManagers=new Set(result.meshes.flatMap(mesh=>
      mesh.morphTargetManager?[mesh.morphTargetManager]:[]));
    for(const group of result.animationGroups)group.dispose();
    for(const skeleton of result.skeletons)skeleton.dispose();
    result.meshes.find(mesh=>mesh.name==='__root__')?.dispose(false,true);
    // Mesh disposal does not own these managers or their floating-point textures.
    for(const manager of morphManagers)manager.dispose();
  }

  dispose():void{
    this.disposed=true;
    this.idleFeet=[];this.idleShoulders=[];
    this.onAbilityPose=null;
    this.flamePose?.dispose();this.flamePose=null;
    this.special=null;this.abilityClips.forEach(g=>g.dispose());this.abilityClips.clear();
    this.combat=null;
    this.debugPanel?.remove();
    this.unregisterSwordPlacement?.();this.unregisterSwordPlacement=null;
    this.airKickAnimation?.dispose();this.airKickAnimation=null;
    this.scene.onAfterAnimationsObservable.remove(this.contactObserver);
    this.contactObserver=null;this.contactHands=[];this.climbContact=null;
    this.lantern?.dispose();this.lantern=null;
    this.swordVisual?.dispose();this.swordVisual=null;
    this.swordHand=null;this.lastSwordWristBase=null;this.lastSwordWristApplied=null;
    this.slideFeet=[];this.slideWorld=null;
    this.feet?.dispose();this.feet=null;
    if(this.loaded)this.disposeResult(this.loaded);
    this.visualOrientation?.dispose();this.visualOrientation=null;
    this.slopeOrientation?.dispose();this.slopeOrientation=null;
    this.riderPose?.dispose();this.riderPose=undefined;
    this.loaded=null;
    this.actions.clear();this.shapeKeys.clear();
    this.morphBudgets.clear();
    this.isReady=false;
  }
}
