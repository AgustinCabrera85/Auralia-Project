import type {DogoActionName} from './DogoCatalog';

// Fractions of the exported cycles at touchdown, measured on Dogo_Refined.
// Leg order matches DOGO_FOOT_CHAINS (front L/R, hind L/R).
const cycles={
  Walk:{first:.235,feet:[0,.5,.76,.26],stance:.66,span:.52,lift:.10},
  Trot:{first:.955,feet:[0,.5,.5,0],stance:.48,span:.65,lift:.15},
  Run:{first:.915,feet:[0,.14,.65,.53],stance:.32,span:.78,lift:.22},
  Walk_Back:{first:.005,feet:[0,.5,.23,.73],stance:.66,span:.37,lift:.09}
};
type Gait=keyof typeof cycles;
export function isDogGait(name:DogoActionName):name is Gait{return Object.hasOwn(cycles,name);}
const smooth=(t:number)=>t*t*(3-2*t);

/** One distance clock for all four paws, torso tracks and gait crossfades. */
export class DogoGait{
  phase=0;
  private stride=.55;
  private weights:ReadonlyMap<DogoActionName,number>=new Map();
  update(dt:number,speed:number,weights:ReadonlyMap<DogoActionName,number>){
    this.weights=weights;
    // Open the stride at speed. During a gallop the long part is airborne.
    this.stride=Math.max(.50,Math.min(1.25,.48+speed*.18),speed/(3.3+Math.min(1,speed/18)));
    this.phase=(this.phase+dt*speed/this.stride)%1;
  }
  frame(name:Gait){return (this.phase+cycles[name].first)%1;}
  paw(index:number){
    let weight=0,along=0,lift=0,contact=0;
    for(const [name,w] of this.weights){
      if(!isDogGait(name))continue;
      const gait=cycles[name],t=(this.phase-gait.feet[index]+1)%1;
      const stance=Math.min(gait.stance,gait.span/this.stride);
      const span=this.stride*stance,swing=Math.max(0,(t-stance)/(1-stance));
      const forward=t<stance?.5-t/stance:smooth(swing)-.5;
      along+=w*span*forward*(name==='Walk_Back'?-1:1);
      lift+=w*gait.lift*Math.sin(Math.PI*swing)**2;
      contact+=w*(t<stance?1:0);weight+=w;
    }
    return weight>.001?{weight:Math.min(1,weight),along:along/weight,lift:lift/weight,contact:contact/weight}:null;
  }
}
