import { describe, expect, it } from "vite-plus/test";
import type {
  TourWeatherDetailDay,
  TourWeatherHour,
} from "../models/tourWeather";
import { freezingLevelForDay, freezingPlacement } from "./freezingLevel";

function day(levels: Record<number, number | null>): TourWeatherDetailDay {
  const hours = Object.entries(levels).map(
    ([hour, freezing_level_m]) =>
      ({ hour: Number(hour), freezing_level_m }) as TourWeatherHour,
  );
  return {
    date: "2026-12-19",
    icon: 1,
    score: 90,
    sunrise: null,
    sunset: null,
    hours,
  };
}

describe("freezingLevelForDay", () => {
  it("takes the table's 12 Uhr column (backend hour 11) and the 8–17 Uhr range", () => {
    const result = freezingLevelForDay(
      day({
        5: 1500, // column 06, outside the band
        7: 1900, // column 08
        11: 2150, // column 12
        12: 2400,
        16: 2300, // column 17
        17: 2600, // column 18, outside the band
      }),
    );
    expect(result).toEqual({ line: 2150, band: { min: 1900, max: 2400 } });
  });

  it("skips hours without a value", () => {
    expect(freezingLevelForDay(day({ 7: null, 11: 2000, 14: null }))).toEqual({
      line: 2000,
      band: { min: 2000, max: 2000 },
    });
  });

  it("is null without a value at 12 Uhr or without a day", () => {
    expect(freezingLevelForDay(day({ 10: 2000, 11: null }))).toBeNull();
    expect(freezingLevelForDay(undefined)).toBeNull();
  });
});

describe("freezingPlacement", () => {
  const domain = [800, 2500];

  it("is in range between the chart's bounds, inclusive", () => {
    expect(freezingPlacement(2150, domain)).toBe("in");
    expect(freezingPlacement(800, domain)).toBe("in");
    expect(freezingPlacement(2500, domain)).toBe("in");
  });

  it("is above the chart", () => {
    expect(freezingPlacement(3100, domain)).toBe("above");
  });

  it("is below the chart", () => {
    expect(freezingPlacement(600, domain)).toBe("below");
  });
});
