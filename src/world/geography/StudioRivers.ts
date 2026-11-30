import type { StudioSpline } from './WorldStudioSource';
import type { GeographicBounds } from './GeographicSource';
import { STUDIO_RIVER_LEVELS } from './StudioRiverLevels';
export type RiverStation={x:number;z:number;level:number;width:number;dx:number;dz:number;along:number;grade:number;tidalDistance:number};
export type RiverStrip={a:RiverStation;b:RiverStation;capStart:boolean;capEnd:boolean};
export type RiverRoute=StudioSpline&{tidalStartIndex?:number};
type Segment={route:string;ax:number;az:number;bx:number;bz:number;ay:number;by:number;width:number;length:number;
  tx0:number;tz0:number;tx1:number;tz1:number;grade0:number;grade1:number;along:number;tidalStart:number;first:boolean;last:boolean};
const smooth=(a:number,b:number,v:number)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};

// Surveyed through the two eastern beaches into the open shelf. The Selva
// crosses a tidal pool and a second sandbar beyond its original last station.
const easternOutlets:Readonly<Record<string,readonly (readonly [number,number])[]>>={
  'rv-selva':[[5346,2253],[5363,2283],[5383,2315],[5400,2350],[5411,2382],[5424,2412],[5444,2450]],
  'rv-nacar-costas':[[3906,3637],[3910,3654],[3912,3674],[3914,3696]]
};
export function connectCoastalOutlet(spline:StudioSpline,sea:number):RiverRoute{
  const outlet=easternOutlets[spline.id];
  if(!outlet||spline.controlPoints.length<2)return spline;
  const baked=spline.resolvedLevels?undefined:STUDIO_RIVER_LEVELS[spline.id];
  const original=baked?.length===spline.controlPoints.length?
    spline.controlPoints.map((p,i)=>({...p,y:baked[i]})):spline.controlPoints;
  return {...spline,resolvedLevels:true,tidalStartIndex:original.length-1,
    controlPoints:[...original,...outlet.map(([x,z])=>({x,z,y:sea}))]};
}
function intersects(s:Segment,b:GeographicBounds,pad:number):boolean{
  let lo=0,hi=1;
  for(const [a,d,min,max] of [[s.ax,s.bx-s.ax,b[0]-pad,b[2]+pad],[s.az,s.bz-s.az,b[1]-pad,b[3]+pad]]){
    if(Math.abs(d)<1e-9){if(a<min||a>max)return false;continue;}
    const p=(min-a)/d,q=(max-a)/d;lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q));
    if(lo>hi)return false;
  }return true;
}
/** Authored axes and monotone levels shared by beds, water, currents and LOD. */
export class StudioRivers {
  private readonly cells=new Map<string,Segment[]>();
  constructor(splines:RiverRoute[],private readonly sea:number,lakeLevel:(x:number,z:number)=>number|null){
    for(const spline of splines.filter(s=>s.type==='river')){
      const p=spline.controlPoints;if(p.length<2)continue;
      const baked=spline.resolvedLevels?undefined:STUDIO_RIVER_LEVELS[spline.id];
      const levels=p.map((q,i)=>Math.max(sea,lakeLevel(q.x,q.z)??(baked?.length===p.length?baked[i]:q.y)??sea));
      // Enforce downstream flow; the source profile is an authored guide, not
      // a fluid simulation. Lake mouths share the lake's exact datum.
      for(let i=1;i<levels.length;i++)levels[i]=Math.min(levels[i],levels[i-1]);
      const lengths=p.slice(1).map((b,i)=>Math.max(.01,Math.hypot(b.x-p[i].x,b.z-p[i].z)));
      const tidalStart=spline.tidalStartIndex===undefined?Infinity:lengths.slice(0,spline.tidalStartIndex).reduce((a,b)=>a+b,0);
      const grades=lengths.map((length,i)=>(levels[i]-levels[i+1])/length);
      // Monotone Hermite tangents: preserve the authored levels without the
      // periodic slowing/flattening caused by clamping adjacent projections.
      const gradeAt=(i:number)=>{
        if(i===0)return grades[0];if(i===p.length-1)return grades.at(-1)!;
        const a=grades[i-1],b=grades[i];if(a<=0||b<=0)return 0;
        const w0=2*lengths[i]+lengths[i-1],w1=lengths[i]+2*lengths[i-1];
        return (w0+w1)/(w0/a+w1/b);
      };
      const tangent=(i:number)=>{const a=p[Math.max(0,i-1)],b=p[Math.min(p.length-1,i+1)];
        const l=Math.hypot(b.x-a.x,b.z-a.z)||1;return [(b.x-a.x)/l,(b.z-a.z)/l];};
      let along=0;
      for(let i=1;i<p.length;i++){
        const a=p[i-1],b=p[i],length=Math.hypot(b.x-a.x,b.z-a.z);if(length<.01)continue;
        const [tx0,tz0]=tangent(i-1),[tx1,tz1]=tangent(i);
        const s:Segment={route:spline.id,ax:a.x,az:a.z,bx:b.x,bz:b.z,ay:levels[i-1],by:levels[i],width:spline.width/2,
          length,tx0,tz0,tx1,tz1,grade0:gradeAt(i-1),grade1:gradeAt(i),along,tidalStart,first:i===1,last:i===p.length-1};along+=length;
        const pad=s.width+52;
        for(let z=Math.floor((Math.min(a.z,b.z)-pad)/128);z<=Math.floor((Math.max(a.z,b.z)+pad)/128);z++)
          for(let x=Math.floor((Math.min(a.x,b.x)-pad)/128);x<=Math.floor((Math.max(a.x,b.x)+pad)/128);x++){
            const key=`${x}:${z}`,list=this.cells.get(key)??[];list.push(s);this.cells.set(key,list);
          }
      }
    }
  }
  private profile(s:Segment,t:number):number{
    const clamped=Math.max(0,Math.min(1,t)),linear=s.ay+(s.by-s.ay)*clamped;
    const steep=smooth(.15,.45,(s.ay-s.by)/s.length);if(steep===0)return linear;
    let curved:number;
    if(t<0)curved=s.ay-(s.first?0:s.grade0*t*s.length);
    else if(t>1)curved=s.by-(s.last?0:s.grade1*(t-1)*s.length);
    else {
      const t2=t*t,t3=t2*t;
      curved=(2*t3-3*t2+1)*s.ay+(-2*t3+3*t2)*s.by
        -(t3-2*t2+t)*s.length*s.grade0-(t3-t2)*s.length*s.grade1;
    }
    return Math.max(this.sea,linear+(curved-linear)*steep);
  }
  private station(s:Segment,t:number):RiverStation{
    const dx=s.tx0+(s.tx1-s.tx0)*t,dz=s.tz0+(s.tz1-s.tz0)*t,l=Math.hypot(dx,dz)||1;
    const along=s.along+s.length*t;
    return {x:s.ax+(s.bx-s.ax)*t,z:s.az+(s.bz-s.az)*t,level:this.profile(s,t),
      width:s.width,dx:dx/l,dz:dz/l,along,tidalDistance:Math.max(0,along-s.tidalStart),grade:(s.ay-s.by)/s.length};
  }
  at(x:number,z:number){
    let best:(RiverStation&{distance:number})|null=null;
    let weight=0,level=0,grade=0;
    for(const s of this.cells.get(`${Math.floor(x/128)}:${Math.floor(z/128)}`)??[]){
      const dx=s.bx-s.ax,dz=s.bz-s.az,projected=((x-s.ax)*dx+(z-s.az)*dz)/(s.length*s.length);
      const t=Math.max(0,Math.min(1,projected));
      const d=Math.hypot(x-s.ax-t*dx,z-s.az-t*dz);if(d>s.width+52)continue;
      // Compact, continuous weights include both sides of a bend. Selecting
      // only the nearest segment makes the waterline jump at its bisector.
      const overrun=Math.abs(projected-t)*s.length;
      // Limit extrapolation at mountain bends. Keep the wider, shared datum
      // at lowland confluences and across flooded lake mouths.
      const upland=smooth(this.sea+8,this.sea+25,Math.min(s.ay,s.by));
      const endWeight=1-upland*smooth(0,s.width+5,overrun);
      const w=endWeight*(1-smooth(s.width+14,s.width+52,d))**2/(1+(d/s.width)**2);
      weight+=w;level+=this.profile(s,projected)*w;grade+=(s.ay-s.by)/s.length*w;
      if(!best||d<best.distance)best={...this.station(s,t),distance:d};
    }
    if(best&&weight>0){best.level=level/weight;best.grade=grade/weight;}
    return best;
  }
  /** Incision only. Original terrain is an upper bound, including both banks. */
  bedAt(x:number,z:number,base:number,ford=0):number{
    const r=this.at(x,z);if(!r)return base;
    const poolDepth=4+r.width*.16,depth=poolDepth+(1.55-poolDepth)*ford,crest=r.level+3+r.width*.12;
    const bankWidth=r.tidalDistance>0?r.width*(1+.8*smooth(0,82,r.tidalDistance)):r.width;
    const bed=r.level-depth,bank=bed+(crest-bed)*smooth(bankWidth*.45,bankWidth+14,r.distance);
    // A flat bank crest is appropriate on gentle rivers, but forms repeated
    // grassy shelves along a cascade. A concave cross-section joins the steep
    // valley walls without that shelf. Keep the water datum and authored axis.
    // Leave rock shoulders on alternating sides of steep runs. The deepest
    // thread then swings between them while the surveyed axis stays open.
    const bend=Math.sin(r.along/41+.64*Math.sin(r.along/73));
    const thread=r.width*.24*bend;
    const lateral=Math.hypot(x-r.x+r.dz*thread,z-r.z-r.dx*thread);
    const halfWidth=(r.width+7)*(.93+.08*Math.sin(r.along/27));
    const chute=bed+depth*(lateral/halfWidth)**2;
    const channel=bank+(chute-bank)*smooth(.15,.45,r.grade);
    return Math.min(base,channel+(base-channel)*smooth(r.width+14,r.width+52,r.distance));
  }
  private candidates(bounds:GeographicBounds):Set<Segment>{
    const found=new Set<Segment>();
    for(let z=Math.floor(bounds[1]/128);z<=Math.floor(bounds[3]/128);z++)
      for(let x=Math.floor(bounds[0]/128);x<=Math.floor(bounds[2]/128);x++)
        for(const s of this.cells.get(`${x}:${z}`)??[])found.add(s);
    return found;
  }
  touches(bounds:GeographicBounds,padding=52):boolean{
    for(const s of this.candidates(bounds))if(intersects(s,bounds,s.width+padding))return true;
    return false;
  }
  near(x:number,z:number,size:number){return this.touches([x,z,x+size,z+size],35);}
  *strips(bounds:GeographicBounds):Generator<RiverStrip>{
    for(const s of this.candidates(bounds)){
      if(!intersects(s,bounds,s.width+35))continue;
      // World-anchored stations match in every chunk and water LOD.
      const steps=Math.ceil(s.length/3);
      for(let i=0;i<steps;i++){
        const a=this.station(s,i/steps),b=this.station(s,(i+1)/steps),pad=s.width+35;
        if(Math.max(a.x,b.x)+pad<bounds[0]||Math.min(a.x,b.x)-pad>bounds[2]||
          Math.max(a.z,b.z)+pad<bounds[1]||Math.min(a.z,b.z)-pad>bounds[3])continue;
        yield {a,b,capStart:s.first&&i===0,capEnd:s.last&&i===steps-1};
      }
    }
  }
}
