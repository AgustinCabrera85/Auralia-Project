import { applyHeadwaterRelief, HEADWATER_CATCHMENTS, HEADWATER_LAKE,
  HEADWATER_TRIBUTARIES, headwaterBasinRadius, headwaterLakeRadius } from './watershedHeadwaters';
/** One watershed datum for terrain, water, planting and traversal (metres). */
export const CASCADE_LAGOON={name:'Laguna de las Tres Vertientes',x:-160,z:-810,
  radiusX:170,radiusZ:135,level:24,depth:18} as const;
export type ChannelPoint={x:number;z:number;level:number;width:number};
export const LAGOON_FALLS=[
  {id:'ferragris',x:-286,z:-918,top:34,bottom:24,width:14,run:16},
  {id:'velo',x:-174,z:-954,top:69,bottom:24,width:11,run:15},
  {id:'gemelas',x:-52,z:-931,top:59,bottom:24,width:17,run:17}
] as const;
export const LAGOON_CHANNELS:readonly (readonly ChannelPoint[])[]=[
  [{x:-714,z:-1510,level:150,width:11},{x:-670,z:-1320,level:122,width:13},
   {x:-545,z:-1190,level:78,width:12},{x:-420,z:-1040,level:40,width:14},
   {x:-325,z:-978,level:36,width:12},{x:-286,z:-918,level:34,width:7}],
  [{x:-205,z:-1058,level:74,width:6},{x:-184,z:-998,level:71,width:7},
   {x:-174,z:-954,level:69,width:5.5}],
  [{x:18,z:-1115,level:64,width:7},{x:18,z:-1085,level:64,width:7},
   {x:18,z:-1020,level:64,width:7},{x:0,z:-994,level:64,width:7},{x:-38,z:-970,level:61,width:8},
   {x:-52,z:-931,level:59,width:8.5}],
  // The lake has an outlet: it is not an endlessly filling bowl.
  [{x:-150,z:-699,level:24,width:13},{x:-104,z:-638,level:21,width:11},
   {x:-28,z:-554,level:16,width:9},{x:55,z:-426,level:12,width:7},
   {x:110,z:-340,level:10,width:4}],
  ...HEADWATER_TRIBUTARIES.map(t=>t.points)
];
/** Source controls: aquifer outlet, rain ravine and upland lake outlet. */
export const LAGOON_SPRINGS=LAGOON_CHANNELS.slice(0,3).map((route,index)=>{
  const a=route[0],b=route[1],length=Math.hypot(b.x-a.x,b.z-a.z);
  return {...a,id:['ferragris','velo','gemelas'][index],kind:HEADWATER_CATCHMENTS[index].kind,dx:(b.x-a.x)/length,dz:(b.z-a.z)/length,
    // Keep the opening inside its basin, including the two narrower springs.
    mouthDistance:Math.min(16,a.width+6)};
});
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
const snowmeltChannel=LAGOON_CHANNELS.indexOf(HEADWATER_TRIBUTARIES.find(t=>t.id==='gemelas-deshielo')!.points);
const snowmeltLakeBlend=(routeIndex:number,radius:number)=>routeIndex===snowmeltChannel?
  1-smooth(1.12,1.32,radius):0;
export function inLagoonRegion(x:number,z:number):boolean{return x>-1040&&x<300&&z>-1890&&z<-315;}
export function lagoonRadius(x:number,z:number):number{
  const l=CASCADE_LAGOON;return Math.hypot((x-l.x)/l.radiusX,(z-l.z)/l.radiusZ);
}
/** Streaming follows the whole watershed, including its distant upstream end. */
export function watershedDistance(x:number,z:number):number{
  let distance=Math.max(0,Math.hypot(x-CASCADE_LAGOON.x,z-CASCADE_LAGOON.z)-170);
  for(const route of LAGOON_CHANNELS)for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],dx=b.x-a.x,dz=b.z-a.z;
    const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz));
    distance=Math.min(distance,Math.hypot(x-a.x-dx*t,z-a.z-dz*t));
  }
  return distance;
}
// Round the changes of heading at survey stations and vary the width between
// them. The source, confluences and spillway lip stay on their survey marks.
const lerpPoint=(a:ChannelPoint,b:ChannelPoint,t:number):ChannelPoint=>({
  x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,level:a.level+(b.level-a.level)*t,width:a.width+(b.width-a.width)*t
});
export const watershedPaths=LAGOON_CHANNELS.map((route,n)=>{
  const path:ChannelPoint[]=[route[0]];
  let start=route[0];
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],next=route[i+1];
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
    const out=next?Math.hypot(next.x-b.x,next.z-b.z):0;
    const trim=Math.min(len*.20,out*.20,15);
    const end=lerpPoint(b,a,trim/len);
    const steps=Math.ceil(Math.hypot(end.x-start.x,end.z-start.z)/17);
    for(let k=1;k<=steps;k++){
      const t=k/steps,p=lerpPoint(start,end,t),envelope=Math.sin(Math.PI*t)**2;
      const bend=p.width*.28*envelope*Math.sin(n*1.3+i+t*3.8);
      p.x-=dz/len*bend;p.z+=dx/len*bend;
      p.width*=1+.12*envelope*Math.cos(n+i+t*3.1);
      path.push(p);
    }
    if(next){
      start=lerpPoint(b,next,trim/out);
      for(let k=1;k<=4;k++){
        const t=k/4;
        path.push(lerpPoint(lerpPoint(end,b,t),lerpPoint(b,start,t),t));
      }
    }
  }
  return path;
});
const channelGeometry=watershedPaths.map(path=>{
  let along=0;
  const segments=path.slice(1).map((b,i)=>{
    const a=path[i],length=Math.hypot(b.x-a.x,b.z-a.z),dx=(b.x-a.x)/length,dz=(b.z-a.z)/length;
    const segment={a,b,dx,dz,length,along,grade:(a.level-b.level)/length};
    along+=length;return segment;
  });
  return {segments,last:segments[segments.length-1],
    minX:Math.min(...path.map(p=>p.x)),maxX:Math.max(...path.map(p=>p.x)),
    minZ:Math.min(...path.map(p=>p.z)),maxZ:Math.max(...path.map(p=>p.z))};
});
const emptyChannel=()=>({distance:Infinity,level:0,width:0,dx:0,dz:1,pastEnd:0,routeIndex:-1,along:0,grade:0});
function sampleChannel(x:number,z:number,routeIndex:number){
  const route=channelGeometry[routeIndex];
  let nearest=Infinity,best=route.segments[0],station=0;
  for(const s of route.segments){
    const px=x-s.a.x,pz=z-s.a.z,t=Math.max(0,Math.min(s.length,px*s.dx+pz*s.dz));
    const d2=(px-t*s.dx)**2+(pz-t*s.dz)**2;
    if(d2<nearest){nearest=d2;best=s;station=t;}
  }
  const t=station/best.length,last=route.last;
  const distance=Math.sqrt(nearest);
  let level=best.a.level+(best.b.level-best.a.level)*t,width=best.a.width+(best.b.width-best.a.width)*t;
  // A point on the hillside can be equidistant from two distant stations
  // on the same bend. Average their elevations across the intervening spur.
  const radius=Math.min(44,Math.max(0,distance-width*.6)*.63);
  if(radius>1){
    let sum=0,levels=0,widths=0;
    for(const s of route.segments){
      const px=x-s.a.x,pz=z-s.a.z,v=Math.max(0,Math.min(s.length,px*s.dx+pz*s.dz));
      const diff=(px-v*s.dx)**2+(pz-v*s.dz)**2-nearest;
      if(diff>=radius*radius)continue;
      const weight=s.length*(1-diff/(radius*radius))**2;
      levels+=weight*(s.a.level-s.grade*v);
      widths+=weight*(s.a.width+(s.b.width-s.a.width)*v/s.length);sum+=weight;
    }
    const fade=smooth(1,6,radius);
    level+=(levels/sum-level)*fade;width+=(widths/sum-width)*fade;
  }
  return {distance,level,width,dx:best.dx,dz:best.dz,
    pastEnd:Math.max(0,(x-last.b.x)*last.dx+(z-last.b.z)*last.dz),routeIndex,along:best.along+station,grade:best.grade};
}
function channelInRange(x:number,z:number,i:number,pad:number){
  const r=channelGeometry[i];
  return x>=r.minX-pad&&x<=r.maxX+pad&&z>=r.minZ-pad&&z<=r.maxZ+pad;
}
export function lagoonChannelAt(x:number,z:number,maxDistance=Infinity){
  let best=emptyChannel();
  if(inLagoonRegion(x,z))for(let i=0;i<channelGeometry.length;i++){
    if(!channelInRange(x,z,i,Math.min(maxDistance,best.distance)))continue;
    const c=sampleChannel(x,z,i);
    if(c.distance<=maxDistance&&c.distance<best.distance)best=c;
  }
  return best;
}
const spillwayBounds={
  left:Math.min(...LAGOON_FALLS.map(f=>f.x-f.width-34)),right:Math.max(...LAGOON_FALLS.map(f=>f.x+f.width+34)),
  start:Math.min(...LAGOON_FALLS.map(f=>f.z-24)),end:Math.max(...LAGOON_FALLS.map(f=>f.z+f.run+28))
};
/** A continuous spillway shared by the streamed terrain, swimming and the
 * water mesh. Curves are defined in watershed metres, before regional scale. */
export function cascadeSectionAt(x:number,z:number){
  if(x<spillwayBounds.left||x>spillwayBounds.right||z<spillwayBounds.start||z>spillwayBounds.end)return null;
  for(let i=0;i<LAGOON_FALLS.length;i++){
    const f=LAGOON_FALLS[i],s=z-f.z;
    if(s< -24||s>f.run+28||Math.abs(x-f.x)>f.width+34)continue;
    const a=LAGOON_CHANNELS[i].at(-2)!;
    const incoming=(f.x-a.x)/(f.z-a.z);
    const center=f.x+incoming*Math.min(0,s)+.15*f.width*Math.sin(Math.PI*clamp(s/f.run));
    const lateral=x-center,across=Math.abs(lateral);
    const t=clamp((s+.8*Math.sin(lateral*.47+i)+1.3*Math.sin(lateral*.18-i))/f.run);
    const half=f.width*(.5+.13*t)+.52*Math.sin(s*.24+i);
    const blend=smooth(-24,-9,s)*(1-smooth(f.run+10,f.run+28,s));
    const approach=f.top+(a.level-f.top)*clamp(-s/(f.z-a.z));
    // Rounded crest, accelerating sheet and a short rolling toe.
    const drop=t*t*(3-2*t);
    const level=approach+(f.bottom-approach)*drop;
    const lateralSlope=.15*f.width*Math.PI/f.run*Math.cos(Math.PI*t);
    const dx=s<0?incoming:t<1?lateralSlope:0;
    return {level,half,across,blend,t,grade:(f.top-f.bottom)*6*t*(1-t)/f.run,
      dx:dx/Math.hypot(dx,1),dz:1/Math.hypot(dx,1),bottom:f.bottom,run:f.run,s};
  }
  return null;
}
export function lagoonWaterAt(x:number,z:number,continuousFalls=false):{level:number;kind:'lagoon'|'stream';distance:number;edge:number}|null{
  if(!inLagoonRegion(x,z))return null;
  const fall=continuousFalls?cascadeSectionAt(x,z):null;
  if(fall&&fall.blend>0&&fall.across<fall.half+4){
    const upstream=smooth(-24,-9,fall.s);
    const toe=smooth(.47,.80,fall.t)*smooth(-1,4,fall.across-fall.half);
    const sheet=fall.level+(fall.bottom-fall.level)*toe;
    const level=upstream<1?lagoonChannelAt(x,z).level*(1-upstream)+sheet*upstream:sheet;
    return {level,kind:fall.s>fall.run+6?'lagoon':'stream',distance:fall.across,edge:1};
  }
  const highLake=headwaterLakeRadius(x,z);
  if(highLake<1.02)return {level:HEADWATER_LAKE.level,kind:'lagoon',distance:highLake,edge:clamp((1.02-highLake)/.08)};
  const r=lagoonRadius(x,z);
  if(r<1.015)return {level:24,kind:'lagoon',distance:r,edge:clamp((1.015-r)/.08)};
  const c=lagoonChannelAt(x,z,54);
  // An angled approach's half-plane extends sideways past the lip. Its
  // upstream datum must never appear on the lower shore beside the chute.
  if(continuousFalls&&c.routeIndex>=0&&c.routeIndex<LAGOON_FALLS.length&&
      (z>=LAGOON_FALLS[c.routeIndex].z||fall&&fall.s> -12&&fall.across>=fall.half+4)){
    return r<1.12?{level:CASCADE_LAGOON.level,kind:'lagoon',distance:r,edge:1}:null;
  }
  const basinRadius=headwaterBasinRadius(x,z);
  // The true inner bank contains the tributary. Extending its level through
  // the next ridge used to fill isolated pieces of the lower hillside.
  const bankMargin=continuousFalls?12+23*smooth(1.55,2.0,basinRadius):35;
  if(c.pastEnd<.05&&c.distance<c.width+bankMargin){
    const level=c.level+(HEADWATER_LAKE.level-c.level)*snowmeltLakeBlend(c.routeIndex,basinRadius);
    return {level,kind:'stream',distance:c.distance,edge:clamp((c.width+bankMargin-c.distance)/6)};
  }
  return null;
}
/** Exclusive visual ownership prevents the legacy cell water from bridging
 * samples across the cascade's vertical drop and creating hanging strips. */
export function ownsLagoonWater(x:number,z:number):boolean{
  return lagoonRadius(x,z)<1.035||lagoonWaterAt(x,z)!==null||
    LAGOON_FALLS.some(f=>Math.abs(x-f.x)<f.width*.5+40&&z>f.z-40&&z<f.z+f.run+25);
}
/** This final local pass creates broad banks, an incised river and a deep basin.
 * Falls spill over shelves with a recess behind the falling sheet, never uphill. */
export function applyLagoonRelief(x:number,z:number,base:number,waterFloor=-Infinity,continuousFalls=false):number{
  if(!inLagoonRegion(x,z))return base;
  let h=applyHeadwaterRelief(x,z,base);const r=lagoonRadius(x,z),l=CASCADE_LAGOON;
  if(r<1.6){
    const bed=l.level-l.depth*(1-smooth(.25,1.025,r));
    const bank=l.level+1.5+Math.max(0,r-1.06)*16;
    // Cross the waterline with a finite slope. The former flat bed followed
    // by a 1.5 m step turned the six-metre triangles into saw-toothed banks.
    // Keep the deep basin, shoreline radius and outer hillside unchanged.
    const original=r<1.025?bed:bank;
    const shore=l.level+(r-1.025)*24;
    const blend=smooth(.8,.98,r)*(1-smooth(1.08,1.18,r));
    const target=original+(shore-original)*blend;
    h+=(target-h)*(1-smooth(1.18,1.6,r));
  }
  for(const f of LAGOON_FALLS){
    const across=Math.abs(x-f.x),back=f.z-z;
    const shelf=(1-smooth(f.width*.7,f.width*.7+28,across))*
      smooth(-5,12,back)*(1-smooth(85,135,back));
    h+=(Math.max(h,f.top+3)-h)*shelf;
  }
  // Every branch has its own continuous valley. Switching the entire terrain
  // profile to the nearest river created vertical walls on their bisectors.
  const highLake=headwaterLakeRadius(x,z);
  const basinRadius=headwaterBasinRadius(x,z);
  let targetSum=0,weightSum=0,coverage=0;
  for(let i=0;i<channelGeometry.length;i++){
    if(!channelInRange(x,z,i,185))continue;
    const c=sampleChannel(x,z,i),bankDistance=c.distance-c.width;
    if(bankDistance>=168)continue;
    const side=Math.sqrt(Math.max(0,c.distance*c.distance-c.pastEnd*c.pastEnd));
    const end=1-smooth(0,14+Math.min(125,Math.max(0,side-c.width)*2),c.pastEnd);
    const shore=1-smooth(65,112,bankDistance)*(1-smooth(1.1,1.45,r));
    const influence=end*(1-smooth(20,168,bankDistance))*smooth(.85,1.06,r)*shore;
    if(influence<=0)continue;
    const lakeInlet=snowmeltLakeBlend(i,basinRadius);
    const level=Math.max(waterFloor,c.level+(HEADWATER_LAKE.level-c.level)*lakeInlet),tributary=i>=4;
    const crest=level+3+c.width*.12;
    const bed=level-(tributary?1.4+c.width*.35+2.5*lakeInlet:4+c.width*.16)*(tributary?smooth(0,24,c.along):1);
    const channel=bed+(crest-bed)*smooth(c.width*.45,c.width+(tributary?8:14),c.distance);
    const shoulder=Math.max(0,bankDistance-10);
    const bankRise=.19*shoulder+.003*shoulder*shoulder;
    // Feather the surveyed mountainside into the bank in elevation, too.
    // A hard clamp leaves a narrow diagonal strip of the original cliff
    // between two smooth slopes, often narrower than one terrain triangle.
    const transition=14+bankRise*.2;
    const bank=crest+bankRise*smooth(-transition,bankRise+transition,h-crest);
    const target=channel+(bank-channel)*smooth(7,36,bankDistance);
    // Around the tarn only the two actual mouths can cut below the beach.
    const lakeBank=(i===2||i===snowmeltChannel)?smooth(-1,12,bankDistance):1;
    const lakeInfluence=1-(1-smooth(1.0,1.53,basinRadius))*lakeBank;
    const mask=influence*lakeInfluence;
    const priority=mask/(1+(Math.max(0,bankDistance)/10)**4);
    targetSum+=target*priority;weightSum+=priority;
    coverage=Math.max(coverage,mask);
  }
  if(weightSum>0)h+=(targetSum/weightSum-h)*coverage;
  for(const [index,f] of LAGOON_FALLS.entries()){
    const pool=Math.hypot((x-f.x)/(f.width+10),(z-f.z-f.run)/24);
    h+=(Math.min(h,l.level-7)-h)*(1-smooth(.45,1.2,pool));
    const back=f.z-z,approach=LAGOON_CHANNELS[index].at(-2)!;
    // The upstream throat follows the incoming bend, then meets the straight
    // fall lip. A fixed X here used to dam the diagonal Ferragrís approach.
    const centre=f.x+(approach.x-f.x)*clamp(back/(f.z-approach.z));
    const across=Math.abs(x-centre),half=f.width*.5;
    const lip=smooth(-4,0,back)*(1-smooth(18,36,back))*(1-smooth(half+8,half+22,across));
    if(lip>0){
      const level=f.top+(approach.level-f.top)*clamp(back/(f.z-approach.z)),bed=level-3.5;
      const bank=bed+5.5*smooth(half*.5,half+1.5,across);
      h+=(bank-h)*lip;
    }
  }
  const fall=continuousFalls?cascadeSectionAt(x,z):null;
  if(fall){
    const bank=fall.across-fall.half;
    const bottom=fall.level-2.1-3.6*smooth(.55,1,fall.t);
    const ribs=1.35*Math.sin(fall.s*.23+x*.34)+.66*Math.sin(fall.s*.46-x*.29);
    const rim=fall.level+3.0+.20*Math.max(0,bank)+ribs*smooth(-1,4,bank);
    const plunge=smooth(.86,1,fall.t);
    const shore=smooth(-2.8,3,bank);
    const section=bottom+(rim-bottom)*shore;
    // Sink the bed into the receiving pool. Outer shoulders feather into
    // the actual hillside over tens of metres, including either bank.
    const target=section+(Math.min(h,section)-section)*plunge;
    h+=(target-h)*fall.blend*(1-smooth(3,28,bank));
  }
  for(const spring of LAGOON_SPRINGS.filter(s=>s.kind==='aquifer')){
    const dx=x-spring.x,dz=z-spring.z,d=Math.hypot(dx,dz);
    const behind=-(dx*spring.dx+dz*spring.dz);
    if(behind>0&&d<spring.width+55){
      // A rounded headwater basin backed by a raised rock shoulder. The river
      // starts inside this bowl, not on a rectangular water plane in mid-air.
      const bed=spring.level-3.5;
      const shoulder=spring.level+7+Math.max(0,behind-20)*.3;
      const basin=bed+(shoulder-bed)*smooth(spring.width*.6,spring.width+25,d);
      h+=(basin-h)*(1-smooth(spring.width+35,spring.width+55,d))*smooth(0,8,behind);
    }
  }
  const mouth=Math.hypot(x+6,z+858);
  if(mouth<26)h+=(Math.min(h,10)-h)*(1-smooth(12,26,mouth));
  // The regional bounding box is a CPU shortcut, not a visible cliff. Blend
  // back to the original surface before reaching any of its four boundaries.
  // Restore the upland lake's level bed after nearby rills carve their junction.
  if(highLake<1.08){
    const lakeBed=HEADWATER_LAKE.level-HEADWATER_LAKE.depth*(1-smooth(.33,1.08,highLake));
    h+=(Math.min(h,lakeBed)-h)*(1-smooth(.78,1.08,highLake));
  }
  const boundary=Math.min(x+1040,300-x,z+1890,-315-z);
  return base+(h-base)*smooth(0,24,boundary);
}

export type GrottoPoint={x:number;y:number;z:number};
export const GROTTO_WATER=-110;
export const GROTTO_ROOM={x:260,z:-890,radius:36};
export const GROTTO_NODES:Readonly<Record<string,GrottoPoint>>={
  boca:{x:80,y:-123,z:-850},sifon:{x:150,y:-126,z:-850},
  recodo:{x:200,y:-123,z:-890},sala:{x:260,y:-114,z:-890},
  sendero:{x:330,y:-103,z:-940},mirador:{x:380,y:-98,z:-1000},
  galeria:{x:350,y:-103,z:-830},bosque:{x:400,y:-98,z:-780}
};
export const GROTTO_LINKS=[['boca','sifon'],['sifon','recodo'],['recodo','sala'],
  ['sala','sendero'],['sendero','mirador'],['sala','galeria'],['galeria','bosque']] as const;
export const GROTTO_PORTALS=[
  {id:'laguna-sumergida',name:'Sifón de las Tres Vertientes',x:-6,z:-858,node:'boca',submerged:true},
  {id:'gruta-mirador',name:'Mirador de la Gruta',x:50,z:-1060,node:'mirador',submerged:false},
  {id:'gruta-bosque',name:'Sendero del Bosque Húmedo',x:160,z:-720,node:'bosque',submerged:false}
] as const;
export const grottoRoomFloor=(x:number)=>-114+(x-260)*.27;
export const grottoRoof=(node:keyof typeof GROTTO_NODES)=>node==='boca'||node==='sifon'?10:node==='recodo'?12:17;
/** Shared miter at a bend so adjoining gallery shells meet without sky cracks. */
export function grottoJointNormal(node:keyof typeof GROTTO_NODES,dx:number,dz:number){
  const neighbours=GROTTO_LINKS.flatMap(([a,b])=>a===node?[b]:b===node?[a]:[]);
  if(neighbours.length!==2)return {x:-dz,z:dx};
  const p=GROTTO_NODES[node];let tx=0,tz=0;
  for(const key of neighbours){const q=GROTTO_NODES[key],len=Math.hypot(q.x-p.x,q.z-p.z);
    const sign=(q.x-p.x)*dx+(q.z-p.z)*dz<0?-1:1;
    tx+=(q.x-p.x)/len*sign;tz+=(q.z-p.z)/len*sign;
  }
  const len=Math.hypot(tx,tz),nx=-tz/len,nz=tx/len,projection=nx*(-dz)+nz*dx;
  return {x:nx/projection,z:nz/projection};
}
export function grottoSegment(a:GrottoPoint,b:GrottoPoint){
  // Clip galleries at the central room's edge so their walls never bisect it.
  const len=Math.hypot(b.x-a.x,b.z-a.z),dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
  if(a===GROTTO_NODES.sala)a={x:a.x+dx*35,y:grottoRoomFloor(a.x+dx*35),z:a.z+dz*35};
  if(b===GROTTO_NODES.sala)b={x:b.x-dx*35,y:grottoRoomFloor(b.x-dx*35),z:b.z-dz*35};
  if(a===GROTTO_NODES.boca)a={x:a.x-dx*3,y:a.y,z:a.z-dz*3};
  if(b===GROTTO_NODES.mirador||b===GROTTO_NODES.bosque)b={x:b.x+dx*3,y:b.y,z:b.z+dz*3};
  return {a,b};
}
export function grottoSurfaceAt(x:number,z:number,margin=0){
  const radius=Math.hypot(x-260,z+890);
  if(radius<36-margin)
    return {height:grottoRoomFloor(x),ceiling:-73-Math.max(0,radius-17)/19*11,normalY:1/Math.hypot(1,.27)};
  for(const [aa,bb] of GROTTO_LINKS){
    const {a,b}=grottoSegment(GROTTO_NODES[aa],GROTTO_NODES[bb]);
    const dx=b.x-a.x,dz=b.z-a.z,len2=dx*dx+dz*dz;
    const raw=((x-a.x)*dx+(z-a.z)*dz)/len2;
    if((aa==='boca'&&raw<0)||((bb==='mirador'||bb==='bosque')&&raw>1))continue;
    const t=clamp(raw);
    const distance=Math.hypot(x-a.x-dx*t,z-a.z-dz*t);
    if(distance<6-margin){
      const height=a.y+(b.y-a.y)*t;
      // The first siphon is fully submerged; the chamber opens into air.
      const roof=grottoRoof(aa)+(grottoRoof(bb)-grottoRoof(aa))*t;
      const ceiling=height+2+Math.sqrt(1-(distance/6.15)**2)*(roof-2);
      return {height,ceiling,normalY:1/Math.hypot(1,(b.y-a.y)/Math.sqrt(len2))};
    }
  }return null;
}
