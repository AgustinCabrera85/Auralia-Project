export type CameraPoint = {x:number;y:number;z:number};

/** Shared physical framing for the game and terrain comparison tool. */
export const THIRD_PERSON_CAMERA={distance:11.5,minDistance:5.5,maxDistance:28,
  targetHeight:2.05,swimTargetHeight:1.25,sprintDistance:2.5,alpha:-Math.PI/2,beta:1.22,fov:.8,
  minBeta:.14,maxBeta:2.90,angularSensitivity:650} as const;

/** Keep the whole near plane on the swimmer's side of the water. Blend the
 * orbit limits with body depth so diving and resurfacing cross continuously. */
export function swimmingCameraOrbit(focusY:number,waterY:number|null,beta:number,radius:number,submersion=0,slope=0){
  const distance=Math.min(radius,8);
  const {minBeta,maxBeta}=THIRD_PERSON_CAMERA;
  if(waterY===null)return {radius:distance,beta,minBeta,targetY:focusY};
  // At surface swim height the chest pivot is 0.4 units below the water.
  const t=Math.min(1,Math.max(0,submersion,(waterY-focusY-.4)/.8));
  const dive=t*t*(3-2*t);
  const surfaceTarget=Math.max(focusY,waterY+.65),diveTarget=Math.min(focusY,waterY-.55);
  const targetY=surfaceTarget+(diveTarget-surfaceTarget)*dive;
  const tilt=Math.atan(slope);
  const diveLimit=Math.acos(Math.max(-1,Math.min(1,(waterY-.55-targetY)/(distance*Math.hypot(1,slope)))))-tilt;
  const lower=minBeta+dive*(Math.max(minBeta,diveLimit)-minBeta);
  const surfaceLimit=Math.min(maxBeta,Math.max(minBeta,Math.PI/2-tilt));
  const upper=surfaceLimit+dive*(maxBeta-surfaceLimit);
  return {radius:distance,targetY,minBeta:lower,beta:Math.min(upper,Math.max(lower,beta))};
}

export const CAMERA_TERRAIN = {
  minRadius:.25,
  pivotProbeRadius:1.4,
  clearance:.85,
  sampleStep:.75,
  skyViewRadius:8
} as const;

/** Keep a third-person sight line along a bank. A diver can lift the orbit only
 * as far as the water ceiling allows. Solid geometry is checked again by the caller. */
export function bankCameraOrbit(target:CameraPoint, alpha:number, requestedBeta:number, radius:number,
  minBeta:number, previousLift:number, dt:number, groundAt:(x:number,z:number)=>number) {
  const requested = Math.max(minBeta, requestedBeta);
  const cx = Math.cos(alpha), cz = Math.sin(alpha);
  const clearance = (beta:number, limit:number) => {
    const horizontal = Math.sin(beta), vertical = Math.cos(beta);
    for(let r=.3; r<limit+.3; r+=.3){
      const d=Math.min(r,limit);
      if(target.y+vertical*d < groundAt(target.x+cx*horizontal*d,target.z+cz*horizontal*d)+.55)
        return Math.max(CAMERA_TERRAIN.minRadius,d-.3);
    }
    return limit;
  };
  const framing = Math.min(THIRD_PERSON_CAMERA.minDistance,radius);
  let best = requested, room = clearance(requested,framing);
  // Search only if the requested orbit would enter the swimmer's space.
  for(let angle=requested;room<framing && angle>minBeta;){
    angle=Math.max(minBeta,angle-.12);
    const candidate=clearance(angle,framing);
    if(candidate>room){room=candidate;best=angle;}
  }
  const lift = Math.min(requested-minBeta,Math.max(requested-best,previousLift*Math.exp(-5*dt)));
  const beta = requested-lift;
  return {beta,lift,maxRadius:clearance(beta,radius)};
}

/** Keep the camera above the ground and stop before terrain blocks the view. */
export function cameraTerrainView(target:CameraPoint,direction:CameraPoint,
  preferredRadius:number,groundAt:(x:number,z:number)=>number,focusY:number,maxTargetY=Infinity):
  {targetY:number;maxRadius:number}{
  const {minRadius,clearance,sampleStep,skyViewRadius}=CAMERA_TERRAIN;
  const pivotRadius=Math.min(preferredRadius,CAMERA_TERRAIN.pivotProbeRadius);
  let targetY=Math.max(target.y,
    focusY+Math.max(0,-direction.y)*Math.min(skyViewRadius,preferredRadius));
  for(let distance=0;distance<=pivotRadius;distance+=sampleStep){
    const x=target.x+direction.x*distance,z=target.z+direction.z*distance;
    targetY=Math.max(targetY,groundAt(x,z)+clearance-direction.y*distance);
  }
  const nearX=target.x+direction.x*pivotRadius,nearZ=target.z+direction.z*pivotRadius;
  targetY=Math.max(targetY,groundAt(nearX,nearZ)+clearance-direction.y*pivotRadius);
  targetY=Math.min(targetY,maxTargetY);

  let previous:number=minRadius;
  for(let distance=minRadius+sampleStep;distance<=preferredRadius+sampleStep;distance+=sampleStep){
    const current=Math.min(distance,preferredRadius);
    const x=target.x+direction.x*current,z=target.z+direction.z*current;
    if(targetY+direction.y*current<groundAt(x,z)+clearance){
      // Refine the first contact instead of jumping in .75 m increments.
      let lo=previous,hi=current;
      for(let i=0;i<5;i++){
        const mid=(lo+hi)/2;
        if(targetY+direction.y*mid<groundAt(target.x+direction.x*mid,target.z+direction.z*mid)+clearance)hi=mid;
        else lo=mid;
      }
      return {targetY,maxRadius:lo};
    }
    if(current===preferredRadius)break;
    previous=current;
  }
  return {targetY,maxRadius:preferredRadius};
}

/** Cache only an unchanged sight line. A turn, zoom or moving pivot must check
 * its new path immediately; the idle refresh also picks up streamed geometry. */
export class CameraObstructionProbe {
  private from={x:NaN,y:NaN,z:NaN};
  private to={x:NaN,y:NaN,z:NaN};
  private age=Infinity;
  private hit:number|null=null;
  resolve(from:CameraPoint,to:CameraPoint,dt:number,query:()=>number|null):number|null{
    this.age+=Math.max(0,dt);
    const same=(a:CameraPoint,b:CameraPoint)=>Math.abs(a.x-b.x)<1e-5&&Math.abs(a.y-b.y)<1e-5&&Math.abs(a.z-b.z)<1e-5;
    if(this.age>=.12||!same(from,this.from)||!same(to,this.to)){
      this.hit=query();this.age=0;
      this.from.x=from.x;this.from.y=from.y;this.from.z=from.z;
      this.to.x=to.x;this.to.y=to.y;this.to.z=to.z;
    }
    return this.hit;
  }
}

/** Contact is immediate; returning to the chosen zoom is frame-rate independent. */
export function cameraRadiusAfterCollision(current:number,safe:number,dt:number):number{
  return safe<current?safe:current+(safe-current)*(1-Math.exp(-6*Math.max(0,dt)));
}
