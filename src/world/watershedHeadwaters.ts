/** Authored drainage controls. Coordinates are shared by terrain, water and the
 * hydrology bake; no terrain sampling or fluid simulation runs in this module. */
export type DrainagePoint={x:number;z:number;level:number;width:number};
export const HEADWATER_LAKE={name:'Laguna Alta de las Gemelas',x:18,z:-1140,
  radiusX:42,radiusZ:48,level:64,depth:7} as const;
export const HEADWATER_CATCHMENTS=[
  {id:'ferragris',name:'Recarga de Ferragrís',kind:'aquifer',x:-714,z:-1510,level:150,
    length:260,halfWidth:170,rise:100,runoff:.30,baseflow:.16,snow:0},
  {id:'velo',name:'Quebrada del Velo',kind:'rain',x:-205,z:-1058,level:74,
    length:220,halfWidth:130,rise:95,runoff:.58,baseflow:.055,snow:0},
  {id:'gemelas',name:'Circo de las Gemelas',kind:'uplandLake',x:18,z:-1105,level:64,
    length:300,halfWidth:145,rise:205,runoff:.48,baseflow:.08,snow:1}
] as const;
/** Ends are exact junctions on the existing rivers or on the upland lake.
 * Channels start narrow; no large river is born at full width on a bare slope. */
export const HEADWATER_TRIBUTARIES:readonly {id:string;catchment:number;receives:number;
  points:readonly DrainagePoint[]}[]=[
  {id:'velo-oeste',catchment:1,receives:1,points:[
    {x:-277,z:-1190,level:132,width:1.3},{x:-262,z:-1140,level:108,width:2.1},
    {x:-232,z:-1094,level:87,width:2.8},{x:-205,z:-1058,level:74,width:4}]},
  {id:'velo-este',catchment:1,receives:1,points:[
    {x:-127,z:-1165,level:126,width:1.3},{x:-148,z:-1116,level:101,width:2},
    {x:-181,z:-1075,level:80,width:2.6},{x:-205,z:-1058,level:74,width:4}]},
  {id:'gemelas-deshielo',catchment:2,receives:2,points:[
    {x:75,z:-1345,level:224,width:1.5},{x:63,z:-1290,level:181,width:2},
    {x:44,z:-1240,level:130,width:2.7},{x:27,z:-1190,level:64,width:3.5},
    {x:18,z:-1160,level:64,width:4}]}
];
export const clamp01=(v:number)=>Math.max(0,Math.min(1,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp01((v-a)/(b-a));return t*t*(3-2*t);};
export function headwaterBasinRadius(x:number,z:number):number{
  const l=HEADWATER_LAKE;
  return Math.hypot((x-l.x)/l.radiusX,(z-l.z)/l.radiusZ);
}
export function headwaterLakeRadius(x:number,z:number):number{
  const l=HEADWATER_LAKE,dx=(x-l.x)/l.radiusX,dz=(z-l.z)/l.radiusZ;
  const radius=Math.hypot(dx,dz);
  if(radius>1.85||radius<.35)return radius;
  // Ten broad teeth with eased flanks. Keep the motif at the waterline:
  // the bed and the hills beyond the beach return to the original oval.
  const angle=Math.atan2(dz,dx);
  const tooth=smooth(-.68,.68,Math.cos(10*angle+.28));
  const shore=smooth(.35,.78,radius)*(1-smooth(1.20,1.85,radius));
  return radius/(1+shore*(.195*tooth-.105));
}
/** Rounded drainage hollows, backed and separated by broad shoulders. The
 * centre descends southward; lateral slopes funnel runoff into the hollow. */
export function applyHeadwaterRelief(x:number,z:number,base:number):number{
  let h=base;
  for(const c of HEADWATER_CATCHMENTS){
    const along=c.z-z;
    if(along<-.30*c.length||along>1.28*c.length||Math.abs(x-c.x)>1.48*c.halfWidth)continue;
    const t=clamp01(along/c.length);
    // A cirque closes in an arc at its head. Independent X and Z ramps
    // stamped a rectangular floor and four straight walls into the mountains.
    const axis=c.x+c.halfWidth*.20*Math.sin(Math.PI*t)*Math.sin(c.x*.015+t*1.8);
    const across=(x-axis)/c.halfWidth;
    const radius=Math.hypot(across,(along/c.length-.49)/.65);
    const weight=(1-smooth(.14,1.20,radius))*(1-.62*smooth(.38,.99,t));
    const valley=c.level+c.rise*Math.pow(t,1.25)+24*across*across;
    h+=(valley-h)*weight;
  }
  const valleyRadius=headwaterBasinRadius(x,z),l=HEADWATER_LAKE;
  if(valleyRadius<1.65){
    const r=headwaterLakeRadius(x,z);
    const bed=l.level-l.depth*(1-smooth(.33,1.08,r));
    const beach=l.level+(r-1)*16;
    const target=bed+(beach-bed)*smooth(.68,.94,r);
    h+=(target-h)*(1-smooth(1.12,1.65,valleyRadius));
  }
  return h;
}
