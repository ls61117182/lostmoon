import { Graphics, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import { tankVisualConfigOf, type SplitTankGeometryConfig, type SplitTankVisualConfig } from '../core/TankVisualDB';
import { directionTo, HEDGE_DRAW_EDGE_BY_AXIAL, neighbors, type HexMap } from '../core/HexGrid';
import type { SeawallSegment } from '../core/SeawallJunctions';
import type { Axial, Direction, Tile, Unit } from '../core/types';

type Point = { x: number; y: number };

export function tileInspectVisibleEdges(
  tile: Tile, map: Pick<HexMap, 'get'> | undefined, kind: 'hedges' | 'breakwaters',
): boolean[] {
  return neighbors(tile.pos).map((pos, edge) => {
    if (tile[kind]?.[edge]) return true;
    const opposite = directionTo(pos, tile.pos);
    return opposite !== null && !!map?.get(pos)?.[kind]?.[opposite];
  });
}

/** Include neighboring walls in junction detection without drawing their bodies. */
export function tileInspectNeighborSeawalls(
  tile: Tile, map: Pick<HexMap, 'get'> | undefined,
  center: Point, hexRadius: number, mapHexSize: number, project: (pos: Axial) => Point,
): SeawallSegment[] {
  if (!map) return [];
  const segments: SeawallSegment[] = [];
  const scale = hexRadius / mapHexSize;
  for (const pos of neighbors(tile.pos)) {
    const walls = map.get(pos)?.seawalls;
    if (!walls) continue;
    const origin = project(tile.pos);
    const adjacent = project(pos);
    const x = center.x + (adjacent.x - origin.x) * scale;
    const y = center.y + (adjacent.y - origin.y) * scale;
    for (let edge = 0; edge < 6; edge++) {
      if (!walls[edge]) continue;
      const angle = (-30 + 60 * HEDGE_DRAW_EDGE_BY_AXIAL[edge]) * Math.PI / 180;
      const endAngle = angle + Math.PI / 3;
      segments.push([
        x + hexRadius * Math.cos(angle), y + hexRadius * Math.sin(angle),
        x + hexRadius * Math.cos(endAngle), y + hexRadius * Math.sin(endAngle),
      ]);
    }
  }
  return segments;
}

export function tileInspectFacingAngle(facing: Direction | null): number {
  if (facing === null) return 180;
  const angle = (60 * HEDGE_DRAW_EDGE_BY_AXIAL[facing] * Math.PI) / 180;
  return Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI + 180;
}

export function tileInspectForwardVec(facing: Direction | null): { ux: number; uy: number } {
  const angle = (tileInspectFacingAngle(facing) - 180) * Math.PI / 180;
  return { ux: Math.cos(angle), uy: Math.sin(angle) };
}

export function addTileInspectSpriteNode(
  parent: Node, name: string, frame: SpriteFrame, width: number, height: number,
  x: number, y: number, angle?: number, anchor?: { x: number; y: number },
): void {
  const node = new Node(name);
  node.layer = parent.layer;
  const transform = node.addComponent(UITransform);
  const sprite = node.addComponent(Sprite);
  sprite.spriteFrame = frame;
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  transform.setContentSize(width, height);
  if (anchor) transform.setAnchorPoint(anchor.x, anchor.y);
  node.setPosition(x, y, 0);
  if (angle !== undefined) node.angle = angle;
  parent.addChild(node);
}

export function addTileInspectCustomSprite(
  parent: Node, frame: SpriteFrame, width: number, height: number,
  x: number, y: number, angle: number, anchorX = 0.5, anchorY = 0.5,
): void {
  addTileInspectSpriteNode(parent, 'TileInspectUnitSprite', frame, width, height, x, y, angle,
    { x: anchorX, y: anchorY });
}

export function addTileInspectFittedSprite(
  parent: Node,
  sf: SpriteFrame,
  dw: number,
  dh: number,
  fit: number,
  x = 0,
  y = 0,
  angle = 0,
) {
  const w = dw > 0 ? dw : sf.width;
  const h = dh > 0 ? dh : sf.height;
  const maxDim = Math.max(w, h) || 1;
  addTileInspectCustomSprite(parent, sf, (w / maxDim) * fit, (h / maxDim) * fit, x, y, angle);
}

export function addTileInspectTopDownTankSprite(
  parent: Node,
  u: Unit,
  sf: SpriteFrame,
  displayW: number,
  displayH: number,
  hexR: number,
) {
  const cfg = tankVisualConfigOf(u.kind);
  const w = displayW > 0 ? displayW : sf.width;
  const h = displayH > 0 ? displayH : sf.height;
  const fit = hexR * 1.8 * cfg.fitScale;
  const maxDim = Math.max(w, h) || 1;
  const tw0 = (w / maxDim) * fit;
  const th0 = (h / maxDim) * fit;
  const k = Math.sqrt(Math.max(1e-6, cfg.aspectRatioMul));
  const body = tileInspectForwardVec(u.facing);
  const offsetUnit = hexR * Math.sqrt(3);
  const f = cfg.offsetForward * offsetUnit;
  const r = cfg.offsetRight * offsetUnit;
  addTileInspectCustomSprite(
    parent,
    sf,
    tw0 * k,
    th0 / k,
    f * body.ux + r * body.uy,
    f * body.uy + r * (-body.ux),
    tileInspectFacingAngle(u.facing),
  );
}

export function addTileInspectSplitTank(
  parent: Node,
  u: Unit,
  hexR: number,
  hullFrame: SpriteFrame | null,
  turretFrame: SpriteFrame | null,
  cfg: SplitTankVisualConfig,
  { topTrim, turretTrim, pivot }: SplitTankGeometryConfig,
): boolean {
  if (!hullFrame || !turretFrame) return false;
  const body = tileInspectForwardVec(u.facing);
  const angle = tileInspectFacingAngle(u.facing);
  const fit = hexR * 1.8 * cfg.hullFitScale;
  const scale = fit / (Math.max(topTrim.w, topTrim.h) || 1);
  const offsetUnit = hexR * Math.sqrt(3);
  const f = cfg.hullOffsetForward * offsetUnit;
  const r = cfg.hullOffsetRight * offsetUnit;
  const baseX = f * body.ux + r * body.uy;
  const baseY = f * body.uy + r * (-body.ux);

  addTileInspectCustomSprite(
    parent,
    hullFrame,
    topTrim.w * scale,
    topTrim.h * scale,
    baseX,
    baseY,
    angle,
  );

  const turretScale = scale * cfg.turretScale;
  const turretF = cfg.turretOffsetForward * offsetUnit;
  const turretR = cfg.turretOffsetRight * offsetUnit;
  const pivotLocalX = (pivot.bodyX - (topTrim.x + topTrim.w / 2)) * scale;
  const pivotLocalY = ((topTrim.y + topTrim.h / 2) - pivot.bodyY) * scale;
  const bodyAngle = Math.atan2(body.uy, body.ux) + Math.PI;
  const cos = Math.cos(bodyAngle);
  const sin = Math.sin(bodyAngle);
  const anchorX = (pivot.spriteX - turretTrim.x) / turretTrim.w;
  const anchorY = 1 - ((pivot.spriteY - turretTrim.y) / turretTrim.h);
  addTileInspectCustomSprite(
    parent,
    turretFrame,
    turretTrim.w * turretScale,
    turretTrim.h * turretScale,
    baseX + pivotLocalX * cos - pivotLocalY * sin,
    baseY + pivotLocalX * sin + pivotLocalY * cos,
    angle,
    anchorX + turretF / (turretTrim.w * turretScale),
    anchorY - turretR / (turretTrim.h * turretScale),
  );
  return true;
}

interface TerrainPreviewLayers {
  ground: (parent: Node, hexY: number) => boolean;
  structures: (parent: Node, hexY: number) => void;
  overlay: (graphics: Graphics, hexY: number, hasBakedGround: boolean) => void;
  scenery: (parent: Node, hexY: number) => void;
}

function addPreviewContainer(parent: Node, name: string, width: number, height: number, x: number, y: number): Node {
  const node = new Node(name);
  node.layer = parent.layer;
  node.addComponent(UITransform).setContentSize(width, height);
  node.setPosition(x, y, 0);
  parent.addChild(node);
  return node;
}

export function mountTileInspectTerrainPreview(
  parent: Node, x: number, top: number, rotation: number, layers: TerrainPreviewLayers,
): Node {
  const width = 132;
  const height = 114;
  const hexY = 24;
  const captionParent = addPreviewContainer(parent, 'TilePreview', width, height, x, top - height / 2);
  // Only the artwork rotates about the hex center. The caption stays upright.
  const view = addPreviewContainer(captionParent, 'TilePreviewView', width, height, 0, hexY);
  view.angle = rotation === 90 ? 90 : 0;
  const artwork = addPreviewContainer(view, 'TilePreviewContent', width, height, 0, -hexY);
  const hasBakedGround = layers.ground(artwork, hexY);
  layers.structures(artwork, hexY);
  const overlay = addPreviewContainer(artwork, 'TilePreviewOverlay', width, height, 0, 0);
  layers.overlay(overlay.addComponent(Graphics), hexY, hasBakedGround);
  layers.scenery(artwork, hexY);
  return captionParent;
}

export function mountTileInspectUnitPreview(parent: Node, x: number, top: number, rotation: number): Node {
  const height = 92;
  const preview = addPreviewContainer(parent, 'UnitPreview', 116, height, x, top - height / 2);
  preview.angle = rotation === 90 ? 90 : 0;
  return preview;
}
