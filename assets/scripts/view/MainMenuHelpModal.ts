import {
  Color,
  HorizontalTextAlignment,
  Label,
  Mask,
  Node,
  ScrollView,
  UITransform,
  VerticalTextAlignment,
} from 'cc';
import { t } from '../core/Lang';

export function buildMainMenuHelpContent(
  panel: Node,
  layer: number,
  panelW: number,
  panelH: number,
  textColor: Color,
  scheduleOnce: (cb: () => void, delay: number) => void,
) {
  const topReserve = 80;
  const bottomReserve = 24;
  const padX = 32;
  const viewportW = panelW - padX * 2;
  const viewportH = panelH - topReserve - bottomReserve;
  const innerTextW = viewportW - 16;
  const bodyY = (panelH / 2 - topReserve) - viewportH / 2;

  const scrollN = new Node('HelpScroll');
  scrollN.layer = layer;
  scrollN.addComponent(UITransform).setContentSize(viewportW, viewportH);
  scrollN.setPosition(0, bodyY, 0);
  panel.addChild(scrollN);

  const sv = scrollN.addComponent(ScrollView);
  sv.vertical = true;
  sv.horizontal = false;
  sv.inertia = true;
  sv.brake = 0.55;
  sv.bounceDuration = 0.2;
  sv.verticalScrollBar = null;
  sv.horizontalScrollBar = null;

  const viewN = new Node('view');
  viewN.layer = layer;
  viewN.addComponent(Mask);
  const vut = viewN.addComponent(UITransform);
  vut.setContentSize(viewportW, viewportH);
  scrollN.addChild(viewN);

  const contentN = new Node('content');
  contentN.layer = layer;
  const cut = contentN.addComponent(UITransform);
  cut.setAnchorPoint(0.5, 1);
  cut.setContentSize(innerTextW, viewportH);
  const contentTopInset = 8;
  contentN.setPosition(0, viewportH * 0.5 - contentTopInset, 0);
  viewN.addChild(contentN);

  const bodyLabNode = new Node('HelpBody');
  bodyLabNode.layer = layer;
  const but = bodyLabNode.addComponent(UITransform);
  but.setAnchorPoint(0.5, 1);
  but.setContentSize(innerTextW, 40);
  const body = bodyLabNode.addComponent(Label);
  body.string = t('menu.help.body');
  body.fontSize = 18;
  body.lineHeight = 28;
  body.color = textColor;
  body.overflow = Label.Overflow.RESIZE_HEIGHT;
  body.enableWrapText = true;
  body.horizontalAlign = HorizontalTextAlignment.LEFT;
  body.verticalAlign = VerticalTextAlignment.TOP;
  contentN.addChild(bodyLabNode);

  sv.content = contentN;

  const syncHelpScrollContentSize = () => {
    if (!bodyLabNode.isValid || !contentN.isValid) return;
    const ut = bodyLabNode.getComponent(UITransform);
    if (!ut) return;
    const h = Math.ceil(ut.contentSize.height + 12);
    cut.setContentSize(innerTextW, Math.max(h, viewportH));
    sv.scrollToTop(0);
  };
  scheduleOnce(syncHelpScrollContentSize, 0);
}
