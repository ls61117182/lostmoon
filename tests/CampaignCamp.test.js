const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/BattleSceneMethods.cjs').loadProjectTs;
const core = n => load('../../assets/scripts/core/' + n + '.ts');
const { enterCrewStage, assignedMember, copyCrewArchive, campOffer, trainCrew, crewPoolBonus, memberLevel } = core('CampaignCrew');
function start() {
  const unit = core('MissionLoader').loadMission(core('NormandyCampaign').normandyMissions()[0]).sherman;
  const first = enterCrewStage(unit, 1, 45);
  assert.equal(campOffer(first, 1), undefined);
  return { unit, book: enterCrewStage(unit, 2, 45, first) };
}
test('camp preview, decline, restore and repeat cannot mint supplies', () => {
  const { unit, book } = start();
  assert.equal(campOffer(book), undefined);
  for (let i = 0; i < 2; i++) assert.equal(campOffer(book, 0).available, 1);
  assert.equal(book.camps, undefined);
  trainCrew(book, unit, { picks: {} }, 0);
  const restored = copyCrewArchive(JSON.parse(JSON.stringify(book)));
  trainCrew(restored, unit, { picks: {}, camp: 'drill' }, 2);
  assert.equal(restored.camps.length, 1);
  assert.equal(restored.camps[0].choice, 'save');
  assert.equal(campOffer(restored, 0), undefined);
  const third = enterCrewStage(unit, 3, 45, restored);
  assert.equal(campOffer(third, 0).available, 2);
  trainCrew(third, unit, { picks: {}, camp: 'extended' }, 0);
  assert.equal(third.camps[1].remaining, 0);
  assert.equal(restored.camps.length, 1);
  third.camps[0].remaining = 9;
  assert.equal(book.camps[0].remaining, 1);
});
test('drills affect only misc dice for the paid turns of one stage', () => {
  for (const [camp, stars, turns] of [['drill',0,1], ['extended',1,2], ['extended',0,0], ['veteran',1,0]]) {
    const { book, unit } = start();
    trainCrew(book, unit, { picks: {}, camp }, stars);
    const next = enterCrewStage(unit, 3, 45, book);
    assert.equal(book.camps[0].remaining, 1 + stars - turns);
    for (let turn = 1; turn <= 3; turn++) {
      assert.equal(crewPoolBonus(book, unit, turn, 'field', 'misc'), Number(turn <= turns));
      assert.equal(crewPoolBonus(book, unit, turn, 'field', 'movement'), 0);
      assert.equal(crewPoolBonus(next, unit, turn, 'field', 'misc'), 0);
    }
  }
});
test('free and veteran replacements get distinct identities and do not inherit specialties', () => {
  for (const camp of ['save','veteran']) {
    const { unit, book } = start();
    unit.crew.driver = false;
    const current = enterCrewStage(unit, 2, 45, book);
    const old = assignedMember(current, 4);
    old.specialty = 'terrain';
    trainCrew(current, unit, { picks: {}, replaceId: old.id, camp }, 0);
    const replacement = assignedMember(current, 4);
    assert.notEqual(replacement.id, old.id);
    assert.equal(replacement.specialty, undefined);
    assert.equal(replacement.id, current.camps[0].replacementId);
    assert.equal(memberLevel(replacement), camp === 'save' ? 'recruit' : 'veteran');
    assert.equal(unit.crewLevels.driver, memberLevel(replacement));
    assert.equal(crewPoolBonus(current, unit, 1, 'field', 'misc'), 0);
    assert.equal(crewPoolBonus(current, unit, 2, 'field', 'misc'), Number(camp === 'veteran'));
    unit.crew.driver = false;
    assert.equal(crewPoolBonus(current, unit, 2, 'field', 'misc'), 0);
    assert.equal(current.camps[0].remaining, Number(camp === 'save'));
  }
});
