const assert = require('node:assert/strict');
const { test } = require('node:test');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');
const core = name => sceneMethods.loadProjectTs(`../../assets/scripts/core/${name}.ts`);
const combat = core('Combat');
const { getGameModeConfig } = core('GameMode');
const { HexMap } = core('HexGrid');
const { getUnitStats } = core('UnitDB');
const { createTankCrew } = core('types');

function unit(kind, q, sideId, facing) {
  const stats = getUnitStats(kind);
  return {
    id: `${kind}_${q}`, kind, pos: { q, r: 0 }, faction: stats.faction, sideId,
    stats, crew: createTankCrew(stats), facing, turretFacing: facing, visionRange: 8,
    gunnerVisionRange: 8, hatchOpen: true, loaded: true, loadedShell: 'ap',
  };
}

function battlefield() {
  const map = new HexMap(10, 6);
  for (let q = -3; q <= 6; q++) for (let r = -3; r <= 2; r++) map.set({ pos: { q, r }, terrain: 'field' });
  return map;
}

test('the scene previews and rolls a selected AP, HVAP or HE shot with identical modifiers and thresholds', () => {
  let rolled;
  const Scene = sceneMethods([
    'playerWeaponContext', 'playerMainGunContext', 'playerMainGunTargetRejection',
    'playerMainGunHitThresholdModifierDetails', 'shotPreviewContextAt', 'tryAttack', 'openShotPreview',
  ], {
    ...combat, ...core('types'), ...core('Suppression'), ...core('Ambush'), ...core('CampaignUpgrade'),
    HexMap, getGameModeConfig, GameSession: { gameMode: 'hardcore', isPvp: false },
    Color: class {}, t: key => key,
    STATUS_TITLE_COLOR: '', HUD_TEXT_COLOR: '', formatArmorFaceText: face => face,
    hitThresholdRows: (...values) => sceneMethods.diceRuleView.hitThresholdRows(...values, key => key),
    rollAttack(ctx, rng) { return (rolled = combat.rollAttack(ctx, rng)); },
    rollHighExplosiveAttack(ctx, rng) { return (rolled = combat.rollHighExplosiveAttack(ctx, rng)); },
  });
  for (const shell of ['ap', 'hvap', 'he']) {
    const map = battlefield();
    const attacker = unit('sherman', 0, 'player', 0);
    const target = unit('panzer4', 2, 'enemy', 3);
    attacker.loadedShell = shell;
    attacker.lockedFireTargetId = target.id;
    map.get(target.pos).hasBuilding = true;
    let diceCalls = 0;
    const previewLabels = [];
    const scene = new Scene();
    Object.assign(scene, {
      mission: { map, sherman: attacker, data: { theater: 'europe' }, smokeHexes: new Set() },
      phase: 'player', playerStep: 'attack', outcome: 'ongoing', phaseDice: [{ used: false }, { used: false }],
      selectedGunDieIdx: 0, selectedMGDieIdx: -1, selectedGunDoublesIdx: 1, selectedGunHitThresholdModifier: -2,
      campaignUpgradeIds: ['improved_optics'], allUnits: () => [attacker, target],
      isHexVisible: () => true, isUnitVisible: () => true, playerMainGunHexTargets: () => [target],
      currentWeather: () => 'rain', canTurretReachDirection: () => true, turretTargetDirection: () => 0,
      protagonistForAttackTarget: () => attacker, rng: { d6: () => { diceCalls++; return 6; } },
      isBusy: () => false, mainGunLoadingLabel: () => shell,
      openBattleInspection: (title, paint) => { assert.equal(title, 'attack.preview.title'); paint({}, 480, 8); },
      makeBattleModalLabel: (_content, text) => previewLabels.push(text),
      hideTurretTargetOverlayForCommittedAction() {}, startShermanTurretAim() {}, spawnFloater() {},
      rollHighExplosiveCollateralResults: () => [], highExplosivePanelReport: report => report,
      updateHUD() {}, redraw() {}, showGunAimWarning: reason => assert.fail(reason),
    });
    scene.campaignUpgradeIds = [];
    const baseline = combat.playerShotProbability(scene.shotPreviewContextAt(target.pos));
    assert.ok(!baseline.hitModifiers.some(m => m.labelKey === 'campaignUpgrade.improvedOptics.name'));
    scene.campaignUpgradeIds = ['improved_optics'];
    const preview = combat.playerShotProbability(scene.shotPreviewContextAt(target.pos));
    assert.equal(preview.checks[0].threshold, baseline.checks[0].threshold - 1);
    scene.openShotPreview(target.pos);
    for (const label of ['attack.preview.cost', shell, 'dice.rule.weather', 'dice.rule.precisionFire',
      'campaignUpgrade.improvedOptics.name', 'dice.rule.lockedFire']) assert(previewLabels.includes(label), label);
    assert.equal(diceCalls, 0);
    assert.equal(attacker.lockedFireTargetId, target.id);
    assert.deepEqual(scene.phaseDice.map(die => die.used), [false, false]);
    scene.tryAttack(target);
    assert(diceCalls > 0);
    assert.equal(preview.checks[0].threshold, rolled.threshold);
    assert.equal(rolled.hitModifiers.find(m => m.labelKey === 'campaignUpgrade.improvedOptics.name').value, -1);
    assert.equal(preview.checks[0].probability, combat.probHit2d6(rolled.threshold));
    assert.deepEqual(preview.hitBreakdown, rolled.hitBreakdown);
    assert.deepEqual(preview.hitModifiers, rolled.hitModifiers);
    assert.equal(preview.hitBreakdown.weather, 1);
    for (const key of ['dice.rule.precisionFire', 'campaignUpgrade.improvedOptics.name', 'dice.rule.lockedFire']) {
      assert(preview.hitModifiers.some(modifier => modifier.labelKey === key), key);
    }
    if (shell === 'he') {
      assert.equal(preview.checks.find(check => check.labelKey === 'attack.preview.destroyOnHit').threshold, rolled.destroyThreshold);
    } else {
      assert.equal(preview.penetration.threshold, rolled.penThreshold);
    }
  }
});

test('combined machine-gun preview matches independent coaxial and hull rolls', () => {
  const attacker = unit('maus', 0, 'player', 0);
  const target = unit('german_infantry', 1, 'enemy', 3);
  const map = battlefield();
  const ctx = {
    attacker, target, map, attackKind: 'mg', tankMachineGun: 'both',
    hardcoreTankMachineGuns: true, expandedTurretDirections: true,
  };
  const preview = combat.playerShotProbability(ctx);
  assert.equal(preview.checks.length, 2);
  let anyHit = 0;
  const hits = [0, 0];
  for (let coaxial = 1; coaxial <= 6; coaxial++) for (let hull = 1; hull <= 6; hull++) {
    const dice = [coaxial, hull];
    const reports = combat.rollSelectedTankMachineGunAttacks(ctx, { d6: () => dice.shift() });
    reports.forEach(({ report }, i) => {
      assert.equal(preview.checks[i].threshold, report.threshold);
      assert.deepEqual(preview.checks[i].hitBreakdown, report.hitBreakdown);
      if (report.hit) hits[i]++;
    });
    if (reports.some(({ report }) => report.hit)) anyHit++;
  }
  assert.deepEqual(preview.checks.map(check => check.probability), hits.map(hits => hits / 36));
  assert(Math.abs(preview.combinedMGProbability - anyHit / 36) < 1e-12);
});

test('fog tiles and the unseen half of a visible vehicle never expose shot probabilities or dynamic tile status', () => {
  const Scene = sceneMethods([
    'playerMainGunHexTargets', 'playerMachineGunHexTargets', 'drawAttackableHighlights', 'playerWeaponTargetHexKeys',
    'shotPreviewContextAt', 'openShotPreview', 'fillTileInspectScrollContent',
  ], {
    ...combat, ...core('Suppression'), ...core('types'), HexMap,
    GameSession: { gameMode: 'hardcore', isPvp: false }, t: key => key,
    buildTileInspectTerrainText: (_tile, ctx) => {
      assert.equal(ctx.hasSmoke, false);
      assert.equal(ctx.hasBunker, false);
      assert.equal(ctx.units.length, 0);
      return 'terrain';
    },
    tileInspectVisibleEdges: () => [],
    renderTileInspectContent: (_content, _width, _padding, ctx) => {
      assert.equal(ctx.units, 'tileInspect.unitUnknown');
      return 1;
    },
  });
  const map = battlefield();
  const attacker = unit('sherman', 0, 'player', 0);
  const visibleTank = unit('maus', 3, 'enemy', 0);
  const front = visibleTank.pos;
  const rear = { q: 2, r: 0 };
  const hidden = unit('heavy_artillery', 4, 'enemy', 0);
  const hiddenTile = map.get(hidden.pos);
  const visible = new Set([HexMap.keyOf(front)]);
  const scene = new Scene();
  const labels = [];
  Object.assign(scene, {
    g: {}, mission: { map, sherman: attacker, enemies: [visibleTank, hidden], smokeHexes: new Set(['4,0']), data: {} },
    phase: 'player', outcome: 'ongoing', playerStep: 'attack', selectedGunDieIdx: 0, selectedMGDieIdx: -1,
    phaseDice: [{ used: false }], isBusy: () => false,
    isHexVisible: pos => visible.has(HexMap.keyOf(pos)),
    isUnitVisible: target => target.id === visibleTank.id,
    playerMainGunTargets: () => [visibleTank, hidden],
    playerMainGunContext: target => {
      assert.equal(HexMap.keyOf(target.pos), '3,0');
      return { attacker, target, map, shellType: 'ap' };
    },
    playerMGContext: target => {
      assert.equal(HexMap.keyOf(target.pos), '3,0');
      return { attacker, target, map };
    },
    playerMainGunTargetRejection: () => null, playerMGTargetRejection: () => 'attack.reason.notInfantry',
    drawShotPreview: pos => labels.push(HexMap.keyOf(pos)), canDirectlyAttackUrbanBuilding: () => false,
    canFireSmokeAt: tile => {
      assert.equal(HexMap.keyOf(tile.pos), '3,0', 'hidden smoke candidates must not be checked for markers');
      return true;
    },
    hasSmokeAt: () => assert.fail('unknown smoke must not be read'),
    hasBunkerAt: () => assert.fail('unknown bunker state must not be read'),
    unitsOnTileAxial: () => assert.fail('unknown occupants must not be read'),
    openBattleInspection: () => assert.fail('a stale marker on a hidden tile must not open details'),
  });
  scene.drawAttackableHighlights();
  assert.deepEqual(labels, ['3,0']);
  assert.equal(scene.shotPreviewContextAt(rear), null);
  assert.equal(scene.shotPreviewContextAt(hidden.pos), null);
  scene.openShotPreview(hidden.pos);
  assert.equal(scene.fillTileInspectScrollContent({}, 400, hiddenTile, 8), 1);
  scene.selectedMGDieIdx = 0;
  assert.equal(scene.shotPreviewContextAt(rear), null);
  assert.equal(scene.playerMachineGunHexTargets().length, 0);
  attacker.loadedShell = 'smoke';
  scene.selectedMGDieIdx = -1;
  assert.deepEqual(Array.from(scene.playerWeaponTargetHexKeys()), ['3,0']);
  visible.clear();
  scene.openShotPreview(front);
});

test('the map input opens details on the probability label and keeps an adjacent hex tap available', () => {
  const Scene = sceneMethods(['onTouchMap', 'tryOpenShotPreviewAt'], {
    UITransform: class {}, Vec3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } },
  });
  const scene = new Scene();
  const pos = { q: 2, r: 0 };
  const label = {
    active: true,
    getComponent: () => ({ width: 104, height: 24, convertToNodeSpaceAR: p => ({ x: p.x - 300, y: p.y - 180 }) }),
  };
  const opened = [];
  let mapTaps = 0;
  Object.assign(scene, {
    mission: {}, mapNode: { getComponent: () => null }, phase: 'player', outcome: 'ongoing',
    isBusy: () => false, previewPositions: new Map([[label, pos]]),
    openShotPreview: point => opened.push(point), pickTileAtScreenUi: () => { mapTaps++; return null; },
  });
  const tap = (x, y) => {
    const p = () => ({ x, y });
    scene.onTouchMap({ getStartLocation: p, getLocation: p, getUILocation: p });
  };
  tap(300, 180);
  assert.deepEqual(opened, [pos]);
  assert.equal(mapTaps, 0);
  tap(300, 203);
  assert.equal(mapTaps, 1);
  label.active = false;
  tap(300, 180);
  assert.deepEqual(opened, [pos]);
  assert.equal(mapTaps, 2);
});
