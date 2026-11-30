import { Vector3 } from '@babylonjs/core';
import { Animal, distanceXZ, type Point } from './FaunaAnimal';
import type { TraversalWorld } from './CharacterTraversalController';

export type PerchCandidate={id:string;x:number;z:number;top:number;radius:number};
type Lizard={animal:Animal;rock?:PerchCandidate;target?:Vector3;wait:number;startled:boolean};

export class ShoreLizards {
  private readonly lizards:Lizard[];
  private scanIn=0;
  constructor(animals:Animal[],private readonly rocks:(x:number,z:number)=>PerchCandidate[],
    private readonly water:(x:number,z:number)=>number|null){
    this.lizards=animals.map(animal=>({animal,wait:1+animal.index,startled:false}));
  }
  private support(rock:PerchCandidate,x:number,z:number,world:TraversalWorld){
    const top=rock.top+2;
    const hit=world.ground(x,z,top,30,0);
    return hit?.rockId===rock.id&&hit.normalY>.68&&hit.height>(this.water(x,z)??-Infinity)+.06?hit.height:null;
  }
  private byWater(rock:PerchCandidate){
    for(const r of [0,5,15,30])for(let i=0;i<(r?8:1);i++){
      const angle=i*Math.PI/4,level=this.water(rock.x+r*Math.sin(angle),rock.z+r*Math.cos(angle));
      if(level!==null&&Math.abs(rock.top-level)<18)return true;
    }
    return false;
  }
  update(dt:number,active:boolean,focus:Point,dog:Point|null,world:TraversalWorld){
    this.scanIn-=dt;
    if(active&&this.scanIn<=0){
      this.scanIn=1.4;
      const candidates=this.rocks(focus.x,focus.z).sort((a,b)=>distanceXZ(a,focus)-distanceXZ(b,focus));
      const used=new Set<string>();
      for(const l of this.lizards){
        if(l.rock&&candidates.some(c=>c.id===l.rock!.id))used.add(l.rock.id);
        else{l.rock=undefined;l.target=undefined;l.animal.placed=false;}
      }
      for(const rock of candidates){
        const l=this.lizards.find(l=>!l.rock);if(!l)break;
        if(used.has(rock.id)||!this.byWater(rock))continue;
        for(const [u,v] of [[0,0],[.25,.2],[-.2,.28],[.18,-.27]]){
          const x=rock.x+u*rock.radius,z=rock.z+v*rock.radius;
          const y=this.support(rock,x,z,world);if(y===null)continue;
          l.rock=rock;l.startled=false;l.animal.placed=true;
          l.animal.root.position.set(x,y+.015,z);l.animal.home.copyFrom(l.animal.root.position);
          used.add(rock.id);break;
        }
      }
    }
    for(const l of this.lizards){
      const a=l.animal,p=a.root.position,rock=l.rock;
      if(!a.show(active&&!!rock&&distanceXZ(p,focus)<93)||!dt||!rock)continue;
      const threat=dog&&distanceXZ(dog,p)<distanceXZ(focus,p)?dog:focus;
      const close=distanceXZ(p,threat)<6&&Math.abs(p.y-threat.y)<5;
      l.wait-=dt;
      if(!l.target&&(l.wait<=0||close&&!l.startled)){
        const heading=close?Math.atan2(p.x-threat.x,p.z-threat.z):Math.random()*Math.PI*2;
        for(const offset of [0,.9,-.9,1.8,-1.8,Math.PI]){
          const stride=Math.min(1.6,rock.radius*.5),x=p.x+Math.sin(heading+offset)*stride,z=p.z+Math.cos(heading+offset)*stride;
          const y=this.support(rock,x,z,world);
          if(y!==null&&Math.abs(y-p.y)<stride*.65){l.target=new Vector3(x,y,z);break;}
        }
        l.wait=1.7+Math.random()*3.7;
      }
      l.startled=close;
      let moving=false;
      if(l.target){
        const dx=l.target.x-p.x,dz=l.target.z-p.z,d=Math.hypot(dx,dz),k=Math.min(1,dt*5.4/Math.max(.001,d));
        const x=p.x+dx*k,z=p.z+dz*k,y=this.support(rock,x,z,world);
        if(y===null)l.target=undefined;
        else{a.root.rotation.y=Math.atan2(dx,dz);p.set(x,y+.015,z);moving=true;if(k===1)l.target=undefined;}
      }
      a.animate(moving?'Carrera_corta':close?'Vigilar':'Reposo',dt*(moving?1.9:1));
    }
  }
}
