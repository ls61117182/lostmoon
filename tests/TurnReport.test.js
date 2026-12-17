const { test } = require('node:test');
const assert = require('node:assert/strict');
const methods = require('./helpers/BattleSceneMethods.cjs');
const { TurnReport, reportPage, reportHighlights } = methods.loadProjectTs('../../assets/scripts/core/TurnReport.ts');
const stats = methods.loadProjectTs('../../assets/scripts/core/BattleStatistics.ts');
const { isSameSide } = methods.loadProjectTs('../../assets/scripts/core/types.ts');

function mission() {
  return {
    data: { objective: { type: 'destroy_truck' } },
    sherman: { id: 'player', sideId: 'player', pos: { q: 2, r: 3 }, stats: { crewMembers: [1, 4, 6] },
      crew: { commander: true, driver: true, secondLoader: true },
      campaignCommanderShieldAvailable: true, campaignParalyzedProtectionAvailable: true, hvapAmmoRemaining: 2 },
    enemies: [1, 2].map(q => ({ id: 'truck-' + q, sideId: 'enemy', pos: { q, r: 5 }, kind: 'truck' })),
    battleStatistics: stats.cloneBattleStatistics(),
  };
}

test('a turn retains intermediate changes but only shows the last state per item', () => {
  const m = mission(), book = new TurnReport(m);
  book.observe(1, 'player');
  assert.deepEqual(book.entries, []);
  m.sherman.crew.secondLoader = false;
  m.sherman.fireLevel = 2;
  book.observe(1, 'fireCheck');
  book.observe(1, 'fireCheck');
  m.sherman.fireLevel = 1;
  book.observe(1, 'event', 'battle.turnEndList.effect.mechanical_failure');
  assert.equal(book.entries.length, 3);
  const highlights = reportHighlights(book.entries, 1);
  assert.equal(highlights.length, 2);
  assert.equal(highlights[0].slot, 6);
  assert.equal(highlights[1].value, 1);
  assert.equal(highlights[1].causeKey, 'battle.turnEndList.effect.mechanical_failure');
  m.sherman.pos.q++;
  assert.deepEqual(highlights[0].point, { q: 2, r: 3 });
  assert.deepEqual(reportPage(book.entries, 1, 'status').map(e => e.value), [1, 2]);
  assert.equal(reportPage(book.entries, 2, 'all').length, 0);
});

test('spent charges, reserve, upgrade choice and retained dice each have one entry', () => {
  const m = mission(), book = new TurnReport(m);
  for (let i = 0; i < 2; i++) {
    book.upgrade(1, 'gain', undefined, 'campaignUpgrade.hvap.name');
    book.upgrade(1, 'carry', 3);
    m.sherman.campaignCommanderShieldAvailable = m.sherman.campaignParalyzedProtectionAvailable = false;
    m.sherman.hvapAmmoRemaining = 1;
    book.observe(1, 'enemy');
  }
  book.upgrade(2, 'use', 3);
  assert.deepEqual(book.entries.map(e => e.effect), ['gain', 'carry', 'shield', 'transmission', 'reserve', 'use']);
  assert.equal(reportPage(book.entries, 2, 'upgrade')[0].value, 3);
});

function scene() {
  const Scene = methods(['recordPlayerBattleKill', 'captureBattleSnapshot', 'resetTurnReport', 'reportFocusTurn'], {
    ...stats, isSameSide, isTankUnit: () => false, TurnReport, GameSession: { isPvp: false },
    captureSave: ({ turn }) => ({ turn }),
  });
  const m = mission();
  return Object.assign(new Scene(), { mission: m, missionId: 'sample', phaseDice: [], turn: 1, phase: 'player',
    turnReport: new TurnReport(m), refreshReportStrip() {},
    isOutsidePlayerRegion: u => !!u.remote, isUnitVisible: u => !u.unseen, isHexVisible: p => !p.fog });
}

test('dispatch history survives a reload but the usage marker only follows the active turn', () => {
  const s = scene();
  s.turnReport.upgrade(1, 'adjacentMove', 2);
  s.adjacentMoveUsedTurn = 1;
  const save = JSON.parse(JSON.stringify(s.captureBattleSnapshot(false)));
  assert.equal(save.adjacentMoveUsedTurn, 1);
  s.resetTurnReport(save);
  assert.equal(s.turnReport.entries[0].effect, 'adjacentMove');
  assert.equal(s.turnReport.entries[0].value, 2);
  s.turn++;
  assert.equal(s.captureBattleSnapshot(false).adjacentMoveUsedTurn, undefined);
  s.outcome = 'ongoing';
  assert.equal(s.reportFocusTurn(), 1);
  s.adjacentMoveUsedTurn = 2;
  assert.equal(s.reportFocusTurn(), 2);
});

test('reserve snapshots detach from the live slot and preserve the three contribution events', () => {
  const s = scene();
  s.chosenReserve = {type:'movement',pip:5,rollId:'0-1-attack-6'};
  s.turnReport.upgrade(1,'reserveChosen',5,'battleLog.phase.movement');
  const saved = s.captureBattleSnapshot(false);
  assert.notEqual(saved.chosenReserve, s.chosenReserve);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.chosenReserve)),s.chosenReserve);
  s.chosenReserve = undefined;
  s.turn = 2;
  s.resetTurnReport(saved);
  s.turnReport.upgrade(2,'reserveIn',5,'battleLog.phase.movement');
  s.turnReport.upgrade(2,'reserveSpent',5,'battleLog.phase.movement');
  assert.equal(s.captureBattleSnapshot(false).chosenReserve,undefined);
  assert.deepEqual(Array.from(s.turnReport.entries,e=>e.effect),['reserveChosen','reserveIn','reserveSpent']);
});

test('crew synergy records the original column and single reuse separately across saves', () => {
  const s = scene();
  s.turnReport.upgrade(1,'pairedRefund',3,'battleLog.phase.attack');
  s.pairedRefundUsedTurn = 1;
  const save = JSON.parse(JSON.stringify(s.captureBattleSnapshot(false)));
  assert.equal(save.pairedRefundUsedTurn, 1);
  s.resetTurnReport(save);
  s.turnReport.upgrade(1,'refundSpent',3,'battleLog.phase.attack');
  assert.deepEqual(Array.from(s.turnReport.entries, e=>e.effect), ['pairedRefund','refundSpent']);
  assert.ok(s.turnReport.entries.every(e => e.nameKey === 'battleLog.phase.attack' && e.value === 3));
  s.turn++;
  assert.equal(s.captureBattleSnapshot(false).pairedRefundUsedTurn, undefined);
});

test('visible ally contributions and player results are separate, replay and filters cannot alter statistics', () => {
  const s = scene(), m = s.mission, [first, second] = m.enemies;
  const ally = { id: 'other', sideId: 'player' };
  first.destroyed = true;
  s.recordPlayerBattleKill(ally, first);
  s.recordPlayerBattleKill(ally, first);
  second.destroyed = true;
  s.recordPlayerBattleKill(m.sherman, second);
  s.recordPlayerBattleKill(m.sherman, second);
  const entries = s.turnReport.entries;
  assert.equal(reportPage(entries, 1, 'ally').length, 1);
  assert.equal(reportPage(entries, 1, 'player').length, 1);
  assert.equal(reportPage(entries, 1, 'mission').length, 3); // Two progress changes and evacuation unlocked.
  const evac = reportPage(entries, 1, 'mission').find(e => e.row.template.key === 'evacFromMark');
  assert.equal(evac.row.state, 'active');
  assert.deepEqual(evac.point, second.pos);
  assert.deepEqual(m.battleStatistics.killsByKind, { truck: 1 });
  const before = JSON.stringify([m, entries]);
  s.combatLogReplayOpen = true;
  s.recordPlayerBattleKill(m.sherman, first);
  for (let i = 0; i < 5; i++) {
    reportHighlights(entries, 1);
    reportPage(entries, 1, 'mission');
    reportPage(entries, 1, 'all');
  }
  assert.equal(JSON.stringify([m, entries]), before);
});

test('hidden and remote actions leave only public progress with no actor, ID or location', () => {
  for (const hidden of ['unseen', 'remote', 'fog', 'remoteTarget']) {
    const s = scene(), target = s.mission.enemies[0];
    const ally = { id: 'other', sideId: 'player', remote: hidden === 'remote', unseen: hidden === 'unseen' };
    target.pos.fog = hidden === 'fog';
    target.remote = hidden === 'remoteTarget';
    target.destroyed = true;
    s.recordPlayerBattleKill(ally, target);
    ally.remote = ally.unseen = target.pos.fog = target.remote = false;
    s.recordPlayerBattleKill(ally, target);
    const rows = reportPage(s.turnReport.entries, 1, 'all');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, 'objective');
    assert.equal(rows[0].type, 'mission');
    assert.equal(rows[0].point, undefined);
    assert.equal(rows[0].targetId, undefined);
    assert.doesNotMatch(JSON.stringify(rows), /truck-1|other/);
  }
});

test('save, restore, retry, legacy and new missions rebase without duplicating or retaining future events', () => {
  const s = scene(), target = s.mission.enemies[0];
  target.destroyed = true;
  s.recordPlayerBattleKill(s.mission.sherman, target);
  const save = JSON.parse(JSON.stringify(s.captureBattleSnapshot(false)));
  s.turnReport.upgrade(2, 'carry', 4);
  s.resetTurnReport(save);
  s.recordPlayerBattleKill(s.mission.sherman, target);
  assert.equal(s.turnReport.entries.length, 2);
  assert.equal(reportPage(s.turnReport.entries, 2, 'all').length, 0);
  s.turnReport.upgrade(2, 'carry', 1);
  assert.equal(save.turnReport.length, 2);
  s.resetTurnReport({ turn: 3 });
  s.turnReport.observe(3, 'player');
  assert.equal(s.captureBattleSnapshot(false).turnReport, undefined);
  s.resetTurnReport();
  assert.deepEqual(s.turnReport.entries, []);
});
