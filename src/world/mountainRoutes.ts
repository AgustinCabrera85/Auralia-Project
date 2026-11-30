import { mountainTrailExcludes } from './mountainTrailData';
import {bridgeAlignment} from './BridgeAlignment';
export type RoutePoint={x:number;y:number;z:number;edgeRise?:readonly [number,number]};
export const MOUNTAIN_PORTALS=[
  {id:'cueva-antigua',name:'Galerías de Ferragrís · acceso de Altapiedra',x:-300,z:-640,node:'sur'},
  {id:'galerias-canon',name:'Galerías de Ferragrís · salida al cañón',x:-520,z:-1040,node:'canon'},
  {id:'galerias-cordillera',name:'Galerías de Ferragrís · salida a la cordillera',x:-780,z:-1320,node:'norte'}
] as const;
export const TUNNEL_NODES:Readonly<Record<string,RoutePoint>>={
  sur:{x:-300,y:-100,z:-640},recodo:{x:-420,y:-97,z:-860},
  sala:{x:-490,y:-94,z:-950},canon:{x:-520,y:-92,z:-1040},
  galeria:{x:-640,y:-88,z:-1140},norte:{x:-780,y:-84,z:-1320},
  cristales:{x:-365,y:-96,z:-1000}
};
export const TUNNEL_LINKS=[['sur','recodo'],['recodo','sala'],['sala','canon'],
  ['sala','galeria'],['galeria','norte'],['sala','cristales']] as const;
export const TUNNEL_RADIUS=5.2,CHAMBER_RADIUS=12;
export function tunnelFloorAt(a:RoutePoint,b:RoutePoint,t:number):number{
  const length=Math.hypot(b.x-a.x,b.z-a.z);
  const blend=Math.max(0,Math.min(1,(t*length-CHAMBER_RADIUS)/(length-2*CHAMBER_RADIUS)));
  return a.y+(b.y-a.y)*blend;
}
export function routeProjection(x:number,z:number,a:RoutePoint,b:RoutePoint){
  const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
  const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(length*length)));
  return {t,distance:Math.hypot(x-a.x-dx*t,z-a.z-dz*t),
    x:a.x+dx*t,z:a.z+dz*t,y:a.y+(b.y-a.y)*t,dx:dx/length,dz:dz/length,
    normalY:1/Math.hypot(1,(b.y-a.y)/length)};
}
export function tunnelSurfaceAt(x:number,z:number,margin=0):{height:number;ceiling:number;normalY:number}|null{
  for(const node of Object.values(TUNNEL_NODES))
    if(Math.hypot(x-node.x,z-node.z)<CHAMBER_RADIUS-margin)
      return {height:node.y,ceiling:node.y+10,normalY:1};
  for(const [from,to] of TUNNEL_LINKS){
    const p=routeProjection(x,z,TUNNEL_NODES[from],TUNNEL_NODES[to]);
    if(p.distance<TUNNEL_RADIUS-margin){const height=tunnelFloorAt(TUNNEL_NODES[from],TUNNEL_NODES[to],p.t);
      return {height,normalY:p.normalY,ceiling:height+10};}
  }
  return null;
}
export const BRIDGE_DEFINITIONS=[
  // Carry the east approach across the tributary to the road on dry ground.
  {id:'viaducto-canon',name:'Viaducto del Cañón',a:{x:-510,z:-1040},b:{x:-330,z:-1040},width:8.4,clearance:8,approach:180,maxApproach:600},
  {id:'puente-cordillera',name:'Puente de la Cordillera',a:{x:-770,z:-1320},b:{x:-570,z:-1320},width:7.2,clearance:8,approach:120,maxApproach:600},
  {id:'pasarela-desague',name:'Puente del Desagüe',a:{x:-50,z:-514},b:{x:15,z:-553},width:5,clearance:2,approach:30,maxApproach:90}
] as const;
export type BridgeRoute={id:string;name:string;width:number;points:RoutePoint[];spanStart:number;spanEnd:number;apronLength?:number};
export type BridgeDefinition={id:string;name:string;a:{x:number;z:number};b:{x:number;z:number};
  width:number;clearance:number;approach:number;maxApproach:number;levelSpan?:boolean};
/** Minimal 26-degree envelope joins the deck to the actual terrain. Long ramps
 * are structural walkways, not edits that cut trenches through the heightfield. */
export function createBridgeRoutes(heightAt:(x:number,z:number)=>number,definitions:readonly BridgeDefinition[]=BRIDGE_DEFINITIONS):BridgeRoute[]{
  return definitions.map(def=>{
    const length=Math.hypot(def.b.x-def.a.x,def.b.z-def.a.z);
    const dx=(def.b.x-def.a.x)/length,dz=(def.b.z-def.a.z)/length,step=3;
    const footprint=(x:number,z:number)=>Math.max(...[-.5,0,.5].map(side=>
      heightAt(x-dz*def.width*side,z+dx*def.width*side)));
    if(def.levelSpan){
      const apron=def.approach,total=length+2*apron;
      const ground=(d:number,side=0)=>heightAt(def.a.x+d*dx-side*dz,def.a.z+d*dz+side*dx);
      const count=Math.ceil(total/2);
      const deck=Math.max(...Array.from({length:count+1},(_,i)=>{
        const d=total*i/count-apron;
        return footprint(def.a.x+d*dx,def.a.z+d*dz);
      }))+def.clearance;
      // Fair each access from the last dry road section to the level deck.
      // Sampling the falling cliff inside the span would imprint a hollow in the ramp.
      const bankProfile=(toe:number,inward:number)=>[-def.width/2,0,def.width/2].map(side=>{
        const h=ground(toe,side),toeY=h+.04,rise=deck-toeY;
        const tangent=Math.max(0,Math.min(3*rise,(h-ground(toe-inward,side))*apron));
        return (t:number)=>toeY+rise*t*t*(3-2*t)+tangent*t*(1-t)*(1-t);
      });
      const west=bankProfile(-apron,1),east=bankProfile(length+apron,-1);
      const strips=Math.ceil(apron/.75);
      const apronStations=Array.from({length:strips+1},(_,i)=>i*apron/strips);
      const spanStrips=Math.ceil(length/2);
      const stations=[...apronStations,...Array.from({length:spanStrips-1},(_,i)=>apron+length*(i+1)/spanStrips),
        ...apronStations.map(s=>apron+length+s)];
      const points=stations.map(s=>{
        const d=s-apron,t=Math.max(0,Math.min(1,s/apron,(total-s)/apron));
        const [left,center,right]=s<=apron?west:east,y=center(t);
        return {x:def.a.x+d*dx,z:def.a.z+d*dz,y,edgeRise:[left(t)-y,right(t)-y] as const};
      });
      return {id:def.id,name:def.name,width:def.width,points,spanStart:apron,spanEnd:apron+length,apronLength:apron};
    }
    const deck=Math.max(...Array.from({length:Math.ceil(length/step)+1},(_,i)=>
      footprint(def.a.x+dx*Math.min(length,i*step),def.a.z+dz*Math.min(length,i*step))))+def.clearance;
    let points:RoutePoint[]=[],approach:number=def.approach;
    for(;;approach=Math.min(def.maxApproach,approach+60)){
      const count=Math.ceil((length+2*approach)/step);
      const spacing=(length+2*approach)/count;
      points=Array.from({length:count+1},(_,i)=>{
        const along=-approach+i*spacing;
        const x=def.a.x+dx*along,z=def.a.z+dz*along;
        // At the abutments the centre meets the existing path. Beyond the
        // first 20 m, the entire width clears the hillside, including rails.
        const endBlend=Math.min(1,(along+approach)/20,(length+approach-along)/20);
        const ground=heightAt(x,z),support=ground+(footprint(x,z)-ground)*endBlend;
        return {x,z,y:support+.04+.14*endBlend};
      });
      // Keep the timber span level and rise toward it from each bank. A dip
      // in the underlying bank must not pull a structural walkway downhill.
      const crown=Math.max(deck,...points.map(p=>p.y));
      const west=points[0].y,east=points[count].y;
      for(let i=0;i<=count;i++){
        const d=i*spacing,t=Math.max(0,Math.min(1,d/approach,(count-i)*spacing/approach));
        const toe=d<approach?west:east;
        points[i].y=Math.max(points[i].y,toe+(crown-toe)*t*t*(3-2*t));
      }
      const middle=Math.floor(count/2);
      for(let i=1;i<=middle;i++)points[i].y=Math.max(points[i].y,points[i-1].y);
      for(let i=count-1;i>=middle;i--)points[i].y=Math.max(points[i].y,points[i+1].y);
      const grade=.48*spacing;
      for(let i=1;i<points.length;i++)points[i].y=Math.max(points[i].y,points[i-1].y-grade);
      for(let i=points.length-2;i>=0;i--)points[i].y=Math.max(points[i].y,points[i+1].y-grade);
      if(approach===def.maxApproach||[points[0],points.at(-1)!].every(p=>p.y-heightAt(p.x,p.z)<.3))break;
    }
    return {id:def.id,name:def.name,width:def.width,points,spanStart:approach,spanEnd:approach+length};
  });
}
export function bridgeSurfaceAt(routes:readonly BridgeRoute[],x:number,z:number,originY=Infinity,includeFill=false){
  for(const route of routes){
    const line=bridgeAlignment(route),bounds=line.bounds;
    if(x<bounds.minX||x>bounds.maxX||z<bounds.minZ||z>bounds.maxZ)continue;
    for(let i=1;i<route.points.length;i++){
      const a=route.points[i-1],b=route.points[i],r=route.width/2;
      if(x<Math.min(a.x,b.x)-r||x>Math.max(a.x,b.x)+r||z<Math.min(a.z,b.z)-r||z>Math.max(a.z,b.z)+r)continue;
      const ta=line.tangents[i-1],tb=line.tangents[i];
      const start=(x-a.x)*ta.dx+(z-a.z)*ta.dz,end=(x-b.x)*tb.dx+(z-b.z)*tb.dz;
      if(start<-.00001||end>.00001)continue;
      const t=Math.max(0,Math.min(1,start/Math.max(.000001,start-end)));
      const station=line.stations[i-1]+t*(line.stations[i]-line.stations[i-1]),p=line.sample(station);
      const side=((z-p.z)*p.dx-(x-p.x)*p.dz)/r;
      if(Math.abs(side)>=1)continue;
      const index=side<0?0:1,rise=index===0?p.left:p.right;
      const height=p.y+Math.abs(side)*rise;
      const solidApproach=line.rampAt(station);
      if(height<=originY+.05||includeFill&&solidApproach){
        const grade=((b.y-a.y)+Math.abs(side)*((b.edgeRise?.[index]??0)-(a.edgeRise?.[index]??0)))/(line.stations[i]-line.stations[i-1]);
        const normalY=1/Math.hypot(1,grade,2*rise/route.width);
        return {height,normalY,solidApproach,route};
      }
    }
  }
  return null;
}
/** Rails block lateral exits, but the two ramp ends remain open. */
export function bridgeRailBlocks(route:BridgeRoute,x:number,z:number):boolean{
  const line=bridgeAlignment(route);
  let nearest=Infinity,station=0;
  for(let i=1;i<route.points.length;i++){
    const p=routeProjection(x,z,route.points[i-1],route.points[i]);
    if(p.distance>=nearest)continue;
    nearest=p.distance;station=line.stations[i-1]+p.t*(line.stations[i]-line.stations[i-1]);
  }
  return station>1e-6&&station<line.length-1e-6;
}
export function mountainRouteExcludes(x:number,z:number,radius=0):boolean{
  if(mountainTrailExcludes(x,z,radius))return true;
  return BRIDGE_DEFINITIONS.some(b=>{
    const length=Math.hypot(b.b.x-b.a.x,b.b.z-b.a.z),dx=(b.b.x-b.a.x)/length,dz=(b.b.z-b.a.z)/length;
    return routeProjection(x,z,{x:b.a.x-dx*b.maxApproach,z:b.a.z-dz*b.maxApproach,y:0},
      {x:b.b.x+dx*b.maxApproach,z:b.b.z+dz*b.maxApproach,y:0}).distance<b.width/2+6+radius;
  });
}
