export const BAND_ROLES = [
  "singer",
  "guitarist",
  "bassist",
  "drummer",
  "keyboardist",
  "other",
] as const;

export type BandRole = (typeof BAND_ROLES)[number];
