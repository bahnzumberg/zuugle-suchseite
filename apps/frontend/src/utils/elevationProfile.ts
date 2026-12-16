import type { GpxPoint } from "./gpx_utils";

/** IUGG mean Earth radius. */
export const EARTH_RADIUS_M = 6371008.8;
export const RESAMPLE_STEP_M = 50;
/** Centred moving average over this many 50 m samples (±100 m). */
export const SMOOTHING_WINDOW = 5;

/** Tracks outside these limits are too short, sparse or flat to chart. */
const MIN_DISTANCE_M = 500;
const MIN_ELE_COVERAGE = 0.9;
const MIN_ELE_RANGE_M = 20;
const ELE_PLAUSIBLE_MIN = -450;
const ELE_PLAUSIBLE_MAX = 8900;

export interface ProfileSample {
  /** Distance from the start of the track, in metres. */
  d: number;
  ele: number;
  lat: number;
  lon: number;
}

export interface ElevationProfile {
  samples: ProfileSample[];
  distance: number;
  ascent: number;
  descent: number;
  minEle: number;
  maxEle: number;
  peakIndex: number;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Great-circle distance in metres. Tour distance is this summed point to
 * point over the GPX track; the backend's snow coverage arrays must use the
 * same computation to line up with the chart.
 */
export function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function cumulativeDistances(points: readonly GpxPoint[]): number[] {
  const out = Array.from<number>({ length: points.length });
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      const [lat1, lon1] = points[i - 1];
      const [lat2, lon2] = points[i];
      total += haversineDistance(lat1, lon1, lat2, lon2);
    }
    out[i] = total;
  }
  return out;
}

const isPlausibleEle = (ele: number | undefined): ele is number =>
  ele !== undefined &&
  Number.isFinite(ele) &&
  ele >= ELE_PLAUSIBLE_MIN &&
  ele <= ELE_PLAUSIBLE_MAX;

/**
 * Fills missing elevations by linear interpolation over distance; leading and
 * trailing gaps take the nearest known value. Returns null when nothing is known.
 */
export function fillElevations(
  eles: readonly (number | undefined)[],
  dist: readonly number[],
): number[] | null {
  const known = eles
    .map((e, i) => (isPlausibleEle(e) ? i : -1))
    .filter((i) => i >= 0);
  if (known.length === 0) return null;

  const out = Array.from<number>({ length: eles.length });
  let k = 0;
  for (let i = 0; i < eles.length; i++) {
    while (k < known.length - 1 && known[k + 1] <= i) k++;
    const lo = known[k];
    const hi = known[Math.min(k + 1, known.length - 1)];
    if (i <= known[0]) out[i] = eles[known[0]]!;
    else if (i >= known[known.length - 1])
      out[i] = eles[known[known.length - 1]]!;
    else if (i === lo) out[i] = eles[lo]!;
    else {
      const span = dist[hi] - dist[lo];
      const t = span > 0 ? (dist[i] - dist[lo]) / span : 0;
      out[i] = eles[lo]! + t * (eles[hi]! - eles[lo]!);
    }
  }
  return out;
}

/**
 * Samples the track every `step` metres by linear interpolation, always
 * including the exact last point so the chart ends at the end stop.
 */
export function resample(
  points: readonly GpxPoint[],
  eles: readonly number[],
  dist: readonly number[],
  step = RESAMPLE_STEP_M,
): ProfileSample[] {
  const total = dist[dist.length - 1];
  const out: ProfileSample[] = [];
  let seg = 0;
  const at = (d: number): ProfileSample => {
    while (seg < dist.length - 2 && dist[seg + 1] < d) seg++;
    const d0 = dist[seg];
    const d1 = dist[seg + 1] ?? d0;
    const t = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
    const j = Math.min(seg + 1, points.length - 1);
    const lerp = (a: number, b: number) => a + t * (b - a);
    return {
      d,
      ele: lerp(eles[seg], eles[j]),
      lat: lerp(points[seg][0], points[j][0]),
      lon: lerp(points[seg][1], points[j][1]),
    };
  };
  // The tolerance keeps float drift in `total` from adding a near-duplicate.
  for (let i = 0; i * step < total - 0.5; i++) out.push(at(i * step));
  const last = points.length - 1;
  out.push({
    d: total,
    ele: eles[last],
    lat: points[last][0],
    lon: points[last][1],
  });
  return out;
}

/**
 * Centred moving average. The window shrinks symmetrically at the edges, so
 * the first and last values (the stops) stay unchanged.
 */
export function smooth(
  values: readonly number[],
  window = SMOOTHING_WINDOW,
): number[] {
  const half = Math.floor(window / 2);
  return values.map((_, i) => {
    const h = Math.min(half, i, values.length - 1 - i);
    let sum = 0;
    for (let j = i - h; j <= i + h; j++) sum += values[j];
    return sum / (2 * h + 1);
  });
}

/** Returns null when the track is too short, flat or lacks elevations. */
export function buildElevationProfile(
  points: readonly GpxPoint[] | undefined,
): ElevationProfile | null {
  if (!points || points.length < 2) return null;

  const dist = cumulativeDistances(points);
  const distance = dist[dist.length - 1];
  if (!(distance >= MIN_DISTANCE_M)) return null;

  const raw = points.map((p) => p[2]);
  const coverage = raw.filter(isPlausibleEle).length / raw.length;
  if (coverage < MIN_ELE_COVERAGE) return null;

  const eles = fillElevations(raw, dist);
  if (!eles) return null;

  const resampled = resample(points, eles, dist);
  const smoothed = smooth(resampled.map((s) => s.ele));
  const samples = resampled.map((s, i) => ({ ...s, ele: smoothed[i] }));

  let ascent = 0;
  let descent = 0;
  let peakIndex = 0;
  let minEle = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const e = samples[i].ele;
    if (e > samples[peakIndex].ele) peakIndex = i;
    minEle = Math.min(minEle, e);
    if (i > 0) {
      const diff = e - samples[i - 1].ele;
      if (diff > 0) ascent += diff;
      else descent -= diff;
    }
  }
  const maxEle = samples[peakIndex].ele;
  if (maxEle - minEle < MIN_ELE_RANGE_M) return null;

  return { samples, distance, ascent, descent, minEle, maxEle, peakIndex };
}

export function sampleAt(profile: ElevationProfile, d: number): ProfileSample {
  const { samples } = profile;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].d <= d) lo = mid;
    else hi = mid;
  }
  return d - samples[lo].d <= samples[hi].d - d ? samples[lo] : samples[hi];
}
