import { CRISOL_LAKE } from '../CrisolCaldera';
import { VOLCANIC_CAVE } from '../volcanicCaveData';

const smooth=(from:number,to:number,value:number)=>{
  const t=Math.max(0,Math.min(1,(value-from)/(to-from)));
  return t*t*(3-2*t);
};
const firstBed=46,secondBed=113,packetHeight=166;
function bedElevation(dx:number,dz:number,height:number):number{
  const dip=.032*dx-.025*dz+11*Math.sin(dx/83+dz/117)+6*Math.sin(dz/47-dx/92)+4*Math.sin(dx/32+dz/53)**2;
  return height-CRISOL_LAKE.level-dip;
}
/** Six contour intervals per flow. Integer crossings can be shared by the
 * two triangles on either side of an edge, including a tile boundary. */
export function mountainContour(x:number,z:number,rawHeight:number):number{
  const elevation=bedElevation(x-CRISOL_LAKE.x,z-CRISOL_LAKE.z,rawHeight);
  const cycle=Math.floor(elevation/packetHeight),packet=elevation-cycle*packetHeight;
  const layer=packet<firstBed?packet/firstBed:packet<secondBed?
    1+(packet-firstBed)/(secondBed-firstBed):2+(packet-secondBed)/(packetHeight-secondBed);
  return (cycle*3+layer)*6;
}

/** Remap the authored mountain profile into slightly dipping beds. The faces
 * occupy a small part of each bed, leaving a broad tread between successive drops. */
export function mountainTerraceHeight(x:number,z:number,height:number,slope:number,unreserved:number):number{
  if(height<=430||slope<=.10||unreserved<=0)return height;
  const dx=x-CRISOL_LAKE.x,dz=z-CRISOL_LAKE.z,r2=dx*dx+dz*dz;
  const crisol=1-smooth(680**2,1540**2,r2);
  let strength=(.50+.47*crisol)*smooth(430,800,height)*smooth(.10,.43,slope)*unreserved;
  if(crisol>0){
    // Keep the surveyed shoreline and the dry recovery landing tied to the lake mesh.
    strength*=1-(1-smooth(225**2,310**2,r2))*(1-smooth(7,40,height-CRISOL_LAKE.level));
    const refuge=CRISOL_LAKE.refuge;
    strength*=smooth(10**2,32**2,(x-refuge.x)**2+(z-refuge.z)**2);
    // Keep the mouth, its stone shell and the trail out onto the flank on one grade.
    const entrance=VOLCANIC_CAVE.entrance;
    const approach=((x-entrance.x)/39)**2+((z-entrance.z-24)/65)**2;
    strength*=smooth(1,3.4,approach);
  }
  if(strength===0)return height;

  const foldB=dz/47-dx/92;
  const elevation=bedElevation(dx,dz,height);
  // Three flows of different thickness keep successive ledges from lining up
  // like regular stairs. The capped ramp is continuous across each bed boundary.
  const packet=elevation-packetHeight*Math.floor(elevation/packetHeight);
  const bottom=packet<firstBed?0:packet<secondBed?firstBed:secondBed;
  const thickness=(packet<firstBed?firstBed:packet<secondBed?secondBed:packetHeight)-bottom;
  // Talus chutes interrupt the ledge in patches. Neighbouring flows break
  // down in different places, leaving buttresses beside more gradual slopes.
  const head=elevation-packet+bottom;
  const chute=Math.sin(dx/61-dz/92+head/83+.62*Math.sin(foldB))*Math.cos(dz/96+dx/143);
  strength*=1-.66*smooth(.30,.86,chute);
  const phase=(packet-bottom)/thickness;
  // Resolve both shoulders across several walking-grid samples, even where
  // the original mountainside is steep and cuts diagonally across the grid.
  const halfWidth=Math.min(.40,Math.max(.16,8*slope/thickness));
  const riser=smooth(.5-halfWidth,.5+halfWidth,phase);
  return height+strength*thickness*(riser-phase);
}

/** Exposed upper caldera. Lower mountain benches retain more soil and turf. */
export function crisolRockExposure(x:number,z:number,height:number):number{
  if(height<900)return 0;
  const r2=(x-CRISOL_LAKE.x)**2+(z-CRISOL_LAKE.z)**2;
  return .91*(1-smooth(255**2,620**2,r2))*smooth(900,1310,height);
}

// Resolve the top and the rock face at the fragment's own elevation. Blending
// grass and cliff lighting between grid vertices projects points of turf down
// an otherwise continuous face, especially when seen from the next terrace.
export const CRISOL_LEDGE_GLSL=`
void shadeCrisolLedge(vec3 p,float exposure,inout vec3 n,inout vec4 soil){
  vec2 d=p.xz-vec2(${CRISOL_LAKE.x}.0,${CRISOL_LAKE.z}.0);
  float r2=dot(d,d);
  float amount=exposure*(1.-smoothstep(840.*840.,1080.*1080.,r2))*smoothstep(430.,790.,p.y);
  if(amount<.001||n.y<0.)return;
  vec2 gate=(p.xz-vec2(${VOLCANIC_CAVE.entrance.x}.0,${VOLCANIC_CAVE.entrance.z+24}.0))/vec2(39.,65.);
  amount*=smoothstep(1.,3.4,dot(gate,gate));
  amount*=1.-(1.-smoothstep(225.*225.,310.*310.,r2))*(1.-smoothstep(7.,40.,p.y-${CRISOL_LAKE.level}.0));
  float a=d.x/83.+d.y/117.,b=d.y/47.-d.x/92.,f=d.x/32.+d.y/53.;
  float dip=dot(d,vec2(.032,-.025))+11.*sin(a)+6.*sin(b)+4.*sin(f)*sin(f);
  float h=p.y-${CRISOL_LAKE.level}.0-dip,packet=mod(h,${packetHeight}.0);
  float low=packet<${firstBed}.0?0.:packet<${secondBed}.0?${firstBed}.0:${secondBed}.0;
  float high=packet<${firstBed}.0?${firstBed}.0:packet<${secondBed}.0?${secondBed}.0:${packetHeight}.0;
  float debris=smoothstep(.30,.86,sin(d.x/61.-d.y/92.+(h-packet+low)/83.+.62*sin(b))*cos(d.y/96.+d.x/143.));
  float lip=mix(1.,.23*(high-low),debris);
  float face=smoothstep(.35*lip,lip+4.5,min(packet-low,high-packet));
  vec2 tilt=vec2(.032+11./83.*cos(a)-6./92.*cos(b),-.025+11./117.*cos(a)+6./47.*cos(b))
    +4.*sin(2.*f)*vec2(1./32.,1./53.);
  float wallY=mix(.28,.56,debris);
  vec2 aspect=n.xz/max(length(n.xz),.0001);
  vec3 wall=vec3(aspect.x*sqrt(1.-wallY*wallY),wallY,aspect.y*sqrt(1.-wallY*wallY));
  float blend=amount*(1.-.50*debris);
  n=normalize(mix(n,normalize(mix(normalize(vec3(-tilt.x,1.,-tilt.y)),wall,face)),blend));
  float bare=.91*(1.-smoothstep(255.*255.,620.*620.,r2))*smoothstep(900.,1310.,p.y);
  float rock=mix(bare,1.,face);
  soil=mix(soil,vec4(.85*(1.-rock),.15*(1.-rock),rock,0.),blend);
}`;
