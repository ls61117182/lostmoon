import { Color, Graphics, Node, Sprite, UITransform, Vec3, tween } from 'cc';
import type { LoadedMission } from '../core/MissionLoader';
import type { TrainMovement } from '../core/ArmoredTrain';
import { trainCouplingAnchor } from '../core/ArmoredTrainArt';
import type { Axial, FireDirection, Unit } from '../core/types';
import { ArmoredTrainVisual, type LoadedArmoredTrainArt } from './ArmoredTrainVisual';
import type { DirectionLerp } from './BattleSceneTypes';

export interface DrawTrainCarContext {
  unit: Unit;
  mission: LoadedMission;
  hexSize: number;
  trainArt: LoadedArmoredTrainArt | null;
  trainMoveAnimation: { moves: TrainMovement[]; t: number } | null;
  trainVisuals: Map<string, ArmoredTrainVisual>;
  trainVisualDestroyed: Map<string, boolean>;
  parentNode: Node | null;
  fallbackGraphics: Graphics | null;
  easeOutCubic: (t: number) => number;
  isUnitVisible: (unit: Unit) => boolean;
  isHexVisible: (pos: Axial) => boolean;
  interpolatedPos: (unit: Unit) => { x: number; y: number };
  directionScreenAngle: (pos: Axial, center: { x: number; y: number }, dir: FireDirection) => number;
  targetScreenAngle: (pos: Axial, target: Axial) => number;
  trainVisualPose: (unit: Unit) => { x: number; y: number; angleDegrees: number } | null;
  currentEnemyTurretLerp: (unit: Unit) => DirectionLerp | null;
  currentTurretFacingFor: (unit: Unit, fallback: FireDirection) => FireDirection;
}

export function drawTrainCarHelper(ctx: DrawTrainCarContext): void {
  const { unit, mission, hexSize } = ctx;
  if (!unit.trainCar) return;
  const move = ctx.trainMoveAnimation?.moves.find(m => m.unit === unit);
  const visible = ctx.isUnitVisible(unit) || (!!move && ctx.isHexVisible(move.from));
  let visual = ctx.trainVisuals.get(unit.id);
  if (!visible) { if (visual) visual.node.active = false; return; }
  const c = ctx.interpolatedPos(unit);
  const angle = (dir: FireDirection) => ctx.directionScreenAngle(unit.pos, c, dir) * 180 / Math.PI - 90;
  const trackPose = ctx.trainVisualPose(unit);
  let hullAngle = trackPose?.angleDegrees ?? angle(unit.facing ?? 0);
  if (move && !trackPose) {
    const from = angle(move.fromFacing ?? move.toFacing), to = angle(move.toFacing);
    const delta = ((to - from + 540) % 360) - 180;
    hullAngle = from + delta * ctx.easeOutCubic(ctx.trainMoveAnimation!.t);
  }
  if (ctx.trainArt && ctx.parentNode) {
    if (!visual || !visual.node.isValid) {
      visual = new ArmoredTrainVisual(ctx.parentNode, ctx.trainArt, unit.trainCar.module, hexSize);
      ctx.trainVisuals.set(unit.id, visual);
    }
    visual.node.active = true; visual.setHexRadius(hexSize);
    visual.setPose({ x: c.x, y: c.y, angleDegrees: hullAngle + (trackPose ? 0 : (unit.wreckPose?.angle ?? 0) * 180 / Math.PI) });
    const train = mission.trains?.find(t => t.id === unit.trainCar.trainId);
    visual.setCouplerVisibility(false, false);
    const following = train?.carriages[unit.trainCar.order + 1];
    const followingPose = following && !train.separated && following.trainCar.presence === 'present'
      && ctx.isUnitVisible(following) ? ctx.trainVisualPose(following) : null;
    const followingArt = following && ctx.trainArt.manifest.modules.find(m => m.id === following.trainCar.module);
    visual.setRearConnection(followingPose && followingArt
      ? trainCouplingAnchor(ctx.trainArt.manifest, followingArt, followingPose, 'front', hexSize) : undefined);
    const slot = unit.trainCar.module === 'panzerjaeger' ? 'anti_tank' : 'main_gun';
    if (visual.getWeaponNode(slot)) {
      const aim = ctx.currentEnemyTurretLerp(unit);
      let weaponAngle = angle(ctx.currentTurretFacingFor(unit, unit.facing ?? 0));
      if (aim) {
        const from = angle(aim.from), to = angle(aim.to);
        weaponAngle = from + (((to - from + 540) % 360) - 180) * aim.t;
      } else if (unit.turretVisualTarget) weaponAngle = ctx.targetScreenAngle(unit.pos, unit.turretVisualTarget) * 180 / Math.PI - 90;
      visual.setWeaponAngle(slot, weaponAngle);
    }
    if (visual.getWeaponNode('anti_aircraft')) visual.setWeaponAngle('anti_aircraft', angle(unit.trainCar.antiAircraftFacing ?? 3));
    if (unit.destroyed && ctx.trainVisualDestroyed.get(unit.id) === false) {
      for (const weapon of ctx.trainArt.manifest.modules.find(m => m.id === unit.trainCar.module)!.weapons) {
        const source = visual.getWeaponNode(weapon.slotId)!;
        const sprite = source.getComponent(Sprite), ui = source.getComponent(UITransform)!;
        const thrown = new Node('TrainWeaponEjection'); thrown.layer = visual.node.layer;
        visual.node.parent!.addChild(thrown);
        const targetUI = thrown.addComponent(UITransform); targetUI.setAnchorPoint(ui.anchorPoint); targetUI.setContentSize(ui.contentSize);
        const copy = thrown.addComponent(Sprite); copy.spriteFrame = sprite!.spriteFrame; copy.sizeMode = Sprite.SizeMode.CUSTOM; copy.trim = false;
        thrown.setPosition(c.x + source.position.x, c.y + source.position.y, 0); thrown.angle = source.angle;
        tween(thrown).to(.7, { position: new Vec3(thrown.position.x + hexSize * .7, thrown.position.y + hexSize, 0), angle: thrown.angle + 200, scale: new Vec3(.35, .35, .35) }).call(() => thrown.destroy()).start();
      }
    }
    ctx.trainVisualDestroyed.set(unit.id, !!unit.destroyed);
    // Body-only normal art avoids duplicating weapons baked into the old V1 wreck sheet.
    visual.setDestroyed(!!unit.destroyed, true);
    visual.bodyNode.getComponent(Sprite)!.color = unit.destroyed ? new Color(85, 85, 85, 255) : Color.WHITE;
    return;
  }
  const g = ctx.fallbackGraphics!;
  g.fillColor = unit.destroyed ? new Color(70, 70, 70) : new Color(100, 115, 110);
  g.strokeColor = Color.BLACK; g.lineWidth = 3;
  g.roundRect(c.x - hexSize * .4, c.y - hexSize * .6, hexSize * .8, hexSize * 1.2, 5); g.fill(); g.stroke();
}
