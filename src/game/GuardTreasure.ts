import {Color3, MeshBuilder, StandardMaterial, TransformNode, type Scene} from '@babylonjs/core';

/** One reusable ironbound coffer for the guarded sites currently in range. */
export class GuardTreasure {
  readonly root:TransformNode;
  private readonly materials:StandardMaterial[];
  constructor(scene:Scene){
    this.root=new TransformNode('Cofre del guardián',scene);
    const paint=(name:string,color:string)=>{
      const material=new StandardMaterial(name,scene);
      material.diffuseColor=Color3.FromHexString(color);
      return material;
    };
    const wood=paint('Nogal del cofre','#754929'),iron=paint('Herrajes del cofre','#474c4c'),brass=paint('Cierre de latón','#dda959');
    this.materials=[wood,iron,brass];
    const box=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,material:StandardMaterial)=>{
      const mesh=MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},scene);
      mesh.parent=this.root;mesh.position.set(x,y,z);mesh.material=material;mesh.isPickable=false;
    };
    box('Arca',2.5,1.15,1.55,0,.62,0,wood);
    box('Tapa',2.62,.29,1.66,0,1.32,0,wood);
    for(const x of [-.88,.88]){
      box('Fleje',.15,1.48,1.59,x,.75,0,iron);
      box('Fleje de la tapa',.17,.09,1.69,x,1.49,0,iron);
    }
    box('Cerradura',.34,.38,.14,0,1.15,.85,brass);
    box('Cerradura posterior',.34,.38,.14,0,1.15,-.85,brass);
    this.root.setEnabled(false);
  }
  dispose(){this.root.dispose();for(const material of this.materials)material.dispose();}
}
