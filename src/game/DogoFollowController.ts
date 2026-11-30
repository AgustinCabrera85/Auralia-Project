import { DOGO, type DogoLocomotion } from './DogoCatalog';
import type { TraversalWorld, TraversalPosition } from './CharacterTraversalController';
import { dogSupport, dogWalkEdge, dogDetour, findDogJump, clearJumpArc, jumpPoint,
  CROUCH_TIME, LAND_TIME, findDogLedge, climbBody, type DogClimb, type DogJump } from './DogoNavigation';

export type DogoTarget = TraversalPosition & { heading:number; supported:boolean; swimming?:boolean; mountedSpeed?:number; context:string };
const distance=(a:TraversalPosition,b:TraversalPosition)=>Math.hypot(a.x-b.x,a.z-b.z);
const angleDelta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

/** Bounded trail following and local avoidance; shares Santi's world queries. */
export class DogoFollowController {
  readonly position:TraversalPosition={x:0,y:0,z:0};
  heading=0;
  locomotion:DogoLocomotion='idle';
  speed=0;
  gaitSpeed=0;
  angularSpeed=0;
  pitch=0;
  roll=0;
  sniffing=false;
  visible=false;
  recoveries=0;
  private context='';
  private trail:TraversalPosition[]=[];
  private lastTarget:TraversalPosition|null=null;
  private following=false;
  private stalled=0;
  private idleTime=0;
  private curious:TraversalPosition|null=null;
  private observed:TraversalPosition|null=null;
  private seed=1731;
  private playerSpeed=0;
  private travelSpeed=0;
  private guideHeading=0;
  private sniffRemaining=0;
  private nextInterest:'sniff'|'explore'='sniff';
  private grade=0;
  searching=false;
  private jump:DogJump|null=null;
  private liningUp:DogJump|null=null;
  climb:DogClimb|null=null;
  private detour:TraversalPosition[]=[];
  private planner:ReturnType<typeof dogDetour>|null=null;
  private probeIn=0;
  private blockedSeconds=0;
  private clearToOwner=true;
  private sightIn=0;
  get jumping(){return this.jump!==null;}
  get jumpPhase(){
    const j=this.jump;if(!j)return 0;
    if(j.elapsed<CROUCH_TIME)return .27*j.elapsed/CROUCH_TIME;
    const flightTime=j.elapsed-CROUCH_TIME;
    if(flightTime<j.flight)return .27+.43*flightTime/j.flight;
    return Math.min(1,.70+.30*(flightTime-j.flight)/LAND_TIME);
  }

  /** Four support probes fit the body to the same surface used by its feet. */
  private fitSlope(dt:number,world:TraversalWorld,swimming:boolean):void {
    let pitch=0,roll=0;
    if(!swimming){
      const forwardX=Math.sin(this.heading),forwardZ=Math.cos(this.heading);
      const probe=(along:number,side:number)=>world.ground(
        this.position.x+forwardX*along+forwardZ*side,
        this.position.z+forwardZ*along-forwardX*side,this.position.y+1.1,2.5,.06);
      const front=probe(.55,0),back=probe(-.55,0),left=probe(0,-.28),right=probe(0,.28);
      if(front&&back)pitch=-Math.atan2(front.height-back.height,1.1);
      if(left&&right)roll=Math.atan2((right.height-left.height)*Math.cos(pitch),.56);
    }
    this.grade=-Math.tan(pitch);
    const blend=1-Math.exp(-dt*8);
    this.pitch+=clamp((clamp(pitch,-.84,.84)-this.pitch)*blend,-1.8*dt,1.8*dt);
    this.roll+=clamp((clamp(roll,-.64,.64)-this.roll)*blend,-1.4*dt,1.4*dt);
  }

  private random():number{
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }

  private explore(target:DogoTarget,world:TraversalWorld):TraversalPosition|null{
    for(let i=0;i<8;i++){
      const angle=this.random()*Math.PI*2,radius=3+this.random()*3;
      const x=target.x+Math.sin(angle)*radius,z=target.z+Math.cos(angle)*radius;
      const support=dogSupport(x,z,this.position.y,world);
      if(!support||support.swimming||Math.hypot(x-this.position.x,z-this.position.z)<2)continue;
      if(world.canMove(x,z,this.position.x,this.position.z,this.position.y)&&
        world.headroom(x,support.y,z,DOGO.height))return {x,y:support.y,z};
    }
    return null;
  }

  private advanceJump(dt:number,world:TraversalWorld):void{
    const j=this.jump!;
    const phase=(s:number)=>clamp((s-CROUCH_TIME)/j.flight,0,1);
    const previous=phase(j.elapsed);j.elapsed+=dt;
    const next=phase(j.elapsed),p=jumpPoint(j,next);
    const landing=next===1?dogSupport(p.x,p.z,p.y,world):null;
    if(!clearJumpArc(j,previous,next,world)||next===1&&(!landing||Math.abs(landing.y-p.y)>.2)){
      Object.assign(this.position,j.start);this.jump=null;this.probeIn=0;this.travelSpeed=0;return;
    }
    this.speed=this.gaitSpeed=distance(p,this.position)/dt;Object.assign(this.position,p);
    this.angularSpeed=0;this.sniffing=false;this.pitch*=Math.exp(-dt*10);this.roll*=Math.exp(-dt*10);
    this.locomotion='jump';
    if(j.elapsed>=CROUCH_TIME+j.flight+LAND_TIME){this.jump=null;this.locomotion='walk';this.probeIn=0;}
  }

  private reset(target:DogoTarget,world:TraversalWorld,ownerRoute:TraversalWorld=world):boolean {
    if(!target.supported)return false;
    // Prefer the front flank, then search Santi's immediate reachable area.
    for(const radius of [4,2])for(const offset of [-.55,.55,-1.2,1.2,Math.PI,0]){
      const angle=target.heading+(target.mountedSpeed===undefined?Math.PI/3:Math.PI)+offset;
      const x=target.x+Math.sin(angle)*radius,z=target.z+Math.cos(angle)*radius;
      const support=dogSupport(x,z,target.y,world,true);
      if(!support||Math.abs(support.y-target.y)>2.4||!ownerRoute.canMove(x,z,target.x,target.z,target.y)||
        !world.canMove(x,z,x,z,support.y)||
        !world.headroom(x,support.y,z,DOGO.height))continue;
      const wall=world.wall(target.x,target.y+.7,target.z,(x-target.x)/radius,(z-target.z)/radius,radius);
      if(wall&&wall.distance<radius+DOGO.radius)continue;
      this.position.x=x;this.position.y=support.y;this.position.z=z;
      this.heading=target.heading;this.visible=true;this.context=target.context;
      this.trail=[];this.lastTarget={...target};this.following=false;this.stalled=0;
      this.speed=0;this.locomotion=support.swimming?'swimIdle':'idle';
      this.curious=null;this.idleTime=0;this.observed={...target};
      this.travelSpeed=0;this.playerSpeed=0;this.guideHeading=target.heading;
      this.pitch=this.roll=this.grade=this.angularSpeed=this.gaitSpeed=0;
      this.sniffRemaining=0;this.sniffing=false;this.nextInterest='sniff';
      this.jump=null;this.liningUp=null;this.climb=null;this.planner=null;this.detour=[];this.searching=false;
      this.probeIn=this.sightIn=this.blockedSeconds=0;this.clearToOwner=true;
      return true;
    }
    return false;
  }

  step(dt:number,target:DogoTarget,world:TraversalWorld,ownerRoute:TraversalWorld=world):void {
    dt=Math.max(0,Math.min(dt,.1));
    if(dt===0)return;
    // Follow a diving Santi along the surface, including after a lake crossing.
    if(target.swimming){
      const surface=world.waterLevel?.(target.x,target.z);
      if(surface!=null)target={...target,y:surface-DOGO.height*.56};
    }
    const previousHeading=this.heading;
    const gap=distance(this.position,target);
    const travelled=this.observed&&distance(this.observed,target)>DOGO.recoverDistance;
    if(!this.visible||this.context!==target.context||travelled||world.navigationReady&&!world.navigationReady(this.position.x,this.position.z)){
      this.visible=false;
      if(this.reset(target,world,ownerRoute))this.recoveries++;
      return;
    }
    const displacement=this.observed?distance(this.observed,target):0;
    const playerMoved=displacement/dt>.15;
    this.playerSpeed+=(Math.min(32,dt>0?displacement/dt:0)-this.playerSpeed)*Math.min(1,dt*8);
    this.guideHeading+=clamp(angleDelta(target.heading,this.guideHeading),-1.8*dt,1.8*dt);
    this.observed={...target};
    if(playerMoved||!target.supported||gap>8){
      this.curious=null;this.idleTime=0;this.sniffRemaining=0;
    }
    if(target.supported&&(!this.lastTarget||distance(this.lastTarget,target)>=DOGO.trailSpacing)){
      this.trail.push({x:target.x,y:target.y,z:target.z});
      if(this.trail.length>DOGO.maxTrail)this.trail.shift();
      this.lastTarget={...target};
    }
    if(this.jump){this.advanceJump(dt,world);return;}
    if(this.liningUp){
      const jump=this.liningUp;
      const yaw=Math.atan2(jump.end.x-this.position.x,jump.end.z-this.position.z);
      const turn=angleDelta(yaw,this.heading);
      this.heading+=clamp(turn,-DOGO.turnRate*dt,DOGO.turnRate*dt);
      this.travelSpeed=this.speed=this.gaitSpeed=0;this.locomotion='idle';
      this.angularSpeed=Math.abs(angleDelta(this.heading,previousHeading))/dt;
      if(distance(jump.end,target)<1.35){this.liningUp=null;this.probeIn=0;}
      else if(Math.abs(turn)<.12){this.heading=yaw;this.jump=jump;this.liningUp=null;this.advanceJump(dt,world);}
      return;
    }
    if(this.climb){
      const c=this.climb,landing=dogSupport(c.end.x,c.end.z,c.end.y,world);
      if(!landing||Math.abs(landing.y-c.end.y)>.25||!world.headroom(c.end.x,landing.y+.03,c.end.z,DOGO.height)){
        Object.assign(this.position,c.start);this.climb=null;this.pitch=0;this.probeIn=0;return;
      }
      c.phase=Math.min(1,c.phase+dt/(1.35+.15*(c.end.y-c.start.y)));
      const p=climbBody(c);this.speed=distance(this.position,p)/dt;this.gaitSpeed=0;
      Object.assign(this.position,{x:p.x,y:p.y,z:p.z});this.pitch=p.pitch;
      if(c.phase===1){this.climb=null;this.probeIn=this.sightIn=0;this.travelSpeed=0;}
      return;
    }
    if(target.mountedSpeed!==undefined&&this.yieldToHorse(dt,target,target.mountedSpeed,world))return;
    this.sightIn-=dt;
    if(this.sightIn<=0){
      this.sightIn=.45;
      // A companion on the other side of a wall can be close on the map.
      const reached=gap<9?dogWalkEdge(this.position,target.x,target.z,ownerRoute):null;
      this.clearToOwner=!!reached&&Math.abs(reached.y-target.y)<DOGO.stepHeight+.17;
    }
    if(gap>16||this.blockedSeconds>.55||gap<8&&!this.clearToOwner)this.searching=true;
    if(gap<8&&this.clearToOwner){
      this.searching=false;this.blockedSeconds=0;
      if(!playerMoved){this.detour=[];this.planner=null;}
    }
    const farAway=gap>DOGO.recoverDistance;
    if(this.searching&&(farAway||!this.clearToOwner)&&this.blockedSeconds>(farAway?10:18)&&this.reset(target,world,ownerRoute)){
      this.recoveries++;return;
    }
    for(let i=this.trail.length-1;i>=0;i--)if(distance(this.position,this.trail[i])<1.6&&Math.abs(this.position.y-this.trail[i].y)<1.5){
      this.trail.splice(0,i+1);break;
    }
    if(playerMoved){this.following=true;}
    else if(gap<(this.following?6:8)&&!this.searching){this.following=false;this.trail=[];}
    else if(this.searching){this.following=true;this.curious=null;}
    else if(gap>DOGO.resumeDistance&&!this.curious)this.following=true;
    const current=dogSupport(this.position.x,this.position.z,this.position.y,world);
    const swimming=current?.swimming??false;
    if(current)this.position.y=current.y;
    this.fitSlope(dt,world,swimming);
    if(swimming)this.sniffRemaining=0;
    this.sniffRemaining=Math.max(0,this.sniffRemaining-dt);
    if(!this.following&&!swimming&&target.supported&&!playerMoved&&this.travelSpeed<.1&&!this.curious){
      this.idleTime+=dt;
      if(this.sniffRemaining===0&&this.idleTime>3.5){
        if(this.nextInterest==='sniff'){
          this.sniffRemaining=2.2+this.random()*1.5;this.nextInterest='explore';
        }else{
          this.curious=this.explore(target,world);this.nextInterest='sniff';
        }
        this.idleTime=0;
      }
    }
    if(this.curious&&distance(this.position,this.curious)<.65){
      this.curious=null;this.idleTime=0;
    }
    this.speed=0;this.gaitSpeed=0;
    const coasting=!this.following&&!this.curious&&this.travelSpeed>.02;
    if(this.following||this.curious||coasting){
      const forward=target.mountedSpeed===undefined?3.8:-3.8;
      const side=target.mountedSpeed===undefined?2.8:
        ((this.position.x-target.x)*Math.cos(this.guideHeading)-(this.position.z-target.z)*Math.sin(this.guideHeading)>=0?4:-4);
      const guide={x:target.x+Math.sin(this.guideHeading)*forward+Math.cos(this.guideHeading)*side,
        y:target.y,z:target.z+Math.cos(this.guideHeading)*forward-Math.sin(this.guideHeading)*side};
      const leading=playerMoved&&!this.searching&&gap<16&&!!dogSupport(guide.x,guide.z,target.y,world,true)&&
        ownerRoute.canMove(guide.x,guide.z,target.x,target.z,target.y);
      const destination=this.curious??(leading?guide:this.trail[0]??target);
      while(this.detour.length&&distance(this.position,this.detour[0])<.38)this.detour.shift();
      if(this.planner){
        const deadline=performance.now()+1.2;
        for(let i=0;i<12;i++){
          const result=this.planner.next();
          if(result.done){
            this.detour=result.value;this.planner=null;this.probeIn=this.detour.length?0:.65;
            if(!this.detour.length&&this.trail.length)this.trail.shift();
            break;
          }
          if(performance.now()>=deadline)break;
        }
      }
      const goal=this.detour[0]??destination;
      let takeoffHeading:number|undefined;
      this.probeIn-=dt;
      if(!coasting&&!this.planner&&this.probeIn<=0){
        this.probeIn=.22;
        const length=distance(this.position,goal),ahead=Math.min(1,2.6/Math.max(.01,length));
        const x=this.position.x+(goal.x-this.position.x)*ahead,z=this.position.z+(goal.z-this.position.z)*ahead;
        const path=length>.38?dogWalkEdge(this.position,x,z,world):null;
        // A raised slab can have walkable ground underneath. Only look for a
        // ledge when the ordinary walk ends below the destination or is blocked.
        const checkTop=!swimming&&goal.y-this.position.y>DOGO.stepHeight+.17;
        const upper=checkTop&&path?world.ground(x,z,this.position.y+3.2,3.4,.05):null;
        let ledge=checkTop&&(!path||upper&&upper.height-path.y>DOGO.stepHeight)?findDogLedge(this.position,goal,world):null;
        if(length>.38&&(!path||ledge&&ledge.edge.y-path.y>DOGO.stepHeight)){
          const jump=!swimming?findDogJump(this.position,goal,world,target):null;
          const clearJump=jump&&distance(jump.end,target)>1.35&&(!ledge||jump.end.y>=ledge.end.y-.2);
          if(!clearJump&&ledge&&distance(ledge.end,target)<=1.05){
            // Santi can be standing right on the lip. Look for free purchase
            // beside him while keeping all four paws on the same upper surface.
            const yaw=Math.atan2(ledge.dx,ledge.dz);
            for(const angle of [.54,-.54,.86,-.86]){
              const alternate=findDogLedge(this.position,{x:this.position.x+4*Math.sin(yaw+angle),
                y:goal.y,z:this.position.z+4*Math.cos(yaw+angle)},world);
              if(alternate&&distance(alternate.end,target)>1.05){ledge=alternate;break;}
            }
          }
          if(clearJump||ledge&&distance(ledge.end,target)>1.05){
            const yaw=clearJump?Math.atan2(jump.end.x-this.position.x,jump.end.z-this.position.z):Math.atan2(ledge!.dx,ledge!.dz);
            if(Math.abs(angleDelta(yaw,this.heading))<.12){
              this.heading=yaw;this.sniffing=false;this.roll=0;
              if(clearJump){this.jump=jump;this.advanceJump(dt,world);}
              else {this.climb=ledge;this.speed=this.gaitSpeed=this.angularSpeed=0;this.locomotion='idle';}
              return;
            }
            if(clearJump)this.liningUp=jump;
            this.probeIn=0;takeoffHeading=yaw;
          }else {this.detour=[];this.planner=dogDetour({...this.position},destination,world);}
        }
      }
      const dx=goal.x-this.position.x,dz=goal.z-this.position.z,d=Math.hypot(dx,dz);
      let desired=takeoffHeading??(coasting?this.heading:Math.atan2(dx,dz));
      if(this.curious&&!coasting){
        // Choose an open heading before turning. Side-stepping while looking
        // straight ahead makes the feet travel sideways through the ground.
        for(const offset of [0,.45,-.45,.9,-.9,1.3,-1.3]){
          const yaw=desired+offset,look=Math.min(d,.6),x=this.position.x+Math.sin(yaw)*look,z=this.position.z+Math.cos(yaw)*look;
          if(Math.hypot(x-target.x,z-target.z)>=2.2&&dogWalkEdge(this.position,x,z,world)){desired=yaw;break;}
        }
      }
      const wanted=coasting?0:this.curious?3.6:swimming?DOGO.swimSpeed:leading?
        Math.min(DOGO.catchupSpeed,Math.max(0,this.playerSpeed+(d-1)*2)):
        gap>18?DOGO.catchupSpeed:gap>7?DOGO.runSpeed:DOGO.walkSpeed;
      const turn=angleDelta(desired,this.heading);
      this.heading+=clamp(turn,-DOGO.turnRate*dt,DOGO.turnRate*dt);
      // Brake into sharp turns and accelerate out of them; rotating Santi never
      // changes Dogo's position directly or restarts a spawn/recovery.
      const slopePace=swimming?1:1/(Math.hypot(1,this.grade)*(1+Math.max(0,this.grade)*.32));
      const arrival=this.curious?Math.sqrt(2*DOGO.braking*Math.max(0,d-.3)):Infinity;
      const cornerSpeed=Math.min(arrival,wanted*Math.max(.18,Math.cos(turn))*slopePace);
      this.travelSpeed+=clamp(cornerSpeed-this.travelSpeed,-DOGO.braking*dt,DOGO.acceleration*dt);
      const travel=this.planner||takeoffHeading!==undefined||Math.abs(turn)>.8?0:coasting?this.travelSpeed*dt:Math.min(this.travelSpeed*dt,
        Math.max(0,d-(this.curious||leading||this.trail.length||this.detour.length||!this.clearToOwner&&gap<8?0:DOGO.stopDistance)));
      let moved=0,surfaceMoved=0;
      // Short substeps cannot tunnel through a trunk when catching up at low FPS.
      for(let remaining=travel;remaining>.0001;){
        const step=Math.min(.3,remaining);
        const x=this.position.x+Math.sin(this.heading)*step,z=this.position.z+Math.cos(this.heading)*step;
        const separation=Math.hypot(x-target.x,z-target.z);
        if(separation<2.2||this.curious&&separation>7)break;
        const next=dogWalkEdge(this.position,x,z,world);
        if(!next||this.curious&&(world.waterLevel?.(x,z)??-Infinity)>next.y)break;
        surfaceMoved+=Math.hypot(step,next.y-this.position.y);
        Object.assign(this.position,next);moved+=step;
        remaining-=step;
      }
      this.speed=dt>0?moved/dt:0;
      this.gaitSpeed=surfaceMoved/dt;
      this.stalled=this.speed<.1?this.stalled+dt:0;
      if(this.curious&&this.stalled>1.5){this.curious=null;this.idleTime=-3;this.stalled=0;}
      if(this.following&&this.speed<.1)this.blockedSeconds+=dt;
      else if(this.speed>1)this.blockedSeconds=0;
      if(this.speed<.1)this.travelSpeed=0;
    }else {this.stalled=0;this.travelSpeed=0;}
    this.angularSpeed=Math.abs(angleDelta(this.heading,previousHeading))/dt;
    this.sniffing=this.sniffRemaining>0&&this.speed<.1&&!this.following&&!swimming;
    const wet=dogSupport(this.position.x,this.position.z,this.position.y,world)?.swimming??swimming;
    this.locomotion=wet?(this.speed>.1?'swim':'swimIdle'):
      this.speed<.1?'idle':this.speed>7?'run':'walk';
  }

  private yieldToHorse(dt:number,target:DogoTarget,speed:number,world:TraversalWorld):boolean{
    if(Math.abs(this.position.y-target.y)>3)return false;
    const sin=Math.sin(target.heading),cos=Math.cos(target.heading);
    const dx=this.position.x-target.x,dz=this.position.z-target.z;
    const side=dx*cos-dz*sin,along=(dx*sin+dz*cos)*(speed<0?-1:1);
    if(Math.abs(side)>=2.6||along< -3.4||along>3.8+Math.abs(speed)*.48)return false;
    const step=Math.min(dt*14,2.8-Math.abs(side)),preferred=side>=0?1:-1;
    for(const sign of [preferred,-preferred]){
      const next=dogWalkEdge(this.position,this.position.x+cos*step*sign,this.position.z-sin*step*sign,world);
      if(!next)continue;
      Object.assign(this.position,next);
      const turn=angleDelta(target.heading+sign*Math.PI/2,this.heading);
      const rotation=clamp(turn,-dt*8,dt*8);
      this.heading+=rotation;this.angularSpeed=Math.abs(rotation)/dt;
      this.speed=this.gaitSpeed=this.travelSpeed=step/dt;this.locomotion='run';
      this.sniffing=false;this.curious=null;this.detour=[];this.planner=null;this.idleTime=0;
      return true;
    }
    return false;
  }

  get status(){return {position:{...this.position},heading:this.heading,locomotion:this.locomotion,
    speed:this.speed,gaitSpeed:this.gaitSpeed,angularSpeed:this.angularSpeed,pitch:this.pitch,roll:this.roll,
    visible:this.visible,trailPoints:this.trail.length,recoveries:this.recoveries,
    searching:this.searching,jumpPhase:this.jumpPhase,climbPhase:this.climb?.phase,behavior:this.climb?'climbing':this.jumping?'jumping':this.searching?'searching':this.sniffing?'sniffing':this.curious?'curious':this.following?'following':this.speed>.1?'slowing':'waiting'};}
}
