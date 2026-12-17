const fs = require('fs');
const assert = require('assert');

const battleScene = fs.readFileSync('assets/scripts/view/BattleScene.ts', 'utf8');

assert(
  /private\s+isCurrentCampaignSegmentTile\s*\(\s*pos:\s*Axial\s*\):\s*boolean/.test(battleScene),
  'BattleScene should identify whether a tile belongs to the active campaign segment',
);

assert(
  /private\s+canMoveToBattleTile\s*\(\s*pos:\s*Axial\s*\):\s*boolean/.test(battleScene),
  'BattleScene should centralize the normal battle tile movement check',
);

// Preview, normal movement and doubles now share one plan. Exercise both branches.
const Scene = require('./helpers/BattleSceneMethods.cjs')(['playerDrivePlan', 'driveActionUnavailable'], {
  GameSession: { isPvp: false }, neighbor: () => ({ q: 2, r: 0 }),
  isPlayerTankEvacDrive: (mission, from, facing, sign, to, options) => mission.evac && options.canExitTo(to),
  t: key => key,
});
const scene = Object.assign(new Scene(), {
  mission: { sherman: { facing: 0, pos: { q: 1, r: 0 } }, map: { get: () => ({}) }, evac: true },
  isCampaignNextSegmentEntry: p => p.q === 2, canMoveToBattleTile: () => false,
});
assert.equal(scene.playerDrivePlan(1, false).evacExit, true);
assert.equal(scene.driveActionUnavailable(1), null);
scene.mission.evac = false;
assert.ok(scene.playerDrivePlan(1, false).reason);
assert.ok(scene.driveActionUnavailable(1));

const driveActionUnavailable = battleScene.match(/private\s+driveActionUnavailable\s*\([^)]*\)\s*:\s*string\s*\|\s*null\s*{[\s\S]*?\n  }\n\n/);
assert(driveActionUnavailable, 'driveActionUnavailable() should be found');
assert(
  driveActionUnavailable[0].includes('this.playerDrivePlan(dirSign,'),
  'Player drive availability should allow objective exit before applying campaign boundary',
);

const tryDriveSherman = battleScene.match(/private\s+tryDriveSherman\s*\([^)]*\)\s*{[\s\S]*?\n  }\n\n/);
assert(tryDriveSherman, 'tryDriveSherman() should be found');
assert(
  tryDriveSherman[0].includes('this.playerDrivePlan(dirSign,'),
  'Player drive execution should allow objective exit before applying campaign boundary',
);

const doublesDrive = battleScene.match(/private\s+tryDoublesDriverAdvance\s*\([^)]*\)\s*{[\s\S]*?\n  }\n\n/);
assert(doublesDrive, 'tryDoublesDriverAdvance() should be found');
assert(
  doublesDrive[0].includes('this.playerDrivePlan(1, false)'),
  'Doubles drive execution should allow objective exit before applying campaign boundary',
);

const chooseAction = battleScene.match(/private\s+chooseActionForEntry\s*\([\s\S]*?\n  }\n\n/);
assert(chooseAction, 'chooseActionForEntry() should be found');
assert(
  chooseAction[0].includes('this.aiMoveDestinationForAction(enemy, a)'),
  'AI action selection should reject tank moves that leave the active campaign segment',
);

const executeAction = battleScene.match(/private\s+executeEnemyAction\s*\([\s\S]*?\n  }\n\n/);
assert(executeAction, 'executeEnemyAction() should be found');
assert(
  executeAction[0].includes('this.canMoveToBattleTile(to)'),
  'AI action execution should guard against movement outside the active campaign segment',
);

const infantryMove = battleScene.match(/private\s+findInfantryAIMove\s*\([\s\S]*?\n  }\n\n/);
assert(infantryMove, 'findInfantryAIMove() should be found');
assert(
  infantryMove[0].includes('this.canMoveToBattleTile(n)'),
  'AI infantry movement should skip destinations outside the active campaign segment',
);

assert(
  battleScene.includes("truckSegments.some(seg => seg.type === 'move' && !this.canMoveToBattleTile(seg.to))"),
  'Campaign turn-end truck movement should not move into another campaign segment',
);

assert(
  battleScene.includes('!this.canMoveToBattleTile(tankReinforceMove.to)'),
  'Campaign turn-end tank reinforcement movement should require a current-segment destination',
);

console.log('BattleScene campaign movement boundary test passed');
