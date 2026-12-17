import { RNG } from './Dice';
import type { Unit } from './types';

// Only cosmetics serialized into saves need stable samples. Particles and other
// per-frame effects must never advance these streams or the game's dice.
const streams = new WeakMap<Unit, () => number>();

export function seedSavedVisuals(units: readonly Unit[], seed: number, turn: number): void {
  for (const unit of units) {
    let hash = seed ^ Math.imul(turn, 0x9e3779b9);
    for (const ch of unit.id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    const rng = new RNG(hash);
    streams.set(unit, () => rng.next());
  }
}

export function savedVisualRandom(unit: Unit): () => number {
  return streams.get(unit) ?? Math.random;
}
