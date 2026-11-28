import { Container } from 'pixi.js';

/**
 * Fixed Z-ordered Art-Ready scene layers (docs/02-architecture.md).
 * Swapping placeholder shapes for animated sprites never changes layer order.
 */
export interface WorldLayers {
  /** World-space root affected by camera pan & zoom. */
  worldRoot: Container;
  groundLayer: Container;
  pathLayer: Container;
  resourceLayer: Container;
  structureLayer: Container;
  npcLayer: Container;
  vfxLayer: Container;
  /** Screen-space overlay for day/night atmospheric tint. */
  lightingLayer: Container;
}

export function createWorldLayers(stage: Container): WorldLayers {
  const worldRoot = new Container();
  worldRoot.label = 'worldRoot';

  const groundLayer = new Container();
  groundLayer.label = 'groundLayer';

  const pathLayer = new Container();
  pathLayer.label = 'pathLayer';

  const resourceLayer = new Container();
  resourceLayer.label = 'resourceLayer';

  const structureLayer = new Container();
  structureLayer.label = 'structureLayer';

  const npcLayer = new Container();
  npcLayer.label = 'npcLayer';
  npcLayer.sortableChildren = true;

  const vfxLayer = new Container();
  vfxLayer.label = 'vfxLayer';

  const lightingLayer = new Container();
  lightingLayer.label = 'lightingLayer';
  lightingLayer.eventMode = 'none';

  worldRoot.addChild(
    groundLayer,
    pathLayer,
    resourceLayer,
    structureLayer,
    npcLayer,
    vfxLayer
  );

  stage.addChild(worldRoot, lightingLayer);

  return {
    worldRoot,
    groundLayer,
    pathLayer,
    resourceLayer,
    structureLayer,
    npcLayer,
    vfxLayer,
    lightingLayer,
  };
}
