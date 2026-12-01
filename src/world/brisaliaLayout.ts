import { TRAVERSAL } from '../game/traversalRules';
import { BRISALIA_REV3_ASSETS } from './brisaliaRev3Assets';
import { BrisaliaRoadGrades } from './BrisaliaRoadGrades';
/** Existing metre-scale placements relative to PlayableWorld.town. Original parcel
 * corners are converted with manifest bounds before arranging clear streets.
 * Blender XY becomes Babylon XZ; no model is rescaled to fit the old site. */
const METRIC_BUILDINGS = [
  {
    "id": "B01",
    "file": "B01_casa_taller.glb",
    "x": -26,
    "z": -122,
    "yaw": 8,
    "width": 13.55,
    "depth": 10.43,
    "height": 9.23,
    "originalCenter": [
      26.775,
      23.215
    ]
  },
  {
    "id": "B02",
    "file": "B02_posada.glb",
    "x": -66,
    "z": -54,
    "yaw": -16,
    "width": 15.96,
    "depth": 13.225,
    "height": 7.945,
    "originalCenter": [
      15.98,
      54.6125
    ]
  },
  {
    "id": "B03",
    "file": "B03_salon.glb",
    "x": 12,
    "z": -51,
    "yaw": 5,
    "width": 19.04,
    "depth": 13.9296,
    "height": 7.995,
    "originalCenter": [
      82.52,
      61.9648
    ]
  },
  {
    "id": "B04",
    "file": "B04_taller.glb",
    "x": 51,
    "z": -83,
    "yaw": 143,
    "width": 13.96,
    "depth": 11.5138,
    "height": 5.055,
    "originalCenter": [
      85.98,
      29.7569
    ]
  },
  {
    "id": "B05",
    "file": "B05_taller.glb",
    "x": 59,
    "z": -40,
    "yaw": -20,
    "width": 11.96,
    "depth": 10.5152,
    "height": 5.055,
    "originalCenter": [
      99.98,
      49.2576
    ]
  },
  {
    "id": "B06",
    "file": "B06_torre.glb",
    "x": 78,
    "z": -112,
    "yaw": 158,
    "width": 6.3962,
    "depth": 6.3962,
    "height": 13.16,
    "originalCenter": [
      103.1981,
      73.1981
    ]
  },
  {
    "id": "B07",
    "file": "B07_vivienda.glb",
    "x": -66,
    "z": -125,
    "yaw": 156,
    "width": 9.1016,
    "depth": 8.0702,
    "height": 4.71,
    "originalCenter": [
      9.550799999999999,
      27.0351
    ]
  },
  {
    "id": "B08",
    "file": "B08_vivienda.glb",
    "x": -81,
    "z": -83,
    "yaw": 100,
    "width": 8.96,
    "depth": 9.547,
    "height": 9.03,
    "originalCenter": [
      9.48,
      42.7735
    ]
  },
  {
    "id": "B09",
    "file": "B09_vivienda.glb",
    "x": -81,
    "z": -22,
    "yaw": -35,
    "width": 8.96,
    "depth": 10.1282,
    "height": 5.11,
    "originalCenter": [
      11.48,
      66.0641
    ]
  },
  {
    "id": "B10",
    "file": "B10_vivienda.glb",
    "x": -41,
    "z": -24,
    "yaw": 7,
    "width": 9.099,
    "depth": 8.0664,
    "height": 7.45,
    "originalCenter": [
      19.549500000000002,
      79.0332
    ]
  },
  {
    "id": "B11",
    "file": "B11_vivienda.glb",
    "x": -27,
    "z": -49,
    "yaw": 163,
    "width": 7.96,
    "depth": 9.0336,
    "height": 6.29,
    "originalCenter": [
      36.98,
      68.5168
    ]
  },
  {
    "id": "B12",
    "file": "B12_vivienda.glb",
    "x": 15,
    "z": -23,
    "yaw": -9,
    "width": 8.96,
    "depth": 9.291,
    "height": 7.49,
    "originalCenter": [
      49.480000000000004,
      77.6455
    ]
  },
  {
    "id": "B13",
    "file": "B13_vivienda.glb",
    "x": 38,
    "z": -17,
    "yaw": 14,
    "width": 9.1084,
    "depth": 8.0802,
    "height": 5.25,
    "originalCenter": [
      70.5542,
      79.0401
    ]
  },
  {
    "id": "B14",
    "file": "B14_vivienda.glb",
    "x": 117,
    "z": -38,
    "yaw": 22,
    "width": 7.96,
    "depth": 8.0342,
    "height": 5.78,
    "originalCenter": [
      82.98,
      76.0171
    ]
  },
  {
    "id": "B15",
    "file": "B15_vivienda.glb",
    "x": 142,
    "z": -36,
    "yaw": 12,
    "width": 8.96,
    "depth": 9.2891,
    "height": 7.64,
    "originalCenter": [
      93.48,
      77.64455
    ]
  },
  {
    "id": "B16",
    "file": "B16_vivienda.glb",
    "x": -106,
    "z": -109,
    "yaw": -116,
    "width": 9.106,
    "depth": 6.0816,
    "height": 5.1,
    "originalCenter": [
      9.553,
      20.0408
    ]
  },
  {
    "id": "B17",
    "file": "B17_vivienda.glb",
    "x": -8,
    "z": -91,
    "yaw": 8,
    "width": 8.96,
    "depth": 9.543,
    "height": 8.82,
    "originalCenter": [
      41.480000000000004,
      21.7715
    ]
  },
  {
    "id": "B18",
    "file": "B18_vivienda.glb",
    "x": 11,
    "z": -123,
    "yaw": 165,
    "width": 8.96,
    "depth": 8.1358,
    "height": 5.14,
    "originalCenter": [
      79.48,
      21.0679
    ]
  },
  {
    "id": "B19",
    "file": "B19_vivienda.glb",
    "x": 47,
    "z": -128,
    "yaw": 165,
    "width": 9.1096,
    "depth": 7.084,
    "height": 7.78,
    "originalCenter": [
      94.5548,
      20.542
    ]
  },
  {
    "id": "B20",
    "file": "B20_vivienda.glb",
    "x": 1,
    "z": -14,
    "yaw": 20,
    "width": 7.96,
    "depth": 8.031,
    "height": 5.42,
    "originalCenter": [
      51.98,
      61.0155
    ]
  },
  {
    "id": "B21",
    "file": "B21_vivienda.glb",
    "x": -61,
    "z": -90,
    "yaw": -95,
    "width": 8.96,
    "depth": 9.2944,
    "height": 8.18,
    "originalCenter": [
      36.480000000000004,
      42.6472
    ]
  },
  {
    "id": "B22",
    "file": "B22_vivienda.glb",
    "x": 22,
    "z": -100,
    "yaw": 230,
    "width": 9.0976,
    "depth": 8.0642,
    "height": 4.74,
    "originalCenter": [
      73.5488,
      34.0321
    ]
  },
  {
    "id": "B23",
    "file": "B23_vivienda.glb",
    "x": 86,
    "z": -61,
    "yaw": 156,
    "width": 8.96,
    "depth": 8.5492,
    "height": 9.36,
    "originalCenter": [
      75.48,
      48.2746
    ]
  },
  {
    "id": "B24",
    "file": "B24_vivienda.glb",
    "x": 148,
    "z": -73,
    "yaw": 159,
    "width": 8.96,
    "depth": 9.1298,
    "height": 4.78,
    "originalCenter": [
      109.48,
      58.5649
    ]
  },
  {
    "id": "B25",
    "file": "B25_vivienda.glb",
    "x": -99,
    "z": -43,
    "yaw": -75,
    "width": 9.0992,
    "depth": 8.0666,
    "height": 4.53,
    "originalCenter": [
      21.549599999999998,
      65.0333
    ]
  },
  {
    "id": "B26",
    "file": "B26_vivienda.glb",
    "x": 112,
    "z": -88,
    "yaw": 180,
    "width": 8.96,
    "depth": 8.548,
    "height": 8.85,
    "originalCenter": [
      106.48,
      29.274
    ]
  },
  {
    "id": "B27",
    "file": "B27_iglesia_monasterio.glb",
    "x": -118,
    "z": -83,
    "yaw": 178,
    "width": 23.28,
    "depth": 26.2348,
    "height": 14.1,
    "originalCenter": null
  },
  {
    "id": "B28",
    "file": "B28_Castillo_Brisalia_Rev5.glb",
    "assetRoot": "brisalia-castle-rev5",
    "revision": 5,
    "x": 135,
    "z": -104,
    "yaw": 180,
    "width": 71.26,
    "depth": 65.03,
    "height": 31.791,
    "footprintOffsetZ": 0.885,
    "originalCenter": null
  }
] as const;
// Runtime units are calibrated to the existing 3.8-unit player. Source GLBs
// remain metric and byte-identical; scale the whole settlement coherently.
export const BRISALIA_REFERENCE_HEIGHT_M=1.4;
export const BRISALIA_SCALE=TRAVERSAL.playerHeight/BRISALIA_REFERENCE_HEIGHT_M;
// Metres from the village origin, with bench backs facing away from the street.
export const BRISALIA_BENCHES = [
  {x:-6.8,z:-70.7,yaw:0}, {x:6.8,z:-70.7,yaw:0},
  {x:-6.8,z:-59.3,yaw:180}, {x:6.8,z:-59.3,yaw:180},
  {x:-36,z:-31.2,yaw:165}, {x:47,z:-22,yaw:158},
  {x:-49,z:-103.7,yaw:105}, {x:49,z:-106,yaw:165},
] as const;
export const BRISALIA_CARPENTRY = {x:-18,z:-59} as const;
const BUILDING_ASSETS=METRIC_BUILDINGS.map(b=>{
 const asset=b.id==='B28'?b:{...BRISALIA_REV3_ASSETS[b.id],revision:3,assetRoot:'brisalia-rev3-final'};
 return {...b,...asset,x:b.x*BRISALIA_SCALE,z:b.z*BRISALIA_SCALE,width:asset.width*BRISALIA_SCALE,
  depth:asset.depth*BRISALIA_SCALE,height:asset.height*BRISALIA_SCALE,
  footprintOffsetZ:('footprintOffsetZ' in b?b.footprintOffsetZ:0)*BRISALIA_SCALE};
});
export type BrisaliaBuilding=typeof BUILDING_ASSETS[number];
// B28 is now placed independently on Nácar; it is no longer a town footprint.
export const CASTLE_BUILDING:BrisaliaBuilding=BUILDING_ASSETS.find(b=>b.id==='B28')!;
export const BRISALIA_BUILDINGS:readonly BrisaliaBuilding[]=BUILDING_ASSETS.filter(b=>b.id!=='B28');
// Door centres measured in the individual GLBs, before the placement yaw.
// B01's authored facade faces +Z; the other prefabs face -Z.
const ENTRY_X:Record<string,number>={B01:-.745,B02:0,B03:0,B04:-2.73,B05:-2.31,B06:0,
 B11:-1.47,B14:-1.47,B20:-1.47,B27:-3.946};
export function brisaliaApproach(b:BrisaliaBuilding):readonly [number,number]{
 const turn=b.yaw*Math.PI/180,side=(ENTRY_X[b.id]??-1.68)*BRISALIA_SCALE;
 const front=(b.id==='B01'?1:-1)*(b.depth/2+.2);
 return [b.x+side*Math.cos(turn)+front*Math.sin(turn),b.z-side*Math.sin(turn)+front*Math.cos(turn)];
}
export type VillageRoad={width:number;points:readonly (readonly [number,number])[]};
export const BRISALIA_LANDING={start:218,end:236,z:-48} as const;
export const BRISALIA_FISHING_BANK={x:238,z:-23} as const;
const METRIC_ROADS:VillageRoad[]=[
 {width:4.2,points:[[1,10],[1,2],[-7,-2],[-7,-7],[-10,-10]]},
 {width:4.2,points:[[-10,-10],[-10,-26],[-5,-40],[-12,-53],[-10,-65]]},
 {width:5,points:[[-111,-62],[-90,-65],[-70,-70],[-49,-72],[-32,-67],[-10,-65],[-5,-61],[2,-60],[9,-62],[17,-65],[37,-63],[58,-55],[80,-48],[104,-45]]},
 {width:3.6,points:[[-90,-65],[-96,-78],[-96,-89],[-87,-101],[-75,-109],[-54,-114],[-31,-107],[-14,-104],[9,-110],[35,-115],[57,-108],[70,-96]]},
 {width:3.2,points:[[70,-96],[84,-79],[95,-69],[104,-45]]},
 {width:3.1,points:[[-90,-65],[-90,-48],[-77,-38],[-60,-35],[-41,-37],[-26,-31],[-10,-26]]},
 {width:2.8,points:[[-49,-72],[-50,-86],[-44,-99],[-31,-107]]},
 {width:3,points:[[17,-65],[24,-77],[33,-82],[38,-91],[36,-102],[35,-115]]},
 {width:3.2,points:[[-5,-40],[15,-34],[35,-33],[52,-26],[73,-26],[85.98947,-35],[95,-41],[104,-45]]},
 {width:4.2,points:[[104,-45],[123,-51],[140,-58],[159,-58],[178,-53],[195,-49],[208,-48],[BRISALIA_LANDING.start,BRISALIA_LANDING.z]]},
 {width:2.6,points:[[95,-69],[112,-74],[131,-82],[150,-85],[165,-73],[178,-53]]}
];
// Interpolate the actual junctions; door paths and signposts can join at a bend.
function lanePoints(points:VillageRoad['points']){
 const samples:[number,number][]=[];
 for(let i=0;i<points.length-1;i++){
  const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)];
  const steps=Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1])/5);
  for(let j=0;j<steps;j++){
   const t=j/steps,t2=t*t,t3=t2*t;
   const coord=(k:0|1)=>(2*t3-3*t2+1)*b[k]+(t3-2*t2+t)*.4*(c[k]-a[k])
     +(-2*t3+3*t2)*c[k]+(t3-t2)*.4*(d[k]-b[k]);
   samples.push([coord(0),coord(1)]);
  }
 }
 return [...samples,points[points.length-1]];
}
const metricLanes=METRIC_ROADS.map(r=>({width:r.width,points:lanePoints(r.points)}));
const bankLane={width:2.8,points:lanePoints([[236,-48],[238.7,-47.3],[239.2,-43],[237,-34],[236,-28],[BRISALIA_FISHING_BANK.x,BRISALIA_FISHING_BANK.z]])};
const riverWalk={width:bankLane.width*BRISALIA_SCALE,points:bankLane.points.map(([x,z])=>[x*BRISALIA_SCALE,z*BRISALIA_SCALE] as const)};
export const BRISALIA_ROADS=metricLanes.map(r=>({width:r.width*BRISALIA_SCALE,
 points:r.points.map(([x,z])=>[x*BRISALIA_SCALE,z*BRISALIA_SCALE] as const)}));
// Village terraces are carved into the authoritative terrain, not drawn
// as another floor. Outside the settlement, blend back to the existing relief.
const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export const BRISALIA_PLATFORM={west:-137,east:176,north:-144,south:38,blend:36} as const;
export function brisaliaPlatformWeight(x:number,z:number):number{
 x/=BRISALIA_SCALE;z/=BRISALIA_SCALE;
 const p=BRISALIA_PLATFORM;
 const d=Math.hypot(Math.max(p.west-x,0,x-p.east),Math.max(p.north-z,0,z-p.south));
 return 1-smooth(0,p.blend,d);
}
// The market occupies a saddle between the monastery ridge and the watch hill.
// Coordinates and grades here are in prefab metres.
function hillside(x:number,z:number){
 const uphill=Math.max(0,Math.min(146,-z-8));
 // Three inhabited shelves rise from the arrival to the market and upper town.
 // The streets cut gentler traverses through the steeper banks between them.
 const ascent=.19*uphill*smooth(0,18,uphill)+4*smooth(22,44,uphill)+6*smooth(68,96,uphill);
 const ridge=6.5*smooth(10,128,-x)*smooth(12,100,-z);
 const knoll=4.2*Math.exp(-((x-68)**2/2200+(z+104)**2/1500));
 return (ascent+ridge+knoll*smooth(9,52,-z))*(1-smooth(52,185,x));
}
function terrace(x:number,z:number,halfX:number,halfZ:number,yaw=0,guard=2){
 const r=yaw*Math.PI/180;
 return {x,z,halfX,halfZ,guard,c:Math.cos(r),s:Math.sin(r),level:hillside(x,z)};
}
function nearestStreet(x:number,z:number):readonly [number,number]{
 let target:readonly [number,number]=[x,z],best=Infinity;
 for(const road of BRISALIA_ROADS)for(let i=1;i<road.points.length;i++){
  const [ax,az]=road.points[i-1],[bx,bz]=road.points[i],dx=bx-ax,dz=bz-az;
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
  const px=ax+t*dx,pz=az+t*dz,d=(x-px)**2+(z-pz)**2;
  if(d<best){best=d;target=[px,pz];}
 }
 return target;
}
const approaches=BRISALIA_BUILDINGS.map(b=>{
 const door=brisaliaApproach(b);
 const yaw=b.yaw*Math.PI/180,out=(b.id==='B01'?1:-1)*3*BRISALIA_SCALE;
 const forecourt:readonly [number,number]=[door[0]+Math.sin(yaw)*out,door[1]+Math.cos(yaw)*out];
 return {width:2.4*BRISALIA_SCALE,points:[door,forecourt,nearestStreet(...forecourt)]};
});
const grades=new BrisaliaRoadGrades(metricLanes,hillside);
const parcels=BRISALIA_BUILDINGS.map((b,i)=>{
 const p=terrace(b.x/BRISALIA_SCALE,b.z/BRISALIA_SCALE,b.width/(2*BRISALIA_SCALE),b.depth/(2*BRISALIA_SCALE),b.yaw);
 const [,forecourt,join]=approaches[i].points;
 const street=grades.height(join[0]/BRISALIA_SCALE,join[1]/BRISALIA_SCALE,p.level);
 const rise=.11*Math.max(0,Math.hypot(forecourt[0]-join[0],forecourt[1]-join[1])/BRISALIA_SCALE-1);
 p.level=street+Math.max(-rise,Math.min(rise,p.level-street));
 return p;
});
approaches.forEach((path,i)=>{
 const [door,forecourt,join]=path.points;
 grades.addDoorPath([door[0]/BRISALIA_SCALE,door[1]/BRISALIA_SCALE],
   [join[0]/BRISALIA_SCALE,join[1]/BRISALIA_SCALE],parcels[i].level,
   [forecourt[0]/BRISALIA_SCALE,forecourt[1]/BRISALIA_SCALE]);
});
const benchTerraces=BRISALIA_BENCHES.slice(4).map(b=>{
 const pad=terrace(b.x,b.z,1.8,.7,b.yaw,.65);
 const [x,z]=nearestStreet(b.x*BRISALIA_SCALE,b.z*BRISALIA_SCALE);
 pad.level=grades.height(x/BRISALIA_SCALE,z/BRISALIA_SCALE,pad.level);
 return pad;
});
const marketTerraces=[terrace(0,-65,13,10),terrace(-18,-59,3.2,2.3)];
for(const pad of marketTerraces)pad.level=grades.marketHeight;
const terraces=[...parcels,...marketTerraces,...benchTerraces];
export function brisaliaHillsideHeight(localX:number,localZ:number){
 const x=localX/BRISALIA_SCALE,z=localZ/BRISALIA_SCALE;
 if(z>=8||x>=183)return 0;
 const natural=hillside(x,z);
 let total=0,level=0,nearest=Infinity;
 for(const p of terraces){
  const dx=x-p.x,dz=z-p.z;
  if(Math.abs(dx)>32||Math.abs(dz)>32)continue;
  const outsideX=Math.max(0,Math.abs(dx*p.c-dz*p.s)-p.halfX);
  const outsideZ=Math.max(0,Math.abs(dx*p.s+dz*p.c)-p.halfZ);
  const distance=Math.hypot(outsideX,outsideZ)-p.guard+2;
  if(distance<=2)return p.level*BRISALIA_SCALE;
  if(distance>=14)continue;
  const weight=(1-smooth(2,14,distance))/(distance-2);
  total+=weight;level+=weight*p.level;nearest=Math.min(nearest,distance);
 }
 const terrain=total?natural+(level/total-natural)*(1-smooth(2,14,nearest)):natural;
 const graded=grades.height(x,z,terrain,nearest);
 return graded*(1-smooth(-4,8,z))*BRISALIA_SCALE;
}
/** Grade a narrow hollow through the existing eastern bank to the plank landing. */
export function brisaliaLandingGround(localX:number,localZ:number,height:number,townHeight:number,sea:number){
 const x=localX/BRISALIA_SCALE,z=localZ/BRISALIA_SCALE;
 if(x>232&&x<256&&z>-62&&z<-9){
  const edge=Math.min(distanceToRoad(x,z,bankLane)-bankLane.width/2,Math.hypot(x-BRISALIA_FISHING_BANK.x,z-BRISALIA_FISHING_BANK.z)-3.5);
  const cut=(1-smooth(1.2,11,edge))*smooth(232,235,x);
  const grade=sea+(1.4+.65*smooth(-47,-25,z))*BRISALIA_SCALE;
  return height+(grade-height)*cut;
 }
 if(x<158||x>BRISALIA_LANDING.start+2)return height;
 const centre=BRISALIA_LANDING.z-10*(1-smooth(159,201,x));
 const weight=smooth(158,178,x)*(1-smooth(217,220,x))*(1-smooth(4,33,Math.abs(z-centre)));
 const grade=townHeight+(sea+1.7*BRISALIA_SCALE-townHeight)*smooth(160,218,x);
 return height+Math.min(0,grade-height)*weight;
}
/** Castle-centred offsets, with its entrance facing +Z (yaw 180). */
export function castleCourtyardHeight(x:number,z:number):number{
 x/=BRISALIA_SCALE;z/=BRISALIA_SCALE;
 const dx=Math.abs(x),dz=z;
 // Rev5: eight 0.36 m treads rise to 1.35 m, ending at source Z=-30.28.
 // The open courtyard remains map soil and meets the top landing without a drop.
 const t=Math.max(0,Math.min(1,(33.16-dz)/2.88));
 // Keep the terrain below the stone treads, including their first nosings.
 const approach=1.35*t-.08*Math.sin(Math.PI*t);
 // Rev5 wing floors also top out at 1.35 m. Recess the terrain into their
 // 0.20 m slabs so it cannot intersect the stone. The 1.6 m guard exceeds a
 // diagonal of the canonical 3-world-unit terrain grid: triangles along the
 // floor perimeter must use recessed vertices too, not bridge from the yard.
 // Castle yaw is 180 degrees, so dz is the negated source-model Z coordinate.
 const wingDistance=Math.hypot(Math.max(15.20-dx,0,dx-26.80),Math.max(-5.80-dz,0,dz-15.80));
 const floorRecess=.10*(1-smooth(1.6,2.4,wingDistance));
 // The last gate tread shares the courtyard elevation too. Recess its ramp
 // gradually, preserving the first step's walkable rise, then blend back to
 // the open yard past the gatehouse passage (source Z=-23) and its guard.
 const gateRecess=(.10*t+.03*Math.sin(Math.PI*t))*(1-smooth(5.1,5.9,dx))*smooth(19.8,21.4,dz);
 return (approach-floorRecess-gateRecess)*BRISALIA_SCALE*(1-smooth(28,34,dx))*(1-smooth(27,33,-dz));
}
export function distanceToRoad(x:number,z:number,road:VillageRoad):number{
 let best=Infinity;
 for(let i=1;i<road.points.length;i++){
  const [ax,az]=road.points[i-1],[bx,bz]=road.points[i],dx=bx-ax,dz=bz-az;
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
  best=Math.min(best,Math.hypot(x-ax-t*dx,z-az-t*dz));
 }return best;
}
export function inBrisaliaFootprint(x:number,z:number,pad=0):boolean{
 x/=BRISALIA_SCALE;z/=BRISALIA_SCALE;pad/=BRISALIA_SCALE;
 return parcels.some(p=>{
  const dx=x-p.x,dz=z-p.z;
  return Math.abs(dx*p.c-dz*p.s)<p.halfX+pad&&Math.abs(dx*p.s+dz*p.c)<p.halfZ+pad;
 });
}
/** Distance outside the surveyed foundations, in world units. */
export function brisaliaFoundationClearance(x:number,z:number):number{
 if(x < -140*BRISALIA_SCALE||x>176*BRISALIA_SCALE||z < -145*BRISALIA_SCALE||z>20*BRISALIA_SCALE)return Infinity;
 x/=BRISALIA_SCALE;z/=BRISALIA_SCALE;
 let nearest=Infinity;
 for(const p of parcels){
  const dx=x-p.x,dz=z-p.z;
  nearest=Math.min(nearest,Math.hypot(Math.max(0,Math.abs(dx*p.c-dz*p.s)-p.halfX),
    Math.max(0,Math.abs(dx*p.s+dz*p.c)-p.halfZ)));
 }
 return nearest*BRISALIA_SCALE;
}
// Share the door approaches and shoulder with the planting mask, so grass never
// needs a separate approximation of the visible street network.
export const BRISALIA_PATHS:readonly VillageRoad[]=[...BRISALIA_ROADS,...approaches,riverWalk];
export const BRISALIA_WALKABLE_ROUTES:readonly VillageRoad[]=[...BRISALIA_PATHS,{width:3.35*BRISALIA_SCALE,
 points:[[BRISALIA_LANDING.start*BRISALIA_SCALE,BRISALIA_LANDING.z*BRISALIA_SCALE],riverWalk.points[0]]}];
// Only nearby segments affect the road mesh, tree crowns and grass margins.
const streetCells=new Map<string,VillageRoad[]>();
for(const road of BRISALIA_PATHS)for(let i=1;i<road.points.length;i++){
 const a=road.points[i-1],b=road.points[i],pad=road.width/2+32;
 const segment={width:road.width,points:[a,b]};
 for(let ix=Math.floor((Math.min(a[0],b[0])-pad)/32);ix<=Math.floor((Math.max(a[0],b[0])+pad)/32);ix++)
  for(let iz=Math.floor((Math.min(a[1],b[1])-pad)/32);iz<=Math.floor((Math.max(a[1],b[1])+pad)/32);iz++){
   const key=ix+':'+iz,cell=streetCells.get(key);
   if(cell)cell.push(segment);else streetCells.set(key,[segment]);
  }
}
/** Signed distance in the settlement's planting and paving margin. */
export function brisaliaRoadEdge(x:number,z:number):number{
 let d=Math.max(Math.abs(x)-12*BRISALIA_SCALE,Math.abs(z+65*BRISALIA_SCALE)-9*BRISALIA_SCALE);
 // The carpenter's apron and its passage open directly onto the market street.
 const workX=x-BRISALIA_CARPENTRY.x*BRISALIA_SCALE,workZ=z-BRISALIA_CARPENTRY.z*BRISALIA_SCALE;
 const apron=Math.max(Math.abs(workX)-2.5*BRISALIA_SCALE,Math.abs(workZ)-1.8*BRISALIA_SCALE);
 const passage=Math.max(Math.abs(workX)-1.15*BRISALIA_SCALE,Math.abs(workZ+3*BRISALIA_SCALE)-3*BRISALIA_SCALE);
 d=Math.min(d,apron,passage);
 for(const road of streetCells.get(Math.floor(x/32)+':'+Math.floor(z/32))??[])d=Math.min(d,distanceToRoad(x,z,road)-road.width/2);
 const variation=(a:number,b:number)=>Math.sin(a*.29+Math.sin(b*.17))*Math.cos(b*.31+a*.09);
 return d+variation(x,z)*.7+variation(x*2.7+31,z*2.7)*.25;
}

/** Plant and rock clearance includes the deck across the water and the fishing seat. */
export function brisaliaStreetClearance(x:number,z:number){
 const s=BRISALIA_SCALE;
 if(x < -140*s||x>250*s||z < -145*s||z>22*s)return Infinity;
 const deck=Math.max(BRISALIA_LANDING.start*s-x,x-BRISALIA_LANDING.end*s,Math.abs(z-BRISALIA_LANDING.z*s)-1.8*s);
 return Math.min(brisaliaRoadEdge(x,z),deck,
   Math.hypot(x-(BRISALIA_FISHING_BANK.x+1.6)*s,z-BRISALIA_FISHING_BANK.z*s)-2*s);
}
