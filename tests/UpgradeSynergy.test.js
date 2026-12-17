const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const S = require('../tools/upgradeSynergy.js');
const codes = (s,...ids) => S.choices(s,ids).map(a=>a.code);

test('every configured upgrade has an evidence reference and one cell per unordered pair', () => {
  const ids = fs.readFileSync('data/campaign_upgrades.csv','utf8').trim().split(/\r?\n/).slice(1).map(r=>r.split(',')[0]);
  assert.deepEqual(S.cards.filter(c=>!c.trial).map(c=>c.id),ids);
  assert.equal(new Set(S.cards.map(c=>c.id)).size,22);
  for (const card of S.cards) assert.ok(card.cap && card.condition && fs.existsSync(card.reference),card.reference);
  assert.equal(S.pairs.length,231);
  assert.equal(S.pairs.filter(p=>!p.trial).length,171);
  const rows = fs.readFileSync('docs/UpgradeSynergy.md','utf8').split('| 编号及强化 |')[1].split(/\r?\n\r?\n/)[0].split(/\r?\n/)
    .filter(line=>/^\| \d\d [^|]+ \|/.test(line)).map(row=>row.split('|').slice(1,-1).map(v=>v.trim()));
  assert.equal(rows.length,19);
  const configured = S.cards.filter(c=>!c.trial);
  for (const a of configured) {
    assert.equal(rows[a.n-1][0],String(a.n).padStart(2,'0')+' '+a.name);
    assert.deepEqual(rows[a.n-1].slice(1),configured.map(b=>a===b?'—':S.kinds[S.pair(a.n,b.n).kind][1]));
  }
  assert.equal(new Set(S.pairs.map(p=>p.a.id+'-'+p.b.id)).size,231);
  for (const p of S.pairs) {
    assert.ok(S.kinds[p.kind] && p.resource && p.order);
    assert.deepEqual(S.pair(p.b.n,p.a.n),p);
  }
  assert.throws(()=>S.pair(1,1));
  assert.equal(S.pair(11,17).kind,'cost');
  assert.equal(S.pair(8,21).kind,'overlap');
  assert.equal(S.pair(17,22).kind,'block');
  assert.equal(S.pair(20,21).kind,'risk');
  assert.equal(S.pair(8,22).kind,'plus');
  assert.equal(S.csv().split('\r\n').length,172);
  assert.equal(S.csv(true).split('\r\n').length,232);
  assert.ok(!S.csv().includes('有备无患'));
  assert.deepEqual([1,2,3,4,5].map(n=>(100*S.chance(n)).toFixed(1)),['31.4','54.1','70.2','81.2','88.7']);
});

test('fixed deal, payment, role gates, split pairs and invalid or repeated payments', () => {
  const s=S.start();
  assert.deepEqual(s.dice.map(d=>d.pip),[1,2,3,3,5,6,1,2,4,5]);
  assert.deepEqual(codes(s,'A3','A4'),['loader','gunner']);
  assert.deepEqual(codes(S.start({noGunner:true}),'A3','A4'),['loader']);
  assert.deepEqual(codes(S.start({noLoader:true}),'A3','A4'),['gunner']);
  assert.deepEqual(codes(s,'A1','M1'),[]);
  assert.deepEqual(codes(s,'A3','A3'),[]);
  const paid=S.commit(s,['A3','A4'],'loader');
  assert.equal(S.finish(paid).left,8);
  assert.equal(S.finish(s).left,10);
  assert.deepEqual(codes(S.commit(s,['A3'],'mg'),'A3','A4'),[]);
  assert.throws(()=>S.commit(paid,['A4'],'mg'));
  assert.throws(()=>S.commit(s,['A1','M1'],'loader'));
});

test('only the original successful pair can return a single-use die', () => {
  const s=S.start({refund:true,adjacent:true,reserve:true});
  const move=S.commit(s,['M2','M1'],'adjacent');
  assert.equal(move.refundUsed,false);
  assert.equal(move.adjacentUsed,true);
  const paid=S.commit(move,['A4','A3'],'gunner');
  assert.equal(S.finish(paid).left,7);
  assert.equal(paid.refundUsed,true);
  assert.equal(paid.dice.find(d=>d.id==='A3').returned,true);
  assert.deepEqual(codes(paid,'A3'),['mg']);
  assert.throws(()=>S.finish(paid,'A3'));
  assert.deepEqual(codes(paid,'A4','A3'),[]);
  const spent=S.commit(paid,['A3'],'mg');
  assert.equal(S.finish(spent).left,6);
  assert.throws(()=>S.commit(spent,['A3'],'mg'));
  const charged=S.commit({...s,refundUsed:true},['A3','A4'],'gunner');
  assert.equal(S.finish(charged).left,8);
});

test('adjacent movement cannot duplicate cheaper actions, mix categories or bypass the driver', () => {
  const s=S.start({adjacent:true});
  assert.deepEqual(codes(s,'M1','M2'),['adjacent']);
  for (const pair of [['M3','M4'],['M1','M3'],['A1','A2'],['A1','M2']]) assert.deepEqual(codes(s,...pair),[]);
  for (const rule of ['noDriver','gear']) assert.deepEqual(codes(S.start({adjacent:true,[rule]:true}),'M1','M2'),[]);
  assert.deepEqual(codes({...s,adjacentUsed:true},'M1','M2'),[]);
  assert.deepEqual(codes(S.start({gear:true}),'M1'),['advance','reverse']);
});

test('one slot, automatic minimum, explicit fallback, no returned dice and no duplication', () => {
  assert.throws(()=>S.start({auto:true,reserve:true}));
  let s=S.start({auto:true,rack:true,reserve:true,replace:true});
  assert.equal(S.finish(s).carry,'A1');
  assert.deepEqual(S.finish(s,'M4'),{left:10,carry:'M4',type:'move',pip:5,source:'指定'});
  s=S.commit(S.commit(s,['A1'],'load'),['A2'],'load');
  s=S.commit(s,['A3','A4'],'gunner');
  assert.equal(S.finish(s).pip,5);
  s=S.commit(s,['A5'],'load');
  assert.equal(S.finish(s).pip,6);
  assert.throws(()=>S.finish(s,'A5'));
  assert.equal(S.finish(S.commit(s,['A6'],'gun')).carry,null);
  assert.throws(()=>S.finish(S.start(),'A1'));
  const r=S.commit(S.start({refund:true,auto:true}),['A3','A4'],'loader');
  assert.equal(S.finish(S.commit(S.commit(r,['A1'],'load'),['A2'],'load')).pip,5);
});

test('all reachable fixed-hand payments strictly decrease the remaining dice count', () => {
  const seen=new Set();
  function visit(s) {
    const key=s.dice.map(d=>d.used?'x':d.returned?'r':'o').join('')+Number(s.refundUsed)+Number(s.adjacentUsed);
    if (seen.has(key)) return;
    seen.add(key);
    const ids=s.dice.filter(d=>!d.used).map(d=>d.id);
    const selections=ids.flatMap(id=>[[id],...ids.filter(b=>id!==b).map(b=>[id,b])]);
    for (const selection of selections) for (const action of S.choices(s,selection)) {
      const next=S.commit(s,selection,action.code);
      assert.ok(S.finish(next).left < ids.length);
      visit(next);
    }
  }
  visit(S.start({refund:true,adjacent:true,rack:true}));
  assert.ok(seen.size>=1024);
});
