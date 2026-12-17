import type { AreaGoal, Unit } from '../core/types';
import { areaFlagColor, createAreaFlag } from './AreaObjectiveFlag';
import type { buildUnitInspectStats } from './BattleTileInspectContent';
import { Color, Graphics, HorizontalTextAlignment, Label, Mask, Node, ScrollView, UITransform, VerticalTextAlignment, type EventTouch } from 'cc';
import { BATTLE_MODAL_TEXT_OUTLINE, MODAL_BACKDROP, MODAL_CLOSE_BG, MODAL_PANEL_BORDER } from './BattleModal';
import { BATTLE_MODAL_DIVIDER, bindBattleModalButtonLabel, createBattleModalLabel, createBattleRectButton } from './BattleModalControls';
import { MILITARY_UI } from './MilitaryUI';
import { createAdaptiveFullscreenMask } from './ResolutionAdapter';

interface TileInspectPanelOptions {
  canvas: { width: number; height: number };
  rootScale: number;
  titleText: string;
  panelColor: Color;
  paintContent: (content: Node, width: number, padding: number) => number;
  onClose: () => void;
}

export function createTileInspectPanel(
  parent: Node, { canvas, rootScale, titleText, panelColor, paintContent, onClose }: TileInspectPanelOptions,
): { root: Node; updateScrollIndicator?: () => void } {
  const panelW = 600;
  const maxPanelH = 520;
  const panelChromeH = 88;
  const contentTopInset = 14;
  const scrollBarGutterW = 10;
  const marginX = 12;
  const rightAreaW = panelW - 2 * marginX - 8;
  const maxScrollH = maxPanelH - panelChromeH;
  const root = new Node('TileInspectModal');
  root.layer = parent.layer;
  root.addComponent(UITransform).setContentSize(canvas.width, canvas.height);
  root.setPosition(0, 0, 0);
  parent.addChild(root);
  root.setSiblingIndex(parent.children.length - 1);

  // 先按无滚动条的完整宽度测量内容。内容超过最大视口时，再为滚动条留出宽度并复测；
  // 这样短内容不会被固定的最小高度撑开，也不会出现无意义的纵向滚动。
  let viewW = rightAreaW;
  let innerW = viewW - 6;
  const contentN = new Node('content');
  contentN.layer = parent.layer;
  const cut = contentN.addComponent(UITransform);
  cut.setAnchorPoint(0.5, 1);
  cut.setContentSize(innerW, 1);
  // Label 进入活动节点树后再 updateRenderData，才能同步得到可靠的 RESIZE_HEIGHT 高度。
  root.addChild(contentN);
  let contentH = paintContent(contentN, innerW, 8);
  const needsVerticalScroll = contentTopInset + contentH > maxScrollH;
  if (needsVerticalScroll) {
    viewW -= scrollBarGutterW;
    innerW = viewW - 6;
    contentN.removeAllChildren();
    contentH = paintContent(contentN, innerW, 8);
  }
  const scrollH = Math.min(maxScrollH, contentTopInset + contentH);
  const panelH = panelChromeH + scrollH;
  cut.setContentSize(innerW, contentH);

  const contentTopY = panelH / 2 - 64;
  const contentBottomY = -panelH / 2 + 24;

  const { node: backdrop } = createAdaptiveFullscreenMask(
    root,
    'Backdrop',
    MODAL_BACKDROP,
    rootScale,
  );
  backdrop.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
    onClose();
    e.propagationStopped = true;
  });

  const panel = new Node('Panel');
  panel.layer = parent.layer;
  panel.addComponent(UITransform).setContentSize(panelW, panelH);
  const pgg = panel.addComponent(Graphics);
  pgg.fillColor = panelColor;
  pgg.strokeColor = MODAL_PANEL_BORDER;
  pgg.lineWidth = 2;
  pgg.rect(-panelW / 2, -panelH / 2, panelW, panelH);
  pgg.fill();
  pgg.stroke();
  pgg.strokeColor = BATTLE_MODAL_DIVIDER;
  pgg.lineWidth = 1;
  pgg.moveTo(-panelW / 2 + 24, panelH / 2 - 56);
  pgg.lineTo(panelW / 2 - 24, panelH / 2 - 56);
  pgg.stroke();
  panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
  panel.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; });
  root.addChild(panel);

  const titleLab = createBattleModalLabel(panel, titleText,
    0, panelH / 2 - 36, panelW - 100, 36, 26, MILITARY_UI.brass);
  titleLab.enableOutline = true;
  titleLab.outlineColor = BATTLE_MODAL_TEXT_OUTLINE;
  titleLab.outlineWidth = 2;

  const closeBtnTop = createBattleRectButton(
    panel, panelW / 2 - 28, panelH / 2 - 28, 36, 36,
    MODAL_CLOSE_BG, onClose,
  );
  const closeLabTop = createBattleModalLabel(closeBtnTop.node, '✕', 0, 0, 36, 36, 22, MILITARY_UI.text);
  bindBattleModalButtonLabel(closeLabTop, onClose);

  // 右侧可滚动区 + 纵轴指示条
  const scrollN = new Node('TileInspectScroll');
  scrollN.layer = parent.layer;
  scrollN.addComponent(UITransform).setContentSize(rightAreaW, scrollH);
  const rightBlockLeft = -panelW * 0.5 + marginX;
  const rightBlockRight = panelW * 0.5 - marginX;
  const scx = (rightBlockLeft + rightBlockRight) * 0.5;
  const scy = (contentTopY + contentBottomY) * 0.5;
  scrollN.setPosition(scx, scy, 0);
  panel.addChild(scrollN);
  const sv = scrollN.addComponent(ScrollView);
  sv.vertical = needsVerticalScroll;
  sv.horizontal = false;
  sv.inertia = true;
  sv.brake = 0.5;
  sv.bounceDuration = 0.18;
  sv.verticalScrollBar = null;
  sv.horizontalScrollBar = null;

  const viewN = new Node('view');
  viewN.layer = parent.layer;
  viewN.addComponent(Mask);
  const vut = viewN.addComponent(UITransform);
  vut.setContentSize(viewW, scrollH);
  viewN.setPosition(needsVerticalScroll ? -scrollBarGutterW / 2 : 0, 0, 0);
  scrollN.addChild(viewN);
  contentN.setPosition(0, scrollH * 0.5 - contentTopInset, 0);
  viewN.addChild(contentN);

  // Cocos 3.8+：view 为只读 getter（= content.parent 的 UITransform），禁止赋值；只设 content 即可。
  sv.content = contentN;
  sv.scrollToTop(0);
  if (!needsVerticalScroll) return { root };

  // 滚动条挂在 panel 上、对齐右侧内边距，避免作为 ScrollView 子节点时被引擎改位导致「飞到屏边」
  const vbarWpix = 6;
  // 视口右缘在 panel 空间：scrollN 中心 + view 左偏 + 半宽（勿用 rightBlockRight，否则会偏到面板外边线）
  const viewportRightPanel = scx - scrollBarGutterW * 0.5 + viewW * 0.5;
  const vbarCenterX = viewportRightPanel + vbarWpix * 0.5;
  const vbarN = new Node('VBar');
  vbarN.layer = parent.layer;
  vbarN.addComponent(UITransform).setContentSize(vbarWpix, scrollH);
  vbarN.setPosition(vbarCenterX, scy, 0);
  const vG = vbarN.addComponent(Graphics);
  panel.addChild(vbarN);
  return { root, updateScrollIndicator: () => drawScrollIndicator(sv, vG, scrollH, Math.max(8, scrollH - 6)) };
}

function drawScrollIndicator(sv: ScrollView, g: Graphics, viewH: number, trackH: number) {
  if (!g.node.isValid || !sv.isValid) return;
  const content = sv.content;
  if (!content?.isValid) return;
  const ch = Math.max(1, content.getComponent(UITransform)!.contentSize.height);
  g.clear();
  g.lineWidth = 0;
  const ty = -trackH * 0.5;
  // 底轨（在 vbar 节点内垂直居中）
  g.fillColor = new Color(64, 72, 86, 255);
  g.roundRect(-3, ty, 6, trackH, 2);
  g.fill();
  const maxO = Math.max(0, sv.getMaxScrollOffset().y);
  if (maxO < 0.5) {
    g.fillColor = new Color(160, 168, 180, 255);
    g.roundRect(-3, ty, 6, trackH, 2);
    g.fill();
    return;
  }
  const cur = Math.max(0, sv.getScrollOffset().y);
  const ratio = Math.max(0, Math.min(1, cur / maxO));
  const th = Math.max(22, Math.min(trackH, (viewH / ch) * trackH));
  const tTop = ty + (1 - ratio) * (trackH - th);
  g.fillColor = new Color(190, 198, 210, 255);
  g.roundRect(-3, tTop, 6, th, 2);
  g.fill();
}

const BODY_COLOR = new Color(220, 225, 230, 255);
const CAPTION_COLOR = new Color(185, 195, 210, 255);
const VALUE_COLOR = new Color(250, 252, 255, 255);

function addMeasuredLabel(
  parent: Node, name: string, text: string, x: number, top: number, width: number,
  font: number, lineHeight: number, color: Color, align: HorizontalTextAlignment,
): number {
  const node = new Node(name);
  node.layer = parent.layer;
  const transform = node.addComponent(UITransform);
  transform.setContentSize(width, 0);
  transform.setAnchorPoint(0, 1);
  node.setPosition(x, top, 0);
  const label = node.addComponent(Label);
  label.fontSize = font;
  label.lineHeight = lineHeight;
  label.string = text;
  label.color = color;
  label.horizontalAlign = align;
  label.verticalAlign = VerticalTextAlignment.TOP;
  label.overflow = Label.Overflow.RESIZE_HEIGHT;
  parent.addChild(node);
  label.updateRenderData(true);
  return transform.contentSize.height;
}

export function addTileInspectText(parent: Node, x: number, top: number, width: number, text: string, font: number): number {
  return Math.max(1, addMeasuredLabel(parent, 'T', text, x, top, width, font, font + 4, BODY_COLOR, HorizontalTextAlignment.LEFT));
}

export function addTileInspectArmorTable(
  parent: Node, x: number, top: number, width: number, { heads, values }: { heads: readonly string[]; values: readonly number[] },
): number {
  const gap = 4;
  const colWidth = (width - (heads.length - 1) * gap) / heads.length;
  const align = HorizontalTextAlignment.CENTER;
  let headingHeight = 0;
  heads.forEach((head, index) => {
    const height = addMeasuredLabel(parent, 'C', head, x + index * (colWidth + gap), top, colWidth, 12, 15, CAPTION_COLOR, align);
    headingHeight = Math.max(headingHeight, height);
  });
  const rowGap = 6;
  let valueHeight = 0;
  values.forEach((value, index) => {
    const height = addMeasuredLabel(parent, 'V', String(value), x + index * (colWidth + gap),
      top - headingHeight - rowGap, colWidth, 17, 21, VALUE_COLOR, align);
    valueHeight = Math.max(valueHeight, height);
  });
  return headingHeight + rowGap + valueHeight;
}

interface TileInspectUnitRow {
  unit: Unit;
  title: string;
  stats: ReturnType<typeof buildUnitInspectStats>;
  status?: string;
  notes: readonly string[];
}

interface TileInspectContent {
  terrainText: string;
  goals?: readonly { slot: number; bonus: boolean; kind: AreaGoal['kind']; title: string; rule: string }[];
  units: readonly TileInspectUnitRow[] | string;
  paintTerrain: (parent: Node, x: number, y: number) => void;
  paintUnit: (parent: Node, unit: Unit, x: number, y: number) => void;
  paintCrew: (parent: Node, unit: Unit, x: number, y: number) => number;
}

function addContentDivider(parent: Node, name: string, x: number, top: number, width: number, height: number) {
  const node = new Node(name);
  node.layer = parent.layer;
  const transform = node.addComponent(UITransform);
  transform.setContentSize(width, height);
  transform.setAnchorPoint(0, 1);
  node.setPosition(x, top, 0);
  const graphics = node.addComponent(Graphics);
  graphics.lineWidth = 0;
  graphics.fillColor = BATTLE_MODAL_DIVIDER;
  graphics.rect(0, 0, width, 1);
  graphics.fill();
  parent.addChild(node);
}

export function renderTileInspectContent(
  parent: Node, width: number, padding: number,
  { terrainText, goals = [], units, paintTerrain, paintUnit, paintCrew }: TileInspectContent,
): number {
  const imageWidth = 132;
  const imageGap = 18;
  const textWidth = width - padding - 8 - imageWidth - imageGap;
  const imageX = -width / 2 + padding + imageWidth / 2;
  const textX = -width / 2 + padding + imageWidth + imageGap;
  const textGap = 12;
  let y = -10;
  let low = 0;
  const mark = (top: number, height: number) => { low = Math.min(low, top - height); };
  const write = (text: string, font: number) => addTileInspectText(parent, textX, y, textWidth, text, font);

  const left = -width / 2 + padding;
  const fullWidth = width - padding - 8;
  for (const { slot, bonus, kind, title, rule } of goals) {
    const flag = createAreaFlag(parent, slot, bonus, kind);
    flag.setScale(.85, .85, 1);
    flag.setPosition(left + 7, y - 40);
    y -= addMeasuredLabel(parent, 'GoalTitle', title, left + 50, y, fullWidth - 50,
      17, 23, areaFlagColor(+bonus), HorizontalTextAlignment.LEFT) + 3;
    y -= addMeasuredLabel(parent, 'GoalRule', rule, left + 50, y, fullWidth - 50,
      15, 21, BODY_COLOR, HorizontalTextAlignment.LEFT) + 10;
    addContentDivider(parent, 'GoalDiv', left, y, fullWidth, 10);
    y -= 12;
  }
  paintTerrain(parent, imageX, y);
  const terrainHeight = Math.max(write(terrainText, 16), 114);
  mark(y, terrainHeight);
  y -= terrainHeight + textGap;
  addContentDivider(parent, 'Div', textX, y, textWidth, 10);
  mark(y, 10);
  y -= 12;

  if (typeof units === 'string') {
    mark(y, write(units, 16));
    return -low + 16;
  }
  units.forEach(({ unit, title, stats, status, notes }, index) => {
    const top = y;
    paintUnit(parent, unit, imageX, top);
    y -= write(title, 17) + 8;
    if (stats.firepower) y -= write(stats.firepower, 15) + textGap;
    if (stats.bunkerSlit) y -= write(stats.bunkerSlit, 15) + textGap;
    const crewHeight = paintCrew(parent, unit, textX, y);
    if (crewHeight > 0) y -= crewHeight + 8;
    if (stats.effectiveRange) y -= write(stats.effectiveRange, 15) + textGap;
    if (stats.armor) y -= addTileInspectArmorTable(parent, textX, y, textWidth, stats.armor) + textGap;
    if (status !== undefined) y -= write(status, 16);
    if (notes.length) {
      y -= 10;
      for (const note of notes) y -= write(note, 14) + 8;
    }

    const blockHeight = Math.max(top - y, 92);
    mark(top, blockHeight);
    y = top - blockHeight;
    if (index < units.length - 1) {
      addContentDivider(parent, 'UnitDiv', textX, y - 8, textWidth, 18);
      mark(y - 8, 18);
      y -= 20;
    }
  });
  return -low + 16;
}
