import { openMainMenuLoginGate } from './MainMenuAuthModal';
import { MainMenuPvpFlow } from './MainMenuPvpFlow';
import { buildMainMenuHelpContent } from './MainMenuHelpModal';
import { createMenuBackground } from './MenuBackground';
import { createVolumeSlider } from './VolumeSlider';
import { EXTRA_EUROPEAN_LOOKS, europeanTerrainLook, normalizeSeason, normalizeSnowCover, seasonalTerrainPath, seasonalTerrainRGB, seasonalFoliageRGB } from '../core/TerrainSeason';
import type { SnowCover, Direction, Tile } from '../core/types';
import { drawBeachEdge, drawBeachOverlays, drawSeawallJoints } from './BeachTerrainVisual';
import type { SeawallSegment } from '../core/SeawallJunctions';
import { applyNormandyEditorBrush, normandyEditorEdgeState, setNormandyEditorEdge, type NormandyEditorBrush } from '../core/NormandyEditor';
import { fortificationArtTransform, FORTIFICATION_ART_MASKS, type FortificationArtKind } from '../core/FortificationArt';
import { railwayArtTransform, railwayHasCrossing, RAILWAY_ART_MASKS, editorAllowsRailway, setEditorRailwayConnection, clearEditorRailway } from '../core/Railway';
import { removeRailwayHedgeConflicts, setEditorRailwaySafeHedge } from '../core/RailwayHedges';
import { setEditorFortification, setEditorFortificationConnection } from '../core/Fortification';
import { SLOPE_DIRECTIONS, tileHeight, editorCliffState, setEditorCliff, editorElevationTiles } from '../core/Elevation';
import { ElevationRenderer } from './ElevationRenderer';
import { supportMarkerVisuals } from './SupportMarkerVisual';
import { BUILD_FEATURES, GAME_BUILD, GAME_VERSION } from '../core/BuildProfile';
import { readPlaytestRecords, readPlaytestLibrary, filterPlaytests, playtestExperiment, playtestStorageWarning } from '../core/PlaytestRecord';
import type { PlaytestRecord } from '../core/PlaytestRecord';
import {
  lerp,
  drawFieldPanel,
  findCanvasAncestor,
  findFirstCanvasNode,
  readSaveSafe,
  getAuthSession,
  setAuthSession,
  loadAuthAccounts,
  writeAuthAccounts,
  normalizeAuthName,
  hasAuthAccount,
  verifyAuthAccount,
  saveAuthAccount,
  buildCurrentServerProfile,
  applyServerProfile,
  serverAuthMessageKey,
  authText,
  type AuthSession,
  type AuthAccount,
} from './MainMenuUtils';
/**
 * MainMenuScene —— 主菜单、全屏任务选择、独立存档入口与工具子页面。
 *
 * 使用方式（见 docs/MainMenuSetup.md）：
 *   1. 在 `main.scene` 的 Canvas 下新建空节点（例如 "menu"）
 *   2. 把本脚本拖到该节点上（或 AddComponent → MainMenuScene）
 *   3. Build Settings 把 main.scene 设为启动场景，战斗场景名填到 `battleSceneName`
 *
 * 架构约定（与 BattleScene 一致，零美术资源）：
 *   - 全部 UI 用 Graphics + Label 动态构建，以 1280×720 为布局基准并缩放到 1920×1080
 *   - 文案走 i18n（`t('menu.*')` / `t('level.XX.title')`）
 *   - 关卡解锁 / 通关 / 音量 / 语言持久化到 `LevelDB.MenuProgress`
 *   - 跨场景状态通过 `GameSession` 传递，BattleScene 启动时读取
 *
 * 交互：
 *   - 关卡 / 战役：有对应存档时选择继续或新游戏，否则直接打开选择页
 *   - MenuOperations 展示列表与地图预览；确认进入后才切换战斗场景
 *   - 设置沿用原面板；测试工具在独立全屏页面中集中管理
 */

import {
  _decorator, BlockInputEvents, Canvas, Color, Component, EditBox, EventMouse, EventTouch, Graphics,
  HorizontalTextAlignment, JsonAsset, Label, Layers, Mask, Node, ScrollView, Sprite, SpriteFrame, UITransform,
  Vec3, VerticalTextAlignment, director, resources, Tween, tween,
} from 'cc';
import { getLang, setLang, t, LangCode } from '../core/Lang';
import { areaConditionHint, areaGoals, areaGoalText, areaKindNames, areaModeText, areaUnitSide, areaUsesCell, areaUsesDuration, mainCount, lastOfferTurn, newAreaGoal, validateAreaPlan } from '../core/AreaObjectives';
import { hexDistance, offsetToAxial } from '../core/HexGrid';
import { GameSession } from '../core/GameSession';
import { requiresHardcoreRestart } from '../core/GameMode';
import {
  PVP_DEFAULT_MISSION_PATH,
  PVP_FACTIONS,
  pvpFactionOf,
  pvpOpponentFactionFor,
  pvpParityLabel,
} from '../core/PvpConfig';
import type { PvpFactionConfig, PvpFactionId, PvpMatchMode, PvpSessionConfig } from '../core/PvpConfig';
import { PvpService, PvpServerEvent, PvpServerPlayer } from '../core/PvpService';
import { CustomMissionStore } from '../core/CustomMissionStore';
import {
  generateRandomMissionPackage,
  RANDOM_MISSION_TRANSIENT_IDS,
} from '../core/RandomMissionGenerator';
import type { RandomMissionTheater } from '../core/RandomMissionGenerator';
import { generateMultiRegionPackage } from '../core/MultiRegionGenerator';
import { initGameAudio, onMenuVolumesChanged, playBgmMenu, playUiClick } from '../audio/GameAudio';
import {
  CHAPTERS,
  DEFAULT_CHAPTER_ID,
  LEVELS,
  LevelMeta,
  MenuProgress,
  getChapter,
  getChapterLevels,
  getImportableMissionLevels,
} from '../core/LevelDB';
import { loginServer, registerServer, ServerProfile, syncServerProfile } from '../core/AuthService';
import { backupLegacyMissionSave, getActiveSaveKey, readActiveSaveRaw } from '../core/SaveSlot';
import { readCampaignRun } from '../core/CampaignRunStore';
import { MenuOperations } from './MenuOperations';
import { normalizeWeather } from '../core/Weather';
import { normalizeUnitLevel } from '../core/UnitLevel';
import { getAllUnitKinds, getUnitStats } from '../core/UnitDB';
import { selectablePlayerTankKinds } from '../core/PlayerTankSelection';
import { commanderHatchDisplaySize, fixedTankCommanderHatchTransform } from '../core/CommanderHatch';
import { TankRiderRenderer } from './TankRiderRenderer';
import { seatedInfantryKindForFaction } from './TankRiderVisual';
import { machineGunSpritePoint, machineGunSpriteCoordinates, isMachineGunMuzzleConfigured } from './MachineGunBurstGeometry';
import type { MachineGunSpriteTransform } from './MachineGunBurstGeometry';
import {
  ACTIVE_TERRAIN_CATEGORIES,
  activeTerrainCategoryForMission,
  ActiveTerrainCategory,
  activeTerrainCategoryForTheater,
  terrainCategoryForCode,
} from '../core/TerrainCatalog';
import { isAntiTankGunKind, isFootKind, isTankKind } from '../core/types';
import type { MissionData, MissionObjective, RoundEventConfig, SeasonType, TileDef, UnitKind, UnitLevel, UnitPlacement, WeatherType } from '../core/types';
import { checkChallenge, parseEditorSeed, readChallengePackage } from '../core/EditorChallenge';
import { validateRoundEvents } from '../core/RoundEvents';
import { loadMission } from '../core/MissionLoader';
import type { TurnEndEffectType, TurnEndEventRow } from '../core/TurnEndEventDB';
import { bindButtonPressScale } from './ButtonFeedback';
import { drawMilitaryPanel, MILITARY_UI, styleMilitaryLabel } from './MilitaryUI';
import { bindAdaptivePageLayout } from './AdaptivePageLayout';
import {
  applyAdaptiveResolution,
  createAdaptiveFullscreenMask,
  subscribeAdaptiveResolution,
  visibleSizeInRootSpace,
} from './ResolutionAdapter';
import {
  TANK_EXHAUST_LIFETIME_SCALE,
  TANK_EXHAUST_RADIUS_SCALE,
  tankExhaustPortWorldPosition,
} from './TankEngineExhaust';
import {
  TANK_ENGINE_VIBRATION_DEFAULT_ENABLED,
  tankEngineVibrationSample,
} from './TankEngineVibration';
import {
  SPLIT_TANK_KINDS,
  TANK_VISUAL_KINDS,
  SplitTankKind,
  TankVisualKind,
  splitTankGeometryConfigOf,
  splitTankVisualConfigOf,
  tankVisualAssetConfigOf,
  tankVisualConfigOf,
} from '../core/TankVisualDB';
import { GERMAN_LATE_WAR_VISUAL_KINDS, lateWarTankVisualAssetConfigOf } from '../core/TankCamouflage';

const { ccclass, property } = _decorator;

// ---------- 设计尺寸 ----------
const CANVAS_W = 1280;
const CANVAS_H = 720;
const UI_ROOT_SCALE = 1920 / CANVAS_W;

// 按钮栅格（6 列 × 2 行）
const LEVEL_BTN_W = 140;
const LEVEL_BTN_H = 120;
const LEVEL_GRID_GAP_X = 24;
const LEVEL_GRID_GAP_Y = 24;
const LEVEL_GRID_START_X = -410; // 第一列中心 x
const LEVEL_GRID_START_Y = -88;
const CHAPTER_BTN_W = 210;
const CHAPTER_BTN_H = 44;
const CHAPTER_BTN_GAP = 18;
const CHAPTER_VIEW_W = 760;
const CHAPTER_VIEW_H = 54;

// ---------- 颜色（延续军事风） ----------
const BG_TOP          = new Color( 40,  52,  38, 255);
const BG_MID          = new Color( 26,  34,  28, 255);
const BG_BOTTOM       = new Color( 13,  18,  17, 255);

const TEXT_PRIMARY    = MILITARY_UI.text;
const TEXT_DISABLED   = new Color(150, 150, 150, 200);
const TEXT_OUTLINE    = new Color(  0,   0,   0, 220);
const TEXT_TITLE      = MILITARY_UI.brass;
const TEXT_SUBTITLE   = MILITARY_UI.muted;
const TEXT_STAR       = new Color(238, 188,  75, 255);
const TEXT_DIVIDER    = new Color(214, 204, 168, 255);

const BTN_CONTINUE         = new Color(108, 89, 52, 255);
const BTN_CONTINUE_HOVER   = new Color(177, 118,  58, 245);
const BTN_CONTINUE_DISABLE = new Color( 56,  58,  56, 190);

const BTN_LEVEL_UNLOCKED  = MILITARY_UI.button;
const BTN_LEVEL_COMPLETED = new Color(65, 83, 57, 255);
const BTN_LEVEL_LOCKED    = new Color( 49,  51,  48, 210);
const BTN_LEVEL_BORDER    = MILITARY_UI.brass;

const ICON_BTN_BG         = new Color( 45,  50,  44, 230);
const ICON_BTN_BORDER     = new Color(204, 190, 142, 205);

const MENU_DIVIDER        = new Color(145, 138, 100, 210);

const MODAL_BACKDROP      = new Color(  0,   0,   0, 180);
const MODAL_PANEL_BG      = MILITARY_UI.panel;
const MODAL_PANEL_BORDER  = MILITARY_UI.border;
const MODAL_CLOSE_BG      = new Color(134,  49,  42, 245);


const LANG_BTN_IDLE       = new Color( 59,  64,  54, 235);
const LANG_BTN_ACTIVE     = new Color(145,  95,  44, 245);
const LANG_BTN_ACTIVE_BD  = new Color(240, 215, 150, 255);
const CHAPTER_BTN_IDLE    = new Color( 58,  66,  56, 235);
const CHAPTER_BTN_ACTIVE  = new Color(148,  96,  46, 245);
const CHAPTER_EMPTY_BG    = new Color( 42,  48,  42, 222);
const MODE_BTN_IDLE       = new Color( 55,  61,  53, 238);
const MODE_BTN_ACTIVE     = new Color(145,  95,  44, 245);
const DISPLAY_ONLY_EDITOR_SHADE = new Color(0, 0, 0, 125);
const EDITOR_BATTLEFIELD_EDGE = new Color(255, 232, 154, 245);

const AUTH_CARD_BG        = new Color( 44,  50,  42, 245);
const AUTH_CARD_ACTIVE    = new Color( 77,  88,  57, 248);
const AUTH_INPUT_BG       = new Color( 18,  22,  20, 245);
const AUTH_INPUT_BD       = new Color(116, 118,  92, 230);
const AUTH_PRIMARY        = new Color(150,  98,  48, 245);
const AUTH_OFFLINE        = new Color( 68,  82,  92, 245);
const AUTH_HINT           = new Color(202, 196, 174, 235);

type LoginMode = 'online' | 'offline';
type TankVisualDebugKey =
  | 'fitScale'
  | 'offsetForward'
  | 'offsetRight'
  | 'destroyedOffsetForward'
  | 'destroyedOffsetRight'
  | 'destroyedFitScale'
  | 'aspectRatioMul'
  | 'hullFitScale'
  | 'turretScale'
  | 'hullOffsetForward'
  | 'hullOffsetRight'
  | 'turretOffsetForward'
  | 'turretOffsetRight'
  | 'turretPivotX'
  | 'turretPivotY'
  | 'muzzleSpriteX'
  | 'muzzleSpriteY'
  | 'coaxialMuzzleSpriteX'
  | 'coaxialMuzzleSpriteY'
  | 'hullMuzzleSpriteX'
  | 'hullMuzzleSpriteY'
  | 'commanderHatchSpriteX'
  | 'commanderHatchSpriteY'
  | 'commanderHatchScale'
  | 'exhaustPort1Forward'
  | 'exhaustPort1Right'
  | 'exhaustPort2Forward'
  | 'exhaustPort2Right';
type TankVisualDebugDraft = Record<TankVisualDebugKey, number>;

// ---------- 工具类型 ----------
interface ButtonRefs {
  node: Node;
  graphics: Graphics;
  label: Label | null;
  /** 重绘按钮底（支持 hover / pressed / disabled 状态切换）。
   *  opts.border=true 时加一圈外描边（关卡按钮用）。 */
  redraw: (color: Color, opts?: { border?: boolean }) => void;
}

@ccclass('MainMenuScene')
export class MainMenuScene extends Component {
  @property({ tooltip: '点击关卡后切换到的战斗场景名（需要在 Cocos Build Settings 里已登记）' })
  battleSceneName: string = 'changjing2';

  // UI 根
  private bgNode: Node | null = null;
  private resolutionUnsubscribe: (() => void) | null = null;

  // 继续游戏按钮（需要 refresh 的组件）
  private continueBtn: ButtonRefs | null = null;
  private continueTitleLabel: Label | null = null;
  private continueSubLabel: Label | null = null;
  private continueEnabled: boolean = false;
  private operations: MenuOperations | null = null;
  private battleLoading = false;
  private pvpEntryBtn: ButtonRefs | null = null;
  private playerTankSelectBtn: ButtonRefs | null = null;
  private playerTankSelectLabel: Label | null = null;
  private selectedPlayerTankKind: UnitKind = 'sherman';

  // 关卡按钮池（对应所选章节的任务目录）
  private levelBtns: ButtonRefs[] = [];
  private chapterBtns: ButtonRefs[] = [];
  private selectedChapterId: string = DEFAULT_CHAPTER_ID;
  private levelGridRoot: Node | null = null;
  private chapterSubtitleLabel: Label | null = null;

  // 当前打开的模态；非 null 时主菜单点击被遮罩吞掉
  private modalRoot: Node | null = null;
  private pvpFlow: MainMenuPvpFlow | null = null;

  private authNameLabel: Label | null = null;
  private authStatusLabel: Label | null = null;

  // 设置 UI 组件引用（只在设置模态打开时有效）
  private settingsRefs: {
    bgmLabel: Label | null;
    sfxLabel: Label | null;
    langZhBtn: ButtonRefs | null;
    langEnBtn: ButtonRefs | null;
  } | null = null;

  onLoad() {
    applyAdaptiveResolution();
    // 兜底：如果用户把 menu 挂成了 Canvas 的兄弟节点（而非子节点），UI 相机看不到它。
    // 在这里自动找场景里的 Canvas 并 reparent 过去。
    // 注意：Cocos Creator 3.8 的 Component 上没有 getComponentInParent，得自己沿父链找。
    const canvasAncestor = findCanvasAncestor(this.node);
    if (!canvasAncestor) {
      const canvasNode = findFirstCanvasNode();
      if (canvasNode) {
        console.warn('[MainMenuScene] menu 不在 Canvas 下（parent=',
          this.node.parent ? this.node.parent.name : null,
          '），自动 reparent 到', canvasNode.name);
        this.node.setParent(canvasNode);
      } else {
        console.error('[MainMenuScene] 场景里找不到 Canvas 组件，UI 不会显示！');
      }
    }

    // 把 menu 根节点提到 Canvas 子节点列表最末，避免被其他 UI 遮挡
    const parentNode = this.node.parent;
    if (parentNode) this.node.setSiblingIndex(parentNode.children.length - 1);

    // Canvas 的 UI 相机只渲染 UI_2D 层。编辑器里新建空节点默认是 DEFAULT 层，
    // 会被过滤掉 → 黑屏。这里强制拉回 UI_2D 避免用户踩坑。
    this.node.layer = Layers.Enum.UI_2D;

    // 归零本地坐标：编辑器里把节点从场景根拖进 Canvas 时会保留世界坐标，
    // 本地位置会变成 (-640,-360) 让整个菜单跑到 Canvas 左下角。
    this.node.setPosition(0, 0, 0);
    this.node.setScale(UI_ROOT_SCALE, UI_ROOT_SCALE, 1);

    // 每次进菜单读一次持久化语言，确保设置面板里切的语言已生效
    const menuState = MenuProgress.load();
    setLang(menuState.lang);
    this.selectedChapterId = getChapter(menuState.selectedChapterId) ? menuState.selectedChapterId : DEFAULT_CHAPTER_ID;
    this.selectedPlayerTankKind = menuState.selectedPlayerTankKind;
    GameSession.setSelectedPlayerTankKind(this.selectedPlayerTankKind);

    this.buildBackground();
    this.buildHomeArtwork();
    this.buildTitle();
    this.buildHomeNavigation();
    this.buildTopIcons();
    this.buildVersion();
    this.resolutionUnsubscribe = subscribeAdaptiveResolution(() => this.rebuildBackgroundForResolution());

    this.refreshContinueButton();
    this.refreshLevelButtons();

    initGameAudio();
    playBgmMenu();

    const returnPage = GameSession.consumeBattleMenuReturn();
    if (returnPage) this.operations?.open(returnPage.kind, returnPage.tab);

    if (GameSession.consumePvpSelectionRequest()) {
      this.openPvpHome();
    }

    this.scheduleOnce(() => {
      if (!getAuthSession()) this.openLoginGate();
      this.refreshAuthBadge();
    }, 0);
  }

  onDestroy() {
    this.operations?.close();
    this.resolutionUnsubscribe?.();
    this.resolutionUnsubscribe = null;
  }

  // ================================================================
  // 背景：双段渐变（Graphics 画多条横条模拟）+ 顶部一条装饰线
  // ================================================================
  private buildBackground() {
    this.bgNode = createMenuBackground(this.node, 'MenuBG', UI_ROOT_SCALE);
  }

  private rebuildBackgroundForResolution() {
    if (this.bgNode?.isValid) this.bgNode.destroy();
    this.bgNode = null;
    this.buildBackground();
    this.bgNode?.setSiblingIndex(0);
  }

  // ================================================================
  // 标题（主文 + 副文）
  // ================================================================
  private buildTitle() {
    const title = this.makeLabel(this.node, t('menu.title'),
      -305, 260, 570, 80, 58, TEXT_PRIMARY);
    title.horizontalAlign = HorizontalTextAlignment.LEFT;
    title.isBold = true;

    const sub = this.makeLabel(this.node, t('menu.subtitle'),
      -305, 207, 570, 30, 17, TEXT_TITLE);
    sub.horizontalAlign = HorizontalTextAlignment.LEFT;

    const rule = new Node('TitleRule');
    rule.layer = this.node.layer;
    rule.addComponent(UITransform).setContentSize(360, 14);
    rule.setPosition(-410, 176, 0);
    const g = rule.addComponent(Graphics);
    g.strokeColor = MENU_DIVIDER;
    g.lineWidth = 1;
    g.moveTo(-180, 0);
    g.lineTo(148, 0);
    g.stroke();
    g.fillColor = TEXT_TITLE;
    g.rect(-180, -1, 38, 2);
    g.fill();
    this.node.addChild(rule);
  }

  private buildHomeArtwork() {
    const root = new Node('HomeArtwork');
    root.layer = this.node.layer;
    root.addComponent(UITransform).setContentSize(560, 510);
    root.setPosition(280, -10);
    this.node.addChild(root);
    const g = root.addComponent(Graphics);
    g.strokeColor = new Color(196, 163, 101, 25); g.lineWidth = 1;
    for (const r of [192, 224]) { g.circle(0, 20, r); g.stroke(); }
    for (let i = 0; i < 48; i++) {
      const a = i * Math.PI / 24, r = i % 4 === 0 ? 211 : 219;
      g.moveTo(Math.cos(a) * r, 20 + Math.sin(a) * r);
      g.lineTo(Math.cos(a) * 224, 20 + Math.sin(a) * 224); g.stroke();
    }
    g.fillColor = new Color(0, 0, 0, 40); g.ellipse(0, -87, 228, 12); g.fill();
    const vehicle = new Node('ShermanArtwork');
    vehicle.layer = root.layer;
    vehicle.addComponent(UITransform).setContentSize(520, 245);
    vehicle.setPosition(0, 26);
    const sprite = vehicle.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    root.addChild(vehicle);
    resources.load('textures/ui/loading_sherman_side/spriteFrame', SpriteFrame, (error, frame) => {
      if (!error && vehicle.isValid && frame) sprite.spriteFrame = frame;
    });
    const name = this.makeLabel(root, 'M4 SHERMAN', 0, -161, 520, 38, 28, TEXT_PRIMARY);
    name.isBold = true;
    this.makeLabel(root, t('menu.subtitle'), 0, -198, 520, 24, 14, TEXT_SUBTITLE);
    g.strokeColor = new Color(196, 163, 101, 90);
    g.moveTo(-28, -130); g.lineTo(28, -130); g.stroke();
  }

  // ================================================================
  // 继续游戏（大按钮 + 存档摘要副文）
  // ================================================================
  private buildContinueButton() {
    const btn = this.makeRectButton(
      this.node, 0, 126, 420, 58, BTN_CONTINUE,
      () => this.onClickContinue(),
    );
    this.continueBtn = btn;

    // 两行文字：主（"继续游戏"）+ 副（"回合 5 · 攻击阶段 · 诺曼底"）
    this.continueTitleLabel = this.makeLabel(btn.node, t('menu.continue'),
      0, 10, 400, 28, 24, TEXT_PRIMARY);
    this.continueTitleLabel.enableOutline = true;
    this.continueTitleLabel.outlineColor = TEXT_OUTLINE;
    this.continueTitleLabel.outlineWidth = 2;

    this.continueSubLabel = this.makeLabel(btn.node, '',
      0, -13, 400, 20, 15, TEXT_PRIMARY);
  }

  private buildHomeNavigation() {
    this.operations = new MenuOperations(this.node, {
      back: () => {},
      start: (level, challenge) => this.onClickLevel(level, challenge),
      editor: () => this.loadLevelEditorScene(),
      tankDebug: () => this.openTankVisualDebugger(),
      playtestRecords: () => this.openPlaytestRecords(),
      tankPicker: () => this.openPlayerTankPicker(),
      prototype3d: () => director.loadScene('prototype3d'),
    });
    const entries: Array<[string, string, () => void]> = [
      ['Missions', 'menu.operations.mission', () => this.openOperationsEntry('mission')],
      ['Campaigns', 'menu.operations.campaign', () => this.openOperationsEntry('campaign')],
      ['Pvp', 'menu.operations.pvp', () => this.openPvpHome()],
      ['Editor', 'menu.operations.editor', () => this.loadLevelEditorScene()],
      ['Settings', 'menu.operations.settings', () => this.openSettings()],
    ];
    if (BUILD_FEATURES.testChapter || BUILD_FEATURES.tankVisualDebugger || BUILD_FEATURES.playerTankSelection) {
      entries.push(['Tests', 'menu.operations.tests', () => this.operations?.openTests()]);
    }
    entries.forEach(([name, key, open], i) => {
      const button = this.makeRectButton(this.node, -426, 108 - i * 62, 328, 50,
        i === 0 ? BTN_CONTINUE : BTN_LEVEL_UNLOCKED, open);
      button.node.name = `Home${name}`;
      const label = this.makeLabel(button.node, t(key), 8, 0, 228, 38, 21, TEXT_PRIMARY);
      label.horizontalAlign = HorizontalTextAlignment.LEFT;
      const arrowNode = new Node('Arrow'); arrowNode.layer = button.node.layer;
      arrowNode.addComponent(UITransform).setContentSize(328, 50);
      button.node.addChild(arrowNode);
      const arrow = arrowNode.addComponent(Graphics);
      arrow.strokeColor = TEXT_TITLE; arrow.lineWidth = 1;
      arrow.moveTo(137, -4); arrow.lineTo(141, 0); arrow.lineTo(137, 4); arrow.stroke();
    });
  }

  private openOperationsEntry(kind: 'mission' | 'campaign', tab = 'europe') {
    const missionSave = kind === 'mission' ? readSaveSafe() : null;
    const campaignSave = kind === 'campaign' ? readCampaignRun() : null;
    if (!missionSave && !campaignSave) {
      this.operations?.open(kind, tab);
      return;
    }
    this.closeModal();
    const { panel } = this.openModal(t('menu.operations.saveTitle'), 640, 300);
    const name = campaignSave
      ? t(campaignSave.runtime.campaign.titleKey)
      : missionSave?.missionSource?.type === 'custom'
        ? CustomMissionStore.load(missionSave.missionSource.packageId)?.mission.name ?? t('menu.operations.tab.custom')
        : t(LEVELS.find(level => level.missionId === missionSave?.missionId)?.titleKey ?? 'menu.operations.mission');
    const turn = campaignSave?.save.turn ?? missionSave?.turn ?? 1;
    this.makeLabel(panel, t('menu.operations.saveSummary', { name, turn }), 0, 40, 560, 50, 22, TEXT_TITLE);
    this.makeLabel(panel, t('menu.operations.overwriteHint'), 0, -9, 560, 46, 17, TEXT_SUBTITLE);
    const resume = this.makeRectButton(panel, -145, -89, 250, 48, BTN_LEVEL_COMPLETED, () => {
      this.closeModal();
      if (campaignSave) {
        GameSession.resumeCampaign(campaignSave);
        this.loadBattleScene();
      } else this.onClickContinue();
    });
    this.makeLabel(resume.node, t('menu.continue'), 0, 0, 230, 38, 23, TEXT_PRIMARY);
    const fresh = this.makeRectButton(panel, 145, -89, 250, 48, BTN_CONTINUE, () => {
      this.closeModal();
      this.operations?.open(kind, tab);
    });
    this.makeLabel(fresh.node, t('menu.operations.newGame'), 0, 0, 230, 38, 23, TEXT_PRIMARY);
  }

  private showSaveUnavailable() {
    this.closeModal();
    const { panel } = this.openModal(t('menu.operations.saveTitle'), 580, 240);
    this.makeLabel(panel, t('menu.operations.saveUnavailable'), 0, -5, 510, 108, 20, TEXT_SUBTITLE);
  }

  private ensurePvpFlow(): MainMenuPvpFlow {
    if (!this.pvpFlow) {
      this.pvpFlow = new MainMenuPvpFlow({
        layer: this.node.layer,
        palette: {
          textTitle: TEXT_TITLE,
          textPrimary: TEXT_PRIMARY,
          textSubtitle: TEXT_SUBTITLE,
          textDisabled: TEXT_DISABLED,
          textDivider: TEXT_DIVIDER,
          textOutline: TEXT_OUTLINE,
          menuDivider: MENU_DIVIDER,
          modalPanelBorder: MODAL_PANEL_BORDER,
          modalCloseBg: MODAL_CLOSE_BG,
          iconBtnBg: ICON_BTN_BG,
          btnContinue: BTN_CONTINUE,
          btnContinueDisable: BTN_CONTINUE_DISABLE,
          btnLevelUnlocked: BTN_LEVEL_UNLOCKED,
          btnLevelLocked: BTN_LEVEL_LOCKED,
          modeBtnActive: MODE_BTN_ACTIVE,
        },
        openModal: (title, width, height) => this.openModal(title, width, height),
        closeModal: immediate => this.closeModal(immediate),
        setModalName: name => { if (this.modalRoot) this.modalRoot.name = name; },
        makeRectButton: (parent, x, y, w, h, color, onClick) =>
          this.makeRectButton(parent, x, y, w, h, color, onClick),
        makeLabel: (parent, text, x, y, w, h, fontSize, color) =>
          this.makeLabel(parent, text, x, y, w, h, fontSize, color),
        makeInputField: (parent, x, y, w, h, placeholder, isPassword, initialValue) =>
          this.makeInputField(parent, x, y, w, h, placeholder, isPassword, initialValue),
        onStartPvpBattle: () => {
          this.loadBattleScene();
        },
      });
    }
    return this.pvpFlow;
  }

  private openPvpHome() {
    this.ensurePvpFlow().openHome();
  }

  private clearPvpListener() {
    this.pvpFlow?.clearListener();
  }

  private refreshContinueButton() {
    if (!this.continueBtn) return;
    const save = readSaveSafe();
    this.continueEnabled = !!save;

    if (save) {
      this.continueBtn.redraw(BTN_CONTINUE);
      if (this.continueTitleLabel) {
        this.continueTitleLabel.string = t('menu.continue');
        this.continueTitleLabel.color = TEXT_PRIMARY;
      }
      if (this.continueSubLabel) {
        const lvl = LEVELS.find(l => l.missionId === save.missionId);
        const customPkg = save.missionSource?.type === 'custom'
          ? CustomMissionStore.load(save.missionSource.packageId)
          : null;
        const missionTitle = customPkg?.mission.name || (lvl ? t(lvl.titleKey) : save.missionId);
        const phaseStr = save.phase === 'player'
          ? t('menu.phase.player')
          : t('menu.phase.enemy');
        this.continueSubLabel.string = t('menu.continueSummary', {
          turn: save.turn,
          phase: phaseStr,
          mission: missionTitle,
        });
        this.continueSubLabel.color = TEXT_PRIMARY;
      }
    } else {
      this.continueBtn.redraw(BTN_CONTINUE_DISABLE);
      if (this.continueTitleLabel) {
        this.continueTitleLabel.string = t('menu.noSave');
        this.continueTitleLabel.color = TEXT_DISABLED;
      }
      if (this.continueSubLabel) {
        this.continueSubLabel.string = '';
      }
    }
  }

  private onClickContinue() {
    if (this.battleLoading) return;
    let slot: string;
    let raw: string | null;
    try {
      slot = getActiveSaveKey();
      raw = readActiveSaveRaw();
    } catch (error) {
      this.showLegacyRestartError(error);
      return;
    }
    if (!raw) return;
    const save = readSaveSafe(raw);
    if (!save) return;
    const packageId = save.missionSource?.type === 'custom' ? save.missionSource.packageId : null;
    const pkg = packageId ? CustomMissionStore.load(packageId) : null;
    const level = packageId ? null : LEVELS.find(item => item.missionId === save.missionId);
    if (packageId ? pkg?.mission.id !== save.missionId
      : !level || (!BUILD_FEATURES.testChapter && level.missionPath === 'missions/mission_test')) {
      this.showSaveUnavailable();
      return;
    }

    const launch = (resume: boolean) => {
      GameSession.setSelectedPlayerTankKind(save.playerTank?.kind ?? save.sherman.kind);
      if (packageId) {
        const random = packageId.startsWith('generated_random_') || packageId.startsWith('generated_multi_region');
        GameSession.setMissionMenuTab(random ? 'random' : 'custom');
        if (resume) GameSession.resumeCustomMission(packageId);
        else GameSession.selectCustomMission(packageId);
      } else if (level) {
        GameSession.setMissionMenuTab(level.chapterId === 'pacific' ? 'pacific' : 'europe');
        if (resume) GameSession.resumeMission(level.id, level.missionPath);
        else GameSession.selectMission(level.id, level.missionPath);
      }
      this.loadBattleScene();
    };

    if (!requiresHardcoreRestart(save.gameMode)) {
      launch(true);
      return;
    }
    try {
      backupLegacyMissionSave(slot, raw, pkg);
    } catch (error) {
      this.showLegacyRestartError(error);
      return;
    }
    this.closeModal();
    const { panel } = this.openModal(t('menu.operations.legacyRestartTitle'), 640, 300);
    this.makeLabel(panel, t('menu.operations.legacyRestartHint'), 0, 8, 550, 110, 20, TEXT_SUBTITLE);
    const cancel = this.makeRectButton(panel, -133, -89, 230, 48, BTN_CONTINUE, () => this.closeModal());
    this.makeLabel(cancel.node, t('menu.operations.legacyRestartCancel'), 0, 0, 210, 38, 21, TEXT_PRIMARY);
    const confirm = this.makeRectButton(panel, 133, -89, 230, 48, BTN_LEVEL_COMPLETED, () => {
      if (this.battleLoading) return;
      try {
        if (getActiveSaveKey() !== slot || readActiveSaveRaw() !== raw
          || (packageId && JSON.stringify(CustomMissionStore.load(packageId)) !== JSON.stringify(pkg))) {
          throw new Error('The active save or mission package changed');
        }
      } catch (error) {
        this.showLegacyRestartError(error);
        return;
      }
      this.closeModal();
      launch(false);
    });
    this.makeLabel(confirm.node, t('menu.operations.legacyRestartConfirm'), 0, 0, 210, 38, 21, TEXT_PRIMARY);
  }

  private showLegacyRestartError(error: unknown) {
    console.warn('[Save] Legacy restart unavailable:', error);
    this.closeModal();
    const { panel } = this.openModal(t('menu.operations.legacyRestartTitle'), 580, 240);
    this.makeLabel(panel, t('menu.operations.legacyRestartFailed'), 0, -5, 510, 108, 20, TEXT_SUBTITLE);
  }

  private buildChapterTabs() {
    this.chapterBtns = [];
    const chapters = CHAPTERS.slice().sort((a, b) => a.order - b.order);
    const totalW = chapters.length * CHAPTER_BTN_W + Math.max(0, chapters.length - 1) * CHAPTER_BTN_GAP;
    const contentW = Math.max(CHAPTER_VIEW_W, totalW);

    const viewport = new Node('ChapterTabsViewport');
    viewport.layer = this.node.layer;
    viewport.addComponent(UITransform).setContentSize(CHAPTER_VIEW_W, CHAPTER_VIEW_H);
    viewport.setPosition(0, 54, 0);
    viewport.addComponent(Mask);
    this.node.addChild(viewport);

    const sv = viewport.addComponent(ScrollView);
    sv.horizontal = true;
    sv.vertical = false;
    sv.inertia = true;
    sv.brake = 0.55;
    sv.cancelInnerEvents = false;

    const content = new Node('ChapterTabsContent');
    content.layer = this.node.layer;
    const cut = content.addComponent(UITransform);
    cut.setAnchorPoint(0.5, 0.5);
    cut.setContentSize(contentW, CHAPTER_VIEW_H);
    content.setPosition(0, 0, 0);
    viewport.addChild(content);
    sv.content = content;

    const startX = -totalW / 2 + CHAPTER_BTN_W / 2;
    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i]!;
      const x = startX + i * (CHAPTER_BTN_W + CHAPTER_BTN_GAP);
      const btn = this.makeRectButton(
        content, x, 0, CHAPTER_BTN_W, CHAPTER_BTN_H,
        CHAPTER_BTN_IDLE, () => this.onClickChapter(chapter.id),
      );
      btn.node.name = `ChapterBtn_${chapter.id}`;
      const label = this.makeLabel(btn.node, t(chapter.titleKey), 0, 0, CHAPTER_BTN_W - 18, 28, 20, TEXT_PRIMARY);
      label.enableOutline = true;
      label.outlineColor = TEXT_OUTLINE;
      label.outlineWidth = 2;
      btn.label = label;
      this.chapterBtns.push(btn);
    }
    this.chapterSubtitleLabel = this.makeLabel(this.node, '', 0, 14, 700, 24, 17, TEXT_SUBTITLE);
    this.refreshChapterTabs();
  }

  private refreshChapterTabs() {
    const chapters = CHAPTERS.slice().sort((a, b) => a.order - b.order);
    for (let i = 0; i < this.chapterBtns.length; i++) {
      const chapter = chapters[i];
      const btn = this.chapterBtns[i];
      if (!chapter || !btn) continue;
      const active = chapter.id === this.selectedChapterId;
      btn.redraw(active ? CHAPTER_BTN_ACTIVE : CHAPTER_BTN_IDLE, { border: active });
      if (btn.label) {
        btn.label.string = t(chapter.titleKey);
        btn.label.color = active ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }
    const current = getChapter(this.selectedChapterId) ?? getChapter(DEFAULT_CHAPTER_ID);
    if (this.chapterSubtitleLabel && current) {
      this.chapterSubtitleLabel.string = t(current.subtitleKey);
    }
  }

  private onClickChapter(chapterId: string) {
    if (chapterId === this.selectedChapterId) return;
    this.selectedChapterId = getChapter(chapterId) ? chapterId : DEFAULT_CHAPTER_ID;
    MenuProgress.setSelectedChapterId(this.selectedChapterId);
    this.refreshChapterTabs();
    this.buildLevelGrid();
    this.refreshLevelButtons();
  }

  // ================================================================
  // 关卡栅格（6 列；超过两行时压缩纵向尺寸）
  // ================================================================
  private buildLevelGrid() {
    if (this.levelGridRoot && this.levelGridRoot.isValid) this.levelGridRoot.destroy();
    this.levelBtns = [];

    const root = new Node('LevelGridRoot');
    root.layer = this.node.layer;
    root.addComponent(UITransform).setContentSize(CANVAS_W, 300);
    root.setPosition(0, 0, 0);
    this.node.addChild(root);
    this.levelGridRoot = root;

    const levels = getChapterLevels(this.selectedChapterId);
    if (levels.length === 0) {
      const panelW = 520;
      const panelH = 126;
      const panel = new Node('ChapterEmptyPanel');
      panel.layer = this.node.layer;
      panel.addComponent(UITransform).setContentSize(panelW, panelH);
      panel.setPosition(0, -130, 0);
      const pg = panel.addComponent(Graphics);
      drawFieldPanel(pg, panelW, panelH, CHAPTER_EMPTY_BG, MENU_DIVIDER, TEXT_TITLE);
      root.addChild(panel);
      const title = this.makeLabel(panel, t('chapter.empty.title'), 0, 24, panelW - 48, 32, 24, TEXT_TITLE);
      title.enableOutline = true;
      title.outlineColor = TEXT_OUTLINE;
      title.outlineWidth = 2;
      const body = this.makeLabel(panel, t('chapter.empty.body'), 0, -20, panelW - 64, 42, 17, TEXT_SUBTITLE);
      body.overflow = Label.Overflow.RESIZE_HEIGHT;
      body.enableWrapText = true;
      body.lineHeight = 22;
      return;
    }

    const gridRows = Math.ceil(levels.length / 6);
    const buttonH = gridRows > 2 ? 88 : LEVEL_BTN_H;
    const gapY = gridRows > 2 ? 18 : LEVEL_GRID_GAP_Y;
    for (let i = 0; i < levels.length; i++) {
      const meta = levels[i];
      const col = i % 6;
      const row = Math.floor(i / 6);
      const x = LEVEL_GRID_START_X + col * (LEVEL_BTN_W + LEVEL_GRID_GAP_X);
      const y = LEVEL_GRID_START_Y - row * (buttonH + gapY);

      const btn = this.makeRectButton(
        root, x, y, LEVEL_BTN_W, buttonH,
        BTN_LEVEL_LOCKED, () => this.onClickLevel(meta),
      );
      btn.node.name = `LevelBtn_${meta.entryKind ?? 'mission'}_${meta.id}`;

      // 左上角大编号
      const idStr = meta.badgeOverride ?? (meta.id > 0 ? String(meta.id).padStart(2, '0') : 'T');
      const idLabel = this.makeLabel(btn.node, idStr,
        -LEVEL_BTN_W / 2 + 32, buttonH / 2 - 26, 60, 36, 30, TEXT_PRIMARY);
      idLabel.horizontalAlign = HorizontalTextAlignment.LEFT;
      idLabel.enableOutline = true;
      idLabel.outlineColor = TEXT_OUTLINE;
      idLabel.outlineWidth = 2;
      idLabel.node.name = 'IdLabel';

      // 右上角 ★（仅通关显示）
      const starLabel = this.makeLabel(btn.node, '★',
        LEVEL_BTN_W / 2 - 20, buttonH / 2 - 22, 24, 24, 22, TEXT_STAR);
      starLabel.enableOutline = true;
      starLabel.outlineColor = TEXT_OUTLINE;
      starLabel.outlineWidth = 2;
      starLabel.node.name = 'StarLabel';
      starLabel.node.active = false;

      // 正中 🔒（仅未解锁显示）
      const lockLabel = this.makeLabel(btn.node, '🔒',
        0, 6, 60, 48, 40, TEXT_DISABLED);
      lockLabel.node.name = 'LockLabel';
      lockLabel.node.active = false;

      // 底部居中标题：英文过长时自动换行；锚点在下沿，文本自下往上排布以保持在按钮绿色区域内
      const titlePadX = 8;
      const titleW = LEVEL_BTN_W - titlePadX * 2;
      const titleBottomInset = 10;
      const titleN = new Node('TitleLabel');
      titleN.layer = this.node.layer;
      const titleUt = titleN.addComponent(UITransform);
      titleUt.setAnchorPoint(0.5, 0);
      titleUt.setContentSize(titleW, 24);
      titleN.setPosition(0, -buttonH / 2 + titleBottomInset, 0);
      const titleLabel = titleN.addComponent(Label);
      titleLabel.string = meta.titleOverride ?? t(meta.titleKey);
      titleLabel.fontSize = 16;
      titleLabel.lineHeight = 20;
      titleLabel.color = TEXT_PRIMARY;
      titleLabel.overflow = Label.Overflow.RESIZE_HEIGHT;
      titleLabel.enableWrapText = true;
      titleLabel.horizontalAlign = HorizontalTextAlignment.CENTER;
      titleLabel.verticalAlign = VerticalTextAlignment.BOTTOM;
      titleLabel.enableOutline = true;
      titleLabel.outlineColor = TEXT_OUTLINE;
      titleLabel.outlineWidth = 2;
      btn.node.addChild(titleN);

      this.levelBtns.push(btn);
    }
  }

  private refreshLevelButtons() {
    const levels = getChapterLevels(this.selectedChapterId);
    for (let i = 0; i < this.levelBtns.length; i++) {
      const meta = levels[i];
      const btn = this.levelBtns[i];
      if (!meta || !btn) continue;
      const unlocked = meta.alwaysUnlocked === true
        || meta.entryKind === 'random'
        || MenuProgress.isUnlocked(meta.id, meta.chapterId);
      const completed = MenuProgress.isCompleted(meta.id, meta.chapterId);

      const color = !unlocked
        ? BTN_LEVEL_LOCKED
        : (completed ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED);
      btn.redraw(color, { border: true });

      // 子标签可见性
      const star = btn.node.getChildByName('StarLabel');
      const lock = btn.node.getChildByName('LockLabel');
      const idl  = btn.node.getChildByName('IdLabel');
      const tit  = btn.node.getChildByName('TitleLabel');
      const titleLabel = tit?.getComponent(Label);
      if (titleLabel) titleLabel.string = meta.titleOverride ?? t(meta.titleKey);
      if (star) star.active = completed;
      if (lock) lock.active = !unlocked;
      if (idl)  idl.active  = unlocked;   // 锁定关卡不显示数字，只显示 🔒
      if (tit)  tit.active  = unlocked;
    }
  }

  private rebuildLevelGridBehindModal() {
    this.operations?.refreshCustomCatalog();
    if (this.modalRoot && this.modalRoot.isValid) {
      this.modalRoot.setSiblingIndex(this.node.children.length - 1);
    }
  }

  private onClickLevel(meta: LevelMeta, challenge?: import('../core/StandardCampaign').RoadChallenge) {
    if (this.battleLoading) return;
    if (!meta.alwaysUnlocked && meta.entryKind !== 'random' && !MenuProgress.isUnlocked(meta.id, meta.chapterId)) {
      console.log('[Menu] 关卡未解锁:', meta.id);
      return;
    }
    if (meta.entryKind === 'editor') {
      this.loadLevelEditorScene();
      return;
    }
    GameSession.setMissionMenuTab(meta.entryKind === 'random' ? 'random'
      : meta.entryKind === 'custom' ? 'custom'
      : meta.chapterId === 'pacific' ? 'pacific' : 'europe');
    if (meta.entryKind === 'custom') {
      if (!meta.customPackageId || !CustomMissionStore.load(meta.customPackageId)) {
        console.warn('[Menu] custom mission missing:', meta.customPackageId);
        this.rebuildLevelGridBehindModal();
        return;
      }
      GameSession.selectCustomMission(meta.customPackageId);
      this.loadBattleScene();
      return;
    }
    if (meta.entryKind === 'random') {
      if (!meta.randomTheater) {
        console.warn('[Menu] random mission entry missing theater:', meta.id);
        return;
      }
      try {
        const pkg = meta.randomMultiRegion ? generateMultiRegionPackage(Date.now()) : generateRandomMissionPackage(meta.randomTheater, Date.now(), {
          season: meta.randomSeason,
          snowCover: meta.randomSnowCover,
        });
        const packageId = CustomMissionStore.saveTransient(
          meta.randomMultiRegion ? 'generated_multi_region' : meta.randomSeason && meta.randomSeason !== 'summer'
            ? `${RANDOM_MISSION_TRANSIENT_IDS[meta.randomTheater]}_${meta.randomSeason}${meta.randomSnowCover === 'none' ? '_bare' : ''}`
            : RANDOM_MISSION_TRANSIENT_IDS[meta.randomTheater],
          pkg,
        );
        GameSession.selectCustomMission(packageId);
        this.loadBattleScene();
      } catch (error) {
        console.error('[Menu] random mission generation failed:', meta.randomTheater, error);
      }
      return;
    }
    if (meta.entryKind === 'campaign') {
      if (!meta.campaignId) {
        console.warn('[Menu] campaign entry missing campaignId:', meta.id);
        return;
      }
      if (!GameSession.selectCampaign(meta.id, meta.campaignId, challenge)) return;
      this.loadBattleScene();
      return;
    }
    GameSession.selectMission(meta.id, meta.missionPath);
    this.loadBattleScene();
  }

  // ================================================================
  // 右上角 icon 按钮（⚙ 设置、? 说明）
  // ================================================================
  private buildTopIcons() {
    const help = this.makeCircleButton(this.node, 602, 320, 24, '?', () => this.openHelp());
    help.node.name = 'HelpIcon';
    const account = this.makeCircleButton(this.node, 542, 320, 24, 'ID', () => this.openLoginGate());
    account.node.name = 'AccountIcon';
    this.authNameLabel = this.makeLabel(this.node, '', 422, 320, 170, 24, 16, TEXT_SUBTITLE);
    this.authNameLabel.horizontalAlign = HorizontalTextAlignment.RIGHT;
  }

  private refreshPlayerTankSelectButton() {
    if (!this.playerTankSelectLabel) return;
    this.playerTankSelectLabel.string = t('menu.tankSelect.button', {
      tank: t(`unit.name.${this.selectedPlayerTankKind}`),
    });
  }

  private openPlayerTankPicker() {
    if (!BUILD_FEATURES.playerTankSelection) return;
    this.closeModal();
    const { panel } = this.openModal(t('menu.tankSelect.title'), CANVAS_W, CANVAS_H);
    this.makeLabel(panel, t('menu.tankSelect.hint'), 0, 258, 1000, 28, 16, TEXT_SUBTITLE);

    const kinds = selectablePlayerTankKinds();
    const columns = 4;
    const buttonW = 214;
    const buttonH = 48;
    const gapX = 22;
    const gapY = 62;
    const startX = -(buttonW + gapX) * 1.5;
    const startY = 196;
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i]!;
      const col = i % columns;
      const row = Math.floor(i / columns);
      const active = kind === this.selectedPlayerTankKind;
      const btn = this.makeRectButton(
        panel,
        startX + col * (buttonW + gapX),
        startY - row * gapY,
        buttonW,
        buttonH,
        active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
        () => this.selectPlayerTank(kind),
      );
      btn.node.name = `PlayerTankOption_${kind}`;
      const label = this.makeLabel(
        btn.node,
        `${active ? '✓ ' : ''}${t(`unit.name.${kind}`)}`,
        0,
        0,
        buttonW - 20,
        30,
        18,
        active ? TEXT_TITLE : TEXT_PRIMARY,
      );
      label.overflow = Label.Overflow.SHRINK;
      label.enableOutline = true;
      label.outlineColor = TEXT_OUTLINE;
      label.outlineWidth = 2;
    }
  }

  private selectPlayerTank(kind: UnitKind) {
    if (!BUILD_FEATURES.playerTankSelection) return;
    if (!isTankKind(kind)) return;
    this.selectedPlayerTankKind = kind;
    GameSession.setSelectedPlayerTankKind(kind);
    MenuProgress.setSelectedPlayerTankKind(kind);
    syncServerProfile(MenuProgress.load());
    this.refreshPlayerTankSelectButton();
    this.closeModal();
  }

  private refreshAuthBadge() {
    if (!this.authNameLabel) return;
    const s = getAuthSession();
    if (!s) {
      this.authNameLabel.string = authText('auth.badge.none');
      this.authNameLabel.color = TEXT_DISABLED;
      return;
    }
    this.authNameLabel.string = s.mode === 'online'
      ? authText('auth.badge.online', { name: s.username || authText('auth.defaultUser') })
      : authText('auth.badge.offline');
    this.authNameLabel.color = s.mode === 'online' ? TEXT_TITLE : TEXT_SUBTITLE;
  }

  // ================================================================
  // 版本号（右下角）
  // ================================================================
  private buildVersion() {
    const label = this.makeLabel(this.node, t('menu.version', { v: GAME_VERSION, b: GAME_BUILD }),
      500, -340, 260, 20, 14, TEXT_DISABLED);
    label.horizontalAlign = HorizontalTextAlignment.RIGHT;
  }

  private openPlaytestRecords() {
    if (!BUILD_FEATURES.localPlaytest) return;
    this.closeModal();
    const { panel } = this.openModal(t('playtest.title'), 1100, 600);
    const query = this.makeInputField(panel, -302, 204, 422, 42, t('playtest.filterHint'), false);
    const experiment = this.makeInputField(panel, 240, 204, 248, 42, t('playtest.experiment'), false, playtestExperiment());
    const result = new Node('PlaytestResults');
    result.layer = panel.layer;
    panel.addChild(result);
    let records: PlaytestRecord[] = [];
    let library: PlaytestRecord[] = [];
    let loading = typeof indexedDB !== 'undefined';
    let selected = 0;
    let page = 0;
    let storageError = false;
    const pageSize = 7;
    const leftAligned = (parent: Node, value: string, x: number, y: number, w: number, h: number, size: number, color: Color) => {
      const label = this.makeLabel(parent, value, x, y, w, h, size, color);
      label.horizontalAlign = HorizontalTextAlignment.LEFT;
      label.overflow = Label.Overflow.SHRINK;
      return label;
    };
    const control = (parent: Node, title: string, x: number, y: number, width: number, onClick: () => void) => {
      const btn = this.makeRectButton(parent, x, y, width, 38, BTN_CONTINUE, onClick);
      this.makeLabel(btn.node, title, 0, 0, width - 12, 32, 17, TEXT_PRIMARY);
    };
    const download = (data: PlaytestRecord | PlaytestRecord[], name: string, status: Label) => {
      const json = JSON.stringify(data, null, 2);
      try {
        if (typeof document === 'undefined') throw new Error('Download unavailable');
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'sherman-playtest-' + name + '.json';
        document.body.appendChild(link);
        try { link.click(); } finally {
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        status.string = t('playtest.exported');
      } catch {
        console.log('[Playtest] Export JSON:', json);
        if (status.isValid) status.string = t('playtest.exportConsole');
      }
    };
    const notice = this.makeLabel(panel, '', 0, -270, 1030, 28, 15, TEXT_SUBTITLE);
    const render = () => {
      for (const child of [...result.children]) child.destroy();
      notice.string = loading ? t('playtest.loading') : storageError || playtestStorageWarning
        ? t('playtest.incomplete') : t('playtest.localHint');
      const active = records[selected];
      if (!active) {
        this.makeLabel(result, t(storageError ? 'playtest.storageUnavailable' : 'playtest.empty'), 0, 20, 850, 48, 20, TEXT_SUBTITLE);
        return;
      }
      const offset = Math.floor(selected / 5) * 5;
      records.slice(offset, offset + 5).forEach((record, rowIndex) => {
        const index = offset + rowIndex;
        const y = 138 - rowIndex * 70;
        const row = this.makeRectButton(result, -354, y, 328, 60,
          index === selected ? BTN_LEVEL_COMPLETED : BTN_CONTINUE, () => {
            selected = index;
            page = 0;
            render();
          });
        const stage = record.initial.campaign?.segment;
        const prefix = (stage ? 'S' + stage + ' ' : '') + (record.attempt ? '#' + record.attempt + ' ' : '');
        leftAligned(row.node, prefix + record.initial.mission.name, 0, 12, 296, 25, 18, TEXT_PRIMARY);
        leftAligned(row.node, new Date(record.startedAt).toLocaleString() + ' · ' + (record.experiment ?? '—')
          + (record.omittedEvents ? ' · !' : ''), 0, -13, 296, 22, 14, TEXT_SUBTITLE);
      });
      if (offset > 0) control(result, '‹', -477, -224, 62, () => { selected = offset - 5; page = 0; render(); });
      if (offset + 5 < records.length) control(result, '›', -237, -224, 62, () => { selected = offset + 5; page = 0; render(); });
      this.makeLabel(result, (selected + 1) + ' / ' + records.length, -356, -224, 156, 30, 16, TEXT_SUBTITLE);
      const { initial } = active;
      leftAligned(result, t('playtest.summary', {
        version: active.version, build: active.build, map: initial.mapSeed ?? '—',
        rng: initial.rng, start: initial.reason, end: active.end?.reason ?? '—',
      }), 174, 141, 684, 43, 16, TEXT_TITLE);
      const seconds = (ms: number) => (ms / 1000).toFixed(1);
      leftAligned(result, t('playtest.timing', {
        player: seconds(active.timeMs.player), presentation: seconds(active.timeMs.presentation),
        ai: seconds(active.timeMs.ai), paused: seconds(active.timeMs.paused),
      }), 174, 96, 684, 30, 15, TEXT_SUBTITLE);
      const pages = Math.max(1, Math.ceil(active.events.length / pageSize));
      for (const [index, event] of active.events.slice(page * pageSize, (page + 1) * pageSize).entries()) {
        const details = event.pools ? event.details.reason + '  ' + event.pools.map(p =>
          p.type + ' ' + p.spent + '/' + (p.left + p.spent) + (p.retained ? ' +keep' : '')).join('  ')
          : Object.entries(event.details).map(([key, value]) => `${key}=${value ?? '—'}`).join('  ');
        leftAligned(result, `#${event.sequence}  ${seconds(event.elapsedMs)}s  T${event.turn}/${event.step}  ${event.kind}  ${details}`,
          174, 60 - index * 35, 684, 33, 15, TEXT_PRIMARY);
      }
      if (active.events.length === 0) {
        leftAligned(result, t('playtest.noEvents'), 174, 55, 684, 35, 16, TEXT_SUBTITLE);
      }
      let footer = `${page + 1} / ${pages}`;
      if (active.omittedEvents) footer += ` · ${t('playtest.omitted', { n: active.omittedEvents })}`;
      leftAligned(result, footer, -18, -224, 170, 30, 15, TEXT_SUBTITLE);
      if (page > 0) control(result, '‹', -139, -224, 52, () => { page--; render(); });
      if (page + 1 < pages) control(result, '›', 105, -224, 52, () => { page++; render(); });
      control(result, t('playtest.export'), 227, -224, 152, () => download(active, active.id, notice));
      if (!loading) control(result, t('playtest.batch', { n: records.length }), 417, -224, 190,
        () => download(records, 'batch-' + Date.now(), notice));
    };
    const search = () => {
      records = filterPlaytests(library, query.string);
      selected = 0;
      page = 0;
      render();
    };
    control(panel, t('playtest.search'), -22, 204, 110, search);
    control(panel, t('playtest.apply'), 446, 204, 140, () => {
      const name = playtestExperiment(experiment.string);
      experiment.string = name;
      notice.string = t('playtest.applied', { name });
    });
    try { library = readPlaytestRecords(); } catch { storageError = true; }
    search();
    if (loading) readPlaytestLibrary().then(rows => {
      library = rows;
    }).catch(() => { storageError = true; }).then(() => {
      loading = false;
      if (result.isValid) search();
    });
  }

  private openTankVisualDebugger() {
    if (!BUILD_FEATURES.tankVisualDebugger) return;
    this.closeModal();
    const panelW = CANVAS_W;
    const panelH = CANVAS_H;
    const { panel } = this.openModal('坦克图片调试', panelW, panelH);
    if (this.modalRoot) this.modalRoot.name = 'TankVisualDebugger';

    const splitKindSet = new Set<string>(SPLIT_TANK_KINDS as readonly string[]);
    const lateWarKindSet = new Set<string>(GERMAN_LATE_WAR_VISUAL_KINDS);
    const frames: Record<string, {
      top: SpriteFrame | null;
      topW: number;
      topH: number;
      hull: SpriteFrame | null;
      turret: SpriteFrame | null;
      destroyed: SpriteFrame | null;
      destroyedW: number;
      destroyedH: number;
      loadError?: boolean;
    }> = {};
    const drafts: Record<string, TankVisualDebugDraft> = {};
    const savedDrafts: Record<string, TankVisualDebugDraft> = {};
    const debugInputs = new Map<TankVisualDebugKey, EditBox>();
    let savingConfig = false;
    const hexR = 185;
    let selectedKind: TankVisualKind = TANK_VISUAL_KINDS[0]!;
    let bodyAngleDeg = 0;
    let turretAngleDeg = 0;
    let dragMode: 'body' | 'turret' | null = null;
    let lastPivot = { x: 0, y: 0 };
    let showMuzzleFlash = false;
    let machineGunPick: 'coaxial' | 'hull' | null = null;
    let machineGunTransforms: Partial<Record<'coaxial' | 'hull', MachineGunSpriteTransform>> = {};
    let commanderHatchState: 'closed' | 'open' | 'open-dead' = 'closed';
    let showDestroyed = false;
    let showTankRiders = false;
    let tankRiderDoubleSide: 'left' | 'right' = 'right';
    const tankRiderRenderer = new TankRiderRenderer();
    let showLateWarCamouflage = false;
    const frameKey = (kind: TankVisualKind, lateWar: boolean) => lateWar ? `${kind}:late_war` : kind;
    let engineVibrationEnabled = TANK_ENGINE_VIBRATION_DEFAULT_ENABLED;
    let engineVibrationElapsed = 0;
    let engineVibrationLayer: Node | null = null;
    let exhaustPreviewGraphics: Graphics | null = null;
    const debuggerRoot = this.modalRoot;
    const commanderHatchFrames: Record<string, SpriteFrame | null> = {};
    let emptyCommanderHatchFrame: SpriteFrame | null = null;
    const tankButtons: ButtonRefs[] = [];
    const debugColumnY = -30;
    const debugColumnH = 604;

    const makeDraft = (kind: TankVisualKind): TankVisualDebugDraft => {
      const top = tankVisualConfigOf(kind);
      const split = splitKindSet.has(kind) ? splitTankVisualConfigOf(kind as SplitTankKind) : null;
      const geometry = splitKindSet.has(kind) ? splitTankGeometryConfigOf(kind as SplitTankKind) : null;
      const exhaustPorts = top.exhaustPorts;
      return {
        fitScale: top.fitScale,
        offsetForward: top.offsetForward,
        offsetRight: top.offsetRight,
        destroyedOffsetForward: top.destroyedOffsetForward,
        destroyedOffsetRight: top.destroyedOffsetRight,
        destroyedFitScale: top.destroyedFitScale,
        aspectRatioMul: top.aspectRatioMul,
        hullFitScale: split?.hullFitScale ?? 0,
        turretScale: split?.turretScale ?? 1,
        hullOffsetForward: split?.hullOffsetForward ?? 0,
        hullOffsetRight: split?.hullOffsetRight ?? 0,
        turretOffsetForward: split?.turretOffsetForward ?? 0,
        turretOffsetRight: split?.turretOffsetRight ?? 0,
        turretPivotX: geometry?.pivot.bodyX ?? 0,
        turretPivotY: geometry?.pivot.bodyY ?? 0,
        muzzleSpriteX: geometry?.muzzle.spriteX ?? top.muzzle.spriteX,
        muzzleSpriteY: geometry?.muzzle.spriteY ?? top.muzzle.spriteY,
        coaxialMuzzleSpriteX: top.coaxialMuzzleSpriteX,
        coaxialMuzzleSpriteY: top.coaxialMuzzleSpriteY,
        hullMuzzleSpriteX: top.hullMuzzleSpriteX,
        hullMuzzleSpriteY: top.hullMuzzleSpriteY,
        commanderHatchSpriteX: split?.commanderHatchSpriteX ?? top.commanderHatchSpriteX,
        commanderHatchSpriteY: split?.commanderHatchSpriteY ?? top.commanderHatchSpriteY,
        commanderHatchScale: split?.commanderHatchScale ?? top.commanderHatchScale,
        exhaustPort1Forward: exhaustPorts[0]?.forward ?? 0,
        exhaustPort1Right: exhaustPorts[0]?.right ?? 0,
        exhaustPort2Forward: exhaustPorts[1]?.forward ?? 0,
        exhaustPort2Right: exhaustPorts[1]?.right ?? 0,
      };
    };

    const loadTankFrames = (kind: TankVisualKind, lateWar = false) => {
      const key = frameKey(kind, lateWar);
      if (frames[key] && !frames[key]!.loadError) return;
      const loaded: (typeof frames)[string] = {
        top: null,
        topW: 0,
        topH: 0,
        hull: null,
        turret: null,
        destroyed: null,
        destroyedW: 0,
        destroyedH: 0,
        loadError: false,
      };
      frames[key] = loaded;
      const assets = lateWar ? lateWarTankVisualAssetConfigOf(kind) : tankVisualAssetConfigOf(kind);
      if (assets.topSpritePath) {
        resources.load(assets.topSpritePath, SpriteFrame, (err, sf) => {
          if (!err && sf) {
            loaded.top = sf;
            loaded.topW = sf.rect.width > 0 ? sf.rect.width : sf.width;
            loaded.topH = sf.rect.height > 0 ? sf.rect.height : sf.height;
          } else loaded.loadError = true;
          if (kind === selectedKind) refreshPreview();
        });
      }
      if (assets.hullSpritePath) {
        resources.load(assets.hullSpritePath, SpriteFrame, (err, sf) => {
          if (!err && sf) loaded.hull = sf;
          else loaded.loadError = true;
          if (kind === selectedKind) refreshPreview();
        });
      }
      if (assets.turretSpritePath) {
        resources.load(assets.turretSpritePath, SpriteFrame, (err, sf) => {
          if (!err && sf) loaded.turret = sf;
          else loaded.loadError = true;
          if (kind === selectedKind) refreshPreview();
        });
      }
      if (assets.destroyedSpritePath) {
        resources.load(assets.destroyedSpritePath, SpriteFrame, (err, sf) => {
          if (!err && sf) {
            loaded.destroyed = sf;
            loaded.destroyedW = sf.rect.width > 0 ? sf.rect.width : sf.width;
            loaded.destroyedH = sf.rect.height > 0 ? sf.rect.height : sf.height;
          } else loaded.loadError = true;
          if (kind === selectedKind) refreshPreview();
        });
      }
    };
    for (const kind of TANK_VISUAL_KINDS) {
      drafts[kind] = makeDraft(kind);
      savedDrafts[kind] = { ...drafts[kind]! };
      loadTankFrames(kind);
    }
    const commanderSpritePaths = new Set(
      TANK_VISUAL_KINDS
        .map((kind) => getUnitStats(kind).commanderSpritePath ?? '')
        .filter((path) => !!path),
    );
    for (const path of commanderSpritePaths) {
      resources.load(path, SpriteFrame, (err, sf) => {
        if (!err && sf) commanderHatchFrames[path] = sf;
        refreshPreview();
      });
    }
    resources.load(
      'textures/units/sherman_commander_hatch_open_dead/spriteFrame',
      SpriteFrame,
      (err, sf) => {
        if (!err && sf) emptyCommanderHatchFrame = sf;
        refreshPreview();
      },
    );

    const stage = new Node('TankVisualDebugStage');
    stage.layer = this.node.layer;
    stage.addComponent(UITransform).setContentSize(660, debugColumnH);
    stage.setPosition(-292.5, debugColumnY, 0);
    const stageG = stage.addComponent(Graphics);
    drawFieldPanel(stageG, 660, debugColumnH, new Color(26, 32, 28, 238), MODAL_PANEL_BORDER, MENU_DIVIDER);
    panel.addChild(stage);

    const previewRoot = new Node('TankVisualPreview');
    previewRoot.layer = this.node.layer;
    previewRoot.addComponent(UITransform).setContentSize(520, 520);
    previewRoot.setPosition(0, -4, 0);
    stage.addChild(previewRoot);

    const statusLabel = this.makeLabel(stage, '', 0, -280, 580, 24, 15, TEXT_SUBTITLE);
    statusLabel.overflow = Label.Overflow.SHRINK;
    const selectedLabel = this.makeLabel(stage, '', 0, 278, 500, 28, 20, TEXT_TITLE);
    selectedLabel.enableOutline = true;
    selectedLabel.outlineColor = TEXT_OUTLINE;
    selectedLabel.outlineWidth = 2;
    const bodyAngleLabel = this.makeLabel(stage, '', -205, -252, 210, 24, 15, TEXT_SUBTITLE);
    bodyAngleLabel.horizontalAlign = HorizontalTextAlignment.LEFT;
    const turretAngleLabel = this.makeLabel(stage, '', 205, -252, 210, 24, 15, TEXT_SUBTITLE);
    turretAngleLabel.horizontalAlign = HorizontalTextAlignment.RIGHT;

    const flashBtn = this.makeRectButton(stage, 240, 248, 150, 30, MODE_BTN_IDLE, () => {
      showMuzzleFlash = !showMuzzleFlash;
      refreshFlashButton();
      refreshPreview();
    });
    flashBtn.label = this.makeLabel(flashBtn.node, '炮口火焰', 0, 0, 126, 22, 15, TEXT_PRIMARY);

    const hatchBtn = this.makeRectButton(stage, 74, 248, 150, 30, MODE_BTN_IDLE, () => {
      commanderHatchState = commanderHatchState === 'closed'
        ? 'open'
        : commanderHatchState === 'open'
          ? 'open-dead'
          : 'closed';
      refreshHatchButton();
      refreshPreview();
    });
    hatchBtn.label = this.makeLabel(hatchBtn.node, '关舱', 0, 0, 138, 22, 15, TEXT_PRIMARY);
    hatchBtn.label.overflow = Label.Overflow.SHRINK;

    const destroyedBtn = this.makeRectButton(stage, -92, 248, 150, 30, MODE_BTN_IDLE, () => {
      showDestroyed = !showDestroyed;
      refreshDestroyedButton();
      refreshVibrationButton();
      refreshPreview();
    });
    destroyedBtn.label = this.makeLabel(destroyedBtn.node, '正常状态', 0, 0, 126, 22, 15, TEXT_PRIMARY);

    const vibrationBtn = this.makeRectButton(stage, -250, 248, 140, 30, MODE_BTN_IDLE, () => {
      engineVibrationEnabled = !engineVibrationEnabled;
      engineVibrationElapsed = 0;
      refreshVibrationButton();
      applyEngineVibration();
    });
    vibrationBtn.label = this.makeLabel(vibrationBtn.node, '震动关闭', 0, 0, 126, 22, 14, TEXT_PRIMARY);
    vibrationBtn.label.overflow = Label.Overflow.SHRINK;

    const camouflageBtn = this.makeRectButton(stage, -205, 210, 230, 30, MODE_BTN_IDLE, () => {
      if (!lateWarKindSet.has(selectedKind)) return;
      showLateWarCamouflage = !showLateWarCamouflage;
      loadTankFrames(selectedKind, showLateWarCamouflage);
      refreshCamouflageButton();
      refreshPreview();
    });
    camouflageBtn.label = this.makeLabel(camouflageBtn.node, '', 0, 0, 212, 22, 15, TEXT_PRIMARY);
    camouflageBtn.label.overflow = Label.Overflow.SHRINK;

    const tankRidersBtn = this.makeRectButton(stage, 20, 210, 180, 30, MODE_BTN_IDLE, () => {
      if (!isTankKind(selectedKind) || showDestroyed) return;
      showTankRiders = !showTankRiders;
      if (showTankRiders) tankRiderDoubleSide = Math.random() < 0.5 ? 'left' : 'right';
      refreshPreview();
    });
    tankRidersBtn.node.name = 'ToggleTankRiders';
    tankRidersBtn.label = this.makeLabel(tankRidersBtn.node, '搭乘步兵', 0, 0, 164, 22, 15, TEXT_PRIMARY);
    tankRidersBtn.label.overflow = Label.Overflow.SHRINK;

    const saveHint = this.makeLabel(panel, '保存当前坦克参数到本地配置表', 0, -346, 1180, 24, 14, TEXT_SUBTITLE);
    saveHint.overflow = Label.Overflow.SHRINK;
    const saveConfigBtn = this.makeRectButton(stage, 220, 210, 180, 30, MODE_BTN_ACTIVE, () => {
      void saveCurrentConfig();
    });
    saveConfigBtn.node.name = 'SaveTankVisualConfig';
    saveConfigBtn.label = this.makeLabel(saveConfigBtn.node, '保存配置', 0, 0, 158, 22, 15, TEXT_PRIMARY);

    const machineGunPickBtn = this.makeRectButton(stage, -205, 174, 230, 30, MODE_BTN_IDLE, () => {
      if (!isTankKind(selectedKind) || showDestroyed) return;
      machineGunPick = machineGunPick === null ? 'coaxial' : machineGunPick === 'coaxial' ? 'hull' : null;
      refreshPreview();
    });
    machineGunPickBtn.label = this.makeLabel(machineGunPickBtn.node, '机枪定位：关闭', 0, 0, 214, 22, 14, TEXT_PRIMARY);
    const machineGunHint = this.makeLabel(stage, '青：同轴 / 黄：航向；开火预览显示弹道', 110, 174, 400, 24, 13, TEXT_SUBTITLE);
    machineGunHint.overflow = Label.Overflow.SHRINK;

    const saveCurrentConfig = async () => {
      if (savingConfig) return;
      const kind = selectedKind;
      const draft = drafts[kind]!;
      // Read the active EditBox too, so saving does not depend on its blur event.
      for (const [key, input] of debugInputs) {
        const raw = input.string.trim();
        if (!raw || !Number.isFinite(Number(raw))) {
          saveHint.string = '保存失败：请先填写有效的数字参数。';
          return;
        }
        // Display rounding must not turn untouched values into edits.
        if (raw !== formatTankDebugNumber(draft[key])) draft[key] = Number(raw);
      }
      const values: Partial<TankVisualDebugDraft> = {};
      for (const key of Object.keys(draft) as TankVisualDebugKey[]) {
        if (draft[key] !== savedDrafts[kind]![key]) values[key] = draft[key];
      }
      if (!Object.keys(values).length) {
        saveHint.string = `${tankVisualAssetName(kind)}：没有需要保存的修改。`;
        return;
      }
      savingConfig = true;
      saveConfigBtn.label!.string = '保存中…';
      saveHint.string = `正在保存 ${tankVisualAssetName(kind)}…`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        let response: Response;
        try {
          response = await fetch('http://127.0.0.1:3219/tank-visuals', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Tank-Debug': '1' },
            body: JSON.stringify({ kind, values }),
            signal: controller.signal,
          });
        } catch {
          throw new Error('无法连接本地保存服务；请在项目目录运行 npm run tank:debug-server，再重试。');
        }
        const result = await response.json();
        if (!response.ok || result.ok !== true || result.kind !== kind) {
          throw new Error(result.message || '本地配置写入失败');
        }
        Object.assign(savedDrafts[kind]!, values);
        if (saveHint.node.isValid) {
          saveHint.string = `已保存 ${tankVisualAssetName(kind)}：配置表与运行配置已同步，刷新预览后战斗生效。`;
        }
      } catch (error) {
        if (saveHint.node.isValid) saveHint.string = `保存失败：${error instanceof Error ? error.message : String(error)}`;
      } finally {
        clearTimeout(timeout);
        savingConfig = false;
        if (saveConfigBtn.node.isValid) saveConfigBtn.label!.string = '保存配置';
      }
    };

    const listPanel = new Node('TankVisualKindList');
    listPanel.layer = this.node.layer;
    listPanel.addComponent(UITransform).setContentSize(255, debugColumnH);
    listPanel.setPosition(495, debugColumnY, 0);
    const listG = listPanel.addComponent(Graphics);
    drawFieldPanel(listG, 255, debugColumnH, new Color(28, 35, 30, 240), MODAL_PANEL_BORDER, MENU_DIVIDER);
    panel.addChild(listPanel);
    const tankListTitle = this.makeLabel(listPanel, '坦克列表', 0, debugColumnH / 2 - 26, 180, 28, 20, TEXT_TITLE);

    const tankListViewportW = 230;
    const tankListViewportH = 528;
    const tankListViewport = new Node('TankVisualKindViewport');
    tankListViewport.layer = this.node.layer;
    tankListViewport.addComponent(UITransform).setContentSize(tankListViewportW, tankListViewportH);
    tankListViewport.setPosition(0, -15, 0);
    tankListViewport.addComponent(Mask);
    listPanel.addChild(tankListViewport);

    const tankListScroll = tankListViewport.addComponent(ScrollView);
    tankListScroll.horizontal = false;
    tankListScroll.vertical = true;
    tankListScroll.inertia = true;
    tankListScroll.brake = 0.55;
    tankListScroll.bounceDuration = 0.2;
    tankListScroll.cancelInnerEvents = false;
    tankListScroll.horizontalScrollBar = null;
    tankListScroll.verticalScrollBar = null;

    const tankListColumns = 2;
    const tankListButtonW = 104;
    const tankListButtonH = 38;
    const tankListColumnGap = 12;
    const tankListRowGap = 9;
    const tankListRowStride = tankListButtonH + tankListRowGap;
    const tankListRows = Math.ceil(TANK_VISUAL_KINDS.length / tankListColumns);
    const tankListContentH = Math.max(tankListViewportH, tankListRows * tankListRowStride + 16);
    const tankListContent = new Node('TankVisualKindContent');
    tankListContent.layer = this.node.layer;
    tankListContent.addComponent(UITransform).setContentSize(tankListViewportW, tankListContentH);
    tankListViewport.addChild(tankListContent);
    tankListScroll.content = tankListContent;

    for (let i = 0; i < TANK_VISUAL_KINDS.length; i++) {
      const kind = TANK_VISUAL_KINDS[i]!;
      const col = i % tankListColumns;
      const row = Math.floor(i / tankListColumns);
      const x = -(tankListButtonW + tankListColumnGap) / 2 + col * (tankListButtonW + tankListColumnGap);
      const y = tankListContentH / 2 - tankListButtonH / 2 - 8 - row * tankListRowStride;
      const btn = this.makeRectButton(tankListContent, x, y, tankListButtonW, tankListButtonH, BTN_LEVEL_UNLOCKED, () => {
        selectedKind = kind;
        bodyAngleDeg = 0;
        turretAngleDeg = 0;
        loadTankFrames(kind, showLateWarCamouflage && lateWarKindSet.has(kind));
        refreshKindButtons();
        refreshCamouflageButton();
        refreshFlashButton();
        refreshHatchButton();
        rebuildInputs();
        refreshPreview();
      });
      btn.label = this.makeLabel(btn.node, tankVisualAssetName(kind), 0, 0, 94, 28, 14, TEXT_PRIMARY);
      btn.label.overflow = Label.Overflow.SHRINK;
      tankButtons.push(btn);
    }
    tankListScroll.scrollToTop(0);

    const propsPanel = new Node('TankVisualParams');
    propsPanel.layer = this.node.layer;
    propsPanel.addComponent(UITransform).setContentSize(305, debugColumnH);
    propsPanel.setPosition(210, debugColumnY, 0);
    const propsG = propsPanel.addComponent(Graphics);
    drawFieldPanel(propsG, 305, debugColumnH, new Color(28, 34, 29, 240), MODAL_PANEL_BORDER, MENU_DIVIDER);
    panel.addChild(propsPanel);

    const fieldDefs: Array<{ key: TankVisualDebugKey; label: string }> = [
      { key: 'coaxialMuzzleSpriteX', label: '同轴枪口图X' },
      { key: 'coaxialMuzzleSpriteY', label: '同轴枪口图Y' },
      { key: 'hullMuzzleSpriteX', label: '航向枪口图X' },
      { key: 'hullMuzzleSpriteY', label: '航向枪口图Y' },
      { key: 'fitScale', label: '完整图缩放' },
      { key: 'offsetForward', label: '完整图前后' },
      { key: 'offsetRight', label: '完整图右侧' },
      { key: 'destroyedOffsetForward', label: '击毁图前后' },
      { key: 'destroyedOffsetRight', label: '击毁图右侧' },
      { key: 'destroyedFitScale', label: '击毁图缩放' },
      { key: 'aspectRatioMul', label: '宽高比倍率' },
      { key: 'hullFitScale', label: '车身缩放' },
      { key: 'turretScale', label: '炮塔缩放' },
      { key: 'hullOffsetForward', label: '车身前后' },
      { key: 'hullOffsetRight', label: '车身右侧' },
      { key: 'turretOffsetForward', label: '炮塔整体前后' },
      { key: 'turretOffsetRight', label: '炮塔整体右侧' },
      { key: 'turretPivotX', label: '车身转轴X' },
      { key: 'turretPivotY', label: '车身转轴Y' },
      { key: 'muzzleSpriteX', label: '炮塔图炮口X' },
      { key: 'muzzleSpriteY', label: '炮塔图炮口Y' },
      { key: 'commanderHatchSpriteX', label: '车长舱口图X' },
      { key: 'commanderHatchSpriteY', label: '车长舱口图Y' },
      { key: 'commanderHatchScale', label: '车长图缩放' },
      { key: 'exhaustPort1Forward', label: '排气口1前后' },
      { key: 'exhaustPort1Right', label: '排气口1右侧' },
      { key: 'exhaustPort2Forward', label: '排气口2前后' },
      { key: 'exhaustPort2Right', label: '排气口2右侧' },
    ];

    const inputViewport = new Node('TankVisualParamViewport');
    inputViewport.layer = this.node.layer;
    inputViewport.addComponent(UITransform).setContentSize(280, 540);
    inputViewport.setPosition(0, -18, 0);
    inputViewport.addComponent(Mask);
    propsPanel.addChild(inputViewport);

    const inputScroll = inputViewport.addComponent(ScrollView);
    inputScroll.horizontal = false;
    inputScroll.vertical = true;
    inputScroll.inertia = true;
    inputScroll.brake = 0.55;
    inputScroll.cancelInnerEvents = false;

    const inputRoot = new Node('TankVisualParamInputs');
    inputRoot.layer = this.node.layer;
    const inputRootTransform = inputRoot.addComponent(UITransform);
    inputRootTransform.setAnchorPoint(0.5, 0.5);
    inputRootTransform.setContentSize(280, 540);
    inputRoot.setPosition(0, 0, 0);
    inputViewport.addChild(inputRoot);
    inputScroll.content = inputRoot;

    const rebuildInputs = () => {
      debugInputs.clear();
      inputRoot.removeAllChildren();
      const draft = drafts[selectedKind]!;
      const contentH = Math.max(inputViewport.getComponent(UITransform)!.height, fieldDefs.length * 38 + 20);
      inputRootTransform.setContentSize(280, contentH);
      for (let i = 0; i < fieldDefs.length; i++) {
        const def = fieldDefs[i]!;
        const x = 0;
        const y = contentH / 2 - 22 - i * 38;
        const lab = this.makeLabel(inputRoot, def.label, -78, y, 118, 28, 13, TEXT_SUBTITLE);
        lab.overflow = Label.Overflow.SHRINK;
        lab.horizontalAlign = HorizontalTextAlignment.RIGHT;
        const input = this.makeInputField(inputRoot, 58, y, 116, 30, '0', false, formatTankDebugNumber(draft[def.key]));
        debugInputs.set(def.key, input);
        input.maxLength = 12;
        const applyValue = (resetInvalid: boolean) => {
          const parsed = Number(input.string.trim());
          if (!input.string.trim() || !Number.isFinite(parsed)) {
            if (resetInvalid) input.string = formatTankDebugNumber(draft[def.key]);
            return;
          }
          const n = parsed;
          draft[def.key] = n;
          if (resetInvalid) input.string = formatTankDebugNumber(n);
          refreshPreview();
        };
        input.node.on('editing-did-ended', () => applyValue(true), this);
        input.node.on('text-changed', () => applyValue(false), this);
      }
      inputScroll.scrollToTop(0);
    };

    function refreshKindButtons() {
      for (let i = 0; i < tankButtons.length; i++) {
        const kind = TANK_VISUAL_KINDS[i];
        const active = kind === selectedKind;
        tankButtons[i]?.redraw(active ? CHAPTER_BTN_ACTIVE : BTN_LEVEL_UNLOCKED, { border: active });
        if (tankButtons[i]?.label) tankButtons[i]!.label!.color = active ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }

    function refreshFlashButton() {
      flashBtn.redraw(showMuzzleFlash ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: showMuzzleFlash });
      if (flashBtn.label) flashBtn.label.color = showMuzzleFlash ? TEXT_TITLE : TEXT_PRIMARY;
    }

    function refreshHatchButton() {
      const active = commanderHatchState !== 'closed';
      hatchBtn.redraw(active ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: active });
      if (hatchBtn.label) {
        hatchBtn.label.string = commanderHatchState === 'closed'
          ? '关舱'
          : commanderHatchState === 'open'
            ? '开舱'
            : '开舱但车长阵亡';
        hatchBtn.label.color = active ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }

    function refreshDestroyedButton() {
      destroyedBtn.redraw(showDestroyed ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: showDestroyed });
      if (destroyedBtn.label) {
        destroyedBtn.label.string = showDestroyed ? '击毁状态' : '正常状态';
        destroyedBtn.label.color = showDestroyed ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }

    function refreshCamouflageButton() {
      const supported = lateWarKindSet.has(selectedKind);
      const active = supported && showLateWarCamouflage;
      camouflageBtn.redraw(active ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: active });
      if (camouflageBtn.label) {
        camouflageBtn.label.string = !supported ? '后期配色（仅德军）'
          : active ? '配色：后期三色迷彩' : '配色：德军灰';
        camouflageBtn.label.color = !supported ? TEXT_DISABLED : active ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }

    function refreshVibrationButton() {
      const active = engineVibrationEnabled && !showDestroyed;
      vibrationBtn.redraw(active ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: active });
      if (vibrationBtn.label) {
        vibrationBtn.label.string = showDestroyed
          ? '击毁时停机'
          : engineVibrationEnabled
            ? '发动机震动'
            : '震动关闭';
        vibrationBtn.label.color = active ? TEXT_TITLE : (showDestroyed ? TEXT_DISABLED : TEXT_PRIMARY);
      }
    }

    function refreshTankRidersButton() {
      const supported = isTankKind(selectedKind) && !showDestroyed;
      const active = supported && showTankRiders;
      tankRidersBtn.redraw(active ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: active });
      if (tankRidersBtn.label) {
        tankRidersBtn.label.string = !isTankKind(selectedKind) ? '仅坦克可搭乘'
          : showDestroyed ? '击毁时不可搭乘' : active ? '卸载步兵' : '搭乘步兵';
        tankRidersBtn.label.color = !supported ? TEXT_DISABLED : active ? TEXT_TITLE : TEXT_PRIMARY;
      }
    }

    const applyEngineVibration = (dt = 0) => {
      if (this.modalRoot !== debuggerRoot || !debuggerRoot?.isValid) {
        this.unschedule(applyEngineVibration);
        return;
      }
      engineVibrationElapsed += Math.max(0, dt);
      if (!engineVibrationLayer?.isValid) return;
      const sample = tankEngineVibrationSample(
        engineVibrationElapsed,
        bodyAngleDeg,
        engineVibrationEnabled && !showDestroyed && machineGunPick === null,
      );
      engineVibrationLayer.setPosition(sample.x, sample.y, 0);
      engineVibrationLayer.angle = sample.angleDeg;
      drawTankExhaustPreview();
    };

    const normalizeAngleDeg = (deg: number) => {
      const n = deg % 360;
      return n < 0 ? n + 360 : n;
    };
    const angleVec = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const len = Math.hypot(ux, uy) || 1;
      return {
        ux: ux / len,
        uy: uy / len,
        deg: normalizeAngleDeg(deg),
      };
    };
    function debugExhaustPorts(draft: TankVisualDebugDraft) {
      return [
        { forward: draft.exhaustPort1Forward, right: draft.exhaustPort1Right },
        { forward: draft.exhaustPort2Forward, right: draft.exhaustPort2Right },
      ].filter(port => port.forward !== 0);
    }
    function drawTankExhaustPreview() {
      const g = exhaustPreviewGraphics;
      if (!g) return;
      g.clear();
      if (showDestroyed) return;
      const body = angleVec(bodyAngleDeg);
      const ports = debugExhaustPorts(drafts[selectedKind]!);
      for (let portIndex = 0; portIndex < ports.length; portIndex++) {
        const origin = tankExhaustPortWorldPosition(
          0,
          0,
          body.ux,
          body.uy,
          ports[portIndex]!,
          hexR * Math.sqrt(3),
        );
        const rightX = body.uy;
        const rightY = -body.ux;
        for (let puff = 0; puff < 4; puff++) {
          const cycle = (engineVibrationElapsed * 0.72 / TANK_EXHAUST_LIFETIME_SCALE + puff / 4) % 1;
          const distance = hexR * (0.025 + cycle * 0.24);
          const sway = Math.sin(cycle * Math.PI * 2 + portIndex * 1.7) * hexR * 0.018 * cycle;
          const x = origin.x - body.ux * distance + rightX * sway;
          const y = origin.y - body.uy * distance + rightY * sway + cycle * hexR * 0.012;
          const radius = hexR * (0.016 + cycle * 0.030) * TANK_EXHAUST_RADIUS_SCALE;
          const alpha = Math.round(96 * Math.pow(1 - cycle, 1.35));
          const shade = Math.round(76 + cycle * 48);
          g.fillColor = new Color(shade, shade, shade - 7, alpha);
          g.circle(x, y, radius);
          g.fill();
        }
      }
    }
    const pointerLocal = (ev: EventTouch | EventMouse) => {
      const uiPos = ev.getUILocation();
      const ut = previewRoot.getComponent(UITransform)!;
      return ut.convertToNodeSpaceAR(new Vec3(uiPos.x, uiPos.y, 0));
    };
    const updateDragAngle = (ev: EventTouch | EventMouse) => {
      if (!dragMode) return;
      const p = pointerLocal(ev);
      const ox = dragMode === 'turret' ? lastPivot.x : 0;
      const oy = dragMode === 'turret' ? lastPivot.y : 0;
      const dx = p.x - ox;
      const dy = p.y - oy;
      if (Math.hypot(dx, dy) < 6) return;
      const deg = normalizeAngleDeg((Math.atan2(dy, dx) * 180) / Math.PI);
      if (dragMode === 'turret') turretAngleDeg = deg;
      else bodyAngleDeg = deg;
      refreshPreview();
    };
    const beginDrag = (mode: 'body' | 'turret', ev: EventTouch | EventMouse) => {
      if (machineGunPick && !showDestroyed && isTankKind(selectedKind)) {
        ev.propagationStopped = true;
        const transform = machineGunTransforms[machineGunPick];
        if (!transform) return;
        const point = machineGunSpriteCoordinates(pointerLocal(ev), transform);
        const draft = drafts[selectedKind]!;
        const xKey = machineGunPick === 'coaxial' ? 'coaxialMuzzleSpriteX' : 'hullMuzzleSpriteX';
        const yKey = machineGunPick === 'coaxial' ? 'coaxialMuzzleSpriteY' : 'hullMuzzleSpriteY';
        // Keep subpixel accuracy; direct numeric input can refine either axis further.
        draft[xKey] = Math.round(point.x * 100) / 100;
        draft[yKey] = Math.round(point.y * 100) / 100;
        for (const key of [xKey, yKey] as TankVisualDebugKey[]) {
          const input = debugInputs.get(key);
          if (input) input.string = formatTankDebugNumber(draft[key]);
        }
        refreshPreview();
        return;
      }
      if (mode === 'turret' && isTankKind(selectedKind) && !splitKindSet.has(selectedKind)) return;
      dragMode = mode;
      ev.propagationStopped = true;
      updateDragAngle(ev);
    };
    // Allow picking exposed hull ports even where the turret overlaps the hull hit box.
    previewRoot.on(Node.EventType.TOUCH_START, (ev: EventTouch) => {
      if (machineGunPick) beginDrag('body', ev);
    }, this);
    previewRoot.on(Node.EventType.MOUSE_DOWN, (ev: EventMouse) => {
      if (machineGunPick) beginDrag('body', ev);
    }, this);
    previewRoot.on(Node.EventType.TOUCH_MOVE, (ev: EventTouch) => {
      if (!dragMode) return;
      ev.propagationStopped = true;
      updateDragAngle(ev);
    }, this);
    const endDrag = (ev: EventTouch) => {
      if (!dragMode) return;
      ev.propagationStopped = true;
      dragMode = null;
    };
    previewRoot.on(Node.EventType.TOUCH_END, endDrag, this);
    previewRoot.on(Node.EventType.TOUCH_CANCEL, endDrag, this);
    previewRoot.on(Node.EventType.MOUSE_MOVE, (ev: EventMouse) => {
      if (!dragMode) return;
      ev.propagationStopped = true;
      updateDragAngle(ev);
    }, this);
    const endMouseDrag = (ev: EventMouse) => {
      if (!dragMode) return;
      ev.propagationStopped = true;
      dragMode = null;
    };
    previewRoot.on(Node.EventType.MOUSE_UP, endMouseDrag, this);
    previewRoot.on(Node.EventType.MOUSE_LEAVE, endMouseDrag, this);
    const drawHex = (parent: Node) => {
      const stats = getUnitStats(selectedKind);
      const twoHex = stats.footprintLength === 2;
      const body = angleVec(bodyAngleDeg);
      // The runtime renders the hull at the midpoint of the occupied hex centres.
      // Rotate the reference grid with the freely draggable hull so the two cells
      // remain adjacent; at each 60-degree heading it matches the battle grid.
      const halfSpacing = twoHex ? hexR * Math.sqrt(3) / 2 : 0;
      const cells = twoHex ? ['front', 'rear'] as const : ['front'] as const;
      for (const cell of cells) {
        const n = new Node(twoHex ? `DebugHex_${cell}` : 'DebugHex');
        n.layer = this.node.layer;
        n.addComponent(UITransform).setContentSize(hexR * 2.2, hexR * 2.2);
        const sign = cell === 'front' ? 1 : -1;
        n.setPosition(sign * halfSpacing * body.ux, sign * halfSpacing * body.uy, 0);
        const g = n.addComponent(Graphics);
        g.fillColor = cell === 'rear' ? new Color(92, 115, 126, 185) : new Color(117, 130, 91, 185);
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 180 * (60 * i - 30 + (twoHex ? bodyAngleDeg : 0));
          const px = Math.cos(angle) * hexR;
          const py = Math.sin(angle) * hexR;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.close();
        g.fill();
        g.strokeColor = new Color(228, 216, 158, 235);
        g.lineWidth = 2;
        g.stroke();
        parent.addChild(n);
        if (twoHex) {
          const name = cell === 'front' ? '前格' : '后格';
          this.makeLabel(n, `${name}${stats.turretCell === cell ? '（炮塔）' : ''}`,
            0, -hexR * 0.72, hexR * 1.6, 32, 25, TEXT_PRIMARY);
        }
      }
    };
    const addSprite = (
      parent: Node,
      sf: SpriteFrame,
      w: number,
      h: number,
      x: number,
      y: number,
      angle: number,
      anchorX = 0.5,
      anchorY = 0.5,
      dragKind: 'body' | 'turret' | null = null,
    ) => {
      const n = new Node('DebugSprite');
      n.layer = this.node.layer;
      const ut = n.addComponent(UITransform);
      ut.setContentSize(w, h);
      ut.setAnchorPoint(anchorX, anchorY);
      n.setPosition(x, y, 0);
      n.angle = angle;
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      ut.setContentSize(w, h);
      if (dragKind) {
        n.on(Node.EventType.TOUCH_START, (ev: EventTouch) => beginDrag(dragKind, ev), this);
        n.on(Node.EventType.MOUSE_DOWN, (ev: EventMouse) => beginDrag(dragKind, ev), this);
      }
      parent.addChild(n);
      return sp;
    };
    const addPivotDot = (parent: Node, x: number, y: number) => {
      const n = new Node('TurretPivotDot');
      n.layer = this.node.layer;
      n.addComponent(UITransform).setContentSize(18, 18);
      n.setPosition(x, y, 0);
      const g = n.addComponent(Graphics);
      g.fillColor = new Color(255, 64, 210, 255);
      g.strokeColor = new Color(60, 0, 48, 255);
      g.lineWidth = 1;
      g.circle(0, 0, 2);
      g.fill();
      g.stroke();
      n.on(Node.EventType.TOUCH_START, (ev: EventTouch) => beginDrag('turret', ev), this);
      n.on(Node.EventType.MOUSE_DOWN, (ev: EventMouse) => beginDrag('turret', ev), this);
      parent.addChild(n);
    };
    const addExhaustPortDots = (parent: Node) => {
      const body = angleVec(bodyAngleDeg);
      const ports = debugExhaustPorts(drafts[selectedKind]!);
      for (let i = 0; i < ports.length; i++) {
        const p = tankExhaustPortWorldPosition(
          0,
          0,
          body.ux,
          body.uy,
          ports[i]!,
          hexR * Math.sqrt(3),
        );
        const n = new Node(`ExhaustPortDot_${i + 1}`);
        n.layer = this.node.layer;
        n.addComponent(UITransform).setContentSize(20, 20);
        n.setPosition(p.x, p.y, 0);
        const g = n.addComponent(Graphics);
        g.fillColor = new Color(255, 155, 38, 245);
        g.strokeColor = new Color(76, 38, 5, 255);
        g.lineWidth = 2;
        g.circle(0, 0, 4);
        g.fill();
        g.stroke();
        parent.addChild(n);
      }
    };
    const addMuzzleFlash = (parent: Node, x: number, y: number, aim: { ux: number; uy: number }) => {
      const n = new Node('DebugMuzzleFlash');
      n.layer = this.node.layer;
      n.addComponent(UITransform).setContentSize(hexR * 1.1, hexR * 1.1);
      n.setPosition(x, y, 0);
      const g = n.addComponent(Graphics);
      const p = 0.45;
      const alpha = Math.max(0, Math.min(255, Math.round((1 - p) * 255)));
      const s = hexR * 0.18 * (1 + p * 0.85);
      const ux = aim.ux;
      const uy = aim.uy;
      const rx = uy;
      const ry = -ux;

      g.fillColor = new Color(255, 130, 36, Math.round(alpha * 0.68));
      g.moveTo(ux * s * 1.35, uy * s * 1.35);
      g.lineTo(-ux * s * 0.38 + rx * s * 0.48, -uy * s * 0.38 + ry * s * 0.48);
      g.lineTo(-ux * s * 0.16, -uy * s * 0.16);
      g.lineTo(-ux * s * 0.38 - rx * s * 0.48, -uy * s * 0.38 - ry * s * 0.48);
      g.close();
      g.fill();

      g.fillColor = new Color(255, 226, 90, Math.round(alpha * 0.86));
      g.moveTo(ux * s * 0.94, uy * s * 0.94);
      g.lineTo(-ux * s * 0.20 + rx * s * 0.28, -uy * s * 0.20 + ry * s * 0.28);
      g.lineTo(-ux * s * 0.20 - rx * s * 0.28, -uy * s * 0.20 - ry * s * 0.28);
      g.close();
      g.fill();

      g.fillColor = new Color(255, 255, 232, alpha);
      g.circle(ux * s * 0.16, uy * s * 0.16, s * 0.24);
      g.fill();
      parent.addChild(n);
    };

    const addMachineGunPorts = (parent: Node) => {
      if (!isTankKind(selectedKind)) return;
      const draft = drafts[selectedKind]!;
      for (const weapon of ['coaxial', 'hull'] as const) {
        const transform = machineGunTransforms[weapon];
        if (!transform) continue;
        const x = weapon === 'coaxial' ? draft.coaxialMuzzleSpriteX : draft.hullMuzzleSpriteX;
        const y = weapon === 'coaxial' ? draft.coaxialMuzzleSpriteY : draft.hullMuzzleSpriteY;
        if (!isMachineGunMuzzleConfigured(x, y)) continue;
        const point = machineGunSpritePoint(x, y, transform);
        const n = new Node(`MachineGunPort_${weapon}`);
        n.layer = parent.layer;
        n.addComponent(UITransform).setContentSize(16, 16);
        n.setPosition(point.x, point.y, 0);
        const g = n.addComponent(Graphics);
        g.strokeColor = weapon === 'coaxial' ? new Color(60, 235, 255, 255) : new Color(255, 225, 70, 255);
        g.lineWidth = 1.5;
        g.circle(0, 0, 3);
        g.moveTo(-7, 0); g.lineTo(7, 0);
        g.moveTo(0, -7); g.lineTo(0, 7);
        g.stroke();
        if (showMuzzleFlash) {
          g.moveTo(0, 0);
          g.lineTo(transform.ux * hexR * 0.8, transform.uy * hexR * 0.8);
          g.stroke();
          g.fillColor = new Color(255, 250, 205, 255);
          g.circle(0, 0, 2);
          g.fill();
        }
        parent.addChild(n);
      }
    };

    function refreshPreview() {
      if (!previewRoot.isValid) return;
      tankRiderRenderer.clear();
      refreshTankRidersButton();
      previewRoot.removeAllChildren();
      machineGunTransforms = {};
      const picking = machineGunPick !== null && isTankKind(selectedKind) && !showDestroyed;
      machineGunPickBtn.redraw(picking ? MODE_BTN_ACTIVE : MODE_BTN_IDLE, { border: picking });
      if (machineGunPickBtn.label) machineGunPickBtn.label.string = picking
        ? `点击定位：${machineGunPick === 'coaxial' ? '同轴机枪' : '航向机枪'}` : '机枪定位：关闭';
      machineGunHint.string = picking
        ? '点击射击孔；再次点击按钮切换，第三次退出'
        : '青：同轴 / 黄：航向；炮口火焰可预览弹道';
      engineVibrationLayer = null;
      exhaustPreviewGraphics = null;
      const twoHex = getUnitStats(selectedKind).footprintLength === 2;
      // Use the same preview zoom for every vehicle so their sizes can be compared.
      // Only expand the input bounds for the larger two-cell footprint.
      const footprintDiameter = twoHex ? hexR * Math.sqrt(13) : 520;
      previewRoot.setScale(1, 1, 1);
      previewRoot.setPosition(0, twoHex ? -44 : -4, 0);
      previewRoot.getComponent(UITransform)!.setContentSize(footprintDiameter, footprintDiameter);
      drawHex(previewRoot);
      const exhaustPreviewNode = new Node('TankEngineExhaustPreview');
      exhaustPreviewNode.layer = previewRoot.layer;
      exhaustPreviewNode.addComponent(UITransform).setContentSize(hexR * 2.2, hexR * 2.2);
      exhaustPreviewGraphics = exhaustPreviewNode.addComponent(Graphics);
      previewRoot.addChild(exhaustPreviewNode);
      drawTankExhaustPreview();
      const draft = drafts[selectedKind]!;
      const lateWar = showLateWarCamouflage && lateWarKindSet.has(selectedKind);
      const loaded = frames[frameKey(selectedKind, lateWar)]!;
      const body = angleVec(bodyAngleDeg);
      const turret = angleVec(turretAngleDeg);
      const offsetUnit = hexR * Math.sqrt(3);
      selectedLabel.string = `${tankVisualAssetName(selectedKind)} / ${selectedKind}`;
      if (lateWarKindSet.has(selectedKind)) selectedLabel.string += lateWar ? ' / 后期三色迷彩' : ' / 德军灰';
      bodyAngleLabel.string = `车身 ${Math.round(normalizeAngleDeg(bodyAngleDeg))}°`;
      turretAngleLabel.string = isTankKind(selectedKind) && !splitKindSet.has(selectedKind)
        ? '固定炮塔（随车身）'
        : `炮塔 ${Math.round(normalizeAngleDeg(turretAngleDeg))}°`;
      lastPivot = { x: 0, y: 0 };

      if (showDestroyed && !loaded.destroyed) {
        statusLabel.string = loaded.loadError ? '击毁贴图加载失败；请刷新 Cocos 资源后重试配色切换。' : '击毁贴图加载中...';
        return;
      }
      if (showDestroyed && loaded.destroyed) {
        const sf = loaded.destroyed;
        const displayW = loaded.destroyedW > 0 ? loaded.destroyedW : sf.width;
        const displayH = loaded.destroyedH > 0 ? loaded.destroyedH : sf.height;
        let w: number;
        let h: number;
        if (splitKindSet.has(selectedKind)) {
          const geometry = splitTankGeometryConfigOf(selectedKind as SplitTankKind);
          const fit = hexR * 1.8 * Math.max(0.001, draft.hullFitScale);
          const hullScale = fit / (Math.max(geometry.topTrim.w, geometry.topTrim.h) || 1);
          const scale = (geometry.topTrim.h * hullScale) / (displayH || 1);
          w = displayW * scale;
          h = displayH * scale;
        } else {
          const fit = hexR * 1.8 * Math.max(0.001, draft.fitScale);
          const scale = fit / (Math.max(displayW, displayH) || 1);
          const k = Math.sqrt(Math.max(0.001, draft.aspectRatioMul));
          w = displayW * scale * k;
          h = displayH * scale / k;
        }
        w *= Math.max(0.001, draft.destroyedFitScale);
        h *= Math.max(0.001, draft.destroyedFitScale);
        const f = ((splitKindSet.has(selectedKind) ? draft.hullOffsetForward : draft.offsetForward)
          + draft.destroyedOffsetForward) * offsetUnit;
        const r = ((splitKindSet.has(selectedKind) ? draft.hullOffsetRight : draft.offsetRight)
          + draft.destroyedOffsetRight) * offsetUnit;
        addSprite(
          previewRoot,
          sf,
          w,
          h,
          f * body.ux + r * body.uy,
          f * body.uy + r * (-body.ux),
          body.deg + 180,
          0.5,
          0.5,
          'body',
        );
        statusLabel.string = '击毁状态预览；显示战斗界面使用的残骸贴图。';
        return;
      }

      if (splitKindSet.has(selectedKind) && loaded.hull && loaded.turret) {
        const livingTankLayer = new Node('TankEngineVibrationPreview');
        livingTankLayer.layer = previewRoot.layer;
        previewRoot.addChild(livingTankLayer);
        engineVibrationLayer = livingTankLayer;
        const kind = selectedKind as SplitTankKind;
        const geometry = splitTankGeometryConfigOf(kind);
        const topTrim = geometry.topTrim;
        const turretTrim = geometry.turretTrim;
        const pivot = geometry.pivot;
        const fit = hexR * 1.8 * Math.max(0.001, draft.hullFitScale);
        const scale = fit / (Math.max(topTrim.w, topTrim.h) || 1);
        const hullF = draft.hullOffsetForward * offsetUnit;
        const hullR = draft.hullOffsetRight * offsetUnit;
        const baseX = hullF * body.ux + hullR * body.uy;
        const baseY = hullF * body.uy + hullR * (-body.ux);
        const bodyAngle = Math.atan2(body.uy, body.ux) + Math.PI;
        const cos = Math.cos(bodyAngle);
        const sin = Math.sin(bodyAngle);
        const pivotLocalX = (draft.turretPivotX - (topTrim.x + topTrim.w / 2)) * scale;
        const pivotLocalY = ((topTrim.y + topTrim.h / 2) - draft.turretPivotY) * scale;
        const pivotX = baseX + pivotLocalX * cos - pivotLocalY * sin;
        const pivotY = baseY + pivotLocalX * sin + pivotLocalY * cos;
        const turretScale = scale * Math.max(0.001, draft.turretScale);
        const turretF = draft.turretOffsetForward * offsetUnit;
        const turretR = draft.turretOffsetRight * offsetUnit;
        const anchorX = (pivot.spriteX - turretTrim.x) / turretTrim.w
          + turretF / (turretTrim.w * turretScale);
        const anchorY = 1 - ((pivot.spriteY - turretTrim.y) / turretTrim.h)
          - turretR / (turretTrim.h * turretScale);
        lastPivot = { x: pivotX, y: pivotY };

        const hullSprite = addSprite(livingTankLayer, loaded.hull, topTrim.w * scale, topTrim.h * scale, baseX, baseY, body.deg + 180, 0.5, 0.5, 'body');
        if (showTankRiders && isTankKind(selectedKind)) tankRiderRenderer.drawPreview('tank_debug', hullSprite, tankRiderDoubleSide, seatedInfantryKindForFaction(getUnitStats(selectedKind).faction));
        addSprite(
          livingTankLayer,
          loaded.turret,
          turretTrim.w * turretScale,
          turretTrim.h * turretScale,
          pivotX,
          pivotY,
          turret.deg + 180,
          anchorX,
          anchorY,
          'turret',
        );
        const occupiedCommanderHatchFrame = commanderHatchFrames[getUnitStats(selectedKind).commanderSpritePath ?? ''];
        const commanderHatchFrame = commanderHatchState === 'open-dead'
          ? emptyCommanderHatchFrame
          : occupiedCommanderHatchFrame;
        if (commanderHatchState !== 'closed' && commanderHatchFrame && draft.commanderHatchScale > 0) {
          // Keep this transform identical to BattleScene: the hatch is at (31, 6)
          // in the source turret and rotates around the same turret pivot.
          const commanderSize = commanderHatchDisplaySize(
            draft.commanderHatchScale * turretScale, commanderHatchState === 'open-dead',
          );
          const localX = (draft.commanderHatchSpriteX - pivot.spriteX) * turretScale;
          const localY = (pivot.spriteY - draft.commanderHatchSpriteY) * turretScale;
          const turretAngle = (turret.deg + 180) * Math.PI / 180;
          const commanderX = pivotX + localX * Math.cos(turretAngle) - localY * Math.sin(turretAngle);
          const commanderY = pivotY + localX * Math.sin(turretAngle) + localY * Math.cos(turretAngle);
          addSprite(
            livingTankLayer,
            commanderHatchFrame,
            commanderSize,
            commanderSize,
            commanderX,
            commanderY,
            turret.deg + 90,
          );
        }
        if (showMuzzleFlash) {
          const localX = (draft.muzzleSpriteX - pivot.spriteX) * turretScale - turretF;
          const localY = (pivot.spriteY - draft.muzzleSpriteY) * turretScale + turretR;
          const right = { ux: turret.uy, uy: -turret.ux };
          addMuzzleFlash(
            livingTankLayer,
            pivotX + localX * (-turret.ux) + localY * right.ux,
            pivotY + localX * (-turret.uy) + localY * right.uy,
            turret,
          );
        }
        machineGunTransforms.hull = {
          originX: baseX, originY: baseY,
          anchorX: topTrim.x + topTrim.w / 2, anchorY: topTrim.y + topTrim.h / 2,
          scaleX: scale, scaleY: scale, ...body,
        };
        machineGunTransforms.coaxial = {
          originX: pivotX + turretF * turret.ux + turretR * turret.uy,
          originY: pivotY + turretF * turret.uy - turretR * turret.ux,
          anchorX: pivot.spriteX, anchorY: pivot.spriteY,
          scaleX: turretScale, scaleY: turretScale, ...turret,
        };
        addMachineGunPorts(livingTankLayer);
        addExhaustPortDots(previewRoot);
        addPivotDot(previewRoot, pivotX, pivotY);
        statusLabel.string = '粉：转轴 / 橙：排气 / 青：同轴 / 黄：航向；两坐标为0表示未校准。';
        return;
      }

      if (loaded.top) {
        const livingTankLayer = new Node('TankEngineVibrationPreview');
        livingTankLayer.layer = previewRoot.layer;
        previewRoot.addChild(livingTankLayer);
        engineVibrationLayer = livingTankLayer;
        const sf = loaded.top;
        const displayW = loaded.topW > 0 ? loaded.topW : sf.width;
        const displayH = loaded.topH > 0 ? loaded.topH : sf.height;
        const fit = hexR * 1.8 * Math.max(0.001, draft.fitScale);
        const maxDim = Math.max(displayW, displayH) || 1;
        const tw0 = (displayW / maxDim) * fit;
        const th0 = (displayH / maxDim) * fit;
        const k = Math.sqrt(Math.max(0.001, draft.aspectRatioMul));
        const f = draft.offsetForward * offsetUnit;
        const r = draft.offsetRight * offsetUnit;
        const baseX = f * body.ux + r * body.uy;
        const baseY = f * body.uy + r * (-body.ux);
        const hullSprite = addSprite(
          livingTankLayer,
          sf,
          tw0 * k,
          th0 / k,
          baseX,
          baseY,
          body.deg + 180,
          0.5,
          0.5,
          'body',
        );
        if (showTankRiders && isTankKind(selectedKind)) tankRiderRenderer.drawPreview('tank_debug', hullSprite, tankRiderDoubleSide, seatedInfantryKindForFaction(getUnitStats(selectedKind).faction));
        const commanderHatchFrame = commanderHatchState === 'open-dead'
          ? emptyCommanderHatchFrame
          : commanderHatchFrames[getUnitStats(selectedKind).commanderSpritePath ?? ''];
        if (isTankKind(selectedKind) && commanderHatchState !== 'closed'
            && commanderHatchFrame && draft.commanderHatchScale > 0) {
          const hatch = fixedTankCommanderHatchTransform(
            draft, displayW, displayH,
            (tw0 * k) / (displayW || 1), (th0 / k) / (displayH || 1),
            (body.deg + 180) * Math.PI / 180, commanderHatchState === 'open-dead',
          );
          addSprite(livingTankLayer, commanderHatchFrame, hatch.size, hatch.size,
            baseX + hatch.x, baseY + hatch.y, hatch.angle);
        }
        if (showMuzzleFlash) {
          if (draft.muzzleSpriteX !== 0 || draft.muzzleSpriteY !== 0) {
            const scaleX = (tw0 * k) / (displayW || 1);
            const scaleY = (th0 / k) / (displayH || 1);
            const right = { ux: body.uy, uy: -body.ux };
            const localX = (draft.muzzleSpriteX - displayW / 2) * scaleX;
            const localY = (displayH / 2 - draft.muzzleSpriteY) * scaleY;
            addMuzzleFlash(
              livingTankLayer,
              baseX + localX * (-body.ux) + localY * right.ux,
              baseY + localX * (-body.uy) + localY * right.uy,
              body,
            );
          }
        }
        const machineGunTransform = {
          originX: baseX, originY: baseY, anchorX: displayW / 2, anchorY: displayH / 2,
          scaleX: (tw0 * k) / (displayW || 1), scaleY: (th0 / k) / (displayH || 1), ...body,
        };
        machineGunTransforms.hull = machineGunTransform;
        machineGunTransforms.coaxial = machineGunTransform;
        addMachineGunPorts(livingTankLayer);
        addExhaustPortDots(previewRoot);
        addPivotDot(previewRoot, 0, 0);
        statusLabel.string = '完整图坐标；青：同轴 / 黄：航向；两坐标为0表示未校准。';
        return;
      }

      statusLabel.string = loaded.loadError ? '贴图加载失败；请刷新 Cocos 资源后重试配色切换。' : '资源加载中...';
    }

    refreshKindButtons();
    refreshFlashButton();
    refreshHatchButton();
    refreshDestroyedButton();
    refreshCamouflageButton();
    refreshVibrationButton();
    rebuildInputs();
    tankRiderRenderer.load(() => { if (previewRoot.isValid) refreshPreview(); });
    refreshPreview();
    this.schedule(applyEngineVibration, 0);

    bindAdaptivePageLayout(panel, UI_ROOT_SCALE, ({ width, height }) => {
      const dx = (width - CANVAS_W) / 2;
      const dy = (height - CANVAS_H) / 2;
      const columnH = debugColumnH + dy * 2;
      stage.getComponent(UITransform)!.setContentSize(660 + dx * 2, columnH);
      stageG.clear();
      drawFieldPanel(stageG, 660 + dx * 2, columnH, new Color(26, 32, 28, 238), MODAL_PANEL_BORDER, MENU_DIVIDER);
      propsPanel.setPosition(210 + dx, debugColumnY, 0);
      propsPanel.getComponent(UITransform)!.setContentSize(305, columnH);
      propsG.clear();
      drawFieldPanel(propsG, 305, columnH, new Color(28, 34, 29, 240), MODAL_PANEL_BORDER, MENU_DIVIDER);
      listPanel.setPosition(495 + dx, debugColumnY, 0);
      listPanel.getComponent(UITransform)!.setContentSize(255, columnH);
      listG.clear();
      drawFieldPanel(listG, 255, columnH, new Color(28, 35, 30, 240), MODAL_PANEL_BORDER, MENU_DIVIDER);
      selectedLabel.node.setPosition(0, 278 + dy, 0);
      statusLabel.node.setPosition(0, -280 - dy, 0);
      statusLabel.node.getComponent(UITransform)!.setContentSize(580 + dx * 2, 24);
      bodyAngleLabel.node.setPosition(-205 - dx, -252 - dy, 0);
      turretAngleLabel.node.setPosition(205 + dx, -252 - dy, 0);
      for (const [button, x, y] of [[flashBtn, 240, 248], [hatchBtn, 74, 248],
        [destroyedBtn, -92, 248], [vibrationBtn, -250, 248],
        [camouflageBtn, -205, 210], [tankRidersBtn, 20, 210], [saveConfigBtn, 220, 210]] as const) {
        button.node.setPosition(x, y + dy, 0);
      }
      tankListTitle.node.setPosition(0, debugColumnH / 2 - 26 + dy, 0);
      saveHint.node.setPosition(0, -346 - dy, 0);

      // Resize scroll viewports without recreating EditBoxes or losing draft values.
      const resizeScroll = (viewport: Node, content: Node, scroll: ScrollView, w: number, h: number, minH: number) => {
        const offset = scroll.getScrollOffset();
        const transform = content.getComponent(UITransform)!;
        const contentH = Math.max(h, minH);
        const shiftY = (contentH - transform.height) / 2;
        viewport.getComponent(UITransform)!.setContentSize(w, h);
        transform.setContentSize(w, contentH);
        for (const child of content.children) child.setPosition(child.position.x, child.position.y + shiftY, 0);
        scroll.scrollToOffset(offset, 0);
      };
      resizeScroll(tankListViewport, tankListContent, tankListScroll, tankListViewportW,
        tankListViewportH + dy * 2, tankListRows * tankListRowStride + 16);
      resizeScroll(inputViewport, inputRoot, inputScroll, 280, 540 + dy * 2, fieldDefs.length * 38 + 20);
    });
  }

  private openLoginGate() {
    openMainMenuLoginGate({
      layer: this.node.layer,
      palette: {
        textTitle: TEXT_TITLE,
        textPrimary: TEXT_PRIMARY,
        textSubtitle: TEXT_SUBTITLE,
        textDisabled: TEXT_DISABLED,
        textOutline: TEXT_OUTLINE,
        modalPanelBorder: MODAL_PANEL_BORDER,
        authCardBg: AUTH_CARD_BG,
        authCardActive: AUTH_CARD_ACTIVE,
        authPrimary: AUTH_PRIMARY,
        authOffline: AUTH_OFFLINE,
        authHint: AUTH_HINT,
      },
      openModal: (title, width, height) => this.openModal(title, width, height),
      closeModal: immediate => this.closeModal(immediate),
      setModalName: name => { if (this.modalRoot) this.modalRoot.name = name; },
      setAuthStatusLabel: label => { this.authStatusLabel = label; },
      setAuthStatus: (text, good) => this.setAuthStatus(text, good),
      makeRectButton: (parent, x, y, w, h, color, onClick) =>
        this.makeRectButton(parent, x, y, w, h, color, onClick),
      makeLabel: (parent, text, x, y, w, h, fontSize, color) =>
        this.makeLabel(parent, text, x, y, w, h, fontSize, color),
      makeInputField: (parent, x, y, w, h, placeholder, isPassword, initialValue) =>
        this.makeInputField(parent, x, y, w, h, placeholder, isPassword, initialValue),
      refreshAuthBadge: () => this.refreshAuthBadge(),
      refreshContinueButton: () => this.refreshContinueButton(),
      refreshLevelButtons: () => this.refreshLevelButtons(),
      scheduleOnce: (cb, delay) => this.scheduleOnce(cb, delay),
    });
  }

  private makeInputField(parent: Node, x: number, y: number, w: number, h: number, placeholder: string, password: boolean, initial = ''): EditBox {
    const root = new Node('InputField');
    root.layer = this.node.layer;
    const rootUt = root.addComponent(UITransform);
    rootUt.setContentSize(w, h);
    root.setPosition(x, y, 0);

    // Keep Graphics off the EditBox node. On Windows native, both components
    // otherwise compete for the node's RenderEntity and Graphics can receive
    // the STATIC entity owned by EditBox, tripping RenderEntity.cpp:105.
    const background = new Node('InputFieldBackground');
    background.layer = this.node.layer;
    background.addComponent(UITransform).setContentSize(w, h);
    root.addChild(background);
    const g = background.addComponent(Graphics);
    g.fillColor = AUTH_INPUT_BG;
    g.rect(-w / 2, -h / 2, w, h);
    g.fill();
    g.strokeColor = AUTH_INPUT_BD;
    g.lineWidth = 2;
    g.rect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    g.stroke();

    const textPadX = 12;
    const textPadY = 5;
    const textW = w - textPadX * 2;
    const textH = h - textPadY * 2;

    const textNode = new Node('TEXT_LABEL');
    textNode.layer = this.node.layer;
    const textUt = textNode.addComponent(UITransform);
    textUt.setAnchorPoint(0, 1);
    textUt.setContentSize(textW, textH);
    textNode.setPosition(-w / 2 + textPadX, h / 2 - textPadY, 0);
    const textLabel = textNode.addComponent(Label);
    textLabel.fontSize = 18;
    textLabel.lineHeight = 24;
    textLabel.color = TEXT_PRIMARY;
    textLabel.overflow = Label.Overflow.CLAMP;
    textLabel.enableWrapText = false;
    textLabel.horizontalAlign = HorizontalTextAlignment.LEFT;
    textLabel.verticalAlign = VerticalTextAlignment.CENTER;
    root.addChild(textNode);

    const placeholderNode = new Node('PLACEHOLDER_LABEL');
    placeholderNode.layer = this.node.layer;
    const placeholderUt = placeholderNode.addComponent(UITransform);
    placeholderUt.setAnchorPoint(0, 1);
    placeholderUt.setContentSize(textW, textH);
    placeholderNode.setPosition(-w / 2 + textPadX, h / 2 - textPadY, 0);
    const placeholderLabel = placeholderNode.addComponent(Label);
    placeholderLabel.fontSize = 16;
    placeholderLabel.lineHeight = 22;
    placeholderLabel.color = TEXT_DISABLED;
    placeholderLabel.overflow = Label.Overflow.CLAMP;
    placeholderLabel.enableWrapText = false;
    placeholderLabel.horizontalAlign = HorizontalTextAlignment.LEFT;
    placeholderLabel.verticalAlign = VerticalTextAlignment.CENTER;
    placeholderLabel.string = placeholder;
    root.addChild(placeholderNode);

    const edit = root.addComponent(EditBox);
    edit.placeholder = placeholder;
    edit.string = initial;
    textLabel.string = initial;
    edit.maxLength = 24;
    edit.inputMode = EditBox.InputMode.SINGLE_LINE;
    if (password) edit.inputFlag = EditBox.InputFlag.PASSWORD;
    const editInternal = edit as unknown as {
      textLabel?: Label;
      placeholderLabel?: Label;
      _textLabel?: Label;
      _placeholderLabel?: Label;
    };
    editInternal.textLabel = textLabel;
    editInternal.placeholderLabel = placeholderLabel;
    editInternal._textLabel = textLabel;
    editInternal._placeholderLabel = placeholderLabel;
    parent.addChild(root);
    return edit;
  }

  private setAuthStatus(text: string, good: boolean) {
    if (!this.authStatusLabel) return;
    this.authStatusLabel.string = text;
    this.authStatusLabel.color = good ? TEXT_TITLE : new Color(230, 125, 100, 255);
  }

  // ================================================================
  // 模态：设置
  // ================================================================
  private openSettings() {
    this.closeModal();
    const { panel, contentY } = this.openModal(t('menu.settings.title'), 480, 500);
    const labelLeftX = -panel.getComponent(UITransform)!.contentSize.width / 2 + 80;
    const state = MenuProgress.load();

    const bgmRowY = contentY - 28;
    this.makeLabel(panel, t('menu.settings.bgmVolume'), labelLeftX, bgmRowY, 100, 28, 20, TEXT_PRIMARY);
    createVolumeSlider(panel, 40, bgmRowY, 220, state.bgmVolume, TEXT_OUTLINE, (vol) => {
      MenuProgress.setBgmVolume(vol);
      onMenuVolumesChanged();
      if (this.settingsRefs?.bgmLabel) this.settingsRefs.bgmLabel.string = `${vol}%`;
      syncServerProfile(MenuProgress.load());
    });
    const bgmLabel = this.makeLabel(panel, `${state.bgmVolume}%`, 200, bgmRowY, 60, 28, 20, TEXT_PRIMARY);

    const sfxRowY = contentY - 92;
    this.makeLabel(panel, t('menu.settings.sfxVolume'), labelLeftX, sfxRowY, 100, 28, 20, TEXT_PRIMARY);
    createVolumeSlider(panel, 40, sfxRowY, 220, state.sfxVolume, TEXT_OUTLINE, (vol) => {
      MenuProgress.setSfxVolume(vol);
      onMenuVolumesChanged();
      if (this.settingsRefs?.sfxLabel) this.settingsRefs.sfxLabel.string = `${vol}%`;
      syncServerProfile(MenuProgress.load());
    });
    const sfxLabel = this.makeLabel(panel, `${state.sfxVolume}%`, 200, sfxRowY, 60, 28, 20, TEXT_PRIMARY);

    const langRowY = contentY - 168;
    this.makeLabel(panel, t('menu.settings.lang'), labelLeftX, langRowY, 80, 28, 20, TEXT_PRIMARY);

    const curLang = getLang();
    const zhBtn = this.makeRectButton(panel, 10, langRowY, 100, 40, LANG_BTN_IDLE,
      () => this.switchLang('zh'));
    this.makeLabel(zhBtn.node, t('menu.settings.langZh'), 0, 0, 100, 40, 18, TEXT_PRIMARY);

    const enBtn = this.makeRectButton(panel, 130, langRowY, 100, 40, LANG_BTN_IDLE,
      () => this.switchLang('en'));
    this.makeLabel(enBtn.node, t('menu.settings.langEn'), 0, 0, 100, 40, 18, TEXT_PRIMARY);

    this.settingsRefs = {
      bgmLabel,
      sfxLabel,
      langZhBtn: zhBtn,
      langEnBtn: enBtn,
    };
    this.refreshLangButtons(curLang);
  }

  private switchLang(lang: LangCode) {
    if (getLang() === lang) return;
    setLang(lang);
    MenuProgress.setLang(lang);
    syncServerProfile(MenuProgress.load());
    // 切语言后刷新整个菜单：简单粗暴地关掉模态 + 重建所有文字
    this.closeModal();
    this.rebuildAllText();
  }

  private refreshLangButtons(cur: LangCode) {
    if (!this.settingsRefs) return;
    const zh = this.settingsRefs.langZhBtn;
    const en = this.settingsRefs.langEnBtn;
    if (zh) zh.redraw(cur === 'zh' ? LANG_BTN_ACTIVE : LANG_BTN_IDLE, { border: cur === 'zh' });
    if (en) en.redraw(cur === 'en' ? LANG_BTN_ACTIVE : LANG_BTN_IDLE, { border: cur === 'en' });
  }

  /** 切语言后整个重建一次文字（不重建背景 / 按钮骨架） */
  private rebuildAllText() {
    this.operations?.close();
    this.operations = null;
    this.resolutionUnsubscribe?.();
    // 简单做法：把 menu 全部拆了重建。因为所有东西都在 this.node 下，清子节点即可。
    for (const c of [...this.node.children]) c.destroy();
    this.levelBtns = [];
    this.continueBtn = null;
    this.continueTitleLabel = null;
    this.continueSubLabel = null;
    this.playerTankSelectBtn = null;
    this.playerTankSelectLabel = null;
    this.authNameLabel = null;
    this.authStatusLabel = null;
    this.modalRoot = null;
    this.settingsRefs = null;
    this.onLoad();
  }

  // ================================================================
  // 模态：游戏说明
  // ================================================================
  private openHelp() {
    this.closeModal();
    const panelW = 820;
    const panelH = 540;
    const { panel } = this.openModal(t('menu.help.title'), panelW, panelH);
    buildMainMenuHelpContent(panel, this.node.layer, panelW, panelH, TEXT_PRIMARY, (cb, delay) => this.scheduleOnce(cb, delay));
  }

  // ================================================================
  // 模态基础设施（与 BattleScene DiceShow 同构：全屏遮罩 + 居中面板 + ✕）
  // ================================================================
  private openModal(titleText: string, panelW: number, panelH: number, showCloseButton = true): {
    panel: Node;
    /** 面板内"标题下方"可用起始 y，向下布局更直观 */
    contentY: number;
  } {
    const root = new Node('MenuModal');
    root.layer = this.node.layer;
    root.addComponent(UITransform).setContentSize(CANVAS_W, CANVAS_H);
    root.setPosition(0, 0, 0);
    this.node.addChild(root);

    // 全屏遮罩
    const isFullscreen = panelW >= CANVAS_W && panelH >= CANVAS_H;
    const backdrop = isFullscreen
      ? createMenuBackground(root, 'Backdrop', UI_ROOT_SCALE)
      : createAdaptiveFullscreenMask(
      root,
      'Backdrop',
      MODAL_BACKDROP,
      UI_ROOT_SCALE,
    ).node;
    backdrop.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
      // Fullscreen tools are pages: only their explicit navigation may close them.
      if (!isFullscreen) this.closeModal();
      e.propagationStopped = true;
    }, this);
    backdrop.addComponent(BlockInputEvents);
    // 面板本体
    const panel = new Node('Panel');
    panel.layer = this.node.layer;
    panel.addComponent(UITransform).setContentSize(panelW, panelH);
    const pg = panel.addComponent(Graphics);
    if (!isFullscreen) drawFieldPanel(pg, panelW, panelH, MODAL_PANEL_BG, MODAL_PANEL_BORDER, MENU_DIVIDER);
    // 标题下方装饰横线（复用同一个 Graphics，Cocos 限制一节点只能挂一份）
    pg.strokeColor = MENU_DIVIDER;
    pg.lineWidth = 1;
    pg.moveTo(-panelW / 2 + 30, panelH / 2 - 64);
    pg.lineTo( panelW / 2 - 30, panelH / 2 - 64);
    pg.stroke();
    // 吃掉点击事件，避免穿透到 backdrop
    panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; }, this);
    panel.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; }, this);
    root.addChild(panel);

    // 标题
    const titleY = panelH / 2 - 36;
    const titleLab = this.makeLabel(panel, titleText,
      0, titleY, panelW - 100, 36, 28, TEXT_TITLE);
    titleLab.enableOutline = true;
    titleLab.outlineColor = TEXT_OUTLINE;
    titleLab.outlineWidth = 2;

    // 右上角 ✕
    let closeBtn: ButtonRefs | null = null;
    if (showCloseButton) {
      closeBtn = this.makeRectButton(
        panel, panelW / 2 - 28, panelH / 2 - 28, 36, 36,
        MODAL_CLOSE_BG, () => this.closeModal(),
      );
      this.makeLabel(closeBtn.node, '✕', 0, 0, 36, 36, 22, TEXT_PRIMARY);
    }
    if (isFullscreen) {
      const back = this.makeRectButton(panel, -panelW / 2 + 82, panelH / 2 - 30,
        118, 38, ICON_BTN_BG, () => this.closeModal());
      this.makeLabel(back.node, t('menu.operations.back'), 0, 0, 110, 32, 18, TEXT_PRIMARY);
      root.addComponent(BlockInputEvents);
      bindAdaptivePageLayout(root, UI_ROOT_SCALE, ({ width, height }) => {
        panel.getComponent(UITransform)!.setContentSize(width, height);
        titleLab.node.setPosition(0, height / 2 - 36, 0);
        titleLab.node.getComponent(UITransform)!.setContentSize(width - 320, 36);
        back.node.setPosition(-width / 2 + 82, height / 2 - 30, 0);
        closeBtn?.node.setPosition(width / 2 - 28, height / 2 - 28, 0);
        pg.clear();
        pg.strokeColor = MENU_DIVIDER;
        pg.lineWidth = 1;
        pg.moveTo(-width / 2 + 30, height / 2 - 64);
        pg.lineTo(width / 2 - 30, height / 2 - 64);
        pg.stroke();
      });
    }

    this.modalRoot = root;
    return { panel, contentY: panelH / 2 - 80 };
  }

  private closeModal(force = false) {
    if (!force && this.modalRoot?.name === 'AuthGate' && !getAuthSession()) {
      this.setAuthStatus(authText('auth.error.chooseMode'), false);
      return;
    }
    if (this.modalRoot && this.modalRoot.isValid) this.modalRoot.destroy();
    this.modalRoot = null;
    this.settingsRefs = null;
  }

  // ================================================================
  // 场景切换
  // ================================================================
  private loadBattleScene() {
    if (this.battleLoading) return;
    this.battleLoading = true;
    console.log('[Menu] load battle scene:', this.battleSceneName,
      '  mission =', GameSession.selectedMissionPath,
      '  source =', GameSession.selectedMissionSource,
      '  mode =', GameSession.gameMode,
      '  resume =', GameSession.resumeFromSave);
    director.loadScene(this.battleSceneName, (err) => {
      this.battleLoading = false;
      if (err) console.error('[Menu] 加载战斗场景失败:', this.battleSceneName, err);
    });
  }

  private loadLevelEditorScene(packageId?: string) {
    this.openLevelEditorWorkspace(packageId);
  }

  private openLevelEditorWorkspace(initialPackageId?: string) {
    this.closeModal();
    const panelW = CANVAS_W;
    const panelH = CANVAS_H;
    const { panel, contentY } = this.openModal(t('level.custom.editor.title'), panelW, panelH, false);

    type EditorTile = TileDef | null;
    type TerrainTool = { code: TileDef['t'] | null; key: string; color: Color; spriteKey: string | null; normandy?: NormandyEditorBrush };
    type EditorCell = { redraw: (tile: EditorTile) => void; drawBoundary: () => void };
    type EditorWeatherOption = { id: WeatherType; label: string; desc: string };
    type EditorSeasonOption = { id: SeasonType; label: string; desc: string };

    const terrainTools: TerrainTool[] = [
      { code: null, key: 'levelEditor.terrain.none', color: new Color(18, 24, 22, 120), spriteKey: null },
      { code: 'f', key: 'terrain.field', color: new Color(91, 116, 62, 235), spriteKey: 'field' },
      { code: 'r', key: 'terrain.road', color: new Color(108, 105, 96, 235), spriteKey: 'road' },
      { code: 'm', key: 'terrain.mud', color: new Color(86, 70, 48, 235), spriteKey: 'mud' },
      { code: 'F', key: 'terrain.forest', color: new Color(38, 92, 48, 235), spriteKey: 'forest' },
      { code: 'w', key: 'terrain.water', color: new Color(42, 93, 126, 235), spriteKey: 'water' },
      { code: 'c', key: 'terrain.clear', color: new Color(127, 130, 95, 235), spriteKey: 'clear' },
      { code: 'a', key: 'terrain.airstrip', color: new Color(151, 141, 114, 235), spriteKey: 'clear' },
      { code: 'T', key: 'terrain.trees', color: new Color(48, 112, 67, 235), spriteKey: 'trees' },
      { code: 'B', key: 'terrain.beach', color: new Color(165, 143, 94, 235), spriteKey: 'beach' },
      { code: 'eb', key: 'terrain.europe_beach', color: new Color(194, 181, 151, 255), spriteKey: null },
      { code: 'esw', key: 'terrain.europe_shallow', color: new Color(121, 173, 183, 235), spriteKey: 'beach' },
      { code: 'eb', key: 'levelEditor.normandy.steel', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'steel' },
      { code: 'eb', key: 'levelEditor.normandy.crater', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'crater' },
      { code: 'eb', key: 'levelEditor.normandy.wireIntact', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'wire_intact' },
      { code: 'eb', key: 'levelEditor.normandy.wireDamaged', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'wire_damaged' },
      { code: 'eb', key: 'levelEditor.normandy.seawall', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'seawall' },
      { code: 'eb', key: 'levelEditor.normandy.erase', color: new Color(194, 181, 151, 255), spriteKey: null, normandy: 'erase' },
      { code: 'H', key: 'terrain.rocky', color: new Color(120, 118, 112, 235), spriteKey: 'rocky' },
      { code: 'dw', key: 'terrain.deep_water', color: new Color(56, 98, 118, 235), spriteKey: null },
      { code: 'u', key: 'terrain.urban_ground', color: new Color(142, 140, 132, 235), spriteKey: 'urban_ground' },
      { code: 'ur', key: 'terrain.urban_road', color: new Color(86, 87, 84, 235), spriteKey: 'urban_road' },
      { code: 'ui', key: 'terrain.urban_indestructible', color: new Color(112, 103, 96, 235), spriteKey: 'urban_indestructible' },
      { code: 'ud', key: 'terrain.urban_destructible', color: new Color(151, 91, 63, 235), spriteKey: 'urban_destructible' },
    ];
    const terrainSpritePaths: Record<string, string> = {

      road: 'textures/terrain/terrain_road/spriteFrame',
      field: 'textures/terrain/terrain_field/spriteFrame',
      mud: 'textures/terrain/terrain_mud/spriteFrame',
      forest: 'textures/terrain/terrain_forest/spriteFrame',
      water: 'textures/terrain/terrain_water/spriteFrame',
      clear: 'textures/terrain/pacific_sand/spriteFrame',
      trees: 'textures/terrain/pacific_trees/spriteFrame',
      beach: 'textures/terrain/pacific_water/spriteFrame',
      rocky: 'textures/terrain/pacific_highland_elevation/spriteFrame',
      road_snow: 'textures/terrain/terrain_road_snow/spriteFrame',
      field_snow: 'textures/terrain/terrain_field_snow/spriteFrame',
      mud_snow: 'textures/terrain/terrain_mud_snow/spriteFrame',
      forest_snow: 'textures/terrain/terrain_forest_snow/spriteFrame',
      water_snow: 'textures/terrain/terrain_water_snow/spriteFrame',
      urban_ground: 'textures/terrain/urban/urban_floor_base_v1/spriteFrame',
      urban_road: 'textures/terrain/urban/roads/urban_road_tile_base_v1/spriteFrame',
      urban_indestructible: 'textures/terrain/urban/urban_dense_indestructible_apartment_v1/spriteFrame',
      urban_destructible: 'textures/terrain/urban/urban_dense_destructible_rowhouses_l_intact_v1/spriteFrame',
    };
    for (const look of EXTRA_EUROPEAN_LOOKS) {
      for (const terrain of ['field','road','mud','forest','water','deep_water','europe_beach','beach']) {
        const path = seasonalTerrainPath(look, terrain)!;
        terrainSpritePaths[`${terrain}_${look}`] = terrain === 'forest' ? path.replace('/terrain_forest/', '/thumbnail_forest/') : path;
      }
    }
    const weatherOptions: EditorWeatherOption[] = [
      { id: 'clear', label: '无', desc: '不使用天气修正' },
      { id: 'rain', label: '雨天', desc: '主炮命中-1 / 视野-1' },
      { id: 'light_snow', label: '小雪', desc: '轻度飘雪视觉效果' },
      { id: 'heavy_snow', label: '大雪', desc: '三倍雪量 / 飘落速度+50%' },
      { id: 'fog', label: '雾天', desc: '开舱/炮手视野2格' },
    ];
    const weatherLabel = (weather: WeatherType) =>
      weatherOptions.find(option => option.id === weather)?.label ?? weatherOptions[0]!.label;
    const seasonOptions: EditorSeasonOption[] = [
      { id: 'spring', label: '春季', desc: '嫩绿新叶 / 湿润草地' },
      { id: 'summer', label: '夏季', desc: '使用标准地形外观' },
      { id: 'autumn', label: '秋季', desc: '赭黄草地 / 铜褐落叶' },
      { id: 'winter', label: '冬季', desc: '裸枝枯草 / 可选积雪' },
    ];
    const seasonLabel = (season: SeasonType) =>
      seasonOptions.find(option => option.id === season)?.label ?? seasonOptions[0]!.label;

    const spriteFrames: Record<string, SpriteFrame | null> = {};
    const cells: EditorCell[] = [];
    const drawEffectiveBattlefieldBoundary = () => {
      for (const cell of cells) cell.drawBoundary();
    };
    const existingEntries = CustomMissionStore.list();
    const requestedEntry = initialPackageId ? existingEntries.find(entry => entry.id === initialPackageId) : null;
    let editingPackageId: string | null = requestedEntry?.id ?? existingEntries[0]?.id ?? null;
    let editingExistingMission: { missionPath: string; id: string; revision: string } | null = null;
    let existingMissionSaving = false;
    let saveButtonLabel: Label | null = null;
    let existingDeleteButton: ButtonRefs | null = null;
    const cloneJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    const existingPackage = editingPackageId ? CustomMissionStore.load(editingPackageId) : null;
    let draftBaseMission: Partial<MissionData> = cloneJson(existingPackage?.mission ?? {});
    let rows = existingPackage?.mission.rows ?? 6;
    let cols = existingPackage?.mission.cols ?? 8;
    let draftRowParityOffset: 0 | 1 = existingPackage?.mission.rowParityOffset === 1 ? 1 : 0;
    let draftTiles: EditorTile[][] = this.cloneEditorTiles(existingPackage?.mission.tiles, rows, cols);
    const defaultSherman = (): UnitPlacement => ({
      kind: 'sherman',
      faction: 'usa',
      at: { col: 1, row: 5 },
      facing: 0,
    });
    const defaultEnemy = (): UnitPlacement => ({
      kind: 'panzer4',
      faction: 'german',
      unitLevel: 'recruit',
      at: { col: 6, row: 2 },
      facing: 3,
    });
    let draftName = existingPackage?.mission.name || (getLang() === 'en' ? 'Custom Mission' : '自定义关卡');
    let draftDescription = existingPackage?.mission.description || draftName;
    let draftObjective: MissionObjective = cloneJson(existingPackage?.mission.objective ?? { type: 'destroy_all_enemies' });
    let areaSlot = -1;
    let areaPicker = false;
    const lastDeadlines = new WeakMap<object, number>();
    let areaGuideOpen = false;
    let challengeOpen = false;
    let seedText = String(draftBaseMission.fixedSeed ?? '');
    let packageText = '';
    let seedInput: EditBox | null = null;
    let packageInput: EditBox | null = null;
    const resetChallengeFields = () => {
      seedInput = packageInput = null;
      seedText = String(draftBaseMission.fixedSeed ?? '');
      packageText = '';
      challengeOpen = false;
    };
    let draftSherman: UnitPlacement = cloneJson(existingPackage?.mission.playerTank ?? existingPackage?.mission.sherman ?? defaultSherman());
    let draftAllies: UnitPlacement[] = cloneJson(existingPackage?.mission.allies ?? []);
    let draftEnemies: UnitPlacement[] = cloneJson(existingPackage?.mission.enemies ?? [defaultEnemy()]);
    let draftTurnEndEvents: TurnEndEventRow[] = cloneJson(existingPackage?.turnEndEvents ?? []);
    let draftRoundEvents: RoundEventConfig[] = cloneJson(existingPackage?.mission.roundEvents ?? []);
    let eventEditorMode: 'random' | 'round' = 'random';
    let eventPage = 0;
    let draftEnemyStartByDice = !!existingPackage?.mission.enemyStartByDice;
    let draftShermanStartByDice = !!existingPackage?.mission.shermanStartByDice;
    let draftEnemyDiceEidMax = existingPackage?.mission.enemyDiceEidMax;
    let draftTruckPath = cloneJson(existingPackage?.mission.truckPath ?? []);
    let draftWeather: WeatherType = normalizeWeather(existingPackage?.mission.weather);
    let draftSeason: SeasonType = normalizeSeason(existingPackage?.mission.season);
    let draftSnowCover: SnowCover = normalizeSnowCover(draftSeason, existingPackage?.mission.snowCover);
    let draftGermanTankCamouflage = existingPackage?.mission.germanTankCamouflage === 'late_war' ? 'late_war' : 'grey';
    let draftTerrainCategory: ActiveTerrainCategory = activeTerrainCategoryForMission(
      existingPackage?.mission.theater, existingPackage?.mission.tiles,
    );
    let editorTab: 'terrain' | 'tile' | 'mission' | 'units' = 'terrain';
    let unitKindPickerTarget: { group: 'player' | 'enemy' | 'ally'; index: number } | null = null;
    let unitRandomPickerTarget: { group: 'enemy' | 'ally'; index: number } | null = null;
    let unitListScrollStart = 0;
    let unitKindPickerScrollStart = 0;
    let titleInput: EditBox | null = null;
    let descInput: EditBox | null = null;
    let selectedTool: TerrainTool | null = null;
    let normandyEdgeDirection = 0;
    let selectedRow = 0;
    let selectedCol = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (draftTiles[row]?.[col]) {
          selectedRow = row;
          selectedCol = col;
          row = rows;
          break;
        }
      }
    }

    const footerY = -panelH / 2 + 62;
    const footerButtonGap = 12;
    const footerRightInset = 30;
    const deleteButtonW = 140;
    const exportButtonW = 112;
    const saveButtonW = 210;
    const saveButtonX = panelW / 2 - footerRightInset - saveButtonW / 2;
    const exportButtonX = saveButtonX - saveButtonW / 2 - footerButtonGap - exportButtonW / 2;
    const deleteButtonX = exportButtonX - exportButtonW / 2 - footerButtonGap - deleteButtonW / 2;
    const leftControlsRight = -10;
    const rightActionsLeft = deleteButtonX - deleteButtonW / 2;
    const currentLabelPadding = 12;
    const currentLabelX = (leftControlsRight + rightActionsLeft) / 2;
    const currentLabelW = rightActionsLeft - leftControlsRight - currentLabelPadding * 2;

    const mapHeading = this.makeLabel(panel, '地图编辑区', -545, contentY - 8, 150, 34, 17, TEXT_TITLE);
    const currentLabel = this.makeLabel(panel, '',
      currentLabelX, footerY, currentLabelW, 30, 14, TEXT_SUBTITLE);
    currentLabel.overflow = Label.Overflow.SHRINK;
    const statusLabel = this.makeLabel(panel, '',
      panelW / 2 - 190, footerY + 44, 340, 38, 14, TEXT_SUBTITLE);
    statusLabel.overflow = Label.Overflow.RESIZE_HEIGHT;
    statusLabel.enableWrapText = true;

    const refreshCurrentLabel = () => {
      currentLabel.string = editingExistingMission ? `编辑现有关卡：${draftName}` : t('levelEditor.workspace.current', {
        name: draftName.trim() || t('levelEditor.workspace.newDraft'),
      });
      if (saveButtonLabel) saveButtonLabel.string = existingMissionSaving ? '保存中…'
        : editingExistingMission ? '保存现有关卡' : t('levelEditor.workspace.save');
      existingDeleteButton?.redraw(editingExistingMission ? BTN_LEVEL_LOCKED : MODAL_CLOSE_BG);
    };
    const requestMissionFile = async (action: 'load' | 'save', payload: object) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        let response: Response;
        try {
          response = await fetch(`http://127.0.0.1:3219/missions/${action}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tank-Debug': '1' },
            body: JSON.stringify(payload), signal: controller.signal,
          });
        } catch {
          throw new Error('无法连接本地文件服务，请在项目目录运行 npm run editor:server 后重试。');
        }
        const result = await response.json();
        if (!response.ok || result.ok !== true) throw new Error(result.message || '关卡文件操作失败');
        return result;
      } finally {
        clearTimeout(timeout);
      }
    };
    const captureMissionFields = () => {
      if (seedInput) seedText = seedInput.string.trim();
      if (packageInput) packageText = packageInput.string;
      if (titleInput) draftName = titleInput.string.trim() || draftName;
      if (descInput) draftDescription = descInput.string.trim() || draftDescription;
    };
    const selectedOffset = () => ({ col: selectedCol, row: selectedRow });
    const unitKindLabels: Record<UnitKind, string> = {
      train_locomotive: '装甲机车', train_tender: '装甲煤水车', train_command: '装甲指挥车',
      train_howitzer: '列车榴弹炮车', train_artillery_flak: '列车火炮防空车', train_panzerjaeger: '列车反坦克炮车',
      sherman: '谢尔曼',
      sherman76: '谢尔曼76',
      sherman_jumbo: '巨无霸',
      m26_pershing: '潘兴',
      t34: 'T-34/76',
      t34_85: 'T-34/85',
      kv1: 'KV-1',
      is2: 'IS-2',
      su152: 'SU-152',
      tiger: 'Tiger',
      tigerking: '虎王',
      panther: '豹式',
      panzer4: '4号G',
      panzer4_f: '4号F',
      stug3: '3号突击炮G',
      sturmtiger: '突击虎',
      jagdtiger: '猎虎',
      jagdpanther: '追猎者',
      elefant: '象式',
      panzer3: '3号',
      panzer3_m: '3号M',
      panzer3_m_no_schurzen: '3号M',
      panzer3_n: '3号N',
      panzer3_n_schurzen: '3号N',
      truck: 'Truck',
      infantry: 'Infantry',
      german_infantry: 'German Inf',
      soviet_infantry: 'Soviet Inf',
      type95: '九五式',
      type97: '九七式',
      type4: '四式',
      maus: '鼠式',
      at_gun: t('unit.name.at_gun'),
      pak38: 'pak38',
      pak43: t('unit.name.pak43'),
      flak88: '88mm高射炮',
      japanese_infantry: 'JP Inf',
      american_infantry: 'US Inf',
      heavy_artillery: 'Artillery',
      german_heavy_artillery: 'German Artillery',
      officer: 'Officer',
    };
    // Keep editor choices in sync with data/units.csv (via the generated UnitDB).
    const allUnitKinds = getAllUnitKinds().filter(kind => !kind.startsWith('train_'));
    // Objective authoring follows battle-side placement, not nationality: an
    // American or Soviet vehicle may legally be authored in the enemy list.
    const objectiveTargetKinds = allUnitKinds;
    const objectiveTypes: MissionObjective['type'][] = ['destroy_all_enemies', 'destroy_kind', 'destroy_kind_evac', 'exit_from_edge', 'area'];
    const objectiveTypeLabels: Record<MissionObjective['type'], string> = {
      area: '组合任务 · 主次目标',
      destroy_train: '击毁整列列车', destroy_train_carriage: '击毁指定车厢',
      destroy_all_enemies: '击毁所有单位',
      destroy_kind: '歼灭指定单位',
      destroy_kind_evac: '歼灭后撤离',
      exit_from_edge: '从边缘撤离',
      destroy_truck: '摧毁卡车后撤离（旧）',
    };
    const eventEffects: TurnEndEffectType[] = [
      'none',
      'sniper',
      'commander_extra',
      'infantry_spawn',
      'adjacent_infantry_fire',
      'mechanical_failure',
      'stuka',
      'panzer3_spawn',
      'panzer4_spawn',
      'tiger_spawn',
      'sherman_spawn',
      'road_mine',
      'german_truck_move',
      'clear_mine',
      'type95_spawn',
      'type97_spawn',
      'heavy_mortar',
      'airborne_support',
    ];
    const eventRanges = [
      [2, 3], [4, 4], [5, 6], [7, 8], [9, 9], [10, 10], [11, 12],
    ];
    const cycleIn = <T,>(items: T[], current: T | undefined, fallback: T): T => {
      const index = current === undefined ? -1 : items.indexOf(current);
      return items[(index + 1 + items.length) % items.length] ?? fallback;
    };
    const toggleStartNumber = (values: number[] | undefined, n: number): number[] | undefined => {
      const next = Array.isArray(values) ? values.filter(v => Number.isInteger(v) && v >= 1 && v <= 6) : [];
      const index = next.indexOf(n);
      if (index >= 0) next.splice(index, 1);
      else next.push(n);
      next.sort((a, b) => a - b);
      return next.length ? next : undefined;
    };
    const unitLevels: UnitLevel[] = ['recruit', 'veteran', 'elite'];
    const unitLevelLabels: Record<UnitLevel, string> = {
      recruit: '新兵',
      veteran: '老兵',
      elite: '王牌',
    };
    const unitSummary = (unit: UnitPlacement) => {
      const level = unitLevelLabels[normalizeUnitLevel(isAntiTankGunKind(unit.kind) ? (unit.atGunCrewLevel ?? unit.unitLevel) : unit.unitLevel)];
      if (unit.startEids?.length) return `${level} ${unitKindLabels[unit.kind]} eid${unit.startEids.join(',')}`;
      if (unit.startRids?.length) return `${level} ${unitKindLabels[unit.kind]} rid${unit.startRids.join(',')}`;
      const at = unit.at ? `${unit.at.col},${unit.at.row}` : '骰子';
      return `${level} ${unitKindLabels[unit.kind]} ${at} f${unit.facing ?? '-'}`;
    };
    const refreshDraftForNewMission = () => {
      draftBaseMission = {};
      resetChallengeFields();
      areaGuideOpen = false;
      areaSlot = -1;
      draftName = getLang() === 'en' ? 'Custom Mission' : '自定义关卡';
      draftDescription = draftName;
      draftObjective = { type: 'destroy_all_enemies' };
      draftSherman = defaultSherman();
      draftAllies = [];
      draftEnemies = [defaultEnemy()];
      draftTurnEndEvents = [];
      draftRoundEvents = [];
      eventPage = 0;
      draftEnemyStartByDice = false;
      draftShermanStartByDice = false;
      draftEnemyDiceEidMax = undefined;
      draftTruckPath = [];
      draftWeather = 'clear';
      draftSeason = 'summer';
      draftSnowCover = 'none';
      draftGermanTankCamouflage = 'grey';
      draftTerrainCategory = 'europe';
      draftRowParityOffset = 0;
      titleInput = null;
      descInput = null;
    };

    const toolButtons: Array<{ button: ButtonRefs; tool: TerrainTool }> = [];
    const refreshToolButtons = () => {
      for (const item of toolButtons) {
        if (item.button.node.isValid) {
          item.button.redraw(item.tool === selectedTool ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, { border: true });
        }
      }
    };

    const draftLook = () => europeanTerrainLook({theater:draftTerrainCategory === 'europe' ? 'europe' : 'pacific',season:draftSeason,snowCover:draftSnowCover});
    const draftHasSnow = () => draftLook() === 'winter_snow';
    const colorForTile = (tile: EditorTile) => {
      const rgb = tile && draftTerrainCategory === 'europe' ? seasonalTerrainRGB(draftLook(), tile.t) : undefined;
      return rgb ? new Color(rgb[0],rgb[1],rgb[2],235)
        : terrainTools.find(tool => tool.code === (tile?.t ?? null))?.color ?? terrainTools[1]!.color;
    };
    const spriteKeyForTile = (tile: EditorTile) => {
      if (tile && draftTerrainCategory === 'europe') {
        const terrain = ({f:'field',r:'road',m:'mud',F:'forest',w:'water',dw:'deep_water',eb:'europe_beach',esw:'beach'} as Record<string,string>)[tile.t];
        if (terrain && seasonalTerrainPath(draftLook(), terrain)) return `${terrain}_${draftLook()}`;
      }
      const key = terrainTools.find(tool => tool.code === (tile?.t ?? null))?.spriteKey ?? null;
      if (!key || !draftHasSnow()) return key;
      return ['road', 'field', 'mud', 'forest', 'water'].includes(key) ? `${key}_snow` : key;
    };
    const terrainToolLabel = (tool: TerrainTool) => {
      if (tool.code && ['f', 'r', 'm', 'F', 'w'].includes(tool.code) && draftHasSnow()) {
        return t(`${tool.key}_snow`);
      }
      return t(tool.key);
    };
    const normalizeFlags = (raw: string | undefined) =>
      /^[01]{6}$/.test(raw ?? '') ? raw! : '000000';
    const isDisplayOnlyEditorTile = (tile: EditorTile) =>
      !!tile && (tile.disp === 1 || tile.disp === true);
    const isEffectiveEditorTile = (tile: EditorTile) =>
      !!tile && !isDisplayOnlyEditorTile(tile);
    const setFlag = (raw: string | undefined, index: number, value: boolean): string | undefined => {
      const chars = normalizeFlags(raw).split('');
      chars[index] = value ? '1' : '0';
      const next = chars.join('');
      return next === '000000' ? undefined : next;
    };
    const normalizeSelectedTile = () => {
      const tile = draftTiles[selectedRow]?.[selectedCol];
      if (!tile) return;
      if (tile.bd !== 1 || ['w', 'dw', 'B', 'esw'].includes(tile.t)) delete tile.bd;
      if (['u', 'ur', 'ui', 'ud'].includes(tile.t)) delete tile.bd;
      if (tile.t === 'dw') delete tile.h;
      if (tile.t !== 'c' && tile.t !== 'T') delete tile.bw;
      if (tile.t !== 'eb') { delete tile.sh; delete tile.cr; }
      if (['w', 'dw', 'B', 'esw'].includes(tile.t)) { delete tile.wire; delete tile.sw; delete tile.fort; }
      if (tile.t !== 'w') delete tile.br;
      if (!editorAllowsRailway(tile) && tile.rl) {
        clearEditorRailway(draftTiles, selectedRow, selectedCol, draftRowParityOffset);
        delete tile.rl;
      }
      if (tile.t !== 'r' && tile.t !== 'ur' && tile.t !== 'a') {
        delete tile.rd;
      }
      if (tile.t === 'dw') {
        delete tile.rid;
        delete tile.rf;
        delete tile.eid;
        delete tile.ef;
      }
      if (!tile.rid) {
        delete tile.rid;
        delete tile.rf;
      }
      if (!tile.eid) {
        delete tile.eid;
        delete tile.ef;
      }
    };
    const openFortificationProps = (tile: TileDef) => {
      const popup = new Node('FortificationProps');
      popup.layer = this.node.layer;
      popup.addComponent(UITransform).setContentSize(330, 370);
      const background = popup.addComponent(Graphics);
      background.fillColor = new Color(30, 37, 32, 255);
      background.rect(-165, -185, 330, 370); background.fill();
      propRoot.addChild(popup);
      const refresh = () => {
        popup.removeAllChildren();
        const zh = getLang() === 'zh';
        this.makeLabel(popup, zh ? '战壕与反坦克炮位' : 'Trenches and gun pits', 0, 155, 310, 30, 17, TEXT_TITLE);
        const button = (text: string, x: number, y: number, w: number, active: boolean, action: () => void) => {
          const btn = this.makeRectButton(popup, x, y, w, 30, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
            action(); redrawAllCells(); refresh();
          });
          this.makeLabel(btn.node, text, 0, 0, w - 8, 28, 13, TEXT_PRIMARY);
        };
        ([null, 'trench', 'gun_pit'] as Array<FortificationArtKind | null>).forEach((kind, i) => {
          button(zh ? ['无', '步兵战壕', '反坦克炮位'][i] : ['None', 'Trench', 'Gun pit'][i], (i-1)*102, 108, 96,
            (tile.fort?.kind ?? null) === kind, () => { setEditorFortification(draftTiles, selectedRow, selectedCol, kind); });
        });
        this.makeLabel(popup, zh ? '交通壕连接方向（与道路相同）' : 'Connections (same order as roads)', 0, 64, 300, 28, 13, TEXT_SUBTITLE);
        const labels = zh ? ['东 E','东南 SE','西南 SW','西 W','西北 NW','东北 NE'] : ['E','SE','SW','W','NW','NE'];
        labels.forEach((label, d) => button(label, (d%3-1)*102, 20-Math.floor(d/3)*42, 96,
          tile.fort?.connections[d] === '1', () => {
            if (!tile.fort) setEditorFortification(draftTiles, selectedRow, selectedCol, 'trench');
            setEditorFortificationConnection(draftTiles, selectedRow, selectedCol, d as Direction, tile.fort!.connections[d] !== '1', draftRowParityOffset);
          }));
        this.makeLabel(popup, zh ? '独立工事：关闭全部方向。炮位连接口不限制射界。' : 'All exits off: isolated. Gun pits do not restrict firing arcs.', 0, -77, 304, 48, 12, TEXT_SUBTITLE);
        const done = this.makeRectButton(popup, 0, -145, 130, 30, BTN_LEVEL_UNLOCKED, () => { popup.destroy(); refreshSelection(); });
        this.makeLabel(done.node, zh ? '完成' : 'Done', 0, 0, 120, 28, 14, TEXT_PRIMARY);
      };
      refresh();
    };
    const openRailwayProps = (tile: TileDef) => {
      const popup = new Node('RailwayProps');
      popup.layer = this.node.layer;
      popup.addComponent(UITransform).setContentSize(330, 330);
      const background = popup.addComponent(Graphics);
      background.fillColor = new Color(30, 37, 32, 255);
      background.rect(-165, -165, 330, 330); background.fill();
      propRoot.addChild(popup);
      const refresh = () => {
        popup.removeAllChildren();
        const zh = getLang() === 'zh';
        this.makeLabel(popup, zh ? '铁路连接方向' : 'Railway connections', 0, 135, 310, 30, 17, TEXT_TITLE);
        const button = (label: string, x: number, y: number, active: boolean, click: () => void) => {
          const btn = this.makeRectButton(popup, x, y, 96, 30, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
            click(); redrawAllCells(); refresh();
          });
          this.makeLabel(btn.node, label, 0, 0, 90, 28, 13, TEXT_PRIMARY);
        };
        const labels = zh ? ['东 E','东南 SE','西南 SW','西 W','西北 NW','东北 NE'] : ['E','SE','SW','W','NW','NE'];
        labels.forEach((label, d) => button(label, (d%3-1)*102, 82-Math.floor(d/3)*42, tile.rl?.[d] === '1', () => {
          setEditorRailwayConnection(draftTiles, selectedRow, selectedCol, d as Direction, tile.rl?.[d] !== '1', draftRowParityOffset);
        }));
        this.makeLabel(popup, zh ? '保留原地形规则；可覆盖田野、道路、泥地。\n连接方向会同步到相邻的可用格子。' : 'Keeps base terrain rules: field, road or mud.\nConnections synchronize with eligible neighbours.', 0, -18, 306, 56, 12, TEXT_SUBTITLE);
        button(zh ? '移除铁路' : 'Remove', -65, -88, false, () => clearEditorRailway(draftTiles, selectedRow, selectedCol, draftRowParityOffset));
        const done = this.makeRectButton(popup, 65, -88, 96, 30, BTN_LEVEL_UNLOCKED, () => { popup.destroy(); refreshSelection(); });
        this.makeLabel(done.node, zh ? '完成' : 'Done', 0, 0, 90, 28, 13, TEXT_PRIMARY);
      };
      refresh();
    };
    const openElevationProps = (tile: TileDef) => {
      const popup = new Node('ElevationProps'); popup.layer = this.node.layer;
      popup.addComponent(UITransform).setContentSize(330, 390); popup.addComponent(BlockInputEvents);
      const background = popup.addComponent(Graphics); background.fillColor = new Color(30, 37, 32, 255);
      background.rect(-165, -195, 330, 390); background.fill(); propRoot.addChild(popup);
      const refresh = () => {
        popup.removeAllChildren(); const zh = getLang() === 'zh';
        this.makeLabel(popup, zh ? '高度与边坡' : 'Height and slopes', 0, 164, 310, 28, 17, TEXT_TITLE);
        const input = this.makeInputField(popup, 0, 122, 100, 30, '0', false, String(tileHeight(tile)));
        const commit = () => {
          const height = Number(input.string.trim());
          if (!Number.isFinite(height)) { statusLabel.string = zh ? '高度必须为有限数值，可为负数。' : 'Height must be finite; negative values are valid.'; return false; }
          if (height === (tile.t === 'H' ? 1 : 0)) delete tile.height; else tile.height = height;
          redrawAllCells(); return true;
        };
        input.node.on('editing-did-ended', () => { if (input.node.parent === popup) commit(); });
        const button = (text: string, x: number, y: number, w: number, active: boolean, action: () => void) => {
          const btn = this.makeRectButton(popup, x, y, w, 28, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, action);
          this.makeLabel(btn.node, text, 0, 0, w - 6, 26, 12, TEXT_PRIMARY);
        };
        [-1, 1].forEach(step => button(step < 0 ? '−1' : '+1', step * 106, 122, 62, false, () => {
          if (!commit()) return; const next = tileHeight(tile) + step;
          if (next === (tile.t === 'H' ? 1 : 0)) delete tile.height; else tile.height = next;
          redrawAllCells(); refresh();
        }));
        SLOPE_DIRECTIONS.forEach((dir, i) => {
          const adjacentOffset = editorNeighborOffset(selectedRow, selectedCol, i);
          const adjacent = draftTiles[adjacentOffset.row]?.[adjacentOffset.col];
          const delta = adjacent ? tileHeight(adjacent) - tileHeight(tile) : null;
          const blocked = editorCliffState(draftTiles, selectedRow, selectedCol, i, draftRowParityOffset);
          const y = 75 - i * 32;
          this.makeLabel(popup, `${dir}  ${delta === null ? '—' : delta > 0 ? '+' + delta : delta}`, -92, y, 112, 26, 13, TEXT_TITLE);
          button(zh ? (blocked ? '陡坡 · 不可通行' : '缓坡 · 可通行') : (blocked ? 'Cliff · blocked' : 'Slope · passable'), 61, y, 174, blocked, () => {
            if (!commit()) return;
            setEditorCliff(draftTiles, selectedRow, selectedCol, i, !blocked, draftRowParityOffset);
            redrawAllCells(); refresh();
          });
        });
        this.makeLabel(popup, zh ? '岩石高地默认高度 1，外沿固定陡坡。\n其它格默认高度 0；同高无边坡。' : 'Rocky highlands default to height 1, with fixed cliffs.\nOther tiles default to 0. Equal heights have no slope.', 0, -126, 306, 42, 12, TEXT_SUBTITLE);
        button(zh ? '完成' : 'Done', 0, -169, 124, false, () => { if (commit()) { popup.destroy(); refreshSelection(); } });
      };
      refresh();
    };
    const elevationHeading = (tile: TileDef | null, y: number) => {
      const text = `${getLang() === 'zh' ? '格子' : 'Hex'} ${selectedCol},${selectedRow}`;
      if (!tile) { this.makeLabel(propRoot, text, 0, y, 300, 26, 18, TEXT_TITLE); return; }
      const allowsRailway = editorAllowsRailway(tile);
      const btn = this.makeRectButton(propRoot, allowsRailway ? -48 : 0, y, allowsRailway ? 204 : 300, 28, BTN_LEVEL_UNLOCKED, () => openElevationProps(tile));
      this.makeLabel(btn.node, `${text} · ${getLang() === 'zh' ? '高度' : 'Height'} ${tileHeight(tile)} / ${getLang() === 'zh' ? '边坡' : 'Slopes'}`, 0, 0, allowsRailway ? 194 : 290, 26, 14, TEXT_PRIMARY);
      if (allowsRailway) {
        const railway = this.makeRectButton(propRoot, 106, y, 88, 28, tile.rl ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => openRailwayProps(tile));
        this.makeLabel(railway.node, getLang() === 'zh' ? '铁路' : 'Railway', 0, 0, 82, 26, 14, TEXT_PRIMARY);
      }
    };
    const openBeachProps = (tile: TileDef) => {
      const popup = new Node('BeachObstacleProps');
      popup.layer = this.node.layer;
      popup.addComponent(UITransform).setContentSize(330, 370);
      const background = popup.addComponent(Graphics);
      background.fillColor = new Color(30, 37, 32, 255);
      background.rect(-165, -185, 330, 370); background.fill();
      propRoot.addChild(popup);
      const refresh = () => {
        popup.removeAllChildren();
        this.makeLabel(popup, getLang() === 'zh' ? '海滩与边界障碍' : 'Beach and edge obstacles', 0, 158, 310, 30, 17, TEXT_TITLE);
        const button = (label: string, x: number, y: number, w: number, active: boolean, click: () => void) => {
          const btn = this.makeRectButton(popup, x, y, w, 25, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => { click(); redrawAllCells(); refresh(); });
          this.makeLabel(btn.node, label, 0, 0, w - 6, 24, 12, TEXT_PRIMARY);
        };
        if (tile.t === 'eb') {
          button(getLang() === 'zh' ? '钢制拒马' : 'Steel hedgehogs', -76, 120, 136, tile.sh === 1, () => { if (tile.sh) delete tile.sh; else tile.sh = 1; });
          button(getLang() === 'zh' ? '弹坑' : 'Crater', 76, 120, 136, tile.cr === 1, () => { if (tile.cr) delete tile.cr; else tile.cr = 1; });
        }
        const states = getLang() === 'zh' ? ['无', '完好', '损坏'] : ['None', 'Intact', 'Damaged'];
        ['E', 'SE', 'SW', 'W', 'NW', 'NE'].forEach((dir, i) => {
          const y = 80 - i * 30, state = normandyEditorEdgeState(draftTiles, selectedRow, selectedCol, i, 'wire', draftRowParityOffset);
          this.makeLabel(popup, dir, -130, y, 30, 24, 13, TEXT_TITLE);
          button(`${getLang() === 'zh' ? '铁丝网' : 'Wire'}: ${states[state]}`, -34, y, 140, state !== 0, () => {
            setNormandyEditorEdge(draftTiles, selectedRow, selectedCol, i, 'wire', (state + 1) % 3, draftRowParityOffset);
          });
          if (draftTerrainCategory === 'europe') {
            const wall = normandyEditorEdgeState(draftTiles, selectedRow, selectedCol, i, 'sw', draftRowParityOffset);
            button(getLang() === 'zh' ? '海堤' : 'Seawall', 105, y, 78, wall === 1, () => { setNormandyEditorEdge(draftTiles, selectedRow, selectedCol, i, 'sw', wall === 1 ? 0 : 1, draftRowParityOffset); });
          }
        });
        this.makeLabel(popup, getLang() === 'zh' ? '点击铁丝网：无 → 完好 → 损坏' : 'Wire cycles: none → intact → damaged', 0, -116, 300, 24, 12, TEXT_SUBTITLE);
        const close = this.makeRectButton(popup, 0, -154, 130, 28, BTN_LEVEL_UNLOCKED, () => { popup.destroy(); refreshSelection(); });
        this.makeLabel(close.node, getLang() === 'zh' ? '完成' : 'Done', 0, 0, 120, 26, 14, TEXT_PRIMARY);
      };
      refresh();
    };
    let editorElevation: ElevationRenderer | null = null;
    const redrawEditorSlopes = () => {
      if (!editorGroundLayer) return;
      if (!editorElevation) editorElevation = new ElevationRenderer(editorGroundLayer);
      const radius = 27, stepX = radius * Math.sqrt(3) + 5, stepY = radius * 1.5 + 5;
      editorElevation.draw(editorElevationTiles(draftTiles, draftRowParityOffset), spriteFrames, radius, (q, r) => {
        const col = q + ((r + draftRowParityOffset - ((r + draftRowParityOffset) & 1)) >> 1);
        return { x: -(cols - 1) * stepX / 2 + col * stepX + ((r + draftRowParityOffset) % 2 ? stepX / 2 : 0), y: (rows - 1) * stepY / 2 - r * stepY };
      });
    };
    const redrawAllCells = () => {
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          cells[row * cols + col]?.redraw(draftTiles[row]?.[col] ?? null);
        }
      }
      drawEffectiveBattlefieldBoundary();
      redrawEditorSlopes();
    };
    const propRoot = new Node('EditorTileProps');
    propRoot.layer = this.node.layer;
    propRoot.addComponent(UITransform).setContentSize(350, 500);
    const propGraphics = propRoot.addComponent(Graphics);
    drawFieldPanel(propGraphics, 350, 500, new Color(28, 35, 28, 238), MODAL_PANEL_BORDER, MENU_DIVIDER);
    propRoot.setPosition(panelW / 2 - 190, 12, 0);
    panel.addChild(propRoot);
    let refreshPropertyPanel = () => {};
    const refreshSelection = () => {
      normalizeSelectedTile();
      redrawAllCells();
      refreshPropertyPanel();
    };
    const cycleNumber = (value: number | undefined, max: number) => {
      if (value === undefined || value === null) return 1;
      return value >= max ? undefined : value + 1;
    };
    const cycleFacing = (value: number | undefined) => {
      if (value === undefined || value === null) return 0;
      return value >= 5 ? undefined : value + 1;
    };
    refreshPropertyPanel = () => {
      {
        captureMissionFields();
        seedInput = packageInput = null;
        propRoot.removeAllChildren();
        toolButtons.length = 0;
        titleInput = null;
        descInput = null;
        const addBtn = (text: string, x: number, y: number, w: number, h: number, active: boolean, onClick: () => void, fontSize = 14) => {
          const btn = this.makeRectButton(propRoot, x, y, w, h, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
            captureMissionFields();
            selectedTool = null;
            refreshToolButtons();
            onClick();
            refreshSelection();
          });
          const lab = this.makeLabel(btn.node, text, 0, 0, w - 8, h, fontSize, TEXT_PRIMARY);
          lab.overflow = Label.Overflow.SHRINK;
          return btn;
        };
        const addPlainBtn = (text: string, x: number, y: number, w: number, h: number, active: boolean, onClick: () => void, fontSize = 14) => {
          const btn = this.makeRectButton(propRoot, x, y, w, h, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
            captureMissionFields();
            onClick();
            redrawAllCells();
            refreshPropertyPanel();
          });
          const lab = this.makeLabel(btn.node, text, 0, 0, w - 8, h, fontSize, TEXT_PRIMARY);
          lab.overflow = Label.Overflow.SHRINK;
          return btn;
        };
        const tabs: Array<{ key: typeof editorTab; text: string; x: number }> = [
          { key: 'terrain', text: '地形', x: -126 },
          { key: 'tile', text: '格子', x: -42 },
          { key: 'mission', text: '关卡', x: 42 },
          { key: 'units', text: '单位', x: 126 },
        ];
        for (const tab of tabs) {
          addPlainBtn(tab.text, tab.x, 228, 74, 30, editorTab === tab.key, () => {
            areaGuideOpen = false;
            areaPicker = false;
            challengeOpen = false;
            editorTab = tab.key;
            if (editorTab !== 'terrain') {
              selectedTool = null;
              refreshToolButtons();
            }
            if (editorTab !== 'units') {
              unitKindPickerTarget = null;
              unitRandomPickerTarget = null;
            }
          }, 14);
        }

        if (editorTab === 'terrain') {
          this.makeLabel(propRoot, selectedTool ? `当前刷子：${terrainToolLabel(selectedTool)}` : '选择地形刷子', 0, 184, 300, 28, 17, TEXT_TITLE);
          this.makeLabel(propRoot, '先选择战场分类，再选择地形刷子。', 0, 154, 310, 28, 13, TEXT_SUBTITLE);
          for (let i = 0; i < ACTIVE_TERRAIN_CATEGORIES.length; i++) {
            const category = ACTIVE_TERRAIN_CATEGORIES[i]!;
            const categoryX = (i - (ACTIVE_TERRAIN_CATEGORIES.length - 1) / 2) * 104;
            addPlainBtn(category.label[getLang()], categoryX, 122, 96, 30, category.id === draftTerrainCategory, () => {
              draftTerrainCategory = category.id;
              if (category.id !== 'europe') { draftSeason = 'summer'; draftSnowCover = 'none'; }
              selectedTool = null;
            }, 14);
          }
          const visibleTerrainTools = terrainTools.filter(tool =>
            tool.code === null || terrainCategoryForCode(tool.code) === draftTerrainCategory,
          );
          for (let i = 0; i < visibleTerrainTools.length; i++) {
            const tool = visibleTerrainTools[i]!;
            const toolCol = i % 3;
            const toolRow = Math.floor(i / 3);
            const btn = this.makeRectButton(
              propRoot,
              -104 + toolCol * 104,
              78 - toolRow * 42,
              94,
              32,
              tool === selectedTool ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
              () => {
                selectedTool = selectedTool === tool ? null : tool;
                refreshPropertyPanel();
              },
            );
            const label = this.makeLabel(btn.node, terrainToolLabel(tool), 0, 0, 86, 30, 14, TEXT_PRIMARY);
            label.overflow = Label.Overflow.SHRINK;
            toolButtons.push({ button: btn, tool });
          }
          const paletteBottomY = 78 - (Math.ceil(visibleTerrainTools.length / 3) - 1) * 42;
          const edgeBrush = selectedTool?.normandy === 'wire_intact' || selectedTool?.normandy === 'wire_damaged' || selectedTool?.normandy === 'seawall';
          const guideKey = edgeBrush ? 'levelEditor.normandy.edgeHint'
            : selectedTool?.normandy === 'steel' || selectedTool?.normandy === 'crater' ? 'levelEditor.normandy.sandHint'
            : selectedTool?.normandy === 'erase' ? 'levelEditor.normandy.eraseHint' : 'levelEditor.normandy.mapHint';
          const guide = this.makeLabel(propRoot, t(guideKey), 0, paletteBottomY - 36, 310, 28, 12, TEXT_SUBTITLE);
          guide.overflow = Label.Overflow.SHRINK;
          if (edgeBrush) {
            const directions = getLang() === 'zh' ? ['东', '东南', '西南', '西', '西北', '东北'] : ['E', 'SE', 'SW', 'W', 'NW', 'NE'];
            directions.forEach((label, dir) => {
              addPlainBtn(label, -130 + dir * 52, paletteBottomY - 76, 46, 28, normandyEdgeDirection === dir, () => { normandyEdgeDirection = dir; }, 13);
            });
          }
          return;
        }

        if (editorTab === 'mission') {
          if (challengeOpen) {
            const line = (str: string, y: number) => this.makeLabel(propRoot, str, 0, y, 308, 24, 14, TEXT_SUBTITLE);
            line('固定种子 · 留空使用普通开局', 183);
            seedInput = this.makeInputField(propRoot, 0, 145, 276, 34, '1 – 4294967295', false, seedText);
            seedInput.maxLength = 24;
            seedInput.node.name = 'ChallengeSeed';
            addPlainBtn(draftSherman.turretDamaged ? '炮塔受损' : '炮塔完好', -75, 94, 136, 34, !!draftSherman.turretDamaged, () => {
              if (draftSherman.turretDamaged) delete draftSherman.turretDamaged;
              else draftSherman.turretDamaged = true;
            });
            addPlainBtn('着火等级 ' + (draftSherman.fireLevel ?? 0), 75, 94, 136, 34, !!draftSherman.fireLevel, () => {
              const n = ((draftSherman.fireLevel ?? 0) + 1) % 4;
              if (n) draftSherman.fireLevel = n;
              else delete draftSherman.fireLevel;
            });
            line('损伤作用于玩家坦克，0 表示未起火', 56);
            addPlainBtn('校验当前关卡', -75, 12, 136, 34, false, () => checkDraft(false));
            addPlainBtn('另存并试玩', 75, 12, 136, 34, true, () => checkDraft(true));
            line('关卡包 JSON · 导入将替换未保存草稿', -45);
            packageInput = this.makeInputField(propRoot, 0, -85, 278, 34, '在这里粘贴导出的 JSON', false, '');
            packageInput.maxLength = -1;
            packageInput.node.name = 'ChallengePackage';
            packageInput.string = packageText;
            addPlainBtn('导入为新草稿', 0, -135, 278, 34, false, () => {
              if (existingMissionSaving) return;
              try {
                const pkg = readChallengePackage(packageText, eventEffects);
                editingExistingMission = editingPackageId = null;
                applyMissionToDraft(pkg.mission, pkg.turnEndEvents, '导入关卡', name => '已导入新草稿 · ' + name);
              } catch (error) { statusLabel.string = String(error); }
            });
            addPlainBtn('返回关卡设置', 0, -210, 212, 34, false, () => { challengeOpen = false; });
            return;
          }
          const plan = draftObjective.area;
          if (areaGuideOpen) {
            const line = (text: string, y: number, heading = false) => {
              const label = this.makeLabel(propRoot, text, 0, y, 310, 26, heading ? 16 : 14, heading ? TEXT_TITLE : TEXT_PRIMARY);
              label.overflow = Label.Overflow.SHRINK;
            };
            line('主次目标与中途邀请', 188, true);
            line('当前目标 · ' + objectiveTypeLabels[draftObjective.type], 154);
            line('1　点「选类型」设置主目标', 109, true);
            line('点地图后设置区域，或绑定指定单位。', 80);
            line('点「＋主」可设全部、任选或依次完成。', 55);
            line('2　添加可选目标', 14, true);
            line('点「＋可选」添加目标，最多两项。', -14);
            line('默认不限回合，点击期限栏可设置或取消。', -39);
            line('3　设置中途邀请', -80, true);
            line('在可选目标页点「开局生效」右侧的 ＋。', -109);
            line('最早第 2 回合邀请，每关最多一项。', -134);
            const copy = !plan && !!(editingPackageId || editingExistingMission);
            line(plan ? '原有配置会保留。' : copy ? '副本沿用当前地图，保存时另建关卡。' : '将替换当前草稿的目标，保留地图和单位。', -169);
            addPlainBtn('返回', -100, -213, 96, 32, false, () => { areaGuideOpen = false; });
            addPlainBtn(plan ? '编辑主次目标' : copy ? '创建组合任务副本' : '设置为组合任务', 55, -213, 186, 32, true, () => {
              if (!plan) {
                if (existingMissionSaving) { statusLabel.string = '请等待当前关卡保存完成'; return; }
                if (draftBaseMission.multiRegion) { statusLabel.string = '组合任务仅支持单区地图'; return; }
                const tile = draftTiles[selectedRow]?.[selectedCol];
                if (!tile || tile.disp) { statusLabel.string = '请先在左侧点选有效的地图格'; return; }
                if (copy) {
                  // Detach both save paths. Saving this draft must never replace the source mission.
                  editingPackageId = null;
                  editingExistingMission = null;
                  delete draftBaseMission.id;
                  delete draftBaseMission.eventTableId;
                  draftName = draftName.slice(0, 33) + ' · 组合副本';
                  draftDescription = '';
                  refreshCurrentLabel();
                }
                draftObjective = { type: 'area', area: { main: newAreaGoal(selectedOffset()), optional: [], settlement: 'choice' } };
                statusLabel.string = copy ? '已创建未保存的副本，原关卡未改动' : '已切换为组合任务，请设置主目标';
              }
              areaGuideOpen = false;
              areaSlot = Math.max(0, areaSlot);
            });
            return;
          }
          addPlainBtn('挑战设置', 104, 190, 102, 28, !!seedText || !!draftSherman.turretDamaged || !!draftSherman.fireLevel,
            () => { challengeOpen = true; });
          addPlainBtn('主次目标与中途邀请 · 配置说明', -55, 190, 202, 28, false, () => {
            areaPicker = false;
            areaGuideOpen = true;
          });
          if (draftObjective.type === 'area' && plan && areaSlot >= 0) {
            const goals = areaGoals(plan);
            areaSlot = Math.min(areaSlot, goals.length - 1);
            const goal = goals[areaSlot];
            const n = mainCount(plan);
            const bonus = plan.optional[areaSlot - n];
            const add = addPlainBtn;
            const preview = (g: typeof goal) => areaGoalText(g, false, { streak: 0, offer: 'accepted' }, 'editor');
            const trains = (draftBaseMission.trains ?? []).filter(t => t.sideId === 'enemy');
            const selectedUnit = (units: UnitPlacement[]) => units.findIndex(u => u.at?.col === selectedCol && u.at.row === selectedRow);
            if (areaPicker) {
              this.makeLabel(propRoot, '选择条件类型', 0, 151, 298, 26, 17, TEXT_TITLE);
              const kinds = (Object.keys(areaKindNames) as (typeof goal.kind)[]).filter(k => bonus || k !== 'finish_by');
              kinds.forEach((kind, i) => {
                const title = kind === 'destroy_unit' ? '消灭指定单位' : areaKindNames[kind][0];
                add(title, i % 2 ? 78 : -78, 111 - Math.floor(i / 2) * 42, 146, 34, kind === goal.kind, () => {
                  if (goal.kind !== kind) {
                    const next = { ...newAreaGoal(selectedOffset()), kind, deadline: goal.deadline };
                    next.rounds = Math.min(2, next.deadline ?? 99);
                    const side = areaUnitSide(next);
                    if (side) {
                      const units = side === 'ally' ? draftAllies : draftEnemies;
                      next.unitIndex = units.length ? Math.max(0, selectedUnit(units)) : -1;
                    }
                    if (kind === 'destroy_kind') next.unitKind = draftEnemies[Math.max(0, selectedUnit(draftEnemies))]?.kind ?? 'infantry';
                    if (kind === 'loss_limit') next.count = 0;
                    if (kind === 'evac') next.exitDir = 0;
                    if (kind === 'destroy_train' || kind === 'destroy_train_carriage') {
                      next.trainId = trains[0]?.id;
                      if (kind === 'destroy_train_carriage') next.carriageId = trains[0]?.carriages[0]?.id;
                    }
                    if (bonus) plan.optional[areaSlot - n] = { ...next, stars: bonus.stars, offerTurn: bonus.offerTurn };
                    else if (areaSlot === 0) plan.main = next;
                    else plan.second = next;
                  }
                  areaPicker = false;
                });
              });
              this.makeLabel(propRoot, '列车目标需要地图已配置敌方列车', 0, -177, 300, 24, 13, TEXT_SUBTITLE);
              add('取消', 0, -219, 190, 32, false, () => { areaPicker = false; });
              return;
            }
            add(plan.second ? '主 1' : '主目标', -115, 154, 72, 28, areaSlot === 0, () => { areaSlot = 0; });
            add(plan.second ? '主 2' : '＋主', -38, 154, 72, 28, !!plan.second && areaSlot === 1, () => {
              if (!plan.second) { plan.second = newAreaGoal(selectedOffset()); plan.mode = 'all'; }
              areaSlot = 1;
            });
            for (let i = 0; i < 2 && i <= plan.optional.length; i++) {
              add(plan.optional[i] ? '可选 ' + (i + 1) : '＋可选', 39 + i * 77, 154, 72, 28, areaSlot === n + i, () => {
                if (!plan.optional[i]) plan.optional.push({ ...newAreaGoal(selectedOffset()), stars: 1 });
                areaSlot = n + i;
              });
            }
            add('选类型 · ' + areaKindNames[goal.kind][0] + ' ▾', 0, 116, 298, 30, true, () => { areaPicker = true; });
            const stepper = (y: number, text: string, adjust: (delta: number) => void) => {
              add('−', -125, y, 48, 27, false, () => adjust(-1), 18);
              this.makeLabel(propRoot, text, 0, y, 196, 27, 14, TEXT_TITLE);
              add('＋', 125, y, 48, 27, false, () => adjust(1), 17);
            };
            const hint = (text: string, y: number) => {
              const label = this.makeLabel(propRoot, text, 0, y, 298, 24, 13, TEXT_SUBTITLE);
              label.overflow = Label.Overflow.SHRINK;
            };
            const duration = (y: number) => stepper(y, (goal.kind === 'hold' ? '连续控制 ' : '持续 ') + goal.rounds + ' 回合', d => {
              goal.rounds = Math.min(goal.deadline ?? 99, Math.max(1, goal.rounds + d));
            });
            if (areaUsesCell(goal)) {
              add((goal.kind === 'evac' ? '设为出口格 (' : '设在选中格 (') + selectedCol + ',' + selectedRow + ')', -63, 80, 172, 28, false, () => { goal.at = selectedOffset(); });
              if (goal.kind === 'evac') add('出口 ' + ['东','东南','西南','西','西北','东北'][goal.exitDir ?? 0], 91, 80, 116, 28, true,
                () => { goal.exitDir = ((goal.exitDir ?? 0) + 1) % 6 as Direction; });
              else add('半径 ' + goal.radius, 91, 80, 116, 28, !!goal.radius, () => { goal.radius = (goal.radius + 1) % 4; });
            } else if (goal.kind === 'destroy_kind') {
              const kinds = Array.from(new Set([...draftEnemies.map(u => u.kind), ...objectiveTargetKinds]));
              add('目标类型 · ' + unitKindLabels[goal.unitKind!] + ' ⇄', 0, 80, 298, 28, true, () => {
                goal.unitKind = cycleIn(kinds, goal.unitKind, 'infantry');
              });
            } else if (goal.kind === 'destroy_train' || goal.kind === 'destroy_train_carriage') {
              add('列车 · ' + (goal.trainId ?? '未配置敌方列车') + ' ⇄', 0, 80, 298, 28, true, () => {
                const train = cycleIn(trains, trains.find(t => t.id === goal.trainId), trains[0]);
                goal.trainId = train?.id;
                if (goal.kind === 'destroy_train_carriage') goal.carriageId = train?.carriages[0]?.id;
              });
            } else if (areaUsesDuration(goal) && goal.kind !== 'survive') duration(80);
            else hint(areaConditionHint(goal, false), 80);
            if (goal.deadline == null) {
              add('不限回合 · 点击设置期限', 0, 44, 298, 28, false, () => {
                goal.deadline = Math.max(lastDeadlines.get(goal) ?? 6, goal.kind === 'hold' ? goal.rounds : 1);
              });
            } else {
              add('−', -125, 44, 48, 27, false, () => {
                goal.deadline = Math.max(1, goal.deadline! - 1);
                if (goal.kind === 'hold') goal.rounds = Math.min(goal.rounds, goal.deadline);
              }, 18);
              add('第 ' + goal.deadline + ' 回合末 · 取消限制', 0, 44, 190, 28, true, () => {
                lastDeadlines.set(goal, goal.deadline!);
                delete goal.deadline;
              });
              add('＋', 125, 44, 48, 27, false, () => { goal.deadline = Math.min(99, goal.deadline! + 1); }, 18);
            }
            const side = areaUnitSide(goal);
            if (side) {
              const units = side === 'ally' ? draftAllies : draftEnemies;
              const current = units[goal.unitIndex!];
              const name = current ? '#' + (goal.unitIndex! + 1) + ' ' + unitKindLabels[current.kind] : '未指定';
              add(name + ' ⇄', -66, 10, 166, 28, !!current, () => {
                if (units.length) goal.unitIndex = ((goal.unitIndex ?? -1) + 1) % units.length;
                else statusLabel.string = '请先在「单位」页添加对应阵营的单位';
              });
              add('绑定选中格', 88, 10, 122, 28, false, () => {
                const index = selectedUnit(units);
                if (index >= 0) goal.unitIndex = index;
                else statusLabel.string = '选中格没有对应阵营的固定单位，可点左侧按钮切换编号';
              });
            } else if (goal.kind === 'hold' || (goal.kind === 'survive' && areaUsesDuration(goal))) duration(10);
            else if (goal.kind === 'destroy_kind' || goal.kind === 'loss_limit') {
              stepper(10, goal.kind === 'loss_limit' ? '最多损失 ' + goal.count : goal.count ? '累计 ' + goal.count : '同类全部', d => {
                goal.count = Math.min(99, Math.max(0, (goal.count ?? 0) + d));
                if (!goal.count && goal.kind === 'destroy_kind') delete goal.count;
              });
            } else if (goal.kind === 'destroy_train_carriage') {
              const ids = trains.find(t => t.id === goal.trainId)?.carriages.map(c => c.id) ?? [];
              add('车厢 · ' + (goal.carriageId ?? '未配置') + ' ⇄', 0, 10, 298, 28, true,
                () => { goal.carriageId = cycleIn(ids, goal.carriageId, ids[0]); });
            } else if (areaUsesCell(goal) || goal.kind === 'destroy_train') hint(areaConditionHint(goal, false), 10);
            if (['reach', 'capture', 'hold'].includes(goal.kind)) {
              add(goal.allowAllies ? '友军可贡献' : '仅主角', -78, -26, 144, 28, goal.allowAllies, () => { goal.allowAllies = !goal.allowAllies; });
            }
            if (bonus) add('奖励 ' + bonus.stars + ' ★', 78, -26, 144, 28, true, () => { bonus.stars = bonus.stars % 3 + 1; });
            else if (plan.second) add(areaModeText(plan, false) + ' ⇄', 78, -26, 144, 28, true, () => {
              plan.mode = cycleIn<'all'|'any'|'then'>(['all','any','then'], plan.mode ?? 'all', 'all');
            });
            add(plan.settlement === 'choice' ? '主目标达成后可继续或撤离' : '主目标达成立即结算', 0, -64, 300, 28,
              plan.settlement === 'choice', () => { plan.settlement = plan.settlement === 'choice' ? 'immediate' : 'choice'; });
            add(plan.protectAlly == null ? '阵亡即败 · 关' : '阵亡即败 · 友军 #' + (plan.protectAlly + 1), -78, -101, 144, 28,
              plan.protectAlly != null, () => {
                const next = (plan.protectAlly ?? -1) + 1;
                if (next < draftAllies.length) plan.protectAlly = next;
                else delete plan.protectAlly;
              }, 12);
            if (bonus) add('删除此可选目标', 78, -101, 144, 28, false, () => { plan.optional.splice(areaSlot - n, 1); areaSlot = 0; }, 12);
            else if (areaSlot === 1) add('移除主条件 2', 78, -101, 144, 28, false, () => {
              delete plan.second; delete plan.mode; areaSlot = 0;
            }, 12);
            if (!bonus) hint(plan.second ? '主条件 · ' + areaModeText(plan, false) : '点击「＋主」添加第二个主条件', -134);
            if (bonus) {
              const latest = lastOfferTurn(plan, bonus);
              const other = plan.optional.some(g => g !== bonus && g.offerTurn != null);
              const timing = bonus.offerTurn == null ? '开局生效' : '第 ' + bonus.offerTurn + ' 回合邀请';
              const change = (delta: number) => {
                if (bonus.offerTurn != null && delta < 0 && bonus.offerTurn <= 2) delete bonus.offerTurn;
                else if (!other && latest >= 2) {
                  const next = Math.min(latest, (bonus.offerTurn ?? 1) + delta);
                  if (next >= 2) bonus.offerTurn = next;
                } else delete bonus.offerTurn;
              };
              if (other || latest < 2) {
                const hint = bonus.offerTurn != null ? '邀请超出期限 · 点此改为开局生效'
                  : other ? '另一目标已设为邀请' : '可用回合不足 · 仅开局生效';
                add(hint, 0, -134, 300, 25, false, () => change(-1), 13);
              } else stepper(-134, timing, change);
            }
            goals.forEach((g, i) => {
              const item = plan.optional[i - n];
              const schedule = item?.offerTurn;
              const title = schedule ? (schedule > lastOfferTurn(plan, g) ? '请调整邀请回合' : '第' + schedule + '回合邀请')
                : item ? '可选 ' + (i - n + 1) : '主 ' + (i + 1);
              const lab = this.makeLabel(propRoot, title + ' · ' + preview(g)
                + (item ? ' +' + item.stars + '★' : ''), 0, -155 - 17 * i, 300, 17, 13, item ? TEXT_SUBTITLE : TEXT_TITLE);
              lab.overflow = Label.Overflow.SHRINK;
            });
            add('返回关卡设置', 0, -231, 196, 30, false, () => { areaSlot = -1; });
            return;
          }
          this.makeLabel(propRoot, t('levelEditor.mission.name'), -102, 150, 82, 22, 14, TEXT_TITLE);
          titleInput = this.makeInputField(
            propRoot, 44, 150, 196, 30, t('levelEditor.mission.namePlaceholder'), false, draftName,
          );
          titleInput.maxLength = 40;
          titleInput.node.on('text-changed', (editBox: EditBox) => {
            const name = editBox.string.trim();
            if (name) draftName = name;
            refreshCurrentLabel();
          }, this);
          titleInput.node.on('editing-did-ended', (editBox: EditBox) => {
            const name = editBox.string.trim();
            editBox.string = name || draftName;
            if (name) draftName = name;
            refreshCurrentLabel();
          }, this);
          this.makeLabel(propRoot, t('levelEditor.mission.description'), -102, 112, 82, 22, 14, TEXT_TITLE);
          descInput = this.makeInputField(
            propRoot, 44, 112, 196, 30, t('levelEditor.mission.descriptionPlaceholder'), false, draftDescription,
          );
          descInput.maxLength = 80;
          addPlainBtn(objectiveTypeLabels[draftObjective.type], 0, 76, 220, 28, true, () => {
            draftObjective = { type: cycleIn(objectiveTypes, draftObjective.type, 'destroy_all_enemies') };
            if (draftObjective.type === 'area') {
              draftObjective.area = { main: newAreaGoal(selectedOffset()), optional: [], settlement: 'choice' };
              areaSlot = 0;
            }
          }, 13);
          if (plan) addPlainBtn('编辑主次目标与评价奖励', 0, -32, 236, 32, true, () => { areaSlot = 0; });
          addPlainBtn(`天气：${weatherLabel(draftWeather)}`, -62, 42, 112, 26, draftWeather !== 'clear', () => {
            openWeatherPicker();
          }, 12);
          addPlainBtn(`季节：${seasonLabel(draftSeason)}${draftSeason === 'winter' ? draftHasSnow() ? '积雪' : '无雪' : ''}`, 62, 42, 112, 26, draftSeason !== 'summer', () => {
            openSeasonPicker();
          }, 12);
          addPlainBtn(
            getLang() === 'en'
              ? `German paint: ${draftGermanTankCamouflage === 'late_war' ? 'Late war' : 'Grey'}`
              : `德军配色：${draftGermanTankCamouflage === 'late_war' ? '后期三色迷彩' : '德军灰'}`,
            0, 10, 236, 26, draftGermanTankCamouflage === 'late_war',
            () => { draftGermanTankCamouflage = draftGermanTankCamouflage === 'late_war' ? 'grey' : 'late_war'; },
            12,
          );
          if (draftObjective.type === 'destroy_kind' || draftObjective.type === 'destroy_kind_evac') {
            addPlainBtn(`目标 ${unitKindLabels[draftObjective.kind ?? 'infantry']}`, -62, -22, 104, 26, true, () => {
              draftObjective.kind = cycleIn(objectiveTargetKinds, draftObjective.kind, 'infantry');
            }, 12);
          }
          if (draftObjective.type === 'exit_from_edge' || draftObjective.type === 'destroy_kind_evac') {
            addPlainBtn(`方向 ${draftObjective.exitDirection ?? draftObjective.evacExitDir ?? '-'}`, 62, -22, 104, 26, true, () => {
              const next = cycleFacing((draftObjective.exitDirection ?? draftObjective.evacExitDir) as number | undefined);
              if (draftObjective.type === 'exit_from_edge') draftObjective.exitDirection = next as MissionObjective['exitDirection'];
              else draftObjective.evacExitDir = next as MissionObjective['evacExitDir'];
            }, 12);
          }
          if (draftObjective.type === 'destroy_kind_evac') {
            addPlainBtn(`撤离格 ${draftObjective.evacAt ? `${draftObjective.evacAt.col},${draftObjective.evacAt.row}` : '-'}`, 0, -52, 156, 26, !!draftObjective.evacAt, () => {
              draftObjective.evacAt = selectedOffset();
            }, 12);
          }
          addPlainBtn('回合随机事件', -62, -84, 116, 24, eventEditorMode === 'random', () => { eventEditorMode = 'random'; eventPage = 0; }, 12);
          addPlainBtn('回合事件', 62, -84, 110, 24, eventEditorMode === 'round', () => { eventEditorMode = 'round'; eventPage = 0; }, 12);
          addPlainBtn('新增事件', 0, -110, 100, 24, false, () => {
            if (eventEditorMode === 'round') {
              draftRoundEvents.push({ effectType: 'airborne_support', reinforcementSide: 'friendly', turns: 'every', condition: 'clear' });
              eventPage = Math.floor((draftRoundEvents.length - 1) / 2);
            } else {
              draftTurnEndEvents.push({ missionId: '', sumMin: 2, sumMax: 3, diceCount: 2, effectType: 'none' });
              eventPage = Math.floor((draftTurnEndEvents.length - 1) / 3);
            }
          }, 12);
          if (eventEditorMode === 'round') {
            const pageCount = Math.max(1, Math.ceil(draftRoundEvents.length / 2));
            eventPage = Math.min(eventPage, pageCount - 1);
            draftRoundEvents.slice(eventPage * 2, eventPage * 2 + 2).forEach((event, i) => {
              const y = -140 - i * 52;
              addPlainBtn(event.effectType === 'airborne_support' ? '空降兵支援' : event.effectType, -48, y, 140, 24, true, () => {
                event.effectType = cycleIn(eventEffects, event.effectType, 'none');
                if (event.effectType.endsWith('_spawn') || event.effectType === 'airborne_support') event.reinforcementSide ??= 'friendly';
              }, 11);
              addPlainBtn(event.reinforcementSide === 'enemy' ? '敌方' : '友方', 50, y, 46, 24, false, () => { event.reinforcementSide = event.reinforcementSide === 'enemy' ? 'friendly' : 'enemy'; }, 11);
              addPlainBtn('删', 98, y, 34, 24, false, () => { draftRoundEvents.splice(eventPage * 2 + i, 1); }, 11);
              this.makeLabel(propRoot, '触发回合', -80, y - 24, 72, 22, 11, TEXT_SUBTITLE);
              const input = this.makeInputField(propRoot, 34, y - 24, 166, 23, '每回合 或 1,3,5', false, event.turns == null || event.turns === 'every' ? '每回合' : event.turns.join(','));
              input.node.on(EditBox.EventType.TEXT_CHANGED, () => {
                const value = input.string.trim();
                event.turns = value === '每回合' || value === 'every' ? 'every' : value.split(/[,，、\s]+/).map(Number);
              });
            });
            addPlainBtn(`上一页 ${eventPage + 1}/${pageCount}`, -60, -246, 112, 24, false, () => { eventPage = (eventPage + pageCount - 1) % pageCount; }, 11);
            addPlainBtn('下一页', 64, -246, 104, 24, false, () => { eventPage = (eventPage + 1) % pageCount; }, 11);
            return;
          }
          const randomPageCount = Math.max(1, Math.ceil(draftTurnEndEvents.length / 3));
          eventPage = Math.min(eventPage, randomPageCount - 1);
          const rowsToShow = draftTurnEndEvents.slice(eventPage * 3, eventPage * 3 + 3);
          for (let i = 0; i < rowsToShow.length; i++) {
            const ev = rowsToShow[i]!;
            const y = -138 - i * 28;
            addPlainBtn(`${ev.sumMin}-${ev.sumMax}`, -86, y, 54, 24, false, () => {
              const index = eventRanges.findIndex(([a, b]) => a === ev.sumMin && b === ev.sumMax);
              const next = eventRanges[(index + 1 + eventRanges.length) % eventRanges.length]!;
              ev.sumMin = next[0]!;
              ev.sumMax = next[1]!;
            }, 11);
            addPlainBtn(ev.effectType === 'airborne_support' ? '空降支援' : ev.effectType, -10, y, 88, 24, true, () => {
              ev.effectType = cycleIn(eventEffects, ev.effectType, 'none');
              if (ev.effectType.endsWith('_spawn') || ev.effectType === 'airborne_support') ev.reinforcementSide ??= 'enemy';
            }, 10);
            addPlainBtn(ev.reinforcementSide === 'friendly' ? '友' : '敌', 56, y, 32, 24, false, () => { ev.reinforcementSide = ev.reinforcementSide === 'friendly' ? 'enemy' : 'friendly'; }, 11);
            addPlainBtn('删', 98, y, 34, 24, false, () => {
              draftTurnEndEvents.splice(eventPage * 3 + i, 1);
            }, 12);
          }
          if (draftTurnEndEvents.length > rowsToShow.length) {
            addPlainBtn(`上一页 ${eventPage + 1}/${randomPageCount}`, -60, -238, 112, 24, false, () => { eventPage = (eventPage + randomPageCount - 1) % randomPageCount; }, 11);
            addPlainBtn('下一页', 64, -238, 104, 24, false, () => { eventPage = (eventPage + 1) % randomPageCount; }, 11);
          }
          return;
        }

        if (editorTab === 'units') {
          this.makeLabel(propRoot, `当前格 ${selectedCol},${selectedRow}`, 0, 152, 190, 24, 16, TEXT_TITLE);
          addPlainBtn(`${unitKindLabels[draftSherman.kind]} ${draftSherman.at ? `${draftSherman.at.col},${draftSherman.at.row}` : '骰子'}`, -68, 116, 112, 26, true, () => {
            draftSherman.at = selectedOffset();
          }, 12);
          addPlainBtn(`朝向 ${draftSherman.facing ?? '-'}`, 49, 116, 68, 26, draftSherman.facing !== undefined, () => {
            draftSherman.facing = cycleFacing(draftSherman.facing) as UnitPlacement['facing'];
          }, 12);
          addPlainBtn('换车', 130, 116, 58, 26, unitKindPickerTarget?.group === 'player', () => {
            unitRandomPickerTarget = null;
            unitKindPickerScrollStart = 0;
            unitKindPickerTarget = { group: 'player', index: 0 };
          }, 12);
          addPlainBtn(`敌方骰子 ${draftEnemyStartByDice ? '开' : '关'}`, -62, 82, 114, 24, draftEnemyStartByDice, () => {
            draftEnemyStartByDice = !draftEnemyStartByDice;
          }, 12);
          addPlainBtn(`玩家坦克骰子 ${draftShermanStartByDice ? '开' : '关'}`, 62, 82, 114, 24, draftShermanStartByDice, () => {
            draftShermanStartByDice = !draftShermanStartByDice;
          }, 12);
          addPlainBtn(`eid上限 ${draftEnemyDiceEidMax ?? '-'}`, 0, 50, 112, 24, draftEnemyDiceEidMax !== undefined, () => {
            draftEnemyDiceEidMax = cycleNumber(draftEnemyDiceEidMax, 6);
          }, 12);
          this.makeLabel(propRoot, '敌军', -76, 18, 72, 20, 14, TEXT_TITLE);
          addPlainBtn('新增敌军', 18, 18, 90, 24, false, () => {
            draftEnemies.push({ ...defaultEnemy(), at: selectedOffset() });
          }, 12);
          addPlainBtn('新增友军', 104, 18, 82, 24, false, () => {
            draftAllies.push({ kind: 'sherman', faction: 'usa', unitLevel: 'recruit', at: selectedOffset(), facing: 0 });
          }, 12);
          const allUnits = [
            ...draftEnemies.map((unit, index) => ({ unit, index, group: 'enemy' as const })),
            ...draftAllies.map((unit, index) => ({ unit, index, group: 'ally' as const })),
          ];
          const visibleUnitRows = 6;
          const maxUnitListScroll = Math.max(0, allUnits.length - visibleUnitRows);
          unitListScrollStart = Math.max(0, Math.min(unitListScrollStart, maxUnitListScroll));
          const units = allUnits.slice(unitListScrollStart, unitListScrollStart + visibleUnitRows);
          for (let i = 0; i < units.length; i++) {
            const item = units[i]!;
            const y = -14 - i * 30;
            addPlainBtn(unitSummary(item.unit), -72, y, 104, 24, true, () => {
              item.unit.at = selectedOffset();
              delete item.unit.startEids;
              delete item.unit.startRids;
            }, 10);
            addPlainBtn('类', -6, y, 28, 24, !!(unitKindPickerTarget && unitKindPickerTarget.group === item.group && unitKindPickerTarget.index === item.index), () => {
              unitRandomPickerTarget = null;
              unitKindPickerTarget = { group: item.group, index: item.index };
            }, 12);
      const currentLevel = normalizeUnitLevel(isAntiTankGunKind(item.unit.kind)
              ? (item.unit.atGunCrewLevel ?? item.unit.unitLevel)
              : item.unit.unitLevel);
      addPlainBtn(`${isAntiTankGunKind(item.unit.kind) ? '兵' : ''}${unitLevelLabels[currentLevel]}`, 26, y, 36, 24, currentLevel !== 'recruit', () => {
              const nextLevel = cycleIn(unitLevels, currentLevel, 'recruit');
        if (isAntiTankGunKind(item.unit.kind)) {
                item.unit.atGunCrewLevel = nextLevel;
                delete item.unit.unitLevel;
              } else {
                item.unit.unitLevel = nextLevel;
                delete item.unit.atGunCrewLevel;
              }
            }, 10);
            addPlainBtn(item.group === 'enemy' ? '随' : '-', 57, y, 26, 24, !!(unitRandomPickerTarget && unitRandomPickerTarget.group === item.group && unitRandomPickerTarget.index === item.index), () => {
              if (item.group !== 'enemy') return;
              unitKindPickerTarget = null;
              unitRandomPickerTarget = { group: item.group, index: item.index };
            }, 12);
            addPlainBtn('向', 83, y, 26, 24, false, () => {
              item.unit.facing = cycleFacing(item.unit.facing) as UnitPlacement['facing'];
            }, 12);
            addPlainBtn('删', 109, y, 26, 24, false, () => {
              unitKindPickerTarget = null;
              unitRandomPickerTarget = null;
              if (item.group === 'ally') {
                draftAllies.splice(item.index, 1);
                const area = draftObjective.area;
                if (area?.protectAlly === item.index) delete area.protectAlly;
                else if (area?.protectAlly != null && area.protectAlly > item.index) area.protectAlly--;
              }
              else draftEnemies.splice(item.index, 1);
              if (draftObjective.area) for (const g of areaGoals(draftObjective.area)) {
                if (areaUnitSide(g) !== item.group || g.unitIndex == null) continue;
                if (g.unitIndex === item.index) {
                  g.unitIndex = -1;
                  statusLabel.string = '指定单位已删除，请在组合任务中重新绑定';
                } else if (g.unitIndex > item.index) g.unitIndex--;
              }
            }, 12);
          }
          if (maxUnitListScroll > 0) {
            addPlainBtn('▲', 150, -42, 24, 24, false, () => {
              unitListScrollStart = Math.max(0, unitListScrollStart - 1);
            }, 14);
            addPlainBtn('▼', 150, -164, 24, 24, false, () => {
              unitListScrollStart = Math.min(maxUnitListScroll, unitListScrollStart + 1);
            }, 14);
            this.makeLabel(propRoot, `${unitListScrollStart + 1}-${unitListScrollStart + units.length}/${allUnits.length}`, 142, -105, 42, 20, 10, TEXT_SUBTITLE);
            this.makeLabel(propRoot, `还有 ${draftEnemies.length + draftAllies.length - units.length} 个单位未显示`, 0, -210, 220, 20, 11, TEXT_SUBTITLE);
          }
          if (unitKindPickerTarget) {
            const targetUnits = unitKindPickerTarget.group === 'player'
              ? [draftSherman]
              : unitKindPickerTarget.group === 'ally' ? draftAllies : draftEnemies;
            const targetUnit = targetUnits[unitKindPickerTarget.index];
            if (!targetUnit) {
              unitKindPickerTarget = null;
            } else {
              const picker = new Node('UnitKindPicker');
              picker.layer = this.node.layer;
              picker.addComponent(UITransform).setContentSize(256, 250);
              picker.setPosition(0, -58, 0);
              const pickerBg = picker.addComponent(Graphics);
              drawFieldPanel(pickerBg, 256, 250, new Color(28, 36, 28, 250), BTN_LEVEL_BORDER, TEXT_TITLE);
              propRoot.addChild(picker);
              this.makeLabel(picker, '选择单位类型', 0, 104, 180, 24, 15, TEXT_TITLE);
              const closeBtn = this.makeRectButton(picker, 108, 104, 34, 24, MODAL_CLOSE_BG, () => {
                unitKindPickerTarget = null;
                refreshPropertyPanel();
              });
              this.makeLabel(closeBtn.node, 'X', 0, 0, 28, 22, 14, TEXT_PRIMARY);
              const pickerKinds = unitKindPickerTarget.group === 'player'
                ? allUnitKinds.filter(isTankKind)
                : allUnitKinds;
              const visibleKindRows = 5;
              const totalKindRows = Math.ceil(pickerKinds.length / 2);
              const maxKindPickerScroll = Math.max(0, totalKindRows - visibleKindRows);
              unitKindPickerScrollStart = Math.max(0, Math.min(unitKindPickerScrollStart, maxKindPickerScroll));
              const firstKind = unitKindPickerScrollStart * 2;
              const lastKind = Math.min(pickerKinds.length, firstKind + visibleKindRows * 2);
              for (let k = firstKind; k < lastKind; k++) {
                const kind = pickerKinds[k]!;
                const col = k % 2;
                const row = Math.floor((k - firstKind) / 2);
                const x = -58 + col * 116;
                const y = 70 - row * 30;
                const btn = this.makeRectButton(
                  picker,
                  x,
                  y,
                  104,
                  24,
                  kind === targetUnit.kind ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
                  () => {
      const previousLevel = normalizeUnitLevel(isAntiTankGunKind(targetUnit.kind)
                      ? targetUnit.atGunCrewLevel
                      : targetUnit.unitLevel);
                    targetUnit.kind = kind;
                    targetUnit.faction = getUnitStats(kind).faction;
      if (isAntiTankGunKind(kind)) {
                      targetUnit.atGunCrewLevel = previousLevel;
                      delete targetUnit.unitLevel;
                    } else {
                      targetUnit.unitLevel = previousLevel;
                      delete targetUnit.atGunCrewLevel;
                    }
                    unitKindPickerTarget = null;
                    redrawAllCells();
                    refreshPropertyPanel();
                  },
                );
                const lab = this.makeLabel(btn.node, unitKindLabels[kind], 0, 0, 96, 24, 11, TEXT_PRIMARY);
                lab.overflow = Label.Overflow.SHRINK;
              }
              if (maxKindPickerScroll > 0) {
                const up = this.makeRectButton(picker, -102, -94, 38, 24, BTN_LEVEL_UNLOCKED, () => {
                  unitKindPickerScrollStart = Math.max(0, unitKindPickerScrollStart - 1);
                  refreshPropertyPanel();
                });
                this.makeLabel(up.node, '▲', 0, 0, 32, 22, 13, TEXT_PRIMARY);
                const down = this.makeRectButton(picker, 102, -94, 38, 24, BTN_LEVEL_UNLOCKED, () => {
                  unitKindPickerScrollStart = Math.min(maxKindPickerScroll, unitKindPickerScrollStart + 1);
                  refreshPropertyPanel();
                });
                this.makeLabel(down.node, '▼', 0, 0, 32, 22, 13, TEXT_PRIMARY);
                this.makeLabel(picker, `${unitKindPickerScrollStart + 1}-${Math.min(totalKindRows, unitKindPickerScrollStart + visibleKindRows)}/${totalKindRows}`, 0, -94, 100, 20, 10, TEXT_SUBTITLE);
              }
              picker.setSiblingIndex(propRoot.children.length - 1);
            }
          }
          if (unitRandomPickerTarget) {
            const targetUnits = unitRandomPickerTarget.group === 'ally' ? draftAllies : draftEnemies;
            const targetUnit = targetUnits[unitRandomPickerTarget.index];
            if (!targetUnit) {
              unitRandomPickerTarget = null;
            } else {
              const picker = new Node('UnitRandomStartPicker');
              picker.layer = this.node.layer;
              picker.addComponent(UITransform).setContentSize(256, 206);
              picker.setPosition(0, -62, 0);
              const pickerBg = picker.addComponent(Graphics);
              drawFieldPanel(pickerBg, 256, 206, new Color(28, 36, 28, 250), BTN_LEVEL_BORDER, TEXT_TITLE);
              propRoot.addChild(picker);
              this.makeLabel(picker, '随机初始位置', 0, 82, 180, 24, 15, TEXT_TITLE);
              const closeBtn = this.makeRectButton(picker, 108, 82, 34, 24, MODAL_CLOSE_BG, () => {
                unitRandomPickerTarget = null;
                refreshPropertyPanel();
              });
              this.makeLabel(closeBtn.node, 'X', 0, 0, 28, 22, 14, TEXT_PRIMARY);
              const clearBtn = this.makeRectButton(picker, -84, 82, 64, 24, BTN_LEVEL_UNLOCKED, () => {
                delete targetUnit.startEids;
                delete targetUnit.startRids;
                targetUnit.at = selectedOffset();
                targetUnit.facing = targetUnit.facing ?? 0;
                unitRandomPickerTarget = null;
                redrawAllCells();
                refreshPropertyPanel();
              });
              this.makeLabel(clearBtn.node, '清空', 0, 0, 56, 22, 12, TEXT_PRIMARY);
              this.makeLabel(picker, 'eid', -104, 42, 40, 22, 13, TEXT_TITLE);
              this.makeLabel(picker, 'rid', -104, -4, 40, 22, 13, TEXT_TITLE);
              for (let n = 1; n <= 6; n++) {
                const x = -64 + (n - 1) * 25;
                const eidActive = !!targetUnit.startEids?.includes(n);
                const eidBtn = this.makeRectButton(picker, x, 42, 23, 23, eidActive ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
                  targetUnit.startEids = toggleStartNumber(targetUnit.startEids, n);
                  if (targetUnit.startEids?.length) {
                    delete targetUnit.at;
                    delete targetUnit.facing;
                    draftEnemyStartByDice = true;
                  } else if (!targetUnit.startRids?.length) {
                    targetUnit.at = selectedOffset();
                    targetUnit.facing = targetUnit.facing ?? 0;
                  }
                  redrawAllCells();
                  refreshPropertyPanel();
                });
                this.makeLabel(eidBtn.node, String(n), 0, 0, 19, 21, 11, TEXT_PRIMARY);
                const ridActive = !!targetUnit.startRids?.includes(n);
                const ridBtn = this.makeRectButton(picker, x, -4, 23, 23, ridActive ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
                  targetUnit.startRids = toggleStartNumber(targetUnit.startRids, n);
                  if (targetUnit.startRids?.length) {
                    delete targetUnit.at;
                    delete targetUnit.facing;
                    draftEnemyStartByDice = true;
                  } else if (!targetUnit.startEids?.length) {
                    targetUnit.at = selectedOffset();
                    targetUnit.facing = targetUnit.facing ?? 0;
                  }
                  redrawAllCells();
                  refreshPropertyPanel();
                });
                this.makeLabel(ridBtn.node, String(n), 0, 0, 19, 21, 11, TEXT_PRIMARY);
              }
              const hint = this.makeLabel(picker, '勾选后该单位不使用固定格；敌方骰子会自动开启。', 0, -62, 224, 36, 11, TEXT_SUBTITLE);
              hint.overflow = Label.Overflow.RESIZE_HEIGHT;
              hint.enableWrapText = true;
              picker.setSiblingIndex(propRoot.children.length - 1);
            }
          }
          return;
        }

        const tile = draftTiles[selectedRow]?.[selectedCol] ?? null;
        elevationHeading(tile, 150);
        if (!tile) {
          this.makeLabel(propRoot, '当前为“无”。请切到“地形”子项选择刷子，再点击地图格子。', 0, 112, 300, 54, 15, TEXT_SUBTITLE);
          return;
        }
        const addDirHexButtons = (
          centerX: number,
          centerY: number,
          title: string,
          activeFn: (dir: number) => boolean,
          onClick: (dir: number) => void,
        ) => {
          this.makeLabel(propRoot, title, centerX, centerY, 54, 30, 14, TEXT_TITLE);
          const dirs = ['E', 'SE', 'SW', 'W', 'NW', 'NE'];
          const positions = [
            { x: centerX + 52, y: centerY },
            { x: centerX + 28, y: centerY - 42 },
            { x: centerX - 28, y: centerY - 42 },
            { x: centerX - 52, y: centerY },
            { x: centerX - 28, y: centerY + 42 },
            { x: centerX + 28, y: centerY + 42 },
          ];
          for (let i = 0; i < 6; i++) {
            addBtn(dirs[i]!, positions[i]!.x, positions[i]!.y, 36, 22, activeFn(i), () => onClick(i));
          }
        };
        const allowsBuilding = !['w', 'dw', 'B', 'esw'].includes(tile.t);
        const allowsHedge = tile.t !== 'dw';
        const allowsRoadDirs = tile.t === 'r' || tile.t === 'ur';
        const allowsAirstripDirs = tile.t === 'a';
        const allowsBridge = tile.t === 'w';
        const allowsBreakwater = tile.t === 'c' || tile.t === 'T';
        const allowsStarts = tile.t !== 'dw' && !isDisplayOnlyEditorTile(tile);

        addBtn(isDisplayOnlyEditorTile(tile) ? '显示格: 不可进入' : '战场格: 可进入', 0, 114, 168, 28, isDisplayOnlyEditorTile(tile), () => {
          if (isDisplayOnlyEditorTile(tile)) {
            delete tile.disp;
          } else {
            tile.disp = 1;
            delete tile.rid;
            delete tile.rf;
            delete tile.eid;
            delete tile.ef;
          }
        });
        if (allowsBuilding) {
          addBtn(tile.bd === 1 ? '建筑: 有' : '建筑: 无', -72, 82, 112, 28, tile.bd === 1, () => {
            if (tile.bd === 1) delete tile.bd;
            else tile.bd = 1;
          });
        }
        addBtn('清空附加', allowsBuilding ? 72 : 0, 82, 112, 28, false, () => {
          for (let dir = 0; dir < 6; dir++) setEditorCliff(draftTiles, selectedRow, selectedCol, dir, false, draftRowParityOffset);
          clearEditorRailway(draftTiles, selectedRow, selectedCol, draftRowParityOffset);
          delete tile.bd; delete tile.h; delete tile.bw; delete tile.sw; delete tile.wire; delete tile.sh; delete tile.cr; delete tile.rd; delete tile.br; delete tile.rid; delete tile.rf; delete tile.eid; delete tile.ef; delete tile.fort;
        });
        const sectionY = 8;
        if (allowsHedge) {
          addDirHexButtons(-78, sectionY, '树篱\nh', (i) => normalizeFlags(tile.h)[i] === '1', (i) => {
            if (!setEditorRailwaySafeHedge(draftTiles, selectedRow, selectedCol, i, normalizeFlags(tile.h)[i] !== '1', draftRowParityOffset)) {
              statusLabel.string = '铁路经过该格边，不能配置树篱。';
            }
          });
        }
        if (allowsRoadDirs || allowsAirstripDirs) {
          const title = allowsAirstripDirs ? '机场\nrd' : '道路\nrd';
          addDirHexButtons(78, sectionY, title, (i) => normalizeFlags(tile.rd)[i] === '1', (i) => {
            tile.rd = setFlag(tile.rd, i, normalizeFlags(tile.rd)[i] !== '1');
          });
        }
        if (allowsBridge) {
          const bridgeX = allowsHedge ? 78 : 0;
          addDirHexButtons(bridgeX, sectionY, '桥梁\nbr', (i) => !!tile.br?.includes(i), (i) => {
            if (tile.br?.includes(i)) delete tile.br;
            else tile.br = [i, (i + 3) % 6];
          });
        }
        if (allowsBreakwater) {
          const bwX = allowsBridge || allowsHedge ? 0 : -78;
          const bwY = allowsBridge || allowsHedge ? -66 : sectionY;
          addDirHexButtons(bwX, bwY, '防波堤\nbw', (i) => normalizeFlags(tile.bw)[i] === '1', (i) => {
            tile.bw = setFlag(tile.bw, i, normalizeFlags(tile.bw)[i] !== '1');
          });
        }
        if (allowsStarts) {
          addBtn(`eid ${tile.eid ?? '-'}`, -42, -140, 74, 26, tile.eid !== undefined, () => {
            tile.eid = cycleNumber(tile.eid, 6);
            if (!tile.eid) delete tile.ef;
          });
          addBtn(`ef ${tile.ef ?? '-'}`, 42, -140, 74, 26, tile.ef !== undefined, () => {
            if (tile.eid) tile.ef = cycleFacing(tile.ef);
          });
          addBtn(`rid ${tile.rid ?? '-'}`, -42, -172, 74, 26, tile.rid !== undefined, () => {
            tile.rid = cycleNumber(tile.rid, 6);
            if (!tile.rid) delete tile.rf;
          });
          addBtn(`rf ${tile.rf ?? '-'}`, 42, -172, 74, 26, tile.rf !== undefined, () => {
            if (tile.rid) tile.rf = cycleFacing(tile.rf);
          });
        }
        const raw = JSON.stringify(tile);
        if (!['w', 'dw', 'B', 'esw'].includes(tile.t)) {
          const fortBtn = this.makeRectButton(propRoot, -79, -210, 150, 26, BTN_LEVEL_UNLOCKED, () => openFortificationProps(tile));
          this.makeLabel(fortBtn.node, getLang() === 'zh' ? '战壕 / 反坦克炮位' : 'Trench / gun pit', 0, 0, 142, 24, 12, TEXT_PRIMARY);
          const obstacleBtn = this.makeRectButton(propRoot, 79, -210, 150, 26, BTN_LEVEL_UNLOCKED, () => openBeachProps(tile));
          this.makeLabel(obstacleBtn.node, getLang() === 'zh' ? '铁丝网 / 海堤 / 沙滩' : 'Wire / seawall / beach', 0, 0, 142, 24, 12, TEXT_PRIMARY);
        }
        const rawLabel = this.makeLabel(propRoot, raw, 0, -242, 310, 20, 10, TEXT_SUBTITLE);
        rawLabel.overflow = Label.Overflow.SHRINK;
        return;
      }
      propRoot.removeAllChildren();
      const tile = draftTiles[selectedRow]?.[selectedCol] ?? null;
      elevationHeading(tile, 180);
      if (!tile) {
        this.makeLabel(propRoot, '当前为“无”。请切到“地形”子项选择刷子，再点击地图格子。', 0, 142, 300, 54, 15, TEXT_SUBTITLE);
        return;
      }
      const addBtn = (text: string, x: number, y: number, w: number, h: number, active: boolean, onClick: () => void) => {
        const btn = this.makeRectButton(propRoot, x, y, w, h, active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, () => {
          selectedTool = null;
          refreshToolButtons();
          onClick();
          refreshSelection();
        });
        this.makeLabel(btn.node, text, 0, 0, w - 8, h, 14, TEXT_PRIMARY);
      };
      const addDirHexButtons = (
        centerX: number,
        centerY: number,
        title: string,
        activeFn: (dir: number) => boolean,
        onClick: (dir: number) => void,
      ) => {
        this.makeLabel(propRoot, title, centerX, centerY, 54, 30, 14, TEXT_TITLE);
        const dirs = ['E', 'SE', 'SW', 'W', 'NW', 'NE'];
        const positions = [
          { x: centerX + 52, y: centerY },
          { x: centerX + 28, y: centerY - 42 },
          { x: centerX - 28, y: centerY - 42 },
          { x: centerX - 52, y: centerY },
          { x: centerX - 28, y: centerY + 42 },
          { x: centerX + 28, y: centerY + 42 },
        ];
        for (let i = 0; i < 6; i++) {
          addBtn(dirs[i]!, positions[i]!.x, positions[i]!.y, 36, 22, activeFn(i), () => onClick(i));
        }
      };
      const allowsBuilding = !['w', 'dw', 'B', 'esw'].includes(tile.t);
      const allowsHedge = tile.t !== 'dw';
      const allowsRoadDirs = tile.t === 'r' || tile.t === 'ur';
      const allowsAirstripDirs = tile.t === 'a';
      const allowsBridge = tile.t === 'w';
      const allowsBreakwater = tile.t === 'c' || tile.t === 'T';
      const allowsStarts = tile.t !== 'dw' && !isDisplayOnlyEditorTile(tile);

      if (allowsBuilding) {
        addBtn(tile.bd === 1 ? '建筑: 有' : '建筑: 无', -72, 146, 112, 28, tile.bd === 1, () => {
          if (tile.bd === 1) delete tile.bd;
          else tile.bd = 1;
        });
      }
      addBtn('清空附加', allowsBuilding ? 72 : 0, 146, 112, 28, false, () => {
        for (let dir = 0; dir < 6; dir++) setEditorCliff(draftTiles, selectedRow, selectedCol, dir, false, draftRowParityOffset);
        clearEditorRailway(draftTiles, selectedRow, selectedCol, draftRowParityOffset);
        delete tile.bd; delete tile.h; delete tile.bw; delete tile.sw; delete tile.wire; delete tile.sh; delete tile.cr; delete tile.rd; delete tile.br; delete tile.rid; delete tile.rf; delete tile.eid; delete tile.ef; delete tile.fort;
      });
      const sectionY = 66;
      if (allowsHedge) {
        addDirHexButtons(-78, sectionY, '树篱\nh', (i) => normalizeFlags(tile.h)[i] === '1', (i) => {
          if (!setEditorRailwaySafeHedge(draftTiles, selectedRow, selectedCol, i, normalizeFlags(tile.h)[i] !== '1', draftRowParityOffset)) {
            statusLabel.string = '铁路经过该格边，不能配置树篱。';
          }
        });
      }
      if (allowsRoadDirs || allowsAirstripDirs) {
        const title = allowsAirstripDirs ? '机场\nrd' : '道路\nrd';
        addDirHexButtons(78, sectionY, title, (i) => normalizeFlags(tile.rd)[i] === '1', (i) => {
          tile.rd = setFlag(tile.rd, i, normalizeFlags(tile.rd)[i] !== '1');
        });
      }
      if (allowsBridge) {
        const bridgeX = allowsHedge ? 78 : 0;
        addDirHexButtons(bridgeX, sectionY, '桥梁\nbr', (i) => !!tile.br?.includes(i), (i) => {
          if (tile.br?.includes(i)) delete tile.br;
          else tile.br = [i, (i + 3) % 6];
        });
      }
      if (allowsBreakwater) {
        const bwX = allowsBridge || allowsHedge ? 0 : -78;
        const bwY = allowsBridge || allowsHedge ? -34 : sectionY;
        addDirHexButtons(bwX, bwY, '防波堤\nbw', (i) => normalizeFlags(tile.bw)[i] === '1', (i) => {
          tile.bw = setFlag(tile.bw, i, normalizeFlags(tile.bw)[i] !== '1');
        });
      }
      if (allowsStarts) {
        addBtn(`eid ${tile.eid ?? '-'}`, -42, -116, 74, 26, tile.eid !== undefined, () => {
          tile.eid = cycleNumber(tile.eid, 6);
          if (!tile.eid) delete tile.ef;
        });
        addBtn(`ef ${tile.ef ?? '-'}`, 42, -116, 74, 26, tile.ef !== undefined, () => {
          if (tile.eid) tile.ef = cycleFacing(tile.ef);
        });
        addBtn(`rid ${tile.rid ?? '-'}`, -42, -148, 74, 26, tile.rid !== undefined, () => {
          tile.rid = cycleNumber(tile.rid, 6);
          if (!tile.rid) delete tile.rf;
        });
        addBtn(`rf ${tile.rf ?? '-'}`, 42, -148, 74, 26, tile.rf !== undefined, () => {
          if (tile.rid) tile.rf = cycleFacing(tile.rf);
        });
      }
      const raw = JSON.stringify(tile);
      if (!['w', 'dw', 'B', 'esw'].includes(tile.t)) {
        const fortBtn = this.makeRectButton(propRoot, -79, -210, 150, 26, BTN_LEVEL_UNLOCKED, () => openFortificationProps(tile));
        this.makeLabel(fortBtn.node, getLang() === 'zh' ? '战壕 / 反坦克炮位' : 'Trench / gun pit', 0, 0, 142, 24, 12, TEXT_PRIMARY);
        const obstacleBtn = this.makeRectButton(propRoot, 79, -210, 150, 26, BTN_LEVEL_UNLOCKED, () => openBeachProps(tile));
        this.makeLabel(obstacleBtn.node, getLang() === 'zh' ? '铁丝网 / 海堤 / 沙滩' : 'Wire / seawall / beach', 0, 0, 142, 24, 12, TEXT_PRIMARY);
      }
      const rawLabel = this.makeLabel(propRoot, raw, 0, -242, 310, 20, 10, TEXT_SUBTITLE);
      rawLabel.overflow = Label.Overflow.SHRINK;
    };
    let unitListTouchY: number | null = null;
    const pointInPropertyPanel = (event: EventTouch | EventMouse) => {
      const point = event.getUILocation();
      return propRoot.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0));
    };
    const scrollUnitList = (delta: number) => {
      if (editorTab !== 'units' || unitKindPickerTarget || unitRandomPickerTarget || delta === 0) return false;
      const total = draftEnemies.length + draftAllies.length;
      const max = Math.max(0, total - 6);
      const next = Math.max(0, Math.min(max, unitListScrollStart + delta));
      if (next === unitListScrollStart) return false;
      unitListScrollStart = next;
      refreshPropertyPanel();
      return true;
    };
    const scrollUnitKindPicker = (delta: number) => {
      if (!unitKindPickerTarget || delta === 0) return false;
      const pickerKindCount = unitKindPickerTarget.group === 'player'
        ? allUnitKinds.filter(isTankKind).length
        : allUnitKinds.length;
      const max = Math.max(0, Math.ceil(pickerKindCount / 2) - 5);
      const next = Math.max(0, Math.min(max, unitKindPickerScrollStart + delta));
      if (next === unitKindPickerScrollStart) return false;
      unitKindPickerScrollStart = next;
      refreshPropertyPanel();
      return true;
    };
    propRoot.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
      const point = pointInPropertyPanel(event);
      const inUnitList = editorTab === 'units' && !unitKindPickerTarget && !unitRandomPickerTarget && point.y <= 2 && point.y >= -198;
      const inKindPicker = !!unitKindPickerTarget && point.y <= 60 && point.y >= -182;
      unitListTouchY = inUnitList || inKindPicker ? point.y : null;
    }, this);
    propRoot.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
      if (unitListTouchY === null) return;
      const point = pointInPropertyPanel(event);
      const delta = unitListTouchY - point.y;
      if (Math.abs(delta) < 20) return;
      unitListTouchY = point.y;
      const direction = delta > 0 ? 1 : -1;
      if ((unitKindPickerTarget ? scrollUnitKindPicker(direction) : scrollUnitList(direction))) event.propagationStopped = true;
    }, this);
    propRoot.on(Node.EventType.TOUCH_END, () => { unitListTouchY = null; }, this);
    propRoot.on(Node.EventType.TOUCH_CANCEL, () => { unitListTouchY = null; }, this);
    propRoot.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => {
      const direction = event.getScrollY() > 0 ? -1 : 1;
      if ((unitKindPickerTarget ? scrollUnitKindPicker(direction) : scrollUnitList(direction))) event.propagationStopped = true;
    }, this);
    let gridViewportW = 800;
    let gridViewportH = 480;
    const gridViewport = new Node('EditorGridViewport');
    gridViewport.layer = this.node.layer;
    gridViewport.addComponent(UITransform).setContentSize(gridViewportW, gridViewportH);
    gridViewport.setPosition(-180, 10, 0);
    gridViewport.addComponent(Mask);
    const gridFrame = new Node('EditorGridFrame');
    gridFrame.layer = this.node.layer;
    gridFrame.addComponent(UITransform).setContentSize(gridViewportW + 4, gridViewportH + 4);
    gridFrame.setPosition(-180, 10, 0);
    const gridFrameGraphics = gridFrame.addComponent(Graphics);
    gridFrameGraphics.strokeColor = MODAL_PANEL_BORDER;
    gridFrameGraphics.lineWidth = 2;
    gridFrameGraphics.rect(-gridViewportW / 2 - 2, -gridViewportH / 2 - 2, gridViewportW + 4, gridViewportH + 4);
    gridFrameGraphics.stroke();
    panel.addChild(gridFrame);
    panel.addChild(gridViewport);
    const gridContent = new Node('EditorGridContent');
    gridContent.layer = this.node.layer;
    gridContent.addComponent(UITransform).setContentSize(gridViewportW, gridViewportH);
    gridViewport.addChild(gridContent);
    let editorGroundLayer: Node | null = null;
    let gridScale = 1;
    let gridPixelW = 0;
    let gridPixelH = 0;
    let gridDragged = false;
    let gridDragDistance = 0;
    let pinchDistance = 0;
    const clampGridScale = (value: number) => Math.max(0.45, Math.min(1.8, value));
    const clampGridPosition = () => {
      const maxX = Math.max(0, (gridPixelW * gridScale - gridViewportW) / 2);
      const maxY = Math.max(0, (gridPixelH * gridScale - gridViewportH) / 2);
      gridContent.setPosition(
        Math.max(-maxX, Math.min(maxX, gridContent.position.x)),
        Math.max(-maxY, Math.min(maxY, gridContent.position.y)),
        0,
      );
    };
    const setGridScale = (value: number) => {
      gridScale = clampGridScale(value);
      gridContent.setScale(gridScale, gridScale, 1);
      clampGridPosition();
    };
    const editorNeighborOffset = (row: number, col: number, dir: number): { row: number; col: number } => {
      const odd = (row + draftRowParityOffset) % 2 === 1;
      switch (dir) {
        case 0: return { row, col: col + 1 };
        case 1: return { row: row + 1, col: odd ? col + 1 : col };
        case 2: return { row: row + 1, col: odd ? col : col - 1 };
        case 3: return { row, col: col - 1 };
        case 4: return { row: row - 1, col: odd ? col : col - 1 };
        case 5: return { row: row - 1, col: odd ? col + 1 : col };
        default: return { row, col };
      }
    };
    gridViewport.on(Node.EventType.TOUCH_START, (ev: EventTouch) => {
      gridDragged = false;
      gridDragDistance = 0;
      const touches = ev.getAllTouches();
      if (touches.length >= 2) {
        const a = touches[0]!.getUILocation();
        const b = touches[1]!.getUILocation();
        pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
      }
    }, this);
    gridViewport.on(Node.EventType.TOUCH_MOVE, (ev: EventTouch) => {
      const touches = ev.getAllTouches();
      if (touches.length >= 2) {
        const a = touches[0]!.getUILocation();
        const b = touches[1]!.getUILocation();
        const nextDistance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDistance > 0) setGridScale(gridScale * nextDistance / pinchDistance);
        pinchDistance = nextDistance;
        gridDragged = true;
      } else {
        const delta = ev.getDelta();
        gridContent.setPosition(gridContent.position.x + delta.x, gridContent.position.y + delta.y, 0);
        clampGridPosition();
        gridDragDistance += Math.hypot(delta.x, delta.y);
        gridDragged = gridDragDistance > 5;
      }
      ev.propagationStopped = true;
    }, this);
    gridViewport.on(Node.EventType.TOUCH_END, () => { pinchDistance = 0; }, this);
    gridViewport.on(Node.EventType.TOUCH_CANCEL, () => { pinchDistance = 0; }, this);
    gridViewport.on(Node.EventType.MOUSE_WHEEL, (ev: EventMouse) => {
      setGridScale(gridScale * (ev.getScrollY() > 0 ? 1.1 : 0.9));
      ev.propagationStopped = true;
    }, this);

    const makeCell = (row: number, col: number, x: number, y: number): EditorCell => {
      const radius = 27;
      const w = radius * Math.sqrt(3);
      const h = radius * 2;
      const node = new Node('EditorHexCell');
      node.layer = this.node.layer;
      node.addComponent(UITransform).setContentSize(w, h);
      node.setPosition(x, y, 0);
      const groundNode = new Node('EditorHexGround');
      groundNode.layer = this.node.layer;
      groundNode.addComponent(UITransform).setContentSize(w, h);
      groundNode.setPosition(x, y, 0);
      editorGroundLayer!.addChild(groundNode);
      const spriteNode = new Node('EditorHexTexture');
      spriteNode.layer = this.node.layer;
      spriteNode.addComponent(UITransform).setContentSize(w, h);
      const sprite = spriteNode.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      groundNode.addChild(spriteNode);
      const fortNode = new Node('EditorFortification');
      fortNode.layer = this.node.layer;
      fortNode.addComponent(UITransform).setContentSize(w, h);
      const fortSprite = fortNode.addComponent(Sprite);
      fortSprite.sizeMode = Sprite.SizeMode.CUSTOM;
      fortNode.active = false;
      node.addChild(fortNode);
      const railNode = new Node('EditorRailway');
      railNode.layer = this.node.layer;
      railNode.addComponent(UITransform).setContentSize(h, h);
      const railSprite = railNode.addComponent(Sprite);
      railSprite.sizeMode = Sprite.SizeMode.CUSTOM;
      railNode.active = false;
      node.addChild(railNode);
      const outlineNode = new Node('EditorHexOutline');
      outlineNode.layer = this.node.layer;
      outlineNode.addComponent(UITransform).setContentSize(w, h);
      const outlineGraphics = outlineNode.addComponent(Graphics);
      node.addChild(outlineNode);
      // Keep the railway above road-direction strokes, like the battle ground layers.
      railNode.setSiblingIndex(outlineNode.getSiblingIndex() + 1);
      const graphics = groundNode.addComponent(Graphics);
      const label = this.makeLabel(node, `${col},${row}`, 0, -2, w - 6, 18, 11, TEXT_PRIMARY);
      label.enableOutline = true;
      label.outlineColor = TEXT_OUTLINE;
      const ridLabel = this.makeLabel(node, '', 0, 0, 20, 20, 13, new Color(190, 25, 30, 255));
      const eidLabel = this.makeLabel(node, '', 0, 0, 20, 20, 13, new Color(22, 22, 22, 255));
      for (const markerLabel of [ridLabel, eidLabel]) {
        markerLabel.enableOutline = false;
      }
      const drawHex = (fill: Color) => {
        graphics.clear();
        outlineGraphics.clear();
        graphics.fillColor = fill;
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 180 * (60 * i - 30);
          const px = Math.cos(angle) * radius;
          const py = Math.sin(angle) * radius;
          if (i === 0) graphics.moveTo(px, py);
          else graphics.lineTo(px, py);
        }
        graphics.close();
        graphics.fill();
        outlineGraphics.strokeColor = BTN_LEVEL_BORDER;
        outlineGraphics.lineWidth = 2;
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 180 * (60 * i - 30);
          const px = Math.cos(angle) * radius;
          const py = Math.sin(angle) * radius;
          if (i === 0) outlineGraphics.moveTo(px, py);
          else outlineGraphics.lineTo(px, py);
        }
        outlineGraphics.close();
        outlineGraphics.stroke();
      };
      const pointForDirection = (dir: number, scale: number) => {
        const angles = [0, -60, -120, 180, 120, 60];
        const angle = Math.PI / 180 * angles[dir]!;
        return { x: Math.cos(angle) * radius * scale, y: Math.sin(angle) * radius * scale };
      };
      const pointForAngle = (angleDeg: number) => {
        const angle = Math.PI / 180 * angleDeg;
        return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      };
      const drawTileOverlays = (tile: EditorTile) => {

        if (!tile) return;
        const winter = draftHasSnow();
        if (isDisplayOnlyEditorTile(tile)) {
          outlineGraphics.fillColor = DISPLAY_ONLY_EDITOR_SHADE;
          for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 180 * (60 * i - 30);
            const px = Math.cos(angle) * radius;
            const py = Math.sin(angle) * radius;
            if (i === 0) outlineGraphics.moveTo(px, py);
            else outlineGraphics.lineTo(px, py);
          }
          outlineGraphics.close();
          outlineGraphics.fill();
        }
        const rd = normalizeFlags(tile.rd);
        outlineGraphics.strokeColor = winter ? new Color(220, 231, 234, 245) : new Color(238, 212, 154, 240);
        outlineGraphics.lineWidth = 4;
        for (let i = 0; i < 6; i++) {
          if (rd[i] !== '1') continue;
          const p = pointForDirection(i, 0.76);
          outlineGraphics.moveTo(0, 0);
          outlineGraphics.lineTo(p.x, p.y);
          outlineGraphics.stroke();
        }
        if (tile.br?.length === 2) {
          outlineGraphics.strokeColor = new Color(235, 245, 255, 245);
          outlineGraphics.lineWidth = 5;
          for (const dir of tile.br) {
            const p = pointForDirection(dir, 0.82);
            outlineGraphics.moveTo(0, 0);
            outlineGraphics.lineTo(p.x, p.y);
            outlineGraphics.stroke();
          }
        }
        drawBeachOverlays(outlineGraphics, 0, 0, radius, tile.cr === 1, tile.sh === 1);
        for (let i = 0; i < 6; i++) {
          const a = [0, -60, -120, 180, 120, 60][i];
          const p1 = pointForAngle(a - 30), p2 = pointForAngle(a + 30);
          if (normalizeFlags(tile.sw)[i] === '1') drawBeachEdge(outlineGraphics, p1.x, p1.y, p2.x, p2.y, radius, 'seawall');
          const state = Number(tile.wire?.[i] ?? 0);
          if (state === 1 || state === 2) drawBeachEdge(outlineGraphics, p1.x, p1.y, p2.x, p2.y, radius, 'wire', state);
        }
        const segments: SeawallSegment[] = [];
        const nearby = [{row,col}, ...Array.from({length:6}, (_,dir) => editorNeighborOffset(row,col,dir))];
        for (const at of nearby) {
          const wallTile = draftTiles[at.row]?.[at.col];
          if (!wallTile) continue;
          const x = (at.col-col)*radius*Math.sqrt(3) + (((at.row+draftRowParityOffset)%2)-((row+draftRowParityOffset)%2))*radius*Math.sqrt(3)/2;
          const y = (row-at.row)*radius*1.5;
          for (let edge=0; edge<6; edge++) {
            if (normalizeFlags(wallTile.sw)[edge] !== '1') continue;
            const a = [0,-60,-120,180,120,60][edge];
            const p1=pointForAngle(a-30), p2=pointForAngle(a+30);
            segments.push([x+p1.x,y+p1.y,x+p2.x,y+p2.y]);
          }
        }
        drawSeawallJoints(outlineGraphics, segments, radius, {x:0,y:0});
        const hedge = normalizeFlags(tile.h);
        const hedgeRGB = seasonalFoliageRGB(draftLook())[2];
        outlineGraphics.strokeColor = draftTerrainCategory === 'europe' ? new Color(...hedgeRGB, 255) : new Color(73, 123, 53, 255);
        outlineGraphics.lineWidth = 5;
        for (let i = 0; i < 6; i++) {
          if (hedge[i] !== '1') continue;
          const angles = [0, -60, -120, 180, 120, 60];
          const a = angles[i]!;
          const p1 = pointForAngle(a - 30);
          const p2 = pointForAngle(a + 30);
          outlineGraphics.moveTo(p1.x, p1.y);
          outlineGraphics.lineTo(p2.x, p2.y);
          outlineGraphics.stroke();
        }
        const breakwater = normalizeFlags(tile.bw);
        outlineGraphics.strokeColor = new Color(142, 136, 120, 255);
        outlineGraphics.lineWidth = 6;
        for (let i = 0; i < 6; i++) {
          if (breakwater[i] !== '1') continue;
          const angles = [0, -60, -120, 180, 120, 60];
          const a = angles[i]!;
          const p1 = pointForAngle(a - 30);
          const p2 = pointForAngle(a + 30);
          outlineGraphics.moveTo(p1.x * 0.94, p1.y * 0.94);
          outlineGraphics.lineTo(p2.x * 0.94, p2.y * 0.94);
          outlineGraphics.stroke();
        }
        if (tile.bd === 1) {
          // Beach obstacles are independent overlays, never building/vision blockers.
          outlineGraphics.fillColor = winter ? new Color(225, 235, 238, 250) : new Color(92, 68, 44, 245);
          outlineGraphics.rect(-8, -7, 16, 14);
          outlineGraphics.fill();
        }
        if (tile.t === 'ui' || tile.t === 'ud') {
          outlineGraphics.fillColor = tile.t === 'ui'
            ? new Color(66, 76, 84, 245)
            : new Color(183, 94, 55, 245);
          outlineGraphics.circle(0, -1, 10);
          outlineGraphics.fill();
          outlineGraphics.strokeColor = new Color(240, 224, 194, 250);
          outlineGraphics.lineWidth = 2;
          outlineGraphics.circle(0, -1, 10);
          outlineGraphics.stroke();
        }
      };
      const drawUnitMarkers = () => {
        // The editor intentionally shows broad unit roles rather than the exact unit kind:
        // tank = hull/turret, infantry = chevron, other = gun diamond.
        const unitEntries = [
          { unit: draftSherman, friendly: true },
          ...draftAllies.map(unit => ({ unit, friendly: true })),
          ...draftEnemies.map(unit => ({ unit, friendly: false })),
        ].filter(({ unit }) => unit.at?.row === row && unit.at?.col === col);
        if (unitEntries.length === 0) {
          label.node.setPosition(0, -2, 0);
          return;
        }
        label.node.setPosition(0, -16, 0);
        const scale = unitEntries.length === 1 ? 1 : unitEntries.length <= 3 ? 0.68 : 0.52;
        const offsetRadius = unitEntries.length === 1 ? 0 : unitEntries.length <= 3 ? 9 : 11;
        const directionAngles = [0, -60, -120, 180, 120, 60];
        const drawPolygon = (points: Array<{ x: number; y: number }>) => {
          points.forEach((point, index) => {
            if (index === 0) outlineGraphics.moveTo(point.x, point.y);
            else outlineGraphics.lineTo(point.x, point.y);
          });
          outlineGraphics.close();
          outlineGraphics.fill();
          outlineGraphics.stroke();
        };
        unitEntries.forEach((entry, index) => {
          const spreadAngle = -Math.PI / 2 + index * Math.PI * 2 / unitEntries.length;
          const centerX = Math.cos(spreadAngle) * offsetRadius;
          const centerY = 5 + Math.sin(spreadAngle) * offsetRadius;
          const color = entry.friendly
            ? new Color(52, 150, 235, 255)
            : new Color(224, 70, 64, 255);
          const edge = entry.friendly
            ? new Color(190, 232, 255, 255)
            : new Color(255, 205, 195, 255);
          outlineGraphics.fillColor = color;
          outlineGraphics.strokeColor = edge;
          outlineGraphics.lineWidth = Math.max(1.2, 2 * scale);

          if (isTankKind(entry.unit.kind)) {
            const facing = entry.unit.facing ?? 0;
            const angle = Math.PI / 180 * directionAngles[facing]!;
            const rotate = (x: number, y: number) => ({
              x: centerX + (x * Math.cos(angle) - y * Math.sin(angle)) * scale,
              y: centerY + (x * Math.sin(angle) + y * Math.cos(angle)) * scale,
            });
            drawPolygon([rotate(-11, -6), rotate(11, -6), rotate(12, 6), rotate(-11, 6)]);
            outlineGraphics.circle(centerX, centerY, 5 * scale);
            outlineGraphics.fill();
            const barrelStart = rotate(3, 0);
            const barrelEnd = rotate(17, 0);
            outlineGraphics.moveTo(barrelStart.x, barrelStart.y);
            outlineGraphics.lineTo(barrelEnd.x, barrelEnd.y);
            outlineGraphics.stroke();
          } else if (isFootKind(entry.unit.kind)) {
            drawPolygon([
              { x: centerX, y: centerY + 11 * scale },
              { x: centerX - 10 * scale, y: centerY - 7 * scale },
              { x: centerX + 10 * scale, y: centerY - 7 * scale },
            ]);
          } else {
            drawPolygon([
              { x: centerX, y: centerY + 11 * scale },
              { x: centerX - 11 * scale, y: centerY },
              { x: centerX, y: centerY - 11 * scale },
              { x: centerX + 11 * scale, y: centerY },
            ]);
            outlineGraphics.moveTo(centerX + 3 * scale, centerY + 2 * scale);
            outlineGraphics.lineTo(centerX + 16 * scale, centerY + 8 * scale);
            outlineGraphics.stroke();
          }
        });
      };
      const drawBoundary = () => {
        const tile = draftTiles[row]?.[col] ?? null;
        if (!isEffectiveEditorTile(tile)) return;
        const previousLineCap = outlineGraphics.lineCap;
        outlineGraphics.lineCap = Graphics.LineCap.ROUND;
        outlineGraphics.strokeColor = EDITOR_BATTLEFIELD_EDGE;
        outlineGraphics.lineWidth = 4;
        const angles = [0, -60, -120, 180, 120, 60];
        for (let dir = 0; dir < 6; dir++) {
          const n = editorNeighborOffset(row, col, dir);
          const neighborTile = draftTiles[n.row]?.[n.col] ?? null;
          if (isEffectiveEditorTile(neighborTile)) continue;
          const a = angles[dir]!;
          const p1 = pointForAngle(a - 30);
          const p2 = pointForAngle(a + 30);
          outlineGraphics.moveTo(p1.x * 0.99, p1.y * 0.99);
          outlineGraphics.lineTo(p2.x * 0.99, p2.y * 0.99);
          outlineGraphics.stroke();
        }
        outlineGraphics.lineCap = previousLineCap;
      };
      const redraw = (tile: EditorTile) => {
        const spriteKey = spriteKeyForTile(tile);
        sprite.spriteFrame = spriteKey && tile?.t !== 'H' ? (spriteFrames[spriteKey] ?? null) : null;
        spriteNode.getComponent(UITransform)?.setContentSize(w, h);
        spriteNode.active = !!sprite.spriteFrame;
        const fortArt = tile?.fort ? fortificationArtTransform(tile.fort) : null;
        fortSprite.spriteFrame = fortArt ? spriteFrames[fortArt.surface] ?? null : null;
        fortNode.active = !!fortSprite.spriteFrame;
        fortNode.angle = fortArt?.rotationDegrees ?? 0;
        const railArt = tile?.rl && editorAllowsRailway(tile) ? railwayArtTransform(tile.rl, railwayHasCrossing({
          terrain: tile.t === 'r' ? 'road' : tile.t === 'm' ? 'mud' : 'field',
          railway: tile.rl, roads: [...normalizeFlags(tile.rd)].map(c => c === '1') as Tile['roads'],
        })) : null;
        railSprite.spriteFrame = railArt ? spriteFrames[railArt.surface] ?? null : null;
        railNode.active = !!railSprite.spriteFrame;
        railNode.angle = railArt?.rotationDegrees ?? 0;
        drawHex(colorForTile(tile));
        drawTileOverlays(tile);
        const markers = supportMarkerVisuals(tile?.rid, tile?.rf, tile?.eid, tile?.ef, radius);
        for (const markerLabel of [ridLabel, eidLabel]) markerLabel.node.active = false;
        for (const marker of markers) {
          const markerLabel = marker.kind === 'rid' ? ridLabel : eidLabel;
          markerLabel.string = marker.text;
          markerLabel.node.setPosition(marker.x, marker.y, 0);
          markerLabel.node.active = true;
        }
        drawUnitMarkers();
        const area = draftObjective.area;
        if (area && tile && !tile.disp) {
          const here = offsetToAxial({ col, row }, draftRowParityOffset);
          areaGoals(area).forEach((goal, i) => {
            if (!areaUsesCell(goal)) return;
            const d = hexDistance(here, offsetToAxial(goal.at, draftRowParityOffset));
            if (d > goal.radius) return;
            outlineGraphics.strokeColor = i >= mainCount(area) ? new Color(104, 219, 226) : new Color(255, 205, 87);
            outlineGraphics.lineWidth = d ? 1 : 3;
            outlineGraphics.circle(0, 0, radius * (0.78 - i * 0.1));
            outlineGraphics.stroke();
          });
        }
        if (row === selectedRow && col === selectedCol) {
          outlineGraphics.strokeColor = TEXT_TITLE;
          outlineGraphics.lineWidth = 4;
          outlineGraphics.circle(0, 0, radius * 0.92);
          outlineGraphics.stroke();
        }
      };
      node.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        if (gridDragged) {
          ev.propagationStopped = true;
          return;
        }
        playUiClick();
        selectedRow = row;
        selectedCol = col;
        if (selectedTool) {
          if (selectedTool.normandy) {
            if (!applyNormandyEditorBrush(draftTiles, row, col, selectedTool.normandy, normandyEdgeDirection, draftRowParityOffset)) statusLabel.string = t('levelEditor.normandy.landOnly');
          } else {
            if (selectedTool.code === null) clearEditorRailway(draftTiles, row, col, draftRowParityOffset);
            draftTiles[row]![col] = selectedTool.code === null
              ? null
              : { ...(draftTiles[row]![col] ?? {}), t: selectedTool.code };
          }
        }
        refreshSelection();
        ev.propagationStopped = true;
      }, this);
      gridContent.addChild(node);
      redraw(draftTiles[row]![col] ?? null);
      return { redraw, drawBoundary };
    };

    const rebuildGrid = (resetView = false) => {
      editorElevation?.destroy(); editorElevation = null;
      gridContent.removeAllChildren();
      editorGroundLayer = new Node('EditorGroundBelowMarkers');
      editorGroundLayer.layer = this.node.layer;
      editorGroundLayer.addComponent(UITransform);
      gridContent.addChild(editorGroundLayer);
      cells.length = 0;
      const radius = 27;
      const hexW = radius * Math.sqrt(3);
      const hexStepX = hexW + 5;
      const hexStepY = radius * 1.5 + 5;
      const gridX0 = -((cols - 1) * hexStepX) / 2;
      const gridY0 = ((rows - 1) * hexStepY) / 2;
      gridPixelW = (cols - 1) * hexStepX + hexW + (rows > 1 ? hexStepX / 2 : 0);
      gridPixelH = (rows - 1) * hexStepY + radius * 2;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = gridX0 + col * hexStepX + ((row + draftRowParityOffset) % 2 ? hexStepX / 2 : 0);
          const y = gridY0 - row * hexStepY;
          cells.push(makeCell(row, col, x, y));
        }
      }
      drawEffectiveBattlefieldBoundary();
      redrawEditorSlopes();
      if (resetView) {
        gridContent.setPosition(0, 0, 0);
        setGridScale(1);
      } else {
        clampGridPosition();
      }
    };

    let importPickerRoot: Node | null = null;
    const closeImportPicker = () => {
      if (importPickerRoot && importPickerRoot.isValid) importPickerRoot.destroy();
      importPickerRoot = null;
    };
    let randomPickerRoot: Node | null = null;
    const closeRandomPicker = () => {
      if (randomPickerRoot && randomPickerRoot.isValid) randomPickerRoot.destroy();
      randomPickerRoot = null;
    };
    let weatherPickerRoot: Node | null = null;
    const closeWeatherPicker = () => {
      if (weatherPickerRoot && weatherPickerRoot.isValid) weatherPickerRoot.destroy();
      weatherPickerRoot = null;
    };
    let seasonPickerRoot: Node | null = null;
    const closeSeasonPicker = () => {
      if (seasonPickerRoot && seasonPickerRoot.isValid) seasonPickerRoot.destroy();
      seasonPickerRoot = null;
    };
    const openWeatherPicker = () => {
      closeWeatherPicker();
      closeSeasonPicker();
      const weatherColumns = 3;
      const weatherRows = 2;
      const pickerW = 420;
      const pickerH = 260;
      const buttonW = 116;
      const buttonH = 58;
      const gapX = 14;
      const gapY = 14;

      weatherPickerRoot = createAdaptiveFullscreenMask(
        panel, 'LevelEditorWeatherPicker', new Color(0, 0, 0, 132), UI_ROOT_SCALE,
      ).node;
      weatherPickerRoot.addComponent(BlockInputEvents);
      weatherPickerRoot.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        closeWeatherPicker();
        ev.propagationStopped = true;
      }, this);

      const picker = new Node('WeatherOptionPanel');
      picker.layer = this.node.layer;
      picker.addComponent(UITransform).setContentSize(pickerW, pickerH);
      picker.setPosition(0, -20, 0);
      const pickerBg = picker.addComponent(Graphics);
      drawFieldPanel(pickerBg, pickerW, pickerH, new Color(31, 38, 32, 250), MODAL_PANEL_BORDER, MENU_DIVIDER);
      picker.on(Node.EventType.TOUCH_START, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      picker.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      weatherPickerRoot.addChild(picker);

      this.makeLabel(picker, '天气', 0, 96, 160, 30, 24, TEXT_TITLE);
      const hint = this.makeLabel(picker, '选择本关固定天气。空位保留给后续天气类型。', 0, 66, 330, 22, 14, TEXT_SUBTITLE);
      hint.overflow = Label.Overflow.SHRINK;
      const closeBtn = this.makeRectButton(picker, 180, 98, 34, 28, MODAL_CLOSE_BG, () => closeWeatherPicker());
      this.makeLabel(closeBtn.node, 'X', 0, 0, 28, 24, 14, TEXT_PRIMARY);

      const gridW = weatherColumns * buttonW + (weatherColumns - 1) * gapX;
      const gridH = weatherRows * buttonH + (weatherRows - 1) * gapY;
      const startX = -gridW / 2 + buttonW / 2;
      const startY = gridH / 2 - buttonH / 2 + 2;
      const reservedSlots = weatherColumns * weatherRows;
      for (let i = 0; i < reservedSlots; i++) {
        const option = weatherOptions[i];
        const col = i % weatherColumns;
        const row = Math.floor(i / weatherColumns);
        const x = startX + col * (buttonW + gapX);
        const y = startY - row * (buttonH + gapY);
        if (!option) {
          const btn = this.makeRectButton(picker, x, y, buttonW, buttonH, BTN_LEVEL_LOCKED, () => {});
          this.makeLabel(btn.node, '预留', 0, 6, buttonW - 12, 20, 13, TEXT_DISABLED);
          this.makeLabel(btn.node, '未来天气', 0, -14, buttonW - 12, 18, 11, TEXT_DISABLED);
          continue;
        }
        const active = option.id === draftWeather;
        const btn = this.makeRectButton(
          picker,
          x,
          y,
          buttonW,
          buttonH,
          active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
          () => {
            draftWeather = option.id;
            closeWeatherPicker();
            refreshPropertyPanel();
          },
        );
        const title = this.makeLabel(btn.node, option.label, 0, 10, buttonW - 12, 22, 16, TEXT_PRIMARY);
        title.overflow = Label.Overflow.SHRINK;
        const desc = this.makeLabel(btn.node, option.desc, 0, -14, buttonW - 12, 18, 10, TEXT_SUBTITLE);
        desc.overflow = Label.Overflow.SHRINK;
      }
      weatherPickerRoot.setSiblingIndex(panel.children.length - 1);
    };
    const openSeasonPicker = () => {
      closeSeasonPicker();
      closeWeatherPicker();
      const pickerW = 360;
      const pickerH = 330;
      const buttonW = 140;
      const buttonH = 64;

      seasonPickerRoot = createAdaptiveFullscreenMask(
        panel, 'LevelEditorSeasonPicker', new Color(0, 0, 0, 132), UI_ROOT_SCALE,
      ).node;
      seasonPickerRoot.addComponent(BlockInputEvents);
      seasonPickerRoot.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        closeSeasonPicker();
        ev.propagationStopped = true;
      }, this);

      const picker = new Node('SeasonOptionPanel');
      picker.layer = this.node.layer;
      picker.addComponent(UITransform).setContentSize(pickerW, pickerH);
      picker.setPosition(0, -12, 0);
      const pickerBg = picker.addComponent(Graphics);
      drawFieldPanel(pickerBg, pickerW, pickerH, new Color(31, 38, 32, 250), MODAL_PANEL_BORDER, MENU_DIVIDER);
      picker.on(Node.EventType.TOUCH_START, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      picker.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      seasonPickerRoot.addChild(picker);

      this.makeLabel(picker, '季节', 0, 132, 150, 30, 24, TEXT_TITLE);
      const hint = this.makeLabel(picker, '地面积雪与天气分别设置。', 0, 104, 280, 22, 14, TEXT_SUBTITLE);
      hint.overflow = Label.Overflow.SHRINK;
      const closeBtn = this.makeRectButton(picker, 150, 134, 32, 28, MODAL_CLOSE_BG, () => closeSeasonPicker());
      this.makeLabel(closeBtn.node, 'X', 0, 0, 26, 22, 14, TEXT_PRIMARY);

      for (let i = 0; i < seasonOptions.length; i++) {
        const option = seasonOptions[i]!;
        const active = option.id === draftSeason;
        const unavailable = option.id !== 'summer' && draftTerrainCategory !== 'europe';
        const x = (i % 2 === 0 ? -1 : 1) * 78;
        const btn = this.makeRectButton(
          picker,
          x,
          48 - Math.floor(i / 2) * 76,
          buttonW,
          buttonH,
          unavailable ? BTN_LEVEL_LOCKED : active ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
          () => {
            if (unavailable) return;
            if (option.id === 'winter' && draftSeason !== 'winter') draftSnowCover = 'snow';
            draftSeason = option.id;
            refreshPropertyPanel();
            redrawAllCells();
            openSeasonPicker();
          },
        );
        const title = this.makeLabel(btn.node, option.label, 0, 11, buttonW - 12, 22, 17,
          unavailable ? TEXT_DISABLED : TEXT_PRIMARY);
        title.overflow = Label.Overflow.SHRINK;
        const descText = unavailable ? '仅欧洲战场可用' : option.desc;
        const desc = this.makeLabel(btn.node, descText, 0, -15, buttonW - 12, 22, 10,
          unavailable ? TEXT_DISABLED : TEXT_SUBTITLE);
        desc.overflow = Label.Overflow.SHRINK;
      }
      const snowButton = this.makeRectButton(picker, 0, -112, 296, 38,
        draftSeason === 'winter' ? BTN_LEVEL_UNLOCKED : BTN_LEVEL_LOCKED, () => {
          if (draftSeason !== 'winter' || draftTerrainCategory !== 'europe') return;
          draftSnowCover = draftSnowCover === 'snow' ? 'none' : 'snow';
          refreshPropertyPanel(); redrawAllCells(); openSeasonPicker();
        });
      this.makeLabel(snowButton.node, draftSeason === 'winter' ? `冬季积雪：${draftSnowCover === 'snow' ? '有' : '无'}（点击切换）` : '冬季可选择有 / 无积雪', 0, 0, 282, 28, 14, TEXT_PRIMARY);
      seasonPickerRoot.setSiblingIndex(panel.children.length - 1);
    };
    const applyMissionToDraft = (
      mission: MissionData,
      turnEndEvents: ReadonlyArray<TurnEndEventRow>,
      fallbackName: string,
      statusText: (name: string) => string,
    ) => {
      captureMissionFields();
      draftBaseMission = cloneJson(mission);
      resetChallengeFields();
      rows = Math.max(1, mission.rows || 6);
      cols = Math.max(1, mission.cols || 8);
      draftRowParityOffset = mission.rowParityOffset === 1 ? 1 : 0;
      draftTiles = this.cloneEditorTiles(mission.tiles, rows, cols);
      draftName = mission.name || fallbackName || mission.id;
      draftDescription = mission.description || draftName;
      draftObjective = cloneJson(mission.objective ?? { type: 'destroy_all_enemies' });
      areaGuideOpen = false;
      areaSlot = -1;
      draftSherman = cloneJson(mission.playerTank ?? mission.sherman ?? defaultSherman());
      draftAllies = cloneJson(mission.allies ?? []);
      draftEnemies = cloneJson(mission.enemies ?? [defaultEnemy()]);
      draftTurnEndEvents = cloneJson([...turnEndEvents]);
      draftRoundEvents = cloneJson(mission.roundEvents ?? []);
      eventPage = 0;
      draftEnemyStartByDice = !!mission.enemyStartByDice;
      draftShermanStartByDice = !!mission.shermanStartByDice;
      draftEnemyDiceEidMax = mission.enemyDiceEidMax;
      draftTruckPath = cloneJson(mission.truckPath ?? []);
      draftWeather = normalizeWeather(mission.weather);
      draftGermanTankCamouflage = mission.germanTankCamouflage === 'late_war' ? 'late_war' : 'grey';
      draftSeason = activeTerrainCategoryForTheater(mission.theater) === 'europe' ? normalizeSeason(mission.season) : 'summer';
      draftSnowCover = normalizeSnowCover(draftSeason, mission.snowCover);
      draftTerrainCategory = activeTerrainCategoryForMission(mission.theater, mission.tiles);
      selectedRow = 0;
      selectedCol = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          if (draftTiles[row]?.[col]) {
            selectedRow = row;
            selectedCol = col;
            row = rows;
            break;
          }
        }
      }
      editorTab = 'terrain';
      unitKindPickerTarget = null;
      unitRandomPickerTarget = null;
      titleInput = null;
      descInput = null;
      rebuildGrid(true);
      refreshSelection();
      refreshCurrentLabel();
      statusLabel.string = statusText(draftName);
    };
    const applyImportedMission = (mission: MissionData, meta: LevelMeta) => {
      if (editingExistingMission) editingPackageId = null;
      editingExistingMission = null;
      applyMissionToDraft(
        mission,
        [],
        t(meta.titleKey) || meta.missionId,
        name => `已导入：${name}。点击保存后写入当前关卡。`,
      );
    };
    const openRandomMissionPicker = () => {
      closeRandomPicker();
      closeImportPicker();
      closeWeatherPicker();
      let selectedTheater: RandomMissionTheater = draftTerrainCategory === 'pacific' ? 'pacific' : 'europe';
      let landingBattle = true;

      randomPickerRoot = createAdaptiveFullscreenMask(
        panel, 'LevelEditorRandomMissionPicker', new Color(0, 0, 0, 150), UI_ROOT_SCALE,
      ).node;
      randomPickerRoot.addComponent(BlockInputEvents);
      randomPickerRoot.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        closeRandomPicker();
        ev.propagationStopped = true;
      }, this);

      const pickerW = 580;
      const pickerH = 390;
      const picker = new Node('RandomMissionOptionPanel');
      picker.layer = this.node.layer;
      picker.addComponent(UITransform).setContentSize(pickerW, pickerH);
      picker.setPosition(0, 0, 0);
      const pickerBg = picker.addComponent(Graphics);
      drawFieldPanel(pickerBg, pickerW, pickerH, new Color(31, 38, 32, 252), MODAL_PANEL_BORDER, MENU_DIVIDER);
      picker.on(Node.EventType.TOUCH_START, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      picker.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; }, this);
      randomPickerRoot.addChild(picker);

      this.makeLabel(picker, t('levelEditor.random.title'), 0, 148, 300, 36, 27, TEXT_TITLE);
      const hint = this.makeLabel(picker, t('levelEditor.random.hint'), 0, 112, 500, 24, 15, TEXT_SUBTITLE);
      hint.overflow = Label.Overflow.SHRINK;
      const closeBtn = this.makeRectButton(picker, 252, 158, 38, 34, MODAL_CLOSE_BG, () => closeRandomPicker());
      this.makeLabel(closeBtn.node, 'X', 0, 0, 30, 30, 17, TEXT_PRIMARY);

      let refreshOptions = () => {};
      const europeBtn = this.makeRectButton(picker, -132, 55, 238, 62, BTN_LEVEL_UNLOCKED, () => {
        selectedTheater = 'europe';
        refreshOptions();
      });
      this.makeLabel(europeBtn.node, t('levelEditor.random.europe'), 0, 0, 220, 30, 19, TEXT_PRIMARY);
      const pacificBtn = this.makeRectButton(picker, 132, 55, 238, 62, BTN_LEVEL_UNLOCKED, () => {
        selectedTheater = 'pacific';
        refreshOptions();
      });
      this.makeLabel(pacificBtn.node, t('levelEditor.random.pacific'), 0, 0, 220, 30, 19, TEXT_PRIMARY);

      const landingBtn = this.makeRectButton(picker, 0, -25, 360, 46, BTN_LEVEL_LOCKED, () => {
        if (selectedTheater !== 'pacific') return;
        landingBattle = !landingBattle;
        refreshOptions();
      });
      const landingLabel = this.makeLabel(landingBtn.node, '', 0, 0, 330, 28, 17, TEXT_PRIMARY);
      const landingHint = this.makeLabel(picker, t('levelEditor.random.landingHint'), 0, -65, 500, 40, 13, TEXT_SUBTITLE);
      landingHint.enableWrapText = true;
      landingHint.overflow = Label.Overflow.SHRINK;

      refreshOptions = () => {
        europeBtn.redraw(selectedTheater === 'europe' ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, { border: true });
        pacificBtn.redraw(selectedTheater === 'pacific' ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED, { border: true });
        landingBtn.redraw(
          selectedTheater !== 'pacific'
            ? BTN_LEVEL_LOCKED
            : landingBattle ? BTN_LEVEL_COMPLETED : BTN_LEVEL_UNLOCKED,
          { border: true },
        );
        landingLabel.string = `${selectedTheater === 'pacific' && landingBattle ? '✓' : '□'} ${t('levelEditor.random.landing')}`;
      };
      refreshOptions();

      const errorLabel = this.makeLabel(picker, '', 0, -103, 460, 24, 13, new Color(220, 124, 106, 255));
      const generateBtn = this.makeRectButton(picker, 0, -145, 210, 50, BTN_CONTINUE, () => {
        try {
          const pkg = generateRandomMissionPackage(
            selectedTheater,
            Date.now(),
            selectedTheater === 'pacific'
              ? { pacificBattleType: landingBattle ? 'landing' : 'inland' }
              : {},
          );
          closeRandomPicker();
          if (editingExistingMission) editingPackageId = null;
          editingExistingMission = null;
          applyMissionToDraft(
            pkg.mission,
            pkg.turnEndEvents,
            pkg.mission.id,
            name => t('levelEditor.random.generated', { name }),
          );
        } catch (error) {
          console.warn('[LevelEditor] random mission generation failed:', error);
          errorLabel.string = t('levelEditor.random.failed');
        }
      });
      this.makeLabel(generateBtn.node, t('levelEditor.random.confirm'), 0, 0, 190, 34, 19, TEXT_PRIMARY);
      randomPickerRoot.setSiblingIndex(panel.children.length - 1);
    };
    const openImportMissionPicker = (editExisting = false) => {
      closeImportPicker();
      closeRandomPicker();
      closeWeatherPicker();
      closeSeasonPicker();
      const catalog = getImportableMissionLevels();
      importPickerRoot = createAdaptiveFullscreenMask(
        panel, 'LevelEditorImportPicker', new Color(0, 0, 0, 150), UI_ROOT_SCALE,
      ).node;
      importPickerRoot.addComponent(BlockInputEvents);
      importPickerRoot.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        closeImportPicker();
        ev.propagationStopped = true;
      }, this);
      const pickerRoot = importPickerRoot;
      let loadRequest = 0;

      const picker = new Node('ImportMissionList');
      picker.layer = this.node.layer;
      picker.addComponent(UITransform).setContentSize(900, 520);
      picker.setPosition(0, 20, 0);
      const pickerBg = picker.addComponent(Graphics);
      drawFieldPanel(pickerBg, 900, 520, new Color(31, 38, 32, 250), MODAL_PANEL_BORDER, MENU_DIVIDER);
      picker.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        ev.propagationStopped = true;
      }, this);
      importPickerRoot.addChild(picker);

      this.makeLabel(picker, editExisting ? '编辑现有关卡' : '导入关卡', 0, 214, 300, 34, 26, TEXT_TITLE);
      const hint = this.makeLabel(picker, editExisting
        ? '选择要编辑的关卡；“保存现有关卡”会写回该关卡的本地文件。'
        : '选择一个已有配置关卡导入到当前编辑草稿。导入不会自动保存。', 0, 178, 760, 26, 17, TEXT_SUBTITLE);
      hint.overflow = Label.Overflow.SHRINK;
      const closeBtn = this.makeRectButton(picker, 410, 218, 38, 34, MODAL_CLOSE_BG, () => closeImportPicker());
      this.makeLabel(closeBtn.node, 'X', 0, 0, 30, 30, 17, TEXT_PRIMARY);

      if (!catalog.length) {
        this.makeLabel(picker, '没有可导入的官方关卡。', 0, 30, 520, 34, 20, TEXT_SUBTITLE);
        return;
      }

      const columns = 4;
      const buttonW = 180;
      const buttonH = 58;
      const importViewportW = 820;
      const importViewportH = 330;
      const importColGap = 18;
      const importRowGap = 72;
      const importRows = Math.ceil(catalog.length / columns);
      const importContentH = Math.max(importViewportH, importRows * importRowGap + 28);
      const importViewport = new Node('ImportMissionViewport');
      importViewport.layer = this.node.layer;
      importViewport.addComponent(UITransform).setContentSize(importViewportW, importViewportH);
      importViewport.setPosition(0, -18, 0);
      importViewport.addComponent(Mask);
      picker.addChild(importViewport);

      const importScroll = importViewport.addComponent(ScrollView);
      importScroll.vertical = true;
      importScroll.horizontal = false;
      importScroll.inertia = true;
      importScroll.brake = 0.55;
      importScroll.bounceDuration = 0.2;
      importScroll.cancelInnerEvents = false;
      importScroll.verticalScrollBar = null;
      importScroll.horizontalScrollBar = null;

      const importContent = new Node('ImportMissionContent');
      importContent.layer = this.node.layer;
      importContent.addComponent(UITransform).setContentSize(importViewportW, importContentH);
      importViewport.addChild(importContent);
      importScroll.content = importContent;

      const gridW = columns * buttonW + (columns - 1) * importColGap;
      const startX = -gridW / 2 + buttonW / 2;
      const startY = importContentH / 2 - buttonH / 2 - 14;
      for (let i = 0; i < catalog.length; i++) {
        const meta = catalog[i]!;
        const col = i % columns;
        const row = Math.floor(i / columns);
        const x = startX + col * (buttonW + importColGap);
        const y = startY - row * importRowGap;
        const btn = this.makeRectButton(importContent, x, y, buttonW, buttonH, BTN_LEVEL_UNLOCKED, () => {
          const importTitle = meta.titleOverride ?? t(meta.titleKey);
          statusLabel.string = `正在导入：${importTitle}`;
          if (editExisting) {
            const request = ++loadRequest;
            hint.string = `正在读取：${importTitle}`;
            void requestMissionFile('load', { missionPath: meta.missionPath }).then(result => {
              if (!panel.isValid || importPickerRoot !== pickerRoot || loadRequest !== request) return;
              editingPackageId = null;
              editingExistingMission = { missionPath: meta.missionPath, id: result.mission.id, revision: result.revision };
              applyMissionToDraft(result.mission, result.turnEndEvents, importTitle,
                name => `正在编辑：${name}。保存将写回 ${meta.missionPath}.json。`);
              closeImportPicker();
            }).catch(error => {
              if (!panel.isValid || importPickerRoot !== pickerRoot || loadRequest !== request) return;
              hint.string = `读取失败：${error instanceof Error ? error.message : String(error)}`;
              statusLabel.string = hint.string;
            });
            return;
          }
          resources.load(meta.missionPath, JsonAsset, (err, asset) => {
            if (!panel.isValid || importPickerRoot !== pickerRoot) return;
            if (err || !asset?.json) {
              console.warn('[LevelEditor] import mission failed:', meta.missionPath, err);
              statusLabel.string = `导入失败：${importTitle}`;
              return;
            }
            applyImportedMission(asset.json as MissionData, meta);
            closeImportPicker();
          });
        });
        const title = this.makeLabel(btn.node, meta.titleOverride ?? t(meta.titleKey), 0, 9, buttonW - 12, 24, 14, TEXT_PRIMARY);
        title.overflow = Label.Overflow.SHRINK;
        const sub = this.makeLabel(btn.node, meta.missionId, 0, -14, buttonW - 12, 18, 10, TEXT_SUBTITLE);
        sub.overflow = Label.Overflow.SHRINK;
      }
      importScroll.scrollToTop(0);
      importPickerRoot.setSiblingIndex(panel.children.length - 1);
    };

    const shiftOffset = (offset: { col: number; row: number } | undefined, dc: number, dr: number) => {
      if (!offset) return;
      offset.col += dc;
      offset.row += dr;
    };
    const extendGrid = (direction: 'up' | 'down' | 'left' | 'right') => {
      if (rows >= 30 && (direction === 'up' || direction === 'down')) return;
      if (cols >= 30 && (direction === 'left' || direction === 'right')) return;
      let dc = 0;
      let dr = 0;
      if (direction === 'up') {
        draftTiles.unshift(Array.from({ length: cols }, () => null));
        rows++;
        dr = 1;
        draftRowParityOffset = draftRowParityOffset === 0 ? 1 : 0;
      } else if (direction === 'down') {
        draftTiles.push(Array.from({ length: cols }, () => null));
        rows++;
      } else if (direction === 'left') {
        for (const row of draftTiles) row.unshift(null);
        cols++;
        dc = 1;
      } else {
        for (const row of draftTiles) row.push(null);
        cols++;
      }
      if (dc || dr) {
        shiftOffset(draftSherman.at, dc, dr);
        for (const unit of [...draftAllies, ...draftEnemies]) shiftOffset(unit.at, dc, dr);
        shiftOffset(draftObjective.evacAt, dc, dr);
        const plan = draftObjective.area;
        if (plan) for (const goal of areaGoals(plan)) if (areaUsesCell(goal)) shiftOffset(goal.at, dc, dr);
        for (const entry of draftTruckPath) shiftOffset(entry, dc, dr);
        for (const route of draftBaseMission.trainRoutes ?? []) for (const cell of route.cells) shiftOffset(cell, dc, dr);
        selectedCol += dc;
        selectedRow += dr;
      }
      rebuildGrid(true);
      refreshSelection();
    };
    const makeExtendButton = (text: string, x: number, y: number, direction: 'up' | 'down' | 'left' | 'right') => {
      const btn = this.makeRectButton(panel, x, y, 38, 30, BTN_LEVEL_UNLOCKED, () => extendGrid(direction));
      this.makeLabel(btn.node, text, 0, 0, 34, 28, 20, TEXT_PRIMARY);
      return btn.node;
    };
    const extendUp = makeExtendButton('+↑', -180, 268, 'up');
    const extendDown = makeExtendButton('+↓', -180, -248, 'down');
    const extendLeft = makeExtendButton('+←', -605, 10, 'left');
    const extendRight = makeExtendButton('+→', 245, 10, 'right');
    rebuildGrid(true);
    for (const mask of RAILWAY_ART_MASKS) for (const crossing of [false, true]) {
      const art = railwayArtTransform(Array.from({ length: 6 }, (_, d) => (mask >> d) & 1).join(''), crossing)!;
      resources.load(art.surface, SpriteFrame, (err, frame) => {
        if (err || !frame || !panel.isValid) return;
        spriteFrames[art.surface] = frame;
        redrawAllCells();
      });
    }
    for (const kind of ['trench', 'gun_pit'] as const) for (const mask of FORTIFICATION_ART_MASKS) {
      const connections = Array.from({ length: 6 }, (_, d) => (mask >> d) & 1).join('');
      const art = fortificationArtTransform({ kind, connections });
      resources.load(art.surface, SpriteFrame, (err, frame) => {
        if (err || !frame || !panel.isValid) return;
        spriteFrames[art.surface] = frame;
        redrawAllCells();
      });
    }
    for (const [key, path] of Object.entries(terrainSpritePaths)) {
      resources.load(path, SpriteFrame, (err, sf) => {
        if (err || !sf || !panel.isValid) return;
        spriteFrames[key] = sf;
        redrawAllCells();
      });
    }
    propRoot.setSiblingIndex(panel.children.length - 1);
    refreshCurrentLabel();
    refreshPropertyPanel();

    const footer = new Node('EditorFooter');
    footer.layer = this.node.layer;
    footer.addComponent(UITransform).setContentSize(panelW - 40, 58);
    footer.setPosition(0, footerY, 0);
    const footerGraphics = footer.addComponent(Graphics);
    footerGraphics.fillColor = new Color(24, 30, 24, 245);
    footerGraphics.roundRect(-panelW / 2 + 20, -29, panelW - 40, 58, 6);
    footerGraphics.fill();
    footerGraphics.strokeColor = MENU_DIVIDER;
    footerGraphics.lineWidth = 1;
    footerGraphics.roundRect(-panelW / 2 + 20, -29, panelW - 40, 58, 6);
    footerGraphics.stroke();
    panel.addChild(footer);
    currentLabel.node.setSiblingIndex(panel.children.length - 1);

    const newBtn = this.makeRectButton(panel, -565, footerY, 124, 40, BTN_LEVEL_UNLOCKED, () => {
      editingExistingMission = null;
      editingPackageId = null;
      rows = 6;
      cols = 8;
      draftTiles = this.cloneEditorTiles(undefined, rows, cols);
      refreshDraftForNewMission();
      editorTab = 'terrain';
      unitKindPickerTarget = null;
      unitRandomPickerTarget = null;
      rebuildGrid(true);
      refreshSelection();
      refreshCurrentLabel();
      statusLabel.string = t('levelEditor.workspace.newReady');
    });
    this.makeLabel(newBtn.node, t('levelEditor.workspace.new'), 0, 0, 116, 40, 16, TEXT_PRIMARY);

    const switchMission = (delta: number) => {
      const list = CustomMissionStore.list();
      if (!list.length) {
        statusLabel.string = t('levelEditor.workspace.noSaved');
        return;
      }
      const currentIndex = editingPackageId ? list.findIndex(entry => entry.id === editingPackageId) : -1;
      const nextIndex = currentIndex >= 0
        ? (currentIndex + delta + list.length) % list.length
        : 0;
      this.openLevelEditorWorkspace(list[nextIndex]!.id);
    };
    const prevBtn = this.makeRectButton(panel, -455, footerY, 82, 40, BTN_LEVEL_UNLOCKED, () => switchMission(-1));
    this.makeLabel(prevBtn.node, t('levelEditor.workspace.prev'), 0, 0, 78, 40, 15, TEXT_PRIMARY);
    const nextBtn = this.makeRectButton(panel, -365, footerY, 82, 40, BTN_LEVEL_UNLOCKED, () => switchMission(1));
    this.makeLabel(nextBtn.node, t('levelEditor.workspace.next'), 0, 0, 78, 40, 15, TEXT_PRIMARY);
    const importBtn = this.makeRectButton(panel, -250, footerY, 120, 40, BTN_LEVEL_UNLOCKED, () => openImportMissionPicker());
    this.makeLabel(importBtn.node, '导入关卡', 0, 0, 112, 40, 15, TEXT_PRIMARY);
    const editExistingBtn = this.makeRectButton(panel, 470, panelH / 2 - 80, 220, 32, BTN_LEVEL_UNLOCKED,
      () => openImportMissionPicker(true));
    editExistingBtn.node.name = 'EditExistingMission';
    this.makeLabel(editExistingBtn.node, '编辑现有关卡', 0, 0, 206, 28, 17, TEXT_PRIMARY);
    const randomBtn = this.makeRectButton(panel, -100, footerY, 168, 40, BTN_LEVEL_COMPLETED, () => openRandomMissionPicker());
    this.makeLabel(randomBtn.node, t('levelEditor.workspace.random'), 0, 0, 158, 40, 15, TEXT_PRIMARY);

    const buildTurnEndEvents = (missionId: string): TurnEndEventRow[] =>
      draftTurnEndEvents.map(ev => ({
        missionId,
        sumMin: Math.max(2, Math.min(12, ev.sumMin)),
        sumMax: Math.max(2, Math.min(12, ev.sumMax)),
        diceCount: ev.diceCount || 2,
        effectType: ev.effectType,
        ...(ev.reinforcementSide ? { reinforcementSide: ev.reinforcementSide } : {}),
      }));
    const buildDraftMission = (id: string, oldPkg: ReturnType<typeof CustomMissionStore.load> | null, fallbackName: string): MissionData => {
      captureMissionFields();
      if (removeRailwayHedgeConflicts(draftTiles, draftRowParityOffset)) redrawAllCells();
      const randomGeneratedId = draftBaseMission.id?.startsWith('random_') ? draftBaseMission.id : undefined;
      const missionId = editingExistingMission?.id ?? oldPkg?.mission.id ?? randomGeneratedId ?? id;
      const sherman = cloneJson(draftSherman);
      if (draftShermanStartByDice) {
        delete sherman.at;
        delete sherman.facing;
      }
      const mission: MissionData = {
        ...draftBaseMission,
        id: missionId,
        name: draftName || fallbackName,
        description: draftDescription || draftName || fallbackName,
        theater: draftTerrainCategory === 'urban' ? 'europe' : draftTerrainCategory,
        cols,
        rows,
        tiles: cloneJson(draftTiles) as MissionData['tiles'],
        playerTank: sherman,
        sherman,
        enemies: cloneJson(draftEnemies),
        objective: cloneJson(draftObjective),
        actionTableId: draftBaseMission.actionTableId ?? 'standard',
        aiTableId: draftBaseMission.aiTableId ?? 'standard',
        eventTableId: draftBaseMission.eventTableId ?? missionId,
        roundEvents: cloneJson(draftRoundEvents),
      };
      if (draftRowParityOffset === 1) mission.rowParityOffset = 1;
      else delete mission.rowParityOffset;
      delete mission.allowMapPan;
      if (draftTruckPath.length) mission.truckPath = cloneJson(draftTruckPath);
      else delete mission.truckPath;
      if (draftAllies.length) mission.allies = cloneJson(draftAllies);
      else delete mission.allies;
      if (draftEnemyStartByDice) mission.enemyStartByDice = true;
      else delete mission.enemyStartByDice;
      if (draftShermanStartByDice) mission.shermanStartByDice = true;
      else delete mission.shermanStartByDice;
      if (draftEnemyDiceEidMax !== undefined) mission.enemyDiceEidMax = draftEnemyDiceEidMax;
      else delete mission.enemyDiceEidMax;
      if (draftWeather !== 'clear') mission.weather = draftWeather;
      else delete mission.weather;
      if (draftTerrainCategory === 'europe' && draftSeason !== 'summer') mission.season = draftSeason;
      else delete mission.season;
      if (draftTerrainCategory === 'europe' && draftSeason === 'winter') mission.snowCover = draftSnowCover;
      else delete mission.snowCover;
      if (draftGermanTankCamouflage === 'late_war') mission.germanTankCamouflage = 'late_war';
      else delete mission.germanTankCamouflage;
      return mission;
    };

    const checkDraft = (play: boolean) => {
      if (existingMissionSaving || this.battleLoading) return;
      try {
        const id = 'custom_' + Date.now();
        const mission = buildDraftMission(id, null, draftName);
        mission.id = mission.eventTableId = id;
        if (!validateTrainConfiguration(mission)) return;
        checkChallenge(mission);
        if (!play) { statusLabel.string = '校验通过 · 地图、目标、事件及初始状态可载入'; return; }
        const savedId = CustomMissionStore.save(id, { schemaVersion: 2, editorVersion: 'menu-editor-mvp',
          savedAt: Date.now(), source: 'player', mission, turnEndEvents: buildTurnEndEvents(id) });
        GameSession.setMissionMenuTab('custom');
        GameSession.selectCustomMission(savedId);
        this.loadBattleScene();
      } catch (error) { statusLabel.string = String(error); }
    };
    const validateTrainConfiguration = (mission: MissionData): boolean => {
      try {
        const seed = parseEditorSeed(seedText);
        if (seed === undefined) delete mission.fixedSeed;
        else mission.fixedSeed = seed;
        if (seed || mission.sherman?.turretDamaged || mission.sherman?.fireLevel) checkChallenge(mission);
      } catch (error) { statusLabel.string = String(error); return false; }
      if (mission.objective.type === 'area') {
        try { validateAreaPlan(mission); }
        catch (error) { statusLabel.string = String(error); return false; }
      }
      if (!mission.trains?.length && !mission.trainRoutes?.length) return true;
      try { loadMission(mission); return true; }
      catch (error) {
        statusLabel.string = `列车配置无效：${error instanceof Error ? error.message : String(error)}`;
        return false;
      }
    };

    const copyTextToClipboard = (text: string): boolean => {
      const nav = (globalThis as any).navigator;
      if (nav?.clipboard?.writeText) {
        nav.clipboard.writeText(text).catch((err: unknown) => console.warn('[LevelEditor] clipboard write failed:', err));
        return true;
      }
      const doc = (globalThis as any).document;
      if (!doc?.createElement) return false;
      const textarea = doc.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      doc.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      let ok = false;
      try {
        ok = !!doc.execCommand?.('copy');
      } catch (err) {
        console.warn('[LevelEditor] clipboard fallback failed:', err);
      }
      doc.body.removeChild(textarea);
      return ok;
    };

    const exportBtn = this.makeRectButton(panel, exportButtonX, footerY, exportButtonW, 40, BTN_LEVEL_UNLOCKED, () => {
      const list = CustomMissionStore.list();
      const n = Math.min(list.length + 1, 10);
      const id = editingPackageId ?? `custom_export_${Date.now()}`;
      const oldPkg = editingPackageId ? CustomMissionStore.load(editingPackageId) : null;
      const name = oldPkg?.mission.name || (getLang() === 'en' ? `Custom Mission ${n}` : `自定义关卡 ${n}`);
      const mission = buildDraftMission(id, oldPkg, name);
      if (!validateTrainConfiguration(mission)) return;
      const errors = validateRoundEvents(mission.roundEvents);
      if (errors.length) { statusLabel.string = '回合事件配置无效：触发回合必须是不重复的正整数，或填写“每回合”。'; return; }
      const json = JSON.stringify({ mission, turnEndEvents: buildTurnEndEvents(mission.id) }, null, 2);
      console.log('[LevelEditor] exported custom mission package JSON:\n' + json);
      const copied = copyTextToClipboard(json);
      statusLabel.string = copied ? '已复制关卡包 JSON。' : '已在控制台输出关卡包 JSON。';
    });
    this.makeLabel(exportBtn.node, '导出JSON', 0, 0, 104, 40, 15, TEXT_PRIMARY);

    const saveExistingMissionFile = async () => {
      if (!editingExistingMission || existingMissionSaving) return;
      const target = editingExistingMission;
      const mission = buildDraftMission(target.id, null, draftName);
      if (!validateTrainConfiguration(mission)) return;
      const errors = validateRoundEvents(mission.roundEvents);
      if (errors.length) { statusLabel.string = '回合事件配置无效：触发回合必须是不重复的正整数，或填写“每回合”。'; return; }
      existingMissionSaving = true;
      refreshCurrentLabel();
      statusLabel.string = `正在保存：${draftName}`;
      try {
        const result = await requestMissionFile('save', {
          missionPath: target.missionPath, revision: target.revision,
          mission, turnEndEvents: buildTurnEndEvents(mission.id),
        });
        target.revision = result.revision;
        if (panel.isValid && editingExistingMission === target) {
          // Retain newer edits made while the request was in flight.
          draftBaseMission.eventTableId = result.mission.eventTableId;
          statusLabel.string = `已保存现有关卡：${result.file}。刷新预览后生效。`;
        }
      } catch (error) {
        if (panel.isValid && editingExistingMission === target) {
          statusLabel.string = `保存失败：${error instanceof Error ? error.message : String(error)}`;
        }
      } finally {
        existingMissionSaving = false;
        if (panel.isValid) refreshCurrentLabel();
      }
    };
    const saveBtn = this.makeRectButton(panel, saveButtonX, footerY, saveButtonW, 44, BTN_CONTINUE, () => {
      if (editingExistingMission) { void saveExistingMissionFile(); return; }
      try {
        const list = CustomMissionStore.list();
        const isNew = !editingPackageId;
        const n = Math.min(list.length + 1, 10);
        const id = editingPackageId ?? `custom_${Date.now()}`;
        const oldPkg = editingPackageId ? CustomMissionStore.load(editingPackageId) : null;
        const name = oldPkg?.mission.name || (getLang() === 'en' ? `Custom Mission ${n}` : `自定义关卡 ${n}`);
        const mission = buildDraftMission(id, oldPkg, name);
        if (!validateTrainConfiguration(mission)) return;
        const errors = validateRoundEvents(mission.roundEvents);
        if (errors.length) { statusLabel.string = '回合事件配置无效：触发回合必须是不重复的正整数，或填写“每回合”。'; return; }
        editingPackageId = CustomMissionStore.save(id, {
          schemaVersion: 2,
          editorVersion: 'menu-editor-mvp',
          savedAt: Date.now(),
          source: oldPkg?.source ?? 'player',
          mission,
          turnEndEvents: buildTurnEndEvents(mission.id),
          editor: oldPkg?.editor,
        });
        statusLabel.string = t(isNew ? 'levelEditor.workspace.savedNew' : 'levelEditor.workspace.saved');
        refreshCurrentLabel();
        this.rebuildLevelGridBehindModal();
      } catch (e) {
        console.warn('[LevelEditor] save failed:', e);
        statusLabel.string = t('levelEditor.workspace.saveFull');
      }
    });
    saveButtonLabel = this.makeLabel(saveBtn.node, t('levelEditor.workspace.save'), 0, 0, 202, 44, 17, TEXT_PRIMARY);

    const deleteBtn = this.makeRectButton(panel, deleteButtonX, footerY, deleteButtonW, 40, MODAL_CLOSE_BG, () => {
      if (editingExistingMission) {
        statusLabel.string = '当前正在编辑现有关卡；此模式不删除关卡文件。';
        return;
      }
      if (!editingPackageId) {
        statusLabel.string = t('levelEditor.workspace.deleteUnsaved');
        return;
      }
      CustomMissionStore.remove(editingPackageId);
      editingPackageId = null;
      rows = 6;
      cols = 8;
      draftTiles = this.cloneEditorTiles(undefined, rows, cols);
      refreshDraftForNewMission();
      editorTab = 'terrain';
      unitKindPickerTarget = null;
      unitRandomPickerTarget = null;
      rebuildGrid(true);
      refreshSelection();
      refreshCurrentLabel();
      statusLabel.string = t('levelEditor.workspace.deleted');
      this.rebuildLevelGridBehindModal();
    });
    existingDeleteButton = deleteBtn;
    this.makeLabel(deleteBtn.node, t('levelEditor.workspace.delete'), 0, 0, 132, 40, 15, TEXT_PRIMARY);
    refreshCurrentLabel();

    // Expand the working area while keeping controls and hex/tank art undistorted.
    bindAdaptivePageLayout(panel, UI_ROOT_SCALE, ({ width, height }) => {
      const dx = (width - CANVAS_W) / 2;
      const dy = (height - CANVAS_H) / 2;
      mapHeading.node.setPosition(-545 - dx, contentY - 8 + dy, 0);
      propRoot.setPosition(450 + dx, 12 + dy, 0);
      editExistingBtn.node.setPosition(470 + dx, panelH / 2 - 80 + dy, 0);
      statusLabel.node.setPosition(450 + dx, footerY + 44 - dy, 0);
      for (const [button, x] of [[newBtn, -565], [prevBtn, -455], [nextBtn, -365],
        [importBtn, -250], [randomBtn, -100]] as const) {
        button.node.setPosition(x - dx, footerY - dy, 0);
      }
      for (const [button, x] of [[saveBtn, saveButtonX], [exportBtn, exportButtonX],
        [deleteBtn, deleteButtonX]] as const) {
        button.node.setPosition(x + dx, footerY - dy, 0);
      }
      currentLabel.node.setPosition(currentLabelX, footerY - dy, 0);
      currentLabel.node.getComponent(UITransform)!.setContentSize(currentLabelW + dx * 2, 30);
      footer.setPosition(0, footerY - dy, 0);
      footer.getComponent(UITransform)!.setContentSize(width - 40, 58);
      footerGraphics.clear();
      footerGraphics.fillColor = new Color(24, 30, 24, 245);
      footerGraphics.roundRect(-width / 2 + 20, -29, width - 40, 58, 6);
      footerGraphics.fill();
      footerGraphics.strokeColor = MENU_DIVIDER;
      footerGraphics.roundRect(-width / 2 + 20, -29, width - 40, 58, 6);
      footerGraphics.stroke();
      gridViewportW = 800 + dx * 2;
      gridViewportH = 480 + dy * 2;
      gridViewport.getComponent(UITransform)!.setContentSize(gridViewportW, gridViewportH);
      gridContent.getComponent(UITransform)!.setContentSize(gridViewportW, gridViewportH);
      gridFrame.getComponent(UITransform)!.setContentSize(gridViewportW + 4, gridViewportH + 4);
      gridFrameGraphics.clear();
      gridFrameGraphics.rect(-gridViewportW / 2 - 2, -gridViewportH / 2 - 2, gridViewportW + 4, gridViewportH + 4);
      gridFrameGraphics.stroke();
      extendUp.setPosition(-180, 268 + dy, 0);
      extendDown.setPosition(-180, -248 - dy, 0);
      extendLeft.setPosition(-605 - dx, 10, 0);
      extendRight.setPosition(245 + dx, 10, 0);
      clampGridPosition();
    });
  }

  private cloneEditorTiles(source: MissionData['tiles'] | undefined, rows: number, cols: number): Array<Array<TileDef | null>> {
    return Array.from({ length: rows }, (_, row) =>
      Array.from({ length: cols }, (_, col) => {
        if (!source) {
          return this.isDefaultEditorEmptyCell(row, col, rows, cols) ? null : { t: 'f' as TileDef['t'] };
        }
        const tile = source[row]?.[col] ?? null;
        return tile ? { ...tile } : null;
      }),
    );
  }

  private isDefaultEditorEmptyCell(row: number, col: number, rows: number, cols: number): boolean {
    if (rows !== 6 || cols !== 8) return false;
    return (
      (row === 0 && (col === 0 || col === 1 || col === 7))
      || (row === 1 && (col === 0 || col === 7))
      || (row === 2 && col === 0)
      || (row === 3 && col === 7)
      || (row === 4 && (col === 0 || col === 7))
      || (row === 5 && (col === 0 || col === 6 || col === 7))
    );
  }

  // ================================================================
  // UI 构造工具
  // ================================================================

  /** 矩形按钮，带悬停与按下反馈。返回引用便于外部改色 / 状态。 */
  private makeRectButton(
    parent: Node,
    x: number, y: number, w: number, h: number,
    color: Color,
    onClick: () => void,
  ): ButtonRefs {
    const n = new Node('RectBtn');
    n.layer = this.node.layer;
    n.addComponent(UITransform).setContentSize(w, h);
    n.setPosition(x, y, 0);
    const g = n.addComponent(Graphics);

    let faceColor = color;
    let bordered = false;
    let hovered = false;
    let pressed = false;
    const feedback = { hover: 0, press: 0 };
    let feedbackTween: Tween<typeof feedback> | null = null;
    const baseScale = n.scale.clone();
    const paint = () => {
      if (!n.isValid) return;
      const brightened = lerp(faceColor, new Color(242, 210, 125, 255), feedback.hover * 0.22);
      const shade = 1 - feedback.press * 0.12;
      const c = new Color(brightened.r * shade, brightened.g * shade, brightened.b * shade, 255);
      g.clear();
      const opaqueFill = new Color(c.r, c.g, c.b, 255);
      drawFieldPanel(
        g, w, h, opaqueFill,
        lerp(bordered ? BTN_LEVEL_BORDER : MENU_DIVIDER, TEXT_TITLE, feedback.hover * 0.65),
        TEXT_TITLE,
        false,
        feedback.hover,
        feedback.press,
      );
      const scale = 1 + feedback.hover * 0.008 - feedback.press * (0.015 + feedback.hover * 0.008);
      n.setScale(baseScale.x * scale, baseScale.y * scale, baseScale.z);
    };
    const redraw = (c: Color, opts?: { border?: boolean }) => {
      faceColor = c;
      bordered = !!opts?.border;
      // Buttons sit above the operations-map grid.  Keeping their fill translucent
      // lets the grid/route strokes bleed through; after resolution scaling those
      // strokes can land on different pixels and look like random black seams.
      // Panels may remain translucent, but interactive button faces must be opaque.
      paint();
    };
    redraw(color);

    const animateFeedback = () => {
      feedbackTween?.stop();
      feedbackTween = tween(feedback)
        .to(pressed ? 0.06 : hovered ? 0.12 : 0.15,
          { hover: hovered ? 1 : 0, press: pressed ? 1 : 0 },
          { easing: 'sineOut', onUpdate: paint })
        .start();
    };
    n.on(Node.EventType.MOUSE_ENTER, () => { hovered = true; animateFeedback(); });
    n.on(Node.EventType.MOUSE_LEAVE, () => { hovered = false; pressed = false; animateFeedback(); });
    n.on(Node.EventType.TOUCH_START, () => { pressed = true; animateFeedback(); });
    n.on(Node.EventType.TOUCH_END, () => { pressed = false; animateFeedback(); });
    n.on(Node.EventType.TOUCH_CANCEL, () => { pressed = false; hovered = false; animateFeedback(); });
    n.on(Node.EventType.NODE_DESTROYED, () => { feedbackTween?.stop(); });
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      playUiClick();
      onClick();
      ev.propagationStopped = true;
    }, this);
    parent.addChild(n);
    return { node: n, graphics: g, label: null, redraw };
  }

  /** 圆形 icon 按钮（齿轮 / 问号） */
  private makeCircleButton(
    parent: Node, x: number, y: number, r: number,
    iconText: string, onClick: () => void,
  ): ButtonRefs {
    const n = new Node('CircleBtn');
    n.layer = this.node.layer;
    n.addComponent(UITransform).setContentSize(r * 2, r * 2);
    n.setPosition(x, y, 0);
    const g = n.addComponent(Graphics);

    const redraw = (c: Color) => {
      g.clear();
      g.fillColor = new Color(0, 0, 0, 70);
      g.circle(2, -3, r);
      g.fill();
      g.fillColor = c;
      g.strokeColor = ICON_BTN_BORDER;
      g.lineWidth = 2;
      g.circle(0, 0, r);
      g.fill();
      g.stroke();
      g.strokeColor = new Color(230, 215, 160, 110);
      g.lineWidth = 1;
      g.circle(0, 0, r - 5);
      g.stroke();
    };
    redraw(ICON_BTN_BG);

    const label = this.makeLabel(n, iconText, 0, 0, r * 2, r * 2, r + 2, TEXT_PRIMARY);

    bindButtonPressScale(n);
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      playUiClick();
      onClick();
      ev.propagationStopped = true;
    }, this);
    parent.addChild(n);
    return { node: n, graphics: g, label, redraw: (c: Color) => redraw(c) };
  }

  /** 居中 Label；返回 Label 便于外部 setString / 改颜色。 */
  private makeLabel(
    parent: Node, text: string,
    x: number, y: number, w: number, h: number,
    fontSize: number, color: Color,
  ): Label {
    const n = new Node('Label');
    n.layer = this.node.layer;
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
}

// ============================================================
// 纯工具函数（与组件无关）
// ============================================================

function tankVisualAssetName(kind: TankVisualKind): string {
  switch (kind) {
    case 'sherman': return '谢尔曼';
    case 'sherman76': return '谢尔曼76';
    case 'sherman_jumbo': return '巨无霸';
    case 'm26_pershing': return '潘兴';
    case 't34': return 'T-34/76';
    case 't34_85': return 'T-34/85';
    case 'kv1': return 'KV-1';
    case 'is2': return 'IS-2';
    case 'su152': return 'SU-152';
    case 'tiger': return 'Tiger';
    case 'tigerking': return '虎王';
    case 'maus': return '鼠式';
    case 'panther': return '豹式';
    case 'panzer4': return '4号G';
    case 'panzer4_f': return '4号F';
    case 'panzer3': return '3号';
    case 'panzer3_m': return '3号M';
    case 'panzer3_m_no_schurzen': return '3号M';
    case 'panzer3_n': return '3号N';
    case 'panzer3_n_schurzen': return '3号N';
    case 'type97': return '九七式';
      case 'at_gun': return t('unit.name.at_gun');
      case 'pak38': return 'pak38';
      case 'pak43': return t('unit.name.pak43');
      case 'flak88': return '88mm高射炮';
    case 'heavy_artillery': return 'Artillery';
    case 'german_heavy_artillery': return 'German Artillery';
    case 'truck': return 'Truck';
    default: return kind;
  }
}

function formatTankDebugNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value * 10000) / 10000);
}
