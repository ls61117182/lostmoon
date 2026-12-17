import { Color, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment } from 'cc';

type Size = { width: number; height: number };
type MeasureText = (text: string, fontSize: number, lineHeight: number, wrapWidth?: number) => Size;
type OpenModal = (title: string, width: number, height: number) => { panel: Node; contentY: number };

export function showTurnEndReferencePanel(
  { titleText, bodyText }: { titleText: string; bodyText: string },
  canvas: Size,
  measureText: MeasureText,
  openModal: OpenModal,
): void {
  const bodyNatural = measureText(bodyText, 18, 26);
  const titleNatural = measureText(titleText, 28, 36);
  const panelW = Math.min(
    canvas.width - 64,
    Math.max(360, Math.ceil(bodyNatural.width + 56), Math.ceil(titleNatural.width + 112)),
  );
  const textBlockW = panelW - 56;
  const bodyMeasured = measureText(bodyText, 18, 26, textBlockW);
  const panelH = Math.min(canvas.height - 48, Math.max(150, Math.ceil(bodyMeasured.height + 116)));
  const { panel, contentY } = openModal(titleText, panelW, panelH);

  const bodyN = new Node('TurnEndListBody');
  bodyN.layer = panel.layer;
  panel.addChild(bodyN);
  const bodyUt = bodyN.addComponent(UITransform);
  bodyUt.setAnchorPoint(0.5, 1);
  bodyUt.setContentSize(textBlockW, 1);
  const bodyL = bodyN.addComponent(Label);
  bodyL.fontSize = 18;
  bodyL.lineHeight = 26;
  bodyL.color = new Color(220, 225, 230, 255);
  bodyL.overflow = Label.Overflow.RESIZE_HEIGHT;
  bodyL.horizontalAlign = HorizontalTextAlignment.LEFT;
  bodyL.verticalAlign = VerticalTextAlignment.TOP;
  bodyL.string = bodyText;
  bodyN.setPosition(0, contentY - 8);
}
