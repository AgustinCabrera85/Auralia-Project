import type {BridgeRoute} from './mountainRoutes';

/** Stationing along the surveyed polyline, shared by the deck, abutments and road paint. */
export class BridgeAlignment {
  readonly stations:number[]=[0];
  readonly length:number;
  readonly apron:number;
  readonly tangents:{dx:number;dz:number}[]=[];
  readonly bounds:{minX:number;maxX:number;minZ:number;maxZ:number};
  constructor(readonly route:BridgeRoute){
    const {points,width}=route;
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const [i,p] of points.entries()){
      minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z);
      if(i){
        const dx=p.x-points[i-1].x,dz=p.z-points[i-1].z,len=Math.hypot(dx,dz);
        this.stations.push(this.stations[i-1]+len);
      }
    }
    for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],len=Math.hypot(b.x-a.x,b.z-a.z);
      this.tangents.push({dx:(b.x-a.x)/len,dz:(b.z-a.z)/len});
    }
    this.length=this.stations.at(-1)!;
    this.apron=Math.min(route.apronLength??6,this.length*.22);
    this.bounds={minX:minX-width,maxX:maxX+width,minZ:minZ-width,maxZ:maxZ+width};
  }
  sample(d:number){
    const {points}=this.route;
    let lo=0,hi=points.length-1;
    while(hi-lo>1){const mid=(hi+lo)>>1;if(this.stations[mid]<=d)lo=mid;else hi=mid;}
    const a=points[lo],b=points[hi],len=this.stations[hi]-this.stations[lo];
    const t=(d-this.stations[lo])/len,blend=Math.max(0,Math.min(1,t)),u=this.tangents[lo],v=this.tangents[hi];
    const sx=u.dx+(v.dx-u.dx)*blend,sz=u.dz+(v.dz-u.dz)*blend,norm=Math.hypot(sx,sz);
    const dx=sx/norm,dz=sz/norm;
    return {x:a.x+t*(b.x-a.x),z:a.z+t*(b.z-a.z),dx,dz,y:a.y+t*(b.y-a.y),
      left:(a.edgeRise?.[0]??0)*(1-t)+(b.edgeRise?.[0]??0)*t,
      right:(a.edgeRise?.[1]??0)*(1-t)+(b.edgeRise?.[1]??0)*t};
  }
  rampAt(d:number){return d<=this.apron+.0001||d>=this.length-this.apron-.0001;}
}

const alignments=new WeakMap<BridgeRoute,BridgeAlignment>();
export function bridgeAlignment(route:BridgeRoute):BridgeAlignment{
  let line=alignments.get(route);
  if(!line){line=new BridgeAlignment(route);alignments.set(route,line);}
  return line;
}
