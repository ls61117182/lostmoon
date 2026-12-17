import { battleCrewStatus } from './BattleStatistics';
import { buildObjectiveHudLines, type ObjHudLine } from './MissionObjectiveHud';
import type { LoadedMission } from './MissionLoader';
import type { Unit, UnitKind } from './types';

export type ReportSource = 'player' | 'ally' | 'enemy' | 'fireCheck' | 'event' | 'objective';
export type ReportPoint = { q: number; r: number };
type UpgradeAction = 'gain' | 'carry' | 'use' | 'adjacentMove' | 'pairedRefund' | 'refundSpent' | 'bonusDice'
  | 'reserveChosen' | 'reserveIn' | 'reserveSpent';
type ReportChange =
  | { type: 'mission'; row: ObjHudLine }
  | { type: 'crew'; slot: number; alive: boolean; memberName?: { zh: string; en: string } }
  | { type: 'status'; field: 'turret' | 'mobility' | 'radio' | 'fireLevel'; value: number }
  | { type: 'upgrade'; effect: 'shield' | 'transmission' | 'reserve' | UpgradeAction; value?: number; nameKey?: string }
  | { type: 'player' | 'ally'; kind: UnitKind; targetId: string };
export type ReportEntry = ReportChange & { turn: number; source: ReportSource; causeKey?: string; point?: ReportPoint };
export type ReportFilter = 'all' | ReportEntry['type'];

function snapshot(mission: LoadedMission) {
  const u = mission.sherman;
  return {
    // Only the aggregate objective lines already displayed by the HUD are public.
    rows: buildObjectiveHudLines(mission),
    crew: battleCrewStatus(u),
    status: { turret: +!!u.turretDamaged, mobility: +!!u.paralyzed, radio: +!!u.radioDamaged, fireLevel: u.fireLevel ?? 0 },
    shield: u.campaignCommanderShieldAvailable,
    transmission: u.campaignParalyzedProtectionAvailable,
    reserve: u.hvapAmmoRemaining,
  };
}

export function reportPage(entries: readonly ReportEntry[], turn: number, type: ReportFilter): ReportEntry[] {
  return entries.filter(e => e.turn === turn && (type === 'all' || type === e.type)).reverse();
}

export function reportHighlights(entries: readonly ReportEntry[], turn: number): ReportEntry[] {
  // Show the final state of each changed item. Retain every intermediate change in details.
  const items = new Map<string, ReportEntry>();
  for (const e of reportPage(entries, turn, 'all')) {
    if (e.type === 'player' || e.type === 'ally') continue;
    const key = e.type === 'crew' ? e.slot : e.type === 'mission' ? e.row.displayIndex
      : e.type === 'status' ? e.field : e.type === 'upgrade' ? e.effect : '';
    if (!items.has(e.type + key)) items.set(e.type + key, e);
  }
  const order = ['crew', 'mission', 'status', 'upgrade'];
  return [...items.values()].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

/** One mission or campaign segment. Read-only views never call settlement or consume dice. */
export class TurnReport {
  readonly entries: ReportEntry[];
  private previous: ReturnType<typeof snapshot>;
  private readonly settledTargets = new Set<string>();

  constructor(private readonly mission: LoadedMission, saved: readonly ReportEntry[] = [],
      private readonly onCrewEvent?: (entry: ReportEntry) => void) {
    this.previous = snapshot(mission);
    this.entries = saved.slice();
    for (const e of saved) if ('targetId' in e) this.settledTargets.add(e.targetId);
  }

  /** A new recruit fills a vacancy without a recovery event for the old member. */
  noteReplacement(slot: number) {
    const prior = this.previous.crew.find(m => m.slot === slot);
    if (prior) prior.alive = true;
  }

  observe(turn: number, source: ReportSource, causeKey?: string, objectivePoint?: ReportPoint): void {
    const old = this.previous;
    const next = this.previous = snapshot(this.mission);
    const { q, r } = this.mission.sherman.pos;
    const point = { q, r };
    for (const row of next.rows) {
      if (JSON.stringify(row) !== JSON.stringify(old.rows.find(r => r.displayIndex === row.displayIndex))) {
        const entry: ReportEntry = { turn, source, causeKey, type: 'mission', row };
        if (objectivePoint) entry.point = { q: objectivePoint.q, r: objectivePoint.r };
        this.entries.push(entry);
      }
    }
    for (const { slot, alive } of next.crew) {
      if (old.crew.some(c => c.slot === slot && c.alive !== alive)) {
        const entry: ReportEntry = { turn, source, causeKey, point, type: 'crew', slot, alive };
        this.entries.push(entry);
        this.onCrewEvent?.(entry);
      }
    }
    for (const field of ['turret', 'mobility', 'radio', 'fireLevel'] as const) {
      if (old.status[field] !== next.status[field]) {
        this.entries.push({ turn, source, causeKey, point, type: 'status', field, value: next.status[field] });
      }
    }
    for (const effect of ['shield', 'transmission'] as const) {
      if (old[effect] && next[effect] === false) {
        const entry: ReportEntry = { turn, source, causeKey, point, type: 'upgrade', effect };
        this.entries.push(entry);
        if (effect === 'shield') this.onCrewEvent?.(entry);
      }
    }
    if (next.reserve !== undefined && old.reserve !== undefined && next.reserve !== old.reserve) {
      this.entries.push({ turn, source, point, type: 'upgrade', effect: 'reserve', value: next.reserve });
    }
  }

  upgrade(turn: number, effect: UpgradeAction, value?: number, nameKey?: string): void {
    if (this.entries.some(e => e.turn === turn && e.type === 'upgrade' && e.effect === effect && e.nameKey === nameKey)) return;
    this.entries.push({ type: 'upgrade', turn, source: 'player', effect, value, nameKey });
  }

  // The caller checks both participants at settlement. Never look them up again when viewing history.
  credit(turn: number, type: 'player' | 'ally', target: Unit, visible: boolean): void {
    if (!target.destroyed || this.settledTargets.has(target.id)) return;
    // Remember a hidden settlement in memory only. A later redraw cannot make it public.
    this.settledTargets.add(target.id);
    if (!visible) return;
    const { q, r } = target.pos;
    this.entries.push({ turn, type, source: type, kind: target.kind, targetId: target.id, point: { q, r } });
  }
}
