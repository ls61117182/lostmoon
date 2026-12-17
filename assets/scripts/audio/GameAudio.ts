/**
 * 全局音频：BGM + 多路 SFX（与 `MenuProgress` 的 bgmVolume / sfxVolume 同步）。
 * 资源放在 `assets/resources/audio/` 下，路径与扩展名由 Cocos 导入后决定；代码里用无扩展 bundle 路径。
 * 缺文件时仅 warn 一次，不抛异常。
 */

import { AudioClip, AudioSource, Node, director, resources } from 'cc';
import { MenuProgress } from '../core/LevelDB';

/** resources 下相对路径（无扩展名）；放入 ogg/mp3/wav 并刷新资源库后即可播放 */
export const AudioKeys = {
  bgmMenu: 'audio/bgm_menu',
  bgmBattle: 'audio/bgm_battle',
  uiClick: 'audio/ui_click',
  diceRoll: 'audio/dice_roll',
  /** 轻、中型车辆前进 / 后退 / 转向；实际车型由 UnitStats.moveSound 选择，动画结束时停止 */
  tankManeuver: 'audio/tank_move',
  /** 较重车辆独立机动音路径；暂用原坦克移动音效，方便后续替换，动画期间循环播放 */
  tankManeuverHeavy: 'audio/tank_move_heavy',
  /** 炮塔独立转向；循环播放并由炮塔动画结束回调精确停止 */
  turretTraverse: 'audio/tank_turret_rotate',
  cannonFire: 'audio/cannon_fire',
  mgFire: 'audio/mg_fire',
  infantryMove1: 'audio/infantry_move_01',
  infantryMove2: 'audio/infantry_move_02',
  infantryMove3: 'audio/infantry_move_03',
  infantryAttack: 'audio/infantry_attack',
  infantryAntiTankFire: 'audio/infantry_anti_tank_fire',
  sniperFire: 'audio/sniper_fire',
  tankHitRicochet: 'audio/tank_hit_ricochet',
  tankHitPenetration: 'audio/tank_hit_penetration',
  highExplosiveHit: 'audio/high_explosive_hit',
  buildingCollapse: 'audio/building_collapse',
  tankExplosion: 'audio/tank_explosion',
  smokeDeploy: 'audio/smoke_deploy',
  stukaFlyover: 'audio/stuka',
  c47Flyover: 'audio/c47_flyover',
  stukaCannonFire: 'audio/stuka_cannon_fire',
  /** 主炮装填完成（玩家消耗装填骰 / 对子装填手） */
  cannonReload: 'audio/cannon_reload',
  commanderHatchOpen: 'audio/hatch_open',
  commanderHatchClose: 'audio/hatch_close',
} as const;

const clipCache = new Map<string, AudioClip>();
const loadFailed = new Set<string>();
const pendingLoads = new Map<string, Array<(c: AudioClip | null) => void>>();

let rootNode: Node | null = null;
let bgmSource: AudioSource | null = null;
/** 谢尔曼 / 敌坦 平移与转向共用一路，与短音效池分离，便于在动画结束时 `stop()` */
let maneuverSource: AudioSource | null = null;
/** 防止 `getClip` 晚于 `stopTankManeuver` 回调时误开播 */
let maneuverPlayId = 0;
/** 当前正在播放或等待加载的机动音；用于让相邻动画段复用同一次循环播放。 */
let currentManeuverKey: string | null = null;
let turretTraverseSource: AudioSource | null = null;
/** 短转向可能先结束再完成异步加载；代次用于取消迟到的播放回调。 */
let turretTraversePlayId = 0;
/** 斯图卡攻击音效使用独立音源，便于飞行动画结束时精确停止。 */
let stukaAttackSource: AudioSource | null = null;
let stukaAttackPlayId = 0;
let sfxPool: AudioSource[] = [];
let sfxIdx = 0;
let sfxPlayId = 0;
let currentBgmKey: string | null = null;
let initCalled = false;

function getClip(key: string, cb: (c: AudioClip | null) => void, optional = false): void {
  const hit = clipCache.get(key);
  if (hit) {
    cb(hit);
    return;
  }
  if (loadFailed.has(key)) {
    cb(null);
    return;
  }
  if (optional && typeof resources.getInfoWithPath === 'function' && !resources.getInfoWithPath(key, AudioClip)) {
    loadFailed.add(key);
    cb(null);
    return;
  }
  const waiters = pendingLoads.get(key);
  if (waiters) {
    waiters.push(cb);
    return;
  }
  pendingLoads.set(key, [cb]);
  resources.load(key, AudioClip, (err, clip) => {
    const callbacks = pendingLoads.get(key) ?? [];
    pendingLoads.delete(key);
    if (err || !clip) {
      if (!loadFailed.has(key)) {
        if (!optional) console.warn('[GameAudio] load failed:', key, err);
        loadFailed.add(key);
      }
      for (const fn of callbacks) fn(null);
      return;
    }
    clipCache.set(key, clip);
    for (const fn of callbacks) fn(clip);
  });
}

function ensureRoot(): void {
  if (rootNode && rootNode.isValid) return;
  const scene = director.getScene();
  if (!scene) return;

  const root = new Node('GameAudioRoot');
  scene.addChild(root);
  director.addPersistRootNode(root);
  rootNode = root;

  const bgmN = new Node('BGM');
  root.addChild(bgmN);
  bgmSource = bgmN.addComponent(AudioSource);
  bgmSource.loop = true;
  bgmSource.playOnAwake = false;

  const sfxParent = new Node('SFXPool');
  root.addChild(sfxParent);
  for (let i = 0; i < 8; i++) {
    const n = new Node(`Sfx_${i}`);
    sfxParent.addChild(n);
    const a = n.addComponent(AudioSource);
    a.playOnAwake = false;
    a.loop = false;
    sfxPool.push(a);
  }

  const maneuverN = new Node('TankManeuver');
  root.addChild(maneuverN);
  maneuverSource = maneuverN.addComponent(AudioSource);
  maneuverSource.playOnAwake = false;
  maneuverSource.loop = true;

  const turretTraverseN = new Node('TurretTraverse');
  root.addChild(turretTraverseN);
  turretTraverseSource = turretTraverseN.addComponent(AudioSource);
  turretTraverseSource.playOnAwake = false;
  turretTraverseSource.loop = true;

  const stukaAttackN = new Node('StukaAttack');
  root.addChild(stukaAttackN);
  stukaAttackSource = stukaAttackN.addComponent(AudioSource);
  stukaAttackSource.playOnAwake = false;
  stukaAttackSource.loop = false;

  refreshVolumes();
}

function refreshVolumes(): void {
  const s = MenuProgress.load();
  const bgm = s.bgmVolume / 100;
  const sfx = s.sfxVolume / 100;
  if (bgmSource) bgmSource.volume = bgm;
  if (maneuverSource) maneuverSource.volume = sfx;
  if (turretTraverseSource) turretTraverseSource.volume = sfx;
  if (stukaAttackSource) stukaAttackSource.volume = sfx;
  for (const a of sfxPool) a.volume = sfx;
}

function preloadKeys(keys: readonly string[]): void {
  for (const k of keys) {
    if (k === AudioKeys.bgmBattle) continue;
    getClip(k, () => { /* warm cache */ });
  }
}

/** 首次进游戏或进战斗场景时调用；可重复调用（幂等）。 */
export function initGameAudio(): void {
  if (initCalled) {
    ensureRoot();
    return;
  }
  initCalled = true;
  ensureRoot();
  preloadKeys(Object.values(AudioKeys));
}

/** 设置里改音量后调用，立即作用到 AudioSource */
export function onMenuVolumesChanged(): void {
  refreshVolumes();
}

export function playBgm(key: string, optional = false): void {
  ensureRoot();
  if (!bgmSource) return;
  const s = MenuProgress.load();
  bgmSource.volume = s.bgmVolume / 100;
  if (s.bgmVolume <= 0) {
    bgmSource.stop();
    currentBgmKey = null;
    return;
  }
  if (currentBgmKey === key && bgmSource.playing) return;
  getClip(key, (clip) => {
    if (!clip || !bgmSource) return;
    currentBgmKey = key;
    bgmSource.stop();
    bgmSource.clip = clip;
    bgmSource.play();
  }, optional);
}

export function playBgmMenu(): void {
  playBgm(AudioKeys.bgmMenu);
}

export function playBgmBattle(): void {
  playBgm(AudioKeys.bgmBattle, true);
}

export function stopBgm(): void {
  if (bgmSource) {
    bgmSource.stop();
    currentBgmKey = null;
  }
}

/**
 * @param volumeMul 相对当前 SFX 基准（sfxVolume/100）的倍数
 * @param volumeCap 单路音量上限（默认 1）；主炮等可提高到 2～6，避免拉满 SFX 仍被压成「像蚊子叫」
 */
export function playSfxKey(key: string, volumeMul = 1, volumeCap = 1): void {
  ensureRoot();
  const s = MenuProgress.load();
  if (s.sfxVolume <= 0) return;
  const myId = sfxPlayId;
  getClip(key, (clip) => {
    if (myId !== sfxPlayId || !clip || sfxPool.length === 0) return;
    const src = sfxPool[sfxIdx++ % sfxPool.length];
    src.stop();
    src.clip = clip;
    const sfx = MenuProgress.load().sfxVolume / 100;
    src.volume = Math.min(volumeCap, sfx * volumeMul);
    src.play();
  });
}

export function playUiClick(): void {
  playSfxKey(AudioKeys.uiClick);
}

export function playDiceRoll(): void {
  playSfxKey(AudioKeys.diceRoll);
}

/**
 * 开始播放坦克机动音（前进 / 后退 / 转向同一 clip）。
 * 相同 key 已在播放或加载时不会从头重播。
 */
export function startManeuverSound(key?: string | null): void {
  if (!key) return;
  ensureRoot();
  const s = MenuProgress.load();
  if (s.sfxVolume <= 0) return;

  if (currentManeuverKey === key) return;

  currentManeuverKey = key;
  const myId = ++maneuverPlayId;
  getClip(key, (clip) => {
    if (myId !== maneuverPlayId || currentManeuverKey !== key || !clip || !maneuverSource) return;
    refreshVolumes();
    maneuverSource.stop();
    maneuverSource.clip = clip;
    maneuverSource.loop = true;
    maneuverSource.play();
  });
}

export function startTankManeuver(): void {
  startManeuverSound(AudioKeys.tankManeuver);
}

/** 立即停止机动音；场景退出、重开、读档等中断流程使用。 */
export function stopManeuverSound(): void {
  maneuverPlayId++;
  currentManeuverKey = null;
  if (maneuverSource) maneuverSource.stop();
}

/** Start the dedicated looping turret motor cue; the animation must call the paired stop function. */
export function startTurretTraverseSound(): void {
  ensureRoot();
  const s = MenuProgress.load();
  if (s.sfxVolume <= 0) return;
  const myId = ++turretTraversePlayId;
  getClip(AudioKeys.turretTraverse, (clip) => {
    if (myId !== turretTraversePlayId || !clip || !turretTraverseSource) return;
    refreshVolumes();
    turretTraverseSource.stop();
    turretTraverseSource.clip = clip;
    turretTraverseSource.loop = true;
    turretTraverseSource.play();
  });
}

export function stopTurretTraverseSound(): void {
  turretTraversePlayId++;
  if (turretTraverseSource) turretTraverseSource.stop();
}

export function stopBattleSfx(): void {
  sfxPlayId++;
  stopManeuverSound();
  stopTurretTraverseSound();
  stopStukaCannonFire();
  for (const a of sfxPool) a.stop();
}

export function stopTankManeuver(): void {
  stopManeuverSound();
}

/** 主炮开火：在 SFX 基准上再拉高（大 cap 以免顶到 1 后无法再响） */
const CANNON_FIRE_VOL_MUL = 6;
const CANNON_FIRE_VOL_CAP = 4;

export function playConfiguredAttackSound(key?: string | null): void {
  if (!key) return;
  playSfxKey(key, CANNON_FIRE_VOL_MUL, CANNON_FIRE_VOL_CAP);
}

export function playCannonFire(): void {
  playConfiguredAttackSound(AudioKeys.cannonFire);
}

export function playMgFire(): void {
  playSfxKey(AudioKeys.mgFire);
}

const INFANTRY_MOVE_KEYS = [
  AudioKeys.infantryMove1,
  AudioKeys.infantryMove2,
  AudioKeys.infantryMove3,
] as const;

/** Play one randomly selected marching cue whenever a foot unit starts moving. */
export function playInfantryMove(): void {
  const index = Math.floor(Math.random() * INFANTRY_MOVE_KEYS.length);
  playSfxKey(INFANTRY_MOVE_KEYS[index]);
}

/** Three-rifle infantry volley used only when one foot squad attacks another. */
export function playInfantryAttack(): void {
  playSfxKey(AudioKeys.infantryAttack);
}

/** Compact launcher report for bazooka/Panzerschreck-style infantry attacks. */
export function playInfantryAntiTankFire(): void {
  playSfxKey(AudioKeys.infantryAntiTankFire);
}

export function playSniperFire(): void {
  playSfxKey(AudioKeys.sniperFire);
}

export function playTankHitRicochet(): void {
  playSfxKey(AudioKeys.tankHitRicochet, 2.0, 2.0);
}

export function playTankHitPenetration(): void {
  playSfxKey(AudioKeys.tankHitPenetration, 3.0, 3.0);
}

/** 高爆弹命中时与落点爆炸特效同步播放。 */
export function playHighExplosiveHit(): void {
  playSfxKey(AudioKeys.highExplosiveHit);
}

/** 可破坏建筑受损或垮塌时播放。 */
export function playBuildingCollapse(): void {
  playSfxKey(AudioKeys.buildingCollapse);
}

/** 坦克被击毁或殉爆：原素材前 5 秒，去掉开头约 0.62 秒静音以同步击毁瞬间。 */
export function playTankExplosion(): void {
  playSfxKey(AudioKeys.tankExplosion);
}

/** 烟雾升起时播放；素材保留 0～2 秒及 7 秒之后的部分。 */
export function playSmokeDeploy(): void {
  playSfxKey(AudioKeys.smokeDeploy);
}

/** One-shot siren/engine cue for the Stuka flyover presentation. */
export function playStukaFlyover(): void {
  playSfxKey(AudioKeys.stukaFlyover, 1.4, 1.4);
}

/** C-47 flyover: source seconds 28–38 compressed to 6 seconds, preserving pitch and fades. */
export function playC47Flyover(): void {
  playSfxKey(AudioKeys.c47Flyover);
}

/** 斯图卡扫射前播放攻击音效；使用独立音源，由飞行动画负责停止。 */
export function playStukaCannonFire(): void {
  ensureRoot();
  const s = MenuProgress.load();
  if (s.sfxVolume <= 0) return;
  const myId = ++stukaAttackPlayId;
  getClip(AudioKeys.stukaCannonFire, (clip) => {
    if (myId !== stukaAttackPlayId || !clip || !stukaAttackSource) return;
    refreshVolumes();
    stukaAttackSource.stop();
    stukaAttackSource.clip = clip;
    stukaAttackSource.play();
  });
}

/** 停止当前斯图卡攻击音效，并取消尚未完成的异步播放。 */
export function stopStukaCannonFire(): void {
  stukaAttackPlayId++;
  if (stukaAttackSource) stukaAttackSource.stop();
}

/** 装填：相对默认 SFX 约 +150%（2.5×），上限同步放宽 */
export function playCannonReload(): void {
  playSfxKey(AudioKeys.cannonReload, 2.5, 2.5);
}

/** 仅在舱盖状态实际切换时播放；车长阵亡本身不应调用此接口。 */
export function playCommanderHatch(open: boolean): void {
  playSfxKey(open ? AudioKeys.commanderHatchOpen : AudioKeys.commanderHatchClose);
}
