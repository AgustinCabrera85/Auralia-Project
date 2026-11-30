import { Scene, Texture } from '@babylonjs/core';

/** Both environments share Babylon's URL texture cache and mip chains. */
export function createLavaTextures(scene: Scene) {
  const load = (path: string) => {
    const texture = new Texture('/assets/terrain/' + path, scene);
    texture.wrapU = texture.wrapV = Texture.MIRROR_ADDRESSMODE;
    return texture;
  };
  const crust = load('crisol-basalt-blocks.webp');
  crust.gammaSpace = false;
  crust.hasAlpha = true;
  return { crust, flow: load('crisol-lava-flow.webp') };
}
