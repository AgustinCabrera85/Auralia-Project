import { DOGO } from './DogoCatalog';
import type { TraversalPosition as Point, TraversalWorld } from './CharacterTraversalController';

export function dogSupport(x:number,z:number,y:number,world:TraversalWorld,relocate=false){
  if(world.navigationReady&&!world.navigationReady(x,z))return null;
  const water=world.waterLevel?.(x,z),origin=relocate?y+3:y+DOGO.stepHeight;
  const ground=world.ground(x,z,origin,relocate?12:DOGO.stepHeight+DOGO.maxDrop,DOGO.radius);
  if(water!=null&&(!ground||water-ground.height>DOGO.height*.56)&&water<=origin+2)
    return {y:water-DOGO.height*.56,swimming:true};
  if(!ground||ground.normalY<Math.cos(DOGO.maxSlope*Math.PI/180))return null;
  return {y:ground.height,swimming:false};
}

const walkableNormal=Math.cos(DOGO.maxSlope*Math.PI/180);
function bodyClear(from:Point,to:Point,world:TraversalWorld,walking=false):boolean{
  const dx=to.x-from.x,dz=to.z-from.z,d=Math.hypot(dx,dz);
  if(d<.0001)return true;
  if(world.navigationReady&&!world.navigationReady(to.x,to.z))return false;
  const ux=dx/d,uz=dz/d,y=Math.max(from.y,to.y);
  for(const side of [0,-DOGO.radius,DOGO.radius]){
    const x=uz*side,z=-ux*side;
    if(!world.canMove(to.x+x,to.z+z,from.x+x,from.z+z,from.y))return false;
  }
  for(const lift of [.2,.85]){
    const hit=world.wall(from.x,y+lift,from.z,ux,uz,d+DOGO.radius,walking?walkableNormal:undefined);
    if(hit&&hit.distance<d+DOGO.radius)return false;
  }
  return world.headroom(to.x,to.y,to.z,DOGO.height);
}

export function dogWalkEdge(from:Point,x:number,z:number,world:TraversalWorld):Point|null{
  const dx=x-from.x,dz=z-from.z,length=Math.hypot(dx,dz),count=Math.max(1,Math.ceil(length/.42));
  let p=from;
  for(let i=1;i<=count;i++){
    const nx=from.x+dx*i/count,nz=from.z+dz*i/count,s=dogSupport(nx,nz,p.y,world);
    if(!s)return null;
    const next={x:nx,y:s.y,z:nz};
    if(i===count&&!s.swimming&&length>.0001){
      // Stop with the front paws still on the bank. A capsule rim can report
      // support even after the center has already moved out over a drop.
      const frontX=nx+dx/length*.48,frontZ=nz+dz/length*.48;
      if(!world.ground(frontX,frontZ,s.y+DOGO.stepHeight+.2,DOGO.stepHeight+DOGO.maxDrop+.2,0)&&
        world.waterLevel?.(frontX,frontZ)==null)return null;
    }
    if(!bodyClear(p,next,world,true))return null;
    p=next;
  }
  return p;
}

export type DogJump={start:Point;end:Point;rise:number;flight:number;elapsed:number};
export type DogClimb={start:Point;edge:Point;end:Point;dx:number;dz:number;distance:number;phase:number};
export function climbEase(t:number,a:number,b:number){
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u);
}
export function climbBody(c:DogClimb){
  const t=c.phase,hop=climbEase(t,.07,.37),pull=climbEase(t,.43,.77),settle=climbEase(t,.72,1);
  const along=Math.max(0,c.distance-.56)*hop+.61*pull+(c.distance+.83-Math.max(0,c.distance-.56)-.61)*settle;
  const rise=c.end.y-c.start.y,hang=Math.max(0,rise-.54);
  return {x:c.start.x+c.dx*along,z:c.start.z+c.dz*along,
    y:c.start.y+hang*hop+(rise-hang)*pull+.09*Math.sin(Math.PI*settle),
    pitch:-.58*hop*(1-settle)};
}

/** Probe the actual top on both sides of the paws. Works with thin palace
 * slabs as well as rocks whose vertical face has a climbable wall collider. */
export function findDogLedge(start:Point,goal:Point,world:TraversalWorld):DogClimb|null{
  const length=Math.hypot(goal.x-start.x,goal.z-start.z);
  if(length<.1)return null;
  const dx=(goal.x-start.x)/length,dz=(goal.z-start.z)/length,maxRise=3.15;
  const sample=(d:number,s=0)=>world.ground(start.x+dx*d+dz*s,start.z+dz*d-dx*s,start.y+maxRise+.05,maxRise+.18,.05);
  let before=0;
  for(let d=.18;d<=Math.min(length+.4,2.7);d+=.22){
    const top=sample(d);
    if(!top||top.height<start.y+DOGO.stepHeight+.02){before=d;continue;}
    if(top.normalY<.84||top.height-start.y>maxRise)return null;
    let lo=before,hi=d;
    for(let i=0;i<5;i++){
      const mid=(lo+hi)/2,h=sample(mid);
      if(h&&Math.abs(h.height-top.height)<.18)hi=mid;else lo=mid;
    }
    const lipBase=sample(Math.max(0,hi-.16));
    if(lipBase&&top.height-lipBase.height<DOGO.stepHeight)return null;
    const point=(forward:number,y:number,side=0)=>({x:start.x+dx*forward+dz*side,y,z:start.z+dz*forward-dx*side});
    const edge=point(hi,top.height),end=point(hi+.83,top.height);
    for(const forward of [.13,.83,1.42])for(const side of [-.24,.24]){
      const h=sample(hi+forward,side),p=point(hi+forward,top.height,side);
      if(!h||Math.abs(h.height-top.height)>.19||h.normalY<.84||world.navigationReady&&!world.navigationReady(p.x,p.z)||
        !world.headroom(p.x,h.height+.03,p.z,DOGO.height))return null;
    }
    const approach=point(Math.max(0,hi-.54),start.y);
    if(!world.headroom(approach.x,start.y+.03,approach.z,top.height-start.y+DOGO.height)||
      !dogWalkEdge(point(hi+.12,top.height),end.x,end.z,world)||
      world.wall(start.x,top.height+.25,start.z,dx,dz,hi+.84))return null;
    return {start:{...start},edge,end,dx,dz,distance:hi,phase:0};
  }
  return null;
}
export const CROUCH_TIME=.16,LAND_TIME=.14;
export function jumpPoint(j:DogJump,t:number):Point{
  return {x:j.start.x+(j.end.x-j.start.x)*t,z:j.start.z+(j.end.z-j.start.z)*t,
    y:j.start.y+(j.end.y-j.start.y)*t+4*j.rise*t*(1-t)};
}
export function clearJumpArc(j:DogJump,from:number,to:number,world:TraversalWorld):boolean{
  const steps=Math.max(1,Math.ceil((to-from)*24));
  let p=jumpPoint(j,from);
  for(let i=1;i<=steps;i++){
    const q=jumpPoint(j,from+(to-from)*i/steps);
    if(!bodyClear(p,q,world))return false;
    p=q;
  }
  return true;
}
/** A trail point can be on the very lip where Santi landed. Probe past it
 * until both pairs of paws fit on the next platform. All distances are game units. */
function jumpAcrossGap(start:Point,goal:Point,world:TraversalWorld,owner:Point):DogJump|null{
  const yaw=Math.atan2(goal.x-start.x,goal.z-start.z);
  const sample=(x:number,z:number)=>world.navigationReady&&!world.navigationReady(x,z)?null:world.ground(x,z,start.y+2.1,4.5,0);
  for(const angle of [yaw,yaw+.23,yaw-.23]){
    const dx=Math.sin(angle),dz=Math.cos(angle);
    const at=(along:number,side=0)=>sample(start.x+dx*along+dz*side,start.z+dz*along-dx*side);
    let lip=.32;
    while(lip<=3.25&&at(lip))lip+=.3;
    if(lip>3.25)continue;
    for(let length=lip+.5;length<=10.8;length+=.4){
      const hit=at(length);
      if(!hit||hit.normalY<walkableNormal)continue;
      const x=start.x+dx*length,z=start.z+dz*length;
      if(Math.hypot(x-owner.x,z-owner.z)<1.45)continue;
      if((world.waterLevel?.(x,z)??-Infinity)>hit.height+.3)break;
      const supported=[[-.58,-.26],[-.58,.26],[.58,-.26],[.58,.26]].every(([along,side])=>{
        const foot=at(length+along,side);
        return foot&&foot.normalY>=walkableNormal&&Math.abs(foot.height-hit.height)<.48;
      });
      if(!supported)continue;
      const jump={start:{...start},end:{x,y:hit.height,z},rise:Math.min(2.15,1.1+length*.1),
        flight:.42+length*.052,elapsed:0};
      if(clearJumpArc(jump,0,1,world))return jump;
    }
  }
  return null;
}

export function findDogJump(start:Point,goal:Point,world:TraversalWorld,owner:Point=goal):DogJump|null{
  const dx=goal.x-start.x,dz=goal.z-start.z,d=Math.hypot(dx,dz);
  if(d<.001)return null;
  const gap=jumpAcrossGap(start,goal,world,owner);
  if(gap)return gap;
  for(const length of [3.2,4.6,2.1]){
    if(d<length)continue;
    const x=start.x+dx/d*length,z=start.z+dz/d*length;
    if(world.navigationReady&&!world.navigationReady(x,z))continue;
    const hit=world.ground(x,z,start.y+1.45,2.65,DOGO.radius);
    if(!hit||hit.normalY<.76||Math.hypot(x-owner.x,z-owner.z)<1.45||(world.waterLevel?.(x,z)??-Infinity)>hit.height+.3)continue;
    // Leave voids to the full-footprint planner above. A short hop over a rail
    // only needs flat purchase where both pairs of paws will land.
    if(![-.58,.58].every(offset=>{
      const foot=world.ground(x+dx/d*offset,z+dz/d*offset,hit.height+.5,1,0);
      return foot&&foot.normalY>=walkableNormal;
    }))continue;
    const jump={start:{...start},end:{x,y:hit.height,z},rise:1.18,flight:.48+length*.045,elapsed:0};
    if(clearJumpArc(jump,0,1,world))return jump;
  }
  return null;
}

/** A bounded, resumable A* around the obstruction. Every edge uses the same
 * footprint and terrain tests that the follower will use to walk it. */
export function* dogDetour(start:Point,goal:Point,world:TraversalWorld):Generator<void,Point[],void>{
  const step=1.6,dx=goal.x-start.x,dz=goal.z-start.z,range=Math.hypot(dx,dz);
  if(range<.1)return [];
  const reach=Math.min(range,16),gx=start.x+dx/range*reach,gz=start.z+dz/range*reach;
  type Node={p:Point;ix:number;iz:number;g:number;h:number;parent:Node|null};
  const first:Node={p:{...start},ix:0,iz:0,g:0,h:reach,parent:null};
  const open=[first],costs=new Map<string,number>([['0:0',0]]);
  for(let expanded=0;open.length&&expanded<300;){
    let best=0;
    for(let i=1;i<open.length;i++)if(open[i].g+open[i].h<open[best].g+open[best].h)best=i;
    const n=open.splice(best,1)[0];
    if(n.g!==costs.get(n.ix+':'+n.iz))continue;
    expanded++;
    const finish=n.h<step*1.5?dogWalkEdge(n.p,gx,gz,world):null;
    if(finish){
      const path:Point[]=n.h>.01?[finish]:[];
      for(let at:Node|null=n;at?.parent;at=at.parent)path.push(at.p);
      return path.reverse();
    }
    for(const [ex,ez] of [[0,1],[1,0],[0,-1],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const ix=n.ix+ex,iz=n.iz+ez,g=n.g+step*Math.hypot(ex,ez),key=ix+':'+iz;
      if(Math.abs(ix)>16||Math.abs(iz)>16||g>=(costs.get(key)??Infinity))continue;
      yield;
      const p=dogWalkEdge(n.p,start.x+ix*step,start.z+iz*step,world);
      if(!p)continue;
      costs.set(key,g);open.push({p,ix,iz,g,h:Math.hypot(gx-p.x,gz-p.z),parent:n});
    }
  }
  return [];
}
