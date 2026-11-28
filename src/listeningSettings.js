export const DEFAULT_LISTENING_SETTINGS = { strength: 100, bassDb: 0, trebleDb: 0, spatial: 'off' };
export const TONE_LIMIT_DB = 6;
export const TONE_PRESETS = [
  { label: 'Neutral', bassDb: 0, trebleDb: 0 },
  { label: 'Warm', bassDb: 3, trebleDb: -2 },
  { label: 'Bright', bassDb: -1, trebleDb: 3 },
];

export function validListeningSettings(settings) {
  return settings && Number.isInteger(settings.strength) && settings.strength >= 0 && settings.strength <= 100
    && [settings.bassDb, settings.trebleDb].every((gain) => Number.isInteger(gain) && Math.abs(gain) <= TONE_LIMIT_DB)
    && [undefined, 'off', 'A', 'B'].includes(settings.spatial)
    && [undefined, true, false].includes(settings.systemEq);
}
