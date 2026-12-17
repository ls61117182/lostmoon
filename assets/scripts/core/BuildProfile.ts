/** Switch to 'development' to restore developer tools before previewing/building. */
export type BuildProfile = 'development' | 'demo';
export const BUILD_PROFILE: BuildProfile = 'development';
export const GAME_VERSION = '0.1.0';
export const GAME_BUILD = '2026.12.17.6';

function isDemoProfile(profile: BuildProfile): boolean {
  return profile === 'demo';
}

const demo = isDemoProfile(BUILD_PROFILE);

export const BUILD_FEATURES = Object.freeze({
  tankVisualDebugger: !demo,
  playerTankSelection: !demo,
  testChapter: !demo,
  campaignDebugSkip: !demo,
  localPlaytest: !demo,
});

/** Keep development saves intact and never resume them in the demo. */
export function profileStorageKey(key: string): string {
  return demo ? `${key}:demo` : key;
}
