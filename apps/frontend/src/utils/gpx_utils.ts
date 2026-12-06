/**
 * GPX parsing utilities - no Leaflet dependency
 */

/**
 * One track point: `[lat, lon, ele]`. `ele` is left out when the file has no
 * usable `<ele>` for that point. The shape is a Leaflet `LatLngTuple`, so the
 * map draws the same array the elevation profile is computed from.
 */
export type GpxPoint = [lat: number, lon: number, ele?: number];

export function parseGPX(gpxText: string): GpxPoint[] {
  const parser = new DOMParser();
  const xml = parser.parseFromString(gpxText, "application/xml");
  const points = Array.from(xml.getElementsByTagName("trkpt"));
  return points.map((pt) => {
    const lat = parseFloat(pt.getAttribute("lat")!);
    const lon = parseFloat(pt.getAttribute("lon")!);
    const eleText = pt.getElementsByTagName("ele")[0]?.textContent;
    const ele = eleText ? parseFloat(eleText) : NaN;
    return Number.isFinite(ele) ? [lat, lon, ele] : [lat, lon];
  });
}
