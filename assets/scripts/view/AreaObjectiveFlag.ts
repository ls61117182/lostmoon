import { Color, Graphics, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment } from 'cc';
import type { AreaGoal } from '../core/types';
import { areaFlagLetter } from '../core/AreaObjectives';

export function areaFlagColor(slot: number) {
  return slot ? new Color(104, 225, 230) : new Color(255, 211, 102);
}

/** Origin is the foot of the pole. The flag itself has no input handlers. */
export function createAreaFlag(parent: Node, slot: number, bonus = slot !== 0, kind: AreaGoal['kind'] = 'reach'): Node {
  const flag = new Node('AreaFlag' + areaFlagLetter(slot));
  flag.layer = parent.layer;
  parent.addChild(flag);
  const g = flag.addComponent(Graphics);
  const ink = new Color(26, 29, 24);
  const cloth = areaFlagColor(+bonus);
  const shade = bonus ? new Color(26, 135, 148) : new Color(175, 105, 29);
  const polygon = (fill: Color, points: number[], border = 0) => {
    g.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
    g.close();
    g.fillColor = fill;
    g.fill();
    if (border) {
      g.strokeColor = ink;
      g.lineWidth = border;
      g.stroke();
    }
  };
  if (kind === 'protect' || kind === 'escort' || kind === 'loss_limit') {
    polygon(cloth, [16, 46, 36, 39, 33, 17, 26, 8, 16, 2, 6, 8, -1, 17, -4, 39], 3);
    polygon(shade, [16, 6, 29, 17, 32, 35, 16, 41]);
  } else if (kind === 'survive' || kind === 'finish_by') {
    polygon(cloth, [-2, 43, 34, 43, 33, 35, 22, 23, 33, 11, 34, 3, -2, 3, -1, 11, 10, 23, -1, 35], 3);
    polygon(shade, [4, 39, 28, 39, 16, 25]);
    return flag;
  } else if (kind.startsWith('destroy_')) {
    g.fillColor = ink;
    g.circle(16, 23, 20); g.fill();
    g.strokeColor = cloth;
    g.lineWidth = 3;
    g.circle(16, 23, 16); g.stroke();
    for (const sign of [-1, 1]) {
      g.moveTo(16 + sign * 13, 23); g.lineTo(16 + sign * 24, 23); g.stroke();
      g.moveTo(16, 23 + sign * 13); g.lineTo(16, 23 + sign * 24); g.stroke();
    }
  } else {
    g.fillColor = ink;
    g.ellipse(0, 0, 7, 3.5);
    g.fill();
    g.lineWidth = 1.5;
    g.strokeColor = cloth;
    g.stroke();
    polygon(new Color(255, 243, 190), [-1.5, 1, -1.5, 43, 1.5, 43, 1.5, 1], 2);
    polygon(cloth, [2, 41, 38, 41, 31, 28, 38, 15, 2, 15], 3);
    polygon(shade, [3, 16, 36, 16, 34, 20, 3, 18]);
    polygon(new Color(255, 255, 234, 170), [3, 40, 36, 40, 34, 37, 3, 38]);
    g.fillColor = cloth;
    g.circle(0, 44, 3);
    g.fill();
    g.strokeColor = ink;
    g.lineWidth = 2;
    g.stroke();
  }
  const letter = new Node('Letter');
  letter.layer = flag.layer;
  flag.addChild(letter);
  const target = kind.startsWith('destroy_');
  const pole = ['reach', 'capture', 'hold', 'evac'].includes(kind);
  letter.setPosition(16, pole ? 28 : 23);
  letter.addComponent(UITransform).setContentSize(28, 28);
  const label = letter.addComponent(Label);
  label.fontSize = 22;
  label.lineHeight = 26;
  label.isBold = true;
  label.color = target ? cloth : ink;
  label.horizontalAlign = HorizontalTextAlignment.CENTER;
  label.verticalAlign = VerticalTextAlignment.CENTER;
  label.string = areaFlagLetter(slot);
  return flag;
}
