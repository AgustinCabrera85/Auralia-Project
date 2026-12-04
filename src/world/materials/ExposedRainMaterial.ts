import {MaterialPluginBase,PBRMaterial,type AbstractEngine,type Scene,type SubMesh,type UniformBuffer} from '@babylonjs/core';
import {groundWetness} from './OutdoorGroundLight';

/** Applied only to known exterior surfaces. Downward-facing eaves remain dry. */
export class ExposedRainMaterial extends MaterialPluginBase{
  constructor(material:PBRMaterial){
    super(material,'ExposedRain',195,{AURALIA_EXPOSED_RAIN:true},true,false);
    this.registerForExtraEvents=true;this._enable(true);
  }
  override getUniforms(){return {externalUniforms:['surfaceWetness']};}
  override getCustomCode(type:string):Record<string,string>|null{
    if(type==='vertex')return {
      CUSTOM_VERTEX_DEFINITIONS:'varying float rainExposure;',
      CUSTOM_VERTEX_UPDATE_WORLDPOS:`
        #ifdef NORMAL
        rainExposure=smoothstep(.12,.76,vNormalW.y);
        #else
        rainExposure=0.;
        #endif`
    };
    if(type==='fragment')return {
      CUSTOM_FRAGMENT_DEFINITIONS:'uniform float surfaceWetness; varying float rainExposure;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:'surfaceAlbedo*=1.-.22*surfaceWetness*rainExposure;',
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS:'metallicRoughness.g*=1.-.34*surfaceWetness*rainExposure;'
    };
    return null;
  }
  override hardBindForSubMesh(_ubo:UniformBuffer,scene:Scene,_engine:AbstractEngine,sub:SubMesh):void{
    sub.effect?.setFloat('surfaceWetness',groundWetness(scene));
  }
}
