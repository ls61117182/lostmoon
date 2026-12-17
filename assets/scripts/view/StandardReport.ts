import { Color, Label, Node } from 'cc';
import { getLang, t } from '../core/Lang';
import { campaignUpgradeDefinition } from '../core/CampaignUpgrade';
import { comparePractice, type PracticeResult } from '../core/PracticeScore';
import { openings, roadOpening } from '../core/RoadOpening';
import { roadText, type StageResult, type StandardRun } from '../core/StandardCampaign';
import { bindBattleModalButtonLabel, createBattleModalLabel, createBattleRectButton } from './BattleModalControls';
import { MILITARY_UI as ui } from './MilitaryUI';

const gold = new Color(232, 198, 124);
const lexicon: Record<string, [string, string]> = {
  reach: ['抵达','Reach'], hold: ['坚守','Hold'], evac: ['撤离','Exit'],
  coordination: ['协调','Coordination'], initiative: ['指挥','Initiative'],
  maneuver: ['灵活机动','Maneuver'], terrain: ['地形适应','Terrain sense'],
  lost: ['阵亡','lost'], returned: ['归队','returned'], left: ['离队','left'], joined: ['补入','joined'],
  trained: ['专精','trained'], veteran: ['老兵','veteran'], elite: ['王牌','elite'], shield: ['车长护盾','Shield'],
  transmission: ['强化传动','Transmission'], carry: ['留骰','Carry'], use: ['用骰','Use'],
  adjacentMove: ['灵活调度','Dispatch'], pairedRefund: ['默契车组','Synergy'], refundSpent: ['使用返还骰','Refund used'],
  reserveChosen: ['预留','Reserve'], reserveIn: ['带入','Brought in'], reserveSpent: ['使用预留骰','Reserve used'],
  save: ['保留物资','Saved'], drill: ['临时训练','Drill'], extended: ['强化训练','Extended drill'],
};

export function mountStandardReport(panel: Node, run: StandardRun, seed: number, last: StageResult,
  result: string, abandon?: () => void) {
  const en = getLang() === 'en';
  const rows = [...run.stages, last];
  let index = rows.length - 1;
  let body: Node;
  const word = (key: string) => lexicon[key]?.[Number(en)] ?? key;
  const render = () => {
    if (body) { body.active = false; body.destroy(); }
    body = new Node('CampaignPages'); body.layer = panel.layer; panel.addChild(body);
    const line = (s: string, y: number, color = ui.text, size = 19, x = 0, w = 974) => {
      const label = createBattleModalLabel(body, s, x, y, w, 34, size, color);
      label.enableWrapText = false; label.overflow = Label.Overflow.SHRINK;
    };
    const button = (s: string, x: number, y: number, w: number, active: boolean, fn: () => void) => {
      const node = createBattleRectButton(body, x, y, w, 50, active ? ui.selected : ui.button, fn).node;
      const l = createBattleModalLabel(node, s, 0, 0, w - 8, 42, 18, active ? gold : ui.text);
      l.enableWrapText = false; l.overflow = Label.Overflow.SHRINK;
      bindBattleModalButtonLabel(l, fn);
    };
    const turns = rows.reduce((n, r) => n + r.turns, 0), stars = rows.reduce((n, r) => n + r.stars, 0);
    line(result + '   ·   ' + turns + (en ? ' turns' : ' 回合') + '   ·   ' + stars + '★   ·   ' +
      roadOpening(run.opening)[en ? 'en' : 'zh'] + '   ·   ' + (en ? 'Seed ' : '种子 ') + seed, 218, gold, 22);
    rows.forEach((r, i) => button((i + 1) + ' · ' + roadText(r.id, en), (i - (rows.length - 1) / 2) * 200,
      152, 192, i === index, () => { index = i; render(); }));
    const row = rows[index];
    line(roadText(row.id, en, true), 91, gold, 21);
    const flags = row.goals.map((goal, i) => (goal.bonus ? (en ? 'Optional ' : '次 ') : (en ? 'Main ' : '主 ')) +
      word(goal.kind) + 'ABCD'[i] + (goal.turn ? (en ? ' T' : ' 第') + goal.turn + (en ? '' : '回合') : ' —')).join('    ');
    line((en ? 'Stage ' : '本战 ') + row.turns + (en ? ' turns   ·   ' : ' 回合   ·   ') +
      flags + '    ·    ' + row.stars + '★' + (row.continued ? (en ? ' · Stayed' : ' · 选择继续') : ''), 48);
    line((en ? 'Personal kills ' : '个人击毁 ') + row.personal + (en ? '    ·    Observed allied kills ' : '    ·    已确认友军击毁 ') +
      row.allied + (row.protectedAlly == null ? '' : row.protectedAlly ? (en ? '   ·   Rescue complete' : '   ·   救援完成')
        : (en ? '   ·   Rescue incomplete' : '   ·   救援未完成')), 7);
    const effects = [...new Set(row.effects)].map(k => word(k) + ' ×' + row.effects.filter(e => e === k).length);
    if (row.extraDice) effects.unshift((en ? 'Extra dice +' : '额外行动骰 +') + row.extraDice);
    line((en ? 'New upgrade · ' : '新增强化 · ') + (row.upgrade ? t(campaignUpgradeDefinition(row.upgrade).nameKey) : '—')
      + (en ? '     Recorded effects · ' : '     触发记录 · ') + (effects.join(' / ') || '—'), -35, gold);
    line(row.camp ? (en ? 'Camp · ' : '整备 · ') + (row.camp === 'veteran' ? (en ? 'Veteran replacement' : '老兵补员') : word(row.camp))
      + (en ? '    Supplies left ' : '    出发剩余物资 ') + row.supplies : (en ? 'No camp' : '未整备'), -76);
    const changes = row.crew.map(c => c.name[en ? 'en' : 'zh'] + ' · ' + word(c.change));
    const split = Math.ceil(changes.length / 2);
    line(changes.slice(0, split).join('    ') || (en ? 'No crew changes' : '人员无变化'), -121);
    line(changes.slice(split).join('    '), -157);
    line(en ? `Menu exits ${run.pauses}   ·   Resumes ${run.resumes}   ·   Retries ${run.retries}   ·   Turns exclude retried attempts`
      : `返回菜单 ${run.pauses} 次    ·    继续 ${run.resumes} 次    ·    重试 ${run.retries} 次    ·    总回合不含已重试的尝试`, -230, ui.muted, 17,
      abandon ? -100 : 0, abandon ? 740 : 974);
    if (abandon) button(en ? 'Abandon…' : '放弃战役…', 382, -230, 188, false, abandon);
  };
  render();
}

export function mountPracticeReport(panel: Node, result: PracticeResult) {
  const en = getLang() === 'en';
  const { crew, score, records } = result;
  const gold = new Color(236, 199, 115);
  const cell = (value: string, x: number, y: number, width: number, color = ui.text, size = 20) => {
    const label = createBattleModalLabel(panel, value, x, y, width, 34, size, color);
    label.enableWrapText = false;
    label.overflow = Label.Overflow.SHRINK;
  };
  const notes = {
    first: ['首次通关', 'First clear'], better: ['刷新车组纪录', 'New crew best'],
    behind: ['未超过最佳成绩', 'Best retained'], equal: ['追平车组纪录', 'Tied best'],
    defeat: ['挑战失败，保留原纪录', 'Defeat · Best retained'],
    unavailable: ['本地成绩不可用', 'Local records unavailable'],
  };
  const name = roadOpening(crew)[en ? 'en' : 'zh'];
  cell(name + '   ·   ' + notes[result.status][Number(en)], 0, 211, 860, gold, 25);
  cell((en ? 'This run   ' : '本局   ') + score.stars + ' ★     ·     ' + score.losses +
    (en ? ' lost     ·     ' : ' 人阵亡     ·     ') + score.turns + (en ? ' turns' : ' 回合'), 0, 164, 860);
  const xs = [-374, -151, 82, 219, 360];
  const widths = [88, 330, 116, 130, 130];
  const row = (values: string[], y: number, color: Color) =>
    values.forEach((value,i) => cell(value, xs[i], y, widths[i], color));
  row(en ? ['Rank','Crew','Stars','Lost','Turns'] : ['排名','车组最佳成绩','星数','阵亡','回合'], 105, ui.muted);
  const sorted = [...openings].sort((a,b) => {
    const left = records[a.id], right = records[b.id];
    return left && right ? comparePractice(left,right) : Number(!!right) - Number(!!left);
  });
  let rank = 0;
  sorted.forEach((item,i) => {
    const best = records[item.id], last = i && records[sorted[i-1].id];
    if (best && (!last || comparePractice(last,best))) rank = i + 1;
    const active = item.id === crew;
    const title = (active ? '◆  ' : '') + (en ? item.en : item.zh);
    row(best ? [String(rank), title, best.stars + ' ★', String(best.losses), String(best.turns)]
      : ['—',title,'—','—','—'], 57 - i * 47, active ? gold : best ? ui.text : ui.muted);
  });
  cell(en ? 'Wins only · Most stars, then fewest losses, then fewest turns.'
    : '仅记录胜局。星数优先，同星时阵亡更少者优先，再比较通关回合。', 0, -250, 872, ui.muted, 18);
}
