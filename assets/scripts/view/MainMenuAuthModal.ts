import { Color, EditBox, Graphics, HorizontalTextAlignment, Label, Node, UITransform } from 'cc';
import { loginServer, registerServer } from '../core/AuthService';
import type { MainMenuButtonRefs } from './MainMenuPvpFlow';
import {
  applyServerProfile,
  authText,
  buildCurrentServerProfile,
  drawFieldPanel,
  serverAuthMessageKey,
  setAuthSession,
} from './MainMenuUtils';

export interface MainMenuAuthPalette {
  textTitle: Color;
  textPrimary: Color;
  textSubtitle: Color;
  textDisabled: Color;
  textOutline: Color;
  modalPanelBorder: Color;
  authCardBg: Color;
  authCardActive: Color;
  authPrimary: Color;
  authOffline: Color;
  authHint: Color;
}

export interface MainMenuAuthHost {
  layer: number;
  palette: MainMenuAuthPalette;
  openModal: (title: string, width: number, height: number) => { panel: Node; contentY: number };
  closeModal: (immediate?: boolean) => void;
  setModalName: (name: string) => void;
  setAuthStatusLabel: (label: Label) => void;
  setAuthStatus: (text: string, good: boolean) => void;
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
  refreshAuthBadge: () => void;
  refreshContinueButton: () => void;
  refreshLevelButtons: () => void;
  scheduleOnce: (cb: () => void, delay: number) => void;
}

export function openMainMenuLoginGate(host: MainMenuAuthHost) {
  const p = host.palette;
  host.closeModal(true);
  const panelW = 860;
  const panelH = 510;
  const { panel, contentY } = host.openModal(authText('auth.title'), panelW, panelH);
  host.setModalName('AuthGate');

  const intro = host.makeLabel(panel, authText('auth.subtitle'), 0, contentY - 4, panelW - 120, 30, 18, p.authHint);
  intro.horizontalAlign = HorizontalTextAlignment.CENTER;

  const cardY = -10;
  buildLoginCard(host, panel, -218, cardY);
  buildOfflineCard(host, panel, 218, cardY);

  host.setAuthStatusLabel(
    host.makeLabel(panel, '', 0, -panelH / 2 + 34, panelW - 120, 26, 17, p.textDisabled),
  );
}

function buildLoginCard(host: MainMenuAuthHost, panel: Node, x: number, y: number) {
  const p = host.palette;
  const cardW = 360;
  const cardH = 310;
  const card = new Node('LoginCard');
  card.layer = host.layer;
  card.addComponent(UITransform).setContentSize(cardW, cardH);
  card.setPosition(x, y, 0);
  const g = card.addComponent(Graphics);
  drawFieldPanel(g, cardW, cardH, p.authCardActive, p.modalPanelBorder, p.textTitle);
  panel.addChild(card);

  const title = host.makeLabel(card, authText('auth.login.title'), 0, 112, cardW - 40, 34, 25, p.textTitle);
  title.enableOutline = true;
  title.outlineColor = p.textOutline;
  title.outlineWidth = 2;
  host.makeLabel(card, authText('auth.login.desc'), 0, 76, cardW - 52, 42, 16, p.authHint);

  const userLab = host.makeLabel(card, authText('auth.username'), -118, 28, 92, 24, 16, p.textSubtitle);
  userLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  const username = host.makeInputField(card, 54, 28, 220, 38, authText('auth.username.placeholder'), false);
  const passLab = host.makeLabel(card, authText('auth.password'), -118, -32, 92, 24, 16, p.textSubtitle);
  passLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  const password = host.makeInputField(card, 54, -32, 220, 38, authText('auth.password.placeholder'), true);

  const loginBtn = host.makeRectButton(card, 0, -104, 250, 46, p.authPrimary, async () => {
    const name = username.string.trim();
    if (!name) {
      host.setAuthStatus(authText('auth.error.username'), false);
      return;
    }
    host.setAuthStatus(authText('auth.login.busy'), true);
    const result = await loginServer(name, password.string);
    if (!result.ok && result.code === 'ACCOUNT_NOT_FOUND') {
      openMainMenuRegisterGate(host, name);
      return;
    }
    if (!result.ok) {
      host.setAuthStatus(authText(serverAuthMessageKey(result.code), { msg: result.message ?? '' }), false);
      return;
    }
    const displayName = result.username || name;
    setAuthSession({ mode: 'online', username: displayName });
    applyServerProfile(result.profile);
    host.setAuthStatus(authText('auth.login.ok', { name: displayName }), true);
    host.refreshAuthBadge();
    host.refreshContinueButton();
    host.refreshLevelButtons();
    host.scheduleOnce(() => host.closeModal(), 0.35);
  });
  host.makeLabel(loginBtn.node, authText('auth.login.button'), 0, 0, 250, 46, 19, p.textPrimary);
}

export function openMainMenuRegisterGate(host: MainMenuAuthHost, prefillName: string) {
  const p = host.palette;
  host.closeModal(true);
  const panelW = 620;
  const panelH = 460;
  const { panel, contentY } = host.openModal(authText('auth.register.title'), panelW, panelH);
  host.setModalName('AuthGate');

  const intro = host.makeLabel(panel, authText('auth.register.subtitle'), 0, contentY - 4, panelW - 100, 44, 18, p.authHint);
  intro.overflow = Label.Overflow.RESIZE_HEIGHT;
  intro.enableWrapText = true;
  intro.lineHeight = 24;

  const formY = 64;
  const labelX = -210;
  const inputX = 58;
  const nameLab = host.makeLabel(panel, authText('auth.username'), labelX, formY, 90, 24, 17, p.textSubtitle);
  nameLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  const username = host.makeInputField(panel, inputX, formY, 290, 40, authText('auth.username.placeholder'), false, prefillName);

  const passLab = host.makeLabel(panel, authText('auth.password'), labelX, formY - 62, 90, 24, 17, p.textSubtitle);
  passLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  const password = host.makeInputField(panel, inputX, formY - 62, 290, 40, authText('auth.password.placeholder'), true);

  const confirmLab = host.makeLabel(panel, authText('auth.register.confirm'), labelX, formY - 124, 90, 24, 17, p.textSubtitle);
  confirmLab.horizontalAlign = HorizontalTextAlignment.LEFT;
  const confirm = host.makeInputField(panel, inputX, formY - 124, 290, 40, authText('auth.register.confirmPlaceholder'), true);

  const registerBtn = host.makeRectButton(panel, -76, -156, 220, 46, p.authPrimary, async () => {
    const name = username.string.trim();
    if (!name) {
      host.setAuthStatus(authText('auth.error.username'), false);
      return;
    }
    if (!password.string) {
      host.setAuthStatus(authText('auth.error.passwordEmpty'), false);
      return;
    }
    if (password.string !== confirm.string) {
      host.setAuthStatus(authText('auth.error.passwordConfirm'), false);
      return;
    }
    host.setAuthStatus(authText('auth.register.busy'), true);
    const result = await registerServer(name, password.string, buildCurrentServerProfile());
    if (!result.ok) {
      host.setAuthStatus(authText(serverAuthMessageKey(result.code), { msg: result.message ?? '' }), false);
      return;
    }
    const displayName = result.username || name;
    setAuthSession({ mode: 'online', username: displayName });
    applyServerProfile(result.profile);
    host.setAuthStatus(authText('auth.register.ok', { name: displayName }), true);
    host.refreshAuthBadge();
    host.refreshContinueButton();
    host.refreshLevelButtons();
    host.scheduleOnce(() => host.closeModal(), 0.35);
  });
  host.makeLabel(registerBtn.node, authText('auth.register.button'), 0, 0, 220, 46, 19, p.textPrimary);

  const backBtn = host.makeRectButton(panel, 170, -156, 160, 46, p.authOffline, () => openMainMenuLoginGate(host));
  host.makeLabel(backBtn.node, authText('auth.register.back'), 0, 0, 160, 46, 18, p.textPrimary);

  host.setAuthStatusLabel(
    host.makeLabel(panel, authText('auth.register.prefill', { name: prefillName }), 0, -panelH / 2 + 34, panelW - 100, 26, 17, p.textDisabled),
  );
}

function buildOfflineCard(host: MainMenuAuthHost, panel: Node, x: number, y: number) {
  const p = host.palette;
  const cardW = 360;
  const cardH = 310;
  const card = new Node('OfflineCard');
  card.layer = host.layer;
  card.addComponent(UITransform).setContentSize(cardW, cardH);
  card.setPosition(x, y, 0);
  const g = card.addComponent(Graphics);
  drawFieldPanel(g, cardW, cardH, p.authCardBg, p.modalPanelBorder, p.textTitle);
  panel.addChild(card);

  const title = host.makeLabel(card, authText('auth.offline.title'), 0, 112, cardW - 40, 34, 25, p.textTitle);
  title.enableOutline = true;
  title.outlineColor = p.textOutline;
  title.outlineWidth = 2;
  const desc = host.makeLabel(card, authText('auth.offline.desc'), 0, 42, cardW - 56, 118, 17, p.authHint);
  desc.overflow = Label.Overflow.RESIZE_HEIGHT;
  desc.enableWrapText = true;
  desc.lineHeight = 24;

  const offlineBtn = host.makeRectButton(card, 0, -104, 250, 46, p.authOffline, () => {
    setAuthSession({ mode: 'offline', username: '' });
    host.setAuthStatus(authText('auth.offline.ok'), true);
    host.refreshAuthBadge();
    host.refreshContinueButton();
    host.scheduleOnce(() => host.closeModal(), 0.25);
  });
  host.makeLabel(offlineBtn.node, authText('auth.offline.button'), 0, 0, 250, 46, 19, p.textPrimary);
}
