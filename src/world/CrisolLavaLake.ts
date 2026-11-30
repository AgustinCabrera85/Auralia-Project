import { DirectionalLight, Mesh, Scene, ShaderMaterial, StandardMaterial, Vector3, VertexData } from '@babylonjs/core';
import { createLavaTextures } from './LavaTextures';
import { BASALT_FIELD_GLSL, LAVA_SURFACE_GLSL } from './LavaSurface';
import { CRISOL_LAKE } from './CrisolCaldera';

// Intersections of the authored summit DEM with the lava level, every 5.625 degrees.
// The final mesh ring extends into the terrain so the terrain itself clips the shore.
const shore = [120,120,122,130,139,146,154,166,169,175,176,168,156,150,147,140,
  135,131,129,127,124,123,125,123,117,116,115,114,113,114,116,110,
  109,105,98,96,96,94,94,92,92,93,93,96,101,103,100,103,
  103,103,100,103,102,105,105,104,107,106,107,111,111,111,118,116].map((radius, i, radii) => {
  const angle = i * 2 * Math.PI / radii.length;
  const nx = Math.cos(angle), nz = Math.sin(angle), skirt = radius + 9;
  return { x: skirt * nx, z: skirt * nz, nx, nz, radius };
});

export function touchesCrisolLava(x: number, y: number, z: number): boolean {
  if (y > CRISOL_LAKE.level + .1) return false;
  const dx = x - CRISOL_LAKE.x, dz = z - CRISOL_LAKE.z;
  if (Math.abs(dx) > 190 || Math.abs(dz) > 190) return false;
  let inside = false;
  for (let i = 0, j = shore.length - 1; i < shore.length; j = i++) {
    const a = shore[i], b = shore[j];
    if ((a.z > dz) !== (b.z > dz) && dx < a.x + (dz - a.z) * (b.x - a.x) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

const lakeField = `
  float lakeHeat(vec2 p,float shoreDistance,float seconds,out vec2 folds,out float openLake) {
    folds=vec2(sin(p.y*.044+.78*cos(p.x*.036)),cos(p.x*.053+.72*sin(p.y*.029)));
    openLake=smoothstep(1.,19.,shoreDistance+2.3*folds.x+1.3*folds.y);
    float upwell=1.-smoothstep(4.,26.,length(p-vec2(-15.,20.)+3.8*folds));
    float lane=.5+.5*sin(p.x*.058+.8*folds.y+1.7*sin(p.y*.036-seconds*.047));
    return mix(openLake*(.16+.59*lane),1.,upwell);
  }
  vec2 platePosition(vec2 p,float seconds){return p/17.-seconds*vec2(.029,.013);}`;

const vertexSource = `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  uniform mat4 world, view, worldViewProjection;
  varying vec2 lakePosition;
  varying float shoreMetres;
  uniform sampler2D fractures;
  uniform float seconds;
  ${BASALT_FIELD_GLSL}
  ${lakeField}
  #include<fogVertexDeclaration>
  void main() {
    lakePosition = position.xz;
    shoreMetres = uv.x;
    vec2 folds;float openLake;
    float heat=lakeHeat(lakePosition,shoreMetres,seconds,folds,openLake);
    vec3 elevated=position;
    elevated.y+=openLake*basaltHeight(basaltField(fractures,platePosition(lakePosition,seconds),seconds,heat));
    vec4 worldPos = world * vec4(elevated, 1.);
    gl_Position = worldViewProjection * vec4(elevated, 1.);
    #include<fogVertex>
  }`;

const fragmentSource = `
  precision highp float;
  varying vec2 lakePosition;
  varying float shoreMetres;
  uniform sampler2D fractures, melt;
  uniform float seconds, daylight;
  uniform vec3 lightDirection;
  #include<fogFragmentDeclaration>

  ${LAVA_SURFACE_GLSL}
  ${lakeField}

  void main() {
    vec2 p=lakePosition;
    vec2 folds;float openLake;
    float heat=lakeHeat(p,shoreMetres,seconds,folds,openLake);
    BasaltBlock block=basaltBlocks(fractures,platePosition(p,seconds),seconds,heat);
    vec3 liquid=moltenCurrent(melt,p/26.,seconds*.051);
    float light=mix(.50,.90,clamp(daylight,0.,1.));
    float shelfGrain=texture2D(fractures,p*.025+.045*folds).r;
    vec3 bank=(.035+.46*shelfGrain)*vec3(.93,.90,.93)*light;
    vec3 relief=vec3(p.x,block.height*openLake,p.y);
    vec3 n=normalize(cross(dFdx(relief),dFdy(relief)));
    if(n.y<0.)n=-n;
    vec3 stone=block.stone*light*(.64+.54*max(0.,dot(n,lightDirection)));
    // Reflected heat on the bevel comes from the current visible in that fault.
    stone+=liquid*vec3(.46,.17,.065)*block.lip;
    vec3 surface=mix(liquid*vec3(1.06,1.,.94),stone,block.cover);
    vec4 color=vec4(mix(bank,surface,openLake),smoothstep(-1.8,3.6,shoreMetres));
    #include<fogFragment>
    gl_FragColor = color;
    #include<imageProcessingCompatibility>
  }`;

export function createCrisolLavaLake(scene: Scene, textures: boolean): Mesh {
  const mesh = new Mesh('crisol-lago-de-lava',scene);
  const data = new VertexData(), positions = [0,0,0], uvs = [108,0], indices: number[] = [];
  // Increase angular resolution only as the rings grow. All rings follow
  // the surveyed outline, including the skirt hidden below the cold bank.
  const rings=textures?88:8;
  let previousBase=0,previousCount=1;
  for(let ring=1;ring<=rings;ring++){
    const fraction=ring/rings,base=positions.length/3;
    const count=textures?Math.min(512,8*2**Math.ceil(Math.log2(ring))):shore.length;
    for(let i=0;i<count;i++){
      const index=i*shore.length/count,j=Math.floor(index),t=index-j;
      const a=shore[j],b=shore[(j+1)%shore.length];
      positions.push(fraction*(a.x+(b.x-a.x)*t),0,fraction*(a.z+(b.z-a.z)*t));
      uvs.push((1-fraction)*(a.radius+(b.radius-a.radius)*t)-9*fraction,0);
      const outer=base+i,next=base+(i+1)%count;
      const inner=previousBase+Math.floor(i*previousCount/count);
      const innerNext=previousBase+Math.floor((i+1)*previousCount/count)%previousCount;
      indices.push(inner,outer,next);
      if(inner!==innerNext)indices.push(inner,next,innerNext);
    }
    previousBase=base;previousCount=count;
  }
  data.positions=positions; data.uvs=uvs; data.indices=indices; data.applyToMesh(mesh);
  mesh.position.set(CRISOL_LAKE.x,CRISOL_LAKE.level,CRISOL_LAKE.z);
  const bounds=mesh.getBoundingInfo(),maximum=bounds.maximum.clone();maximum.y=.56;
  bounds.reConstruct(bounds.minimum,maximum);
  mesh.isPickable=false;
  mesh.freezeWorldMatrix();
  if (textures) {
    const {crust,flow}=createLavaTextures(scene);
    const material=new ShaderMaterial('crisol-lava-fisurada',scene,{vertexSource,fragmentSource},{
      attributes:['position','uv'],uniforms:['world','view','worldViewProjection','seconds','daylight','lightDirection'],
      samplers:['fractures','melt'],needAlphaBlending:true
    });
    material.setTexture('fractures',crust);
    material.setTexture('melt',flow);
    material.setFloat('daylight',1);
    const start=performance.now();
    const sun=scene.lights.find(l=>l instanceof DirectionalLight),direction=new Vector3(.45,.78,-.43).normalize();
    material.onBindObservable.add(()=>{
      if(sun)direction.copyFrom(sun.direction).scaleInPlace(-1).normalize();
      const effect=material.getEffect();effect.setVector3('lightDirection',direction);
      effect.setFloat('seconds',(performance.now()-start)*.001);
    });
    mesh.material=material;
    mesh.onDisposeObservable.addOnce(()=>{material.dispose();crust.dispose();flow.dispose();});
  } else {
    const material=new StandardMaterial('crisol-lava-sin-texturas',scene);
    material.emissiveColor.set(.9,.22,.035);
    mesh.material=material;
    mesh.onDisposeObservable.addOnce(()=>material.dispose());
  }
  return mesh;
}
