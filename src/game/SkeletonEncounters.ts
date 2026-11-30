import { TransformNode, type AnimationGroup, type InstantiatedEntries, type ParticleSystem, type Scene } from '@babylonjs/core';
import type { AbilityTargets } from '../domain/abilities/forestRoots';
import type { Point } from '../domain/abilities/types';
import type { GameStore } from '../domain/GameStore';
import type { CharacterShadows } from './CharacterShadows';
import type { TraversalWorld } from './CharacterTraversalController';
import { EnemyPose } from './EnemyPose';
import { slopeAllowed, TRAVERSAL } from './traversalRules';
import { SkeletonEffects, boneSurfaces } from './SkeletonEffects';
import { SkeletonModels } from './SkeletonModels';
import { GuardTreasure } from './GuardTreasure';
import { ShadowGrabberAsh, SHADOW_GRABBER_ASH_SECONDS, SHADOW_GRABBER_SHRINK_SECONDS } from './ShadowGrabberAsh';

const UNITS_PER_METRE = TRAVERSAL.playerHeight / 1.40;
const TYPES = {
  directo: { file:'Esqueleto_1', name:'Esqueleto', attack:'Ataque_directo', impact:11/30, height:1.70*UNITS_PER_METRE, hp:24, damage:8, xp:18 },
  gancho: { file:'Esqueleto_2', name:'Esqueleto luchador', attack:'Ataque_gancho', impact:19/30, height:1.70*UNITS_PER_METRE, hp:32, damage:12, xp:26 },
  armadura: { file:'Esqueleto_Armadura', name:'Guardián acorazado', attack:'Ataque_martillo', impact:28/30, height:2.10*UNITS_PER_METRE, hp:60, damage:18, xp:42 }
} as const;
type Variant=keyof typeof TYPES;
type Site={id:string;x:number;z:number;members:readonly Variant[];treasure?:'copper'|'spark'};
const SITES:readonly Site[]=[
  {id:'ruina',x:-1620,z:1539,members:['directo','gancho','armadura','directo'],treasure:'copper'},
  {id:'altapiedra',x:-1531,z:1265,members:['directo','gancho','directo']},
  {id:'nacar',x:-766,z:1190,members:['gancho','armadura','gancho'],treasure:'spark'},
  {id:'molinos',x:-1679,z:2263,members:['directo','directo']}
];
const LOOP=new Set(['Reposo','Caminar','Correr']);
const FORMATION = [[0,0],[6,-5],[12,0],[-5,-6]] as const;
const STEERING = [0,.76,-.76,1.35,-1.35] as const;

function support(world:TraversalWorld,x:number,z:number,feet:number){
  const hit=world.ground(x,z,feet+.55,1.4,.5);
  if(!hit||!slopeAllowed(hit.normalY)||(world.waterLevel?.(x,z)??-Infinity)>hit.height+.18)return null;
  return hit.height;
}

class SkeletonEnemy {
  readonly root:TransformNode;
  private readonly clips=new Map<string,AnimationGroup>();
  private readonly unregister:()=>void;
  private asset?:InstantiatedEntries;
  private hand?:TransformNode;
  private readonly surface={flash:0};
  private cloud?:ParticleSystem;
  alerted=false;
  private patrolClock=0;
  private blockedFor=0;
  private pose?:EnemyPose;
  private loading=false;
  private disposed=false;
  private retryAt=0;
  private home?:{x:number;z:number};
  private hp=0;
  private action='Reposo';
  private elapsed=0;
  private struck=false;
  private attacks=0;
  private commanded=false;
  private cooldown=0;
  private held=0;
  private lastSerial=-1;
  private active=false;
  private readonly type;

  constructor(readonly variant:Variant,slot:string,scene:Scene,targets:AbilityTargets,
      private readonly models:SkeletonModels,private readonly effects:SkeletonEffects,
      private readonly ashes:ShadowGrabberAsh,
      private readonly neighbours:ReadonlyMap<SkeletonEnemy,string>,
      private readonly shadows:CharacterShadows,private readonly notify:(message:string)=>void,
      private readonly hitPlayer:(x:number,z:number,damage:number)=>void,private readonly defeated:()=>string){
    this.type=TYPES[variant];
    this.root=new TransformNode(this.type.name,scene);
    this.root.setEnabled(false);
    this.unregister=targets.register({id:'esqueleto-'+slot,position:this.root.position,radius:.85,
      valid:()=>this.active&&this.hp>0,receive:hit=>{
        this.held=Math.max(this.held,hit.immobilize);
        this.hurt(hit.damage);
      }});
  }

  private async load(now:number){
    this.loading=true;
    let instance:InstantiatedEntries|undefined;
    try{
      const container=await this.models.get(this.type.file);
      if(this.disposed)return;
      instance=container.instantiateModelsToScene(name=>name,false,{doNotInstantiate:true});
      const model=instance.rootNodes.find(n=>n.name==='__root__') as TransformNode|undefined;
      const body=model?.getChildMeshes().find(m=>m.skeleton&&m.getTotalVertices()>0);
      if(!model||!body)throw Error('Falta el modelo con rig');
      body.computeWorldMatrix(true);
      const bounds=body.getBoundingInfo().boundingBox;
      const scale=this.type.height/(bounds.maximumWorld.y-bounds.minimumWorld.y);
      if(!Number.isFinite(scale)||scale<=0)throw Error('Altura de modelo inválida');
      for(const group of instance.animationGroups){group.stop();this.clips.set(group.name,group);}
      const required=[...LOOP,'Recibir_golpe','Morir',this.type.attack];
      if(this.variant!=='directo')required.push('Cubrirse');
      if(this.variant==='armadura')required.push('Comandar');
      if(required.some(name=>!this.clips.get(name)?.targetedAnimations.length))throw Error('Falta una animación del enemigo');
      model.scaling.scaleInPlace(scale);
      model.position.y-=bounds.minimumWorld.y*scale;
      for(const mesh of model.getChildMeshes()){mesh.isPickable=false;boneSurfaces.set(mesh,this.surface);}
      model.parent=this.root;
      const joints=model.getChildTransformNodes();
      this.pose=new EnemyPose(joints);
      this.hand=joints.find(n=>/right[_ :]?hand$/i.test(n.name));
      this.shadows.add(this.root);
      this.asset=instance;
    }catch(error){
      if(!this.disposed){console.warn('[Esqueletos] '+this.type.file,error);this.retryAt=now+15;}
    }finally{
      if(instance!==this.asset){this.clips.clear();instance?.dispose();}
      this.loading=false;
    }
  }

  enter(x:number,z:number,saved?:{hp:number;alerted:boolean}){
    this.home={x,z};
    this.hp=saved?.hp??this.type.hp;this.alerted=saved?.alerted??false;
    this.held=0;this.cooldown=0;this.attacks=0;
    this.patrolClock=x*.13+z*.26;this.blockedFor=0;
    this.surface.flash=0;this.root.scaling.setAll(1);
    this.commanded=false;this.lastSerial=-1;
    this.play('Reposo',true);
  }
  snapshot(){return this.home&&this.hp>0?{hp:this.hp,alerted:this.alerted}:undefined;}
  get alive(){return !!this.home&&this.hp>0;}
  leave(){
    if(this.cloud){this.ashes.release(this.cloud);this.cloud=undefined;}
    this.home=undefined;this.active=false;this.root.setEnabled(false);this.pose?.reset();
  }
  private play(action:string,restart=false){
    if(this.action===action&&!restart)return;
    this.pose?.transition(action==='Recibir_golpe'?.09:.15);
    this.action=action;this.elapsed=0;this.struck=false;
  }
  private hurt(damage:number){
    this.alerted=true;
    this.hp=Math.max(0,this.hp-damage);
    if(this.hp){
      this.surface.flash=1;
      this.effects.emit('strike',this.chestPoint(),9);
      this.play('Recibir_golpe',true);
      return;
    }
    this.active=false;this.surface.flash=0;this.action='Morir';this.elapsed=0;
    const {min,max}=this.root.getHierarchyBoundingVectors(true);
    this.cloud=this.ashes.start(min,max);
    this.notify(`${this.type.name} derrotado · ${this.defeated()}`);
  }
  private chestPoint(){const p=this.root.position;return {x:p.x,y:p.y+this.type.height*.62,z:p.z};}
  strike(serial:number,p:Point,heading:number,damage:number,world:TraversalWorld){
    if(!this.active||this.hp<=0||serial===this.lastSerial)return;
    this.lastSerial=serial;
    const dx=this.root.position.x-p.x,dz=this.root.position.z-p.z,d=Math.hypot(dx,dz);
    if(d>3.5||Math.abs(p.y-this.root.position.y)>2.5||dx*Math.sin(heading)+dz*Math.cos(heading)<d*.25)return;
    if(d>.01&&world.wall(p.x,p.y+1.7,p.z,dx/d,dz/d,d,.65))return;
    const front=-dx*Math.sin(this.root.rotation.y)-dz*Math.cos(this.root.rotation.y);
    if(this.action==='Cubrirse'&&this.elapsed>=.30&&this.elapsed<=1.13&&front>d*.3){
      this.effects.emit('guard',this.hand?.getAbsolutePosition()??this.chestPoint(),14);return;
    }
    this.hurt(damage);
  }

  update(dt:number,now:number,player:Point,paused:boolean,world:TraversalWorld){
    const home=this.home;
    if(!home)return;
    if(!this.asset){if(!this.loading&&now>=this.retryAt)void this.load(now);return;}
    if(this.cloud){
      this.ashes.pause(this.cloud,paused);
      if(paused)return;
      this.elapsed+=dt;
      const progress=Math.min(1,this.elapsed/SHADOW_GRABBER_SHRINK_SECONDS);
      this.root.scaling.setAll(Math.max(.001,1-progress));
      if(progress>=1)this.root.setEnabled(false);
      if(this.elapsed>=SHADOW_GRABBER_ASH_SECONDS)this.leave();
      return;
    }
    const spawning=!this.root.isEnabled();
    if(spawning){
      const ground=support(world,home.x,home.z,world.fallbackHeight(home.x,home.z));
      if(ground===null||!world.canMove(home.x,home.z,home.x,home.z,ground)||
          !world.headroom(home.x,ground+.05,home.z,this.type.height))return;
      this.root.position.set(home.x,ground,home.z);this.root.setEnabled(true);
    }
    this.active=!paused&&this.hp>0;
    if(paused&&!spawning)return;
    if(!paused)this.surface.flash=Math.max(0,this.surface.flash-dt*6);
    if(!paused){
      this.elapsed+=dt;
      this.cooldown=Math.max(0,this.cooldown-dt);
      this.held=Math.max(0,this.held-dt);
      this.step(dt,player,home,world);
    }
    const clip=this.clips.get(this.action)!;
    this.pose!.sample(clip,this.elapsed,LOOP.has(this.action));
    if(!paused&&this.action===this.type.attack&&this.hand&&Math.abs(this.elapsed-this.type.impact)<.12)
      this.effects.emit('swipe',this.hand.getAbsolutePosition(),1);
  }

  private step(dt:number,player:Point,home:{x:number;z:number},world:TraversalWorld){
    const p=this.root.position,dx=player.x-p.x,dz=player.z-p.z,d=Math.hypot(dx,dz);
    const reach=this.type.height*.63,level=Math.abs(player.y-p.y)<2.4;
    if(!LOOP.has(this.action)){
      if(this.action===this.type.attack&&!this.struck&&this.elapsed>=this.type.impact){
        this.struck=true;
        const sx=Math.sin(this.root.rotation.y),sz=Math.cos(this.root.rotation.y);
        if(d<reach+.65&&level&&dx*sx+dz*sz>=d*.35&&
            !world.wall(p.x,p.y+1.7,p.z,sx,sz,d,.65)){
          this.effects.emit('strike',{x:player.x,y:player.y+2,z:player.z},12);
          this.hitPlayer(sx,sz,this.type.damage);
        }
      }
      if(this.elapsed<this.clips.get(this.action)!.getLength())return;
      this.cooldown=.55;
    }
    if(d<30)this.alerted=true;
    const leash=this.variant==='armadura'?21:55;
    const chase=this.alerted&&Math.hypot(player.x-home.x,player.z-home.z)<leash&&Math.abs(player.y-p.y)<8;
    if(!chase)this.patrolClock+=dt*.21;
    const patrol=this.alerted&&!chase&&this.variant!=='armadura'?2.8:0;
    const tx=chase?dx:home.x+patrol*Math.cos(this.patrolClock)-p.x;
    const tz=chase?dz:home.z+patrol*Math.sin(this.patrolClock)-p.z;
    const gap=Math.hypot(tx,tz);
    const angle=Math.atan2(tx,tz)-this.root.rotation.y;
    const delta=Math.atan2(Math.sin(angle),Math.cos(angle));
    if(gap>.05)this.root.rotation.y+=Math.max(-dt*5,Math.min(dt*5,delta));
    if(chase&&!this.held&&!this.cooldown&&Math.abs(delta)<.55){
      if(this.variant==='armadura'&&!this.commanded&&d>reach&&d<16){
        this.commanded=true;this.play('Comandar');return;
      }
      if(d<=reach&&level){
        this.attacks++;
        this.play(this.variant!=='directo'&&this.attacks%3===0?'Cubrirse':this.type.attack);return;
      }
    }
    const stop=chase?reach*.88:.18;
    this.blockedFor=Math.max(0,this.blockedFor-dt);
    if(!this.held&&!this.blockedFor&&gap>stop&&Math.cos(delta)>.35){
      const running=chase&&gap>6;
      const step=Math.min(gap-stop,dt*(running?8:3.4));
      const heading=Math.atan2(tx,tz);
      for(const offset of STEERING){
        const ux=Math.sin(heading+offset),uz=Math.cos(heading+offset);
        const x=p.x+step*ux,z=p.z+step*uz;
        if(this.blockedByAlly(x,z))continue;
        const y=support(world,x,z,p.y);
        if(y!==null&&world.canMove(x,z,p.x,p.z,p.y)&&!world.wall(p.x,p.y+1.1,p.z,ux,uz,step+.35,.65)){
          p.set(x,y,z);this.play(running?'Correr':'Caminar');return;
        }
      }
      this.blockedFor=.16;
    }
    this.play('Reposo');
  }
  private blockedByAlly(x:number,z:number){
    const p=this.root.position;
    for(const ally of this.neighbours.keys()){
      if(ally===this||!ally.alive||!ally.root.isEnabled())continue;
      const q=ally.root.position,dx=x-q.x,dz=z-q.z;
      const next=dx*dx+dz*dz;
      if(next<2.25 && next<(p.x-q.x)**2+(p.z-q.z)**2)return true;
    }
    return false;
  }
  dispose(){
    this.disposed=true;this.leave();this.unregister();
    for(const mesh of this.root.getChildMeshes())this.shadows.generator.removeShadowCaster(mesh,false);
    this.asset?.dispose();this.root.dispose();
  }
}

/** Nearby guards own independent rigs. Distant guards retain just their health and alert state. */
export class SkeletonEncounters {
  private readonly enemies = new Map<string,SkeletonEnemy>();
  private readonly occupants = new Map<SkeletonEnemy,string>();
  private readonly survivors = new Map<string,{hp:number;alerted:boolean}>();
  private readonly models:SkeletonModels;
  private readonly effects:SkeletonEffects;
  private ashes?:ShadowGrabberAsh;
  private treasure?:GuardTreasure;
  private site?:Site;
  private idleSeconds=0;

  constructor(private readonly scene:Scene,private readonly targets:AbilityTargets,
      private readonly shadows:CharacterShadows,private readonly notify:(message:string)=>void,
      private readonly hitPlayer:(x:number,z:number,damage:number)=>void,private readonly store:GameStore){
    this.models=new SkeletonModels(scene);
    this.effects=new SkeletonEffects(scene);
  }
  get time(){return this.store.adventure.played;}
  private activate(site?:Site){
    for(const [actor,id] of this.occupants){
      const state=actor.snapshot();
      if(state)this.survivors.set(id,state);
      actor.leave();
    }
    this.occupants.clear();
    this.treasure?.root.setEnabled(false);
    this.effects.clear();
    this.site=site;
    if(!site)return;
    this.idleSeconds=0;
    this.ashes??=new ShadowGrabberAsh(this.scene,UNITS_PER_METRE,FORMATION.length);
    const counts=new Map<Variant,number>();
    site.members.forEach((variant,i)=>{
      const copy=counts.get(variant)??0;
      counts.set(variant,copy+1);
      const id=`guard-${site.id}-${i}`;
      if(this.store.adventure.defeatedUntil[id]>this.time)return;
      const slot=copy?`${variant}-${copy+1}`:variant;
      let actor=this.enemies.get(slot);
      if(!actor){
        const enemy:SkeletonEnemy=new SkeletonEnemy(variant,slot,this.scene,this.targets,this.models,this.effects,this.ashes!,this.occupants,
          this.shadows,this.notify,this.hitPlayer,()=>{
            const resident=this.occupants.get(enemy)!;
            this.survivors.delete(resident);
            return this.store.defeatGuard(resident,TYPES[variant].xp);
          });
        this.enemies.set(slot,enemy);actor=enemy;
      }
      this.occupants.set(actor,id);
      const [dx,dz]=FORMATION[i];
      actor.enter(site.x+dx,site.z+dz,this.survivors.get(id));
    });
  }
  update(dt:number,player:Point,outdoors:boolean,paused:boolean,world:TraversalWorld){
    const site=outdoors?SITES.find(s=>Math.hypot(player.x-s.x,player.z-s.z)<(s===this.site?110:95)):undefined;
    if(site!==this.site)this.activate(site);
    if(!site){
      if(!paused)this.idleSeconds+=dt;
      if(this.idleSeconds>=45 && this.enemies.size)this.release();
      return;
    }
    if(site.treasure&&!this.store.state.discoveredPlaces?.includes('cofre-'+site.id)){
      this.treasure??=new GuardTreasure(this.scene);
      if(!this.treasure.root.isEnabled()){
        const [dx,dz]=FORMATION[site.members.indexOf('armadura')];
        const x=site.x+dx,z=site.z+dz-3.8;
        const y=support(world,x,z,world.fallbackHeight(x,z));
        if(y!==null){this.treasure.root.position.set(x,y,z);this.treasure.root.setEnabled(true);}
      }
    }
    for(const actor of this.occupants.keys()){
      if(actor.alive&&actor.alerted){
        for(const ally of this.occupants.keys())ally.alerted=true;
        break;
      }
    }
    for(const enemy of this.occupants.keys())enemy.update(dt,this.time,player,paused,world);
    if(!paused)this.effects.update(dt);
  }
  threatened(player:Point){
    for(const enemy of this.occupants.keys())if(enemy.alive && enemy.root.isEnabled() &&
      Math.hypot(player.x-enemy.root.position.x,player.z-enemy.root.position.z)<(enemy.alerted?55:30))return true;
    return false;
  }
  treasureHint(player:Point){
    const root=this.treasure?.root;
    if(!root?.isEnabled()||Math.hypot(root.position.x-player.x,root.position.z-player.z)>4.8||
        Math.abs(root.position.y-player.y)>3)return null;
    return this.guardAlive()?'El guardián acorazado protege el cofre':'E · Abrir el cofre del guardián';
  }
  private guardAlive(){
    for(const actor of this.occupants.keys())if(actor.variant==='armadura'&&actor.alive)return true;
    return false;
  }
  openTreasure(player:Point){
    const hint=this.treasureHint(player);
    if(!hint||!this.site?.treasure)return false;
    if(this.guardAlive()){this.notify(hint);return true;}
    const material=this.site.treasure;
    const amount=material==='copper'?6:3;
    if(this.store.claimDiscoveryReward('cofre-'+this.site.id,material,amount))
      this.notify(`Encontraste ${amount} ${material==='copper'?'de cobre':'chispas'} en el cofre.`);
    this.treasure!.root.setEnabled(false);
    return true;
  }
  strike(serial:number,player:Point,heading:number,damage:number,world:TraversalWorld){
    for(const enemy of this.occupants.keys())enemy.strike(serial,player,heading,damage,world);
  }
  private release(){
    for(const enemy of this.enemies.values())enemy.dispose();
    this.enemies.clear();this.models.clear();
    this.ashes?.dispose();this.ashes=undefined;
    this.treasure?.dispose();this.treasure=undefined;
  }
  reset(){this.activate(undefined);this.survivors.clear();}
  dispose(){this.reset();this.release();this.effects.dispose();}
}
