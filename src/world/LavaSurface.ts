// Both materials composite basalt over a continuous liquid sheet. Coordinates for
// the rock travel with a block; coordinates for the liquid pass underneath it.
export const BASALT_FIELD_GLSL = `
  struct BasaltField {vec2 uv; vec4 slab; float fusion; float thickness;};
  BasaltField basaltField(sampler2D basalt,vec2 p,float seconds,float heat){
    vec2 push=vec2(sin(.87*p.y+seconds*.083+.65*sin(.61*p.x)),
      cos(.69*p.x-seconds*.094+.58*cos(.76*p.y)));
    vec2 uv=.18*(p+.26*push)+.024*vec2(sin(1.35*p.y+.7*push.y),cos(1.26*p.x+.8*push.x));
    vec4 slab=texture2D(basalt,uv);
    float distanceToFault=255.*slab.a-128.;
    float inradius=max(3.,255.*slab.b);
    float cycle=.5+.5*sin(seconds*(.095+.052*slab.g)+6.283*slab.g);
    float fusion=smoothstep(.25,1.,heat+.42*cycle*cycle);
    float erosion=inradius*(.035*cycle+1.05*fusion*fusion);
    return BasaltField(uv,slab,fusion,distanceToFault+1.5-erosion+(slab.r-.25)*(2.+5.*fusion));
  }
  float basaltHeight(BasaltField f){
    // Metres above the melt. The lip tapers into its own moving fracture.
    float crown=smoothstep(-1.,7.,f.thickness);
    return crown*(.16+.17*f.slab.g+.22*f.slab.r)*(1.-.4*f.fusion);
  }`;

/** Gravity-aligned flow for the vertical curtains. Kept separate from the slow
 * eddies in the horizontal pools, with matching heat in both shader stages. */
export const LAVA_FALL_GLSL = `
  float lavaFallHeat(float u,float y,float seconds){
    float core=clamp(1.-2.*abs(u-.5),0.,1.);
    return .63+.34*core*core+.035*sin(y*.21+seconds*.15);
  }
  vec3 fallingCurrent(sampler2D melt,vec2 p,float travel){
    float down=p.y-travel;
    float bend=.065*sin(down*.53)+.032*sin(down*1.17+p.x*1.4);
    vec2 uv=vec2(p.x*.48+bend,down*.044);
    vec3 grain=texture2D(melt,uv).rgb;
    vec3 secondary=texture2D(melt,uv*vec2(1.73,.79)+vec2(.27,-travel*.009)).rgb;
    float ropes=.5+.5*sin(p.x*7.4+bend*8.+.65*sin(p.x*2.7+down*.16));
    float temperature=clamp(.42*grain.r+.20*secondary.g+.38*ropes,0.,1.);
    vec3 warm=mix(vec3(.48,.018,.001),vec3(1.,.21,.008),smoothstep(.12,.69,temperature));
    return mix(warm,vec3(1.,.63,.10),smoothstep(.74,1.,temperature)*.8);
  }
`;

export const LAVA_SURFACE_GLSL = BASALT_FIELD_GLSL+`
  vec2 basaltSeed(vec2 id) {
    vec3 h = fract(vec3(id.xyx)*vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return fract((h.xx+h.yz)*h.zy);
  }
  vec2 lavaRotate(vec2 p, float angle) {
    float s=sin(angle), c=cos(angle);
    return vec2(c*p.x-s*p.y,s*p.x+c*p.y);
  }

  struct BasaltBlock { vec3 stone; float cover; float lip; float height; };
  BasaltBlock basaltBlocks(sampler2D basalt, vec2 p, float seconds, float heat) {
    // A continuous slow shear carries the plate field. The grain and fracture
    // mask are packed at the same coordinates, so neither slides over the other.
    BasaltField f=basaltField(basalt,p,seconds,heat);
    vec4 slab=f.slab;
    // Each slab melts inward from its own perimeter. A single coverage mask
    // reveals the underlying continuous sheet at every scale of branching.
    float aa=clamp(310.*(length(dFdx(f.uv))+length(dFdy(f.uv))),.75,5.);
    BasaltBlock block;
    block.cover=smoothstep(-aa-1.,aa+2.3,f.thickness);
    block.lip=(1.-smoothstep(0.,7.+5.*f.fusion,f.thickness))*block.cover;
    block.height=basaltHeight(f);
    block.stone=vec3(.91,.94,1.)*slab.r*(.86+.22*slab.g)*(1.-.32*block.lip);
    return block;
  }

  // Twist a patch about its own center. The rotation falls to zero before
  // the next patch, so a filament remains continuous across the grid.
  vec2 lavaEddy(vec2 p, float t) {
    vec2 cell=floor(p), seed=basaltSeed(cell+17.);
    vec2 radius=fract(p)-.5-(seed-.5)*.18;
    float influence=1.-smoothstep(.035,.40,length(radius));
    float spin=(seed.x<.5?-1.:1.)*(1.65+1.30*sin(t+6.283*seed.y));
    return p+lavaRotate(radius,spin*influence)-radius;
  }
  vec3 moltenCurrent(sampler2D melt, vec2 p, float travel) {
    // Two streams shear past each other at different speeds. Fold their
    // meeting line around the moving eddies, preserving detail in each stream.
    vec2 a=p-vec2(.19,.81)*travel;
    vec2 b=p-vec2(-.23,1.14)*travel;
    vec2 folded=lavaEddy(a*.64+vec2(.17,.39),1.8*travel)/.64;
    vec2 crossFlow=lavaEddy(b*.83+vec2(3.71,.13),-1.45*travel)/.83;
    float join=sin(2.6*folded.x+1.1*crossFlow.y+
      1.9*sin(1.8*folded.y-.65*travel)+.54*sin(4.2*crossFlow.x));
    vec3 first=texture2D(melt,folded).rgb;
    vec3 second=texture2D(melt,lavaRotate(crossFlow,.59)+vec2(.28,.61)).rgb;
    return mix(first,second,smoothstep(-.48,.48,join));
  }
`;
