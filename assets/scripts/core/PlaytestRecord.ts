import { BUILD_PROFILE, GAME_BUILD, GAME_VERSION, profileStorageKey } from './BuildProfile';
import type { SaveData } from './SaveLoad';
import type { TurnEndEventRow } from './TurnEndEventDB';
import type { MissionData } from './types';
import type { CampaignUpgradeId } from './CampaignUpgrade';

const STORAGE_PREFIX = profileStorageKey('lone_sherman_playtest_v1') + ':attempt:';
const MAX_RECORDS = 5;
const MAX_EVENTS = 2000;
let attemptSequence = 0;
const experimentKey = profileStorageKey('lone_sherman_playtest_experiment');
export function playtestExperiment(value?: string): string {
  try {
    if (value !== undefined) localStorage.setItem(experimentKey, value.trim().slice(0, 48) || 'baseline');
    return localStorage.getItem(experimentKey) || 'baseline';
  } catch { return 'baseline'; }
}

interface AttemptLink { runId: string; attempt: number; id: string; scenario: string }
export interface PhasePool {
  type: 'attack' | 'movement' | 'misc';
  rolled: number | null;
  carriedIn: number | null;
  spent: number;
  left: number;
  retained: number;
  retainedPip: number | null;
  available: { index: number; pip: number; returned?: boolean; reserved?: boolean; carried?: boolean; actions: string[] }[] | null;
}

export type PlaytestStart = 'new' | 'continue' | 'load' | 'retry' | 'next_segment';
export type PlaytestEnd = 'victory' | 'defeat' | 'exit' | 'load' | 'retry' | 'debug_skip';
export type PlaytestTime = 'player' | 'presentation' | 'ai' | 'paused';
export type WaitPart = 'decision' | 'regionalYield' | 'camera' | 'transition' | 'roll' | 'idleDice' | 'motion' | 'result' | 'confirm' | 'other' | 'paused';
export interface TurnWait {
  turn: number;
  speed: 'normal' | 'fast' | 'mixed';
  result: 'ready' | 'interrupted';
  elapsedMs: number;
  confirmations: number;
  // Offsets from the end of player input, in real milliseconds (including pauses).
  spans: { part: WaitPart; startMs: number; endMs: number }[];
}

/** Exclusive intervals: a decision or modal replaces, rather than adds to, the current interval. */
export class TurnWaitClock {
  readonly data: TurnWait;
  private readonly start: number;
  private part: WaitPart = 'other';
  private since = 0;

  constructor(turn: number, fast: boolean, private readonly now = () => typeof performance !== 'undefined' ? performance.now() : Date.now()) {
    this.start = now();
    this.data = { turn, speed: fast ? 'fast' : 'normal', result: 'interrupted', elapsedMs: 0, confirmations: 0, spans: [] };
  }

  mark(next: WaitPart): void {
    if (next === this.part) return;
    this.closeInterval();
    this.part = next;
  }

  private closeInterval(): void {
    const end = Math.max(this.since, this.now() - this.start);
    if (end > this.since) {
      this.data.spans.push({ part: this.part, startMs: this.since, endMs: end });
      if (this.part !== 'paused') this.data.elapsedMs += end - this.since;
    }
    this.since = end;
  }

  finish(result: TurnWait['result']): TurnWait {
    this.closeInterval();
    this.data.result = result;
    return this.data;
  }
}
type EventDetails = Record<string, string | number | boolean | null | number[]>;

export interface PlaytestMoment {
  turn: number;
  phase: string;
  step: string;
  rng: number;
}

export interface PlaytestEvent extends PlaytestMoment {
  sequence: number;
  elapsedMs: number;
  kind: string;
  details: EventDetails;
  pools?: PhasePool[];
}

export interface PlaytestInitial {
  reason: PlaytestStart;
  mission: MissionData;
  mapSeed: number | null;
  setupSeed: number;
  rng: number;
  language: string;
  snapshot: SaveData;
  turnEndEvents: TurnEndEventRow[];
  campaign?: { id: string; segment: number; stages?: number; upgrades: string[]; retainedAttackDie: number | null;
    upgradeTrial?: import('./CampaignUpgrade').CampaignUpgradeTrial | null };
}

export interface PlaytestRecord {
  schema: 1;
  id: string;
  version: string;
  build: string;
  profile: string;
  startedAt: number;
  runId?: string;
  attempt?: number;
  previousId?: string;
  experiment?: string;
  upgradeEvidenceVersion?: 1;
  initial: PlaytestInitial;
  timeMs: Record<PlaytestTime, number>;
  waits?: TurnWait[];
  events: PlaytestEvent[];
  omittedEvents: number;
  end?: { reason: PlaytestEnd; at: PlaytestMoment };
}

export function playtestMapSeed(mission: MissionData): number | null {
  if (mission.multiRegion) return mission.multiRegion.seed;
  const generated = /^random_(?:europe|pacific)_(\d+)$/.exec(mission.id);
  return generated ? Number(generated[1]) : null;
}

function recordKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
  }
  return keys.sort().reverse();
}

export function readPlaytestRecords(query = '', storage: Storage = localStorage): PlaytestRecord[] {
  const records: PlaytestRecord[] = [];
  for (const key of recordKeys(storage)) {
    try {
      const record = JSON.parse(storage.getItem(key) ?? 'null') as PlaytestRecord | null;
      if (record?.schema !== 1 || !record.initial?.mission || !Array.isArray(record.events) || typeof record.id !== 'string') {
        playtestStorageWarning = true;
        continue;
      }
      records.push(record);
    } catch {
      playtestStorageWarning = true;
    }
  }
  return filterPlaytests(records, query);
}

export function filterPlaytests(records: PlaytestRecord[], query: string): PlaytestRecord[] {
  if (!query.trim()) return records;
  const terms = query.trim().toLowerCase().split(/\s+/);
  return records.filter(r => {
    const i = r.initial;
    const text = [r.version, r.build, r.experiment, r.id, r.runId, i.campaign?.id, i.reason,
      i.mission.id, i.mission.name, i.mapSeed, i.setupSeed, i.rng, r.end?.reason,
      r.omittedEvents ? 'truncated' : '', ...r.events.map(event =>
        `${event.kind} ${event.rng} ${Object.entries(event.details ?? {}).map(([k, v]) => k + '=' + v).join(' ')}`),
    ].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

// A rolling cache is safe only after the older JSON has committed to the local archive.
// If IndexedDB is unavailable or full, leave the originals in place for batch export.
const archiveName = profileStorageKey('lone_sherman_playtest_archive_v1');
let pending: Promise<void> = Promise.resolve();
export let playtestStorageWarning = false;
function openArchive(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(archiveName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('attempts');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Local archive blocked'));
    request.onsuccess = () => resolve(request.result);
  });
}

async function archiveOlder(): Promise<void> {
  const older = recordKeys(localStorage).slice(MAX_RECORDS);
  if (!older.length || typeof indexedDB === 'undefined') return;
  const db = await openArchive();
  try {
    const rows = older.map(key => ({ key, raw: localStorage.getItem(key) })).filter(r => !!r.raw);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      for (const row of rows) tx.objectStore('attempts').put(row.raw, row.key);
    });
    for (const { key, raw } of rows) if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  } finally { db.close(); }
}

export async function readPlaytestLibrary(): Promise<PlaytestRecord[]> {
  await pending;
  const records = new Map<string, PlaytestRecord>();
  if (typeof indexedDB !== 'undefined') {
    const db = await openArchive();
    try {
      const rows = await new Promise<string[]>((resolve, reject) => {
        const request = db.transaction('attempts').objectStore('attempts').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const row of rows) {
        try {
          const r = JSON.parse(row);
          if (r?.schema === 1 && r.initial?.mission && Array.isArray(r.events) && typeof r.id === 'string') records.set(r.id, r);
          else playtestStorageWarning = true;
        } catch { playtestStorageWarning = true; }
      }
    } finally { db.close(); }
  }
  for (const r of readPlaytestRecords()) records.set(r.id, r);
  return [...records.values()].sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id));
}

export class PlaytestRecorder {
  readonly link: AttemptLink;
  private readonly linkKey: string;
  wait: TurnWaitClock | null = null;
  private readonly record: PlaytestRecord;
  private dirty = true;
  private sinceFlush = 0;
  private warned = false;

  constructor(initial: PlaytestInitial, slot = '', previous?: AttemptLink) {
    const startedAt = Date.now();
    const id = `${startedAt}-${(++attemptSequence).toString().padStart(6, '0')}`;
    const scenario = initial.campaign?.id ?? initial.mission.id;
    this.linkKey = profileStorageKey('lone_sherman_playtest_link') + ':' + slot + (initial.campaign ? ':campaign' : ':mission');
    let saved: AttemptLink | undefined;
    try { saved = JSON.parse(localStorage.getItem(this.linkKey) ?? 'null'); } catch { /* Unlinked attempt. */ }
    let prior = initial.reason === 'continue' || initial.reason === 'load' ? saved : previous;
    if (initial.reason === 'new' || prior?.scenario !== scenario) prior = undefined;
    if (saved && prior && saved.runId === prior.runId && saved.attempt > prior.attempt) prior = saved;
    this.link = { scenario, id, runId: prior?.runId ?? id, attempt: (prior?.attempt ?? 0) + 1 };
    if (saved?.runId === this.link.runId) this.linkSave();
    // The live mission and some snapshot fields are mutable.
    this.record = {
      schema: 1, id, version: GAME_VERSION, build: GAME_BUILD, profile: BUILD_PROFILE, startedAt,
      runId: this.link.runId, attempt: this.link.attempt, previousId: prior?.id, experiment: playtestExperiment(),
      upgradeEvidenceVersion: initial.campaign ? 1 : undefined,
      initial: JSON.parse(JSON.stringify(initial)),
      timeMs: { player: 0, presentation: 0, ai: 0, paused: 0 },
      events: [], omittedEvents: 0,
    };
    this.flush();
  }

  linkSave(): void {
    try { localStorage.setItem(this.linkKey, JSON.stringify(this.link)); }
    catch { playtestStorageWarning = true; }
  }

  add(kind: string, at: PlaytestMoment, details: EventDetails = {}, pools?: PhasePool[]): void {
    if (this.record.end) return;
    if (this.wait && kind === 'confirm_result') {
      this.wait.data.confirmations++;
      this.wait.mark('other');
    }
    const sequence = this.record.events.length + this.record.omittedEvents + 1;
    if (this.record.events.length < MAX_EVENTS) {
      this.record.events.push({
        ...at, sequence, kind, details, pools,
        elapsedMs: Math.round(Object.values(this.record.timeMs).reduce((sum, ms) => sum + ms, 0)),
      });
    } else {
      this.record.omittedEvents++;
    }
    this.dirty = true;
  }

  upgrade(at: PlaytestMoment, id: CampaignUpgradeId, metric: string, opportunities: number,
      effects: number, detail = '', critical = false, enabledAtRoll: number | null = null): void {
    if (!this.record.initial.campaign || (!opportunities && !effects)) return;
    this.add('upgrade_evidence', at, { id, metric, opportunities, effects, detail, critical, enabledAtRoll });
  }

  endPhase(at: PlaytestMoment, reason: string, dice: readonly import('./ActionDice').ActionDieSlot[],
      retained: number | import('./ActionDice').ReservedDie | null, actions: (index: number) => string[]): void {
    if (this.record.end) return;
    const roll = this.record.events.find(e => e.kind === 'phase_roll' && e.step === at.step && e.turn === at.turn);
    const pools: PhasePool[] = [];
    for (const type of ['attack', 'movement', 'misc'] as const) {
      const indices = dice.map((_, i) => i).filter(i => (dice[i].type ?? at.step) === type);
      if (!indices.length && at.step !== type) continue;
      const left = indices.filter(i => !dice[i].used);
      const inbound = roll?.details.carriedPip != null && type === (roll.details.carriedType ?? 'attack') ? 1 : 0;
      // Single-type phases use "other". Mixed rolls have separate attack and movement arrays.
      const pips = roll?.details[dice.some(d => d.type != null) ? type : 'other'];
      const reserve = typeof retained === 'object' ? retained : null;
      const pip = typeof retained === 'number' ? (type === 'attack' ? retained : null)
        : reserve?.type === type ? reserve.pip : null;
      let available: PhasePool['available'] = null;
      try {
        available = left.map(index => ({ index, pip: dice[index].pip, actions: actions(index),
          ...(dice[index].returned ? { returned: true } : {}),
          ...(dice[index].carried ? { carried: true } : {}),
          ...(reserve && reserve.rollId === dice[index].rollId ? { reserved: true } : {}) }));
      } catch (error) { console.warn('[Playtest] Action snapshot unavailable', error); }
      pools.push({
        type, rolled: Array.isArray(pips) ? pips.length - inbound : null, carriedIn: roll ? inbound : null,
        spent: indices.length - left.length, left: left.length, retained: pip == null ? 0 : 1,
        retainedPip: pip, available,
      });
    }
    this.add('phase_end', at, { reason, unused: dice.filter(die => !die.used).length,
      ...(retained && typeof retained === 'object' ? { reservedId: retained.rollId } : {}) }, pools);
  }

  beginWait(turn: number, fast: boolean): void {
    if (!this.record.end) this.wait = new TurnWaitClock(turn, fast);
  }

  endWait(result: TurnWait['result'], at: PlaytestMoment): void {
    if (!this.wait) return;
    const sample = this.wait.finish(result);
    this.wait = null;
    (this.record.waits ??= []).push(sample);
    this.add('turn_wait', at, {
      ms: Math.round(sample.elapsedMs), speed: sample.speed, confirmations: sample.confirmations, result,
    });
    this.flush();
  }

  tick(seconds: number, kind: PlaytestTime): void {
    if (this.record.end || !Number.isFinite(seconds) || seconds <= 0) return;
    // A resumed/suspended frame is not useful evidence about decision or AI time.
    if (seconds <= 0.25) this.record.timeMs[kind] += seconds * 1000;
    this.dirty = true;
    this.sinceFlush += Math.min(seconds, 1);
    if (this.sinceFlush >= 2) this.flush();
  }

  finish(reason: PlaytestEnd, at: PlaytestMoment): void {
    if (this.record.end) return;
    this.endWait('interrupted', at);
    this.record.end = { reason, at };
    this.dirty = true;
    this.flush();
  }

  flush(): void {
    this.sinceFlush = 0;
    if (!this.dirty) return;
    try {
      const key = STORAGE_PREFIX + this.record.id;
      localStorage.setItem(key, JSON.stringify(this.record));
      if (recordKeys(localStorage).length > MAX_RECORDS) {
        pending = pending.then(archiveOlder).catch(error => {
          playtestStorageWarning = true;
          console.warn('[Playtest] Archive unavailable, keeping local copies', error);
        });
      }
      this.dirty = false;
      this.warned = false;
    } catch (error) {
      playtestStorageWarning = true;
      if (!this.warned) console.warn('[Playtest] Could not store the local recording:', error);
      this.warned = true;
    }
  }
}
