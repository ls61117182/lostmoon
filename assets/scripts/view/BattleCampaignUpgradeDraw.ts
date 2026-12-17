import { Color, Graphics, Node } from 'cc';
import type { CampaignUpgradeId } from '../core/CampaignUpgrade';

export function drawCampaignUpgradePanelVector(g: Graphics, w: number, h: number) {
  g.fillColor = new Color(20, 25, 19, 252);
  g.strokeColor = new Color(137, 123, 78, 255);
  g.lineWidth = 3;
  g.rect(-w / 2, -h / 2, w, h); g.fill(); g.stroke();
  g.strokeColor = new Color(212, 190, 120, 170);
  g.lineWidth = 1;
  g.rect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16); g.stroke();
  g.strokeColor = new Color(64, 67, 48, 255);
  g.rect(-w / 2 + 15, -h / 2 + 15, w - 30, h - 30); g.stroke();
  g.fillColor = new Color(184, 159, 88, 255);
  for (const [x, y] of [[-w / 2 + 18, -h / 2 + 18], [w / 2 - 18, -h / 2 + 18],
    [-w / 2 + 18, h / 2 - 18], [w / 2 - 18, h / 2 - 18]]) {
    g.circle(x, y, 4); g.fill();
  }
}

export function drawCampaignUpgradePlaqueVector(g: Graphics, w: number, h: number) {
  g.fillColor = new Color(42, 43, 32, 255);
  g.strokeColor = new Color(126, 112, 70, 255);
  g.lineWidth = 3;
  g.moveTo(-w / 2 + 26, -h / 2); g.lineTo(w / 2 - 26, -h / 2);
  g.lineTo(w / 2, -h / 2 + 22); g.lineTo(w / 2, h / 2 - 22);
  g.lineTo(w / 2 - 26, h / 2); g.lineTo(-w / 2 + 26, h / 2);
  g.lineTo(-w / 2, h / 2 - 22); g.lineTo(-w / 2, -h / 2 + 22); g.close();
  g.fill(); g.stroke();
  g.strokeColor = new Color(211, 185, 105, 125);
  g.lineWidth = 1;
  g.rect(-w / 2 + 12, -h / 2 + 10, w - 24, h - 20); g.stroke();
  g.fillColor = new Color(188, 160, 82, 255);
  g.circle(-w / 2 + 20, 0, 4); g.circle(w / 2 - 20, 0, 4); g.fill();
}

export function drawCampaignUpgradeFooterVector(g: Graphics, w: number, h: number) {
  g.fillColor = new Color(33, 35, 27, 255);
  g.strokeColor = new Color(112, 101, 67, 255);
  g.lineWidth = 2;
  g.rect(-w / 2, -h / 2, w, h); g.fill(); g.stroke();
  g.strokeColor = new Color(190, 168, 101, 90);
  g.lineWidth = 1;
  g.moveTo(-w / 2 + 12, h / 2 - 8); g.lineTo(w / 2 - 12, h / 2 - 8); g.stroke();
  g.moveTo(330, -h / 2 + 14); g.lineTo(330, h / 2 - 14); g.stroke();
}

export function redrawCampaignUpgradeConfirmButtonVector(node: Node, w: number, h: number) {
  const g = node.getComponent(Graphics);
  if (!g) return;
  g.clear();
  g.fillColor = new Color(125, 91, 39, 255);
  g.strokeColor = new Color(224, 192, 105, 255);
  g.lineWidth = 3;
  g.rect(-w / 2, -h / 2, w, h); g.fill(); g.stroke();
  g.strokeColor = new Color(245, 221, 150, 150);
  g.lineWidth = 1;
  g.rect(-w / 2 + 7, -h / 2 + 7, w - 14, h - 14); g.stroke();
  g.fillColor = new Color(236, 205, 116, 255);
  g.circle(-w / 2 + 12, 0, 3); g.circle(w / 2 - 12, 0, 3); g.fill();
}

export function drawCampaignUpgradeCardFrameVector(
  frame: Graphics,
  w: number,
  h: number,
  isSelected: boolean,
  visualStyle: 'selection' | 'transparent-detail',
) {
  frame.clear();
  if (visualStyle === 'transparent-detail') {
    // 选择页和详情页共用透明展示框；选中项只增强金色轮廓，不增加底色。
    if (isSelected) {
      frame.strokeColor = new Color(255, 190, 42, 70);
      frame.lineWidth = 12;
      frame.rect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6); frame.stroke();
    }
    frame.strokeColor = isSelected
      ? new Color(245, 184, 44, 255)
      : new Color(218, 195, 124, 190);
    frame.lineWidth = isSelected ? 4 : 2;
    frame.rect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2); frame.stroke();
    frame.strokeColor = new Color(235, 214, 151, 95);
    frame.lineWidth = 1;
    frame.rect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20); frame.stroke();
    const dividerY = -h * 0.105;
    frame.moveTo(-w / 2 + 28, dividerY); frame.lineTo(-18, dividerY);
    frame.moveTo(18, dividerY); frame.lineTo(w / 2 - 28, dividerY); frame.stroke();
    frame.fillColor = new Color(230, 205, 128, 220);
    frame.moveTo(0, dividerY + 9); frame.lineTo(5, dividerY + 3); frame.lineTo(12, dividerY + 3);
    frame.lineTo(7, dividerY - 2); frame.lineTo(9, dividerY - 10); frame.lineTo(0, dividerY - 5);
    frame.lineTo(-9, dividerY - 10); frame.lineTo(-7, dividerY - 2); frame.lineTo(-12, dividerY + 3);
    frame.lineTo(-5, dividerY + 3); frame.close(); frame.fill();
    return;
  }
  if (isSelected) {
    frame.strokeColor = new Color(255, 190, 42, 70);
    frame.lineWidth = 12;
    frame.rect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6); frame.stroke();
  }
  frame.fillColor = new Color(48, 45, 33, 255);
  frame.rect(-w / 2 - 5, -h / 2 - 6, w + 10, h + 10); frame.fill();
  frame.fillColor = new Color(218, 204, 158, 255);
  frame.rect(-w / 2, -h / 2, w, h); frame.fill();
  frame.fillColor = new Color(236, 224, 184, 65);
  frame.rect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20); frame.fill();
  frame.strokeColor = isSelected ? new Color(245, 184, 44, 255) : new Color(99, 83, 47, 255);
  frame.lineWidth = isSelected ? 5 : 3;
  frame.rect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2); frame.stroke();
  frame.strokeColor = new Color(91, 76, 42, 210);
  frame.lineWidth = 1;
  frame.rect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20); frame.stroke();
  const dividerY = -h * 0.105;
  frame.moveTo(-w / 2 + 28, dividerY); frame.lineTo(-18, dividerY); frame.stroke();
  frame.moveTo(18, dividerY); frame.lineTo(w / 2 - 28, dividerY); frame.stroke();
  frame.fillColor = new Color(97, 80, 40, 255);
  frame.moveTo(0, dividerY + 9); frame.lineTo(5, dividerY + 3); frame.lineTo(12, dividerY + 3);
  frame.lineTo(7, dividerY - 2); frame.lineTo(9, dividerY - 10); frame.lineTo(0, dividerY - 5);
  frame.lineTo(-9, dividerY - 10); frame.lineTo(-7, dividerY - 2); frame.lineTo(-12, dividerY + 3);
  frame.lineTo(-5, dividerY + 3); frame.close(); frame.fill();
  frame.fillColor = new Color(103, 87, 50, 255);
  for (const [rx, ry] of [[-w / 2 + 17, -h / 2 + 17], [w / 2 - 17, -h / 2 + 17],
    [-w / 2 + 17, h / 2 - 17], [w / 2 - 17, h / 2 - 17]]) {
    frame.circle(rx, ry, 3); frame.fill();
  }
}

export function drawCampaignUpgradeIconVector(g: Graphics, id: CampaignUpgradeId, r: number) {
  const dark = new Color(54, 53, 42, 255);
  const mid = new Color(100, 96, 70, 255);
  g.strokeColor = dark;
  g.fillColor = mid;
  g.lineWidth = Math.max(3, r * 0.07);
  if (id === 'chosen_reserve') {
    const gold = new Color(244, 203, 113);
    g.strokeColor = gold;
    g.lineWidth = Math.max(1.5, r * 0.075);
    g.fillColor = new Color(29, 49, 41);
    g.roundRect(-r * 0.56, -r * 0.29, r * 1.12, r * 1.12, r * 0.15);
    g.fill(); g.stroke();
    g.fillColor = new Color(249, 233, 186);
    for (const [x, y] of [[0,0],[-1,-1],[-1,1],[1,-1],[1,1]]) {
      g.circle(r * x * 0.29, r * (0.27 + y * 0.29), r * 0.093); g.fill();
    }
    g.fillColor = gold;
    g.moveTo(-r * 0.94, -r * 0.22); g.lineTo(-r * 0.62, -r * 0.52);
    g.lineTo(r * 0.62, -r * 0.52); g.lineTo(r * 0.94, -r * 0.22);
    g.lineTo(r * 0.83, -r * 0.85); g.lineTo(-r * 0.83, -r * 0.85); g.close(); g.fill();
  } else if (id === 'adjacent_move' || id === 'paired_refund') {
    const refund = id === 'paired_refund';
    const gold = new Color(244, 203, 113, 255);
    const ink = new Color(29, 49, 41, 255);
    const ivory = new Color(249, 233, 186, 255);
    for (const sign of [-1, 1]) {
      const x = sign * r * 0.53;
      g.fillColor = ink;
      g.strokeColor = refund && sign > 0 ? new Color(137, 235, 174) : gold;
      g.lineWidth = Math.max(1.5, r * 0.06);
      g.roundRect(x - r * 0.45, -r * 0.66, r * 0.90, r * 0.90, r * 0.13);
      g.fill(); g.stroke();
      g.fillColor = ivory;
      for (const i of !refund && sign < 0 ? [-1, 1] : [-1, 0, 1]) {
        g.circle(x + i * r * 0.20, r * (-0.21 + i * 0.20), r * 0.092); g.fill();
      }
    }
    g.fillColor = gold;
    if (refund) {
      g.strokeColor = gold;
      g.lineWidth = r * 0.105;
      g.moveTo(r * 0.58, r * 0.36);
      g.quadraticCurveTo(r * 0.58, r * 0.72, r * 0.22, r * 0.72);
      g.lineTo(-r * 0.32, r * 0.72); g.stroke();
      g.moveTo(-r * 0.68, r * 0.72); g.lineTo(-r * 0.2, r * 0.98);
      g.lineTo(-r * 0.2, r * 0.46); g.close(); g.fill();
      return;
    }
    g.moveTo(-r * 0.8, r * 0.45); g.lineTo(0, r * 0.95);
    g.lineTo(r * 0.8, r * 0.45); g.lineTo(0, r * 0.64); g.close(); g.fill();
  } else if (id === 'commander_cupola') {
    g.circle(0, -r * 0.15, r * 0.62); g.stroke();
    g.rect(-r * 0.20, r * 0.08, r * 0.40, r * 0.62); g.fill(); g.stroke();
    g.rect(-r * 0.62, r * 0.42, r * 1.24, r * 0.34); g.fill(); g.stroke();
  } else if (id === 'improved_optics') {
    g.circle(0, 0, r * 0.74); g.stroke();
    g.circle(0, 0, r * 0.24); g.stroke();
    g.moveTo(-r, 0); g.lineTo(r, 0); g.moveTo(0, -r); g.lineTo(0, r); g.stroke();
  } else if (id === 'wet_ammo_rack') {
    g.rect(-r * 0.80, -r * 0.70, r * 1.60, r * 1.40); g.stroke();
    for (let i = -2; i <= 2; i++) { g.rect(i * r * 0.27 - r * 0.08, -r * 0.52, r * 0.16, r * 1.04); g.fill(); }
  } else if (id === 'spall_liner') {
    g.moveTo(0, r); g.lineTo(r * 0.78, r * 0.48); g.lineTo(r * 0.60, -r * 0.58);
    g.lineTo(0, -r); g.lineTo(-r * 0.60, -r * 0.58); g.lineTo(-r * 0.78, r * 0.48); g.close(); g.stroke();
    g.moveTo(-r * 0.45, 0); g.lineTo(r * 0.45, 0); g.stroke();
  } else if (id === 'automatic_extinguisher') {
    g.roundRect(-r * 0.42, -r * 0.72, r * 0.84, r * 1.35, r * 0.18); g.fill(); g.stroke();
    g.rect(-r * 0.18, r * 0.63, r * 0.36, r * 0.25); g.fill();
    g.moveTo(r * 0.18, r * 0.78); g.lineTo(r * 0.72, r * 0.62); g.lineTo(r * 0.82, r * 0.22); g.stroke();
  } else if (id === 'side_skirts') {
    g.rect(-r * 0.95, -r * 0.52, r * 1.90, r * 1.04); g.stroke();
    for (let i = -2; i <= 2; i++) { g.moveTo(i * r * 0.36, -r * 0.50); g.lineTo(i * r * 0.36, r * 0.50); }
    g.stroke();
  } else if (id === 'wide_tracks') {
    g.roundRect(-r, -r * 0.58, r * 2, r * 1.16, r * 0.40); g.stroke();
    for (let i = -3; i <= 3; i++) { g.moveTo(i * r * 0.27, -r * 0.52); g.lineTo(i * r * 0.27, r * 0.52); }
    g.stroke();
    g.circle(-r * 0.48, 0, r * 0.27); g.circle(r * 0.48, 0, r * 0.27); g.stroke();
  } else if (id === 'improved_transmission') {
    g.circle(0, 0, r * 0.62); g.stroke();
    g.circle(0, 0, r * 0.22); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      g.moveTo(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62);
      g.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
    }
    g.stroke();
  } else if (id === 'smoke_launcher') {
    g.rect(-r * 0.82, -r * 0.62, r * 1.64, r * 0.42); g.fill(); g.stroke();
    g.circle(-r * 0.48, r * 0.32, r * 0.32); g.circle(0, r * 0.52, r * 0.40); g.circle(r * 0.52, r * 0.30, r * 0.34); g.stroke();
  } else {
    g.circle(-r * 0.55, 0, r * 0.35); g.circle(r * 0.55, 0, r * 0.35); g.stroke();
    g.moveTo(-r * 0.90, 0); g.bezierCurveTo(-r * 0.78, r, r * 0.78, r, r * 0.90, 0); g.stroke();
    g.rect(-r * 0.14, -r * 0.62, r * 0.28, r * 0.72); g.fill();
  }
}
