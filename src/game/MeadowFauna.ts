import { Vector3 } from '@babylonjs/core';
import { Animal, distanceXZ, ease, type Point } from './FaunaAnimal';
import type { TraversalWorld } from './CharacterTraversalController';
import type { DogoCompanion } from './DogoCompanion';

export type HerdStep=(a:Animal,x:number,z:number,yaw:number,world:TraversalWorld)=>boolean;
export class SheepHerd {
  private alarm=0;
  private escapeYaw=0;
  private time=0;
  constructor(readonly members:Animal[]){}
  update(dt:number,focus:Point,dog:Point|null,world:TraversalWorld,step:HerdStep){
    const flock=this.members.filter(a=>a.root.isEnabled());
    if(!flock.length||!dt)return;
    this.time+=dt;
    const center=Vector3.Zero();
    for(const a of flock)center.addInPlace(a.root.position);
    center.scaleInPlace(1/flock.length);
    let nearest=Infinity,threat=focus;
    for(const a of flock)for(const p of dog?[focus,dog]:[focus]){
      const d=distanceXZ(p,a.root.position);
      if(d<nearest&&Math.abs(p.y-a.root.position.y)<6){nearest=d;threat=p;}
    }
    if(nearest<12){
      this.alarm=2.2;
      this.escapeYaw=Math.atan2(center.x-threat.x,center.z-threat.z);
    }else this.alarm=Math.max(0,this.alarm-dt);
    for(const a of flock){
      const p=a.root.position,phase=this.time+a.index*2.13;
      const fleeing=this.alarm>0;
      let x=a.home.x+3*Math.sin(phase*.18)-p.x,z=a.home.z+2*Math.cos(phase*.15)-p.z;
      if(fleeing){
        const heading=this.escapeYaw+.18*Math.sin(a.index*2.7);
        x=8*Math.sin(heading)+(center.x-p.x)*.58;z=8*Math.cos(heading)+(center.z-p.z)*.58;
      }
      for(const b of flock){
        if(a===b)continue;
        const d=distanceXZ(p,b.root.position);
        if(d>0&&d<4){const k=(4-d)*1.9/d;x+=(p.x-b.root.position.x)*k;z+=(p.z-b.root.position.z)*k;}
      }
      const wander=phase%12>7||distanceXZ(p,a.home)>7;
      let moved=false;
      if((fleeing||wander)&&Math.hypot(x,z)>.7){
        const heading=Math.atan2(x,z),stride=dt*(fleeing?6.7:1.25);
        for(const offset of [0,.63,-.63,1.15,-1.15]){
          const yaw=heading+offset;
          if(step(a,p.x+stride*Math.sin(yaw),p.z+stride*Math.cos(yaw),yaw,world)){moved=true;break;}
        }
      }
      const clip=moved?(fleeing?'Trotar':'Caminar'):phase%12<5?'Ramonear':phase%27<2?'Sacudir_lana':'Reposo';
      a.animate(clip,dt*(fleeing?1.4:1),moved||clip==='Reposo');
    }
  }
}

/** One visitor at a time leaves the meadow; departure starts at the dog's last pose. */
export class ButterflyMeadow {
  private visitor?:Animal;
  private stage:'approach'|'perched'|'return'='approach';
  private elapsed=0;
  private cooldown=8;
  private readonly start=Vector3.Zero();
  private readonly flight=Vector3.Zero();
  constructor(readonly members:Animal[]){}
  update(dt:number,dog:DogoCompanion|null,world:TraversalWorld,otherVisitor:boolean){
    const active=this.members.filter(a=>a.root.isEnabled());
    if(this.visitor&&!active.includes(this.visitor)){this.visitor=undefined;this.cooldown=8;}
    if(!active.length){this.cooldown=8;return;}
    if(!dt)return;
    const perch=dog?.butterflyPerch;
    if(!this.visitor&&!otherVisitor){
      this.cooldown=Math.max(0,this.cooldown-dt);
      if(perch&&this.cooldown===0){
        const nearest=active.reduce((a,b)=>distanceXZ(a.root.position,perch)<distanceXZ(b.root.position,perch)?a:b);
        if(distanceXZ(nearest.root.position,perch)<13&&Math.abs(nearest.root.position.y-perch.y)<4){
          this.visitor=nearest;this.stage='approach';this.elapsed=0;this.start.copyFrom(nearest.root.position);
        }
      }
    }
    for(const a of active){
      const t=a.time+=dt,phase=a.index*2.399;
      const x=a.home.x+2.1*Math.sin(t*.67+phase)+1.3*Math.sin(t*.27),
        z=a.home.z+1.9*Math.cos(t*.49+phase)+1.4*Math.cos(t*.32);
      this.flight.set(x,world.fallbackHeight(x,z)+1.8+.63*Math.sin(t*1.31+phase),z);
      const p=a.root.position,oldX=p.x,oldZ=p.z;
      let clip='Volar';
      if(a!==this.visitor)p.copyFrom(this.flight);
      else{
        this.elapsed+=dt;
        if(this.stage!=='return'&&(!perch||distanceXZ(p,perch)>16||this.stage==='perched'&&this.elapsed>4)){
          this.start.copyFrom(p);this.stage='return';this.elapsed=0;
        }
        if(this.stage==='return'){
          const mix=ease(this.elapsed/2.6);
          Vector3.LerpToRef(this.start,this.flight,mix,p);p.y+=Math.sin(mix*Math.PI)*.65;
          if(this.elapsed<.7)clip='Despegar';
          if(mix===1){this.visitor=undefined;this.cooldown=26+Math.random()*22;}
        }else if(perch){
          if(this.stage==='approach'){
            const mix=ease(this.elapsed/3);
            Vector3.LerpToRef(this.start,perch,mix,p);p.y+=Math.sin(mix*Math.PI)*.65;
            if(mix>.9)clip='Posarse';
            if(mix===1){this.stage='perched';this.elapsed=0;}
          }else{p.copyFrom(perch);clip='Posada';}
        }
      }
      if(Math.hypot(p.x-oldX,p.z-oldZ)>.001)a.root.rotation.y=Math.atan2(p.x-oldX,p.z-oldZ);
      a.animate(clip,dt,clip==='Volar'||clip==='Posada');
    }
  }
  get visiting(){return !!this.visitor;}
}
