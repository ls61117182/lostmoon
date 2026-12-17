'use strict';
// Offline counterfactual for one goal: can this movement hand pay for one advance?
// The reroll decision is made before the result is known. Scores are in sixths.
const DiceRelief = (() => {
  function canAdvance(hand, rules = {}) {
    return hand.some(p => p >= 5 || (p === 1 && rules.gear))
      || (!rules.noDriver && new Set(hand).size < hand.length);
  }

  function compare(hand, rules = {}) {
    const face = p => Number.isInteger(p) && p >= 1 && p <= 6;
    if (!Array.isArray(hand) || !hand.length || hand.length > 6 || !hand.every(face)
      || (rules.reserve != null && !face(rules.reserve))) throw Error('需要 1～6 颗合法移动骰');
    const base = canAdvance(hand, rules) ? 6 : 0;
    const carry = rules.reserve == null ? base : 6 * Number(canAdvance([...hand, rules.reserve], rules));
    const scores = { base, carry, adjust:base, reroll:base };
    const plans = {};
    if (base || hand.length < 2) return { scores, plans };
    for (let cost=0; cost<hand.length; cost++) {
      for (let target=0; target<hand.length; target++) {
        if (target === cost) continue;
        const rest = hand.filter((_,i) => i !== cost && i !== target);
        const wins = [1,2,3,4,5,6].filter(p => canAdvance([...rest,p], rules));
        const adjusted = wins.find(p => Math.abs(p-hand[target]) === 1);
        if (adjusted && !scores.adjust) {
          scores.adjust = 6;
          plans.adjust = { cost, target, result:adjusted };
        }
        if (wins.length > scores.reroll) {
          scores.reroll = wins.length;
          plans.reroll = { cost, target, wins };
        }
      }
    }
    return { scores, plans };
  }

  function enumerate(count, rules = {}) {
    if (!Number.isInteger(count) || count < 1 || count > 6) throw Error('骰数须在 1～6 之间');
    const totals = { base:0, carry:0, adjust:0, reroll:0 };
    const hand = [];
    function visit() {
      if (hand.length === count) {
        const {scores} = compare(hand, rules);
        for (const key of Object.keys(totals)) totals[key] += scores[key];
        return;
      }
      for (let p=1; p<=6; p++) {
        hand.push(p);
        visit();
        hand.pop();
      }
    }
    visit();
    return { hands:6**count, denominator:6**(count+1), totals };
  }
  return { canAdvance, compare, enumerate };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = DiceRelief;
