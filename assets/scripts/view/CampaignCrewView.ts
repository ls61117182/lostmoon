import { Color, Graphics, HorizontalTextAlignment, Label, Node, Rect, resources, Size, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import { getLang, t } from '../core/Lang';
import { readPracticeRecords } from '../core/PracticeScore';
import { roadChallenges, type RoadChallenge } from '../core/StandardCampaign';
import { openings, previewOpening, roadOpening, type TrainingFocus, type OpeningId } from '../core/RoadOpening';
import { campCost, replacementCost, type campOffer, type CampChoice } from '../core/CampaignCrew';
import { memberLevel, trainingOptions, type CampaignMember, type CrewArchive, type CrewMemory, type Specialty, type TrainingChoices } from '../core/CampaignCrew';
import { bindBattleModalButtonLabel, createBattleModalLabel, createBattleRectButton } from './BattleModalControls';
import { MILITARY_UI as ui } from './MilitaryUI';

const amber = new Color(234, 198, 130);
const red = new Color(230, 140, 125);
const green = new Color(177, 213, 164);
const frames: SpriteFrame[] = [];

export function crewName(m: CampaignMember): string { return m.name[getLang()]; }
function shortName(m: CampaignMember): string { return crewName(m).split(/[ ·]/).pop()!; }
function role(m: CampaignMember) {
  return m.duties.filter(n => !(m.slot === 6 && n === 3)).map(n => t('crew.role.' + n)).join(' / ');
}

const specialties = {
  coordination: ['协调', 'Coordination', '每关首回合杂项骰 +1', '每关前 2 回合杂项骰 +1', 'Turn 1: +1 misc die', 'Turns 1–2: +1 misc die'],
  initiative: ['指挥', 'Initiative', '每关首回合移动骰 +1', '每关前 2 回合移动骰 +1', 'Turn 1: +1 move die', 'Turns 1–2: +1 move die'],
  maneuver: ['灵活机动', 'Maneuver', '移动骰 2 可改为前进', '移动骰 2、3 可改为前进', 'Advance on a move 2', 'Advance on a move 2 or 3'],
  terrain: ['地形适应', 'Terrain sense', '林地、泥地移动骰 +1', '林地、泥地、田野移动骰 +1', '+1 move die in forest or mud', '+1 in forest, mud or fields'],
};
function specialtyName(id: Specialty) { return specialties[id][getLang() === 'en' ? 1 : 0]; }
function specialtyRule(id: Specialty, elite: boolean) {
  return specialties[id][(getLang() === 'en' ? 4 : 2) + Number(elite)];
}
export function crewRank(m: CampaignMember) {
  return t('unit.level.' + memberLevel(m)) + (m.specialty ? ' · ' + specialtyName(m.specialty) : '');
}

export function showCrewPortrait(sprite: Sprite, member: CampaignMember, original = false): void {
  const id = member.portrait;
  const paint = () => {
    if (!sprite.isValid) return;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frames[id];
    sprite.color = original || member.alive ? Color.WHITE : new Color(156, 151, 144);
  };
  if (frames[id]?.isValid) { paint(); return; }
  resources.load('textures/ui/campaign_crew_portraits/texture', Texture2D, (err, texture) => {
    if (err || !texture || !sprite.isValid) return;
    if (!frames[id]?.isValid) {
      const w = texture.width / 4, h = texture.height / 3;
      const size = Math.floor(Math.min(w, h)) - 4;
      const frame = new SpriteFrame();
      frame.reset({ texture, rect: new Rect(Math.round(id % 4 * w) + 2,
        Math.round(Math.floor(id / 4) * h) + 2, size, size), originalSize: new Size(size, size) });
      frame.packable = false;
      frames[id] = frame;
    }
    paint();
  });
}

function portrait(parent: Node, m: CampaignMember, x: number, y: number, size: number, original = false) {
  const n = new Node('Portrait-' + m.id);
  n.layer = parent.layer;
  parent.addChild(n);
  n.addComponent(UITransform).setContentSize(size, size);
  n.setPosition(x, y);
  showCrewPortrait(n.addComponent(Sprite), m, original);
}

function text(parent: Node, value: string, x: number, y: number, w: number, size = 18, color = ui.text, left = false) {
  const l = createBattleModalLabel(parent, value, left ? x + w / 2 : x, y, w, size + 10, size, color);
  l.enableWrapText = false;
  l.overflow = Label.Overflow.SHRINK;
  if (left) l.horizontalAlign = HorizontalTextAlignment.LEFT;
  return l;
}

function button(parent: Node, title: string, x: number, y: number, w: number, onClick: () => void, selected = false) {
  const b = createBattleRectButton(parent, x, y, w, 38, selected ? ui.selected : ui.button, onClick);
  bindBattleModalButtonLabel(text(b.node, title, 0, 0, w - 12, 18, selected ? amber : ui.text), onClick);
}

function stageLine(book: CrewArchive) {
  const last = book.members.filter(m => m.history.some(e => e.stage === book.stage - 1 && e.kind === 'lost'));
  const back = book.members.find(m => m.history.some(e => e.stage === book.stage && e.kind === 'returned'));
  if (back) return t('crewBook.rejoined', { name: shortName(back) });
  const promoted = book.members.filter(m => m.assigned && m.history.some(e => e.stage === book.stage - 1 && e.promotion));
  if (promoted.length) return getLang() === 'en' ? promoted.length + ' promoted · View crew' : '上战晋升 ' + promoted.length + ' 人 · 查看档案';
  if (book.stage === book.since) return t('crewBook.team', { n: book.members.filter(m => m.alive && m.assigned).length });
  if (!last.length) return t('crewBook.unchangedStage');
  return last.length > 1 ? t('crewBook.last', { n: last.length }) : t('crewBook.lastLoss', { name: shortName(last[0]) });
}

/** Only draft choices here. The battle commits them with the upgrade and checkpoint. */
export function mountCrewTraining(panel: Node, book: CrewArchive, accept: (choice: TrainingChoices) => void, cancel: () => void,
  offer?: ReturnType<typeof campOffer>) {
  const en = getLang() === 'en';
  const learners = book.members.filter(m => trainingOptions(m).length);
  const vacancies = book.members.filter(m => m.assigned && !m.alive);
  const returned = book.members.find(m => m.history.some(h => h.stage === book.stage && h.kind === 'returned'));
  const draft: TrainingChoices = { picks: {} };
  const roster = !!(learners.length || vacancies.length || returned);
  let atCamp = !roster;
  let body: Node;
  const render = () => {
    if (body) { body.active = false; body.destroy(); }
    body = new Node('TrainingOptions');
    body.layer = panel.layer;
    panel.addChild(body);
    if (atCamp && offer) {
      const old = vacancies.find(m => m.id === draft.replaceId);
      const current = draft.camp ?? 'save';
      const supplied = book.background === 'support' && book.stage === 2;
      const fee = old ? replacementCost(book) : 0;
      const remaining = offer.available - fee - campCost[current];
      text(body, en ? 'Field camp  ·  Stage ' + book.stage : '第 ' + book.stage + ' 战前  ·  临时训练营', 0, 211, 900, 24, amber);
      text(body, en ? `${supplied ? 'Logistics' : 'Saved'} ${offer.saved}   +   Mission 1   +   Optional ${offer.stars}      |      Supplies ${offer.available}`
        : `${supplied ? '后勤补给' : '结余'} ${offer.saved}   +   主任务 1   +   次要目标 ${offer.stars}      |      可用物资 ${offer.available}`, 0, 166, 910, 20);
      const rows: [CampChoice, string, string][] = [
        ['drill', en ? 'Short drill' : '临时训练', en ? '+1 misc die on turn 1, subject to cap' : '本战第 1 回合杂项骰 +1，受骰池上限限制'],
        ['extended', en ? 'Extended drill' : '强化训练', en ? '+1 misc die on turns 1 and 2, subject to cap' : '本战前 2 回合杂项骰各 +1，受骰池上限限制'],
        ['veteran', en ? 'Veteran' : '老兵补员', old ? role(old) + (en ? ' · Veteran on duty grants +1 misc die on turn 2 this stage' : ' · 换为老兵，本战第 2 回合仍在岗时杂项骰 +1')
          : vacancies.length ? (en ? 'Select a vacancy on the previous page' : '请先返回上一页选择补员岗位') : (en ? 'All posts filled' : '当前满员，无需补充')],
        ['save', en ? 'Keep supplies' : '保留物资', book.stage === (book.campaignLength ?? 3) ? (en ? 'Final stage. Unused supplies expire after it.' : '本次为最终战，剩余物资战役结束后清空')
          : (en ? 'Carry supplies to the next camp' : '本次不消费，物资留到下一次整备')],
      ];
      rows.forEach(([key, name, hint], i) => {
        const cost = campCost[key], enough = cost + fee <= offer.available;
        const enabled = enough && (key !== 'veteran' || !!old);
        const y = 105 - i * 55;
        button(body, (key === current ? '✓ ' : '') + name + '  ·  ' + cost, -303, y, 252,
          () => { if (enabled) { draft.camp = key; render(); } }, key === current);
        text(body, (enough ? '' : en ? 'Not enough · ' : '物资不足 · ') + hint, -146, y, 580, 18, enabled ? ui.text : ui.muted, true);
      });
      const count = book.members.filter(m => m.assigned).length;
      const ready = count - vacancies.length + Number(!!old);
      const post = old ? '   ·   ' + role(old) + ' ' + t(current === 'veteran' ? 'unit.level.veteran' : 'unit.level.recruit') : '';
      text(body, (en ? 'Deploy ' : '出发时在岗 ') + ready + '/' + count + post, 0, -127, 900, 19);
      text(body, (fee ? (en ? 'Replacement 1   ·   ' : '补员 1   ·   ') : '') + (en ? 'Training ' : '训练消耗 ') + campCost[current] + (en ? '   ·   Remaining ' : '   ·   剩余物资 ') + remaining, 0, -175, 900, 22, green);
      button(body, en ? 'Back' : '返回', -160, -251, 260, () => {
        if (!roster) return cancel();
        atCamp = false; draft.camp = 'save'; render();
      });
      button(body, en ? 'Deploy' : '确认出发', 160, -251, 260, () => accept(draft), true);
      return;
    }
    text(body, returned ? (en ? 'Medical kit · ' + crewName(returned) + ' returned with previous training'
      : '应急医疗包 · ' + crewName(returned) + ' 已归队，保留原有等级和专精')
      : book.background === 'regular' ? (en ? 'The trainee advances after survival. Replacements train normally.' : '重点培养只对选定的原乘员生效，补员按正常速度成长。')
      : book.background ? roadOpening(book.background)[en ? 'en' : 'zh'] + '   ·   ' + roadOpening(book.background).cost[en ? 1 : 0]
      : (en ? 'Survive one victory for Veteran, two for Elite. Specialties stay with the person.'
        : '存活通关 1 次晋升老兵，2 次晋升王牌。专精跟随本人，王牌自动增强。'), 0, 214, 904, 19, amber);
    learners.forEach((m, i) => {
      const y = 127 - 131 * i;
      portrait(body, m, -414, y, 74);
      text(body, crewName(m), -363, y + 14, 170, 20, ui.text, true);
      text(body, role(m) + ' · ' + crewRank(m), -363, y - 14, 170, 16, amber, true);
      trainingOptions(m).forEach((option, j) => {
        const x = -24 + j * 324, active = draft.picks[m.id] === option;
        const choose = () => { draft.picks[m.id] = option; render(); };
        const card = createBattleRectButton(body, x, y, 308, 114, active ? ui.selected : ui.button, choose);
        card.node.name = 'Train_' + option;
        const row = (value: string, dy: number, size: number, color: Color) =>
          bindBattleModalButtonLabel(text(card.node, value, 0, dy, 290, size, color), choose);
        row((active ? '✓ ' : '') + specialtyName(option), 31, 21, active ? amber : ui.text);
        row(t('unit.level.veteran') + ' · ' + specialtyRule(option, false), 0, 16, ui.text);
        row(t('unit.level.elite') + ' · ' + specialtyRule(option, true), -30, 16, amber);
      });
    });
    if (vacancies.length) {
      const y = learners.length === 2 ? -103 : learners.length ? -4 : 94;
      text(body, en ? 'One recruit may fill a vacancy. A replacement starts fresh and ends the original assignment.'
        : '本关可补 1 人。新兵从零开始，原成员离队后无法再用医疗包恢复。', 0, y, 916, 18, amber);
      const options = [undefined, ...vacancies];
      const w = Math.min(205, 924 / options.length);
      options.forEach((m, i) => button(body, m ? role(m) : en ? 'Leave vacant' : '保留空缺',
        (i - (options.length - 1) / 2) * w, y - 45, w - 8,
        () => { draft.replaceId = m?.id; render(); }, draft.replaceId === m?.id));
      const old = vacancies.find(m => m.id === draft.replaceId);
      text(body, old ? crewName(old) + (en ? ' → New recruit' : ' → 由新兵接替') + (replacementCost(book) ? (en ? '  ·  1 supply' : '  ·  消耗 1 物资') : '')
        : (en ? 'No replacement this stage' : '本关暂不补员'), 0, y - 85, 900, 17, ui.text);
    } else text(body, en ? 'Choose one specialty per person. Choices last for this campaign.'
      : '每人选择一项，确认后本战役内不能改选。', 0, -149, 880, 18, ui.muted);
    const ready = learners.every(m => !!draft.picks[m.id]);
    button(body, en ? 'Back' : '返回强化', -160, -251, 260, cancel);
    const next = offer ? (en ? 'Field camp' : '前往训练营') : (en ? 'Deploy' : '确认出发');
    button(body, ready ? next : (en ? 'Choose specialties' : '请先选齐专精'),
      160, -251, 260, () => {
        if (!ready) return;
        if (!offer) return accept(draft);
        atCamp = true; render();
      }, ready);
  };
  render();
}

/** Fit the existing choice panel without introducing another mandatory modal. */
/** Keep the candidate roster isolated from the live crew until deployment. */
export function mountOpeningRoster(panel: Node, book: CrewArchive, seed: number, best: number,
  accept: (id: OpeningId, focus: TrainingFocus) => void, challenge?: RoadChallenge) {
  const practice = challenge && roadChallenges[challenge];
  const records = challenge && readPracticeRecords(challenge);
  let focus: TrainingFocus = 1;
  const en = getLang() === 'en';
  let body: Node;
  const render = (id: OpeningId) => {
    if (body) { body.active = false; body.destroy(); }
    const current = roadOpening(id);
    const available = current.cleared <= best;
    const draft = previewOpening(book, id, seed, focus, !!practice);
    body = new Node('OpeningRoster');
    body.layer = panel.layer;
    panel.addChild(body);
    const page = body;
    text(body, practice ? (en ? practice.en : practice.zh) + '   /   #' + seed : en ? 'WESTERN ROAD    /    01     SELECT CREW' : '西线长路    /    01     选择车组', -544, 281, 820, 32, amber, true);
    text(body, practice ? (en ? 'Practice · No save' : '单局练习 · 不存档') : en ? '02    Equipment   ›' : '02    选择强化   ›', 414, 281, 254, 19, ui.muted);
    const rules = body.addComponent(Graphics);
    rules.strokeColor = new Color(132, 121, 78, 195);
    rules.lineWidth = 1;
    for (const y of [236, -221]) { rules.moveTo(-545, y); rules.lineTo(545, y); }
    rules.moveTo(-218, 210); rules.lineTo(-218, -193);
    rules.stroke();
    openings.forEach((item, i) => {
      const active = item.id === id, locked = item.cleared > best;
      const choose = () => { if (body === page && !active) render(item.id); };
      const tab = createBattleRectButton(body, -393, 177 - i * 68, 302, 56, active ? ui.selected : ui.button, choose);
      tab.node.name = 'Background_' + item.id;
      const tint = active ? amber : locked ? ui.muted : ui.text;
      const label = text(tab.node, en ? item.en : item.zh, -133, 0, 192, 19, tint, true);
      bindBattleModalButtonLabel(label, choose);
      const tag = locked ? (en ? 'Clear ' + item.cleared : '第' + item.cleared + '战后') : active ? '◆' : '›';
      bindBattleModalButtonLabel(text(tab.node, tag, 100, 0, 86, 16, tint), choose);
    });
    text(body, en ? current.en : current.zh, -178, 179, practice ? 325 : 715, 32, amber, true);
    if (practice) {
      const best = records?.[id];
      const line = !records ? (en ? 'Records unavailable' : '本地成绩不可用')
        : !best ? (en ? 'No clear yet' : '该车组尚未通关')
        : (en ? 'Best  ' : '最佳  ') + best.stars + ' ★  ·  ' + best.losses + (en ? ' lost  ·  ' : ' 人阵亡  ·  ') + best.turns + (en ? ' turns' : ' 回合');
      text(body, line, 349, 179, 378, 18, best ? amber : ui.muted);
    }
    const simulated = practice && id === 'regular';
    const benefit = simulated ? (en ? 'Your trainee starts this exercise at Elite rank.' : '重点培养对象以王牌身份参加本次练习') : current.benefit[en ? 1 : 0];
    const note = simulated ? (en ? 'Select the commander or driver. Others start as veterans.' : '点击车长或驾驶员选择培养对象，其他乘员均为老兵') : current.cost[en ? 1 : 0];
    text(body, benefit, -178, 124, 715, 22, green, true);
    text(body, note, -178, 82, 715, 20, ui.text, true);
    const team = draft.members.filter(m => m.assigned);
    team.forEach((m, i) => {
      const x = 181 + (i - (team.length - 1) / 2) * 145;
      const slot = m.slot;
      if (id === 'regular' && (slot === 1 || slot === 4)) {
        const selected = focus === slot;
        const choose = () => {
          if (body !== page || selected) return;
          focus = slot;
          render(id);
        };
        const target = createBattleRectButton(body, x, -80, 136, 244, selected ? ui.selected : ui.button, choose);
        target.node.name = 'Focus_' + slot;
        portrait(target.node, m, 0, 59, 100);
        text(target.node, shortName(m), 0, -15, 128, 19);
        text(target.node, role(m), 0, -46, 128, 16, ui.text);
        text(target.node, crewRank(m), 0, -76, 128, 16, selected ? amber : ui.text);
        const title = selected ? (en ? '✓ Trainee' : '✓ 重点培养') : (en ? 'Select' : '选为重点');
        bindBattleModalButtonLabel(text(target.node, title, 0, -104, 128, 16, selected ? amber : ui.text), choose);
        return;
      }
      portrait(body, m, x, -21, 100);
      text(body, shortName(m), x, -95, 140, 19);
      text(body, role(m), x, -126, 138, 16, ui.muted);
      text(body, crewRank(m), x, -161, 138, 17, memberLevel(m) === 'recruit' ? ui.text : amber);
    });
    if (practice) {
      text(body, practice.task[en ? 1 : 0], -540, -253, 750, 20, amber, true);
      text(body, en ? 'Simulated one victory · Select upgrades and train before departure.'
        : '按全员存活通过一战预演，选择强化后可整备。', -540, -292, 750, 17, ui.text, true);
    } else text(body, available ? (en ? 'Your crew is locked for this campaign once confirmed.' : '确认后，本次战役将沿用该车组背景。')
      : (en ? 'Clear stage ' + current.cleared + ' to unlock this crew.' : '通过第 ' + current.cleared + ' 战后解锁该车组。'),
      -540, -274, 740, 20, available ? ui.text : amber, true);
    button(body, available ? (en ? 'Confirm crew   ›' : '确认车组，选择强化   ›') : (en ? 'Locked' : '尚未解锁'),
      388, -274, 308, () => { if (available && body === page) accept(id, focus); }, available);
  };
  render('regular');
}

export function mountCrewBriefing(panel: Node, footer: Node, book: CrewArchive, open: (slot?: number) => void,
  header?: { x: number; buttonY: number; width: number; height: number; infoY: number }) {
  const members = book.members.filter(m => m.assigned);
  if (header) {
    const { x, buttonY, width, height, infoY } = header;
    const files = createBattleRectButton(panel, x, buttonY, width, height, ui.button, () => open());
    files.node.name = 'RoadCrewFiles';
    bindBattleModalButtonLabel(text(files.node, t('crewBook.open'), 0, 0, width - 12, 20), () => open());
    text(panel, stageLine(book), x, infoY, width, 17);
  } else {
    button(panel, t('crewBook.open'), -415, 290, 228, () => open());
    text(panel, stageLine(book), -415, 249, 253, 17, amber);
  }
  members.forEach((m, i) => {
    const x = 54 + (i - (members.length - 1) / 2) * 62;
    const n = new Node('Briefing-' + m.slot);
    n.layer = footer.layer;
    n.addComponent(UITransform).setContentSize(62, 78);
    n.setPosition(x, 0);
    footer.addChild(n);
    portrait(n, m, 0, 10, 46);
    text(n, shortName(m), 0, -25, 60, 15, m.alive ? ui.text : red);
    n.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
      e.propagationStopped = true; open(m.slot);
    });
  });
}

export function crewStageResult(member: CampaignMember, stage: number) {
  if (!member.alive) return t(member.history.some(e => e.stage === stage && e.kind === 'lost')
    ? 'status.val.crewDead' : 'crewBook.priorLoss');
  if (member.history.some(e => e.stage === stage && e.kind === 'returned')) return t('crewBook.restored');
  return t('crewBook.active');
}

function when(e: CrewMemory) {
  return t('crewBook.stage', { n: e.stage }) + (e.turn ? ' · ' + t('crewBook.turn', { n: e.turn }) : '');
}
function what(e: CrewMemory, m: CampaignMember) {
  const en = getLang() === 'en';
  if (e.kind === 'trained' && m.specialty) return (en ? 'Specialty · ' : '专精 · ') + specialtyName(m.specialty);
  if (e.kind === 'joined') return t('crewBook.joined', { n: e.stage }) + ' · ' + t('unit.level.' + (m.initialLevel ?? 'recruit'));
  if (e.promotion) return t('crewBook.completed') + (en ? ' · Promoted to ' : ' · 晋升') + t('unit.level.' + e.promotion);
  const cause = e.causeKey ? t(e.causeKey) : e.source ? t('report.source.' + e.source) : '';
  return t('crewBook.' + e.kind) + (cause && e.kind !== 'returned' ? '  ·  ' + cause : '');
}

export function mountCrewFiles(panel: Node, book: CrewArchive, slot: number | undefined, ended: boolean) {
  let selected = book.members.find(m => m.assigned && m.slot === slot) ?? book.members.find(m => m.assigned) ?? book.members[0];
  let overview = ended && slot === undefined;
  let page = 0;
  let body: Node;
  const render = () => {
    if (body) { body.active = false; body.destroy(); }
    body = new Node('CrewPages'); body.layer = panel.layer; panel.addChild(body);
    const tab = (compare: boolean) => { overview = compare; page = 0; render(); };
    if (book.background) {
      const en = getLang() === 'en';
      const bg = roadOpening(book.background);
      text(body, bg[en ? 'en' : 'zh'], -335, 207, 230, 19, amber);
    }
    button(body, t('crewBook.list'), -104, 207, 196, () => tab(false), !overview);
    button(body, t('crewBook.review'), 104, 207, 196, () => tab(true), overview);
    const camp = book.camps?.find(c => c.stage === book.stage);
    if (camp) {
      const en = getLang() === 'en';
      const name = en ? { save: 'Saved', veteran: 'Veteran', drill: 'Short drill', extended: 'Extended drill' }
        : { save: '保留', veteran: '老兵补员', drill: '临时训练', extended: '强化训练' };
      text(body, name[camp.choice] + (en ? ' · Supplies ' : ' · 物资 ') + camp.remaining, -341, 207, 240, 17, amber);
    }
    const g = body.addComponent(Graphics);
    const line = (x: number, y: number, u: number, v: number) => {
      g.strokeColor = ui.border; g.lineWidth = 1; g.moveTo(x, y); g.lineTo(u, v); g.stroke();
    };
    const pager = (pages: number, x: number) => {
      if (pages < 2) return;
      if (page > 0) button(body, '‹', x - 88, -249, 53, () => { page--; render(); });
      text(body, (page + 1) + ' / ' + pages, x, -249, 95, 17, ui.muted);
      if (page + 1 < pages) button(body, '›', x + 88, -249, 53, () => { page++; render(); });
    };
    if (overview) {
      const start = book.members.filter(m => book.initial.includes(m.id));
      const current = book.members.filter(m => m.assigned && m.alive).sort((a,b) => a.slot - b.slot);
      const slots = [...new Set([...start, ...current].map(m => m.slot))].sort((a,b) => a - b);
      const changes = book.members.flatMap(m => m.history.filter(e =>
        e.kind !== 'completed' || e.promotion).map(e => ({ m, e })))
        .sort((a, b) => a.e.order - b.e.order);
      [start, current].forEach((members, col) => {
        const x = -455 + col * 290;
        text(body, col ? t(ended ? 'crewBook.final' : 'crewBook.now') : book.since === 1
          ? t('crewBook.start') : t('crewBook.startLate', { n: book.since }), x, 149, 255, 20, amber, true);
        line(x, 126, x + 253, 126);
        if (!members.length) text(body, t('crewBook.none'), x, 92, 250, 17, ui.muted, true);
        members.forEach(m => {
          const y = 91 - slots.indexOf(m.slot) * 61;
          const hit = new Node('Record-' + m.id);
          hit.layer = body.layer;
          hit.addComponent(UITransform).setContentSize(250, 56);
          hit.setPosition(x + 125, y);
          body.addChild(hit);
          hit.on(Node.EventType.TOUCH_END, () => { selected = m; tab(false); });
          portrait(body, m, x + 22, y, 44, col === 0);
          text(body, crewName(m), x + 58, y + 10, 200, 18, ui.text, true);
          text(body, role(m) + ' · ' + (col ? crewRank(m) : t('unit.level.' + (m.initialLevel ?? 'recruit'))), x + 58, y - 12, 200, 15, ui.muted, true);
        });
      });
      text(body, getLang() === 'en' ? 'Select a name for the service record' : '点击名单中的姓名查看个人经历', -180, -249, 524, 16, ui.muted);
      text(body, t('crewBook.changes'), 132, 149, 303, 20, amber, true);
      line(132, 126, 450, 126);
      if (!changes.length) text(body, t('crewBook.unchanged'), 132, 92, 310, 17, ui.muted, true);
      changes.slice(page * 5, page * 5 + 5).forEach(({ m, e }, i) => {
        const y = 92 - i * 65;
        text(body, when(e) + '  ·  ' + crewName(m), 132, y + 10, 313, 17, ui.text, true);
        text(body, what(e, m), 132, y - 13, 313, 16, e.kind === 'lost' || e.kind === 'left' ? red : green, true);
      });
      pager(Math.ceil(changes.length / 5), 285);
      return;
    }
    if (!selected) return;
    const m = selected;
    const roster = book.members.filter(person => person.assigned).sort((a,b) => a.slot - b.slot);
    roster.forEach((person, i) => {
      const choose = () => { selected = person; page = 0; render(); };
      const b = createBattleRectButton(body, -303, 134 - i * 72, 316, 66, person === m ? ui.selected : ui.button, choose);
      portrait(b.node, person, -123, 0, 52);
      text(b.node, crewName(person), -84, 11, 227, 19, person.alive ? ui.text : red, true);
      text(b.node, role(person) + ' · ' + crewRank(person), -84, -13, 227, 15, ui.muted, true);
    });
    portrait(body, m, -41, 90, 146);
    text(body, crewName(m), 55, 141, 385, 27, amber, true);
    text(body, role(m) + (m.growth === 'fast' ? (getLang() === 'en' ? ' · Trainee' : ' · 重点培养') : '') + '  ·  ' + (m.assigned ? crewStageResult(m, book.stage) : t('crewBook.left')), 55, 104, 385, 19, m.alive && m.assigned ? green : red, true);
    text(body, t(book.since > 1 && m.joined === book.since ? 'crewBook.since' : 'crewBook.joined', { n: m.joined })
      + '   ·   ' + t('crewBook.count', { n: m.served.length }), 55, 64, 386, 18, ui.text, true);
    text(body, crewRank(m) + (m.specialty ? ' · ' + specialtyRule(m.specialty, memberLevel(m) === 'elite') : ''),
      55, 27, 386, 17, amber, true);
    text(body, t('crewBook.events'), -114, -18, 510, 18, amber, true);
    line(-114, -39, 444, -39);
    const history = m.history.slice().reverse();
    if (!history.length) text(body, t(book.since > 1 ? 'crewBook.since' : 'crewBook.first', { n: book.since }),
      -114, -72, 545, 18, ui.muted, true);
    history.slice(page * 4, page * 4 + 4).forEach((e, i) => {
      text(body, when(e), -114, -67 - 42 * i, 174, 16, ui.muted, true);
      text(body, what(e, m), 70, -67 - 42 * i, 372, 17, e.kind === 'lost' ? red : ui.text, true);
    });
    pager(Math.ceil(history.length / 4), 155);
  };
  render();
}
