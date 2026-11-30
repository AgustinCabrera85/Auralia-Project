import { ArcRotateCameraPointersInput } from '@babylonjs/core';

/** Touch keeps its gestures; a mouse only turns the camera while captured. */
export class GameCameraPointersInput extends ArcRotateCameraPointersInput {
  constructor(private readonly mouseLookEnabled:()=>boolean){super();}

  override onTouch(point:Parameters<ArcRotateCameraPointersInput['onTouch']>[0],x:number,y:number):void{
    if(point?.type==='touch'||this.mouseLookEnabled())super.onTouch(point,x,y);
  }
}

type MouseActions={
  canCapture:()=>boolean;
  attack:()=>void;
  release:()=>void;
  error:()=>void;
};

/** The entry click captures the cursor; subsequent clicks are gameplay actions. */
export class GameMouseControls {
  private readonly document:Document;
  private requested=false;
  private active=false;
  private disposed=false;

  constructor(private readonly canvas:HTMLCanvasElement,private readonly actions:MouseActions){
    this.document=canvas.ownerDocument;
    this.document.addEventListener('pointerlockchange',this.onChange);
    this.document.addEventListener('pointerlockerror',this.onError);
    this.document.addEventListener('keydown',this.onKey,true);
  }

  get locked():boolean{return this.active&&this.document.pointerLockElement===this.canvas;}

  primaryAction():void{
    if(this.disposed||!this.actions.canCapture())return;
    if(this.locked){this.actions.attack();return;}
    if(this.requested)return;
    this.requested=true;
    this.canvas.focus({preventScroll:true});
    try{
      // Older browsers return void and report the result through document events.
      Promise.resolve(this.canvas.requestPointerLock()).then(()=>{
        if(this.disposed)this.release();
      },this.onError);
    }catch{this.onError();}
  }

  update():void{
    if(!this.actions.canCapture())this.release();
  }

  release():void{
    this.requested=false;
    const wasActive=this.active;
    this.active=false;
    if(this.document.pointerLockElement===this.canvas)this.document.exitPointerLock();
    if(wasActive)this.actions.release();
  }

  private readonly onKey=(event:KeyboardEvent)=>{
    if(event.key==='Escape')this.release();
  };

  private readonly onChange=()=>{
    const expected=this.requested||this.active;
    this.requested=false;
    if(this.document.pointerLockElement===this.canvas){
      if(expected&&!this.disposed&&this.actions.canCapture())this.active=true;
      else this.release(); // A panel or Esc may have cancelled an in-flight request.
    }else if(this.active){
      this.active=false;
      this.actions.release();
    }
  };

  private readonly onError=()=>{
    const report=this.requested&&!this.disposed;
    this.requested=false;
    if(report)this.actions.error();
  };

  dispose():void{
    this.disposed=true;
    this.release();
    this.document.removeEventListener('pointerlockchange',this.onChange);
    this.document.removeEventListener('pointerlockerror',this.onError);
    this.document.removeEventListener('keydown',this.onKey,true);
  }
}
