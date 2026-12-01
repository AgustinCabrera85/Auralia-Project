type Station={x:number;z:number;height:number};
type Span={a:Station;b:Station;dx:number;dz:number;length:number;halfWidth:number};
type Lane={width:number;points:readonly (readonly [number,number])[]};

/** Survey the lane centre lines in metres. Junctions share a station, including
 * on the return legs of loops, so cutting a grade cannot create a lip at a fork. */
export class BrisaliaRoadGrades {
  private cells=new Map<number,Span[]>();
  readonly marketHeight:number;
  constructor(lanes:readonly Lane[],natural:(x:number,z:number)=>number){
    const stations=new Map<string,Station>(),spans:Span[]=[];
    const market:Station[]=[];
    const marketEntry=natural(0,-50);
    const station=(x:number,z:number)=>{
      const key=x+','+z,found=stations.get(key);
      if(found)return found;
      const inMarket=Math.abs(x)<=27&&Math.abs(z+65)<=15;
      const s={x,z,height:inMarket?marketEntry:natural(x,z)};
      if(inMarket)market.push(s);
      stations.set(key,s);return s;
    };
    for(const lane of lanes){
      for(let i=1;i<lane.points.length;i++){
        const a=station(...lane.points[i-1]),b=station(...lane.points[i]);
        spans.push(this.add(a,b,lane.width));
      }
    }
    // Forks and curved lanes can touch between authored stations. Their shared
    // shoulders must also share a grade, instead of creating two nearby floors.
    const links=spans.map(({a,b,length})=>({a,b,length}));
    const surveyed=[...stations.values()];
    for(let i=0;i<surveyed.length;i++)for(let j=i+1;j<surveyed.length;j++){
      const a=surveyed[i],b=surveyed[j],length=Math.hypot(a.x-b.x,a.z-b.z);
      if(length<8)links.push({a,b,length});
    }
    // Limit longitudinal rises to 18%, propagating the cut around bends.
    for(let pass=0;pass<stations.size;pass++){
      let changed=false;
      for(const {a,b,length} of links){
        const maxRise=length*.18;
        if(a.height>b.height+maxRise+1e-8){a.height=b.height+maxRise;changed=true;}
        if(b.height>a.height+maxRise+1e-8){b.height=a.height+maxRise;changed=true;}
      }
      const floor=market.reduce((h,s)=>Math.min(h,s.height),marketEntry);
      for(const s of market)if(s.height>floor+1e-8){s.height=floor;changed=true;}
      if(!changed)break;
    }
    this.marketHeight=market[0]?.height??marketEntry;
  }
  private key(x:number,z:number){return (Math.floor(x/12)+128)*512+Math.floor(z/12)+128;}
  private add(a:Station,b:Station,width:number){
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    const span={a,b,dx,dz,length,halfWidth:width/2},pad=width/2+12;
    for(let x=Math.floor((Math.min(a.x,b.x)-pad)/12);x<=Math.floor((Math.max(a.x,b.x)+pad)/12);x++)
      for(let z=Math.floor((Math.min(a.z,b.z)-pad)/12);z<=Math.floor((Math.max(a.z,b.z)+pad)/12);z++){
        const key=this.key(x*12,z*12),cell=this.cells.get(key);
        if(cell)cell.push(span);else this.cells.set(key,[span]);
      }
    return span;
  }
  addDoorPath(door:readonly [number,number],street:readonly [number,number],height:number,forecourt=door){
    const join=this.height(street[0],street[1],height);
    this.add({x:door[0],z:door[1],height},{x:forecourt[0],z:forecourt[1],height},2.4);
    this.add({x:forecourt[0],z:forecourt[1],height},{x:street[0],z:street[1],height:join},2.4);
  }
  height(x:number,z:number,natural:number,foundationDistance=Infinity){
    let weighted=0,total=0,influence=0,nearestEdge=Infinity;
    for(const s of this.cells.get(this.key(x,z))??[]){
      const t=Math.min(1,Math.max(0,((x-s.a.x)*s.dx+(z-s.a.z)*s.dz)/(s.length*s.length||1)));
      const dx=x-s.a.x-t*s.dx,dz=z-s.a.z-t*s.dz,d2=dx*dx+dz*dz;
      if(d2>=(s.halfWidth+12)**2)continue;
      const edge=Math.sqrt(d2)-s.halfWidth;
      nearestEdge=Math.min(nearestEdge,edge);
      // Keep the whole tread and a terrain-triangle margin level across the
      // hillside. Only the earthwork beyond the shoulder returns to the slope.
      const blend=Math.max(0,(edge-1.9)/10.1),weight=1-blend*blend*(3-2*blend);
      const squared=.04+d2,proximity=weight/(squared*Math.sqrt(squared));
      weighted+=proximity*(s.a.height+t*(s.b.height-s.a.height));
      total+=proximity;influence=Math.max(influence,weight);
    }
    const smooth=(a:number,b:number,v:number)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
    // A nearby terrace may soften the earthwork, but must not pull the actual
    // tread sideways uphill. Foundations remain protected outside the tread.
    const core=1-smooth(1.6,2.4,nearestEdge);
    const preserve=1-(1-smooth(2,4,foundationDistance))*(1-core);
    return total?natural+(weighted/total-natural)*influence*preserve:natural;
  }
}
