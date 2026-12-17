import { Color, type Graphics } from 'cc';
import type { Direction, Tile } from '../core/types';
import { RNG } from '../core/Dice';
import { HEDGE_DRAW_EDGE_BY_AXIAL, neighbor, type HexMap } from '../core/HexGrid';
import { europeanRoadSurfaceClearance, europeanRoadVariantIndex } from '../core/UrbanTerrain';
import { seasonalFoliageRGB, type EuropeanTerrainLook } from '../core/TerrainSeason';
import type { RuralBuilding } from '../core/RuralBuildings';
import type { OcclusionShape } from './UnitOcclusionRenderer';

export interface HexNoisePalette {
  softLight: Color;
  softDark: Color;
  gritLight: Color;
  gritDark: Color;
  gritMid: Color;
}

export interface FieldBrushPalette {
  strokeLight: Color;
  strokeDark: Color;
  strokeMid: Color;
  edgeShade: Color;
}

export interface MudOverlayPalette extends HexNoisePalette {
  smearLight: Color;
  smearDark: Color;
  edgeShade: Color;
}

/** 沿 pointy-top 六角形路径描点并闭合，供矢量底图叠加复用。 */
export function traceHexPathOn(g: Graphics, cx: number, cy: number, size: number): void {
  for (let i = 0; i < 6; i++) {
    const angle = (60 * i - 30) * Math.PI / 180;
    const x = cx + size * Math.cos(angle);
    const y = cy + size * Math.sin(angle);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.close();
}

export function drawFieldBrushOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  palette: FieldBrushPalette,
): void {
  const seedRaw =
    ((tile.pos.q | 0) * 374761393 + (tile.pos.r | 0) * 668265263 + 0x51f15eed) >>> 0;
  const rng = new RNG(seedRaw === 0 ? 1 : seedRaw);
  const innerR = size * 0.78;
  const strokes = rng.intRange(70, 96);

  g.lineWidth = Math.max(1, size * 0.016);
  for (let i = 0; i < strokes; i++) {
    const rPos = Math.sqrt(rng.next()) * innerR;
    const theta = rng.next() * Math.PI * 2;
    const px = cx + Math.cos(theta) * rPos;
    const py = cy + Math.sin(theta) * rPos;
    const len = size * (0.065 + rng.next() * 0.085);
    const a = -Math.PI / 2 + (rng.next() - 0.5) * 1.35;
    const dx = Math.cos(a) * len * 0.5;
    const dy = Math.sin(a) * len * 0.5;
    const roll = rng.next();
    g.strokeColor = roll < 0.32 ? palette.strokeLight : roll < 0.78 ? palette.strokeDark : palette.strokeMid;
    g.moveTo(px - dx, py - dy);
    g.lineTo(px + dx, py + dy);
    g.stroke();
  }

  g.strokeColor = palette.edgeShade;
  g.lineWidth = Math.max(2, size * 0.12);
  traceHexPathOn(g, cx, cy, size * 0.965);
  g.stroke();
  g.lineWidth = 1;
}

/** 通用「hex 颗粒纹理叠加」：在格内叠"软斑 + 颗粒"两层，按 axial 种子稳定不抖动。 */
export function drawHexNoiseOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  palette: HexNoisePalette,
  seedSalt: number,
): void {
  const seedRaw =
    ((tile.pos.q | 0) * 374761393 + (tile.pos.r | 0) * 668265263 + (seedSalt | 0)) >>> 0;
  const rng = new RNG(seedRaw === 0 ? 1 : seedRaw);
  const innerR = size * 0.82;

  const softN = rng.intRange(1, 2);
  for (let i = 0; i < softN; i++) {
    const col = rng.next() < 0.5 ? palette.softLight : palette.softDark;
    const r0 = size * (0.16 + rng.next() * 0.18);
    const rPosMax = Math.max(0, innerR - r0 * 0.3);
    const rPos = Math.sqrt(rng.next()) * rPosMax;
    const theta = rng.next() * Math.PI * 2;
    const px = cx + rPos * Math.cos(theta);
    const py = cy + rPos * Math.sin(theta);
    const segs = 24;
    g.fillColor = col;
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const rr = r0 * (0.92 + 0.16 * rng.next());
      const x = px + rr * Math.cos(a);
      const y = py + rr * Math.sin(a);
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.close();
    g.fill();
  }

  const noiseN = rng.intRange(12, 18);
  for (let i = 0; i < noiseN; i++) {
    const rr = 2.0 + rng.next() * 4.0;
    const rPosMax = Math.max(0, innerR - rr);
    const rPos = Math.sqrt(rng.next()) * rPosMax;
    const theta = rng.next() * Math.PI * 2;
    const px = cx + rPos * Math.cos(theta);
    const py = cy + rPos * Math.sin(theta);
    const v = rng.next();
    g.fillColor = v < 0.45 ? palette.gritLight : v < 0.85 ? palette.gritDark : palette.gritMid;
    g.circle(px, py, rr);
    g.fill();
  }
}

export function drawMudOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  palette: MudOverlayPalette,
): void {
  const seedRaw =
    ((tile.pos.q | 0) * 1103515245 + (tile.pos.r | 0) * 12345 + 0x2f6e2b1) >>> 0;
  const rng = new RNG(seedRaw === 0 ? 1 : seedRaw);
  const innerR = size * 0.76;

  drawHexNoiseOverlayVector(g, cx, cy, size, tile, palette, 0x12345678);

  g.lineWidth = 0;
  for (let i = 0; i < 7; i++) {
    const rPos = Math.sqrt(rng.next()) * innerR;
    const theta = rng.next() * Math.PI * 2;
    const px = cx + Math.cos(theta) * rPos;
    const py = cy + Math.sin(theta) * rPos;
    const rx = size * (0.12 + rng.next() * 0.15);
    const ry = size * (0.045 + rng.next() * 0.08);
    const a0 = rng.next() * Math.PI * 2;
    const segs = 18;
    g.fillColor = rng.next() < 0.55 ? palette.smearDark : palette.smearLight;
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const rr = 0.82 + rng.next() * 0.28;
      const lx = Math.cos(a) * rx * rr;
      const ly = Math.sin(a) * ry * rr;
      const x = px + lx * Math.cos(a0) - ly * Math.sin(a0);
      const y = py + lx * Math.sin(a0) + ly * Math.cos(a0);
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.close();
    g.fill();
  }

  g.lineWidth = Math.max(1, size * 0.018);
  for (let i = 0; i < 34; i++) {
    const rPos = Math.sqrt(rng.next()) * innerR;
    const theta = rng.next() * Math.PI * 2;
    const px = cx + Math.cos(theta) * rPos;
    const py = cy + Math.sin(theta) * rPos;
    const len = size * (0.05 + rng.next() * 0.13);
    const a = rng.next() * Math.PI * 2;
    const dx = Math.cos(a) * len * 0.5;
    const dy = Math.sin(a) * len * 0.5;
    g.strokeColor = rng.next() < 0.62 ? palette.smearLight : palette.smearDark;
    g.moveTo(px - dx, py - dy);
    g.lineTo(px + dx, py + dy);
    g.stroke();
  }

  g.strokeColor = palette.edgeShade;
  g.lineWidth = Math.max(3, size * 0.12);
  traceHexPathOn(g, cx, cy, size * 0.965);
  g.stroke();
  g.lineWidth = 1;
}

export function drawDeepWaterOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  strokeColor: Color,
): void {
  const seed = ((tile.pos.q | 0) * 92837111 + (tile.pos.r | 0) * 689287499 + 0x51f15e) >>> 0;
  const rng = new RNG(seed === 0 ? 1 : seed);
  g.lineWidth = 2;
  g.strokeColor = strokeColor;
  for (let i = 0; i < 11; i++) {
    const x = cx + (rng.next() * 2 - 1) * size * 0.62;
    const y = cy + (rng.next() * 2 - 1) * size * 0.68;
    const len = size * (0.12 + rng.next() * 0.22);
    g.moveTo(x - len * 0.5, y);
    g.bezierCurveTo(x - len * 0.15, y + size * 0.05, x + len * 0.15, y - size * 0.05, x + len * 0.5, y);
    g.stroke();
  }
  g.lineWidth = 2;
}

export function drawAirstripOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  roads: NonNullable<Tile['roads']>,
  tile: Tile,
  map: HexMap | undefined,
  fillColor: Color,
  outlineColor: Color,
): void {
  const dirs: number[] = [];
  for (let i = 0; i < 6; i++) if (roads[i]) dirs.push(i);
  if (dirs.length === 0) return;

  const axis = dirs.find((d) => roads[(d + 3) % 6]) ?? dirs[0]!;
  const axisKey = axis % 3;
  const sameAxisAirstripAt = (dir: number): boolean => {
    const n = map?.get(neighbor(tile.pos, dir as Direction));
    if (!n || n.terrain !== 'airstrip' || !n.roads) return false;
    const ndirs: number[] = [];
    for (let i = 0; i < 6; i++) if (n.roads[i]) ndirs.push(i);
    if (ndirs.length === 0) return false;
    const nAxis = ndirs.find((d) => n.roads![(d + 3) % 6]) ?? ndirs[0]!;
    return nAxis % 3 === axisKey;
  };
  const edgeMid = (ax: number): { mx: number; my: number } => {
    const edge = HEDGE_DRAW_EDGE_BY_AXIAL[ax];
    const a1 = (-30 + 60 * edge) * Math.PI / 180;
    const a2 = (-30 + 60 * (edge + 1)) * Math.PI / 180;
    const x0 = cx + size * Math.cos(a1);
    const y0 = cy + size * Math.sin(a1);
    const x1 = cx + size * Math.cos(a2);
    const y1 = cy + size * Math.sin(a2);
    return { mx: (x0 + x1) / 2, my: (y0 + y1) / 2 };
  };

  const a = edgeMid(axis);
  const b = edgeMid((axis + 3) % 6);
  const trimA = sameAxisAirstripAt(axis) ? 0 : 0.20;
  const trimB = sameAxisAirstripAt((axis + 3) % 6) ? 0 : 0.20;
  const ax = a.mx + (b.mx - a.mx) * trimA;
  const ay = a.my + (b.my - a.my) * trimA;
  const bx = b.mx + (a.mx - b.mx) * trimB;
  const by = b.my + (a.my - b.my) * trimB;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const halfW = size * 0.42;

  g.fillColor = fillColor;
  g.strokeColor = outlineColor;
  g.lineWidth = 1.5;
  g.moveTo(ax + nx * halfW, ay + ny * halfW);
  g.lineTo(bx + nx * halfW, by + ny * halfW);
  g.lineTo(bx - nx * halfW, by - ny * halfW);
  g.lineTo(ax - nx * halfW, ay - ny * halfW);
  g.close();
  g.fill();

  g.moveTo(ax + nx * halfW, ay + ny * halfW);
  g.lineTo(bx + nx * halfW, by + ny * halfW);
  g.moveTo(ax - nx * halfW, ay - ny * halfW);
  g.lineTo(bx - nx * halfW, by - ny * halfW);
  if (trimA > 0) {
    g.moveTo(ax + nx * halfW, ay + ny * halfW);
    g.lineTo(ax - nx * halfW, ay - ny * halfW);
  }
  if (trimB > 0) {
    g.moveTo(bx + nx * halfW, by + ny * halfW);
    g.lineTo(bx - nx * halfW, by - ny * halfW);
  }
  g.stroke();
}

export function drawBreakwaterEdgeVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  edgeIndex: number,
  q: number,
  r: number,
  usedKeys: Set<string>,
  palette: { dark: Color; mid: Color; light: Color },
): void {
  const a1 = (-30 + 60 * edgeIndex) * Math.PI / 180;
  const a2 = (-30 + 60 * (edgeIndex + 1)) * Math.PI / 180;
  const x0 = cx + size * Math.cos(a1);
  const y0 = cy + size * Math.sin(a1);
  const x1 = cx + size * Math.cos(a2);
  const y1 = cy + size * Math.sin(a2);
  const tx = x1 - x0;
  const ty = y1 - y0;
  const len = Math.hypot(tx, ty) || 1;
  const nx = -ty / len;
  const ny = tx / len;
  const seed = ((q | 0) * 73856093 + (r | 0) * 19349663 + edgeIndex * 83492791 + 0xbad011) >>> 0;
  const rng = new RNG(seed === 0 ? 1 : seed);
  for (let k = 0; k < 8; k++) {
    const f = (k + 0.5) / 8;
    const baseX = x0 + tx * f;
    const baseY = y0 + ty * f;
    const key = `${Math.round(baseX * 6)},${Math.round(baseY * 6)}`;
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    const px = baseX + nx * (size * (0.035 + rng.next() * 0.045));
    const py = baseY + ny * (size * (0.035 + rng.next() * 0.045));
    const rr = size * (0.035 + rng.next() * 0.025);
    const roll = rng.next();
    g.fillColor = roll < 0.35 ? palette.dark : roll < 0.78 ? palette.mid : palette.light;
    g.circle(px, py, rr);
    g.fill();
  }
}

export function drawHexOutlineVector(g: Graphics, cx: number, cy: number, size: number): void {
  traceHexPathOn(g, cx, cy, size);
  g.stroke();
}

export function drawSegmentedHexOutlineVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  fromT: number,
  toT: number,
): void {
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (-30 + 60 * i) * Math.PI / 180;
    points.push({
      x: cx + size * Math.cos(angle),
      y: cy + size * Math.sin(angle),
    });
  }
  for (let i = 0; i < 6; i++) {
    const a = points[i];
    const b = points[(i + 1) % 6];
    g.moveTo(a.x + (b.x - a.x) * fromT, a.y + (b.y - a.y) * fromT);
    g.lineTo(a.x + (b.x - a.x) * toT, a.y + (b.y - a.y) * toT);
  }
  g.stroke();
}

export function drawHexCornerBracketsVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  cornerLength: number,
): void {
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (-30 + 60 * i) * Math.PI / 180;
    points.push({
      x: cx + size * Math.cos(angle),
      y: cy + size * Math.sin(angle),
    });
  }
  for (let i = 0; i < 6; i++) {
    const prev = points[(i + 5) % 6];
    const corner = points[i];
    const next = points[(i + 1) % 6];
    g.moveTo(
      corner.x + (prev.x - corner.x) * cornerLength,
      corner.y + (prev.y - corner.y) * cornerLength,
    );
    g.lineTo(corner.x, corner.y);
    g.lineTo(
      corner.x + (next.x - corner.x) * cornerLength,
      corner.y + (next.y - corner.y) * cornerLength,
    );
  }
  g.stroke();
}

export interface BuildingOverlayPalette {
  roofPalette: readonly Color[];
  shadePalette: readonly Color[];
  ridgePalette: readonly Color[];
  winterRoof: Color;
  winterShade: Color;
  winterRidge: Color;
  ribStroke: Color;
  outline: Color;
}

export function drawBuildingOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  missionId: string,
  winter: boolean,
  palette: BuildingOverlayPalette,
  ruralBuildingsForTile: (tile: Tile) => readonly RuralBuilding[],
  occlusionShapes?: OcclusionShape[],
): void {
  const seedRaw =
    ((tile.pos.q | 0) * 374761393 + (tile.pos.r | 0) * 668265263 + 0x9e3779b9) >>> 0;
  const rng = new RNG(seedRaw === 0 ? 1 : seedRaw);
  const roads = tile.roads;
  const roadVariant = europeanRoadVariantIndex(tile.pos.q, tile.pos.r, missionId);
  const roadClearanceAt = (px: number, py: number): number => roads
    ? europeanRoadSurfaceClearance(
      roads, (px - cx) / size, (py - cy) / size, roadVariant,
    ) * size
    : Number.POSITIVE_INFINITY;

  const target = rng.intRange(2, 4);
  const buildingPadding = size * 0.02;
  const roadPadding = size * 0.05;
  const innerRadius = size * 0.866;

  type Building = {
    cx: number;
    cy: number;
    w: number;
    h: number;
    angle: number;
    r: number;
    colorIdx: number;
  };
  const placed: Building[] = [];
  const maxAttemptsPer = 120;

  for (let i = 0; !tile.railway && i < target; i++) {
    let placedThis = false;
    for (let attempt = 0; attempt < maxAttemptsPer; attempt++) {
      const w = size * (0.40 + rng.next() * 0.20);
      const h = size * (0.26 + rng.next() * 0.10);
      const halfDiag = Math.hypot(w, h) * 0.5;
      const rMax = Math.max(0, innerRadius - halfDiag);
      if (rMax <= 0) break;
      const rPos = Math.sqrt(rng.next()) * rMax;
      const theta = rng.next() * Math.PI * 2;
      const bx = cx + rPos * Math.cos(theta);
      const by = cy + rPos * Math.sin(theta);
      const angle = rng.next() * Math.PI * 2;

      let okOther = true;
      for (const o of placed) {
        if (Math.hypot(bx - o.cx, by - o.cy) < halfDiag + o.r + buildingPadding) {
          okOther = false;
          break;
        }
      }
      if (!okOther) continue;
      if (roadClearanceAt(bx, by) < halfDiag + roadPadding) continue;

      const colorIdx = rng.intRange(0, palette.roofPalette.length - 1);
      placed.push({ cx: bx, cy: by, w, h, angle, r: halfDiag, colorIdx });
      placedThis = true;
      break;
    }
    if (!placedThis) break;
  }

  if (!tile.railway && placed.length === 0) {
    const fallbackOffsets: Array<[number, number]> = [[0, 0]];
    for (const radius of [0.28, 0.42, 0.56, 0.68]) {
      for (let step = 0; step < 12; step++) {
        const angle = step * Math.PI / 6;
        fallbackOffsets.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
      }
    }
    for (const [widthScale, heightScale] of [[0.34, 0.24], [0.28, 0.20], [0.22, 0.16]]) {
      const w = size * widthScale;
      const h = size * heightScale;
      const halfDiag = Math.hypot(w, h) * 0.5;
      const rMax = Math.max(0, innerRadius - halfDiag);
      let best: [number, number] | null = null;
      let bestScore = Number.NEGATIVE_INFINITY;
      for (const off of fallbackOffsets) {
        const ox = off[0] * size;
        const oy = off[1] * size;
        if (Math.hypot(ox, oy) > rMax) continue;
        const score = roads ? roadClearanceAt(cx + ox, cy + oy) : -Math.hypot(ox, oy);
        if (score > bestScore) {
          bestScore = score;
          best = off;
        }
      }
      if (!best || (roads && bestScore < halfDiag + roadPadding)) continue;
      const colorIdx = (seedRaw >>> 3) % palette.roofPalette.length;
      placed.push({
        cx: cx + best[0] * size,
        cy: cy + best[1] * size,
        w,
        h,
        angle: (seedRaw % 6) * Math.PI / 6,
        r: halfDiag,
        colorIdx,
      });
      break;
    }
  }

  if (tile.railway) {
    for (const b of ruralBuildingsForTile(tile)) placed.push({
      cx: cx + b.x * size, cy: cy + b.y * size, w: b.width * size, h: b.height * size,
      angle: b.angle, r: Math.hypot(b.width, b.height) * size / 2, colorIdx: b.variant,
    });
  }

  for (const b of placed) {
    const cosA = Math.cos(b.angle);
    const sinA = Math.sin(b.angle);
    const hw = b.w * 0.5;
    const hh = b.h * 0.5;
    const rotate = (lx: number, ly: number): [number, number] => [
      b.cx + lx * cosA - ly * sinA,
      b.cy + lx * sinA + ly * cosA,
    ];
    const c0 = rotate(-hw, -hh);
    const c1 = rotate(hw, -hh);
    const c2 = rotate(hw, hh);
    const c3 = rotate(-hw, hh);
    occlusionShapes?.push({ polygon: [c0, c1, c2, c3] });

    g.fillColor = winter ? palette.winterRoof : palette.roofPalette[b.colorIdx];
    g.lineWidth = 0;
    g.moveTo(c0[0], c0[1]);
    g.lineTo(c1[0], c1[1]);
    g.lineTo(c2[0], c2[1]);
    g.lineTo(c3[0], c3[1]);
    g.close();
    g.fill();

    const cM0 = rotate(-hw, 0);
    const cM1 = rotate(hw, 0);
    g.fillColor = winter ? palette.winterShade : palette.shadePalette[b.colorIdx];
    g.moveTo(cM0[0], cM0[1]);
    g.lineTo(cM1[0], cM1[1]);
    g.lineTo(c2[0], c2[1]);
    g.lineTo(c3[0], c3[1]);
    g.close();
    g.fill();

    const ribGap = size * 0.075;
    const ribN = Math.max(3, Math.round(b.w / ribGap));
    g.strokeColor = palette.ribStroke;
    g.lineWidth = 0.6;
    for (let k = 1; k < ribN; k++) {
      const lx = -hw + (b.w * k) / ribN;
      const ra = rotate(lx, -hh);
      const rb = rotate(lx, hh);
      g.moveTo(ra[0], ra[1]);
      g.lineTo(rb[0], rb[1]);
      g.stroke();
    }

    g.strokeColor = palette.outline;
    g.lineWidth = 1.5;
    g.moveTo(c0[0], c0[1]);
    g.lineTo(c1[0], c1[1]);
    g.lineTo(c2[0], c2[1]);
    g.lineTo(c3[0], c3[1]);
    g.close();
    g.stroke();

    const ridgeA = rotate(-hw * 0.96, 0);
    const ridgeB = rotate(hw * 0.96, 0);
    g.strokeColor = winter ? palette.winterRidge : palette.ridgePalette[b.colorIdx];
    g.lineWidth = 1.5;
    g.moveTo(ridgeA[0], ridgeA[1]);
    g.lineTo(ridgeB[0], ridgeB[1]);
    g.stroke();
  }

  g.lineWidth = 2;
}

export interface BridgeOverlayPalette {
  plankOutline: Color;
  plankFill: Color;
  winterPlankFill: Color;
  roadFill: Color;
  winterRoadFill: Color;
  roadOutline: Color;
  winterRoadOutline: Color;
  railStroke: Color;
  plankSeam: Color;
}

export function drawBridgeOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  ends: [Direction, Direction],
  winter: boolean,
  palette: BridgeOverlayPalette,
): void {
  const mid = (axial: Direction): { x: number; y: number } => {
    const edge = HEDGE_DRAW_EDGE_BY_AXIAL[axial];
    const a1 = (-30 + 60 * edge) * Math.PI / 180;
    const a2 = (-30 + 60 * (edge + 1)) * Math.PI / 180;
    const x0 = cx + size * Math.cos(a1);
    const y0 = cy + size * Math.sin(a1);
    const x1 = cx + size * Math.cos(a2);
    const y1 = cy + size * Math.sin(a2);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  };
  const p0 = mid(ends[0]);
  const p1 = mid(ends[1]);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const bridgeHalfW = size * 0.26;
  const roadHalfW = size * 0.18;

  g.lineWidth = 1.5;
  g.strokeColor = palette.plankOutline;
  g.fillColor = winter ? palette.winterPlankFill : palette.plankFill;
  g.moveTo(p0.x + nx * bridgeHalfW, p0.y + ny * bridgeHalfW);
  g.lineTo(p1.x + nx * bridgeHalfW, p1.y + ny * bridgeHalfW);
  g.lineTo(p1.x - nx * bridgeHalfW, p1.y - ny * bridgeHalfW);
  g.lineTo(p0.x - nx * bridgeHalfW, p0.y - ny * bridgeHalfW);
  g.close();
  g.fill();
  g.stroke();

  g.fillColor = winter ? palette.winterRoadFill : palette.roadFill;
  g.strokeColor = winter ? palette.winterRoadOutline : palette.roadOutline;
  g.lineWidth = 1.2;
  g.moveTo(p0.x + nx * roadHalfW, p0.y + ny * roadHalfW);
  g.lineTo(p1.x + nx * roadHalfW, p1.y + ny * roadHalfW);
  g.lineTo(p1.x - nx * roadHalfW, p1.y - ny * roadHalfW);
  g.lineTo(p0.x - nx * roadHalfW, p0.y - ny * roadHalfW);
  g.close();
  g.fill();
  g.stroke();

  g.strokeColor = palette.railStroke;
  g.lineWidth = 2;
  const railOffset = bridgeHalfW + size * 0.055;
  g.moveTo(p0.x + nx * railOffset, p0.y + ny * railOffset);
  g.lineTo(p1.x + nx * railOffset, p1.y + ny * railOffset);
  g.stroke();
  g.moveTo(p0.x - nx * railOffset, p0.y - ny * railOffset);
  g.lineTo(p1.x - nx * railOffset, p1.y - ny * railOffset);
  g.stroke();

  g.strokeColor = palette.plankSeam;
  g.lineWidth = 1;
  const PLANKS = 5;
  for (let k = 1; k <= PLANKS; k++) {
    const f = k / (PLANKS + 1);
    const cxk = p0.x + dx * f;
    const cyk = p0.y + dy * f;
    g.moveTo(cxk + nx * bridgeHalfW, cyk + ny * bridgeHalfW);
    g.lineTo(cxk + nx * roadHalfW, cyk + ny * roadHalfW);
    g.moveTo(cxk - nx * roadHalfW, cyk - ny * roadHalfW);
    g.lineTo(cxk - nx * bridgeHalfW, cyk - ny * bridgeHalfW);
    g.stroke();
  }
  g.lineWidth = 2;
}

export function drawWaterBankOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  tile: Tile,
  map: HexMap,
  innerColor: Color,
  outerColor: Color,
): void {
  const totalDepth = size * 0.22;
  const outerRatio = 0.55;
  const outerDepth = totalDepth * outerRatio;

  type EdgeType = 'land' | 'water' | 'edge';
  const edgeType: EdgeType[] = [];
  for (let e = 0; e < 6; e++) {
    const ax = HEDGE_DRAW_EDGE_BY_AXIAL[e];
    const np = neighbor(tile.pos, ax as Direction);
    const n = map.get(np);
    if (!n) edgeType.push('edge');
    else if (n.terrain === 'water') edgeType.push('water');
    else edgeType.push('land');
  }
  if (!edgeType.includes('land')) return;

  const V: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (-30 + 60 * i) * Math.PI / 180;
    V.push({ x: cx + size * Math.cos(a), y: cy + size * Math.sin(a) });
  }
  const vToCenter = V.map((v) => {
    const ux = cx - v.x;
    const uy = cy - v.y;
    const l = Math.hypot(ux, uy) || 1;
    return { ux: ux / l, uy: uy / l };
  });
  const edgeDir: { ux: number; uy: number }[] = [];
  const edgeNorm: { ux: number; uy: number }[] = [];
  for (let e = 0; e < 6; e++) {
    const v0 = V[e];
    const v1 = V[(e + 1) % 6];
    const dx = v1.x - v0.x;
    const dy = v1.y - v0.y;
    const l = Math.hypot(dx, dy) || 1;
    edgeDir.push({ ux: dx / l, uy: dy / l });
    const mx = (v0.x + v1.x) * 0.5;
    const my = (v0.y + v1.y) * 0.5;
    const ux = cx - mx;
    const uy = cy - my;
    const ll = Math.hypot(ux, uy) || 1;
    edgeNorm.push({ ux: ux / ll, uy: uy / ll });
  }

  const patchLen = (d: number) => d / Math.sqrt(3);
  const stripPolygon = (e: number, d: number): { x: number; y: number }[] => {
    const va = V[e];
    const vb = V[(e + 1) % 6];
    const vbi = (e + 1) % 6;
    const ePrev = (e + 5) % 6;
    const eNext = (e + 1) % 6;
    const tA = edgeType[ePrev];
    const tB = edgeType[eNext];

    const vaPatch = tA === 'water'
      ? { x: va.x - edgeDir[ePrev].ux * patchLen(d), y: va.y - edgeDir[ePrev].uy * patchLen(d) }
      : va;
    const vbPatch = tB === 'water'
      ? { x: vb.x + edgeDir[eNext].ux * patchLen(d), y: vb.y + edgeDir[eNext].uy * patchLen(d) }
      : vb;

    const f = d / Math.cos(Math.PI / 6);
    const vaInner = (tA === 'edge' || tA === 'land')
      ? { x: va.x + edgeNorm[e].ux * d, y: va.y + edgeNorm[e].uy * d }
      : { x: va.x + vToCenter[e].ux * f, y: va.y + vToCenter[e].uy * f };
    const vbInner = (tB === 'edge' || tB === 'land')
      ? { x: vb.x + edgeNorm[e].ux * d, y: vb.y + edgeNorm[e].uy * d }
      : { x: vb.x + vToCenter[vbi].ux * f, y: vb.y + vToCenter[vbi].uy * f };

    return [vaPatch, va, vb, vbPatch, vbInner, vaInner];
  };

  g.lineWidth = 0;
  g.fillColor = innerColor;
  for (let e = 0; e < 6; e++) {
    if (edgeType[e] !== 'land') continue;
    const poly = stripPolygon(e, totalDepth);
    g.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) g.lineTo(poly[i].x, poly[i].y);
    g.close();
    g.fill();
  }
  g.fillColor = outerColor;
  for (let e = 0; e < 6; e++) {
    if (edgeType[e] !== 'land') continue;
    const poly = stripPolygon(e, outerDepth);
    g.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) g.lineTo(poly[i].x, poly[i].y);
    g.close();
    g.fill();
  }
}

export interface RoadOverlayPalette {
  pathFill: Color;
  pathOutline: Color;
  gritLight: Color;
  gritMid: Color;
  gritDark: Color;
}

export function drawRoadOverlayVector(
  g: Graphics,
  cx: number,
  cy: number,
  size: number,
  roads: NonNullable<Tile['roads']>,
  tile: Tile,
  palette: RoadOverlayPalette,
): void {
  const dirCount = roads.reduce((n, b) => n + (b ? 1 : 0), 0);
  if (dirCount === 0) return;

  const halfW = size * 0.18;
  const lineW = 1.5;
  const inset = lineW / 2;
  const innerHalf = Math.max(0, halfW - inset);
  const endR = dirCount === 1 ? halfW * 1.6 : halfW;
  const innerEndR = Math.max(0, endR - inset);

  const edgeMid = (ax: number): { mx: number; my: number } => {
    const edge = HEDGE_DRAW_EDGE_BY_AXIAL[ax];
    const a1 = (-30 + 60 * edge) * Math.PI / 180;
    const a2 = (-30 + 60 * (edge + 1)) * Math.PI / 180;
    const x0 = cx + size * Math.cos(a1);
    const y0 = cy + size * Math.sin(a1);
    const x1 = cx + size * Math.cos(a2);
    const y1 = cy + size * Math.sin(a2);
    return { mx: (x0 + x1) / 2, my: (y0 + y1) / 2 };
  };

  const through: number[] = [];
  const halves: number[] = [];
  for (let a = 0; a < 3; a++) {
    const fwd = !!roads[a];
    const bwd = !!roads[a + 3];
    if (fwd && bwd) through.push(a);
    else if (fwd) halves.push(a);
    else if (bwd) halves.push(a + 3);
  }

  const fillStrip = (
    pA: { mx: number; my: number },
    pB: { mx: number; my: number },
    w: number,
  ) => {
    const dx = pB.mx - pA.mx;
    const dy = pB.my - pA.my;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    g.moveTo(pA.mx + nx * w, pA.my + ny * w);
    g.lineTo(pB.mx + nx * w, pB.my + ny * w);
    g.lineTo(pB.mx - nx * w, pB.my - ny * w);
    g.lineTo(pA.mx - nx * w, pA.my - ny * w);
    g.close();
    g.fill();
  };

  g.fillColor = palette.pathFill;
  g.strokeColor = palette.pathOutline;

  g.lineWidth = 0;
  for (const a of through) fillStrip(edgeMid(a), edgeMid(a + 3), halfW);
  for (const ax of halves) fillStrip(edgeMid(ax), { mx: cx, my: cy }, halfW);
  if (halves.length > 0 || dirCount === 1) {
    g.circle(cx, cy, endR);
    g.fill();
  }

  g.lineWidth = lineW;
  for (const a of through) {
    const A = edgeMid(a);
    const B = edgeMid(a + 3);
    const dx = B.mx - A.mx;
    const dy = B.my - A.my;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    g.moveTo(A.mx + nx * halfW, A.my + ny * halfW);
    g.lineTo(B.mx + nx * halfW, B.my + ny * halfW);
    g.stroke();
    g.moveTo(A.mx - nx * halfW, A.my - ny * halfW);
    g.lineTo(B.mx - nx * halfW, B.my - ny * halfW);
    g.stroke();
  }
  for (const ax of halves) {
    const { mx, my } = edgeMid(ax);
    const dx = mx - cx;
    const dy = my - cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    g.moveTo(cx + nx * halfW, cy + ny * halfW);
    g.lineTo(mx + nx * halfW, my + ny * halfW);
    g.stroke();
    g.moveTo(cx - nx * halfW, cy - ny * halfW);
    g.lineTo(mx - nx * halfW, my - ny * halfW);
    g.stroke();
  }
  const needsHubStroke = dirCount === 1 || (through.length === 0 && halves.length >= 2);
  if (needsHubStroke) {
    g.circle(cx, cy, endR);
    g.stroke();
  }

  g.lineWidth = 0;
  for (const a of through) fillStrip(edgeMid(a), edgeMid(a + 3), innerHalf);
  for (const ax of halves) fillStrip(edgeMid(ax), { mx: cx, my: cy }, innerHalf);
  if (halves.length > 0 || dirCount === 1) {
    g.circle(cx, cy, innerEndR);
    g.fill();
  }

  const seed =
    ((tile.pos.q | 0) * 374761393 + (tile.pos.r | 0) * 668265263 + 0xcafebabe) >>> 0;
  const rng = new RNG(seed === 0 ? 1 : seed);
  const gritMargin = 2.0;
  const stripHalfForGrit = Math.max(0, innerHalf - gritMargin);
  const hubRForGrit = Math.max(0, innerEndR - gritMargin);

  const stripGrits = (
    pA: { mx: number; my: number },
    pB: { mx: number; my: number },
    count: number,
  ) => {
    const dx = pB.mx - pA.mx;
    const dy = pB.my - pA.my;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    for (let i = 0; i < count; i++) {
      const tt = 0.05 + rng.next() * 0.90;
      const ss = (rng.next() * 2 - 1) * stripHalfForGrit;
      const px = pA.mx + ux * tt * len + nx * ss;
      const py = pA.my + uy * tt * len + ny * ss;
      const v = rng.next();
      const col = v < 0.40 ? palette.gritLight : v < 0.85 ? palette.gritMid : palette.gritDark;
      const rr = 0.5 + rng.next() * 1.4;
      g.fillColor = col;
      g.circle(px, py, rr);
      g.fill();
    }
  };
  const hubGrits = (count: number) => {
    if (hubRForGrit <= 0) return;
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(rng.next()) * hubRForGrit;
      const a = rng.next() * Math.PI * 2;
      const px = cx + r * Math.cos(a);
      const py = cy + r * Math.sin(a);
      const v = rng.next();
      const col = v < 0.40 ? palette.gritLight : v < 0.85 ? palette.gritMid : palette.gritDark;
      const rr = 1.0 + rng.next() * 1.4;
      g.fillColor = col;
      g.circle(px, py, rr);
      g.fill();
    }
  };
  if (stripHalfForGrit > 0) {
    for (const a of through) stripGrits(edgeMid(a), edgeMid(a + 3), rng.intRange(14, 20));
    for (const ax of halves) stripGrits(edgeMid(ax), { mx: cx, my: cy }, rng.intRange(7, 11));
  }
  if (halves.length > 0 || dirCount === 1) hubGrits(rng.intRange(4, 8));

  g.lineWidth = 2;
}

export function drawEvacExitArrowVector(
  g: Graphics,
  center: { x: number; y: number },
  edgeCenter: { x: number; y: number },
  hexSize: number,
  fillColor: Color,
  strokeColor: Color,
) {
  let ux = edgeCenter.x - center.x;
  let uy = edgeCenter.y - center.y;
  const dEdge = Math.hypot(ux, uy);
  if (dEdge < 1e-6) return;
  ux /= dEdge;
  uy /= dEdge;
  const tx = -uy;
  const ty = ux;

  const lenScale = 1.5;
  const stemLen = hexSize * 0.07 * lenScale;
  const headLen = hexSize * 0.13 * lenScale;
  const headHalfW = hexSize * 0.11 * lenScale * 2;
  const sink = headLen * 0.32;

  const maxTip = dEdge * 0.86;
  const minTip = stemLen + headLen + hexSize * 0.02;
  if (maxTip < minTip) return;
  const tipDist = maxTip;
  const tipX = center.x + ux * tipDist;
  const tipY = center.y + uy * tipDist;
  const joinX = tipX - ux * headLen;
  const joinY = tipY - uy * headLen;
  const stemStartX = joinX - ux * stemLen;
  const stemStartY = joinY - uy * stemLen;
  const b1x = joinX + tx * headHalfW + ux * sink;
  const b1y = joinY + ty * headHalfW + uy * sink;
  const b2x = joinX - tx * headHalfW + ux * sink;
  const b2y = joinY - ty * headHalfW + uy * sink;

  g.strokeColor = strokeColor;
  g.fillColor = fillColor;

  g.lineWidth = 2.25 * lenScale;
  g.moveTo(stemStartX, stemStartY);
  g.lineTo(joinX, joinY);
  g.stroke();

  g.lineWidth = 1.35 * lenScale;
  g.moveTo(tipX, tipY);
  g.lineTo(b1x, b1y);
  g.lineTo(b2x, b2y);
  g.close();
  g.fill();
  g.stroke();

  g.lineWidth = 2;
}

export function drawShermanSpawnEntryArrowVector(
  g: Graphics,
  center: { x: number; y: number },
  edgeCenter: { x: number; y: number },
  hexSize: number,
  fillColor: Color,
  strokeColor: Color,
) {
  let ix = center.x - edgeCenter.x;
  let iy = center.y - edgeCenter.y;
  const ilen = Math.hypot(ix, iy);
  if (ilen < 1e-6) return;
  ix /= ilen;
  iy /= ilen;
  const tx = -iy;
  const ty = ix;

  const lenScale = 1.5;
  const stemLen = hexSize * 0.07 * lenScale;
  const headLen = hexSize * 0.13 * lenScale;
  const headHalfW = hexSize * 0.11 * lenScale * 2;
  const sink = headLen * 0.32;

  const sx = edgeCenter.x + ix * stemLen;
  const sy = edgeCenter.y + iy * stemLen;
  const tipX = sx + ix * headLen;
  const tipY = sy + iy * headLen;
  const b1x = sx + tx * headHalfW - ix * sink;
  const b1y = sy + ty * headHalfW - iy * sink;
  const b2x = sx - tx * headHalfW - ix * sink;
  const b2y = sy - ty * headHalfW - iy * sink;

  g.strokeColor = strokeColor;
  g.fillColor = fillColor;

  g.lineWidth = 2.25 * lenScale;
  g.moveTo(edgeCenter.x, edgeCenter.y);
  g.lineTo(sx, sy);
  g.stroke();

  g.lineWidth = 1.35 * lenScale;
  g.moveTo(tipX, tipY);
  g.lineTo(b1x, b1y);
  g.lineTo(b2x, b2y);
  g.close();
  g.fill();
  g.stroke();

  g.lineWidth = 2;
}

export function drawBareWinterBranchesVector(g: Graphics, x: number, y: number, r: number) {
  g.strokeColor = new Color(80, 70, 54, 255);
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9 + .18;
    const reach = r * (.78 + (i % 3) * .09);
    const bx = x + Math.cos(a) * reach, by = y + Math.sin(a) * reach;
    g.lineWidth = Math.max(.9, r * .1);
    g.moveTo(x, y); g.lineTo(bx, by); g.stroke();
    g.lineWidth = Math.max(.65, r * .055);
    for (const side of [-1, 1]) {
      const sx = x + (bx - x) * .52, sy = y + (by - y) * .52;
      g.moveTo(sx, sy);
      g.lineTo(sx + Math.cos(a + side * .65) * r * .43, sy + Math.sin(a + side * .65) * r * .43);
      g.stroke();
    }
  }
  g.lineWidth = 1;
}

export function drawOneTreeClumpVector(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  winter: boolean,
  look: EuropeanTerrainLook,
  forestShade: Color,
) {
  if (look === 'winter_bare') {
    drawBareWinterBranchesVector(g, x, y, r);
    return;
  }
  const foliage = seasonalFoliageRGB(look);
  const foliageColor = (i: number) => new Color(...foliage[i], 255);
  const sh = r * 0.42;
  g.lineWidth = 0;
  g.fillColor = forestShade;
  g.circle(x - sh, y - sh, r * 0.92);
  g.fill();
  g.fillColor = winter ? new Color(66, 47, 34, 255) : foliageColor(0);
  g.circle(x - r * 0.1, y + r * 0.06, r);
  g.fill();
  g.fillColor = winter ? new Color(102, 75, 52, 255) : foliageColor(1);
  g.circle(x + r * 0.2, y - r * 0.04, r * 0.8);
  g.fill();
  g.fillColor = winter ? new Color(145, 112, 78, 255) : foliageColor(2);
  g.circle(x, y, r * 0.52);
  g.fill();
  if (winter) {
    g.fillColor = new Color(235, 242, 244, 225);
    for (const fleck of [
      { ox: -0.24, oy: 0.28, scale: 0.09 },
      { ox: 0.08, oy: 0.31, scale: 0.07 },
      { ox: 0.28, oy: 0.12, scale: 0.08 },
    ]) {
      g.circle(x + r * fleck.ox, y + r * fleck.oy, r * fleck.scale);
      g.fill();
    }
  }
  g.lineWidth = 1;
}

export function drawHedgeTreeClumpVector(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  winter: boolean,
  look: EuropeanTerrainLook,
  hedgeShade: Color,
  rng?: RNG,
) {
  const local = rng ?? new RNG(1);
  if (look === 'winter_bare') {
    drawBareWinterBranchesVector(g, x, y, r);
    return;
  }
  const foliage = seasonalFoliageRGB(look);
  const foliageColor = (i: number) => new Color(...foliage[i], 255);
  const sh = r * 0.24;
  g.lineWidth = 0;
  g.fillColor = hedgeShade;
  g.circle(x - sh, y - sh, r * 0.92);
  g.fill();
  const blobs = 5 + Math.floor(local.next() * 3);
  for (let i = 0; i < blobs; i++) {
    const a = local.next() * Math.PI * 2;
    const d = r * local.next() * 0.52;
    const rr = r * (0.42 + local.next() * 0.32);
    const roll = local.next();
    g.fillColor = winter
      ? (roll < 0.32 ? new Color(61, 43, 31, 255) : roll < 0.68 ? new Color(91, 65, 45, 255) : new Color(126, 94, 64, 255))
      : foliageColor(roll < 0.32 ? 0 : roll < 0.68 ? 1 : 2);
    g.circle(x + Math.cos(a) * d, y + Math.sin(a) * d, rr);
    g.fill();
  }
  g.fillColor = winter ? new Color(160, 125, 86, 245) : foliageColor(3);
  g.circle(x - r * 0.16, y + r * 0.18, r * (0.18 + local.next() * 0.10));
  g.fill();
  if (winter && local.next() > 0.55) {
    g.fillColor = new Color(235, 242, 244, 220);
    g.circle(x - r * 0.20, y + r * 0.24, r * 0.07);
    g.fill();
    g.circle(x + r * 0.12, y + r * 0.28, r * 0.06);
    g.fill();
  }
  g.lineWidth = 1;
}
