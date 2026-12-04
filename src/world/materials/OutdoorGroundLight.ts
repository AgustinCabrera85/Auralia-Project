import { Color3, HemisphericLight, PointLight, Scene, ShaderMaterial, Vector4 } from '@babylonjs/core';
import type { ClimateFrame } from '../climate/ClimateModel';

// These are the existing three entrance lights and two road lights at most.
// Sample their spill on the ground vertices, shared by terrain and cobbles.
const MAX_LAMPS=5;
export const CARRIED_LIGHT_RANGE=13;
export const GROUND_LIGHT_UNIFORMS=['groundSky','groundMoon','groundLamps','groundLampCount','groundLampBounds','hemiSky','hemiGround','groundWetness'];
export const GROUND_LIGHT_VERTEX=`
uniform vec4 groundLamps[${MAX_LAMPS}];
uniform int groundLampCount;
uniform vec4 groundLampBounds;
varying float vLanternLight;
float lanternLightAt(vec3 position,vec3 normal){
  float light=0.0;
  if(groundLampCount==0||any(lessThan(position.xz,groundLampBounds.xy))||
     any(greaterThan(position.xz,groundLampBounds.zw)))return light;
  for(int i=0;i<${MAX_LAMPS};i++){
    if(i>=groundLampCount)break;
    vec3 delta=groundLamps[i].xyz-position;
    float d2=max(dot(delta,delta),1.0);
    float edge=max(0.0,1.0-d2/400.0);
    float power=groundLamps[i].w;
    float attenuation=power<0.0?-power*max(0.,1.-sqrt(d2)/${CARRIED_LIGHT_RANGE}.0):min(1.6,power/(3.0+d2))*edge*edge;
    light+=attenuation*max(dot(normal,delta)*inversesqrt(d2),0.0);
  }
  return light;
}`;
export const GROUND_LIGHT_FRAGMENT=`
#include<helperFunctions>
uniform vec4 groundSky;
uniform vec4 groundMoon;
uniform vec3 hemiSky,hemiGround;
uniform float groundWetness;
varying float vLanternLight;
vec3 meadowPigment(vec3 rgb,float patchTone){
  float value=dot(rgb,vec3(.28,.58,.14));
  vec3 grass=mix(rgb,vec3(value),.25);
  return grass*mix(vec3(.69,.84,.84),vec3(.95,.93,.72),smoothstep(.23,.78,patchTone));
}
vec3 nightGround(vec3 albedo,vec3 normal,float occlusion){
  vec3 daylightAmbient=mix(hemiGround,hemiSky,.5+.5*normal.y)*occlusion;
  if(groundSky.w==0.0)return albedo*daylightAmbient;
  vec3 pigment=mix(albedo,vec3(dot(albedo,vec3(.25,.62,.13))),groundSky.w);
  float moon=max(dot(normal,groundMoon.xyz),0.0)*groundMoon.w;
  // Overhanging foliage and contact reduce moonlight on the ground. A lamp
  // below the canopy still casts its warm pool into that same patch.
  return pigment*(daylightAmbient*groundSky.rgb+vec3(.48,.62,.87)*moon*occlusion)
       + albedo*vec3(1.0,.62,.28)*vLanternLight;
}
// Raw RGBA biome layers and the road's ordinary textures contain display RGB.
// Decode the assembled pigment before applying light. ORM and normals stay linear.
void prepareGround(inout vec3 pigment,inout float roughness,float exposure,float absorption){
  float water=groundWetness*clamp(exposure,0.,1.);
  pigment=toLinearSpace(max(pigment,vec3(0.)))*(1.-water*absorption);
  roughness=mix(roughness,max(.24,roughness*.58),water);
}
vec3 groundOutput(vec3 lit,vec3 horizon,float distanceToEye,float density){
  float opticalDepth=distanceToEye*density;
  float transmission=toLinearSpace(exp(-opticalDepth*opticalDepth));
  return toGammaSpace(max(vec3(0.),mix(toLinearSpace(horizon),lit,transmission)));
}`;

class GroundLights {
  readonly sky=new Vector4(1,1,1,0);
  readonly moon=new Vector4(0,1,0,0);
  lamps=new Set<PointLight>();
  carried:PointLight|null=null;
  readonly packed:number[]=Array(MAX_LAMPS*4).fill(0);
  readonly bounds=new Vector4();
  readonly hemiSky=new Color3(.49,.53,.56);
  readonly hemiGround=new Color3(.23,.26,.29);
  wetness=0;
  frame=-1;
  count=0;
}
const byScene=new WeakMap<Scene,GroundLights>();
function groundLights(scene:Scene):GroundLights{
  let state=byScene.get(scene);
  if(!state){state=new GroundLights();byScene.set(scene,state);}
  return state;
}

export function updateGroundSky(scene:Scene,frame:ClimateFrame,moonIntensity:number,dt=0,hemi?:HemisphericLight):void{
  const state=groundLights(scene),dark=frame.night,cloud=frame.weatherMix.cloud;
  const transmission=1-.16*cloud*dark;
  // The hemisphere already carries the night exposure and sky colour.
  state.sky.set((1-.20*dark)*transmission,(1-.12*dark)*transmission,(1-.04*dark)*transmission,dark*.52);
  const [x,y,z]=frame.sunDirection;
  state.moon.set(-x,-y,-z,moonIntensity);
  const target=frame.weatherMix.rain;
  const seconds=target>state.wetness?12:65;
  state.wetness+=(target-state.wetness)*(-Math.expm1(-dt/seconds));
  if(hemi){
    hemi.diffuse.scaleToRef(hemi.intensity*.62,state.hemiSky);
    hemi.groundColor.scaleToRef(hemi.intensity*.62,state.hemiGround);
  }
}

export function groundWetness(scene:Scene):number{return byScene.get(scene)?.wetness??0;}

export function registerGroundLantern(light:PointLight,carried=false):void{
  const state=groundLights(light.getScene());
  // Give the held light a sampler even when all village slots are occupied.
  if(carried){state.carried=light;state.lamps=new Set([light,...state.lamps]);}
  else state.lamps.add(light);
  light.onDisposeObservable.addOnce(()=>{state.lamps.delete(light);if(state.carried===light)state.carried=null;});
}

export function bindGroundLight(material:ShaderMaterial,scene:Scene):void{
  const state=groundLights(scene);
  if(state.sky.w===0){
    state.count=0;
  }else if(state.frame!==scene.getFrameId()){
    state.frame=scene.getFrameId();state.count=0;
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const lamp of state.lamps){
      if(lamp.intensity<=0||!lamp.isEnabled())continue;
      lamp.computeTransformedInformation();
      const p=lamp.getAbsolutePosition(),i=state.count*4;
      left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.z);bottom=Math.max(bottom,p.z);
      state.packed[i]=p.x;state.packed[i+1]=p.y;state.packed[i+2]=p.z;state.packed[i+3]=lamp===state.carried?-lamp.intensity:lamp.intensity;
      if(++state.count===MAX_LAMPS)break;
    }
    if(state.count)state.bounds.set(left-20,top-20,right+20,bottom+20);
  }
  material.setVector4('groundSky',state.sky);material.setVector4('groundMoon',state.moon);
  material.setColor3('hemiSky',state.hemiSky);material.setColor3('hemiGround',state.hemiGround);
  material.setFloat('groundWetness',state.wetness);
  material.setInt('groundLampCount',state.count);
  if(state.count){
    material.setVector4('groundLampBounds',state.bounds);
    material.setArray4('groundLamps',state.packed);
  }
}
