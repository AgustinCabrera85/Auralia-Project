import { PointLight, Scene, ShaderMaterial, Vector4 } from '@babylonjs/core';
import type { ClimateFrame } from '../climate/ClimateModel';

// These are the existing three entrance lights and two road lights at most.
// Sample their spill on the ground vertices, shared by terrain and cobbles.
const MAX_LAMPS=5;
export const GROUND_LIGHT_UNIFORMS=['groundSky','groundMoon','groundLamps','groundLampCount','groundLampBounds'];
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
    light+=min(1.6,groundLamps[i].w/(3.0+d2))*edge*edge*max(dot(normal,delta)*inversesqrt(d2),0.0);
  }
  return light;
}`;
export const GROUND_LIGHT_FRAGMENT=`
uniform vec4 groundSky;
uniform vec4 groundMoon;
varying float vLanternLight;
vec3 nightGround(vec3 albedo,vec3 normal,vec3 daylightAmbient){
  if(groundSky.w==0.0)return albedo*daylightAmbient;
  vec3 pigment=mix(albedo,vec3(dot(albedo,vec3(.25,.62,.13))),groundSky.w);
  float moon=max(dot(normal,groundMoon.xyz),0.0)*groundMoon.w;
  return pigment*(daylightAmbient*groundSky.rgb+vec3(.32,.57,.95)*moon)
       + albedo*vec3(1.0,.62,.28)*vLanternLight;
}`;

class GroundLights {
  readonly sky=new Vector4(1,1,1,0);
  readonly moon=new Vector4(0,1,0,0);
  readonly lamps=new Set<PointLight>();
  readonly packed:number[]=Array(MAX_LAMPS*4).fill(0);
  readonly bounds=new Vector4();
  frame=-1;
  count=0;
}
const byScene=new WeakMap<Scene,GroundLights>();
function groundLights(scene:Scene):GroundLights{
  let state=byScene.get(scene);
  if(!state){state=new GroundLights();byScene.set(scene,state);}
  return state;
}

export function updateGroundSky(scene:Scene,frame:ClimateFrame,moonIntensity:number):void{
  const state=groundLights(scene),dark=frame.night,cloud=frame.weatherMix.cloud;
  const transmission=1-.16*cloud*dark;
  state.sky.set((1-.77*dark)*transmission,(1-.64*dark)*transmission,(1-.40*dark)*transmission,dark*.62);
  const [x,y,z]=frame.sunDirection;
  state.moon.set(-x,-y,-z,moonIntensity);
}

export function registerGroundLantern(light:PointLight):void{
  const state=groundLights(light.getScene());
  state.lamps.add(light);
  light.onDisposeObservable.addOnce(()=>state.lamps.delete(light));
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
      state.packed[i]=p.x;state.packed[i+1]=p.y;state.packed[i+2]=p.z;state.packed[i+3]=lamp.intensity;
      if(++state.count===MAX_LAMPS)break;
    }
    if(state.count)state.bounds.set(left-20,top-20,right+20,bottom+20);
  }
  material.setVector4('groundSky',state.sky);material.setVector4('groundMoon',state.moon);
  material.setInt('groundLampCount',state.count);
  if(state.count){
    material.setVector4('groundLampBounds',state.bounds);
    material.setArray4('groundLamps',state.packed);
  }
}
