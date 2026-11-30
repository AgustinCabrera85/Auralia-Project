import {
  Color3, MeshBuilder, StandardMaterial, TrailMesh, Vector3,
  type Mesh, type Scene, type TransformNode
} from '@babylonjs/core';
import type { Point } from '../domain/abilities/types';

export type LagoonAttack = 'left' | 'right' | 'grab';

/** Water carried on the claws, suction at the mouth and spray only on contact. */
export class LagoonMonsterAttackFX {
  private readonly water: StandardMaterial;
  private readonly foam: StandardMaterial;
  private readonly claws: { side: LagoonAttack; tip: TransformNode; trail: TrailMesh }[] = [];
  private readonly mouth: TransformNode;
  private readonly rings: Mesh[] = [];
  private readonly spray;
  private readonly impact = Vector3.Zero();
  private age = Infinity;
  private trailTime = 0;

  constructor(scene: Scene, nodes: readonly TransformNode[]) {
    const bone = (name: string) => {
      const node = nodes.find(node => node.name === name);
      if (!node) throw new Error('Falta el anclaje del efecto: ' + name);
      return node;
    };
    this.mouth = bone('Socket_Agua');
    this.water = new StandardMaterial('agua de las garras', scene);
    this.water.disableLighting = true;
    this.water.emissiveColor = new Color3(.23, .85, 1);
    this.water.alpha = .8;
    this.foam = new StandardMaterial('espuma de la laguna', scene);
    this.foam.disableLighting = true;
    this.foam.emissiveColor = new Color3(.7, 1, 1);
    for (const side of ['L', 'R']) {
      for (const digit of ['Indice', 'Medio', 'Anular']) {
        const tip = bone(digit + '_Garra.' + side);
        const trail = new TrailMesh('estela ' + tip.name, tip, scene, {
          diameter: .012, length: 11, segments: 11, sections: 4, autoStart: false
        });
        trail.material = this.water;
        trail.isPickable = false;
        trail.setEnabled(false);
        this.claws.push({side: side === 'L' ? 'left' : 'right', tip, trail});
      }
    }
    for (let i = 0; i < 3; i++) {
      const ring = MeshBuilder.CreateTorus('onda de succión ' + i, {
        diameter: 1, thickness: .055, tessellation: 36
      }, scene);
      ring.material = i === 1 ? this.foam : this.water;
      ring.isPickable = false;
      ring.setEnabled(false);
      this.rings.push(ring);
    }
    const drop = MeshBuilder.CreateIcoSphere('gota de impacto', {radius: .095, subdivisions: 1}, scene);
    drop.material = this.foam;
    drop.isPickable = false;
    this.spray = Array.from({length: 12}, (_, i) => {
      const mesh = i === 0 ? drop : drop.createInstance('gota ' + i);
      mesh.isPickable = false;
      mesh.setEnabled(false);
      const angle = i * 2.4, speed = 2.2 + i % 4;
      return {mesh, velocity: new Vector3(Math.sin(angle) * speed, 1.6 + i % 5, Math.cos(angle) * speed)};
    });
  }

  hit(player: Point, chestHeight: number): void {
    this.age = 0;
    this.impact.set(player.x, player.y + chestHeight, player.z);
  }

  update(dt: number, attack: LagoonAttack | undefined, phase: number, heading: number): void {
    this.trailTime += dt;
    const steps = Math.min(4, Math.floor(this.trailTime * 60));
    this.trailTime %= 1 / 60;
    for (const {side, tip, trail} of this.claws) {
      const show = side === attack && phase >= .24 && phase <= .73;
      if (show) {
        tip.computeWorldMatrix(true);
        if (!trail.isEnabled()) trail.reset();
        for (let i = 0; i < steps; i++) trail.update();
        trail.visibility = Math.min(1, (phase - .24) * 12, (.73 - phase) * 10);
      }
      trail.setEnabled(show);
    }
    const suction = attack === 'grab' && phase >= .22 && phase < .75;
    if (suction) this.mouth.computeWorldMatrix(true);
    for (const [i, ring] of this.rings.entries()) {
      ring.setEnabled(suction);
      if (!suction) continue;
      const t = ((phase - .22) * 3.8 + i / 3) % 1;
      const reach = (1 - t) * 3.4;
      ring.position.copyFrom(this.mouth.absolutePosition);
      ring.position.x += Math.sin(heading) * reach;
      ring.position.z += Math.cos(heading) * reach;
      ring.position.y -= .7 * reach;
      ring.rotation.set(Math.PI / 2 + .61, heading, 0);
      ring.scaling.setAll(.22 + (1 - t) * 1.65);
      ring.visibility = Math.sin(Math.PI * t) * Math.min(1, (.75 - phase) * 10, (phase - .22) * 15);
    }
    if (this.age === Infinity) return;
    this.age += dt;
    const active = this.age < .4;
    for (const {mesh, velocity} of this.spray) {
      mesh.setEnabled(active);
      if (!active) continue;
      velocity.scaleToRef(this.age, mesh.position);
      mesh.position.addInPlace(this.impact);
      mesh.position.y -= 6 * this.age * this.age;
      const size = 1 - this.age / .4;
      mesh.scaling.set(size, size * 1.8, size);
    }
    if (!active) this.age = Infinity;
  }

  reset(): void {
    for (const {trail} of this.claws) trail.setEnabled(false);
    for (const ring of this.rings) ring.setEnabled(false);
    for (const {mesh} of this.spray) mesh.setEnabled(false);
    this.age = Infinity;
    this.trailTime = 0;
  }

  dispose(): void {
    for (const {trail} of this.claws) trail.dispose();
    for (const ring of this.rings) ring.dispose();
    for (const {mesh} of [...this.spray].reverse()) mesh.dispose();
    this.water.dispose();
    this.foam.dispose();
  }
}
