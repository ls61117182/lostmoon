const { test } = require('node:test');
const assert = require('node:assert/strict');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { checkOutcome, campaignDefeatReason } = core('Objective');
const { matchesDeparture } = core('CampaignCheckpointStore');
const { loadMission } = core('MissionLoader');
const { captureSave, applySave } = core('SaveLoad');
const crew = core('CampaignCrew');
const village = () => loadMission(core('NormandyCampaign').normandyMissions()[1]);
const runtime = { campaign: { id: 'normandy' }, normandy: { seed: 733, stars: [1] } };

function fixture() {
  const mission = village(), missionId = mission.data.id;
  checkOutcome(mission, 1);
  const book = crew.enterCrewStage(mission.sherman, 2, 56);
  crew.trainCrew(book, mission.sherman, { picks: {}, camp: 'drill' }, 1);
  const save = captureSave({ mission, missionId, turn: 1, phase: 'player', phaseDice: [], playerStep: 'choose' });
  save.campaignCrew = crew.copyCrewArchive(book);
  const checkpoint = { campaignId: 'normandy', routeSeed: 733, segmentIndex: 1, save };
  return { mission, missionId, checkpoint, book };
}

test('defeat review is read-only and distinguishes the protected ally, deadline and player loss', () => {
  const m = village();
  assert.equal(checkOutcome(m, 6, true), 'defeat');
  const state = JSON.stringify(m.areaProgress);
  assert.match(campaignDefeatReason(m, false), /第 6 回合/);
  assert.equal(JSON.stringify(m.areaProgress), state);
  m.allies[0].destroyed = true;
  assert.match(campaignDefeatReason(m, true), /ally/);
  m.sherman.destroyed = true;
  assert.match(campaignDefeatReason(m, true), /vehicle/);
});

test('checkpoint identity rejects another run, route, mission, stage or roster', () => {
  const { checkpoint, missionId } = fixture();
  const valid = c => matchesDeparture(c, runtime, 1, missionId, 56);
  assert.ok(valid(checkpoint));
  for (const patch of [{ campaignId: 'other' }, { routeSeed: 734 }, { route: 'north' }, { segmentIndex: 0 },
    { save: { ...checkpoint.save, missionId: 'other' } }, { save: null }]) {
    assert.equal(valid({ ...checkpoint, ...patch }), false);
  }
  assert.equal(matchesDeparture(checkpoint, runtime, 1, missionId, 57), false);
});

test('two retries restore deployment without repeating camp income, casualties or reinforcements', () => {
  const { mission, missionId, checkpoint, book } = fixture();
  const before = JSON.stringify(checkpoint);
  let primary = checkpoint, backup = null;
  const Scene = scenes(['prepareDeparture'], { loadMission, applySave, matchesDeparture,
    RNG: core('Dice').RNG, GameSession: { gameMode: 'hardcore' },
    applyCampaignUpgradesToSherman: core('CampaignUpgrade').applyCampaignUpgradesToSherman,
    readCampaignCheckpoint: () => primary, readCampaignRun: () => ({ checkpoint: backup }) });
  const scene = Object.assign(new Scene(), { mission, missionId, campaignRuntime: runtime,
    activeCampaignSegmentIndex: 1, campaignCrew: book, campaignUpgradeIds: [],
    cloneMissionData: data => JSON.parse(JSON.stringify(data)) });
  for (const fallback of [false, true]) {
    scene.mission.allies[0].destroyed = true;
    scene.mission.sherman.crew.driver = false;
    scene.mission.enemies.push({ ...scene.mission.enemies[0], id: 'extra' });
    const result = scene.prepareDeparture();
    assert.equal(result.backup, fallback);
    assert.equal(scene.mission.sherman.crew.driver, false);
    assert.equal(result.restored.sherman.crew.driver, true);
    assert.equal(result.restored.allies[0].destroyed, false);
    assert.equal(result.restored.enemies.length, checkpoint.save.enemies.length);
    assert.equal(result.checkpoint.save.campaignCrew.camps[0].remaining, 1);
    assert.equal(JSON.stringify(checkpoint), before);
    scene.mission = result.restored;
    primary = { ...checkpoint, save: { ...checkpoint.save, version: -1 } };
    backup = checkpoint;
  }
  backup = null;
  assert.equal(scene.prepareDeparture(), undefined);
});

test('two understaffed stages can replace for free on main income alone, even with no carried balance', () => {
  const { sherman: unit } = village();
  let book = crew.enterCrewStage(unit, 1, 31);
  for (const stage of [2, 3]) {
    unit.crew.driver = false;
    book = crew.enterCrewStage(unit, stage, 31, book);
    const id = crew.assignedMember(book, 4).id;
    assert.equal(crew.campOffer(book, 0).available, 1);
    assert.equal(crew.trainCrew(book, unit, { picks: {}, replaceId: id, camp: 'drill' }, 0), 4);
    assert.equal(unit.crew.driver, true);
    assert.equal(book.camps.at(-1).remaining, 0);
    assert.equal(crew.crewPoolBonus(book, unit, 1, 'field', 'misc'), 1);
    assert.equal(crew.crewPoolBonus(book, unit, 2, 'field', 'misc'), 0);
  }
});

test('maximum optional income cannot stack multiple drills in one stage or replay a purchase', () => {
  const unit = village().sherman;
  const book = crew.enterCrewStage(unit, 2, 31);
  crew.trainCrew(book, unit, { picks: {}, camp: 'save' }, 1);
  const final = crew.enterCrewStage(unit, 3, 31, book);
  assert.equal(crew.campOffer(final, 2).available, 5);
  for (let i = 0; i < 3; i++) crew.trainCrew(final, unit, { picks: {}, camp: 'extended' }, 2);
  assert.equal(final.camps.length, 2);
  assert.equal(final.camps[1].remaining, 3);
  assert.deepEqual([1, 2, 3].map(t => crew.crewPoolBonus(final, unit, t, 'field', 'misc')), [1, 1, 0]);
});

test('continuing after extraction risks only unbanked stars and restores the final stage offer and crew', () => {
  const { offsetToAxial } = core('HexGrid');
  const { normandyMissions } = core('NormandyCampaign');
  const { areaStars, canSettleArea } = core('AreaObjectives');
  const m = loadMission(normandyMissions()[2]), plan = m.data.objective.area;
  const book = crew.enterCrewStage(m.sherman, 3, 42);
  crew.trainCrew(book, m.sherman, { picks: {}, camp: 'drill' }, 2);
  checkOutcome(m, 1);
  const save = captureSave({ mission: m, missionId: m.data.id, turn: 1, phase: 'player', phaseDice: [] });
  save.campaignCrew = crew.copyCrewArchive(book);
  const state = { seed: 41, stars: [1, 2], swappedSlot: 1, swapEarned: true };
  for (const goal of [plan.main, plan.optional[0]]) {
    m.sherman.pos = offsetToAxial(goal.at);
    assert.equal(checkOutcome(m, 1), 'ongoing');
    assert.ok(canSettleArea(m));
    m.areaProgress.continued = true;
  }
  assert.equal(areaStars(plan, m.areaProgress), 1);
  m.sherman.destroyed = true;
  assert.equal(checkOutcome(m, 2), 'defeat');
  assert.equal(m.areaProgress.awarded, undefined);
  const checkpoint = { campaignId: 'normandy', routeSeed: 41, segmentIndex: 2, save };
  assert.ok(matchesDeparture(checkpoint, { ...runtime, normandy: state }, 2, m.data.id, 42));
  assert.ok(applySave(m, m.data.id, save).ok);
  assert.equal(m.sherman.destroyed, false);
  assert.equal(areaStars(plan, m.areaProgress), 0);
  assert.equal(save.campaignCrew.camps[0].remaining, 2);
  assert.equal(state.swappedSlot, 1);
  assert.deepEqual(state.stars, [1, 2]);
});
