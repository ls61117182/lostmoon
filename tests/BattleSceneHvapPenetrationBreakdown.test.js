const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const { diceRuleView, loadProjectTs } = require('./helpers/BattleSceneMethods.cjs');
const { t } = loadProjectTs('../../assets/scripts/core/Lang.ts');
const lang = fs.readFileSync(path.join(root, 'data/lang.csv'), 'utf8');

test('HVAP penetration bonus is folded into the penetration row', () => {
  for (const bonus of [0, 2]) {
    const labels = [];
    const report = { armor: 12, penetration: 3 + bonus, penetrationBreakdown: {
      basePenetration: 3, penetrationBonus: bonus, effectiveRange: 4, effectiveRangeBonus: bonus,
      distance: 1, rangePenalty: 0,
    } };
    diceRuleView.populateDiceRulePenView({}, { report }, 520, 430, {
      makeLabel: (_, value) => labels.push(value), drawDivider() {},
    });
    assert.deepEqual(labels.slice(0, 4), [
      t(bonus ? 'dice.rule.hvapPen' : 'dice.rule.basePen'), String(3 + bonus),
      t('dice.rule.effectiveRange'), String(4 + bonus),
    ]);
    assert.equal(labels.filter(v => v === t('dice.rule.hvapPen')).length, Number(bonus !== 0));
    assert.equal(labels.at(-1), String(12 - (3 + bonus)));
  }
});

test('normal and HVAP penetration labels are localized', () => {
  assert.match(lang, /^dice\.rule\.basePen,穿深,Penetration$/m);
  assert.match(lang, /^dice\.rule\.hvapPen,HVAP穿深,HVAP Penetration$/m);
});
