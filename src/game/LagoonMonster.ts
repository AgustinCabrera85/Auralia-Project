import { TransformNode, type AnimationGroup, type AssetContainer, type Scene } from '@babylonjs/core';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader.js';
import { loadGpuAssetContainerAsync } from '../world/GpuAssets';
import { BRISALIA_SCALE } from '../world/brisaliaLayout';
import type { AbilityTargets } from '../domain/abilities/forestRoots';
import type { Point } from '../domain/abilities/types';
import type { TraversalWorld } from './CharacterTraversalController';
import type { CharacterShadows } from './CharacterShadows';
import { GroundFootPlacement } from './GroundFootPlacement';
import { EnemyPose } from './EnemyPose';
import { LagoonMonsterAttackFX, type LagoonAttack } from './LagoonMonsterAttackFX';

// In the shallows, just offshore from the map destination "Orilla del Lago de Nácar".
const HOME = { x: -211, z: 36 };
const MODEL = '/assets/characters/laguna/Monstruo_Laguna.glb';
const HEIGHT = 2.6 * BRISALIA_SCALE;
const REACH = HEIGHT * .55;
const HEALTH = 40;
const CLIPS = {
  idle: '01_Reposo_acecho', walk: '02_Caminar', run: '03_Correr',
  left: '04_Zarpazo_barrido_L', right: '05_Zarpazo_ascendente_R', grab: '06_Ataque_ventosa',
  float: '08_Flotar', swim: '09_Nadar', hurt: '14_Dano_retroceso', defeat: '15_Derrota'
} as const;
const ATTACKS = [CLIPS.left, CLIPS.right, CLIPS.grab];
const ONE_SHOTS = new Set<string>([...ATTACKS, CLIPS.hurt, CLIPS.defeat]);
const ATTACK_KIND = new Map<string, LagoonAttack>([[CLIPS.left,'left'],[CLIPS.right,'right'],[CLIPS.grab,'grab']]);
const LEG_CHAINS = [['Muslo.L','Tibia.L','Pie.L'], ['Muslo.R','Tibia.R','Pie.R']] as const;
const WORLD_ORIGIN = {x:0,z:0};

export class LagoonMonster {
  readonly root: TransformNode;
  private asset?: AssetContainer;
  private readonly clips = new Map<string, AnimationGroup>();
  private clip?: AnimationGroup;
  private feet?: GroundFootPlacement;
  private pose?: EnemyPose;
  private fx?: LagoonMonsterAttackFX;
  private retreating = false;
  private speed = 0;
  private elapsed = 0;
  private attackIndex = 0;
  private dealtHit = false;
  private cooldown = 0;
  private held = 0;
  private health = HEALTH;
  private loading = false;
  private retryDelay = 0;
  private active = false;
  threatened(p:{x:number;y:number;z:number}){
    return this.health>0&&this.root.isEnabled()&&Math.hypot(p.x-this.root.position.x,p.z-this.root.position.z)<24&&Math.abs(p.y-this.root.position.y)<8;
  }
  private disposed = false;
  private lastStrike = -1;
  private readonly unregister: () => void;

  constructor(private readonly scene: Scene, targets: AbilityTargets, private readonly shadows: CharacterShadows,
    private readonly notify: (message: string) => void,
    private readonly knockBack: (x: number, z: number) => void) {
    this.root = new TransformNode('Monstruo del Lago de Nácar', scene);
    this.root.setEnabled(false);
    this.root.position.set(HOME.x, 0, HOME.z);
    this.unregister = targets.register({
      id: 'monstruo-laguna', position: this.root.position, radius: HEIGHT * .24,
      valid: () => this.active && this.health > 0,
      receive: hit => {
        this.held = Math.max(this.held, hit.immobilize);
        this.hurt(hit.damage);
      }
    });
  }

  private async load(): Promise<void> {
    this.loading = true;
    let asset: AssetContainer | undefined;
    try {
      asset = await loadGpuAssetContainerAsync(MODEL, this.scene, {
        pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } }
      });
      if (this.disposed) return;
      const model = asset.meshes.find(mesh => mesh.name === '__root__');
      const body = asset.meshes.find(mesh => mesh.skeleton && mesh.getTotalVertices() > 0);
      if (!model || !body) throw new Error('Falta la malla animada del monstruo');
      body.computeWorldMatrix(true);
      const { minimumWorld, maximumWorld } = body.getBoundingInfo().boundingBox;
      const scale = HEIGHT / (maximumWorld.y - minimumWorld.y);
      if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Altura de modelo inválida');
      for (const name of Object.values(CLIPS)) {
        const group = asset.animationGroups.find(candidate => candidate.name === name);
        if (!group?.targetedAnimations.length) throw new Error('Falta la animación ' + name);
        this.clips.set(name, group);
      }
      model.scaling.scaleInPlace(scale);
      model.position.y -= minimumWorld.y * scale;
      for (const mesh of asset.meshes) mesh.isPickable = false;
      asset.addAllToScene();
      const support = new TransformNode('apoyo del monstruo', this.scene);
      support.parent = this.root;
      model.parent = support;
      this.feet = new GroundFootPlacement(this.scene, this.root, support, asset.transformNodes,
        LEG_CHAINS, HEIGHT * .18, {manual:true, plantRadius:HEIGHT * .12});
      this.pose = new EnemyPose(asset.transformNodes);
      this.fx = new LagoonMonsterAttackFX(this.scene, asset.transformNodes);
      this.shadows.add(this.root);
      this.asset = asset;
    } catch (error) {
      if (!this.disposed) {
        console.warn('[Monstruo de la laguna]', error);
        this.retryDelay = 15;
      }
    } finally {
      if (asset !== this.asset) asset?.dispose();
      this.loading = false;
    }
  }

  private play(name: string, restart = false): void {
    const next = this.clips.get(name)!;
    if (next === this.clip && !restart) return;
    this.clip = next;
    this.elapsed = 0;
    this.pose?.transition(name === CLIPS.hurt ? .13 : ATTACK_KIND.has(name) ? .18 : .28);
    if (ONE_SHOTS.has(name)) this.speed = 0;
  }

  private hurt(damage: number): void {
    if (!this.active || this.health <= 0) return;
    this.health = Math.max(0, this.health - damage);
    this.play(this.health === 0 ? CLIPS.defeat : CLIPS.hurt, true);
    this.notify(this.health > 0
      ? `Monstruo de la laguna · ${Math.ceil(this.health)}/${HEALTH}`
      : '¡Derrotaste al monstruo de la laguna!');
  }

  strike(serial: number, player: Point, heading: number, damage: number): void {
    if (!this.active || serial === this.lastStrike) return;
    this.lastStrike = serial;
    const p = this.root.position, dx = p.x - player.x, dz = p.z - player.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= REACH + .8 && Math.abs(player.y - p.y) < HEIGHT * .65 &&
      dx * Math.sin(heading) + dz * Math.cos(heading) >= distance * .25) this.hurt(damage);
  }

  update(dt: number, player: Point, exterior: boolean, paused: boolean, terrain: TraversalWorld): void {
    const homeDistance = Math.hypot(player.x - HOME.x, player.z - HOME.z);
    const p = this.root.position;
    if (!exterior || homeDistance > 110 || (this.health <= 0 && !this.clip)) {
      this.active = false;
      if (this.root.isEnabled()) {
        this.hide();
        p.set(HOME.x, 0, HOME.z);
      }
      return;
    }
    if (!this.asset) {
      this.retryDelay -= dt;
      if (!this.loading && this.retryDelay <= 0) void this.load();
      return;
    }
    if (!this.root.isEnabled()) {
      p.y = terrain.fallbackHeight(p.x, p.z);
      this.root.setEnabled(true);
      this.play(CLIPS.idle);
    }
    this.active = !paused && this.health > 0;
    if (paused) return;
    this.feet!.restore();
    const water = terrain.waterLevel?.(p.x, p.z);
    const afloat = water != null && water - terrain.fallbackHeight(p.x, p.z) > HEIGHT * .5;
    this.step(dt, player, homeDistance, terrain, afloat);
    if (!this.clip) return;
    const kind = ATTACK_KIND.get(this.clip.name);
    this.pose!.sample(this.clip, this.elapsed, !ONE_SHOTS.has(this.clip.name));
    this.feet!.update(dt, !afloat && this.clip.name !== CLIPS.swim && this.clip.name !== CLIPS.defeat, terrain, WORLD_ORIGIN);
    this.feet!.apply();
    this.fx!.update(dt, kind, this.elapsed / this.clip.getLength(), this.root.rotation.y);
  }

  private step(dt: number, player: Point, homeDistance: number, terrain: TraversalWorld, afloat: boolean): void {
    const p = this.root.position;
    const clip = this.clip!;
    const duration = clip.getLength();
    if (clip.name === CLIPS.defeat) {
      // Display the authored final pose for a frame before removing the defeated monster.
      if (this.elapsed >= duration) this.hide();
      else this.elapsed = Math.min(duration, this.elapsed + dt);
      return;
    }
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.held = Math.max(0, this.held - dt);
    const attacking = ATTACK_KIND.has(clip.name);
    const oneShot = attacking || clip.name === CLIPS.hurt;
    const fraction = oneShot ? Math.min(1, this.elapsed / duration) : (this.elapsed % duration) / duration;
    const dx = player.x - p.x, dz = player.z - p.z;
    const distance = Math.hypot(dx, dz);
    const level = Math.abs(player.y - p.y) < HEIGHT * .65;
    if (attacking && fraction >= .48 && !this.dealtHit) {
      this.dealtHit = true;
      const facing = dx * Math.sin(this.root.rotation.y) + dz * Math.cos(this.root.rotation.y);
      if (distance <= REACH + .6 && facing >= distance * .4 && level) {
        this.fx!.hit(player, 1.9);
        this.knockBack(Math.sin(this.root.rotation.y), Math.cos(this.root.rotation.y));
      }
    }
    if (oneShot && fraction < 1) return;
    if (oneShot) this.cooldown = .65;
    // The two thresholds keep Santi stepping along the boundary from repeatedly
    // reversing the monster. Turn along the shortest arc before walking home.
    if (homeDistance > 25) this.retreating = true;
    else if (homeDistance < 22) this.retreating = false;
    const chase = !this.retreating;
    const target = chase ? player : HOME;
    const tx = target.x - p.x, tz = target.z - p.z;
    const gap = Math.hypot(tx, tz);
    const travelling = gap > (chase ? REACH * .85 : .12);
    let alignment = 1;
    if (gap > .01 && (chase || travelling)) {
      const delta = Math.atan2(tx, tz) - this.root.rotation.y;
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      const limit = dt * (chase ? 4.6 : 3.1);
      const turn = Math.max(-limit, Math.min(limit, angle));
      this.root.rotation.y += turn;
      alignment = Math.cos(angle - turn);
    }
    if (chase && alignment > .86 && distance <= REACH && level && !this.cooldown && !this.held) {
      this.dealtHit = false;
      this.play(ATTACKS[this.attackIndex++ % ATTACKS.length]);
      return;
    }
    if (!this.held && travelling) {
      const pace = chase ? 5 : 2.5;
      this.speed += (pace - this.speed) * (1 - Math.exp(-5 * dt));
      const step = Math.min(gap, dt * this.speed * Math.max(0,alignment) ** 3);
      const x = p.x + step * Math.sin(this.root.rotation.y), z = p.z + step * Math.cos(this.root.rotation.y);
      const ground = terrain.fallbackHeight(x, z);
      const water = terrain.waterLevel?.(x, z) ?? -Infinity;
      const y = Math.max(ground, water - HEIGHT * .50);
      if (Number.isFinite(y) && Math.abs(y - p.y) < 1 && terrain.canMove(x, z, p.x, p.z, p.y)) {
        p.set(x, y, z);
        this.play(ground < water - HEIGHT * .5 ? CLIPS.swim : chase && this.speed * alignment > 3 ? CLIPS.run : CLIPS.walk);
        return;
      }
    }
    this.speed = 0;
    this.play(afloat ? CLIPS.float : CLIPS.idle);
  }

  private hide(): void {
    this.clip = undefined;
    this.root.setEnabled(false);
    this.pose?.reset();
    this.feet?.restore();
    this.feet?.clearSupport();
    this.fx?.reset();
    this.speed = 0;
    this.retreating = false;
  }

  reset(): void {
    this.hide();
    this.root.position.set(HOME.x, 0, HOME.z);
    this.active = false;
    this.health = HEALTH;
    this.cooldown = this.held = this.attackIndex = 0;
    this.lastStrike = -1;
  }

  dispose(): void {
    this.disposed = true;
    this.unregister();
    this.feet?.dispose();
    this.fx?.dispose();
    this.asset?.dispose();
    this.root.dispose();
  }
}
