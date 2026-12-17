const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compare, enumerate } = require('../tools/diceRelief.js');
const { analyze, merge } = require('../tools/playtestAnalysis.js');

test('one-step payment comparison respects costs, single use and the result of a paid reroll', () => {
  assert.deepEqual(compare([2], {reserve:2}).scores,{base:0,carry:6,adjust:0,reroll:0});
  assert.deepEqual(compare([1,2]).scores,{base:0,carry:0,adjust:0,reroll:2});
  assert.deepEqual(compare([1,4]).scores,{base:0,carry:0,adjust:6,reroll:2});
  assert.deepEqual(compare([1,2,3],{reserve:2}).scores,{base:0,carry:6,adjust:6,reroll:3});
  assert.deepEqual(compare([1,2,3],{noDriver:true,reserve:2}).scores,{base:0,carry:0,adjust:0,reroll:2});
  assert.deepEqual(compare([1,2],{gear:true}).plans,{});
  assert.deepEqual(compare([2,4],{gear:true}).scores,{base:0,carry:0,adjust:6,reroll:3});
  assert.throws(()=>compare([0,7]));
  assert.throws(()=>enumerate(7));
});

test('enumeration counts ordered hands, never choosing a payment after a reroll', () => {
  assert.deepEqual(enumerate(2,{reserve:2}),{hands:36,denominator:216,
    totals:{base:144,carry:180,adjust:180,reroll:168}});
  assert.deepEqual(enumerate(3,{reserve:2}).totals,{base:192*6,carry:210*6,adjust:216*6,reroll:204*6});
  assert.deepEqual(enumerate(3,{reserve:2,noDriver:true}).totals,
    {base:152*6,carry:152*6,adjust:189*6,reroll:152*6+64*2});
  assert.equal(enumerate(3,{gear:true}).totals.base,210*6);
  assert.equal(enumerate(5).totals.base,6**6);
  assert.equal(enumerate(2,{noDriver:true}).totals.base,20*6);
  assert.equal(enumerate(2,{gear:true}).totals.base,30*6);
});

function sample(id='a') {
  const events=[];
  const add=(kind,step,details={},pools)=>events.push({
    kind,step,details,pools,sequence:events.length+1,turn:1,elapsedMs:100*events.length
  });
  const pool=(type,actions)=>({type,rolled:1,carriedIn:0,spent:0,left:1,retained:0,
    available:[{index:0,pip:2,actions}]});
  add('phase_roll','attack',{attack:[2],movement:[2]});
  add('reserve_open','attack');
  add('reserve_cancel','attack');
  add('reserve_open','attack');
  add('reserve_pick','attack');
  const a=pool('attack',['load']), m=pool('movement',['turn']);
  m.retained=1;m.available[0].reserved=true;
  add('phase_end','attack',{reason:'player_ended',reservedId:'m1'},[a,m]);
  add('phase_roll','misc',{other:[2]});
  add('advance','misc');
  add('phase_end','misc',{reason:'player_ended'},[pool('misc',[])]);
  return {schema:1,id,runId:'run1',attempt:1,build:'example',initial:{mission:{id:'m'},reason:'new'},
    end:{reason:'exit'},events};
}
const feedback={key:'a:turn:1',origin:'player',reason:'faces',goal:'test goal',alternative:'test alternatives'};
const review=(record,note)=>analyze({records:[record],feedback:note?[note]:[]}).relief;

test('a no-action misc pool alone cannot confirm a player was stuck', () => {
  const r=sample();
  const result=review(r);
  assert.equal(result.turns.length,1);
  assert.equal(result.turns[0].poolKeys.length,3);
  const g=result.groups[0];
  assert.deepEqual([g.full,g.left,g.miscSkipped,g.miscNoAction,g.miscConfirmations,g.reserveMedianMs],[1,1,1,1,1,300]);
  assert.equal(g.blockedRate,null);
  for(const fields of [{alternative:' '},{goal:''},{origin:'simulation'},{origin:''}]){
    assert.equal(review(r,{...feedback,...fields}).groups[0].blockedRate,null);
  }
  for(const reason of ['unclear','kept','finished','stopped','alternative','restricted','other']){
    assert.equal(review(r,{...feedback,reason}).groups[0].blockedRate,0);
  }
  const batch=merge([[r],{records:[r],feedback:[feedback]}]);
  const evidence=analyze(JSON.parse(JSON.stringify(batch))).relief;
  assert.equal(evidence.groups[0].blockedRate,1);
  assert.equal(evidence.turns[0].alternative,feedback.alternative);
});

test('truncation, missing phases, unknown menus, mid-phase loads and manual reservation cannot create false positives', () => {
  for(const change of [
    r=>r.omittedEvents=1, r=>r.end=null, r=>r.end.reason='debug_skip', r=>r.events.pop(),
    r=>r.events.at(-1).pools[0].available=null, r=>r.events[5].pools[0].rolled=null,
    r=>r.events[5].pools.pop(), r=>r.events.shift(), r=>r.events[6].details.other.push(2),
    r=>r.events[5].pools[0].left=2,
    r=>{for(const p of [r.events[5].pools[0],r.events.at(-1).pools[0]]) Object.assign(p,{left:0,spent:1,available:[]});},
  ]){
    const r=sample();change(r);
    assert.equal(review(r,feedback).groups[0].blockedRate,null);
  }
});

test('same run and turn after retry remain separate, different experiments do not pool their interviews', () => {
  const a=sample(), b=sample('b'), c=sample('c');
  b.attempt=2;b.previousId='a';b.initial.reason='retry';
  c.runId='run2';c.experiment='other';
  const result=analyze({records:[a,b,c],feedback:[feedback,{...feedback,key:'b:turn:1',reason:'unclear'}]}).relief;
  assert.equal(result.groups.length,2);
  assert.deepEqual(result.groups.map(g=>[g.observed,g.reviewed,g.unclear,g.blockedRate]),[[2,2,1,0.5],[1,0,0,null]]);
});
