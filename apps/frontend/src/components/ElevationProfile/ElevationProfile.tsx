import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TerrainRoundedIcon from "@mui/icons-material/TerrainRounded";
import { scaleLinear, type ScaleLinear } from "d3-scale";
import { area, line } from "d3-shape";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import TourPanel from "../TourPanel";
import { assetUrl } from "../../utils/assetUrl";
import { numberLocale } from "../../utils/globals";
import {
  sampleAt,
  type ElevationProfile as Profile,
  type ProfileSample,
} from "../../utils/elevationProfile";

const BAHNBLAU = "var(--bzb-bahnblau)";
const AXIS_TEXT = "#5d6b86";
const GRID = "#e6e9f1";
const TERRAIN_FILL = "#e4ebcb";
const ROUTE_LINE = "#5f6e30";

/** Below this container width the chart switches to the mobile layout. */
const COMPACT_BELOW_PX = 600;

/** What a layer gets to draw with; see {@link ProfileLayer}. */
export interface ProfileChartContext {
  profile: Profile;
  /** Metres of distance → px. */
  x: ScaleLinear<number, number>;
  /** Metres of elevation → px. */
  y: ScaleLinear<number, number>;
  plot: { left: number; right: number; top: number; bottom: number };
  /** `clip-path` value that clips to the area under the terrain line. */
  terrainClip: string;
  compact: boolean;
}

/**
 * An extra layer, such as the 0 °C line or the snow bands.
 * `back` is drawn behind the terrain, `terrain` is clipped to the area under
 * the route line, `front` is drawn over the route line.
 */
export interface ProfileLayer {
  id: string;
  back?: (ctx: ProfileChartContext) => ReactNode;
  terrain?: (ctx: ProfileChartContext) => ReactNode;
  front?: (ctx: ProfileChartContext) => ReactNode;
  /** Elevations that must stay inside the y range. */
  yExtent?: number[];
  /** Extra rows in the hover tooltip. */
  tooltipRows?: (sample: ProfileSample) => ReactNode;
}

export interface ElevationProfileProps {
  profile: Profile;
  /** Tour totals in metres, as shown in the tour's metadata overview. */
  ascent: number;
  descent: number;
  /** Peak label value; the label still sits on the drawn line's highest point. */
  maxEle: number;
  onHover?: (sample: ProfileSample | null) => void;
  layers?: ProfileLayer[];
  /** Right side of the panel header, e.g. a day selector. */
  headerAction?: ReactNode;
  /** Legend and sources below the chart. */
  footer?: ReactNode;
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Fires once right after `observe`, which sets the initial width.
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Map pin files: viewBox 33 × 42.3, tip at y = 41.5. */
const PIN_ASPECT = 42.3 / 33;
const PIN_TIP = 41.5 / 42.3;

/** The start ("1") or end ("2") pin from the map, tip on the track point. */
function StopPin({
  cx,
  cy,
  kind,
  compact,
}: {
  cx: number;
  cy: number;
  kind: "start" | "end";
  compact: boolean;
}) {
  const w = compact ? 22 : 26;
  const h = w * PIN_ASPECT;
  return (
    <image
      href={assetUrl(
        kind === "start" ? "/img/startpunkt.svg" : "/img/zielpunkt.svg",
      )}
      x={cx - w / 2}
      y={cy - h * PIN_TIP}
      width={w}
      height={h}
      aria-hidden
    />
  );
}

export default function ElevationProfile({
  profile,
  ascent,
  descent,
  maxEle,
  onHover,
  layers = [],
  headerAction,
  footer,
}: ElevationProfileProps) {
  const { t, i18n } = useTranslation();
  const locale = numberLocale(i18n.language);
  const { fmtM, fmtKm, fmtTick } = useMemo(
    () => ({
      fmtM: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
      fmtKm: new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      fmtTick: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
    }),
    [locale],
  );
  const km = (m: number) => fmtKm.format(m / 1000);

  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<ProfileSample | null>(null);
  const clipId = `ep-terrain-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const titleId = `${clipId}-title`;

  const compact = width > 0 && width < COMPACT_BELOW_PX;
  const height = compact ? 210 : 220;
  const margin = compact
    ? { top: 26, right: 12, bottom: 26, left: 12 }
    : { top: 30, right: 21, bottom: 28, left: 52 };
  const plot = {
    left: margin.left,
    right: Math.max(margin.left + 1, width - margin.right),
    top: margin.top,
    bottom: height - margin.bottom,
  };

  const { samples, distance, peakIndex } = profile;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const peak = samples[peakIndex];

  const extra = layers.flatMap((l) => l.yExtent ?? []);
  const lo = Math.min(profile.minEle, ...extra);
  const hi = Math.max(peak.ele, ...extra);
  const span = Math.max(hi - lo, 100);
  // Headroom for the peak label.
  const y = scaleLinear()
    .domain([lo - span * 0.1, hi + span * 0.08])
    .range([plot.bottom, plot.top]);
  const x = scaleLinear().domain([0, distance]).range([plot.left, plot.right]);

  const terrainArea = area<ProfileSample>()
    .x((s) => x(s.d))
    .y0(plot.bottom)
    .y1((s) => y(s.ele))(samples);
  const routeLine = line<ProfileSample>()
    .x((s) => x(s.d))
    .y((s) => y(s.ele))(samples);

  const inPlot = y
    .ticks(4)
    .filter((v) => y(v) >= plot.top + 4 && y(v) <= plot.bottom - 4);
  const yTicks = compact
    ? // Every other tick, so at most 3 labels sit inside the narrow plot.
      inPlot.length > 3
      ? inPlot.filter((_, i) => i % 2 === 0)
      : inPlot
    : // The start pin sits on the label column; skip what it covers.
      inPlot.filter(
        (v) => !(y(v) > y(first.ele) - 38 && y(v) < y(first.ele) + 8),
      );
  const xTicks = x
    .copy()
    .domain([0, distance / 1000])
    .ticks(compact ? 3 : 6)
    .filter((v) => x(v * 1000) < plot.right - (compact ? 48 : 40));

  const ctx: ProfileChartContext = {
    profile,
    x,
    y,
    plot,
    terrainClip: `url(#${clipId})`,
    compact,
  };

  const setActiveSample = (sample: ProfileSample | null) => {
    if (sample === active) return;
    setActive(sample);
    onHover?.(sample);
  };

  const pick = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    setActiveSample(sampleAt(profile, x.invert(e.clientX - box.left)));
  };

  const onKeyDown = (e: KeyboardEvent<SVGRectElement>) => {
    const step = Math.max(distance / 50, 50);
    const from = active?.d ?? 0;
    const target =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? from + step
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? from - step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? distance
              : null;
    if (target === null) return;
    e.preventDefault();
    setActiveSample(sampleAt(profile, target));
  };

  const valueText = (s: ProfileSample) =>
    `km ${km(s.d)}, ${fmtM.format(s.ele)} m`;

  const startY = y(first.ele);
  const endY = y(last.ele);
  const peakX = Math.min(Math.max(x(peak.d), plot.left + 30), plot.right - 30);

  const tooltipOnLeft = active
    ? x(active.d) > (plot.left + plot.right) / 2
    : false;

  return (
    <TourPanel
      titleId={titleId}
      title={t("details.hoehenprofil_titel")}
      icon={<TerrainRoundedIcon />}
      className="tour-elevation-panel"
      headerAction={headerAction}
      subheader={
        <Typography
          component="p"
          sx={{
            fontSize: 14,
            color: BAHNBLAU,
            mt: "4px",
            display: "flex",
            flexWrap: "wrap",
            columnGap: "16px",
          }}
        >
          <span>{km(distance)} km</span>
          <span aria-label={t("main.aufstieg")}>↑ {fmtM.format(ascent)} m</span>
          <span aria-label={t("main.abstieg")}>↓ {fmtM.format(descent)} m</span>
        </Typography>
      }
    >
      <Box
        ref={containerRef}
        sx={{
          position: "relative",
          height,
          "& text": { fontFamily: "inherit" },
        }}
      >
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="group"
            aria-labelledby={titleId}
            style={{ display: "block", overflow: "visible" }}
          >
            <defs>
              <clipPath id={clipId}>
                <path d={terrainArea ?? undefined} />
              </clipPath>
            </defs>

            <rect
              x={plot.left}
              y={plot.top - margin.top + 4}
              width={plot.right - plot.left}
              height={plot.bottom - plot.top + margin.top - 4}
              rx={6}
              fill="#fff"
            />

            {yTicks.map((v, i) => (
              <g key={v}>
                <line
                  x1={plot.left}
                  x2={plot.right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke={GRID}
                />
                {!compact && (
                  <text
                    x={plot.left - 8}
                    y={y(v) + 4}
                    fontSize={12}
                    fill={AXIS_TEXT}
                    textAnchor="end"
                  >
                    {fmtM.format(v)}
                    {i === yTicks.length - 1 ? " m" : ""}
                  </text>
                )}
              </g>
            ))}

            {xTicks.map((v) => (
              <text
                key={v}
                x={x(v * 1000)}
                y={height - 8}
                fontSize={12}
                fill={AXIS_TEXT}
                textAnchor="middle"
              >
                {fmtTick.format(v)}
              </text>
            ))}
            <text
              x={plot.right}
              y={height - 8}
              fontSize={12}
              fill={AXIS_TEXT}
              textAnchor="end"
            >
              {km(distance)} km
            </text>

            {layers.map((l) => (
              <g key={l.id}>{l.back?.(ctx)}</g>
            ))}

            <path d={terrainArea ?? undefined} fill={TERRAIN_FILL} />
            <g clipPath={ctx.terrainClip}>
              {layers.map((l) => (
                <g key={l.id}>{l.terrain?.(ctx)}</g>
              ))}
            </g>
            <path
              d={routeLine ?? undefined}
              fill="none"
              stroke={ROUTE_LINE}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {compact &&
              yTicks.map((v) => (
                <text
                  key={v}
                  // Clear of the start pin, which sits on the left edge.
                  x={plot.left + 16}
                  y={y(v) - 4}
                  fontSize={11}
                  fill={AXIS_TEXT}
                  stroke="#fff"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {fmtM.format(v)}
                </text>
              ))}

            {layers.map((l) => (
              <g key={l.id}>{l.front?.(ctx)}</g>
            ))}

            <text
              x={peakX}
              y={y(peak.ele) - 9}
              fontSize={13}
              fontWeight={700}
              fill={BAHNBLAU}
              textAnchor="middle"
            >
              {fmtM.format(maxEle)} m
            </text>

            {active && (
              <g pointerEvents="none">
                <line
                  x1={x(active.d)}
                  x2={x(active.d)}
                  y1={plot.top - margin.top + 4}
                  y2={plot.bottom}
                  stroke={AXIS_TEXT}
                />
                <circle
                  cx={x(active.d)}
                  cy={y(active.ele)}
                  r={6}
                  fill="#fff"
                  stroke={BAHNBLAU}
                  strokeWidth={2.5}
                />
              </g>
            )}

            <StopPin
              cx={plot.left}
              cy={startY}
              kind="start"
              compact={compact}
            />
            <StopPin cx={plot.right} cy={endY} kind="end" compact={compact} />

            <rect
              x={plot.left}
              y={0}
              width={plot.right - plot.left}
              height={plot.bottom}
              fill="transparent"
              tabIndex={0}
              role="slider"
              aria-label={t("details.hoehenprofil_titel")}
              aria-valuemin={0}
              aria-valuemax={Math.round(distance)}
              aria-valuenow={Math.round(active?.d ?? 0)}
              aria-valuetext={valueText(active ?? first)}
              style={{
                touchAction: "pan-y",
                outline: "none",
                cursor: "crosshair",
              }}
              onPointerDown={pick}
              onPointerMove={pick}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse") setActiveSample(null);
              }}
              onKeyDown={onKeyDown}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible"))
                  setActiveSample(active ?? first);
              }}
              onBlur={() => setActiveSample(null)}
            />
          </svg>
        )}

        {active && (
          <Box
            aria-hidden
            sx={{
              position: "absolute",
              top: 10,
              left: x(active.d),
              transform: tooltipOnLeft
                ? "translateX(calc(-100% - 14px))"
                : "translateX(14px)",
              pointerEvents: "none",
              bgcolor: "#fff",
              border: "1px solid var(--bzb-wolkenblau)",
              borderRadius: "10px",
              boxShadow: "0 2px 8px rgba(37, 73, 128, 0.16)",
              px: "14px",
              py: "10px",
              minWidth: 130,
              whiteSpace: "nowrap",
              color: BAHNBLAU,
            }}
          >
            <Box
              sx={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: "16px",
              }}
            >
              <Box component="span" sx={{ fontSize: 15, fontWeight: 700 }}>
                {fmtM.format(active.ele)} m
              </Box>
              <Box component="span" sx={{ fontSize: 13, color: AXIS_TEXT }}>
                km {km(active.d)}
              </Box>
            </Box>
            {layers.map((l) =>
              l.tooltipRows ? (
                <Box key={l.id} sx={{ fontSize: 13, mt: "6px" }}>
                  {l.tooltipRows(active)}
                </Box>
              ) : null,
            )}
          </Box>
        )}
      </Box>

      {footer}
    </TourPanel>
  );
}
