import { describe, expect, it } from "vite-plus/test";
import type { GpxPoint } from "./gpx_utils";
import {
  buildElevationProfile,
  cumulativeDistances,
  fillElevations,
  haversineDistance,
  resample,
  sampleAt,
  smooth,
} from "./elevationProfile";

/** Degrees of latitude per metre on the haversine sphere. */
const DEG_PER_M = 1 / ((6371008.8 * Math.PI) / 180);

/** Points due north from 47°N, `spacing` metres apart. */
function line(eles: (number | undefined)[], spacing = 100): GpxPoint[] {
  return eles.map((ele, i) => {
    const lat = 47 + i * spacing * DEG_PER_M;
    return ele === undefined ? [lat, 13] : [lat, 13, ele];
  });
}

describe("haversineDistance", () => {
  it("measures one degree of latitude", () => {
    expect(haversineDistance(47, 13, 48, 13)).toBeCloseTo(111195.08, 1);
  });
});

describe("fillElevations", () => {
  it("interpolates gaps over distance and extends the edges", () => {
    const dist = [0, 100, 300, 400, 500];
    const out = fillElevations(
      [undefined, 1000, undefined, 1300, undefined],
      dist,
    );
    expect(out).toEqual([1000, 1000, 1200, 1300, 1300]);
  });

  it("returns null when no point has an elevation", () => {
    expect(fillElevations([undefined, undefined], [0, 1])).toBeNull();
  });
});

describe("resample", () => {
  it("samples every 50 m and ends exactly at the last point", () => {
    const pts = line([1000, 1100, 1200], 120); // 240 m
    const dist = cumulativeDistances(pts);
    const out = resample(pts, [1000, 1100, 1200], dist);

    expect(out.map((s) => Math.round(s.d))).toEqual([
      0, 50, 100, 150, 200, 240,
    ]);
    expect(out[0].ele).toBe(1000);
    expect(out[out.length - 1]).toMatchObject({
      ele: 1200,
      lat: pts[2][0],
      lon: pts[2][1],
    });
  });

  it("interpolates elevation and position linearly", () => {
    const pts = line([1000, 1100], 100);
    const dist = cumulativeDistances(pts);
    const [, mid] = resample(pts, [1000, 1100], dist);
    expect(mid.d).toBe(50);
    expect(mid.ele).toBeCloseTo(1050, 6);
    expect(mid.lat).toBeCloseTo((pts[0][0] + pts[1][0]) / 2, 9);
  });

  it("does not skip short segments between samples", () => {
    const eles = Array.from({ length: 11 }, (_, i) => i * 10);
    const pts = line(eles, 10);
    const out = resample(pts, eles, cumulativeDistances(pts));
    expect(out.map((s) => Math.round(s.ele))).toEqual([0, 50, 100]);
  });

  it("handles duplicate points (zero-length segments)", () => {
    const [a, b] = line([1000, 1100]);
    const pts: GpxPoint[] = [a, a, b, b];
    const eles = [1000, 1000, 1100, 1100];
    const out = resample(pts, eles, cumulativeDistances(pts));
    expect(out.every((s) => Number.isFinite(s.ele))).toBe(true);
  });
});

describe("smooth", () => {
  it("keeps the endpoints and averages the middle", () => {
    expect(smooth([0, 0, 10, 0, 0], 5)).toEqual([0, 10 / 3, 2, 10 / 3, 0]);
  });

  it("leaves a linear slope unchanged", () => {
    const slope = [0, 1, 2, 3, 4, 5, 6];
    expect(smooth(slope)).toEqual(slope);
  });
});

describe("buildElevationProfile", () => {
  const ridge = line(
    Array.from({ length: 21 }, (_, i) => 1000 + 50 * (10 - Math.abs(i - 10))),
  ); // 2 km, 1000 → 1500 → 1000

  it("builds distance, ascent, descent and peak", () => {
    const p = buildElevationProfile(ridge)!;
    expect(p.distance).toBeCloseTo(2000, 3);
    expect(p.samples).toHaveLength(41);
    expect(p.samples[0].ele).toBe(1000);
    expect(p.samples[p.samples.length - 1].ele).toBe(1000);
    expect(p.maxEle).toBeGreaterThan(1450);
    expect(p.samples[p.peakIndex].d).toBeCloseTo(1000, 0);
    expect(p.ascent).toBeCloseTo(p.maxEle - 1000, 6);
    expect(p.descent).toBeCloseTo(p.maxEle - 1000, 6);
  });

  it("rejects missing, flat or too short tracks", () => {
    expect(buildElevationProfile(undefined)).toBeNull();
    expect(buildElevationProfile(line(Array(21).fill(undefined)))).toBeNull();
    expect(buildElevationProfile(line(Array(21).fill(0)))).toBeNull();
    expect(buildElevationProfile(line([1000, 1200, 1000]))).toBeNull();
  });

  it("rejects tracks where too many elevations are missing", () => {
    const sparse = ridge.map((p, i) =>
      i % 5 === 0 ? p : ([p[0], p[1]] as GpxPoint),
    );
    expect(buildElevationProfile(sparse)).toBeNull();
  });

  it("tolerates a few missing elevations", () => {
    const gappy = ridge.map((p, i) =>
      i === 7 ? ([p[0], p[1]] as GpxPoint) : p,
    );
    expect(buildElevationProfile(gappy)).not.toBeNull();
  });
});

describe("sampleAt", () => {
  it("returns the nearest sample, clamped to the ends", () => {
    const p = buildElevationProfile(
      line(Array.from({ length: 11 }, (_, i) => 1000 + i * 20)),
    )!;
    expect(sampleAt(p, 74).d).toBe(50);
    expect(sampleAt(p, 76).d).toBe(100);
    expect(sampleAt(p, -10).d).toBe(0);
    expect(sampleAt(p, 1e9).d).toBe(p.distance);
  });
});
