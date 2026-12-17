const { loadProjectTs } = require('./helpers/BattleSceneMethods.cjs');
const { collectUnitInspectStatusLines } = loadProjectTs('../../assets/scripts/view/BattleTileInspectContent.ts');
const { t } = loadProjectTs('../../assets/scripts/core/Lang.ts');
const { deepEqual } = require('node:assert/strict');

const unit = { id: 'player-tank', kind: 'sherman', loaded: true, hatchOpen: true };
const context = { units: [unit], isPlayer: true, gameMode: 'hardcore', hasSmoke: false };
deepEqual(collectUnitInspectStatusLines(unit, context), []);
const damaged = { ...unit, radioDamaged: true };
deepEqual(collectUnitInspectStatusLines(damaged, context), [t('tileInspect.status.radioDamaged')]);
deepEqual(collectUnitInspectStatusLines(damaged, { ...context, gameMode: 'classic' }), []);
deepEqual(collectUnitInspectStatusLines(damaged, { ...context, hasSmoke: true }), [
  t('tileInspect.status.radioDamaged'), t('tileInspect.status.smoked'),
]);
deepEqual(collectUnitInspectStatusLines({ kind: 'infantry', hidden: true, smoked: true }, {
  ...context, isPlayer: false,
}), [t('tileInspect.status.hidden'), t('tileInspect.status.smoked')]);

const rider = { id: 'rider', kind: 'infantry', mountedOnUnitId: unit.id };
const passengerContext = { ...context, units: [unit, rider] };
deepEqual(collectUnitInspectStatusLines(unit, passengerContext), [t('tankRiding.carrying')]);
deepEqual(collectUnitInspectStatusLines(rider, { ...passengerContext, isPlayer: false }), [
  t('tankRiding.status', { tank: t('unit.name.sherman') }),
]);

console.log('BattleScene abnormal tile-status checks passed.');
