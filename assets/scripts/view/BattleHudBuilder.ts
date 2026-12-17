import {
  BlockInputEvents,
  Color,
  EventMouse,
  EventTouch,
  Graphics,
  HorizontalTextAlignment,
  Label,
  Node,
  Sprite,
  SpriteFrame,
  UITransform,
  Vec3,
  VerticalTextAlignment,
} from 'cc';
import { playUiClick } from '../audio/GameAudio';
import { HVAP_EFFECTIVE_RANGE_BONUS, HVAP_PENETRATION_BONUS } from '../core/Combat';
import { t } from '../core/Lang';
import type { LoadedMission } from '../core/MissionLoader';
import type { ShellType, Unit } from '../core/types';
import {
  ADVANCE_BTN_W,
  BATTLE_SETTINGS_R,
  HUD_MISSION_TITLE_H,
  HUD_SHIFT_FOR_MISSION,
  PVP_TURN_TIMER_H,
} from './BattleHudLayout';
import { createBattleCircleButton, drawFieldPanel } from './BattleModalControls';
import { traceHexPathOn } from './BattleTerrainVectorDraw';
import { bindButtonPressScale } from './ButtonFeedback';
import { styleMilitaryLabel } from './MilitaryUI';
import { buildMultiRegionMinimap, REGION_MINIMAP_COLORS, REGION_MINIMAP_SIZE } from './MultiRegionMinimap';
import { createAdaptiveFullscreenMask, visibleSizeInRootSpace } from './ResolutionAdapter';

export interface BattleHudBuildContext {
  hud: Node;
  layer: number;
  canvasW: number;
  missionHudWidth: number;
  topLeftHudFontScale: number;
  pvpTurnTimerW: number;
  objectiveHudMax: number;
  advanceBtnH: number;
  bottomPhaseRowY: number;
  battleTurnEndListCx: number;
  battleSettingsCx: number;
  battleSettingsCy: number;
  isPvp: boolean;
  hudTextColor: Color;
  hudMissionMetaColor: Color;
  objHudActiveColor: Color;
  onAdvanceClicked: () => void;
  onOpenTurnEndEventsReference: () => void;
  onOpenBattleSettings: () => void;
  onBuildPopupResultsToggle: (hud: Node) => void;
  onBuildCampaignDebugSkipButton: () => void;
  onBuildStatusPanel: () => void;
  onDrawEndTurnBg: (bg: Graphics) => void;
}

export interface BattleHudBuildRefs {
  missionHudPlate: Node;
  missionTitleLabel: Label;
  weatherHudLabel: Label;
  pvpHudLabel: Label;
  pvpTurnTimerRoot: Node;
  pvpTurnTimerBg: Graphics;
  pvpTurnTimerFill: Graphics;
  pvpTurnTimerLabel: Label;
  hudLabel: Label;
  objectiveHudLabels: Label[];
  endTurnBtn: Node;
  endTurnBg: Graphics;
  endTurnLabel: Label;
  turnEndListButton: Node;
  settingsButton: Node;
}

export function buildBattleHudControls(ctx: BattleHudBuildContext): BattleHudBuildRefs {
  const { hud, layer } = ctx;
  const plate = new Node('MissionHudPlate');
  plate.layer = layer;
  plate.addComponent(UITransform);
  plate.addComponent(Graphics);
  hud.addChild(plate);

  // ---- 左上角最上行：关卡名（任务加载后由 `updateHUD` 灌文案）----
  const mNode = new Node('MissionTitleLabel');
  mNode.layer = layer;
  const mUT = mNode.addComponent(UITransform);
  mUT.setContentSize(ctx.missionHudWidth - 28, HUD_MISSION_TITLE_H);
  mUT.setAnchorPoint(0, 1);
  const mLab = mNode.addComponent(Label);
  styleMilitaryLabel(mLab);
  mLab.isBold = true;
  mLab.fontSize = 26 * ctx.topLeftHudFontScale;
  mLab.lineHeight = 30 * ctx.topLeftHudFontScale;
  mLab.color = ctx.hudMissionMetaColor;
  mLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  mLab.verticalAlign = VerticalTextAlignment.TOP;
  mLab.overflow = Label.Overflow.SHRINK;
  mLab.string = '';
  mNode.setPosition(-624, 344, 0);
  hud.addChild(mNode);

  const weatherNode = new Node('WeatherHudLabel');
  weatherNode.layer = layer;
  const weatherUT = weatherNode.addComponent(UITransform);
  weatherUT.setContentSize(320, 24);
  weatherUT.setAnchorPoint(0, 1);
  const weatherLab = weatherNode.addComponent(Label);
  styleMilitaryLabel(weatherLab);
  weatherLab.fontSize = 18 * ctx.topLeftHudFontScale;
  weatherLab.lineHeight = 22 * ctx.topLeftHudFontScale;
  weatherLab.color = new Color(166, 218, 235, 255);
  weatherLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  weatherLab.verticalAlign = VerticalTextAlignment.TOP;
  weatherLab.overflow = Label.Overflow.SHRINK;
  weatherLab.string = '';
  weatherNode.setPosition(-74, 344, 0);
  weatherNode.active = false;
  hud.addChild(weatherNode);

  const pvpNode = new Node('PvpHudLabel');
  pvpNode.layer = layer;
  const pvpUT = pvpNode.addComponent(UITransform);
  pvpUT.setContentSize(760, 28);
  pvpUT.setAnchorPoint(0, 1);
  const pvpLab = pvpNode.addComponent(Label);
  styleMilitaryLabel(pvpLab);
  pvpLab.fontSize = 19 * ctx.topLeftHudFontScale;
  pvpLab.lineHeight = 24 * ctx.topLeftHudFontScale;
  pvpLab.color = new Color(245, 205, 92, 255);
  pvpLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  pvpLab.verticalAlign = VerticalTextAlignment.TOP;
  pvpLab.overflow = Label.Overflow.SHRINK;
  pvpLab.string = '';
  pvpNode.setPosition(-624, 344 - HUD_MISSION_TITLE_H - 2, 0);
  pvpNode.active = false;
  hud.addChild(pvpNode);

  const timerNode = new Node('PvpTurnTimer');
  timerNode.layer = layer;
  const timerUT = timerNode.addComponent(UITransform);
  timerUT.setContentSize(ctx.pvpTurnTimerW, PVP_TURN_TIMER_H);
  timerUT.setAnchorPoint(0.5, 0.5);
  timerNode.setPosition(0, 344, 0);
  const timerBg = timerNode.addComponent(Graphics);
  const timerFillNode = new Node('Fill');
  timerFillNode.layer = layer;
  timerFillNode.addComponent(UITransform).setContentSize(ctx.pvpTurnTimerW, PVP_TURN_TIMER_H);
  timerFillNode.setPosition(0, 0, 0);
  const timerFill = timerFillNode.addComponent(Graphics);
  timerNode.addChild(timerFillNode);
  const timerLabelNode = new Node('Label');
  timerLabelNode.layer = layer;
  timerLabelNode.addComponent(UITransform).setContentSize(ctx.pvpTurnTimerW, PVP_TURN_TIMER_H);
  const timerLabel = timerLabelNode.addComponent(Label);
  styleMilitaryLabel(timerLabel);
  timerLabel.fontSize = 17;
  timerLabel.lineHeight = 20;
  timerLabel.color = ctx.hudTextColor;
  timerLabel.horizontalAlign = HorizontalTextAlignment.CENTER;
  timerLabel.verticalAlign = VerticalTextAlignment.CENTER;
  timerLabel.overflow = Label.Overflow.SHRINK;
  timerLabel.string = '';
  timerNode.addChild(timerLabelNode);
  timerNode.active = false;
  hud.addChild(timerNode);

  // ---- 第二行：回合数 ----
  const labelNode = new Node('HUDLabel');
  labelNode.layer = layer;
  const lUT = labelNode.addComponent(UITransform);
  lUT.setContentSize(ctx.missionHudWidth - 28, 44);
  lUT.setAnchorPoint(0, 1); // 锚点在左上，方便对齐屏幕角
  const label = labelNode.addComponent(Label);
  styleMilitaryLabel(label);
  label.fontSize = 22 * ctx.topLeftHudFontScale;
  label.lineHeight = 26 * ctx.topLeftHudFontScale;
  label.color = ctx.hudTextColor;
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.verticalAlign = VerticalTextAlignment.TOP;
  label.enableWrapText = true;
  label.overflow = Label.Overflow.SHRINK;
  label.string = t('hud.init');
  // 相对旧版下推：原顶 y=344
  labelNode.setPosition(-624, 344 - HUD_SHIFT_FOR_MISSION - (ctx.isPvp ? 28 : 0), 0);
  hud.addChild(labelNode);

  // ---- 回合行下方：多行任务目标 ----
  const OBJ_FONT = 20 * ctx.topLeftHudFontScale;
  const OBJ_LINE = 26;
  const objStartY = 296 - HUD_SHIFT_FOR_MISSION;
  const objectiveHudLabels: Label[] = [];
  for (let i = 0; i < ctx.objectiveHudMax; i++) {
    const on = new Node(`ObjectiveHud${i}`);
    on.layer = layer;
    const out = on.addComponent(UITransform);
    out.setContentSize(ctx.missionHudWidth - 28, OBJ_LINE);
    out.setAnchorPoint(0, 1);
    on.setPosition(-624, objStartY - i * OBJ_LINE, 0);
    const ol = on.addComponent(Label);
    styleMilitaryLabel(ol);
    ol.fontSize = OBJ_FONT;
    ol.lineHeight = OBJ_LINE;
    ol.horizontalAlign = HorizontalTextAlignment.LEFT;
    ol.verticalAlign = VerticalTextAlignment.TOP;
    ol.overflow = Label.Overflow.SHRINK;
    ol.string = '';
    ol.color = ctx.objHudActiveColor;
    on.active = false;
    hud.addChild(on);
    objectiveHudLabels.push(ol);
  }

  // ---- 右下角"结束回合"按钮 ----
  const btn = new Node('EndTurnButton');
  btn.layer = layer;
  const bUT = btn.addComponent(UITransform);
  const BTN_W = ADVANCE_BTN_W;
  const BTN_H = ctx.advanceBtnH;
  bUT.setContentSize(BTN_W, BTN_H);
  bUT.setAnchorPoint(0.5, 0.5);
  // 与底部阶段条 / 骰子托盘同一水平中线，靠右留边距
  btn.setPosition(ctx.canvasW * 0.5 - BTN_W * 0.5 - 20, ctx.bottomPhaseRowY, 0);

  // 背景 Graphics（直接挂在 btn 上）
  const bg = btn.addComponent(Graphics);
  ctx.onDrawEndTurnBg(bg);

  // 文字 Label 作为子节点，自动叠在背景之上
  const txtNode = new Node('Label');
  txtNode.layer = layer;
  const tUT = txtNode.addComponent(UITransform);
  tUT.setContentSize(BTN_W, BTN_H);
  const txt = txtNode.addComponent(Label);
  styleMilitaryLabel(txt);
  txt.fontSize = 23;
  txt.lineHeight = 32;
  txt.color = ctx.hudTextColor;
  txt.horizontalAlign = HorizontalTextAlignment.CENTER;
  txt.verticalAlign = VerticalTextAlignment.CENTER;
  txt.string = t('btn.nextPhase');
  btn.addChild(txtNode);

  bindButtonPressScale(btn);
  btn.on(Node.EventType.TOUCH_END, () => ctx.onAdvanceClicked());
  // 初始处于阶段选择态；首次 HUD 刷新前也不能短暂闪出“下一阶段”。
  btn.active = false;
  hud.addChild(btn);
  ctx.onBuildCampaignDebugSkipButton();

  // ---- 右侧谢尔曼状态面板：须先于 ⚙ 创建，否则面板会盖在设置按钮上 ----
  ctx.onBuildStatusPanel();

  // ---- 右上角：事件表（先 addChild）→ 设置（后 addChild，保证 ⚙ 叠在上层可点） ----
  const turnEndListButton = createBattleCircleButton(
    hud, ctx.battleTurnEndListCx, ctx.battleSettingsCy, BATTLE_SETTINGS_R, '☰',
    () => ctx.onOpenTurnEndEventsReference(),
  );
  ctx.onBuildPopupResultsToggle(hud);
  const settingsButton = createBattleCircleButton(
    hud, ctx.battleSettingsCx, ctx.battleSettingsCy, BATTLE_SETTINGS_R, '⚙',
    () => ctx.onOpenBattleSettings(),
  );

  return {
    missionHudPlate: plate,
    missionTitleLabel: mLab,
    weatherHudLabel: weatherLab,
    pvpHudLabel: pvpLab,
    pvpTurnTimerRoot: timerNode,
    pvpTurnTimerBg: timerBg,
    pvpTurnTimerFill: timerFill,
    pvpTurnTimerLabel: timerLabel,
    hudLabel: label,
    objectiveHudLabels,
    endTurnBtn: btn,
    endTurnBg: bg,
    endTurnLabel: txt,
    turnEndListButton,
    settingsButton,
  };
}

export function buildPopupResultsToggleControl(
  parent: Node,
  layer: number,
  x: number,
  y: number,
  textColor: Color,
  onToggle: () => void,
): { root: Node; label: Label; graphics: Graphics } {
  const root = new Node('PopupResultsToggle');
  root.layer = layer;
  root.addComponent(UITransform).setContentSize(160, 46);
  root.setPosition(x, y, 0);

  const labelNode = new Node('Label');
  labelNode.layer = layer;
  labelNode.addComponent(UITransform).setContentSize(116, 40);
  labelNode.setPosition(-22, 0, 0);
  const label = labelNode.addComponent(Label);
  label.fontSize = 18;
  label.lineHeight = 22;
  label.color = textColor;
  label.horizontalAlign = HorizontalTextAlignment.RIGHT;
  label.verticalAlign = VerticalTextAlignment.CENTER;
  label.overflow = Label.Overflow.SHRINK;
  label.string = t('battle.hud.popupResults');
  root.addChild(labelNode);

  const boxNode = new Node('Checkbox');
  boxNode.layer = layer;
  boxNode.addComponent(UITransform).setContentSize(28, 28);
  boxNode.setPosition(66, 0, 0);
  const boxGraphics = boxNode.addComponent(Graphics);
  root.addChild(boxNode);

  bindButtonPressScale(root);
  root.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
    playUiClick();
    onToggle();
    ev.propagationStopped = true;
  });
  parent.addChild(root);
  return { root, label, graphics: boxGraphics };
}

export function redrawPopupResultsToggleGraphics(
  g: Graphics,
  enabled: boolean,
  borderColor: Color,
) {
  g.clear();
  g.fillColor = new Color(0, 0, 0, 90);
  g.roundRect(-13, -13, 26, 26, 3);
  g.fill();
  g.lineWidth = 2;
  g.strokeColor = enabled ? new Color(245, 205, 92, 255) : borderColor;
  g.roundRect(-13, -13, 26, 26, 3);
  g.stroke();
  if (!enabled) return;
  g.lineWidth = 3;
  g.strokeColor = new Color(114, 240, 138, 255);
  g.moveTo(-7, 0);
  g.lineTo(-2, -6);
  g.lineTo(8, 7);
  g.stroke();
}

export function buildMultiRegionMinimapNode(
  parent: Node,
  layer: number,
  mission: LoadedMission,
  intelTurn: number,
  uiRootScale: number,
  makeLabel: (
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontSize: number,
    color: Color,
  ) => Label,
): Node {
  const thumbnail = buildMultiRegionMinimap(mission);
  const root = new Node('MultiRegionMinimap');
  root.layer = layer;
  const { width: panelWidth, height: panelHeight } = REGION_MINIMAP_SIZE;
  root.addComponent(UITransform).setContentSize(panelWidth, panelHeight);
  const { width } = visibleSizeInRootSpace(uiRootScale);
  root.setPosition(-width / 2 + panelWidth / 2 + 12, 130, 0);
  parent.addChild(root);
  const g = root.addComponent(Graphics);
  g.fillColor = new Color(18, 27, 25, 242);
  g.strokeColor = new Color(104, 115, 94, 225);
  g.lineWidth = 1;
  g.roundRect(-panelWidth / 2, -panelHeight / 2, panelWidth, panelHeight, 9); g.fill(); g.stroke();
  makeLabel(root, `区域态势  ·  回合 ${intelTurn}`, 0, 91, 204, 21, 14, new Color(225, 224, 203));
  for (const cell of thumbnail.cells) {
    g.fillColor = new Color(cell.color[0], cell.color[1], cell.color[2]);
    g.strokeColor = new Color(28, 39, 32, 125); g.lineWidth = .45;
    traceHexPathOn(g, cell.x, cell.y, thumbnail.radius);
    g.fill(); g.stroke();
  }
  for (const cell of thumbnail.cells) {
    g.strokeColor = new Color(210, 205, 176, 230);
    g.lineWidth = Math.max(.8, thumbnail.radius * .19);
    for (const road of cell.roads) { g.moveTo(road.from.x, road.from.y); g.lineTo(road.to.x, road.to.y); }
    g.stroke();
    if (cell.building) {
      const size = Math.max(1.6, thumbnail.radius * .4);
      g.fillColor = new Color(240, 222, 167);
      g.rect(cell.x - size / 2, cell.y - size / 2, size, size); g.fill();
    }
  }
  // One boundary per region, with a dark underlay to keep the tint legible over terrain.
  for (const pass of [0, 1]) for (const region of thumbnail.regions) {
    const rgb = REGION_MINIMAP_COLORS[region.state];
    g.strokeColor = pass === 0 ? new Color(18, 27, 25, 255) : new Color(rgb[0], rgb[1], rgb[2]);
    g.lineWidth = pass === 0 ? 3 : 1.25;
    for (const edge of region.edges) { g.moveTo(edge.from.x, edge.from.y); g.lineTo(edge.to.x, edge.to.y); }
    g.stroke();
  }
  for (const region of thumbnail.regions) {
    const rgb = REGION_MINIMAP_COLORS[region.state];
    g.fillColor = new Color(18, 27, 25, 224);
    g.strokeColor = region.current ? new Color(248, 222, 150) : new Color(rgb[0], rgb[1], rgb[2], 200);
    g.lineWidth = region.current ? 1.4 : .7;
    g.roundRect(region.x - 21, region.y - 13, 42, 27, 4); g.fill(); g.stroke();
    makeLabel(root, `${region.current ? '◆ ' : ''}${region.id}`, region.x, region.y + 6,
      42, 13, 10, region.current ? new Color(255, 228, 158) : new Color(239, 237, 217));
    makeLabel(root, region.power, region.x, region.y - 6, 42, 13, 9, new Color(229, 230, 215));
  }
  const legend = [['friendly', '己方'], ['enemy', '敌方'], ['contested', '交战'], ['empty', '无人']] as const;
  legend.forEach(([status, label], index) => {
    const x = -94 + index * 50, rgb = REGION_MINIMAP_COLORS[status];
    g.fillColor = new Color(rgb[0], rgb[1], rgb[2]); g.circle(x, -82, 2); g.fill();
    makeLabel(root, label, x + 18, -82, 30, 14, 9, new Color(183, 194, 179));
  });
  makeLabel(root, '战力：我 / 敌    ◆ 当前区', 0, -98, 204, 14, 9, new Color(168, 179, 165));
  return root;
}

export interface TerrainLoadingOverlayControls {
  root: Node;
  decoration: Graphics;
  title: Label;
  label: Label;
  bar: Graphics;
  tank: Node;
}

export function createTerrainLoadingOverlayControls(
  parent: Node,
  layer: number,
  uiRootScale: number,
  drawLoadingSherman: (g: Graphics) => void,
): TerrainLoadingOverlayControls {
  const { node: root } = createAdaptiveFullscreenMask(
    parent, 'TerrainLoading', new Color(19, 25, 22, 255), uiRootScale,
  );
  root.addComponent(BlockInputEvents);
  const decoration = new Node('LoadingDecoration');
  decoration.layer = layer;
  decoration.addComponent(UITransform);
  root.addChild(decoration);
  const decorationG = decoration.addComponent(Graphics);

  const title = new Node('DeploymentTitle');
  title.layer = layer;
  title.addComponent(UITransform).setContentSize(700, 100);
  root.addChild(title);
  const titleLabel = title.addComponent(Label);
  titleLabel.string = 'S H E R M A N';
  titleLabel.fontSize = 56;
  titleLabel.lineHeight = 72;
  titleLabel.color = new Color(135, 147, 109, 255);

  const text = new Node('LoadingText');
  text.layer = layer;
  text.addComponent(UITransform).setContentSize(480, 60);
  root.addChild(text);
  const textLabel = text.addComponent(Label);
  textLabel.fontSize = 22;
  textLabel.lineHeight = 32;
  textLabel.color = new Color(226, 225, 204, 255);

  const bar = new Node('LoadingProgress');
  bar.layer = layer;
  bar.addComponent(UITransform);
  root.addChild(bar);
  const barG = bar.addComponent(Graphics);

  const tank = new Node('LoadingSherman');
  tank.layer = layer;
  tank.addComponent(UITransform).setContentSize(76, 48);
  root.addChild(tank);
  drawLoadingSherman(tank.addComponent(Graphics));

  return {
    root,
    decoration: decorationG,
    title: titleLabel,
    label: textLabel,
    bar: barG,
    tank,
  };
}

export function redrawTerrainLoadingDecoration(g: Graphics, width: number, height: number) {
  g.clear();
  g.fillColor = new Color(25, 33, 27, 255);
  g.rect(-width / 2, -height / 2, width, height * .32); g.fill();
  g.strokeColor = new Color(65, 77, 54, 255); g.lineWidth = 1;
  g.rect(-width / 2 + 28, -height / 2 + 28, width - 56, height - 56); g.stroke();
  g.moveTo(-180, height * .08 - 48); g.lineTo(180, height * .08 - 48); g.stroke();
}

export function redrawTerrainLoadingProgressBar(
  g: Graphics,
  tank: Node,
  left: number,
  barY: number,
  barWidth: number,
  progress: number,
) {
  g.clear();
  g.fillColor = new Color(10, 15, 12, 255);
  g.rect(left, barY, barWidth, 12); g.fill();
  g.strokeColor = new Color(97, 109, 74, 255); g.lineWidth = 1;
  g.rect(left, barY, barWidth, 12); g.stroke();
  if (progress > 0) {
    g.fillColor = new Color(187, 177, 108, 255);
    g.rect(left + 2, barY + 2, (barWidth - 4) * progress, 8); g.fill();
  }
  tank.setPosition(left + barWidth * progress, barY + 40, 0);
}

export interface CrewTooltipBuildContext {
  memberName?: string;
  portrait?: (sprite: Sprite) => void;
  slot: number;
  event: EventMouse;
  hud: Node;
  layer: number;
  iconFrame: SpriteFrame | null;
  sherman: Unit | undefined;
  fontScale: number;
  panelBorder: Color;
  titleColor: Color;
  labelColor: Color;
  iconColor: Color;
  makeLeftLabel: (
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontSize: number,
    color: Color,
  ) => Label;
}

export function buildCrewTooltipNode(ctx: CrewTooltipBuildContext): Node {
  const { slot, event, hud, layer } = ctx;
  const W = 350;
  const H = 132;
  const PAD = 14;
  const ICON_SIZE = 54;
  const root = new Node(`CrewTooltip${slot}`);
  root.layer = layer;
  const rootTransform = root.addComponent(UITransform);
  rootTransform.setContentSize(W, H);
  rootTransform.setAnchorPoint(0.5, 0.5);

  const bg = root.addComponent(Graphics);
  drawFieldPanel(bg, W, H, new Color(29, 34, 27, 250), ctx.panelBorder, ctx.titleColor);

  const iconNode = new Node('CrewIcon');
  iconNode.layer = layer;
  iconNode.addComponent(UITransform).setContentSize(ICON_SIZE, ICON_SIZE);
  iconNode.setPosition(-W / 2 + PAD + ICON_SIZE / 2, H / 2 - PAD - ICON_SIZE / 2, 0);
  const icon = iconNode.addComponent(Sprite);
  icon.sizeMode = Sprite.SizeMode.CUSTOM;
  icon.spriteFrame = ctx.iconFrame;
  icon.color = ctx.iconColor;
  ctx.portrait?.(icon);
  root.addChild(iconNode);

  const textLeft = -W / 2 + PAD + ICON_SIZE + 14;
  const textW = W - PAD * 2 - ICON_SIZE - 14;
  const name = ctx.memberName ? ctx.memberName + ' · ' : '';
  const title = ctx.makeLeftLabel(root, name + t(`crew.role.${slot}`), textLeft, H / 2 - 31, textW, 28,
    22 * ctx.fontScale, ctx.titleColor);
  title.overflow = Label.Overflow.SHRINK;
  title.enableWrapText = false;

  const descriptionNode = new Node('Description');
  descriptionNode.layer = layer;
  const descriptionTransform = descriptionNode.addComponent(UITransform);
  descriptionTransform.setContentSize(W - PAD * 2, 52);
  descriptionTransform.setAnchorPoint(0, 1);
  descriptionNode.setPosition(-W / 2 + PAD, -4, 0);
  const description = descriptionNode.addComponent(Label);
  description.fontSize = 17 * ctx.fontScale;
  description.lineHeight = 23 * ctx.fontScale;
  description.color = ctx.labelColor;
  description.horizontalAlign = HorizontalTextAlignment.LEFT;
  description.verticalAlign = VerticalTextAlignment.TOP;
  description.overflow = Label.Overflow.SHRINK;
  description.enableWrapText = true;
  const assignments = ctx.sherman?.stats.crewRoleAssignments;
  const duties = Object.entries(assignments ?? {}).filter(([, owners]) => owners?.includes(slot as 1 | 2 | 3 | 4 | 5 | 6))
    .map(([role]) => t('crew.role.' + ({ commander: 1, gunner: 2, loader: 3, driver: 4, coDriver: 5 } as Record<string, number>)[role]));
  description.string = t(`crew.tooltip.${slot}`) + (duties.length ? '\n' + t('crew.assignedDuties', { duties: duties.join(' / ') }) : '');
  root.addChild(descriptionNode);

  hud.addChild(root);
  const uiPos = event.getUILocation();
  const hudTransform = hud.getComponent(UITransform);
  const local = hudTransform
    ? hudTransform.convertToNodeSpaceAR(new Vec3(uiPos.x, uiPos.y, 0))
    : new Vec3(uiPos.x, uiPos.y, 0);
  // Graphics 和子节点均以节点中心为局部原点；将中心向左下偏移半个尺寸，
  // 让视觉边界的右上角与鼠标坐标严格重合。
  root.setPosition(local.x - W / 2, local.y - H / 2, 0);
  root.setSiblingIndex(hud.children.length - 1);
  return root;
}

export interface AmmoTooltipBuildContext {
  shellType: ShellType;
  event: EventMouse;
  parent: Node;
  layer: number;
  sherman: Unit;
  fontScale: number;
  panelBorder: Color;
  titleColor: Color;
  labelColor: Color;
  makeLeftLabel: (
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontSize: number,
    color: Color,
  ) => Label;
}

export function buildAmmoTooltipNode(ctx: AmmoTooltipBuildContext): Node {
  const { shellType, event, parent, layer, sherman } = ctx;
  const W = 470;
  const H = shellType === 'he' ? 174 : 154;
  const PAD = 18;
  const penetration = sherman.stats.penetration
    + (shellType === 'hvap' ? HVAP_PENETRATION_BONUS : 0);
  const effectiveRange = sherman.stats.effectiveRange
    + (shellType === 'hvap' ? HVAP_EFFECTIVE_RANGE_BONUS : 0);
  const params = {
    penetration,
    range: effectiveRange,
    power: sherman.stats.highExplosivePower ?? 0,
  };

  const root = new Node(`AmmoTooltip-${shellType.toUpperCase()}`);
  root.layer = layer;
  root.addComponent(UITransform).setContentSize(W, H);
  const bg = root.addComponent(Graphics);
  drawFieldPanel(bg, W, H, new Color(29, 34, 27, 250), ctx.panelBorder, ctx.titleColor);

  ctx.makeLeftLabel(root, t(`ammo.tooltip.${shellType}.title`),
    -W / 2 + PAD, H / 2 - 28, W - PAD * 2, 30,
    22 * ctx.fontScale, ctx.titleColor);

  const bodyNode = new Node('Description');
  bodyNode.layer = layer;
  const bodyTransform = bodyNode.addComponent(UITransform);
  bodyTransform.setContentSize(W - PAD * 2, H - 64);
  bodyTransform.setAnchorPoint(0, 1);
  bodyNode.setPosition(-W / 2 + PAD, H / 2 - 54, 0);
  const body = bodyNode.addComponent(Label);
  body.fontSize = 17 * ctx.fontScale;
  body.lineHeight = 24 * ctx.fontScale;
  body.color = ctx.labelColor;
  body.horizontalAlign = HorizontalTextAlignment.LEFT;
  body.verticalAlign = VerticalTextAlignment.TOP;
  body.overflow = Label.Overflow.SHRINK;
  body.enableWrapText = true;
  body.string = t(`ammo.tooltip.${shellType}.description`, params);
  root.addChild(bodyNode);

  const uiPos = event.getUILocation();
  const parentTransform = parent.getComponent(UITransform);
  const local = parentTransform
    ? parentTransform.convertToNodeSpaceAR(new Vec3(uiPos.x, uiPos.y, 0))
    : new Vec3(uiPos.x, uiPos.y, 0);
  const centerX = local.x + (local.x >= 0 ? -W / 2 : W / 2);
  const centerY = local.y + (local.y >= 0 ? -H / 2 : H / 2);
  root.setPosition(centerX, centerY, 0);
  parent.addChild(root);
  root.setSiblingIndex(parent.children.length - 1);
  return root;
}
