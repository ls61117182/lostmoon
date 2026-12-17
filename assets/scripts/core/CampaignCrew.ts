import { battleCrewStatus } from './BattleStatistics';
import { CREW_SLOT_ROLES, type CrewSlot, type Unit, type UnitLevel, type TerrainType } from './types';
import { normalizePlayerCrewLevels } from './UnitLevel';
import type { ReportEntry, ReportSource } from './TurnReport';

// Portrait indices refer to fixed cells in campaign_crew_portraits. Save both names so
// future additions to the pool never rename a veteran in a running campaign.
const identities = [
  ['沃尔特·海斯', 'Walter Hayes'], ['芬恩·凯利', 'Finn Kelly'],
  ['詹姆斯·里德', 'James Reed'], ['卢卡·罗西', 'Luca Rossi'],
  ['亨利·韦伯', 'Henry Webb'], ['杰克·米勒', 'Jack Miller'],
  ['米格尔·维加', 'Miguel Vega'], ['弗兰克·沃德', 'Frank Ward'],
  ['丹尼·科尔', 'Danny Cole'], ['山姆·布鲁克斯', 'Sam Brooks'],
  ['以利亚·格林', 'Elijah Green'], ['查理·伯恩斯', 'Charlie Burns'],
] as const;

export interface CrewMemory {
  order: number;
  stage: number;
  turn?: number;
  kind: 'lost' | 'returned' | 'shield' | 'completed' | 'left' | 'joined' | 'trained';
  promotion?: UnitLevel;
  source?: ReportSource;
  causeKey?: string;
}
export interface CampaignMember {
  growth?: 'fast' | 'slow';
  initialLevel?: UnitLevel;
  specialty?: Specialty;
  id: string;
  name: { zh: string; en: string };
  portrait: number;
  slot: CrewSlot;
  duties: number[];
  joined: number;
  served: number[];
  alive: boolean;
  assigned: boolean;
  history: CrewMemory[];
}
export interface CrewArchive {
  background?: import('./RoadOpening').OpeningId;
  campaignLength?: number;
  camps?: CampRecord[];
  replacementStage?: number;
  nextOrder: number;
  seed: number;
  stage: number;
  since: number;
  initial: string[];
  members: CampaignMember[];
}

export function copyCrewArchive(data: CrewArchive): CrewArchive {
  return {
    ...data, ...(data.camps && { camps: data.camps.map(c => ({ ...c })) }),
    initial: data.initial.slice(), members: data.members.map(m => ({
      ...m, name: { ...m.name }, duties: m.duties.slice(), served: m.served.slice(),
      history: m.history.map(e => ({ ...e })),
    })),
  };
}

export function assignedMember(book: CrewArchive, slot: number): CampaignMember | undefined {
  return book.members.find(m => m.assigned && m.slot === slot);
}

function serve(m: CampaignMember, stage: number) {
  if (m.alive && !m.served.includes(stage)) m.served.push(stage);
}

function changeStatus(book: CrewArchive, m: CampaignMember, alive: boolean, turn?: number,
    source?: ReportSource, causeKey?: string) {
  if (m.alive === alive) return;
  m.alive = alive;
  m.history.push({ order: book.nextOrder++, stage: book.stage, turn, kind: alive ? 'returned' : 'lost', source, causeKey });
  serve(m, book.stage);
}

/** Only called on entry, never by a renderer or on a normal restore. */
export function enterCrewStage(unit: Unit, stage: number, seed: number, previous?: CrewArchive): CrewArchive {
  const book: CrewArchive = previous ? copyCrewArchive(previous)
    : { seed: seed >>> 0, stage, since: stage, initial: [], members: [], nextOrder: 1 };
  book.stage = stage;
  const physical = battleCrewStatus(unit);
  for (const member of book.members) {
    if (member.assigned && !physical.some(p => p.slot === member.slot)) {
      member.assigned = false;
      member.history.push({ order: book.nextOrder++, stage, kind: 'left' });
    }
  }
  for (const { slot: n, alive } of physical) {
    const slot = n as CrewSlot;
    let member = assignedMember(book, slot);
    if (!member) {
      const index = book.members.length;
      // A coprime stride visits all 12 portraits. No draws from the rule RNG.
      const portrait = (book.seed + index * 5) % identities.length;
      const [zh, en] = identities[portrait];
      member = {
        id: book.seed.toString(36) + '-' + (index + 1), name: { zh, en }, portrait,
        slot, duties: [], joined: stage, served: [], alive, assigned: true, history: [],
        initialLevel: unit.crewLevels?.[CREW_SLOT_ROLES[slot - 1]] ?? 'recruit',
      };
      book.members.push(member);
      if (!previous) book.initial.push(member.id);
      else member.history.push({ order: book.nextOrder++, stage, kind: 'joined' });
    }
    const duties = [n];
    CREW_SLOT_ROLES.forEach((role, i) => {
      if (i + 1 !== slot && unit.stats.crewRoleAssignments?.[role]?.includes(slot)) duties.push(i + 1);
    });
    member.duties = duties;
    changeStatus(book, member, alive);
    serve(member, stage);
  }
  return book;
}

/** Forward settled changes only. Reopening a report never invokes this function. */
export function recordCrewMemory(book: CrewArchive, e: ReportEntry): void {
  if (e.type === 'crew') {
    const member = assignedMember(book, e.slot);
    if (member) {
      e.memberName = { ...member.name };
      changeStatus(book, member, e.alive, e.turn, e.source, e.causeKey);
    }
  } else if (e.type === 'upgrade' && e.effect === 'shield') {
    const commander = assignedMember(book, 1);
    if (commander && !commander.history.some(h => h.kind === 'shield' && h.stage === book.stage)) {
      commander.history.push({ order: book.nextOrder++, stage: book.stage, turn: e.turn, kind: 'shield', source: e.source, causeKey: e.causeKey });
    }
  }
}

export function completeCrewStage(book: CrewArchive, turn: number): void {
  for (const m of book.members) {
    if (m.assigned && m.alive && !m.history.some(e => e.stage === book.stage && e.kind === 'completed')) {
      const before = memberLevel(m);
      const event: CrewMemory = { order: book.nextOrder++, stage: book.stage, turn, kind: 'completed' };
      m.history.push(event);
      const after = memberLevel(m);
      if (before !== after) event.promotion = after;
    }
  }
}

export type Specialty = 'coordination' | 'initiative' | 'maneuver' | 'terrain';
export type CampChoice = 'save' | 'drill' | 'extended' | 'veteran';
export type TrainingChoices = { picks: Record<string, Specialty>; replaceId?: string; camp?: CampChoice };
export const campCost = { save: 0, drill: 1, extended: 2, veteran: 1 } as const;
interface CampRecord {
  stage: number;
  stars: number;
  choice: CampChoice;
  remaining: number;
  replacementId?: string;
}

// Normandy's optional stars are settled before the next stage. Preview never awards supplies.
export function campOffer(book: CrewArchive, stars?: number) {
  if (stars == null || !Number.isInteger(stars) || stars < 0 || book.stage < 2 || book.stage > (book.campaignLength ?? 3)
    || book.camps?.some(c => c.stage === book.stage)) return;
  const saved = book.camps?.find(c => c.stage === book.stage - 1)?.remaining ?? (book.background === 'support' && book.stage === 2 ? 2 : 0);
  return { saved, stars, available: saved + 1 + stars };
}

export function campBonusActive(book: CrewArchive, unit: Unit, turn: number) {
  const camp = book.camps?.find(c => c.stage === book.stage);
  if (camp?.choice === 'veteran') {
    const member = book.members.find(m => m.id === camp.replacementId);
    return turn === 2 && !!member?.assigned && member.alive && !!unit.crew?.[CREW_SLOT_ROLES[member.slot - 1]];
  }
  return turn >= 1 && turn <= (camp?.choice === 'extended' ? 2 : camp?.choice === 'drill' ? 1 : 0);
}

/** Completed stages are the ledger. Never award experience on an action, inspection or retry. */
export function memberLevel(member: CampaignMember): UnitLevel {
  const base = member.initialLevel === 'elite' ? 2 : member.initialLevel === 'veteran' ? 1 : 0;
  const wins = new Set(member.history.filter(h => h.kind === 'completed').map(h => h.stage)).size;
  const score = base + (member.growth === 'fast' ? wins * 2 : member.growth === 'slow' ? Math.max(0, wins - 1) : wins);
  return score >= 2 ? 'elite' : score === 1 ? 'veteran' : 'recruit';
}

export function trainingOptions(m: CampaignMember): Specialty[] {
  if (!m.assigned || !m.alive || m.specialty || memberLevel(m) === 'recruit') return [];
  // Duties can overlap. Only the physical post supplies the specialization.
  return m.slot === 1 ? ['coordination', 'initiative'] : m.slot === 4 ? ['maneuver', 'terrain'] : [];
}

export function syncCrewLevels(book: CrewArchive, unit: Unit) {
  const levels = normalizePlayerCrewLevels(unit.crewLevels);
  for (const m of book.members) if (m.assigned) {
    const role = CREW_SLOT_ROLES[m.slot - 1];
    // Older archives recorded completed stages but kept authored ranks only on the unit.
    m.initialLevel ??= levels[role] ?? 'recruit';
    levels[role] = memberLevel(m);
  }
  unit.crewLevels = levels;
}

/** The original member has already had the opportunity to return via the medical kit. */
export function replacementCost(book: CrewArchive) { return book.background === 'veteran' ? 1 : 0; }

export function trainCrew(book: CrewArchive, unit: Unit, choices: TrainingChoices, stars?: number): CrewSlot | undefined {
  const offer = campOffer(book, stars);
  if (stars != null && !offer) return;
  for (const m of book.members) {
    const pick = choices.picks[m.id];
    if (!trainingOptions(m).includes(pick)) continue;
    m.specialty = pick;
    m.history.push({ order: book.nextOrder++, stage: book.stage, kind: 'trained' });
  }
  const old = book.members.find(m => m.id === choices.replaceId && m.assigned && !m.alive);
  let replaced: CrewSlot | undefined;
  if (old && (offer?.available ?? 0) >= replacementCost(book) && book.stage > 1 && book.replacementStage !== book.stage && unit.crew
      && unit.stats.crewMembers.includes(old.slot) && unit.crew[CREW_SLOT_ROLES[old.slot - 1]] === false) {
    const key = CREW_SLOT_ROLES[old.slot - 1];
    book.replacementStage = book.stage;
    old.assigned = false;
    old.history.push({ order: book.nextOrder++, stage: book.stage, kind: 'left' });
    unit.crew[key] = true;
    if (unit.crewSkills) delete unit.crewSkills[key];
    unit.crewLevels = normalizePlayerCrewLevels(unit.crewLevels);
    unit.crewLevels[key] = 'recruit';
    // Reuse the identity allocator while retaining the book captured by TurnReport.
    Object.assign(book, enterCrewStage(unit, book.stage, book.seed, book));
    replaced = old.slot;
  }
  if (offer) {
    const recruit = replaced && assignedMember(book, replaced);
    const available = offer.available - (replaced ? replacementCost(book) : 0);
    const choice = choices.camp && campCost[choices.camp] <= available
      && (choices.camp !== 'veteran' || recruit) ? choices.camp : 'save';
    if (choice === 'veteran' && recruit) recruit.initialLevel = 'veteran';
    (book.camps ??= []).push({ stage: book.stage, stars: offer.stars, choice,
      remaining: available - campCost[choice], replacementId: recruit?.id });
  }
  syncCrewLevels(book, unit);
  return replaced;
}

function activeSpecialist(book: CrewArchive, unit: Unit, slot: CrewSlot, specialty: Specialty) {
  const m = assignedMember(book, slot);
  if (!m?.alive || m.specialty !== specialty || unit.crew?.[CREW_SLOT_ROLES[slot - 1]] !== true) return 0;
  const level = memberLevel(m);
  return level === 'elite' ? 2 : level === 'veteran' ? 1 : 0;
}

export function crewPoolBonus(book: CrewArchive, unit: Unit, turn: number, terrain: TerrainType, phase: string): number {
  if (turn < 1 || (phase !== 'movement' && phase !== 'misc')) return 0;
  const opening = activeSpecialist(book, unit, 1, phase === 'movement' ? 'initiative' : 'coordination');
  const adaptation = activeSpecialist(book, unit, 4, 'terrain');
  return Number(phase === 'misc' && campBonusActive(book, unit, turn)) + Number(turn <= opening) + Number(phase === 'movement' && adaptation > 0
    && (terrain === 'forest' || terrain === 'mud' || (adaptation === 2 && terrain === 'field')));
}

export function crewCanAdvance(book: CrewArchive, unit: Unit, pip: number) {
  const skill = activeSpecialist(book, unit, 4, 'maneuver');
  return skill > 0 && (pip === 2 || (skill === 2 && pip === 3));
}
