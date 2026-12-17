const {test}=require('node:test');
const assert=require('node:assert/strict');
const {finishPractice, readPracticeRecords}=require('./helpers/BattleSceneMethods.cjs').loadProjectTs('../../assets/scripts/core/PracticeScore.ts');
function storage(t) {
  const data=new Map();
  global.localStorage={getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v)};
  t.after(()=>{delete global.localStorage;});
  return data;
}
test('one complete win is kept, ordered by stars, losses and turns',t=>{
  const data=storage(t);
  const submit=(stars,losses,turns,won=true)=>finishPractice('rescue','driver',won,{stars,losses,turns}).status;
  assert.equal(submit(0,1,9,false),'defeat');
  assert.equal(data.size,0);
  assert.equal(submit(0,0,4),'first');
  assert.equal(submit(2,1,10),'better');
  assert.equal(submit(2,0,11),'better');
  assert.equal(submit(2,0,9),'better');
  assert.equal(submit(2,0,9),'equal');
  assert.equal(submit(2,1,2),'behind');
  assert.equal(submit(1,0,3),'behind');
  assert.equal(submit(0,0,1,false),'defeat');
  assert.deepEqual(readPracticeRecords('rescue').driver,{stars:2,losses:0,turns:9});
});
test('practice records are isolated by profile, seed and crew',t=>{
  const data=storage(t);
  const run={stars:1,losses:0,turns:6};
  finishPractice('breakout','command',true,run);
  assert.deepEqual(readPracticeRecords('rescue'),{});
  assert.deepEqual(readPracticeRecords('breakout'),{command:run});
  data.set('lone_sherman_auth_session_v1',JSON.stringify({mode:'online',username:'test'}));
  assert.deepEqual(readPracticeRecords('breakout'),{});
  assert.ok([...data.keys()].some(k=>k.endsWith(':2402:command')));
});
test('corrupt and unavailable storage do not prevent settlement',t=>{
  const data=storage(t), run={stars:0,turns:3,losses:2};
  finishPractice('rescue','regular',true,run);
  const key=[...data.keys()][0];
  for(const broken of ['{','null','{"turns":0,"stars":99,"losses":0}']){
    data.set(key,broken);
    assert.deepEqual(readPracticeRecords('rescue'),{});
  }
  localStorage.setItem=()=>{throw Error('full')};
  assert.equal(finishPractice('rescue','regular',true,run).status,'unavailable');
  localStorage.getItem=()=>{throw Error('disabled')};
  assert.equal(readPracticeRecords('rescue'),undefined);
});
