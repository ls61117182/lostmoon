import { Color, type Graphics } from 'cc';
import { clampMachineGunTracerTail } from './MachineGunBurstGeometry';
import { orderMachineGunBurstEndpointsByLateralOffset } from './MachineGunBurstOrder';
import {
  type TankExhaustParticle,
  tankExhaustParticleAlpha,
  tankExhaustParticleRadius,
} from './TankEngineExhaust';

export interface VfxHighExplosiveBlast {
  g: Graphics;
  x: number;
  y: number;
  t: number;
  dur: number;
  seed: number;
}

export interface VfxMuzzleFlash {
  g: Graphics;
  ux: number;
  uy: number;
  size: number;
}

export interface VfxMuzzleSmoke {
  g: Graphics;
  ux: number;
  uy: number;
  size: number;
  seed: number;
}

export interface VfxProjectileTrace {
  g: Graphics;
  phase: string;
  mode: string;
  shellType?: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  impactX: number;
  impactY: number;
  exitX: number;
  exitY: number;
  ux: number;
  uy: number;
  bounceUx: number;
  bounceUy: number;
  seed: number;
}

export interface VfxMachineGunBurst {
  g: Graphics;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  ux: number;
  uy: number;
  hit: boolean;
  seed: number;
}

export interface VfxInfantryBulletVolley {
  g: Graphics;
  ux: number;
  uy: number;
  lanes: ReadonlyArray<{ startX: number; startY: number; targetX: number; targetY: number }>;
}

export interface VfxInfantryRocketTrace {
  g: Graphics;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  impactX: number;
  impactY: number;
  ux: number;
  uy: number;
  bounceUx: number;
  bounceUy: number;
  t: number;
  flightDur: number;
  mode: string;
  seed: number;
}

export interface VfxSniperBulletTrace {
  g: Graphics;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  ux: number;
  uy: number;
}

export interface VfxStukaFlyover {
  fromX: number;
  toX: number;
  y: number;
  t: number;
  dur: number;
  cannonT: number;
  cannonSeed: number;
}

export function vfxSeededUnit(seed: number, index: number): number {
  let x = (seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 0xffffffff;
}

export function drawHighExplosiveBlastVfx(blast: VfxHighExplosiveBlast, hexSize: number): void {
  const g = blast.g;
  g.clear();
  const p = Math.min(1, blast.t / blast.dur);
  const burst = 1 - Math.pow(1 - Math.min(1, p / 0.28), 3);
  const fireFade = Math.pow(Math.max(0, 1 - p / 0.72), 1.4);
  const smokeFade = Math.sin(Math.min(1, p) * Math.PI) * Math.max(0, 1 - p * 0.35);
  const flashFade = Math.max(0, 1 - p / 0.16);
  const x = blast.x;
  const y = blast.y;
  const radius = hexSize * (0.13 + burst * 0.68);

  const smokeLobes = 8;
  for (let i = 0; i < smokeLobes; i++) {
    const angle = ((blast.seed + i * 47) % 360) * Math.PI / 180;
    const drift = radius * (0.25 + vfxSeededUnit(blast.seed, 30 + i) * 0.52);
    const lobeSize = radius * (0.25 + vfxSeededUnit(blast.seed, 50 + i) * 0.22);
    const rise = hexSize * p * (0.10 + vfxSeededUnit(blast.seed, 70 + i) * 0.22);
    const shade = 58 + Math.round(vfxSeededUnit(blast.seed, 90 + i) * 38);
    g.fillColor = new Color(shade + 24, shade + 14, shade, Math.round(145 * smokeFade));
    g.circle(x + Math.cos(angle) * drift, y + Math.sin(angle) * drift + rise, lobeSize);
    g.fill();
  }

  g.fillColor = new Color(255, 103, 20, Math.round(220 * fireFade));
  g.circle(x, y + radius * 0.08, radius * 0.72);
  g.fill();
  g.fillColor = new Color(255, 219, 65, Math.round(245 * fireFade));
  g.circle(x, y + radius * 0.14, radius * 0.43);
  g.fill();
  g.fillColor = new Color(255, 255, 232, Math.round(255 * flashFade));
  g.circle(x, y + radius * 0.12, radius * (0.18 + flashFade * 0.22));
  g.fill();

  const rays = 15;
  for (let i = 0; i < rays; i++) {
    const angle = ((blast.seed + i * 67) % 360) * Math.PI / 180;
    const random = 0.55 + vfxSeededUnit(blast.seed, 10 + i) * 0.70;
    const inner = radius * 0.38;
    const outer = radius * (1.05 + random * 0.65);
    g.strokeColor = i % 3 === 0
      ? new Color(255, 222, 94, Math.round(225 * fireFade))
      : new Color(82, 65, 45, Math.round(190 * smokeFade));
    g.lineWidth = Math.max(1.2, hexSize * 0.018);
    g.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
    g.lineTo(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer);
    g.stroke();
  }

  // A pale, rapidly expanding pressure ring is the HE silhouette at a glance.
  const shockProgress = 1 - Math.pow(1 - Math.min(1, p / 0.52), 2);
  const shockFade = Math.max(0, 1 - p / 0.66);
  g.strokeColor = new Color(255, 239, 181, Math.round(205 * shockFade));
  g.lineWidth = Math.max(1.5, hexSize * 0.025 * (1 - p * 0.45));
  g.circle(x, y, hexSize * (0.18 + shockProgress * 1.02));
  g.stroke();
}

export function drawMuzzleFlashVfx(f: VfxMuzzleFlash, p: number): void {
  const g = f.g;
  g.clear();
  const alpha = Math.max(0, Math.min(255, Math.round((1 - p) * 255)));
  const s = f.size * (1 + p * 0.85);
  const ux = f.ux;
  const uy = f.uy;
  const rx = uy;
  const ry = -ux;

  g.fillColor = new Color(255, 130, 36, Math.round(alpha * 0.68));
  g.moveTo(ux * s * 1.35, uy * s * 1.35);
  g.lineTo(-ux * s * 0.38 + rx * s * 0.48, -uy * s * 0.38 + ry * s * 0.48);
  g.lineTo(-ux * s * 0.16, -uy * s * 0.16);
  g.lineTo(-ux * s * 0.38 - rx * s * 0.48, -uy * s * 0.38 - ry * s * 0.48);
  g.close();
  g.fill();

  g.fillColor = new Color(255, 226, 90, Math.round(alpha * 0.86));
  g.moveTo(ux * s * 0.94, uy * s * 0.94);
  g.lineTo(-ux * s * 0.20 + rx * s * 0.28, -uy * s * 0.20 + ry * s * 0.28);
  g.lineTo(-ux * s * 0.20 - rx * s * 0.28, -uy * s * 0.20 - ry * s * 0.28);
  g.close();
  g.fill();

  g.fillColor = new Color(255, 255, 232, alpha);
  g.circle(ux * s * 0.16, uy * s * 0.16, s * 0.24);
  g.fill();
}

export function drawMuzzleSmokeVfx(smoke: VfxMuzzleSmoke, p: number): void {
  const g = smoke.g;
  g.clear();

  const ux = smoke.ux;
  const uy = smoke.uy;
  const rx = uy;
  const ry = -ux;
  const burst = 1 - Math.pow(1 - Math.min(1, p / 0.20), 3);
  const drift = 1 - Math.pow(1 - p, 2);
  const fade = p < 0.18 ? 1 : Math.pow(Math.max(0, 1 - (p - 0.18) / 0.82), 1.28);
  const baseAlpha = Math.round(176 * fade);

  if (p < 0.24) {
    const plumeAlpha = Math.round(116 * (1 - p / 0.24));
    const length = smoke.size * (0.72 + burst * 0.92);
    const width = smoke.size * (0.16 + burst * 0.18);
    g.fillColor = new Color(232, 231, 219, plumeAlpha);
    g.moveTo(-ux * smoke.size * 0.10 + rx * width, -uy * smoke.size * 0.10 + ry * width);
    g.lineTo(ux * length + rx * width * 0.42, uy * length + ry * width * 0.42);
    g.lineTo(ux * length - rx * width * 0.42, uy * length - ry * width * 0.42);
    g.lineTo(-ux * smoke.size * 0.10 - rx * width, -uy * smoke.size * 0.10 - ry * width);
    g.close();
    g.fill();
  }

  const puffCount = 6;
  for (let i = 0; i < puffCount; i++) {
    const forwardRand = vfxSeededUnit(smoke.seed, i * 5);
    const sideRand = vfxSeededUnit(smoke.seed, i * 5 + 1) - 0.5;
    const sizeRand = vfxSeededUnit(smoke.seed, i * 5 + 2);
    const riseRand = vfxSeededUnit(smoke.seed, i * 5 + 3);
    const shadeRand = vfxSeededUnit(smoke.seed, i * 5 + 4);
    const stagger = i / (puffCount - 1);
    const forward = smoke.size * (0.14 + stagger * 0.72 + forwardRand * 0.28) * (0.32 + drift * 1.12);
    const side = smoke.size * sideRand * (0.18 + drift * 0.72);
    const rise = smoke.size * (0.05 + riseRand * 0.18) * drift;
    const x = ux * forward + rx * side;
    const y = uy * forward + ry * side + rise;
    const radius = smoke.size * (0.17 + sizeRand * 0.10) * (0.70 + burst * 1.65 + p * 0.45);
    const shade = Math.round(178 + shadeRand * 22);

    g.fillColor = new Color(shade - 20, shade - 19, shade - 24, Math.round(baseAlpha * 0.34));
    g.circle(x + radius * 0.08, y - radius * 0.10, radius * 1.08);
    g.fill();
    g.fillColor = new Color(shade + 32, shade + 32, shade + 24, Math.round(baseAlpha * 0.68));
    g.circle(x, y, radius);
    g.fill();
    g.fillColor = new Color(248, 246, 232, Math.round(baseAlpha * 0.42));
    g.circle(x - radius * 0.24, y + radius * 0.26, radius * 0.55);
    g.fill();
  }
}

export function drawProjectileSparkVfx(
  g: Graphics,
  x: number,
  y: number,
  seed: number,
  p: number,
  hexSize: number,
): void {
  const alpha = Math.max(0, Math.round(255 * (1 - Math.min(1, p * 2.5))));
  if (alpha <= 0) return;
  const rays = 7;
  const base = hexSize * 0.28 * (1 + p * 0.5);
  for (let i = 0; i < rays; i++) {
    const a = ((seed + i * 53) % 360) * Math.PI / 180;
    const len = base * (0.35 + ((seed >>> (i % 8)) & 7) / 10);
    g.strokeColor = i % 2 === 0
      ? new Color(255, 238, 150, alpha)
      : new Color(255, 126, 36, Math.round(alpha * 0.78));
    g.lineWidth = Math.max(1, hexSize * 0.014);
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  g.fillColor = new Color(255, 248, 190, alpha);
  g.circle(x, y, Math.max(2, hexSize * 0.055));
  g.fill();
}

export function drawProjectilePenetrationVfx(
  g: Graphics,
  tr: VfxProjectileTrace,
  p: number,
  hexSize: number,
): void {
  const alpha = Math.max(0, Math.round(255 * (1 - p)));
  const sparkLength = hexSize * (0.20 + p * 0.30);
  const x = tr.impactX;
  const y = tr.impactY;
  const ux = tr.ux;
  const uy = tr.uy;
  const rx = uy;
  const ry = -ux;

  const rays = 9;
  for (let i = 0; i < rays; i++) {
    const spread = (vfxSeededUnit(tr.seed, 140 + i) - 0.5) * Math.PI * 1.25;
    const forward = -0.25 - vfxSeededUnit(tr.seed, 160 + i) * 0.75;
    const sx = ux * forward + rx * Math.sin(spread);
    const sy = uy * forward + ry * Math.sin(spread);
    const mag = Math.max(0.01, Math.hypot(sx, sy));
    const len = sparkLength * (0.45 + vfxSeededUnit(tr.seed, 180 + i) * 0.75);
    g.strokeColor = i % 3 === 0
      ? new Color(255, 250, 210, alpha)
      : new Color(255, 158, 48, Math.round(alpha * 0.82));
    g.lineWidth = Math.max(1, hexSize * (i % 3 === 0 ? 0.018 : 0.012));
    g.moveTo(x, y);
    g.lineTo(x + sx / mag * len, y + sy / mag * len);
    g.stroke();
  }

  g.strokeColor = new Color(255, 212, 112, Math.round(alpha * 0.55));
  g.lineWidth = Math.max(1, hexSize * 0.014);
  g.circle(x, y, hexSize * (0.10 + p * 0.19));
  g.stroke();
  g.fillColor = new Color(48, 42, 35, Math.round(alpha * 0.90));
  g.circle(x, y, Math.max(2.5, hexSize * 0.052));
  g.fill();
  g.fillColor = new Color(255, 250, 218, alpha);
  g.circle(x - ux * hexSize * 0.012, y - uy * hexSize * 0.012, Math.max(1.5, hexSize * 0.022));
  g.fill();
}

export function drawProjectileTraceVfx(tr: VfxProjectileTrace, p: number, hexSize: number): void {
  const g = tr.g;
  g.clear();
  if (tr.phase === 'impact') {
    drawProjectilePenetrationVfx(g, tr, p, hexSize);
    return;
  }
  if (tr.phase === 'overpenetration-hidden') {
    drawProjectileSparkVfx(g, tr.impactX, tr.impactY, tr.seed, p, hexSize);
    return;
  }

  const x = tr.startX + (tr.endX - tr.startX) * p;
  const y = tr.startY + (tr.endY - tr.startY) * p;
  const ux = tr.phase === 'ricochet' ? tr.bounceUx : tr.ux;
  const uy = tr.phase === 'ricochet' ? tr.bounceUy : tr.uy;
  const tracer = tr.shellType === 'ap' || tr.shellType === 'hvap' || tr.shellType === 'he' || tr.phase === 'ricochet';
  const he = tr.shellType === 'he';
  const baseTail = hexSize * (tr.phase === 'ricochet' ? 0.52 : tracer ? 0.72 : 0.09);
  const tail = tr.phase === 'overpenetration'
    ? Math.min(baseTail, Math.hypot(x - tr.startX, y - tr.startY))
    : baseTail;
  const alpha = tr.phase === 'ricochet'
    ? Math.round(235 * (1 - p))
    : tr.mode === 'miss'
      ? Math.round(240 * (1 - Math.max(0, p - 0.7) / 0.3))
      : 245;
  const rx = uy;
  const ry = -ux;
  const radius = tracer ? Math.max(1.6, hexSize * 0.026) : Math.max(1, hexSize * 0.018);

  if (tracer) {
    g.lineWidth = Math.max(2, hexSize * 0.045);
    g.strokeColor = he ? new Color(255, 92, 32, Math.max(0, alpha)) : new Color(255, 202, 58, Math.max(0, alpha));
    g.moveTo(x - ux * tail, y - uy * tail);
    g.lineTo(x, y);
    g.stroke();
    g.lineWidth = Math.max(1, hexSize * 0.02);
    g.strokeColor = he ? new Color(255, 151, 82, Math.max(0, Math.round(alpha * 0.95))) : new Color(255, 248, 170, Math.max(0, Math.round(alpha * 0.95)));
    g.moveTo(x - ux * tail * 0.52, y - uy * tail * 0.52);
    g.lineTo(x + ux * hexSize * 0.08, y + uy * hexSize * 0.08);
    g.stroke();
    g.fillColor = he ? new Color(255, 174, 103, Math.max(0, alpha)) : new Color(255, 250, 190, Math.max(0, alpha));
    g.circle(x, y, Math.max(2, hexSize * 0.045));
    g.fill();
  } else {
    g.lineWidth = radius;
    g.strokeColor = new Color(135, 137, 132, Math.round(alpha * 0.18));
    g.moveTo(x - ux * tail, y - uy * tail);
    g.lineTo(x, y);
    g.stroke();
    const halfLength = radius * 1.6;
    g.fillColor = new Color(79, 82, 77, alpha);
    g.moveTo(x + ux * halfLength, y + uy * halfLength);
    g.lineTo(x + rx * radius, y + ry * radius);
    g.lineTo(x - ux * halfLength, y - uy * halfLength);
    g.lineTo(x - rx * radius, y - ry * radius);
    g.close();
    g.fill();
    g.lineWidth = Math.max(0.6, radius * 0.45);
    g.strokeColor = new Color(171, 173, 164, Math.round(alpha * 0.65));
    g.moveTo(x - ux * radius, y - uy * radius);
    g.lineTo(x + ux * radius, y + uy * radius);
    g.stroke();
  }

  if (tr.phase === 'ricochet') {
    drawProjectileSparkVfx(g, tr.impactX, tr.impactY, tr.seed, p, hexSize);
    g.strokeColor = new Color(255, 226, 120, Math.max(0, Math.round(150 * (1 - p))));
    g.lineWidth = Math.max(1, hexSize * 0.018);
    g.moveTo(tr.impactX + rx * hexSize * 0.08, tr.impactY + ry * hexSize * 0.08);
    g.lineTo(tr.impactX - rx * hexSize * 0.08, tr.impactY - ry * hexSize * 0.08);
    g.stroke();
  }
  if (tr.phase === 'overpenetration') {
    drawProjectileSparkVfx(g, tr.exitX, tr.exitY, tr.seed, p * 0.72, hexSize);
    const jetFade = Math.max(0, 1 - p);
    g.strokeColor = new Color(255, 116, 38, Math.round(225 * jetFade));
    g.lineWidth = Math.max(2, hexSize * 0.03);
    for (let i = -1; i <= 1; i++) {
      const spread = i * hexSize * 0.055 * p;
      g.moveTo(x - ux * hexSize * 0.16 + rx * spread, y - uy * hexSize * 0.16 + ry * spread);
      g.lineTo(x + ux * hexSize * 0.12 + rx * spread, y + uy * hexSize * 0.12 + ry * spread);
      g.stroke();
    }
  }
}

export function drawMachineGunBurstVfx(b: VfxMachineGunBurst, p: number, hexSize: number): void {
  const g = b.g;
  g.clear();

  const dist = Math.hypot(b.targetX - b.startX, b.targetY - b.startY);
  if (dist <= 1) return;
  const nx = -b.uy;
  const ny = b.ux;
  const shots = 15;
  const maxScatterAngle = 7 * Math.PI / 180;
  const maxPerpByAngle = Math.tan(maxScatterAngle) * dist;
  const maxPerp = Math.min(hexSize * 0.42, maxPerpByAngle);
  const endpoints = orderMachineGunBurstEndpointsByLateralOffset(
    Array.from({ length: shots }, (_, shotIndex) => {
      const r0 = vfxSeededUnit(b.seed, shotIndex * 4 + 0);
      const r1 = vfxSeededUnit(b.seed, shotIndex * 4 + 1);
      const r2 = vfxSeededUnit(b.seed, shotIndex * 4 + 2);
      const r3 = vfxSeededUnit(b.seed, shotIndex * 4 + 3);
      const endPerp = (r0 - 0.5) * 2 * maxPerp;
      const endForward = (r3 - 0.5) * hexSize * 0.18;
      return {
        x: b.targetX + b.ux * endForward + nx * endPerp,
        y: b.targetY + b.uy * endForward + ny * endPerp,
        lateralOffset: endPerp,
        shotIndex,
        r1,
        r2,
        r3,
      };
    }),
  );

  for (let sequenceIndex = 0; sequenceIndex < endpoints.length; sequenceIndex++) {
    const endpoint = endpoints[sequenceIndex];
    const shotStart = sequenceIndex * 0.035;
    const shotP = (p - shotStart) / 0.36;
    if (shotP < 0 || shotP > 1) continue;

    const { x: endX, y: endY, r1, r2, r3 } = endpoint;
    const shotDx = endX - b.startX;
    const shotDy = endY - b.startY;
    const shotLen = Math.hypot(shotDx, shotDy) || 1;
    const shotUx = shotDx / shotLen;
    const shotUy = shotDy / shotLen;
    const travel = Math.min(1, shotP * 2.25);
    const headX = b.startX + shotDx * travel;
    const headY = b.startY + shotDy * travel;
    const tail = hexSize * (0.54 + r1 * 0.36);
    const distanceFromMuzzle = shotLen * travel;
    const glowTail = clampMachineGunTracerTail(tail * 1.08, distanceFromMuzzle);
    const coreTail = clampMachineGunTracerTail(tail, distanceFromMuzzle);
    const fade = Math.max(0, Math.min(1, (1 - shotP) / 0.55));
    const alpha = Math.round(255 * Math.min(1, shotP * 7) * fade);
    if (alpha <= 0) continue;

    g.lineWidth = Math.max(2.2, hexSize * 0.038);
    g.strokeColor = new Color(255, 186, 44, Math.round(alpha * 0.72));
    g.moveTo(headX - shotUx * glowTail, headY - shotUy * glowTail);
    g.lineTo(headX + shotUx * hexSize * 0.04, headY + shotUy * hexSize * 0.04);
    g.stroke();

    g.lineWidth = Math.max(1.4, hexSize * 0.022);
    g.strokeColor = new Color(255, 244, 150, alpha);
    g.moveTo(headX - shotUx * coreTail, headY - shotUy * coreTail);
    g.lineTo(headX, headY);
    g.stroke();

    if (travel > 0.9) {
      const dustP = Math.min(1, (travel - 0.9) / 0.1);
      const dustAlpha = Math.round((b.hit ? 210 : 165) * (1 - dustP) * fade);
      if (dustAlpha > 0) {
        const impactJitter = (r2 - 0.5) * hexSize * 0.08;
        const dustX = endX + nx * impactJitter + shotUx * hexSize * 0.08 * dustP;
        const dustY = endY + ny * impactJitter + shotUy * hexSize * 0.08 * dustP;
        g.fillColor = new Color(164, 136, 88, dustAlpha);
        g.circle(dustX, dustY, hexSize * (0.075 + dustP * 0.07));
        g.fill();

        g.strokeColor = new Color(255, 224, 120, Math.round(dustAlpha * 0.86));
        g.lineWidth = Math.max(1.2, hexSize * 0.014);
        const sparkLen = hexSize * (0.10 + r3 * 0.08) * (1 - dustP);
        g.moveTo(dustX - nx * sparkLen, dustY - ny * sparkLen);
        g.lineTo(dustX + nx * sparkLen, dustY + ny * sparkLen);
        g.stroke();
      }
    }
  }
}

export function drawInfantryBulletVolleyVfx(
  volley: VfxInfantryBulletVolley,
  p: number,
  hexSize: number,
): void {
  const g = volley.g;
  g.clear();

  for (let round = 0; round < 3; round++) {
    const roundP = (p - round * 0.13) / 0.74;
    if (roundP < 0 || roundP > 1) continue;
    const travel = Math.min(1, roundP * 1.55);
    const fade = Math.max(0, Math.min(1, (1 - roundP) / 0.32));
    const alpha = Math.round(255 * Math.min(1, roundP * 10) * fade);
    if (alpha <= 0) continue;

    for (const lane of volley.lanes) {
      const dx = lane.targetX - lane.startX;
      const dy = lane.targetY - lane.startY;
      const headX = lane.startX + dx * travel;
      const headY = lane.startY + dy * travel;
      const distanceFromMuzzle = Math.hypot(dx, dy) * travel;
      const tail = clampMachineGunTracerTail(hexSize * 0.44, distanceFromMuzzle);

      g.lineWidth = Math.max(2, hexSize * 0.032);
      g.strokeColor = new Color(255, 178, 38, Math.round(alpha * 0.68));
      g.moveTo(headX - volley.ux * tail * 1.15, headY - volley.uy * tail * 1.15);
      g.lineTo(headX + volley.ux * hexSize * 0.035, headY + volley.uy * hexSize * 0.035);
      g.stroke();

      g.lineWidth = Math.max(1.2, hexSize * 0.018);
      g.strokeColor = new Color(255, 246, 164, alpha);
      g.moveTo(headX - volley.ux * tail, headY - volley.uy * tail);
      g.lineTo(headX, headY);
      g.stroke();
    }
  }
}

export function drawInfantryRocketTraceVfx(trace: VfxInfantryRocketTrace, hexSize: number): void {
  const g = trace.g;
  g.clear();
  const launchAge = trace.t;
  const nx = -trace.uy;
  const ny = trace.ux;

  if (launchAge < 0.20) {
    const fade = 1 - launchAge / 0.20;
    const tubeBackX = trace.startX - trace.ux * hexSize * 0.28;
    const tubeBackY = trace.startY - trace.uy * hexSize * 0.28;
    g.lineWidth = Math.max(3, hexSize * 0.050);
    g.strokeColor = new Color(38, 42, 29, Math.round(245 * fade));
    g.moveTo(tubeBackX, tubeBackY);
    g.lineTo(trace.startX, trace.startY);
    g.stroke();
    g.lineWidth = Math.max(1.2, hexSize * 0.018);
    g.strokeColor = new Color(151, 144, 98, Math.round(230 * fade));
    g.moveTo(tubeBackX, tubeBackY);
    g.lineTo(trace.startX, trace.startY);
    g.stroke();

    const flash = Math.max(0, 1 - launchAge / 0.11);
    if (flash > 0) {
      g.fillColor = new Color(255, 247, 196, Math.round(255 * flash));
      g.circle(trace.startX + trace.ux * hexSize * 0.035, trace.startY + trace.uy * hexSize * 0.035, hexSize * (0.055 + flash * 0.045));
      g.fill();
      for (let i = 0; i < 5; i++) {
        const back = hexSize * (0.14 + i * 0.065);
        const spread = (vfxSeededUnit(trace.seed, 20 + i) - 0.5) * hexSize * 0.22 * (i / 4);
        const x = tubeBackX - trace.ux * back + nx * spread;
        const y = tubeBackY - trace.uy * back + ny * spread;
        g.fillColor = new Color(157, 143, 112, Math.round((150 - i * 16) * flash));
        g.circle(x, y, hexSize * (0.055 + i * 0.018));
        g.fill();
      }
    }
  }

  if (trace.t < trace.flightDur) {
    const launchDelay = 0.055;
    const travel = Math.max(0, Math.min(1, (trace.t - launchDelay) / Math.max(0.01, trace.flightDur - launchDelay)));
    if (travel <= 0) return;
    const headX = trace.startX + (trace.endX - trace.startX) * travel;
    const headY = trace.startY + (trace.endY - trace.startY) * travel;
    const travelled = Math.hypot(headX - trace.startX, headY - trace.startY);
    const smokeCount = 9;
    for (let i = 0; i < smokeCount; i++) {
      const alongP = (i + 0.35) / smokeCount;
      if (alongP > travel) continue;
      const ageBehindHead = travel - alongP;
      const alpha = Math.round(170 * Math.max(0, 1 - ageBehindHead * 1.65) * Math.min(1, alongP * 8));
      const jitter = (vfxSeededUnit(trace.seed, 40 + i) - 0.5) * hexSize * 0.075;
      const x = trace.startX + (trace.endX - trace.startX) * alongP + nx * jitter;
      const y = trace.startY + (trace.endY - trace.startY) * alongP + ny * jitter;
      g.fillColor = new Color(210, 207, 190, alpha);
      g.circle(x, y, hexSize * (0.045 + vfxSeededUnit(trace.seed, 60 + i) * 0.035));
      g.fill();
    }
    const body = Math.min(hexSize * 0.14, travelled);
    g.lineWidth = Math.max(3, hexSize * 0.040);
    g.strokeColor = new Color(44, 42, 31, 250);
    g.moveTo(headX - trace.ux * body, headY - trace.uy * body);
    g.lineTo(headX, headY);
    g.stroke();
    g.fillColor = new Color(255, 246, 188, 255);
    g.circle(headX, headY, Math.max(2, hexSize * 0.035));
    g.fill();
    return;
  }

  const impactAge = trace.t - trace.flightDur;
  const impactX = trace.mode === 'miss' ? trace.endX : trace.impactX;
  const impactY = trace.mode === 'miss' ? trace.endY : trace.impactY;
  if (trace.mode === 'miss') {
    const fade = Math.max(0, 1 - impactAge / 0.48);
    g.fillColor = new Color(121, 101, 72, Math.round(155 * fade));
    for (let i = 0; i < 5; i++) {
      const angle = vfxSeededUnit(trace.seed, 80 + i) * Math.PI * 2;
      const radius = hexSize * impactAge * (0.16 + i * 0.055);
      g.circle(impactX + Math.cos(angle) * radius, impactY + Math.sin(angle) * radius, hexSize * (0.065 + impactAge * 0.09));
      g.fill();
    }
    return;
  }

  const flashFade = Math.max(0, 1 - impactAge / 0.24);
  const coreRadius = hexSize * (0.075 + Math.min(impactAge, 0.18) * 0.28);
  if (flashFade > 0) {
    g.fillColor = new Color(255, 247, 198, Math.round(255 * flashFade));
    g.circle(impactX, impactY, coreRadius);
    g.fill();
    const rayCount = trace.mode === 'ricochet' ? 11 : 8;
    for (let i = 0; i < rayCount; i++) {
      const base = trace.mode === 'ricochet'
        ? Math.atan2(trace.bounceUy, trace.bounceUx) + (vfxSeededUnit(trace.seed, 100 + i) - 0.5) * 1.05
        : vfxSeededUnit(trace.seed, 100 + i) * Math.PI * 2;
      const length = hexSize * (0.12 + vfxSeededUnit(trace.seed, 120 + i) * 0.22) * flashFade;
      g.strokeColor = new Color(255, i % 2 ? 156 : 231, 64, Math.round(235 * flashFade));
      g.lineWidth = Math.max(1, hexSize * 0.015);
      g.moveTo(impactX, impactY);
      g.lineTo(impactX + Math.cos(base) * length, impactY + Math.sin(base) * length);
      g.stroke();
    }
  }

  if (trace.mode === 'ricochet' && impactAge < 0.28) {
    const travel = impactAge / 0.28;
    const x = impactX + trace.bounceUx * hexSize * 0.52 * travel;
    const y = impactY + trace.bounceUy * hexSize * 0.52 * travel;
    g.strokeColor = new Color(255, 174, 46, Math.round(230 * (1 - travel)));
    g.lineWidth = Math.max(2, hexSize * 0.025);
    g.moveTo(x - trace.bounceUx * hexSize * 0.14, y - trace.bounceUy * hexSize * 0.14);
    g.lineTo(x, y);
    g.stroke();
    return;
  }

  if (trace.mode === 'penetration') {
    const smokeFade = Math.max(0, 1 - impactAge / 0.58);
    if (smokeFade > 0) {
      g.fillColor = new Color(35, 31, 27, Math.round(145 * smokeFade));
      g.circle(impactX - trace.ux * hexSize * 0.03, impactY - trace.uy * hexSize * 0.03 + impactAge * hexSize * 0.12, hexSize * (0.08 + impactAge * 0.12));
      g.fill();
      g.fillColor = new Color(255, 112, 28, Math.round(210 * Math.max(0, 1 - impactAge / 0.30)));
      g.circle(impactX, impactY, hexSize * 0.055);
      g.fill();
    }
  }
}

export function drawSniperBulletTraceVfx(
  trace: VfxSniperBulletTrace,
  p: number,
  hexSize: number,
): void {
  const g = trace.g;
  g.clear();
  const flightEnd = 0.68;

  if (p < flightEnd) {
    const travel = p / flightEnd;
    const headX = trace.startX + (trace.targetX - trace.startX) * travel;
    const headY = trace.startY + (trace.targetY - trace.startY) * travel;
    const distanceFromMuzzle = Math.hypot(trace.targetX - trace.startX, trace.targetY - trace.startY) * travel;
    const tail = clampMachineGunTracerTail(hexSize * 0.72, distanceFromMuzzle);
    const alpha = Math.round(255 * Math.min(1, travel * 10));

    g.lineWidth = Math.max(2.6, hexSize * 0.042);
    g.strokeColor = new Color(255, 154, 28, Math.round(alpha * 0.72));
    g.moveTo(headX - trace.ux * tail * 1.18, headY - trace.uy * tail * 1.18);
    g.lineTo(headX + trace.ux * hexSize * 0.05, headY + trace.uy * hexSize * 0.05);
    g.stroke();
    g.lineWidth = Math.max(1.4, hexSize * 0.021);
    g.strokeColor = new Color(255, 250, 188, alpha);
    g.moveTo(headX - trace.ux * tail, headY - trace.uy * tail);
    g.lineTo(headX, headY);
    g.stroke();

    if (p < 0.12) {
      const flash = 1 - p / 0.12;
      g.fillColor = new Color(255, 230, 112, Math.round(230 * flash));
      g.circle(trace.startX, trace.startY, hexSize * (0.06 + flash * 0.05));
      g.fill();
    }
    return;
  }

  const impactP = (p - flightEnd) / (1 - flightEnd);
  const alpha = Math.round(255 * (1 - impactP));
  const nx = -trace.uy;
  const ny = trace.ux;
  g.fillColor = new Color(255, 238, 146, alpha);
  g.circle(trace.targetX, trace.targetY, hexSize * (0.055 + impactP * 0.09));
  g.fill();
  for (let i = 0; i < 6; i++) {
    const along = (i % 2 === 0 ? 1 : -1) * hexSize * (0.10 + impactP * 0.10);
    const side = (i - 2.5) * hexSize * 0.025;
    g.strokeColor = new Color(255, i % 2 === 0 ? 226 : 150, 66, alpha);
    g.lineWidth = Math.max(1, hexSize * 0.015);
    g.moveTo(trace.targetX, trace.targetY);
    g.lineTo(trace.targetX + trace.ux * along + nx * side, trace.targetY + trace.uy * along + ny * side);
    g.stroke();
  }
}

export function drawStukaCannonBurstVfx(
  g: Graphics,
  pass: VfxStukaFlyover,
  targetX: number,
  targetY: number,
  hexSize: number,
): void {
  g.clear();
  const cannonStartT = pass.t - pass.cannonT;
  const direction = pass.toX < pass.fromX ? -1 : 1;
  const shots = 8;
  const shotGap = 0.075;
  const flightDur = 0.12;

  for (let i = 0; i < shots; i++) {
    const shotStart = i * shotGap;
    const age = pass.cannonT - shotStart;
    if (age < 0 || age > 0.78) continue;
    const lateral = (vfxSeededUnit(pass.cannonSeed, i * 5) - 0.5) * hexSize * 0.52;
    const forward = (vfxSeededUnit(pass.cannonSeed, i * 5 + 1) - 0.5) * hexSize * 0.30;
    const impactX = targetX + lateral;
    const impactY = targetY + forward;
    const launchP = Math.max(0, Math.min(1, (cannonStartT + shotStart) / pass.dur));
    const launchX = pass.fromX + (pass.toX - pass.fromX) * launchP;
    const launchY = pass.y + (i % 2 === 0 ? -1 : 1) * hexSize * 0.13;

    if (age <= flightDur) {
      const travel = age / flightDur;
      const headX = launchX + (impactX - launchX) * travel;
      const headY = launchY + (impactY - launchY) * travel;
      const dx = impactX - launchX;
      const dy = impactY - launchY;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const tail = Math.min(hexSize * 0.7, len * 0.30);
      g.lineWidth = Math.max(2, hexSize * 0.035);
      g.strokeColor = new Color(255, 166, 36, 218);
      g.moveTo(headX - ux * tail, headY - uy * tail);
      g.lineTo(headX, headY);
      g.stroke();
      g.lineWidth = Math.max(1, hexSize * 0.016);
      g.strokeColor = new Color(255, 247, 176, 250);
      g.moveTo(headX - ux * tail * 0.62, headY - uy * tail * 0.62);
      g.lineTo(headX + ux * hexSize * 0.04, headY + uy * hexSize * 0.04);
      g.stroke();
      continue;
    }

    const impactAge = age - flightDur;
    const sparkFade = Math.max(0, 1 - impactAge / 0.24);
    const scorchFade = Math.max(0, 1 - impactAge / 0.66);
    const impactSize = hexSize * (0.12 + Math.min(impactAge, 0.16) * 0.42);
    if (scorchFade > 0) {
      g.fillColor = new Color(24, 20, 17, Math.round(75 * scorchFade));
      g.ellipse(impactX, impactY, impactSize * 1.45, impactSize * 0.70);
      g.fill();
    }
    if (sparkFade <= 0) continue;

    g.fillColor = new Color(255, 204, 62, Math.round(225 * sparkFade));
    g.circle(impactX, impactY, impactSize);
    g.fill();
    g.fillColor = new Color(255, 249, 204, Math.round(255 * sparkFade));
    g.circle(impactX, impactY, Math.max(1.5, impactSize * 0.42));
    g.fill();
    for (let ray = 0; ray < 6; ray++) {
      const angle = (ray * Math.PI * 2 / 6) + vfxSeededUnit(pass.cannonSeed, i * 11 + ray + 2) * 0.5;
      const length = impactSize * (1.8 + vfxSeededUnit(pass.cannonSeed, i * 13 + ray) * 1.5) * sparkFade;
      g.strokeColor = ray % 2 === 0
        ? new Color(255, 238, 142, Math.round(220 * sparkFade))
        : new Color(255, 104, 28, Math.round(185 * sparkFade));
      g.lineWidth = Math.max(1, hexSize * 0.012);
      g.moveTo(impactX, impactY);
      g.lineTo(impactX + Math.cos(angle) * length, impactY + Math.sin(angle) * length);
      g.stroke();
    }

    if (i % 3 === 1) {
      const ricochetLife = Math.max(0, 1 - impactAge / 0.32);
      const bounceAngle = direction > 0 ? -0.55 : Math.PI + 0.55;
      const bounceLen = hexSize * 0.60 * ricochetLife;
      g.strokeColor = new Color(255, 218, 104, Math.round(210 * ricochetLife));
      g.lineWidth = Math.max(1, hexSize * 0.018);
      g.moveTo(impactX, impactY);
      g.lineTo(impactX + Math.cos(bounceAngle) * bounceLen, impactY + Math.sin(bounceAngle) * bounceLen);
      g.stroke();
    }
  }

  if (pass.cannonT < 0.72) {
    const pulse = 0.5 + 0.5 * Math.sin(pass.cannonT * Math.PI * 22);
    g.strokeColor = new Color(255, 244, 202, Math.round(42 * pulse));
    g.lineWidth = Math.max(1, hexSize * 0.018);
    g.ellipse(targetX, targetY, hexSize * 0.40, hexSize * 0.25);
    g.stroke();
  }
}

export function drawStukaBlastVfx(
  g: Graphics,
  cx: number,
  cy: number,
  hexSize: number,
  progress: number,
) {
  g.clear();
  const p = Math.max(0, Math.min(1, progress));
  const expand = 1 - Math.pow(1 - p, 3);
  const flash = Math.max(0, 1 - p / 0.32);
  const fire = Math.max(0, 1 - Math.max(0, p - 0.08) / 0.72);
  const smokeIn = Math.min(1, Math.max(0, (p - 0.10) / 0.28));
  const smokeOut = Math.max(0, 1 - Math.max(0, p - 0.58) / 0.42);
  const smoke = smokeIn * smokeOut;
  const alpha = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  // Overall blast presentation remains at 180% of its base animated radius.
  const r = hexSize * (0.20 + expand * 0.48) * 1.8;

  // Ground dust and heavy brown-black smoke build behind the fireball.
  for (let i = 0; i < 20; i++) {
    const a = i * Math.PI * 2 / 20 + Math.sin(i * 7.31) * 0.10;
    const radial = r * (0.36 + smokeIn * 0.34 + (i % 4) * 0.035);
    const blobR = r * (0.105 + (i % 5) * 0.014 + smokeIn * 0.045);
    const x = cx + Math.cos(a) * radial;
    const y = cy + Math.sin(a) * radial;
    const shade = 38 + (i % 4) * 13;
    g.fillColor = new Color(
      shade + 22,
      Math.max(22, shade - 4),
      Math.max(14, shade - 16),
      alpha(205 * smoke),
    );
    g.circle(x, y, blobR);
    g.fill();
    g.fillColor = new Color(24, 22, 20, alpha(105 * smoke));
    g.circle(x + blobR * 0.18, y + blobR * 0.16, blobR * 0.68);
    g.fill();
  }

  // Fast incandescent jets and darker debris make the impact directional
  // and irregular instead of reading as a geometric sun icon.
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI * 2 / 24 + Math.sin(i * 4.73) * 0.075;
    const inner = r * (0.08 + (i % 3) * 0.018);
    const outer = r * (0.56 + (i % 5) * 0.09) * (0.72 + flash * 0.28);
    g.strokeColor = i % 3 === 0
      ? new Color(255, 248, 185, alpha(255 * fire))
      : new Color(255, 143 + (i % 4) * 18, 18, alpha(235 * fire));
    g.lineWidth = Math.max(2, r * (i % 4 === 0 ? 0.052 : 0.026));
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    g.stroke();
  }
  for (let i = 0; i < 11; i++) {
    const a = i * Math.PI * 2 / 11 + 0.19;
    const inner = r * 0.48;
    const outer = r * (0.76 + (i % 3) * 0.10);
    g.strokeColor = new Color(48, 32, 22, alpha(175 * smoke));
    g.lineWidth = Math.max(2, r * 0.025);
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    g.stroke();
  }

  // Overlapping lobes form an uneven orange-red fireball.
  for (let i = 0; i < 15; i++) {
    const a = i * Math.PI * 2 / 15 + Math.sin(i * 2.17) * 0.12;
    const radial = r * (0.20 + (i % 4) * 0.025);
    const blobR = r * (0.17 + (i % 3) * 0.025);
    const hot = i % 3 === 0;
    g.fillColor = hot
      ? new Color(255, 190, 35, alpha(238 * fire))
      : new Color(224, 66 + (i % 4) * 13, 15, alpha(220 * fire));
    g.circle(cx + Math.cos(a) * radial, cy + Math.sin(a) * radial, blobR);
    g.fill();
  }

  // White-hot center peaks immediately, then reveals the orange core.
  g.fillColor = new Color(255, 116, 16, alpha(235 * fire));
  g.circle(cx, cy, r * 0.31);
  g.fill();
  g.fillColor = new Color(255, 224, 82, alpha(250 * Math.max(fire, flash)));
  g.circle(cx, cy, r * (0.19 + flash * 0.07));
  g.fill();
  g.fillColor = new Color(255, 255, 238, alpha(255 * flash));
  g.circle(cx, cy, r * (0.10 + flash * 0.08));
  g.fill();
}

export function drawTankEngineExhaustVfx(
  g: Graphics,
  particles: readonly TankExhaustParticle[],
  drawBuckets: number[][],
  radiusCache: number[],
  bodyColors: readonly Color[],
  highlightColors: readonly Color[],
) {
  g.clear();
  for (const bucket of drawBuckets) bucket.length = 0;
  for (let particleIndex = 0; particleIndex < particles.length; particleIndex++) {
    const particle = particles[particleIndex]!;
    if (!particle.active) continue;
    const alpha = tankExhaustParticleAlpha(particle);
    if (alpha <= 0) continue;
    const radius = tankExhaustParticleRadius(particle);
    const progress = Math.max(0, Math.min(1, particle.age / particle.lifetime));
    const shade = Math.min(142, Math.round(particle.shade + progress * 54));
    const shadeBucket = Math.max(0, Math.min(3, Math.floor((shade - 69) / 19)));
    const alphaBucket = Math.max(0, Math.min(3, Math.floor((alpha - 1) / 32)));
    const bucketIndex = shadeBucket * 4 + alphaBucket;
    radiusCache[particleIndex] = radius;
    drawBuckets[bucketIndex]!.push(particleIndex);
  }

  for (let bucketIndex = 0; bucketIndex < drawBuckets.length; bucketIndex++) {
    const bucket = drawBuckets[bucketIndex]!;
    if (bucket.length === 0) continue;
    g.fillColor = bodyColors[bucketIndex]!;
    for (const particleIndex of bucket) {
      const particle = particles[particleIndex]!;
      g.circle(particle.x, particle.y, radiusCache[particleIndex]!);
    }
    g.fill();
  }
  for (let bucketIndex = 0; bucketIndex < drawBuckets.length; bucketIndex++) {
    const bucket = drawBuckets[bucketIndex]!;
    if (bucket.length === 0) continue;
    g.fillColor = highlightColors[bucketIndex]!;
    for (const particleIndex of bucket) {
      const particle = particles[particleIndex]!;
      const radius = radiusCache[particleIndex]!;
      g.circle(
        particle.x - radius * 0.20,
        particle.y + radius * 0.22,
        radius * 0.56,
      );
    }
    g.fill();
  }
}
