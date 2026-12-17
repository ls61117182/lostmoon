const { test } = require('node:test');
const assert = require('node:assert/strict');
const methods = require('./helpers/BattleSceneMethods.cjs');
const load = name => methods.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const crew = load('CampaignCrew');
const { enterCrewStage, copyCrewArchive, assignedMember, completeCrewStage, recordCrewMemory } = crew;
const { TurnReport } = load('TurnReport');
const { createTankCrew } = load('types');
const { reviveFirstCampaignCrewMember } = load('CampaignUpgrade');
const { RNG } = load('Dice');

function fixture(slots = [1, 2, 3, 4, 5], assignments = {}) {
  const stats = { crewMembers: slots, crewRoleAssignments: assignments };
  const sherman = { stats, pos: { q: 1, r: 2 }, crew: createTankCrew(stats) };
  return { sherman, data: { objective: { type: 'exit_from_edge' } } };
}
function report(mission, book) {
  return new TurnReport(mission, [], e => recordCrewMemory(book, e));
}

test('actual members and extra duties produce one identity per person, without rolling gameplay dice', () => {
  const unit = fixture([1, 4], { gunner: [1], loader: [1] }).sherman;
  const before = JSON.stringify(unit), dice = new RNG(7431);
  const book = enterCrewStage(unit, 1, dice.getState());
  assert.equal(book.members.length, 2);
  assert.deepEqual(book.members[0].duties, [1, 2, 3]);
  assert.deepEqual(book.members[1].duties, [4]);
  assert.deepEqual(enterCrewStage(unit, 1, 7431), book);
  assert.equal(JSON.stringify(unit), before);
  assert.equal(dice.getState(), 7431);
});

test('six distinct people include both loaders, and medical recovery skips absent physical slots', () => {
  const m = fixture([1, 2, 3, 4, 5, 6], { loader: [3, 6] });
  const book = enterCrewStage(m.sherman, 1, 23);
  for (const key of ['id', 'portrait']) assert.equal(new Set(book.members.map(x => x[key])).size, 6);
  assert.equal(new Set(book.members.map(x => x.name.en)).size, 6);
  assert.equal(new Set(book.members.map(x => x.name.zh)).size, 6);
  assert.deepEqual(assignedMember(book, 6).duties, [6, 3]);
  const reduced = fixture([1, 3, 4, 6], { gunner: [1] });
  const start = enterCrewStage(reduced.sherman, 1, 23);
  reduced.sherman.crew.secondLoader = false;
  const damaged = enterCrewStage(reduced.sherman, 2, 0, start);
  assert.equal(reviveFirstCampaignCrewMember(reduced.sherman), 'secondLoader');
  const recovered = enterCrewStage(reduced.sherman, 3, 0, damaged);
  const loader = assignedMember(recovered, 6);
  assert.equal(loader.id, assignedMember(start, 6).id);
  assert.deepEqual(loader.served, [1, 3]);
  assert.deepEqual(loader.history.map(h => h.kind), ['lost', 'returned']);
});

test('settled losses, medical kit, shield and stage completion occur once, in actual order', () => {
  const m = fixture();
  const a = enterCrewStage(m.sherman, 1, 9876);
  const first = report(m, a);
  const driver = assignedMember(a, 4);
  m.sherman.crew.driver = false;
  first.observe(3, 'fireCheck');
  first.observe(3, 'fireCheck');
  assert.deepEqual(first.entries[0].memberName, driver.name);
  completeCrewStage(a, 4); completeCrewStage(a, 4);
  const b = enterCrewStage(m.sherman, 2, 0, a);
  m.sherman.campaignCommanderShieldAvailable = true;
  const second = report(m, b);
  assert.equal(reviveFirstCampaignCrewMember(m.sherman), 'driver');
  second.observe(1, 'player');
  m.sherman.campaignCommanderShieldAvailable = false;
  second.observe(1, 'event', 'battle.turnEndList.effect.sniper');
  m.sherman.crew.commander = false;
  second.observe(1, 'enemy');
  completeCrewStage(b, 5);
  assert.equal(reviveFirstCampaignCrewMember(m.sherman), 'commander');
  const c = enterCrewStage(m.sherman, 3, 1, b);
  completeCrewStage(c, 7);
  const commander = assignedMember(c, 1), survivor = assignedMember(c, 4);
  assert.deepEqual(commander.history.map(e => e.kind), ['completed', 'shield', 'lost', 'returned', 'completed']);
  assert.ok(survivor.history[1].order < commander.history[2].order);
  assert.deepEqual(survivor.served, [1, 2, 3]);
  assert.deepEqual(survivor.name, driver.name);
  assert.equal(survivor.portrait, driver.portrait);
  assert.equal(survivor.id, driver.id);
  assert.deepEqual(c.initial, a.initial);
  assert.equal(driver.history.length, 1);
});

test('snapshots detach history, continuation and retry restore it, restart and old saves start clean', () => {
  const Scene = methods(['captureBattleSnapshot', 'resetTurnReport'], { ...crew, TurnReport,
    GameSession: { isPvp: false, gameMode: 'hardcore' }, captureSave: () => ({ missionId: 'test' }) });
  const s = Object.assign(new Scene(), { mission: fixture(), campaignRuntime: {}, playtestSetupSeed: 623,
    activeCampaignSegmentIndex: 0, phaseDice: [], refreshReportStrip() {}, hashStringToSeed: () => 71 });
  s.resetTurnReport();
  const checkpoint = s.captureBattleSnapshot();
  s.mission.sherman.crew.driver = false;
  s.turnReport.observe(4, 'enemy');
  const save = JSON.parse(JSON.stringify(s.captureBattleSnapshot()));
  s.resetTurnReport(save);
  s.turnReport.observe(4, 'enemy');
  assert.deepEqual(JSON.parse(JSON.stringify(s.campaignCrew)), save.campaignCrew);
  s.mission.sherman.crew.driver = true;
  s.resetTurnReport(checkpoint);
  assert.equal(assignedMember(s.campaignCrew, 4).history.length, 0);
  assert.deepEqual(assignedMember(s.campaignCrew, 4).served, [1]);
  s.activeCampaignSegmentIndex = 2;
  s.resetTurnReport({ missionId: 'legacy' });
  assert.equal(s.campaignCrew.since, 3);
  assert.deepEqual(s.campaignCrew.members[0].served, [3]);
  s.activeCampaignSegmentIndex = 0;
  s.resetTurnReport();
  assert.equal(s.campaignCrew.since, 1);
  assert.ok(s.campaignCrew.members.every(m => m.history.length === 0));
  s.campaignRuntime = null;
  s.resetTurnReport();
  assert.equal(s.captureBattleSnapshot().campaignCrew, undefined);
});

test('a genuinely new assignment gets a new ID, without rewriting the original roster', () => {
  const start = enterCrewStage(fixture().sherman, 1, 613);
  const fewer = enterCrewStage(fixture([1, 3, 4, 5]).sherman, 2, 0, start);
  const later = enterCrewStage(fixture().sherman, 3, 0, fewer);
  assert.notEqual(assignedMember(start, 2).id, assignedMember(later, 2).id);
  assert.equal(assignedMember(later, 2).joined, 3);
  assert.equal(later.members[1].history[0].kind, 'left');
  assert.deepEqual(later.initial, start.initial);
  const restored = copyCrewArchive(later);
  restored.members[0].served.pop();
  assert.deepEqual(later.members[0].served, [1, 2, 3]);
});

test('one credit per survived stage, no extra skill for an overlapping duty', () => {
  const m = fixture([1, 2, 3, 4, 5], { driver: [1, 4] });
  const first = enterCrewStage(m.sherman, 1, 52);
  const commander = assignedMember(first, 1);
  assert.equal(crew.memberLevel(commander), 'recruit');
  assert.deepEqual(crew.trainingOptions(commander), []);
  const report1 = report(m, first);
  for (let i = 1; i <= 20; i++) report1.observe(i, 'player');
  assert.equal(crew.memberLevel(commander), 'recruit');
  completeCrewStage(first, 21);
  completeCrewStage(first, 22);
  assert.deepEqual(crew.trainingOptions(commander), ['coordination', 'initiative']);
  assert.deepEqual(crew.trainingOptions(assignedMember(first, 4)), ['maneuver', 'terrain']);
  assert.deepEqual(crew.trainingOptions(assignedMember(first, 2)), []);
  const second = enterCrewStage(m.sherman, 2, 52, first);
  crew.trainCrew(second, m.sherman, { picks: { [commander.id]: 'terrain' } });
  assert.equal(assignedMember(second, 1).specialty, undefined);
  crew.trainCrew(second, m.sherman, { picks: { [commander.id]: 'initiative' } });
  crew.trainCrew(second, m.sherman, { picks: { [commander.id]: 'coordination' } });
  assert.equal(assignedMember(second, 1).specialty, 'initiative');
  completeCrewStage(second, 6);
  assert.deepEqual(assignedMember(second, 1).history.map(h => h.promotion ?? h.kind), ['veteran', 'trained', 'elite']);
  assert.equal(crew.memberLevel(commander), 'veteran');
  assert.equal(commander.specialty, undefined);
});

test('training adjusts real dice pools by phase and terrain before normal caps', () => {
  const { actionDicePool } = load('ActionDice');
  for (const pick of ['coordination', 'initiative']) {
    const { sherman: unit } = fixture();
    const first = enterCrewStage(unit, 1, 123);
    completeCrewStage(first, 5);
    const second = enterCrewStage(unit, 2, 123, first);
    crew.trainCrew(second, unit, { picks: { [assignedMember(second, 1).id]: pick, [assignedMember(second, 4).id]: 'terrain' } });
    const delta = (stage, turn, subPhase, terrain, occupiedTerrains) => {
      const opts = { crew: unit.crew, terrain, occupiedTerrains, subPhase, hardcore: true, mobility: 3 };
      return actionDicePool({ ...opts, crewBonusForTerrain: (t, phase) => crew.crewPoolBonus(stage, unit, turn, t, phase) })
        - actionDicePool(opts);
    };
    assert.equal(delta(second, 1, 'movement', 'road'), +(pick === 'initiative'));
    assert.equal(delta(second, 1, 'misc', 'road'), +(pick === 'coordination'));
    assert.equal(delta(second, 2, 'misc', 'road'), 0);
    assert.equal(delta(second, 1, 'attack', 'mud'), 0);
    assert.equal(delta(second, 2, 'movement', 'mud'), 1);
    assert.equal(delta(second, 2, 'movement', 'forest'), 1);
    assert.equal(delta(second, 2, 'movement', 'field'), 0);
    completeCrewStage(second, 7);
    const third = enterCrewStage(unit, 3, 123, second);
    assert.equal(delta(third, 2, 'movement', 'field'), 1 + +(pick === 'initiative'));
    assert.equal(delta(third, 2, 'misc', 'field'), +(pick === 'coordination'));
    assert.equal(delta(third, 3, 'movement', 'road'), 0);
    unit.crew.driver = unit.crew.commander = false;
    assert.equal(delta(third, 1, 'movement', 'mud'), 0);
    assert.equal(delta(third, 1, 'misc', 'road'), 0);
  }
});

test('a medical return keeps the driver and a replacement retires the original permanently', () => {
  const m = fixture(), unit = m.sherman;
  const first = enterCrewStage(unit, 1, 31);
  completeCrewStage(first, 3);
  const second = enterCrewStage(unit, 2, 31, first);
  const id = assignedMember(second, 4).id;
  crew.trainCrew(second, unit, { picks: { [id]: 'maneuver' } });
  assert.deepEqual([1,2,3,4,5,6].filter(pip => crew.crewCanAdvance(second, unit, pip)), [2]);
  const alive = copyCrewArchive(second);
  completeCrewStage(alive, 8);
  assert.deepEqual([1,2,3,4,5,6].filter(pip => crew.crewCanAdvance(alive, unit, pip)), [2,3]);
  const events = report(m, second);
  unit.crew.driver = false;
  events.observe(3, 'enemy');
  completeCrewStage(second, 6);
  assert.equal(crew.crewCanAdvance(second, unit, 2), false);
  assert.equal(crew.memberLevel(assignedMember(second, 4)), 'veteran');
  reviveFirstCampaignCrewMember(unit);
  const healed = enterCrewStage(unit, 3, 31, second);
  assert.equal(assignedMember(healed, 4).id, id);
  assert.ok(crew.crewCanAdvance(healed, unit, 2));
  assert.equal(healed.members.length, 5);
  unit.crew.driver = unit.crew.coDriver = false;
  unit.crewSkills = { driver: ['calm'] };
  const third = enterCrewStage(unit, 3, 31, second);
  const nextReport = report(m, third);
  const slot = crew.trainCrew(third, unit, { picks: {}, replaceId: id });
  nextReport.noteReplacement(slot);
  nextReport.observe(1, 'player');
  assert.equal(nextReport.entries.some(e => e.type === 'crew'), false);
  assert.equal(crew.trainCrew(third, unit, { picks: {}, replaceId: assignedMember(third, 5).id }), undefined);
  assert.equal(unit.crew.coDriver, false);
  assert.equal(unit.crewSkills.driver, undefined);
  const restored = JSON.parse(JSON.stringify(third));
  assert.equal(restored.members.length, 6);
  assert.notEqual(assignedMember(restored, 4).id, id);
  assert.equal(assignedMember(restored, 4).specialty, undefined);
  assert.equal(unit.crewLevels.driver, 'recruit');
  assert.deepEqual(assignedMember(restored, 4).served, [3]);
  assert.equal(restored.members.find(m => m.id === id).history.at(-1).kind, 'left');
  assert.equal(crew.crewCanAdvance(restored, unit, 2), false);
});
