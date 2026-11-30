import { Animation, AnimationGroup, Matrix, Quaternion, TransformNode, Vector3 } from '@babylonjs/core';

// Push off, lift the carpi, fold over the crest, then reach and absorb contact.
// The hind legs extend at takeoff and tuck later, as the forelegs reach down.
const frames=[0,5,10,15,21,27,30];
const jumpAngles:Record<string,readonly number[]>={
  Ant_0:[0,.08,.17,.16,.12,.05,0], Ant_1:[0,.42,.88,.89,.55,.16,0],
  Ant_2:[0,-1.25,-1.96,-2.04,-1.08,-.10,0], Ant_3:[0,-.17,-.32,-.32,-.16,0,0],
  Post_0:[0,-.62,-.81,-.51,.28,.48,0], Post_1:[0,-.15,-.18,.20,.67,.48,0],
  Post_2:[0,.20,.23,-.29,-1.28,-.86,0], Post_3:[0,-.06,-.12,-.16,.22,.12,0],
  Cuerpo:[0,.22,.25,.07,-.14,-.13,0], Cuello_1:[0,.03,-.15,-.24,-.23,-.08,0],
  Nuca:[0,-.02,-.09,-.13,-.11,-.04,0], Cola_1:[0,.06,.15,.20,.14,.06,0]
};

export function createHorseJumpClip(mountedIdle:AnimationGroup,root:TransformNode):AnimationGroup{
  const jump=new AnimationGroup('Salto',root.getScene());
  for(const {animation:source,target} of mountedIdle.targetedAnimations){
    const base=source.getKeys()[0].value;
    const angles=source.targetProperty==='rotationQuaternion'?
      jumpAngles[target.name.replace(/_(Izq|Der)_/,'_')]:undefined;
    const track=new Animation('salto-'+target.name,source.targetProperty,30,source.dataType);
    if(angles){
      // Each joint has different imported axes. Find its lateral hinge in its
      // own frame, including the handedness change on the glTF scene root.
      const local=root.computeWorldMatrix(true).multiply(Matrix.Invert(target.computeWorldMatrix(true)));
      const down=Vector3.TransformNormal(Vector3.Down(),local);
      const forward=Vector3.TransformNormal(Vector3.Forward(),local);
      const hinge=Vector3.Cross(down,forward).normalize();
      track.setKeys(angles.map((angle,i)=>({
        frame:frames[i]+(target.name.startsWith('Ant_Der')&&i>=3&&i<=5?.8:0),
        value:base.multiply(Quaternion.RotationAxis(hinge,angle))
      })));
    }else{
      track.setKeys([{frame:0,value:base},{frame:30,value:base}]);
    }
    jump.addTargetedAnimation(track,target);
  }
  return jump;
}
