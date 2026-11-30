import type {TraversalPosition} from './CharacterTraversalController';

export type DogoFind=TraversalPosition & {id:string;label:string;available:()=>boolean};
export type DogoNose=(dog:TraversalPosition,seen:ReadonlyMap<string,TraversalPosition>)=>DogoFind|null;
export const DOG_SCENT_RADIUS=9;
const calls=[0,.48,1.08,3.8,4.3,4.95];

/** Each find gets two short bouts of barking. Leave the area to rediscover it. */
export class DogoDiscovery{
  current:DogoFind|null=null;
  private seen=new Map<string,TraversalPosition>();
  private context='';
  private scanIn=0;
  private age=0;
  private next=0;
  update(dt:number,context:string,dog:TraversalPosition,nose?:DogoNose):boolean{
    if(context!==this.context){this.context=context;this.current=null;this.seen.clear();this.scanIn=0;}
    if(!nose){this.current=null;return false;}
    this.scanIn-=dt;
    if(this.current){
      const f=this.current;
      if(!f.available()||Math.hypot(dog.x-f.x,dog.z-f.z)>DOG_SCENT_RADIUS+3||Math.abs(f.y-dog.y)>3||this.age>6.8){
        this.current=null;this.scanIn=4;return false;
      }
    }else if(this.scanIn<=0){
      this.scanIn=.6;
      for(const [id,p] of this.seen)if(Math.hypot(dog.x-p.x,dog.z-p.z)>28)this.seen.delete(id);
      const f=nose(dog,this.seen);
      if(f){this.current=f;this.seen.set(f.id,{x:f.x,y:f.y,z:f.z});this.age=this.next=0;}
    }
    if(!this.current)return false;
    this.age+=dt;
    if(this.next<calls.length&&this.age>=calls[this.next]){this.next++;return true;}
    return false;
  }
}
