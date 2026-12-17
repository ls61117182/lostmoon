import { Color, Graphics, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment, type EventTouch } from 'cc';
import { playUiClick } from '../audio/GameAudio';
import { bindButtonPressScale } from './ButtonFeedback';
import { drawMilitaryPanel, MILITARY_UI, styleMilitaryLabel } from './MilitaryUI';

const SETTINGS_ICON_BG   = new Color( 45,  50,  44, 230);
const SETTINGS_ICON_BD   = new Color(204, 190, 142, 205);
export const BATTLE_MODAL_DIVIDER = new Color(145, 138, 100, 210);
const BATTLE_MODAL_LEVEL_BORDER = new Color(204, 190, 142, 230);

/** 战斗模态内矩形按钮（与 MainMenuScene.makeRectButton 同构） */
export interface BattleRectButtonRefs {
  node: Node;
  graphics: Graphics;
  label: Label | null;
  redraw: (color: Color, opts?: { border?: boolean }) => void;
}

export function opaqueButtonFill(color: Color): Color {
  return new Color(color.r, color.g, color.b, 255);
}

export function drawFieldPanel(
  g: Graphics,
  w: number,
  h: number,
  fill: Color,
  border: Color,
  accent: Color,
  drawInnerStroke: boolean = true,
) {
  const x = -w / 2;
  const y = -h / 2;
  drawMilitaryPanel(g, w, h, fill, border, accent, false);
  if (drawInnerStroke) {
    g.strokeColor = new Color(14, 16, 14, 185);
    g.lineWidth = 1;
    g.roundRect(x + 5.5, y + 5.5, w - 11, h - 11, 2);
    g.stroke();
  }
}

export function createBattleRectButton(
  parent: Node,
  x: number, y: number, w: number, h: number,
  color: Color,
  onClick: () => void,
): BattleRectButtonRefs {
  const n = new Node('RectBtn');
  n.layer = parent.layer;
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y, 0);
  const g = n.addComponent(Graphics);
  const redraw = (c: Color, opts?: { border?: boolean }) => {
    g.clear();
    drawMilitaryPanel(
      g,
      w,
      h,
      opaqueButtonFill(c),
      opts?.border ? BATTLE_MODAL_LEVEL_BORDER : BATTLE_MODAL_DIVIDER,
      MILITARY_UI.brass,
      false,
    );
  };
  redraw(color);
  bindButtonPressScale(n);
  n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
    playUiClick();
    onClick();
    ev.propagationStopped = true;
  });
  parent.addChild(n);
  return { node: n, graphics: g, label: null, redraw };
}

export function createBattleCircleButton(
  parent: Node, x: number, y: number, r: number,
  iconText: string, onClick: () => void,
): Node {
  const n = new Node('CircleBtn');
  n.layer = parent.layer;
  n.addComponent(UITransform).setContentSize(r * 2, r * 2);
  n.setPosition(x, y, 0);
  const g = n.addComponent(Graphics);
  const redraw = (c: Color) => {
    g.clear();
    g.fillColor = new Color(0, 0, 0, 70);
    g.circle(2, -3, r);
    g.fill();
    g.fillColor = c;
    g.strokeColor = SETTINGS_ICON_BD;
    g.lineWidth = 2;
    g.circle(0, 0, r);
    g.fill();
    g.stroke();
    g.strokeColor = new Color(230, 215, 160, 110);
    g.lineWidth = 1;
    g.circle(0, 0, r - 5);
    g.stroke();
  };
  redraw(SETTINGS_ICON_BG);
  createBattleModalLabel(n, iconText, 0, 0, r * 2, r * 2, r + 2, MILITARY_UI.text);
  bindButtonPressScale(n);
  n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
    playUiClick();
    onClick();
    ev.propagationStopped = true;
  });
  parent.addChild(n);
  return n;
}

export function createBattleModalLabel(
  parent: Node, text: string,
  x: number, y: number, w: number, h: number,
  fontSize: number, color: Color,
): Label {
  const n = new Node('Label');
  n.layer = parent.layer;
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y, 0);
  const l = n.addComponent(Label);
  styleMilitaryLabel(l);
  l.fontSize = fontSize;
  l.lineHeight = fontSize + 4;
  l.color = color;
  l.horizontalAlign = HorizontalTextAlignment.CENTER;
  l.verticalAlign = VerticalTextAlignment.CENTER;
  l.string = text;
  parent.addChild(n);
  return l;
}

/**
 * 模态矩形按钮上的文字 Label 在部分环境下会先命中触摸，父节点收不到 TOUCH_END；
 * 在文字节点上镜像挂一次相同回调。
 */
export function bindBattleModalButtonLabel(label: Label, onClick: () => void) {
  const button = label.node.parent;
  if (button) bindButtonPressScale(label.node, button);
  label.node.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
    onClick();
    ev.propagationStopped = true;
  });
}
