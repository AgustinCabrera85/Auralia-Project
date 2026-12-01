import {PALACE_APPROACH,PALACE_PAVED_APPROACHES,PALACE_RIVER_CROSSING} from './PalaceSite';

type Point={x:number;z:number};
type Leg={a:Point;b:Point;start:number;length:number};
type Approach={legs:Leg[];length:number;from:number;to:number;bridgeEnd:boolean};
const smooth=(t:number)=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

/** The paved approaches share one surveyed vertical profile with the bridge.
 * Grade the dry banks only; the channel beneath the timber span stays open. */
export class PalaceApproachGrade {
  private readonly approaches:Approach[];
  constructor(heightAt:(x:number,z:number)=>number){
    const crossing=PALACE_RIVER_CROSSING,{a,b,width,approach}=crossing;
    const span=Math.hypot(b.x-a.x,b.z-a.z),dx=(b.x-a.x)/span,dz=(b.z-a.z)/span;
    const count=Math.ceil((span+2*approach)/2);
    let crest=-Infinity;
    for(let i=0;i<=count;i++)for(const side of [-width/2,0,width/2]){
      const d=-approach+(span+2*approach)*i/count;
      crest=Math.max(crest,heightAt(a.x+d*dx-side*dz,a.z+d*dz+side*dx));
    }
    const route=(points:readonly Point[],from:number,to:number,bridgeEnd:boolean):Approach=>{
      let length=0;
      const legs=points.slice(1).map((b,i)=>{
        const a=points[i],leg={a,b,start:length,length:Math.hypot(b.x-a.x,b.z-a.z)};
        length+=leg.length;return leg;
      });
      return {legs,length,from,to,bridgeEnd};
    };
    const west=PALACE_PAVED_APPROACHES[0].points,east=PALACE_PAVED_APPROACHES[1].points;
    const first=west[0],last=east.at(-1)!;
    this.approaches=[route([...west.slice(0,-1),a],heightAt(first.x,first.z),crest,true),
      route([b,...east.slice(1)],crest,heightAt(last.x,last.z),false)];
  }
  heightAt(x:number,z:number,natural:number,townStreetClearance=Infinity,foundationClearance=Infinity):number{
    let nearest=Infinity,target=natural,weight=0;
    for(const route of this.approaches)for(const leg of route.legs){
      const dx=leg.b.x-leg.a.x,dz=leg.b.z-leg.a.z;
      const raw=((x-leg.a.x)*dx+(z-leg.a.z)*dz)/(leg.length*leg.length);
      // Square ends leave both the river bed and the palace's authored slabs alone.
      if(raw<0&&leg.start===0||raw>1&&leg.start+leg.length>=route.length-.001)continue;
      const t=Math.max(0,Math.min(1,raw)),distance=Math.hypot(x-leg.a.x-t*dx,z-leg.a.z-t*dz);
      if(distance>=nearest||distance>38)continue;
      const station=leg.start+t*leg.length;
      const apron=PALACE_RIVER_CROSSING.approach;
      const progress=route.bridgeEnd?station/(route.length-apron):(station-apron)/(route.length-apron);
      target=route.from+(route.to-route.from)*smooth(progress);
      // Keep canonical triangles flat across the full road and its shoulders.
      const endBlend=route.bridgeEnd?smooth(station/24):1;
      weight=(1-smooth((distance-PALACE_APPROACH.width/2-3)/31.5))*endBlend;
      nearest=distance;
    }
    // At the shared town junction, preserve the already surveyed village lanes.
    const townMargin=smooth((townStreetClearance-3)/9);
    const ownTread=1-smooth((nearest-PALACE_APPROACH.width/2-3)/8);
    return natural+(target-natural)*weight*Math.max(townMargin,ownTread)*smooth((foundationClearance-6)/12);
  }
}
