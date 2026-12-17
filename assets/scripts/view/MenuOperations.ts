import {
  BlockInputEvents, Color, EventTouch, Graphics, HorizontalTextAlignment, JsonAsset,
  Label, Mask, Node, ScrollView, UITransform, Vec2, Vec3, VerticalTextAlignment, resources,
} from 'cc';
import { getLang, t } from '../core/Lang';
import { areaGoalText, areaGoals, areaModeText, mainCount } from '../core/AreaObjectives';
import { europeanTerrainLook, seasonalTerrainRGB } from '../core/TerrainSeason';
import { BUILD_FEATURES } from '../core/BuildProfile';
import { campaignUpgradeDefinition, campaignUpgradeTrial } from '../core/CampaignUpgrade';
import type { CampaignUpgradeTrial } from '../core/CampaignUpgrade';
import { CAMPAIGNS, getCampaign, JUNCTION_ID, NORMANDY_ID, STANDARD_ID } from '../core/CampaignDB';
import { standardMissions, standardBrief, type RoadChallenge } from '../core/StandardCampaign';
import { normandyBrief, normandyMissions } from '../core/NormandyCampaign';
import { junctionMissions, routeBrief } from '../core/CampaignRoutes';
import { getChapterLevels, getRandomMissionLevels, LevelMeta, MenuProgress } from '../core/LevelDB';
import { CustomMissionStore } from '../core/CustomMissionStore';
import type { MissionData, TileDef } from '../core/types';
import { axialToPixel, offsetToAxial } from '../core/HexGrid';
import { bindButtonPressScale } from './ButtonFeedback';
import { createMenuBackground } from './MenuBackground';
import { playUiClick } from '../audio/GameAudio';
import { drawMilitaryPanel, MILITARY_UI, styleMilitaryLabel } from './MilitaryUI';

const C = {
  bg: MILITARY_UI.background, panel: MILITARY_UI.panel, inset: MILITARY_UI.inset,
  gold: MILITARY_UI.brass, muted: MILITARY_UI.muted, text: MILITARY_UI.text,
  line: MILITARY_UI.border, active: MILITARY_UI.selected, idle: MILITARY_UI.button,
};

export interface OperationsActions {
  back(): void;
  start(level: LevelMeta, challenge?: RoadChallenge): void;
  editor(): void;
  tankDebug(): void;
  playtestRecords(): void;
  tankPicker(): void;
  prototype3d(): void;
}

/** Fullscreen menu pages. Selecting an item never starts or generates a mission. */
export class MenuOperations {
  private root: Node | null = null;
  private body: Node | null = null;
  private preview: Node | null = null;
  private selectionToken = 0;
  private selected: LevelMeta | null = null;
  private kind: 'mission' | 'campaign' = 'mission';
  private tab = 'europe';
  private testing = false;

  constructor(private parent: Node, private actions: OperationsActions) {}

  close() {
    this.selectionToken++;
    if (this.root?.isValid) {
      this.root.active = false;
      this.root.destroy();
    }
    this.root = this.body = this.preview = null;
    this.selected = null;
  }

  private page(title: string, subtitle: string): Node {
    this.close();
    const root = this.node(this.parent, 'OperationsPage', 0, 0, 1280, 720);
    this.root = root;
    const bg = createMenuBackground(root, 'PageBackground');
    bg.addComponent(BlockInputEvents);
    this.button(root, 'Back', t('menu.operations.back'), -542, 313, 130, 42, () => {
      this.close();
      this.actions.back();
    });
    this.label(root, title, -235, 321, 440, 38, 31, C.gold, true);
    this.label(root, subtitle, 266, 311, 658, 40, 16, C.muted);
    return root;
  }

  open(kind: 'mission' | 'campaign', tab = 'europe') {
    this.testing = false;
    this.kind = kind;
    this.tab = tab;
    const root = this.page(t(`menu.operations.${kind}`), t('menu.operations.selectHint'));
    if (kind === 'mission') {
      const tabs = ['europe', 'pacific', 'random', 'custom'];
      tabs.forEach((id, i) => this.button(root, `Tab_${id}`, t(`menu.operations.tab.${id}`),
        -450 + i * 300, 228, 282, 46, () => this.open('mission', id), id === tab));
    } else {
      this.label(root, t('menu.operations.campaignHint'), 0, 228, 1140, 38, 18, C.muted);
    }
    this.body = this.node(root, 'SelectionBody', 0, 0, 1280, 720);
    this.panel(this.body, 'MissionListPanel', -400, -58, 416, 498, C.panel);
    this.label(this.body, t('menu.operations.catalog'), -400, 158, 374, 28, 16, C.gold, true);
    this.panel(this.body, 'PreviewPanel', 220, -58, 776, 498, C.panel);
    const levels = kind === 'campaign'
      ? CAMPAIGNS.slice().sort((a, b) => a.order - b.order).map(c => ({
        chapterId: 'campaign', id: c.levelId, titleKey: c.titleKey, missionId: c.missionId,
        missionPath: '', entryKind: 'campaign' as const, campaignId: c.id, alwaysUnlocked: true,
      }))
      : tab === 'random' ? getRandomMissionLevels()
        : getChapterLevels(tab).filter(level => level.entryKind !== 'editor');
    const content = this.scroll(this.body, 'MissionList', -400, -71, 392, 416,
      Math.max(416, levels.length * 63));
    const buttons: Array<{ node: Node; draw(active: boolean): void }> = [];
    levels.forEach((level, i) => {
      const completed = MenuProgress.isCompleted(level.id, level.chapterId);
      const title = level.titleOverride ?? t(level.titleKey);
      const button = this.button(content, `Mission_${level.chapterId}_${level.id}`,
        `${String(i + 1).padStart(2, '0')}   ${title}`,
        0, -31 - i * 63, 376, 54, () => {
          buttons.forEach((b, index) => b.draw(index === i));
          this.select(level);
        }, i === 0, 18, true);
      // Reserve a separate right-hand slot so completion never replaces the ID.
      const titleNode = button.node.getChildByName('Text')!;
      titleNode.setPosition(-18, 0);
      titleNode.getComponent(UITransform)!.setContentSize(312, 46);
      if (completed) this.label(button.node, '★', 160, 0, 28, 46, 20, C.gold);
      buttons.push(button);
    });
    if (levels.length) this.select(levels[0]);
    else {
      this.label(this.body, t('menu.operations.empty'), 220, 36, 696, 74, 24, C.gold);
      this.label(this.body, t('menu.operations.emptyHint'), 220, -36, 650, 68, 18, C.muted);
      if (tab === 'custom') this.button(this.body, 'CreateMission', t('menu.operations.editor'),
        220, -123, 230, 48, () => this.actions.editor());
    }
    this.label(root, t('menu.operations.saveHint'), 0, -335, 1170, 26, 14, C.muted);
  }

  openTests() {
    this.testing = true;
    const root = this.page(t('menu.operations.tests'), t('menu.operations.testsHint'));
    const tools: Array<{ id: string; title: string; desc: string; run(): void }> = [];
    if (BUILD_FEATURES.tankVisualDebugger) tools.push({ id: 'TankDebug', title: 'menu.operations.tankDebug', desc: 'menu.operations.tankDebugHint', run: this.actions.tankDebug });
    if (BUILD_FEATURES.playerTankSelection) tools.push({ id: 'TankPicker', title: 'menu.tankSelect.title', desc: 'menu.operations.tankPickerHint', run: this.actions.tankPicker });
    if (BUILD_FEATURES.localPlaytest) tools.push({ id: 'PlaytestRecords', title: 'playtest.title', desc: 'playtest.toolHint', run: this.actions.playtestRecords });
    if (BUILD_FEATURES.testChapter) {
      tools.push({ id: 'Prototype3D', title: 'menu.operations.prototype3d', desc: 'menu.operations.prototype3dHint', run: this.actions.prototype3d });
      const test = getChapterLevels('test').find(level => level.entryKind !== 'random');
      if (test) tools.push({ id: 'TestBattle', title: 'level.test.title', desc: 'menu.operations.testBattleHint', run: () => this.actions.start(test) });
      const elevation = getChapterLevels('test').find(level => level.missionId === 'elevation_visual_test');
      if (elevation) tools.push({ id: 'ElevationBattle', title: 'menu.operations.elevation', desc: 'menu.operations.elevationHint', run: () => this.actions.start(elevation) });
    }
    tools.forEach((tool, i) => {
      const x = -295 + (i % 2) * 590;
      const y = 182 - Math.floor(i / 2) * 145;
      const card = this.button(root, tool.id, '', x, y, 552, 132, tool.run);
      this.label(card.node, `0${i + 1}`, -210, 42, 70, 34, 25, C.gold, true);
      this.label(card.node, t(tool.title), 38, 42, 396, 34, 23, C.text, true);
      this.label(card.node, t(tool.desc), 0, -8, 470, 52, 17, C.muted, true);
      this.label(card.node, t('menu.operations.openTool'), 0, -48, 470, 22, 14, C.gold, true);
    });
    if (BUILD_FEATURES.localPlaytest) {
      this.label(root, t('trial.label'), -419, -262, 290, 40, 18, C.gold);
      let selected = campaignUpgradeTrial();
      const refresh: (() => void)[] = [];
      const choice = (name: string, text: string, x: number, y: number, trial: CampaignUpgradeTrial | null) => {
        const active = () => selected?.id === trial?.id && selected?.mode === trial?.mode;
        const button = this.button(root, name, text, x, y, 252, 44, () => {
          selected = campaignUpgradeTrial(trial);
          refresh.forEach(draw => draw());
        }, active(), 18);
        refresh.push(() => button.draw(active()));
      };
      choice('UpgradeTrial_off', t('trial.off'), -419, -313, null);
      (['adjacent_move', 'paired_refund', 'chosen_reserve'] as const).forEach((id, i) => {
        const y = -211 - 51 * i;
        this.label(root, t(campaignUpgradeDefinition(id).nameKey), -135, y, 246, 42, 19, C.text);
        choice(id + '_assigned', t('trial.assigned'), 139, y, { id, mode: 'assigned' });
        choice(id + '_pool', t('trial.pool'), 412, y, { id, mode: 'pool' });
      });
    }
  }

  refreshCustomCatalog() {
    if (this.root?.isValid && !this.testing && this.kind === 'mission' && this.tab === 'custom') {
      this.open('mission', 'custom');
    }
  }

  private select(level: LevelMeta) {
    this.selected = level;
    const token = ++this.selectionToken;
    if (this.preview?.isValid) { this.preview.active = false; this.preview.destroy(); }
    const preview = this.node(this.body!, 'MissionPreview', 220, -58, 744, 478);
    this.preview = preview;
    this.label(preview, level.titleOverride ?? t(level.titleKey), 0, 211, 716, 36, 26, C.gold, true);
    const loading = this.label(preview, t('menu.operations.loading'), 0, 35, 700, 40, 19, C.muted);
    const campaign = level.campaignId ? getCampaign(level.campaignId) : undefined;
    const hidden = level.entryKind === 'random' || !!campaign?.generator;
    const accept = (missions: MissionData[], error?: Error | null) => {
      if (token !== this.selectionToken || !preview.isValid || !this.root?.isValid) return;
      loading.node.destroy();
      if (error || (!hidden && !missions.length)) {
        this.label(preview, t('menu.operations.loadError'), 0, 20, 680, 80, 20, C.gold);
        this.button(preview, 'RetryPreview', t('menu.operations.retry'), 0, -80, 180, 44, () => this.select(level));
        return;
      }
      this.renderPreview(preview, level, missions, hidden);
    };
    if (campaign?.id === NORMANDY_ID) { accept(normandyMissions()); return; }
    if (campaign?.id === STANDARD_ID) { accept(standardMissions()); return; }
    if (campaign?.id === JUNCTION_ID) { accept(junctionMissions('east')); return; }
    if (hidden) { accept([]); return; }
    if (level.entryKind === 'custom') {
      const pkg = level.customPackageId ? CustomMissionStore.load(level.customPackageId) : null;
      accept(pkg ? [pkg.mission] : []);
      return;
    }
    const paths = campaign ? campaign.segments.map(s => s.missionPath) : [level.missionPath];
    Promise.all(paths.map(path => new Promise<MissionData>((resolve, reject) => {
      resources.load(path, JsonAsset, (error, asset) => {
        if (error || !asset) reject(error ?? new Error(path));
        else resolve(asset.json as MissionData);
      });
    }))).then(missions => accept(missions), error => accept([], error));
  }

  private renderPreview(parent: Node, level: LevelMeta, missions: MissionData[], hidden: boolean) {
    const campaign = level.campaignId ? getCampaign(level.campaignId) : undefined;
    const fork = campaign?.id === JUNCTION_ID, en = getLang() === 'en';
    const mapCount = campaign?.generator ? 3 : campaign ? campaign.segments.length : 1;
    const mapW = 708 / mapCount;
    for (let i = 0; i < mapCount; i++) {
      const frame = this.panel(parent, `MapPreview_${i}`, -354 + mapW * (i + 0.5), 87, mapW - 8, 188, C.inset);
      this.drawMap(frame, missions[i], hidden, mapW - 30, 158, !!campaign);
      if (campaign) this.label(frame, fork && i === 1 ? (en ? '2 / 3 · East example' : '2 / 3 · 东线示例')
        : `${i + 1} / ${mapCount}`, 0, -79, mapW - 16, 18, 12, C.gold);
    }
    const counts = new Map<string, number>();
    missions.forEach(mission => mission.enemies.forEach(enemy => counts.set(enemy.kind, (counts.get(enemy.kind) ?? 0) + 1)));
    const enemies = hidden ? t('menu.operations.unknownEnemies')
      : Array.from(counts.entries()).map(([kind, count]) => `${t(`unit.name.${kind}`)} × ${count}`).join('    ') || t('menu.operations.noEnemies');
    const description = campaign?.id === STANDARD_ID ? standardBrief(en) : campaign?.id === NORMANDY_ID ? normandyBrief(en) : fork ? [
      en ? 'Choose an exit at the crossroads. Confirm to lock the route.' : '第一段驶出岔路口，确认撤离时锁定路线。',
      ...routeBrief('north', en), ...routeBrief('east', en),
      en ? 'Both routes lead to the same rendezvous in stage 3.' : '第三段两线汇合，抵达集结点。',
    ].join('\n') : hidden ? t('menu.operations.randomDescription')
      : missions.map((m, i) => `${campaign ? `${i + 1}. ` : ''}${this.briefing(m, level.entryKind === 'custom')}`).join('\n\n');
    this.label(parent, t('menu.operations.briefing'), 0, -24, 696, 24, 15, C.gold, true);
    const contentHeight = Math.max(70, 26 * (description.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 36)), 0)));
    const content = this.scroll(parent, 'BriefingScroll', 0, -76, 704, 70, contentHeight);
    const brief = this.label(content, description, 0, -contentHeight / 2, 680, contentHeight, 17, C.text, true);
    brief.verticalAlign = VerticalTextAlignment.TOP;
    brief.lineHeight = 26;
    this.label(parent, `${t('menu.operations.enemies')}  ·  ${enemies}`, 0, -142, 696, 48, 17, C.text, true);
    const unlocked = level.alwaysUnlocked || level.entryKind === 'custom' || level.entryKind === 'random'
      || MenuProgress.isUnlocked(level.id, level.chapterId);
    if (campaign?.id === STANDARD_ID && unlocked) {
      const practice = (id: RoadChallenge) => { if (this.selected === level) this.actions.start(level, id); };
      this.button(parent, 'FixedRescue', en ? 'Challenge · Rescue' : '固定挑战 · 雨中救援',
        -239, -198, 220, 48, () => practice('rescue'), false, 17);
      this.button(parent, 'FixedBreakout', en ? 'Puzzle · Breakout' : '残局 · 受损突围',
        -9, -198, 220, 48, () => practice('breakout'), false, 17);
    }
    this.button(parent, 'StartMission', t(unlocked ? (campaign ? 'menu.operations.startCampaign' : 'menu.operations.startMission') : 'menu.operations.locked'),
      231, -198, 236, 48, () => { if (unlocked && this.selected === level) this.actions.start(level); }, true, 21);
  }

  private drawMap(parent: Node, mission: MissionData | undefined, hidden: boolean, width: number, height: number, playableOnly = false) {
    const root = this.node(parent, 'HexMap', 0, 4, width, height);
    const g = root.addComponent(Graphics);
    const cells: Array<{ x: number; y: number; tile: TileDef | null }> = [];
    const rows = hidden ? 6 : mission!.rows;
    const cols = hidden ? 8 : mission!.cols;
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const tile = hidden ? null : mission!.tiles[row]?.[col];
      if (!hidden && !tile) continue;
      if (!hidden && playableOnly && tile?.disp) continue;
      const p = axialToPixel(offsetToAxial({ col, row }, mission?.rowParityOffset ?? 0), 1);
      cells.push({ x: p.x, y: -p.y, tile: tile ?? null });
    }
    if (!cells.length) return;
    const minX = Math.min(...cells.map(c => c.x)) - Math.sqrt(3) / 2;
    const maxX = Math.max(...cells.map(c => c.x)) + Math.sqrt(3) / 2;
    const minY = Math.min(...cells.map(c => c.y)) - 1;
    const maxY = Math.max(...cells.map(c => c.y)) + 1;
    const scale = Math.min(width / (maxX - minX), height / (maxY - minY));
    const palette: Record<string, number[]> = {
      f: [105, 122, 65], r: [147, 138, 106], m: [103, 79, 52], F: [40, 77, 45],
      w: [46, 88, 110], dw: [25, 55, 75], c: [167, 157, 114], T: [54, 103, 64],
      B: [139, 194, 211], H: [120, 121, 114], a: [139, 137, 120], b: [137, 111, 83],
      eb: [194, 181, 151], esw: [139, 194, 211],
      u: [155, 153, 145], ur: [83, 84, 81], ui: [78, 88, 96], ud: [176, 91, 57],
    };
    cells.forEach(cell => {
      const x = (cell.x - (minX + maxX) / 2) * scale;
      const y = (cell.y - (minY + maxY) / 2) * scale;
      const seasonal = !hidden && cell.tile && (mission?.theater ?? 'europe') === 'europe'
        ? seasonalTerrainRGB(europeanTerrainLook(mission), cell.tile!.t) : undefined;
      const rgb = hidden ? [0, 0, 0] : seasonal ?? palette[cell.tile!.t] ?? [90, 100, 70];
      g.fillColor = new Color(rgb[0], rgb[1], rgb[2]);
      g.strokeColor = hidden ? new Color(60, 64, 58) : new Color(20, 29, 22);
      g.lineWidth = Math.max(0.5, scale * 0.045);
      const points = Array.from({ length: 6 }, (_, i) => {
        const a = (30 + i * 60) * Math.PI / 180;
        return { x: x + Math.cos(a) * scale * 0.96, y: y + Math.sin(a) * scale * 0.96 };
      });
      points.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
      g.close(); g.fill(); g.stroke();
      if (hidden) return;
      if (cell.tile?.rd || cell.tile?.br) {
        g.strokeColor = new Color(201, 188, 142); g.lineWidth = Math.max(1, scale * 0.18);
        for (let d = 0; d < 6; d++) if (cell.tile.rd?.[d] === '1' || cell.tile.br?.includes(d)) {
          const a = -d * Math.PI / 3;
          g.moveTo(x, y); g.lineTo(x + Math.cos(a) * scale * 0.84, y + Math.sin(a) * scale * 0.84); g.stroke();
        }
      }
      if (cell.tile?.bd || cell.tile?.t === 'b') {
        g.fillColor = new Color(222, 199, 145);
        g.rect(x - scale * 0.23, y - scale * 0.2, scale * 0.46, scale * 0.4); g.fill();
      }
      if (cell.tile?.disp) {
        g.fillColor = new Color(0, 0, 0, 120);
        points.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
        g.close(); g.fill();
      }
    });
  }

  private briefing(mission: MissionData, custom: boolean): string {
    // Several bundled legacy descriptions contain encoding damage and editor coordinates.
    // Derive player-facing briefings from the actual objective, preserving custom authors' text.
    const objective = mission.objective;
    if (objective.type === 'area' && objective.area) {
      const plan = objective.area, en = getLang() === 'en';
      return [custom && mission.description, (en ? 'Main · ' : '主目标 · ') + (plan.second ? areaModeText(plan, en) + ' · ' : '') + areaGoalText(plan.main, en),
        plan.second && (en ? 'Main 2 · ' : '主条件 2 · ') + areaGoalText(plan.second, en, undefined, 1),
        ...plan.optional.map((g, i) => (en ? 'Bonus ' : '可选 ') + g.stars + '★ · ' + areaGoalText(g, en, undefined, i + mainCount(plan))),
        en ? 'Tap › to locate the target and briefly show its range. Drive off the map toward an exit flag.'
          : '点 › 定位目标并短暂显示范围。撤离时需沿箭头驶出地图。',
        plan.optional.some(g => g.offerTurn != null) && (en
          ? 'Choose on the announced turn. Declining costs nothing. Victory does not wait for an invitation.'
          : '邀请仅当回合可接。拒绝无惩罚，未接受的邀请不会延后胜利。'),
        areaGoals(plan).some(g => g.kind === 'capture' || g.kind === 'hold')
          && (en ? 'Capture and hold require uncontested control at round end.' : '占领与坚守按回合末判定，范围内须有符合条件的我方单位且无敌方单位。'),
        plan.protectAlly != null && (en ? 'Protect ally #' : '保护友军 #') + (plan.protectAlly + 1),
        (mission.usCasualtyLimit ?? 0) > 0 && (en ? 'Casualty limit ' : '伤亡上限 ') + mission.usCasualtyLimit,
        plan.settlement === 'choice' ? (en ? 'Withdraw or risk continuing for bonuses.' : '主目标完成后可撤离，继续争取评价星仍有失败风险。')
          : (en ? 'Victory immediately on main objective.' : '主目标完成后立即结算。')
      ].filter(Boolean).join('\n');
    }
    if (custom && mission.description) return mission.description;
    const kinds = objective.kinds?.length ? objective.kinds : objective.kind ? [objective.kind] : [];
    let goal = '';
    if (objective.type === 'destroy_all_enemies' || objective.destroyAllEnemiesBeforeEvac) {
      goal = t('menu.operations.destroyAll');
    } else if (objective.type === 'destroy_truck') {
      goal = t('menu.operations.destroyTargets', { targets: t('unit.name.truck') });
    } else if (kinds.length) {
      goal = t('menu.operations.destroyTargets', { targets: kinds.map(kind => t(`unit.name.${kind}`)).join(' / ') });
    }
    if (['destroy_kind_evac', 'destroy_truck', 'exit_from_edge'].includes(objective.type)) {
      goal += `${goal ? ' ' : ''}${t('menu.operations.evacuate')}`;
    }
    return `${goal}\n${t('menu.operations.mapSize', { cols: mission.cols, rows: mission.rows })}`;
  }

  private node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
    const node = new Node(name); node.layer = parent.layer;
    node.addComponent(UITransform).setContentSize(w, h);
    node.setPosition(x, y); parent.addChild(node); return node;
  }

  private panel(parent: Node, name: string, x: number, y: number, w: number, h: number, fill: Color): Node {
    const node = this.node(parent, name, x, y, w, h);
    const g = node.addComponent(Graphics);
    drawMilitaryPanel(g, w, h, fill, C.line, C.gold, !name.startsWith('MapPreview'));
    return node;
  }

  private label(parent: Node, text: string, x: number, y: number, w: number, h: number, size: number, color: Color, left = false): Label {
    const node = this.node(parent, 'Text', x, y, w, h);
    const label = node.addComponent(Label);
    styleMilitaryLabel(label);
    label.string = text; label.fontSize = size; label.lineHeight = size + 6; label.color = color;
    label.horizontalAlign = left ? HorizontalTextAlignment.LEFT : HorizontalTextAlignment.CENTER;
    label.verticalAlign = VerticalTextAlignment.CENTER;
    label.enableWrapText = true; label.overflow = Label.Overflow.SHRINK;
    return label;
  }

  private button(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number, run: () => void, active = false, size = 20, left = false) {
    const node = this.node(parent, name, x, y, w, h);
    const g = node.addComponent(Graphics);
    const label = this.label(node, text, 0, 0, w - 28, h - 8, size, C.text, left);
    let selected = active, hovered = false, pressed = false;
    const paint = () => {
      g.clear();
      const face = selected ? C.active : C.idle;
      drawMilitaryPanel(g, w, h, face, selected || hovered ? C.gold : C.line, C.gold, false,
        hovered ? 1 : 0, pressed ? 1 : 0);
      if (selected) {
        g.fillColor = C.gold; g.rect(-w / 2 + 1, -h / 2 + 8, 2, h - 16); g.fill();
      }
      label.color = selected ? C.gold : C.text;
    };
    const draw = (chosen: boolean) => {
      selected = chosen; paint();
    };
    draw(active); bindButtonPressScale(node);
    node.on(Node.EventType.MOUSE_ENTER, () => { hovered = true; paint(); });
    node.on(Node.EventType.MOUSE_LEAVE, () => { hovered = false; pressed = false; paint(); });
    node.on(Node.EventType.TOUCH_START, () => { pressed = true; paint(); });
    node.on(Node.EventType.TOUCH_CANCEL, () => { pressed = false; paint(); });
    node.on(Node.EventType.TOUCH_END, () => { pressed = false; paint(); });
    node.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; playUiClick(); run(); });
    return { node, draw };
  }

  private scroll(parent: Node, name: string, x: number, y: number, w: number, h: number, contentH: number): Node {
    const view = this.node(parent, name, x, y, w, h);
    view.addComponent(Mask);
    const scroll = view.addComponent(ScrollView);
    scroll.horizontal = false; scroll.vertical = true; scroll.inertia = true;
    scroll.cancelInnerEvents = true;
    const content = this.node(view, 'Content', 0, h / 2, w, contentH);
    content.getComponent(UITransform)!.setAnchorPoint(0.5, 1);
    scroll.content = content;
    if (name === 'MissionList' && contentH > h) {
      const rail = this.node(parent, 'MissionListScrollbar', x + w / 2 + 3, y, 16, h);
      const graphics = rail.addComponent(Graphics);
      const thumbH = Math.max(36, h * h / contentH);
      const travel = h - thumbH;
      const maxOffset = contentH - h;
      const offset = () => Math.max(0, Math.min(maxOffset, scroll.getScrollOffset().y));
      const thumbTop = () => h / 2 - offset() / maxOffset * travel;
      const redraw = () => {
        graphics.clear();
        graphics.fillColor = C.idle;
        graphics.roundRect(-5, -h / 2, 10, h, 5); graphics.fill();
        graphics.fillColor = C.gold;
        graphics.roundRect(-5, thumbTop() - thumbH, 10, thumbH, 5); graphics.fill();
      };
      const localY = (event: EventTouch) => {
        const point = event.getUILocation();
        return rail.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0)).y;
      };
      let dragging = false, startY = 0, startOffset = 0;
      rail.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
        event.propagationStopped = true;
        scroll.stopAutoScroll();
        startY = localY(event);
        const top = thumbTop();
        if (startY > top || startY < top - thumbH) {
          const ratio = Math.max(0, Math.min(1, (h / 2 - thumbH / 2 - startY) / travel));
          scroll.scrollToOffset(new Vec2(0, ratio * maxOffset), 0);
        }
        startOffset = offset(); dragging = true; redraw();
      });
      rail.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
        event.propagationStopped = true;
        if (!dragging) return;
        const next = Math.max(0, Math.min(maxOffset, startOffset + (startY - localY(event)) / travel * maxOffset));
        scroll.scrollToOffset(new Vec2(0, next), 0); redraw();
      });
      const stop = (event: EventTouch) => { event.propagationStopped = true; dragging = false; };
      rail.on(Node.EventType.TOUCH_END, stop);
      rail.on(Node.EventType.TOUCH_CANCEL, stop);
      view.on(ScrollView.EventType.SCROLLING, redraw);
      view.on(ScrollView.EventType.SCROLL_ENDED, redraw);
      redraw();
    }
    return content;
  }
}
