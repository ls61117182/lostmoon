const test = require('node:test');
const assert = require('node:assert/strict');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

const History = sceneMethods(['combatLogDisplayLine'], {
  t: key => ({
    'battleLog.combat.resultMiss': '未命中',
    'battleLog.combatMg.hit': '击毁',
  })[key] ?? key,
  unitDisplayName: kind => kind,
  combatLogDamageOutcomeLabel: () => assert.fail('MG hits use their own settlement'),
});

for (const key of ['battleLog.combatMg', 'battleLog.combatMgAI']) {
  for (const [primaryHit, secondaryHit] of [
    [false, true], [true, false], [true, true], [false, false],
    [true, undefined], [false, undefined],
  ]) {
    test(`${key}: history summarizes MG hits ${primaryHit}/${secondaryHit}`, () => {
      const history = new History();
      const entry = JSON.parse(JSON.stringify({
        key,
        replay: {
          kind: 'attack', mg: true,
          attackerKind: 'panzer4', targetKind: 'infantry',
          attackerTone: key === 'battleLog.combatMg' ? 'player' : 'enemy',
          targetTone: 'ally',
          report: { hit: primaryHit },
          secondaryMGReport: secondaryHit === undefined ? undefined : { hit: secondaryHit },
        },
      }));
      const hit = primaryHit || secondaryHit === true;
      const result = hit ? '击毁' : '未命中';
      const text = history.combatLogDisplayLine(entry);
      const rich = history.combatLogDisplayLine(entry, true);
      assert.equal(text, `panzer4 → infantry：${result}`);
      assert.equal(rich.replace(/<[^>]+>/g, ''), text);
      const favorable = key === 'battleLog.combatMg' ? hit : !hit;
      assert.ok(rich.includes(`<color=${favorable ? '#72f08a' : '#ff6b6b'}>${result}</color>`));
      assert.equal(entry.replay.report.hit, primaryHit, 'preserve each weapon result for replay');
    });
  }
}
