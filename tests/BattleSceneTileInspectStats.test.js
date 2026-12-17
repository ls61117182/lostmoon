const assert = require('node:assert/strict');
const test = require('node:test');
const { loadProjectTs } = require('./helpers/BattleSceneMethods.cjs');

const { buildUnitInspectStats } = loadProjectTs('../../assets/scripts/view/BattleTileInspectContent.ts');
const { HexMap } = loadProjectTs('../../assets/scripts/core/HexGrid.ts');
const { t } = loadProjectTs('../../assets/scripts/core/Lang.ts');

const road = { pos: { q: 0, r: 0 }, terrain: 'road' };
const mud = { pos: { q: -1, r: 0 }, terrain: 'mud' };
const tank = {
  kind: 'sherman', pos: road.pos, facing: 0,
  stats: {
    footprintLength: 2, firepower: 3, armorFront: 6, armorFrontSide: 5, armorRearSide: 3,
    armorRear: 2, penetration: 7, gunMantletArmor: 4, effectiveRange: 8,
  },
  crew: { commander: false, gunner: false, loader: false, driver: false, coDriver: false },
};
const classic = { gameMode: 'classic', isPlayer: false };
const hardcore = { gameMode: 'hardcore', isPlayer: false };

test('tank columns follow the selected rules and retain their value order', () => {
  const standard = buildUnitInspectStats(tank, road, classic);
  assert.deepEqual(standard.armor.values, [6, 5, 3, 2, 7]);
  const detailed = buildUnitInspectStats(tank, road, hardcore);
  assert.deepEqual(detailed.armor.heads, [
    ...standard.armor.heads, t('tileInspect.colGunMantlet'), t('tileInspect.colEffectiveRange'),
  ]);
  assert.deepEqual(detailed.armor.values, [6, 5, 3, 2, 7, 4, 8]);
  assert.equal(standard.firepower, t('tileInspect.firepower', { base: 3, value: 3 }));
});

test('two-hex firepower accounts for the rear terrain and the player terrain upgrade', () => {
  const map = new HexMap(2, 1);
  map.set(road);
  map.set(mud);
  const player = { ...hardcore, map, isPlayer: true };
  assert.equal(buildUnitInspectStats(tank, road, { ...hardcore, map }).firepower,
    t('tileInspect.firepower', { base: 3, value: 2 }));
  assert.equal(buildUnitInspectStats(tank, road, player).firepower,
    t('tileInspect.playerFirepower', { base: 3, value: 2 }));
  assert.equal(buildUnitInspectStats(tank, road, { ...player, campaignUpgrades: ['wide_tracks'] }).firepower,
    t('tileInspect.playerFirepower', { base: 3, value: 3 }));
});

test('infantry range and bunker slit are shown only under applicable rules', () => {
  const infantry = { kind: 'infantry', stats: { effectiveRange: 4 } };
  assert.equal(buildUnitInspectStats(infantry, road, classic).effectiveRange, undefined);
  const infantryDetails = buildUnitInspectStats(infantry, road, hardcore);
  assert.equal(infantryDetails.effectiveRange, t('tileInspect.effectiveRange', { n: 4 }));
  assert.equal(infantryDetails.armor, undefined);
  assert.equal(infantryDetails.firepower, undefined);

  const bunker = { kind: 'heavy_artillery', stats: { ...tank.stats, shootingPortHitThreshold: 11 } };
  assert.equal(buildUnitInspectStats(bunker, road, classic).bunkerSlit, undefined);
  const details = buildUnitInspectStats(bunker, road, hardcore);
  assert.equal(details.bunkerSlit, t('tileInspect.bunkerSlit', { n: 11 }));
  assert.deepEqual(details.armor.values, [6, 5, 3, 2, 7, 8]);
});
