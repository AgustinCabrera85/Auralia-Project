/** Surveyed bends on the south flank, in world metres [east, north, elevation].
 * The middle landing passes in front of the cave. The final traverse ends on
 * the dry rim, overlooking the lake. */
const bends:readonly (readonly [number,number,number])[]=[
  [-670,-3635,300],[-600,-3635,334],[-510,-3645,378],[-432,-3691,401],
  [-277,-3723,479],[-200,-3759,519],[-139,-3770,549],[-115,-3775,561],
  [-108,-3787,566],[-124,-3802,575],[-196,-3795,590],[-344,-3795,630],
  [-418,-3838,660],[-492,-3898,686],[-566,-3974,692],[-630,-4005,727],
  [-651,-4013,735],[-653,-4031,735],[-631,-4036,732],[-568,-4020,763],
  [-496,-4033,781],[-424,-4022,817],[-352,-4048,823],[-280,-4047,852],
  [-219,-4023,884],[-199,-4024,893],[-194,-4040,899],[-214,-4054,909],
  [-279,-4071,902],[-350,-4109,919],[-422,-4115,954],[-564,-4184,973],
  [-625,-4193,1003],[-644,-4201,1013],[-644,-4218,1018],[-619,-4224,1030],
  [-562,-4220,1036],[-488,-4256,1068],[-415,-4214,1107],[-376,-4254,1123],
  [-354,-4273,1120],[-332,-4273,1120],[-272,-4247,1142],[-203,-4227,1165],
  [-133,-4243,1173],[7,-4263,1221],[76,-4243,1256],[133,-4299,1279],
  [151,-4314,1285],[149,-4331,1291],[129,-4334,1300],[80,-4290,1321],
  [16,-4309,1312],[-50,-4321,1342],[-98,-4334,1367],[-118,-4345,1377],
  [-117,-4362,1383],[-94,-4368,1394],[-54,-4360,1412],[5,-4382,1404],
  [40,-4395,1400]
];
type Point={x:number;z:number;y:number};
const mix=(a:Point,b:Point,t:number):Point=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,y:a.y+(b.y-a.y)*t});
function roundBends(points:Point[]):Point[]{
  const rounded=[points[0]];
  for(let i=1;i<points.length;i++){
    rounded.push(mix(points[i-1],points[i],.25),mix(points[i-1],points[i],.75));
  }
  rounded.push(points[points.length-1]);
  return rounded;
}
export const crisolFootpath=roundBends(roundBends(bends.map(([x,z,y])=>({x,z,y}))));

type Segment={a:Point;dx:number;dz:number;dy:number;length2:number};
const tread=6,shoulder=19,cellSize=64;
const cells=new Map<number,Segment[]>();
// Only called inside the bounds of the surveyed path. The stride exceeds its width in cells.
const cellKey=(ix:number,iz:number)=>iz*64+ix;
let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
for(let i=1;i<crisolFootpath.length;i++){
  const a=crisolFootpath[i-1],b=crisolFootpath[i];
  const dx=b.x-a.x,dz=b.z-a.z;
  const segment={a,dx,dz,dy:b.y-a.y,length2:dx*dx+dz*dz};
  const left=Math.min(a.x,b.x)-shoulder,right=Math.max(a.x,b.x)+shoulder;
  const low=Math.min(a.z,b.z)-shoulder,high=Math.max(a.z,b.z)+shoulder;
  minX=Math.min(minX,left);maxX=Math.max(maxX,right);minZ=Math.min(minZ,low);maxZ=Math.max(maxZ,high);
  for(let iz=Math.floor(low/cellSize);iz<=Math.floor(high/cellSize);iz++)
    for(let ix=Math.floor(left/cellSize);ix<=Math.floor(right/cellSize);ix++){
      const key=cellKey(ix,iz),list=cells.get(key);
      if(list)list.push(segment);else cells.set(key,[segment]);
    }
}
export function crisolTrailAt(x:number,z:number){
  if(x<minX||x>maxX||z<minZ||z>maxZ)return null;
  const segments=cells.get(cellKey(Math.floor(x/cellSize),Math.floor(z/cellSize)));
  if(!segments)return null;
  const reach2=shoulder*shoulder;
  let best=reach2,total=0,elevation=0;
  for(const {a,dx,dz,dy,length2} of segments){
    const u=x-a.x,v=z-a.z;
    const t=Math.max(0,Math.min(1,(u*dx+v*dz)/length2));
    const d2=(u-t*dx)**2+(v-t*dz)**2;
    if(d2>=reach2)continue;
    best=Math.min(best,d2);
    // The shoulders of two switchbacks can overlap. A continuous kernel
    // joins their elevations across that saddle, even on the distance bisector.
    const edge=1-d2/reach2;
    const influence=(edge/(.5+d2))**2;
    total+=influence;
    elevation+=(a.y+t*dy)*influence;
  }
  if(!total)return null;
  const distance=Math.sqrt(best);
  const t=Math.max(0,(distance-tread)/(shoulder-tread));
  return {height:elevation/total,weight:1-t*t*(3-2*t),distance};
}
