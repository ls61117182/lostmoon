import { Color, Graphics } from 'cc';
import type { DicePoint, RoundedDiceProjection } from './DiceRollGeometry';

/** The same closed rounded surface is used both in motion and after stopping. */
export function drawRoundedDieBodyVector(
  g: Graphics,
  projection: RoundedDiceProjection,
  fill: Color,
  border: Color,
  lineWidth: number,
  shadow: boolean,
) {
  const path = (points: DicePoint[], dx = 0, dy = 0) => {
    g.moveTo(points[0].x + dx, points[0].y + dy);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x + dx, points[i].y + dy);
    g.close();
  };
  if (shadow) {
    g.fillColor = new Color(0, 0, 0, 35);
    path(projection.outline, 1.5, -4);
    g.fill();
    g.fillColor = new Color(0, 0, 0, 65);
    path(projection.outline, .5, -2);
    g.fill();
  }
  // A solid silhouette under the mesh avoids hairline seams between patches.
  g.fillColor = fill;
  path(projection.outline);
  g.fill();
  for (const patch of projection.surface) {
    g.fillColor = new Color(
      Math.min(255, Math.round(fill.r * patch.shade)),
      Math.min(255, Math.round(fill.g * patch.shade)),
      Math.min(255, Math.round(fill.b * patch.shade)), fill.a);
    path(patch.corners);
    g.fill();
  }
  // Face-local coordinates keep the inset rim and chipped paint attached
  // to the same physical faces throughout a roll.
  for (const face of projection.faces) {
    const [a, b, , d] = face.corners;
    const at = (x: number, y: number): DicePoint => ({
      x: a.x + (b.x - a.x) * (x + 1) / 2 + (d.x - a.x) * (y + 1) / 2,
      y: a.y + (b.y - a.y) * (x + 1) / 2 + (d.y - a.y) * (y + 1) / 2,
    });
    const size = Math.hypot(b.x - a.x, b.y - a.y);
    const alpha = shadow ? 1 : .35;
    const rim: Array<[number, number]> = [
      [-.65, -.78], [.65, -.78], [.78, -.65], [.78, .65],
      [.65, .78], [-.65, .78], [-.78, .65], [-.78, -.65],
    ];
    // A recessed, clipped-corner face reads as painted equipment at 58 px.
    g.fillColor = new Color(12, 18, 12, Math.round(38 * alpha));
    path(rim.map(([x, y]) => at(x, y)));
    g.fill();
    g.strokeColor = new Color(202, 194, 151, Math.round(78 * alpha * face.depth));
    g.lineWidth = Math.max(.55, size * .012);
    path(rim.map(([x, y]) => at(x, y)));
    g.stroke();
    // Sparse edge chips: fixed marks rather than noisy per-frame randomness.
    g.strokeColor = new Color(209, 201, 164, Math.round(135 * alpha * face.shade));
    g.lineWidth = Math.max(.65, size * .016);
    for (const [x1, y1, x2, y2] of [
      [-.61, .87, -.38, .87], [-.86, .52, -.86, .37],
      [.49, -.86, .62, -.86], [.84, -.48, .84, -.59],
    ]) {
      const from = at(x1, y1), to = at(x2, y2);
      g.moveTo(from.x, from.y);
      g.lineTo(to.x, to.y);
      g.stroke();
    }
    // A small brass index is deliberately kept clear of the pip pattern.
    g.fillColor = new Color(184, 159, 95, Math.round(210 * alpha * face.shade));
    path([at(-.12, -.72), at(.12, -.72), at(.12, -.68), at(-.12, -.68)]);
    g.fill();
  }
  g.strokeColor = border;
  g.lineWidth = lineWidth > 2 ? 2.5 : 1.25;
  path(projection.outline);
  g.stroke();
}

/** Ivory inlays sit in dark drilled wells, with a small worn metal lip. */
export function drawInsetDiePipVector(g: Graphics, points: DicePoint[], color: Color) {
  const center = points.reduce((p, q) => ({ x: p.x + q.x / points.length, y: p.y + q.y / points.length }), { x: 0, y: 0 });
  const radius = Math.max(...points.map(p => Math.hypot(p.x - center.x, p.y - center.y)));
  const shape = (scale: number, dy: number) => {
    points.forEach((p, i) => {
      const x = center.x + (p.x - center.x) * scale;
      const y = center.y + (p.y - center.y) * scale + dy;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    });
    g.close();
    g.fill();
  };
  g.fillColor = new Color(12, 18, 14, color.a);
  shape(1.24, radius * .10);
  g.fillColor = new Color(190, 179, 141, Math.round(color.a * .48));
  shape(1.10, -radius * .12);
  g.fillColor = color;
  shape(.91, 0);
}

export function drawDiePipsVector(g: Graphics, pip: number, size: number, color: Color) {
  const p = Math.max(1, Math.min(6, Math.floor(pip)));
  const d = size * 0.24;
  const r = size * 0.069;
  const spots: Record<number, Array<[number, number]>> = {
    1: [[0, 0]],
    2: [[-d, d], [d, -d]],
    3: [[-d, d], [0, 0], [d, -d]],
    4: [[-d, d], [d, d], [-d, -d], [d, -d]],
    5: [[-d, d], [d, d], [0, 0], [-d, -d], [d, -d]],
    6: [[-d, d], [d, d], [-d, 0], [d, 0], [-d, -d], [d, -d]],
  };
  for (const [x, y] of spots[p]) {
    drawInsetDiePipVector(g, Array.from({ length: 16 }, (_, i) => {
      const angle = i * Math.PI / 8;
      return { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r };
    }), color);
  }
}
