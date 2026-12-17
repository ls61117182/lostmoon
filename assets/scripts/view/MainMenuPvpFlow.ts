import { Color, EditBox, Graphics, Label, Node, UITransform } from 'cc';
import { GameSession } from '../core/GameSession';
import {
  PVP_DEFAULT_MISSION_PATH,
  PVP_FACTIONS,
  pvpFactionOf,
  pvpOpponentFactionFor,
  pvpParityLabel,
  type PvpFactionConfig,
  type PvpFactionId,
  type PvpMatchMode,
  type PvpSessionConfig,
} from '../core/PvpConfig';
import { PvpService, type PvpServerEvent, type PvpServerPlayer } from '../core/PvpService';
import { drawFieldPanel } from './MainMenuUtils';

export interface MainMenuButtonRefs {
  node: Node;
  graphics: Graphics;
  label: Label | null;
  redraw: (color: Color, opts?: { border?: boolean }) => void;
}

export interface MainMenuPvpPalette {
  textTitle: Color;
  textPrimary: Color;
  textSubtitle: Color;
  textDisabled: Color;
  textDivider: Color;
  textOutline: Color;
  menuDivider: Color;
  modalPanelBorder: Color;
  modalCloseBg: Color;
  iconBtnBg: Color;
  btnContinue: Color;
  btnContinueDisable: Color;
  btnLevelUnlocked: Color;
  btnLevelLocked: Color;
  modeBtnActive: Color;
}

export interface MainMenuPvpHost {
  layer: number;
  palette: MainMenuPvpPalette;
  openModal: (title: string, width: number, height: number) => { panel: Node };
  closeModal: (immediate?: boolean) => void;
  setModalName: (name: string) => void;
  makeRectButton: (
    parent: Node,
    x: number,
    y: number,
    w: number,
    h: number,
    color: Color,
    onClick: () => void,
  ) => MainMenuButtonRefs;
  makeLabel: (
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontSize: number,
    color: Color,
  ) => Label;
  makeInputField: (
    parent: Node,
    x: number,
    y: number,
    w: number,
    h: number,
    placeholder: string,
    isPassword: boolean,
    initialValue?: string,
  ) => EditBox;
  onStartPvpBattle: () => void;
}

export class MainMenuPvpFlow {
  private pvpUnlisten: (() => void) | null = null;

  constructor(private readonly host: MainMenuPvpHost) {}

  clearListener() {
    if (this.pvpUnlisten) this.pvpUnlisten();
    this.pvpUnlisten = null;
  }

  openHome() {
    const p = this.host.palette;
    this.clearListener();
    this.host.closeModal(true);
    const { panel } = this.host.openModal('PVP 对战', 900, 560);
    this.host.setModalName('PvpHome');

    this.host.makeLabel(panel, '硬核模式 1V1 · 击毁对方主角坦克获胜',
      0, 184, 760, 28, 20, p.textSubtitle);

    this.makeLargeButton(panel, -260, 54, '自动匹配', '选择阵营后进入匹配队列',
      () => this.openFactionSelect('matchmaking'));
    this.makeLargeButton(panel, 0, 54, '创建房间', '房主为单数玩家',
      () => this.openFactionSelect('room'));
    this.makeLargeButton(panel, 260, 54, '加入房间', '输入房间号加入对局',
      () => this.openJoinRoom());

    this.host.makeLabel(panel, '选择匹配方式', 0, -164, 760, 26, 18, p.textDisabled);
  }

  private listenPvp(statusLabel: Label | null, onMatchStarted?: (session: PvpSessionConfig) => void) {
    this.clearListener();
    this.pvpUnlisten = PvpService.addListener((event: PvpServerEvent) => {
      switch (event.type) {
        case 'connected':
          if (statusLabel) statusLabel.string = `已连接服务器：${event.username}`;
          break;
        case 'waiting':
          if (statusLabel) statusLabel.string = `正在匹配，对局中你将作为 ${pvpParityLabel(event.parity)}`;
          break;
        case 'roomCreated':
          if (statusLabel) statusLabel.string = `房间号：${event.roomCode}，等待对手加入`;
          break;
        case 'matchStarted':
          this.clearListener();
          onMatchStarted?.(event.session);
          GameSession.startPvpBattle(event.session);
          this.host.onStartPvpBattle();
          break;
        case 'closed':
          if (statusLabel) statusLabel.string = `连接已关闭：${event.reason}`;
          break;
        case 'error':
          if (statusLabel) statusLabel.string = `PVP 错误：${event.message}`;
          break;
        default:
          break;
      }
    });
  }

  private makeLargeButton(parent: Node, x: number, y: number, title: string, subtitle: string, onClick: () => void) {
    const p = this.host.palette;
    const btn = this.host.makeRectButton(parent, x, y, 220, 150, p.btnLevelUnlocked, onClick);
    const titleLab = this.host.makeLabel(btn.node, title, 0, 30, 188, 34, 26, p.textTitle);
    titleLab.enableOutline = true;
    titleLab.outlineColor = p.textOutline;
    titleLab.outlineWidth = 2;
    const subLab = this.host.makeLabel(btn.node, subtitle, 0, -24, 178, 54, 17, p.textSubtitle);
    subLab.enableWrapText = true;
    subLab.overflow = Label.Overflow.RESIZE_HEIGHT;
    subLab.lineHeight = 22;
    return btn;
  }

  private openFactionSelect(matchMode: PvpMatchMode) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal(matchMode === 'matchmaking' ? '选择阵营 · 自动匹配' : '选择阵营 · 创建房间', 980, 620);
    this.host.setModalName('PvpFactionSelect');

    let selected: PvpFactionId = 'usa';
    const detailRoot = new Node('PvpFactionDetail');
    detailRoot.layer = this.host.layer;
    detailRoot.addComponent(UITransform).setContentSize(450, 390);
    detailRoot.setPosition(210, 8, 0);
    panel.addChild(detailRoot);

    const factionBtns: MainMenuButtonRefs[] = [];
    const refresh = () => {
      for (let i = 0; i < factionBtns.length; i++) {
        const f = PVP_FACTIONS[i];
        const active = f.id === selected;
        const btn = factionBtns[i];
        btn.redraw(!f.available ? p.btnLevelLocked : active ? p.modeBtnActive : p.btnLevelUnlocked, { border: active });
        if (btn.label) {
          btn.label.string = f.available ? f.name : `${f.name}\n未来加入`;
          btn.label.color = f.available ? (active ? p.textTitle : p.textPrimary) : p.textDisabled;
        }
      }
      this.renderFactionDetail(detailRoot, pvpFactionOf(selected));
    };

    for (let i = 0; i < PVP_FACTIONS.length; i++) {
      const f = PVP_FACTIONS[i];
      const btn = this.host.makeRectButton(
        panel, -295, 150 - i * 88, 260, 64,
        f.available ? p.btnLevelUnlocked : p.btnLevelLocked,
        () => {
          if (!f.available) return;
          selected = f.id;
          refresh();
        },
      );
      btn.label = this.host.makeLabel(btn.node, f.name, 0, 0, 230, 44, 23, f.available ? p.textPrimary : p.textDisabled);
      btn.label.enableWrapText = true;
      btn.label.lineHeight = 24;
      factionBtns.push(btn);
    }

    const backBtn = this.host.makeRectButton(panel, -360, -238, 150, 44, p.iconBtnBg, () => this.openHome());
    this.host.makeLabel(backBtn.node, '返回', 0, 0, 120, 28, 20, p.textPrimary);
    const nextBtn = this.host.makeRectButton(panel, 322, -238, 190, 48, p.btnContinue, () => {
      if (matchMode === 'matchmaking') this.openMatchmakingWait(selected);
      else this.openRoomLobby(selected);
    });
    this.host.makeLabel(nextBtn.node, matchMode === 'matchmaking' ? '开始匹配' : '创建房间', 0, 0, 160, 30, 21, p.textPrimary);

    refresh();
  }

  private renderFactionDetail(root: Node, faction: PvpFactionConfig) {
    const p = this.host.palette;
    root.removeAllChildren();
    const g = root.getComponent(Graphics) ?? root.addComponent(Graphics);
    g.clear();
    drawFieldPanel(g, 450, 390, new Color(28, 35, 30, 240), p.modalPanelBorder, p.textTitle);
    const title = this.host.makeLabel(root, faction.name, 0, 150, 390, 42, 34, p.textTitle);
    title.enableOutline = true;
    title.outlineColor = p.textOutline;
    title.outlineWidth = 2;

    this.host.makeLabel(root, `主角坦克：${faction.protagonistName}`, 0, 88, 380, 30, 22, p.textPrimary);
    this.host.makeLabel(root, `AI 支援：${faction.supportSummary}`, 0, 44, 380, 28, 20, p.textSubtitle);
    this.host.makeLabel(root, `风格：${faction.styleTags.join(' / ')}`, 0, 2, 380, 28, 19, p.textSubtitle);

    const note = faction.available
      ? '玩家仅控制主角坦克，其他单位按硬核 AI 自动行动。'
      : '该阵营在后续版本开放。';
    const noteLab = this.host.makeLabel(root, note, 0, -92, 360, 70, 18, faction.available ? p.textDivider : p.textDisabled);
    noteLab.enableWrapText = true;
    noteLab.overflow = Label.Overflow.RESIZE_HEIGHT;
    noteLab.lineHeight = 24;
  }

  private openMatchmakingWait(localFactionId: PvpFactionId) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal('自动匹配', 700, 440);
    this.host.setModalName('PvpMatchmakingWait');

    this.host.makeLabel(panel, `阵营：${pvpFactionOf(localFactionId).name}`, 0, 96, 460, 32, 24, p.textTitle);
    const status = this.host.makeLabel(panel, '正在连接 PVP 服务器...', 0, 28, 520, 34, 22, p.textSubtitle);
    const cancelBtn = this.host.makeRectButton(panel, 0, -134, 170, 46, p.modalCloseBg, () => {
      PvpService.cancelMatchmaking();
      this.clearListener();
      this.openHome();
    });
    this.host.makeLabel(cancelBtn.node, '取消匹配', 0, 0, 140, 28, 20, p.textPrimary);

    this.listenPvp(status);
    void PvpService.joinMatchmaking(localFactionId);
  }

  openMatchFound(localFactionId: PvpFactionId) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const opponentFactionId = pvpOpponentFactionFor(localFactionId);
    const { panel } = this.host.openModal('匹配成功', 760, 500);
    this.host.setModalName('PvpMatchFound');

    const local = pvpFactionOf(localFactionId);
    const opponent = pvpFactionOf(opponentFactionId);
    this.host.makeLabel(panel, `你：${local.name}`, -190, 96, 300, 36, 26, p.textTitle);
    this.host.makeLabel(panel, `对手：${opponent.name}`, 190, 96, 300, 36, 26, p.textPrimary);
    this.host.makeLabel(panel, `你是：${pvpParityLabel('odd')}`, -190, 42, 300, 28, 20, p.textSubtitle);
    this.host.makeLabel(panel, `对手是：${pvpParityLabel('even')}`, 190, 42, 300, 28, 20, p.textSubtitle);
    this.host.makeLabel(panel, '即将进入开局骰判定', 0, -54, 520, 30, 22, p.textDivider);

    const nextBtn = this.host.makeRectButton(panel, 0, -170, 200, 48, p.btnContinue,
      () => this.openOpeningRoll('matchmaking', localFactionId, opponentFactionId, undefined));
    this.host.makeLabel(nextBtn.node, '继续', 0, 0, 160, 30, 22, p.textPrimary);
  }

  private openRoomLobby(localFactionId: PvpFactionId) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal('房间大厅', 860, 560);
    this.host.setModalName('PvpRoomLobby');

    const title = this.host.makeLabel(panel, '正在创建房间...', 0, 176, 560, 34, 26, p.textTitle);
    const ownerSlot = this.drawRoomSlot(panel, -210, 34, '玩家 1 / 房主 / 单数玩家', '你', pvpFactionOf(localFactionId), true);
    const guestSlot = this.drawRoomSlot(panel, 210, 34, '玩家 2 / 双数玩家', '等待对手', pvpFactionOf('usa'), false);
    const status = this.host.makeLabel(panel, '正在连接 PVP 服务器...', 0, -128, 680, 26, 20, p.textSubtitle);

    const backBtn = this.host.makeRectButton(panel, -190, -206, 150, 44, p.iconBtnBg, () => {
      PvpService.leaveRoom();
      this.clearListener();
      this.openFactionSelect('room');
    });
    this.host.makeLabel(backBtn.node, '返回', 0, 0, 120, 28, 20, p.textPrimary);
    let canStartRoom = false;
    const startBtn = this.host.makeRectButton(panel, 190, -206, 170, 46, p.btnContinueDisable, () => {
      if (!startBtn.node.active || !canStartRoom) return;
      const roomCode = title.string.replace('房间号：', '').trim();
      if (!roomCode || roomCode === '正在创建房间...') return;
      PvpService.startRoom(roomCode);
      status.string = '正在开始游戏...';
    });
    this.host.makeLabel(startBtn.node, '开始游戏', 0, 0, 140, 28, 20, p.textPrimary);
    startBtn.node.active = false;

    this.listenPvp(status);
    const unlisten = PvpService.addListener((event: PvpServerEvent) => {
      if (event.type === 'roomCreated') {
        title.string = `房间号：${event.roomCode}`;
      } else if (event.type === 'roomUpdate') {
        title.string = `房间号：${event.roomCode}`;
        this.updateRoomSlot(ownerSlot, event.owner);
        this.updateRoomSlot(guestSlot, event.guest, '等待对手');
        canStartRoom = event.canStart;
        startBtn.node.active = event.you === 'owner' && !!event.guest;
        startBtn.redraw(event.canStart ? p.btnContinue : p.btnContinueDisable, { border: event.canStart });
        status.string = event.canStart ? '对手已准备，可以开始游戏' : event.guest ? '等待对手准备' : '等待对手加入';
      }
    });
    const oldClear = this.pvpUnlisten;
    this.pvpUnlisten = () => {
      oldClear?.();
      unlisten();
    };
    void PvpService.createRoom(localFactionId);
  }

  private drawRoomSlot(parent: Node, x: number, y: number, header: string, playerName: string, faction: PvpFactionConfig, ready: boolean): {
    nameLabel: Label;
    factionLabel: Label;
    readyLabel: Label;
  } {
    const p = this.host.palette;
    const slot = new Node('PvpRoomSlot');
    slot.layer = this.host.layer;
    slot.addComponent(UITransform).setContentSize(330, 190);
    slot.setPosition(x, y, 0);
    const g = slot.addComponent(Graphics);
    drawFieldPanel(g, 330, 190, new Color(33, 40, 34, 242), p.modalPanelBorder, p.menuDivider);
    parent.addChild(slot);
    this.host.makeLabel(slot, header, 0, 62, 280, 26, 18, p.textSubtitle);
    const nameLabel = this.host.makeLabel(slot, playerName, 0, 18, 280, 34, 28, p.textTitle);
    const factionLabel = this.host.makeLabel(slot, `阵营：${faction.name}`, 0, -28, 280, 28, 20, p.textPrimary);
    const readyLabel = this.host.makeLabel(slot, ready ? '已准备' : '未准备', 0, -66, 220, 26, 18, ready ? new Color(120, 230, 120, 255) : p.textDisabled);
    return { nameLabel, factionLabel, readyLabel };
  }

  private updateRoomSlot(
    slot: { nameLabel: Label; factionLabel: Label; readyLabel: Label },
    player: PvpServerPlayer | null,
    emptyName = '等待对手',
  ) {
    const p = this.host.palette;
    if (!player) {
      slot.nameLabel.string = emptyName;
      slot.factionLabel.string = '阵营：-';
      slot.readyLabel.string = '未准备';
      slot.readyLabel.color = p.textDisabled;
      return;
    }
    slot.nameLabel.string = player.name || player.clientId;
    slot.factionLabel.string = `阵营：${pvpFactionOf(player.factionId).name}`;
    slot.readyLabel.string = player.ready ? '已准备' : '未准备';
    slot.readyLabel.color = player.ready ? new Color(120, 230, 120, 255) : p.textDisabled;
  }

  private openJoinRoom() {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal('加入房间', 760, 520);
    this.host.setModalName('PvpJoinRoom');
    let selected: PvpFactionId = 'usa';
    this.host.makeLabel(panel, '房间号', -220, 120, 120, 28, 21, p.textSubtitle);
    const codeInput = this.host.makeInputField(panel, 40, 120, 260, 42, '输入 6 位房间号', false);
    codeInput.maxLength = 12;
    this.host.makeLabel(panel, '阵营', -220, 52, 120, 28, 21, p.textSubtitle);
    const factionBtns: MainMenuButtonRefs[] = [];
    const available = PVP_FACTIONS.filter(f => f.available);
    const refresh = () => {
      for (let i = 0; i < factionBtns.length; i++) {
        const f = available[i];
        if (!f) continue;
        const active = f.id === selected;
        factionBtns[i].redraw(active ? p.modeBtnActive : p.btnLevelUnlocked, { border: active });
        if (factionBtns[i].label) factionBtns[i].label!.color = active ? p.textTitle : p.textPrimary;
      }
    };
    for (let i = 0; i < available.length; i++) {
      const f = available[i];
      const btn = this.host.makeRectButton(panel, -60 + i * 125, 52, 110, 42, p.btnLevelUnlocked, () => {
        selected = f.id;
        refresh();
      });
      btn.label = this.host.makeLabel(btn.node, f.name, 0, 0, 96, 26, 18, p.textPrimary);
      factionBtns.push(btn);
    }
    const status = this.host.makeLabel(panel, '', 0, -30, 560, 30, 20, p.textSubtitle);
    const joinBtn = this.host.makeRectButton(panel, 112, -150, 170, 46, p.btnContinue, () => {
      const roomCode = codeInput.string.trim();
      if (!roomCode) {
        status.string = '请输入房间号';
        return;
      }
      status.string = '正在加入房间...';
      this.listenPvp(status);
      const unlisten = PvpService.addListener((event: PvpServerEvent) => {
        if (event.type !== 'roomUpdate' || event.you !== 'guest') return;
        unlisten();
        this.openGuestRoomLobby(event.roomCode, selected, event.owner, event.guest);
      });
      void PvpService.joinRoom(roomCode, selected);
    });
    this.host.makeLabel(joinBtn.node, '加入房间', 0, 0, 150, 28, 20, p.textPrimary);
    const backBtn = this.host.makeRectButton(panel, -112, -150, 150, 46, p.iconBtnBg, () => this.openHome());
    this.host.makeLabel(backBtn.node, '返回', 0, 0, 120, 28, 20, p.textPrimary);
    refresh();
  }

  private openGuestRoomLobby(
    roomCode: string,
    localFactionId: PvpFactionId,
    initialOwner: PvpServerPlayer | null,
    initialGuest: PvpServerPlayer | null,
  ) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal('房间大厅', 860, 560);
    this.host.setModalName('PvpGuestRoomLobby');
    this.host.makeLabel(panel, `房间号：${roomCode}`, 0, 176, 500, 34, 26, p.textTitle);
    const ownerSlot = this.drawRoomSlot(panel, -210, 34, '玩家 1 / 房主 / 单数玩家', '房主', pvpFactionOf('usa'), true);
    const guestSlot = this.drawRoomSlot(panel, 210, 34, '玩家 2 / 双数玩家', '你', pvpFactionOf(localFactionId), false);
    const status = this.host.makeLabel(panel, '等待准备', 0, -128, 680, 26, 20, p.textSubtitle);
    this.updateRoomSlot(ownerSlot, initialOwner, '房主');
    this.updateRoomSlot(guestSlot, initialGuest, '你');

    let ready = !!initialGuest?.ready;
    const backBtn = this.host.makeRectButton(panel, -190, -206, 150, 44, p.iconBtnBg, () => {
      PvpService.leaveRoom();
      this.clearListener();
      this.openHome();
    });
    this.host.makeLabel(backBtn.node, '返回', 0, 0, 120, 28, 20, p.textPrimary);

    const readyBtn = this.host.makeRectButton(panel, 190, -206, 170, 46, p.btnContinue, () => {
      ready = !ready;
      PvpService.setRoomReady(roomCode, ready);
      status.string = ready ? '已准备，等待房主开始游戏' : '未准备';
    });
    const readyLabel = this.host.makeLabel(readyBtn.node, ready ? '取消准备' : '准备', 0, 0, 140, 28, 20, p.textPrimary);

    const unlisten = PvpService.addListener((event: PvpServerEvent) => {
      if (event.type !== 'roomUpdate' || event.roomCode !== roomCode) return;
      this.updateRoomSlot(ownerSlot, event.owner, '房主');
      this.updateRoomSlot(guestSlot, event.guest, '你');
      ready = !!event.guest?.ready;
      readyLabel.string = ready ? '取消准备' : '准备';
      status.string = ready ? '已准备，等待房主开始游戏' : '请点击准备';
    });
    const oldClear = this.pvpUnlisten;
    this.pvpUnlisten = () => {
      oldClear?.();
      unlisten();
    };
  }

  openOpeningRoll(
    matchMode: PvpMatchMode,
    localFactionId: PvpFactionId,
    opponentFactionId: PvpFactionId,
    roomCode?: string,
  ) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const die = 1 + Math.floor(Math.random() * 6);
    const firstParity = die % 2 === 1 ? 'odd' : 'even';
    const firstPlayerName = firstParity === 'odd' ? '你' : '对手';
    const { panel } = this.host.openModal('开局判定', 780, 540);
    this.host.setModalName('PvpOpeningRoll');

    this.host.makeLabel(panel, `单数玩家：你 / ${pvpFactionOf(localFactionId).name}`, -180, 112, 330, 30, 21, p.textPrimary);
    this.host.makeLabel(panel, `双数玩家：对手 / ${pvpFactionOf(opponentFactionId).name}`, 180, 112, 330, 30, 21, p.textPrimary);
    const dieLab = this.host.makeLabel(panel, String(die), 0, 8, 120, 110, 86, p.textTitle);
    dieLab.enableOutline = true;
    dieLab.outlineColor = p.textOutline;
    dieLab.outlineWidth = 3;
    this.host.makeLabel(panel, `结果：${die}，${pvpParityLabel(firstParity)}先手`, 0, -78, 520, 34, 25, p.textDivider);
    this.host.makeLabel(panel, `${firstPlayerName}先行动`, 0, -118, 360, 30, 22, p.textSubtitle);

    const enterBtn = this.host.makeRectButton(panel, 0, -206, 190, 48, p.btnContinue, () => {
      GameSession.startPvpBattle({
        active: true,
        matchMode,
        roomCode,
        localPlayer: { name: '你', factionId: localFactionId, parity: 'odd', isLocal: true },
        opponentPlayer: { name: '对手', factionId: opponentFactionId, parity: 'even', isLocal: false },
        openingDie: die,
        firstParity,
        firstPlayerName,
        missionPath: PVP_DEFAULT_MISSION_PATH,
      });
      this.host.onStartPvpBattle();
    });
    this.host.makeLabel(enterBtn.node, '进入战场', 0, 0, 150, 30, 22, p.textPrimary);
  }

  openOpeningRollFromSession(session: PvpSessionConfig) {
    const p = this.host.palette;
    this.host.closeModal(true);
    const { panel } = this.host.openModal('开局判定', 780, 540);
    this.host.setModalName('PvpOpeningRoll');

    const localFaction = pvpFactionOf(session.localPlayer.factionId).name;
    const opponentFaction = pvpFactionOf(session.opponentPlayer.factionId).name;
    this.host.makeLabel(panel, `${pvpParityLabel(session.localPlayer.parity)}：${session.localPlayer.name} / ${localFaction}`,
      -180, 112, 330, 30, 21, p.textPrimary);
    this.host.makeLabel(panel, `${pvpParityLabel(session.opponentPlayer.parity)}：${session.opponentPlayer.name} / ${opponentFaction}`,
      180, 112, 330, 30, 21, p.textPrimary);
    const dieLab = this.host.makeLabel(panel, String(session.openingDie), 0, 8, 120, 110, 86, p.textTitle);
    dieLab.enableOutline = true;
    dieLab.outlineColor = p.textOutline;
    dieLab.outlineWidth = 3;
    this.host.makeLabel(panel, `结果：${session.openingDie}，${pvpParityLabel(session.firstParity)}先手`,
      0, -78, 520, 34, 25, p.textDivider);
    this.host.makeLabel(panel, `${session.firstPlayerName}先行动`, 0, -118, 360, 30, 22, p.textSubtitle);

    const enterBtn = this.host.makeRectButton(panel, 0, -206, 190, 48, p.btnContinue, () => {
      GameSession.startPvpBattle(session);
      this.host.onStartPvpBattle();
    });
    this.host.makeLabel(enterBtn.node, '进入战场', 0, 0, 150, 30, 22, p.textPrimary);
  }
}
