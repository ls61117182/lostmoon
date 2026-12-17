import type { AttackReport, HighExplosiveReport } from '../core/Combat';
import type { Unit, UnitKind } from '../core/types';
import type { CombatLogEntry, CombatLogI18nEntry, CombatLogParams, CombatLogReplay, CombatLogTone, CombatLogUnitTone } from './BattleSceneTypes';

const COMBAT_LOG_COLOR = {
  good: '#72f08a',
  bad: '#ff6b6b',
  fire: '#ffad4f',
  damage: '#ffd166',
  mobility: '#c89cff',
  neutral: '#e4e9f0',
};

const COMBAT_LOG_UNIT_COLOR: Record<CombatLogUnitTone, string> = {
  player: '#b8ffc8', ally: '#c8e6ff', enemy: '#ffb6cf',
};

const COMBAT_LOG_ALWAYS_GOOD = [
  '灭火', 'Fire suppression', 'fire suppression', 'fire level -1', 'Fire Level -1',
  '着火层数 -1', '击落', 'shot down', 'unharmed', '虚惊', 'False Alarm', 'false alarm',
];
const COMBAT_LOG_ALWAYS_BAD = [
  '任务失败', 'mission failed', 'limit exceeded', '超过上限', '无法攻击', 'Cannot attack',
];
const COMBAT_LOG_CONTEXTUAL_GOOD = [
  '命中击毙', 'Hit and killed', '目标摧毁', 'target destroyed', '击毁', '摧毁', 'Destroyed',
  'destroyed', '阵亡', 'KIA', '击穿', 'penetrated',
];
const COMBAT_LOG_CONTEXTUAL_BAD = [
  '未命中', 'MISS', 'miss', 'Miss', '跳弹', 'Ricochet', 'ricochet',
];
const COMBAT_LOG_FIRE_WORDS = ['着火', '起火', 'On Fire', 'Fire level', 'fire level'];
const COMBAT_LOG_DAMAGE_WORDS = ['受损', 'Damaged', 'damage', '炮塔受损', 'Turret Hit'];
const COMBAT_LOG_MOBILITY_WORDS = ['瘫痪', 'Immobilized'];
const COMBAT_LOG_HIGHLIGHT_WORDS = [
  ...COMBAT_LOG_ALWAYS_GOOD,
  ...COMBAT_LOG_ALWAYS_BAD,
  ...COMBAT_LOG_CONTEXTUAL_GOOD,
  ...COMBAT_LOG_CONTEXTUAL_BAD,
  ...COMBAT_LOG_FIRE_WORDS,
  ...COMBAT_LOG_DAMAGE_WORDS,
  ...COMBAT_LOG_MOBILITY_WORDS,
].sort((a, b) => b.length - a.length);

function combatLogEntryTone(entry: CombatLogEntry, text: string): CombatLogTone {
  if (typeof entry !== 'string') {
    const params = entry.params;
    if (entry.key === 'battleLog.misc.fireSuppress') return 'good';
    if (entry.key === 'battleLog.usCasualtyDefeat') return 'bad';
    if (entry.key === 'battleLog.combatMg') {
      return String(params?.resultKey ?? '').endsWith('.hit') ? 'good' : 'bad';
    }
    if (entry.key.startsWith('battleLog.combat.')) {
      if (params?.actorKey === 'actor.player') return 'good';
      if (params?.actorNameKey) return 'bad';
    }
  }
  if (/^\[AI\]|\[Combat\].*Enemy|\[战斗\].*敌方/.test(text)) return 'bad';
  if (/^\[玩家\]|\[Player\]|\[Combat\].*Player|\[战斗\].*玩家/.test(text)) return 'good';
  return 'neutral';
}

function combatLogPhraseColor(phrase: string, tone: CombatLogTone): string {
  if (COMBAT_LOG_ALWAYS_GOOD.includes(phrase)) return COMBAT_LOG_COLOR.good;
  if (COMBAT_LOG_ALWAYS_BAD.includes(phrase)) return COMBAT_LOG_COLOR.bad;
  if (COMBAT_LOG_FIRE_WORDS.includes(phrase)) return tone === 'good' ? COMBAT_LOG_COLOR.good : COMBAT_LOG_COLOR.fire;
  if (COMBAT_LOG_DAMAGE_WORDS.includes(phrase)) return tone === 'good' ? COMBAT_LOG_COLOR.good : COMBAT_LOG_COLOR.damage;
  if (COMBAT_LOG_MOBILITY_WORDS.includes(phrase)) return tone === 'good' ? COMBAT_LOG_COLOR.good : COMBAT_LOG_COLOR.mobility;
  if (COMBAT_LOG_CONTEXTUAL_BAD.includes(phrase)) return tone === 'bad' ? COMBAT_LOG_COLOR.good : COMBAT_LOG_COLOR.bad;
  if (COMBAT_LOG_CONTEXTUAL_GOOD.includes(phrase)) return tone === 'bad' ? COMBAT_LOG_COLOR.bad : COMBAT_LOG_COLOR.good;
  return COMBAT_LOG_COLOR.neutral;
}

export function escapeCombatLogRichText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function combatLogGlyphWidth(char: string, fontSize: number): number {
  if (/\s/.test(char)) return fontSize * 0.38;
  if (/^[\x00-\x7f]$/.test(char)) {
    if (/[ilI.,'`:;|!]/.test(char)) return fontSize * 0.34;
    if (/[mwMW@#%&]/.test(char)) return fontSize * 0.82;
    return fontSize * 0.62;
  }
  // 当前字体的中文/全角字形（含描边）明显宽于字号，按 1.3em 保守估算。
  return fontSize * 1.3;
}

/**
 * 不使用 Mask（会污染天气粒子的 stencil），而是在 RichText 标记层按可见宽度截断。
 * 截断时补齐 color/u/b 等结束标签，确保后续战报不会继承错误样式。
 */
export function truncateCombatLogRichLine(
  richText: string,
  maxWidth: number,
  fontSize: number,
): { richText: string; visibleWidth: number } {
  let out = '';
  let visibleWidth = 0;
  let i = 0;
  const openTags: string[] = [];
  while (i < richText.length) {
    if (richText[i] === '<') {
      const end = richText.indexOf('>', i);
      if (end < 0) break;
      const token = richText.slice(i, end + 1);
      const close = /^<\/([a-z]+)/i.exec(token);
      const open = /^<([a-z]+)/i.exec(token);
      if (close) {
        const idx = openTags.lastIndexOf(close[1].toLowerCase());
        if (idx >= 0) openTags.splice(idx, 1);
      } else if (open && !token.endsWith('/>')) {
        openTags.push(open[1].toLowerCase());
      }
      out += token;
      i = end + 1;
      continue;
    }
    if (richText[i] === '&') {
      const end = richText.indexOf(';', i);
      if (end > i) {
        const token = richText.slice(i, end + 1);
        const width = combatLogGlyphWidth('&', fontSize);
        if (visibleWidth + width > maxWidth) break;
        out += token;
        visibleWidth += width;
        i = end + 1;
        continue;
      }
    }
    const codePoint = richText.codePointAt(i);
    if (codePoint === undefined) break;
    const char = String.fromCodePoint(codePoint);
    const width = combatLogGlyphWidth(char, fontSize);
    if (visibleWidth + width > maxWidth) break;
    out += char;
    visibleWidth += width;
    i += char.length;
  }
  for (let tagIndex = openTags.length - 1; tagIndex >= 0; tagIndex--) {
    out += `</${openTags[tagIndex]}>`;
  }
  return { richText: out, visibleWidth };
}

function colorCombatLogPhrase(phrase: string, tone: CombatLogTone): string {
  const color = combatLogPhraseColor(phrase, tone);
  return `<color=${color}>${escapeCombatLogRichText(phrase)}</color>`;
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9_]/.test(ch);
}

function combatLogPhraseAt(text: string, phrase: string, index: number): boolean {
  if (!text.startsWith(phrase, index)) return false;
  if (!/^[A-Za-z0-9_ ]+$/.test(phrase)) return true;
  return !isAsciiWordChar(text[index - 1]) && !isAsciiWordChar(text[index + phrase.length]);
}

export function combatLogRichLine(entry: CombatLogEntry, text: string): string {
  const tone = combatLogEntryTone(entry, text);
  let out = '';
  for (let i = 0; i < text.length;) {
    const phrase = COMBAT_LOG_HIGHLIGHT_WORDS.find(w => combatLogPhraseAt(text, w, i));
    if (phrase) {
      out += colorCombatLogPhrase(phrase, tone);
      i += phrase.length;
    } else {
      out += escapeCombatLogRichText(text[i]);
      i += 1;
    }
  }
  return out;
}

export function combatLogIsVisible(entry: CombatLogEntry): boolean {
  if (typeof entry === 'string') return false;
  return entry.key === 'battleLog.playerTurnStart'
    || entry.key === 'battleLog.combatMg'
    || entry.key === 'battleLog.combatMgAI'
    || entry.key === 'battleLog.combat.heResult'
    || entry.key === 'battleLog.usCasualtyCheck'
    || entry.key === 'battleLog.fireCheckResult'
    || entry.key === 'battleLog.turnEndResult'
    || ['battleLog.combat.miss', 'battleLog.combat.ricochet', 'battleLog.combat.directDestroy', 'battleLog.combat.damage']
      .includes(entry.key);
}

type AttackReplay = Extract<CombatLogReplay, { kind: 'attack' }>;

type Translate = (key: string, params?: CombatLogParams) => string;

interface CombatLogLabels {
  translate: Translate;
  unitName: (kind: UnitKind) => string;
  unitTone: (unit: Unit) => CombatLogUnitTone;
  damage: (report: AttackReport) => string;
  highExplosive: (report: HighExplosiveReport) => string;
}

function attackOutcomeText(entry: CombatLogI18nEntry, replay: AttackReplay, labels: CombatLogLabels): string {
  const { report } = replay;
  const { translate } = labels;
  const miss = 'battleLog.combat.resultMiss';
  if (replay.highExplosiveReport) {
    return translate(report.hit && entry.params?.resultKey ? String(entry.params.resultKey) : miss);
  }
  if (replay.mg) {
    return translate(report.hit || replay.secondaryMGReport?.hit === true ? 'battleLog.combatMg.hit' : miss);
  }
  if (!report.hit) return translate(miss);
  return report.penetrated ? labels.damage(report) : translate('dice.panel.outcomeRic');
}

export function formatCombatLogAttack(
  entry: CombatLogI18nEntry, replay: AttackReplay, labels: CombatLogLabels, rich: boolean,
): string {
  const outcomeTone = replay.attackerTone === 'enemy' ? 'bad' : 'good';
  const name = (kind: UnitKind, tone?: CombatLogUnitTone) => {
    const text = labels.unitName(kind);
    if (!rich) return text;
    const safe = escapeCombatLogRichText(text);
    return tone ? `<color=${COMBAT_LOG_UNIT_COLOR[tone]}>${safe}</color>` : safe;
  };
  const result = (text: string) => rich
    ? `<color=${combatLogPhraseColor(text, outcomeTone)}>${escapeCombatLogRichText(text)}</color>`
    : text;
  const attacker = name(replay.attackerKind, replay.attackerTone);
  const target = name(replay.targetKind, replay.targetTone);
  const main = result(attackOutcomeText(entry, replay, labels));
  const report = replay.report;
  const commander = report.hit && report.commanderKilledByHitDoubles
    ? `；${result(labels.translate('battleLog.combat.commanderKia'))}` : '';
  const collateral = replay.highExplosiveCollateral?.map(item => {
    const target = name(item.target.kind, rich ? labels.unitTone(item.target) : undefined);
    const outcome = item.report.hit
      ? labels.highExplosive(item.report)
      : labels.translate('battleLog.combat.resultMiss');
    return `；${target}：${result(outcome)}`;
  }).join('') ?? '';
  const line = `${attacker} → ${target}：${main}${commander}${collateral}`;
  return rich ? `<u>${line}</u>` : line;
}

export function localizeCombatLogEntry(entry: CombatLogEntry, t: Translate): string {
  if (typeof entry === 'string') return entry;
  const params = entry.params;
  if (entry.key === 'battleLog.hatch' && params?.stateKey) {
    return t(entry.key, { state: t(String(params.stateKey)) });
  }
  if (entry.key === 'battleLog.diceRoll' && params) {
    return t(entry.key, {
      dice: params.dice,
      count: params.count,
      phase: t(String(params.phaseKey)),
      terrain: t(String(params.terrainKey)),
      hatch: t(String(params.hatchKey)),
    });
  }
  if (entry.key === 'battleLog.diceAutoEnd' && params?.phaseKey) {
    return t(entry.key, { phase: t(String(params.phaseKey)) });
  }
  if (entry.key === 'battleLog.missionLoaded' && params) {
    return t(entry.key, {
      name: params.nameKey ? t(String(params.nameKey)) : params.name,
      tiles: params.tiles,
      allies: params.allies,
      enemies: params.enemies,
    });
  }
  if (entry.key === 'battleLog.unitArrived' && params) {
    return t(entry.key, {
      unit: t(`unit.name.${params.unitKind}`),
      q: params.q,
      r: params.r,
    });
  }
  if (entry.key === 'battleLog.unitTurnDone' && params) {
    return t(entry.key, {
      unit: t(`unit.name.${params.unitKind}`),
      facing: params.facing,
    });
  }
  if (entry.key === 'battleLog.unitEvacuated' && params) {
    return t(entry.key, {
      unit: t(`unit.name.${params.unitKind}`),
      outcome: t(`battleLog.outcome.${params.outcome}`),
    });
  }
  if (entry.key === 'battleLog.truckExitDefeat' && params) {
    return t(entry.key, { outcome: t(`battleLog.outcome.${params.outcome}`) });
  }
  if (entry.key === 'battleLog.move.turn' && params) {
    return t(entry.key, { dir: params.dir, facing: params.facing });
  }
  if (entry.key === 'battleLog.move.drive' && params) {
    return t(entry.key, {
      action: t(String(params.actionKey)),
      q: params.q,
      r: params.r,
    });
  }
  if (entry.key === 'battleLog.move.doublesDrive' && params) {
    return t(entry.key, { q: params.q, r: params.r });
  }
  if (entry.key === 'battleLog.move.doublesTurn' && params) {
    return t(entry.key, { dir: params.dir, facing: params.facing });
  }
  if (entry.key === 'battleLog.phaseSide' && params) {
    return t(entry.key, {
      turn: params.turn,
      side: t(String(params.sideKey)),
      count: params.count,
    });
  }
  if ((entry.key === 'battleLog.combatMg' || entry.key === 'battleLog.combatMgAI') && params) {
    return t(entry.key, {
      actor: params.actor,
      diceExpr: params.diceExpr,
      need: params.need,
      result: t(String(params.resultKey)),
    });
  }
  if (entry.key === 'battleLog.combat.heResult' && params) {
    return t(entry.key, {
      ...params,
      result: params.resultKey ? t(String(params.resultKey)) : '',
    });
  }
  if (entry.key.startsWith('battleLog.combat.') && params) {
    if (entry.key === 'battleLog.combat.cannotAttack') {
      return t(entry.key, { reason: t(String(params.reasonKey ?? 'attack.reason.unknown')) });
    }
    const actor = params.actorKey
      ? t(String(params.actorKey))
      : params.actorNameKey
        ? t('actor.enemyPrefix', { name: t(String(params.actorNameKey)) })
        : String(params.actorText ?? '');
    const target = params.targetKind ? t(`unit.name.${params.targetKind}`) : '';
    return t(entry.key, {
      actor,
      target,
      d1: params.d1,
      d2: params.d2,
      roll: params.roll,
      need: params.need,
      face: params.faceKey ? t(String(params.faceKey)) : params.face,
      armor: params.armor,
      pen: params.pen,
      penDie: params.penDie,
      penNeed: params.penNeed,
      dmgDie: params.dmgDie,
      effect: params.effectKey ? t(String(params.effectKey)) : String(params.effect ?? ''),
    });
  }
  if (entry.key === 'battleLog.misc.fireSuppress' && params) {
    return t(entry.key, { from: params.from, to: params.to });
  }
  return t(entry.key, params);
}

export function combatLogFireResultText(replay: Extract<CombatLogReplay, { kind: 'fire' }>, t: Translate): string {
  const params = replay.resultParams ?? {};
  if (params.roleKey) {
    return t(replay.resultKey, { ...params, role: t(String(params.roleKey)) });
  }
  return t(replay.resultKey, params);
}


function formatCombatLogBody(entry: CombatLogEntry, labels: CombatLogLabels, rich: boolean): string {
  const t = labels.translate;
  if (typeof entry !== 'string') {
    if (entry.key === 'battleLog.playerTurnStart') {
      const title = t('battleLog.turnDivider', { turn: entry.params?.turn ?? '' });
      return rich ? `<color=#f1d77a><b>${escapeCombatLogRichText(title)}</b></color>` : title;
    }
    const replay = entry.replay;
    if (replay?.kind === 'attack') return formatCombatLogAttack(entry, replay, labels, rich);
    let summary: string | undefined;
    if (replay?.kind === 'turnEnd') {
      summary = t('battleLog.turnEndResult', {
        dice: replay.dice.reduce((sum, die) => sum + die, 0),
        result: t(replay.effectKey),
      });
    } else if (replay?.kind === 'casualty') {
      summary = t('battleLog.usCasualtyDelta', { hits: replay.hits });
    } else if (replay?.kind === 'fire') {
      summary = t('battleLog.fireCheckSummary', { result: combatLogFireResultText(replay, t) });
    }
    if (summary !== undefined) return rich ? `<u>${escapeCombatLogRichText(summary)}</u>` : summary;
  }

  const original = localizeCombatLogEntry(entry, t);
  const plain = original.replace(/^\[[^\]]+\]\s*/, '');
  if (!rich) return plain;
  const highlighted = combatLogRichLine(entry, original);
  const body = plain.length < original.length ? highlighted.replace(/^\[[^<\]]+\]\s*/, '') : highlighted;
  return typeof entry !== 'string' && entry.replay ? `<u>${body}</u>` : body;
}

export function formatCombatLogSummary(entry: CombatLogEntry, labels: CombatLogLabels, rich = false): string {
  const body = formatCombatLogBody(entry, labels, rich);
  if (typeof entry === 'string' || !entry.regionId) return body;
  const region = `[${entry.regionId} · ${entry.regionTurn}]`;
  return rich ? `<color=#b8b092>${escapeCombatLogRichText(region)}</color> ${body}` : `${region} ${body}`;
}
