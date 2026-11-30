import { type AssetContainer, type Scene } from '@babylonjs/core';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader.js';
import { loadGpuAssetContainerAsync } from '../world/GpuAssets';
import { BoneSurfacePlugin } from './SkeletonEffects';

export class SkeletonModels {
  private readonly sources = new Map<string,Promise<AssetContainer>>();
  constructor(private readonly scene:Scene) {}

  get(file:string) {
    const cached=this.sources.get(file);
    if(cached)return cached;
    const loading=loadGpuAssetContainerAsync('/assets/characters/esqueletos/'+file+'.glb',this.scene,
      {pluginOptions:{gltf:{animationStartMode:GLTFLoaderAnimationStartMode.NONE}}})
      .then(source=>{
        for(const material of source.materials)new BoneSurfacePlugin(material);
        return source;
      });
    this.sources.set(file,loading);
    void loading.catch(()=>{if(this.sources.get(file)===loading)this.sources.delete(file);});
    return loading;
  }
  clear(){
    for(const source of this.sources.values())void source.then(assets=>assets.dispose(),()=>{});
    this.sources.clear();
  }
}
