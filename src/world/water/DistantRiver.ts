import type { ShaderMaterial } from '@babylonjs/core';
import { activeGeography } from '../geography/ActiveGeography';

// The terrain already follows the riverbed at every LOD. Its signed water
// depth is enough to draw the distant surface in the existing terrain pass.
export const RIVER_DETAIL_RADIUS = 320;
export function bindRiverBasins(material:ShaderMaterial):void{
  material.setArray4('riverBasins',activeGeography()?.riverLodBasins??[0,0,0,0,0,0,0,0]);
}
export const RIVER_DISTANCE_GLSL = `
uniform vec4 riverBasins[2];
float distantRiverBlend(vec2 position,vec2 cameraXZ) {
  float distanceXZ=distance(position,cameraXZ);
  float outside=1.;
  for(int i=0;i<2;i++){
    vec4 basin=riverBasins[i];
    if(basin.z>0.)outside=min(outside,smoothstep(1.18,1.65,length((position-basin.xy)*basin.zw)));
  }
  // Keep the same transparent sheet across a river mouth and its lake until
  // both are beyond the detailed water horizon.
  return smoothstep(85.,235.,distanceXZ)*max(outside,smoothstep(1000.,1210.,distanceXZ));
}`;

export const RIVER_TERRAIN_VERTEX = `
#ifdef DISTANT_RIVERS
attribute float riverDepth;
uniform vec3 cameraPosition;
varying float vRiverDepth;
#endif
vec3 riverTerrainPosition(vec3 p, mat4 terrainWorld) {
#ifdef DISTANT_RIVERS
  vRiverDepth = riverDepth;
  float blend = distantRiverBlend((terrainWorld * vec4(p,1.0)).xz, cameraPosition.xz);
  // Stay just below the detailed water while the two appearances crossfade.
  p.y += max(0.0, riverDepth - 0.12) * blend;
#endif
  return p;
}`;

export const RIVER_TERRAIN_FRAGMENT = `
#ifdef DISTANT_RIVERS
varying float vRiverDepth;
#endif
vec3 distantRiverColor(vec3 land, vec3 position, vec3 normal, vec3 eye, vec3 sky,float seconds) {
#ifdef DISTANT_RIVERS
  if (vRiverDepth > 0.0) {
    float coverage = smoothstep(0.0, 0.65, vRiverDepth) * distantRiverBlend(position.xz, eye.xz);
    vec3 view = normalize(eye-position);
    float grazing = 1.0-abs(dot(view,normal));
    float chute = 1.0-smoothstep(0.67, 0.995, normal.y);
    vec3 reflection = mix(vec3(0.38,0.74,0.91), sky, 0.7);
    vec3 water = mix(vec3(0.08,0.27,0.30), reflection, 0.16+0.57*grazing*grazing);
    // Anchor patterns to the surface. Projecting absolute world coordinates
    // onto an interpolated bank normal used to produce thousands of stripes.
    float eddy=sin(position.x*.15+sin(position.z*.12))+sin(position.z*.19-position.x*.07);
    float phase=position.y*.44+eddy*1.65+seconds*(1.4+2.4*chute);
    float foamPatch=sin(position.x*.22+position.z*.13+eddy);
    float streak=sin(phase)*foamPatch*(1.-smoothstep(.45,2.8,fwidth(phase)));
    vec3 whitewater = mix(vec3(0.66,0.82,0.80),sky,0.38);
    water = mix(water,whitewater,chute*(.22+.43*smoothstep(-.1,.84,streak)));
      return mix(land,toLinearSpace(water),coverage);
  }
#endif
  return land;
}`;
