export const MUTED = "#777";
export const RULE = "#e4e6ee";
export const TWILIGHT_COLOR = "#f8af18";

/** Weather-app convention: warm for the high, cold for the low. A brick red, so it isn't read as the warning orange. */
export const TEMP_HIGH_COLOR = "#b23a26";
export const TEMP_LOW_COLOR = "var(--bzb-bahnblau)";

/** The 0 °C level, in the weather table and the elevation profile. */
export const FREEZING_LEVEL_COLOR = "var(--bzb-akelei)";
export const freezingLevelTint = (pct: number) =>
  `color-mix(in srgb, ${FREEZING_LEVEL_COLOR} ${pct}%, transparent)`;
