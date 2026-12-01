"use strict";
import { createLavaTextures } from '../LavaTextures.ts';
import { BASALT_FIELD_GLSL, LAVA_FALL_GLSL, LAVA_SURFACE_GLSL } from '../LavaSurface.ts';

// PBR mapping and thermal control for the pools and falling sheets in the realm.
const LavaRocosa = (() => {
  const defaults = Object.freeze({speed: .32, erosion: .88, width: 12, length: 44,
    scale: 1, heat: 1.3, edges: true, normalY: -1, rockDarkness: .8, crustSpeed: .52,
    falling: false, worldScale: 1, worldOriginY: 0});

  function apply(B, scene, material, settings = {}) {
    const options = {...defaults, ...settings};
    const owned = settings.flowTexture ? null : createLavaTextures(scene);
    const maps = [owned?.crust ?? settings.rockTexture ?? material.albedoTexture, material.emissiveTexture,
      owned?.flow ?? settings.flowTexture];
    if (maps.some(map => !map)) throw Error("La lava necesita basalto, control térmico y colada.");
    const decode = maps[1].gammaSpace;
    const clock = {time: 0, paused: false};
    const control = {
      options,
      setTime(seconds) { clock.time = Number(seconds); },
      pause(value = true) { clock.paused = Boolean(value); },
      status() { const {rockTexture,flowTexture,...values}=options;return {version: 5, time: clock.time, paused: clock.paused, ...values}; }
    };
    const observer = scene.onBeforeRenderObservable.add(() => {
      if (!clock.paused) clock.time += Math.min(scene.getEngine().getDeltaTime(), 100) / 1000;
    });
    const vertex = {
      CUSTOM_VERTEX_DEFINITIONS: `varying vec2 vLavaUV; varying float vLavaHeight;
        uniform sampler2D lavaRock;
        ${BASALT_FIELD_GLSL}
        ${LAVA_FALL_GLSL}`,
      CUSTOM_VERTEX_UPDATE_POSITION: `
        vLavaHeight=-positionUpdated.y;
        if(lavaMapping.x>.5){
          vec2 p=vec2(uv.x*lavaDimensions.x,vLavaHeight);
          float raftTravel=lavaTime*lavaSettings.x*lavaRafts.y;
          vec2 raft=(p-vec2(0.,raftTravel))*lavaSettings.z*vec2(.65,.27);
          BasaltField plate=basaltField(lavaRock,raft,lavaTime,lavaFallHeat(uv.x,p.y,lavaTime));
          float bevel=basaltHeight(plate);
          float wave=.028*sin(p.y*2.1-lavaTime*lavaSettings.x*2.1+p.x*1.8);
          positionUpdated+=normalUpdated*(bevel+wave);
        }
      `,
      CUSTOM_VERTEX_MAIN_END: "vLavaUV = uv;"
    };
    const fragment = {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        varying vec2 vLavaUV;
        varying float vLavaHeight;
        uniform sampler2D lavaRock;
        uniform sampler2D lavaField;
        uniform sampler2D lavaMelt;
        ${LAVA_SURFACE_GLSL}
        ${LAVA_FALL_GLSL}
        float lavaHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float lavaNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(lavaHash(i),lavaHash(i+vec2(1.0,0.0)),f.x),
            mix(lavaHash(i+vec2(0.0,1.0)),lavaHash(i+vec2(1.0)),f.x),f.y);
        }
        float lavaFbm(vec2 p) {
          return .57*lavaNoise(p) + .28*lavaNoise(p*2.03+vec2(9.7,3.1))
            + .15*lavaNoise(p*4.07+vec2(-4.3,8.4));
        }
        vec3 lavaControl(vec2 uv) {
          vec3 data = texture2D(lavaField, uv).rgb;
          return ${decode ? "toLinearSpace(data)" : "data"};
        }
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        // Some exported falls have an entire vertical strip clamped to V=.001.
        // A metric height coordinate keeps the same texel density along every fall.
        vec2 lavaLocal=vec2(vLavaUV.x,1.0-vLavaUV.y);
        if(lavaMapping.x>.5) lavaLocal.y=vLavaHeight/lavaDimensions.y;
        vec2 lavaPosition=lavaLocal*lavaDimensions.xy;
        float lavaShoreCenter=.5+.047*sin(lavaPosition.y*.73)
          +.043*(lavaFbm(vec2(lavaPosition.y*.39,2.7))-.5);
        float lavaShoreWidth=.355+.10*lavaFbm(vec2(lavaPosition.y*.24,9.2))
          +.024*sin(lavaPosition.y*1.43);
        float lavaSide=1.0-smoothstep(lavaShoreWidth-.035,lavaShoreWidth,
          abs(lavaLocal.x-lavaShoreCenter));
        if(lavaMapping.x<.5 && lavaSettings.w>.5 && lavaSide<.32) discard;

        float lane=clamp(1.-2.*abs(lavaLocal.x-.5),0.,1.);
        float raftTravel=lavaTime*lavaSettings.x*lavaRafts.y;
        vec2 raftPosition=(lavaPosition-vec2(0.,raftTravel))*lavaSettings.z;
        vec2 fieldUV=vec2(.5+(lavaLocal.x-.5)*lavaDimensions.x/12.,
          1.-lavaLocal.y+raftTravel/lavaDimensions.y)*lavaSettings.z;
        vec3 control=lavaControl(fieldUV);
        float pulse=.5+.5*sin(lavaTime*.15+6.283*control.g);
        float heat=clamp(.12+(1.-control.r)*(.31+.32*pulse)*lavaSettings.y
          +lavaMapping.x*lane*lane*.56,0.,1.);
        if(lavaMapping.x>.5)heat=lavaFallHeat(lavaLocal.x,lavaPosition.y,lavaTime);
        vec2 blockPosition=raftPosition*(lavaMapping.x>.5?vec2(.65,.27):vec2(.43));
        BasaltBlock block=basaltBlocks(lavaRock,blockPosition,lavaTime,heat);
        float lavaSolid=block.cover;
        vec3 lavaStone=toLinearSpace(block.stone)*lavaRafts.x;
        vec2 currentUV=lavaPosition*vec2(.17,.135);
        float travel=lavaTime*lavaSettings.x*.135;
        vec3 stream=moltenCurrent(lavaMelt,currentUV,travel);
        if(lavaMapping.x>.5)stream=fallingCurrent(lavaMelt,lavaPosition,lavaTime*lavaSettings.x*1.8);
        vec3 lavaRadiance=toLinearSpace(stream)*lavaDimensions.z;
        vec3 lavaEmission=lavaRadiance*((1.-lavaSolid)+vec3(.19,.075,.03)*block.lip);
        float bankDistance=lavaMapping.x>.5?min(lavaLocal.x,1.-lavaLocal.x):lavaShoreWidth-abs(lavaLocal.x-lavaShoreCenter);
        if(lavaSettings.w>.5)lavaEmission*=mix(.09,1.,smoothstep(.012,.10,bankDistance));
        surfaceAlbedo=mix(vec3(.075,.008,.001),lavaStone,lavaSolid);

        // Derive bevels from the same coverage that opens a hole in the rock.
        // The moving liquid has its own much shallower surface relief.
        float rockHeight=block.height*lavaSolid;
        float height=(rockHeight+.015*stream.g*(1.-lavaSolid))*lavaMapping.y;
        vec3 dx=dFdx(vPositionW), dy=dFdy(vPositionW);
        vec3 tx=cross(dy,geometricNormalW), ty=cross(geometricNormalW,dx);
        float determinant=dot(dx,tx);
        vec3 gradient=tx*dFdx(height)+ty*dFdy(height);
        normalW=normalize(max(abs(determinant),.000001)*geometricNormalW-sign(determinant)*gradient);
      `,
      "!float roughness=reflectivityOut\\.roughness;": `
        float roughness=mix(.37+.14*stream.r,.86+.09*block.stone.b,lavaSolid);
        microSurface=1.0-roughness;
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        finalEmissive=lavaEmission;
        finalDiffuse+=lavaStone*lavaSolid*.29;
      `
    };
    class LavaPlugin extends B.MaterialPluginBase {
      constructor() {
        super(material,"Lava rocosa animada",140,{ANIMATED_ROCK_LAVA:true},true,false);
        this.registerForExtraEvents=true;this._enable(true);
      }
      getClassName() { return "AnimatedRockLava"; }
      getSamplers(list) { list.push("lavaRock","lavaField","lavaMelt"); }
      getActiveTextures(list) { list.push(...maps); }
      hasTexture(texture) { return maps.includes(texture); }
      isReadyForSubMesh() { return maps.every(map=>map.isReady()); }
      getUniforms() {
        return {ubo:[{name:"lavaTime",size:1,type:"float"},{name:"lavaSettings",size:4,type:"vec4"},
          {name:"lavaDimensions",size:4,type:"vec4"},{name:"lavaRafts",size:4,type:"vec4"},
          {name:"lavaMapping",size:4,type:"vec4"}],
          vertex:"uniform float lavaTime;\nuniform vec4 lavaSettings;\nuniform vec4 lavaDimensions;\nuniform vec4 lavaRafts;\nuniform vec4 lavaMapping;",
          fragment:"uniform float lavaTime;\nuniform vec4 lavaSettings;\nuniform vec4 lavaDimensions;\nuniform vec4 lavaRafts;\nuniform vec4 lavaMapping;"};
      }
      hardBindForSubMesh(buffer) { buffer.updateFloat("lavaTime",clock.time); }
      bindForSubMesh(buffer) {
        buffer.updateFloat("lavaTime",clock.time);
        buffer.updateFloat4("lavaSettings",options.speed,options.erosion,options.scale,Number(options.edges));
        buffer.updateFloat4("lavaDimensions",options.width,options.length,options.heat,options.normalY);
        buffer.updateFloat4("lavaRafts",options.rockDarkness,options.crustSpeed,0,0);
        buffer.updateFloat4("lavaMapping",Number(options.falling),options.worldScale,options.worldOriginY,0);
        ["lavaRock","lavaField","lavaMelt"].forEach((name,i)=>buffer.setTexture(name,maps[i]));
      }
      getCustomCode(type) { return type==="vertex" ? vertex : type==="fragment" ? fragment : null; }
      dispose() { scene.onBeforeRenderObservable.remove(observer);owned?.crust.dispose();owned?.flow.dispose(); }
    }
    new LavaPlugin();
    material.bumpTexture=material.metallicTexture=material.emissiveTexture=null;
    material.emissiveColor.set(0,0,0);material.metallic=0;material.roughness=.86;
    material.useParallax=material.useParallaxOcclusion=false;
    material.metadata={...material.metadata,animatedLava:true,lavaMaps:maps};
    return control;
  }

  function create(B, scene, name, textures, options = {}) {
    const material=new B.PBRMaterial(name,scene);
    [material.albedoTexture,material.emissiveTexture,material.bumpTexture,material.metallicTexture]=textures;
    return {material,animation:apply(B,scene,material,options)};
  }
  return {version:2,defaults,apply,create};
})();

export { LavaRocosa };
