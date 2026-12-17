const { test } = require('node:test');
const assert = require('node:assert/strict');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { buildStandard, stageResult, roadEvent } = core('StandardCampaign');
const { getCampaign, STANDARD_ID } = core('CampaignDB');
const { loadMission } = core('MissionLoader');
const { checkOutcome } = core('Objective');
const { neighbors, offsetToAxial, neighbor, hexDistance } = core('HexGrid');
const { normandyOffer } = core('NormandyCampaign');
const { enterCrewStage, trainCrew, campOffer } = core('CampaignCrew');
const { writeCampaignRun, readCampaignRun } = core('CampaignRunStore');
const campaign = getCampaign(STANDARD_ID);

for (const hard of [false,true]) for (const special of [false,true]) {
  test('five connected stages, two committed choices and deterministic offers ' + [hard,special], () => {
    const storage = new Map();
    global.localStorage = { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) };
    try {
      let runtime = buildStandard(campaign);
      const state = runtime.normandy, run = state.standard;
      let book, next;
      const upgradeIds = [];
      for (let i = 0; i < 5; i++) {
        if (i === 1 || i === 3) {
          if (i === 1) run.hard = hard;
          else run.special = special;
          runtime = buildStandard(campaign, state);
        }
        const mission = runtime.segmentMissionData[i], m = loadMission(mission);
        assert.equal(runtime.segments[i].id, mission.id);
        const plan = mission.objective.area;
        if (next) assert.equal(hexDistance(m.sherman.pos, next), 0);
        const seen = new Set(), queue = [m.sherman.pos];
        const key = p => p.q + ',' + p.r;
        while (queue.length) {
          const p = queue.pop();
          if (seen.has(key(p))) continue;
          seen.add(key(p));
          for (const n of neighbors(p)) if (m.map.has(n) && m.map.canUnitCrossEdge(p,n,m.sherman)) queue.push(n);
        }
        for (const g of [plan.main,plan.second,...plan.optional].filter(Boolean))
          assert.ok(seen.has(key(offsetToAxial(g.at))), mission.id);
        book = enterCrewStage(m.sherman, i+1, 97, book);
        book.campaignLength = 5;
        const save = { missionId: mission.id, sherman: {}, campaignCrew: book };
        const write = () => writeCampaignRun({ version:1, runtime, segmentIndex:i, save, mission, upgradeIds, chosenSegments:upgradeIds.map((_,j)=>j) });
        write();
        const hand = normandyOffer(state, i, upgradeIds, null);
        assert.deepEqual(normandyOffer(readCampaignRun().runtime.normandy, i, upgradeIds, null), hand);
        if (i) {
          assert.equal(campOffer(book, 0).available, 1);
          trainCrew(book,m.sherman,{picks:{},camp:'drill'},0);
        }
        upgradeIds.push(hand[0]);
        write();
        assert.equal(readCampaignRun().save.campaignCrew.camps?.length ?? 0, i);
        m.sherman.pos = offsetToAxial(plan.main.at);
        checkOutcome(m,1,true);
        if (i === 4) {
          assert.equal(checkOutcome(m,2,false,true), 'victory');
        } else {
          checkOutcome(m,2,true);
          m.sherman.pos = offsetToAxial(mission.objective.evacAt);
          next = neighbor(m.sherman.pos, 0);
          assert.equal(m.map.has(next),false);
          m.playerTankEvacuated = true;
          assert.equal(checkOutcome(m,3), 'victory',mission.id);
        }
        const row = stageResult(m,3,book,[],hand[0],true);
        if (i === 0 || i === 2) {
          run.pending = true; save.areaProgress = m.areaProgress; write();
          assert.ok(readCampaignRun().runtime.normandy.standard.pending);
          run.pending = false;
        }
        state.stars.push(row.stars); run.stages.push(row);
      }
      assert.equal(new Set(upgradeIds).size,5);
      assert.deepEqual(Array.from(run.stages,r=>r.id),['contact',hard?'heights':'crossing','breach',special?'relay':'rescue','finale']);
    } finally { delete global.localStorage; }
  });
}
test('report separates confirmed credit and never awards lost stars, metrics count completion once', () => {
  const runtime = buildStandard(campaign), run = runtime.normandy.standard;
  const m = loadMission(runtime.segmentMissionData[0]);
  checkOutcome(m,1);
  m.areaProgress.goals[1].completed = 1;
  m.battleStatistics = { countedKillIds: ['previous:enemy_0', 'contact:enemy_1'] };
  const result = stageResult(m, 4, null, [{ type:'ally' },{type:'upgrade',effect:'shield'},
    {type:'upgrade',effect:'bonusDice',value:2}],undefined,false);
  assert.equal(result.extraDice,2);
  assert.equal(result.stars,0);
  assert.equal(result.personal,1);
  assert.equal(result.goals[1].turn,1);
  assert.equal(result.goals[1].bonus,true);
  assert.equal(result.allied,1);
  assert.equal(result.effects[0],'shield');
  let raw;
  global.localStorage = { getItem: () => raw, setItem: (_,v) => { raw=v; } };
  try {
    for (const e of ['pauses','resumes','retries','completed','completed']) roadEvent(run,e);
    assert.equal(JSON.parse(raw)['1'].completed,1);
    assert.equal(run.retries,1);
  } finally { delete global.localStorage; }
});

const { roadProgress, openings, roadOpening, previewOpening } = core('RoadOpening');
test('crew backgrounds preserve random equipment and do not reroll the hand', () => {
  const state = buildStandard(campaign).normandy;
  state.seed = 97;
  const first = normandyOffer(state, 0, [], null);
  const later = normandyOffer(state, 1, ['wide_tracks'], null);
  const hands = new Set();
  for (const opening of openings) {
    state.standard.opening = opening.id;
    const cards = normandyOffer(state, 0, [], null);
    assert.deepEqual(cards, opening.id === 'support' ? first.slice(0,2) : first);
    assert.equal(new Set(cards).size, opening.id === 'support' ? 2 : 3);
    for (const id of cards) assert.ok(core('CampaignUpgradeDB').CAMPAIGN_UPGRADES.some(u => u.id === id));
    hands.add(cards.join(','));
    assert.deepEqual(normandyOffer(state, 1, ['wide_tracks'], null), later);
    assert.deepEqual(normandyOffer(JSON.parse(JSON.stringify(state)), 0, [], null), cards);
  }
  assert.equal(hands.size, 2);
  state.standard.opening = 'unknown';
  assert.deepEqual(normandyOffer(state, 0, [], null), first);
  assert.equal(roadOpening().id, 'regular');
});

test('road unlock milestones are monotonic, tolerate storage failure and never grant upgrades', () => {
  const storage = new Map();
  global.localStorage = { getItem:k => storage.get(k), setItem:(k,v) => storage.set(k,v) };
  try {
    for (const [stage,count] of [[0,3],[1,4],[2,4],[3,5],[5,6],[1,6]]) {
      roadProgress(stage);
      assert.equal(openings.filter(o => o.cleared <= roadProgress()).length, count);
    }
    assert.equal(buildStandard(campaign).normandy.standard.opening, undefined);
    global.localStorage.getItem = () => { throw Error('offline'); };
    assert.equal(roadProgress(3), 0);
  } finally { delete global.localStorage; }
});

test('campaign save and departure checkpoint retain the selected opening and equipment', () => {
  const storage = new Map();
  global.localStorage = { getItem:k => storage.get(k), setItem:(k,v) => storage.set(k,v) };
  try {
    const runtime = buildStandard(campaign), mission = runtime.segmentMissionData[0];
    const state = runtime.normandy;
    state.standard.opening = 'driver';
    const save = { missionId: mission.id, sherman: {}, campaignCrew: previewOpening(enterCrewStage(loadMission(mission).sherman, 1, 23), 'driver', state.seed) };
    const checkpoint = { campaignId:campaign.id, segmentIndex:0, routeSeed:state.seed, save };
    const upgradeIds = [normandyOffer(state, 0, [], null)[0]];
    writeCampaignRun({ version:1, runtime, segmentIndex:0, save, mission, upgradeIds, chosenSegments:[0], checkpoint });
    const restored = readCampaignRun();
    assert.equal(restored.runtime.normandy.standard.opening, 'driver');
    assert.equal(restored.checkpoint.routeSeed, state.seed);
    assert.deepEqual(restored.upgradeIds, upgradeIds);
    assert.equal(restored.checkpoint.save.campaignCrew.members.find(m => m.slot === 4).specialty, 'maneuver');
    assert.deepEqual(restored.chosenSegments, [0]);
  } finally { delete global.localStorage; }
});

test('crew previews never mutate the original roster, and specialties follow the person', () => {
  const { crewCanAdvance, crewPoolBonus, completeCrewStage, memberLevel, assignedMember } = core('CampaignCrew');
  const unit = loadMission(buildStandard(campaign).segmentMissionData[0]).sherman;
  const book = enterCrewStage(unit, 1, 21);
  const draft = id => previewOpening(book, id, 42);
  const driver = draft('driver'), scout = draft('scout'), regular = draft('regular');
  assert.equal(crewCanAdvance(driver, unit, 2), true);
  assert.equal(crewCanAdvance(book, unit, 2), false);
  assert.equal(crewPoolBonus(scout, unit, 1, 'field', 'misc'), 1);
  assert.equal(crewPoolBonus(scout, unit, 2, 'field', 'misc'), 0);
  for (const team of [driver, scout, regular]) completeCrewStage(team, 3);
  assert.equal(memberLevel(assignedMember(regular,1)), 'elite');
  assert.equal(regular.members.filter(m => memberLevel(m) === 'elite').length,1);
  assert.equal(memberLevel(assignedMember(driver,2)), 'recruit');
  assert.equal(memberLevel(assignedMember(driver,1)), 'veteran');
  assert.equal(memberLevel(assignedMember(scout,4)), 'recruit');
  assert.equal(memberLevel(assignedMember(scout,1)), 'elite');
  assert.equal(crewCanAdvance(driver, unit, 3), true);
  unit.crew.driver = false;
  assert.equal(crewCanAdvance(driver, unit, 2), false);
  assert.deepEqual(draft('veteran'), draft('veteran'));
  assert.equal(draft('veteran').members.filter(m => memberLevel(m) === 'veteran').length, 2);
  assert.deepEqual(previewOpening(driver,'regular',25),driver);
  assert.ok(book.members.every(m => memberLevel(m) === 'recruit'));
});

test('supplies are granted once and replacements pay the veteran surcharge before training', () => {
  const unit = loadMission(buildStandard(campaign).segmentMissionData[0]).sherman;
  const book = enterCrewStage(unit,1,7);
  const second = id => enterCrewStage(unit,2,7,previewOpening(book,id,7));
  const support = second('support');
  assert.equal(campOffer(support,0).available,3);
  trainCrew(support,unit,{picks:{},camp:'extended'},0);
  assert.equal(campOffer(enterCrewStage(unit,3,7,support),0).available,2);
  unit.crew.driver=false;
  const vet = second('veteran');
  const old = vet.members.find(m=>m.slot===4);
  trainCrew(vet,unit,{picks:{},replaceId:old.id,camp:'veteran'},0);
  assert.equal(vet.camps[0].choice,'save');
  assert.equal(vet.camps[0].remaining,0);
  assert.equal(old.assigned,false);
  assert.equal(unit.crewLevels.driver,'recruit');
});

test('command extends visible radio contact until the original commander leaves', () => {
  const {radioRange,radioBlock}=core('RadioRequest');
  const m=loadMission(core('NormandyCampaign').normandyMissions()[1]);
  const book=previewOpening(enterCrewStage(m.sherman,1,13),'command',13);
  const ally=m.allies[0];
  ally.pos={q:m.sherman.pos.q+6,r:m.sherman.pos.r};
  assert.ok(radioBlock(m,ally,true,false));
  assert.equal(radioBlock(m,ally,true,false,radioRange(book)),'');
  book.members.find(x=>x.slot===1).id='replacement';
  assert.equal(radioRange(book),4);
});

test('a single trainee keeps accelerated growth across saves and earns it only on survival', () => {
  const { completeCrewStage, memberLevel, assignedMember } = core('CampaignCrew');
  const unit = loadMission(buildStandard(campaign).segmentMissionData[0]).sherman;
  const book = enterCrewStage(unit, 1, 21);
  for (const slot of [1,4]) {
    const roster = JSON.parse(JSON.stringify(previewOpening(book,'regular',97,slot)));
    assert.deepEqual(roster.members.filter(m=>m.growth==='fast').map(m=>m.slot),[slot]);
    const casualty = JSON.parse(JSON.stringify(roster));
    assignedMember(casualty,slot).alive = false;
    completeCrewStage(casualty,4);
    assert.equal(memberLevel(assignedMember(casualty,slot)),'recruit');
    completeCrewStage(roster,4);
    const second = enterCrewStage(unit,2,21,roster);
    assert.equal(memberLevel(assignedMember(second,slot)),'elite');
    assert.equal(memberLevel(assignedMember(second,5-slot)),'veteran');
    completeCrewStage(second,4);
    assert.ok(second.members.every(m=>memberLevel(m)==='elite'));
  }
  assert.ok(book.members.every(m=>!m.growth));
});

test('every veteran roster has two different veterans and at least one trainable specialist', () => {
  const unit = loadMission(buildStandard(campaign).segmentMissionData[0]).sherman;
  const book = enterCrewStage(unit,1,7);
  const {trainingOptions}=core('CampaignCrew');
  for(let seed=0;seed<256;seed++){
    const draft=previewOpening(book,'veteran',seed);
    assert.equal(draft.members.filter(m=>m.initialLevel==='veteran').length,2);
    assert.ok(draft.members.some(m=>trainingOptions(m).length));
  }
});

for (const id of ['rescue','breakout']) test('fixed practice: ' + id, () => {
  const {roadChallenges}=core('StandardCampaign');
  const {RNG}=core('Dice');
  const {GameSession}=core('GameSession');
  GameSession.selectCampaign(10,STANDARD_ID,id);
  assert.equal(GameSession.roadChallenge,id);
  const make=()=>buildStandard(campaign,undefined,id);
  const a=make(), b=make();
  assert.equal(a.segments.length,1);
  assert.deepEqual(a.data,b.data);
  assert.equal(a.normandy.seed,roadChallenges[id].seed);
  assert.deepEqual(normandyOffer(a.normandy,0,[],null),normandyOffer(b.normandy,0,[],null));
  const load=()=>loadMission(a.data,new RNG(a.normandy.seed),{hardcore:true,randomizeWeather:false});
  const m=load(), plan=m.data.objective.area;
  assert.equal(!!m.sherman.turretDamaged,id==='breakout');
  assert.equal(plan.main.deadline,id==='rescue'?6:5);
  assert.equal(m.data.weather,'rain');
  assert.equal(checkOutcome(load(),plan.main.deadline+1,true),'defeat');
  if(id==='rescue'){
    const lost=load(); lost.allies[0].destroyed=true;
    assert.equal(checkOutcome(lost,1,true),'defeat');
  }
  m.sherman.pos=offsetToAxial(plan.main.at);
  checkOutcome(m,1,true);
  m.sherman.pos=offsetToAxial(plan.second.at);
  m.playerTankEvacuated=true;
  assert.equal(checkOutcome(m,2),'victory');
  const roster=enterCrewStage(m.sherman,1,a.normandy.seed);
  for(const o of openings){
    const draft=previewOpening(roster,o.id,a.normandy.seed,4,true);
    assert.equal(draft.stage,2);
    assert.equal(campOffer(draft,0).available,o.id==='support'?3:1);
    assert.deepEqual(draft,previewOpening(roster,o.id,b.normandy.seed,4,true));
  }
  global.localStorage={setItem:()=>assert.fail('practice wrote a campaign save')};
  try {writeCampaignRun({runtime:a});} finally {delete global.localStorage;}
  GameSession.selectCampaign(10,STANDARD_ID);
  assert.equal(GameSession.roadChallenge,undefined);
});
