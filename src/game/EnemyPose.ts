import { Quaternion, Vector3, type AnimationGroup, type TransformNode } from '@babylonjs/core';

/** Authored clips all key the same rig. Blend from the last displayed local pose,
 * including an unfinished blend when a strike or a recoil is interrupted. */
export class EnemyPose {
  private readonly joints;
  private capture = false;
  private duration = 0;
  private previous = false;

  constructor(nodes: readonly TransformNode[]) {
    this.joints = nodes.filter(node => node.rotationQuaternion).map(node => ({
      node, position: Vector3.Zero(), rotation: Quaternion.Identity(), scale: Vector3.One()
    }));
  }

  transition(duration: number): void {
    this.capture = this.previous;
    this.duration = this.previous ? duration : 0;
  }

  sample(group: AnimationGroup, seconds: number, loop: boolean): void {
    if (this.capture) {
      for (const joint of this.joints) {
        joint.position.copyFrom(joint.node.position);
        joint.rotation.copyFrom(joint.node.rotationQuaternion!);
        joint.scale.copyFrom(joint.node.scaling);
      }
      this.capture = false;
    }
    const length = group.getLength();
    const t = loop ? (seconds % length) / length : Math.min(1, seconds / length);
    const frame = group.from + (group.to - group.from) * t;
    // Copy the authored values. The GLB's first/last keys may be returned by reference.
    for (const {target, animation} of group.targetedAnimations) {
      target[animation.targetProperty].copyFrom(animation.evaluate(frame));
    }
    if (seconds < this.duration) {
      const u = seconds / this.duration, weight = u * u * (3 - 2 * u);
      for (const {node, position, rotation, scale} of this.joints) {
        Vector3.LerpToRef(position, node.position, weight, node.position);
        Quaternion.SlerpToRef(rotation, node.rotationQuaternion!, weight, node.rotationQuaternion!);
        Vector3.LerpToRef(scale, node.scaling, weight, node.scaling);
      }
    }
    this.previous = true;
  }

  reset(): void {
    this.previous = this.capture = false;
    this.duration = 0;
  }
}
