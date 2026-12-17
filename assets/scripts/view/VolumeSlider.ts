import { Color, Graphics, Node, UITransform, Vec3, type EventTouch } from 'cc';

const SLIDER_TRACK = new Color(70, 80, 90, 255);
const SLIDER_FILL = new Color(170, 110, 50, 255);
const SLIDER_THUMB = new Color(240, 215, 150, 255);

export function createVolumeSlider(
  panel: Node, centerX: number, centerY: number, width: number, initial: number,
  thumbOutline: Color, onChange: (vol: number) => void,
): void {
  const trackH = 8;
  const root = new Node('VolumeSlider');
  root.layer = panel.layer;
  const ut = root.addComponent(UITransform);
  ut.setContentSize(width, 36);
  root.setPosition(centerX, centerY, 0);
  panel.addChild(root);

  const trackNode = new Node('Track');
  trackNode.layer = panel.layer;
  trackNode.addComponent(UITransform).setContentSize(width, trackH);
  const trackG = trackNode.addComponent(Graphics);
  trackG.fillColor = SLIDER_TRACK;
  trackG.rect(-width / 2, -trackH / 2, width, trackH);
  trackG.fill();
  root.addChild(trackNode);

  const fillNode = new Node('Fill');
  fillNode.layer = panel.layer;
  fillNode.addComponent(UITransform).setContentSize(width, trackH);
  const fillG = fillNode.addComponent(Graphics);
  root.addChild(fillNode);

  const thumb = new Node('Thumb');
  thumb.layer = panel.layer;
  thumb.addComponent(UITransform).setContentSize(20, 20);
  const thumbG = thumb.addComponent(Graphics);
  thumbG.fillColor = SLIDER_THUMB;
  thumbG.strokeColor = thumbOutline;
  thumbG.lineWidth = 2;
  thumbG.circle(0, 0, 9);
  thumbG.fill();
  thumbG.stroke();
  root.addChild(thumb);

  const refreshBar = (vol: number) => {
    const pct = Math.max(0, Math.min(100, vol)) / 100;
    fillG.clear();
    fillG.fillColor = SLIDER_FILL;
    fillG.rect(-width / 2, -trackH / 2, width * pct, trackH);
    fillG.fill();
    thumb.setPosition(-width / 2 + width * pct, 0, 0);
  };
  refreshBar(initial);

  const setVolFromTouch = (ev: EventTouch) => {
    const uiPos = ev.getUILocation();
    const local = ut.convertToNodeSpaceAR(new Vec3(uiPos.x, uiPos.y, 0));
    const pct = Math.max(0, Math.min(1, (local.x + width / 2) / width));
    const vol = Math.round(pct * 100);
    onChange(vol);
    refreshBar(vol);
    ev.propagationStopped = true;
  };
  root.on(Node.EventType.TOUCH_START, setVolFromTouch);
  root.on(Node.EventType.TOUCH_MOVE, setVolFromTouch);
}
