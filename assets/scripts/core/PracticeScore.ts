import { getActiveSaveKey } from './SaveSlot';
import { openings, type OpeningId } from './RoadOpening';
import { roadChallenges, type RoadChallenge } from './StandardCampaign';

export interface PracticeScore { stars: number; losses: number; turns: number }
export interface PracticeResult {
  challenge: RoadChallenge;
  crew: OpeningId;
  score: PracticeScore;
  won: boolean;
  status: 'first' | 'better' | 'equal' | 'behind' | 'defeat' | 'unavailable';
  records: Partial<Record<OpeningId, PracticeScore>>;
}

export function comparePractice(a: PracticeScore, b: PracticeScore) {
  return b.stars - a.stars || a.losses - b.losses || a.turns - b.turns;
}

function valid(score: PracticeScore, cap: number) {
  return score && Number.isSafeInteger(score.stars) && score.stars >= 0 && score.stars <= cap
    && Number.isSafeInteger(score.losses) && score.losses >= 0 && score.losses <= 5
    && Number.isSafeInteger(score.turns) && score.turns > 0;
}

// A separate key per seed and crew keeps a corrupt record isolated from other runs.
function storagePrefix(challenge: RoadChallenge) {
  return getActiveSaveKey() + ':practice_v1:' + challenge + ':' + roadChallenges[challenge].seed + ':';
}

export function readPracticeRecords(challenge: RoadChallenge): PracticeResult['records'] | undefined {
  const records: PracticeResult['records'] = {};
  try {
    const prefix = storagePrefix(challenge);
    for (const { id } of openings) {
      const raw = localStorage.getItem(prefix + id);
      if (!raw) continue;
      try {
        const saved = JSON.parse(raw);
        if (valid(saved, 2)) records[id] = saved;
      } catch { /* Ignore a malformed entry. */ }
    }
    return records;
  } catch { return undefined; }
}

export function finishPractice(challenge: RoadChallenge, crew: OpeningId, won: boolean, score: PracticeScore): PracticeResult {
  const result: PracticeResult = { challenge, crew, won, score, status: 'defeat', records: {} };
  try {
    const records = readPracticeRecords(challenge);
    if (!records) return { ...result, status: 'unavailable' };
    result.records = records;
    if (!won) return result;
    if (!valid(score, 2)) return { ...result, status: 'unavailable' };
    const previous = result.records[crew];
    const order = previous ? comparePractice(score, previous) : -1;
    result.status = !previous ? 'first' : order < 0 ? 'better' : order === 0 ? 'equal' : 'behind';
    if (order < 0) {
      localStorage.setItem(storagePrefix(challenge) + crew, JSON.stringify(score));
      result.records[crew] = score;
    }
  } catch { result.status = 'unavailable'; }
  return result;
}
