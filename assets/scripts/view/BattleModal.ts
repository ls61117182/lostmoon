import { Color, Graphics, Label, Node, UITransform, type EventTouch } from 'cc';
import { BATTLE_MODAL_DIVIDER, bindBattleModalButtonLabel, createBattleModalLabel, createBattleRectButton, drawFieldPanel } from './BattleModalControls';
import { MILITARY_UI } from './MilitaryUI';
import { createAdaptiveFullscreenMask } from './ResolutionAdapter';

export const MODAL_BACKDROP     = new Color(  0,   0,   0, 180);
export const MODAL_PANEL_BG     = MILITARY_UI.panel;
export const MODAL_PANEL_BORDER = MILITARY_UI.border;
export const MODAL_CLOSE_BG     = new Color(134,  49,  42, 245);
export const BATTLE_MODAL_TEXT_OUTLINE = new Color(0, 0, 0, 220);

const RULE_BACKDROP = new Color(0, 0, 0, 70);
type ModalCanvasSize = { width: number; height: number };

function attachModalBackdrop(root: Node, color: Color, rootScale: number, onClose: () => void) {
  const { node } = createAdaptiveFullscreenMask(root, 'Backdrop', color, rootScale);
  node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
    onClose();
    event.propagationStopped = true;
  });
}

export function drawDicePopupPanel(g: Graphics, w: number, h: number, fill: Color, border: Color) {
  g.fillColor = fill;
  g.roundRect(-w * 0.5, -h * 0.5, w, h, 12);
  g.fill();
  g.strokeColor = border;
  g.lineWidth = 2;
  g.roundRect(-w * 0.5, -h * 0.5, w, h, 12);
  g.stroke();
}

export function createBattleModal(
  parent: Node, titleText: string, panelW: number, panelH: number,
  canvas: ModalCanvasSize, rootScale: number, onClose: () => void,
) {
  const root = new Node('BattleModal');
  root.layer = parent.layer;
  root.addComponent(UITransform).setContentSize(canvas.width, canvas.height);
  root.setPosition(0, 0, 0);
  parent.addChild(root);

  attachModalBackdrop(root, MODAL_BACKDROP, rootScale, onClose);

  const panel = new Node('Panel');
  panel.layer = parent.layer;
  panel.addComponent(UITransform).setContentSize(panelW, panelH);
  const pg = panel.addComponent(Graphics);
  drawFieldPanel(pg, panelW, panelH, MODAL_PANEL_BG, MODAL_PANEL_BORDER, BATTLE_MODAL_DIVIDER);
  pg.strokeColor = BATTLE_MODAL_DIVIDER;
  pg.lineWidth = 1;
  pg.moveTo(-panelW / 2 + 30, panelH / 2 - 64);
  pg.lineTo( panelW / 2 - 30, panelH / 2 - 64);
  pg.stroke();
  panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
  panel.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; });
  root.addChild(panel);

  const titleY = panelH / 2 - 36;
  const titleLab = createBattleModalLabel(panel, titleText,
    0, titleY, panelW - 100, 36, 28, MILITARY_UI.brass);
  titleLab.enableOutline = true;
  titleLab.outlineColor = BATTLE_MODAL_TEXT_OUTLINE;
  titleLab.outlineWidth = 2;

  const closeBtn = createBattleRectButton(
    panel, panelW / 2 - 28, panelH / 2 - 28, 36, 36,
    MODAL_CLOSE_BG, onClose,
  );
  const closeLab = createBattleModalLabel(closeBtn.node, '✕', 0, 0, 36, 36, 22, MILITARY_UI.text);
  bindBattleModalButtonLabel(closeLab, onClose);

  return { root, panel, contentY: panelH / 2 - 80 };
}

export function createDiceRuleModal(
  owner: Node, name: string, titleText: string, w: number, h: number,
  canvas: ModalCanvasSize, rootScale: number, onClose: () => void,
) {
  const root = new Node(name);
  root.layer = owner.layer;
  root.addComponent(UITransform).setContentSize(canvas.width, canvas.height);
  const host = owner.parent ?? owner;
  host.addChild(root);
  root.setSiblingIndex(host.children.length - 1);

  attachModalBackdrop(root, RULE_BACKDROP, rootScale, onClose);

  const panel = new Node('Panel');
  panel.layer = owner.layer;
  panel.addComponent(UITransform).setContentSize(w, h);
  panel.setPosition(0, 30, 0);
  const pg = panel.addComponent(Graphics);
  drawDicePopupPanel(pg, w, h, MODAL_PANEL_BG, MODAL_PANEL_BORDER);
  panel.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; });
  root.addChild(panel);

  const titleLab = createBattleModalLabel(panel, titleText, 0, h / 2 - 34, w - 86, 34, 24, MILITARY_UI.text);
  titleLab.enableOutline = true;
  titleLab.outlineColor = BATTLE_MODAL_TEXT_OUTLINE;
  titleLab.outlineWidth = 2;
  const close = createBattleRectButton(panel, w / 2 - 28, h / 2 - 24, 34, 34, MODAL_CLOSE_BG,
    onClose);
  const closeLab = createBattleModalLabel(close.node, 'X', 0, 0, 34, 34, 22, MILITARY_UI.text);
  bindBattleModalButtonLabel(closeLab, onClose);
  return { root, panel };
}

/** 用实际字体排版结果测量弹窗文案，避免按字符数估算造成中英文尺寸不准。 */
export function measureBattleModalText(
  parent: Node,
  text: string,
  fontSize: number,
  lineHeight: number,
  wrapWidth?: number,
): { width: number; height: number } {
  const node = new Node('BattleModalTextMeasure');
  node.layer = parent.layer;
  const transform = node.addComponent(UITransform);
  transform.setContentSize(wrapWidth ?? 1, 1);
  const label = node.addComponent(Label);
  label.fontSize = fontSize;
  label.lineHeight = lineHeight;
  label.string = text;
  label.enableWrapText = wrapWidth !== undefined;
  label.overflow = wrapWidth === undefined ? Label.Overflow.NONE : Label.Overflow.RESIZE_HEIGHT;
  parent.addChild(node);
  try {
    label.updateRenderData(true);
    const { width, height } = transform.contentSize;
    return { width, height };
  } finally {
    node.destroy();
  }
}
