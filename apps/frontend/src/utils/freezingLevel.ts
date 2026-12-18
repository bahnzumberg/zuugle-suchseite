import type { TourWeatherDetailDay } from "../models/tourWeather";

/**
 * Hours as the weather table labels them: column "12" is backend hour 11
 * (11:00–12:00), so the profile and the table show the same value for "12 Uhr".
 */
export const FREEZING_LINE_HOUR = 12;
export const FREEZING_BAND_HOURS = [8, 17] as const;

export interface FreezingLevelDay {
  /** The value at {@link FREEZING_LINE_HOUR}. */
  line: number;
  /** Lowest and highest value over {@link FREEZING_BAND_HOURS}. */
  band: { min: number; max: number };
}

const labelHour = (hour: number) => hour + 1;

/** The day's 0 °C level for the profile, or null without a value at 12 Uhr. */
export function freezingLevelForDay(
  day: TourWeatherDetailDay | undefined,
): FreezingLevelDay | null {
  if (!day) return null;
  const [from, to] = FREEZING_BAND_HOURS;
  const inBand = day.hours.filter((hour) => {
    const label = labelHour(hour.hour);
    return label >= from && label <= to;
  });
  const line =
    inBand.find((hour) => labelHour(hour.hour) === FREEZING_LINE_HOUR)
      ?.freezing_level_m ?? null;
  if (line === null) return null;

  const values = inBand.flatMap((hour) => hour.freezing_level_m ?? []);
  return {
    line,
    band: { min: Math.min(...values), max: Math.max(...values) },
  };
}

export type FreezingPlacement = "in" | "above" | "below";

/** Where a value sits relative to the chart's elevation range `[lo, hi]`. */
export function freezingPlacement(
  value: number,
  [lo, hi]: readonly number[],
): FreezingPlacement {
  if (value > hi) return "above";
  if (value < lo) return "below";
  return "in";
}
