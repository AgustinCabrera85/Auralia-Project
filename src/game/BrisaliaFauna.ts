import { Scene, Vector3 } from '@babylonjs/core';
import type { CharacterShadows } from './CharacterShadows';
import type { TraversalPosition, TraversalWorld } from './CharacterTraversalController';
import type { DogoCompanion } from './DogoCompanion';
import { integrateAirborneVertical, TRAVERSAL } from './traversalRules';
import { DOGO } from './DogoCatalog';
import { Animal, FaunaModels, distanceXZ, ease, type Point, type Species } from './FaunaAnimal';
import { horseWalkSpeed } from './HorseMotion';
import { SheepHerd, ButterflyMeadow } from './MeadowFauna';
import { EagleTerritory } from './EagleTerritory';
import { ShoreLizards, type PerchCandidate } from './ShoreLizards';
import type { RegionFrame } from '../world/geography/PlayableWorld';

type Habitat={frame:RegionFrame;height:(x:number,z:number)=>number;water:(x:number,z:number)=>number|null;
  rocks:(x:number,z:number)=>PerchCandidate[]};
type RidePhase='libre'|'acercando'|'subiendo'|'montado'|'bajando';
type HorseJump={takeoff:Vector3;lastBank:Vector3;speed:number;velocityY:number;elapsed:number;galloping:boolean};
const landingDuration=.12;
const forefootContact=.90;
// World units, calibrated to the 6.9-unit horse rig.
const horseStepHeight=1.65;
const maxWadingDepth=2.2;
const horseMaxGrade=1.05;
const horseGroundNormal=1/Math.hypot(1,horseMaxGrade);

// Offset, half-width and height in the GLB's normalized coordinates, rump to muzzle.
const horseBody=[[-.34,.10,.59],[-.20,.124,.62],[-.06,.123,.60],[.08,.112,.65],
  [.21,.098,.75],[.32,.067,.80],[.435,.055,.79]] as const;
const sheepBody=[[-.32,.207,.68],[-.12,.221,.71],[.09,.221,.69],[.29,.202,.80],[.421,.104,.79]] as const;
function missesBody(ox:number,oz:number,x:number,z:number,cx:number,cz:number,r:number){
  const ax=ox-cx,az=oz-cz,dx=x-ox,dz=z-oz,len=dx*dx+dz*dz;
  if(ax*ax+az*az<r*r&&ax*dx+az*dz>=0&&len>0)return true;
  const t=len?Math.max(0,Math.min(1,-(ax*dx+az*dz)/len)):0;
  return (ax+t*dx)**2+(az+t*dz)**2>=r*r;
}

export class BrisaliaFauna {
  private readonly models:FaunaModels;
  private readonly animals:Animal[];
  private readonly local:Animal[];
  private readonly groundActors:Animal[];
  private readonly herds:SheepHerd[];
  private readonly meadows:ButterflyMeadow[];
  private readonly lizards:ShoreLizards;
  private readonly territory:EagleTerritory;
  private focus?:Point;
  private dog:Point|null=null;
  private dogYaw=0;
  private contactNormal:{x:number;z:number}|null=null;
  private readonly horse:Animal;
  private readonly startingPlace:Vector3;
  private recallTarget:Vector3|null=null;
  private recallBlocked=false;
  private phase:RidePhase='libre';
  private jump:HorseJump|null=null;
  private landingTime=0;
  private readonly approachPath:Vector3[]=[];
  private facing=0;
  mountSide=-1;
  get approaching(){return this.phase==='acercando';}
  get riderYaw(){return this.phase==='montado'?this.yaw:this.facing;}
  private readonly onFoot=Vector3.Zero();
  get riderFooting(){return this.onFoot;}
  readonly riderGround=Vector3.Zero();
  seatWeight=0;
  readonly riderMotion={bounce:0,lean:0};

  constructor(scene:Scene,town:{x:number;z:number},shadows:CharacterShadows,
    private readonly freeSite:(x:number,z:number)=>boolean,habitat:Habitat,
    private readonly saveHorse:(position:{x:number;z:number;yaw:number})=>void){
    this.models=new FaunaModels(scene,shadows);
    const animal=(s:Species,scale:number,x:number,z:number,i=0)=>
      new Animal(s,scale,town.x+x,town.z+z,this.models,i);
    const group=(s:Species,scale:number,x:number,z:number,count:number,r:number,first:number)=>
      Array.from({length:count},(_,i)=>animal(s,scale*(1+.045*Math.sin(i*3+first)),
        x+r*Math.sin(i*2.4),z+r*Math.cos(i*2.4),first+i));
    this.horse=animal('Caballo_marron',6.9,20,31);
    this.startingPlace=this.horse.home.clone();
    this.herds=[new SheepHerd(group('Oveja',3.05,34,45,5,5,0)),new SheepHerd(group('Oveja',3.05,101,62,4,4,5))];
    this.meadows=[new ButterflyMeadow(group('Mariposa',.62,14,39,5,2.4,0)),
      new ButterflyMeadow(group('Mariposa',.62,85,57,5,2.8,5))];
    this.groundActors=[this.horse,...this.herds.flatMap(h=>h.members)];
    this.local=[...this.groundActors,...this.meadows.flatMap(m=>m.members)];
    const lizards=Array.from({length:3},(_,i)=>animal('Lagartija',.94,0,0,i));
    const birds=[animal('Aguila',4.8,0,0),animal('Aguila',4.95,0,0,1)];
    this.lizards=new ShoreLizards(lizards,habitat.rocks,habitat.water);
    this.territory=new EagleTerritory(scene,birds,habitat.frame,habitat.height,habitat.water);
    this.animals=[...this.local,...lizards,...birds];
  }
  get riding(){return this.phase!=='libre';}
  get airborne(){return this.jump!==null;}
  get riderJumpWeight(){return this.phase==='montado'&&(this.jump||this.landingTime>0)?Math.sin(Math.PI*this.horse.clipProgress):0;}
  travelSpeed(vertical:number,run:boolean,sprint:boolean):number{
    if(this.jump)return this.jump.speed;
    if(this.phase!=='montado')return 0;
    if(vertical<0)return vertical*.192*this.horse.scale;
    return vertical*(sprint?46:run?31.5:horseWalkSpeed);
  }
  get yaw(){return this.horse.root.rotation.y;}
  get horseRoot(){return this.horse.root;}
  get seat(){return this.riding&&!this.approaching?this.horse.seat:undefined;}
  get parkingPlace(){const {x,z}=this.jump?.takeoff??this.horse.root.position;return {x,z,yaw:this.yaw};}
  restoreHorse(parked?:{x:number;z:number;yaw:number}){
    this.recallTarget=null;this.recallBlocked=false;
    this.leave();
    const horse=this.horse;
    horse.home.copyFrom(this.startingPlace);
    if(parked)horse.home.set(parked.x,0,parked.z);
    horse.root.rotation.set(0,parked?.yaw??0,0);
    horse.placed=false;horse.nextPlacement=0;horse.root.position.copyFrom(horse.home);horse.root.setEnabled(false);
  }

  private place(a:Animal,world:TraversalWorld){
    for(let i=0;i<64;i++){
      const angle=i*2.4,r=i?3.5*Math.sqrt(i):0;
      const x=a.home.x+r*Math.sin(angle),z=a.home.z+r*Math.cos(angle);
      if(!this.freeSite(x,z)||world.navigationReady?.(x,z)===false)continue;
      if(a.species==='Oveja'&&this.groundActors.some(b=>b!==a&&b.placed&&
        distanceXZ({x,z},b.root.position)<(a.scale+b.scale)*.52))continue;
      const ground=world.fallbackHeight(x,z),hit=world.ground(x,z,ground+1.4,3,.45);
      if(!hit||hit.normalY<.9||(world.waterLevel?.(x,z)??-Infinity)>hit.height-.1||
        !world.headroom(x,hit.height+.1,z,a.scale))continue;
      const clearance=Math.max(.45,a.scale*.42);
      if([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dz])=>
        world.wall(x,hit.height+clearance*.5,z,dx,dz,clearance,.76)))continue;
      a.home.set(x,hit.height,z);a.root.position.copyFrom(a.home);a.placed=true;return;
    }
  }

  update(dt:number,exterior:boolean,focus:Point,world:TraversalWorld,dog?:DogoCompanion){
    this.focus=exterior?focus:undefined;
    this.dog=exterior&&dog?.follow.visible?dog.follow.position:null;
    this.dogYaw=dog?.follow.heading??0;
    if(!exterior&&(this.riding||this.recallTarget))this.leave();
    let message:string|undefined;
    for(const a of this.local){
      const wanted=exterior&&distanceXZ(a.root.position,focus)<(a.wanted?145:120);
      if(wanted&&!a.placed&&performance.now()>=a.nextPlacement){
        this.place(a,world);a.nextPlacement=performance.now()+1500;
      }
      const visible=a.show(wanted);
      if(a===this.horse&&this.recallTarget&&!wanted)this.endRecall();
      if(visible&&dt>0&&a===this.horse&&!this.riding){
        if(this.recallTarget)message=this.approachCaller(this.recallTarget,world,dt);
        else a.graze(dt,world);
      }
    }
    for(const herd of this.herds)herd.update(dt,focus,this.dog,world,this.stepSheep);
    for(const meadow of this.meadows)meadow.update(dt,dog??null,world,this.meadows.some(m=>m!==meadow&&m.visiting));
    this.lizards.update(dt,exterior,focus,this.dog,world);
    this.territory.update(dt,exterior,focus);
    return message;
  }

  private endRecall(){
    if(!this.recallTarget)return;
    this.recallTarget=null;
    this.saveHorse(this.parkingPlace);
  }

  callHorse(caller:Vector3,heading:number,world:TraversalWorld):string{
    const horse=this.horse,position=horse.root.position;
    if(this.riding)return 'Ya estás con el caballo.';
    if(this.recallTarget)return 'El caballo ya va hacia donde lo llamaste.';
    if(this.near(caller)&&this.mountingPath(caller,world))return 'El caballo está a tu lado. Presioná E para montar.';
    const local=!this.recallBlocked&&horse.root.isEnabled()&&distanceXZ(position,caller)<120;
    const bearing=local?Math.atan2(caller.x-position.x,caller.z-position.z):heading+Math.PI;
    for(const offset of [0,.8,-.8,1.6,-1.6,2.4,-2.4,Math.PI]){
      const yaw=bearing+offset,dx=Math.sin(yaw),dz=Math.cos(yaw);
      // Stop beside the caller, leaving enough room for Santi to reach the flank.
      const x=caller.x+dz*2.9-dx,z=caller.z-dx*2.9-dz;
      const ground=this.clearGround(x,z,caller,world,6.5);
      const gap=Math.hypot(x-caller.x,z-caller.z);
      if(!ground||world.wall(caller.x,caller.y+1,caller.z,(x-caller.x)/gap,(z-caller.z)/gap,gap,.76))continue;
      const target=new Vector3(x,ground.height,z);
      if(!local){
        // Start in the loaded sector. Trace backwards from a mountable spot
        // so the visible approach uses an open lane even beside a river or wall.
        const oldPosition=position.clone(),oldRotation=horse.root.rotation.clone();
        position.copyFrom(target);horse.root.rotation.set(0,yaw,0);
        const clear=horseBody.every(([along,width])=>{
          const cx=x+along*horse.scale*dx,cz=z+along*horse.scale*dz;
          return !!this.clearGround(cx,cz,target,world,6.5)&&
            this.canPass(cx,cz,cx,cz,ground.height,width*horse.scale,5.2,horse)&&
            !world.wall(cx,ground.height+1.5,cz,dz,-dx,width*horse.scale,.76)&&
            !world.wall(cx,ground.height+1.5,cz,-dz,dx,width*horse.scale,.76);
        });
        if(!clear||!this.moveBody(horse,x,z,yaw,world)){
          position.copyFrom(oldPosition);horse.root.rotation.copyFrom(oldRotation);continue;
        }
        for(let step=1;step<=14;step++)
          if(!this.moveBody(horse,x-step*dx,z-step*dz,yaw,world))break;
        horse.placed=true;horse.show(true);
      }
      this.recallBlocked=false;this.recallTarget=target;this.saveHorse(this.parkingPlace);
      return 'Llamaste al caballo. Va hacia donde estás.';
    }
    return 'Buscá un claro con suelo firme para llamar al caballo.';
  }

  private approachCaller(target:Vector3,world:TraversalWorld,dt:number):string|undefined{
    const horse=this.horse,p=horse.root.position,distance=distanceXZ(target,p);
    if(distance<.18){this.endRecall();return 'El caballo llegó al punto de llamada.';}
    const desired=Math.atan2(target.x-p.x,target.z-p.z),delta=desired-this.yaw;
    const angle=Math.atan2(Math.sin(delta),Math.cos(delta));
    const yaw=this.yaw+Math.max(-3*dt,Math.min(3*dt,angle));
    const trot=distance>7;
    const length=Math.abs(angle)>.32?0:Math.min(distance,dt*(trot?12:horseWalkSpeed));
    if(!this.moveBody(horse,p.x+Math.sin(yaw)*length,p.z+Math.cos(yaw)*length,yaw,world)){
      this.recallBlocked=true;this.endRecall();return 'El paso está bloqueado. Volvé a llamarlo para que se acerque por otro lado.';
    }
    horse.animate(length>0?(trot?'Trote':'Paso'):(angle<0?'Giro_izquierda':'Giro_derecha'),dt);
  }

  private canPass(ox:number,oz:number,x:number,z:number,y:number,radius:number,height:number,
    self:Animal|'dog'|'player',includeOwner=true){
    if(self!=='dog'&&this.dog&&y<this.dog.y+DOGO.height&&y+height>this.dog.y){
      const dx=.44*Math.sin(this.dogYaw),dz=.44*Math.cos(this.dogYaw);
      for(const i of [-1,0,1])
        if(!missesBody(ox,oz,x,z,this.dog.x+i*dx,this.dog.z+i*dz,radius+DOGO.radius))return false;
    }
    if(includeOwner&&self!=='player'&&this.focus&&!this.riding&&y<this.focus.y+TRAVERSAL.playerHeight&&y+height>this.focus.y&&
      !missesBody(ox,oz,x,z,this.focus.x,this.focus.z,radius+TRAVERSAL.playerRadius))return false;
    for(const a of this.groundActors){
      if(a===self||!a.root.isEnabled())continue;
      const p=a.root.position,horse=a===this.horse;
      if(y>=p.y+a.scale*.85||y+height<=p.y)continue;
      const reach=a.scale*.56+radius;
      if(p.x<Math.min(ox,x)-reach||p.x>Math.max(ox,x)+reach||
        p.z<Math.min(oz,z)-reach||p.z>Math.max(oz,z)+reach)continue;
      const sin=Math.sin(a.root.rotation.y)*a.scale,cos=Math.cos(a.root.rotation.y)*a.scale;
      for(const [d,r,h] of horse?horseBody:sheepBody)
        if(y<p.y+h*a.scale&&!missesBody(ox,oz,x,z,p.x+d*sin,p.z+d*cos,radius+r*a.scale))return false;
    }
    return true;
  }

  walkerWorld(world:TraversalWorld,dog=false):TraversalWorld{
    if(!this.focus)return world;
    const ground:TraversalWorld['ground']=dog?world.ground:(x,z,origin,max,r)=>{
      let hit=world.ground(x,z,origin,max,r);
      const consider=(cx:number,cz:number,top:number,width:number)=>{
        const distance=Math.hypot(x-cx,z-cz);
        if(distance>=width)return;
        const y=top-.24*width*(distance/width)**2;
        if(y<=origin+.001&&y>=origin-max&&(!hit||y>hit.height))hit={height:y,normalY:1};
      };
      for(const a of this.groundActors){
        const p=a.root.position;
        if(!a.root.isEnabled()||Math.abs(x-p.x)>a.scale*.56||Math.abs(z-p.z)>a.scale*.56)continue;
        const sin=Math.sin(a.root.rotation.y)*a.scale,cos=Math.cos(a.root.rotation.y)*a.scale;
        for(const [d,width,h] of a===this.horse?horseBody:sheepBody)
          consider(p.x+d*sin,p.z+d*cos,p.y+h*a.scale,width*a.scale);
      }
      if(this.dog){
        for(const i of [-1,0,1])consider(this.dog.x+i*.44*Math.sin(this.dogYaw),this.dog.z+i*.44*Math.cos(this.dogYaw),
          this.dog.y+DOGO.height*(i===1?.96:.8),DOGO.radius);
      }
      return hit;
    };
    return {...world,ground,canMove:(x,z,ox,oz,y)=>{
      if(!world.canMove(x,z,ox,oz,y))return false;
      if(!dog)return this.canPass(ox,oz,x,z,y,TRAVERSAL.playerRadius,TRAVERSAL.playerHeight,'player');
      const dx=.44*Math.sin(this.dogYaw),dz=.44*Math.cos(this.dogYaw);
      for(const i of [-1,0,1]){
        // Dogo rears onto his hind legs to greet Santi at a distance of .95.
        if(!this.canPass(ox+i*dx,oz+i*dz,x+i*dx,z+i*dz,y,DOGO.radius,DOGO.height,'dog',i===0))return false;
      }
      return true;
    }};
  }

  private canSweepBody(a:Animal,x:number,z:number,yaw:number,world:TraversalWorld,feetY:number,airborne=false){
    const p=a.root.position,horse=a===this.horse;
    const sin=Math.sin(yaw)*a.scale,cos=Math.cos(yaw)*a.scale;
    const oldSin=Math.sin(a.root.rotation.y)*a.scale,oldCos=Math.cos(a.root.rotation.y)*a.scale;
    for(const [offset,r] of horse?horseBody:sheepBody){
      const ox=p.x+oldSin*offset,oz=p.z+oldCos*offset,nx=x+sin*offset,nz=z+cos*offset;
      const dx=nx-ox,dz=nz-oz,d=Math.hypot(dx,dz),radius=r*a.scale;
      if(!this.canPass(ox,oz,nx,nz,feetY,radius,horse?5.2:2.3,a))return false;
      if(d>.0001){
        const ux=dx/d,uz=dz/d;
        for(const side of [-radius,0,radius]){
          const sx=side*uz,sz=-side*ux;
          if(world.navigationReady?.(ox+sx,oz+sz)===false)return false;
          const reach=d+(side===0?radius:0);
          // Each section of a long body follows its own part of a walkable ramp.
          // Limit the grade so a tall obstacle cannot raise the collision probes.
          const gradeLimit=horseMaxGrade*Math.hypot(ox+sx-p.x,oz+sz-p.z);
          const floor=horse&&!airborne?world.fallbackHeight(ox+sx,oz+sz):feetY;
          const base=feetY+Math.max(-gradeLimit,Math.min(gradeLimit,floor-feetY));
          const hoofSpan=horse&&offset>=-.20&&offset<=.21;
          const wall=world.wall(ox+sx,base+(horse?1.5:.82),oz+sz,ux,uz,reach,horse?horseGroundNormal:.76)??
            (hoofSpan?world.wall(ox+sx,base+(airborne?.20:.69),oz+sz,ux,uz,reach,horseGroundNormal):null);
          const stepOver=horse&&!airborne&&wall?.rockTopY!==undefined&&
            wall.rockTopY<=Math.max(feetY,world.fallbackHeight(wall.pointX,wall.pointZ))+horseStepHeight;
          if(wall&&!stepOver){
            if(horse)this.contactNormal={x:wall.normalX,z:wall.normalZ};
            return false;
          }
          if(!world.canMove(nx+sx,nz+sz,ox+sx,oz+sz,base))return false;
        }
      }
    }
    return true;
  }

  private moveBody(a:Animal,x:number,z:number,yaw:number,world:TraversalWorld){
    const p=a.root.position,horse=a===this.horse;
    this.contactNormal=null;
    const hit=this.clearGround(x,z,p,world,horse?6.5:2.35,horse);
    if(!hit||!this.canSweepBody(a,x,z,yaw,world,p.y))return false;
    if(horse){
      const stance=this.horseStance(x,hit.height,z,yaw,world);
      if(!stance)return false;
      a.root.rotation.x=stance.pitch;a.root.rotation.z=stance.roll;
    }
    p.set(x,hit.height,z);a.root.rotation.y=yaw;
    return true;
  }

  private horseStance(x:number,y:number,z:number,yaw:number,world:TraversalWorld){
    const scale=this.horse.scale,sin=Math.sin(yaw)*scale,cos=Math.cos(yaw)*scale;
    const foot=(side:number,d:number)=>{
      const fx=x+sin*d+cos*side,fz=z+cos*d-sin*side;
      const support=world.ground(fx,fz,y+2.5,5,.24);
      if(!support?.rockId)return support?.height;
      // A hoof can lift onto a small stone without tipping the whole barrel.
      const soil=world.fallbackHeight(fx,fz);
      return support.height-soil<=horseStepHeight?soil:support.height;
    };
    const front=foot(0,.19),rear=foot(0,-.19),left=foot(-.08,0),right=foot(.08,0);
    if(front==null||rear==null||left==null||right==null)return null;
    const pitch=(front-rear)/(.38*scale),roll=(right-left)/(.16*scale);
    if(Math.abs(pitch)>horseMaxGrade||Math.abs(roll)>horseMaxGrade)return null;
    return {pitch:-Math.atan(pitch),roll:Math.atan(roll)};
  }

  private stepSheep=(a:Animal,x:number,z:number,yaw:number,world:TraversalWorld)=>
    this.freeSite(x,z)&&this.moveBody(a,x,z,yaw,world);

  near(p:TraversalPosition){
    const h=this.horse.root.position;
    return !!this.horse.seat&&this.horse.root.isEnabled()&&Math.abs(h.y-p.y)<1.8&&Math.hypot(h.x-p.x,h.z-p.z)<4.8;
  }
  get hint(){
    if(this.phase==='subiendo'||this.approaching)return 'Subiendo al caballo…';
    if(this.phase==='bajando')return 'Bajando del caballo…';
    return this.riding?'W/S avanzar y recular · A/D girar · Shift trote · doble Shift galope · Espacio saltar · E bajar':'E · Montar el caballo';
  }
  private mountingPath(p:TraversalPosition,world:TraversalWorld){
    const h=this.horse.root.position,sin=Math.sin(this.yaw),cos=Math.cos(this.yaw);
    const side=(p.x-h.x)*cos-(p.z-h.z)*sin>=0?1:-1;
    const along=(p.x-h.x)*sin+(p.z-h.z)*cos;
    const walking=this.walkerWorld(world);
    for(const flank of [side,-side]){
      const path=(stops:number[])=>{
        const route:Vector3[]=[];
        let from=new Vector3(p.x,p.y,p.z);
        for(const z of stops){
          const x=h.x+cos*flank*1.64+sin*z,nz=h.z-sin*flank*1.64+cos*z;
          const d=Math.hypot(x-from.x,nz-from.z);
          if(d<.03)continue;
          const hit=this.clearGround(x,nz,from,walking,TRAVERSAL.playerHeight);
          if(!hit||walking.wall(from.x,from.y+1,from.z,(x-from.x)/d,(nz-from.z)/d,d,.76))return false;
          from=new Vector3(x,hit.height,nz);route.push(from);
        }
        this.approachPath.splice(0,this.approachPath.length,...route);
        this.onFoot.copyFrom(from);this.mountSide=flank;return true;
      };
      if(path([-.12])||path([along,-.12]))return true;
    }
    return false;
  }
  interact(p:TraversalPosition,world:TraversalWorld,heading=this.yaw):string|null{
    if(!this.riding){
      if(!this.near(p))return null;
      if(!this.mountingPath(p,world))return 'Acercate por un costado despejado del caballo.';
      this.endRecall();
      this.riderGround.copyFromFloats(p.x,p.y,p.z);this.facing=heading;
      this.phase='acercando';
    }else if(this.phase==='montado'){
      if(this.jump)return 'Esperá a tocar el suelo para bajar.';
      const h=this.horse.root.position;
      for(const angle of [Math.PI/2,-Math.PI/2,Math.PI*.7,-Math.PI*.7]){
        const x=h.x+3*Math.sin(this.yaw+angle),z=h.z+3*Math.cos(this.yaw+angle);
        const hit=this.clearGround(x,z,h,world,4);
        if(!hit||!this.canPass(h.x,h.z,x,z,hit.height,TRAVERSAL.playerRadius,TRAVERSAL.playerHeight,this.horse)||
          world.wall(h.x,h.y+1,h.z,(x-h.x)/3,(z-h.z)/3,3,.76))continue;
        this.onFoot.set(x,hit.height,z);this.mountSide=Math.sign(angle);this.landingTime=0;
        this.phase='bajando';this.facing=this.yaw;return '';
      }
      return 'Acercate a un tramo llano para bajar.';
    }
    return '';
  }
  private clearGround(x:number,z:number,from:Vector3,world:TraversalWorld,height:number,horse=false){
    if(world.navigationReady?.(x,z)===false||!world.canMove(x,z,from.x,from.z,from.y))return null;
    const reach=horse?horseStepHeight+.12:1.25;
    const hit=world.ground(x,z,from.y+reach,2*reach,.55);
    if(!hit||(world.waterLevel?.(x,z)??-Infinity)>hit.height+(horse?maxWadingDepth:.1))return null;
    // The horse can step over a low stone even when its rim has a steep normal.
    // Check the barrel and rider from above hoof height, keeping the same ceiling.
    const step=horse?horseStepHeight:0;
    if(hit.normalY<(horse&&!hit.rockId?horseGroundNormal:.76)){
      if(!horse||!hit.rockId)return null;
      const top=world.solidTop(x,z,from.y+height,height+1.25,hit.rockId);
      if(!top||top.height-world.fallbackHeight(x,z)>step||top.height-from.y>step)return null;
    }
    // Keep the full overhead check for walls, beams and doorways. Only a
    // verified step-sized rock may occupy the space swept by the lower legs.
    if(!world.headroom(x,hit.height+.1,z,height,hit.rockId)){
      if(!horse)return null;
      const top=world.solidTop(x,z,hit.height+height,height+.1);
      if(!top||top.height>world.fallbackHeight(x,z)+step||
        !world.headroom(x,hit.height+.1,z,height,top.rockId))return null;
      return {...hit,height:Math.max(hit.height,top.height),rockId:top.rockId};
    }
    return hit;
  }

  private stepJump(jump:HorseJump,dt:number,world:TraversalWorld,sprint:boolean){
    const a=this.horse,p=a.root.position,yaw=this.yaw;
    const steps=Math.ceil(dt*Math.max(60,Math.abs(jump.speed)/.65));
    const frame=dt/steps;
    let aboveGround=0;
    for(let i=0;i<steps;i++){
      const air=integrateAirborneVertical(jump.velocityY,frame);
      jump.velocityY=air.velocityY;
      let nextY=p.y+air.deltaY;
      const distance=jump.speed*frame,nx=p.x+Math.sin(yaw)*distance,nz=p.z+Math.cos(yaw)*distance;
      // Sweep from above both ends of a walkable incline. A downward-only
      // ray from the old hoof height misses an uphill face as it overtakes the arc.
      const origin=Math.max(nextY,p.y)+.08+Math.abs(distance)*horseMaxGrade;
      let ground=world.ground(p.x,p.z,origin,TRAVERSAL.maxFallResetHeight,.55);
      if(nextY>p.y&&!world.headroom(p.x,p.y+.1,p.z,6.5+air.deltaY,ground?.rockId)){
        nextY=p.y;jump.velocityY=0;
      }
      if(jump.speed&&world.navigationReady?.(nx,nz)!==false){
        const landing=world.ground(nx,nz,origin,TRAVERSAL.maxFallResetHeight,.55);
        const wet=world.waterLevel?.(nx,nz)??-Infinity;
        const floor=landing?.height??world.fallbackHeight(nx,nz);
        const above=nextY>floor&&nextY>wet;
        const canLand=landing&&landing.normalY>=(landing.rockId ? .76 : horseGroundNormal)&&wet<=landing.height+maxWadingDepth;
        const feetY=Math.max(Math.min(nextY,p.y),Math.min(floor,origin));
        if((above||canLand)&&world.headroom(nx,Math.max(nextY,landing?.height??-Infinity)+.1,nz,6.5,landing?.rockId)&&
          this.canSweepBody(a,nx,nz,yaw,world,feetY,true)){
          p.x=nx;p.z=nz;ground=landing;
          if(canLand&&distanceXZ(jump.lastBank,p)>=1&&
            this.horseStance(nx,landing.height,nz,yaw,world)&&
            world.headroom(nx,landing.height+.1,nz,6.5,landing.rockId))
            jump.lastBank.set(nx,landing.height,nz);
        }
      }
      jump.elapsed+=frame;
      aboveGround=nextY-(ground?.height??jump.takeoff.y);
      const water=world.waterLevel?.(p.x,p.z)??-Infinity;
      if(nextY<=water&&water-(ground?.height??-Infinity)>maxWadingDepth){
        p.copyFrom(jump.lastBank);
        if(!this.moveBody(a,p.x,p.z,yaw,world))p.copyFrom(jump.takeoff);
        this.jump=null;break;
      }
      if(ground&&aboveGround<=.001){
        p.y=ground.height;
        if(!this.moveBody(a,p.x,p.z,yaw,world)){
          p.copyFrom(jump.lastBank);
          if(!this.moveBody(a,p.x,p.z,yaw,world))p.copyFrom(jump.takeoff);
        }
        this.jump=null;break;
      }
      if(!ground&&nextY<jump.takeoff.y-TRAVERSAL.maxFallResetHeight){
        p.copyFrom(jump.takeoff);this.jump=null;break;
      }
      p.y=nextY;
    }
    // Time to contact aligns hoof extension to a higher or lower landing.
    const vy=jump.velocityY,g=TRAVERSAL.gravity;
    const remaining=(vy+Math.sqrt(vy*vy+2*g*Math.max(0,aboveGround)))/g;
    const progress=this.jump?jump.elapsed/Math.max(.001,jump.elapsed+remaining):1;
    if(!this.jump)this.landingTime=landingDuration;
    a.animate('Salto',0,false,forefootContact*progress);
    this.riderGround.copyFrom(p);
    return sprint&&jump.galloping&&jump.speed>0?'Galope':'Salto';
  }

  private turnToward(yaw:number,dt:number){
    const delta=yaw-this.facing,angle=Math.atan2(Math.sin(delta),Math.cos(delta));
    this.facing+=Math.max(-5*dt,Math.min(5*dt,angle*(1-Math.exp(-dt*12))));
    return Math.abs(angle);
  }

  step(dt:number,horizontal:number,vertical:number,run:boolean,sprint:boolean,world:TraversalWorld,jumpPressed=false){
    const a=this.horse,h=a.root.position;
    if(this.approaching){
      if(dt<=0)return;
      const target=this.approachPath[0],entryYaw=this.yaw-this.mountSide*1.18;
      if(!target){
        if(this.turnToward(entryYaw,dt)<.10)this.phase='subiendo';
        return;
      }
      const p=this.riderGround,delta=target.subtract(p),distance=delta.length();
      const fraction=Math.min(1,dt*4.6/Math.max(.001,distance));
      const next=Vector3.Lerp(p,target,fraction),walking=this.walkerWorld(world);
      const hit=this.clearGround(next.x,next.z,p,walking,TRAVERSAL.playerHeight);
      if(!hit){this.leave();return;}
      p.set(next.x,hit.height,next.z);
      const direction=Math.atan2(delta.x,delta.z);
      const entryTurn=entryYaw-direction;
      const orient=this.approachPath.length===1?1-ease(distance/1.6):0;
      this.turnToward(direction+orient*Math.atan2(Math.sin(entryTurn),Math.cos(entryTurn)),dt);
      if(fraction===1)this.approachPath.shift();
      return;
    }
    if(this.phase==='subiendo'||this.phase==='bajando'){
      const up=this.phase==='subiendo';
      const finished=a.animate(up?'Recibir_jinete':'Desmontar_jinete',up?dt*.76:dt,false);
      this.seatWeight=up?a.clipProgress:1-a.clipProgress;
      const turn=up?1-ease((this.seatWeight-.38)/.44):0;
      this.turnToward(this.yaw-this.mountSide*1.18*turn,dt);
      // Bring the rider up alongside the barrel before crossing the back.
      Vector3.LerpToRef(this.onFoot,h,ease((this.seatWeight-.38)/.62),this.riderGround);
      if(finished){this.phase=up?'montado':'libre';this.seatWeight=up?1:0;this.riderGround.copyFrom(up?h:this.onFoot);}
      return;
    }
    if(this.phase!=='montado'||dt<=0)return;
    const speed=this.travelSpeed(vertical,run,sprint);
    if(jumpPressed&&!this.jump&&this.clearGround(h.x,h.z,h,world,6.8,true)){
      this.landingTime=0;
      // Preserve the running approach through takeoff. On a rise the hind
      // legs push off along the grade as well as upward.
      const launchSpeed=speed<=0?speed:sprint?speed*1.18:run?speed*1.12:8;
      const aheadX=h.x+Math.sin(this.yaw),aheadZ=h.z+Math.cos(this.yaw);
      const ahead=world.ground(aheadX,aheadZ,h.y+1,2,.3);
      const grade=ahead&&ahead.normalY>=horseGroundNormal?ahead.height-h.y:0;
      const lift=speed<=0?TRAVERSAL.initialJumpSpeed:sprint?17.4:run?14.8:11.5;
      const slopeImpulse=Math.max(-10,Math.min(15,Math.max(0,launchSpeed)*grade*.8));
      this.jump={takeoff:h.clone(),lastBank:h.clone(),speed:launchSpeed,
        velocityY:lift+slopeImpulse,elapsed:0,galloping:sprint&&speed>0};
    }
    if(this.jump){
      this.riderMotion.bounce*=Math.exp(-dt*12);
      this.riderMotion.lean*=Math.exp(-dt*6);
      return this.stepJump(this.jump,dt,world,sprint);
    }
    const turnRate=vertical===0?2.65:sprint?1.45:run?1.85:2.30;
    const yaw=this.yaw+horizontal*dt*turnRate;
    const distance=speed*dt;
    // Sample ground and headroom at most one world unit apart, even at a gallop.
    const steps=Math.ceil(Math.abs(distance));
    let travelled=false;
    if(steps>0){
      const dx=Math.sin(yaw)*distance/steps,dz=Math.cos(yaw)*distance/steps;
      for(let i=0;i<steps;i++){
        if(!this.moveBody(a,h.x+dx,h.z+dz,yaw,world)){
          const n=this.contactNormal,len=n?Math.hypot(n.x,n.z):0;
          if(!n||!(len>.01))break;
          const tx=n.z/len,tz=-n.x/len,slide=dx*tx+dz*tz;
          if(Math.abs(slide)<.25*Math.hypot(dx,dz)||!this.moveBody(a,h.x+tx*slide,h.z+tz*slide,yaw,world))break;
        }
        travelled=true;
      }
    }
    const steered=yaw!==this.yaw;
    let turned=steered&&this.moveBody(a,h.x,h.z,yaw,world);
    if(steered&&!turned){
      // With the nose against a wall the croup can still swing out. Keep the
      // contacting end still and sweep the rest of the horse around it.
      const pivot=(vertical<0?-.34:.435)*a.scale;
      const x=h.x+pivot*(Math.sin(this.yaw)-Math.sin(yaw));
      const z=h.z+pivot*(Math.cos(this.yaw)-Math.cos(yaw));
      turned=this.moveBody(a,x,z,yaw,world);
    }
    const clip=travelled?(speed<0?'Recular':sprint?'Galope':run?'Trote':'Paso'):
      turned&&horizontal<0?'Giro_izquierda':turned?'Giro_derecha':'Reposo_montado';
    const cadence=clip==='Galope'?1.9:clip==='Trote'?1.55:1;
    if(this.landingTime>0){
      this.landingTime=Math.max(0,this.landingTime-dt);
      a.animate('Salto',0,false,1-(1-forefootContact)*this.landingTime/landingDuration);
    }else if(clip==='Reposo_montado')a.rest(dt,world,true);
    else a.animate(clip,dt*cadence);
    this.riderGround.copyFrom(h);
    const beat=a.stridePhase*Math.PI*2;
    const bounce=clip==='Trote'?.077*(.5+.5*Math.cos(2*beat+.8)):clip==='Galope'?.045*Math.sin(beat-.25):0;
    this.riderMotion.bounce+=(bounce-this.riderMotion.bounce)*(1-Math.exp(-dt*25));
    const lean=clip==='Galope'?.53:clip==='Trote'?.10:0;
    this.riderMotion.lean+=(lean-this.riderMotion.lean)*(1-Math.exp(-dt*7));
    return clip;
  }
  leave(){
    this.endRecall();
    this.landingTime=0;
    this.riderMotion.lean=this.riderMotion.bounce=0;
    if(this.jump)this.horse.root.position.copyFrom(this.jump.takeoff);
    this.jump=null;this.phase='libre';this.seatWeight=0;this.approachPath.length=0;
  }
  dispose(){this.leave();this.territory.dispose();for(const a of this.animals)a.dispose();this.models.dispose();}
}
