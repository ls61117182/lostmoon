const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const methods = require('./helpers/BattleSceneMethods.cjs');
const core = name => methods.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { RNG } = core('Dice');
const { HexMap } = core('HexGrid');
const { getUnitStats } = core('UnitDB');
const { createTankCrew, effectiveDiceTerrain } = core('types');
const { applyCampaignUpgradesToSherman: apply, campaignUpgradeDiceBonus, drawCampaignUpgradeCandidates } = core('CampaignUpgrade');
const { CAMPAIGN_UPGRADES } = core('CampaignUpgradeDB');
const { actionDicePool } = core('ActionDice');
const { rollAttack } = core('Combat');
const { prepareTurnEndEvent } = core('TurnEndEventApply');
const { observeUpgradeEvent, observeUpgradeAttack, observeUpgradePool, observeUpgradeVision, observeUpgradeConcealment } = core('CampaignUpgradeEvidence');
const ids = CAMPAIGN_UPGRADES.map(d => d.id);
const at = { turn: 2, phase: 'player', step: 'attack', rng: 123 };
function recorder() {
  const rows = [];
  return { rows, upgrade(_, id, metric, opportunities, effects, detail, critical) {
    if (opportunities || effects) rows.push({ id, metric, opportunities, effects, detail, critical });
  } };
}
function unit(kind, q, facing) {
  const stats = { ...getUnitStats(kind) };
  return { id: kind, kind, pos: { q, r: 0 }, facing, turretFacing: facing, stats,
    crew: createTankCrew(stats), faction: stats.faction, sideId: kind === 'sherman' ? 'player' : 'enemy' };
}
const map = new HexMap(9, 9);
for (let q = -4; q <= 4; q++) for (let r = -4; r <= 4; r++) map.set({ pos: { q, r }, terrain: 'field' });

test('19 definitions each have one review row, including upgrades with no scalar CSV bonus', () => {
  const review = fs.readFileSync('docs/CampaignUpgradeEvaluation.md','utf8');
  const csv = fs.readFileSync('data/campaign_upgrades.csv','utf8').trim().split(/\r?\n/).slice(1);
  assert.deepEqual(ids, csv.map(line => line.split(',')[0]));
  assert.equal(ids.length, 19);
  const rows = review.split(/\r?\n/).filter(line => /^\| \d\d /.test(line));
  assert.equal(rows.length, ids.length);
  ids.forEach((id, i) => assert.ok(rows[i].includes('`' + id + '`'), id));
  const rng = new RNG(44);
  assert.deepEqual(drawCampaignUpgradeCandidates(rng, ids), []);
  assert.deepEqual(drawCampaignUpgradeCandidates(rng, ids.slice(1)), [ids[0]]);
  assert.equal(new Set(drawCampaignUpgradeCandidates(rng, ids.slice(3))).size, 3);
});

test('exercise the existing campaign effect fixtures including charges, sight, limited stock and revival order', () => {
  methods.loadProjectTs('../CampaignUpgradeEffects.test.ts');
  const player = unit('sherman', 0, 0);
  const before = core('FogOfWar').currentGunnerVisionRange(player);
  apply(player, ['improved_optics']);
  assert.equal(core('FogOfWar').currentGunnerVisionRange(player), before + 1);
  assert.equal(core('CampaignUpgrade').reviveFirstCampaignCrewMember(player), null);
});

test('static campaign terrain and event availability use loaded templates, not assumed activation rates', () => {
  const { loadMission } = core('MissionLoader');
  const events = fs.readFileSync('data/turn_end_events.csv','utf8').split(/\r?\n/).map(line => line.split(','));
  const coverage = [];
  // Preserve the original 12 Pacific resource templates as the comparison baseline.
  for (const campaign of core('CampaignDB').CAMPAIGNS.filter(c => !c.generator && c.segments.every(s => s.missionPath))) {
    for (const segment of campaign.segments) {
      const data = require('../assets/resources/' + segment.missionPath + '.json');
      const mission = loadMission(data, new RNG(8), { hardcore: true });
      const tiles = mission.map.all().map(t => effectiveDiceTerrain(t));
      const effects = events.filter(e => e[0] === data.eventTableId).map(e => e[4]);
      coverage.push({ beach: tiles.filter(t => t === 'beach').length, mud: tiles.includes('mud'), effects });
    }
  }
  assert.deepEqual(coverage.map(c => c.beach), [32,0,0,7,0,0,9,0,0,6,0,0]);
  assert.ok(!coverage.some(c => c.mud));
  assert.deepEqual(['clear_mine','mechanical_failure','sniper'].map(k => coverage.filter(c => c.effects.includes(k)).length), [12,6,11]);
  const { normandyMissions } = core('NormandyCampaign');
  const { junctionMissions } = core('CampaignRoutes');
  for (const maps of [normandyMissions(), junctionMissions('north'), junctionMissions('east')]) {
    assert.equal(maps.length, 3);
    for (const data of maps) {
      const tiles = loadMission(data, new RNG(8), { hardcore: true }).map.all().map(t => effectiveDiceTerrain(t));
      assert.ok(tiles.includes('mud'));
      assert.ok(!tiles.includes('beach'));
    }
  }
  assert.deepEqual(normandyMissions().flatMap(m => m.roundEvents.map(e => e.effectType)), ['commander_extra']);
});

function fixture(upgrades, facing, dice, opts = {}) {
  const target = unit('sherman', 0, facing), attacker = unit('panzer4', 1, 3);
  apply(target, upgrades);
  const report = rollAttack({ map, attacker, target, protagonist: target, directionalDamageCheck: true,
    gunMantletArmor: true, ...opts }, { d6: () => dice.shift() ?? 3 });
  const rec = recorder();
  observeUpgradeAttack(rec, at, upgrades, false, true, report);
  return { report, rows: rec.rows };
}
test('only real cancellation earns credit, never preview rolls, misses or already cancelled outcomes', () => {
  for (const [id, face, effect] of [['wet_ammo_rack',1,'destroyed'],['spall_liner',6,'crewCheck']]) {
    assert.equal(fixture([],0,[6,5,6,6,face]).report.damageEffect, effect);
    const result = fixture([id],0,[6,5,6,6,face]);
    assert.equal(result.report.damageEffect, undefined);
    assert.deepEqual(result.report.upgradeSuppressedEffects, [effect]);
    assert.equal(result.rows[0].critical, true);
    assert.equal(fixture([id],0,[1,1,6,6,face]).rows.length, 0);
    assert.equal(fixture([id],0,[6,5,1,1,face]).rows.length, 0);
  }
  const already = fixture(['wet_ammo_rack'],3,[6,5,6,6,1], { overpenetration:true });
  assert.ok(already.report.overpenetrated);
  assert.equal(already.rows[0].effects, 0);
});

test('an applicable modifier and a changed result are separate, even when two apply', () => {
  for (const [id, angle] of [['side_skirts',1],['side_skirts',2],['new_gun_mantlet',0]]) {
    const base = fixture([],angle,[6,5,6,6,1]).report;
    const threshold = base.penThreshold;
    const result = fixture([id],angle,[6,5,4,threshold - 4,1]);
    assert.equal(result.report.penThreshold, threshold + 1);
    assert.equal(result.rows[0].effects, 1);
    assert.equal(fixture([id],angle,[6,5,6,6,1]).rows[0].effects, 0);
  }
  assert.equal(fixture(['side_skirts'],0,[6,5,6,6,1]).rows.length, 0);
  assert.equal(fixture(['new_gun_mantlet'],2,[6,5,6,6,1]).rows.length, 0);
});

test('actual event protection differs from an event that skipped its terrain check', () => {
  for (const [id, effectType, terrain] of [['mine_roller','road_mine','road'], ['mine_roller','clear_mine','clear'],
    ['reinforced_transmission','mechanical_failure','clear']]) {
    const sherman = unit('sherman',0,0);
    const mission = { sherman, map: { get: () => ({ terrain }) }, data: {}, enemies: [] };
    apply(sherman,[id]);
    const prepare = () => prepareTurnEndEvent({ effectType }, [], 0, { mission, rng:new RNG(12), nextEnemyId:()=>'' });
    const event = prepare();
    event.apply();
    assert.match(event.bodyKey, /protected$/);
    const rec = recorder();
    observeUpgradeEvent(rec,at,[id],event.bodyKey);
    sherman.paralyzed = true;
    observeUpgradeEvent(rec,at,[id],prepare().bodyKey);
    assert.deepEqual(rec.rows.map(v => v.effects),[1,0]);
  }
});

test('phase evidence uses pool minimums and actual occupied tiles, independent of matched faces', () => {
  const ids = ['wide_tracks','intercom','smoke_launcher','automatic_extinguisher','improved_transmission','ready_rack'];
  const rec = recorder();
  for (const [phase, pips] of [['misc',[2,3,4]],['movement',[1,2,3,4,5,6]],['attack',[1,2,3,4,5,6]]]) {
    const opts = { terrain:'beach', hardcore:true, crew:{}, hatchOpen:false, subPhase:phase,
      externalBonusForTerrain:t=>campaignUpgradeDiceBonus(ids,t,phase) };
    const dice = Array(actionDicePool(opts)).fill(1);
    observeUpgradePool(rec,at,ids,opts,dice,false);
    const faces = recorder();
    observeUpgradePool(faces,at,ids.filter(id=>!['wide_tracks','intercom'].includes(id)),opts,pips,false);
    assert.deepEqual(faces.rows.map(r=>r.opportunities),phase==='misc'?[2,2]:phase==='movement'?[3]:[2]);
  }
  assert.equal(rec.rows.find(r=>r.id==='intercom').effects,1);
  const opts = { terrain:'beach', occupiedTerrains:['airstrip'], hardcore:true, crew:{}, hatchOpen:false, subPhase:'misc' };
  const clipped = recorder();
  observeUpgradePool(clipped,at,['wide_tracks'],opts,[1],false);
  assert.equal(clipped.rows[0].effects,0);
});

test('sampled sight and concealment compare the same state and leave the live unit unchanged', () => {
  const rec = recorder(), player = unit('sherman',0,0);
  apply(player,['commander_cupola','camouflage_net']);
  player.hidden = true;
  const snapshot = structuredClone(player);
  observeUpgradeVision(rec,at,player.campaignUpgradeIds,player,map,'clear',new Set());
  observeUpgradeConcealment(rec,at,player,[unit('panzer4',3,3)],map,'clear',new Set());
  assert.deepEqual(rec.rows.map(r=>r.effects),[1,1]);
  assert.deepEqual(player,snapshot);
});
