const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const methods = require('./helpers/BattleSceneMethods.cjs');
const { PlaytestRecorder, playtestExperiment, readPlaytestLibrary, filterPlaytests } =
  methods.loadProjectTs('../../assets/scripts/core/PlaytestRecord.ts');
const { analyze, merge } = require('../tools/playtestAnalysis.js');

const at = { turn: 2, phase: 'player', step: 'attack', rng: 927 };
const initial = (segment = 1, reason = 'new') => ({
  mission: { id: 'demo' }, campaign: { id: 'test', segment, stages: 3 },
  setupSeed: 48, mapSeed: 424, snapshot: { turn: 1 }, rng: 81, reason,
});
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeEach(() => {
  const items = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return items.size; },
    key: i => [...items.keys()][i],
    getItem: k => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: k => items.delete(k),
  } });
});
afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete globalThis.localStorage;
});

test('two campaigns with a retry and a saved reload survive the five-attempt cache limit', async () => {
  for (const label of ['baseline', 'B']) {
    assert.equal(playtestExperiment(' '+label+' '), label);
    const first = new PlaytestRecorder(initial(), 'slot');
    first.finish('victory', at);
    const second = new PlaytestRecorder(initial(2, 'next_segment'), 'slot', first.link);
    second.linkSave();
    const retry = label === 'baseline';
    second.finish(retry ? 'defeat' : 'load', at);
    const resumed = new PlaytestRecorder(initial(2, retry ? 'retry' : 'load'), 'slot', retry ? second.link : undefined);
    resumed.finish('victory', at);
    new PlaytestRecorder(initial(3, 'next_segment'), 'slot', resumed.link).finish('victory', at);
  }
  const all = await readPlaytestLibrary();
  assert.equal(all.length, 8);
  const result = analyze(merge([all, all[0], all.slice(1)]));
  assert.equal(result.runs.length, 2);
  assert.equal(result.attempts.length, 8);
  assert.equal(filterPlaytests(all,'baseline 424 retry').length, 1);
  for (const run of result.runs) {
    assert.equal(run.completed, true);
    assert.deepEqual(run.attempts.map(a => a.stage), [1, 2, 2, 3]);
    assert.deepEqual(run.attempts.map(a => a.attempt), [1, 2, 3, 4]);
    assert.equal(run.attempts[2].start, run.attempts[0].experiment === 'baseline' ? 'retry' : 'load');
  }
  assert.ok(analyze(all.filter(r => r.attempt !== 2)).runs.every(r => r.gap && !r.completed));
  const other = new PlaytestRecorder(initial(2, 'continue'), 'different-slot');
  assert.equal(other.link.attempt, 1);
  assert.ok(!result.runs.some(r => r.id === other.link.runId));
});

test('rolls, spend, carry, available choices and interviews remain independent by pool', async () => {
  const rec = new PlaytestRecorder(initial());
  rec.add('phase_roll', at, { attack: [1, 5, 2], movement: [3], carriedPip: 2 });
  rec.endPhase(at, 'player_ended', [
    { type: 'attack', pip: 1, used: true }, { type: 'attack', pip: 5, used: false },
    { type: 'movement', pip: 3, used: false }, { type: 'attack', pip: 2, used: false },
  ], 2, i => i === 1 ? ['choice'] : []);
  const misc = { ...at, step: 'misc' };
  rec.add('phase_roll', misc, { other: [2] });
  rec.endPhase(misc, 'dice_exhausted', [{ pip: 2, used: true }], null, () => []);
  rec.finish('exit', misc);
  const records = await readPlaytestLibrary();
  const { dice } = analyze(records);
  assert.deepEqual(dice.map(d => [d.type,d.rolled,d.carriedIn,d.spent,d.left,d.retained,d.state,d.feedback]), [
    ['attack',2,1,1,2,1,'available',null], ['movement',1,0,0,1,0,'none',null], ['misc',1,0,1,0,0,'spent',null],
  ]);
  const note = { key: dice[0].key, reason: 'kept', comment: '留给下一轮' };
  const batch = merge([records, { records, feedback: [note] }]);
  const result = analyze(JSON.parse(JSON.stringify(batch)));
  assert.equal(result.dice[0].comment, note.comment);
  assert.equal(result.groups[0].responses.kept, 1);
  assert.equal(result.groups[1].noActions, 1);
  assert.equal(analyze(records).dice[0].feedback, null);
});

test('partial rolls and excluded attempts stay inspectable without contributing zeros', async () => {
  const rec = new PlaytestRecorder(initial(2,'load'));
  rec.endPhase(at, 'player_ended', [{ pip: 5, used: false }], null, () => []);
  rec.finish('exit', at);
  const [partial] = await readPlaytestLibrary();
  assert.equal(analyze(partial).dice[0].rolled, null);
  assert.equal(analyze(partial).groups.length, 0);
  const full = new PlaytestRecorder(initial());
  full.add('phase_roll', at, { other: [5] });
  full.endPhase(at, 'player_ended', [{ pip: 5, used: false }], null, () => []);
  full.add('upgrade_offer', at, { offered: 'a,b' });
  for (let i = 0; i < 2000; i++) full.add('event', at);
  full.finish('victory', at);
  const [cut] = filterPlaytests(await readPlaytestLibrary(), 'truncated');
  assert.equal(cut.omittedEvents, 3);
  const normal = { ...cut, omittedEvents: 0 };
  for (const [r, flag] of [[cut,'truncated'], [{ ...normal, end: undefined },'open'],
    [{ ...normal, runId: undefined },'legacy'], [{ ...normal, end: { reason:'debug_skip' } },'debug_skip']]) {
    const report = analyze(r);
    assert.ok(report.attempts[0].flags.includes(flag));
    assert.equal(report.dice.length, 1);
    assert.equal(report.groups.length, 0);
    assert.equal(report.upgrades.length, 0);
  }
  normal.events[1].pools[0].available = null;
  assert.equal(analyze(normal).groups[0].unknown, 1);
  normal.events[1].pools[0].rolled = 2;
  assert.equal(analyze(normal).groups.length, 0);
});

test('each selection belongs to one draw and experiments stay separate', async () => {
  const rec = new PlaytestRecorder(initial());
  rec.add('upgrade_offer', at, { offered: 'a,b' });
  rec.add('upgrade_offer', at, { offered: 'a,c' });
  rec.add('upgrade_choice', at, { id: 'a', offered: 'a,c' });
  rec.finish('victory', at);
  const [r] = await readPlaytestLibrary();
  const report = analyze([r, { ...r, id:'2', runId:'2', experiment:'second' }]);
  assert.equal(report.upgrades.length, 6);
  assert.deepEqual(report.upgrades.filter(g => g.experiment === 'baseline').map(g => [g.name,g.shown,g.chosen]),
    [['a',2,1],['b',1,0],['c',1,0]]);
  assert.throws(() => merge([{ schema: 1, events: [] }]), /无法识别/);
});

test('timing medians separate reloads, multi-region maps and exits and omit missing clocks', async () => {
  const rec = new PlaytestRecorder(initial());
  rec.finish('victory', at);
  const [base] = await readPlaytestLibrary();
  const trials = [30, 5, 3, 6, 2, 7, 8].map((player, i) => ({
    ...base, id: String(i), runId: String(i), initial: structuredClone(base.initial),
    timeMs: { ...base.timeMs, player },
  }));
  trials[3].initial.reason = 'load';
  trials[4].initial.mission.multiRegion = { seed: 818 };
  trials[5].end = { reason: 'exit' };
  delete trials[6].timeMs.ai;
  const { timings } = analyze(trials);
  assert.equal(timings.length, 4);
  assert.equal(timings.find(g => g.samples === 3).medianMs.player, 5);
  assert.equal(timings.find(g => g.map === 'multi').medianMs.player, 2);
  assert.equal(timings.find(g => g.start === 'load').medianMs.player, 6);
  assert.equal(timings.find(g => g.end === 'exit').medianMs.player, 7);
});

test('separate default position, direct confirmation, held upgrades, critical moments and interview notes', async () => {
  const rec = new PlaytestRecorder(initial());
  rec.add('upgrade_offer', at, { offered:'intercom, wet_ammo_rack, wide_tracks', defaultPosition:2 });
  rec.add('upgrade_choice', at, { id:'wet_ammo_rack', position:2, tapped:false });
  rec.upgrade(at,'wet_ammo_rack','cancel',1,0);
  rec.upgrade({ ...at, turn:3 },'wet_ammo_rack','cancel',1,1,'destroyed',true);
  rec.finish('victory', { ...at, turn:3 });
  const [r] = await readPlaytestLibrary();
  const report = analyze(r);
  const def = report.positions.find(p => p.isDefault);
  assert.deepEqual([def.position,def.chosen,def.untouched],[2,1,1]);
  assert.deepEqual(report.upgrades[1].slots[2], { shown:1, chosen:1 });
  const row = report.evidence[0];
  assert.deepEqual([row.opportunities,row.effects,row.first],[2,1,3]);
  assert.equal(report.observations.filter(e=>e.critical).length,1);
  const key = report.held[0].key;
  assert.equal(analyze({records:[r],feedback:[{key,comment:'回访'}]}).held[0].comment,'回访');
  r.events[1].details.tapped = true;
  assert.equal(analyze(r).positions.find(p=>p.isDefault).untouched,0);
  delete r.events[0].details.defaultPosition;
  delete r.upgradeEvidenceVersion;
  assert.ok(analyze(r).positions.every(p=>p.isDefault === null && p.untouched === null));
  assert.equal(analyze(r).held.length,0);
  assert.equal(analyze({ ...r, omittedEvents:1 }).positions.length,0);
});

test('dispatch trials keep assigned effects out of random choice rates and separate all three groups', async () => {
  for (const mode of ['assigned','pool','off']) {
    const setup = initial();
    setup.campaign.adjacentMoveTrial = mode;
    const rec = new PlaytestRecorder(setup);
    if (mode !== 'off') {
      const assigned = mode === 'assigned';
      rec.add('upgrade_offer', at, { assigned, defaultPosition: assigned ? 1 : 2,
        offered: assigned ? 'adjacent_move' : 'adjacent_move, wide_tracks, intercom' });
      rec.add('upgrade_choice', at, { id:'adjacent_move', position:1, tapped:!assigned });
      rec.upgrade(at,'adjacent_move','adjacent',1,0,'',false,1);
      rec.upgrade(at,'adjacent_move','adjacent',0,1,'1+2');
    }
    rec.finish('victory', at);
  }
  const r = analyze(await readPlaytestLibrary());
  assert.equal(new Set(r.attempts.map(a => a.experiment)).size, 3);
  assert.equal(r.positions.length, 3);
  assert.ok(r.positions.every(p => p.experiment.endsWith('灵活调度入池')));
  assert.equal(r.held.length, 2);
  assert.equal(r.observations.filter(e => e.enabledAtRoll === 1).length, 2);
  assert.equal(r.observations.filter(e => e.effects && e.detail === '1+2').length, 2);
});

test('chosen reserves stay in the original column and are included in leftover dice exactly once', async () => {
  for (const type of ['movement','attack']) {
    const setup = initial();
    setup.campaign.upgradeTrial = {id:'chosen_reserve', mode:type==='movement'?'assigned':'pool'};
    setup.campaign.upgrades = ['chosen_reserve'];
    const rec = new PlaytestRecorder(setup);
    const reserve = {type, pip:5, rollId:type+'2'};
    const dice = ['attack','movement'].flatMap(column=>[1,2].map(n=>({
      type:column, pip:5, used:false, rollId:column+n,
    })));
    rec.add('phase_roll',at,{attack:[5,5],movement:[5,5],carriedPip:null});
    rec.upgrade(at,'chosen_reserve','reserveChosen',1,1);
    rec.endPhase(at,'player_ended',dice,reserve,()=>['single']);
    const next = {...at,turn:at.turn+1};
    rec.add('phase_roll',next,{attack:[5,5],movement:[5,5],[type]:[5,5,5],carriedPip:5,carriedType:type});
    rec.upgrade(next,'chosen_reserve','reserveSpent',1,0);
    rec.upgrade(next,'chosen_reserve','reserveSpent',0,1);
    rec.endPhase(next,'player_ended',[...dice,{...reserve,used:true,carried:true}],null,()=>['single']);
    rec.finish('victory',next);
  }
  const result = analyze(await readPlaytestLibrary());
  assert.ok(result.dice.every(d=>d.complete && d.rolled===2 && d.left===2));
  assert.equal(result.dice.filter(d=>d.retained).length,2);
  for (const d of result.dice.filter(d=>d.retained)) {
    assert.deepEqual(d.available.map(a=>!!a.reserved),[false,true]);
    const next = result.dice.find(row=>row.id===d.id && row.carriedIn===1);
    assert.equal(next.type,d.type);
    assert.equal(next.spent,1);
    assert.ok(d.experiment.endsWith(d.type==='attack'?'有备无患入池':'有备无患指定'));
  }
});

test('crew synergy counts net dice use and distinguishes an expired partner from actual reuse', async () => {
  for (const mode of ['assigned','pool']) {
    const setup = initial();
    setup.campaign.upgradeTrial = {id:'paired_refund',mode};
    setup.campaign.upgrades = ['paired_refund'];
    const rec = new PlaytestRecorder(setup);
    rec.add('phase_roll',at,{attack:[3,3],movement:[],carriedPip:null});
    rec.upgrade(at,'paired_refund','pairRefund',1,0,'attack',false,1);
    rec.upgrade(at,'paired_refund','pairRefund',0,1,'attack 3');
    rec.upgrade(at,'paired_refund','refundSpent',1,0);
    const used = mode === 'pool';
    if (used) rec.upgrade(at,'paired_refund','refundSpent',0,1,'attack 3');
    rec.endPhase(at,'player_ended',[{type:'attack',pip:3,used:true},
      {type:'attack',pip:3,returned:true,used}], null, () => ['single']);
    rec.finish('victory',at);
  }
  const r = analyze(await readPlaytestLibrary());
  const fixed = r.dice.find(d=>d.experiment.endsWith('默契车组指定'));
  assert.deepEqual([fixed.spent,fixed.left,fixed.retained,fixed.complete],[1,1,0,true]);
  assert.equal(fixed.available[0].returned,true);
  const pool = r.dice.find(d=>d.experiment.endsWith('默契车组入池'));
  assert.deepEqual([pool.spent,pool.left,pool.complete],[2,0,true]);
  assert.equal(r.evidence.filter(d=>d.metric==='pairRefund' && d.effects).length,2);
  assert.equal(r.evidence.filter(d=>d.metric==='refundSpent' && d.effects).length,1);
});

test('matching faces, initially enabled actions and actual use have distinct counts', async () => {
  const rec = new PlaytestRecorder({ ...initial(), campaign:{ id:'test', segment:2, stages:3,
    upgrades:['smoke_launcher','automatic_extinguisher'] } });
  const { observeUpgradePool } = methods.loadProjectTs('../../assets/scripts/core/CampaignUpgradeEvidence.ts');
  observeUpgradePool(rec,at,['smoke_launcher','automatic_extinguisher'],{subPhase:'misc'},[2,3,4],false,
    id => id === 'smoke_launcher');
  rec.upgrade(at,'smoke_launcher','face',0,1);
  rec.finish('exit',at);
  const report = analyze(await readPlaytestLibrary());
  assert.deepEqual(report.evidence.map(r => [r.opportunities,r.enabledAtRoll,r.effects]),[[2,2,1],[2,0,0]]);
});
