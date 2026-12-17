import { Canvas, Color, Graphics, Node, director } from 'cc';
import { getLang } from '../core/Lang';
import type { SaveData } from '../core/SaveLoad';
import type { ServerProfile } from '../core/AuthService';
import { readActiveSaveRaw } from '../core/SaveSlot';
import { drawMilitaryPanel } from './MilitaryUI';

export type MenuLoginMode = 'online' | 'offline';

export function lerp(a: Color, b: Color, tRatio: number): Color {
  const k = Math.max(0, Math.min(1, tRatio));
  return new Color(
    Math.round(a.r + (b.r - a.r) * k),
    Math.round(a.g + (b.g - a.g) * k),
    Math.round(a.b + (b.b - a.b) * k),
    Math.round(a.a + (b.a - a.a) * k),
  );
}

export function drawFieldPanel(
  g: Graphics,
  w: number,
  h: number,
  fill: Color,
  border: Color,
  accent: Color,
  drawInnerStroke: boolean = true,
  hover: number = 0,
  press: number = 0,
): void {
  drawMilitaryPanel(g, w, h, fill, border, accent, drawInnerStroke, hover, press);
}

/** 沿父节点链向上找第一个挂 Canvas 组件的祖先节点；找不到返回 null。 */
export function findCanvasAncestor(n: Node): Node | null {
  let cur: Node | null = n.parent;
  while (cur) {
    if (cur.getComponent && cur.getComponent(Canvas)) return cur;
    cur = cur.parent;
  }
  return null;
}

/** 在当前场景里递归找第一个挂了 Canvas 组件的节点；H6 reparent 兜底用。 */
export function findFirstCanvasNode(): Node | null {
  const scene = director.getScene();
  if (!scene) return null;
  const stack: Node[] = [scene as unknown as Node];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.getComponent && n.getComponent(Canvas)) return n;
    const kids = n.children || [];
    for (const k of kids) stack.push(k);
  }
  return null;
}

/** 安全读取战斗存档：缺失 / 解析失败都返回 null，不抛 */
export function readSaveSafe(snapshot?: string | null): SaveData | null {
  try {
    const raw = snapshot === undefined ? readActiveSaveRaw() : snapshot;
    if (!raw) return null;
    const save = JSON.parse(raw) as SaveData;
    if (!save?.sherman || typeof save.missionId !== 'string'
      || !Number.isFinite(save.turn) || !Array.isArray(save.enemies)) return null;
    return save;
  } catch (e) {
    console.warn('[Menu] 存档读取失败', e);
    return null;
  }
}

export interface AuthSession {
  mode: MenuLoginMode;
  username: string;
}

export interface AuthAccount {
  username: string;
  password: string;
}

const AUTH_SESSION_KEY = 'lone_sherman_auth_session_v1';
const AUTH_ACCOUNTS_KEY = 'lone_sherman_auth_accounts_v1';
let memoryAuthSession: AuthSession | null = null;
let memoryAuthAccounts: AuthAccount[] = [];

export function getAuthSession(): AuthSession | null {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return memoryAuthSession;
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return memoryAuthSession;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (parsed.mode !== 'online' && parsed.mode !== 'offline') return null;
    return {
      mode: parsed.mode,
      username: typeof parsed.username === 'string' ? parsed.username : '',
    };
  } catch (e) {
    console.warn('[Menu] auth session read failed', e);
    return null;
  }
}

export function setAuthSession(s: AuthSession): void {
  memoryAuthSession = s;
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(s));
  } catch (e) {
    console.warn('[Menu] auth session write failed', e);
  }
}

export function loadAuthAccounts(): AuthAccount[] {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return memoryAuthAccounts;
    const raw = localStorage.getItem(AUTH_ACCOUNTS_KEY);
    if (!raw) return memoryAuthAccounts;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return memoryAuthAccounts;
    return parsed
      .filter((a): a is AuthAccount => !!a && typeof a.username === 'string' && typeof a.password === 'string')
      .map(a => ({ username: a.username, password: a.password }));
  } catch (e) {
    console.warn('[Menu] auth accounts read failed', e);
    return memoryAuthAccounts;
  }
}

export function writeAuthAccounts(accounts: AuthAccount[]): void {
  memoryAuthAccounts = accounts;
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    localStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch (e) {
    console.warn('[Menu] auth accounts write failed', e);
  }
}

export function normalizeAuthName(name: string): string {
  return name.trim().toLowerCase();
}

export function hasAuthAccount(name: string): boolean {
  const key = normalizeAuthName(name);
  return loadAuthAccounts().some(a => normalizeAuthName(a.username) === key);
}

export function verifyAuthAccount(name: string, password: string): boolean {
  const key = normalizeAuthName(name);
  const account = loadAuthAccounts().find(a => normalizeAuthName(a.username) === key);
  return !!account && account.password === password;
}

export function saveAuthAccount(name: string, password: string): void {
  const accounts = loadAuthAccounts();
  accounts.push({ username: name.trim(), password });
  writeAuthAccounts(accounts);
}

export function buildCurrentServerProfile(): ServerProfile {
  return {
    menuState: null,
    settings: null,
  };
}

export function applyServerProfile(profile?: ServerProfile): void {
  void profile;
}

export function serverAuthMessageKey(code?: string): string {
  switch (code) {
    case 'BAD_PASSWORD': return 'auth.error.password';
    case 'ACCOUNT_EXISTS': return 'auth.error.accountExists';
    case 'NETWORK_ERROR': return 'auth.error.network';
    case 'NETWORK_TIMEOUT': return 'auth.error.timeout';
    default: return 'auth.error.server';
  }
}

const AUTH_BASE_ZH: Record<string, string> = {
  'auth.title': '选择游玩模式',
  'auth.subtitle': '进度、存档和设置均保存在本机；可登录账号或直接离线游玩。',
  'auth.login.title': '账号登录',
  'auth.login.desc': '账号仅用于识别本机存档槽，进度不会上传服务器。',
  'auth.username': '账号',
  'auth.password': '密码',
  'auth.username.placeholder': '输入账号',
  'auth.password.placeholder': '输入密码',
  'auth.login.button': '登录并进入',
  'auth.login.ok': '已登录：{name}',
  'auth.error.username': '请输入账号后再登录',
  'auth.error.chooseMode': '请选择登录或离线模式',
  'auth.offline.title': '离线作战',
  'auth.offline.desc': '不连接服务器，直接进入游戏。进度、存档和设置继续保存在本机。',
  'auth.offline.button': '离线进入',
  'auth.offline.ok': '已进入离线模式',
  'auth.badge.none': '未选择模式',
  'auth.badge.online': '账号：{name}',
  'auth.badge.offline': '离线模式',
  'auth.defaultUser': '玩家',
  'auth.error.password': '密码不正确',
  'auth.error.passwordEmpty': '请输入密码',
  'auth.error.passwordConfirm': '两次输入的密码不一致',
  'auth.error.accountExists': '该账号已存在，请返回登录',
  'auth.error.network': '无法连接服务器，请确认 server 已启动',
  'auth.error.timeout': '服务器响应超时',
  'auth.error.server': '服务器错误：{msg}',
  'auth.login.busy': '正在登录...',
  'auth.register.busy': '正在注册...',
  'auth.register.title': '注册账号',
  'auth.register.subtitle': '未找到该账号。你可以直接注册一个新账号，账号名已为你填好，也可以手动修改。',
  'auth.register.confirm': '确认密码',
  'auth.register.confirmPlaceholder': '再次输入密码',
  'auth.register.button': '注册并登录',
  'auth.register.back': '返回登录',
  'auth.register.ok': '注册成功：{name}',
  'auth.register.prefill': '已填入刚才输入的账号：{name}',
};

const AUTH_BASE_EN: Record<string, string> = {
  'auth.title': 'Choose Play Mode',
  'auth.subtitle': 'Progress, saves, and settings stay on this device. Sign in or play offline.',
  'auth.login.title': 'Account Login',
  'auth.login.desc': 'Account mode only selects a local save slot. Progress is not uploaded.',
  'auth.username': 'Account',
  'auth.password': 'Password',
  'auth.username.placeholder': 'Enter account',
  'auth.password.placeholder': 'Enter password',
  'auth.login.button': 'Sign In',
  'auth.login.ok': 'Signed in: {name}',
  'auth.error.username': 'Enter an account first',
  'auth.error.chooseMode': 'Choose login or offline mode',
  'auth.offline.title': 'Offline',
  'auth.offline.desc': 'No server connection. Progress, saves, and settings stay on this device.',
  'auth.offline.button': 'Play Offline',
  'auth.offline.ok': 'Offline mode selected',
  'auth.badge.none': 'No mode selected',
  'auth.badge.online': 'Account: {name}',
  'auth.badge.offline': 'Offline mode',
  'auth.defaultUser': 'Player',
  'auth.error.password': 'Incorrect password',
  'auth.error.passwordEmpty': 'Enter a password',
  'auth.error.passwordConfirm': 'Passwords do not match',
  'auth.error.accountExists': 'This account already exists; return to sign in',
  'auth.error.network': 'Cannot connect to server. Make sure server is running.',
  'auth.error.timeout': 'Server timed out',
  'auth.error.server': 'Server error: {msg}',
  'auth.login.busy': 'Signing in...',
  'auth.register.busy': 'Creating account...',
  'auth.register.title': 'Create Account',
  'auth.register.subtitle': 'Account not found. Create a new account below; the name is prefilled and can be changed.',
  'auth.register.confirm': 'Confirm',
  'auth.register.confirmPlaceholder': 'Enter password again',
  'auth.register.button': 'Create & Sign In',
  'auth.register.back': 'Back',
  'auth.register.ok': 'Account created: {name}',
  'auth.register.prefill': 'Prefilled from your login attempt: {name}',
};

export function authText(key: string, params?: Record<string, string | number>): string {
  const dict = getLang() === 'en' ? AUTH_BASE_EN : AUTH_BASE_ZH;
  let s = dict[key] ?? key;
  if (params) {
    for (const k of Object.keys(params)) {
      s = s.split('{' + k + '}').join(String(params[k]));
    }
  }
  return s;
}
