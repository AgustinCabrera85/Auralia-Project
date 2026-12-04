import {PALACE_PLAN} from './BrisaliaPalacePlan';
import {timberGeometry,turnedGeometry,type P3,type Geometry} from './PalaceGeometry';
import type {Part} from './PalaceModel';

/** Positions are in the original plan. Each assembly expands about its single
 * suspension point, so the chain, candle cups and flames stay together. */
export function palaceChandeliers(parts:Part[]):P3[]{
  const lights:P3[]=[];
  for(const [level,plan] of Object.entries(PALACE_PLAN.levels)){
    const ceiling=level==='PB'?4.5:8.9;
    const ring=ceiling-1.36;
    for(const passage of plan.circulation){
      // The side arcades already have lanterns on the courtyard columns.
      if(passage.id==='G02'||passage.id==='G03')continue;
      const [left,right,front,back]=passage.bounds_xz;
      const alongX=right-left>back-front;
      for(const fraction of [.25,.75]){
        const x=left+(right-left)*(alongX?fraction:.5);
        const z=front+(back-front)*(alongX?.5:fraction);
        const id='chandelier:'+level+':'+passage.id+':'+fraction;
        const add=(name:string,material:string,data:Geometry)=>{
          parts.push({id:id+':'+name,material,data,rigid:[x,z],solid:false,detail:true});
        };
        add('boss','brass',turnedGeometry(x,z,[[.03,ceiling-.10],[.10,ceiling-.065],[.12,ceiling]],8));
        add('chain','iron',turnedGeometry(x,z,[[.023,ring-.02],[.023,ceiling-.07]],6));
        add('spindle','brass',turnedGeometry(x,z,[[0,ring-.22],[.075,ring-.13],[.10,ring],[.055,ring+.08],[0,ring+.16]],8));
        for(let i=0;i<4;i++){
          const a=Math.PI*(.25+i*.5),dx=Math.cos(a),dz=Math.sin(a);
          const cx=x+.47*dx,cz=z+.47*dz;
          const bend:P3=[x+.33*dx,ring-.09,z+.33*dz];
          add('arm'+i,'iron',timberGeometry([x,ring+.01,z],bend,.043,.045));
          add('crook'+i,'iron',timberGeometry(bend,[cx,ring+.10,cz],.043,.045));
          add('dish'+i,'brass',turnedGeometry(cx,cz,[[.04,ring+.08],[.115,ring+.15],[.115,ring+.17],[.055,ring+.16]],8));
          const wick=ring+.38+.035*(i%3);
          add('wax'+i,'wax',turnedGeometry(cx,cz,[[.045,ring+.15],[.043,wick],[.023,wick+.012]],8));
          add('flame'+i,'light',turnedGeometry(cx,cz,[[0,wick],[.035,wick+.035],[.023,wick+.085],[0,wick+.14]],7));
        }
        lights.push([x,ring+.30,z]);
      }
    }
  }
  return lights;
}
