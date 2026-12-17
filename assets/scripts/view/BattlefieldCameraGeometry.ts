import { axialToPixel, offsetToAxial } from '../core/HexGrid';
import type { Axial } from '../core/types';

type Point = { x: number; y: number };
type PositionedTile = { pos: Axial };

export function battlefieldTileBoundsCenter(tiles: readonly PositionedTile[], hexSize: number): Point | null {
  if (tiles.length <= 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const t of tiles) {
    const p = axialToPixel(t.pos, hexSize);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function footprintSize(positions: readonly Axial[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pos of positions) {
    const p = axialToPixel(pos, 1);
    minX = Math.min(minX, p.x - Math.sqrt(3) / 2);
    maxX = Math.max(maxX, p.x + Math.sqrt(3) / 2);
    minY = Math.min(minY, p.y - 1);
    maxY = Math.max(maxY, p.y + 1);
  }
  return { width: maxX - minX, height: maxY - minY };
}

const standardBounds = (() => {
  const standard: Axial[] = [];
  const standardColumns: ReadonlyArray<readonly [number, number]> = [
    [2, 6], [1, 6], [1, 7], [0, 6], [1, 6], [1, 5],
  ];
  for (let row = 0; row < standardColumns.length; row++) {
    const [first, last] = standardColumns[row];
    for (let col = first; col <= last; col++) standard.push(offsetToAxial({ col, row }, 0));
  }
  return footprintSize(standard);
})();

/** Pan only the part of the current playable footprint beyond the standard board. */
export function battlefieldPanBounds(
  tiles: readonly PositionedTile[], hexSize: number, offset: Point, rotated: boolean, boardCenterY: number,
): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const center = battlefieldTileBoundsCenter(tiles, hexSize);
  if (!center) return null;
  const size = footprintSize(tiles.map(tile => tile.pos));
  const extraX = Math.max(0, size.width - (rotated ? standardBounds.height : standardBounds.width)) * hexSize / 2;
  const extraY = Math.max(0, size.height - (rotated ? standardBounds.width : standardBounds.height)) * hexSize / 2;
  if (extraX < 0.01 && extraY < 0.01) return null;
  const x = -center.x - offset.x;
  const y = center.y - offset.y + boardCenterY;
  return { minX: x - extraX, maxX: x + extraX, minY: y - extraY, maxY: y + extraY };
}

export function pickBattlefieldTile<T extends PositionedTile>(
  tiles: readonly T[], localPos: Point, hexSize: number, project: (pos: Axial) => Point,
): T | null {
  let target: T | null = null;
  let minDist = Infinity;
  for (const t of tiles) {
    const c = project(t.pos);
    const d = Math.hypot(c.x - localPos.x, c.y - localPos.y);
    if (d < minDist) {
      minDist = d;
      target = t;
    }
  }
  if (!target || minDist > hexSize) return null;
  const center = project(target.pos);
  const dx = Math.abs(localPos.x - center.x);
  const dy = Math.abs(localPos.y - center.y);
  // Pointy-top hex bounds prevent hovering empty corners outside the battlefield.
  if (dx > Math.sqrt(3) * hexSize / 2
      || dy + dx / Math.sqrt(3) > hexSize) return null;
  return target;
}

export function battlefieldScreenOffset(x: number, y: number, dx: number, dy: number, rotated: boolean): Point {
  return rotated
    ? { x: x + dy, y: y - dx }
    : { x: x + dx, y: y + dy };
}
