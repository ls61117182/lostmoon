import { Color, Graphics, HorizontalTextAlignment, Label, Node, RichText, ScrollView, UITransform, VerticalTextAlignment } from 'cc';
import { truncateCombatLogRichLine } from './BattleCombatLogFormat';

export function createCombatLogPanel(parent: Node, width: number, height: number, pad: number, x: number, y: number) {
  const root = new Node('CombatLogRoot');
  root.layer = parent.layer;
  root.addComponent(UITransform).setContentSize(1, 1);
  root.setPosition(0, 0, 0);
  parent.addChild(root);

  const panel = new Node('CombatLogPanel');
  panel.layer = parent.layer;
  const put = panel.addComponent(UITransform);
  put.setAnchorPoint(0, 0);
  put.setContentSize(width, height);
  panel.setPosition(x, y, 0);
  root.addChild(panel);

  const scrollN = new Node('CombatLogScroll');
  scrollN.layer = parent.layer;
  const sW = width - pad * 2;
  const sH = height - pad * 2;
  const scrollUT = scrollN.addComponent(UITransform);
  scrollUT.setContentSize(sW, sH);
  scrollUT.setAnchorPoint(0, 0);
  scrollN.setPosition(pad, pad, 0);
  panel.addChild(scrollN);
  const sv = scrollN.addComponent(ScrollView);
  sv.vertical = true;
  sv.horizontal = false;
  sv.inertia = true;
  // 无 Mask 的逐行裁切不适合弹性越界：回弹会让顶部半行在边界反复显隐。
  sv.elastic = false;
  sv.brake = 0.5;
  sv.verticalScrollBar = null;
  sv.horizontalScrollBar = null;

  const viewN = new Node('view');
  viewN.layer = parent.layer;
  const vut = viewN.addComponent(UITransform);
  vut.setAnchorPoint(0, 0);
  vut.setContentSize(sW, sH);
  viewN.setPosition(0, 0, 0);
  scrollN.addChild(viewN);

  const contentN = new Node('content');
  contentN.layer = parent.layer;
  const cut = contentN.addComponent(UITransform);
  cut.setAnchorPoint(0.5, 1);
  cut.setContentSize(sW - 4, 80);
  // Anchor the top of the content to the top center of the viewport.
  contentN.setPosition(sW * 0.5, sH, 0);
  viewN.addChild(contentN);
  sv.content = contentN;
  return { root, panel, scroll: sv, view: viewN, content: contentN };
}

const MAX_ROW_WIDTH = 310;

interface CombatLogRowOptions {
  width: number;
  layer: number;
  bodyFontSize: number;
  bodyLineHeight: number;
  richText: string;
  title?: string;
}

export function renderCombatLogRow({
  width, layer, bodyFontSize, bodyLineHeight, richText, title,
}: CombatLogRowOptions): Node {
  const turnDivider = title !== undefined;
  const fontSize = turnDivider ? 16 : bodyFontSize;
  const textInset = turnDivider ? 12 : 0;
  const maxRowWidth = Math.min(width, MAX_ROW_WIDTH);
  const maxTextWidth = Math.max(1, maxRowWidth - textInset - 6);
  const truncated = truncateCombatLogRichLine(richText, maxTextWidth, fontSize);
  // 所有记录（包括回合标题）都只占实际文字宽度，且绝不超过左下角安全区。
  const rowWidth = turnDivider
    ? Math.min(maxRowWidth, Math.max(1, textInset + Math.ceil(truncated.visibleWidth) + 10))
    : Math.min(maxRowWidth, Math.max(1, Math.ceil(truncated.visibleWidth) + 2));
  const row = new Node('CombatLogEntry');
  row.layer = layer;
  const rowUt = row.addComponent(UITransform);
  rowUt.setAnchorPoint(0, 1);
  rowUt.setContentSize(rowWidth, turnDivider ? 26 : bodyLineHeight);
  if (turnDivider) {
    // 半透明暖金底条和左侧亮线把回合分段从可点击结果中明显区分出来。
    const band = new Node('TurnDividerBand');
    band.layer = layer;
    const bandUt = band.addComponent(UITransform);
    bandUt.setAnchorPoint(0, 1);
    bandUt.setContentSize(rowWidth, 26);
    const bandGraphics = band.addComponent(Graphics);
    bandGraphics.fillColor = new Color(54, 48, 27, 205);
    bandGraphics.roundRect(0, -26, rowWidth, 26, 4);
    bandGraphics.fill();
    bandGraphics.fillColor = new Color(224, 190, 75, 255);
    bandGraphics.rect(0, -26, 4, 26);
    bandGraphics.fill();
    row.addChild(band);
  }
  const textNode = new Node('Text');
  textNode.layer = layer;
  const textUt = textNode.addComponent(UITransform);
  textUt.setAnchorPoint(0, turnDivider ? 0.5 : 1);
  textUt.setContentSize(Math.max(1, rowWidth - textInset), turnDivider ? 26 : bodyLineHeight);
  textNode.setPosition(textInset, turnDivider ? -13 : 0, 0);
  row.addChild(textNode);
  if (turnDivider) {
    const label = textNode.addComponent(Label);
    label.fontSize = fontSize;
    label.lineHeight = 20;
    label.color = new Color(241, 215, 122, 255);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.verticalAlign = VerticalTextAlignment.CENTER;
    label.overflow = Label.Overflow.CLAMP;
    label.string = title;
    return row;
  }
  const rich = textNode.addComponent(RichText);
  rich.fontSize = fontSize;
  rich.lineHeight = bodyLineHeight;
  rich.fontColor = new Color(228, 233, 240, 255);
  rich.horizontalAlign = HorizontalTextAlignment.LEFT;
  // 文本已按可见宽度截断；关闭 RichText 自动换行，确保每条记录严格保持单行。
  rich.maxWidth = 0;
  rich.string = truncated.richText;
  (rich as RichText & { updateRenderData?: (force: boolean) => void }).updateRenderData?.(true);
  const h = Math.max(bodyLineHeight, textUt.contentSize.height);
  // RichText 更新字形后可能自行扩张 UITransform；重设为可见文本范围以同步子节点命中区。
  textUt.setContentSize(Math.max(1, rowWidth - textInset), h);
  rowUt.setContentSize(rowWidth, h);
  return row;
}

const MIN_CONTENT_HEIGHT = 40;
const ROW_GAP = 2;
const SCROLL_EPSILON = 2;
const CLIP_EPSILON = 0.5;

export function layoutCombatLogRows(rowHeights: readonly number[], viewHeight: number, bottomPad: number) {
  let nextTop = 0;
  const rowTops = rowHeights.map(height => {
    const top = nextTop;
    nextTop += height + ROW_GAP;
    return top;
  });
  const rowsHeight = Math.max(0, nextTop - ROW_GAP);
  const usedHeight = rowsHeight + bottomPad;
  const contentHeight = Math.max(MIN_CONTENT_HEIGHT, viewHeight, usedHeight);
  // 短列表填满视口并贴底，新增行从下向上累积。
  const topInset = contentHeight - usedHeight;
  return {
    rowY: rowTops.map(top => -top - topInset),
    contentHeight,
    scrollToBottom: contentHeight > viewHeight + SCROLL_EPSILON,
  };
}

export function combatLogRowIsVisible(contentTopY: number, rowY: number, rowHeight: number, viewHeight: number) {
  const top = contentTopY + rowY;
  const bottom = top - rowHeight;
  // 不依赖 stencil Mask，仅显示整行，半像素容差用于消除浮点抖动。
  return top <= viewHeight + CLIP_EPSILON && bottom >= -CLIP_EPSILON;
}
