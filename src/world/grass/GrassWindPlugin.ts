import { Material, MaterialPluginBase, type ShaderLanguage, type SubMesh,
  type UniformBuffer, type Scene, type AbstractEngine } from '@babylonjs/core';
import type { AuraliaWindState } from '../AuraliaWindSystem';

/** Bends only GLB vertices above their roots; thin-instance matrices stay fixed. */
export class GrassWindPlugin extends MaterialPluginBase {
  constructor(material:Material,private readonly wind:AuraliaWindState){
    super(material,'AuraliaGrassWind',200,{AURALIA_GRASS_WIND:true},true,false);
    this.registerForExtraEvents=true;
    this._enable(true);
  }

  override getUniforms(){return {externalUniforms:['grassWindTime','grassWindStrength','grassWindDir']};}

  override getCustomCode(shaderType:string,_shaderLanguage?:ShaderLanguage):Record<string,string>|null{
    if(shaderType==='fragment')return {
      CUSTOM_FRAGMENT_DEFINITIONS:'varying vec2 grassTone;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
        float grassRootShade=1.0-smoothstep(0.02,0.55,grassTone.x);
        surfaceAlbedo*=mix(vec3(.80,.97,.93),vec3(1.18,1.03,.76),grassTone.y)
          *mix(vec3(1.07,1.02,.91),vec3(.52,.63,.42),grassRootShade);
      `
    };
    if(shaderType!=='vertex')return null;
    return {
      CUSTOM_VERTEX_DEFINITIONS:'uniform float grassWindTime,grassWindStrength; uniform vec2 grassWindDir; varying vec2 grassTone;',
      CUSTOM_VERTEX_UPDATE_WORLDPOS:`
        float grassBend = clamp(position.y, 0.0, 1.0);
        grassTone=vec2(position.y,fract(sin(dot(finalWorld[3].xz,vec2(.183,.371)))*4375.19));
        grassBend *= grassBend;
        float grassPhase = finalWorld[3].x * 0.17 + finalWorld[3].z * 0.13;
        float grassWave = sin(grassWindTime * 1.45 + grassPhase) * 0.7
          + sin(grassWindTime * 2.23 + grassPhase * 1.63) * 0.3;
        worldPos.xz += grassWindDir * finalWorld[1].y * grassBend * (.045+.15*grassWave*grassWindStrength);
        vPositionW = worldPos.xyz;
      `
    };
  }

  override hardBindForSubMesh(_uniformBuffer:UniformBuffer,_scene:Scene,
    _engine:AbstractEngine,subMesh:SubMesh):void{
    subMesh.effect?.setFloat('grassWindTime',this.wind.time);
    subMesh.effect?.setFloat('grassWindStrength',this.wind.effectiveStrength/.65);
    subMesh.effect?.setFloat2('grassWindDir',...this.wind.direction);
  }
}
