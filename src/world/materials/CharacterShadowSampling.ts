import { DirectionalLight, Scene, ShaderMaterial, Vector4 } from '@babylonjs/core';
import { CharacterShadows } from '../../game/CharacterShadows';

// ShaderMaterial does not implement receiveShadows automatically. Sample the
// same map as the PBR characters/props, including RGBA-packed WebGL1 fallback.
export const CHARACTER_SHADOW_UNIFORMS=['characterShadowMatrix','characterShadowParams','shadowDepthSpan','shadowFrustumWidth','shadowFeet'];
const emptyFeet:number[]=Array(24).fill(0);
const noSunShadow=new Vector4(0,0,0,1);
export const CHARACTER_SHADOW_GLSL=`
uniform highp sampler2D characterShadowMap;
uniform mat4 characterShadowMatrix;
uniform vec4 characterShadowParams;
uniform float shadowDepthSpan,shadowFrustumWidth;
uniform vec4 shadowFeet[6];
float soleOcclusion(vec4 foot,vec3 position,vec3 n){
  vec3 d=foot.xyz-position;
  float height=dot(d,n);
  float r=max(.01,foot.w);
  float planar=length(d-height*n);
  return (1.-smoothstep(.10*r,r,planar))*(1.-smoothstep(.18*r,1.12*r,abs(height)));
}
float characterAmbientVisibility(vec3 position,vec3 surfaceNormal){
  vec3 toShoe=position-shadowFeet[0].xyz,toPaw=position-shadowFeet[2].xyz;
  if(dot(toShoe,toShoe)>16. && dot(toPaw,toPaw)>9.)return 1.;
  vec3 n=surfaceNormal.y<0.?-surfaceNormal:surfaceNormal;
  float occlusion=0.;
  for(int i=0;i<6;i++){
    vec4 foot=shadowFeet[i];
    vec3 d=foot.xyz-position;
    if(foot.w>0. && dot(d,d)<2.*foot.w*foot.w)
      occlusion=max(occlusion,soleOcclusion(foot,position,n));
  }
  return 1.-.54*occlusion*smoothstep(.18,.55,n.y);
}
float characterShadowDepth(vec2 uv){
  vec4 sampleDepth=texture2D(characterShadowMap,uv);
  return characterShadowParams.z>.5?dot(sampleDepth,vec4(1.0/16581375.0,1.0/65025.0,1.0/255.0,1.0)):sampleDepth.r;
}
float castOcclusion(float depth,vec2 uv){
  float gap=(depth-characterShadowDepth(uv))*shadowDepthSpan;
  // Beyond the local caster, diffuse skylight fills the projected silhouette.
  return step(0.,gap)*(1.-smoothstep(14.,38.,gap));
}
float characterSunVisibility(vec3 position){
  if(characterShadowParams.x<.5)return 1.0;
  vec4 clip=characterShadowMatrix*vec4(position,1.0);
  vec3 p=clip.xyz/clip.w*.5+.5;
  if(any(lessThan(p,vec3(0.0)))||any(greaterThan(p,vec3(1.0))))return 1.0;
  float depth=p.z-.00015;
  float texel=characterShadowParams.y;
  float blocker=min(characterShadowDepth(p.xy),min(characterShadowDepth(p.xy+vec2(2.,-1.)*texel),
                                                   characterShadowDepth(p.xy-vec2(2.,-1.)*texel)));
  float separation=max(0.,depth-blocker)*shadowDepthSpan;
  float radius=texel+min(.36,.032*separation)/shadowFrustumWidth;
  float blocked=castOcclusion(depth,p.xy+vec2(-.94,-.40)*radius)
               +castOcclusion(depth,p.xy+vec2(.95,-.77)*radius)
               +castOcclusion(depth,p.xy+vec2(-.09,.93)*radius)
               +castOcclusion(depth,p.xy+vec2(.34,.29)*radius);
  vec2 border=min(p.xy,1.-p.xy);
  float edge=smoothstep(.007,.085,min(border.x,border.y));
  return 1.-(1.-characterShadowParams.w)*blocked*.25*edge;
}`;

export function bindCharacterShadow(material:ShaderMaterial,scene:Scene):void{
  const characters=CharacterShadows.forScene(scene);
  material.setArray4('shadowFeet',characters?.footContacts()??emptyFeet);
  const sun=characters ? characters.generator.getLight() as DirectionalLight :
    scene.lights.find((light):light is DirectionalLight=>light instanceof DirectionalLight);
  const generator=sun?.getShadowGenerator(),map=generator?.getShadowMap();
  if(!sun||!generator||!map){material.setVector4('characterShadowParams',noSunShadow);return;}
  material.setTexture('characterShadowMap',map);
  if(!scene.shadowsEnabled||!sun.shadowEnabled||!sun.isEnabled()){
    material.setVector4('characterShadowParams',noSunShadow);return;
  }
  material.setMatrix('characterShadowMatrix',generator.getTransformMatrix());
  const camera=scene.activeCamera;
  material.setFloat('shadowDepthSpan',Math.max(1,(sun.shadowMaxZ??camera?.maxZ??160)-(sun.shadowMinZ??camera?.minZ??1)));
  material.setFloat('shadowFrustumWidth',Math.max(1,sun.shadowFrustumSize||40));
  material.setVector4('characterShadowParams',new Vector4(1,1/map.getSize().width,
    map.textureType===0?1:0,.18));
}
